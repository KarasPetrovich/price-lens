'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const { importPobText, PobImportError } = require('../core/pob-importer');
const { analyzeBuild, extractMetrics, compareMetrics } = require('../core/build-optimizer');
const { PROFILES } = require('../core/build-advisor');

const MAX_FILE_BYTES = 6 * 1024 * 1024;
const MAX_HISTORY = 24;
const VALID_PROFILES = new Set(['auto', ...PROFILES.map((p) => p.id)]);

function defaultState() {
  return {
    version: 1,
    profileId: 'auto',
    snapshot: null,
    contentHash: null,
    importedAt: null,
    source: null,
    previous: null,
    lastDelta: {},
    history: [],
  };
}

function historyEntry(at, metrics, source) {
  return {
    at,
    dps: metrics.dps,
    ehp: metrics.ehp,
    pool: metrics.pool,
    life: metrics.life,
    energyShield: metrics.energyShield,
    fireResist: metrics.fireResist,
    coldResist: metrics.coldResist,
    lightningResist: metrics.lightningResist,
    chaosResist: metrics.chaosResist,
    manaUnreserved: metrics.manaUnreserved,
    spiritUnreserved: metrics.spiritUnreserved,
    source: source?.type || 'paste',
  };
}

class OptimizerService extends EventEmitter {
  constructor(options) {
    super();
    if (!options?.filePath) throw new Error('OptimizerService: filePath is required');
    this.filePath = options.filePath;
    this.watchInterval = options.watchInterval ?? 1500;
    this.state = defaultState();
    this.watchedPath = null;
    this.watchError = null;
    this._fileDebounce = null;
    this._onFileChange = (curr, prev) => {
      if (!this.watchedPath) return;
      if (curr.mtimeMs === prev.mtimeMs && curr.size === prev.size) return;
      this._scheduleFileImport();
    };
    this._load();
  }

