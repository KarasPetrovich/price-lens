'use strict';

const fs = require('node:fs');
const path = require('node:path');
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
 *
 * Лимиты. Официальный API сообщает все окна в заголовках
 * `x-rate-limit-rules`, `x-rate-limit-<rule>` и `x-rate-limit-<rule>-state`.
 * Мы учитываем каждое окно (для поиска это 5/10 с, 15/60 с, 30/5 мин и
 * 600/6 ч), держим небольшой запас и добавляем секунду к окну, чтобы запрос
 * не попал на границу. Если ждать дольше maxWaitMs, запрос не отправляется:
 * сервис получает RATE_LIMITED с точным временем и может показать резервную
 * оценку вместо ожидания. После 429 блокировка запоминается до Retry-After
 * и сохраняется на диск, чтобы перезапуск приложения не усугубил ситуацию.
 */

const TRADE_BASE = 'https://www.pathofexile.com';
const TRADE_RU_BASE = 'https://ru.pathofexile.com';
const TRADE_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 PriceLens/1.6.0';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const DEFAULT_MAX_WAIT_MS = 4000;
const RATE_FUDGE_MS = 1000;
const MIN_WAIT_MS = 250;
const RATE_STATE_SCHEMA = 1;

// Запасные окна на случай, если сервер ещё не прислал заголовки. Значения
// уже с запасом (на один запрос меньше официальных).
const FALLBACK_LIMITS = {
  search: [
    { max: 4, windowMs: 10000 },
    { max: 13, windowMs: 60000 },
    { max: 28, windowMs: 300000 },
    { max: 580, windowMs: 21600000 },
  ],
  fetch: [
    { max: 10, windowMs: 4000 },
    { max: 14, windowMs: 12000 },
    { max: 45, windowMs: 300000 },
    { max: 950, windowMs: 21600000 },
  ],
};

