'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { TradeMarketService, quantile, statFilterForNumbers } = require('../src/core/trade-market-service');
const { ProviderError } = require('../src/core/providers/poe-ninja');
const { parseItemText } = require('../src/core/item-parser');

const STATS_EN = {
  result: [
    {
      id: 'explicit',
      entries: [
        { id: 'explicit.stat_cold', text: 'Adds # to # Cold Damage', type: 'explicit' },
        { id: 'explicit.stat_life', text: '# to maximum Life', type: 'explicit' },
        { id: 'explicit.stat_fire_res', text: '#% to Fire Resistance', type: 'explicit' },
        { id: 'explicit.stat_speed', text: '#% increased Attack Speed', type: 'explicit' },
      ],
    },
  ],
};

const STATS_RU = {
  result: [
    {
      id: 'explicit',
      entries: [{ id: 'explicit.stat_life', text: '# к максимуму здоровья', type: 'explicit' }],
    },
  ],
};

const ITEMS_EN = {
  result: [{ id: 'weapon', entries: [{ type: 'Test Bow' }] }],
};

const ITEMS_RU = {
  result: [{ id: 'weapon', entries: [{ type: 'Звенящий посох' }] }],
};

const RARE_TEXT = [
  'Item Class: Bows',
  'Rarity: Rare',
  'Storm Song',
  'Test Bow',
  '--------',
  'Requirements:',
  'Level: 60',
  '--------',
  'Item Level: 80',
  '--------',
  'Adds 7 to 11 Cold Damage',
  '+80 to maximum Life',
  '+30% to Fire Resistance',
  '25% increased Attack Speed',
].join('\n');

const HASHES_ALL = {
  explicit: [
    ['explicit.stat_cold', [0]],
    ['explicit.stat_life', [1]],
    ['explicit.stat_fire_res', [2]],
    ['explicit.stat_speed', [3]],
  ],
};

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'price-lens-market-test-'));
}

function makePriceService() {
  return {
    index: {
      exchangeByApiId: new Map([
        ['divine', { primaryValue: 1 }],
        ['exalted', { primaryValue: 0.01 }],
        ['chaos', { primaryValue: 0.02 }],
      ]),
      rates: { exalted: 100, chaos: 50 },
    },
  };
}

function listingRow({ id, price, currency, seller, hashes, icon }) {
  return {
    id,
    listing: {
      price: { amount: price, currency },
      account: { name: seller || id },
    },
    item: {
      icon: icon || `https://web.poecdn.com/${id}.png`,
      extended: hashes ? { hashes } : undefined,
      explicitMods: hashes
        ? Object.entries(hashes).flatMap(([domain, entries]) =>
            entries.map(([hash]) => ({ hash: `stat.${hash}`, domain }))
          )
        : [],
    },
  };
}

function makeProvider({ search, fetch, statsEn = STATS_EN, statsRu = STATS_RU, itemsEn = ITEMS_EN, itemsRu = ITEMS_RU } = {}) {
  const calls = { stats: [], items: [], search: [], fetch: [] };
  return {
    calls,
    async fetchStats(lang) {
      calls.stats.push(lang);
      return lang === 'ru' ? statsRu : statsEn;
    },
    async fetchItems(lang) {
      calls.items.push(lang);
      return lang === 'ru' ? itemsRu : itemsEn;
    },
    async search(league, payload, lang) {
      calls.search.push({ league, payload, lang });
      return search({ league, payload, lang, index: calls.search.length });
    },
    async fetchListings(ids, queryId, lang) {
      calls.fetch.push({ ids, queryId, lang });
      return fetch({ ids, queryId, lang, index: calls.fetch.length });
    },
  };
}

function makeService(provider, extra = {}) {
  return new TradeMarketService({
    priceService: makePriceService(),
    getLeague: () => 'Test League',
    sampleSize: 20,
    searchPauseMs: 0,
    fetchPauseMs: 0,
    ...extra,
    provider,
  });
}

function mods(text = RARE_TEXT) {
  const parsed = parseItemText(text);
  assert.equal(parsed.ok, true);
  return parsed.item;
}

test('statFilterForNumbers и quantile считают пороги и квартили', () => {
  assert.deepEqual(statFilterForNumbers([7, 11]), { value: { min: 9 }, average: 9 });
  assert.deepEqual(statFilterForNumbers([70, 90]), { value: { min: 68 }, average: 80 });
  assert.deepEqual(statFilterForNumbers([-5]), { value: { max: -5 }, average: 5 });
  assert.deepEqual(statFilterForNumbers([]), { value: null, average: null });
  assert.equal(quantile([1, 2, 3], 0.5), 2);
  assert.equal(quantile([1, 3], 0.25), 1.5);
  assert.equal(quantile([0.1, 0.3, 2], 0.75), 1.15);
  assert.equal(quantile([], 0.5), null);
});

