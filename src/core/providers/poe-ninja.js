'use strict';

/**
 * Провайдер публичной экономики poe.ninja для Path of Exile 2.
 *
 * Документированные конечные точки:
 *   GET /poe2/api/economy/leagues
 *   GET /poe2/api/economy/exchange/current/overview?league=...&type=...
 *   GET /poe2/api/economy/stash/current/item/overview?league=...&type=...
 *
 * Ответы кешируются Cloudflare на 10 минут, поэтому оверлей не опрашивает
 * сервис чаще, чем раз в 10 минут, и никогда не обращается к нему на каждое
 * нажатие горячей клавиши: все проверки идут по локальному индексу.
 */

const API_BASE = 'https://poe.ninja/poe2/api/economy';
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 PriceLens/1.0';

const EXCHANGE_CATEGORIES = [
  { type: 'Currency', label: 'Валюта' },
  { type: 'Fragments', label: 'Фрагменты' },
  { type: 'Essences', label: 'Эссенции' },
  { type: 'Runes', label: 'Руны' },
  { type: 'SoulCores', label: 'Ядра душ' },
  { type: 'Expedition', label: 'Экспедиция' },
  { type: 'Ritual', label: 'Ритуал' },
  { type: 'Delirium', label: 'Делириум' },
  { type: 'Breach', label: 'Разлом' },
  { type: 'Abyss', label: 'Бездна' },
  { type: 'UncutGems', label: 'Неогранённые камни' },
];

const UNIQUE_CATEGORIES = [
  { type: 'UniqueWeapons', label: 'Уникальное оружие' },
  { type: 'UniqueArmours', label: 'Уникальная броня' },
  { type: 'UniqueAccessories', label: 'Уникальные аксессуары' },
  { type: 'UniqueJewels', label: 'Уникальные самоцветы' },
  { type: 'UniqueFlasks', label: 'Уникальные фляги' },
  { type: 'UniqueCharms', label: 'Уникальные обереги' },
  { type: 'UniqueTablets', label: 'Уникальные скрижали' },
];

