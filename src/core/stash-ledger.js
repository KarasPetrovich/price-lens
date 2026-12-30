'use strict';

/**
 * Смета тайника («Накопитель»): чистая модель без Electron и сети.
 *
 * Каждое нажатие хоткея в режиме сбора добавляет в активную вкладку одну
 * строку-покупку: предмет, количество (размер стопки для стаков) и цену за
 * штуку в Divine. Одинаковые позиции с одинаковой ценой схлопываются в одну
 * строку, поэтому повторные проверки стопок не раздувают смету.
 * Цены берутся из уже готовых оценок: poe.ninja для валюты/уников и Trade2
 * для редких/волшебных/обычных предметов.
 */

const crypto = require('node:crypto');
const { RARITY_LABELS_RU } = require('./item-parser');

const STASH_SCHEMA = 1;
const DEFAULT_TAB_NAME = 'Основная';
const MAX_TABS = 20;
const MAX_ROWS_PER_TAB = 2000;
const MAX_NAME_LENGTH = 120;
const MAX_TEXT_LENGTH = 200;
const MAX_ICON_LENGTH = 500;
const MAX_LEAGUE_LENGTH = 80;

const CONFIDENCE_LABELS = {
  exchange: 'обмен',
  unique: 'уникальный',
  exact: 'точные',
  similar: 'похожие',
  base: 'по базе',
};
const SOURCE_LABELS = {
  'poe.ninja': 'poe.ninja',
  trade2: 'Trade2',
};

function randomId() {
  return crypto.randomUUID();
}

function timestamp(now) {
  if (typeof now === 'function') return now();
  return now || new Date().toISOString();
}