test('точный поиск учитывает статы, конвертирует валюты и считает медиану с диапазоном', async (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const rows = [
    listingRow({ id: 'a', price: 2, currency: 'divine', seller: 'A', hashes: HASHES_ALL }),
    listingRow({ id: 'b', price: 30, currency: 'exalted', seller: 'B', hashes: HASHES_ALL }),
    listingRow({ id: 'c', price: 5, currency: 'chaos', seller: 'C', hashes: HASHES_ALL }),
  ];
  const provider = makeProvider({
    search: () => ({ id: 'query-1', total: 3, result: ['a', 'b', 'c'] }),
    fetch: () => ({ result: rows }),
  });
  const service = makeService(provider, { dataDir: dir, historyPath: null });
  const result = await service.estimate(mods());

  assert.equal(result.found, true);
  assert.equal(result.mode, 'exact');
  assert.ok(Math.abs(result.divineValue - 0.3) < 1e-9);
  assert.ok(Math.abs(result.lowDivineValue - 0.2) < 1e-9);
  assert.ok(Math.abs(result.highDivineValue - 1.15) < 1e-9);
  assert.ok(Math.abs(result.exaltedValue - 30) < 1e-9);
  assert.ok(Math.abs(result.chaosValue - 15) < 1e-9);
  assert.ok(Math.abs(result.lowExaltedValue - 20) < 1e-9);
  assert.ok(Math.abs(result.highExaltedValue - 115) < 1e-9);
  assert.equal(result.sampleCount, 3);
  assert.equal(result.totalListings, 3);
  assert.equal(result.statCount, 4);
  assert.equal(result.matchedStatCount, 4);
  assert.equal(result.ignoredMods.length, 0);
  assert.equal(result.icon, 'https://web.poecdn.com/c.png', 'иконка берётся у самого дешёвого принятого предложения');
  assert.equal(result.source, 'pathofexile.com/trade2');
  assert.equal(result.language, 'en');
  assert.ok(result.tradeUrl.startsWith('https://www.pathofexile.com/trade2/search/poe2/Test%20League?q='));

  assert.deepEqual(provider.calls.stats, ['en']);
  assert.deepEqual(provider.calls.items, ['en']);
  assert.equal(provider.calls.search.length, 1);
  assert.equal(provider.calls.fetch.length, 1);
  const sent = provider.calls.search[0].payload;
  assert.deepEqual(sent.sort, { price: 'asc' });
  assert.equal(sent.query.type, 'Test Bow');
  assert.equal(sent.query.status.option, 'online');
  assert.equal(sent.query.filters.type_filters.filters.rarity.option, 'rare');
  assert.equal(sent.query.filters.misc_filters.filters.corrupted.option, 'false');
  assert.equal(sent.query.stats[0].type, 'and');
  const filters = Object.fromEntries(sent.query.stats[0].filters.map((filter) => [filter.id, filter.value]));
  assert.deepEqual(filters, {
    'explicit.stat_cold': { min: 9 },
    'explicit.stat_life': { min: 68 },
    'explicit.stat_fire_res': { min: 25 },
    'explicit.stat_speed': { min: 21 },
  });
  assert.ok(fs.existsSync(path.join(dir, 'trade-meta-en.json')));
  assert.equal(service._meta.size, 1);
});

test('при нулевом точном результате используется count-группа и локальная проверка покрытия статов', async (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const rows = [
    listingRow({
      id: 'a',
      price: 1,
      currency: 'divine',
      hashes: { explicit: [['explicit.stat_cold', [0]], ['explicit.stat_life', [1]], ['explicit.stat_fire_res', [2]]] },
    }),
    listingRow({ id: 'b', price: 2, currency: 'divine', hashes: { explicit: [['explicit.stat_cold', [0]]] } }),
    listingRow({ id: 'c', price: 3, currency: 'divine', hashes: HASHES_ALL }),
  ];
  const provider = makeProvider({
    search: ({ payload }) => {
      const group = payload.query.stats?.[0];
      if (group?.type === 'and') return { id: 'none', total: 0, result: [] };
      if (group?.type === 'count' && group.value.min === 3) return { id: 'similar', total: 5, result: ['a', 'b', 'c'] };
      throw new Error('неожиданный запрос');
    },
    fetch: () => ({ result: rows }),
  });
  const service = makeService(provider, { dataDir: dir, historyPath: null });
  const result = await service.estimate(mods());

  assert.equal(result.found, true);
  assert.equal(result.mode, 'similar');
  assert.equal(result.minMatched, 3);
  assert.equal(result.sampleCount, 2, 'предложение только с одним из четырёх статов отброшено');
  assert.equal(result.totalListings, 5);
  assert.equal(result.matchedStatCount, 4, 'среднее покрытие принятых предложений: (3 + 4) / 2 → 4');
  assert.ok(Math.abs(result.divineValue - 2) < 1e-9);
  assert.ok(Math.abs(result.lowDivineValue - 1.5) < 1e-9);
  assert.ok(Math.abs(result.highDivineValue - 2.5) < 1e-9);
  assert.match(result.notice, /не менее 3 из 4/);
  assert.equal(provider.calls.search.length, 2);
  assert.equal(provider.calls.search[0].payload.query.stats[0].type, 'and');
  const relaxed = provider.calls.search[1].payload.query.stats[0];
  assert.equal(relaxed.type, 'count');
  assert.deepEqual(relaxed.value, { min: 3 });
  assert.equal(relaxed.filters.length, 4);
  assert.equal(provider.calls.fetch.length, 1);
});

test('при отсутствии строгих похожих предложений используется второй, более широкий count-порог', async () => {
  const rows = [
    listingRow({
      id: 'broad-ok',
      price: 1,
      currency: 'divine',
      hashes: { explicit: [['explicit.stat_cold', [0]], ['explicit.stat_life', [1]]] },
    }),
    listingRow({ id: 'too-few', price: 2, currency: 'divine', hashes: { explicit: [['explicit.stat_cold', [0]]] } }),
  ];
  const provider = makeProvider({
    search: ({ payload, index }) => {
      const group = payload.query.stats?.[0];
      if (group?.type === 'and') return { id: 'none', total: 0, result: [] };
      if (group?.value?.min === 3) return { id: 'strict-empty', total: 0, result: [] };
      if (group?.value?.min === 2) return { id: 'broad', total: 2, result: ['broad-ok', 'too-few'] };
      throw new Error(`неожиданный запрос #${index}`);
    },
    fetch: () => ({ result: rows }),
  });
  const service = makeService(provider);
  const result = await service.estimate(mods());

  assert.equal(result.found, true);
  assert.equal(result.mode, 'similar');
  assert.equal(result.minMatched, 2);
  assert.equal(result.sampleCount, 1);
  assert.equal(result.totalListings, 2);
  assert.equal(result.matchedStatCount, 2);
  assert.match(result.notice, /не менее 2 из 4/);
  assert.equal(provider.calls.search.length, 3);
  assert.equal(provider.calls.search[1].payload.query.stats[0].value.min, 3);
  assert.equal(provider.calls.search[2].payload.query.stats[0].value.min, 2);
});

