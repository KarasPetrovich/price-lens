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
const { AdvisorStore } = require('./advisor-store');
const { OptimizerService } = require('./optimizer-service');
const { PriceService } = require('../core/price-service');
const { TradeMarketService } = require('../core/trade-market-service');
const { getAdvisorCatalog, PROFILES } = require('../core/build-advisor');
const { BuildMetaService } = require('../core/build-meta');
const { parseItemText } = require('../core/item-parser');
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
  let advisorStore = null;
  let buildMeta = null;
  let optimizer = null;
  let priceService = null;
  let tradeMarket = null;
  let dashboardWindow = null;
  let overlayWindow = null;
  let tray = null;
  let isQuitting = false;
  let overlayReady = null;
  let hotkeyRegistered = false;
  let hotkeyError = null;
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

  function overlaySettings() {
    const s = settings.getAll();
    return {
      hotkey: s.hotkey,
      hotkeyLabel: hotkeyLabel(s.hotkey),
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
      {
        label: 'Скрыть карточку',
        enabled: overlayWindow ? overlayWindow.isVisible() : false,
        click: () => hideOverlay(),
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

  async function runLookup(text, geometry, sourceInfo) {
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
          title: 'Оцениваем по рынку',
          subtitle: 'Сверяем статы с предложениями официальной торговли',
        },
        geometry
      );
      const market = await tradeMarket.estimate(item, { league: priceService.league || undefined });
      const marketEntry = clientMarket(market);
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
        source: {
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
          ? `${market.mode} ${market.divineValue} divine, sample ${market.sampleCount}/${market.totalListings}, stats ${market.matchedStatCount}/${market.statCount}`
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
      return await runLookup(text, geometry, { trigger, fromGame });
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
    try {
      hotkeyRegistered = globalShortcut.register(accelerator, () => {
        triggerPriceCheck('hotkey').catch((error) => log('hotkey check error', String(error)));
      });
      if (!hotkeyRegistered) hotkeyError = `Не удалось занять комбинацию ${hotkeyLabel(accelerator)}: её уже использует другая программа.`;
    } catch (error) {
      hotkeyError = `Некорректная горячая клавиша: ${String(error.message || error)}`;
    }
    broadcast('app:hotkey', { registered: hotkeyRegistered, error: hotkeyError, hotkey: accelerator, label: hotkeyLabel(accelerator) });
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
    const updated = settings.update(clean);
    if (clean.launchAtLogin !== undefined) applyLoginSetting();
    if (clean.hotkey !== undefined && clean.hotkey !== before.hotkey) registerHotkey();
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
    const payload = { settings: updated, hotkeyRegistered, hotkeyError };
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

  // ─────────────────────────── IPC ───────────────────────────

  function registerIpc() {
    ipcMain.handle('app:get-bootstrap', () => {
      const status = priceService.getStatus();
      return {
        settings: settings.getAll(),
        status,
        hotkeyRegistered,
        hotkeyError,
        history: history.getAll(),
        game: { active: gameActive, available: Boolean(native.available) },
        version: PACKAGE_VERSION,
        isPackaged: app.isPackaged,
        platform: process.platform,
        options: {
          hotkeys: HOTKEY_OPTIONS,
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
    ipcMain.handle('check:clipboard', async () => {
      return triggerPriceCheck('manual', { manualClipboard: true });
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
  }

  // ─────────────────────────── запуск ───────────────────────────

  async function initialize() {
    const userData = app.getPath('userData');
    settings = new SettingsStore(path.join(userData, 'settings.json'));
    history = new HistoryStore(path.join(userData, 'history.json'));
    advisorStore = new AdvisorStore(path.join(userData, 'advisor.json'));
    buildMeta = new BuildMetaService({ dataDir: path.join(userData, 'cache') });
    optimizer = new OptimizerService({ filePath: path.join(userData, 'optimizer.json') });
    optimizer.on('updated', (payload) => broadcast('optimizer:updated', optimizerEnvelope(payload)));
    optimizer.on('watch-error', (info) => log('optimizer file watch error', info.message));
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