  _load() {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      if (!parsed || parsed.version !== 1) return;
      const base = defaultState();
      const state = { ...base, ...parsed };
      if (state.snapshot && !(state.snapshot.format === 'pob2' && state.snapshot.stats && state.snapshot.skills)) {
        state.snapshot = null;
        state.contentHash = null;
      }
      if (!VALID_PROFILES.has(state.profileId)) state.profileId = 'auto';
      if (!Array.isArray(state.history)) state.history = [];
      this.state = state;
    } catch {
      this.state = defaultState();
    }
  }

  _save() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state), 'utf8');
    fs.renameSync(tmp, this.filePath);
  }

  _analysis() {
    if (!this.state.snapshot) return null;
    return analyzeBuild(this.state.snapshot, { profileId: this.state.profileId });
  }

  getPayload() {
    return {
      imported: Boolean(this.state.snapshot),
      snapshot: this.state.snapshot,
      analysis: this._analysis(),
      delta: this.state.lastDelta || {},
      profileId: this.state.profileId,
      importedAt: this.state.importedAt,
      source: this.state.source,
      history: this.state.history,
      watch: {
        active: Boolean(this.watchedPath),
        path: this.watchedPath,
        error: this.watchError,
      },
    };
  }

  _emitUpdated() {
    this.emit('updated', this.getPayload());
  }

  _importSnapshot(snapshot, now, source) {
    const metrics = extractMetrics(snapshot);
    const previousSnapshot = this.state.snapshot;
    const previous = previousSnapshot
      ? { metrics: extractMetrics(previousSnapshot), at: this.state.importedAt }
      : null;
    const delta = compareMetrics(previous?.metrics, metrics);
    this.state.previous = previous;
    this.state.lastDelta = delta;
    this.state.snapshot = snapshot;
    this.state.importedAt = now;
    this.state.source = source;
    this.state.history.unshift(historyEntry(now, metrics, source));
    if (this.state.history.length > MAX_HISTORY) this.state.history.length = MAX_HISTORY;
    this._save();
    return { unchanged: false, delta, analysis: this._analysis() };
  }

  /**
   * Импорт из текста: Export Code PoB2, URL-encoded код или XML.
   */
  importText(text, source = { type: 'paste', label: 'Вставленный код' }) {
    const { snapshot } = importPobText(text);
    const hash = crypto.createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
    const now = new Date().toISOString();
    const normalizedSource = {
      type: source.type || 'paste',
      label: String(source.label || (source.type === 'file' ? 'Файл PoB' : 'Вставленный код')).slice(0, 200),
      filePath: source.filePath ? path.resolve(source.filePath) : null,
      lastModified: source.lastModified || null,
    };
    if (this.state.snapshot && hash === this.state.contentHash) {
      // Содержимое не изменилось — не считаем это новым апгрейдом и не обнуляем дельту.
      this.state.importedAt = now;
      this.state.source = normalizedSource;
      this._save();
      return { unchanged: true, delta: this.state.lastDelta || {}, analysis: this._analysis(), snapshot: this.state.snapshot };
    }
    this.state.contentHash = hash;
    const result = this._importSnapshot(snapshot, now, normalizedSource);
    return { ...result, snapshot };
  }

  /**
   * Импорт из локального файла PoB (.xml или текст с кодом экспорта).
   * Файл читается только по явному выбору пользователя и затем отслеживается на изменения.
   */
  importFile(filePath, { watch = true } = {}) {
    const resolved = path.resolve(String(filePath));
    let stat;
    try {
      stat = fs.statSync(resolved);
    } catch {
      throw new PobImportError('Файл сборки не найден или недоступен для чтения.', 'FILE_NOT_FOUND');
    }
    if (!stat.isFile()) throw new PobImportError('Выбранный путь не является файлом.', 'FILE_NOT_FOUND');
    if (stat.size > MAX_FILE_BYTES) throw new PobImportError('Файл сборки слишком большой (более 6 МБ).', 'TOO_LARGE');
    let text;
    try {
      text = fs.readFileSync(resolved, 'utf8');
    } catch {
      throw new PobImportError('Не удалось прочитать файл сборки. Возможно, он занят другой программой.', 'FILE_READ');
    }
    const result = this.importText(text, { type: 'file', label: path.basename(resolved), filePath: resolved, lastModified: stat.mtimeMs });
    this.watchError = null;
    if (watch) this.startWatching(resolved);
    this._emitUpdated();
    return { ...result, watch: { active: Boolean(this.watchedPath), path: this.watchedPath, error: this.watchError } };
  }

  startWatching(filePath) {
    this.stopWatching();
    const resolved = path.resolve(filePath);
    this.watchedPath = resolved;
    fs.watchFile(resolved, { interval: this.watchInterval, persistent: false }, this._onFileChange);
  }

  stopWatching() {
    if (this._fileDebounce) {
      clearTimeout(this._fileDebounce);
      this._fileDebounce = null;
    }
    if (this.watchedPath) {
      try {
        fs.unwatchFile(this.watchedPath, this._onFileChange);
      } catch {
        /* файл мог быть уже удалён */
      }
      this.watchedPath = null;
    }
  }

  _scheduleFileImport() {
    if (this._fileDebounce) clearTimeout(this._fileDebounce);
    this._fileDebounce = setTimeout(() => {
      this._fileDebounce = null;
      this._reloadWatchedFile();
    }, 350);
  }

  _reloadWatchedFile() {
    const filePath = this.watchedPath;
    if (!filePath) return;
    try {
      const stat = fs.statSync(filePath);
      if (stat.size > MAX_FILE_BYTES) throw new PobImportError('Файл сборки слишком большой.', 'TOO_LARGE');
      const text = fs.readFileSync(filePath, 'utf8');
      const before = this.state.contentHash;
      const result = this.importText(text, { type: 'file', label: path.basename(filePath), filePath, lastModified: stat.mtimeMs });
      this.watchError = null;
      this._emitUpdated();
      if (!result.unchanged && before !== this.state.contentHash) {
        this.emit('changed', this.getPayload());
      }
    } catch (error) {
      this.watchError = error?.message || String(error);
      this._emitUpdated();
      this.emit('watch-error', { message: this.watchError, path: filePath });
    }
  }

  setProfile(profileId) {
    if (!VALID_PROFILES.has(profileId)) throw new Error('Неизвестный профиль оптимизатора');
    this.state.profileId = profileId;
    this._save();
    this._emitUpdated();
    return this.getPayload();
  }

  clear({ keepWatch = false } = {}) {
    if (!keepWatch) this.stopWatching();
    this.watchError = null;
    this.state = defaultState();
    this._save();
    this._emitUpdated();
    return this.getPayload();
  }

  dispose() {
    this.stopWatching();
    this.removeAllListeners();
  }
}

module.exports = { OptimizerService, defaultState, historyEntry, VALID_PROFILES };