test('если по статам ничего нет, выполняется честный fallback только по базе и редкости', async () => {
  const provider = makeProvider({
    search: ({ payload, index }) => {
      if (index < 4) return { id: `empty-${index}`, total: 0, result: [] };
      return { id: 'base', total: 10, result: ['x'] };
    },
    fetch: () => ({
      result: [listingRow({ id: 'x', price: 2, currency: 'divine', hashes: { explicit: [['explicit.stat_cold', [0]]] } })],
    }),
  });
  const service = makeService(provider);
  const result = await service.estimate(mods());

  assert.equal(result.found, true);
  assert.equal(result.mode, 'base');
  assert.equal(result.matchedStatCount, 1);
  assert.equal(result.minMatched, 0);
  assert.equal(result.sampleCount, 1);
  assert.match(result.notice, /только по базе и редкости/);
  assert.equal(provider.calls.search.length, 4);
  assert.equal(provider.calls.search[1].payload.query.stats[0].value.min, 3);
  assert.equal(provider.calls.search[2].payload.query.stats[0].value.min, 2, 'второй похожий порог — 35% от четырёх статов');
  assert.equal(provider.calls.search[3].payload.query.stats, undefined);
  assert.equal(provider.calls.search[3].payload.query.type, 'Test Bow');
});

test('повторные продавцы схлопываются по минимальной цене, неизвестная валюта пропускается', async () => {
  const rows = [
    listingRow({ id: 'a', price: 1, currency: 'divine', seller: 'Same#1', hashes: HASHES_ALL }),
    listingRow({ id: 'b', price: 0.5, currency: 'divine', seller: 'Same#1', hashes: HASHES_ALL }),
    listingRow({ id: 'c', price: 4, currency: 'divine', seller: 'Other#2', hashes: HASHES_ALL }),
    listingRow({ id: 'd', price: 5, currency: 'mystery-orb', seller: 'Third#3', hashes: HASHES_ALL }),
  ];
  const provider = makeProvider({
    search: () => ({ id: 'q', total: 4, result: ['a', 'b', 'c', 'd'] }),
    fetch: () => ({ result: rows }),
  });
  const service = makeService(provider);
  const result = await service.estimate(mods());

  assert.equal(result.found, true);
  assert.equal(result.sampleCount, 2);
  assert.equal(result.fetchedCount, 4);
  assert.ok(Math.abs(result.divineValue - 2.25) < 1e-9, 'медиана цен 0.5 и 4');
  assert.ok(Math.abs(result.lowDivineValue - 1.375) < 1e-9);
  assert.ok(Math.abs(result.highDivineValue - 3.125) < 1e-9);
});

test('пустой рынок и неизвестная база дают понятные причины без исключений', async () => {
  const emptyProvider = makeProvider({
    search: () => ({ id: 'q', total: 0, result: [] }),
    fetch: () => ({ result: [] }),
  });
  const emptyService = makeService(emptyProvider);
  const empty = await emptyService.estimate(mods());
  assert.equal(empty.found, false);
  assert.equal(empty.reason, 'market_no_listings');
  assert.equal(empty.statCount, 4);
  assert.ok(empty.tradeUrl);
  assert.equal(emptyProvider.calls.search.length, 4);
  assert.equal(emptyProvider.calls.fetch.length, 0);

  const unknownProvider = makeProvider({
    search: () => {
      throw new ProviderError('Unknown item base type', { code: 'UNKNOWN_BASE', status: 400 });
    },
    fetch: () => ({ result: [] }),
  });
  const unknown = await makeService(unknownProvider).estimate(mods());
  assert.equal(unknown.found, false);
  assert.equal(unknown.reason, 'market_bad_base');
  assert.equal(unknownProvider.calls.search.length, 1, 'неизвестную базу не нужно повторять в fallback-режимах');
});

test('лимит запросов и сетевая ошибка официальной торговли преобразуются в причины', async () => {
  const limitedProvider = makeProvider({
    search: () => {
      throw new ProviderError('Слишком часто', { code: 'RATE_LIMITED', status: 429, retryAfterMs: 5400 });
    },
    fetch: () => ({ result: [] }),
  });
  const limited = await makeService(limitedProvider).estimate(mods());
  assert.equal(limited.found, false);
  assert.equal(limited.reason, 'market_rate_limited');
  assert.equal(limited.retryAfterMs, 5400);
  assert.equal(limitedProvider.calls.search.length, 1);
  assert.match(limited.message, /Слишком часто/);

  const offlineProvider = makeProvider({
    search: () => {
      throw new ProviderError('Нет соединения', { code: 'NETWORK' });
    },
    fetch: () => ({ result: [] }),
  });
  const offline = await makeService(offlineProvider).estimate(mods());
  assert.equal(offline.found, false);
  assert.equal(offline.reason, 'market_offline');
});

test('свежий кеш справочника статов и баз читается с диска без повторной загрузки', async (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const rows = [listingRow({ id: 'a', price: 1, currency: 'divine', hashes: HASHES_ALL })];
  const firstProvider = makeProvider({
    search: () => ({ id: 'q', total: 1, result: ['a'] }),
    fetch: () => ({ result: rows }),
  });
  const first = makeService(firstProvider, {
    dataDir: dir,
    historyPath: null,
    now: () => new Date('2026-12-21T10:00:00Z'),
  });
  assert.equal((await first.estimate(mods())).found, true);
  assert.deepEqual(firstProvider.calls.stats, ['en']);

  const secondProvider = makeProvider({
    search: () => ({ id: 'q', total: 1, result: ['a'] }),
    fetch: () => ({ result: rows }),
  });
  secondProvider.fetchStats = async () => {
    throw new Error('сеть не должна вызываться при свежем кеше');
  };
  secondProvider.fetchItems = async () => {
    throw new Error('сеть не должна вызываться при свежем кеше');
  };
  const second = makeService(secondProvider, {
    dataDir: dir,
    historyPath: null,
    now: () => new Date('2026-12-21T11:00:00Z'),
  });
  const cached = await second.estimate(mods());
  assert.equal(cached.found, true);
  assert.equal(cached.mode, 'exact');
  assert.equal(secondProvider.calls.search.length, 1);
  assert.equal(secondProvider.calls.stats.length, 0);
  assert.equal(secondProvider.calls.items.length, 0);
});

