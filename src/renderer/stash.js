'use strict';

(() => {
  const api = window.priceLens;
  const root = document.getElementById('stash-app');
  if (!api || !root) return;

  // Модуль ../core/currency.js загружается перед stash.js и доступен как
  // window.PriceLensCurrency. Небольшой запасной вариант — на случай, если
  // скрипт не успел загрузиться: смета всё равно покажется в Divine.
  const currencyTools = window.PriceLensCurrency || {
    CURRENCIES: [
      { id: 'divine', label: 'Divine' },
      { id: 'exalted', label: 'Exalted' },
      { id: 'chaos', label: 'Chaos' },
    ],
    LABELS: { divine: 'Divine', exalted: 'Exalted', chaos: 'Chaos' },
    rateFor(currency, rates) {
      if (currency === 'divine') return 1;
      const rate = Number(rates?.[currency]);
      return Number.isFinite(rate) && rate > 0 ? rate : null;
    },
    fromDivine(value, currency, rates) {
      const n = Number(value);
      if (!Number.isFinite(n)) return null;
      const rate = this.rateFor(currency, rates);
      return rate == null ? null : n * rate;
    },
    normalize(currency) {
      return ['divine', 'exalted', 'chaos'].includes(currency) ? currency : 'divine';
    },
  };

  const RARITY_LABELS = {
    normal: 'Обычный',
    magic: 'Волшебный',
    rare: 'Редкий',
    unique: 'Уникальный',
    currency: 'Валюта',
    gem: 'Камень',
    relic: 'Реликвия',
    'divination card': 'Гадальная карта',
    unknown: 'Предмет',
  };
  const SOURCE_LABELS = { 'poe.ninja': 'poe.ninja', trade2: 'Trade2' };
  const CONFIDENCE_LABELS = {
    exchange: 'обмен',
    unique: 'уникальный',
    exact: 'точные',
    similar: 'похожие',
    base: 'по базе',
  };
  const FALLBACK_ART =
    '<svg viewBox="0 0 32 32" fill="none" aria-hidden="true">' +
    '<path d="M16 3.8 26.6 13 22.4 23.4 16 28.2 9.6 23.4 5.4 13Z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>' +
    '<path d="M16 3.8v12.4M5.4 13l10.6 3.2L26.6 13M16 16.2l6.4 7.2M16 16.2l-6.4 7.2" stroke="currentColor" stroke-width=".8" stroke-opacity=".5"/>' +
    '</svg>';
  const CHEST_ART =
    '<svg viewBox="0 0 64 64" fill="none" aria-hidden="true">' +
    '<path d="M10 24.5 32 11l22 13.5V52H10V24.5Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>' +
    '<path d="M10 28h44M32 11v17" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>' +
    '<rect x="25.5" y="31" width="13" height="10" rx="2.4" stroke="currentColor" stroke-width="1.5"/>' +
    '<circle cx="32" cy="36" r="1.6" fill="currentColor"/>' +
    '<path d="M10 45h44" stroke="currentColor" stroke-width="1.3" stroke-dasharray="3 4" stroke-opacity=".55"/>' +
    '</svg>';

  let payload = null;
  let loaded = false;
  let loading = false;
  let notice = { text: '', kind: 'info' };
  let noticeTimer = null;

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
    let digits;
    if (mode === 'total') {
      if (n >= 1000) digits = n % 1 === 0 ? 0 : 1;
      else if (n >= 100) digits = 1;
      else if (n >= 1) digits = 2;
      else if (n >= 0.1) digits = 3;
      else digits = 5;
    } else if (mode === 'equiv') {
      if (n >= 10000) digits = 0;
      else if (n >= 1000) digits = 1;
      else if (n >= 100) digits = 0;
      else if (n >= 1) digits = 1;
      else digits = 3;
    } else {
      if (n >= 1000) digits = 0;
      else if (n >= 100) digits = 1;
      else if (n >= 1) digits = 2;
      else if (n >= 0.1) digits = 3;
      else if (n >= 0.01) digits = 4;
      else digits = 6;
    }
    return numberFormat(digits).format(n);
  }

  function formatInt(value) {
    return numberFormat(0).format(Number(value) || 0);
  }

  function plural(n, one, few, many) {
    const mod10 = Math.abs(n) % 10;
    const mod100 = Math.abs(n) % 100;
    if (mod10 === 1 && mod100 !== 11) return one;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
    return many;
  }

  function formatDate(iso) {
    const time = Date.parse(iso || '');
    if (!Number.isFinite(time)) return '';
    return new Date(time).toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  }

  /**
   * Контекст выбранной валюты сметы. Если курс валюты ещё не загружен,
   * показываем Divine; выбор пользователя при этом не сбрасывается.
   */
  function currencyContext(requested, rates) {
    const wanted = currencyTools.normalize(requested);
    const active = wanted !== 'divine' && currencyTools.rateFor(wanted, rates) == null ? 'divine' : wanted;
    const rate = currencyTools.rateFor(active, rates) || 1;
    return {
      active,
      label: currencyTools.LABELS[active] || 'Divine',
      rate,
      convert(value) {
        const n = Number(value);
        return Number.isFinite(n) ? n * rate : null;
      },
      options: currencyTools.CURRENCIES.map((currency) => ({
        ...currency,
        disabled: currency.id !== 'divine' && currencyTools.rateFor(currency.id, rates) == null,
      })),
    };
  }

  function isActiveView() {
    const view = document.getElementById('view-stash');
    return Boolean(view && view.classList.contains('is-active'));
  }

  function updateChrome() {
    const chip = document.getElementById('stash-live-chip');
    const collecting = Boolean(payload?.ledger?.collecting);
    if (chip) {
      chip.classList.toggle('is-live', collecting);
      chip.classList.toggle('is-ready', !collecting);
      const label = chip.querySelector('span');
      if (label) label.textContent = collecting ? 'Режим сбора включён' : 'Режим сбора выключен';
    }
    const badge = document.getElementById('stash-count');
    const count = Number(payload?.summary?.count) || 0;
    if (badge) {
      badge.hidden = count <= 0;
      badge.textContent = count > 0 ? formatInt(count) : '0';
    }
  }

  function setNotice(text, kind = 'info') {
    notice = { text: text || '', kind };
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = null;
    const el = root.querySelector('.stash-notice');
    if (el) {
      el.hidden = !notice.text;
      el.className = `stash-notice is-${notice.kind}`;
      el.textContent = notice.text;
    }
    if (notice.text) {
      noticeTimer = setTimeout(() => {
        if (notice.text !== text) return;
        notice = { text: '', kind: 'info' };
        const node = root.querySelector('.stash-notice');
        if (node) node.hidden = true;
      }, 8000);
    }
  }

  function actionError(reason) {
    switch (reason) {
      case 'too-many-tabs':
        return 'Достигнут лимит вкладок (20). Удалите ненужную вкладку.';
      case 'empty-name':
        return 'Имя вкладки не может быть пустым.';
      case 'tab-full':
        return 'В активной вкладке достигнут лимит строк (2000). Создайте новую вкладку.';
      case 'tab-not-found':
        return 'Вкладка уже удалена.';
      case 'row-not-found':
        return 'Строка уже удалена.';
      case 'nothing-to-undo':
        return 'Отменять нечего.';
      default:
        return 'Не удалось выполнить действие.';
    }
  }

  // ─────────────────────────── отрисовка ───────────────────────────

  function tabChip(tab, summaryTab, activeId, currency) {
    const active = tab.id === activeId;
    const total = currency.convert(summaryTab?.totalDivine ?? 0) ?? 0;
    return (
      `<button type="button" class="stash-tab${active ? ' is-active' : ''}" role="tab" aria-selected="${active}" data-stash-action="set-active-tab" data-tab="${esc(tab.id)}">` +
      `<span class="stash-tab-name">${esc(tab.name)}</span>` +
      `<span class="stash-tab-total">${esc(formatNumber(total, 'total'))} <i>${esc(currency.label)}</i></span>` +
      '</button>'
    );
  }

  function rowMarkup(row, tabId, currency) {
    const sum = row.qty * row.unitDivine;
    const unit = currency.convert(row.unitDivine) ?? 0;
    const sumValue = currency.convert(sum) ?? 0;
    const low = currency.convert(row.lowUnitDivine ?? row.unitDivine) ?? unit;
    const high = currency.convert(row.highUnitDivine ?? row.unitDivine) ?? unit;
    const range = high - low > 1e-9 ? `Диапазон Trade2: ${formatNumber(low)}–${formatNumber(high)} ${currency.label} за шт.` : '';
    const base = row.baseType && String(row.baseType).trim().toLowerCase() !== String(row.name).trim().toLowerCase() ? row.baseType : '';
    const rarity = RARITY_LABELS[row.rarity] || row.rarity;
    const subtitle = [base, rarity, row.corrupted ? 'осквернён' : ''].filter(Boolean).join(' · ');
    const source = SOURCE_LABELS[row.source] || row.source;
    const confidence = CONFIDENCE_LABELS[row.confidence] || row.confidence;
    const icon = row.icon
      ? `<img src="${esc(row.icon)}" alt="" draggable="false" referrerpolicy="no-referrer" />`
      : '';
    return (
      '<tr>' +
      '<td class="stash-item-cell"><div class="stash-item">' +
      `<div class="stash-art" data-rarity="${esc(row.rarity)}">${FALLBACK_ART}${icon}</div>` +
      `<div class="stash-item-text"><b title="${esc(row.name)}">${esc(row.name)}</b><span title="${esc(subtitle)}">${esc(subtitle)}</span></div>` +
      '</div></td>' +
      `<td class="stash-num">${esc(formatInt(row.qty))}</td>` +
      `<td class="stash-num"${range ? ` title="${esc(range)}"` : ''}>${esc(formatNumber(unit))}${row.confidence === 'base' ? ' <i class="stash-est" title="Оценка только по базе и редкости">≈</i>' : ''}</td>` +
      `<td class="stash-num stash-sum">${esc(formatNumber(sumValue, 'total'))}</td>` +
      `<td class="stash-source-cell"><span class="stash-source" data-source="${esc(row.source)}">${esc(source)}</span><small>${esc(confidence)}</small></td>` +
      `<td class="stash-row-actions"><button type="button" class="stash-icon-btn" data-stash-action="remove-row" data-tab="${esc(tabId)}" data-key="${esc(row.key)}" title="Убрать строку" aria-label="Убрать строку ${esc(row.name)}">×</button></td>` +
      '</tr>'
    );
  }

  function render() {
    if (!payload || !payload.ledger || !payload.summary) return;
    const ledger = payload.ledger;
    const summary = payload.summary;
    const rates = payload.rates || summary.rates || {};
    const exRate = Number(rates.exalted) > 0 ? Number(rates.exalted) : null;
    const chRate = Number(rates.chaos) > 0 ? Number(rates.chaos) : null;
    const currency = currencyContext(payload.currency, rates);
    const tabs = Array.isArray(ledger.tabs) ? ledger.tabs : [];
    const summaryTabs = Array.isArray(summary.tabs) ? summary.tabs : [];
    const active = tabs.find((tab) => tab.id === ledger.activeTabId) || tabs[0] || null;
    const activeSummary = summaryTabs.find((tab) => tab.id === active?.id) || null;
    const collecting = Boolean(ledger.collecting);
    const hotkey = payload.hotkeyLabel || 'Ctrl + D';
    const rows = active ? [...(active.rows || [])].sort((a, b) => b.qty * b.unitDivine - a.qty * a.unitDivine || String(a.name).localeCompare(String(b.name), 'ru')) : [];

    const totalDivine = Number(summary.totalDivine) || 0;
    const lowDivine = Number(summary.lowDivine) || 0;
    const highDivine = Number(summary.highDivine) || 0;
    const totalValue = currency.convert(totalDivine) ?? 0;
    const lowText = formatNumber(currency.convert(lowDivine) ?? 0, 'total');
    const highText = formatNumber(currency.convert(highDivine) ?? 0, 'total');
    // Показываем диапазон, только если он вообще виден в округлении: иначе
    // «40,01 – 40,01 Divine» выглядит как ошибка.
    const hasRange = lowText !== highText;
    const equivalents = [];
    for (const item of currencyTools.CURRENCIES) {
      if (item.id === currency.active) continue;
      const value = currencyTools.fromDivine(totalDivine, item.id, rates);
      if (value != null) equivalents.push(`≈ ${formatNumber(value, 'equiv')} ${item.label}`);
    }
    const eqHtml = equivalents.length
      ? `<div class="stash-total-eq">${equivalents.map((part) => `<span>${esc(part)}</span>`).join('')}</div>`
      : `<div class="stash-total-eq is-muted"><span>${currency.active === 'divine' ? 'Курсы валют ещё не загружены — итог в Divine' : `Курс ${esc(currency.label)} ещё не загружен — показан Divine`}</span></div>`;
    const leagues = Array.isArray(summary.leagues) ? summary.leagues : [];
    const leaguesHtml =
      leagues.length > 1
          ? `<div class="stash-leagues"><span>Разные лиги:</span>${leagues
            .slice(0, 4)
            .map((entry) => `<b>${esc(entry.league || '—')} · ${esc(formatNumber(currency.convert(entry.totalDivine) ?? 0, 'total'))} ${esc(currency.label)}</b>`)
            .join('')}${leagues.length > 4 ? `<i>+${leagues.length - 4}</i>` : ''}</div>`
        : '';
    const rangeHtml = hasRange
      ? `<div class="stash-range"><span>Диапазон Trade2-оценок</span><b>${esc(lowText)} – ${esc(highText)} ${esc(currency.label)}</b></div>`
      : '';

    const tabsHtml = tabs.map((tab) => tabChip(tab, summaryTabs.find((item) => item.id === tab.id), active?.id, currency)).join('');
    const rowsHtml = rows.map((row) => rowMarkup(row, active?.id || '', currency)).join('');
    const lastAdded = ledger.lastAdded;
    const undoLabel = lastAdded
      ? `<span class="stash-undo-note">${esc(lastAdded.name)}${lastAdded.qty > 1 ? ` × ${esc(formatInt(lastAdded.qty))}` : ''}</span>`
      : '';

    const emptyHtml = !active || rows.length === 0
      ? '<div class="stash-empty">' +
        `<div class="stash-empty-art">${CHEST_ART}</div>` +
        '<div class="stash-empty-copy">' +
        `<h3>${active && tabs.length > 1 ? 'В этой вкладке пока пусто' : 'Смета пока пуста'}</h3>` +
        `<p>${collecting
          ? `Режим сбора включён. Откройте тайник в игре, наведите курсор на предмет и нажмите <kbd>${esc(hotkey)}</kbd> — он попадёт в активную вкладку «${esc(active?.name || 'Основная')}».`
          : `Включите режим сбора, затем наводите курсор на предметы в тайнике и нажимайте <kbd>${esc(hotkey)}</kbd>. Каждая успешная проверка добавится в смету.`}</p>` +
        '<p class="stash-empty-note">Работает для приватных вкладок и стаков; предметы без цены не добавляются.</p>' +
        '</div></div>'
      : '';

    const tableHtml = rows.length
      ? '<div class="stash-table-wrap"><table class="stash-table">' +
        '<thead><tr><th>Предмет</th><th class="stash-num">Кол-во</th><th class="stash-num">Цена/шт.</th><th class="stash-num">Сумма</th><th>Источник</th><th aria-label="Действия"></th></tr></thead>' +
        `<tbody>${rowsHtml}</tbody></table></div>`
      : '';

    const currencyOptionsHtml = currency.options
      .map(
        (item) =>
          `<option value="${esc(item.id)}"${item.id === currency.active ? ' selected' : ''}${item.disabled ? ' disabled' : ''}>${esc(item.label)}</option>`
      )
      .join('');
    const rateParts = [];
    if (exRate) rateParts.push(`${formatNumber(exRate, 'main')} Exalted`);
    if (chRate) rateParts.push(`${formatNumber(chRate, 'main')} Chaos`);
    const footNote =
      `Цены в ${currency.label}${currency.active !== 'divine' ? ' (пересчёт по текущему курсу)' : ''}.` +
      (rateParts.length ? ` 1 Divine = ${rateParts.join(' = ')}.` : '') +
      ' Стаки: сумма = размер стопки × цена за штуку. «≈» — оценка только по базе и редкости.';

    root.innerHTML =
      '<div class="stash-top">' +
        `<section class="stash-card stash-mode-card${collecting ? ' is-on' : ''}">` +
          '<div class="stash-card-head">' +
            '<div><div class="stash-kicker">РЕЖИМ СБОРА</div><h2 class="stash-card-title">Добавлять проверки в тайник</h2></div>' +
            `<button type="button" role="switch" aria-checked="${collecting}" aria-label="Режим сбора тайника" class="stash-switch${collecting ? ' is-on' : ''}" data-stash-action="toggle-collecting"><i></i><span>${collecting ? 'ВКЛ' : 'ВЫКЛ'}</span></button>` +
          '</div>' +
          `<p class="stash-mode-text">${collecting
            ? `Включён: успешная проверка предмета сразу попадёт в активную вкладку «${esc(active?.name || 'Основная')}».`
            : 'Выключен: обычные проверки показывают цену, но не попадают в смету.'}</p>` +
          `<div class="stash-mode-meta"><span><kbd>${esc(hotkey)}</kbd> — проверить предмет</span><span>Активная вкладка: <b>${esc(active?.name || '—')}</b></span></div>` +
          `<div class="stash-mode-actions"><button type="button" class="btn btn-secondary btn-sm" data-stash-action="undo-last"${lastAdded ? '' : ' disabled'}>Отменить последнее</button>${undoLabel}</div>` +
        '</section>' +
        `<section class="stash-card stash-summary-card">` +
          '<div class="stash-summary-head">' +
            '<div class="stash-kicker">ОЦЕНКА ТАЙНИКА</div>' +
            '<label class="stash-currency-pick" for="stash-currency"><span>Валюта</span>' +
              `<div class="select-wrap stash-currency-wrap"><select id="stash-currency" aria-label="Валюта сметы">${currencyOptionsHtml}</select></div>` +
            '</label>' +
          '</div>' +
          `<div class="stash-total"><b>${esc(formatNumber(totalValue, 'total'))}</b><span>${esc(currency.label)}</span></div>` +
          eqHtml +
          rangeHtml +
          `<div class="stash-total-meta"><span>${esc(formatInt(summary.count))} ${plural(summary.count, 'предмет', 'предмета', 'предметов')}</span><span>${esc(formatInt(summary.rows))} ${plural(summary.rows, 'позиция', 'позиции', 'позиций')}</span><span>${tabs.length} ${plural(tabs.length, 'вкладка', 'вкладки', 'вкладок')}</span></div>` +
          leaguesHtml +
        '</section>' +
      '</div>' +
      '<section class="stash-card stash-list-card">' +
        '<div class="stash-list-head">' +
          '<div><div class="stash-kicker">ВКЛАДКИ</div><h2 class="stash-card-title">Смета по вкладкам</h2></div>' +
          '<div class="stash-list-tools">' +
            '<button type="button" class="btn btn-secondary btn-sm" data-stash-action="export-csv" title="Экспортировать все вкладки в CSV для Excel">Экспорт CSV</button>' +
            '<button type="button" class="btn btn-secondary btn-sm" data-stash-action="export-json" title="Экспортировать все вкладки и итоги в JSON">JSON</button>' +
          '</div>' +
        '</div>' +
        `<div class="stash-tabs" role="tablist" aria-label="Вкладки сметы">${tabsHtml}<button type="button" class="stash-tab-add" data-stash-action="add-tab" title="Добавить вкладку">+ Вкладка</button></div>` +
        '<div class="stash-tab-line">' +
          `<label class="stash-tab-edit"><span>Имя вкладки</span><input id="stash-tab-name" class="stash-input" type="text" maxlength="60" value="${esc(active?.name || '')}" autocomplete="off" spellcheck="false" /></label>` +
          `<span class="stash-tab-count">${esc(formatInt(activeSummary?.count ?? 0))} ${plural(activeSummary?.count ?? 0, 'предмет', 'предмета', 'предметов')} · ${esc(formatNumber(currency.convert(activeSummary?.totalDivine ?? 0) ?? 0, 'total'))} ${esc(currency.label)}</span>` +
          `<div class="stash-tab-actions"><button type="button" class="btn btn-secondary btn-sm" data-stash-action="clear-tab" data-tab="${esc(active?.id || '')}"${rows.length ? '' : ' disabled'}>Очистить вкладку</button><button type="button" class="btn btn-danger-ghost btn-sm" data-stash-action="delete-tab" data-tab="${esc(active?.id || '')}">Удалить вкладку</button></div>` +
        '</div>' +
        (tableHtml || emptyHtml) +
        '<div class="stash-list-foot">' +
          `<span>${esc(footNote)}</span>` +
          '<button type="button" class="stash-link-btn" data-stash-action="clear-all" title="Очистить строки во всех вкладках">Очистить всю смету</button>' +
        '</div>' +
      '</section>' +
      `<div class="stash-notice is-${esc(notice.kind)}" role="status"${notice.text ? '' : ' hidden'}>${esc(notice.text)}</div>`;

    for (const image of root.querySelectorAll('.stash-art img')) {
      image.addEventListener('error', () => image.remove());
    }
  }

  // ─────────────────────────── загрузка и действия ───────────────────────────

  async function load() {
    if (loading) return;
    loading = true;
    try {
      payload = await api.getStash();
      loaded = true;
      render();
      updateChrome();
    } catch {
      root.innerHTML =
        '<div class="stash-card stash-error"><div class="stash-kicker">СМЕТА НЕДОСТУПНА</div>' +
        '<h2 class="stash-card-title">Не удалось загрузить смету тайника</h2>' +
        '<p>Попробуйте ещё раз. Если ошибка повторяется, перезапустите Price Lens.</p>' +
        '<button type="button" class="btn btn-secondary btn-sm" data-stash-action="reload">Повторить</button></div>';
    } finally {
      loading = false;
    }
  }

  function refreshFromEvent(next) {
    if (!next || !next.ledger) return;
    payload = next;
    loaded = true;
    render();
    updateChrome();
  }

  function perform(action) {
    return api
      .stashAction(action)
      .then((result) => {
        if (!result) return;
        refreshFromEvent(result);
        if (result.action && result.action.ok === false) setNotice(actionError(result.action.reason), 'error');
        else setNotice('');
        if (action.type === 'add-tab' && result.action?.ok) {
          requestAnimationFrame(() => {
            const input = document.getElementById('stash-tab-name');
            if (input) {
              input.focus();
              input.select();
            }
          });
        }
      })
      .catch(() => setNotice('Не удалось обновить смету. Попробуйте ещё раз.', 'error'));
  }

  async function exportFile(format) {
    try {
      const result = await api.exportStash(format);
      if (result && result.ok) setNotice(`Файл сохранён: ${result.filePath}`, 'success');
      else if (result && result.canceled) setNotice('');
      else setNotice(`Не удалось сохранить файл${result?.error ? `: ${result.error}` : ''}`, 'error');
    } catch {
      setNotice('Не удалось сохранить файл.', 'error');
    }
  }

  root.addEventListener('click', (event) => {
    const button = event.target.closest('[data-stash-action]');
    if (!button || button.disabled) return;
    if (!payload) {
      if (button.dataset.stashAction === 'reload') load();
      return;
    }
    const type = button.dataset.stashAction;
    const tabId = button.dataset.tab || '';
    const key = button.dataset.key || '';
    const tabs = payload.ledger.tabs || [];
    const active = tabs.find((tab) => tab.id === payload.ledger.activeTabId) || tabs[0] || null;
    switch (type) {
      case 'toggle-collecting':
        perform({ type: 'set-collecting', enabled: !payload.ledger.collecting });
        break;
      case 'add-tab':
        perform({ type: 'add-tab' });
        break;
      case 'set-active-tab':
        perform({ type: 'set-active-tab', tabId });
        break;
      case 'undo-last':
        perform({ type: 'undo-last' });
        break;
      case 'remove-row':
        perform({ type: 'remove-row', tabId, key });
        break;
      case 'clear-tab': {
        if (!active || !window.confirm(`Очистить вкладку «${active.name}»? Все строки этой вкладки будут удалены.`)) break;
        perform({ type: 'clear-tab', tabId: active.id });
        break;
      }
      case 'delete-tab': {
        const tab = tabs.find((item) => item.id === tabId);
        if (!tab || !window.confirm(`Удалить вкладку «${tab.name}» и все её строки?`)) break;
        perform({ type: 'delete-tab', tabId });
        break;
      }
      case 'clear-all': {
        if (!window.confirm('Очистить смету во всех вкладках? Вкладки и режим сбора сохранятся.')) break;
        perform({ type: 'clear-all' });
        break;
      }
      case 'export-csv':
        exportFile('csv');
        break;
      case 'export-json':
        exportFile('json');
        break;
      case 'reload':
        load();
        break;
      default:
        break;
    }
  });

  root.addEventListener('change', (event) => {
    const target = event.target;
    if (target && target.id === 'stash-currency' && payload) {
      const value = currencyTools.normalize(target.value);
      payload.currency = value;
      render();
      api
        .updateSettings({ stashCurrency: value })
        .then((result) => {
          if (result?.settings?.stashCurrency && payload) {
            payload.currency = result.settings.stashCurrency;
            if (isActiveView()) render();
          }
        })
        .catch(() => setNotice('Не удалось сохранить выбор валюты.', 'error'));
      return;
    }
    if (target && target.id === 'stash-tab-name' && payload) {
      const name = String(target.value || '').trim();
      const tabs = payload.ledger.tabs || [];
      const active = tabs.find((tab) => tab.id === payload.ledger.activeTabId) || tabs[0];
      if (!active) return;
      if (!name) {
        target.value = active.name;
        setNotice('Имя вкладки не может быть пустым.', 'error');
        return;
      }
      if (name === active.name) return;
      perform({ type: 'rename-tab', tabId: active.id, name });
    }
  });

  root.addEventListener('keydown', (event) => {
    if (event.target && event.target.id === 'stash-tab-name' && event.key === 'Enter') {
      event.preventDefault();
      event.target.blur();
    }
  });

  window.priceLens.onStash(refreshFromEvent);
  window.priceLens.onSettings(() => {
    api
      .getStash()
      .then((next) => {
        if (next) refreshFromEvent(next);
      })
      .catch(() => {});
  });
  window.priceLens.onStatus((status) => {
    if (!payload || !status || !status.rates) return;
    const prev = payload.rates || {};
    const next = status.rates || {};
    if (Number(prev.exalted) === Number(next.exalted) && Number(prev.chaos) === Number(next.chaos)) return;
    payload.rates = { exalted: Number(next.exalted) || null, chaos: Number(next.chaos) || null };
    if (isActiveView()) render();
  });
  window.addEventListener('price-lens:view', (event) => {
    if (event.detail !== 'stash') return;
    if (!loaded) load();
    else {
      render();
      api
        .getStash()
        .then((next) => {
          if (next) refreshFromEvent(next);
        })
        .catch(() => {});
    }
  });

  load();
})();
