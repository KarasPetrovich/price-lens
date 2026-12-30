'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PriceService } = require('../src/core/price-service');
const { EXCHANGE_CATEGORIES, UNIQUE_CATEGORIES, ProviderError } = require('../src/core/providers/poe-ninja');

const LEAGUES = [
  { id: 'Test League', name: 'Test League' },
  { id: 'Standard', name: 'Standard' },
  { id: 'HC Test', name: 'HC Test' },
];

function makeExchange(type, league) {
  if (type === 'Currency') {
    return {
      core: { primary: 'divine', rates: { exalted: 334.1, chaos: 25.33 } },
      items: [
        { id: 'divine', name: 'Divine Orb', image: 'https://assets.poe.ninja/divine.webp' },
        { id: 'exalted', name: 'Exalted Orb', image: 'https://assets.poe.ninja/exalted.webp' },
      ],
      lines: [
        { id: 'divine', primaryValue: 1, volumePrimaryValue: 250000, sparkline: { totalChange: 19.6 } },
        { id: 'exalted', primaryValue: 0.002993, volumePrimaryValue: 15000, sparkline: { totalChange: -60 } },
      ],
    };
  }
  return { core: { primary: 'divine', rates: { exalted: 334.1, chaos: 25.33 } }, items: [], lines: [] };
}

function makeStash(type, league) {
  if (type === 'UniqueAccessories') {
    return {
      core: { primary: 'divine' },
      lines: [{ id: 1, name: 'Headhunter', baseType: 'Heavy Belt', primaryValue: league === 'Standard' ? 80 : 382, listingCount: 162, icon: 'https://web.poecdn.com/hh.png', sparkLine: { totalChange: 36.4 } }],
    };
  }
  return { core: { primary: 'divine' }, lines: [] };
}

function makeProvider(overrides = {}) {
  const calls = { leagues: 0, exchange: [], stash: [] };
  const provider = {
    calls,
    async fetchLeagues() {
      calls.leagues++;
      if (overrides.failLeagues) throw new ProviderError('Нет соединения с poe.ninja', { code: 'NETWORK' });
      return LEAGUES;
    },
    async fetchExchange(type, league) {
      calls.exchange.push(`${league}:${type}`);
      if (overrides.failExchange) {
        const failure = overrides.failExchange(type, league);
        if (failure) throw failure;
      }
      return makeExchange(type, league);
    },
    async fetchStash(type, league) {
      calls.stash.push(`${league}:${type}`);
      if (overrides.failStash) {
        const failure = overrides.failStash(type, league);
        if (failure) throw failure;
      }
      return makeStash(type, league);
    },
  };
  return provider;
}

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'price-lens-test-'));
}

function newService(dir, provider, extra = {}) {
  return new PriceService({ dataDir: path.join(dir, 'cache'), provider, ttlMs: 60000, fetchPauseMs: 0, retryDelayMs: 1, ...extra });
}