test('локальный трекер сохраняет историю наблюдений и показывает дельту к прошлой проверке', async (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let price = 1;
  const provider = makeProvider({
    search: () => ({ id: 'q', total: 1, result: ['a'] }),
    fetch: () => ({ result: [listingRow({ id: 'a', price, currency: 'divine', hashes: HASHES_ALL })] }),
  });
  const service = makeService(provider, { dataDir: dir, estimateCacheMs: 0 });
  const first = await service.estimate(mods());
  assert.equal(first.tracking.observations, 1);
  assert.equal(first.tracking.previousDivineValue, null);
  assert.equal(first.tracking.deltaPercent, null);

  price = 2;
  const second = await service.estimate(mods());
  assert.equal(second.tracking.observations, 2);
  assert.equal(second.tracking.previousDivineValue, 1);
  assert.ok(Math.abs(second.tracking.deltaPercent - 100) < 1e-9);

  const historyFile = path.join(dir, 'market-history.json');
  assert.ok(fs.existsSync(historyFile));
  const saved = JSON.parse(fs.readFileSync(historyFile, 'utf8'));
  assert.equal(saved.schema, 1);
  assert.equal(Object.keys(saved.items).length, 1);
  assert.equal(Object.values(saved.items)[0].points.length, 2);

  // Новый экземпляр сервиса продолжает наблюдения с диска.
  price = 2;
  const restarted = makeService(provider, { dataDir: dir, estimateCacheMs: 0 });
  const third = await restarted.estimate(mods());
  assert.equal(third.tracking.observations, 3);
  assert.equal(third.tracking.previousDivineValue, 2);
  assert.equal(third.tracking.deltaPercent, 0);
});

test('русский магический предмет ищется на ru-хосте по базе внутри имени и русским статам', async () => {
  const text = [
    'Класс предмета: Посохи',
    'Редкость: Волшебный',
    'Синеватый Звенящий посох усвоения',
    '--------',
    'Уровень предмета: 84',
    '--------',
    '+30 к максимуму здоровья',
  ].join('\n');
  const provider = makeProvider({
    search: () => ({ id: 'q-ru', total: 1, result: ['r1'] }),
    fetch: () => ({
      result: [listingRow({ id: 'r1', price: 1, currency: 'divine', hashes: { explicit: [['explicit.stat_life', [0]]] } })],
    }),
  });
  const result = await makeService(provider).estimate(mods(text));

  assert.equal(result.found, true);
  assert.equal(result.language, 'ru');
  assert.equal(result.mode, 'exact');
  assert.equal(result.baseType, 'Звенящий посох');
  assert.equal(result.statCount, 1);
  assert.equal(result.stats[0].statId, 'explicit.stat_life');
  assert.deepEqual(provider.calls.stats, ['ru']);
  assert.deepEqual(provider.calls.items, ['ru']);
  assert.equal(provider.calls.search[0].lang, 'ru');
  assert.equal(provider.calls.fetch[0].lang, 'ru');
  assert.equal(provider.calls.search[0].payload.query.type, 'Звенящий посох');
  assert.equal(provider.calls.search[0].payload.query.filters.type_filters.filters.rarity.option, 'magic');
});

test('расширенное копирование: диапазоны роллов и метаданные не мешают распознать все моды, включая desecrated', async () => {
  const text = [
    'Класс предмета: Двуручные мечи',
    'Редкость: Редкий',
    'Вихревой свежеватель',
    'Изогнутый клинок',
    '--------',
    'Уровень предмета: 55',
    '--------',
    '{ Префикс "Покалывающий" (Уровень: 10) — Урон, Стихийный, Молния, Атака }',
    'Добавляет от 1 до 6(6-10) урона от молнии',
    '{ Префикс "Остужающий" (Уровень: 8) — Урон, Стихийный, Холод, Атака }',
    'Добавляет от 13(9-13) до 21(14-22) урона от холода',
    '{ Очернённое Префикс "Гнетущий" (Уровень: 6) — Урон, Физический, Атака }',
    '65(65-84)% увеличение физического урона',
    '{ Суффикс "бедствия" (Уровень: 3) — Атака, Критический }',
    '45(37-46)% повышение шанса критического удара',
    '{ Суффикс "полудня" (Уровень: 1) — Атака }',
    '+51(41-60) к меткости',
    '{ Суффикс "мангуста" (Уровень: 8) — Характеристика }',
    '+7(5-8) к ловкости',
    '15% увеличение радиуса обзора',
  ].join('\n');
  const statsRu = {
    result: [
      {
        id: 'explicit',
        entries: [
          { id: 'explicit.stat_lightning', text: 'Добавляет от # до # урона от молнии', type: 'explicit' },
          { id: 'explicit.stat_cold', text: 'Добавляет от # до # урона от холода', type: 'explicit' },
          { id: 'explicit.stat_phys', text: '#% увеличение физического урона', type: 'explicit' },
          { id: 'explicit.stat_crit', text: '#% повышение шанса критического удара', type: 'explicit' },
          { id: 'explicit.stat_accuracy_local', text: '# к меткости (На предмете)', type: 'explicit' },
          { id: 'explicit.stat_accuracy', text: '# к меткости', type: 'explicit' },
          { id: 'explicit.stat_dex', text: '# к ловкости', type: 'explicit' },
          { id: 'explicit.stat_light_radius', text: '#% увеличение радиуса обзора', type: 'explicit' },
        ],
      },
      {
        id: 'desecrated',
        entries: [{ id: 'desecrated.stat_phys', text: '#% увеличение физического урона', type: 'desecrated' }],
      },
    ],
  };
  const itemsRu = { result: [{ id: 'weapon', entries: [{ type: 'Изогнутый клинок' }] }] };
  const hashes = {
    explicit: [
      ['explicit.stat_lightning', [0]],
      ['explicit.stat_cold', [1]],
      ['explicit.stat_crit', [3]],
      ['explicit.stat_accuracy_local', [5]],
      ['explicit.stat_dex', [6]],
      ['explicit.stat_light_radius', [7]],
    ],
    desecrated: [['desecrated.stat_phys', [0]]],
  };
  const provider = makeProvider({
    statsRu,
    itemsRu,
    search: () => ({ id: 'q-sword', total: 1, result: ['sword'] }),
    fetch: () => ({ result: [listingRow({ id: 'sword', price: 5, currency: 'divine', hashes })] }),
  });
  const result = await makeService(provider).estimate(mods(text));

  assert.equal(result.found, true);
  assert.equal(result.mode, 'exact');
  assert.equal(result.statCount, 7);
  assert.equal(result.matchedStatCount, 7);
  assert.equal(result.ignoredMods.length, 0);
  assert.equal(result.totalModLines, 7);
  assert.equal(result.stats.find((stat) => stat.statId === 'desecrated.stat_phys').raw, '65% увеличение физического урона');
  assert.equal(result.stats.find((stat) => stat.statId === 'explicit.stat_accuracy_local').raw, '+51 к меткости');
  const sent = provider.calls.search[0].payload.query;
  assert.equal(sent.type, 'Изогнутый клинок');
  assert.equal(sent.stats[0].type, 'and');
  assert.equal(sent.stats[0].filters.length, 7);
  const filters = Object.fromEntries(sent.stats[0].filters.map((filter) => [filter.id, filter.value]));
  assert.deepEqual(filters['explicit.stat_lightning'], { min: 3.5 });
  assert.deepEqual(filters['explicit.stat_cold'], { min: 14 });
  assert.deepEqual(filters['desecrated.stat_phys'], { min: 55 });
  assert.deepEqual(filters['explicit.stat_crit'], { min: 38 });
  assert.deepEqual(filters['explicit.stat_accuracy_local'], { min: 43 });
  assert.deepEqual(filters['explicit.stat_dex'], { min: 7 });
  assert.deepEqual(filters['explicit.stat_light_radius'], { min: 12 });
  assert.equal(filters['explicit.stat_phys'], undefined, 'очернённый мод не должен подменяться обычным explicit');
});

