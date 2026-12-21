'use strict';

const { ProviderError } = require('./poe-ninja');

/**
 * Минимальный клиент официального Trade2 API Path of Exile 2.
 *
 * Эндпоинты:
 *   GET  {host}/api/trade2/data/stats
 *   GET  {host}/api/trade2/data/items
 *   POST {host}/api/trade2/search/poe2/{league}
 *   GET  {host}/api/trade2/fetch/{ids}?query={id}&realm=poe2
 *
 * Для русских предметов используется ru.pathofexile.com: он принимает
 * локализованные базовые типы и возвращает локализованные описания модов.
 * Английские предметы идут через www.pathofexile.com.
 */

const TRADE_BASE = 'https://www.pathofexile.com';
const TRADE_RU_BASE = 'https://ru.pathofexile.com';
const TRADE_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 PriceLens/1.3.0';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function headerNumber(headers, name) {
  const raw = headers?.get?.(name);
  if (raw == null || raw === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

function retryAfterMs(headers, fallbackMs) {
  const retryAfter = headerNumber(headers, 'retry-after');
  if (retryAfter != null) return retryAfter * 1000;
  const state = String(headers?.get?.('x-rate-limit-ip-state') || '');
  let longest = 0;
  for (const part of state.split(',')) {
    const [used, limit, penalty] = part.split(':').map(Number);
    if (Number.isFinite(used) && Number.isFinite(limit) && Number.isFinite(penalty) && used >= limit) {
      longest = Math.max(longest, penalty * 1000);
    }
  }
  return longest || fallbackMs;
}

function createPoeTradeProvider(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 20000;
  const retries = options.retries ?? 1;
  const retryDelayMs = options.retryDelayMs ?? 700;
  const maxRetryWaitMs = options.maxRetryWaitMs ?? 2600;
  const baseUrl = String(options.baseUrl || TRADE_BASE).replace(/\/+$/, '');
  const ruBaseUrl = String(options.ruBaseUrl || TRADE_RU_BASE).replace(/\/+$/, '');
  const now = options.now || Date.now;
  const usePacing = options.pace !== false;
  const searchTimestamps = [];
  const windows = [
    { ms: 10000, limit: 4 },
    { ms: 60000, limit: 13 },
  ];

  function hostFor(lang) {
    return lang === 'ru' ? ruBaseUrl : baseUrl;
  }

  async function waitForSearchSlot() {
    if (!usePacing) return;
    // Официальный лимит поиска — 5 запросов / 10 секунд и 15 / минуту.
    // Держим небольшой запас и не ждём дольше 4 секунд: лучше честно
    // показать пользователю, что торговля просит подождать.
    for (let guard = 0; guard < 2; guard++) {
      const current = now();
      while (searchTimestamps.length && current - searchTimestamps[0] >= 60000) searchTimestamps.shift();
      let wait = 0;
      for (const window of windows) {
        const inWindow = searchTimestamps.filter((time) => current - time < window.ms);
        if (inWindow.length >= window.limit) {
          wait = Math.max(wait, inWindow[0] + window.ms - current);
        }
      }
      if (wait <= 0) return;
      if (wait > 4000) {
        throw new ProviderError('Официальная торговля временно ограничила частоту поисковых запросов', {
          code: 'RATE_LIMITED',
          status: 429,
          retryAfterMs: Math.round(wait),
        });
      }
      await sleep(wait + 20);
    }
  }

  async function requestJson(url, { method = 'GET', body = null, kind = 'fetch', lang = 'en' } = {}) {
    let lastError = null;
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (kind === 'search') await waitForSearchSlot();
      if (kind === 'search') searchTimestamps.push(now());
      try {
        const headers = {
          Accept: 'application/json',
          'User-Agent': TRADE_USER_AGENT,
        };
        if (body != null) headers['Content-Type'] = 'application/json';
        const response = await fetchImpl(url, {
          method,
          headers,
          body: body != null ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (response.status === 429) {
          const wait = Math.max(250, retryAfterMs(response.headers, retryDelayMs * (attempt + 2)));
          if (attempt < retries && wait <= maxRetryWaitMs) {
            await sleep(wait);
            continue;
          }
          throw new ProviderError('Официальная торговля временно ограничила частоту запросов', {
            code: 'RATE_LIMITED',
            status: 429,
            retryAfterMs: Math.round(wait),
          });
        }
        let data = null;
        const text = await response.text();
        if (text) {
          try {
            data = JSON.parse(text);
          } catch {
            if (response.ok) {
              throw new ProviderError('Официальная торговля вернула некорректный JSON', { code: 'BAD_JSON' });
            }
          }
        }
        if (!response.ok) {
          const tradeMessage = data?.error?.message || data?.message || '';
          const status = response.status;
          throw new ProviderError(
            tradeMessage ? `Официальная торговля: ${String(tradeMessage).slice(0, 200)}` : `Официальная торговля ответила кодом ${status}`,
            {
              code: status === 400 ? 'BAD_REQUEST' : status === 403 ? 'FORBIDDEN' : status >= 500 ? 'HTTP_ERROR' : 'TRADE_ERROR',
              status,
            }
          );
        }
        if (data && data.error) {
          const message = data.error.message || 'Не удалось выполнить запрос к официальной торговле';
          throw new ProviderError(`Официальная торговля: ${String(message).slice(0, 220)}`, {
            code: data.error.code === 2 && /unknown item/i.test(message) ? 'UNKNOWN_BASE' : 'TRADE_ERROR',
            status: 200,
          });
        }
        if (data == null) {
          throw new ProviderError('Официальная торговля вернула пустой ответ', { code: 'BAD_JSON' });
        }
        return data;
      } catch (error) {
        lastError = error;
        const retryable =
          error instanceof ProviderError
            ? !['RATE_LIMITED', 'BAD_REQUEST', 'UNKNOWN_BASE', 'FORBIDDEN'].includes(error.code) &&
              (error.status == null || error.status >= 500)
            : true;
        if (!retryable || attempt >= retries) break;
        await sleep(retryDelayMs * (attempt + 1));
      }
    }
    if (lastError instanceof ProviderError) throw lastError;
    const timedOut = lastError && (lastError.name === 'TimeoutError' || lastError.name === 'AbortError');
    throw new ProviderError(
      timedOut ? 'Истекло время ожидания ответа официальной торговли' : 'Нет соединения с официальной торговлей Path of Exile 2',
      { code: timedOut ? 'TIMEOUT' : 'NETWORK' }
    );
  }

  async function fetchStats(lang = 'en') {
    const data = await requestJson(`${hostFor(lang)}/api/trade2/data/stats`, { kind: 'meta', lang });
    if (!Array.isArray(data.result) || data.result.length === 0) {
      throw new ProviderError('Официальная торговля вернула пустой справочник статов', { code: 'BAD_SHAPE' });
    }
    return data;
  }

  async function fetchItems(lang = 'en') {
    const data = await requestJson(`${hostFor(lang)}/api/trade2/data/items`, { kind: 'meta', lang });
    if (!Array.isArray(data.result) || data.result.length === 0) {
      throw new ProviderError('Официальная торговля вернула пустой справочник базовых типов', { code: 'BAD_SHAPE' });
    }
    return data;
  }

  async function search(league, payload, lang = 'en') {
    if (!league) throw new ProviderError('Не выбрана лига для поиска в торговле', { code: 'NO_LEAGUE' });
    const url = `${hostFor(lang)}/api/trade2/search/poe2/${encodeURIComponent(league)}`;
    const data = await requestJson(url, { method: 'POST', body: payload, kind: 'search', lang });
    if (typeof data.id !== 'string' || !Array.isArray(data.result)) {
      throw new ProviderError('Официальная торговля вернула неожиданный ответ поиска', { code: 'BAD_SHAPE' });
    }
    return data;
  }

  async function fetchListings(ids, queryId, lang = 'en') {
    if (!Array.isArray(ids) || ids.length === 0) return { result: [] };
    if (ids.length > 10) throw new ProviderError('Trade2 fetch принимает не более 10 id за запрос', { code: 'BAD_REQUEST' });
    const url =
      `${hostFor(lang)}/api/trade2/fetch/${ids.map(encodeURIComponent).join(',')}` +
      `?query=${encodeURIComponent(queryId)}&realm=poe2`;
    const data = await requestJson(url, { kind: 'fetch', lang });
    if (!Array.isArray(data.result)) {
      throw new ProviderError('Официальная торговля вернула неожиданный список предложений', { code: 'BAD_SHAPE' });
    }
    return data;
  }

  return { fetchStats, fetchItems, search, fetchListings, hostFor };
}

module.exports = {
  TRADE_BASE,
  TRADE_RU_BASE,
  TRADE_USER_AGENT,
  createPoeTradeProvider,
  retryAfterMs,
};
