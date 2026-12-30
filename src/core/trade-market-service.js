'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createPoeTradeProvider, TRADE_BASE, TRADE_RU_BASE } = require('./providers/poe-trade');
const {
  buildStatCatalog,
  buildItemCatalog,
  extractModNumbers,
  parseDomainTag,
  domainHintFromMetadata,
  DOMAIN_PRIORITY,
} = require('./trade-stats');

const META_TTL_MS = 24 * 60 * 60 * 1000;
const MARKETABLE_RARITIES = new Set(['rare', 'magic', 'normal']);
const FETCH_BATCH_SIZE = 10;
const DEFAULT_SAMPLE_SIZE = 30;
const DEFAULT_FRESHNESS = '3days';
const DEFAULT_ESTIMATE_CACHE_MS = 2 * 60 * 1000;
const MAX_ESTIMATE_CACHE = 60;
const MIN_OUTLIER_SAMPLE = 5;
const OUTLIER_LOW_FACTOR = 0.35;
const OUTLIER_HIGH_FACTOR = 3;
const EQUIPMENT_FACTOR = 0.9;
const QUICK_SAMPLE_SIZE = 10;
const QUICK_HISTORY_POINTS = 10;
const RESERVE_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const DEFAULT_HISTORY_POINTS = 20;
const DEFAULT_HISTORY_ITEMS = 100;
const SNAPSHOT_SCHEMA = 1;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function asIso(value) {
  if (value instanceof Date) return value.toISOString();
  const date = new Date(value ?? Date.now());
  return Number.isFinite(date.getTime()) ? date.toISOString() : new Date().toISOString();
}

/** Последняя метка наблюдения в записи истории (полные точки или быстрые). */
function latestTrackingTime(record) {
  const full = Array.isArray(record?.points) && record.points.length ? record.points[record.points.length - 1]?.at : null;
  const quick = Array.isArray(record?.quickPoints) && record.quickPoints.length ? record.quickPoints[record.quickPoints.length - 1]?.at : null;
  return Math.max(Date.parse(full || '') || 0, Date.parse(quick || '') || 0);
}

