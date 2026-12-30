'use strict';

(() => {
  const api = window.priceLens;
  if (!api) return;

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const ICON_CHECK =
    '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="8.8" stroke="currentColor" stroke-width="1.6"/><path d="m8.3 12.1 2.5 2.5 4.9-5.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ICON_WARN =
    '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3.8 21 19.4H3L12 3.8Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M12 9v4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="16.5" r="1" fill="currentColor"/></svg>';
  const ICON_INFO =
    '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="8.8" stroke="currentColor" stroke-width="1.6"/><path d="M12 10.8v5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="8" r="1.05" fill="currentColor"/></svg>';
  const ICON_GEM =
    '<svg viewBox="0 0 48 48" fill="none" aria-hidden="true"><path d="M24 5 41 20 34 36 24 43 14 36 7 20Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M24 5v19M7 20l17 4 17-4M24 24l10 12M24 24 14 36" stroke="currentColor" stroke-width="1" stroke-opacity=".5"/><circle cx="20.5" cy="15.5" r="1.7" fill="currentColor" fill-opacity=".75"/></svg>';
  const ICON_EMPTY_SEARCH =
    '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="10.6" cy="10.6" r="6.2" stroke="currentColor" stroke-width="1.5"/><path d="m15.4 15.4 4.6 4.6M8.2 10.6h4.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
  const ICON_EMPTY_CLOCK =
    '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="8.4" stroke="currentColor" stroke-width="1.5"/><path d="M12 7.5V12l3 1.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ICON_EXTERNAL =
    '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M13.5 5H19v5.5M19 5l-8 8M18 13.8v3.9c0 .7-.6 1.3-1.3 1.3H6.3c-.7 0-1.3-.6-1.3-1.3V7.3C5 6.6 5.6 6 6.3 6h3.9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ICON_REFRESH =
    '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M19.2 8.6A8 8 0 1 0 20 13M19.5 4.2v4.8h-4.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  const RARITY_COLORS = {
    unique: '#e7a15d',
    rare: '#f2dc7c',
    magic: '#9da7ff',
    normal: '#d0d3dc',
    currency: '#e7c78b',
    gem: '#67d8c5',
    relic: '#e3a46a',
    unknown: '#d2c5ad',
  };

  const state = {
    settings: null,
    status: null,
    options: null,
    history: [],
    featured: [],
    featuredRequested: false,
    featuredLeague: null,
    game: { active: false, available: false },
    hotkeyRegistered: false,
    hotkeyError: null,
    hotkeyLabel: 'Ctrl + D',
    quickHotkeyRegistered: false,
    quickHotkeyError: null,
    version: '1.0.0',
    isPackaged: false,
    view: 'overview',
    saveTimer: null,
    pendingPatch: {},
    leagueOptionsKey: '',
    search: { query: '', results: [], selectedId: null, token: 0, timer: null },
  };

  // ─────────────────────────── утилиты ───────────────────────────

  function esc(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeIcon(value) {
    return typeof value === 'string' && /^https:\/\//i.test(value) ? value : '';
  }

  function wireBrokenImages(root) {
    if (!root) return;
    $$('img', root).forEach((img) => {
      if (img.dataset.wired === '1') return;
      img.dataset.wired = '1';
      img.addEventListener('error', () => img.classList.add('is-broken'));
      if (img.complete && img.naturalWidth === 0) img.classList.add('is-broken');
    });
  }

  function nf(maximumFractionDigits) {
    return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: maximumFractionDigits, minimumFractionDigits: 0 });
  }

  function formatNumber(value, mode = 'main') {
    const n = Number(value);
    if (!Number.isFinite(n)) return '—';
    if (n === 0) return '0';
    if (n > 0 && n < 0.000001) return '<0,000001';
    let digits;
    if (mode === 'main') {
      if (n >= 100) digits = n % 1 === 0 ? 0 : 1;
      else if (n >= 10) digits = 2;
      else if (n >= 1) digits = 2;
      else if (n >= 0.1) digits = 3;
      else if (n >= 0.01) digits = 4;
      else digits = 6;
    } else if (mode === 'volume') {
      if (n >= 1000) digits = 0;
      else if (n >= 100) digits = 1;
      else if (n >= 1) digits = 2;
      else if (n >= 0.01) digits = 3;
      else digits = 5;
    } else {
      if (n >= 1000) digits = 0;
      else if (n >= 100) digits = 1;
      else if (n >= 1) digits = 2;
      else if (n >= 0.01) digits = 4;
      else digits = 6;
    }
    return nf(digits).format(n);
  }

  function formatInteger(value) {
    return nf(0).format(Number(value) || 0);
  }

  function formatSignedPercent(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return '—';
    const sign = n > 0 ? '+' : n < 0 ? '−' : '';
    const digits = Math.abs(n) >= 1000 ? 0 : 1;
    return `${sign}${nf(digits).format(Math.abs(n))}%`;
  }

  function plural(n, one, few, many) {
    const mod10 = Math.abs(n) % 10;
    const mod100 = Math.abs(n) % 100;
    if (mod10 === 1 && mod100 !== 11) return one;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
    return many;
  }

  function relativeTime(iso) {
    const time = Date.parse(iso || '');
    if (!Number.isFinite(time)) return '—';
    const seconds = Math.max(0, Math.round((Date.now() - time) / 1000));
    if (seconds < 45) return 'только что';
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return `${minutes} ${plural(minutes, 'минуту', 'минуты', 'минут')} назад`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} ${plural(hours, 'час', 'часа', 'часов')} назад`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `${days} ${plural(days, 'день', 'дня', 'дней')} назад`;
    return new Date(time).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
  }

  function formatEntryTime(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '—';
    const now = new Date();
    const time = date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    const sameDay = date.toDateString() === now.toDateString();
    if (sameDay) return `Сегодня, ${time}`;
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (date.toDateString() === yesterday.toDateString()) return `Вчера, ${time}`;
    const day = date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
    return `${day}, ${time}`;
  }

  function hotkeyLabelFromState() {
    if (state.settings && state.options?.hotkeys) {
      const found = state.options.hotkeys.find((entry) => entry.id === state.settings.hotkey);
      if (found) return found.label;
    }
    return state.hotkeyLabel || 'Ctrl + D';
  }

  function quickHotkeyLabelFromState() {
    if (state.settings?.quickHotkey && state.options?.quickHotkeys) {
      const found = state.options.quickHotkeys.find((entry) => entry.id === state.settings.quickHotkey);
      if (found) return found.label;
    }
    return '';
  }

  function mainCurrency(quote) {
    const name = String(quote.name || '').toLowerCase();
    if (name === 'divine orb' && Number.isFinite(quote.divineValue)) return 'divine';
    if (name === 'exalted orb' && Number.isFinite(quote.exaltedValue)) return 'exalted';
    if (name === 'chaos orb' && Number.isFinite(quote.chaosValue)) return 'chaos';
    if (Number.isFinite(quote.divineValue) && quote.divineValue >= 0.5) return 'divine';
    if (Number.isFinite(quote.exaltedValue) && quote.exaltedValue > 0) return 'exalted';
    if (Number.isFinite(quote.chaosValue) && quote.chaosValue > 0) return 'chaos';
    return 'divine';
  }

  function currencyValue(quote, currency) {
    if (currency === 'divine') return quote.divineValue;
    if (currency === 'exalted') return quote.exaltedValue;
    return quote.chaosValue;
  }

  function marketEdgeValue(market, currency, edge) {
    const prefix = edge === 'low' ? 'low' : 'high';
    const key = `${prefix}${currency.charAt(0).toUpperCase()}${currency.slice(1)}Value`;
    const value = Number(market[key]);
    return Number.isFinite(value) ? value : null;
  }

  function marketModeLabel(mode, quick = false) {
    if (quick) return 'быстрая · по базе';
    if (mode === 'exact') return 'точно по статам';
    if (mode === 'similar') return 'похожие по статам';
    return 'по базе';
  }

  function currencyLabel(currency) {
    return currency === 'divine' ? 'Divine' : currency === 'exalted' ? 'Exalted' : 'Chaos';
  }

  function priceText(quote, withUnit = true) {
    const currency = mainCurrency(quote);
    const value = formatNumber(currencyValue(quote, currency), 'main');
    return withUnit ? `${value} ${currencyLabel(currency)}` : value;
  }

  function trendClass(trend) {
    if (trend == null || !Number.isFinite(Number(trend))) return '';
    const n = Number(trend);
    return n > 0.05 ? 'up' : n < -0.05 ? 'down' : 'flat';
  }

  function quoteIconHtml(quote) {
    const icon = safeIcon(quote?.icon);
    return (icon ? `<img src="${esc(icon)}" alt="" draggable="false" referrerpolicy="no-referrer" />` : '') + ICON_GEM;
  }

  function showToast(text, type = 'info') {
    const region = $('#toast-region');
    if (!region) return;
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    const icon = type === 'success' ? ICON_CHECK : type === 'error' ? ICON_WARN : ICON_INFO;
    toast.innerHTML = `${icon}<span>${esc(text)}</span>`;
    region.appendChild(toast);
    while (region.children.length > 4) region.firstElementChild.remove();
    setTimeout(() => {
      toast.classList.add('is-leaving');
      setTimeout(() => toast.remove(), 220);
    }, type === 'error' ? 5200 : 3600);
  }

  function setSaveIndicator(mode) {
    const el = $('#save-indicator');
    if (!el) return;
    el.classList.toggle('is-saving', mode === 'saving');
    $('span', el).textContent = mode === 'saving' ? 'Сохраняем…' : 'Сохранено';
  }

  // ─────────────────────────── навигация ───────────────────────────

  function setView(view) {
    if (!['overview', 'search', 'advisor', 'optimizer', 'lab', 'craft', 'stash', 'history', 'settings'].includes(view)) return;
    state.view = view;
    $$('.nav-item').forEach((button) => button.classList.toggle('is-active', button.dataset.view === view));
    $$('[data-view-panel]').forEach((panel) => panel.classList.toggle('is-active', panel.dataset.viewPanel === view));
    const main = $('#main-scroll');
    if (main) main.scrollTop = 0;
    if (view === 'search') {
      if (!state.search.query && state.search.results.length === 0) runSearch('');
      setTimeout(() => {
        const input = $('#search-input');
        if (input) input.focus();
      }, 60);
    }
    if (view === 'history') renderHistory();
    if (view === 'settings') applySettingsToControls();
    window.dispatchEvent(new CustomEvent('price-lens:view', { detail: view }));
  }

  // ─────────────────────────── обзор ───────────────────────────

  function updateHero() {
    if (!state.settings) return;
    const label = hotkeyLabelFromState();
    const auto = state.settings.captureMode === 'auto';
    const hotkeyEl = $('#hero-hotkey');
    if (hotkeyEl) hotkeyEl.textContent = label;
    const stepKey = $('#step-hotkey');
    if (stepKey) stepKey.textContent = label;
    const about = $('#about-hotkey');
    if (about) about.textContent = label;
    const chip = $('#hero-mode-chip');
    if (chip) chip.textContent = auto ? 'Автокопирование' : 'Чтение буфера';
    const hint = $('#hero-hint');
    if (hint) {
      const base = auto
        ? 'Наведите курсор на предмет в игре и нажмите сочетание — Price Lens отправит в игру одно Ctrl+C и покажет цену.'
        : `Скопируйте предмет в игре через Ctrl+C, затем нажмите ${label} — Price Lens прочитает буфер и покажет цену.`;
      const quick = quickHotkeyLabelFromState();
      hint.textContent = quick ? `${base} Быстрая проверка по базе — ${quick}.` : base;
    }
  }

  function statusPresentation(status) {
    if (!status) return { label: 'Загрузка', cls: 'cache' };
    if (status.refreshing) {
      return { label: status.totalQuotes > 0 ? 'Обновление…' : 'Загрузка…', cls: 'cache' };
    }
    switch (status.mode) {
      case 'live':
        return { label: 'Онлайн', cls: 'live' };
      case 'cache':
        return { label: 'Кеш', cls: 'cache' };
      case 'degraded':
        return { label: 'Частично', cls: 'degraded' };
      case 'offline':
        return { label: 'Нет связи', cls: 'offline' };
      default:
        return { label: 'Ожидание', cls: '' };
    }
  }

  function renderLeagueOptions() {
    const select = $('#set-league');
    if (!select || !state.settings) return;
    const leagues = state.status?.leagues || [];
    const key = JSON.stringify([leagues.map((l) => l.id), state.settings.league]);
    if (key === state.leagueOptionsKey) return;
    state.leagueOptionsKey = key;
    const entries = [{ id: 'auto', name: 'Автоматически — текущая лига' }];
    leagues.forEach((league) => entries.push({ id: league.id, name: league.name }));
    if (state.settings.league !== 'auto' && !entries.some((e) => e.id === state.settings.league)) {
      entries.push({ id: state.settings.league, name: state.settings.league });
    }
    select.replaceChildren();
    entries.forEach((entry) => {
      const option = document.createElement('option');
      option.value = entry.id;
      option.textContent = entry.name;
      select.appendChild(option);
    });
    select.value = state.settings.league;
  }

  function renderStatus() {
    const status = state.status || {};
    const settings = state.settings || {};

    // Боковая панель
    const gameDot = $('#side-game-dot');
    const gameLabel = $('#side-game-label');
    if (gameDot && gameLabel) {
      if (state.game.available === false) {
        gameDot.className = 'status-dot is-warn';
        gameLabel.textContent = 'Интеграция с игрой недоступна';
      } else if (state.game.active) {
        gameDot.className = 'status-dot is-active';
        gameLabel.textContent = 'Игра активна';
      } else {
        gameDot.className = 'status-dot';
        gameLabel.textContent = 'Игра не в фокусе';
      }
    }
    const sideOverlay = $('#side-overlay-status');
    if (sideOverlay) {
      sideOverlay.textContent = state.hotkeyRegistered ? 'Готов' : 'Конфликт клавиши';
      sideOverlay.className = state.hotkeyRegistered ? 'is-good' : 'is-bad';
    }
    const sideLeague = $('#side-league');
    if (sideLeague) {
      sideLeague.textContent = status.league || '—';
      sideLeague.title = status.league || '';
    }
    const sideUpdated = $('#side-updated');
    if (sideUpdated) sideUpdated.textContent = status.updatedAt ? relativeTime(status.updatedAt) : '—';

    const presentation = statusPresentation(status);
    const successfulGroups = status.loadedGroups || 0;
    const totalGroups = status.totalGroups || 17;

    // Обзор
    const modeBadge = $('#stat-mode');
    if (modeBadge) {
      modeBadge.textContent = presentation.label;
      modeBadge.className = `status-badge ${presentation.cls}`;
    }
    const statItems = $('#stat-items');
    if (statItems) statItems.textContent = status.totalQuotes ? formatInteger(status.totalQuotes) : status.refreshing ? '…' : '0';
    const statGroups = $('#stat-groups');
    if (statGroups) {
      if (status.refreshing && status.progress) {
        statGroups.textContent = `${status.progress.current} · ${status.progress.completed} из ${status.progress.total}`;
      } else {
        statGroups.textContent = `${successfulGroups} из ${totalGroups} категорий загружено`;
      }
    }
    const statSourceNote = $('#stat-source-note');
    if (statSourceNote) {
      statSourceNote.textContent = status.lastError && !status.refreshing
        ? status.lastError.message
        : 'Публичная экономика · poe.ninja';
    }
    const statLeague = $('#stat-league');
    if (statLeague) {
      statLeague.textContent = status.league || '—';
      statLeague.title = status.league || '';
    }
    const leagueNote = $('#stat-league-note');
    if (leagueNote) leagueNote.textContent = settings.league === 'auto' ? 'Автовыбор текущей лиги' : 'Лига выбрана вручную';
    const statUpdated = $('#stat-updated');
    if (statUpdated) statUpdated.textContent = status.updatedAt ? relativeTime(status.updatedAt) : 'Ещё нет данных';

    $$('[data-action="refresh"]').forEach((button) => {
      button.disabled = Boolean(status.refreshing);
      button.classList.toggle('is-busy', Boolean(status.refreshing));
    });

    // Настройки
    const healthDot = $('#settings-health-dot');
    if (healthDot) healthDot.className = `health-dot ${presentation.cls}`;
    const healthLabel = $('#settings-health-label');
    if (healthLabel) {
      if (status.refreshing && status.progress) healthLabel.textContent = `Обновляем: ${status.progress.current}`;
      else if (status.mode === 'live') healthLabel.textContent = 'Источник доступен, данные свежие';
      else if (status.mode === 'cache') healthLabel.textContent = 'Показаны сохранённые данные';
      else if (status.mode === 'degraded') healthLabel.textContent = 'Данные загружены частично';
      else if (status.mode === 'offline') healthLabel.textContent = 'Нет связи с источником';
      else healthLabel.textContent = 'Ожидаем первую загрузку';
    }
    const groupsCounter = $('#settings-groups');
    if (groupsCounter) {
      groupsCounter.textContent = status.refreshing && status.progress
        ? `${status.progress.completed} / ${status.progress.total} · ${status.progress.percent}%`
        : `${successfulGroups} / ${totalGroups} категорий`;
    }
    const fill = $('#settings-progress-fill');
    if (fill) {
      let cls = '';
      if (status.refreshing && status.progress) {
        fill.style.width = `${status.progress.percent}%`;
      } else if (status.mode === 'live' || status.mode === 'cache' || status.mode === 'offline') {
        fill.style.width = '100%';
        cls = status.mode;
      } else if (status.mode === 'degraded') {
        fill.style.width = '100%';
        cls = 'degraded';
      } else {
        fill.style.width = '0%';
      }
      fill.className = `progress-fill ${cls}`.trim();
    }
    const healthNote = $('#settings-health-note');
    if (healthNote) {
      if (status.refreshing && status.progress) {
        healthNote.textContent = `Загружаем категорию «${status.progress.current}». Уже загруженные цены остаются доступны.`;
      } else if (status.mode === 'live') {
        healthNote.textContent = `Все категории загружены. Обновление — не чаще раза в 10 минут, чтобы не создавать лишнюю нагрузку на источник. ${status.updatedAt ? 'Последнее: ' + relativeTime(status.updatedAt) + '.' : ''}`;
      } else if (status.mode === 'cache') {
        healthNote.textContent = 'Кеш устарел. Оверлей использует сохранённые котировки и обновит их при первой возможности.';
      } else if (status.mode === 'degraded') {
        const err = status.errors?.[0];
        healthNote.textContent = `Часть категорий не обновилась${err ? ': ' + err.message : ''}. Доступные данные остаются в работе.`;
      } else if (status.mode === 'offline') {
        healthNote.textContent = 'Не удалось получить цены. Проверьте подключение к интернету и нажмите «Обновить цены сейчас».';
      } else {
        healthNote.textContent = 'Загружаем котировки с poe.ninja. Обычно это занимает несколько секунд.';
      }
    }
    const leagueEffective = $('#league-effective');
    if (leagueEffective) {
      leagueEffective.textContent = status.league
        ? `Расчёт выполняется для лиги «${status.league}»${settings.league === 'auto' ? ' · выбирается автоматически' : ''}.`
        : 'Лига станет известна после получения списка лиг.';
    }
    const warning = $('#hotkey-warning');
    if (warning) {
      if (!state.hotkeyRegistered && state.hotkeyError) {
        warning.hidden = false;
        warning.textContent = state.hotkeyError;
      } else {
        warning.hidden = true;
        warning.textContent = '';
      }
    }
    const launch = $('#set-launch');
    if (launch) launch.disabled = !state.isPackaged;
  }

  function renderPreview() {
    const container = $('#overview-preview');
    if (!container) return;
    const quote = state.featured.find((q) => q.name === 'Divine Orb') || state.featured[0];
    if (!quote) {
      container.innerHTML = '<div class="preview-placeholder">Загружаем котировки…</div>';
      return;
    }
    const status = state.status || {};
    const primary = quote.displayNameRu || quote.name;
    const secondary = quote.displayNameRu && quote.displayNameRu !== quote.name ? quote.name : quote.displayBaseRu || quote.baseType || '';
    const currency = mainCurrency(quote);
    const trend = trendClass(quote.trend);
    let equivalents = '';
    ['divine', 'exalted', 'chaos']
      .filter((c) => c !== currency)
      .forEach((c) => {
        const value = currencyValue(quote, c);
        if (!Number.isFinite(value)) return;
        equivalents += `<span class="pv-chip"><b>${esc(formatNumber(value, 'mini'))}</b><span>${esc(currencyLabel(c))}</span></span>`;
      });
    const icon = safeIcon(quote.icon);
    let html = '<div class="pv-card">';
    html +=
      '<div class="pv-top"><span class="pv-brand">' +
      '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke="#e7bd79" stroke-width="1.5"/><path d="M12 5.2 17 11.6 15.3 16.4 12 18.9 8.7 16.4 7 11.6Z" fill="#e2b36e"/><path d="M12 5.2v6.5L7 11.6Z" fill="#fff1c8" fill-opacity=".45"/></svg>' +
      'Price Lens</span>';
    if (status.league) html += `<span class="pv-league">${esc(status.league)}</span>`;
    html += '</div>';
    html +=
      '<div class="pv-item"><div class="pv-art">' +
      (icon ? `<img src="${esc(icon)}" alt="" draggable="false" referrerpolicy="no-referrer" />` : '') +
      '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3.5 20 12l-8 8.5L4 12Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M12 3.5 12 12l8 0M12 12l0 8.5M12 12 4 12" stroke="currentColor" stroke-width=".8" stroke-opacity=".5"/></svg>' +
      '</div><div class="pv-head">' +
      `<div class="pv-name">${esc(primary)}</div>` +
      (secondary ? `<div class="pv-ru">${esc(secondary)}</div>` : '') +
      `<div class="pv-tags"><span class="pv-tag">${esc(quote.categoryLabel || 'Валюта')}</span><span class="pv-tag neutral">${quote.kind === 'unique' ? 'Уникальный предмет' : 'Обменная позиция'}</span></div>` +
      '</div></div>';
    html += '<div class="pv-divider"></div><div class="pv-price">';
    html += '<div class="pv-price-top"><span class="pv-eyebrow">Рыночная цена</span>';
    if (trend) html += `<span class="pv-trend ${trend}">${esc(formatSignedPercent(quote.trend))} · 7д</span>`;
    html += '</div>';
    html += `<div class="pv-hero"><span class="pv-amount">${esc(formatNumber(currencyValue(quote, currency), 'main'))}</span><span class="pv-unit"><i></i>${esc(currencyLabel(currency))}</span></div>`;
    if (equivalents) html += `<div class="pv-eq">${equivalents}</div>`;
    html += '</div>';
    html +=
      '<div class="pv-foot"><span><i></i><b>poe.ninja</b> · ' +
      esc(relativeTime(quote.fetchedAt || status.updatedAt)) +
      '</span><span>7-дневный тренд</span></div>';
    html += '</div>';
    container.innerHTML = html;
    wireBrokenImages(container);
  }

  function renderMarket() {
    const strip = $('#market-strip');
    const container = $('#market-cards');
    if (!strip || !container) return;
    const quotes = state.featured.slice(0, 6);
    if (!quotes.length) {
      strip.hidden = true;
      return;
    }
    strip.hidden = false;
    container.innerHTML = quotes
      .map((quote) => {
        const icon = safeIcon(quote.icon);
        const name = quote.displayNameRu || quote.name;
        return (
          `<button class="market-mini" type="button" data-market-id="${esc(quote.id)}" title="${esc(name)}">` +
          `<span class="market-mini-icon">${icon ? `<img src="${esc(icon)}" alt="" draggable="false" referrerpolicy="no-referrer" />` : ICON_GEM}</span>` +
          `<span class="market-mini-body"><span class="market-mini-name">${esc(name)}</span>` +
          `<span class="market-mini-price">${esc(priceText(quote))}</span></span></button>`
        );
      })
      .join('');
    wireBrokenImages(container);
  }

  function renderQuickChips() {
    const row = $('#search-quick');
    if (!row) return;
    const quotes = state.featured.slice(0, 7);
    if (!quotes.length) {
      row.innerHTML = '';
      return;
    }
    row.innerHTML =
      '<span class="quick-label">Популярное:</span>' +
      quotes
        .map((quote) => {
          const label = quote.displayNameRu || quote.name;
          return `<button class="quick-chip" type="button" data-query="${esc(label)}">${esc(label)}</button>`;
        })
        .join('');
  }

  async function loadFeatured() {
    if (state.featuredRequested) return;
    state.featuredRequested = true;
    try {
      const featured = await api.getFeatured();
      if (Array.isArray(featured) && featured.length) {
        state.featured = featured;
        state.featuredLeague = state.status?.league || null;
        renderPreview();
        renderMarket();
        renderQuickChips();
        if (state.view === 'search' && !state.search.query) runSearch('');
      } else {
        state.featuredRequested = false;
      }
    } catch {
      state.featuredRequested = false;
    }
  }

  function renderOverviewData() {
    renderPreview();
    renderMarket();
  }

  // ─────────────────────────── поиск ───────────────────────────

  function renderQuickLabelCount() {
    const count = $('#search-count');
    if (!count) return;
    if (state.search.query) {
      count.textContent = `Найдено: ${state.search.results.length}`;
    } else {
      count.textContent = 'Популярные предметы';
    }
    const mode = $('#search-mode');
    if (mode) mode.textContent = state.search.query ? 'локальный поиск' : 'локальный индекс';
  }

  function renderSearchResults() {
    const container = $('#search-results');
    if (!container) return;
    renderQuickLabelCount();
    const results = state.search.results;
    if (!results.length) {
      if (state.search.query) {
        container.innerHTML =
          '<div class="list-message"><b>Ничего не найдено</b><span>Проверьте написание или попробуйте более короткую часть названия.</span></div>';
      } else if (!state.featured.length) {
        container.innerHTML =
          '<div class="list-message"><b>Прайс-лист загружается</b><span>Первый запуск может занять несколько секунд: мы получаем актуальные цены из poe.ninja.</span></div>';
      } else {
        container.innerHTML =
          '<div class="list-message"><b>Начните вводить название</b><span>Например, «сфера», «Divine» или «руна». Поиск работает по русским и английским названиям.</span></div>';
      }
      return;
    }
    if (!results.some((q) => q.id === state.search.selectedId)) {
      state.search.selectedId = results[0].id;
    }
    container.innerHTML = results
      .map((quote) => {
        const selected = quote.id === state.search.selectedId ? ' is-selected' : '';
        const name = quote.displayNameRu || quote.name;
        const base = quote.displayBaseRu || quote.baseType || quote.categoryLabel || '';
        const secondary = quote.displayNameRu && quote.displayNameRu !== quote.name ? quote.name : '';
        const trend = trendClass(quote.trend);
        return (
          `<button class="result-row${selected}" type="button" data-result-id="${esc(quote.id)}">` +
          `<span class="res-icon">${quoteIconHtml(quote)}</span>` +
          `<span class="res-body"><span class="res-name">${esc(name)}</span>` +
          `<span class="res-base">${esc(secondary || base)}${secondary && base ? ' · ' + esc(base) : ''}</span></span>` +
          `<span class="res-price"><span class="res-price-main">${esc(priceText(quote))}</span>` +
          (trend ? `<span class="res-price-trend ${trend}">${trend === 'up' ? '▲' : trend === 'down' ? '▼' : '■'} ${esc(formatSignedPercent(quote.trend))}</span>` : '') +
          '</span></button>'
        );
      })
      .join('');
    wireBrokenImages(container);
  }

  function renderSearchDetail() {
    const panel = $('#search-detail');
    if (!panel) return;
    const quote = state.search.results.find((q) => q.id === state.search.selectedId) || null;
    if (!quote) {
      if (state.search.query) {
        panel.innerHTML =
          '<div class="detail-empty"><div class="detail-empty-art">' +
          ICON_EMPTY_SEARCH +
          '</div><h3>В прайс-листе нет совпадений</h3>' +
          '<p>Публичные котировки poe.ninja не содержат позицию по этому запросу. Возможно, перед вами редкий предмет с индивидуальной ценой — его можно поискать в официальной торговле.</p>' +
          `<button class="btn btn-secondary btn-sm" type="button" data-action="trade-search">${ICON_EXTERNAL}<span>Искать «${esc(state.search.query.slice(0, 32))}» в торговле</span></button></div>`;
      } else {
        panel.innerHTML =
          '<div class="detail-empty"><div class="detail-empty-art">' +
          ICON_GEM +
          '</div><h3>Выберите предмет</h3><p>Нажмите на строку в списке слева, чтобы увидеть подробную рыночную оценку, эквиваленты в валютах и ликвидность.</p></div>';
      }
      return;
    }
    const primary = quote.displayNameRu || quote.name;
    const secondary = quote.displayNameRu && quote.displayNameRu !== quote.name ? quote.name : '';
    const base = quote.displayBaseRu || quote.baseType || '';
    const currency = mainCurrency(quote);
    const trend = trendClass(quote.trend);
    const equivalents = ['divine', 'exalted', 'chaos']
      .filter((c) => c !== currency)
      .map((c) => {
        const value = currencyValue(quote, c);
        if (!Number.isFinite(value)) return '';
        return `<span class="pv-chip"><b>${esc(formatNumber(value, 'mini'))}</b><span>${esc(currencyLabel(c))}</span></span>`;
      })
      .join('');
    const isUnique = quote.kind === 'unique';
    const secondLabel = isUnique ? 'Предложений' : 'Оборот';
    let secondValue = '—';
    if (isUnique) {
      if (Number.isFinite(quote.listingCount)) {
        secondValue = `${formatInteger(quote.listingCount)} ${plural(quote.listingCount, 'предложение', 'предложения', 'предложений')}`;
      } else {
        secondValue = 'нет данных';
      }
    } else if (Number.isFinite(quote.volume)) {
      secondValue = `${formatNumber(quote.volume, 'volume')} Divine`;
    }
    const updated = quote.fetchedAt || state.status?.updatedAt;
    let html = '<div class="detail-quote">';
    html +=
      `<div class="detail-hero"><div class="detail-art">${quoteIconHtml(quote)}</div>` +
      '<div class="detail-head">' +
      `<h2 class="detail-name">${esc(primary)}</h2>` +
      (secondary ? `<div class="detail-en">${esc(secondary)}</div>` : '') +
      `<div class="detail-base">` +
      (base ? `<span class="detail-tag">${esc(base)}</span>` : '') +
      `<span class="detail-tag gold">${esc(quote.categoryLabel || 'Предмет')}</span>` +
      `<span class="detail-tag">${isUnique ? 'Уникальный предмет' : 'Обменная позиция'}</span>` +
      (quote.corrupted ? '<span class="detail-tag">Осквернён</span>' : '') +
      '</div></div></div>';
    html +=
      '<div class="detail-price-wrap"><div class="detail-price-top"><span class="detail-eyebrow">РЫНОЧНАЯ ЦЕНА</span>' +
      (trend ? `<span class="pv-trend ${trend}">${esc(formatSignedPercent(quote.trend))} · 7д</span>` : '') +
      '</div>' +
      `<div class="detail-hero-price"><span class="detail-amount">${esc(formatNumber(currencyValue(quote, currency), 'main'))}</span>` +
      `<span class="detail-unit"><i></i>${esc(currencyLabel(currency))}</span></div>` +
      (equivalents ? `<div class="detail-equivs">${equivalents}</div>` : '') +
      '</div>';
    html +=
      '<div class="detail-metrics">' +
      `<div class="detail-metric"><span>Категория</span><b>${esc(quote.categoryLabel || '—')}</b></div>` +
      `<div class="detail-metric"><span>${secondLabel}</span><b>${esc(secondValue)}</b></div>` +
      `<div class="detail-metric"><span>Обновлено</span><b>${esc(updated ? relativeTime(updated) : '—')}</b></div>` +
      '</div>';
    html +=
      '<div class="detail-actions">' +
      `<button class="btn btn-secondary btn-sm" type="button" data-quote-trade="${esc(quote.id)}">${ICON_EXTERNAL}<span>Открыть в торговле</span></button>` +
      '<span class="detail-source-note"><i></i>Источник: poe.ninja · цена справочная</span>' +
      '</div>';
    html += '</div>';
    panel.innerHTML = html;
    wireBrokenImages(panel);
  }

  function renderSearch() {
    renderQuickLabelCount();
    renderSearchResults();
    renderSearchDetail();
  }

  async function runSearch(query) {
    state.search.query = String(query || '').trim();
    const clear = $('#search-clear');
    if (clear) clear.hidden = !state.search.query;
    const token = ++state.search.token;
    if (!state.search.query) {
      state.search.results = state.featured.slice(0, 18);
      renderSearchResults();
      renderSearchDetail();
      return;
    }
    try {
      const results = await api.searchCatalog(state.search.query, 40);
      if (token !== state.search.token) return;
      state.search.results = Array.isArray(results) ? results : [];
      renderSearchResults();
      renderSearchDetail();
      if (!state.search.results.length) loadFeatured();
    } catch {
      if (token !== state.search.token) return;
      state.search.results = [];
      renderSearchResults();
      renderSearchDetail();
    }
  }

  // ─────────────────────────── история ───────────────────────────

  function renderHistory() {
    const container = $('#history-content');
    if (!container) return;
    const badge = $('#history-count');
    const clear = $('#btn-clear-history');
    const count = state.history.length;
    if (badge) {
      badge.hidden = count === 0;
      badge.textContent = count > 99 ? '99+' : String(count);
    }
    if (clear) clear.hidden = count === 0;
    const hk = hotkeyLabelFromState();
    if (count === 0) {
      container.innerHTML =
        '<div class="empty-state"><div class="empty-orbit">' +
        ICON_EMPTY_CLOCK +
        '</div><h2>Проверок пока нет</h2>' +
        `<p>Наведите курсор на предмет в игре и нажмите <span class="inline-key">${esc(hk)}</span>. Результат появится в оверлее и сохранится здесь, чтобы к нему можно было вернуться.</p>` +
        `<button class="btn btn-secondary btn-sm" type="button" data-action="check">${ICON_EMPTY_CLOCK}<span>Проверить буфер обмена</span></button></div>`;
      return;
    }
    const foundCount = state.history.filter((entry) => entry.found).length;
    const reserveCount = state.history.filter((entry) => entry.market?.reserve).length;
    let html =
      '<div class="history-summary">' +
      `<span>Всего проверок: <b>${count}</b></span><span>·</span><span>с ценой: <b>${foundCount}</b></span><span>·</span><span>без оценки: <b>${count - foundCount}</b></span>` +
      (reserveCount ? `<span>·</span><span>резерв: <b>${reserveCount}</b></span>` : '') +
      '</div><div class="history-list">';
    state.history.forEach((entry) => {
      const quote = entry.quote;
      const market = entry.market && entry.market.found ? entry.market : null;
      const priceQuote = quote || market;
      const item = entry.item || {};
      const rarity = item.rarity || 'unknown';
      const rarityLabel = item.rarityLabelRu || 'Предмет';
      const showBase = item.baseType && String(item.baseType).toLowerCase() !== String(item.name || '').toLowerCase();
      const artIcon = priceQuote ? safeIcon(priceQuote.icon) : '';
      const priceCurrency = priceQuote ? mainCurrency(priceQuote) : null;
      const main = priceQuote
        ? `${formatNumber(currencyValue(priceQuote, priceCurrency), 'main')} ${currencyLabel(priceCurrency)}`
        : '';
      const secondParts = [];
      if (quote) {
        const currency = mainCurrency(quote);
        ['divine', 'exalted', 'chaos']
          .filter((c) => c !== currency)
          .slice(0, 2)
          .forEach((c) => {
            const value = currencyValue(quote, c);
            if (Number.isFinite(value)) secondParts.push(`≈ ${formatNumber(value, 'mini')} ${currencyLabel(c)}`);
          });
      } else if (market) {
        const low = marketEdgeValue(market, priceCurrency, 'low');
        const high = marketEdgeValue(market, priceCurrency, 'high');
        if (market.reserve) {
          secondParts.push(
            market.reserveKind === 'base'
              ? `резерв по базе · ${formatInteger(market.reserveSamples)} пров.`
              : 'резерв по истории предмета'
          );
          const savedAt = formatEntryTime(market.reserveAsOf);
          if (savedAt) secondParts.push(`сохранено ${savedAt}`);
        } else {
          if (low != null && high != null) {
            secondParts.push(`≈ ${formatNumber(low, 'mini')}–${formatNumber(high, 'mini')} ${currencyLabel(priceCurrency)}`);
          }
          secondParts.push(
            `${formatInteger(market.sampleCount)} ${plural(market.sampleCount, 'предложение', 'предложения', 'предложений')}`
          );
        }
      }
      const trend = quote ? trendClass(quote.trend) : '';
      const missingLabel =
        entry.reason === 'unsupported_rarity'
          ? `Без оценки · ${rarity === 'rare' ? 'редкий предмет' : 'стоимость зависит от свойств'}`
          : entry.reason === 'unique_not_found'
            ? 'Без оценки · уникальный предмет не найден'
            : entry.reason === 'untranslated'
              ? 'Без оценки · нужно английское название'
              : entry.reason === 'market_no_listings'
                ? 'Без оценки · похожих предложений нет'
                : entry.reason === 'market_rate_limited'
                  ? 'Без оценки · торговля просит подождать'
                  : entry.reason === 'market_offline'
                    ? 'Без оценки · нет связи с торговлей'
                    : entry.reason === 'market_no_price'
                      ? 'Без оценки · валюта предложений не распознана'
                      : entry.reason === 'market_bad_base'
                        ? 'Без оценки · база не распознана торговлей'
                        : String(entry.reason || '').startsWith('market_')
                          ? 'Без оценки · ошибка официальной торговли'
              : 'Без оценки · нет в прайс-листе';
      html +=
        '<div class="history-row">' +
        `<div class="history-art">${artIcon ? `<img src="${esc(artIcon)}" alt="" draggable="false" referrerpolicy="no-referrer" />` : ''}${ICON_GEM}</div>` +
        '<div class="history-main">' +
        `<div class="history-name rarity-${esc(rarity)}">${esc(item.name || 'Предмет')}</div>` +
        '<div class="history-sub">' +
        (showBase ? `<span>${esc(item.baseType)}</span><i></i>` : '') +
        `<span>${esc(rarityLabel)}</span><i></i>` +
        `<span>${esc(formatEntryTime(entry.at))}</span>` +
        (entry.league ? `<i></i><span>${esc(entry.league)}</span>` : '') +
        (entry.variantUncertain ? '<i></i><span>вариант базы не определён</span>' : '') +
        (market
          ? `<i></i><span>${esc(market.reserve ? (market.reserveKind === 'base' ? 'резерв · история базы' : 'резерв · история предмета') : marketModeLabel(market.mode, market.quick))}${!market.reserve && market.statCount ? (market.mode === 'similar' ? ` · не менее ${market.minMatched} из ${market.statCount}` : market.mode === 'exact' ? ` · ${market.statCount} из ${market.statCount}` : '') : ''}</span>`
          : '') +
        '</div></div>' +
        (priceQuote
          ? `<div class="history-price"><div class="history-price-main">${esc(main)}</div><div class="history-price-second">${esc(secondParts.join(' · '))}</div></div>`
          : `<div class="history-price"><div class="history-price-main is-empty">${esc(missingLabel)}</div></div>`) +
        (trend
          ? `<div class="history-trend ${trend}">${trend === 'up' ? '▲' : trend === 'down' ? '▼' : '■'} ${esc(formatSignedPercent(quote.trend))}</div>`
          : market
            ? `<div class="history-trend market">${esc(market.reserve ? 'резерв' : market.quick ? 'быстрая' : market.statCount ? (market.mode === 'similar' ? `≥ ${market.minMatched} стат.` : market.mode === 'exact' ? `${market.statCount} стат.` : 'база') : 'база')}</div>`
            : '<div class="history-trend"></div>') +
        `<button class="history-trade" type="button" data-history-trade="${esc(entry.id)}" title="Открыть похожие предложения в официальной торговле">${ICON_EXTERNAL}<span>Торговля</span></button>` +
        '</div>';
    });
    html += '</div>';
    container.innerHTML = html;
    wireBrokenImages(container);
  }

  function openConfirmModal() {
    const modal = $('#confirm-modal');
    if (!modal) return;
    modal.hidden = false;
    const cancel = $('#modal-cancel');
    if (cancel) setTimeout(() => cancel.focus(), 30);
  }

  function closeConfirmModal() {
    const modal = $('#confirm-modal');
    if (modal) modal.hidden = true;
  }

  // ─────────────────────────── настройки ───────────────────────────

  function fillSelect(select, entries) {
    if (!select) return;
    select.replaceChildren();
    entries.forEach((entry) => {
      const option = document.createElement('option');
      option.value = String(entry.value);
      option.textContent = entry.label;
      select.appendChild(option);
    });
  }

  function populateStaticOptions() {
    const options = state.options;
    if (!options) return;
    fillSelect($('#set-hotkey'), options.hotkeys.map((entry) => ({ value: entry.id, label: entry.label })));
    fillSelect(
      $('#set-quick-hotkey'),
      (options.quickHotkeys || [{ id: '', label: 'Выключена' }, ...options.hotkeys]).map((entry) => ({
        value: entry.id,
        label: entry.label,
      }))
    );
    fillSelect($('#set-position'), [
      { value: 'cursor', label: 'Рядом с курсором' },
      { value: 'right', label: 'Справа по центру экрана' },
      { value: 'left', label: 'Слева по центру экрана' },
    ]);
    fillSelect(
      $('#set-scale'),
      options.scales.map((value) => ({ value, label: value === 1 ? '100% — стандарт' : `${Math.round(value * 100)}% — ${value < 1 ? 'компактнее' : 'крупнее'}` }))
    );
    fillSelect(
      $('#set-delay'),
      options.hideDelays.map((seconds) => ({
        value: seconds,
        label: seconds === 0 ? 'Не скрывать до следующей проверки' : `Через ${seconds} ${plural(seconds, 'секунду', 'секунды', 'секунд')}`,
      }))
    );
  }

  function applySettingsToControls() {
    if (!state.settings) return;
    const s = state.settings;
    renderLeagueOptions();
    const league = $('#set-league');
    if (league) league.value = s.league;
    const simple = {
      '#set-hotkey': s.hotkey,
      '#set-quick-hotkey': s.quickHotkey ?? '',
      '#set-position': s.position,
      '#set-scale': s.overlayScale,
      '#set-delay': s.hideDelaySeconds,
    };
    Object.entries(simple).forEach(([selector, value]) => {
      const el = $(selector);
      if (el && el.options.length) el.value = String(value);
    });
    const opacity = $('#set-opacity');
    if (opacity) opacity.value = String(Math.round(Number(s.opacity) * 100));
    const output = $('#opacity-output');
    if (output) output.textContent = `${Math.round(Number(s.opacity) * 100)}%`;
    const quickWarning = $('#quick-hotkey-warning');
    if (quickWarning) {
      quickWarning.hidden = !state.quickHotkeyError;
      quickWarning.textContent = state.quickHotkeyError || '';
    }
    $$('input[type="radio"][data-setting="captureMode"]').forEach((radio) => {
      radio.checked = radio.value === s.captureMode;
    });
    $$('input[type="checkbox"][data-setting]').forEach((checkbox) => {
      checkbox.checked = Boolean(s[checkbox.dataset.setting]);
    });
    const loginHint = $('#login-hint');
    if (loginHint) {
      loginHint.textContent = state.isPackaged
        ? 'Price Lens будет ждать в системном трее и не откроет панель при старте.'
        : 'Доступно в установленной версии Price Lens. В режиме разработки параметр не применяется.';
    }
    updateHero();
  }

  function readControlValue(el) {
    const key = el.dataset.setting;
    if (!key) return null;
    if (el.type === 'checkbox') return el.checked;
    if (el.type === 'radio') return el.checked ? el.value : null;
    if (key === 'opacity') return Number(el.value) / 100;
    if (key === 'hideDelaySeconds' || key === 'overlayScale') return Number(el.value);
    return el.value;
  }

  async function commitPatch(patch) {
    setSaveIndicator('saving');
    try {
      const result = await api.updateSettings(patch);
      if (result?.settings) {
        state.settings = result.settings;
        state.hotkeyRegistered = Boolean(result.hotkeyRegistered);
        state.hotkeyError = result.hotkeyError || null;
        state.quickHotkeyRegistered = Boolean(result.quickHotkeyRegistered);
        state.quickHotkeyError = result.quickHotkeyError || null;
      }
      setSaveIndicator('saved');
      applySettingsToControls();
      renderStatus();
    } catch {
      setSaveIndicator('saved');
      showToast('Не удалось сохранить настройки. Попробуйте ещё раз.', 'error');
      applySettingsToControls();
    }
  }

  function queuePatch(patch, delay = 0) {
    state.pendingPatch = { ...state.pendingPatch, ...patch };
    setSaveIndicator('saving');
    if (state.saveTimer) clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(() => {
      const pending = state.pendingPatch;
      state.pendingPatch = {};
      state.saveTimer = null;
      commitPatch(pending);
    }, delay);
  }

  function onSettingsChanged(payload) {
    if (!payload?.settings) return;
    state.settings = payload.settings;
    state.hotkeyRegistered = Boolean(payload.hotkeyRegistered);
    state.hotkeyError = payload.hotkeyError || null;
    state.quickHotkeyRegistered = Boolean(payload.quickHotkeyRegistered);
    state.quickHotkeyError = payload.quickHotkeyError || null;
    state.leagueOptionsKey = '';
    applySettingsToControls();
    renderStatus();
    if (!state.saveTimer) setSaveIndicator('saved');
  }

  // ─────────────────────────── действия ───────────────────────────

  async function refreshNow() {
    if (state.status?.refreshing) return;
    try {
      const status = await api.refreshPrices();
      if (status) state.status = status;
      renderStatus();
      state.featuredRequested = false;
      await loadFeatured();
      if (state.view === 'search' && state.search.query) runSearch(state.search.query);
      const errs = status?.errors?.length || 0;
      if (errs) showToast(`Цены обновлены частично: ${errs} ${plural(errs, 'категория', 'категории', 'категорий')} недоступно.`, 'error');
      else showToast(`Цены обновлены: ${formatInteger(status?.totalQuotes || 0)} позиций.`, 'success');
    } catch {
      showToast('Не удалось обновить цены. Проверьте подключение к интернету.', 'error');
    }
  }

  async function manualClipboardCheck(button, quick = false) {
    if (button?.disabled) return;
    const original = button ? button.innerHTML : '';
    if (button) {
      button.disabled = true;
      button.classList.add('is-busy');
      if (button.id === 'btn-check-clipboard' || button.id === 'btn-check-clipboard-quick') {
        button.innerHTML = `${ICON_REFRESH}<span>${quick ? 'Быстрая проверка…' : 'Проверяем…'}</span>`;
      }
    }
    try {
      const result = await api.checkClipboard({ quick });
      if (result?.ok && result.found && result.market?.reserve) {
        showToast('Trade2 просит подождать — показана резервная оценка из истории.', 'info');
      } else if (result?.ok && result.found) {
        showToast(quick ? 'Быстрая проверка по базе показана в оверлее.' : 'Карточка с ценой показана в оверлее.', 'success');
      } else if (result?.ok) {
        showToast('Карточка показана в оверлее: готовой рыночной цены для предмета нет.', 'info');
      } else if (result?.busy) {
        showToast('Проверка уже выполняется — подождите секунду.', 'info');
      } else if (result?.code === 'NO_ITEM' || result?.code === 'EMPTY') {
        showToast('В буфере обмена нет описания предмета PoE 2. Наведите курсор на предмет в игре и нажмите горячую клавишу.', 'error');
      } else if (result?.code === 'OFFLINE') {
        showToast('Цены ещё не загружены. Проверьте подключение и обновите прайс-лист.', 'error');
      } else {
        showToast('Не удалось получить предмет. Подробности показаны в оверлее.', 'error');
      }
    } catch {
      showToast('Проверка не удалась. Попробуйте ещё раз.', 'error');
    } finally {
      if (button) {
        button.disabled = false;
        button.classList.remove('is-busy');
        button.innerHTML = original;
      }
    }
  }

  // ─────────────────────────── события ───────────────────────────

  function bindEvents() {
    document.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      const nav = target.closest('.nav-item[data-view]');
      if (nav) {
        setView(nav.dataset.view);
        return;
      }
      const goto = target.closest('[data-goto]');
      if (goto) {
        setView(goto.dataset.goto);
        return;
      }
      const action = target.closest('[data-action]');
      if (action) {
        event.preventDefault();
        if (action.dataset.action === 'refresh') refreshNow();
        if (action.dataset.action === 'check') manualClipboardCheck(action);
        if (action.dataset.action === 'trade-search') {
          api.openTrade({ searchQuery: state.search.query || '' });
        }
        return;
      }
      const quoteTrade = target.closest('[data-quote-trade]');
      if (quoteTrade) {
        const quote = state.search.results.find((q) => q.id === quoteTrade.dataset.quoteTrade);
        if (quote) api.openTrade({ quote: { name: quote.name, baseType: quote.baseType, kind: quote.kind } });
        return;
      }
      const market = target.closest('[data-market-id]');
      if (market) {
        const quote = state.featured.find((q) => q.id === market.dataset.marketId);
        if (quote) {
          const label = quote.displayNameRu || quote.name;
          setView('search');
          const input = $('#search-input');
          if (input) input.value = label;
          runSearch(label);
        }
        return;
      }
      const historyTrade = target.closest('[data-history-trade]');
      if (historyTrade) {
        const entry = state.history.find((item) => item.id === historyTrade.dataset.historyTrade);
        if (entry) {
          api.openTrade({
            marketUrl: entry.market?.tradeUrl || null,
            history: {
              name: entry.quote?.name || entry.canonicalName || entry.item?.name || '',
              baseType: entry.quote?.baseType || entry.item?.baseType || '',
              rarity: entry.item?.rarity || 'unknown',
              kind: entry.quote?.kind || null,
              found: Boolean(entry.found),
            },
          });
        }
      }
    });

    $('#btn-check-clipboard')?.addEventListener('click', (event) => manualClipboardCheck(event.currentTarget));
    $('#btn-check-clipboard-quick')?.addEventListener('click', (event) => manualClipboardCheck(event.currentTarget, true));
    $('#btn-clear-history')?.addEventListener('click', openConfirmModal);
    $('#modal-cancel')?.addEventListener('click', closeConfirmModal);
    $('#modal-confirm')?.addEventListener('click', async () => {
      try {
        const result = await api.clearHistory();
        state.history = Array.isArray(result) ? result : [];
        closeConfirmModal();
        renderHistory();
        showToast('История проверок очищена.', 'success');
      } catch {
        showToast('Не удалось очистить историю.', 'error');
      }
    });
    $('#confirm-modal')?.addEventListener('click', (event) => {
      if (event.target === event.currentTarget) closeConfirmModal();
    });
    $('#btn-open-source')?.addEventListener('click', () => api.openSource());
    $('#btn-quit-app')?.addEventListener('click', () => api.quit());
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !$('#confirm-modal')?.hidden) closeConfirmModal();
    });

    // Поиск
    const input = $('#search-input');
    let inputTimer = null;
    input?.addEventListener('input', () => {
      clearTimeout(inputTimer);
      inputTimer = setTimeout(() => runSearch(input.value), 90);
    });
    input?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        clearTimeout(inputTimer);
        runSearch(input.value);
      }
    });
    $('#search-clear')?.addEventListener('click', () => {
      if (input) {
        input.value = '';
        input.focus();
      }
      runSearch('');
    });
    $('#search-quick')?.addEventListener('click', (event) => {
      const chip = event.target instanceof Element ? event.target.closest('[data-query]') : null;
      if (!chip) return;
      const query = chip.dataset.query || '';
      if (input) {
        input.value = query;
        input.focus();
      }
      runSearch(query);
    });
    $('#search-results')?.addEventListener('click', (event) => {
      const row = event.target instanceof Element ? event.target.closest('[data-result-id]') : null;
      if (!row) return;
      state.search.selectedId = row.dataset.resultId;
      $$('.result-row').forEach((button) => button.classList.toggle('is-selected', button.dataset.resultId === state.search.selectedId));
      renderSearchDetail();
    });

    // Настройки
    const settingsView = $('#view-settings');
    settingsView?.addEventListener('change', (event) => {
      const el = event.target;
      if (!(el instanceof HTMLElement) || !el.dataset.setting) return;
      const value = readControlValue(el);
      if (value === null) return;
      const patch = {};
      patch[el.dataset.setting] = value;
      queuePatch(patch, 0);
    });
    const opacity = $('#set-opacity');
    opacity?.addEventListener('input', () => {
      const output = $('#opacity-output');
      if (output) output.textContent = `${opacity.value}%`;
      queuePatch({ opacity: Number(opacity.value) / 100 }, 170);
    });
  }

  function bindServiceEvents() {
    api.onStatus((status) => {
      if (!status) return;
      const previousLeague = state.status?.league;
      state.status = status;
      if (status.league !== state.featuredLeague && !status.refreshing) {
        state.featured = [];
        state.featuredRequested = false;
        state.featuredLeague = status.league || null;
      }
      if (!status.refreshing && status.totalQuotes > 0) {
        if (!state.featuredRequested || state.featured.length === 0) loadFeatured();
      }
      if (previousLeague !== status.league) state.leagueOptionsKey = '';
      renderStatus();
      renderLeagueOptions();
      if (!state.featured.length) renderPreview();
    });
    api.onSettings((payload) => onSettingsChanged(payload));
    api.onHistory((entries) => {
      state.history = Array.isArray(entries) ? entries : [];
      renderHistory();
    });
    api.onGameStatus((game) => {
      state.game = { ...state.game, ...game };
      renderStatus();
    });
    api.onHotkeyStatus((payload) => {
      state.hotkeyRegistered = Boolean(payload.registered);
      state.hotkeyError = payload.error || null;
      if (payload.label) state.hotkeyLabel = payload.label;
      state.quickHotkeyRegistered = Boolean(payload.quickRegistered);
      state.quickHotkeyError = payload.quickError || null;
      updateHero();
      renderStatus();
    });
  }

  async function init() {
    bindEvents();
    bindServiceEvents();
    try {
      const data = await api.getBootstrap();
      state.settings = data.settings;
      state.status = data.status;
      state.options = data.options;
      state.history = Array.isArray(data.history) ? data.history : [];
      state.game = data.game || state.game;
      state.hotkeyRegistered = Boolean(data.hotkeyRegistered);
      state.hotkeyError = data.hotkeyError || null;
      state.quickHotkeyRegistered = Boolean(data.quickHotkeyRegistered);
      state.quickHotkeyError = data.quickHotkeyError || null;
      state.version = data.version || state.version;
      state.isPackaged = Boolean(data.isPackaged);
      const aboutVersion = $('#about-version');
      if (aboutVersion) aboutVersion.textContent = `v${state.version}`;
      populateStaticOptions();
      applySettingsToControls();
      renderStatus();
      renderHistory();
      renderPreview();
      renderMarket();
      renderQuickChips();
      renderSearch();
      updateHero();
      if (state.status && !state.status.refreshing && state.status.totalQuotes > 0) loadFeatured();
    } catch (error) {
      console.error('[price-lens] bootstrap failed', error);
      showToast('Не удалось загрузить состояние Price Lens. Перезапустите приложение.', 'error');
    }
  }

  init();
})();