test('предмет без модов оценивается по базе без stats-группы', async () => {
  const text = ['Item Class: Bows', 'Rarity: Normal', 'Test Bow', '--------', 'Item Level: 80'].join('\n');
  const provider = makeProvider({
    search: () => ({ id: 'q', total: 1, result: ['n1'] }),
    fetch: () => ({ result: [listingRow({ id: 'n1', price: 1, currency: 'divine', hashes: {} })] }),
  });
  const result = await makeService(provider).estimate(mods(text));

  assert.equal(result.found, true);
  assert.equal(result.mode, 'base');
  assert.equal(result.statCount, 0);
  assert.equal(result.totalModLines, 0);
  assert.equal(provider.calls.search.length, 1);
  assert.equal(provider.calls.search[0].payload.query.stats, undefined);
  assert.match(result.notice, /нет модификаторов/);
});

test('неподходящая редкость не запускает сетевые запросы', async () => {
  const provider = makeProvider({
    search: () => {
      throw new Error('сеть не должна вызываться');
    },
    fetch: () => ({ result: [] }),
  });
  const service = makeService(provider);
  const unique = await service.estimate({ rarity: 'unique', name: 'Headhunter', baseType: 'Heavy Belt' });
  assert.equal(unique.found, false);
  assert.equal(unique.reason, 'unsupported_rarity');
  assert.equal(provider.calls.stats.length, 0);
  assert.equal(provider.calls.search.length, 0);
});

test('DPS, защита и ilvl/качество уходят в числовые фильтры Trade2, свежесть — в trade_filters', async () => {
  const weaponText = [
    'Item Class: Bows',
    'Rarity: Rare',
    'Storm Song',
    'Test Bow',
    '--------',
    'Quality: +20% (augmented)',
    'Physical Damage: 100-200 (augmented)',
    'Elemental Damage: 10-20, 30-40 (augmented)',
    'Attacks per Second: 2.00 (augmented)',
    'Critical Strike Chance: 5.00%',
    '--------',
    'Item Level: 82',
    '--------',
    '+80 to maximum Life',
  ].join('\n');
  const provider = makeProvider({
    search: () => ({ id: 'q-weapon', total: 1, result: ['w1'] }),
    fetch: () => ({ result: [listingRow({ id: 'w1', price: 2, currency: 'divine', hashes: { explicit: [['explicit.stat_life', [0]]] } })] }),
  });
  const result = await makeService(provider).estimate(mods(weaponText));
  assert.equal(result.found, true);
  assert.equal(result.mode, 'exact');
  assert.equal(result.sampleSize, 20);
  const sent = provider.calls.search[0].payload.query;
  assert.deepEqual(sent.filters.equipment_filters.filters, {
    pdps: { min: 270 },
    edps: { min: 90 },
    dps: { min: 360 },
  });
  assert.equal(sent.filters.trade_filters.filters.indexed.option, '3days');
  assert.equal(sent.filters.misc_filters.filters.identified.option, 'true');
  assert.equal(sent.filters.type_filters.filters.ilvl, undefined, 'для редкого ilvl не ограничиваем');
  assert.equal(sent.filters.type_filters.filters.quality, undefined);
  assert.deepEqual(result.appliedFilters.equipment, { pdps: { min: 270 }, edps: { min: 90 }, dps: { min: 360 } });
  assert.equal(result.appliedFilters.numeric, true);
  assert.equal(result.freshness, '3days');
  assert.equal(result.outliersRemoved, 0);
  assert.equal(result.cached, false);

  // Защита: 90% от значений брони, уклонения, ЭЩ, барьера и духа.
  const armourText = [
    'Item Class: Body Armours',
    'Rarity: Rare',
    'Storm Wrap',
    'Vaal Regalia',
    '--------',
    'Quality: +20%',
    'Armour: 1 000 (augmented)',
    'Evasion Rating: 500 (augmented)',
    'Energy Shield: 300',
    'Runic Ward: 100',
    'Spirit: 40',
    '--------',
    'Item Level: 80',
    '--------',
    '+80 to maximum Life',
  ].join('\n');
  const armourProvider = makeProvider({
    search: () => ({ id: 'q-armour', total: 1, result: ['a1'] }),
    fetch: () => ({ result: [listingRow({ id: 'a1', price: 1, currency: 'divine', hashes: { explicit: [['explicit.stat_life', [0]]] } })] }),
  });
  const armour = await makeService(armourProvider).estimate(mods(armourText));
  assert.equal(armour.found, true);
  assert.deepEqual(armourProvider.calls.search[0].payload.query.filters.equipment_filters.filters, {
    ar: { min: 900 },
    ev: { min: 450 },
    es: { min: 270 },
    ward: { min: 90 },
    spirit: { min: 36 },
  });
});