function toFinite(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function safeIcon(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  return /^https:\/\/[\w.-]+\//i.test(text) ? text : '';
}

/**
 * Числовой порог для фильтра Trade2. Для небольших значений (уровни умений,
 * скорость и т. п.) ищем точное совпадение, для крупных — не ниже 85%.
 */
function statFilterForNumbers(numbers) {
  const values = (Array.isArray(numbers) ? numbers : []).map((n) => Math.abs(Number(n))).filter(Number.isFinite);
  if (values.length === 0) return { value: null, average: null };
  const average = values.reduce((sum, n) => sum + n, 0) / values.length;
  if (average === 0) return { value: null, average: 0 };
  const threshold = average <= 10 ? Number(average.toFixed(3)) : Math.max(1, Math.floor(average * 0.85));
  const signed = (Array.isArray(numbers) ? numbers : []).filter(Number.isFinite);
  const allNegative = signed.length > 0 && signed.every((n) => n < 0);
  return {
    value: allNegative ? { max: -threshold } : { min: threshold },
    average,
  };
}

function quantile(sorted, p) {
  if (!sorted.length) return null;
  if (sorted.length === 1) return sorted[0];
  const position = (sorted.length - 1) * p;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

function rangeAverage(range) {
  if (!range || typeof range !== 'object') return 0;
  const min = toFinite(range.min);
  const max = toFinite(range.max);
  if (min == null && max == null) return 0;
  if (min == null) return max;
  if (max == null) return min;
  return (min + max) / 2;
}

function equipmentThreshold(value, factor = EQUIPMENT_FACTOR) {
  const n = Number(value);
  if (!(n > 0)) return null;
  const scaled = n * factor;
  return scaled >= 1 ? Math.max(1, Math.floor(scaled)) : Number(scaled.toFixed(3));
}

/**
 * Числовые фильтры Trade2, которые следуют из свойств предмета:
 * DPS оружия, броня/уклонение/ЭЩ/барьер/дух, а для обычных и волшебных баз —
 * ещё уровень предмета и качество. Для редких ilvl/quality не фильтруем:
 * их вклад уже отражён в DPS/защите и модах.
 */
function equipmentFiltersForItem(item) {
  const equipment = {};
  const type = {};
  const aps = Number(item?.attacksPerSecond);
  if (aps > 0) {
    const physical = rangeAverage(item?.physicalDamage) * aps;
    const elemental = rangeAverage(item?.elementalDamage) * aps;
    const total = (rangeAverage(item?.physicalDamage) + rangeAverage(item?.elementalDamage) + rangeAverage(item?.chaosDamage)) * aps;
    for (const [key, value] of [['pdps', physical], ['edps', elemental], ['dps', total]]) {
      const threshold = equipmentThreshold(value);
      if (threshold != null) equipment[key] = { min: threshold };
    }
  }
  for (const [key, field] of [
    ['ar', 'armour'],
    ['ev', 'evasion'],
    ['es', 'energyShield'],
    ['ward', 'runicWard'],
    ['spirit', 'spirit'],
  ]) {
    const threshold = equipmentThreshold(item?.[field]);
    if (threshold != null) equipment[key] = { min: threshold };
  }
  if (item?.rarity === 'normal' || item?.rarity === 'magic') {
    const ilvl = Number(item?.itemLevel);
    if (ilvl > 0) type.ilvl = { min: Math.max(1, Math.floor(ilvl) - 2) };
    const quality = Number(item?.quality);
    if (quality > 0) type.quality = { min: Math.floor(quality) };
  }
  return {
    equipment,
    type,
    hasAny: Object.keys(equipment).length + Object.keys(type).length > 0,
  };
}

function fallbackModLines(item) {
  const raw = Array.isArray(item?.modLines) ? item.modLines : null;
  if (raw) return raw.filter((line) => line && typeof line.text === 'string');
  // На случай объектов предмета из старых снимков/тестов без modLines.
  const lines = Array.isArray(item?.mods) ? item.mods : [];
  return lines
    .filter((line) => typeof line === 'string' && line.trim())
    .filter((line) => !/^[A-Za-zА-Яа-яЁё][^:]{0,48}:\s+\S/.test(line.trim()))
    .map((text) => ({ text, sectionIndex: 0, isLastSection: true }));
}

function mapItemStats(item, statCatalog, itemCategory) {
  const mapped = [];
  const ignored = [];
  const seen = new Map();
  if (!statCatalog) return { mapped, ignored: fallbackModLines(item).map((line) => line.text) };

  for (const line of fallbackModLines(item)) {
    const raw = line.text.trim();
    if (!raw) continue;
    const tag = parseDomainTag(raw);
    const displayRaw = tag.text || raw;
    const domainHint = tag.domainHint || domainHintFromMetadata(line.meta);
    const preferredDomains = domainHint
      ? [domainHint, ...DOMAIN_PRIORITY]
      : line.isLastSection === false
        ? ['implicit', 'rune', 'enchant', 'fractured', 'desecrated', 'crafted', 'explicit']
        : DOMAIN_PRIORITY;
    const matched = statCatalog.matchLine(raw, {
      itemCategory,
      itemClass: item.itemClass || '',
      domainHint,
      preferredDomains,
    });
    if (!matched) {
      ignored.push(displayRaw);
      continue;
    }
    const numbers = extractModNumbers(raw);
    const { value, average } = statFilterForNumbers(numbers);
    const entry = {
      raw: displayRaw,
      statId: matched.id,
      group: matched.group,
      template: matched.text,
      numbers,
      value: average,
      filterValue: value,
    };
    const existing = seen.get(entry.statId);
    if (!existing) {
      seen.set(entry.statId, entry);
      mapped.push(entry);
    } else if ((entry.value || 0) > (existing.value || 0)) {
      // Две строки одного стата встречаются редко; для фильтра берём большую.
      const index = mapped.indexOf(existing);
      mapped[index] = entry;
      seen.set(entry.statId, entry);
    }
  }
  return { mapped, ignored };
}

function listingStatIds(item) {
  const ids = new Set();
  if (!item || typeof item !== 'object') return ids;
  const hashes = item.extended?.hashes;
  if (hashes && typeof hashes === 'object') {
    for (const list of Object.values(hashes)) {
      if (!Array.isArray(list)) continue;
      for (const entry of list) {
        const raw = Array.isArray(entry) ? entry[0] : entry;
        if (typeof raw !== 'string') continue;
        const key = raw.replace(/^stat\./, '');
        if (/^[a-z]+\.stat_/.test(key) || /^[a-z]+\./.test(key)) ids.add(key);
      }
    }
  }
  for (const field of [
    'explicitMods',
    'implicitMods',
    'runeMods',
    'augmentMods',
    'fracturedMods',
    'desecratedMods',
    'craftedMods',
    'enchantMods',
  ]) {
    const list = item[field];
    if (!Array.isArray(list)) continue;
    for (const mod of list) {
      if (!mod || typeof mod.hash !== 'string') continue;
      const key = mod.hash.replace(/^stat\./, '');
      if (/^[a-z]+\./.test(key)) ids.add(key);
    }
  }
  return ids;
}

class TradeMarketService {
  constructor(options = {}) {
    this.dataDir = options.dataDir || null;
    this.priceService = options.priceService || null;
    this.provider =
      options.provider ||
      createPoeTradeProvider({
        // Блокировка после 429 переживает перезапуск: не тратим лимит впустую.
        statePath: this.dataDir ? path.join(this.dataDir, 'trade-rate-limit.json') : undefined,
      });
    this.getLeague = typeof options.getLeague === 'function' ? options.getLeague : () => options.league || this.league || 'Standard';
    this.metaTtlMs = options.metaTtlMs ?? META_TTL_MS;
    this.sampleSize = Math.max(FETCH_BATCH_SIZE, Math.min(40, Number(options.sampleSize) || DEFAULT_SAMPLE_SIZE));
    this.searchPauseMs = options.searchPauseMs ?? 180;
    this.fetchPauseMs = options.fetchPauseMs ?? 120;
    this.historyPath =
      options.historyPath !== undefined
        ? options.historyPath
        : this.dataDir
          ? path.join(this.dataDir, 'market-history.json')
          : null;
    this.now = options.now || (() => new Date());
    this.sleep = options.sleep || sleep;
    // Свежесть объявлений применяется к точным и похожим запросам; запасной
    // поиск только по базе её не использует, иначе можно остаться без цены.
    this.freshness = options.freshness === undefined ? DEFAULT_FRESHNESS : options.freshness;
    this.status = options.status || 'online';
    this.estimateCacheMs = Math.max(0, Number(options.estimateCacheMs ?? DEFAULT_ESTIMATE_CACHE_MS) || 0);
    this._estimateCache = new Map();
    this._meta = new Map();
    this._history = null;
  }

  _metaPath(lang) {
    return this.dataDir ? path.join(this.dataDir, `trade-meta-${lang}.json`) : null;
  }

  _readMetaDisk(lang) {
    const filePath = this._metaPath(lang);
    if (!filePath) return null;
    try {
      const saved = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (
        saved &&
        saved.schema === SNAPSHOT_SCHEMA &&
        saved.lang === lang &&
        saved.statsPayload &&
        saved.itemsPayload &&
        saved.fetchedAt
      ) {
        return saved;
      }
    } catch {
      /* кеша справочника ещё нет */
    }
    return null;
  }

  _hydrateMeta(lang, record) {
    const catalogs = {
      ...record,
      statsCatalog: buildStatCatalog(record.statsPayload),
      itemCatalog: buildItemCatalog(record.itemsPayload),
    };
    this._meta.set(lang, catalogs);
    return catalogs;
  }

  _writeMeta(lang, statsPayload, itemsPayload, fetchedAt) {
    const filePath = this._metaPath(lang);
    if (!filePath) return;
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      const record = {
        schema: SNAPSHOT_SCHEMA,
        lang,
        fetchedAt,
        statsPayload,
        itemsPayload,
      };
      const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(record), 'utf8');
      fs.renameSync(tmp, filePath);
    } catch {
      /* кеш справочника не критичен для разовой оценки */
    }
  }

  async _getCatalogs(lang, { force = false } = {}) {
    const nowMs = new Date(asIso(this.now())).getTime();
    const inMemory = this._meta.get(lang);
    if (inMemory && !force && nowMs - Date.parse(inMemory.fetchedAt) < this.metaTtlMs) return inMemory;
    const fromDisk = this._readMetaDisk(lang);
    if (fromDisk && !force && nowMs - Date.parse(fromDisk.fetchedAt) < this.metaTtlMs) {
      return this._hydrateMeta(lang, fromDisk);
    }
    try {
      const [statsPayload, itemsPayload] = await Promise.all([this.provider.fetchStats(lang), this.provider.fetchItems(lang)]);
      const fetchedAt = asIso(this.now());
      this._writeMeta(lang, statsPayload, itemsPayload, fetchedAt);
      return this._hydrateMeta(lang, { schema: SNAPSHOT_SCHEMA, lang, fetchedAt, statsPayload, itemsPayload });
    } catch (error) {
      if (fromDisk) return this._hydrateMeta(lang, fromDisk);
      if (inMemory) return inMemory;
      throw error;
    }
  }

  currencyToDivine(code) {
    const key = String(code ?? '').toLowerCase();
    if (!key) return null;
    const index = this.priceService?.index;
    const direct = index?.exchangeByApiId?.get?.(key);
    if (direct && Number.isFinite(Number(direct.primaryValue)) && Number(direct.primaryValue) > 0) {
      return Number(direct.primaryValue);
    }
    const rates = index?.rates || {};
    if (key === 'divine') return 1;
    if (key === 'exalted' && Number(rates.exalted) > 0) return 1 / Number(rates.exalted);
    if (key === 'chaos' && Number(rates.chaos) > 0) return 1 / Number(rates.chaos);
    return null;
  }

  _buildQuery(item, tradeType, attempt, numeric = { equipment: {}, type: {}, hasAny: false }) {
    const typeFilters = { rarity: { option: item.rarity } };
    if (attempt.numeric && numeric.type) Object.assign(typeFilters, numeric.type);
    const miscFilters = {
      corrupted: { option: item.corrupted ? 'true' : 'false' },
      identified: { option: item.unidentified ? 'false' : 'true' },
    };
    // Состояния, которые Trade2 умеет фильтровать. Split отдельного фильтра
    // не имеет, поэтому остаётся только в разобранном предмете и fingerprint.
    if (item.fractured) miscFilters.fractured_item = { option: 'true' };
    if (item.mirrored) miscFilters.mirrored = { option: 'true' };
    if (item.sanctified) miscFilters.sanctified = { option: 'true' };
    if (item.desecrated) miscFilters.desecrated = { option: 'true' };
    if (item.twiceCorrupted) miscFilters.twice_corrupted = { option: 'true' };
    const filters = {
      type_filters: { filters: typeFilters },
      misc_filters: { filters: miscFilters },
    };
    if (attempt.numeric && numeric.equipment && Object.keys(numeric.equipment).length) {
      filters.equipment_filters = { filters: numeric.equipment };
    }
    if (attempt.fresh && this.freshness) {
      filters.trade_filters = { filters: { indexed: { option: this.freshness } } };
    }
    const query = {
      status: { option: this.status },
      type: tradeType,
      filters,
    };
    if (attempt.filters && attempt.filters.length) {
      const group = { type: attempt.groupType || 'and', filters: attempt.filters };
      if (group.type === 'count') group.value = { min: attempt.minMatched };
      query.stats = [group];
    }
    return { query, sort: { price: 'asc' } };
  }

  _attempts(mapped, hasNumeric = false) {
    const n = mapped.length;
    const numeric = Boolean(hasNumeric);
    const toFilter = (mod) => {
      const filter = { id: mod.statId, disabled: false };
      if (mod.filterValue) filter.value = { ...mod.filterValue };
      return filter;
    };
    const baseAttempts = () => {
      const list = [{ mode: 'base', groupType: 'and', minMatched: 0, filters: [], numeric, fresh: false }];
      // Если числовые фильтры (DPS/защита/ilvl/качество) не нашли предложений,
      // последний запасной вариант — действительно только база и редкость.
      if (numeric) list.push({ mode: 'base', groupType: 'and', minMatched: 0, filters: [], numeric: false, fresh: false });
      return list;
    };
    if (n === 0) return baseAttempts();
    const attempts = [
      {
        mode: 'exact',
        groupType: 'and',
        minMatched: n,
        filters: mapped.map(toFilter),
        numeric,
        fresh: true,
      },
    ];
    if (n >= 2) {
      const strict = Math.max(1, Math.min(n - 1, Math.ceil(n * 0.6)));
      attempts.push({
        mode: 'similar',
        groupType: 'count',
        minMatched: strict,
        filters: mapped.map(toFilter),
        numeric,
        fresh: true,
      });
      // У редких предметов с 6–7 модами строгий порог 60% может не найти
      // ни одного аналога. Второй, более широкий порог всё ещё учитывает
      // статы, но не позволяет уйти в оценку только по базе.
      const broad = Math.max(1, Math.min(n - 1, Math.ceil(n * 0.35)));
      if (broad < strict) {
        attempts.push({
          mode: 'similar',
          groupType: 'count',
          minMatched: broad,
          filters: mapped.map(toFilter),
          numeric,
          fresh: true,
        });
      }
    }
    attempts.push(...baseAttempts());
    return attempts;
  }

  /**
   * Быстрая проверка: ровно один поиск по базе и редкости. Не использует
   * статы, DPS/защиту и фильтр свежести, зато тратит один поисковый запрос
   * вместо цепочки из нескольких — это запасной вариант при плотном лимите.
   */
  _quickAttempts() {
    return [{ mode: 'base', groupType: 'and', minMatched: 0, filters: [], numeric: false, fresh: false, quick: true }];
  }

  async _fetchSamples(ids, queryId, lang) {
    const rows = [];
    for (let offset = 0; offset < ids.length; offset += FETCH_BATCH_SIZE) {
      const batch = ids.slice(offset, offset + FETCH_BATCH_SIZE);
      if (!batch.length) continue;
      const data = await this.provider.fetchListings(batch, queryId, lang);
      if (Array.isArray(data.result)) rows.push(...data.result.filter(Boolean));
      if (offset + FETCH_BATCH_SIZE < ids.length && this.fetchPauseMs > 0) await this.sleep(this.fetchPauseMs);
    }
    return rows;
  }

  _evaluateListings(rows, attempt, mapped) {
    const bySeller = new Map();
    const mappedIds = mapped.map((mod) => mod.statId);
    let skippedCurrency = 0;
    for (let index = 0; index < rows.length; index++) {
      const row = rows[index];
      const listing = row?.listing;
      const price = listing?.price;
      const amount = toFinite(price?.amount);
      const currency = typeof price?.currency === 'string' ? price.currency.toLowerCase() : '';
      if (!(amount > 0) || !currency) continue;
      const rate = this.currencyToDivine(currency);
      if (!(rate > 0)) {
        skippedCurrency++;
        continue;
      }
      const item = row.item || {};
      let matchedCount = null;
      if (mapped.length && attempt.mode !== 'exact') {
        const present = listingStatIds(item);
        if (present.size > 0) {
          matchedCount = mappedIds.reduce((count, id) => count + (present.has(id) ? 1 : 0), 0);
          if (matchedCount < attempt.minMatched) continue;
        }
      }
      const priceDivine = amount * rate;
      const seller = String(listing?.account?.name || row.id || `row-${index}`).toLowerCase();
      const record = {
        amount,
        currency,
        priceDivine,
        seller,
        matchedCount,
        icon: safeIcon(item.icon),
      };
      const existing = bySeller.get(seller);
      if (!existing || record.priceDivine < existing.priceDivine) bySeller.set(seller, record);
    }
    return {
      listings: [...bySeller.values()].sort((a, b) => a.priceDivine - b.priceDivine),
      skippedCurrency,
    };
  }

  _aggregate(listings) {
    const values = listings.map((listing) => listing.priceDivine).sort((a, b) => a - b);
    const median = quantile(values, 0.5);
    const low = quantile(values, 0.25);
    const high = quantile(values, 0.75);
    const rates = this.priceService?.index?.rates || {};
    const multiplied = (value, rate) => (Number.isFinite(value) && Number(rate) > 0 ? value * Number(rate) : null);
    return {
      found: true,
      divineValue: median,
      exaltedValue: multiplied(median, rates.exalted),
      chaosValue: multiplied(median, rates.chaos),
      primaryValue: median,
      lowDivineValue: low,
      highDivineValue: high,
      lowExaltedValue: multiplied(low, rates.exalted),
      highExaltedValue: multiplied(high, rates.exalted),
      lowChaosValue: multiplied(low, rates.chaos),
      highChaosValue: multiplied(high, rates.chaos),
      rates: { exalted: Number(rates.exalted) || null, chaos: Number(rates.chaos) || null },
    };
  }

  _fingerprint(item, tradeType, league, mapped) {
    const material = [
      league || '',
      item.rarity || '',
      tradeType || item.baseType || item.name || '',
      item.corrupted ? 'corrupted' : 'clean',
      ...mapped.map((mod) => `${mod.statId}:${mod.raw}`).sort(),
    ].join('|');
    return crypto.createHash('sha1').update(material).digest('hex').slice(0, 20);
  }

  /**
   * Убирает ценовые выбросы: объявления дешевле 35% и дороже 300% медианы
   * не участвуют в итоговых квартилях. Для маленьких выборок (< 5) ничего
   * не трогаем, чтобы не искажать оценку на двух-трёх предложениях.
   */
  _trimOutliers(listings) {
    const rawCount = Array.isArray(listings) ? listings.length : 0;
    if (rawCount < MIN_OUTLIER_SAMPLE) return { listings: Array.isArray(listings) ? listings : [], removed: 0, rawCount };
    const values = listings.map((listing) => listing.priceDivine).filter(Number.isFinite).sort((a, b) => a - b);
    const median = quantile(values, 0.5);
    if (!(median > 0)) return { listings, removed: 0, rawCount };
    const lowBound = median * OUTLIER_LOW_FACTOR;
    const highBound = median * OUTLIER_HIGH_FACTOR;
    const kept = listings.filter((listing) => listing.priceDivine >= lowBound && listing.priceDivine <= highBound);
    if (kept.length < 3) return { listings, removed: 0, rawCount };
    return { listings: kept, removed: rawCount - kept.length, rawCount };
  }

  _estimateKey(item, tradeType, league, mapped, lang, quick = false) {
    const equipment = equipmentFiltersForItem(item);
    const state = [
      item.unidentified ? 'u' : '',
      item.fractured ? 'f' : '',
      item.mirrored ? 'm' : '',
      item.sanctified ? 's' : '',
      item.desecrated ? 'd' : '',
      item.twiceCorrupted ? 'tc' : '',
      item.split ? 'sp' : '',
      `ilvl:${item.itemLevel ?? ''}`,
      `q:${item.quality ?? ''}`,
      JSON.stringify([
        item.physicalDamage,
        item.elementalDamage,
        item.chaosDamage,
        item.attacksPerSecond,
        item.criticalStrikeChance,
        item.armour,
        item.evasion,
        item.energyShield,
        item.runicWard,
        item.spirit,
      ]),
    ].join('|');
    const material = [
      lang || 'en',
      this._fingerprint(item, tradeType, league, mapped),
      state,
      equipment.hasAny ? JSON.stringify(equipment) : '',
      this.freshness || '',
      quick ? 'quick' : 'full',
      String(this.sampleSize),
    ].join('|');
    return crypto.createHash('sha1').update(material).digest('hex');
  }

  _cachedEstimate(key) {
    if (!(this.estimateCacheMs > 0) || !key) return null;
    const entry = this._estimateCache.get(key);
    if (!entry) return null;
    const nowMs = new Date(asIso(this.now())).getTime();
    if (!(nowMs - entry.at < this.estimateCacheMs)) {
      this._estimateCache.delete(key);
      return null;
    }
    return { ...entry.result, cached: true, cacheAgeMs: Math.max(0, Math.round(nowMs - entry.at)) };
  }

  _rememberEstimate(key, result) {
    if (!(this.estimateCacheMs > 0) || !key || !result?.found) return;
    this._estimateCache.set(key, { at: new Date(asIso(this.now())).getTime(), result });
    while (this._estimateCache.size > MAX_ESTIMATE_CACHE) {
      const oldest = this._estimateCache.keys().next().value;
      if (oldest === undefined) break;
      this._estimateCache.delete(oldest);
    }
  }

  /**
   * Резервная оценка, когда Trade2 временно заблокировал запросы (429).
   *
   * Сначала берётся последняя сохранённая оценка этого же предмета (по
   * отпечатку базы, редкости и статов). Если её нет — медиана последних
   * проверок предметов той же базы и редкости в той же лиге. Это не свежая
   * рыночная цена: результат помечается reserve: true и не попадает в
   * историю наблюдений, чтобы не искажать динамику.
   */
  _reserveEstimate(item, { league, lang, tradeType, mapped, ignored, attempt, payload, numericFilters, quick, retryAfterMs, message }) {
    const history = this._loadTracking();
    const records = Object.values(history.items || {}).filter((record) => record && Array.isArray(record.points));
    const nowMs = new Date(asIso(this.now())).getTime();
    const cutoff = nowMs - RESERVE_MAX_AGE_MS;
    const edge = (value, fallback) => {
      const n = Number(value);
      return Number.isFinite(n) && n > 0 ? n : fallback;
    };
    const latestEligible = (record) => {
      const points = Array.isArray(record.points) ? record.points : [];
      for (let index = points.length - 1; index >= 0; index--) {
        const point = points[index];
        if (!point || point.league !== league || !(Number(point.divineValue) > 0)) continue;
        const at = Date.parse(point.at || '');
        if (!Number.isFinite(at) || at < cutoff || at > nowMs + 5 * 60 * 1000) continue;
        return { point, at };
      }
      return null;
    };
    // Для резерва «по базе» подходят только базовые наблюдения: полные
    // проверки в режиме «по базе» и быстрые проверки. Точная оценка дорогого
    // предмета с редкими статами не должна выдаваться за цену всей базы.
    const latestBasePoint = (record) => {
      const candidates = [];
      const consider = (point) => {
        if (!point || point.league !== league || !(Number(point.divineValue) > 0)) return;
        const at = Date.parse(point.at || '');
        if (!Number.isFinite(at) || at < cutoff || at > nowMs + 5 * 60 * 1000) return;
        candidates.push({ point, at });
      };
      for (const point of record.points || []) if (point && point.mode === 'base') consider(point);
      for (const point of record.quickPoints || []) consider(point);
      candidates.sort((a, b) => b.at - a.at);
      return candidates[0] || null;
    };

    const fingerprint = this._fingerprint(item, tradeType, league, mapped);
    const exactRecord = history.items?.[fingerprint];
    const exact = exactRecord ? latestEligible(exactRecord) : null;
    let kind = 'exact';
    let used = [];
    if (exact) {
      used = [{ record: exactRecord, point: exact.point, at: exact.at }];
    } else {
      kind = 'base';
      const baseKey = String(tradeType || '').trim().toLowerCase();
      const rarity = item.rarity || '';
      for (const record of records) {
        if (String(record.rarity || '') !== rarity) continue;
        if (String(record.baseType || '').trim().toLowerCase() !== baseKey) continue;
        const latest = latestBasePoint(record);
        if (latest) used.push({ record, ...latest });
      }
    }
    if (!used.length) return null;

    const values = used.map(({ point }) => Number(point.divineValue)).sort((a, b) => a - b);
    const median = kind === 'exact' ? values[0] : quantile(values, 0.5);
    const low = kind === 'exact' ? edge(used[0].point.lowDivineValue, median) : quantile(values, 0.25);
    const high = kind === 'exact' ? edge(used[0].point.highDivineValue, median) : quantile(values, 0.75);
    const asOf =
      used
        .map(({ point }) => point.at)
        .filter(Boolean)
        .sort()
        .at(-1) || asIso(this.now());
    const asOfMs = Date.parse(asOf);
    const ageMs = Number.isFinite(asOfMs) ? Math.max(0, nowMs - asOfMs) : null;
    const rates = this.priceService?.index?.rates || {};
    const multiplied = (value, rate) => (Number.isFinite(value) && Number(rate) > 0 ? value * Number(rate) : null);
    const seconds = Math.max(1, Math.ceil((Number(retryAfterMs) || 0) / 1000));
    const baseText =
      kind === 'exact'
        ? 'Показана последняя сохранённая оценка этого предмета из истории Price Lens.'
        : `Показана резервная оценка по истории проверок базы «${tradeType}» (${used.length}).`;
    const retryText = Number(retryAfterMs) > 0 ? ` Свежая проверка станет доступна примерно через ${seconds} с.` : '';
    const reserveSamples =
      kind === 'exact' ? used[0].record.points.filter((point) => point && point.league === league).length : used.length;
    const sampleCount = kind === 'exact' ? Math.max(0, Number(used[0].point.sampleCount) || 0) : used.length;
    const tradePayload = payload || this._buildQuery(item, tradeType, attempt || this._quickAttempts()[0], numericFilters);
    return {
      found: true,
      reserve: true,
      reserveKind: kind,
      reserveAsOf: asOf,
      reserveAgeMs: ageMs,
      reserveSamples,
      rateLimited: true,
      retryAfterMs: Number(retryAfterMs) > 0 ? Math.round(Number(retryAfterMs)) : null,
      quick: Boolean(quick),
      mode: kind === 'exact' ? used[0].point.mode || 'base' : 'base',
      source: 'pathofexile.com/trade2',
      league,
      language: lang,
      rarity: item.rarity,
      baseType: tradeType,
      name: item.name || '',
      tradeType,
      icon: '',
      fetchedAt: asOf,
      divineValue: median,
      exaltedValue: multiplied(median, rates.exalted),
      chaosValue: multiplied(median, rates.chaos),
      primaryValue: median,
      lowDivineValue: low,
      highDivineValue: high,
      lowExaltedValue: multiplied(low, rates.exalted),
      highExaltedValue: multiplied(high, rates.exalted),
      lowChaosValue: multiplied(low, rates.chaos),
      highChaosValue: multiplied(high, rates.chaos),
      rates: { exalted: Number(rates.exalted) || null, chaos: Number(rates.chaos) || null },
      sampleCount,
      fetchedCount: 0,
      rawSampleCount: 0,
      outliersRemoved: 0,
      sampleSize: quick ? Math.min(QUICK_SAMPLE_SIZE, this.sampleSize) : this.sampleSize,
      freshness: null,
      appliedFilters: { equipment: {}, type: {}, freshness: null, numeric: false },
      cached: false,
      totalListings: null,
      statCount: mapped.length,
      matchedStatCount: 0,
      minMatched: 0,
      totalModLines: mapped.length + ignored.length,
      ignoredMods: ignored,
      stats: mapped.map(({ raw, statId, template, value, group }) => ({ raw, statId, template, value, group })),
      tradeUrl: this._buildTradeUrl(lang, league, tradePayload),
      fingerprint,
      message: message || '',
      notice: `Trade2 временно ограничил частоту запросов. ${baseText} Она может отличаться от текущего рынка.${retryText}`,
    };
  }

  _loadTracking() {
    if (this._history) return this._history;
    if (!this.historyPath) {
      this._history = { schema: SNAPSHOT_SCHEMA, items: {} };
      return this._history;
    }
    try {
      const saved = JSON.parse(fs.readFileSync(this.historyPath, 'utf8'));
      if (saved && saved.schema === SNAPSHOT_SCHEMA && saved.items && typeof saved.items === 'object') {
        this._history = saved;
        return this._history;
      }
    } catch {
      /* истории наблюдений ещё нет */
    }
    this._history = { schema: SNAPSHOT_SCHEMA, items: {} };
    return this._history;
  }

  _saveTracking() {
    if (!this.historyPath || !this._history) return;
    try {
      fs.mkdirSync(path.dirname(this.historyPath), { recursive: true });
      const tmp = `${this.historyPath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this._history), 'utf8');
      fs.renameSync(tmp, this.historyPath);
    } catch {
      /* история наблюдений не должна ломать оценку */
    }
  }

  _recordTracking(fingerprint, snapshot) {
    if (!this.historyPath || !fingerprint || !(snapshot.divineValue > 0)) return null;
    const history = this._loadTracking();
    const record = history.items[fingerprint] || {
      baseType: snapshot.baseType || '',
      name: snapshot.name || '',
      rarity: snapshot.rarity || '',
      points: [],
    };
    // Быстрая оценка по базе хранится отдельно от точных наблюдений: она
    // полезна как ориентир для резерва «по базе», но не должна влиять на
    // дельту к прошлой проверке или вытеснять точные точки из лимита 20.
    if (snapshot.quick) {
      const quickPoints = Array.isArray(record.quickPoints) ? record.quickPoints : [];
      quickPoints.push({
        at: snapshot.fetchedAt,
        league: snapshot.league,
        divineValue: snapshot.divineValue,
        lowDivineValue: snapshot.lowDivineValue,
        highDivineValue: snapshot.highDivineValue,
        sampleCount: snapshot.sampleCount,
        mode: 'base',
        quick: true,
      });
      record.quickPoints = quickPoints.slice(-QUICK_HISTORY_POINTS);
      history.items[fingerprint] = record;
      const keys = Object.keys(history.items);
      if (keys.length > DEFAULT_HISTORY_ITEMS) {
        keys
          .sort((a, b) => latestTrackingTime(history.items[a]) - latestTrackingTime(history.items[b]))
          .slice(0, keys.length - DEFAULT_HISTORY_ITEMS)
          .forEach((key) => delete history.items[key]);
      }
      this._saveTracking();
      return null;
    }
    const previous = [...record.points].reverse().find((point) => point.league === snapshot.league && point.divineValue > 0);
    const deltaPercent =
      previous && previous.divineValue > 0
        ? ((snapshot.divineValue - previous.divineValue) / previous.divineValue) * 100
        : null;
    const points = Array.isArray(record.points) ? record.points : [];
    points.push({
      at: snapshot.fetchedAt,
      league: snapshot.league,
      divineValue: snapshot.divineValue,
      lowDivineValue: snapshot.lowDivineValue,
      highDivineValue: snapshot.highDivineValue,
      sampleCount: snapshot.sampleCount,
      mode: snapshot.mode,
    });
    record.points = points.slice(-DEFAULT_HISTORY_POINTS);
    history.items[fingerprint] = record;
    const keys = Object.keys(history.items);
    if (keys.length > DEFAULT_HISTORY_ITEMS) {
      keys
        .sort((a, b) => Date.parse(history.items[a].points.at(-1)?.at || 0) - Date.parse(history.items[b].points.at(-1)?.at || 0))
        .slice(0, keys.length - DEFAULT_HISTORY_ITEMS)
        .forEach((key) => delete history.items[key]);
    }
    this._saveTracking();
    return {
      previousDivineValue: previous?.divineValue ?? null,
      previousAt: previous?.at ?? null,
      deltaPercent,
      observations: record.points.length,
    };
  }

  _buildTradeUrl(lang, league, payload) {
    const host = lang === 'ru' ? TRADE_RU_BASE : TRADE_BASE;
    return `${host}/trade2/search/poe2/${encodeURIComponent(league)}?q=${encodeURIComponent(JSON.stringify(payload.query))}`;
  }

  _emptyResult(item, league, lang, reason, extra = {}) {
    return {
      found: false,
      source: 'pathofexile.com/trade2',
      league,
      language: lang,
      reason,
      itemName: item?.name || '',
      baseType: extra.baseType || item?.baseType || '',
      fetchedAt: asIso(this.now()),
      ...extra,
    };
  }

  _errorReason(error) {
    const code = error?.code;
    if (code === 'RATE_LIMITED') return 'market_rate_limited';
    if (code === 'NETWORK' || code === 'TIMEOUT') return 'market_offline';
    if (code === 'UNKNOWN_BASE' || code === 'NO_LEAGUE') return 'market_bad_base';
    return 'market_error';
  }

  /**
   * Оценивает предмет по активным предложениям официальной торговли.
   * Возвращает нормализованный результат; не бросает исключений наружу.
   */
  async estimate(item, options = {}) {
    const lang = item?.language === 'ru' ? 'ru' : 'en';
    const league = options.league || this.getLeague();
    if (!item || typeof item !== 'object' || !MARKETABLE_RARITIES.has(item.rarity)) {
      return this._emptyResult(item, league, lang, 'unsupported_rarity');
    }

    let statsCatalog = null;
    let itemCatalog = null;
    let metaError = null;
    try {
      const catalogs = await this._getCatalogs(lang, { force: Boolean(options.forceMeta) });
      statsCatalog = catalogs.statsCatalog;
      itemCatalog = catalogs.itemCatalog;
    } catch (error) {
      // Справочник мог не загрузиться, но базовый поиск без статов всё ещё
      // может сработать (например, при временной недоступности только stats).
      metaError = error;
    }

    let tradeType = '';
    let itemCategory = '';
    if (itemCatalog) {
      if (item.rarity === 'magic') {
        const found = itemCatalog.findBaseInName(item.name || '') || itemCatalog.exact(item.baseType || item.name || '');
        if (found) {
          tradeType = found.type;
          itemCategory = found.category || '';
        }
      } else {
        const found = itemCatalog.exact(item.baseType || item.name || '');
        if (found) {
          tradeType = found.type;
          itemCategory = found.category || '';
        }
      }
    }
    if (!tradeType) tradeType = String(item.baseType || item.name || '').trim();
    if (!tradeType) return this._emptyResult(item, league, lang, 'market_bad_base');

    const { mapped, ignored } = mapItemStats(item, statsCatalog, itemCategory);
    const numericFilters = equipmentFiltersForItem(item);
    const quick = options.mode === 'fast' || options.quick === true;
    const cacheKey = this._estimateKey(item, tradeType, league, mapped, lang, quick);
    if (!options.force) {
      const cached = this._cachedEstimate(cacheKey);
      if (cached) return cached;
    }
    const attempts = quick ? this._quickAttempts() : this._attempts(mapped, numericFilters.hasAny);
    const sampleLimit = quick ? Math.min(QUICK_SAMPLE_SIZE, this.sampleSize) : this.sampleSize;
    let lastPayload = null;
    let lastSearch = null;
    let lastReason = 'market_no_listings';

    for (let index = 0; index < attempts.length; index++) {
      const attempt = attempts[index];
      const payload = this._buildQuery(item, tradeType, attempt, numericFilters);
      lastPayload = payload;
      let searchRes;
      try {
        searchRes = await this.provider.search(league, payload, lang);
      } catch (error) {
        // Лимит Trade2: вместо ожидания 600 секунд показываем сохранённую
        // оценку этого предмета или похожих предметов той же базы.
        if (error?.code === 'RATE_LIMITED') {
          const reserved = this._reserveEstimate(item, {
            league,
            lang,
            tradeType,
            mapped,
            ignored,
            attempt,
            payload,
            numericFilters,
            quick,
            retryAfterMs: error.retryAfterMs,
            message: error.message,
          });
          if (reserved) return reserved;
        }
        // Неизвестный базовый тип не имеет смысла повторять в других режимах.
        if (
          error?.code === 'RATE_LIMITED' ||
          error?.code === 'NETWORK' ||
          error?.code === 'TIMEOUT' ||
          error?.code === 'UNKNOWN_BASE' ||
          error?.code === 'NO_LEAGUE'
        ) {
          lastReason = this._errorReason(error);
          const result = this._emptyResult(item, league, lang, lastReason, {
            message: error.message,
            retryAfterMs: error.retryAfterMs || null,
            baseType: tradeType,
            mode: attempt.mode,
            statCount: mapped.length,
            ignoredMods: ignored,
            stats: mapped.map(({ raw, statId, template, value, group }) => ({ raw, statId, template, value, group })),
            tradeUrl: lastPayload ? this._buildTradeUrl(lang, league, lastPayload) : null,
          });
          return result;
        }
        if (index === attempts.length - 1) {
          lastReason = this._errorReason(error);
          return this._emptyResult(item, league, lang, lastReason, {
            message: error?.message || '',
            baseType: tradeType,
            mode: attempt.mode,
            statCount: mapped.length,
            ignoredMods: ignored,
            tradeUrl: lastPayload ? this._buildTradeUrl(lang, league, lastPayload) : null,
          });
        }
        continue;
      }
      lastSearch = searchRes;
      if (!searchRes.result.length || !(Number(searchRes.total) > 0)) {
        lastReason = 'market_no_listings';
        if (index + 1 < attempts.length && this.searchPauseMs > 0) await this.sleep(this.searchPauseMs);
        continue;
      }

      let rows;
      try {
        const ids = searchRes.result.slice(0, sampleLimit);
        rows = await this._fetchSamples(ids, searchRes.id, lang);
      } catch (error) {
        if (error?.code === 'RATE_LIMITED') {
          const reserved = this._reserveEstimate(item, {
            league,
            lang,
            tradeType,
            mapped,
            ignored,
            attempt,
            payload,
            numericFilters,
            quick,
            retryAfterMs: error.retryAfterMs,
            message: error.message,
          });
          if (reserved) return reserved;
        }
        lastReason = this._errorReason(error);
        return this._emptyResult(item, league, lang, lastReason, {
          message: error?.message || '',
          retryAfterMs: error?.retryAfterMs || null,
          baseType: tradeType,
          mode: attempt.mode,
          statCount: mapped.length,
          ignoredMods: ignored,
          totalListings: Number(searchRes.total) || 0,
          tradeUrl: lastPayload ? this._buildTradeUrl(lang, league, lastPayload) : null,
        });
      }

      const { listings, skippedCurrency } = this._evaluateListings(rows, attempt, mapped);
      if (listings.length === 0) {
        lastReason = skippedCurrency > 0 ? 'market_no_price' : 'market_no_listings';
        if (index + 1 < attempts.length && this.searchPauseMs > 0) await this.sleep(this.searchPauseMs);
        continue;
      }

      const trimmed = this._trimOutliers(listings);
      const aggregate = this._aggregate(trimmed.listings);
      const accepted = trimmed.listings.slice(0, sampleLimit);
      const averageMatched =
        mapped.length === 0
          ? 0
          : attempt.mode === 'exact'
            ? mapped.length
            : Math.round(
                accepted.reduce((sum, listing) => sum + (listing.matchedCount == null ? attempt.minMatched : listing.matchedCount), 0) /
                  Math.max(1, accepted.length)
              );
      const fetchedAt = asIso(this.now());
      const result = {
        ...aggregate,
        source: 'pathofexile.com/trade2',
        league,
        language: lang,
        mode: attempt.mode,
        rarity: item.rarity,
        baseType: tradeType,
        name: item.name || '',
        tradeType,
        icon: accepted.find((listing) => listing.icon)?.icon || '',
        fetchedAt,
        sampleCount: accepted.length,
        fetchedCount: rows.length,
        rawSampleCount: trimmed.rawCount,
        outliersRemoved: trimmed.removed,
        sampleSize: sampleLimit,
        quick: Boolean(quick),
        freshness: attempt.fresh ? this.freshness || null : null,
        appliedFilters: {
          equipment: attempt.numeric ? numericFilters.equipment : {},
          type: attempt.numeric ? numericFilters.type : {},
          freshness: attempt.fresh ? this.freshness || null : null,
          numeric: Boolean(attempt.numeric && numericFilters.hasAny),
        },
        cached: false,
        totalListings: Number(searchRes.total) || accepted.length,
        statCount: mapped.length,
        matchedStatCount: averageMatched,
        minMatched: attempt.minMatched,
        totalModLines: mapped.length + ignored.length,
        ignoredMods: ignored,
        stats: mapped.map(({ raw, statId, template, value, group }) => ({
          raw,
          statId,
          template,
          value,
          group,
        })),
        rates: aggregate.rates,
        tradeUrl: this._buildTradeUrl(lang, league, payload),
        fingerprint: this._fingerprint(item, tradeType, league, mapped),
        ...(metaError ? { warning: 'Справочник статов недоступен, использован поиск без модификаторов.' } : {}),
      };
      if (quick) {
        result.notice =
          mapped.length > 0
            ? 'Быстрая проверка: учтены только база и редкость, статы и свежесть не фильтровались.'
            : 'Быстрая проверка: учтены только база и редкость.';
      } else if (result.mode === 'base' && mapped.length > 0) {
        result.notice = 'Точных и похожих предложений по статам не найдено — оценка только по базе и редкости.';
      } else if (result.mode === 'similar') {
        result.notice = `Точных совпадений по всем статам нет — учтены похожие предложения (не менее ${attempt.minMatched} из ${mapped.length}).`;
      } else if (result.mode === 'base' && mapped.length === 0) {
        result.notice =
          result.totalModLines === 0
            ? 'У предмета нет модификаторов — оценка по базе и редкости.'
            : 'Статы не распознаны — оценка только по базе и редкости.';
      }
      // Быстрая оценка по базе сохраняется в отдельный список quickPoints:
      // не искажает дельту точных проверок и не вытесняет их из истории.
      if (quick) this._recordTracking(result.fingerprint, result);
      else result.tracking = this._recordTracking(result.fingerprint, result);
      this._rememberEstimate(cacheKey, result);
      return result;
    }

    return this._emptyResult(item, league, lang, lastReason, {
      baseType: tradeType,
      statCount: mapped.length,
      matchedStatCount: 0,
      totalModLines: mapped.length + ignored.length,
      ignoredMods: ignored,
      stats: mapped.map(({ raw, statId, template, value, group }) => ({ raw, statId, template, value, group })),
      totalListings: Number(lastSearch?.total) || 0,
      tradeUrl: lastPayload ? this._buildTradeUrl(lang, league, lastPayload) : null,
    });
  }
}

module.exports = {
  TradeMarketService,
  MARKETABLE_RARITIES,
  META_TTL_MS,
  DEFAULT_SAMPLE_SIZE,
  DEFAULT_FRESHNESS,
  DEFAULT_ESTIMATE_CACHE_MS,
  QUICK_SAMPLE_SIZE,
  RESERVE_MAX_AGE_MS,
  equipmentFiltersForItem,
  statFilterForNumbers,
  quantile,
  mapItemStats,
  listingStatIds,
};
