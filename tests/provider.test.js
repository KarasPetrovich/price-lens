'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createPoeNinjaProvider,
  normalizeExchange,
  normalizeStash,
  EXCHANGE_CATEGORIES,
  UNIQUE_CATEGORIES,
  ProviderError,
} = require('../src/core/providers/poe-ninja');

const exchangePayload = {
  core: { primary: 'divine', secondary: 'chaos', rates: { exalted: 334.1, chaos: 25.33, broken: 'n/a' } },
  items: [
    { id: 'divine', name: 'Divine Orb', image: 'https://assets.poe.ninja/divine.webp', category: 'Currency', detailsId: 'divine-orb' },
    { id: 'exalted', name: 'Exalted Orb', image: 'javascript:alert(1)', category: 'Currency' },
    { id: 'bad', name: '', image: 'https://x/y.png' },
  ],
  lines: [
    { id: 'divine', primaryValue: 1, volumePrimaryValue: 252810, sparkline: { totalChange: 19.62 } },
    { id: 'exalted', primaryValue: 0.002993, volumePrimaryValue: 16849, sparkline: { totalChange: -65.7 } },
    { id: 'missing-meta', primaryValue: 5, volumePrimaryValue: 1 },
    { id: 'bad', primaryValue: 'not-a-number' },
  ],
};

test('normalizeExchange преобразует ответ в безопасные котировки', () => {
  const meta = { type: 'Currency', label: 'Валюта' };
  const normalized = normalizeExchange(exchangePayload, meta, 'Test League', '2026-12-20T20:00:00.000Z');
  assert.equal(normalized.fetchedAt, '2026-12-20T20:00:00.000Z');
  assert.equal(normalized.league, 'Test League');
  assert.equal(normalized.primary, 'divine');
  assert.deepEqual(normalized.rates, { exalted: 334.1, chaos: 25.33 });
  assert.equal(normalized.quotes.length, 2);
  const divine = normalized.quotes[0];
  assert.deepEqual(divine, {
    id: 'x:Currency:divine',
    apiId: 'divine',
    kind: 'exchange',
    category: 'Currency',
    categoryLabel: 'Валюта',
    name: 'Divine Orb',
    baseType: '',
    rarity: 'currency',
    detailsId: 'divine-orb',
    icon: 'https://assets.poe.ninja/divine.webp',
    primaryValue: 1,
    volume: 252810,
    listingCount: null,
    corrupted: false,
    trend: 19.62,
  });
  const exalted = normalized.quotes[1];
  assert.equal(exalted.icon, '', 'небезопасные URL отбрасываются');
  assert.equal(exalted.trend, -65.7);
  assert.equal(exalted.primaryValue, 0.002993);
});

test('normalizeStash сохраняет базу, предложения, осквернение и тренд', () => {
  const payload = {
    core: { primary: 'divine' },
    lines: [
      {
        id: 729,
        name: "Runeseeker's Call",
        baseType: 'Runic Fork',
        primaryValue: 240,
        icon: 'https://web.poecdn.com/icon.png',
        listingCount: 24,
        corrupted: false,
        detailsId: 'runeseekers-call-runic-fork',
        sparkLine: { totalChange: 72.6 },
      },
      { id: 730, name: 'Broken', baseType: 'X', primaryValue: -1 },
      { id: 731, name: '', baseType: 'X', primaryValue: 3 },
      { name: 'No id', baseType: 'Y', primaryValue: 0.5, listingCount: 1, corrupted: true, sparkline: { totalChange: -4 } },
    ],
  };
  const normalized = normalizeStash(payload, { type: 'UniqueWeapons', label: 'Уникальное оружие' }, 'Test League', '2026-12-20T20:00:00.000Z');
  assert.equal(normalized.quotes.length, 2);
  const first = normalized.quotes[0];
  assert.equal(first.id, 'u:UniqueWeapons:729:n');
  assert.equal(first.kind, 'unique');
  assert.equal(first.rarity, 'unique');
  assert.equal(first.baseType, 'Runic Fork');
  assert.equal(first.listingCount, 24);
  assert.equal(first.trend, 72.6);
  assert.equal(first.primaryValue, 240);
  const auto = normalized.quotes[1];
  assert.ok(auto.id.startsWith('u:UniqueWeapons:'));
  assert.equal(auto.corrupted, true);
  assert.equal(auto.trend, -4);
  assert.equal(auto.icon, '');
});