test('первое обновление загружает все категории, сохраняет снимок и строит индекс', async (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const provider = makeProvider();
  const service = newService(dir, provider);
  const statuses = [];
  service.on('status', (s) => statuses.push(s));
  const leagues = await service.getLeagues();
  assert.deepEqual(leagues.map((l) => l.id), ['Test League', 'Standard', 'HC Test']);
  assert.equal(provider.calls.leagues, 1);
  service.selectLeague('Test League');
  assert.equal(service.getStatus().mode, 'empty');
  assert.equal(service.getStatus().totalQuotes, 0);

  const snapshot = await service.refresh();
  assert.equal(snapshot.league, 'Test League');
  assert.equal(provider.calls.exchange.length, EXCHANGE_CATEGORIES.length);
  assert.equal(provider.calls.stash.length, UNIQUE_CATEGORIES.length);
  assert.ok(provider.calls.exchange.every((call) => call.startsWith('Test League:')));
  const status = service.getStatus();
  assert.equal(status.mode, 'live');
  assert.equal(status.refreshing, false);
  assert.equal(status.totalQuotes, 3);
  assert.equal(status.loadedGroups, 2, 'непустые категории: Currency и UniqueAccessories');
  assert.equal(status.totalGroups, 18);
  assert.deepEqual(status.rates, { exalted: 334.1, chaos: 25.33 });
  assert.equal(status.errors.length, 0);
  assert.ok(status.updatedAt);
  assert.equal(status.categories.length, 2);
  assert.ok(statuses.some((s) => s.refreshing && s.progress?.total === 18));
  assert.ok(statuses.some((s) => !s.refreshing && s.mode === 'live' && s.progress === null));

  // Индекс и цены работают сразу, без дополнительных сетевых обращений.
  const item = { name: 'Divine Orb', baseType: 'Divine Orb', rarity: 'currency' };
  const result = service.lookup(item);
  assert.equal(result.found, true);
  assert.equal(result.quote.primaryValue, 1);
  assert.ok(Math.abs(result.quote.exaltedValue - 334.1) < 1e-9);
  assert.equal(service.featured(12)[0].name, 'Divine Orb');

  const files = fs.readdirSync(path.join(dir, 'cache'));
  assert.ok(files.includes('leagues.json'));
  assert.equal(files.filter((name) => name.startsWith('prices-')).length, 1);
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'cache', files.find((name) => name.startsWith('prices-'))), 'utf8'));
  assert.equal(saved.schema, 1);
  assert.equal(saved.league, 'Test League');
  assert.equal(saved.exchange.Currency.quotes.length, 2);
  assert.equal(saved.stash.UniqueAccessories.quotes.length, 1);
});

test('свежий кеш не запрашивает сеть, force обновляет всё заново', async (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const provider = makeProvider();
  const service = newService(dir, provider);
  await service.getLeagues();
  service.selectLeague('Test League');
  await service.refresh();
  const initialExchange = provider.calls.exchange.length;
  const initialStash = provider.calls.stash.length;

  await service.refresh();
  assert.equal(provider.calls.exchange.length, initialExchange);
  assert.equal(provider.calls.stash.length, initialStash);

  await service.refresh({ force: true });
  assert.equal(provider.calls.exchange.length, initialExchange + EXCHANGE_CATEGORIES.length);
  assert.equal(provider.calls.stash.length, initialStash + UNIQUE_CATEGORIES.length);
});

test('новый экземпляр читает кеш с диска и работает без сети', async (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const first = newService(dir, makeProvider());
  await first.getLeagues();
  first.selectLeague('Test League');
  await first.refresh();

  const offlineProvider = makeProvider({ failLeagues: true, failExchange: () => { throw new ProviderError('Нет соединения', { code: 'NETWORK' }); } });
  const second = newService(dir, offlineProvider);
  const leagues = await second.getLeagues();
  assert.deepEqual(leagues.map((l) => l.id), ['Test League', 'Standard', 'HC Test']);
  second.selectLeague('Test League');
  assert.equal(second.getStatus().mode, 'live');
  assert.equal(second.getStatus().totalQuotes, 3);
  const lookup = second.lookup({ name: 'Headhunter', baseType: 'Heavy Belt', rarity: 'unique' });
  assert.equal(lookup.found, true);
  assert.equal(lookup.quote.primaryValue, 382);
  // Свежий кеш позволяет работать полностью офлайн.
  await second.refresh();
  assert.equal(offlineProvider.calls.exchange.length, 0);
  assert.equal(second.getStatus().mode, 'live');
});