test('обычная и волшебная база: фильтры ilvl и качества, запасной поиск без них', async () => {
  const normalText = ['Item Class: Bows', 'Rarity: Normal', 'Test Bow', '--------', 'Quality: +20%', '--------', 'Item Level: 80'].join('\n');
  const normalProvider = makeProvider({
    search: () => ({ id: 'q-normal', total: 1, result: ['n1'] }),
    fetch: () => ({ result: [listingRow({ id: 'n1', price: 1, currency: 'divine', hashes: {} })] }),
  });
  const normal = await makeService(normalProvider).estimate(mods(normalText));
  assert.equal(normal.found, true);
  assert.equal(normal.mode, 'base');
  const normalQuery = normalProvider.calls.search[0].payload.query;
  assert.deepEqual(normalQuery.filters.type_filters.filters.ilvl, { min: 78 });
  assert.deepEqual(normalQuery.filters.type_filters.filters.quality, { min: 20 });
  assert.equal(normalQuery.stats, undefined);
  assert.equal(normalQuery.filters.equipment_filters, undefined);
  assert.equal(normal.appliedFilters.numeric, true);

  // Если с числовыми фильтрами предложений нет, последний запасной вариант
  // идёт только по базе и редкости.
  const rareText = [
    'Item Class: Bows', 'Rarity: Rare', 'Storm Song', 'Test Bow', '--------',
    'Physical Damage: 100-200 (augmented)', 'Attacks per Second: 2.00 (augmented)', '--------',
    'Item Level: 82', '--------', '+80 to maximum Life',
  ].join('\n');
  const provider = makeProvider({
    search: ({ payload }) => {
      if (payload.query.filters.equipment_filters) return { id: 'empty', total: 0, result: [] };
      return { id: 'relaxed', total: 3, result: ['r1'] };
    },
    fetch: () => ({ result: [listingRow({ id: 'r1', price: 3, currency: 'divine', hashes: { explicit: [['explicit.stat_life', [0]]] } })] }),
  });
  const flexible = await makeService(provider).estimate(mods(rareText));
  assert.equal(flexible.found, true);
  assert.equal(flexible.mode, 'base');
  assert.equal(provider.calls.search.length, 3, 'exact, база с DPS, база без DPS');
  assert.ok(provider.calls.search[0].payload.query.filters.equipment_filters, 'точный запрос с DPS');
  assert.ok(provider.calls.search[1].payload.query.filters.equipment_filters, 'база с DPS');
  assert.equal(provider.calls.search[2].payload.query.filters.equipment_filters, undefined, 'последний запасной — без DPS');
  assert.equal(provider.calls.search[2].payload.query.filters.trade_filters, undefined);
  assert.equal(flexible.appliedFilters.numeric, false);
  assert.equal(flexible.freshness, null);
  assert.equal(flexible.sampleCount, 1);
});

test('состояния предмета уходят в misc-фильтры: identified, fractured, mirrored, sanctified, desecrated', async () => {
  const text = [
    'Item Class: Bows', 'Rarity: Rare', 'Test', 'Test Bow', '--------', 'Item Level: 80', '--------',
    '+80 to maximum Life', '--------', 'Unidentified', 'Fractured Item', 'Mirrored', 'Sanctified', 'Desecrated',
  ].join('\n');
  const provider = makeProvider({
    search: () => ({ id: 'q-states', total: 1, result: ['s1'] }),
    fetch: () => ({ result: [listingRow({ id: 's1', price: 2, currency: 'divine', hashes: { explicit: [['explicit.stat_life', [0]]] } })] }),
  });
  const result = await makeService(provider).estimate(mods(text));
  assert.equal(result.found, true);
  const misc = provider.calls.search[0].payload.query.filters.misc_filters.filters;
  assert.equal(misc.identified.option, 'false');
  assert.equal(misc.fractured_item.option, 'true');
  assert.equal(misc.mirrored.option, 'true');
  assert.equal(misc.sanctified.option, 'true');
  assert.equal(misc.desecrated.option, 'true');
  assert.equal(misc.corrupted.option, 'false');
});

test('выбросы отбрасываются только при выборке от пяти предложений', async () => {
  const prices = [0.1, 2, 2.1, 2.2, 2.3, 9];
  const rows = prices.map((price, index) => listingRow({ id: `p${index}`, price, currency: 'divine', hashes: HASHES_ALL }));
  const provider = makeProvider({
    search: () => ({ id: 'q-outliers', total: 6, result: rows.map((row) => row.id) }),
    fetch: () => ({ result: rows }),
  });
  const result = await makeService(provider).estimate(mods());
  assert.equal(result.found, true);
  assert.equal(result.rawSampleCount, 6);
  assert.equal(result.outliersRemoved, 2);
  assert.equal(result.sampleCount, 4);
  assert.equal(result.fetchedCount, 6);
  assert.ok(Math.abs(result.divineValue - 2.15) < 1e-9);
  assert.ok(Math.abs(result.lowDivineValue - 2.075) < 1e-9);
  assert.ok(Math.abs(result.highDivineValue - 2.225) < 1e-9);
});

test('кэш оценок: повторная проверка без сети, TTL и force', async () => {
  let clock = new Date('2026-12-30T10:00:00Z').getTime();
  const rows = [listingRow({ id: 'a', price: 2, currency: 'divine', hashes: HASHES_ALL })];
  const provider = makeProvider({
    search: () => ({ id: 'q-cache', total: 1, result: ['a'] }),
    fetch: () => ({ result: rows }),
  });
  const service = makeService(provider, {
    historyPath: null,
    estimateCacheMs: 120000,
    now: () => new Date(clock),
  });
  const first = await service.estimate(mods());
  assert.equal(first.found, true);
  assert.equal(first.cached, false);
  assert.equal(provider.calls.search.length, 1);
  assert.equal(provider.calls.fetch.length, 1);

  clock += 30000;
  const second = await service.estimate(mods());
  assert.equal(second.found, true);
  assert.equal(second.cached, true);
  assert.equal(second.cacheAgeMs, 30000);
  assert.equal(second.divineValue, first.divineValue);
  assert.equal(provider.calls.search.length, 1, 'в пределах TTL сеть не вызывается');
  assert.equal(provider.calls.fetch.length, 1);

  clock += 100000; // прошло 130 секунд — TTL истёк
  const third = await service.estimate(mods());
  assert.equal(third.cached, false);
  assert.equal(provider.calls.search.length, 2);

  // force игнорирует кэш, даже если он свежий.
  clock += 1000;
  const forced = await service.estimate(mods(), { force: true });
  assert.equal(forced.cached, false);
  assert.equal(provider.calls.search.length, 3);
});

