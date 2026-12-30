'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPoeTradeProvider, retryAfterMs, parseRateLimitHeaders } = require('../src/core/providers/poe-trade');

function jsonResponse(status, data, headers = {}) {
  const map = new Map(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), String(value)]));
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => map.get(String(name).toLowerCase()) ?? null },
    async text() {
      return JSON.stringify(data);
    },
  };
}

function makeFetch(handler) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    return handler(url, options, calls.length);
  };
  fetchImpl.calls = calls;
  return fetchImpl;
}

test('retryAfterMs читает Retry-After и состояние rate-limit', () => {
  assert.equal(retryAfterMs({ get: (name) => (name === 'retry-after' ? '3' : null) }, 1000), 3000);
  assert.equal(retryAfterMs({ get: (name) => (name === 'x-rate-limit-ip-state' ? '5:5:12' : null) }, 1000), 12000);
  assert.equal(retryAfterMs({ get: () => null }, 777), 777);
});

test('провайдер Trade2 использует нужный хост, заголовки и JSON-тело поиска', async () => {
  const fetchImpl = makeFetch((url, options) => {
    if (url.endsWith('/api/trade2/data/stats')) return jsonResponse(200, { result: [{ id: 'explicit', entries: [] }] });
    if (url.endsWith('/api/trade2/data/items')) return jsonResponse(200, { result: [{ id: 'weapon', entries: [] }] });
    if (url.includes('/api/trade2/search/poe2/')) {
      return jsonResponse(200, { id: 'query-id', total: 1, result: ['listing-1'] });
    }
    if (url.includes('/api/trade2/fetch/')) return jsonResponse(200, { result: [{ id: 'listing-1' }] });
    return jsonResponse(404, {});
  });
  const provider = createPoeTradeProvider({ fetchImpl, pace: false, retries: 0 });

  const stats = await provider.fetchStats('ru');
  assert.equal(stats.result.length, 1);
  assert.equal(fetchImpl.calls[0].url, 'https://ru.pathofexile.com/api/trade2/data/stats');
  assert.match(fetchImpl.calls[0].options.headers['User-Agent'], /PriceLens/);

  await provider.fetchItems('en');
  assert.equal(fetchImpl.calls[1].url, 'https://www.pathofexile.com/api/trade2/data/items');

  const payload = { query: { status: { option: 'online' }, type: 'Алый амулет' }, sort: { price: 'asc' } };
  const search = await provider.search('Лига с пробелом', payload, 'ru');
  assert.equal(search.id, 'query-id');
  const searchCall = fetchImpl.calls[2];
  assert.equal(
    searchCall.url,
    'https://ru.pathofexile.com/api/trade2/search/poe2/%D0%9B%D0%B8%D0%B3%D0%B0%20%D1%81%20%D0%BF%D1%80%D0%BE%D0%B1%D0%B5%D0%BB%D0%BE%D0%BC'
  );
  assert.equal(searchCall.options.method, 'POST');
  assert.equal(searchCall.options.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(searchCall.options.body), payload);

  const fetched = await provider.fetchListings(['a', 'b'], 'query/id', 'en');
  assert.equal(fetched.result.length, 1);
  assert.match(fetchImpl.calls[3].url, /\/api\/trade2\/fetch\/a,b\?query=query%2Fid&realm=poe2$/);
  await assert.rejects(() => provider.fetchListings(new Array(11).fill('a'), 'q', 'en'), /не более 10/);
});

test('провайдер Trade2 повторяет временную ошибку сервера и возвращает данные', async () => {
  const fetchImpl = makeFetch((_url, _options, index) => {
    if (index === 1) return jsonResponse(503, { message: 'temporary' });
    return jsonResponse(200, { id: 'ok', total: 0, result: [] });
  });
  const provider = createPoeTradeProvider({ fetchImpl, pace: false, retries: 1, retryDelayMs: 0 });
  const result = await provider.search('Test League', { query: {} }, 'en');
  assert.equal(result.id, 'ok');
  assert.equal(fetchImpl.calls.length, 2);
});

test('429 без короткого ожидания возвращает RATE_LIMITED с retryAfterMs', async () => {
  const fetchImpl = makeFetch(() => jsonResponse(429, { error: { message: 'slow down' } }, { 'retry-after': '7' }));
  const provider = createPoeTradeProvider({ fetchImpl, pace: false, retries: 2, maxRetryWaitMs: 100, retryDelayMs: 0 });
  await assert.rejects(
    () => provider.search('Test League', { query: {} }, 'en'),
    (error) => error.code === 'RATE_LIMITED' && error.status === 429 && error.retryAfterMs === 7000
  );
  assert.equal(fetchImpl.calls.length, 1);
});