test('при сетевой ошибке устаревший кеш сохраняется и помечается как деградировавший', async (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const first = newService(dir, makeProvider());
  await first.getLeagues();
  first.selectLeague('Test League');
  await first.refresh();

  const offlineProvider = makeProvider({
    failExchange: () => {
      throw new ProviderError('Нет соединения с poe.ninja', { code: 'NETWORK' });
    },
  });
  const second = newService(dir, offlineProvider, { ttlMs: 1 });
  await second.getLeagues();
  second.selectLeague('Test League');
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(second.getStatus().mode, 'cache');
  // Сетевые ошибки не должны приводить к 18 бесполезным попыткам.
  const statuses = [];
  second.on('status', (s) => statuses.push(s));
  await second.refresh();
  assert.equal(offlineProvider.calls.exchange.length, 1);
  assert.equal(offlineProvider.calls.stash.length, 0);
  const status = second.getStatus();
  assert.equal(status.mode, 'degraded');
  assert.equal(status.totalQuotes, 3, 'старые котировки остались доступны');
  assert.equal(status.errors.length, 1);
  assert.equal(status.errors[0].code, 'NETWORK');
  assert.equal(second.lookup({ name: 'Divine Orb', rarity: 'currency' }).found, true);
  const saved = JSON.parse(fs.readFileSync(second._snapshotPath('Test League'), 'utf8'));
  assert.equal(saved.exchange.Currency.quotes.length, 2);
  assert.ok(saved.errors['exchange:Currency']);
});

test('без кеша и сети сервис находится в состоянии offline и не падает', async (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const provider = makeProvider({ failLeagues: true, failExchange: () => { throw new ProviderError('Нет соединения', { code: 'NETWORK' }); } });
  const service = newService(dir, provider);
  const leagues = await service.getLeagues();
  assert.deepEqual(leagues, []);
  service.selectLeague('Standard');
  await service.refresh();
  const status = service.getStatus();
  assert.equal(status.mode, 'offline');
  assert.equal(status.totalQuotes, 0);
  assert.equal(status.errors.length, 1);
  assert.equal(service.lookup({ name: 'Divine Orb', rarity: 'currency' }).found, false);
  assert.deepEqual(service.search('divine'), []);
});

test('ошибка одной категории не отменяет остальные и не стирает прежние данные', async (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let failRunes = false;
  const provider = makeProvider({
    failExchange: (type) => {
      if (failRunes && type === 'Runes') {
        return new ProviderError('Сбой на стороне сервиса', { code: 'HTTP_ERROR', status: 500 });
      }
      return null;
    },
  });
  const service = newService(dir, provider);
  await service.getLeagues();
  service.selectLeague('Test League');
  await service.refresh();
  failRunes = true;
  await service.refresh({ force: true });
  const status = service.getStatus();
  assert.equal(status.mode, 'degraded');
  assert.equal(status.totalQuotes, 3);
  assert.equal(status.errors.length, 1);
  assert.equal(status.errors[0].key, 'exchange:Runes');
  assert.equal(provider.calls.stash.length, UNIQUE_CATEGORIES.length * 2, 'остальные категории продолжили обновляться');
});

test('переключение лиги загружает отдельный снимок и не смешивает цены', async (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const provider = makeProvider();
  const service = newService(dir, provider);
  await service.getLeagues();
  service.selectLeague('Test League');
  await service.refresh();
  assert.equal(service.lookup({ name: 'Headhunter', baseType: 'Heavy Belt', rarity: 'unique' }).quote.primaryValue, 382);

  service.selectLeague('Standard');
  assert.equal(service.getStatus().mode, 'empty');
  assert.equal(service.getStatus().totalQuotes, 0);
  await service.refresh();
  assert.equal(service.lookup({ name: 'Headhunter', baseType: 'Heavy Belt', rarity: 'unique' }).quote.primaryValue, 80);
  const files = fs.readdirSync(path.join(dir, 'cache')).filter((n) => n.startsWith('prices-'));
  assert.equal(files.length, 2);

  service.selectLeague('Test League');
  assert.equal(service.getStatus().totalQuotes, 3);
  assert.equal(service.lookup({ name: 'Headhunter', baseType: 'Heavy Belt', rarity: 'unique' }).quote.primaryValue, 382);
});

test('повреждённый кеш не мешает запуску', async (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'cache'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'cache', 'leagues.json'), '{bad json');
  const service = newService(dir, makeProvider());
  const leagues = await service.getLeagues();
  assert.equal(leagues.length, 3);
  service.selectLeague('Test League');
  fs.writeFileSync(service._snapshotPath('Test League'), 'not json at all');
  service.selectLeague('Test League');
  assert.equal(service.getStatus().mode, 'empty');
  await service.refresh();
  assert.equal(service.getStatus().mode, 'live');
});
