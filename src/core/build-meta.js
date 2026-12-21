'use strict';

const fs = require('node:fs');
const path = require('node:path');

const BUILD_META_URL = 'https://poe.ninja/poe2/api/data/build-index-state';
const BUILD_META_TTL_MS = 30 * 60 * 1000;
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 PriceLens/1.0';

/**
 * Превращает публичный ответ build-index-state в компактный срез по четырём
 * основным режимам текущей лиги. Приватные и старые лиги отбрасываются.
 */
function normalizeBuildIndex(payload) {
  if (!payload || !Array.isArray(payload.leagueBuilds)) return null;
  const meaningful = payload.leagueBuilds.filter((entry) => entry && typeof entry.leagueName === 'string' && Array.isArray(entry.statistics));
  if (!meaningful.length) return null;
  const baseName = meaningful[0].leagueName;
  const modes = [
    { id: 'sc', name: baseName, label: 'Softcore' },
    { id: 'hc', name: `HC ${baseName}`, label: 'Hardcore' },
    { id: 'ssf', name: `SSF ${baseName}`, label: 'SSF' },
    { id: 'hcssf', name: `HC SSF ${baseName}`, label: 'HC SSF' },
  ];
  const leagues = [];
  for (const mode of modes) {
    const entry = meaningful.find((item) => item.leagueName === mode.name);
    if (!entry) continue;
    const statistics = entry.statistics
      .filter((item) => item && typeof item.class === 'string' && Number.isFinite(Number(item.percentage)))
      .map((item) => ({ ascendancy: item.class, percentage: Number(item.percentage), trend: Number.isFinite(Number(item.trend)) ? Number(item.trend) : 0 }))
      .sort((a, b) => b.percentage - a.percentage)
      .slice(0, 10);
    if (!statistics.length) continue;
    leagues.push({
      id: mode.id,
      name: entry.leagueName,
      label: mode.label,
      total: Number(entry.total) || 0,
      hardcore: Boolean(entry.hardcore),
      ssf: mode.id.includes('ssf'),
      statistics,
    });
  }
  if (!leagues.length) return null;
  return { league: baseName, leagues };
}

class BuildMetaService {
  constructor(options = {}) {
    if (!options.dataDir) throw new Error('BuildMetaService: dataDir is required');
    this.dataDir = options.dataDir;
    this.ttlMs = options.ttlMs ?? BUILD_META_TTL_MS;
    this.timeoutMs = options.timeoutMs ?? 15000;
    this.fetchImpl = options.fetchImpl || globalThis.fetch;
    this.now = options.now || (() => Date.now());
    this.cache = null;
    this.error = null;
    this._loadCache();
  }

  _cachePath() {
    return path.join(this.dataDir, 'build-meta.json');
  }

  _loadCache() {
    try {
      const parsed = JSON.parse(fs.readFileSync(this._cachePath(), 'utf8'));
      if (parsed && parsed.fetchedAt && typeof parsed.league === 'string' && Array.isArray(parsed.leagues) && parsed.leagues.length) {
        this.cache = { fetchedAt: parsed.fetchedAt, league: parsed.league, leagues: parsed.leagues };
      }
    } catch {
      this.cache = null;
    }
  }

  _saveCache(result) {
    fs.mkdirSync(this.dataDir, { recursive: true });
    const tmp = `${this._cachePath()}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(result), 'utf8');
    fs.renameSync(tmp, this._cachePath());
  }

  async _fetch() {
    const response = await this.fetchImpl(BUILD_META_URL, {
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!response.ok) throw new Error(`poe.ninja build-index ответил кодом ${response.status}`);
    const payload = await response.json();
    const normalized = normalizeBuildIndex(payload);
    if (!normalized) throw new Error('Неожиданный формат статистики билдов');
    return normalized;
  }

  /**
   * @returns {Promise<{fetchedAt:string|null, leagues:Array, cached:boolean, stale:boolean, error:string|null}>}
   */
  async get({ force = false } = {}) {
    const now = this.now();
    const age = this.cache ? now - Date.parse(this.cache.fetchedAt) : Infinity;
    if (!force && this.cache && age < this.ttlMs) {
      return { ...this.cache, cached: true, stale: false, error: null };
    }
    try {
      const fresh = await this._fetch();
      const result = { fetchedAt: new Date(now).toISOString(), ...fresh };
      this.cache = result;
      this.error = null;
      try {
        this._saveCache(result);
      } catch {
        /* статистика меты не критична для работы советника */
      }
      return { ...result, cached: false, stale: false, error: null };
    } catch (error) {
      const message = error && error.name === 'TimeoutError' ? 'Истекло время ожидания poe.ninja' : String(error?.message || error);
      this.error = message;
      if (this.cache) return { ...this.cache, cached: true, stale: true, error: message };
      return { fetchedAt: null, leagues: [], cached: false, stale: false, error: message };
    }
  }
}

module.exports = { BuildMetaService, normalizeBuildIndex, BUILD_META_URL, BUILD_META_TTL_MS };
