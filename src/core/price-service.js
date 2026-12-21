'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const {
  EXCHANGE_CATEGORIES,
  UNIQUE_CATEGORIES,
  createPoeNinjaProvider,
  normalizeExchange,
  normalizeStash,
} = require('./providers/poe-ninja');
const { PriceIndex } = require('./price-index');

const SNAPSHOT_SCHEMA = 1;
const DEFAULT_TTL_MS = 10 * 60 * 1000;
const RETRYABLE_STOP_CODES = new Set(['NETWORK', 'TIMEOUT', 'RATE_LIMITED']);

function errorInfo(error) {
  return {
    message: error && error.message ? error.message : String(error),
    code: error && error.code ? error.code : 'UNKNOWN',
    at: new Date().toISOString(),
  };
}

function atomicWriteJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data), 'utf8');
  fs.renameSync(tmp, filePath);
}

class PriceService extends EventEmitter {
  constructor(options = {}) {
    super();
    this.dataDir = options.dataDir;
    if (!this.dataDir) throw new Error('PriceService: dataDir is required');
    this.provider = options.provider || createPoeNinjaProvider();
    this.aliases = options.aliases || require('./data/ru-aliases.json');
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
    this.fetchPauseMs = options.fetchPauseMs ?? 180;
    this.retryDelayMs = options.retryDelayMs ?? 1500;
    this.league = null;
    this.leagues = [];
    this.snapshot = null;
    this.index = new PriceIndex(null, this.aliases);
    this.refreshPromise = null;
    this.refreshing = false;
    this.progress = null;
    this.lastError = null;
    this._leaguesLoadedFromCache = false;
  }

  _metaPath() {
    return path.join(this.dataDir, 'leagues.json');
  }

  _snapshotPath(league) {
    const safe = String(league).replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'league';
    const hash = crypto.createHash('sha1').update(String(league)).digest('hex').slice(0, 8);
    return path.join(this.dataDir, `prices-${safe}-${hash}.json`);
  }

  _readLeaguesCache() {
    try {
      const data = JSON.parse(fs.readFileSync(this._metaPath(), 'utf8'));
      if (Array.isArray(data.leagues)) {
        this.leagues = data.leagues.filter((l) => l && l.id && l.name);
        return true;
      }
    } catch {
      /* кеша ещё нет */
    }
    return false;
  }

  async getLeagues({ force = false } = {}) {
    if (this._readLeaguesCache() && !force && this.leagues.length) return this.leagues;
    // При первом запуске в памяти списка ещё нет — пробуем прочитать кеш.
    if (!this.leagues.length && this._readLeaguesCache() && !force) return this.leagues;
    try {
      const leagues = await this.provider.fetchLeagues();
      if (leagues.length) {
        this.leagues = leagues;
        try {
          atomicWriteJson(this._metaPath(), { leagues, updatedAt: new Date().toISOString() });
        } catch {
          /* список лиг не критичен для работы офлайн-кеша */
        }
      }
    } catch (error) {
      this.lastError = errorInfo(error);
      if (!this.leagues.length) this._readLeaguesCache();
    }
    return this.leagues;
  }

  loadSnapshot(league) {
    this.league = league;
    this.snapshot = null;
    try {
      const data = JSON.parse(fs.readFileSync(this._snapshotPath(league), 'utf8'));
      if (data && data.schema === SNAPSHOT_SCHEMA && data.league === league) {
        this.snapshot = data;
      }
    } catch {
      /* кеша для этой лиги ещё нет */
    }
    this.index = new PriceIndex(this.snapshot, this.aliases);
    this._emitStatus();
    return this.snapshot;
  }

  selectLeague(league) {
    if (!league) return;
    if (this.league === league && this.snapshot) return;
    this.loadSnapshot(league);
  }

  _createEmptySnapshot(league) {
    return {
      schema: SNAPSHOT_SCHEMA,
      league,
      createdAt: new Date().toISOString(),
      updatedAt: null,
      rates: { exalted: null, chaos: null },
      exchange: {},
      stash: {},
      errors: {},
    };
  }