function headerNumber(headers, name) {
  const raw = headers?.get?.(name);
  if (raw == null || raw === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

/** Разбирает `max:windowSec:penaltySec,...` из заголовка политики. */
function parseLimitList(raw) {
  const list = [];
  for (const part of String(raw || '').split(',')) {
    const [max, windowSec, penaltySec] = part.split(':').map(Number);
    if (!(max > 0) || !(windowSec > 0)) continue;
    list.push({
      max,
      windowMs: windowSec * 1000,
      penaltyMs: Number.isFinite(penaltySec) && penaltySec > 0 ? penaltySec * 1000 : 0,
    });
  }
  return list;
}

/** Разбирает `used:windowSec:activePenaltySec,...` из заголовка состояния. */
function parseStateList(raw) {
  const list = [];
  for (const part of String(raw || '').split(',')) {
    const [used, windowSec, penaltySec] = part.split(':').map(Number);
    if (!Number.isFinite(used)) continue;
    list.push({
      used: Math.max(0, used),
      windowMs: Number.isFinite(windowSec) && windowSec > 0 ? windowSec * 1000 : 0,
      penaltyMs: Number.isFinite(penaltySec) && penaltySec > 0 ? penaltySec * 1000 : 0,
    });
  }
  return list;
}

/**
 * Достаёт все правила лимитов из заголовков ответа Trade2.
 * Возвращает массив групп `{ rule, limits, states }`.
 */
function parseRateLimitHeaders(headers) {
  const rulesHeader = headers?.get?.('x-rate-limit-rules');
  if (!rulesHeader) return [];
  const groups = [];
  for (const rawRule of String(rulesHeader).split(',')) {
    const rule = rawRule.trim().toLowerCase();
    if (!rule) continue;
    const limits = parseLimitList(headers.get(`x-rate-limit-${rule}`));
    if (!limits.length) continue;
    groups.push({
      rule,
      limits,
      states: parseStateList(headers.get(`x-rate-limit-${rule}-state`)),
    });
  }
  return groups;
}

function statePenaltySeconds(stateHeader) {
  let longest = 0;
  for (const entry of parseStateList(stateHeader)) {
    if (entry.penaltyMs > longest) longest = entry.penaltyMs;
  }
  return longest;
}

function retryAfterMs(headers, fallbackMs) {
  const retryAfter = headerNumber(headers, 'retry-after');
  if (retryAfter != null) return retryAfter * 1000;
  let longest = 0;
  const rulesHeader = headers?.get?.('x-rate-limit-rules');
  const rules = rulesHeader
    ? String(rulesHeader)
        .split(',')
        .map((rule) => rule.trim().toLowerCase())
        .filter(Boolean)
    : ['ip'];
  if (!rules.includes('ip')) rules.push('ip');
  for (const rule of rules) {
    const penalty = statePenaltySeconds(headers?.get?.(`x-rate-limit-${rule}-state`));
    if (penalty > longest) longest = penalty;
  }
  return longest || fallbackMs;
}

function createPoeTradeProvider(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 20000;
  const retries = options.retries ?? 1;
  const retryDelayMs = options.retryDelayMs ?? 700;
  const maxRetryWaitMs = options.maxRetryWaitMs ?? 2600;
  const maxWaitMs = options.maxWaitMs ?? DEFAULT_MAX_WAIT_MS;
  const fudgeMs = options.fudgeMs ?? RATE_FUDGE_MS;
  const baseUrl = String(options.baseUrl || TRADE_BASE).replace(/\/+$/, '');
  const ruBaseUrl = String(options.ruBaseUrl || TRADE_RU_BASE).replace(/\/+$/, '');
  const now = options.now || Date.now;
  const sleepFn = options.sleep || sleep;
  const statePath = options.statePath || null;
  const usePacing = options.pace !== false;

  function fallbackRules(kind) {
    return FALLBACK_LIMITS[kind].map((rule) => ({ max: rule.max, windowMs: rule.windowMs, stamps: [] }));
  }

  function createLimiter(kind) {
    return {
      kind,
      rules: fallbackRules(kind),
      policyKey: '',
      blockedUntil: 0,
      penaltyUntil: 0,
    };
  }

  const limiters = {
    search: createLimiter('search'),
    fetch: createLimiter('fetch'),
  };

  function loadState() {
    if (!statePath) return;
    try {
      const saved = JSON.parse(fs.readFileSync(statePath, 'utf8'));
      if (!saved || saved.schema !== RATE_STATE_SCHEMA || !saved.limits || typeof saved.limits !== 'object') return;
      const current = now();
      for (const kind of ['search', 'fetch']) {
        const blockedUntil = Number(saved.limits[kind]?.blockedUntil) || 0;
        if (blockedUntil > current) limiters[kind].blockedUntil = blockedUntil;
      }
    } catch {
      /* файла состояния ещё нет или он повреждён */
    }
  }

  function saveState() {
    if (!statePath) return;
    try {
      fs.mkdirSync(path.dirname(statePath), { recursive: true });
      const payload = {
        schema: RATE_STATE_SCHEMA,
        savedAt: new Date(now()).toISOString(),
        limits: {
          search: { blockedUntil: limiters.search.blockedUntil || 0 },
          fetch: { blockedUntil: limiters.fetch.blockedUntil || 0 },
        },
      };
      const tmp = `${statePath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(payload), 'utf8');
      fs.renameSync(tmp, statePath);
    } catch {
      /* состояние лимитов не должно ломать запрос */
    }
  }

  loadState();

  function hostFor(lang) {
    return lang === 'ru' ? ruBaseUrl : baseUrl;
  }

  /**
   * Синхронизирует локальные окна с заголовками сервера. Сервер видит и чужие
   * запросы с этого IP, поэтому недостающие до state.used запросы добавляются
   * как «фантомные»: они занимают окно так же, как реальные.
   */
  function syncFromHeaders(kind, headers, nowMs) {
    const groups = parseRateLimitHeaders(headers);
    if (!groups.length) return;
    const limiter = limiters[kind];
    const flat = [];
    for (const group of groups) {
      for (let index = 0; index < group.limits.length; index++) {
        const limit = group.limits[index];
        const state = group.states[index];
        flat.push({
          // Один запрос оставляем в запасе к официальному лимиту.
          max: Math.max(1, limit.max - 1),
          windowMs: limit.windowMs + fudgeMs,
          serverUsed: state?.used ?? 0,
          activePenaltyMs: state?.penaltyMs ?? 0,
        });
      }
    }
    if (!flat.length) return;
    const policyKey = flat.map((rule) => `${rule.max}:${rule.windowMs}`).join(',');
    if (limiter.policyKey !== policyKey) {
      limiter.rules = flat.map((rule) => ({ max: rule.max, windowMs: rule.windowMs, stamps: [] }));
      limiter.policyKey = policyKey;
    } else {
      for (let index = 0; index < flat.length; index++) {
        limiter.rules[index].max = flat[index].max;
        limiter.rules[index].windowMs = flat[index].windowMs;
      }
    }
    for (let index = 0; index < flat.length; index++) {
      const rule = limiter.rules[index];
      const meta = flat[index];
      rule.stamps = rule.stamps.filter((stamp) => nowMs - stamp < rule.windowMs);
      const phantomCount = Math.min(meta.serverUsed, rule.max + 1) - rule.stamps.length;
      if (phantomCount > 0) {
        for (let count = 0; count < phantomCount; count++) rule.stamps.push(nowMs);
        rule.stamps.sort((a, b) => a - b);
      }
      if (meta.activePenaltyMs > 0) {
        limiter.penaltyUntil = Math.max(limiter.penaltyUntil, nowMs + meta.activePenaltyMs);
      }
    }
  }

  function blockedError(retryMs) {
    return new ProviderError('Официальная торговля временно ограничила частоту запросов', {
      code: 'RATE_LIMITED',
      status: 429,
      retryAfterMs: Math.max(1, Math.round(retryMs)),
    });
  }

  function assertNotBlocked(kind) {
    const limiter = limiters[kind];
    const current = now();
    const blockedUntil = Math.max(limiter.blockedUntil || 0, limiter.penaltyUntil || 0);
    if (blockedUntil > current) throw blockedError(blockedUntil - current);
  }

  /**
   * Ждёт короткое окно (не дольше maxWaitMs) или сообщает RATE_LIMITED с
   * оставшимся временем. Запрос, который не отправлен, не расходует лимит.
   */
  async function waitForSlot(kind) {
    if (!kind) return;
    assertNotBlocked(kind);
    if (!usePacing) return;
    const limiter = limiters[kind];
    for (let guard = 0; guard < 4; guard++) {
      assertNotBlocked(kind);
      const current = now();
      let wait = 0;
      for (const rule of limiter.rules) {
        rule.stamps = rule.stamps.filter((stamp) => current - stamp < rule.windowMs);
        if (rule.stamps.length >= rule.max) {
          wait = Math.max(wait, rule.stamps[0] + rule.windowMs - current);
        }
      }
      if (wait <= 0) {
        for (const rule of limiter.rules) rule.stamps.push(current);
        return;
      }
      if (wait > maxWaitMs) throw blockedError(wait);
      await sleepFn(wait + 20);
    }
    throw blockedError(limiter.rules[0]?.windowMs || 5000);
  }

  async function requestJson(url, { method = 'GET', body = null, kind = 'fetch', lang = 'en' } = {}) {
    const paceKind = kind === 'search' ? 'search' : kind === 'fetch' ? 'fetch' : null;
    let lastError = null;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        if (paceKind) await waitForSlot(paceKind);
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
        if (paceKind) syncFromHeaders(paceKind, response.headers, now());
        if (response.status === 429) {
          const wait = Math.max(MIN_WAIT_MS, retryAfterMs(response.headers, retryDelayMs * (attempt + 2)));
          if (attempt < retries && wait <= maxRetryWaitMs) {
            await sleepFn(wait);
            continue;
          }
          if (paceKind) {
            const limiter = limiters[paceKind];
            limiter.blockedUntil = Math.max(limiter.blockedUntil || 0, now() + wait);
            saveState();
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
        await sleepFn(retryDelayMs * (attempt + 1));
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

  /**
   * Сколько запросов данного вида можно отправить прямо сейчас. Используется
   * сервисом, чтобы заранее выбрать быстрый режим или резервную оценку.
   */
  function availability(kind = 'search') {
    const limiter = limiters[kind] || limiters.search;
    const current = now();
    const blockedUntil = Math.max(limiter.blockedUntil || 0, limiter.penaltyUntil || 0);
    if (blockedUntil > current) {
      return { blocked: true, available: 0, retryAfterMs: Math.max(1, Math.round(blockedUntil - current)) };
    }
    let available = Infinity;
    let retryAfter = 0;
    for (const rule of limiter.rules) {
      rule.stamps = rule.stamps.filter((stamp) => current - stamp < rule.windowMs);
      const free = Math.max(0, rule.max - rule.stamps.length);
      available = Math.min(available, free);
      if (rule.stamps.length >= rule.max) {
        retryAfter = Math.max(retryAfter, rule.stamps[0] + rule.windowMs - current);
      }
    }
    if (!Number.isFinite(available)) available = 0;
    return {
      blocked: false,
      available: Math.max(0, available),
      retryAfterMs: Math.max(0, Math.round(retryAfter)),
    };
  }

  return { fetchStats, fetchItems, search, fetchListings, hostFor, availability };
}

module.exports = {
  TRADE_BASE,
  TRADE_RU_BASE,
  TRADE_USER_AGENT,
  DEFAULT_MAX_WAIT_MS,
  createPoeTradeProvider,
  retryAfterMs,
  parseRateLimitHeaders,
};
