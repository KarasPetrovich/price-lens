'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  clipboard,
  dialog,
  globalShortcut,
  ipcMain,
  nativeImage,
  screen,
  shell,
} = require('electron');
const { SettingsStore } = require('./settings-store');
const { HistoryStore } = require('./history-store');
const { StashStore } = require('./stash-store');
const { AdvisorStore } = require('./advisor-store');
const { OptimizerService } = require('./optimizer-service');
const { LabStore } = require('./lab-store');
const { CraftStore } = require('./craft-store');
const { BuildLab } = require('../core/build-lab');
const { CraftEngine } = require('../core/craft-engine');
const craftRu = require('../core/craft-ru');
const { PriceService } = require('../core/price-service');
const { TradeMarketService } = require('../core/trade-market-service');
const { summarize: summarizeStash, toCsv: stashToCsv, toExportJson: stashToExportJson, entryFromQuote, entryFromMarket } = require('../core/stash-ledger');
const { getAdvisorCatalog, PROFILES } = require('../core/build-advisor');
const { BuildMetaService } = require('../core/build-meta');
const { parseItemText } = require('../core/item-parser');
const { IDS: CURRENCY_IDS } = require('../core/currency');
const { nameKey, containsCyrillic } = require('../core/text');
const { getNative } = require('./native');

const APP_NAME = 'Price Lens';
const ROOT = path.join(__dirname, '..', '..');
const ASSETS_DIR = path.join(ROOT, 'assets');
const RENDERER_DIR = path.join(ROOT, 'src', 'renderer');
const PRELOAD_PATH = path.join(ROOT, 'src', 'preload', 'preload.js');
const PACKAGE_VERSION = require('../../package.json').version;

const HOTKEY_OPTIONS = [
  { id: 'CommandOrControl+D', label: 'Ctrl + D' },
  { id: 'CommandOrControl+Shift+D', label: 'Ctrl + Shift + D' },
  { id: 'Alt+D', label: 'Alt + D' },
  { id: 'F9', label: 'F9' },
];
const HOTKEYS = new Map(HOTKEY_OPTIONS.map((entry) => [entry.id, entry.label]));
const QUICK_HOTKEY_OPTIONS = [{ id: '', label: 'Выключена' }, ...HOTKEY_OPTIONS];
const QUICK_HOTKEYS = new Map(QUICK_HOTKEY_OPTIONS.map((entry) => [entry.id, entry.label]));
const STASH_CURRENCIES = new Set(CURRENCY_IDS);
const POSITIONS = new Set(['cursor', 'right', 'left']);
const CAPTURE_MODES = new Set(['auto', 'clipboard']);
const HIDE_DELAYS = new Set([0, 5, 10, 15, 20, 30, 60]);
const SCALES = new Set([0.9, 1, 1.1, 1.2]);
const BOOLEAN_KEYS = ['showTrend', 'showSecondary', 'showLiquidity', 'onlyInGame', 'launchAtLogin'];

app.setName(APP_NAME);
if (process.env.PRICE_LENS_DATA_DIR) {
  app.setPath('userData', path.resolve(process.env.PRICE_LENS_DATA_DIR));
}
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  main();
}

