'use strict';

(() => {
  const api = window.priceLens;
  const root = document.getElementById('advisor-app');
  if (!api || !root) return;

  let catalog = null;
  let state = null;
  let prices = {};
  let rates = {};
  let priceStatus = null;
  let meta = null;
  let loaded = false;
  let loadingPromise = null;
  let metaMode = 'sc';
  let saveTimer = null;
  let saveLabel = 'saved';

  const ICONS = {
    compass:
      '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="8.6" stroke="currentColor" stroke-width="1.45"/><path d="m15.6 8.4-2.1 5.1-5.1 2.1 2.1-5.1 5.1-2.1Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><circle cx="12" cy="12" r="1" fill="currentColor"/></svg>',
    bow:
      '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5.2 19c8.2-.3 13-4.7 13.6-13.2 1.2 5.5 4.2 8.4 9.2 9.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" transform="translate(-4 0)"/><path d="M5 19 18.5 5.5M14.5 5.5h4v4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="6.4" cy="17.6" r="1.2" fill="currentColor"/></svg>',
    whirl:
      '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M19.6 8.7A8.3 8.3 0 1 0 20.3 13" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M19.9 4.2v4.8h-4.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><path d="m12 8 3.3 2.4-1.1 4-3.4.7-2.7-2.7 1-3.5L12 8Z" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/><circle cx="12" cy="12.3" r="1" fill="currentColor"/></svg>',
    dagger:
      '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M19.5 4.5c-1.1 5.1-3.3 9-7.1 11.9l-3.8-3.8c3-3.8 6.9-6.1 10.9-8.1Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="m7.4 13.2-3.6 2 4.9 4.9 2-3.6M5.2 18.8l-1.9 1.9M11.9 11.5l3.7 3.7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M12.6 10.8 9.4 7.6" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" opacity=".55"/></svg>',
    shield:
      '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3.2 19.2 6v5.2c0 4.3-2.8 7.6-7.2 9.6-4.4-2-7.2-5.3-7.2-9.6V6L12 3.2Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="m13.2 7.2-3.9 5.4h3.3l-1.5 4.2 4.3-5.8h-3.3l1.1-3.8Z" fill="currentColor" fill-opacity=".86"/></svg>',
  };

  const ICON_CHECK_BADGE =
    '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 12.5 9.5 17 19 7.5" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ICON_CLIPBOARD =
    '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="6" y="5" width="12" height="15" rx="2" stroke="currentColor" stroke-width="1.6"/><path d="M9 5.2V4.3c0-.7.5-1.3 1.2-1.3h3.6c.7 0 1.2.6 1.2 1.3v.9" stroke="currentColor" stroke-width="1.6"/></svg>';
  const ICON_REFRESH =
    '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M19.2 8.6A8 8 0 1 0 20 13M19.5 4.2v4.8h-4.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ICON_EXTERNAL =
    '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M13.5 5H19v5.5M19 5l-8 8M18 13.8v3.9c0 .7-.6 1.3-1.3 1.3H6.3c-.7 0-1.3-.6-1.3-1.3V7.3C5 6.6 5.6 6 6.3 6h3.9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ICON_GEM =
    '<svg viewBox="0 0 48 48" fill="none" aria-hidden="true"><path d="M24 5 41 20 34 36 24 43 14 36 7 20Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M24 5v19M7 20l17 4 17-4M24 24l10 12M24 24 14 36" stroke="currentColor" stroke-width="1" stroke-opacity=".5"/></svg>';

  function esc(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function nf(digits) {
    return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: digits, minimumFractionDigits: 0 });
  }

  function formatNumber(value, mode = 'main') {
    const n = Number(value);
    if (!Number.isFinite(n)) return '—';
    if (n === 0) return '0';
    let digits;
    if (mode === 'rate') digits = 2;
    else {
      if (n >= 100) digits = n % 1 === 0 ? 0 : 1;
      else if (n >= 1) digits = 2;
      else if (n >= 0.1) digits = 3;
      else if (n >= 0.01) digits = 4;
      else digits = 6;
    }
    return nf(digits).format(n);
  }

  function formatPercent(value) {
    return `${nf(1).format(Number(value) || 0)}%`;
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
    return new Date(time).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
  }

  function plural(n, one, few, many) {
    const mod10 = Math.abs(n) % 10;
    const mod100 = Math.abs(n) % 100;
    if (mod10 === 1 && mod100 !== 11) return one;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
    return many;
  }

  function mainCurrency(quote) {
    const name = String(quote.name || '').toLowerCase();
    if (name === 'divine orb') return 'divine';
    if (name === 'exalted orb') return 'exalted';
    if (name === 'chaos orb') return 'chaos';
    if (Number.isFinite(quote.divineValue) && quote.divineValue >= 0.5) return 'divine';
    if (Number.isFinite(quote.exaltedValue) && quote.exaltedValue > 0) return 'exalted';
    return 'chaos';
  }

  function currencyValue(quote, currency) {
    if (currency === 'divine') return quote.divineValue;
    if (currency === 'exalted') return quote.exaltedValue;
    return quote.chaosValue;
  }

  function currencyLabel(currency) {
    return currency === 'divine' ? 'Divine' : currency === 'exalted' ? 'Exalted' : 'Chaos';
  }

  function priceText(quote) {
    const currency = mainCurrency(quote);
    return `${formatNumber(currencyValue(quote, currency), 'main')} ${currencyLabel(currency)}`;
  }

  function stageForLevel(level) {
    if (level <= 30) return catalog.stages[0];
    if (level <= 64) return catalog.stages[1];
    if (level <= 84) return catalog.stages[2];
    return catalog.stages[3];
  }

  function currentProfile() {
    return catalog.profiles.find((p) => p.id === state.profileId) || catalog.profiles[0];
  }

  function icon(type) {
    return ICONS[type] || ICONS.compass;
  }

  function showToast(text, type = 'info') {
    const region = document.getElementById('toast-region');
    if (!region) return;
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `${type === 'error' ? ICON_CLIPBOARD : ICON_CHECK_BADGE}<span>${esc(text)}</span>`;
    region.appendChild(toast);
    while (region.children.length > 4) region.firstElementChild.remove();
    setTimeout(() => {
      toast.classList.add('is-leaving');
      setTimeout(() => toast.remove(), 220);
    }, 3600);
  }

  function activeForMeta() {
    const leagues = meta?.leagues || [];
    if (!leagues.length) return null;
    return leagues.find((l) => l.id === metaMode) || leagues[0];
  }

  function modeLabel(id) {
    return (meta?.leagues || []).find((l) => l.id === id)?.label || id.toUpperCase();
  }

  // ─────────────────────────── отрисовка ───────────────────────────

  function renderProfileBar(profile) {
    const buttons = catalog.profiles
      .map((p) => {
        const active = p.id === profile.id ? ' is-active' : '';
        const sub = p.ascendancy || 'Любой класс';
        return (
          `<button class="advisor-profile-btn${active}" type="button" role="tab" aria-selected="${active ? 'true' : 'false'}" data-profile-id="${esc(p.id)}">` +
          `<span class="advisor-profile-btn-icon">${icon(p.icon)}</span>` +
          `<span class="advisor-profile-btn-copy"><b>${esc(p === catalog.profiles[0] ? 'Универсальный чек-ап' : p.name)}</b><small>${esc(sub)}</small></span>` +
          '</button>'
        );
      })
      .join('');
    return (
      '<div class="advisor-profile-bar">' +
      '<div class="advisor-profile-bar-head"><span>ВЫБЕРИТЕ АРХЕТИП</span>' +
      `<span class="advisor-save-state${saveLabel === 'saving' ? ' is-saving' : ''}"><i></i>${saveLabel === 'saving' ? 'Сохраняем…' : 'Прогресс сохраняется автоматически'}</span></div>` +
      `<div class="advisor-profiles" role="tablist" aria-label="Архетипы билдов">${buttons}</div>` +
      '</div>'
    );
  }

  function renderHero(profile) {
    const activeMeta = activeForMeta();
    let badge;
    if (profile.ascendancy && activeMeta) {
      const idx = activeMeta.statistics.findIndex((s) => s.ascendancy === profile.ascendancy);
      if (idx >= 0) {
        const entry = activeMeta.statistics[idx];
        badge =
          `<span class="advisor-pop-kicker">В мете ${esc(activeMeta.label)}</span>` +
          `<div class="advisor-pop-value">${esc(formatPercent(entry.percentage))}</div>` +
          `<span class="advisor-pop-note">${idx + 1}-е место по популярности восхождения · ${nf(0).format(activeMeta.total)} героев в выборке</span>`;
      } else {
        badge = `<span class="advisor-pop-kicker">${esc(activeMeta.label)}</span><div class="advisor-pop-value advisor-pop-value-small">${esc(profile.ascendancy)}</div><span class="advisor-pop-note">Нет в топ-10 популярных восхождений этой выборки — это не означает, что билд слаб.</span>`;
      }
    } else if (activeMeta?.statistics?.length) {
      const top = activeMeta.statistics[0];
      badge =
        `<span class="advisor-pop-kicker">Топ-1 восхождений · ${esc(activeMeta.label)}</span>` +
        `<div class="advisor-pop-value">${esc(formatPercent(top.percentage))}</div>` +
        `<span class="advisor-pop-note">${esc(top.ascendancy)} · ${nf(0).format(activeMeta.total)} героев в публичной выборке poe.ninja</span>`;
    } else {
      badge = '<span class="advisor-pop-kicker">Живая статистика</span><div class="advisor-pop-value advisor-pop-value-small">Нет данных</div><span class="advisor-pop-note">Не удалось получить статистику poe.ninja. Подсказки ниже работают без сети.</span>';
    }
    return (
      `<section class="advisor-hero advisor-hero-${esc(profile.icon)}">` +
      '<div class="advisor-hero-top">' +
      `<div class="advisor-hero-emblem">${icon(profile.icon)}</div>` +
      '<div class="advisor-hero-copy">' +
      `<div class="advisor-hero-kicker">${profile.ascendancy ? 'АРХЕТИП · ' + esc(profile.ascendancy) : 'ДЛЯ ЛЮБОГО ГЕРОЯ'}<span class="advisor-difficulty">Сложность: ${esc(profile.difficulty)}</span></div>` +
      `<h2 class="advisor-hero-title">${esc(profile.name)}</h2>` +
      `<div class="advisor-hero-sub">${esc(profile.subtitle)}</div>` +
      `<div class="advisor-tags">${profile.tags.map((tag) => `<span>${esc(tag)}</span>`).join('')}</div>` +
      '</div>' +
      `<div class="advisor-pop-card">${badge}</div>` +
      '</div>' +
      `<p class="advisor-summary">${esc(profile.summary)}</p>` +
      '</section>'
    );
  }

  function renderControls(profile, stage) {
    const goals = catalog.goals
      .map((g) => `<button class="advisor-segment${g.id === state.goal ? ' is-active' : ''}" type="button" data-goal="${esc(g.id)}" title="${esc(g.hint)}">${esc(g.label)}</button>`)
      .join('');
    const budgets = catalog.budgets
      .map((b) => `<button class="advisor-segment${b.id === state.budget ? ' is-active' : ''}" type="button" data-budget="${esc(b.id)}" title="${esc(b.hint)}">${esc(b.label)}</button>`)
      .join('');
    const stageButtons = catalog.stages
      .map((s) => {
        const active = s.id === stage.id ? ' is-active' : '';
        const chosen = { campaignStart: 20, campaignLate: 50, earlyMaps: 75, endgame: 92 }[s.id];
        return `<button class="advisor-stage${active}" type="button" data-stage-jump="${chosen}" title="Показать советы для уровня ${chosen}"><span>${esc(s.range)}</span>${esc(s.label)}</button>`;
      })
      .join('');
    return (
      '<section class="advisor-controls">' +
      '<div class="advisor-control advisor-level-control">' +
      `<div class="advisor-control-head"><label for="advisor-level">УРОВЕНЬ ГЕРОЯ</label><output id="advisor-level-output" for="advisor-level">${esc(state.level)}</output></div>` +
      `<input class="advisor-range" id="advisor-level" type="range" min="1" max="100" step="1" value="${esc(state.level)}" aria-label="Уровень героя" />` +
      `<div class="advisor-stages">${stageButtons}</div>` +
      '</div>' +
      '<div class="advisor-control">' +
      '<div class="advisor-control-head"><span>ЦЕЛЬ</span></div>' +
      `<div class="advisor-segments advisor-segments-goal">${goals}</div>` +
      '</div>' +
      '<div class="advisor-control">' +
      '<div class="advisor-control-head"><span>БЮДЖЕТ</span></div>' +
      `<div class="advisor-segments advisor-segments-budget">${budgets}</div>` +
      '</div>' +
      '</section>'
    );
  }

  function renderFocus(profile, stage) {
    const goal = catalog.goals.find((g) => g.id === state.goal) || catalog.goals[0];
    return (
      '<section class="advisor-focus">' +
      `<div class="advisor-focus-main"><div class="advisor-focus-icon">${icon(profile.icon)}</div><div><span class="advisor-focus-kicker">${esc(stage.label)} · уровни ${esc(stage.range)}</span><h3>${esc(profile.roadmap[stage.id].summary)}</h3></div></div>` +
      `<div class="advisor-focus-goal"><span>ФОКУС ЦЕЛИ · ${esc(goal.label)}</span><p>${esc(profile.goals[state.goal] || '')}</p></div>` +
      '</section>'
    );
  }

  function renderPlan(profile, stage) {
    const tasks = (profile.roadmap[stage.id]?.tasks || []).map((text, index) => {
      const id = `${profile.id}.${stage.id}.${index}`;
      const checked = Boolean(state.checks[id]);
      return (
        `<label class="advisor-task${checked ? ' is-done' : ''}">` +
        `<input type="checkbox" data-task-id="${esc(id)}"${checked ? ' checked' : ''} />` +
        `<span class="advisor-checkbox"><i>${ICON_CHECK_BADGE}</i></span>` +
        `<span class="advisor-task-text">${esc(text)}</span>` +
        '</label>'
      );
    });
    const done = tasks.reduce((count, _html, index) => count + (state.checks[`${profile.id}.${stage.id}.${index}`] ? 1 : 0), 0);
    const total = tasks.length;
    const percent = total ? Math.round((done / total) * 100) : 0;
    const stageIndex = catalog.stages.findIndex((s) => s.id === stage.id);
    const nextStage = catalog.stages[stageIndex + 1];
    const nextJump = { campaignStart: 50, campaignLate: 75, earlyMaps: 92, endgame: null }[stage.id];
    const anyChecks = Object.values(state.checks || {}).some(Boolean);
    return (
      '<section class="advisor-card advisor-plan-card">' +
      '<div class="advisor-card-head"><div><div class="advisor-card-eyebrow">ЧЕК-ЛИСТ</div><h3>План действий на этом этапе</h3><p>Отмечайте выполненное: прогресс хранится отдельно для каждого архетипа и этапа.</p></div>' +
      `<div class="advisor-plan-progress"><b>${done} / ${total}</b><span>${percent}%</span></div></div>` +
      `<div class="advisor-progress-track"><div class="advisor-progress-fill" data-progress="${percent}"></div></div>` +
      `<div class="advisor-tasks">${tasks.join('')}</div>` +
      (percent === 100 && nextStage
        ? `<div class="advisor-stage-done">${ICON_CHECK_BADGE}<div><b>Этап закрыт.</b><span>Следующий рубеж — «${esc(nextStage.label)}» (уровни ${esc(nextStage.range)}).</span></div>${nextJump ? `<button class="btn btn-secondary btn-sm" type="button" data-stage-jump="${nextJump}">Перейти к этапу →</button>` : ''}</div>`
        : '') +
      '<div class="advisor-plan-foot">' +
      (nextStage && nextJump && percent !== 100 ? `<button class="text-link text-link-quiet advisor-next-stage" type="button" data-stage-jump="${nextJump}">Следующий этап: ${esc(nextStage.label)} →</button>` : '<span></span>') +
      (anyChecks ? '<button class="advisor-reset-btn" type="button" data-action="reset-checks">Сбросить все отметки</button>' : '') +
      '</div></section>'
    );
  }

  function renderPriorities(profile) {
    const labels = { critical: 'Критично', important: 'Важно', nice: 'По желанию' };
    const rows = profile.priorities
      .map(
        (p) =>
          `<div class="advisor-priority advisor-priority-${esc(p.level)}">` +
          `<div class="advisor-priority-head"><span class="advisor-priority-badge">${labels[p.level] || 'Важно'}</span><b>${esc(p.name)}</b></div>` +
          `<div class="advisor-priority-target">${esc(p.target)}</div>` +
          `<p>${esc(p.note)}</p></div>`
      )
      .join('');
    return (
      '<section class="advisor-card advisor-priorities-card">' +
      '<div class="advisor-card-head"><div><div class="advisor-card-eyebrow">ХАРАКТЕРИСТИКИ</div><h3>Приоритеты для этого архетипа</h3><p>Сначала закрывайте критические пороги, затем важные и только потом «вишенки».</p></div></div>' +
      `<div class="advisor-priorities">${rows}</div></section>`
    );
  }

  function renderBudget(profile) {
    const advice = catalog.budgetAdvice[state.budget] || catalog.budgetAdvice.medium;
    const label = catalog.budgets.find((b) => b.id === state.budget)?.label || '';
    return (
      '<section class="advisor-card advisor-budget-card">' +
      '<div class="advisor-card-head"><div><div class="advisor-card-eyebrow">БЮДЖЕТ · ' + esc(label.toUpperCase()) + '</div><h3>' + esc(advice.title) + '</h3></div></div>' +
      `<p class="advisor-budget-text">${esc(advice.text)}</p>` +
      `<div class="advisor-budget-personal"><span>Для «${esc(profile.name)}»</span><p>${esc(profile.budgetNotes?.[state.budget] || '')}</p></div>` +
      '<div class="advisor-overlay-tip"><kbd>Ctrl + D</kbd><span>Наведите курсор на кандидата на покупку в игре или торговле — Price Lens покажет его рыночную цену.</span></div>' +
      '</section>'
    );
  }

  function renderSkills(profile) {
    const rows = profile.skills
      .map(
        (skill) =>
          '<div class="advisor-skill">' +
          `<div class="advisor-skill-head"><b>${esc(skill.name)}</b><span>${esc(skill.role)}</span></div>` +
          `<div class="advisor-skill-supports">${(skill.supports || []).map((s) => `<span>${esc(s)}</span>`).join('')}</div>` +
          `<p>${esc(skill.note)}</p></div>`
      )
      .join('');
    return (
      '<section class="advisor-card advisor-skills-card">' +
      '<div class="advisor-card-head"><div><div class="advisor-card-eyebrow">КАМНИ УМЕНИЙ</div><h3>Связки и роли навыков</h3><p>Названия поддержек и приоритеты — по публичным гайдам. Точную связку всегда проверяйте в актуальном Planner/PoB.</p></div></div>' +
      `<div class="advisor-skills">${rows}</div></section>`
    );
  }

  function renderGear(profile) {
    const rows = profile.gear
      .map((g, index) => `<div class="advisor-gear-row"><span class="advisor-gear-index">${String(index + 1).padStart(2, '0')}</span><div><b>${esc(g.slot)}</b><p>${esc(g.text)}</p></div></div>`)
      .join('');
    return (
      '<section class="advisor-card advisor-gear-card">' +
      '<div class="advisor-card-head"><div><div class="advisor-card-eyebrow">ЭКИПИРОВКА</div><h3>Что искать по слотам</h3><p>Слоты отсортированы по важности для выбранного архетипа. Цены на конкретные предметы смотрите через оверлей или в поиске.</p></div></div>' +
      `<div class="advisor-gear">${rows}</div></section>`
    );
  }

  function renderMarket(profile) {
    const items = (profile.market || []).map((item) => {
      const quote = prices[item.name];
      let priceHtml;
      if (quote) {
        const secondaryCurrency = mainCurrency(quote) === 'divine' ? 'exalted' : 'divine';
        const secondaryValue = currencyValue(quote, secondaryCurrency);
        priceHtml =
          `<b>${esc(priceText(quote))}</b>` +
          (Number.isFinite(secondaryValue) ? `<small>≈ ${esc(formatNumber(secondaryValue, 'secondary'))} ${esc(currencyLabel(secondaryCurrency))}</small>` : '');
      } else if (!priceStatus || priceStatus.mode === 'empty' || priceStatus.refreshing) {
        priceHtml = '<b class="advisor-price-missing">Ожидаем цены…</b>';
      } else {
        priceHtml = '<b class="advisor-price-missing">Нет в прайс-листе</b>';
      }
      const img = /^https:\/\//i.test(quote?.icon || '') ? `<img src="${esc(quote.icon)}" alt="" draggable="false" referrerpolicy="no-referrer" />` : '';
      const offer = quote?.listingCount != null
        ? `${nf(0).format(quote.listingCount)} ${plural(quote.listingCount, 'предложение', 'предложения', 'предложений')}`
        : quote?.volume != null
          ? `оборот ${formatNumber(quote.volume, 'secondary')} Divine`
          : '';
      return (
        '<div class="advisor-market-item">' +
        `<span class="advisor-market-icon">${img}${ICON_GEM}</span>` +
        `<span class="advisor-market-copy"><b>${esc(quote?.displayNameRu || item.name)}</b><span>${esc(item.note)}</span>${offer ? `<small>${esc(offer)}</small>` : ''}</span>` +
        `<span class="advisor-market-price">${priceHtml}</span>` +
        '</div>'
      );
    });
    const ratesHtml =
      Number.isFinite(rates.exalted) && Number.isFinite(rates.chaos)
        ? `<div class="advisor-rates"><span>КУРС СЕЙЧАС</span><b>1 Divine ≈ ${esc(formatNumber(rates.exalted, 'rate'))} Exalted ≈ ${esc(formatNumber(rates.chaos, 'rate'))} Chaos</b></div>`
        : '';
    return (
      '<section class="advisor-card advisor-market-card">' +
      '<div class="advisor-card-head"><div><div class="advisor-card-eyebrow">ЦЕНЫ POE.NINJA</div><h3>Рыночные ориентиры</h3><p>Живые цены позиций, которые стоит проверить перед покупкой. Это не призыв покупать всё сразу.</p></div></div>' +
      ratesHtml +
      `<div class="advisor-market-list">${items.join('')}</div>` +
      `<div class="advisor-market-foot"><span class="advisor-live-dot${priceStatus?.mode === 'live' ? '' : ' cache'}"></span>${priceStatus?.updatedAt ? `Цены обновлены ${esc(relativeTime(priceStatus.updatedAt))}` : 'Цены ещё не загружены'}${priceStatus?.mode === 'cache' || priceStatus?.mode === 'degraded' ? ' · используются сохранённые данные' : ''}</div>` +
      '</section>'
    );
  }

  function renderMeta() {
    const leagues = meta?.leagues || [];
    const active = activeForMeta();
    let body;
    if (!active) {
      body = `<div class="advisor-meta-empty"><b>Статистика недоступна</b><span>${esc(meta?.error || 'Нет соединения с poe.ninja. Советник продолжает работать без живой меты.')}</span></div>`;
    } else {
      const top = active.statistics[0]?.percentage || 1;
      const rows = active.statistics
        .map((entry, index) => {
          const selected = entry.ascendancy === currentProfile().ascendancy;
          const width = Math.max(4, Math.round((entry.percentage / top) * 100));
          return (
            `<div class="advisor-meta-row${selected ? ' is-selected' : ''}">` +
            `<span class="advisor-meta-rank">${index + 1}</span>` +
            `<div class="advisor-meta-main"><div class="advisor-meta-name"><b>${esc(entry.ascendancy)}</b>${selected ? '<em>ваш архетип</em>' : ''}<span>${esc(formatPercent(entry.percentage))}</span></div>` +
            `<div class="advisor-meta-bar"><i data-width="${width}"></i></div></div></div>`
          );
        })
        .join('');
      body = `<div class="advisor-meta-rows">${rows}</div>`;
    }
    const tabs = leagues
      .map((l) => `<button class="advisor-meta-tab${l.id === active?.id ? ' is-active' : ''}" type="button" data-meta-mode="${esc(l.id)}">${esc(l.label)}</button>`)
      .join('');
    return (
      '<section class="advisor-card advisor-meta-card">' +
      '<div class="advisor-card-head advisor-meta-head"><div><div class="advisor-card-eyebrow">ЖИВАЯ СТАТИСТИКА</div><h3>Мета лиги</h3><p>Популярность восхождений в публичной выборке poe.ninja. Это показатель распространённости, а не рейтинг силы.</p></div>' +
      `<button class="advisor-icon-btn${meta?.refreshing ? ' is-busy' : ''}" type="button" data-action="refresh-meta" title="Обновить статистику" aria-label="Обновить статистику">${ICON_REFRESH}</button></div>` +
      (tabs ? `<div class="advisor-meta-tabs">${tabs}</div>` : '') +
      body +
      `<div class="advisor-meta-foot">${meta?.error ? `<span class="advisor-meta-warn">Не удалось обновить: ${esc(meta.error)}.</span> ` : ''}${esc(active?.name || meta?.league || 'Conquerors of Wraeclast')} · ${active ? nf(0).format(active.total) + ' персонажей' : 'нет данных'}${meta?.fetchedAt ? ' · обновлено ' + esc(relativeTime(meta.fetchedAt)) : ''}</div>` +
      '</section>'
    );
  }

  function renderSources(profile) {
    const sources = profile.sources || [];
    let list = '';
    if (sources.length) {
      list =
        '<div class="advisor-sources-list">' +
        sources
          .map(
            (s) =>
              `<div class="advisor-source"><div><b>${esc(s.title)}</b><span>${esc(s.publisher)}</span></div><button class="advisor-guide-btn" type="button" data-guide-url="${esc(s.url)}">Открыть ${ICON_EXTERNAL}</button></div>`
          )
          .join('') +
        '</div>';
    } else {
      list = '<p class="advisor-sources-note">Универсальные принципы собраны из базовых механик Path of Exile 2 и не привязаны к одному гайду.</p>';
    }
    return (
      '<details class="advisor-sources">' +
      `<summary>Источники по архетипу «${esc(profile.name)}» и важная оговорка</summary>` +
      '<div class="advisor-sources-body"><p>Материал — сжатые практические подсказки, а не полный перенос билда. Баланс, названия поддержек и предметы меняются с патчами. Перед крупными вложениями сверяйтесь с актуальным Path of Building и оригинальным гайдом.</p>' +
      list +
      '</div></details>'
    );
  }

  function render() {
    if (!catalog || !state) return;
    const profile = currentProfile();
    const stage = stageForLevel(Number(state.level));
    root.innerHTML =
      renderProfileBar(profile) +
      renderHero(profile) +
      renderControls(profile, stage) +
      renderFocus(profile, stage) +
      '<div class="advisor-grid">' +
      '<div class="advisor-col-main">' +
      renderPlan(profile, stage) +
      renderPriorities(profile) +
      '</div>' +
      '<div class="advisor-col-side">' +
      renderBudget(profile) +
      renderMarket(profile) +
      renderMeta() +
      '</div>' +
      '</div>' +
      '<div class="advisor-lower-grid">' +
      renderSkills(profile) +
      renderGear(profile) +
      '</div>' +
      renderSources(profile);
    // Ширины прогресс-баров задаём через CSSOM: CSP не разрешает inline style в разметке.
    root.querySelectorAll('[data-progress]').forEach((el) => {
      el.style.width = `${Number(el.dataset.progress) || 0}%`;
    });
    root.querySelectorAll('[data-width]').forEach((el) => {
      el.style.width = `${Number(el.dataset.width) || 0}%`;
    });
    root.querySelectorAll('.advisor-market-icon img').forEach((img) => {
      img.addEventListener('error', () => img.classList.add('is-broken'));
      if (img.complete && img.naturalWidth === 0) img.classList.add('is-broken');
    });
  }

  // ─────────────────────────── состояние и события ───────────────────────────

  function isActiveView() {
    return document.getElementById('view-advisor')?.classList.contains('is-active');
  }

  async function ensureLoaded() {
    if (loaded) return;
    if (loadingPromise) return loadingPromise;
    loadingPromise = (async () => {
      try {
        const data = await api.getAdvisor();
        catalog = data.catalog;
        state = data.state;
        prices = data.prices || {};
        rates = data.rates || {};
        priceStatus = data.priceStatus || null;
        meta = data.meta || { leagues: [], error: null };
        if (meta.leagues?.length && !meta.leagues.some((l) => l.id === metaMode)) metaMode = meta.leagues[0].id;
        loaded = true;
        render();
      } catch (error) {
        console.error('[price-lens] advisor load failed', error);
        root.innerHTML = '<div class="advisor-error"><b>Не удалось загрузить советник</b><span>Попробуйте перезапустить Price Lens.</span></div>';
      } finally {
        loadingPromise = null;
      }
    })();
    return loadingPromise;
  }

  async function patchState(patch, { rerender = true } = {}) {
    if (!state) return;
    state = { ...state, ...patch, checks: patch.checks ? { ...state.checks, ...patch.checks } : state.checks };
    saveLabel = 'saving';
    if (rerender) render();
    else {
      const indicator = root.querySelector('.advisor-save-state');
      if (indicator) {
        indicator.classList.add('is-saving');
        const textNode = indicator.lastChild;
        if (textNode) textNode.textContent = 'Сохраняем…';
      }
    }
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      try {
        const result = await api.updateAdvisor(patch);
        if (result?.state) state = result.state;
        if (result?.prices) prices = result.prices;
        if (result?.rates) rates = result.rates;
        if (result?.priceStatus) priceStatus = result.priceStatus;
        saveLabel = 'saved';
        if (loaded && isActiveView()) render();
      } catch (error) {
        saveLabel = 'saved';
        showToast('Не удалось сохранить настройки советника.', 'error');
        if (loaded && isActiveView()) render();
      }
      saveTimer = null;
    }, 80);
  }

  root.addEventListener('input', (event) => {
    const target = event.target;
    if (target instanceof HTMLInputElement && target.id === 'advisor-level') {
      state.level = Number(target.value);
      const output = document.getElementById('advisor-level-output');
      if (output) output.textContent = String(state.level);
    }
  });

  root.addEventListener('change', (event) => {
    const target = event.target;
    if (target instanceof HTMLInputElement && target.id === 'advisor-level') {
      patchState({ level: Number(target.value) });
    } else if (target instanceof HTMLInputElement && target.dataset.taskId) {
      patchState({ checks: { [target.dataset.taskId]: target.checked } });
    }
  });

  root.addEventListener('click', async (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const profileBtn = target.closest('[data-profile-id]');
    if (profileBtn) {
      if (profileBtn.dataset.profileId !== state.profileId) {
        const main = document.getElementById('main-scroll');
        const top = main ? main.scrollTop : 0;
        await patchState({ profileId: profileBtn.dataset.profileId });
        if (main) main.scrollTop = Math.min(top, 220);
      }
      return;
    }
    const goal = target.closest('[data-goal]');
    if (goal) {
      if (goal.dataset.goal !== state.goal) patchState({ goal: goal.dataset.goal });
      return;
    }
    const budget = target.closest('[data-budget]');
    if (budget) {
      if (budget.dataset.budget !== state.budget) patchState({ budget: budget.dataset.budget });
      return;
    }
    const jump = target.closest('[data-stage-jump]');
    if (jump) {
      patchState({ level: Number(jump.dataset.stageJump) });
      const main = document.getElementById('main-scroll');
      if (main) main.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const mode = target.closest('[data-meta-mode]');
    if (mode) {
      metaMode = mode.dataset.metaMode;
      render();
      return;
    }
    const guide = target.closest('[data-guide-url]');
    if (guide) {
      api.openGuide(guide.dataset.guideUrl);
      return;
    }
    const action = target.closest('[data-action]');
    if (action) {
      if (action.dataset.action === 'reset-checks' && action instanceof HTMLButtonElement) {
        action.disabled = true;
        try {
          const result = await api.resetAdvisorProgress();
          if (result) state = result;
          render();
          showToast('Отметки выполненных задач сброшены.', 'success');
        } catch {
          action.disabled = false;
          showToast('Не удалось сбросить отметки.', 'error');
        }
      }
      if (action.dataset.action === 'refresh-meta' && action instanceof HTMLButtonElement) {
        action.disabled = true;
        action.classList.add('is-busy');
        try {
          const fresh = await api.refreshBuildMeta();
          if (fresh) meta = fresh;
          render();
          if (meta?.error) showToast('Не удалось обновить статистику: ' + meta.error, 'error');
          else showToast('Статистика poe.ninja обновлена.', 'success');
        } catch {
          action.disabled = false;
          action.classList.remove('is-busy');
          showToast('Не удалось обновить статистику.', 'error');
        }
      }
    }
  });

  // ─────────────────────────── подключение к main ───────────────────────────

  api.onAdvisorPrices((payload) => {
    if (!payload) return;
    if (payload.prices) prices = payload.prices;
    if (payload.rates) rates = payload.rates;
    if (payload.priceStatus) priceStatus = payload.priceStatus;
    if (loaded && isActiveView()) render();
  });
  api.onAdvisorMeta((fresh) => {
    if (!fresh) return;
    meta = fresh;
    if (meta.leagues?.length && !meta.leagues.some((l) => l.id === metaMode)) metaMode = meta.leagues[0].id;
    if (loaded && isActiveView()) render();
  });
  window.addEventListener('price-lens:view', (event) => {
    if (event.detail === 'advisor') {
      ensureLoaded().then(() => {
        if (loaded) render();
      });
    }
  });

  ensureLoaded();
})();