test('списки категорий покрывают исследованный публичный API', () => {
  assert.deepEqual(
    EXCHANGE_CATEGORIES.map((c) => c.type),
    ['Currency', 'Fragments', 'Essences', 'Runes', 'SoulCores', 'Expedition', 'Ritual', 'Delirium', 'Breach', 'Abyss', 'UncutGems']
  );
  assert.deepEqual(
    UNIQUE_CATEGORIES.map((c) => c.type),
    ['UniqueWeapons', 'UniqueArmours', 'UniqueAccessories', 'UniqueJewels', 'UniqueFlasks', 'UniqueCharms', 'UniqueTablets']
  );
  for (const meta of [...EXCHANGE_CATEGORIES, ...UNIQUE_CATEGORIES]) {
    assert.ok(meta.label.length > 2);
  }
});

test('провайдер кодирует лигу и тип, шлёт заголовки и возвращает JSON', async () => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ core: {}, lines: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const provider = createPoeNinjaProvider({ fetchImpl: fakeFetch, retries: 0 });
  await provider.fetchExchange('Runes', 'Conquerors of Wraeclast');
  await provider.fetchStash('UniqueWeapons', 'Hardcore Standard');
  assert.equal(calls.length, 2);
  assert.equal(new URL(calls[0].url).searchParams.get('league'), 'Conquerors of Wraeclast');
  assert.equal(new URL(calls[0].url).searchParams.get('type'), 'Runes');
  assert.match(calls[0].url, /\/exchange\/current\/overview\?/);
  assert.equal(new URL(calls[1].url).searchParams.get('league'), 'Hardcore Standard');
  assert.match(calls[1].url, /\/stash\/current\/item\/overview\?/);
  assert.equal(calls[0].init.headers.Accept, 'application/json');
  assert.match(calls[0].init.headers['User-Agent'], /PriceLens/);
});

test('провайдер повторяет запрос после временной ошибки сервера', async () => {
  let attempts = 0;
  const fakeFetch = async () => {
    attempts++;
    if (attempts === 1) return new Response('oops', { status: 503 });
    return new Response(JSON.stringify({ core: {}, lines: [], items: [] }), { status: 200 });
  };
  const provider = createPoeNinjaProvider({ fetchImpl: fakeFetch, retries: 2, retryDelayMs: 1 });
  const data = await provider.fetchExchange('Currency', 'Standard');
  assert.equal(attempts, 2);
  assert.deepEqual(data.lines, []);
});

test('провайдер сообщает об ошибке 404 и не повторяет её', async () => {
  let attempts = 0;
  const provider = createPoeNinjaProvider({
    fetchImpl: async () => {
      attempts++;
      return new Response('not found', { status: 404 });
    },
    retries: 3,
    retryDelayMs: 1,
  });
  await assert.rejects(
    () => provider.fetchStash('Nope', 'Standard'),
    (error) => error instanceof ProviderError && error.code === 'NOT_FOUND' && error.status === 404
  );
  assert.equal(attempts, 1);
});

test('провайдер преобразует сетевую ошибку в понятный ProviderError', async () => {
  const provider = createPoeNinjaProvider({
    fetchImpl: async () => {
      throw new TypeError('fetch failed');
    },
    retries: 0,
  });
  await assert.rejects(
    () => provider.fetchLeagues(),
    (error) => error instanceof ProviderError && error.code === 'NETWORK'
  );
});
