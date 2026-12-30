'use strict';

/**
 * «Накопитель» тайника: строки, стаки, вкладки, итоги, отмена, экспорт
 * и атомарное сохранение. Сеть и Electron не нужны.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseItemText } = require('../src/core/item-parser');
const {
  createLedger,
  normalizeLedger,
  ensureDefaultTab,
  addItem,
  addTab,
  renameTab,
  setActiveTab,
  deleteTab,
  undoLast,
  removeRow,
  clearTab,
  clearAll,
  setCollecting,
  summarize,
  toCsv,
  toExportJson,
  entryFromQuote,
  entryFromMarket,
  stackQuantity,
  DEFAULT_TAB_NAME,
  CONFIDENCE_LABELS,
} = require('../src/core/stash-ledger');
const { StashStore } = require('../src/main/stash-store');

const RATES = { exalted: 8, chaos: 20 };

const CURRENCY_TEXT = [
  'Item Class: Stackable Currency',
  'Rarity: Currency',
  'Divine Orb',
  '--------',
  'Stack Size: 30/10',
  '--------',
  'Can be traded for other items.',
].join('\n');

const RARE_BOW_TEXT = [
  'Item Class: Bows',
  'Rarity: Rare',
  'Honour Mark',
  'Dualstring Bow',
  '--------',
  'Physical Damage: 58-119',
  '--------',
  'Item Level: 82',
  '--------',
  '+2 to Level of all Bow Skills',
  '170% increased Physical Damage',
].join('\n');

const UNIQUE_TEXT = [
  'Item Class: Wands',
  'Rarity: Unique',
  'Runeseeker\'s Call',
  'Runic Fork',
  '--------',
  'Item Level: 78',
  '--------',
  '+300 to maximum Runic Ward',
].join('\n');

const DIVINE_QUOTE = {
  id: 'divine-orb',
  name: 'Divine Orb',
  kind: 'exchange',
  divineValue: 1,
  primaryValue: 1,
  icon: 'https://web.poecdn.com/divine.png',
  corrupted: false,
};

function divineItem() {
  const parsed = parseItemText(CURRENCY_TEXT);
  assert.equal(parsed.ok, true);
  return parsed.item;
}

function rareItem() {
  const parsed = parseItemText(RARE_BOW_TEXT);
  assert.equal(parsed.ok, true);
  return parsed.item;
}

function uniqueItem() {
  const parsed = parseItemText(UNIQUE_TEXT);
  assert.equal(parsed.ok, true);
  return parsed.item;
}

test('стак валюты: количество из Stack Size, повторная проверка суммирует строку', () => {
  const item = divineItem();
  assert.equal(stackQuantity(item), 30);
  const entry = entryFromQuote(item, DIVINE_QUOTE, { league: 'Standard' });
  assert.equal(entry.qty, 30);
  assert.equal(entry.unitDivine, 1);
  assert.equal(entry.source, 'poe.ninja');
  assert.equal(entry.confidence, 'exchange');
  assert.equal(entry.icon, 'https://web.poecdn.com/divine.png');

  const ledger = normalizeLedger(null, { newId: () => 'tab-1', now: '2026-12-30T10:00:00.000Z' });
  const first = addItem(ledger, entry, { now: '2026-12-30T10:00:01.000Z' });
  assert.equal(first.ok, true);
  assert.equal(first.created, true);
  assert.equal(first.row.qty, 30);
  assert.equal(ledger.tabs.length, 1);
  assert.equal(ledger.tabs[0].name, DEFAULT_TAB_NAME);
  assert.deepEqual(ledger.lastAdded, {
    tabId: 'tab-1',
    key: first.row.key,
    qty: 30,
    name: 'Divine Orb',
    at: '2026-12-30T10:00:01.000Z',
  });

  const second = addItem(ledger, entry, { now: '2026-12-30T10:00:02.000Z' });
  assert.equal(second.created, false);
  assert.equal(ledger.tabs[0].rows.length, 1);
  assert.equal(second.row.qty, 60);
  assert.equal(second.row.addedAt, '2026-12-30T10:00:01.000Z');
  assert.equal(second.row.updatedAt, '2026-12-30T10:00:02.000Z');

  const sum = summarize(ledger, RATES);
  assert.equal(sum.count, 60);
  assert.equal(sum.rows, 1);
  assert.equal(sum.totalDivine, 60);
  assert.equal(sum.totalExalted, 480);
  assert.equal(sum.totalChaos, 1200);
  assert.equal(sum.lowDivine, 60);
  assert.equal(sum.highDivine, 60);
  assert.equal(sum.tabs[0].totalDivine, 60);
  assert.equal(sum.tabs[0].count, 60);
  assert.deepEqual(sum.leagues, [{ league: 'Standard', totalDivine: 60, count: 60 }]);
});

test('уникальный и редкий: источники, точность, диапазон Trade2 и итог', () => {
  const ledger = normalizeLedger(null, { newId: () => 'tab-1', now: '2026-12-30T10:00:00.000Z' });
  addItem(ledger, entryFromQuote(divineItem(), DIVINE_QUOTE, { league: 'Standard' }));
  addItem(ledger, entryFromQuote(uniqueItem(), {
    id: 'u:UniqueWeapons:runic-fork:n',
    name: 'Runeseeker\'s Call',
    kind: 'unique',
    divineValue: 10.5,
    primaryValue: 10.5,
    baseType: 'Runic Fork',
    icon: '',
    corrupted: false,
  }, { league: 'Standard' }));

  const rare = entryFromMarket(rareItem(), {
    found: true,
    mode: 'similar',
    divineValue: 5,
    lowDivineValue: 4,
    highDivineValue: 7,
    fingerprint: 'fp-bow-1',
    baseType: 'Dualstring Bow',
    league: 'Standard',
    icon: '',
  }, { league: 'Standard' });
  assert.equal(rare.qty, 1);
  assert.equal(rare.source, 'trade2');
  assert.equal(rare.confidence, 'similar');
  assert.equal(rare.lowUnitDivine, 4);
  assert.equal(rare.highUnitDivine, 7);
  assert.equal(rare.identity, 'trade:fp-bow-1');
  addItem(ledger, rare);

  assert.equal(ledger.tabs[0].rows.length, 3);
  assert.equal(entryFromMarket(rareItem(), { found: false }, { league: 'Standard' }), null);
  assert.equal(entryFromQuote(divineItem(), { kind: 'exchange', primaryValue: 0 }, { league: 'Standard' }), null);

  const uniqueRow = ledger.tabs[0].rows.find((row) => row.source === 'poe.ninja' && row.confidence === 'unique');
  assert.equal(uniqueRow.unitDivine, 10.5);
  assert.equal(uniqueRow.name, 'Runeseeker\'s Call');
  const rareRow = ledger.tabs[0].rows.find((row) => row.source === 'trade2');
  assert.equal(rareRow.rarity, 'rare');
  assert.equal(rareRow.confidence, 'similar');
  assert.equal(CONFIDENCE_LABELS.similar, 'похожие');

  const sum = summarize(ledger, RATES);
  assert.equal(sum.rows, 3);
  assert.equal(sum.count, 30 + 1 + 1);
  assert.equal(sum.totalDivine, 30 + 10.5 + 5);
  assert.equal(sum.lowDivine, 30 + 10.5 + 4);
  assert.equal(sum.highDivine, 30 + 10.5 + 7);
  assert.equal(sum.totalExalted, 45.5 * 8);
  // Без курсов валют итог в Exalted/Chaos не выдумывается.
  const noRates = summarize(ledger, {});
  assert.equal(noRates.totalExalted, null);
  assert.equal(noRates.totalChaos, null);
});

test('одна и та же валюта по новой цене — отдельная строка; разные лиги не смешиваются', () => {
  const ledger = normalizeLedger(null, { newId: () => 'tab-1', now: '2026-12-30T10:00:00.000Z' });
  addItem(ledger, entryFromQuote(divineItem(), DIVINE_QUOTE, { league: 'Standard' }));
  addItem(ledger, entryFromQuote(divineItem(), { ...DIVINE_QUOTE, divineValue: 1.2, primaryValue: 1.2 }, { league: 'Standard' }));
  addItem(ledger, entryFromQuote(divineItem(), DIVINE_QUOTE, { league: 'Hardcore' }));
  assert.equal(ledger.tabs[0].rows.length, 3);
  const sum = summarize(ledger, RATES);
  assert.equal(sum.leagues.length, 2);
  assert.equal(sum.leagues.find((entry) => entry.league === 'Standard').totalDivine, 30 + 36);
  assert.equal(sum.leagues.find((entry) => entry.league === 'Hardcore').totalDivine, 30);
});

test('вкладки: создание, переименование, переключение, наполнение и удаление', () => {
  const ledger = createLedger();
  ensureDefaultTab(ledger, { id: 'tab-1', now: '2026-12-30T10:00:00.000Z' });
  const second = addTab(ledger, 'Валюта', { id: 'tab-2', now: '2026-12-30T10:01:00.000Z' });
  assert.equal(second.ok, true);
  assert.equal(ledger.activeTabId, 'tab-2');
  const third = addTab(ledger, 'Валюта', { id: 'tab-3', now: '2026-12-30T10:02:00.000Z' });
  assert.equal(third.tab.name, 'Валюта 2', 'имена вкладок уникальны');

  addItem(ledger, entryFromQuote(divineItem(), DIVINE_QUOTE, { league: 'Standard' }), { now: '2026-12-30T10:03:00.000Z' });
  assert.equal(ledger.tabs.find((tab) => tab.id === 'tab-3').rows.length, 1);
  assert.equal(ledger.tabs.find((tab) => tab.id === 'tab-1').rows.length, 0);

  assert.equal(setActiveTab(ledger, 'tab-1').ok, true);
  addItem(ledger, entryFromQuote(divineItem(), { ...DIVINE_QUOTE, divineValue: 2, primaryValue: 2 }, { league: 'Standard' }));
  let sum = summarize(ledger, RATES);
  assert.equal(sum.tabs.find((tab) => tab.id === 'tab-1').totalDivine, 60);
  assert.equal(sum.tabs.find((tab) => tab.id === 'tab-3').totalDivine, 30);
  assert.equal(sum.totalDivine, 90);

  assert.equal(renameTab(ledger, 'tab-2', '  Валюта   и руны ').ok, true);
  assert.equal(ledger.tabs.find((tab) => tab.id === 'tab-2').name, 'Валюта и руны');
  assert.equal(renameTab(ledger, 'tab-2', '').ok, false);
  assert.equal(renameTab(ledger, 'missing', 'X').ok, false);
  assert.equal(setActiveTab(ledger, 'missing').ok, false);

  // Активная вкладка удаляется — активной становится соседняя.
  setActiveTab(ledger, 'tab-3');
  const deleted = deleteTab(ledger, 'tab-3', { now: '2026-12-30T10:04:00.000Z' });
  assert.equal(deleted.ok, true);
  assert.equal(ledger.tabs.length, 2);
  assert.notEqual(ledger.activeTabId, 'tab-3');
  assert.ok(ledger.tabs.some((tab) => tab.id === ledger.activeTabId));

  // Последняя вкладка не оставляет смету без вкладки.
  deleteTab(ledger, ledger.tabs[0].id);
  deleteTab(ledger, ledger.tabs[0].id);
  assert.equal(ledger.tabs.length, 1);
  assert.equal(ledger.activeTabId, ledger.tabs[0].id);
  assert.equal(ledger.tabs[0].name, DEFAULT_TAB_NAME);
});

test('режим сбора, отмена последнего, удаление строки, очистка вкладки и всей сметы', () => {
  const ledger = normalizeLedger(null, { newId: () => 'tab-1', now: '2026-12-30T10:00:00.000Z' });
  assert.equal(ledger.collecting, false);
  assert.equal(setCollecting(ledger, true, { now: '2026-12-30T10:00:01.000Z' }).collecting, true);
  assert.equal(ledger.collecting, true);
  assert.equal(undoLast(ledger).ok, false, 'без добавлений отменять нечего');

  const added = addItem(ledger, entryFromQuote(divineItem(), DIVINE_QUOTE, { league: 'Standard' }), { now: '2026-12-30T10:00:02.000Z' });
  addItem(ledger, entryFromQuote(divineItem(), DIVINE_QUOTE, { league: 'Standard' }), { now: '2026-12-30T10:00:03.000Z' });
  assert.equal(ledger.tabs[0].rows[0].qty, 60);

  const undone = undoLast(ledger, { now: '2026-12-30T10:00:04.000Z' });
  assert.equal(undone.ok, true);
  assert.equal(ledger.tabs[0].rows[0].qty, 30);
  assert.equal(ledger.lastAdded, null);

  addItem(ledger, entryFromQuote(uniqueItem(), { kind: 'unique', id: 'u1', name: 'X', divineValue: 2, baseType: 'Runic Fork' }, { league: 'Standard' }));
  const rows = ledger.tabs[0].rows;
  assert.equal(rows.length, 2);
  const uniqueRow = rows.find((row) => row.source === 'poe.ninja' && row.confidence === 'unique');
  assert.equal(removeRow(ledger, 'tab-1', uniqueRow.key).ok, true);
  assert.equal(ledger.tabs[0].rows.length, 1);
  assert.equal(removeRow(ledger, 'tab-1', uniqueRow.key).ok, false);
  assert.equal(removeRow(ledger, 'missing', added.row.key).ok, false);

  assert.equal(clearTab(ledger, 'tab-1').removed, 1);
  assert.equal(summarize(ledger, RATES).totalDivine, 0);
  addItem(ledger, entryFromQuote(divineItem(), DIVINE_QUOTE, { league: 'Standard' }));
  assert.equal(clearAll(ledger).removed, 1);
  assert.equal(ledger.tabs.length, 1);
  assert.equal(ledger.collecting, true, 'очистка не выключает режим сбора');
  assert.equal(summarize(ledger, RATES).count, 0);

  // Отмена единственного добавления удаляет строку целиком, а не оставляет «1 шт.».
  addItem(ledger, entryFromQuote(divineItem(), DIVINE_QUOTE, { league: 'Standard' }));
  assert.equal(ledger.tabs[0].rows.length, 1);
  const lastUndo = undoLast(ledger);
  assert.equal(lastUndo.ok, true);
  assert.equal(lastUndo.removed, true);
  assert.equal(ledger.tabs[0].rows.length, 0);
  assert.equal(undoLast(ledger).ok, false);
});

test('нормализация битого файла: плохие строки отбрасываются, вкладка остаётся', () => {
  const restored = normalizeLedger({
    schema: 1,
    collecting: true,
    activeTabId: 'nope',
    tabs: [
      { id: 'a', name: 'Тайник', rows: [{ name: 'Без цены', qty: 5 }, { name: 'Divine Orb', qty: 10, unitDivine: 1, source: 'poe.ninja', confidence: 'exchange', league: 'Standard' }] },
      { id: 'a', name: 'Дубль id', rows: [] },
      'мусор',
    ],
  }, { newId: () => 'tab-new', now: '2026-12-30T10:00:00.000Z' });
  assert.equal(restored.collecting, true);
  assert.ok(restored.tabs.length >= 1);
  assert.equal(new Set(restored.tabs.map((tab) => tab.id)).size, restored.tabs.length, 'id вкладок уникальны');
  assert.ok(restored.tabs.some((tab) => tab.id === restored.activeTabId));
  const first = restored.tabs.find((tab) => tab.id === 'a');
  assert.equal(first.rows.length, 1);
  assert.equal(first.rows[0].name, 'Divine Orb');
  assert.equal(first.rows[0].qty, 10);

  const empty = normalizeLedger('не json', { newId: () => 'tab-default' });
  assert.equal(empty.tabs.length, 1);
  assert.equal(empty.activeTabId, 'tab-default');
});

test('CSV и JSON: экранирование, сортировка по сумме, итоги и BOM не в ядре', () => {
  const ledger = normalizeLedger(null, { newId: () => 'tab-1', now: '2026-12-30T10:00:00.000Z' });
  addItem(ledger, entryFromQuote(divineItem(), DIVINE_QUOTE, { league: 'Standard' }), { now: '2026-12-30T10:00:01.000Z' });
  addItem(ledger, entryFromQuote(uniqueItem(), { kind: 'unique', id: 'u1', name: 'Runeseeker\'s Call', divineValue: 2, baseType: 'Runic Fork' }, { league: 'Standard' }), { now: '2026-12-30T10:00:02.000Z' });
  // Специально проверяем экранирование точки с запятой и кавычки в названии/базе.
  const tricky = { ...entryFromQuote(divineItem(), { ...DIVINE_QUOTE, divineValue: 3 }, { league: 'Standard' }), name: 'Тест; "кавычки"', identity: 'tricky-1', baseType: 'База; "x"', qty: 1 };
  addItem(ledger, tricky, { now: '2026-12-30T10:00:03.000Z' });

  const csv = toCsv(ledger, RATES);
  assert.equal(csv.charCodeAt(0) === 0xfeff, false, 'BOM добавляет main при записи файла');
  const lines = csv.trimEnd().split('\r\n');
  assert.equal(lines.length, 4);
  assert.ok(lines[0].startsWith('Вкладка;Предмет;База;Редкость;Класс;Количество;Цена за шт. (Divine);Сумма (Divine);Сумма (Exalted);Источник;Точность;Лига;Добавлено'));
  // Первая строка — самая дорогая (Divine ×30 = 30 Divine), затем 3 Divine, затем 2 Divine.
  assert.ok(lines[1].includes('Divine Orb'));
  assert.ok(lines[1].includes('Основная;Divine Orb;Divine Orb;Валюта;Stackable Currency;30;1;30;240;poe.ninja;обмен;Standard;'));
  const trickyLine = lines.find((line) => line.includes('кавычки'));
  assert.ok(trickyLine.includes('"Тест; ""кавычки"""'));
  assert.ok(trickyLine.includes('"База; ""x"""'));
  assert.ok(trickyLine.includes(';3;3;24;'));

  const json = toExportJson(ledger, RATES, '2026-12-30T10:05:00.000Z');
  assert.equal(json.schema, 1);
  assert.equal(json.exportedAt, '2026-12-30T10:05:00.000Z');
  assert.equal(json.summary.totalDivine, 35);
  assert.equal(json.summary.totalExalted, 280);
  assert.equal(json.ledger.tabs.length, 1);
  assert.equal(json.ledger.tabs[0].rows.length, 3);
});

test('StashStore: сохранение и загрузка сметы, режима сбора и активной вкладки', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'price-lens-stash-'));
  const file = path.join(dir, 'stash.json');
  try {
    let clock = 0;
    const options = { newId: (() => { let id = 0; return () => `id-${++id}`; })(), now: () => `2026-12-30T10:00:${String(++clock).padStart(2, '0')}.000Z` };
    const store = new StashStore(file, options);
    assert.equal(store.getCollecting(), false);
    assert.equal(store.getLedger().tabs.length, 1);
    assert.equal(store.setCollecting(true).collecting, true);
    assert.equal(store.addEntry(entryFromQuote(divineItem(), DIVINE_QUOTE, { league: 'Standard' })).ok, true);
    const tab = store.addTab('Уники');
    assert.equal(tab.ok, true);
    assert.equal(store.addEntry(entryFromQuote(uniqueItem(), { kind: 'unique', id: 'u1', name: 'X', divineValue: 4, baseType: 'Runic Fork' }, { league: 'Standard' })).ok, true);
    assert.equal(store.renameTab(tab.tab.id, 'Уникальные').ok, true);

    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(raw.schema, 1);
    assert.equal(raw.collecting, true);
    assert.equal(raw.tabs.length, 2);

    const again = new StashStore(file, options);
    assert.equal(again.getCollecting(), true);
    assert.equal(again.getLedger().tabs.length, 2);
    assert.equal(again.getLedger().activeTabId, tab.tab.id);
    assert.equal(again.getLedger().tabs[1].name, 'Уникальные');
    assert.equal(again.getLedger().tabs[0].rows[0].qty, 30);
    assert.equal(again.getLedger().tabs[1].rows[0].unitDivine, 4);
    const sum = summarize(again.getLedger(), RATES);
    assert.equal(sum.tabs.length, 2);
    assert.equal(sum.totalDivine, 34);

    // Битый файл не роняет загрузку: получаем вкладку по умолчанию.
    fs.writeFileSync(file, '{ broken', 'utf8');
    const recovered = new StashStore(file, options);
    assert.equal(recovered.getLedger().tabs.length, 1);
    assert.equal(recovered.getCollecting(), false);

    assert.equal(recovered.addEntry({ name: 'bad', unitDivine: 0 }).ok, false);
    assert.equal(recovered.addEntry(null).ok, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