class ProviderError extends Error {
  constructor(message, { code = 'PROVIDER_ERROR', status = null, retryAfterMs = null } = {}) {
    super(message);
    this.name = 'ProviderError';
    this.code = code;
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function createPoeNinjaProvider(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 20000;
  const retries = options.retries ?? 2;
  const retryDelayMs = options.retryDelayMs ?? 1200;
  const baseUrl = options.baseUrl || API_BASE;

  async function requestJson(url) {
    let lastError = null;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const response = await fetchImpl(url, {
          method: 'GET',
          headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (response.status === 429) {
          const retryAfter = Number(response.headers?.get?.('retry-after')) || null;
          const wait = retryAfter ? retryAfter * 1000 : retryDelayMs * (attempt + 2);
          if (attempt < retries) {
            await sleep(Math.min(wait, 15000));
            continue;
          }
          throw new ProviderError('poe.ninja временно ограничил частоту запросов', {
            code: 'RATE_LIMITED',
            status: 429,
            retryAfterMs: wait,
          });
        }
        if (!response.ok) {
          throw new ProviderError(`poe.ninja ответил кодом ${response.status}`, {
            code: response.status === 404 ? 'NOT_FOUND' : 'HTTP_ERROR',
            status: response.status,
          });
        }
        let data;
        try {
          data = await response.json();
        } catch {
          throw new ProviderError('poe.ninja вернул некорректный JSON', { code: 'BAD_JSON' });
        }
        return data;
      } catch (error) {
        lastError = error;
        const retryable =
          error instanceof ProviderError
            ? !['RATE_LIMITED', 'NOT_FOUND'].includes(error.code) && (error.status == null || error.status >= 500)
            : true;
        if (!retryable || attempt >= retries) break;
        await sleep(retryDelayMs * (attempt + 1));
      }
    }
    if (lastError instanceof ProviderError) throw lastError;
    const message = lastError && lastError.name === 'TimeoutError'
      ? 'Истекло время ожидания ответа poe.ninja'
      : 'Нет соединения с poe.ninja';
    throw new ProviderError(message, { code: lastError?.name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK' });
  }

  function economyUrl(path, query = {}) {
    const url = new URL(baseUrl + path);
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    }
    return url.toString();
  }

  async function fetchLeagues() {
    const data = await requestJson(economyUrl('/leagues'));
    if (!Array.isArray(data)) throw new ProviderError('Неожиданный формат списка лиг', { code: 'BAD_SHAPE' });
    return data
      .filter((entry) => entry && typeof entry.id === 'string' && typeof entry.name === 'string')
      .map((entry) => ({ id: entry.id, name: entry.name }));
  }

  async function fetchExchange(type, league) {
    const data = await requestJson(
      economyUrl('/exchange/current/overview', { league, type })
    );
    if (!data || typeof data !== 'object' || !data.core || !Array.isArray(data.lines)) {
      throw new ProviderError(`Неожиданный формат ответа exchange/${type}`, { code: 'BAD_SHAPE' });
    }
    return data;
  }

  async function fetchStash(type, league) {
    const data = await requestJson(
      economyUrl('/stash/current/item/overview', { league, type })
    );
    if (!data || typeof data !== 'object' || !data.core || !Array.isArray(data.lines)) {
      throw new ProviderError(`Неожиданный формат ответа stash/${type}`, { code: 'BAD_SHAPE' });
    }
    return data;
  }

  return { fetchLeagues, fetchExchange, fetchStash };
}

function asFinite(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function safeIcon(value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  return /^https:\/\/[\w.-]+\//i.test(trimmed) ? trimmed : '';
}

function trendOf(source, key) {
  const raw = source && source[key];
  if (!raw || typeof raw !== 'object') return null;
  const change = asFinite(raw.totalChange);
  return change;
}

/**
 * Преобразует ответ exchange в массив нормализованных котировок.
 * primaryValue выражен в divine (primary вакансии), объём — в той же валюте.
 */
function normalizeExchange(payload, meta, league, fetchedAt) {
  const itemsById = new Map();
  if (Array.isArray(payload.items)) {
    for (const item of payload.items) {
      if (item && item.id != null) itemsById.set(String(item.id), item);
    }
  }
  const quotes = [];
  for (const line of payload.lines) {
    if (!line || line.id == null) continue;
    const id = String(line.id);
    const info = itemsById.get(id) || {};
    const name = typeof info.name === 'string' ? info.name.trim() : '';
    const primaryValue = asFinite(line.primaryValue);
    if (!name || primaryValue == null || primaryValue < 0) continue;
    quotes.push({
      id: `x:${meta.type}:${id}`,
      apiId: id,
      kind: 'exchange',
      category: meta.type,
      categoryLabel: meta.label,
      name,
      baseType: '',
      rarity: 'currency',
      detailsId: typeof info.detailsId === 'string' ? info.detailsId : '',
      icon: safeIcon(info.image),
      primaryValue,
      volume: asFinite(line.volumePrimaryValue),
      listingCount: null,
      corrupted: false,
      trend: trendOf(line, 'sparkline'),
    });
  }
  const rates = {};
  if (payload.core && payload.core.rates && typeof payload.core.rates === 'object') {
    for (const [key, value] of Object.entries(payload.core.rates)) {
      const rate = asFinite(value);
      if (rate != null && rate > 0) rates[key] = rate;
    }
  }
  return {
    fetchedAt,
    league,
    primary: typeof payload.core?.primary === 'string' ? payload.core.primary : 'divine',
    rates,
    quotes,
  };
}

/**
 * Преобразует ответ stash/item overview (уникальные предметы) в котировки.
 */
function normalizeStash(payload, meta, league, fetchedAt) {
  const quotes = [];
  let fallbackId = 0;
  for (const line of payload.lines) {
    if (!line) continue;
    const name = typeof line.name === 'string' ? line.name.trim() : '';
    const primaryValue = asFinite(line.primaryValue);
    if (!name || primaryValue == null || primaryValue < 0) continue;
    fallbackId++;
    const baseType = typeof line.baseType === 'string' ? line.baseType.trim() : '';
    const rawId = line.id != null ? String(line.id) : `${name}:${baseType}:${fallbackId}`;
    quotes.push({
      id: `u:${meta.type}:${rawId}:${line.corrupted ? 'c' : 'n'}`,
      apiId: rawId,
      kind: 'unique',
      category: meta.type,
      categoryLabel: meta.label,
      name,
      baseType,
      rarity: 'unique',
      detailsId: typeof line.detailsId === 'string' ? line.detailsId : '',
      icon: safeIcon(line.icon),
      primaryValue,
      volume: null,
      listingCount: asFinite(line.listingCount),
      corrupted: Boolean(line.corrupted),
      trend: trendOf(line, 'sparkLine') ?? trendOf(line, 'sparkline'),
    });
  }
  return { fetchedAt, league, quotes };
}

module.exports = {
  API_BASE,
  EXCHANGE_CATEGORIES,
  UNIQUE_CATEGORIES,
  ProviderError,
  createPoeNinjaProvider,
  normalizeExchange,
  normalizeStash,
};