test('по умолчанию выборка 30 предложений, они загружаются тремя партиями по 10', async () => {
  const ids = Array.from({ length: 45 }, (_, index) => `id-${index}`);
  const provider = makeProvider({
    search: () => ({ id: 'q-sample', total: 45, result: ids }),
    fetch: ({ ids: batch }) => ({
      result: batch.map((id, index) => listingRow({ id, price: 1 + index * 0.01, currency: 'divine', hashes: HASHES_ALL })),
    }),
  });
  const service = new TradeMarketService({
    priceService: makePriceService(),
    getLeague: () => 'Test League',
    searchPauseMs: 0,
    fetchPauseMs: 0,
    historyPath: null,
    provider,
  });
  assert.equal(service.sampleSize, 30);
  const result = await service.estimate(mods());
  assert.equal(result.found, true);
  assert.equal(provider.calls.fetch.length, 3);
  assert.deepEqual(provider.calls.fetch.map((call) => call.ids.length), [10, 10, 10]);
  assert.equal(result.sampleCount, 30);
  assert.equal(result.fetchedCount, 30);
  assert.equal(result.totalListings, 45);
});

test('быстрая проверка делает один поиск по базе без статов, DPS и свежести', async (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const rows = Array.from({ length: 15 }, (_, index) =>
    listingRow({ id: `quick-${index}`, price: 1 + index * 0.1, currency: 'divine', seller: `seller-${index}` })
  );
  const provider = makeProvider({
    search: () => ({ id: 'quick-query', total: 15, result: rows.map((row) => row.id) }),
    fetch: ({ ids }) => ({ result: rows.slice(0, ids.length) }),
  });
  const service = makeService(provider, { dataDir: dir });
  const result = await service.estimate(mods(), { mode: 'fast' });

  assert.equal(result.found, true);
  assert.equal(result.quick, true);
  assert.equal(result.mode, 'base');
  assert.equal(result.sampleCount, 10, 'быстрая проверка читает не больше десяти предложений');
  assert.equal(result.sampleSize, 10);
  assert.match(result.notice, /Быстрая проверка/);
  assert.equal(provider.calls.search.length, 1, 'цепочка fallback не запускается');
  assert.equal(provider.calls.fetch.length, 1);
  assert.equal(provider.calls.fetch[0].ids.length, 10);
  const query = provider.calls.search[0].payload.query;
  assert.equal(query.type, 'Test Bow');
  assert.equal(query.filters.type_filters.filters.rarity.option, 'rare');
  assert.equal(query.stats, undefined, 'статы в быстром режиме не отправляются');
  assert.equal(query.filters.equipment_filters, undefined, 'DPS/защита не отправляются');
  assert.equal(query.filters.trade_filters, undefined, 'свежесть не ограничивается');
  const quickHistory = JSON.parse(fs.readFileSync(path.join(dir, 'market-history.json'), 'utf8'));
  const quickRecord = Object.values(quickHistory.items)[0];
  assert.equal(quickRecord.quickPoints.length, 1, 'быстрая оценка сохраняется отдельно');
  assert.equal(quickRecord.points.length, 0, 'быстрая оценка не попадает в точные наблюдения');
});

test('кэш разделяет быструю и полную проверки', async () => {
  const row = listingRow({ id: 'cached', price: 2, currency: 'divine', hashes: HASHES_ALL });
  const provider = makeProvider({
    search: () => ({ id: 'q', total: 1, result: ['cached'] }),
    fetch: () => ({ result: [row] }),
  });
  const service = makeService(provider);
  const quick = await service.estimate(mods(), { mode: 'fast' });
  assert.equal(quick.quick, true);
  const full = await service.estimate(mods());
  assert.equal(full.quick, false);
  assert.equal(full.mode, 'exact');
  assert.equal(provider.calls.search.length, 2, 'полная проверка не получила быстрый результат из кэша');
  const again = await service.estimate(mods());
  assert.equal(again.cached, true);
  assert.equal(provider.calls.search.length, 2);
});

test('при лимите Trade2 возвращается последняя сохранённая оценка этого предмета', async (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const rows = [
    listingRow({ id: 'h1', price: 2, currency: 'divine', seller: 'A', hashes: HASHES_ALL }),
    listingRow({ id: 'h2', price: 4, currency: 'divine', seller: 'B', hashes: HASHES_ALL }),
  ];
  const firstProvider = makeProvider({
    search: () => ({ id: 'q1', total: 2, result: ['h1', 'h2'] }),
    fetch: () => ({ result: rows }),
  });
  const first = makeService(firstProvider, { dataDir: dir });
  const initial = await first.estimate(mods());
  assert.equal(initial.found, true);
  assert.equal(initial.divineValue, 3);

  const limitedProvider = makeProvider({
    search: () => {
      throw new ProviderError('Rate limit exceeded', { code: 'RATE_LIMITED', status: 429, retryAfterMs: 600000 });
    },
    fetch: () => ({ result: [] }),
  });
  const limited = makeService(limitedProvider, { dataDir: dir });
  const result = await limited.estimate(mods());

  assert.equal(result.found, true);
  assert.equal(result.reserve, true);
  assert.equal(result.reserveKind, 'exact');
  assert.equal(result.rateLimited, true);
  assert.equal(result.retryAfterMs, 600000);
  assert.equal(result.divineValue, 3, 'используется сохранённая медиана, а не выдуманная цена');
  assert.equal(result.lowDivineValue, initial.lowDivineValue);
  assert.equal(result.highDivineValue, initial.highDivineValue);
  assert.equal(result.reserveSamples, 1);
  assert.match(result.notice, /ограничил частоту/);
  assert.match(result.notice, /сохранённая оценка/);
  assert.match(result.notice, /600 с/);
  assert.equal(limitedProvider.calls.search.length, 1, 'после лимита цепочка не продолжается');
  assert.equal(limitedProvider.calls.fetch.length, 0);
  const history = JSON.parse(fs.readFileSync(path.join(dir, 'market-history.json'), 'utf8'));
  const records = Object.values(history.items);
  assert.equal(records.length, 1);
  assert.equal(records[0].points.length, 1, 'резервная оценка не добавляет точку в историю');
});

