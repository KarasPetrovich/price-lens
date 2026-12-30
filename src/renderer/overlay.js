'use strict';

(() => {
  const stage = document.getElementById('stage');
  if (!stage || !window.priceLens) return;

  const RARITY_COLORS = {
    unique: '#e7a15d',
    rare: '#f2dc7c',
    magic: '#9da7ff',
    normal: '#d0d3dc',
    currency: '#e7c78b',
    gem: '#67d8c5',
    relic: '#e3a46a',
    'divination card': '#b6c8e6',
    unknown: '#d2c5ad',
  };

  const BRAND_MARK =
    '<svg class="brand-mark" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="9" stroke="#e7bd79" stroke-width="1.5"/>' +
    '<path d="M12 5.2 17 11.6 15.3 16.4 12 18.9 8.7 16.4 7 11.6Z" fill="url(#plg)"/>' +
    '<path d="M12 5.2 12 11.7 7 11.6Zm0 0 5 6.4-5 .1Z" fill="#fff2cb" fill-opacity=".42"/>' +
    '<path d="M12 5.2 17 11.6 15.3 16.4 12 18.9 8.7 16.4 7 11.6Z" stroke="#ffe6af" stroke-width=".8" stroke-linejoin="round"/>' +
    '<defs><linearGradient id="plg" x1="7" y1="5" x2="17" y2="19" gradientUnits="userSpaceOnUse">' +
    '<stop stop-color="#ffe7b0"/><stop offset=".55" stop-color="#dca858"/><stop offset="1" stop-color="#a66e36"/>' +
    '</linearGradient></defs></svg>';

  const FALLBACK_ART =
    '<svg class="art-fallback" viewBox="0 0 48 48" fill="none" aria-hidden="true">' +
    '<path d="M24 5 41 20 34 36 24 43 14 36 7 20Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>' +
    '<path d="M24 5v19M7 20l17 4 17-4M24 24l10 12M24 24 14 36" stroke="currentColor" stroke-width="1" stroke-opacity=".5"/>' +
    '<circle cx="20.5" cy="15.5" r="1.7" fill="currentColor" fill-opacity=".75"/></svg>';

  const UNPRICED_ART =
    '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="8.6" stroke="currentColor" stroke-width="1.4" stroke-dasharray="3.1 2.8"/>' +
    '<path d="M9 9.3c.2-1.6 1.4-2.6 3.1-2.6 1.8 0 3 1.1 3 2.6 0 2-2.3 2.2-3 3.7v.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>' +
    '<circle cx="12" cy="16.5" r="1.05" fill="currentColor"/></svg>';

  const WARN_ICON =
    '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 1.9 14.5 13.4H1.5L8 1.9Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M8 6v3.7" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><circle cx="8" cy="11.5" r=".75" fill="currentColor"/></svg>';

  const TREND_UP = '<svg viewBox="0 0 8 8" fill="none" aria-hidden="true"><path d="M4 .8 7.4 6.8H.6L4 .8Z" fill="currentColor"/></svg>';
  const TREND_DOWN = '<svg viewBox="0 0 8 8" fill="none" aria-hidden="true"><path d="M4 7.2.6 1.2h6.8L4 7.2Z" fill="currentColor"/></svg>';
  const TREND_FLAT = '<svg viewBox="0 0 8 8" fill="none" aria-hidden="true"><path d="M.8 4h6.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';

  let currentState = null;
  let leaveTimeout = null;

  function esc(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function numberFormat(maximumFractionDigits) {
    return new Intl.NumberFormat('ru-RU', { maximumFractionDigits, minimumFractionDigits: 0 });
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
    return numberFormat(digits).format(n);
  }

  function formatInteger(value) {
    return numberFormat(0).format(Number(value) || 0);
  }

  function formatSignedPercent(value) {
    const n = Number(value);
    const sign = n > 0 ? '+' : n < 0 ? '−' : '';
    return `${sign}${numberFormat(Math.abs(n) >= 1000 ? 0 : 1).format(Math.abs(n))}%`;
  }

  function plural(n, one, few, many) {
    const mod10 = Math.abs(n) % 10;
    const mod100 = Math.abs(n) % 100;
    if (mod10 === 1 && mod100 !== 11) return one;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
    return many;
  }

  function rarityColor(rarity) {
    return RARITY_COLORS[rarity] || RARITY_COLORS.unknown;
  }

  function timeAgo(iso) {
    const time = Date.parse(iso || '');
    if (!Number.isFinite(time)) return '';
    const seconds = Math.max(0, Math.round((Date.now() - time) / 1000));
    if (seconds < 45) return 'обновлено только что';
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return `обновлено ${minutes} ${plural(minutes, 'минуту', 'минуты', 'минут')} назад`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `обновлено ${hours} ${plural(hours, 'час', 'часа', 'часов')} назад`;
    const date = new Date(time);
    const days = Math.floor(hours / 72);
    if (days >= 1) return `обновлено ${days} ${plural(days, 'день', 'дня', 'дней')} назад`;
    return `обновлено ${date.toLocaleDateString('ru-RU', { day: '2-digit', month: 'short' })}`;
  }

  function topbar(state, compact = false) {
    const league = state.source?.league || '';
    return (
      '<header class="topbar">' +
      '<div class="brand">' + BRAND_MARK + '<span class="brand-name">Price Lens</span></div>' +
      (!compact && league ? `<span class="league-tag" title="${esc(league)}">${esc(league)}</span>` : '') +
      '<span class="game-chip game-chip-right"><span class="dot"></span>PoE 2</span>' +
      '</header>'
    );
  }

  function itemBlock(state) {
    const item = state.item || {};
    const quote = state.quote || null;
    const rarity = item.rarity || 'unknown';
    const label = item.rarityLabelRu || 'Предмет';
    const color = rarityColor(rarity);
    const rawIcon = (quote && quote.icon) || (state.market && state.market.icon) || '';
    const icon = /^https:\/\//i.test(rawIcon) ? rawIcon : '';
    const badges = [];
    badges.push(`<span class="badge rarity">${esc(label)}</span>`);
    if (item.itemClass) badges.push(`<span class="badge">${esc(item.itemClass)}</span>`);
    if (Number.isFinite(item.itemLevel)) badges.push(`<span class="badge">Уровень ${esc(item.itemLevel)}</span>`);
    if (item.corrupted) badges.push('<span class="badge danger">Осквернён</span>');
    if (item.unidentified) badges.push('<span class="badge">Не опознан</span>');
    const showBase =
      item.baseType &&
      String(item.baseType).trim().toLowerCase() !== String(item.name || '').trim().toLowerCase();
    return (
      `<div class="item" data-rarity="${esc(rarity)}">` +
      '<div class="item-art">' +
      (icon ? `<img src="${esc(icon)}" alt="" draggable="false" referrerpolicy="no-referrer" />` : '') +
      FALLBACK_ART +
      '</div>' +
      '<div class="item-head">' +
      `<h1 class="item-name">${esc(item.name || 'Предмет')}</h1>` +
      (showBase ? `<div class="item-base">${esc(item.baseType)}</div>` : '') +
      `<div class="badges">${badges.join('')}</div>` +
      '</div>' +
      '</div>' +
      `<span data-rarity-color="${esc(color)}" hidden></span>`
    );
  }

  function sourceInfoHtml(source) {
    const mode = source.mode || 'live';
    const freshClass = mode === 'live' ? '' : 'cache';
    const updated = timeAgo(source.updatedAt);
    const modeLabel = mode === 'degraded' ? ' · часть данных из кеша' : mode === 'cache' ? ' · кеш' : '';
    return `<span class="live-dot ${freshClass}"></span><b>${esc(source.name || 'poe.ninja')}</b>${updated ? ` · ${esc(updated)}` : ''}${esc(modeLabel)}`;
  }

  function footer(state, hintText = 'ещё раз') {
    const hotkey = state.settings?.hotkeyLabel || 'Ctrl + D';
    return (
      '<footer class="footer">' +
      `<span class="source-info">${sourceInfoHtml(state.source || {})}</span>` +
      `<span class="footer-hint"><kbd>${esc(hotkey)}</kbd> ${esc(hintText)}</span>` +
      '</footer>'
    );
  }

  function stashNote(state) {
    const info = state.stash;
    if (!info || !info.collecting) return '';
    if (info.added) {
      const qty = Number(info.qty) || 1;
      const itemTotal = Number(info.itemTotalDivine);
      const total = Number(info.totalDivine);
      return (
        '<div class="stash-note is-added">' +
        '<span class="stash-note-tag">ТАЙНИК</span>' +
        `<span class="stash-note-main"><b>+${esc(formatNumber(itemTotal))} Divine</b>` +
        (qty > 1 ? ` · ${esc(formatInteger(qty))} шт.` : '') +
        ` · в «${esc(info.tabName || 'Основная')}»</span>` +
        `<span class="stash-note-total">итого <b>${esc(formatNumber(total))} Divine</b></span>` +
        '</div>'
      );
    }
    const reason =
      info.reason === 'reserve'
        ? 'Оценка из истории не добавлена в смету — нужна свежая проверка Trade2.'
        : info.reason === 'tab-full'
          ? 'В активной вкладке достигнут лимит строк — предмет не добавлен. Создайте новую вкладку.'
          : 'Нет цены — предмет не добавлен в смету.';
    return (
      '<div class="stash-note is-warn">' +
      '<span class="stash-note-tag">ТАЙНИК</span>' +
      `<span class="stash-note-main">${esc(reason)}</span>` +
      '</div>'
    );
  }

  function chooseMainCurrency(quote) {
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

  function currencyLabel(currency) {
    return currency === 'divine' ? 'Divine' : currency === 'exalted' ? 'Exalted' : 'Chaos';
  }

  function equivalents(quote, mainCurrency) {
    const order = ['divine', 'exalted', 'chaos'].filter((currency) => currency !== mainCurrency);
    return order
      .map((currency) => {
        const value = currencyValue(quote, currency);
        if (!Number.isFinite(value)) return '';
        return (
          '<span class="equiv-chip">' +
          `<i class="equiv-dot ${currency}"></i>` +
          `<span class="amount-mini">${esc(formatNumber(value, 'mini'))}</span>` +
          `<span class="currency-mini">${esc(currencyLabel(currency))}</span>` +
          '</span>'
        );
      })
      .join('');
  }

  function trendHtml(trend) {
    if (trend == null || !Number.isFinite(Number(trend))) return '';
    const value = Number(trend);
    const cls = value > 0.05 ? 'up' : value < -0.05 ? 'down' : 'flat';
    const icon = cls === 'up' ? TREND_UP : cls === 'down' ? TREND_DOWN : TREND_FLAT;
    return `<span class="trend ${cls}" title="Изменение цены за семь дней">${icon}${esc(formatSignedPercent(value))}<span class="period">7д</span></span>`;
  }

  function liquidity(quote) {
    if (quote.kind === 'unique') {
      const count = Number.isFinite(quote.listingCount) ? Math.max(0, quote.listingCount) : 0;
      let level = 0;
      let label = 'Нет активных предложений';
      if (count >= 100) {
        level = 3;
        label = 'Высокая ликвидность';
      } else if (count >= 20) {
        level = 2;
        label = 'Средняя ликвидность';
      } else if (count > 0) {
        level = 1;
        label = 'Низкая ликвидность';
      }
      const detail = count > 0 ? ` · ${formatInteger(count)} ${plural(count, 'предложение', 'предложения', 'предложений')}` : '';
      return { level, html: `<b>${esc(label)}</b><span class="liq-detail">${esc(detail)}</span>` };
    }
    const volume = Number(quote.volume);
    if (!Number.isFinite(volume)) return null;
    const level = volume >= 1000 ? 3 : volume >= 10 ? 2 : volume > 0 ? 1 : 0;
    return {
      level,
      html: `<b>Оборот: ${esc(formatNumber(volume, 'volume'))} Divine</b>`,
    };
  }

  function marketCurrencyValue(market, currency, edge = '') {
    const prefix = edge === 'low' ? 'low' : edge === 'high' ? 'high' : '';
    const key = prefix ? `${prefix}${currency.charAt(0).toUpperCase()}${currency.slice(1)}Value` : `${currency}Value`;
    const value = Number(market[key]);
    return Number.isFinite(value) ? value : null;
  }

  function marketModeLabel(mode, quick = false) {
    if (quick) return 'Быстрая · по базе';
    if (mode === 'exact') return 'Точно по статам';
    if (mode === 'similar') return 'Похожие по статам';
    return 'По базе';
  }

  function reserveModeLabel(market) {
    return market.reserveKind === 'base' ? 'Резерв · история базы' : 'Резерв · история предмета';
  }

  function marketStatsSummary(market) {
    if (market.quick) return 'Быстрая проверка: статы не участвовали';
    if (!market.statCount) return 'Статы не распознаны';
    if (market.mode === 'exact') return `Учтено ${market.statCount} из ${market.statCount} статов`;
    if (market.mode === 'similar') return `Учтено не менее ${market.minMatched} из ${market.statCount} статов`;
    return `Статы не участвовали в фильтре · распознано ${market.statCount}`;
  }

  function marketFilterNotes(market) {
    const labels = { pdps: 'pDPS', edps: 'eDPS', dps: 'DPS', ar: 'броня', ev: 'уклонение', es: 'ЭЩ', ward: 'барьер', spirit: 'дух' };
    const freshness = { '1hour': '1 час', '3hours': '3 часа', '12hours': '12 часов', '1day': '1 день', '3days': '3 дня', '1week': 'неделя' };
    const notes = [];
    const filters = market.appliedFilters;
    if (filters) {
      for (const [key, value] of Object.entries(filters.equipment || {})) {
        if (value && Number.isFinite(Number(value.min))) notes.push(`${labels[key] || key} ≥ ${formatNumber(value.min, 'mini')}`);
      }
      if (filters.type?.ilvl?.min) notes.push(`ilvl ≥ ${formatInteger(filters.type.ilvl.min)}`);
      if (filters.type?.quality?.min) notes.push(`качество ≥ ${formatInteger(filters.type.quality.min)}%`);
      if (filters.freshness) notes.push(`свежесть: ${freshness[filters.freshness] || filters.freshness}`);
    }
    if (Number(market.outliersRemoved) > 0) notes.push(`выбросы: −${formatInteger(market.outliersRemoved)}`);
    if (market.quick) notes.push('быстрая проверка: 1 запрос');
    if (market.cached) notes.push(`из кэша${market.cacheAgeMs ? ` ${Math.max(1, Math.round(Number(market.cacheAgeMs) / 1000))} с` : ''}`);
    return notes;
  }

  function marketStatsHtml(market) {
    const stats = Array.isArray(market.stats) ? market.stats : [];
    const shown = stats.slice(0, 5);
    const more = Math.max(0, stats.length - shown.length);
    let html = '<div class="market-evidence">';
    html +=
      '<div class="market-evidence-head"><span class="stats-glyph" aria-hidden="true">≡</span>' +
      `<b>${esc(marketStatsSummary(market))}</b></div>`;
    const filterNotes = marketFilterNotes(market);
    if (filterNotes.length) html += `<div class="market-filters">${esc(filterNotes.join(' · '))}</div>`;
    if (shown.length) {
      html += '<div class="mod-chips">';
      html += shown.map((stat) => `<span class="mod-chip" title="${esc(stat.raw)}">${esc(stat.raw)}</span>`).join('');
      if (more > 0) html += `<span class="mod-chip more">+ ещё ${more}</span>`;
      html += '</div>';
    }
    if (market.ignoredMods && market.ignoredMods.length) {
      const ignored = market.ignoredMods.slice(0, 4).join('; ');
      html += `<div class="market-ignored" title="${esc(ignored)}">Не распознано строк: ${market.ignoredMods.length}</div>`;
    }
    html += '</div>';
    return html;
  }

  function marketNotice(market) {
    const parts = [];
    if (market.notice) parts.push(market.notice);
    if (market.warning) parts.push(market.warning);
    if (market.mode === 'exact' && market.ignoredMods && market.ignoredMods.length) {
      parts.push(`Не распознано модов: ${market.ignoredMods.length}. Они не участвовали в поиске.`);
    }
    return parts.join(' ');
  }

  function marketLiquidity(market) {
    const count = Math.max(0, Number(market.sampleCount) || 0);
    const total = Math.max(count, Number(market.totalListings) || count);
    let level = 0;
    let label = 'Нет предложений';
    if (count >= 10) {
      level = 3;
      label = 'Широкая выборка';
    } else if (count >= 4) {
      level = 2;
      label = 'Средняя выборка';
    } else if (count > 0) {
      level = 1;
      label = 'Мало предложений';
    }
    return {
      level,
      html: `<b>${esc(label)}</b><span class="liq-detail"> · изучено ${esc(formatInteger(count))} из ${esc(formatInteger(total))}</span>`,
    };
  }

  function marketTrackingHtml(market) {
    const delta = Number(market.tracking?.deltaPercent);
    if (market.tracking?.deltaPercent == null || !Number.isFinite(delta)) return '';
    const cls = delta > 0.05 ? 'up' : delta < -0.05 ? 'down' : 'flat';
    const title = market.tracking.previousDivineValue
      ? `Предыдущая оценка: ${formatNumber(market.tracking.previousDivineValue, 'mini')} Divine`
      : 'Изменение к прошлой проверке этого предмета';
    return `<span class="tracking-note ${cls}" title="${esc(title)}">К прошлой проверке ${esc(formatSignedPercent(delta))}</span>`;
  }

  function resultCard(state) {
    const quote = state.quote;
    const market = state.market && state.market.found ? state.market : null;
    const reserve = Boolean(market && market.reserve);
    const settings = state.settings || {};
    const rarity = state.item?.rarity || 'unknown';
    const color = rarityColor(rarity);
    let html = `<article class="card${market ? ' market-card' : ''}">`;
    html += topbar(state);
    html += itemBlock(state);
    html += '<div class="ornament"></div>';
    html += '<section class="price-block">';
    if (market) {
      const mainCurrency = chooseMainCurrency(market);
      const mainValue = marketCurrencyValue(market, mainCurrency);
      const formatted = formatNumber(mainValue, 'main');
      const sizeClass = formatted.length > 14 ? ' small' : formatted.length > 9 ? ' medium' : '';
      html +=
        `<div class="price-topline"><span class="eyebrow">${reserve ? 'Резервная оценка' : 'Рыночная оценка'}</span>` +
        `<span class="market-mode-pill" data-mode="${esc(reserve ? 'reserve' : market.mode || 'base')}">${esc(reserve ? reserveModeLabel(market) : marketModeLabel(market.mode, market.quick))}</span></div>`;
      html +=
        '<div class="hero-price">' +
        `<span class="amount${sizeClass}">${esc(formatted)}</span>` +
        `<span class="unit"><i class="unit-orb ${mainCurrency}"></i>${esc(currencyLabel(mainCurrency))}</span>` +
        '</div>';
      if (settings.showSecondary !== false) {
        const eq = equivalents(market, mainCurrency);
        if (eq) html += `<div class="equivalents"><span class="equiv-label">ТАКЖЕ</span>${eq}</div>`;
      }
      const low = marketCurrencyValue(market, mainCurrency, 'low');
      const high = marketCurrencyValue(market, mainCurrency, 'high');
      if (low != null && high != null) {
        html +=
          '<div class="market-range">' +
          '<span class="range-label">ДИАПАЗОН</span>' +
          `<span class="range-value">${esc(formatNumber(low, 'mini'))} – ${esc(formatNumber(high, 'mini'))} ${esc(currencyLabel(mainCurrency))}</span>` +
          marketTrackingHtml(market) +
          '</div>';
      }
      if (reserve) {
        const age = timeAgo(market.reserveAsOf);
        const samples = Math.max(0, Number(market.reserveSamples) || 0);
        const sampleText =
          market.reserveKind === 'base'
            ? `История базы · ${formatInteger(samples)} ${plural(samples, 'проверка', 'проверки', 'проверок')}`
            : 'История предмета';
        html +=
          '<div class="data-row reserve-data">' +
          `<span class="reserve-age">${esc([sampleText, age].filter(Boolean).join(' · '))}</span>` +
          '<span class="category-tag">История Price Lens</span>' +
          '</div>';
      } else {
        const info = settings.showLiquidity !== false ? marketLiquidity(market) : null;
        html += '<div class="data-row">';
        if (info) {
          html +=
            '<span class="liquidity">' +
            `<span class="liq-bars" data-level="${info.level}" aria-hidden="true"><i></i><i></i><i></i></span>` +
            `<span class="liq-text">${info.html}</span>` +
            '</span>';
        }
        html += '<span class="category-tag">Официальная торговля</span>';
        html += '</div>';
        html += marketStatsHtml(market);
      }
    } else if (state.unidentified && Array.isArray(state.unidentified.candidates) && state.unidentified.candidates.length) {
      // Неопознанный уникальный предмет: имя скрыто, известна только база.
      // Показываем возможные уникальные предметы на этой базе и диапазон цен.
      const info = state.unidentified;
      const candidates = info.candidates.slice(0, 8);
      const values = candidates.flatMap((candidate) => [candidate.minDivineValue, candidate.maxDivineValue]).filter(Number.isFinite);
      const min = Number.isFinite(info.range?.min) ? info.range.min : Math.min(...values);
      const max = Number.isFinite(info.range?.max) ? info.range.max : Math.max(...values);
      html +=
        '<div class="unid">' +
        '<span class="unid-icon">?</span>' +
        '<div class="unid-copy">' +
        '<div class="price-topline"><span class="eyebrow">Неопознанный уникальный предмет</span></div>' +
        `<h2 class="unid-title">Возможные варианты на базе «${esc(info.baseType || item.baseType || item.name || '')}»</h2>` +
        '<ul class="unid-list">' +
        candidates
          .map((candidate) => {
            const name = candidate.displayNameRu || candidate.name;
            const low = Number(candidate.minDivineValue);
            const high = Number(candidate.maxDivineValue);
            const price = Number.isFinite(low) && Number.isFinite(high) && high > low
              ? `${formatNumber(low, 'mini')} – ${formatNumber(high, 'mini')} Divine`
              : `${formatNumber(low, 'mini')} Divine`;
            return `<li><span class="unid-name"><b>${esc(name)}</b>${candidate.name && name !== candidate.name ? `<small>${esc(candidate.name)}</small>` : ''}</span><span class="unid-price">${esc(price)}</span></li>`;
          })
          .join('') +
        '</ul>' +
        (Number.isFinite(min) && Number.isFinite(max) && max > min
          ? `<div class="unid-range"><span>ДИАПАЗОН</span><b>${esc(formatNumber(min, 'mini'))} – ${esc(formatNumber(max, 'mini'))} Divine</b></div>`
          : '') +
        '<p class="unid-note">Имя скрыто до опознания. Цены — по котировкам poe.ninja для опознанных версий.</p>' +
        '</div></div>';
    } else if (state.found && quote) {
      const mainCurrency = chooseMainCurrency(quote);
      const mainValue = currencyValue(quote, mainCurrency);
      const formatted = formatNumber(mainValue, 'main');
      const sizeClass = formatted.length > 14 ? ' small' : formatted.length > 9 ? ' medium' : '';
      html += '<div class="price-topline"><span class="eyebrow">Рыночная цена</span>';
      if (settings.showTrend !== false) html += trendHtml(quote.trend);
      html += '</div>';
      html +=
        '<div class="hero-price">' +
        `<span class="amount${sizeClass}">${esc(formatted)}</span>` +
        `<span class="unit"><i class="unit-orb ${mainCurrency}"></i>${esc(currencyLabel(mainCurrency))}</span>` +
        '</div>';
      if (settings.showSecondary !== false) {
        const eq = equivalents(quote, mainCurrency);
        if (eq) html += `<div class="equivalents"><span class="equiv-label">ТАКЖЕ</span>${eq}</div>`;
      }
      const info = settings.showLiquidity !== false ? liquidity(quote) : null;
      html += '<div class="data-row">';
      if (info) {
        html +=
          '<span class="liquidity">' +
          `<span class="liq-bars" data-level="${info.level}" aria-hidden="true"><i></i><i></i><i></i></span>` +
          `<span class="liq-text">${info.html}</span>` +
          '</span>';
      }
      html += `<span class="category-tag">${esc(quote.categoryLabel || 'Предмет')}</span>`;
      html += '</div>';
    } else {
      const copy = unpricedCopy(state);
      html +=
        '<div class="unpriced">' +
        `<span class="unpriced-icon">${UNPRICED_ART}</span>` +
        '<div class="unpriced-copy">' +
        `<h2 class="unpriced-title">${esc(copy.title)}</h2>` +
        `<p class="unpriced-text">${esc(copy.text)}</p>` +
        (copy.hint ? `<p class="unpriced-text">${esc(copy.hint)}</p>` : '') +
        '</div></div>';
    }
    html += '</section>';
    if (state.found && state.variantUncertain) {
      html +=
        `<div class="notice">${WARN_ICON}<span>У этого уникального предмета есть варианты базы. Показана цена наиболее ликвидного из них — она может отличаться от вашего варианта.</span></div>`;
    }
    if (market) {
      const notice = marketNotice(market);
      if (notice) html += `<div class="notice">${WARN_ICON}<span>${esc(notice)}</span></div>`;
    }
    html += stashNote(state);
    html += footer(state);
    html += '</article>';
    return { html, color };
  }

  function unpricedCopy(state) {
    const item = state.item || {};
    const rarity = item.rarity || 'unknown';
    switch (state.reason) {
      case 'unsupported_rarity': {
        if (rarity === 'rare') {
          return {
            title: 'Цена зависит от модов',
            text: 'Стоимость редкого предмета определяется сочетанием свойств, поэтому готовой рыночной цены для него нет. Одинаковые базы могут стоить совершенно по-разному.',
            hint: 'Сравнить похожие предложения можно в торговле: панель Price Lens → История → кнопка «Торговля».',
          };
        }
        if (rarity === 'magic') {
          return {
            title: 'Нет рыночной оценки',
            text: 'Волшебные предметы почти не имеют отдельной рыночной цены: она зависит от базы и свойств. В агрегированных прайс-листах такие позиции не учитываются.',
            hint: 'Если предмет выглядит ценным, проверьте его базу и свойства в торговле вручную.',
          };
        }
        return {
          title: 'Нет рыночной оценки',
          text: 'Обычные предметы без уникальных свойств обычно не торгуются как самостоятельная позиция. Исключение — редкие базы, но и для них цена зависит от предложений.',
          hint: 'Откройте торговый поиск в панели Price Lens → История, если хотите проверить базу.',
        };
      }
      case 'unique_not_found':
        return {
          title: 'Уникальный предмет не найден',
          text: 'В текущих прайс-листах выбранной лиги нет цены для этого уникального предмета. Возможно, он не участвует в торговле, относится к другой лиге или данные ещё не обновились.',
          hint: 'Проверьте выбранную лигу в панели Price Lens и попробуйте обновить цены.',
        };
      case 'untranslated':
        return {
          title: 'Нужны английские названия',
          text: 'Название предмета на русском не удалось сопоставить с прайс-листом: возможно, это новый предмет, которого ещё нет в таблице соответствий.',
          hint: 'Включите в настройках игры показ названий предметов на английском и повторите проверку.',
        };
      case 'market_no_listings':
        return {
          title: 'Похожих предложений нет',
          text: 'В официальной торговле выбранной лиги сейчас нет активных предложений, подходящих под базу и свойства этого предмета.',
          hint: 'Проверьте выбранную лигу или повторите проверку позже — объявления могли истечь.',
        };
      case 'market_no_price': {
        const message = state.market?.message || '';
        return {
          title: 'Цена предложений не распознана',
          text: 'Предложения найдены, но их валюта не сопоставилась с текущими курсами. Обновите цены в панели Price Lens и повторите проверку.',
          hint: message,
        };
      }
      case 'market_rate_limited': {
        const seconds = Math.max(1, Math.ceil((Number(state.market?.retryAfterMs) || 0) / 1000));
        const quickKey = state.settings?.quickHotkeyLabel || '';
        return {
          title: 'Торговля просит подождать',
          text: 'Официальный Trade2 ограничил частоту запросов с вашего IP. Это защита API от слишком частых проверок, а не ошибка предмета; пока ограничение действует, его нельзя обойти.',
          hint:
            `Повторите проверку через ${seconds} ${plural(seconds, 'секунду', 'секунды', 'секунд')}.` +
            (quickKey ? ` На будущее: быстрая проверка (${quickKey}) тратит один запрос вместо нескольких.` : ''),
        };
      }
      case 'market_offline':
        return {
          title: 'Нет связи с торговлей',
          text: 'Не удалось получить активные предложения с официального сайта Path of Exile 2. Проверьте подключение к интернету.',
          hint: 'Оценка по статам требует сети: она запрашивает актуальные объявления, а не сохранённый прайс-лист.',
        };
      case 'market_bad_base':
        return {
          title: 'База предмета не распознана',
          text: 'Официальная торговля не приняла базовый тип предмета. Для русских названий проверьте выбранную лигу и повторите попытку.',
          hint: 'Если у предмета нестандартное название, включите английские названия в настройках игры.',
        };
      case 'market_error': {
        const detail = state.market?.message ? ` ${String(state.market.message).slice(0, 180)}` : '';
        return {
          title: 'Не удалось оценить по рынку',
          text: `Официальная торговля не вернула пригодных предложений.${detail}`,
          hint: 'Попробуйте повторить проверку. Если ошибка сохраняется, откройте предмет в торговле вручную через историю.',
        };
      }
      default:
        return {
          title: 'Цена не найдена',
          text: 'Предмет не найден среди позиций, по которым poe.ninja публикует рыночные цены. Вероятно, у него нет единой рыночной стоимости или он не участвует в торговле.',
          hint: 'Можно проверить предмет в торговле через панель Price Lens → История.',
        };
    }
  }

  function errorCard(state) {
    const hk = state.settings?.hotkeyLabel || state.hotkeyLabel || 'Ctrl + D';
    const messages = {
      NO_ITEM: {
        title: 'Это не предмет из игры',
        text: 'В буфере обмена нет описания предмета Path of Exile 2. Скопируйте предмет в игре или наведите на него курсор.',
        hint: `Наведите курсор на предмет и нажмите <kbd>${esc(hk)}</kbd>`,
      },
      EMPTY: {
        title: 'Буфер обмена пуст',
        text: 'Сначала скопируйте предмет в игре, затем повторите проверку.',
        hint: `Наведите курсор на предмет и нажмите <kbd>${esc(hk)}</kbd>`,
      },
      COPY_TIMEOUT: {
        title: 'Игра не скопировала предмет',
        text: 'Не удалось получить описание предмета. Убедитесь, что окно игры активно и курсор наведён на предмет в инвентаре, сундуке или на земле.',
        hint: `Наведите курсор на предмет и повторите <kbd>${esc(hk)}</kbd>`,
      },
      OFFLINE: {
        title: 'Цены ещё не загружены',
        text: 'Сохранённых котировок пока нет, а связаться с poe.ninja не удалось. Проверьте подключение к интернету и попробуйте обновить цены в панели Price Lens.',
        hint: '',
      },
      INTERNAL: {
        title: 'Проверка не удалась',
        text: 'Во время обработки предмета произошла ошибка. Попробуйте ещё раз; если она повторяется, перезапустите Price Lens.',
        hint: '',
      },
    };
    const message = messages[state.code] || messages.INTERNAL;
    let html = '<article class="card compact">';
    html += topbar(state, true);
    html +=
      '<div class="error-body">' +
      '<div class="error-icon">!</div>' +
      '<div>' +
      `<h2 class="error-title">${esc(message.title)}</h2>` +
      `<p class="error-text">${esc(message.text)}</p>` +
      (message.hint ? `<div class="error-hint">${message.hint}</div>` : '') +
      '</div></div>';
    html += footer(state, 'повторить');
    html += '</article>';
    return { html, color: '#e5bc78' };
  }

  function loadingCard(state) {
    const title = state.title || 'Считываем предмет';
    const subtitle = state.subtitle || 'Текст предмета из буфера обмена';
    let html = '<article class="card loading">';
    html += topbar(state, true);
    html +=
      '<div class="loading-body">' +
      '<div class="lens-spinner" aria-hidden="true"></div>' +
      `<div><div class="loading-title">${esc(title)}</div>` +
      `<div class="loading-sub">${esc(subtitle)}</div></div>` +
      '</div>';
    html += '</article>';
    return { html, color: '#e5bc78' };
  }

  function place(anchor, card, state) {
    const scale = Number(state.settings?.overlayScale) || 1;
    card.style.setProperty('--scale', String(scale));
    const rect = card.getBoundingClientRect();
    const width = rect.width;
    const height = rect.height;
    const viewport = state.viewport || { width: window.innerWidth, height: window.innerHeight };
    const cursor = state.cursor || { x: 80, y: 80 };
    const margin = 12;
    const position = state.settings?.position || 'cursor';
    let x;
    let y;
    if (position === 'right') {
      x = viewport.width - width - 30;
      y = Math.round(viewport.height * 0.5 - height * 0.52);
    } else if (position === 'left') {
      x = 30;
      y = Math.round(viewport.height * 0.5 - height * 0.52);
    } else {
      const offsetX = 26;
      const offsetY = 22;
      x = cursor.x + offsetX;
      y = cursor.y + offsetY;
      if (x + width > viewport.width - margin) x = cursor.x - width - offsetX;
      if (y + height > viewport.height - margin) y = cursor.y - height - offsetY;
    }
    x = Math.max(margin, Math.min(x, viewport.width - width - margin));
    y = Math.max(margin, Math.min(y, viewport.height - height - margin));
    anchor.style.left = `${Math.round(x)}px`;
    anchor.style.top = `${Math.round(y)}px`;
  }

  function render(state) {
    currentState = state;
    if (leaveTimeout) {
      clearTimeout(leaveTimeout);
      leaveTimeout = null;
    }
    if (!state || state.kind === 'idle') {
      const old = stage.querySelector('.card');
      if (old) {
        old.classList.add('is-leaving');
        leaveTimeout = setTimeout(() => stage.replaceChildren(), 130);
      } else {
        stage.replaceChildren();
      }
      return;
    }
    if (!state.viewport) {
      state.viewport = { width: window.innerWidth, height: window.innerHeight };
    }
    let built;
    if (state.kind === 'loading') built = loadingCard(state);
    else if (state.kind === 'error') built = errorCard(state);
    else built = resultCard(state);

    const anchor = document.createElement('div');
    anchor.className = 'overlay-anchor';
    anchor.innerHTML = built.html;
    const card = anchor.querySelector('.card');
    card.style.visibility = 'hidden';
    card.style.setProperty('--rarity', built.color);
    // Убираем служебный элемент с цветом редкости из DOM.
    const helper = card.querySelector('[data-rarity-color]');
    if (helper) helper.remove();
    stage.replaceChildren(anchor);
    place(anchor, card, state);

    const image = card.querySelector('.item-art img');
    if (image) {
      image.addEventListener('error', () => image.classList.add('is-broken'));
      if (image.complete && image.naturalWidth === 0) image.classList.add('is-broken');
    }
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!card.isConnected) return;
        card.style.visibility = 'visible';
        card.classList.add('is-visible');
      });
    });
  }

  window.priceLens.onOverlayState(render);

  // Раз в полминуты обновляем только подпись «обновлено … назад»,
  // не перерисовывая и не анимируя карточку заново.
  setInterval(() => {
    if (!currentState || currentState.kind === 'idle' || currentState.kind === 'loading') return;
    const info = stage.querySelector('.source-info');
    if (info) info.innerHTML = sourceInfoHtml(currentState.source || {});
  }, 30000);
})();