function main() {
  let settings = null;
  let history = null;
  let stashStore = null;
  let advisorStore = null;
  let buildMeta = null;
  let optimizer = null;
  let lab = null;
  let labStore = null;
  let labTreeCache = null;
  let craft = null;
  let craftStore = null;
  let priceService = null;
  let tradeMarket = null;
  let dashboardWindow = null;
  let overlayWindow = null;
  let tray = null;
  let isQuitting = false;
  let overlayReady = null;
  let hotkeyRegistered = false;
  let hotkeyError = null;
  let quickHotkeyRegistered = false;
  let quickHotkeyError = null;
  let gameActive = false;
  let gameTimer = null;
  let hideTimer = null;
  let checking = false;
  let overlayState = { kind: 'idle' };
  let lastCheck = null;
  let overlayShownFromGame = false;
  let initialized = false;
  const native = getNative();
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function log(...args) {
    const line = `[${new Date().toISOString()}] ${args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')}`;
    try {
      console.log(line);
      if (app.isReady()) {
        const dir = path.join(app.getPath('userData'), 'logs');
        fs.mkdirSync(dir, { recursive: true });
        fs.appendFileSync(path.join(dir, 'price-lens.log'), line + '\n', 'utf8');
      }
    } catch {
      /* логирование не должно ронять приложение */
    }
  }

  function sendTo(window, channel, payload) {
    if (window && !window.isDestroyed() && window.webContents && !window.webContents.isDestroyed()) {
      try {
        window.webContents.send(channel, payload);
      } catch {
        /* окно могло закрыться между проверкой и отправкой */
      }
    }
  }

  function broadcast(channel, payload) {
    sendTo(dashboardWindow, channel, payload);
  }

  function hotkeyLabel(accelerator) {
    return HOTKEYS.get(accelerator) || accelerator;
  }

  function quickHotkeyLabel(accelerator) {
    if (!accelerator) return '';
    return QUICK_HOTKEYS.get(accelerator) || accelerator;
  }

  function overlaySettings() {
    const s = settings.getAll();
    return {
      hotkey: s.hotkey,
      hotkeyLabel: hotkeyLabel(s.hotkey),
      quickHotkey: s.quickHotkey,
      quickHotkeyLabel: quickHotkeyLabel(s.quickHotkey),
      captureMode: s.captureMode,
      position: s.position,
      hideDelaySeconds: s.hideDelaySeconds,
      opacity: s.opacity,
      overlayScale: s.overlayScale,
      showTrend: s.showTrend,
      showSecondary: s.showSecondary,
      showLiquidity: s.showLiquidity,
      onlyInGame: s.onlyInGame,
    };
  }

  function quoteTimestamp(quote) {
    if (!quote || !priceService?.snapshot) return null;
    const bucket = quote.kind === 'unique' ? priceService.snapshot.stash : priceService.snapshot.exchange;
    return bucket?.[quote.category]?.fetchedAt || priceService.snapshot.updatedAt || null;
  }

  function clientQuote(quote) {
    if (!quote) return null;
    return {
      id: quote.id,
      name: quote.name,
      displayNameRu: quote.displayNameRu || '',
      baseType: quote.baseType || '',
      displayBaseRu: quote.displayBaseRu || '',
      kind: quote.kind,
      rarity: quote.rarity,
      category: quote.category,
      categoryLabel: quote.categoryLabel,
      icon: quote.icon || '',
      divineValue: quote.divineValue ?? quote.primaryValue,
      exaltedValue: quote.exaltedValue ?? null,
      chaosValue: quote.chaosValue ?? null,
      primaryValue: quote.primaryValue,
      listingCount: quote.listingCount ?? null,
      volume: quote.volume ?? null,
      trend: quote.trend ?? null,
      corrupted: Boolean(quote.corrupted),
      detailsId: quote.detailsId || '',
      fetchedAt: quoteTimestamp(quote),
    };
  }

  function clientMarket(market) {
    if (!market) return null;
    return {
      found: Boolean(market.found),
      reason: market.reason || null,
      message: market.message || '',
      retryAfterMs: market.retryAfterMs || null,
      notice: market.notice || '',
      warning: market.warning || '',
      source: market.source || 'pathofexile.com/trade2',
      league: market.league || null,
      language: market.language || 'en',
      mode: market.mode || null,
      rarity: market.rarity || null,
      baseType: market.baseType || '',
      tradeType: market.tradeType || '',
      icon: market.icon || '',
      divineValue: market.divineValue ?? null,
      exaltedValue: market.exaltedValue ?? null,
      chaosValue: market.chaosValue ?? null,
      primaryValue: market.primaryValue ?? null,
      lowDivineValue: market.lowDivineValue ?? null,
      highDivineValue: market.highDivineValue ?? null,
      lowExaltedValue: market.lowExaltedValue ?? null,
      highExaltedValue: market.highExaltedValue ?? null,
      lowChaosValue: market.lowChaosValue ?? null,
      highChaosValue: market.highChaosValue ?? null,
      rates: market.rates || null,
      sampleCount: market.sampleCount ?? 0,
      fetchedCount: market.fetchedCount ?? 0,
      rawSampleCount: market.rawSampleCount ?? null,
      outliersRemoved: market.outliersRemoved ?? 0,
      sampleSize: market.sampleSize ?? null,
      quick: Boolean(market.quick),
      reserve: Boolean(market.reserve),
      reserveKind: market.reserveKind || null,
      reserveAsOf: market.reserveAsOf || null,
      reserveAgeMs: market.reserveAgeMs ?? null,
      reserveSamples: market.reserveSamples ?? null,
      rateLimited: Boolean(market.rateLimited),
      freshness: market.freshness || null,
      appliedFilters: market.appliedFilters || null,
      cached: Boolean(market.cached),
      cacheAgeMs: market.cacheAgeMs ?? null,
      totalListings: market.totalListings ?? 0,
      statCount: market.statCount ?? 0,
      matchedStatCount: market.matchedStatCount ?? 0,
      minMatched: market.minMatched ?? 0,
      totalModLines: market.totalModLines ?? 0,
      stats: Array.isArray(market.stats)
        ? market.stats.map(({ raw, statId, template, value, group }) => ({ raw, statId, template, value, group }))
        : [],
      ignoredMods: Array.isArray(market.ignoredMods) ? market.ignoredMods.slice(0, 16) : [],
      tradeUrl: market.tradeUrl || '',
      fetchedAt: market.fetchedAt || null,
      tracking: market.tracking
        ? {
            previousDivineValue: market.tracking.previousDivineValue ?? null,
            previousAt: market.tracking.previousAt || null,
            deltaPercent: market.tracking.deltaPercent ?? null,
            observations: market.tracking.observations ?? 0,
          }
        : null,
    };
  }

  // ─────────────────────────── смета тайника ───────────────────────────

  function stashRates() {
    const rates = priceService?.index?.rates || {};
    return {
      exalted: Number(rates.exalted) > 0 ? Number(rates.exalted) : null,
      chaos: Number(rates.chaos) > 0 ? Number(rates.chaos) : null,
    };
  }

  function stashPayload() {
    const ledger = stashStore.getLedger();
    return {
      ledger,
      summary: summarizeStash(ledger, stashRates()),
      rates: stashRates(),
      league: priceService?.league || null,
      hotkeyLabel: hotkeyLabel(settings?.get?.('hotkey') || 'CommandOrControl+D'),
      currency: settings?.get?.('stashCurrency') || 'divine',
      version: PACKAGE_VERSION,
    };
  }

  function emitStash() {
    const payload = stashPayload();
    broadcast('stash:changed', payload);
    return payload;
  }

  /**
   * Если включён режим сбора, добавляет успешную проверку в активную вкладку сметы.
   * Возвращает краткую сводку для карточки оверлея; null — режим выключен.
   */
  function stashCapture(item, result, market = null) {
    if (!stashStore || !stashStore.getCollecting()) return null;
    // Резервная оценка из истории не должна попадать в смету как свежая цена.
    if (market?.reserve) return { collecting: true, added: false, reason: 'reserve' };
    const league = priceService?.league || market?.league || null;
    let entry = null;
    try {
      entry = market
        ? entryFromMarket(item, market, { league })
        : entryFromQuote(item, result?.quote, { league });
    } catch (error) {
      log('stash entry failed', String(error));
      entry = null;
    }
    if (!entry) return { collecting: true, added: false, reason: 'no-price' };
    const added = stashStore.addEntry(entry);
    if (!added.ok) return { collecting: true, added: false, reason: added.reason || 'not-added' };
    const payload = emitStash();
    return {
      collecting: true,
      added: true,
      tabName: added.tab?.name || '',
      qty: entry.qty,
      itemTotalDivine: entry.qty * entry.unitDivine,
      totalDivine: payload.summary.totalDivine,
      count: payload.summary.count,
      rows: payload.summary.rows,
      league: entry.league || null,
    };
  }

  function applyStashAction(input) {
    const action = input && typeof input === 'object' ? input : {};
    const type = String(action.type || '');
    const tabId = typeof action.tabId === 'string' ? action.tabId : '';
    const key = typeof action.key === 'string' ? action.key : '';
    let result;
    switch (type) {
      case 'set-collecting':
        result = stashStore.setCollecting(Boolean(action.enabled));
        break;
      case 'add-tab':
        result = stashStore.addTab(typeof action.name === 'string' ? action.name : '');
        break;
      case 'rename-tab':
        result = stashStore.renameTab(tabId, typeof action.name === 'string' ? action.name : '');
        break;
      case 'set-active-tab':
        result = stashStore.setActiveTab(tabId);
        break;
      case 'delete-tab':
        result = stashStore.deleteTab(tabId);
        break;
      case 'remove-row':
        result = stashStore.removeRow(tabId, key);
        break;
      case 'clear-tab':
        result = stashStore.clearTab(tabId);
        break;
      case 'clear-all':
        result = stashStore.clearAll();
        break;
      case 'undo-last':
        result = stashStore.undoLast();
        break;
      default:
        result = { ok: false, reason: 'unknown-action' };
    }
    const payload = emitStash();
    refreshTray();
    return { ...payload, action: result };
  }

  async function exportStash(format) {
    const kind = format === 'json' ? 'json' : 'csv';
    const now = new Date();
    const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const defaultPath = path.join(app.getPath('documents'), `Price Lens - тайник ${stamp}.${kind}`);
    const options = {
      title: 'Экспорт сметы тайника',
      defaultPath,
      filters:
        kind === 'csv'
          ? [{ name: 'Таблица CSV', extensions: ['csv'] }]
          : [{ name: 'Данные JSON', extensions: ['json'] }],
    };
    try {
      const win = dashboardWindow && !dashboardWindow.isDestroyed() ? dashboardWindow : null;
      const chosen = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
      if (!chosen || chosen.canceled || !chosen.filePath) return { ok: false, canceled: true };
      const ledger = stashStore.getLedger();
      const rates = stashRates();
      if (kind === 'csv') fs.writeFileSync(chosen.filePath, `\uFEFF${stashToCsv(ledger, rates)}`, 'utf8');
      else fs.writeFileSync(chosen.filePath, JSON.stringify(stashToExportJson(ledger, rates, now.toISOString()), null, 2), 'utf8');
      log('stash export', kind, chosen.filePath);
      return { ok: true, filePath: chosen.filePath, format: kind };
    } catch (error) {
      log('stash export failed', String(error && error.message ? error.message : error));
      return { ok: false, error: String(error && error.message ? error.message : error) };
    }
  }

  // ─────────────────────────── окна ───────────────────────────

  function createOverlayWindow() {
    overlayWindow = new BrowserWindow({
      width: 1280,
      height: 720,
      x: 0,
      y: 0,
      transparent: true,
      frame: false,
      backgroundColor: '#00000000',
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      movable: false,
      focusable: false,
      hasShadow: false,
      show: false,
      fullscreenable: false,
      minimizable: false,
      maximizable: false,
      acceptFirstMouse: false,
      enableLargerThanScreen: true,
      title: 'Price Lens Overlay',
      webPreferences: {
        preload: PRELOAD_PATH,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false,
        spellcheck: false,
        devTools: !app.isPackaged,
      },
    });
    overlayWindow.setAlwaysOnTop(true, 'screen-saver');
    overlayWindow.setIgnoreMouseEvents(true);
    overlayWindow.setSkipTaskbar(true);
    overlayWindow.setMenuBarVisibility(false);
    overlayWindow.setOpacity(Number(settings.get('opacity')) || 1);
    overlayWindow.on('close', (event) => {
      if (!isQuitting) {
        event.preventDefault();
        overlayWindow.hide();
      }
    });
    overlayWindow.on('closed', () => {
      overlayWindow = null;
    });
    overlayReady = overlayWindow.webContents.loadFile(path.join(RENDERER_DIR, 'overlay.html'));
  }

  function createDashboardWindow(showOnReady = true) {
    dashboardWindow = new BrowserWindow({
      width: 1220,
      height: 800,
      minWidth: 980,
      minHeight: 680,
      show: false,
      title: 'Price Lens — цены Path of Exile 2',
      icon: path.join(ASSETS_DIR, 'icon.png'),
      backgroundColor: '#090b10',
      autoHideMenuBar: true,
      webPreferences: {
        preload: PRELOAD_PATH,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
        devTools: !app.isPackaged,
      },
    });
    dashboardWindow.setMenuBarVisibility(false);
    dashboardWindow.loadFile(path.join(RENDERER_DIR, 'dashboard.html'));
    dashboardWindow.once('ready-to-show', () => {
      if (showOnReady) dashboardWindow.show();
    });
    dashboardWindow.on('close', (event) => {
      if (!isQuitting) {
        event.preventDefault();
        dashboardWindow.hide();
      }
    });
    dashboardWindow.on('closed', () => {
      dashboardWindow = null;
    });
    dashboardWindow.webContents.setWindowOpenHandler(({ url }) => {
      openAllowedExternal(url);
      return { action: 'deny' };
    });
    dashboardWindow.webContents.on('will-navigate', (event, url) => {
      if (url !== dashboardWindow.webContents.getURL()) {
        event.preventDefault();
        openAllowedExternal(url);
      }
    });
  }

  function showDashboard() {
    if (!dashboardWindow || dashboardWindow.isDestroyed()) {
      createDashboardWindow(true);
      return;
    }
    if (dashboardWindow.isMinimized()) dashboardWindow.restore();
    dashboardWindow.show();
    dashboardWindow.focus();
  }

  function openAllowedExternal(rawUrl) {
    try {
      const url = new URL(rawUrl);
      const allowed =
        (url.protocol === 'https:' &&
          (url.hostname === 'poe.ninja' ||
            url.hostname === 'www.pathofexile.com' ||
            url.hostname === 'pathofexile.com' ||
            url.hostname === 'ru.pathofexile.com'));
      if (allowed) shell.openExternal(url.toString());
    } catch {
      /* некорректный URL игнорируется */
    }
  }

  function buildTrayMenu() {
    return Menu.buildFromTemplate([
      { label: 'Открыть Price Lens', click: () => showDashboard() },
      { type: 'separator' },
      {
        label: `Проверить предмет (${hotkeyLabel(settings.get('hotkey'))})`,
        enabled: hotkeyRegistered,
        click: () => {
          // Пункт меню — это ручное действие пользователя. Если игра не в
          // фокусе, будет прочитан уже скопированный предмет.
          triggerPriceCheck('tray').catch((error) => log('tray check error', String(error)));
        },
      },
      ...(settings.get('quickHotkey')
        ? [
            {
              label: `Быстрая проверка по базе (${quickHotkeyLabel(settings.get('quickHotkey'))})`,
              enabled: quickHotkeyRegistered,
              click: () => {
                triggerPriceCheck('tray-quick', { quick: true }).catch((error) => log('tray quick check error', String(error)));
              },
            },
          ]
        : []),
      {
        label: 'Скрыть карточку',
        enabled: overlayWindow ? overlayWindow.isVisible() : false,
        click: () => hideOverlay(),
      },
      {
        label: 'Сбор в тайник',
        type: 'checkbox',
        checked: Boolean(stashStore && stashStore.getCollecting()),
        click: (item) => {
          if (!stashStore) return;
          stashStore.setCollecting(Boolean(item && item.checked));
          emitStash();
          refreshTray();
        },
      },
      {
        label: 'Обновить цены',
        enabled: Boolean(priceService && priceService.league) && !priceService.refreshing,
        click: () => {
          if (priceService) priceService.refresh({ force: true }).catch((error) => log('refresh error', String(error)));
        },
      },
      { type: 'separator' },
      {
        label: 'Выход',
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]);
  }

  function createTray() {
    try {
      const icon = nativeImage.createFromPath(path.join(ASSETS_DIR, 'tray.png'));
      tray = new Tray(icon);
      tray.setToolTip('Price Lens — цены Path of Exile 2');
      tray.setContextMenu(buildTrayMenu());
      tray.on('double-click', () => showDashboard());
      tray.on('click', () => showDashboard());
    } catch (error) {
      log('tray unavailable', String(error));
      tray = null;
    }
  }

  function refreshTray() {
    if (tray) {
      try {
        tray.setContextMenu(buildTrayMenu());
      } catch {
        /* ignore */
      }
    }
  }

  // ─────────────────────────── оверлей ───────────────────────────

  function pushOverlayState() {
    sendTo(overlayWindow, 'overlay:state', overlayState);
  }

  function hideOverlay() {
    if (hideTimer) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.hide();
    }
    overlayState = { kind: 'idle' };
    refreshTray();
  }

  function scheduleHide(seconds) {
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = null;
    if (seconds > 0) {
      hideTimer = setTimeout(() => hideOverlay(), seconds * 1000);
    }
  }

  function prepareOverlay(point) {
    const display = screen.getDisplayNearestPoint(point);
    const bounds = display.bounds;
    const current = overlayWindow.getBounds();
    if (current.x !== bounds.x || current.y !== bounds.y || current.width !== bounds.width || current.height !== bounds.height) {
      overlayWindow.setBounds(bounds);
    }
    return {
      cursor: { x: Math.round(point.x - bounds.x), y: Math.round(point.y - bounds.y) },
      viewport: { width: bounds.width, height: bounds.height },
    };
  }

  async function showOverlayState(state, { cursor, viewport }) {
    const fallbackSource = {
      name: 'poe.ninja',
      league: priceService?.league || null,
      updatedAt: state.quote?.fetchedAt || priceService?.snapshot?.updatedAt || null,
      mode: priceService?.getStatus().mode || 'empty',
    };
    const source = {
      ...fallbackSource,
      ...(state.source && typeof state.source === 'object' ? state.source : {}),
    };
    overlayState = {
      ...state,
      cursor,
      viewport,
      settings: overlaySettings(),
      source,
    };
    try {
      await overlayReady;
    } catch {
      /* страница уже загружена или окно закрыто */
    }
    if (!overlayWindow || overlayWindow.isDestroyed()) return;
    pushOverlayState();
    overlayWindow.setOpacity(Number(settings.get('opacity')) || 1);
    overlayWindow.showInactive();
    refreshTray();
  }

  function overlayGeometry() {
    const point = screen.getCursorScreenPoint();
    return prepareOverlay(point);
  }

  async function showSimpleState(state, hideSeconds) {
    const geometry = overlayGeometry();
    await showOverlayState(state, geometry);
    scheduleHide(hideSeconds);
  }

  // ─────────────────────────── цены и история ───────────────────────────

  function pickHistoryEntry(item, result, market = null) {
    const found = Boolean(result?.found || market?.found);
    const marketEntry = market ? clientMarket(market) : null;
    return {
      id: crypto.randomUUID(),
      at: new Date().toISOString(),
      league: priceService.league,
      item: {
        name: item.name,
        baseType: item.baseType,
        rarity: item.rarity,
        rarityLabelRu: item.rarityLabelRu,
        itemClass: item.itemClass,
        itemLevel: item.itemLevel,
        corrupted: item.corrupted,
      },
      found,
      canonicalName: result?.quote?.name || marketEntry?.tradeType || result?.englishName || null,
      reason: found ? null : marketEntry?.reason || result?.reason || null,
      quote: result?.found ? clientQuote(result.quote) : null,
      market: marketEntry,
      variantUncertain: Boolean(result.variantUncertain),
    };
  }

  async function runLookup(text, geometry, sourceInfo = {}) {
    const quick = Boolean(sourceInfo.quick);
    const parsed = parseItemText(text);
    if (!parsed.ok) {
      await showOverlayState({ kind: 'error', code: parsed.error === 'EMPTY' ? 'EMPTY' : 'NO_ITEM' }, geometry);
      scheduleHide(7);
      return { ok: false, code: parsed.error || 'NOT_AN_ITEM' };
    }
    const item = parsed.item;
    // Если кеш ещё пуст (первый запуск), дожидаемся первой загрузки.
    if (priceService.index.quotes.length === 0) {
      try {
        await priceService.refresh({ force: false });
      } catch (error) {
        log('auto refresh before lookup failed', String(error));
      }
    }
    const marketableRarity = ['rare', 'magic', 'normal'].includes(item.rarity);
    if (priceService.index.quotes.length === 0 && !marketableRarity) {
      await showOverlayState({ kind: 'error', code: 'OFFLINE', item }, geometry);
      scheduleHide(8);
      return { ok: false, code: 'OFFLINE' };
    }
    let result = priceService.lookup(item);
    if (!result.found && result.reason === 'unsupported_rarity' && marketableRarity && tradeMarket) {
      await showOverlayState(
        {
          kind: 'loading',
          title: quick ? 'Быстрая проверка по базе' : 'Оцениваем по рынку',
          subtitle: quick
            ? 'Один запрос к Trade2: только база и редкость'
            : 'Сверяем статы с предложениями официальной торговли',
        },
        geometry
      );
      const market = await tradeMarket.estimate(item, {
        league: priceService.league || undefined,
        mode: quick ? 'fast' : 'full',
      });
      const marketEntry = clientMarket(market);
      const stashInfo = stashCapture(item, result, market);
      const state = {
        kind: 'result',
        found: Boolean(market.found),
        item,
        quote: null,
        market: marketEntry,
        reason: market.found ? null : market.reason || 'market_error',
        match: null,
        variantUncertain: false,
        alternatives: [],
        rates: { ...priceService.index.rates },
        stash: stashInfo || undefined,
        source: market.reserve
          ? {
              name: 'История Price Lens',
              league: priceService.league || null,
              updatedAt: market.reserveAsOf || market.fetchedAt || null,
              mode: 'cache',
            }
          : {
              name: 'pathofexile.com/trade2',
              league: priceService.league || null,
              updatedAt: market.fetchedAt || null,
              mode: market.found ? 'live' : 'empty',
            },
      };
      await showOverlayState(state, geometry);
      const entry = pickHistoryEntry(item, result, market);
      history.add(entry);
      broadcast('history:changed', history.getAll());
      lastCheck = { item, result, market };
      scheduleHide(Number(settings.get('hideDelaySeconds')) || 0);
      log(
        'market check',
        item.name,
        '=>',
        market.found
          ? `${market.reserve ? `reserve(${market.reserveKind})` : market.quick ? 'quick' : market.mode} ${market.divineValue} divine, sample ${market.sampleCount}/${market.totalListings}, stats ${market.matchedStatCount}/${market.statCount}`
          : market.reason
      );
      return {
        ok: true,
        found: Boolean(market.found),
        reason: state.reason,
        entry,
        market: marketEntry,
      };
    }
    // Если категория с этим предметом ещё не догрузилась, но индекс уже
    // непустой, повторная проверка после фонового обновления не требуется:
    // пользователь может просто нажать горячую клавишу ещё раз.
    const quote = result.found ? clientQuote(result.quote) : null;
    const stashInfo = stashCapture(item, result, null);
    const unidentifiedInfo =
      result.reason === 'unidentified_unique' && Array.isArray(result.candidates) && result.candidates.length
        ? {
            baseType: result.baseType || item.baseType || item.name || '',
            candidates: result.candidates.map((candidate) => ({
              name: candidate.name,
              displayNameRu: candidate.displayNameRu || '',
              baseType: candidate.baseType || '',
              minDivineValue: candidate.minDivineValue,
              maxDivineValue: candidate.maxDivineValue,
              listingCount: candidate.listingCount || 0,
            })),
            range: result.range || null,
          }
        : null;
    const state = {
      kind: 'result',
      found: result.found,
      item,
      quote,
      reason: result.found ? null : result.reason,
      match: result.match || null,
      variantUncertain: Boolean(result.variantUncertain),
      alternatives: result.found
        ? (result.alternatives || []).map((q) => ({
            name: q.name,
            baseType: q.baseType,
            divineValue: q.divineValue,
            listingCount: q.listingCount,
            corrupted: q.corrupted,
          }))
        : [],
      rates: { ...priceService.index.rates },
      stash: stashInfo || undefined,
      unidentified: unidentifiedInfo || undefined,
    };
    await showOverlayState(state, geometry);
    const entry = pickHistoryEntry(item, result);
    history.add(entry);
    broadcast('history:changed', history.getAll());
    lastCheck = { item, result };
    scheduleHide(Number(settings.get('hideDelaySeconds')) || 0);
    log('price check', item.name, '=>', result.found ? `${result.quote.name} (${result.quote.primaryValue} divine)` : result.reason);
    return { ok: true, found: result.found, reason: result.reason || null, entry };
  }

  function explainCopyTimeout(geometry) {
    return showOverlayState({ kind: 'error', code: 'COPY_TIMEOUT' }, geometry).then(() => {
      scheduleHide(7);
    });
  }

  async function triggerPriceCheck(trigger, options = {}) {
    if (checking) return { ok: false, busy: true };
    checking = true;
    overlayShownFromGame = false;
    try {
      const point = screen.getCursorScreenPoint();
      const geometry = prepareOverlay(point);
      const mode = options.manualClipboard ? 'clipboard' : settings.get('captureMode');
      const activeNative = native.available && native.isGameForeground();
      const fromGame = mode === 'auto' && activeNative && trigger !== 'manual';
      overlayShownFromGame = fromGame;
      await showOverlayState({ kind: 'loading', hotkeyLabel: hotkeyLabel(settings.get('hotkey')) }, geometry);
      let text = '';
      if (fromGame) {
        // Один ручной вызов → одно Ctrl+C → одно чтение буфера после того,
        // как Windows зафиксирует изменение его последовательного номера.
        const before = native.getClipboardSequence();
        native.sendCopyShortcut();
        let after = before;
        for (let i = 0; i < 45 && after === before; i++) {
          await sleep(20);
          after = native.getClipboardSequence();
        }
        if (after === before) {
          await explainCopyTimeout(geometry);
          return { ok: false, code: 'COPY_TIMEOUT' };
        }
        // В Electron 45 clipboard.readText() асинхронный. Читаем ровно один раз.
        text = await clipboard.readText();
      } else {
        text = await clipboard.readText();
      }
      return await runLookup(text, geometry, { trigger, fromGame, quick: Boolean(options.quick) });
    } catch (error) {
      log('check failed', String(error && error.stack ? error.stack : error));
      try {
        await showSimpleState({ kind: 'error', code: 'INTERNAL' }, 7);
      } catch {
        /* ignore */
      }
      return { ok: false, code: 'INTERNAL' };
    } finally {
      checking = false;
    }
  }

  function buildTradeUrl(arg) {
    const league = priceService?.league || 'Standard';
    const base = `https://www.pathofexile.com/trade2/search/poe2/${encodeURIComponent(league)}`;
    const query = { status: { option: 'online' } };
    const safeMarketUrl = (value) => {
      if (typeof value !== 'string') return null;
      try {
        const url = new URL(value);
        if (
          url.protocol === 'https:' &&
          ['www.pathofexile.com', 'ru.pathofexile.com'].includes(url.hostname) &&
          url.pathname.startsWith('/trade2/search/poe2/')
        ) {
          return url.toString();
        }
      } catch {
        /* некорректная ссылка игнорируется */
      }
      return null;
    };
    if (arg && typeof arg === 'object') {
      const direct = safeMarketUrl(arg.marketUrl) || safeMarketUrl(arg.history?.marketUrl);
      if (direct) return direct;
    }
    if (arg && typeof arg === 'object' && typeof arg.searchQuery === 'string') {
      const value = arg.searchQuery.trim().slice(0, 100);
      if (!value) return base;
      query.type = value;
      return `${base}?q=${encodeURIComponent(JSON.stringify(query))}`;
    }
    if (arg && typeof arg === 'object' && arg.quote && typeof arg.quote === 'object') {
      const q = arg.quote;
      const name = typeof q.name === 'string' ? q.name.trim().slice(0, 120) : '';
      const baseType = typeof q.baseType === 'string' ? q.baseType.trim().slice(0, 120) : '';
      if (name) {
        if (q.kind === 'unique') {
          query.name = name;
          if (baseType) query.type = baseType;
        } else {
          query.type = name;
        }
        return `${base}?q=${encodeURIComponent(JSON.stringify(query))}`;
      }
    }
    if (arg && typeof arg === 'object' && arg.history && typeof arg.history === 'object') {
      const h = arg.history;
      const name = typeof h.name === 'string' ? h.name.trim().slice(0, 120) : '';
      const baseType = typeof h.baseType === 'string' ? h.baseType.trim().slice(0, 120) : '';
      if (h.found && name) {
        if (h.kind === 'unique') {
          query.name = name;
          if (baseType) query.type = baseType;
        } else {
          query.type = name;
        }
        return `${base}?q=${encodeURIComponent(JSON.stringify(query))}`;
      }
      if (name && !containsCyrillic(name)) {
        if (h.rarity === 'unique') {
          query.name = name;
          if (baseType) query.type = baseType;
        } else if (['rare', 'magic', 'normal'].includes(h.rarity) && baseType) {
          query.type = baseType;
        } else {
          query.type = name;
        }
        return `${base}?q=${encodeURIComponent(JSON.stringify(query))}`;
      }
      return base;
    }
    if (lastCheck) {
      const { item, result, market } = lastCheck;
      if (market?.tradeUrl) {
        const direct = safeMarketUrl(market.tradeUrl);
        if (direct) return direct;
      }
      if (result?.found && result.quote) {
        if (result.quote.kind === 'unique') {
          query.name = result.quote.name;
          query.type = result.quote.baseType;
        } else {
          query.type = result.quote.name;
        }
        return `${base}?q=${encodeURIComponent(JSON.stringify(query))}`;
      }
      if (result?.englishName) {
        query.name = result.englishName;
        return `${base}?q=${encodeURIComponent(JSON.stringify(query))}`;
      }
      if (item && !containsCyrillic(item.name)) {
        if (item.rarity === 'unique' && nameKey(item.name) !== nameKey(item.baseType)) query.name = item.name;
        if (item.baseType && ['rare', 'magic', 'normal', 'unique'].includes(item.rarity)) query.type = item.baseType;
        else if (!query.name) query.type = item.name;
        if (query.name || query.type) return `${base}?q=${encodeURIComponent(JSON.stringify(query))}`;
      }
    }
    return base;
  }

  // ─────────────────────────── настройки и горячая клавиша ───────────────────────────

  function validatePatch(input) {
    if (!input || typeof input !== 'object') return {};
    const out = {};
    if ('league' in input && typeof input.league === 'string' && (input.league === 'auto' || input.league.length <= 80)) {
      out.league = input.league;
    }
    if ('hotkey' in input && HOTKEYS.has(input.hotkey)) out.hotkey = input.hotkey;
    if ('quickHotkey' in input && typeof input.quickHotkey === 'string' && QUICK_HOTKEYS.has(input.quickHotkey)) {
      out.quickHotkey = input.quickHotkey;
    }
    if ('stashCurrency' in input && typeof input.stashCurrency === 'string' && STASH_CURRENCIES.has(input.stashCurrency)) {
      out.stashCurrency = input.stashCurrency;
    }
    if ('captureMode' in input && CAPTURE_MODES.has(input.captureMode)) out.captureMode = input.captureMode;
    if ('position' in input && POSITIONS.has(input.position)) out.position = input.position;
    if ('hideDelaySeconds' in input && HIDE_DELAYS.has(Number(input.hideDelaySeconds))) out.hideDelaySeconds = Number(input.hideDelaySeconds);
    if ('opacity' in input) {
      const n = Number(input.opacity);
      if (Number.isFinite(n)) out.opacity = Math.round(Math.min(1, Math.max(0.78, n)) * 100) / 100;
    }
    if ('overlayScale' in input && SCALES.has(Number(input.overlayScale))) out.overlayScale = Number(input.overlayScale);
    for (const key of BOOLEAN_KEYS) {
      if (key in input && typeof input[key] === 'boolean') out[key] = input[key];
    }
    return out;
  }

  function registerHotkey() {
    try {
      globalShortcut.unregisterAll();
    } catch {
      /* ignore */
    }
    const accelerator = settings.get('hotkey');
    hotkeyRegistered = false;
    hotkeyError = null;
    quickHotkeyRegistered = false;
    quickHotkeyError = null;
    try {
      hotkeyRegistered = globalShortcut.register(accelerator, () => {
        triggerPriceCheck('hotkey').catch((error) => log('hotkey check error', String(error)));
      });
      if (!hotkeyRegistered) hotkeyError = `Не удалось занять комбинацию ${hotkeyLabel(accelerator)}: её уже использует другая программа.`;
    } catch (error) {
      hotkeyError = `Некорректная горячая клавиша: ${String(error.message || error)}`;
    }
    const quickAccelerator = settings.get('quickHotkey');
    // Быстрая проверка — отдельная горячая клавиша. Если она выключена или
    // совпадает с основной, просто не регистрируем её.
    if (quickAccelerator && quickAccelerator !== accelerator) {
      try {
        quickHotkeyRegistered = globalShortcut.register(quickAccelerator, () => {
          triggerPriceCheck('hotkey-quick', { quick: true }).catch((error) => log('quick hotkey check error', String(error)));
        });
        if (!quickHotkeyRegistered) {
          quickHotkeyError = `Не удалось занять комбинацию ${quickHotkeyLabel(quickAccelerator)}: её уже использует другая программа.`;
        }
      } catch (error) {
        quickHotkeyError = `Некорректная горячая клавиша быстрой проверки: ${String(error.message || error)}`;
      }
    }
    broadcast('app:hotkey', {
      registered: hotkeyRegistered,
      error: hotkeyError,
      hotkey: accelerator,
      label: hotkeyLabel(accelerator),
      quickRegistered: quickHotkeyRegistered,
      quickError: quickHotkeyError,
      quickHotkey: quickAccelerator,
      quickLabel: quickHotkeyLabel(quickAccelerator),
    });
    refreshTray();
    return hotkeyRegistered;
  }

  async function reconfigureLeague() {
    const saved = settings.get('league');
    const leagues = priceService.leagues || [];
    let target = null;
    if (saved !== 'auto' && leagues.some((l) => l.id === saved)) target = saved;
    else if (leagues.length) target = leagues[0].id;
    else if (saved !== 'auto') target = saved;
    if (!target) {
      broadcast('prices:status', priceService.getStatus());
      return;
    }
    priceService.selectLeague(target);
    if (target !== priceService.league) priceService.league = target;
    broadcast('prices:status', priceService.getStatus());
    try {
      await priceService.refresh({ force: false });
    } catch (error) {
      log('refresh after league change failed', String(error));
    }
  }

  function applyLoginSetting() {
    if (!app.isPackaged) return;
    try {
      const enabled = Boolean(settings.get('launchAtLogin'));
      app.setLoginItemSettings({ openAtLogin: enabled, path: process.execPath, args: enabled ? ['--hidden'] : [] });
    } catch (error) {
      log('login item setting failed', String(error));
    }
  }

  async function handleSettingsUpdate(patch) {
    const clean = validatePatch(patch);
    const before = settings.getAll();
    if (clean.hotkey !== undefined || clean.quickHotkey !== undefined) {
      const nextHotkey = clean.hotkey ?? before.hotkey;
      const nextQuick = clean.quickHotkey ?? before.quickHotkey;
      // Одна комбинация не может обслуживать два действия: быстрая проверка
      // выключается, если пользователь выбрал её же как основную.
      if (nextQuick && nextQuick === nextHotkey) clean.quickHotkey = '';
    }
    const updated = settings.update(clean);
    if (clean.launchAtLogin !== undefined) applyLoginSetting();
    if (
      (clean.hotkey !== undefined && clean.hotkey !== before.hotkey) ||
      (clean.quickHotkey !== undefined && clean.quickHotkey !== before.quickHotkey)
    ) {
      registerHotkey();
    }
    if (clean.opacity !== undefined) {
      if (overlayWindow && !overlayWindow.isDestroyed()) overlayWindow.setOpacity(updated.opacity);
    }
    if (clean.league !== undefined && clean.league !== before.league) {
      await reconfigureLeague();
      // Если выбрали конкретную лигу, а затем снова «авто», сохраняем выбор
      // пользователя как есть; эффективная лига видна в статусе.
    }
    if (overlayState.kind !== 'idle') {
      overlayState.settings = overlaySettings();
      pushOverlayState();
    }
    const payload = {
      settings: updated,
      hotkeyRegistered,
      hotkeyError,
      quickHotkeyRegistered,
      quickHotkeyError,
    };
    broadcast('settings:changed', payload);
    refreshTray();
    return payload;
  }

  // ─────────────────────────── мониторинг игры ───────────────────────────

  function pollGame() {
    const active = Boolean(native.available && native.isGameForeground());
    if (active !== gameActive) {
      gameActive = active;
      broadcast('game:status', { active, available: Boolean(native.available) });
      if (!active && settings.get('onlyInGame') && overlayState.kind !== 'idle' && overlayShownFromGame) {
        hideOverlay();
      }
    }
  }

  function handlePriceStatus(status) {
    broadcast('prices:status', status);
    if (!status.refreshing) {
      broadcast('advisor:prices', {
        prices: collectAdvisorPrices(),
        rates: advisorRates(),
        priceStatus: { mode: status.mode, updatedAt: status.updatedAt, league: status.league },
      });
      if (craft) broadcast('craft:prices', { prices: craftPrices(), priceStatus: advisorPriceStatus() });
    }
    refreshTray();
  }

  // ─────────────────────────── советник билда ───────────────────────────

  function collectAdvisorPrices() {
    const result = {};
    if (!priceService || !priceService.index) return result;
    for (const profile of PROFILES) {
      for (const item of profile.market || []) {
        if (Object.prototype.hasOwnProperty.call(result, item.name)) continue;
        const quote = priceService.index.findByExactName(item.name);
        result[item.name] = quote ? clientQuote(quote) : null;
      }
    }
    return result;
  }

  function advisorRates() {
    return {
      ...(priceService?.index?.rates || {}),
    };
  }

  function advisorPriceStatus() {
    const status = priceService.getStatus();
    return { mode: status.mode, updatedAt: status.updatedAt, league: status.league };
  }

  async function getAdvisorPayload() {
    const meta = await buildMeta.get({ force: false });
    return {
      catalog: getAdvisorCatalog(),
      state: advisorStore.getAll(),
      prices: collectAdvisorPrices(),
      rates: advisorRates(),
      priceStatus: advisorPriceStatus(),
      meta,
    };
  }

  function optimizerEnvelope(payload = optimizer.getPayload()) {
    return {
      ...payload,
      prices: collectAdvisorPrices(),
      rates: advisorRates(),
      priceStatus: { ...advisorPriceStatus(), refreshing: Boolean(priceService?.refreshing) },
    };
  }

  function optimizerErrorResult(error) {
    return {
      ok: false,
      code: error?.code || 'IMPORT_FAILED',
      message: error?.message || String(error),
    };
  }

  // ─────────────────────────── конфигуратор билда ───────────────────────────

  function labCurrentState() {
    const saved = labStore.get();
    if (saved) return lab.normalizeState(saved);
    const initial = lab.normalizeState(lab.defaultState());
    labStore.set(initial);
    return initial;
  }

  function labEnvelope(stateInput, options = {}) {
    const normalized = lab.normalizeState(stateInput);
    const result = lab.compute(normalized, options);
    const envelope = {
      ok: true,
      state: result.state,
      result,
      hasOptimizer: Boolean(optimizer?.state?.snapshot),
      optimizerProfile: optimizer?.state?.profileId || 'auto',
    };
    // Справочник с русскими игровыми карточками умений (~2 МБ) передаётся только при первой загрузке;
    // при пересчётах он не нужен и не гоняется по IPC.
    if (options.catalog) envelope.catalog = lab.catalog();
    return envelope;
  }

  function labCommit(stateInput, options = {}) {
    const envelope = labEnvelope(stateInput, options);
    labStore.set(envelope.state);
    return envelope;
  }

  function labErrorResult(error) {
    return { ok: false, code: error?.code || 'LAB_FAILED', message: error?.message || String(error) };
  }

  // ─────────────────────────── конфигуратор крафта ───────────────────────────

  function priceInfoByName(name) {
    if (!name) return null;
    if (name.startsWith('essence:')) {
      const ess = craft.essenceById.get(name.slice('essence:'.length));
      name = ess ? ess.name : '';
    }
    const quote = priceService?.index ? priceService.index.findByExactName(name) : null;
    if (!quote) return null;
    const divine = quote.divineValue ?? quote.primaryValue ?? null;
    return {
      name: quote.name,
      divine,
      exalted: quote.exaltedValue ?? (divine != null && priceService.index.rates.exalted != null ? divine * priceService.index.rates.exalted : null),
      chaos: quote.chaosValue ?? (divine != null && priceService.index.rates.chaos != null ? divine * priceService.index.rates.chaos : null),
      listingCount: quote.listingCount ?? null,
    };
  }

  function craftPrices() {
    const result = {};
    for (const def of craft.listCurrencies()) {
      result[def.id] = priceInfoByName(def.priceName);
    }
    for (const ess of craft.listEssences()) {
      result[`essence:${ess.id}`] = priceInfoByName(ess.name);
    }
    for (const omen of craft.listOmens ? craft.listOmens() : craft.omens) {
      result[`omen:${omen.id}`] = priceInfoByName(omen.name);
    }
    return result;
  }

  function craftPayload() {
    const data = craftStore.data;
    const item = data.item;
    const targets = craft.constructor.normalizeTargets ? craft.constructor.normalizeTargets(data.targets) : data.targets;
    let report = [];
    let text = '';
    let reportError = null;
    const modLines = {};
    const modLinesRu = {};
    let base = null;
    let implicitRu = [];
    if (item) {
      try {
        report = craft.nextStepReport(item, targets);
        text = craft.formatItemText(item);
      } catch (error) {
        reportError = error?.message || String(error);
      }
      // Шаблоны строк всех модов предмета (включая осквернённые имплиситы и особые моды эссенций):
      // нужны интерфейсу, чтобы отрисовать предмет после перезапуска без обращения к пулу базы.
      for (const mod of [...(item.mods || []), ...(item.corruptMods || [])]) {
        const def = craft.mods[mod.id];
        if (def && Array.isArray(def.l)) {
          modLines[mod.id] = def.l;
          modLinesRu[mod.id] = craftRu.ruModTemplates(def.l);
        }
      }
      const rawBase = craft.getBase(item.baseId);
      const implicitSource = item.implicit && Array.isArray(item.implicit.lines) && item.implicit.lines.length ? item.implicit.lines.join('\n') : rawBase?.implicit || '';
      implicitRu = craftRu.ruImplicitLines(implicitSource);
      base = rawBase ? { ...rawBase, ruName: craftRu.ruBaseName(rawBase.name), implicitRu } : null;
    }
    return {
      ok: true,
      item,
      text,
      targets: data.targets || [],
      report,
      reportError,
      modLines,
      modLinesRu,
      implicitRu,
      base,
      prices: craftPrices(),
      currencies: craft.listCurrencies(),
      essences: craft.listEssences(),
      omens: craft.omens,
      baseTypes: craft.listBaseTypes(),
      historyDepth: data.history.length,
      priceStatus: advisorPriceStatus(),
    };
  }

  function craftCosts(simulation) {
    const prices = craftPrices();
    const rows = [];
    let perAttempt = 0;
    let perSuccess = 0;
    let pricedAll = true;
    for (const [key, count] of Object.entries(simulation.perSuccess || {})) {
      let priceKey = key;
      if (key.startsWith('omen:')) priceKey = key;
      const price = priceKey.startsWith('omen:') ? prices[priceKey] : prices[key];
      const unit = price?.divine ?? null;
      const attemptCount = simulation.perAttempt?.[key] ?? 0;
      const fallbackName = price?.name || (key.startsWith('omen:') ? craft.omens.find((o) => `omen:${o.id}` === key)?.name : craft.getCurrencyDef(key)?.name) || key;
      let ruName = fallbackName;
      if (key.startsWith('omen:')) ruName = craftRu.ruOmen(key.slice('omen:'.length), fallbackName);
      else if (key.startsWith('essence:')) {
        const ess = craft.essenceById.get(key.slice('essence:'.length));
        ruName = ess ? craftRu.ruEssence(ess.name) : fallbackName;
      } else ruName = craftRu.ruCurrency(key, fallbackName);
      const row = {
        key,
        name: fallbackName,
        ruName,
        perSuccess: count,
        perAttempt: attemptCount,
        unitDivine: unit,
        costPerSuccess: unit != null ? unit * count : null,
        costPerAttempt: unit != null ? unit * attemptCount : null,
      };
      if (unit == null) pricedAll = false;
      else {
        perAttempt += row.costPerAttempt;
        perSuccess += row.costPerSuccess;
      }
      rows.push(row);
    }
    rows.sort((a, b) => (b.costPerSuccess || 0) - (a.costPerSuccess || 0));
    return {
      rows,
      perAttemptDivine: pricedAll ? perAttempt : rows.some((r) => r.costPerAttempt != null) ? perAttempt : null,
      perSuccessDivine: pricedAll ? perSuccess : rows.some((r) => r.costPerSuccess != null) ? perSuccess : null,
      complete: pricedAll,
      rates: advisorRates(),
    };
  }

  // ─────────────────────────── IPC ───────────────────────────

  function registerIpc() {
    ipcMain.handle('app:get-bootstrap', () => {
      const status = priceService.getStatus();
      return {
        settings: settings.getAll(),
        status,
        hotkeyRegistered,
        hotkeyError,
        quickHotkeyRegistered,
        quickHotkeyError,
        history: history.getAll(),
        game: { active: gameActive, available: Boolean(native.available) },
        version: PACKAGE_VERSION,
        isPackaged: app.isPackaged,
        platform: process.platform,
        options: {
          hotkeys: HOTKEY_OPTIONS,
          quickHotkeys: QUICK_HOTKEY_OPTIONS,
          positions: [...POSITIONS],
          captureModes: [...CAPTURE_MODES],
          hideDelays: [...HIDE_DELAYS].sort((a, b) => a - b),
          scales: [...SCALES].sort((a, b) => a - b),
        },
      };
    });
    ipcMain.handle('settings:update', (_event, patch) => handleSettingsUpdate(patch));
    ipcMain.handle('prices:refresh', async () => {
      await priceService.refresh({ force: true });
      return priceService.getStatus();
    });
    ipcMain.handle('catalog:search', (_event, payload) => {
      const query = typeof payload?.query === 'string' ? payload.query.slice(0, 100) : '';
      const limit = Math.max(1, Math.min(60, Number(payload?.limit) || 30));
      return priceService.search(query, limit).map(clientQuote);
    });
    ipcMain.handle('catalog:featured', () => priceService.featured(12).map(clientQuote));
    ipcMain.handle('history:get', () => history.getAll());
    ipcMain.handle('history:clear', () => {
      const result = history.clear();
      broadcast('history:changed', result);
      return result;
    });
    ipcMain.handle('stash:get', () => stashPayload());
    ipcMain.handle('stash:action', (_event, action) => applyStashAction(action));
    ipcMain.handle('stash:export', (_event, format) => exportStash(format));
    ipcMain.handle('check:clipboard', async (_event, options) => {
      return triggerPriceCheck('manual', { manualClipboard: true, quick: Boolean(options?.quick) });
    });
    ipcMain.handle('app:open-trade', (_event, arg) => {
      const url = buildTradeUrl(arg);
      shell.openExternal(url).catch((error) => log('open trade failed', String(error)));
      return { ok: true };
    });
    ipcMain.handle('app:open-source', () => {
      shell.openExternal('https://poe.ninja/poe2/economy').catch((error) => log('open source failed', String(error)));
      return { ok: true };
    });
    ipcMain.handle('app:quit', () => {
      isQuitting = true;
      app.quit();
    });
    ipcMain.handle('advisor:get', () => getAdvisorPayload());
    ipcMain.handle('advisor:update', (_event, patch) => {
      const state = advisorStore.update(patch);
      return { state, prices: collectAdvisorPrices(), rates: advisorRates(), priceStatus: advisorPriceStatus() };
    });
    ipcMain.handle('advisor:reset-progress', () => advisorStore.resetChecks());
    ipcMain.handle('advisor:refresh-meta', async () => {
      const meta = await buildMeta.get({ force: true });
      broadcast('advisor:meta', meta);
      return meta;
    });
    ipcMain.handle('advisor:open-guide', (_event, url) => {
      const allowed = new Set(PROFILES.flatMap((profile) => (profile.sources || []).map((source) => source.url)));
      if (typeof url === 'string' && allowed.has(url)) {
        shell.openExternal(url).catch((error) => log('open guide failed', String(error)));
        return { ok: true };
      }
      return { ok: false };
    });
    ipcMain.handle('optimizer:get', () => optimizerEnvelope());
    ipcMain.handle('optimizer:import-text', (_event, text) => {
      try {
        if (typeof text !== 'string') throw new Error('Нет текста для импорта.');
        const result = optimizer.importText(text, { type: 'paste', label: 'Вставленный код PoB2' });
        const payload = optimizerEnvelope();
        broadcast('optimizer:updated', payload);
        return { ok: true, unchanged: result.unchanged, payload };
      } catch (error) {
        return optimizerErrorResult(error);
      }
    });
    ipcMain.handle('optimizer:import-file', async () => {
      try {
        const result = await dialog.showOpenDialog(dashboardWindow, {
          title: 'Выберите файл сборки Path of Building 2',
          buttonLabel: 'Подключить и отслеживать',
          properties: ['openFile'],
          filters: [
            { name: 'Сборка Path of Building 2', extensions: ['xml', 'txt', 'pob'] },
            { name: 'Все файлы', extensions: ['*'] },
          ],
        });
        if (result.canceled || !result.filePaths?.length) return { ok: false, canceled: true };
        const imported = optimizer.importFile(result.filePaths[0]);
        return { ok: true, unchanged: imported.unchanged, payload: optimizerEnvelope() };
      } catch (error) {
        return optimizerErrorResult(error);
      }
    });
    ipcMain.handle('optimizer:clear', () => {
      optimizer.clear();
      return optimizerEnvelope();
    });
    ipcMain.handle('optimizer:set-profile', (_event, profileId) => {
      try {
        optimizer.setProfile(String(profileId || 'auto'));
        return { ok: true, payload: optimizerEnvelope() };
      } catch (error) {
        return optimizerErrorResult(error);
      }
    });

    // ── Конфигуратор билда ──
    ipcMain.handle('lab:get-tree', () => {
      // Русская локализация, реальные игровые координаты и спрайты дерева (poe2db.tw/ru + PoB2).
      if (!labTreeCache) labTreeCache = require('../core/data/game-tree-ru.json');
      return labTreeCache;
    });
    ipcMain.handle('lab:get', () => {
      try {
        return labEnvelope(labCurrentState(), { recommendations: true, catalog: true });
      } catch (error) {
        return labErrorResult(error);
      }
    });
    ipcMain.handle('lab:update', (_event, patch) => {
      try {
        const current = labCurrentState();
        const safePatch = patch && typeof patch === 'object' ? patch : {};
        // Массив supports/gear заменяется целиком; вложенные options/attributeChoices мержатся.
        const merged = {
          ...current,
          ...safePatch,
          options: { ...(current.options || {}), ...(safePatch.options && typeof safePatch.options === 'object' ? safePatch.options : {}) },
          attributeChoices: safePatch.attributeChoices && typeof safePatch.attributeChoices === 'object' ? { ...current.attributeChoices, ...safePatch.attributeChoices } : current.attributeChoices,
          multiChoices: safePatch.multiChoices && typeof safePatch.multiChoices === 'object' ? { ...current.multiChoices, ...safePatch.multiChoices } : current.multiChoices,
        };
        const envelope = labCommit(merged, { recommendations: true });
        broadcast('lab:updated', envelope);
        return envelope;
      } catch (error) {
        return labErrorResult(error);
      }
    });
    ipcMain.handle('lab:tree-action', (_event, action) => {
      try {
        let state = labCurrentState();
        const type = action?.type;
        if (type === 'allocate') state = lab.allocateNode(state, Number(action.nodeId));
        else if (type === 'deallocate') state = lab.deallocateNode(state, Number(action.nodeId));
        else if (type === 'set-class') state = lab.setClass(state, String(action.className || state.className), action.ascendancy);
        else if (type === 'set-ascendancy') state = lab.setAscendancy(state, String(action.ascendancy || ''));
        else if (type === 'clear-tree') state = { ...state, allocatedNodes: [], attributeChoices: {}, multiChoices: {} };
        else return { ok: false, code: 'UNKNOWN_ACTION', message: 'Неизвестное действие с деревом.' };
        const envelope = labCommit(state, { recommendations: true });
        broadcast('lab:updated', envelope);
        return envelope;
      } catch (error) {
        return labErrorResult(error);
      }
    });
    ipcMain.handle('lab:import-optimizer', () => {
      try {
        if (!optimizer?.state?.snapshot) return { ok: false, code: 'NO_OPTIMIZER', message: 'Сначала импортируйте сборку в разделе «Мой герой».' };
        const state = lab.stateFromOptimizer(optimizer.state.snapshot);
        const envelope = labCommit(state, { recommendations: true });
        broadcast('lab:updated', envelope);
        return envelope;
      } catch (error) {
        return labErrorResult(error);
      }
    });
    ipcMain.handle('lab:reset', () => {
      try {
        const envelope = labCommit(lab.defaultState(), { recommendations: true });
        broadcast('lab:updated', envelope);
        return envelope;
      } catch (error) {
        return labErrorResult(error);
      }
    });
    ipcMain.handle('lab:pin-baseline', (_event, payload) => {
      try {
        let state = labCurrentState();
        if (payload && payload.clear) {
          state = { ...state, baseline: null };
        } else {
          const fresh = lab.compute({ ...state, baseline: null }, { recommendations: false });
          state = { ...state, baseline: { metrics: fresh.metrics, pinnedAt: new Date().toISOString() } };
        }
        const envelope = labCommit(state, { recommendations: true });
        broadcast('lab:updated', envelope);
        return envelope;
      } catch (error) {
        return labErrorResult(error);
      }
    });
    ipcMain.handle('lab:equip-item', (_event, payload) => {
      try {
        const item = payload?.item;
        if (!item || !item.baseId || !craft.getBase(item.baseId)) return { ok: false, code: 'NO_ITEM', message: 'Нет предмета для примерки.' };
        const base = craft.getBase(item.baseId);
        let slot = payload?.slot && payload.slot !== 'auto' ? String(payload.slot) : lab.defaultSlotForBase(base);
        let state = labCurrentState();
        if (slot === 'ring1' && state.gear.some((g) => g.slot === 'ring1') && !state.gear.some((g) => g.slot === 'ring2')) slot = 'ring2';
        else if (slot === 'ring2' && state.gear.some((g) => g.slot === 'ring2') && !state.gear.some((g) => g.slot === 'ring1')) slot = 'ring1';
        const lines = craft.itemModLines(item);
        // Внутренние строки модов остаются английскими (их разбирает калькулятор билда),
        // а отображаемые название и база — русские.
        const gearItem = {
          id: `craft:${Date.now().toString(36)}`,
          slot,
          baseId: base.id,
          baseName: craftRu.ruBaseName(base.name),
          baseType: base.type,
          itemLevel: item.itemLevel,
          quality: item.quality || 0,
          rarity: item.rarity || 'rare',
          name: craftRu.ruBaseName(base.name),
          lines: { implicits: lines.implicits, explicits: lines.explicits },
        };
        const gear = state.gear.filter((g) => g.slot !== slot);
        gear.push(gearItem);
        state = { ...state, gear };
        const envelope = labCommit(state, { recommendations: true });
        broadcast('lab:updated', envelope);
        return { ...envelope, slot, slotLabel: (lab.catalog().slots.find((s) => s.id === slot) || {}).label || slot };
      } catch (error) {
        return labErrorResult(error);
      }
    });
    ipcMain.handle('lab:remove-gear', (_event, slot) => {
      try {
        const state = labCurrentState();
        const next = { ...state, gear: state.gear.filter((g) => g.slot !== slot) };
        const envelope = labCommit(next, { recommendations: true });
        broadcast('lab:updated', envelope);
        return envelope;
      } catch (error) {
        return labErrorResult(error);
      }
    });

    // ── Конфигуратор крафта ──
    ipcMain.handle('craft:get', () => craftPayload());
    ipcMain.handle('craft:new', (_event, payload) => {
      try {
        const baseId = String(payload?.baseId || '');
        const base = craft.getBase(baseId);
        if (!base) return { ok: false, code: 'NO_BASE', message: 'База предмета не найдена.' };
        const itemLevel = Math.max(1, Math.min(100, Math.trunc(Number(payload?.itemLevel) || 1)));
        const quality = Math.max(0, Math.min(20, Math.trunc(Number(payload?.quality) || 0)));
        const item = craft.createItem({ baseId, itemLevel, quality });
        craftStore.data.baseId = baseId;
        craftStore.data.itemLevel = itemLevel;
        craftStore.data.quality = quality;
        craftStore.data.item = item;
        craftStore.data.history = [];
        craftStore.save();
        return craftPayload();
      } catch (error) {
        return { ok: false, code: error?.code || 'CRAFT_FAILED', message: error?.message || String(error) };
      }
    });
    ipcMain.handle('craft:apply', (_event, payload) => {
      try {
        const data = craftStore.data;
        if (!data.item) return { ok: false, code: 'NO_ITEM', message: 'Сначала создайте предмет.' };
        const currencyId = String(payload?.currencyId || '');
        const omen = payload?.omen ? String(payload.omen) : undefined;
        const def = craft.getCurrencyDef(currencyId);
        if (!def) return { ok: false, code: 'UNKNOWN_ACTION', message: 'Неизвестная валюта.' };
        const result = craft.applyCurrency(data.item, currencyId, omen ? { omen } : {});
        if (!result.ok) return { ok: false, code: result.code, message: result.error || result.message || 'Действие невозможно.' };
        craftStore.pushHistory(data.item);
        data.item = result.item;
        craftStore.save();
        const charged = [{ key: currencyId, name: def.name }];
        if (omen) charged.push({ key: `omen:${omen}`, name: craft.getOmen(omen)?.name || omen });
        return { ok: true, events: result.events || [], charged, payload: craftPayload() };
      } catch (error) {
        return { ok: false, code: error?.code || 'CRAFT_FAILED', message: error?.message || String(error) };
      }
    });
    ipcMain.handle('craft:undo', () => {
      const data = craftStore.data;
      const prev = craftStore.popHistory();
      if (prev) {
        data.item = prev;
        craftStore.save();
      }
      return { ok: Boolean(prev), payload: craftPayload() };
    });
    ipcMain.handle('craft:set-targets', (_event, targets) => {
      const list = Array.isArray(targets) ? targets : [];
      const clean = [];
      for (const entry of list.slice(0, 8)) {
        if (!entry || typeof entry !== 'object') continue;
        if (entry.id && craft.mods[entry.id]) clean.push({ id: String(entry.id) });
        else if (entry.group && typeof entry.group === 'string') clean.push({ group: entry.group.slice(0, 80) });
      }
      craftStore.data.targets = clean;
      craftStore.save();
      return craftPayload();
    });
    ipcMain.handle('craft:pool', (_event, payload) => {
      try {
        const baseId = String(payload?.baseId || '');
        const itemLevel = Math.max(1, Math.min(100, Math.trunc(Number(payload?.itemLevel) || 1)));
        if (!craft.getBase(baseId)) return { ok: false, message: 'База не найдена.' };
        const pool = craft.poolFor(baseId, itemLevel);
        const mapEntry = (entry) => {
          const tier = craft.tierInfo(entry.id);
          return {
            id: entry.id,
            type: entry.type,
            group: entry.group,
            level: entry.level,
            weight: entry.weight,
            affix: entry.mod.affix || '',
            lines: entry.mod.l,
            linesRu: craftRu.ruModTemplates(entry.mod.l),
            tier: tier.tier,
            tiers: tier.tiers,
            tags: entry.mod.tags || [],
          };
        };
        return { ok: true, prefixes: pool.prefixes.map(mapEntry), suffixes: pool.suffixes.map(mapEntry) };
      } catch (error) {
        return { ok: false, message: error?.message || String(error) };
      }
    });
    ipcMain.handle('craft:search-bases', (_event, payload) => {
      const type = typeof payload?.type === 'string' ? payload.type : '';
      const query = typeof payload?.query === 'string' ? payload.query.slice(0, 60) : '';
      const limit = Math.max(1, Math.min(120, Number(payload?.limit) || 80));
      return craft.searchBases({ type, query, limit }).map((b) => ({
        id: b.id,
        name: b.name,
        ruName: craftRu.ruBaseName(b.name),
        type: b.type,
        req: b.req,
        tags: b.tags,
        implicit: b.implicit || '',
        implicitRu: craftRu.ruImplicitLines(b.implicit || ''),
        armour: b.armour || null,
        weapon: b.weapon || null,
        quality: b.quality || 0,
      }));
    });
    ipcMain.handle('craft:simulate', (_event, payload) => {
      try {
        const data = craftStore.data;
        const baseId = String(payload?.baseId || data.baseId || data.item?.baseId || '');
        const itemLevel = Math.max(1, Math.min(100, Math.trunc(Number(payload?.itemLevel) || data.itemLevel || 80)));
        if (!craft.getBase(baseId)) return { ok: false, message: 'Сначала выберите базу предмета.' };
        const rawTargets = Array.isArray(payload?.targets) ? payload.targets : data.targets;
        const targets = rawTargets.filter((t) => t && (t.id || t.group));
        if (!targets.length) return { ok: false, message: 'Выберите хотя бы один целевой мод.' };
        const trials = Math.max(50, Math.min(10000, Math.trunc(Number(payload?.trials) || 2000)));
        const seed = Math.trunc(Number(payload?.seed) || 20261229);
        const plan = payload?.plan && typeof payload.plan === 'object' ? { ...payload.plan } : { kind: 'classic' };
        if (plan.kind === 'essence') {
          plan.essenceId = String(plan.essenceId || '').replace(/^essence:/, '');
          if (!craft.essenceById.get(plan.essenceId)) return { ok: false, message: 'Выберите эссенцию для плана крафта.' };
        }
        const simulation = craft.simulate({ baseId, itemLevel, targets, plan, trials, seed });
        if (!simulation.ok) return { ok: false, message: simulation.error || 'Симуляция не удалась.' };
        return { ok: true, simulation, costs: craftCosts(simulation) };
      } catch (error) {
        return { ok: false, message: error?.message || String(error) };
      }
    });
    ipcMain.handle('craft:copy-text', () => {
      const item = craftStore.data.item;
      if (!item) return { ok: false, message: 'Нет предмета.' };
      clipboard.writeText(craft.formatItemText(item));
      return { ok: true };
    });
  }

  // ─────────────────────────── запуск ───────────────────────────

  async function initialize() {
    const userData = app.getPath('userData');
    settings = new SettingsStore(path.join(userData, 'settings.json'));
    if (settings.get('quickHotkey') && settings.get('quickHotkey') === settings.get('hotkey')) {
      settings.update({ quickHotkey: '' });
    }
    history = new HistoryStore(path.join(userData, 'history.json'));
    stashStore = new StashStore(path.join(userData, 'stash.json'));
    advisorStore = new AdvisorStore(path.join(userData, 'advisor.json'));
    buildMeta = new BuildMetaService({ dataDir: path.join(userData, 'cache') });
    optimizer = new OptimizerService({ filePath: path.join(userData, 'optimizer.json') });
    optimizer.on('updated', (payload) => broadcast('optimizer:updated', optimizerEnvelope(payload)));
    optimizer.on('watch-error', (info) => log('optimizer file watch error', info.message));
    lab = new BuildLab();
    labStore = new LabStore(path.join(userData, 'build-lab.json'));
    craft = new CraftEngine();
    craftStore = new CraftStore(path.join(userData, 'craft.json'));
    priceService = new PriceService({ dataDir: path.join(userData, 'cache') });
    priceService.on('status', handlePriceStatus);
    tradeMarket = new TradeMarketService({
      dataDir: path.join(userData, 'market'),
      priceService,
      getLeague: () => priceService?.league || 'Standard',
    });

    createOverlayWindow();
    createDashboardWindow(!process.argv.includes('--hidden'));
    registerIpc();
    if (optimizer.state.source?.type === 'file' && optimizer.state.source.filePath && fs.existsSync(optimizer.state.source.filePath)) {
      try {
        optimizer.importFile(optimizer.state.source.filePath);
      } catch (error) {
        log('optimizer resume watch failed', String(error));
      }
    }
    applyLoginSetting();
    createTray();

    await priceService.getLeagues();
    let saved = settings.get('league');
    const leagues = priceService.leagues || [];
    if (saved !== 'auto' && leagues.length && !leagues.some((l) => l.id === saved)) {
      saved = 'auto';
      settings.update({ league: 'auto' });
    }
    const initialLeague = saved !== 'auto' ? saved : leagues[0]?.id || 'Conquerors of Wraeclast';
    priceService.selectLeague(initialLeague);
    registerHotkey();
    pollGame();
    gameTimer = setInterval(pollGame, 650);
    initialized = true;
    broadcast('prices:status', priceService.getStatus());
    broadcast('settings:changed', { settings: settings.getAll(), hotkeyRegistered, hotkeyError });
    // Первичная загрузка идёт в фоне: окно панели уже доступно.
    priceService.refresh({ force: false }).catch((error) => log('initial refresh failed', String(error)));
    buildMeta.get({ force: false }).catch((error) => log('build meta load failed', String(error)));

    if (process.env.PRICE_LENS_DEV_PREVIEW) {
      // Только для локальной визуальной проверки: текст предмета задаётся
      // разработчиком через переменную окружения, буфер обмена не трогается.
      setTimeout(async () => {
        try {
          const geometry = overlayGeometry();
          await runLookup(process.env.PRICE_LENS_DEV_PREVIEW, geometry, { trigger: 'preview', fromGame: false });
        } catch (error) {
          log('dev preview failed', String(error));
        }
      }, Number(process.env.PRICE_LENS_DEV_PREVIEW_DELAY || 4500));
    }
  }

  app.on('second-instance', () => {
    showDashboard();
  });

  app.whenReady().then(async () => {
    try {
      await initialize();
    } catch (error) {
      log('fatal init error', String(error && error.stack ? error.stack : error));
    }
  });

  app.on('before-quit', () => {
    isQuitting = true;
  });

  app.on('will-quit', () => {
    if (gameTimer) clearInterval(gameTimer);
    if (hideTimer) clearTimeout(hideTimer);
    if (optimizer) optimizer.dispose();
    try {
      globalShortcut.unregisterAll();
    } catch {
      /* ignore */
    }
    if (tray) {
      try {
        tray.destroy();
      } catch {
        /* ignore */
      }
    }
  });

  app.on('window-all-closed', () => {
    // Приложение живёт в системном трее, пока пользователь не выберет «Выход».
  });

  app.on('activate', () => {
    showDashboard();
  });
}