  _tasks(working, force) {
    const now = Date.now();
    const tasks = [];
    for (const meta of EXCHANGE_CATEGORIES) {
      const group = working.exchange?.[meta.type];
      const age = group?.fetchedAt ? now - Date.parse(group.fetchedAt) : Infinity;
      if (force || !(age < this.ttlMs)) {
        tasks.push({ bucket: 'exchange', kind: 'exchange', meta });
      }
    }
    for (const meta of UNIQUE_CATEGORIES) {
      const group = working.stash?.[meta.type];
      const age = group?.fetchedAt ? now - Date.parse(group.fetchedAt) : Infinity;
      if (force || !(age < this.ttlMs)) {
        tasks.push({ bucket: 'stash', kind: 'stash', meta });
      }
    }
    return tasks;
  }

  /**
   * Обновляет устаревшие категории. Свежие данные не перезапрашиваются,
   * если force=false. При ошибке сохраняется прежний кеш.
   */
  async refresh({ force = false } = {}) {
    if (!this.league) throw new Error('Лига ещё не выбрана');
    if (this.refreshPromise) {
      // Дождаться текущего запроса; после него при необходимости стартовать
      // обновление уже для актуальной выбранной лиги.
      try {
        await this.refreshPromise;
      } catch {
        /* предыдущее обновление уже сообщило об ошибке */
      }
      if (!this._needsNetwork(this.league, force)) return this.snapshot;
    }
    this.refreshPromise = this._doRefresh(force);
    try {
      return await this.refreshPromise;
    } finally {
      this.refreshPromise = null;
    }
  }

  _needsNetwork(league, force) {
    if (force) return true;
    const base =
      this.snapshot && this.snapshot.league === league
        ? this.snapshot
        : this._peekSnapshot(league) || this._createEmptySnapshot(league);
    return this._tasks(base, false).length > 0;
  }

  _peekSnapshot(league) {
    try {
      const data = JSON.parse(fs.readFileSync(this._snapshotPath(league), 'utf8'));
      if (data && data.schema === SNAPSHOT_SCHEMA && data.league === league) return data;
    } catch {
      /* нет кеша */
    }
    return null;
  }

  async _doRefresh(force) {
    const league = this.league;
    let working;
    if (this.snapshot && this.snapshot.league === league) {
      working = JSON.parse(JSON.stringify(this.snapshot));
    } else {
      working = this._peekSnapshot(league) || this._createEmptySnapshot(league);
    }
    working.errors = working.errors && typeof working.errors === 'object' ? working.errors : {};
    working.exchange = working.exchange || {};
    working.stash = working.stash || {};

    const tasks = this._tasks(working, force);
    if (tasks.length === 0) {
      this._emitStatus();
      return this.snapshot;
    }

    this.refreshing = true;
    this.lastError = null;
    this.progress = { completed: 0, total: tasks.length, current: tasks[0].meta.label, percent: 0 };
    this._emitStatus();

    let stopCode = null;
    let changed = false;
    for (let index = 0; index < tasks.length; index++) {
      const task = tasks[index];
      if (stopCode) break;
      this.progress = {
        completed: index,
        total: tasks.length,
        current: task.meta.label,
        percent: Math.round((index / tasks.length) * 100),
      };
      this._emitStatus();
      try {
        const now = new Date().toISOString();
        let normalized;
        if (task.kind === 'exchange') {
          const payload = await this.provider.fetchExchange(task.meta.type, league);
          normalized = normalizeExchange(payload, task.meta, league, now);
          if (task.meta.type === 'Currency') {
            if (normalized.rates.exalted > 0) working.rates.exalted = normalized.rates.exalted;
            if (normalized.rates.chaos > 0) working.rates.chaos = normalized.rates.chaos;
          }
        } else {
          const payload = await this.provider.fetchStash(task.meta.type, league);
          normalized = normalizeStash(payload, task.meta, league, now);
        }
        working[task.bucket][task.meta.type] = {
          fetchedAt: normalized.fetchedAt,
          league,
          quotes: normalized.quotes,
        };
        delete working.errors[`${task.bucket}:${task.meta.type}`];
        changed = true;
      } catch (error) {
        const info = errorInfo(error);
        working.errors[`${task.bucket}:${task.meta.type}`] = info;
        this.lastError = info;
        changed = true;
        if (RETRYABLE_STOP_CODES.has(info.code)) stopCode = info.code;
      }
      this.progress = {
        completed: index + 1,
        total: tasks.length,
        current: task.meta.label,
        percent: Math.round(((index + 1) / tasks.length) * 100),
      };
      this._emitStatus();
      if (index < tasks.length - 1 && !stopCode) {
        await new Promise((resolve) => setTimeout(resolve, this.fetchPauseMs));
      }
    }

    if (changed) {
      const stamps = [];
      for (const bucket of [working.exchange, working.stash]) {
        for (const group of Object.values(bucket)) {
          if (group && group.fetchedAt) stamps.push(group.fetchedAt);
        }
      }
      stamps.sort();
      working.updatedAt = stamps.length ? stamps[stamps.length - 1] : working.updatedAt || null;
      try {
        atomicWriteJson(this._snapshotPath(league), working);
      } catch (error) {
        this.lastError = { ...errorInfo(error), code: 'CACHE_WRITE' };
      }
    }

    if (this.league === league) {
      this.snapshot = working;
      this.index = new PriceIndex(working, this.aliases);
      this.refreshing = false;
      this.progress = null;
      this._emitStatus();
    }
    if (this.lastError && !stopCode) {
      // Ошибка одной категории не должна скрывать успешно загруженные другие.
    }
    return working;
  }