test('ошибка JSON внутри успешного ответа Trade2 распознаётся как UNKNOWN_BASE', async () => {
  const fetchImpl = makeFetch(() => jsonResponse(200, { error: { code: 2, message: 'Unknown item base type' } }));
  const provider = createPoeTradeProvider({ fetchImpl, pace: false, retries: 0 });
  await assert.rejects(
    () => provider.search('Test League', { query: { type: 'No Such Base' } }, 'en'),
    (error) => error.code === 'UNKNOWN_BASE' && /Unknown item base type/.test(error.message)
  );
});

test('сетевая ошибка и таймаут Trade2 преобразуются в NETWORK/TIMEOUT', async () => {
  const networkFetch = async () => {
    throw new TypeError('fetch failed');
  };
  const network = createPoeTradeProvider({ fetchImpl: networkFetch, pace: false, retries: 0 });
  await assert.rejects(() => network.fetchStats('en'), (error) => error.code === 'NETWORK');

  const timeoutFetch = async () => {
    const error = new Error('timed out');
    error.name = 'TimeoutError';
    throw error;
  };
  const timeout = createPoeTradeProvider({ fetchImpl: timeoutFetch, pace: false, retries: 0 });
  await assert.rejects(() => timeout.fetchStats('en'), (error) => error.code === 'TIMEOUT');
});

const SEARCH_HEADERS = {
  'x-rate-limit-rules': 'Ip',
  'x-rate-limit-ip': '5:10:60,15:60:300,30:300:1800,600:21600:3600',
  'x-rate-limit-ip-state': '1:10:0,1:60:0,1:300:0,1:21600:0',
};

test('заголовки Trade2 задают все окна поиска и не дают превысить лимит', async () => {
  let clock = 0;
  const sleeps = [];
  const fetchImpl = makeFetch(() => jsonResponse(200, { id: 'q', total: 0, result: [] }, SEARCH_HEADERS));
  const provider = createPoeTradeProvider({
    fetchImpl,
    pace: true,
    retries: 0,
    maxWaitMs: 4000,
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
  });
  for (let index = 0; index < 4; index++) await provider.search('Test League', { query: {} }, 'en');
  assert.equal(fetchImpl.calls.length, 4, 'четыре поиска в окне 10 секунд разрешены');
  const before = provider.availability('search');
  assert.equal(before.available, 0);
  assert.ok(before.retryAfterMs >= 10000);
  await assert.rejects(
    () => provider.search('Test League', { query: {} }, 'en'),
    (error) => error.code === 'RATE_LIMITED' && error.retryAfterMs >= 10000
  );
  assert.equal(fetchImpl.calls.length, 4, 'пятый запрос не отправлен и не тратит лимит');
  assert.equal(sleeps.length, 0, 'ожидание дольше maxWaitMs не выполняется');
});

test('короткое ожидание по заголовкам выдерживается, следующий запрос уходит', async () => {
  let clock = 0;
  const sleeps = [];
  const fetchImpl = makeFetch(() =>
    jsonResponse(200, { id: 'q', total: 0, result: [] }, {
      'x-rate-limit-rules': 'Ip',
      'x-rate-limit-ip': '2:10:60',
      'x-rate-limit-ip-state': '1:10:0',
    })
  );
  const provider = createPoeTradeProvider({
    fetchImpl,
    pace: true,
    retries: 0,
    maxWaitMs: 12000,
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
  });
  await provider.search('Test League', { query: {} }, 'en');
  await provider.search('Test League', { query: {} }, 'en');
  assert.equal(fetchImpl.calls.length, 2);
  assert.equal(sleeps.length, 1);
  assert.ok(sleeps[0] >= 11000, 'окно + секунда запаса');
  assert.ok(clock >= 11000);
});