function clampText(value, max = MAX_NAME_LENGTH) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function positive(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function normalizeQty(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(Math.floor(n), 999999);
}

function safeIcon(value) {
  const raw = String(value ?? '').trim();
  return /^https:\/\//i.test(raw) ? raw.slice(0, MAX_ICON_LENGTH) : '';
}

function safeTime(value) {
  const raw = String(value ?? '').trim();
  return raw && Number.isFinite(Date.parse(raw)) ? raw : null;
}

/** Количество для строки сметы: размер стопки у валюты/рун, иначе 1 предмет. */
function stackQuantity(item) {
  const value = Number(item?.stackSize?.value);
  return Number.isFinite(value) && value > 0 ? normalizeQty(value) : 1;
}

function createLedger() {
  return {
    schema: STASH_SCHEMA,
    collecting: false,
    activeTabId: null,
    tabs: [],
    lastAdded: null,
    updatedAt: null,
  };
}

function createTab(id, name, at) {
  return { id, name, createdAt: at, updatedAt: at, rows: [] };
}

function defaultTabName(ledger) {
  const base = DEFAULT_TAB_NAME;
  const used = new Set(ledger.tabs.map((tab) => tab.name.toLowerCase()));
  if (!used.has(base.toLowerCase())) return base;
  for (let index = 2; index < 999; index++) {
    const candidate = `${base} ${index}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return base;
}

function uniqueTabName(ledger, wanted, ignoreId = null) {
  const clean = clampText(wanted, 60) || defaultTabName(ledger);
  const used = new Set(
    ledger.tabs
      .filter((tab) => tab.id !== ignoreId)
      .map((tab) => tab.name.toLowerCase())
  );
  if (!used.has(clean.toLowerCase())) return clean;
  for (let index = 2; index < 999; index++) {
    const candidate = `${clean} ${index}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return clean;
}

function ensureDefaultTab(ledger, options = {}) {
  if (ledger.tabs.length > 0) {
    if (!ledger.tabs.some((tab) => tab.id === ledger.activeTabId)) ledger.activeTabId = ledger.tabs[0].id;
    return ledger.tabs.find((tab) => tab.id === ledger.activeTabId);
  }
  const at = timestamp(options.now);
  const tab = createTab(options.id || randomId(), DEFAULT_TAB_NAME, at);
  ledger.tabs.push(tab);
  ledger.activeTabId = tab.id;
  return tab;
}

function activeTab(ledger) {
  if (!ledger || !Array.isArray(ledger.tabs)) return null;
  return ledger.tabs.find((tab) => tab.id === ledger.activeTabId) || ledger.tabs[0] || null;
}

function makeRowKey(entry) {
  const material = [
    entry.league || '',
    entry.source || '',
    entry.confidence || '',
    entry.identity || entry.name || '',
    entry.name || '',
    entry.baseType || '',
    entry.rarity || '',
    entry.corrupted ? 'c' : '',
    Number(entry.unitDivine).toFixed(6),
  ].join('|');
  return crypto.createHash('sha1').update(material).digest('hex').slice(0, 24);
}

function baseEntry(item, options = {}) {
  return {
    name: clampText(item?.name, MAX_NAME_LENGTH) || 'Предмет',
    baseType: clampText(item?.baseType, MAX_NAME_LENGTH),
    rarity: clampText(item?.rarity, 40) || 'unknown',
    itemClass: clampText(item?.itemClass, 80),
    icon: '',
    corrupted: Boolean(item?.corrupted),
    league: clampText(options.league, MAX_LEAGUE_LENGTH),
    source: '',
    confidence: '',
    identity: '',
    fingerprint: '',
    qty: stackQuantity(item),
    unitDivine: null,
    lowUnitDivine: null,
    highUnitDivine: null,
  };
}

/**
 * Строка сметы из котировки poe.ninja (валюта/уникальный предмет).
 * @param {object} item разобранный предмет (item-parser)
 * @param {object} quote котировка PriceIndex
 */
function entryFromQuote(item, quote, options = {}) {
  if (!item || !quote) return null;
  const unit = positive(quote.divineValue ?? quote.primaryValue);
  if (!unit) return null;
  const entry = baseEntry(item, options);
  const kind = quote.kind === 'unique' ? 'unique' : 'exchange';
  entry.source = 'poe.ninja';
  entry.confidence = kind;
  entry.identity = clampText(`${kind}:${quote.id || quote.name || entry.name}`, MAX_TEXT_LENGTH);
  entry.icon = safeIcon(quote.icon);
  entry.unitDivine = unit;
  entry.corrupted = entry.corrupted || Boolean(quote.corrupted);
  if (!entry.baseType && quote.baseType) entry.baseType = clampText(quote.baseType, MAX_NAME_LENGTH);
  return entry;
}

/**
 * Строка сметы из оценки Trade2 (редкий/волшебный/обычный предмет).
 * @param {object} item разобранный предмет
 * @param {object} market результат TradeMarketService.estimate
 */
function entryFromMarket(item, market, options = {}) {
  if (!item || !market || !market.found) return null;
  const unit = positive(market.divineValue ?? market.primaryValue);
  if (!unit) return null;
  const entry = baseEntry(item, options);
  const mode = ['exact', 'similar', 'base'].includes(market.mode) ? market.mode : 'exact';
  entry.source = 'trade2';
  entry.confidence = mode;
  entry.identity = `trade:${clampText(market.fingerprint || `${market.tradeType || entry.baseType}|${entry.name}`, 160)}`;
  entry.fingerprint = clampText(market.fingerprint || '', 80);
  entry.icon = safeIcon(market.icon);
  entry.unitDivine = unit;
  entry.lowUnitDivine = positive(market.lowDivineValue);
  entry.highUnitDivine = positive(market.highDivineValue);
  if (market.baseType) entry.baseType = clampText(market.baseType, MAX_NAME_LENGTH);
  if (market.league) entry.league = clampText(market.league, MAX_LEAGUE_LENGTH);
  return entry;
}

function rowFromEntry(entry, at) {
  return {
    key: makeRowKey(entry),
    name: entry.name,
    baseType: entry.baseType,
    rarity: entry.rarity,
    itemClass: entry.itemClass,
    icon: entry.icon,
    corrupted: entry.corrupted,
    league: entry.league,
    source: entry.source,
    confidence: entry.confidence,
    identity: entry.identity,
    fingerprint: entry.fingerprint,
    qty: entry.qty,
    unitDivine: entry.unitDivine,
    lowUnitDivine: entry.lowUnitDivine,
    highUnitDivine: entry.highUnitDivine,
    addedAt: at,
    updatedAt: at,
  };
}

function normalizeRow(raw, at) {
  if (!raw || typeof raw !== 'object') return null;
  const unit = positive(raw.unitDivine);
  if (!unit) return null;
  const source = raw.source === 'trade2' ? 'trade2' : 'poe.ninja';
  const confidenceRaw = clampText(raw.confidence, 30);
  const allowed = source === 'trade2' ? ['exact', 'similar', 'base'] : ['exchange', 'unique'];
  const confidence = allowed.includes(confidenceRaw) ? confidenceRaw : allowed[0];
  const row = {
    key: '',
    name: clampText(raw.name, MAX_NAME_LENGTH) || 'Предмет',
    baseType: clampText(raw.baseType, MAX_NAME_LENGTH),
    rarity: clampText(raw.rarity, 40) || 'unknown',
    itemClass: clampText(raw.itemClass, 80),
    icon: safeIcon(raw.icon),
    corrupted: Boolean(raw.corrupted),
    league: clampText(raw.league, MAX_LEAGUE_LENGTH),
    source,
    confidence,
    identity: clampText(raw.identity, MAX_TEXT_LENGTH),
    fingerprint: clampText(raw.fingerprint, 80),
    qty: normalizeQty(raw.qty),
    unitDivine: unit,
    lowUnitDivine: positive(raw.lowUnitDivine),
    highUnitDivine: positive(raw.highUnitDivine),
    addedAt: safeTime(raw.addedAt) || at,
    updatedAt: safeTime(raw.updatedAt) || safeTime(raw.addedAt) || at,
  };
  if (!row.identity) row.identity = `${row.source}:${row.name}`;
  row.key = makeRowKey(row);
  return row;
}

/** Приводит загруженный JSON к актуальной схеме; битые данные не роняют приложение. */
function normalizeLedger(raw, options = {}) {
  const newId = options.newId || randomId;
  const now = timestamp(options.now);
  const ledger = createLedger();
  if (raw && typeof raw === 'object') {
    ledger.collecting = Boolean(raw.collecting);
    const seenTabs = new Set();
    const rawTabs = Array.isArray(raw.tabs) ? raw.tabs.slice(0, MAX_TABS) : [];
    for (const rawTab of rawTabs) {
      if (!rawTab || typeof rawTab !== 'object') continue;
      let id = typeof rawTab.id === 'string' && rawTab.id && !seenTabs.has(rawTab.id) ? rawTab.id : newId();
      while (seenTabs.has(id)) id = newId();
      seenTabs.add(id);
      const name = uniqueTabName(ledger, rawTab.name || `Вкладка ${ledger.tabs.length + 1}`);
      const tab = createTab(id, name, safeTime(rawTab.createdAt) || now);
      tab.updatedAt = safeTime(rawTab.updatedAt) || tab.createdAt;
      const rawRows = Array.isArray(rawTab.rows) ? rawTab.rows : [];
      for (const rawRow of rawRows) {
        if (tab.rows.length >= MAX_ROWS_PER_TAB) break;
        const row = normalizeRow(rawRow, now);
        if (row && !tab.rows.some((existing) => existing.key === row.key)) tab.rows.push(row);
      }
      ledger.tabs.push(tab);
    }
    if (typeof raw.activeTabId === 'string' && ledger.tabs.some((tab) => tab.id === raw.activeTabId)) {
      ledger.activeTabId = raw.activeTabId;
    }
    if (raw.lastAdded && typeof raw.lastAdded === 'object') {
      const tab = ledger.tabs.find((item) => item.id === raw.lastAdded.tabId);
      const row = tab && tab.rows.find((item) => item.key === raw.lastAdded.key);
      if (tab && row) {
        ledger.lastAdded = {
          tabId: tab.id,
          key: row.key,
          qty: normalizeQty(raw.lastAdded.qty),
          name: row.name,
          at: safeTime(raw.lastAdded.at) || now,
        };
      }
    }
  }
  ensureDefaultTab(ledger, { id: newId(), now });
  ledger.updatedAt = safeTime(raw?.updatedAt) || null;
  return ledger;
}

function setCollecting(ledger, enabled, options = {}) {
  ledger.collecting = Boolean(enabled);
  ledger.updatedAt = timestamp(options.now);
  return { ok: true, collecting: ledger.collecting };
}

function addTab(ledger, name, options = {}) {
  if (ledger.tabs.length >= MAX_TABS) return { ok: false, reason: 'too-many-tabs' };
  const at = timestamp(options.now);
  const tab = createTab(options.id || randomId(), uniqueTabName(ledger, name || `Вкладка ${ledger.tabs.length + 1}`), at);
  ledger.tabs.push(tab);
  ledger.activeTabId = tab.id;
  ledger.updatedAt = at;
  return { ok: true, tab };
}

function renameTab(ledger, tabId, name, options = {}) {
  const tab = ledger.tabs.find((item) => item.id === tabId);
  if (!tab) return { ok: false, reason: 'tab-not-found' };
  const clean = clampText(name, 60);
  if (!clean) return { ok: false, reason: 'empty-name' };
  tab.name = uniqueTabName(ledger, clean, tabId);
  tab.updatedAt = timestamp(options.now);
  ledger.updatedAt = tab.updatedAt;
  return { ok: true, tab };
}

function setActiveTab(ledger, tabId) {
  const tab = ledger.tabs.find((item) => item.id === tabId);
  if (!tab) return { ok: false, reason: 'tab-not-found' };
  ledger.activeTabId = tab.id;
  return { ok: true, tab };
}

function deleteTab(ledger, tabId, options = {}) {
  const index = ledger.tabs.findIndex((tab) => tab.id === tabId);
  if (index < 0) return { ok: false, reason: 'tab-not-found' };
  const [removed] = ledger.tabs.splice(index, 1);
  const at = timestamp(options.now);
  if (ledger.tabs.length === 0) {
    const tab = createTab(options.id || randomId(), DEFAULT_TAB_NAME, at);
    ledger.tabs.push(tab);
    ledger.activeTabId = tab.id;
  } else if (ledger.activeTabId === removed.id) {
    ledger.activeTabId = ledger.tabs[Math.min(index, ledger.tabs.length - 1)].id;
  }
  if (ledger.lastAdded && ledger.lastAdded.tabId === removed.id) ledger.lastAdded = null;
  ledger.updatedAt = at;
  return { ok: true, activeTabId: ledger.activeTabId };
}

function addItem(ledger, entry, options = {}) {
  if (!entry || typeof entry !== 'object') return { ok: false, reason: 'bad-entry' };
  const unit = positive(entry.unitDivine);
  if (!unit) return { ok: false, reason: 'bad-price' };
  const at = timestamp(options.now);
  const tab = activeTab(ledger) || ensureDefaultTab(ledger, { now: at });
  const prepared = {
    ...entry,
    qty: normalizeQty(entry.qty),
    unitDivine: unit,
    lowUnitDivine: positive(entry.lowUnitDivine),
    highUnitDivine: positive(entry.highUnitDivine),
  };
  const key = makeRowKey(prepared);
  const existing = tab.rows.find((row) => row.key === key);
  if (existing) {
    existing.qty = normalizeQty(existing.qty + prepared.qty);
    existing.updatedAt = at;
    ledger.lastAdded = { tabId: tab.id, key, qty: prepared.qty, name: existing.name, at };
    ledger.updatedAt = at;
    return { ok: true, added: true, created: false, row: existing, tab };
  }
  if (tab.rows.length >= MAX_ROWS_PER_TAB) return { ok: false, reason: 'tab-full' };
  const row = rowFromEntry(prepared, at);
  row.key = key;
  tab.rows.push(row);
  tab.updatedAt = at;
  ledger.lastAdded = { tabId: tab.id, key, qty: row.qty, name: row.name, at };
  ledger.updatedAt = at;
  return { ok: true, added: true, created: true, row, tab };
}

function undoLast(ledger, options = {}) {
  const last = ledger.lastAdded;
  if (!last) return { ok: false, reason: 'nothing-to-undo' };
  const tab = ledger.tabs.find((item) => item.id === last.tabId);
  const row = tab && tab.rows.find((item) => item.key === last.key);
  if (!tab || !row) {
    ledger.lastAdded = null;
    return { ok: false, reason: 'row-not-found' };
  }
  const at = timestamp(options.now);
  const remaining = row.qty - normalizeQty(last.qty);
  if (remaining <= 0) {
    tab.rows = tab.rows.filter((item) => item.key !== row.key);
  } else {
    row.qty = remaining;
    row.updatedAt = at;
  }
  tab.updatedAt = at;
  ledger.activeTabId = tab.id;
  ledger.lastAdded = null;
  ledger.updatedAt = at;
  return { ok: true, tab, key: row.key, removed: remaining <= 0 };
}

function removeRow(ledger, tabId, key, options = {}) {
  const tab = ledger.tabs.find((item) => item.id === tabId);
  if (!tab) return { ok: false, reason: 'tab-not-found' };
  const index = tab.rows.findIndex((row) => row.key === key);
  if (index < 0) return { ok: false, reason: 'row-not-found' };
  tab.rows.splice(index, 1);
  const at = timestamp(options.now);
  tab.updatedAt = at;
  if (ledger.lastAdded && ledger.lastAdded.tabId === tabId && ledger.lastAdded.key === key) ledger.lastAdded = null;
  ledger.updatedAt = at;
  return { ok: true };
}

function clearTab(ledger, tabId, options = {}) {
  const tab = ledger.tabs.find((item) => item.id === tabId);
  if (!tab) return { ok: false, reason: 'tab-not-found' };
  const removed = tab.rows.length;
  tab.rows = [];
  const at = timestamp(options.now);
  tab.updatedAt = at;
  if (ledger.lastAdded && ledger.lastAdded.tabId === tabId) ledger.lastAdded = null;
  ledger.updatedAt = at;
  return { ok: true, removed };
}

function clearAll(ledger, options = {}) {
  let removed = 0;
  const at = timestamp(options.now);
  for (const tab of ledger.tabs) {
    removed += tab.rows.length;
    tab.rows = [];
    tab.updatedAt = at;
  }
  ledger.lastAdded = null;
  ledger.updatedAt = at;
  return { ok: true, removed };
}

/** Итоги по всей смете и по вкладкам. Цены — в Divine; Exalted/Chaos — по текущим курсам. */
function summarize(ledger, rates = {}) {
  const exRate = positive(rates?.exalted);
  const chRate = positive(rates?.chaos);
  const tabs = [];
  const leagueMap = new Map();
  let total = 0;
  let low = 0;
  let high = 0;
  let count = 0;
  let rowCount = 0;
  for (const tab of ledger.tabs) {
    let tabTotal = 0;
    let tabCount = 0;
    for (const row of tab.rows) {
      const qty = normalizeQty(row.qty);
      const unit = positive(row.unitDivine) || 0;
      const rowTotal = qty * unit;
      const rowLow = qty * (row.lowUnitDivine ?? unit);
      const rowHigh = qty * (row.highUnitDivine ?? unit);
      tabTotal += rowTotal;
      tabCount += qty;
      total += rowTotal;
      low += rowLow;
      high += rowHigh;
      count += qty;
      rowCount++;
      const league = row.league || '';
      const entry = leagueMap.get(league) || { league, totalDivine: 0, count: 0 };
      entry.totalDivine += rowTotal;
      entry.count += qty;
      leagueMap.set(league, entry);
    }
    tabs.push({
      id: tab.id,
      name: tab.name,
      totalDivine: tabTotal,
      count: tabCount,
      rows: tab.rows.length,
      updatedAt: tab.updatedAt || null,
    });
  }
  const leagues = [...leagueMap.values()].sort((a, b) => b.totalDivine - a.totalDivine);
  return {
    collecting: Boolean(ledger.collecting),
    activeTabId: ledger.activeTabId,
    tabs,
    leagues,
    totalDivine: total,
    lowDivine: low,
    highDivine: high,
    totalExalted: exRate ? total * exRate : null,
    totalChaos: chRate ? total * chRate : null,
    lowExalted: exRate ? low * exRate : null,
    highExalted: exRate ? high * exRate : null,
    lowChaos: chRate ? low * chRate : null,
    highChaos: chRate ? high * chRate : null,
    count,
    rows: rowCount,
    rates: { exalted: exRate, chaos: chRate },
    updatedAt: ledger.updatedAt || null,
  };
}

function csvField(value) {
  const text = String(value ?? '');
  return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function csvNumber(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '';
  return String(Number(n.toFixed(6)));
}

/** CSV для Excel: разделитель «;», UTF-8 BOM добавляет вызывающая сторона. */
function toCsv(ledger, rates = {}) {
  const exRate = positive(rates?.exalted);
  const header = [
    'Вкладка',
    'Предмет',
    'База',
    'Редкость',
    'Класс',
    'Количество',
    'Цена за шт. (Divine)',
    'Сумма (Divine)',
    'Сумма (Exalted)',
    'Источник',
    'Точность',
    'Лига',
    'Добавлено',
  ];
  const lines = [header.map(csvField).join(';')];
  for (const tab of ledger.tabs) {
    const rows = [...tab.rows].sort((a, b) => {
      const delta = b.qty * b.unitDivine - a.qty * a.unitDivine;
      return delta !== 0 ? delta : String(a.name).localeCompare(String(b.name), 'ru');
    });
    for (const row of rows) {
      const sum = row.qty * row.unitDivine;
      lines.push(
        [
          tab.name,
          row.name,
          row.baseType,
          RARITY_LABELS_RU[row.rarity] || row.rarity,
          row.itemClass,
          row.qty,
          csvNumber(row.unitDivine),
          csvNumber(sum),
          exRate ? csvNumber(sum * exRate) : '',
          SOURCE_LABELS[row.source] || row.source,
          CONFIDENCE_LABELS[row.confidence] || row.confidence,
          row.league || '',
          row.addedAt || '',
        ]
          .map(csvField)
          .join(';')
      );
    }
  }
  return `${lines.join('\r\n')}\r\n`;
}

function toExportJson(ledger, rates = {}, at = new Date().toISOString()) {
  return {
    schema: STASH_SCHEMA,
    exportedAt: at,
    rates: { exalted: positive(rates?.exalted), chaos: positive(rates?.chaos) },
    summary: summarize(ledger, rates),
    ledger,
  };
}

module.exports = {
  STASH_SCHEMA,
  DEFAULT_TAB_NAME,
  MAX_TABS,
  MAX_ROWS_PER_TAB,
  CONFIDENCE_LABELS,
  SOURCE_LABELS,
  createLedger,
  createTab,
  ensureDefaultTab,
  activeTab,
  stackQuantity,
  makeRowKey,
  entryFromQuote,
  entryFromMarket,
  normalizeLedger,
  normalizeRow,
  setCollecting,
  addTab,
  renameTab,
  setActiveTab,
  deleteTab,
  addItem,
  undoLast,
  removeRow,
  clearTab,
  clearAll,
  summarize,
  toCsv,
  toExportJson,
  csvField,
};