  _groupStats() {
    const now = Date.now();
    const result = { exchange: [], stash: [] };
    for (const [bucket, metas] of [
      ['exchange', EXCHANGE_CATEGORIES],
      ['stash', UNIQUE_CATEGORIES],
    ]) {
      for (const meta of metas) {
        const group = this.snapshot?.[bucket]?.[meta.type];
        const fetchedAt = group?.fetchedAt || null;
        const age = fetchedAt ? now - Date.parse(fetchedAt) : Infinity;
        result[bucket].push({
          type: meta.type,
          label: meta.label,
          count: Array.isArray(group?.quotes) ? group.quotes.length : 0,
          fetchedAt,
          stale: !(age < this.ttlMs),
          loaded: Boolean(group),
        });
      }
    }
    return result;
  }

  getStatus() {
    const groups = this._groupStats();
    const allGroups = [...groups.exchange, ...groups.stash];
    const loadedGroups = allGroups.filter((group) => group.loaded && group.count > 0).length;
    const staleGroups = allGroups.filter((group) => group.stale).length;
    const errorList = Object.entries(this.snapshot?.errors || {}).map(([key, value]) => ({ key, ...value }));
    let mode = 'empty';
    if (this.index.quotes.length > 0) {
      if (errorList.length > 0 || this.lastError) mode = 'degraded';
      else if (staleGroups > 0) mode = 'cache';
      else mode = 'live';
    } else if (this.lastError || errorList.length > 0) {
      mode = 'offline';
    }
    return {
      league: this.league,
      leagues: this.leagues,
      updatedAt: this.snapshot?.updatedAt || null,
      rates: { ...(this.index.rates || {}) },
      totalQuotes: this.index.quotes.length,
      loadedGroups,
      totalGroups: allGroups.length,
      staleGroups,
      groups,
      categories: this.index.getCategoryCounts(),
      refreshing: this.refreshing,
      progress: this.progress,
      mode,
      lastError: this.lastError,
      errors: errorList,
      ttlMs: this.ttlMs,
      source: 'poe.ninja',
    };
  }

  _emitStatus() {
    try {
      this.emit('status', this.getStatus());
    } catch {
      /* ошибки подписчиков не должны ломать обновление */
    }
  }

  lookup(item) {
    return this.index.lookup(item);
  }

  search(query, limit) {
    return this.index.search(query, limit);
  }

  featured(limit) {
    return this.index.getFeatured(limit);
  }
}

module.exports = { PriceService, DEFAULT_TTL_MS, SNAPSHOT_SCHEMA, atomicWriteJson };