test('состояние сервера учитывает чужие запросы с того же IP', async () => {
  const fetchImpl = makeFetch(() =>
    jsonResponse(200, { id: 'q', total: 0, result: [] }, {
      'x-rate-limit-rules': 'Ip',
      'x-rate-limit-ip': '5:10:60',
      'x-rate-limit-ip-state': '4:10:0',
    })
  );
  const provider = createPoeTradeProvider({ fetchImpl, pace: true, retries: 0, maxWaitMs: 4000, now: () => 0 });
  await provider.search('Test League', { query: {} }, 'en');
  const status = provider.availability('search');
  assert.equal(status.available, 0, 'сервер сообщил о четырёх запросах в окне — пятый не отправляется');
  assert.ok(status.retryAfterMs >= 10000);
});

test('отдельные окна fetch ограничивают загрузку предложений', async () => {
  const fetchImpl = makeFetch(() =>
    jsonResponse(200, { result: [] }, {
      'x-rate-limit-rules': 'Ip',
      'x-rate-limit-ip': '2:4:10',
      'x-rate-limit-ip-state': '1:4:0',
    })
  );
  const provider = createPoeTradeProvider({ fetchImpl, pace: true, retries: 0, maxWaitMs: 4000, now: () => 0 });
  await provider.fetchListings(['a'], 'query-id', 'en');
  await assert.rejects(
    () => provider.fetchListings(['b'], 'query-id', 'en'),
    (error) => error.code === 'RATE_LIMITED' && error.retryAfterMs >= 4000
  );
  assert.equal(fetchImpl.calls.length, 1);
});

test('429 с Retry-After 600 блокирует повторы и переживает перезапуск', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'price-lens-rate-'));
  const statePath = path.join(dir, 'trade-rate-limit.json');
  let clock = 1000000;
  try {
    const limitedFetch = makeFetch(() =>
      jsonResponse(429, { error: { code: 3, message: 'Rate limit exceeded' } }, { 'retry-after': '600' })
    );
    const first = createPoeTradeProvider({ fetchImpl: limitedFetch, pace: false, retries: 0, statePath, now: () => clock });
    await assert.rejects(
      () => first.search('Test League', { query: {} }, 'en'),
      (error) => error.code === 'RATE_LIMITED' && error.retryAfterMs === 600000
    );
    await assert.rejects(
      () => first.search('Test League', { query: {} }, 'en'),
      (error) => error.code === 'RATE_LIMITED' && error.retryAfterMs > 0 && error.retryAfterMs <= 600000
    );
    assert.equal(limitedFetch.calls.length, 1, 'повторный запрос не ушёл в сеть');

    const saved = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    assert.equal(saved.schema, 1);
    assert.ok(saved.limits.search.blockedUntil > clock);

    // «Перезапуск»: новый провайдер читает блокировку с диска и не тревожит API.
    const afterRestartFetch = makeFetch(() => jsonResponse(200, { id: 'q', total: 0, result: [] }, SEARCH_HEADERS));
    const restarted = createPoeTradeProvider({
      fetchImpl: afterRestartFetch,
      pace: false,
      retries: 0,
      statePath,
      now: () => clock + 1000,
    });
    await assert.rejects(
      () => restarted.search('Test League', { query: {} }, 'en'),
      (error) => error.code === 'RATE_LIMITED' && error.retryAfterMs > 0
    );
    assert.equal(afterRestartFetch.calls.length, 0);

    clock += 600001;
    const restored = createPoeTradeProvider({
      fetchImpl: afterRestartFetch,
      pace: false,
      retries: 0,
      statePath,
      now: () => clock,
    });
    const result = await restored.search('Test League', { query: {} }, 'en');
    assert.equal(result.id, 'q');
    assert.equal(afterRestartFetch.calls.length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('parseRateLimitHeaders разбирает правила и состояния нескольких правил', () => {
  const groups = parseRateLimitHeaders({
    get: (name) =>
      ({
        'x-rate-limit-rules': 'Ip,Account',
        'x-rate-limit-ip': '5:10:60,15:60:300',
        'x-rate-limit-ip-state': '2:10:0,3:60:0',
        'x-rate-limit-account': '10:60:300',
        'x-rate-limit-account-state': '1:60:0',
      })[String(name).toLowerCase()] ?? null,
  });
  assert.equal(groups.length, 2);
  assert.equal(groups[0].rule, 'ip');
  assert.deepEqual(groups[0].limits.map((rule) => [rule.max, rule.windowMs, rule.penaltyMs]), [
    [5, 10000, 60000],
    [15, 60000, 300000],
  ]);
  assert.deepEqual(groups[0].states.map((state) => state.used), [2, 3]);
  assert.equal(groups[1].rule, 'account');
  assert.equal(groups[1].limits[0].max, 10);
});