test('если предмет ещё не проверялся, резерв считается по истории его базы и редкости', async (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const now = Date.now();
  const point = (divineValue, at, league = 'Test League', mode = 'base') => ({
    at: new Date(at).toISOString(),
    league,
    divineValue,
    lowDivineValue: divineValue * 0.8,
    highDivineValue: divineValue * 1.2,
    sampleCount: 10,
    mode,
  });
  const history = {
    schema: 1,
    items: {
      fpA: { baseType: 'Test Bow', rarity: 'rare', points: [point(2, now - 60000)] },
      // Быстрая оценка хранится в quickPoints и тоже годится для резерва по базе.
      fpB: { baseType: 'Test Bow', rarity: 'rare', points: [], quickPoints: [{ ...point(4, now - 30000), quick: true }] },
      // Точная оценка дорогого предмета с редкими статами не является ценой базы.
      fpExact: { baseType: 'Test Bow', rarity: 'rare', points: [point(150, now - 20000, 'Test League', 'exact')] },
      fpOtherBase: { baseType: 'Other Bow', rarity: 'rare', points: [point(100, now - 10000)] },
      fpUnique: { baseType: 'Test Bow', rarity: 'unique', points: [point(1000, now - 10000)] },
      fpOld: { baseType: 'Test Bow', rarity: 'rare', points: [point(999, now - 30 * 24 * 60 * 60 * 1000)] },
      fpOtherLeague: { baseType: 'Test Bow', rarity: 'rare', points: [point(777, now - 10000, 'Other League')] },
    },
  };
  const historyPath = path.join(dir, 'market-history.json');
  fs.writeFileSync(historyPath, JSON.stringify(history), 'utf8');
  const before = fs.readFileSync(historyPath, 'utf8');

  const provider = makeProvider({
    search: () => {
      throw new ProviderError('Rate limit exceeded', { code: 'RATE_LIMITED', status: 429, retryAfterMs: 300000 });
    },
    fetch: () => ({ result: [] }),
  });
  const service = makeService(provider, { dataDir: dir });
  const result = await service.estimate(mods());

  assert.equal(result.found, true);
  assert.equal(result.reserve, true);
  assert.equal(result.reserveKind, 'base');
  assert.equal(result.divineValue, 3, 'медиана двух подходящих проверок');
  assert.equal(result.lowDivineValue, 2.5);
  assert.equal(result.highDivineValue, 3.5);
  assert.equal(result.reserveSamples, 2);
  assert.match(result.notice, /базы «Test Bow» \(2\)/);
  assert.match(result.notice, /300 с/);
  assert.equal(fs.readFileSync(historyPath, 'utf8'), before, 'резерв не меняет файл истории');
});

test('быстрая оценка хранится отдельно: точный резерв берёт точную цену, базовый — быструю', async (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const exactRow = listingRow({ id: 'exact', price: 150, currency: 'divine', hashes: HASHES_ALL });
  const quickRows = [
    listingRow({ id: 'q1', price: 0.02, currency: 'divine', seller: 'Q1' }),
    listingRow({ id: 'q2', price: 0.04, currency: 'divine', seller: 'Q2' }),
  ];
  const provider = makeProvider({
    search: ({ payload }) =>
      payload.query.stats
        ? { id: 'exact-query', total: 1, result: ['exact'] }
        : { id: 'quick-query', total: 2, result: ['q1', 'q2'] },
    fetch: ({ ids }) => ({ result: ids.includes('exact') ? [exactRow] : quickRows }),
  });
  const service = makeService(provider, { dataDir: dir });
  const full = await service.estimate(mods());
  const quick = await service.estimate(mods(), { mode: 'fast' });
  assert.equal(full.divineValue, 150);
  assert.equal(quick.divineValue, 0.03);
  assert.equal(quick.tracking, undefined, 'быстрая проверка не показывает дельту к точной');

  const history = JSON.parse(fs.readFileSync(path.join(dir, 'market-history.json'), 'utf8'));
  const record = Object.values(history.items).find((entry) => Array.isArray(entry.points) && entry.points.length === 1);
  assert.equal(record.points[0].divineValue, 150);
  assert.equal(record.quickPoints.length, 1);
  assert.equal(record.quickPoints[0].divineValue, 0.03);

  const limitedProvider = makeProvider({
    search: () => {
      throw new ProviderError('Rate limit exceeded', { code: 'RATE_LIMITED', status: 429, retryAfterMs: 600000 });
    },
    fetch: () => ({ result: [] }),
  });
  const limited = makeService(limitedProvider, { dataDir: dir });
  const exactReserve = await limited.estimate(mods());
  assert.equal(exactReserve.found, true);
  assert.equal(exactReserve.reserveKind, 'exact');
  assert.equal(exactReserve.divineValue, 150, 'точной резерв не подменяется быстрой базовой оценкой');

  const otherBow = mods(
    ['Item Class: Bows', 'Rarity: Rare', 'Other Song', 'Test Bow', '--------', 'Item Level: 80', '--------', '+80 to maximum Life'].join('\n')
  );
  const baseReserve = await limited.estimate(otherBow);
  assert.equal(baseReserve.found, true);
  assert.equal(baseReserve.reserveKind, 'base');
  assert.equal(baseReserve.divineValue, 0.03, 'базовый резерв использует быструю оценку, но не точную цену дорогого предмета');
  assert.match(baseReserve.notice, /\b1\b/);
});
