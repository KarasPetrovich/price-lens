'use strict';

(() => {
  const api = window.priceLens;
  const root = document.getElementById('lab-app');
  if (!api || !root) return;

  // ─────────────────────────── состояние ───────────────────────────
  let payload = null; // { state, result, hasOptimizer }
  let catalog = null;
  let tree = null;
  let treeLoading = null;
  let loaded = false;
  let busy = false;
  let pendingPatch = null;
  let patchTimer = null;
  let prevMetrics = null;
  let lastDelta = null;

  let skillFilter = '';
  let skillScrollPending = true;
  const skillHayCache = new Map();
  let supportQuery = '';
  let pickerOpen = false;
  let treeQuery = '';
  let treeSearchResults = [];
  const treeView = { zoom: 1, panX: 0, panY: 0, hoverId: null, focusKey: null };
  let canvas = null;
  let tooltipEl = null;
  let dragging = null;
  let resizeObserver = null;

  const ICON = {
    spark: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 2.8 14.6 9.4 21.2 12l-6.6 2.6L12 21.2l-2.6-6.6L2.8 12l6.6-2.6L12 2.8Z" stroke="currentColor" stroke-width="1.55" stroke-linejoin="round"/></svg>',
    warn: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3.8 21 19.4H3L12 3.8Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M12 9v4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="16.5" r="1" fill="currentColor"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m5.5 12.5 4.2 4.2L18.8 7.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    minus: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 12h14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 7h14M9 7V4.8h6V7M7.2 7l.8 12h8l.8-12M10 10.8v5M14 10.8v5" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    pin: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M9 4h6l-1 5 3 3v2H7v-2l3-3-1-5Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M12 14v6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    down: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 4v13M7 12l5 5 5-5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 20h14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    reset: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M19.2 8.6A8 8 0 1 0 20 13M19.5 4.2v4.8h-4.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    gem: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3 20 11l-8 9.5L4 11l8-8Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
  };

  // Официальные русские названия классов и восхождений из выгрузки poe2db.tw/ru (1.0).
  const CLASS_RU = {
    Marauder: 'Дикарь', Witch: 'Ведьма', Ranger: 'Охотница', Duelist: 'Дуэлянт', Shadow: 'Тень', Templar: 'Жрец',
    Warrior: 'Воин', Sorceress: 'Чародейка', Huntress: 'Копейщица', Mercenary: 'Наёмник', Monk: 'Монах', Druid: 'Друид',
  };
  const ASC_RU = {
    Deadeye: 'Снайпер', Pathfinder: 'Следопыт', Amazon: 'Амазонка', 'Spirit Walker': 'Ходящая среди духов', Ritualist: 'Ритуалист',
    Titan: 'Титан', Warbringer: 'Вестник войны', 'Smith of Kitava': 'Кузнец Китавы', 'Master at Arms': 'Мастер оружия', Knight: 'Рыцарь',
    Tactician: 'Тактик', Witchhunter: 'Охотник на ведьм', 'Gemling Legionnaire': 'Легионер каменитов', Oracle: 'Оракул', Shaman: 'Шаман',
    Infernalist: 'Инферналист', 'Blood Mage': 'Маг крови', Lich: 'Лич', Stormweaver: 'Ткач бурь', Chronomancer: 'Хрономант',
    'Disciple of Varashta': 'Ученица Варашты', Assassin: 'Убийца', Infiltrator: 'Лазутчик', 'Martial Artist': 'Мастер боевых искусств',
    Invoker: 'Заклинатель стихий', 'Acolyte of Chayula': 'Служитель Чаюлы',
  };
  const KIND_LABEL = { spell: 'Чары', attack: 'Атака', minion: 'Приспешник', other: 'Умение' };
  // Внутренние теги PoB2 → русские подписи (для причин несовместимости поддержек).
  const TAG_RU = {
    spell: 'чары', attack: 'атака', melee: 'ближний бой', projectile: 'снаряд', area: 'область', duration: 'длится',
    fire: 'огонь', cold: 'холод', lightning: 'молния', chaos: 'хаос', physical: 'физический', elemental: 'стихийный',
    minion: 'приспешник', minions: 'приспешники', totem: 'тотем', totems: 'тотемы', trap: 'ловушка', mine: 'мина',
    curse: 'проклятие', warcry: 'боевой клич', channelling: 'непрерывное', channel: 'непрерывное', persistent: 'постоянное',
    aura: 'аура', banner: 'знамя', herald: 'вестник', trigger: 'активатор', travel: 'смещение', shapeshift: 'превращение',
    link: 'связь', meta: 'мета-камень', stance: 'стойка', strike: 'удар', slam: 'мощный удар', bow: 'лук', crossbow: 'самострел',
    spear: 'копьё', quarterstaff: 'посох', shield: 'щит', dagger: 'кинжал', wand: 'жезл', sceptre: 'скипетр',
    damageovertime: 'урон со временем', dot: 'урон со временем', duration_skill: 'длится', grants_active_skill: 'умение',
    hit: 'попадание', buff: 'усиление', triggered: 'вызывается срабатыванием', usedbyproxy: 'вызывается другим умением',
    createsminion: 'призывает приспешников', summonstotem: 'призывает тотем', crossbowskill: 'умение самострела',
    crossbowammoskill: 'умение самострела с боеприпасами', appliescurse: 'накладывает проклятие', mark: 'метка',
    generatescharges: 'создаёт заряды', projectilespeed: 'скорость снарядов', projectilenumber: 'количество снарядов',
    commandableminion: 'управляемый приспешник', usedbytotem: 'используется тотемом', chains: 'цепное умение',
    chain: 'цепное умение', cooldown: 'перезарядка', instant: 'мгновенное умение', hasusagecondition: 'условие применения',
    cannothavecooldown: 'без перезарядки', cannothaveusagecondition: 'без условия применения', generatesremnants: 'создаёт обломки',
    createsgroundeffect: 'эффект местности', createsfissure: 'трещина', icecrystal: 'ледяной кристалл', grenade: 'граната',
    hazard: 'опасная зона', offering: 'подношение', companion: 'спутник', wall: 'стена', storm: 'буря', degenonlyspelldamage: 'только урон чар со временем',
    singlelevelskill: 'умение одного уровня', skillgrantedbysupport: 'умение от поддержки', not: 'исключение',
  };
  const SLOT_LABEL = { weapon: 'Оружие', offhand: 'Левая рука', helmet: 'Шлем', body: 'Нагрудник', gloves: 'Перчатки', boots: 'Обувь', amulet: 'Амулет', ring1: 'Кольцо 1', ring2: 'Кольцо 2', belt: 'Пояс' };
  const DAMAGE_LABEL = { physical: 'физический', fire: 'огонь', cold: 'холод', lightning: 'молния', chaos: 'хаос' };
  const SEVERITY_LABEL = { critical: 'Критично', warning: 'Важно', info: 'Рекомендация' };

  // ─────────────────────────── утилиты ───────────────────────────
  function esc(value) {
    return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  const fInt = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
  const fDec = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
  const fTwo = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
  const fCompact = new Intl.NumberFormat('ru-RU', { notation: 'compact', maximumFractionDigits: 1 });
  function fmtInt(v) { return v == null || !Number.isFinite(Number(v)) ? '—' : fInt.format(Number(v)); }
  function fmtNum(v) { if (v == null || !Number.isFinite(Number(v))) return '—'; return Math.abs(Number(v)) < 10 ? fTwo.format(Number(v)) : fDec.format(Number(v)); }
  function fmtCompact(v) { return v == null || !Number.isFinite(Number(v)) ? '—' : fCompact.format(Number(v)); }
  function plural(n, one, few, many) {
    const m10 = Math.abs(n) % 10, m100 = Math.abs(n) % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
  }
  function signed(v, digits = 1) {
    if (v == null || !Number.isFinite(Number(v))) return '';
    const n = Number(v);
    const sign = n > 0 ? '+' : n < 0 ? '−' : '';
    const abs = Math.abs(n);
    return `${sign}${digits === 0 ? fmtInt(abs) : fmtDecWith(abs, digits)}`;
  }
  function fmtDecWith(v, digits) { return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: digits }).format(v); }
  function showToast(text, type = 'info') {
    const region = document.getElementById('toast-region');
    if (!region) return;
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.innerHTML = `${type === 'error' ? ICON.warn : type === 'success' ? ICON.check : ICON.spark}<span>${esc(text)}</span>`;
    region.appendChild(el);
    while (region.children.length > 4) region.firstElementChild.remove();
    setTimeout(() => { el.classList.add('is-leaving'); setTimeout(() => el.remove(), 220); }, type === 'error' ? 5200 : 3600);
  }
  function isActive() { return document.getElementById('view-lab')?.classList.contains('is-active'); }
  function setChip(text, state = '') {
    const chip = document.getElementById('lab-live-chip');
    if (!chip) return;
    chip.classList.remove('is-live', 'is-ready', 'is-error');
    if (state) chip.classList.add(state);
    const span = chip.querySelector('span');
    if (span) span.textContent = text;
  }
  const METRIC_KEYS = ['dps', 'pool', 'life', 'energyShield', 'mana', 'spirit', 'armour', 'evasion', 'fireResist', 'coldResist', 'lightningResist', 'chaosResist', 'str', 'dex', 'int', 'accuracy', 'hitChance', 'critChance'];

  // ─────────────────────────── загрузка ───────────────────────────
  function ensureTree() {
    if (tree) return Promise.resolve(tree);
    if (!treeLoading) {
      treeLoading = api.getLabTree().then((data) => { tree = data; return data; }).catch((error) => { treeLoading = null; throw error; });
    }
    return treeLoading;
  }

  async function load() {
    try {
      setChip('Локальный расчёт · загрузка…', 'is-live');
      const [lab, tr] = await Promise.all([api.getLab(), ensureTree()]);
      if (!lab || !lab.ok) throw new Error(lab?.message || 'Не удалось загрузить конфигуратор.');
      payload = lab;
      tree = tr;
      catalog = lab.catalog || (await api.getLab().then((p) => p.catalog));
      if (!catalog && payload.catalog) catalog = payload.catalog;
      skillHayCache.clear();
      skillScrollPending = true;
      loaded = true;
      prevMetrics = null;
      lastDelta = null;
      render();
      setChip('Локальный расчёт · актуально', 'is-ready');
      attachCanvas();
    } catch (error) {
      setChip('Ошибка загрузки', 'is-error');
      root.innerHTML = `<div class="lab-empty">${ICON.warn}<b>Не удалось загрузить конфигуратор</b><span>${esc(error?.message || error)}</span></div>`;
    }
  }

  // payload.catalog приходит только в ответе lab:get; в lab:update/ tree-action его нет — сохраняем.
  async function ensureLoaded() {
    if (loaded) return;
    await load();
  }

  async function applyEnvelope(envelope) {
    if (!envelope) return;
    if (!envelope.ok) {
      showToast(envelope.message || 'Не удалось пересчитать билд', 'error');
      return;
    }
    if (envelope.catalog) { catalog = envelope.catalog; skillHayCache.clear(); }
    const prev = payload?.result?.metrics || null;
    payload = { ...(payload || {}), ...envelope };
    if (prev) lastDelta = diffMetrics(prev, payload.result.metrics);
    prevMetrics = payload.result.metrics;
    render();
    setChip('Локальный расчёт · актуально', 'is-ready');
  }

  function diffMetrics(before, after) {
    const out = {};
    for (const key of METRIC_KEYS) {
      const a = Number(before[key]), b = Number(after[key]);
      if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
      const d = b - a;
      if (Math.abs(d) > 0.001) out[key] = { before: a, after: b, delta: d, percent: a !== 0 ? (d / Math.abs(a)) * 100 : null };
    }
    return out;
  }

  async function patch(partial) {
    if (!api) return;
    setChip('Пересчёт…', 'is-live');
    const envelope = await api.updateLab(partial);
    await applyEnvelope(envelope);
  }

  function schedulePatch(partial) {
    pendingPatch = { ...(pendingPatch || {}), ...partial };
    if (patchTimer) clearTimeout(patchTimer);
    patchTimer = setTimeout(async () => {
      patchTimer = null;
      const p = pendingPatch;
      pendingPatch = null;
      if (p) await patch(p);
    }, 110);
  }

  async function treeAction(action) {
    setChip('Пересчёт дерева…', 'is-live');
    const envelope = await api.labTreeAction(action);
    await applyEnvelope(envelope);
  }

  // ─────────────────────────── отрисовка ───────────────────────────
  function baselineDelta(key) {
    const d = payload?.result?.breakdown?.baselineDelta?.[key];
    return d || null;
  }
  function deltaBadge(key, deltaInfo, digits = 1, suffix = '') {
    const info = deltaInfo || baselineDelta(key);
    if (!info) return '';
    const d = info.delta;
    const good = d > 0;
    const text = ['fireResist', 'coldResist', 'lightningResist', 'chaosResist', 'hitChance'].includes(key)
      ? `${signed(d, digits)} п.п.`
      : info.percent != null && !['life', 'energyShield', 'pool', 'mana', 'spirit', 'armour', 'evasion', 'accuracy', 'str', 'dex', 'int'].includes(key)
        ? `${signed(info.percent, 1)}%`
        : `${signed(d, digits)}${suffix}`;
    return `<span class="lab-delta ${good ? 'is-up' : 'is-down'}" title="Было ${esc(fmtNum(info.before))}, стало ${esc(fmtNum(info.after))}">${good ? '▲' : '▼'} ${esc(text)}</span>`;
  }

  function metricCard(label, value, sub = '', key = null, digits = 0, extraClass = '') {
    return `<div class="lab-metric ${extraClass}"><div class="lab-metric-label">${esc(label)}</div><div class="lab-metric-value">${value}${key ? deltaBadge(key, null, digits) : ''}</div>${sub ? `<div class="lab-metric-sub">${sub}</div>` : ''}</div>`;
  }

  function renderToolbar() {
    const st = payload.state;
    const hasBaseline = Boolean(st.baseline?.metrics);
    return (
      `<div class="lab-toolbar lab-card">` +
      `<div class="lab-toolbar-name"><span class="lab-micro">НАЗВАНИЕ БИЛДА</span><input class="lab-input" id="lab-name" type="text" maxlength="80" value="${esc(st.name)}" aria-label="Название билда" /></div>` +
      `<div class="lab-toolbar-actions">` +
      (payload.hasOptimizer
        ? `<button class="btn btn-secondary btn-sm" type="button" data-action="import-optimizer">${ICON.down}<span>Взять из «Моего героя»</span></button>`
        : `<span class="lab-toolbar-hint" title="Импортируйте сборку в разделе «Мой герой»">PoB2-импорт появится после загрузки героя</span>`) +
      (hasBaseline
        ? `<button class="btn btn-secondary btn-sm is-pinned" type="button" data-action="clear-baseline">${ICON.pin}<span>Сбросить базу</span></button>`
        : `<button class="btn btn-secondary btn-sm" type="button" data-action="pin-baseline">${ICON.pin}<span>Зафиксировать базу</span></button>`) +
      `<button class="btn btn-secondary btn-sm" type="button" data-action="reset-lab">${ICON.reset}<span>Сбросить</span></button>` +
      `</div></div>`
    );
  }

  function renderCharacter() {
    const st = payload.state;
    const res = payload.result;
    const cls = catalog.classes.find((c) => c.id === st.className) || catalog.classes[0];
    const classOpts = catalog.classes.map((c) => `<option value="${esc(c.id)}"${c.id === st.className ? ' selected' : ''}>${esc(c.nameRu || ruClass(c.id))}</option>`).join('');
    const ascOpts = cls.ascendancies.map((a) => `<option value="${esc(a.id)}"${a.id === st.ascendancy ? ' selected' : ''}>${esc(a.nameRu || ruAsc(a.id))}</option>`).join('');
    const p = res.budget.passives;
    const a = res.budget.ascendancy;
    const pPct = Math.min(100, p.available > 0 ? (p.spent / Math.max(1, p.available)) * 100 : 0);
    return (
      `<section class="lab-card lab-section">` +
      `<div class="lab-card-head"><div><div class="lab-micro">ПЕРСОНАЖ</div><h3>Класс и уровень</h3></div></div>` +
      `<div class="lab-form-row"><label class="lab-field"><span>Класс</span><select class="lab-select" id="lab-class">${classOpts}</select></label>` +
      `<label class="lab-field"><span>Восхождение</span><select class="lab-select" id="lab-asc"${cls.ascendancies.length ? '' : ' disabled'}>${ascOpts || '<option value="">—</option>'}</select></label></div>` +
      `<div class="lab-field"><div class="lab-field-inline"><span>Уровень героя</span><b id="lab-level-view">${st.level}</b></div><input class="lab-range" id="lab-level" type="range" min="1" max="100" step="1" value="${st.level}" /></div>` +
      `<div class="lab-budget-line"><span>Пассивные очки</span><b class="${p.over ? 'is-bad' : ''}">${p.spent} / ${p.available}${p.over ? ` · перебор ${p.over}` : ''}</b></div>` +
      `<div class="lab-bar"><i data-bar="${pPct}" class="${p.over ? 'is-bad' : ''}"></i></div>` +
      `<div class="lab-budget-line"><span>Очки восхождения</span><b class="${a.over ? 'is-bad' : ''}">${a.spent} / ${a.available}${a.over ? ` · перебор ${a.over}` : ''}</b></div>` +
      `<div class="lab-bar"><i data-bar="${Math.min(100, a.available ? (a.spent / a.available) * 100 : 0)}" class="${a.over ? 'is-bad' : ''}"></i></div>` +
      `<p class="lab-note">Ориентир: пассивные очки = уровень − 1 + награды заданий (до 24), очки восхождения — 2 за испытание (25 / 45 / 65 / 80 ур.).</p>` +
      `</section>`
    );
  }

  // ─────────────────────────── игровая карточка умения ───────────────────────────
  function normRu(value) {
    return String(value ?? '').toLowerCase().replace(/ё/g, 'е');
  }
  function gemIconSrc(ru) {
    return ru && ru.icon ? `../../${ru.icon}` : '';
  }
  function tagRu(tag) {
    const key = String(tag || '').toLowerCase();
    if (!key || key === 'and' || key === 'or' || key === 'not') return '';
    return TAG_RU[key] || '';
  }
  function tagListRu(list, max = 3) {
    return (list || []).map(tagRu).filter(Boolean).slice(0, max).join(', ');
  }
  /** Подставляет значения из line.v вместо маркеров \u0001N\u0002 в текст строки стата. */
  function richText(template, values) {
    return esc(template).replace(/\u0001(\d+)\u0002/g, (m, index) => {
      const value = Array.isArray(values) ? values[Number(index)] : null;
      return value == null ? '' : `<span class="gem-val">${esc(value)}</span>`;
    });
  }

  /** Игровая подсказка камня (как окно умения в Path of Exile 2). */
  function renderGemTooltip(ru, opts = {}) {
    if (!ru) return '';
    const tags = (ru.tags || []).length
      ? `<div class="gem-tip-tags">${ru.tags.map((t) => `<span>${esc(t)}</span>`).join(', ')}</div>`
      : '';
    const props = (ru.props || []).map((p) => `<div class="gem-tip-prop">${esc(p.l)}: <span class="gem-tip-default">${esc(p.v)}</span></div>`).join('');
    const reqs = (ru.reqs || []).map((p) => `<div class="gem-tip-req">${esc(p.l)}: <span class="gem-tip-default">${esc(p.v)}</span></div>`).join('');
    const qualityTitle = ru.qualityTitle || 'Дополнительные эффекты от качества:';
    const blocks = (ru.blocks || []).map((b) => {
      const lines = (b.lines || []).map((line) => `<div class="gem-tip-mod">${richText(line.t, line.v)}</div>`).join('');
      const quality = (b.quality || []).length
        ? `<div class="gem-tip-quality"><div class="gem-tip-quality-title">${esc(qualityTitle)}</div>${b.quality.map((line) => `<div class="gem-tip-mod is-quality">${richText(line.t, line.v)}</div>`).join('')}</div>`
        : '';
      if (!lines && !quality) return '';
      const title = b.title ? `<div class="gem-tip-block-head"><span class="gem-tip-block-title">${esc(b.title)}</span></div>` : '';
      return `<section class="gem-tip-block">${title}${lines ? `<div class="gem-tip-mods">${lines}</div>` : ''}${quality}</section>`;
    }).join('');
    const hasProps = Boolean(tags || props || reqs);
    const icon = gemIconSrc(ru);
    return (
      `<article class="gem-tip${opts.compact ? ' is-compact' : ''}" aria-label="Игровое описание умения">` +
      `<div class="gem-tip-body">` +
      `<header class="gem-tip-head">` +
      (icon ? `<img class="gem-tip-icon" src="${esc(icon)}" alt="" width="46" height="46" decoding="async" />` : '') +
      `<div class="gem-tip-title"><div class="gem-tip-name">${esc(ru.name)}</div><div class="gem-tip-type">${esc(ru.type || '')}</div></div>` +
      `</header>` +
      `<div class="gem-tip-content">` +
      (hasProps ? `<div class="gem-tip-props">${tags}${props}${reqs}</div>` : '') +
      `<div class="gem-tip-sep" aria-hidden="true"></div>` +
      (ru.desc ? `<p class="gem-tip-desc">${esc(ru.desc)}</p>` : '') +
      blocks +
      (ru.note ? `<div class="gem-tip-sep" aria-hidden="true"></div><div class="gem-tip-note">${esc(ru.note)}</div>` : '') +
      `</div></div></article>`
    );
  }

  // ─────────────────────────── выбор навыка ───────────────────────────
  function skillHaystack(s) {
    if (!skillHayCache.has(s.id)) {
      const ru = s.ru || {};
      const text = normRu([
        s.nameRu, s.name, s.typeRu, s.tagString,
        ru.desc, ru.type,
        ...(ru.tags || []),
        ...(ru.props || []).map((p) => `${p.l} ${p.v}`),
      ].filter(Boolean).join(' '));
      skillHayCache.set(s.id, text);
    }
    return skillHayCache.get(s.id);
  }
  function skillRank(s, q) {
    const ruName = normRu(s.nameRu);
    const enName = normRu(s.name);
    if (ruName === q || enName === q) return 0;
    if (ruName.startsWith(q) || enName.startsWith(q)) return 1;
    if (ruName.includes(q) || enName.includes(q)) return 2;
    if (normRu(s.tagString).includes(q) || normRu(s.typeRu).includes(q)) return 3;
    return 4;
  }
  function filterSkills(query) {
    if (!catalog) return [];
    const q = normRu(query).trim();
    if (!q) return catalog.skills;
    const words = q.split(/\s+/).filter(Boolean);
    const out = catalog.skills.filter((s) => {
      const hay = skillHaystack(s);
      return words.every((w) => hay.includes(w));
    });
    out.sort((a, b) => skillRank(a, q) - skillRank(b, q));
    return out;
  }
  function skillRowHtml(s, currentId) {
    const icon = gemIconSrc(s.ru);
    const sub = [s.typeRu || KIND_LABEL[s.kind] || '', (s.tagsRu || []).slice(0, 3).join(', ')].filter(Boolean).join(' · ');
    const active = s.id === currentId;
    return (
      `<button class="lab-skill-row${active ? ' is-active' : ''}" type="button" role="option" aria-selected="${active ? 'true' : 'false'}" data-action="pick-skill" data-skill="${esc(s.id)}" title="${esc(s.name)}">` +
      (icon ? `<img src="${esc(icon)}" alt="" width="30" height="30" loading="lazy" decoding="async" />` : `<span class="lab-skill-row-ico">${ICON.gem}</span>`) +
      `<span class="lab-skill-row-main"><b>${esc(s.nameRu)}</b><em>${esc(sub)}</em></span>` +
      `</button>`
    );
  }
  function skillCountText(found) {
    return skillFilter.trim() ? `Найдено: ${found} из ${catalog.skills.length}` : `Все умения: ${catalog.skills.length}`;
  }
  function skillListHtml() {
    const filtered = filterSkills(skillFilter);
    return {
      filtered,
      html: filtered.length
        ? filtered.map((s) => skillRowHtml(s, payload.state.primarySkillId)).join('')
        : `<div class="lab-skill-empty">Ничего не найдено. Попробуйте «огненный шар», «холод», «призыв» или английское название.</div>`,
    };
  }
  function scrollSkillListToActive() {
    const list = document.getElementById('lab-skill-list');
    const active = list && list.querySelector('.lab-skill-row.is-active');
    if (!list || !active) return;
    const top = active.offsetTop;
    if (top < list.scrollTop || top + active.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = Math.max(0, top - Math.floor(list.clientHeight / 2) + Math.floor(active.offsetHeight / 2));
    }
  }
  function updateSkillListDom() {
    const list = document.getElementById('lab-skill-list');
    if (!list || !payload) return;
    const { filtered, html } = skillListHtml();
    list.innerHTML = html;
    const count = document.getElementById('lab-skill-count');
    if (count) count.textContent = skillCountText(filtered.length);
    list.scrollTop = 0;
    if (!skillFilter.trim()) scrollSkillListToActive();
  }
  function pickSkill(id) {
    if (!id || !payload || !catalog) return;
    const next = catalog.skills.find((s) => s.id === id);
    if (!next) return;
    const curInfo = payload.result.skill;
    const patchObj = { primarySkillId: id };
    if (!curInfo || curInfo.id !== next.id) {
      patchObj.gemLevel = Math.min(payload.state.gemLevel, next.maxLevel);
      const prevTags = new Set(payload.result.skill?.tags || []);
      const nextTags = new Set(next.tags || []);
      patchObj.supports = (payload.state.supports || []).filter((sid) => {
        const s = catalog.supports.find((x) => x.id === sid);
        if (!s) return false;
        const okPrev = ((s.excludeTypes || []).every((x) => !prevTags.has(x))) && (!(s.reqTypes || []).length || s.reqTypes.some((x) => prevTags.has(x)));
        const okNext = ((s.excludeTypes || []).every((x) => !nextTags.has(x))) && (!(s.reqTypes || []).length || s.reqTypes.some((x) => nextTags.has(x)));
        return !okPrev || okNext;
      });
    }
    skillScrollPending = true;
    patch(patchObj);
  }

  function renderSkill() {
    const st = payload.state;
    const res = payload.result;
    const skillInfo = res.skill;
    const catSkill = skillInfo ? catalog.skills.find((s) => s.id === skillInfo.id) : null;
    const ru = catSkill?.ru || null;
    const { filtered, html: listHtml } = skillListHtml();
    const reqParts = [];
    if (skillInfo?.req?.str) reqParts.push(`${skillInfo.req.str} силы`);
    if (skillInfo?.req?.dex) reqParts.push(`${skillInfo.req.dex} ловкости`);
    if (skillInfo?.req?.int) reqParts.push(`${skillInfo.req.int} интеллекта`);
    return (
      `<section class="lab-card lab-section lab-skill-hero">` +
      `<div class="lab-skill-controls">` +
        `<div class="lab-card-head"><div><div class="lab-micro">ОСНОВНОЙ НАВЫК</div><h3>Камень и его уровень</h3></div><div class="lab-icon-badge">${ICON.gem}</div></div>` +
        `<label class="lab-field"><span>Поиск умения</span><input class="lab-input" id="lab-skill-search" type="search" placeholder="Например, «Огненный шар» или Fireball" value="${esc(skillFilter)}" autocomplete="off" /></label>` +
        `<div class="lab-skill-picker">` +
          `<div class="lab-skill-list" id="lab-skill-list" role="listbox" aria-label="Умения Path of Exile 2">${listHtml}</div>` +
          `<div class="lab-skill-count" id="lab-skill-count">${esc(skillCountText(filtered.length))}</div>` +
        `</div>` +
        `<div class="lab-form-row"><label class="lab-field"><span>Уровень камня: <b id="lab-gem-level-view">${st.gemLevel}</b>${skillInfo ? ` / ${skillInfo.naturalMaxLevel}` : ''}</span><input class="lab-range" id="lab-gem-level" type="range" min="1" max="${skillInfo ? skillInfo.maxLevel : 20}" value="${st.gemLevel}" /></label>` +
        `<label class="lab-field"><span>Качество: <b id="lab-gem-quality-view">${st.gemQuality}%</b></span><input class="lab-range" id="lab-gem-quality" type="range" min="0" max="20" value="${st.gemQuality}" /></label></div>` +
        (skillInfo ? `<div class="lab-kv"><div><span>Требует уровень</span><b class="${skillInfo.levelOk ? '' : 'is-bad'}">${skillInfo.requiredLevel ?? '—'}</b></div><div><span>Доступно на ур. ${st.level}</span><b>${skillInfo.maxLevelForCharacter}</b></div><div><span>Стоимость маны</span><b>${skillInfo.manaCost != null ? `${fmtNum(skillInfo.manaCost)}${skillInfo.manaCostIsPerMinute ? '/мин' : ''}` : '—'}</b></div><div><span>Атрибуты (оценка)</span><b class="${reqParts.length ? '' : 'is-muted'}">${reqParts.length ? esc(reqParts.join(', ')) : '—'}</b></div></div>` : '') +
        (skillInfo && !skillInfo.levelOk ? `<div class="lab-inline-warn">${ICON.warn}<span>Камень ${skillInfo.level} ур. требует уровень героя ${skillInfo.requiredLevel}</span></div>` : '') +
      `</div>` +
      `<div class="lab-skill-stage">` +
        (ru
          ? renderGemTooltip(ru)
          : `<div class="gem-tip gem-tip-empty"><b>${esc(skillInfo?.name || 'Умение')}</b><span>Нет русской игровой карточки для этого умения.</span></div>`) +
        `<p class="lab-skill-stage-note">Подсказка камня как в игре · официальная русская локализация Path of Exile 2 (poe2db.tw/ru) · значения показаны диапазоном для уровней камня</p>` +
      `</div>` +
      `</section>`
    );
  }

  function renderSupports() {
    const st = payload.state;
    const res = payload.result;
    const catSupports = new Map(catalog.supports.map((s) => [s.id, s]));
    const chosen = res.supports || [];
    const q = normRu(supportQuery).trim();
    let picker = '';
    if (pickerOpen && st.supports.length < 5) {
      const used = new Set(st.supports);
      const skillTags = new Set(res.skill?.tags || []);
      const words = q.split(/\s+/).filter(Boolean);
      const rows = [];
      for (const s of catalog.supports) {
        if (used.has(s.id)) continue;
        const nameRu = s.nameRu || s.name;
        const descRu = s.ru?.desc || s.description || '';
        if (words.length) {
          const hay = normRu([nameRu, s.name, descRu, s.description].filter(Boolean).join(' '));
          if (!words.every((w) => hay.includes(w))) continue;
        }
        let compat = true;
        let reason = '';
        if ((s.excludeTypes || []).some((t) => skillTags.has(t))) { compat = false; reason = `исключение: ${tagListRu(s.excludeTypes) || 'не подходит этому типу умений'}`; }
        else if ((s.reqTypes || []).length && !s.reqTypes.some((t) => skillTags.has(t))) { compat = false; reason = `нужен тег: ${tagListRu(s.reqTypes) || 'другой тип умения'}`; }
        rows.push({ s, nameRu, descRu, compat, reason });
        if (rows.length >= 80) break;
      }
      picker = (
        `<div class="lab-picker">` +
        `<input class="lab-input" id="lab-support-search" type="search" placeholder="Поиск поддержки по названию или описанию…" value="${esc(supportQuery)}" autocomplete="off" />` +
        `<div class="lab-picker-list">` +
        (rows.length
          ? rows.map(({ s, nameRu, descRu, compat, reason }) => `<button class="lab-picker-row${compat ? '' : ' is-disabled'}" type="button" data-action="add-support" data-support="${esc(s.id)}"${compat ? '' : ' disabled'} title="${esc(s.name)}"><span class="lab-picker-name">${esc(nameRu)}${s.tier ? `<i>ранг ${s.tier}</i>` : ''}</span><span class="lab-picker-desc">${esc(compat ? descRu.slice(0, 150) : 'Не подходит: ' + reason)}</span></button>`).join('')
          : `<div class="lab-picker-empty">${q ? 'Ничего не найдено' : 'Все поддержки уже выбраны'}</div>`) +
        `</div></div>`
      );
    }
    return (
      `<section class="lab-card lab-section">` +
      `<div class="lab-card-head"><div><div class="lab-micro">ПОДДЕРЖКИ</div><h3>Связка основного навыка <small>${chosen.length} / 5</small></h3></div>` +
      (st.supports.length < 5 ? `<button class="btn btn-secondary btn-sm" type="button" data-action="toggle-picker">${pickerOpen ? 'Скрыть' : 'Добавить'}</button>` : '') +
      `</div>` +
      (chosen.length
        ? `<div class="lab-support-list">` + chosen.map((s) => {
            const raw = catSupports.get(s.id) || {};
            const ru = raw.ru || null;
            return (
              `<div class="lab-support${s.compatible ? '' : ' is-bad'}">` +
              `<div class="lab-support-head"><b>${esc(s.name)}</b><button class="lab-x" type="button" data-action="remove-support" data-support="${esc(s.id)}" aria-label="Убрать поддержку">×</button></div>` +
              (s.description ? `<p class="lab-support-desc">${esc(s.description)}</p>` : '') +
              (s.compatible
                ? (s.applied.length ? `<div class="lab-support-effects">${s.applied.slice(0, 4).map((e) => `<span>${esc(e)}</span>`).join('')}</div>` : `<div class="lab-support-note">Эффект не учтён в упрощённой модели DPS (условие или особый тип урона).</div>`)
                : `<div class="lab-support-note is-bad">Не подходит умению: ${esc(s.reason)}</div>`) +
              (s.ignored.length && s.compatible ? `<details class="lab-support-more"><summary>Прочие статы: ${s.ignored.length}</summary><div>${s.ignored.slice(0, 10).map((x) => `<code>${esc(x)}</code>`).join('')}</div></details>` : '') +
              (ru ? `<details class="lab-support-game"><summary>Описание камня как в игре</summary>${renderGemTooltip(ru, { compact: true })}</details>` : '') +
              `</div>`
            );
          }).join('') + `</div>`
        : `<p class="lab-empty-note">Поддержки не выбраны. Добавьте 4–5 совместимых поддержек — конфигуратор покажет, какие дают наибольший прирост DPS.</p>`) +
      picker +
      `</section>`
    );
  }

  function renderGear() {
    const gear = payload.state.gear || [];
    const items = payload.result.breakdown.items || [];
    return (
      `<section class="lab-card lab-section">` +
      `<div class="lab-card-head"><div><div class="lab-micro">ЭКИПИРОВКА</div><h3>Надетые предметы <small>${gear.length}</small></h3></div></div>` +
      (gear.length
        ? `<div class="lab-gear-list">` + gear.map((g) => {
            const acc = items.find((i) => i.slot === g.slot) || {};
            const def = acc.defence || {};
            const defParts = [];
            if (def.armour) defParts.push(`броня ${fmtInt(def.armour)}`);
            if (def.evasion) defParts.push(`уклонение ${fmtInt(def.evasion)}`);
            if (def.es) defParts.push(`ЭЩ ${fmtInt(def.es)}`);
            if (acc.weapon) defParts.push(`физ. ${fmtNum(acc.weapon.types?.physical?.min || 0)}–${fmtNum(acc.weapon.types?.physical?.max || 0)} · ${fmtNum(acc.weapon.aps)}/с · крит ${fmtNum(acc.weapon.crit)}%`);
            const lines = (g.lines?.implicits || []).length + (g.lines?.explicits || []).length;
            return (
              `<div class="lab-gear-row"><div class="lab-gear-slot">${esc(SLOT_LABEL[g.slot] || g.slot)}</div>` +
              `<div class="lab-gear-main"><b>${esc(g.name)}</b><span>${esc(g.baseName)}${g.quality ? ` · качество ${g.quality}%` : ''}${defParts.length ? ' · ' + esc(defParts.join(', ')) : ''}</span>` +
              (lines ? `<em>${lines} ${plural(lines, 'строка', 'строки', 'строк')} модов${g.baseId && !g.name.startsWith('Crafted') ? ' (база без модов PoB)' : ''}</em>` : `<em>без модов — учитывается только база</em>`) +
              `</div><button class="lab-x" type="button" data-action="remove-gear" data-slot="${esc(g.slot)}" aria-label="Снять предмет">×</button></div>`
            );
          }).join('') + `</div>`
        : `<p class="lab-empty-note">Экипировка не надета. Откройте <b>«Конфигуратор крафта»</b>, скрафтите предмет и нажмите «Примерить в билде» — он появится здесь и сразу повлияет на характеристики. Или импортируйте героя из PoB2 (переносятся базы и названия предметов).</p>`) +
      `</section>`
    );
  }

  function renderMetrics() {
    const res = payload.result;
    const m = res.metrics;
    const dps = res.dps;
    const dpsValue = m.dps != null ? fmtCompact(m.dps) : '—';
    const dpsSub = m.dps != null
      ? `${fmtInt(m.dps)} DPS · ${dps.kind === 'spell' ? 'чары' : 'атака'} · ${fmtNum(dps.rate)}/с${dps.kind === 'attack' ? ` · попадание ${fmtNum(dps.hitChance)}%` : ''}`
      : esc(dps.reason || 'Выберите умение с прямым уроном');
    const regen = `Реген: ${fmtNum(res.breakdown.lifeRegen)} жизн./с · ${fmtNum(res.breakdown.manaRegen)} маны/с`;
    return (
      `<section class="lab-metrics-grid">` +
      metricCard('DPS основного навыка', dpsValue, dpsSub, 'dps', 0, 'is-primary') +
      metricCard('Жизнь', fmtInt(m.life), deltaText('life'), 'life') +
      metricCard('Энергощит', fmtInt(m.energyShield), deltaText('energyShield'), 'energyShield') +
      metricCard('Пул жизнь + ЭЩ', fmtInt(m.pool), deltaText('pool'), 'pool') +
      metricCard('Броня', fmtInt(m.armour), deltaText('armour'), 'armour', 0) +
      metricCard('Уклонение', fmtInt(m.evasion), deltaText('evasion'), 'evasion', 0, 'is-warm') +
      metricCard('Мана', fmtInt(m.mana), deltaText('mana'), 'mana') +
      metricCard('Дух', fmtInt(m.spirit), deltaText('spirit'), 'spirit') +
      metricCard('Сила / Ловкость / Интеллект', `${fmtInt(m.str)} / ${fmtInt(m.dex)} / ${fmtInt(m.int)}`, `Точность ${fmtInt(m.accuracy)}${m.hitChance != null && m.hitChance < 100 ? ` · попадание ${fmtNum(m.hitChance)}%` : ''}`) +
      metricCard('Критический удар', `${fmtNum(m.critChance)}%`, `Множитель ×${fmtNum(m.critMultiplier)} · реген ${fmtNum(res.breakdown.lifeRegen)}/с`, 'critChance', 1) +
      `</section>`
    );
  }
  function deltaText() { return ''; }

  function renderResists() {
    const res = payload.result;
    const rows = res.resistances.map((r) => {
      const pct = Math.max(0, Math.min(100, ((r.value + 80) / 160) * 100));
      const shown = Math.min(r.target, Math.max(-80, r.value));
      const shownPct = Math.max(0, Math.min(100, ((shown + 80) / 160) * 100));
      return (
        `<div class="lab-resist-row is-${r.status}">` +
        `<div class="lab-resist-top"><span>${esc(r.label)}</span><b>${fmtNum(r.value)}%${r.deficit > 0 ? ` <em>−${fmtNum(r.deficit)} до ${r.target}%</em>` : ''}</b></div>` +
        `<div class="lab-resist-bar"><i class="is-capped" data-bar="${shownPct}"></i><i class="is-raw" data-bar="${pct}"></i><span class="lab-resist-target" data-left="${((r.target + 80) / 160) * 100}"></span></div>` +
        `</div>`
      );
    }).join('');
    return (
      `<section class="lab-card lab-section lab-resists">` +
      `<div class="lab-card-head"><div><div class="lab-micro">ЗАЩИТА</div><h3>Сопротивления</h3></div><span class="lab-chip-soft">штраф сложности ${res.breakdown.resistPenalty}% · кап ${res.breakdown.maxResist}%</span></div>` +
      `<div class="lab-resist-grid">${rows}</div>` +
      `</section>`
    );
  }

  function renderWarnings() {
    const res = payload.result;
    const warns = res.warnings || [];
    return (
      `<section class="lab-card lab-section">` +
      `<div class="lab-card-head"><div><div class="lab-micro">ДИАГНОСТИКА И ПЛАН</div><h3>Что улучшить в первую очередь</h3></div><span class="lab-chip-soft">${warns.length} ${plural(warns.length, 'пункт', 'пункта', 'пунктов')}</span></div>` +
      (warns.length
        ? `<div class="lab-warn-list">` + warns.map((w) => (
            `<div class="lab-warn is-${w.severity}"><div class="lab-warn-sev">${esc(SEVERITY_LABEL[w.severity] || w.severity)}</div><div class="lab-warn-body"><b>${esc(w.title)}</b><span>${esc(w.detail)}</span><em>${esc(w.action)}</em></div></div>`
          )).join('') + `</div>`
        : `<p class="lab-empty-note">Явных узких мест по базовым порогам нет — экспериментируйте с узлами и поддержками.</p>`) +
      `</section>`
    );
  }

  function renderRecommendations() {
    const res = payload.result;
    const rec = res.recommendations || { nodes: [], ascendancyNodes: [], supports: [] };
    const allocated = new Set(payload.state.allocatedNodes || []);
    const nodeRows = rec.nodes.map((n) => {
      const deltas = [];
      if (n.dpsGain > 0.05) deltas.push(`<span class="is-up">DPS +${fmtNum(n.dpsGain)}%</span>`);
      if (n.poolDelta) deltas.push(`<span class="${n.poolDelta > 0 ? 'is-up' : 'is-down'}">пул ${signed(n.poolDelta, 0)}</span>`);
      if (n.resistGained > 0) deltas.push(`<span class="is-up">резисты +${fmtNum(n.resistGained)} п.п.</span>`);
      return `<div class="lab-rec-row"><div class="lab-rec-main"><b>${esc(n.name)}</b><span>${esc((n.stats || []).join(' · ').slice(0, 150))}</span><div class="lab-rec-deltas">${deltas.join('')}</div></div><button class="btn btn-secondary btn-sm" type="button" data-action="allocate" data-node="${n.id}"${allocated.has(n.id) ? ' disabled' : ''}>Взять</button></div>`;
    }).join('');
    const ascRows = rec.ascendancyNodes.map((n) => {
      const deltas = [];
      if (n.dpsGain > 0.05) deltas.push(`<span class="is-up">DPS +${fmtNum(n.dpsGain)}%</span>`);
      if (n.poolDelta) deltas.push(`<span class="${n.poolDelta > 0 ? 'is-up' : 'is-down'}">пул ${signed(n.poolDelta, 0)}</span>`);
      if (n.resistGained > 0) deltas.push(`<span class="is-up">резисты +${fmtNum(n.resistGained)} п.п.</span>`);
      return `<div class="lab-rec-row"><div class="lab-rec-main"><b>${esc(n.name)}</b><span>${esc((n.stats || []).join(' · ').slice(0, 150))}</span><div class="lab-rec-deltas"><span class="lab-tag lab-tag-asc">восхождение</span>${deltas.join('')}</div></div><button class="btn btn-secondary btn-sm" type="button" data-action="allocate" data-node="${n.id}"${allocated.has(n.id) ? ' disabled' : ''}>Взять</button></div>`;
    }).join('');
    const supRows = rec.supports.map((s) => (
      `<div class="lab-rec-row"><div class="lab-rec-main"><b>${esc(s.name)}</b><span>${esc((s.applied || []).slice(0, 2).join(' · ') || (s.tier ? `тир ${s.tier}` : ''))}</span><div class="lab-rec-deltas"><span class="is-up">DPS +${fmtNum(s.gain)}%</span></div></div><button class="btn btn-secondary btn-sm" type="button" data-action="add-support" data-support="${esc(s.id)}">Добавить</button></div>`
    )).join('');
    return (
      `<section class="lab-card lab-section">` +
      `<div class="lab-card-head"><div><div class="lab-micro">ЧТО ВЗЯТЬ СЛЕДУЮЩИМ</div><h3>Рекомендации по сборке</h3></div></div>` +
      `<div class="lab-rec-cols">` +
      `<div class="lab-rec-col"><h4>Пассивные узлы <small>по приросту DPS, пула и резистов</small></h4>${nodeRows || '<p class="lab-empty-note">Нет подходящих узлов: все ключевые узлы с распознанными статами уже взяты.</p>'}</div>` +
      `<div class="lab-rec-col"><h4>Восхождение${payload.state.ascendancy ? ` · ${esc(ruAsc(payload.state.ascendancy))}` : ''}</h4>${ascRows || '<p class="lab-empty-note">Выберите восхождение и выделите его узлы на карте дерева.</p>'}` +
      `<h4 class="lab-rec-subhead">Поддержки <small>прирост DPS к текущей связке</small></h4>${supRows || '<p class="lab-empty-note">Связка заполнена (5 поддержек) или для текущего навыка нет поддержек с ненулевым эффектом в модели.</p>'}</div>` +
      `</div>` +
      `</section>`
    );
  }

  function stagePlan() {
    const st = payload.state;
    const res = payload.result;
    const skill = res.skill;
    const catSkill = skill ? catalog.skills.find((s) => s.id === skill.id) : null;
    const gemLevelAt = (characterLevel) => {
      if (!skill) return 1;
      const naturalMax = skill.naturalMaxLevel || 20;
      if (catSkill && Array.isArray(catSkill.levelReqs)) {
        return catSkill.levelReqs.reduce((best, req, index) => (index + 1 <= naturalMax && typeof req === 'number' && req <= characterLevel ? index + 1 : best), 1);
      }
      return Math.min(skill.maxLevelForCharacter || 1, naturalMax);
    };
    const gemAt = (lvl) => gemLevelAt(lvl);
    const stages = [
      { from: 1, to: 20, title: '1–20 · Кампания, начало', text: `Возьмите основной навык и 2–3 поддержки из списка выше. К 20 уровню камень «${skill?.name || 'навык'}» можно поднять до ${gemAt(20)} ур. — следите за требованием уровня и атрибутов. Резисты добирайте с первых предметов.` },
      { from: 21, to: 40, title: '21–40 · Акт 2–3', text: `На ~25 уровне доступно первое восхождение (2 очка) — выберите узлы восхождения из рекомендаций. Держите 3–4 поддержки и кап стихийных резистов 75% с учётом штрафа сложности.` },
      { from: 41, to: 60, title: '41–60 · Вторая половина кампании', text: `Второе испытание (~45 ур.) даёт ещё 2 очка восхождения. Следите за пулом жизни/ЭЩ и маной: стоимость навыка растёт с уровнем камня. Целевой уровень камня к 60 — ${skill ? gemLevelAt(60) : '—'}.` },
      { from: 61, to: 80, title: '61–80 · Ранний эндгейм', text: `Третье испытание (~65 ур.) — 6 очков восхождения, к 80 ур. доступны все 8. На 65+ штраф сопротивлений достигает −60%: без капа резистов герой будет получать в разы больше урона. Стремитесь к пулу 1800+ и 100% шансу попадания для атак.` },
      { from: 81, to: 100, title: '81–100 · Эндгейм и апгрейды', text: `Основной камень — 20 ур., качество 20%+. Каждый апгрейд проверяйте по дельтам: зафиксируйте базу, примерьте предмет из крафта или новый узел и сравните DPS и пул.` },
    ];
    const cur = st.level;
    return (
      `<section class="lab-card lab-section">` +
      `<div class="lab-card-head"><div><div class="lab-micro">ПЛАН ПРОКАЧКИ</div><h3>Этапы развития героя</h3></div><span class="lab-chip-soft">сейчас ${cur} ур.</span></div>` +
      `<div class="lab-stages">` + stages.map((s) => `<div class="lab-stage${cur >= s.from && cur <= s.to ? ' is-current' : cur > s.to ? ' is-done' : ''}"><b>${esc(s.title)}</b><span>${esc(s.text)}</span></div>`).join('') + `</div>` +
      `</section>`
    );
  }

  function renderUnhandled() {
    const list = payload.result.unhandled || [];
    if (!list.length) return '';
    return (
      `<section class="lab-card lab-section">` +
      `<details class="lab-unhandled"><summary><span class="lab-micro">НЕ УЧТЕНО В УПРОЩЁННОЙ МОДЕЛИ</span><b>${list.length} ${plural(list.length, 'строка', 'строки', 'строк')}</b><em>условные моды, DoT, пробитие и прочие эффекты</em></summary>` +
      `<div class="lab-unhandled-list">` + list.slice(0, 80).map((u) => `<div><code>${esc(u.text)}</code><span>${esc((u.sources || []).join(', '))}${u.count > 1 ? ` ×${u.count}` : ''}</span></div>`).join('') + `</div></details>` +
      `</section>`
    );
  }

  // ─────────────────────────── дерево пассивов ───────────────────────────
  function nodeFlag(node, flag) { return Boolean(node.f & flag); }
  function nodeKind(node) {
    if (nodeFlag(node, 2)) return 'keystone';
    if (nodeFlag(node, 1)) return 'notable';
    if (nodeFlag(node, 4)) return 'attribute';
    if (nodeFlag(node, 8)) return 'jewel';
    if (nodeFlag(node, 16)) return 'ascStart';
    if (nodeFlag(node, 32)) return 'classStart';
    if (nodeFlag(node, 64)) return 'mastery';
    return 'small';
  }
  function nodeSelectable(node) {
    if (!node) return false;
    if (node.f & (64 | 128 | 8)) return false;
    if (node.f & (16 | 32)) return false;
    return true;
  }
  function nodeAllowed(node, state) {
    if (!node) return false;
    if (node.f & 128) return false;
    if (node.a && node.a !== state.ascendancy) return false;
    // Узлы без единой связи (татуировки, дары предметов и т. п.) на дереве не показываем:
    // в игре они не являются частью карты пассивов и не выделяются.
    if (!(node.f & (16 | 32))) {
      const adj = buildAdjacency().get(node.i);
      if (!adj || !adj.length) return false;
    }
    return true;
  }
  function nodeStatTexts(node, state) {
    if (node.f & 4) {
      const choice = state.attributeChoices?.[node.i] || 'strength';
      const opt = (node.o || []).find((o) => o.n.toLowerCase() === choice) || (node.o || [])[0];
      return opt ? opt.s : node.s || [];
    }
    if (node.o && node.o.length) {
      const idx = Math.max(0, Math.min(node.o.length - 1, Number(state.multiChoices?.[node.i]) || 0));
      return node.o[idx]?.s || [];
    }
    return node.s || [];
  }
  function ruNodeName(node) {
    if (node && (node.f & 32)) {
      const names = (node.cs || []).map(ruClass).join(' · ');
      if (names) return names;
    }
    return (node && (node.nr || node.n)) || 'Узел';
  }
  function ruAsc(id) {
    return (tree && tree.ru && tree.ru.ascNames && tree.ru.ascNames[id]) || ASC_RU[id] || id;
  }
  function ruClass(id) {
    return (tree && tree.ru && tree.ru.classNames && tree.ru.classNames[id]) || CLASS_RU[id] || id;
  }
  /** Русские статы узла с учётом выбранных опций (английские остаются для расчётов). */
  function nodeRuStats(node, state) {
    if (!node) return [];
    if (node.f & 4) {
      const choice = state.attributeChoices?.[node.i] || 'strength';
      const idx = Math.max(0, (node.o || []).findIndex((o) => o.n.toLowerCase() === choice));
      const opt = (node.or || [])[idx] || (node.or || [])[0];
      return (opt && opt.s) || node.sr || node.s || [];
    }
    if (node.or && node.or.length) {
      const idx = Math.max(0, Math.min(node.or.length - 1, Number(state.multiChoices?.[node.i]) || 0));
      return node.or[idx]?.s || node.sr || [];
    }
    return node.sr || node.s || [];
  }
  function nodeTypeLabel(node) {
    const kind = nodeKind(node);
    if (kind === 'ascStart') return `Старт восхождения${node.a ? ` · ${ruAsc(node.a)}` : ''}`;
    if (kind === 'classStart') return 'Старт класса';
    if (node.a) return `Восхождение · ${ruAsc(node.a)}`;
    if (kind === 'keystone') return 'Ключевой узел';
    if (kind === 'notable') return 'Ключевой пассив';
    if (kind === 'attribute') return 'Характеристика';
    if (kind === 'jewel') return 'Гнездо для самоцвета';
    if (kind === 'mastery') return 'Мастерство';
    return 'Пассив';
  }
  function startIdsFor(state) {
    const set = new Set();
    const cls = catalog.classes.find((c) => c.id === state.className);
    if (cls?.startNode) set.add(cls.startNode);
    if (state.ascendancy) {
      const asc = cls?.ascendancies.find((a) => a.id === state.ascendancy);
      if (asc?.startNode) set.add(asc.startNode);
    }
    return set;
  }

  // Мягкий поиск по-русски: «сопротивление огню» находит «к сопротивлению огню»,
  // «жизнь» — «здоровье», «энергощит» — «энергетический щит» и т. п.
  const SEARCH_SYNONYM_GROUPS = [
    ['жизн', 'здоров'],
    ['здоров', 'жизн'],
    ['энергощ', 'энерг'],
    ['энергетическ', 'энерг'],
    ['атрибут', 'характерист'],
    ['характерист', 'атрибут'],
    ['сопротивлен', 'резист'],
    ['резист', 'сопротивлен'],
  ];
  function searchNormalize(text) {
    return String(text ?? '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9+%./-]+/g, ' ').trim();
  }
  function searchStem(token) {
    if (token.length >= 8) return token.slice(0, -2);
    if (token.length >= 4) return token.slice(0, -1);
    return token;
  }
  function searchAlternatives(token) {
    const alts = new Set([token, searchStem(token)]);
    for (const [from, to] of SEARCH_SYNONYM_GROUPS) {
      if (token.startsWith(from) || from.startsWith(token)) alts.add(to);
    }
    return [...alts];
  }
  function searchMatches(text, tokens) {
    const normalized = searchNormalize(text);
    if (!normalized) return false;
    const words = normalized.split(/\s+/).filter(Boolean);
    return tokens.every((token) => searchAlternatives(token).some((alt) => normalized.includes(alt) || words.some((w) => w.startsWith(alt) || w.includes(alt))));
  }

  function updateTreeSearch() {
    const q = searchNormalize(treeQuery);
    if (!q || !tree || !payload) {
      treeSearchResults = [];
      const stale = root.querySelector('.lab-tree-results');
      if (stale) stale.remove();
      if (canvas) drawTree();
      return;
    }
    const tokens = q.split(/\s+/).filter(Boolean);
    const st = payload.state;
    const out = [];
    for (const node of Object.values(tree.nodes)) {
      if (!nodeAllowed(node, st)) continue;
      if (node.f & (64 | 128 | 32 | 16)) continue; // мастерства, скрытые choice-узлы и старты не ищем
      const kind = nodeKind(node);
      if (kind === 'small' && !(node.f & 4)) continue;
      const nameHit = searchMatches(`${node.nr || ''} ${node.n || ''}`, tokens);
      const stats = nodeRuStats(node, st);
      const statHit = searchMatches([...stats, ...nodeStatTexts(node, st)].join(' '), tokens);
      if (!nameHit && !statHit) continue;
      out.push({ node, stats, weight: (nodeFlag(node, 1) ? 2 : 0) + (nodeFlag(node, 2) ? 2 : 0) + (nameHit ? 3 : 0) });
      if (out.length > 600) break;
    }
    out.sort((a, b) => b.weight - a.weight || ruNodeName(a.node).localeCompare(ruNodeName(b.node), 'ru'));
    treeSearchResults = out.slice(0, 18);
    const holder = root.querySelector('.lab-tree-results');
    // Перерисовка только результатов поиска, без полного render(), чтобы не терять фокус поля.
    const resultsHtml = treeSearchResults.length
      ? `<div class="lab-tree-results">${treeSearchResults.map((r) => `<div class="lab-tree-result"><div><b>${esc(ruNodeName(r.node))}</b><span>${esc((r.stats || []).join(' · ').slice(0, 150))}</span></div><button class="btn btn-secondary btn-sm" type="button" data-action="${st.allocatedNodes.includes(r.node.i) ? 'deallocate' : 'allocate'}" data-node="${r.node.i}">${st.allocatedNodes.includes(r.node.i) ? 'Снять' : 'Взять'}</button></div>`).join('')}</div>`
      : '';
    if (holder) holder.outerHTML = resultsHtml || '<div class="lab-tree-results is-empty">Совпадений нет</div>';
    else {
      const searchRow = root.querySelector('.lab-tree-search-row');
      if (searchRow) searchRow.insertAdjacentHTML('afterend', resultsHtml || '<div class="lab-tree-results is-empty">Совпадений нет</div>');
    }
    if (canvas) drawTree();
  }

  function renderTreePanel() {
    const st = payload.state;
    const res = payload.result;
    const startIds = startIdsFor(st);
    const allocated = new Set(st.allocatedNodes || []);
    const chosen = [...allocated].filter((id) => tree.nodes[id]).map((id) => ({ node: tree.nodes[id], stats: nodeRuStats(tree.nodes[id], st) }));
    chosen.sort((a, b) => (b.node.f & 1 ? 1 : 0) - (a.node.f & 1 ? 1 : 0) || (b.node.f & 2 ? 1 : 0) - (a.node.f & 2 ? 1 : 0) || Number(b.node.a ? 1 : 0) - Number(a.node.a ? 1 : 0) || ruNodeName(a.node).localeCompare(ruNodeName(b.node), 'ru'));
    const listHtml = chosen.length
      ? chosen.map(({ node, stats }) => {
          const kind = nodeKind(node);
          let extra = '';
          if (node.f & 4) {
            const val = st.attributeChoices?.[node.i] || 'strength';
            const opts = node.o || [];
            // В 1.0 у узлов-характеристик шесть вариантов: три атрибута, урон, защиты и эффективность затрат.
            extra = `<select class="lab-mini-select" data-attr-node="${node.i}">${opts.map((o, i) => {
              const ru = (node.or || [])[i] || { n: o.n };
              const value = o.n.toLowerCase();
              return `<option value="${esc(value)}"${val === value ? ' selected' : ''}>${esc(ru.n)}</option>`;
            }).join('')}</select>`;
          } else if (node.or && node.or.length > 1) {
            const val = Number(st.multiChoices?.[node.i]) || 0;
            extra = `<select class="lab-mini-select" data-multi-node="${node.i}">${node.or.map((o, i) => `<option value="${i}"${i === val ? ' selected' : ''}>${esc(o.n.slice(0, 34))}</option>`).join('')}</select>`;
          }
          return (
            `<div class="lab-tree-row${nodeFlag(node, 1) || nodeFlag(node, 2) ? ' is-major' : ''}">` +
            `<div class="lab-tree-row-main"><b>${esc(ruNodeName(node))}</b>${node.a ? `<span class="lab-tag lab-tag-asc">${esc(ruAsc(node.a))}</span>` : ''}${extra}<em>${esc(stats.join(' · ').slice(0, 160))}</em></div>` +
            `<button class="lab-x" type="button" data-action="deallocate" data-node="${node.i}" aria-label="Снять узел">×</button>` +
            `</div>`
          );
        }).join('')
      : '';
    void res;
    const treeVersionLabel = !tree.version || /^default$/i.test(String(tree.version)) ? '1.0' : String(tree.version);
    return (
      `<section class="lab-card lab-section lab-tree-card">` +
      `<div class="lab-card-head"><div><div class="lab-micro">ДЕРЕВО ПАССИВОВ · ${esc(treeVersionLabel)}</div><h3>Карта и выделенные узлы <small>${res.budget.passives.spent + res.budget.ascendancy.spent} очк.</small></h3></div>` +
      `<div class="lab-tree-tools"><button class="lab-tool-btn" type="button" data-action="tree-zoom-in" title="Приблизить">+</button><button class="lab-tool-btn" type="button" data-action="tree-zoom-out" title="Отдалить">−</button><button class="lab-tool-btn" type="button" data-action="tree-reset" title="Показать всё">⌂</button></div></div>` +
      `<div class="lab-tree-search-row"><input class="lab-input" id="lab-tree-search" type="search" placeholder="Поиск узла: «здоровье», «сопротивление огню»…" value="${esc(treeQuery)}" autocomplete="off" /><button class="btn btn-secondary btn-sm" type="button" data-action="tree-clear">Снять всё</button></div>` +
      (treeSearchResults.length ? `<div class="lab-tree-results">${treeSearchResults.map((r) => `<div class="lab-tree-result"><div><b>${esc(ruNodeName(r.node))}</b><span>${esc((r.stats || []).join(' · ').slice(0, 140))}</span></div><button class="btn btn-secondary btn-sm" type="button" data-action="${allocated.has(r.node.i) ? 'deallocate' : 'allocate'}" data-node="${r.node.i}">${allocated.has(r.node.i) ? 'Снять' : 'Взять'}</button></div>`).join('')}</div>` : '') +
      `<div class="lab-tree-wrap" id="lab-tree-wrap"><canvas id="lab-tree-canvas" class="lab-tree-canvas" aria-label="Карта дерева пассивных умений Path of Exile 2"></canvas><div class="lab-tree-tooltip" id="lab-tree-tooltip" hidden></div><div class="lab-tree-legend"><span><i class="is-alloc"></i>выделено</span><span><i class="is-notable"></i>ключевой узел</span><span><i class="is-asc"></i>восхождение</span><span><i class="is-mastery"></i>мастерство</span><span><i></i>доступно</span></div></div>` +
      `<div class="lab-tree-selected">` +
      (chosen.length
        ? `<div class="lab-tree-list">${listHtml}</div>`
        : `<p class="lab-empty-note">Кликните по узлу на карте или найдите его поиском — кратчайший путь от старта класса выделится автоматически. Повторный клик снимает узел и всё, что потеряло связь со стартом. Колёсико мыши — масштаб, перетаскивание — перемещение; мастерства показаны для ориентира.</p>`) +
      `</div>` +
      `</section>`
    );
  }

  function render() {
    if (!payload || !catalog) return;
    const active = document.activeElement;
    const activeId = active && active.id ? active.id : null;
    let selStart = null, selEnd = null;
    try { if (activeId && typeof active.selectionStart === 'number') { selStart = active.selectionStart; selEnd = active.selectionEnd; } } catch { /* ignore */ }
    const scrollMain = document.getElementById('main-scroll');
    const scrollTop = scrollMain ? scrollMain.scrollTop : 0;

    root.innerHTML =
      `<div class="lab-layout">` +
      renderToolbar() +
      renderSkill() +
      `<div class="lab-grid">` +
      `<aside class="lab-col lab-col-left">${renderCharacter()}${renderSupports()}${renderGear()}</aside>` +
      `<div class="lab-col lab-col-main">${renderMetrics()}${renderResists()}${renderTreePanel()}${renderRecommendations()}${renderWarnings()}${stagePlan()}${renderUnhandled()}` +
      `<p class="lab-footnote">Упрощённая прозрачная модель: жизнь и мана по формулам PoB 2, защиты и урон — из распознанных статов дерева и предметов; DoT, ailments и условные модификаторы не учитываются. Данные умений, дерева и баз — Path of Building Community (PoE2), ${esc(catalog.constants?.source?.commit ? `коммит ${catalog.constants.source.commit.slice(0, 7)}` : '')}. Раскладка, иконки и русские названия/описания пассивов — выгрузка Path of Exile 2 с poe2db.tw/ru, ${esc(catalog.constants?.passiveRu?.generatedAt ? `обновлено ${String(catalog.constants.passiveRu.generatedAt).slice(0, 10)}` : '')}. Русские игровые карточки умений — официальная локализация Path of Exile 2 (poe2db.tw/ru), ${esc(catalog.constants?.skillsRu?.generatedAt ? `обновлено ${String(catalog.constants.skillsRu.generatedAt).slice(0, 10)}` : '')}.</p>` +
      `</div></div></div>`;

    // CSP запрещает инлайновые style-атрибуты в HTML, поэтому ширины полос задаём через CSSOM.
    root.querySelectorAll('[data-bar]').forEach((el) => {
      const value = Number(el.dataset.bar);
      el.style.width = `${Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0))}%`;
    });
    root.querySelectorAll('[data-left]').forEach((el) => {
      const value = Number(el.dataset.left);
      el.style.left = `${Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0))}%`;
    });
    attachCanvas();
    if (skillScrollPending) {
      skillScrollPending = false;
      scrollSkillListToActive();
    }
    if (treeQuery.trim()) updateTreeSearch();
    if (scrollMain) scrollMain.scrollTop = scrollTop;
    if (activeId) {
      const el = document.getElementById(activeId);
      if (el) {
        el.focus({ preventScroll: true });
        try { if (selStart != null && typeof el.setSelectionRange === 'function') el.setSelectionRange(selStart, selEnd); } catch { /* ignore */ }
      }
    }
  }

  // ── canvas ──
  const TREE_ASSET_BASE = '../../assets/passive-tree/';
  const drawState = { width: 0, height: 0, dpr: 1, nodes: [], segments: null, tree: null };
  let treeArt = null;
  let treeRedrawRaf = 0;
  let treeAdjacency = null;
  let previewCache = null;

  function scheduleTreeDraw() {
    if (treeRedrawRaf) return;
    treeRedrawRaf = requestAnimationFrame(() => { treeRedrawRaf = 0; drawTree(); });
  }

  function ensureTreeArt() {
    if (!tree || !tree.ru || !tree.ru.sprites) return null;
    if (treeArt && treeArt.tree === tree) return treeArt;
    const sprites = tree.ru.sprites;
    const images = new Map();
    const load = (file) => {
      if (!file || images.has(file)) return;
      const entry = { img: new Image(), ok: false };
      images.set(file, entry);
      entry.img.onload = () => { entry.ok = true; scheduleTreeDraw(); };
      entry.img.onerror = () => { entry.ok = false; };
      entry.img.src = TREE_ASSET_BASE + file;
    };
    for (const key of ['normal', 'notable', 'keystone', 'frame', 'group']) load(sprites[key] && sprites[key].file);
    const mastery = new Map();
    for (const [iconPath, file] of Object.entries(tree.ru.masteryIcons || {})) {
      const entry = { img: new Image(), ok: false };
      mastery.set(iconPath, entry);
      entry.img.onload = () => { entry.ok = true; scheduleTreeDraw(); };
      entry.img.onerror = () => { entry.ok = false; };
      entry.img.src = TREE_ASSET_BASE + file;
    }
    treeArt = { tree, images, mastery };
    return treeArt;
  }

  function buildAdjacency() {
    if (treeAdjacency) return treeAdjacency;
    const adj = new Map();
    // В PoB связи в основном односторонние, поэтому граф для предпросмотра пути
    // симметризуем точно так же, как build-lab._graph (иначе путь при наведении
    // не совпадал бы с реальным путём при клике).
    for (const node of Object.values(tree.nodes)) {
      if (!adj.has(node.i)) adj.set(node.i, []);
      for (const conn of node.c || []) {
        if (!tree.nodes[conn]) continue;
        if (!adj.has(conn)) adj.set(conn, []);
        adj.get(node.i).push(conn);
        adj.get(conn).push(node.i);
      }
    }
    treeAdjacency = adj;
    return adj;
  }

  /** Кратчайший путь от стартов/выделенных узлов до наведённого узла (для подсветки). */
  function previewPath(state, targetId) {
    if (targetId == null) return null;
    const allocatedKey = (state.allocatedNodes || []).join(',');
    const key = `${state.className}|${state.ascendancy}|${allocatedKey}|${targetId}`;
    if (previewCache && previewCache.key === key) return previewCache;
    const path = new Set();
    const target = tree.nodes[targetId];
    if (target && nodeAllowed(target, state) && nodeSelectable(target) && !state.allocatedNodes.includes(targetId)) {
      const adj = buildAdjacency();
      const allowed = (id) => { const n = tree.nodes[id]; return n && nodeAllowed(n, state) && !(n.f & 64); };
      const parent = new Map();
      const queue = [];
      for (const id of [...startIdsFor(state), ...state.allocatedNodes]) {
        if (tree.nodes[id] && allowed(id) && !parent.has(id)) { parent.set(id, null); queue.push(id); }
      }
      let found = false;
      for (let head = 0; head < queue.length && !found; head++) {
        const cur = queue[head];
        const curNode = tree.nodes[cur];
        for (const next of adj.get(cur) || []) {
          if (parent.has(next) || !allowed(next)) continue;
          const nextNode = tree.nodes[next];
          // Как в build-lab._bfsPath: старты — только источники, сквозь них не ходим;
          // основное дерево и дерево выбранного восхождения не смешиваем.
          if (nextNode.f & (16 | 32)) continue;
          if (curNode && nextNode.a !== curNode.a) continue;
          parent.set(next, cur);
          if (next === targetId) { found = true; break; }
          queue.push(next);
        }
      }
      if (found) {
        let cur = targetId;
        while (cur != null) { path.add(cur); cur = parent.get(cur); }
      }
    }
    previewCache = { key, path };
    return previewCache;
  }

  function baseTreeScale(w = drawState.width || 640, h = drawState.height || 470) {
    const b = tree.bounds;
    return Math.min(w / Math.max(1, b.maxX - b.minX), h / Math.max(1, b.maxY - b.minY)) * 0.93;
  }

  /** Приблизить дерево к узлу (старту класса/восхождения) — как игровой вид вокруг героя. */
  function focusTreeOnNode(node, zoom) {
    if (!node) { treeView.zoom = 1; treeView.panX = 0; treeView.panY = 0; return; }
    const b = tree.bounds;
    const base = baseTreeScale();
    treeView.zoom = zoom;
    treeView.panX = -(node.x - (b.minX + b.maxX) / 2) * base * zoom;
    treeView.panY = -(node.y - (b.minY + b.maxY) / 2) * base * zoom;
  }

  /** Первый показ — вокруг старта класса; смена восхождения — к его старту; смена класса — снова к старту. */
  function syncTreeFocus() {
    if (!tree || !payload || !catalog || !drawState.width) return;
    const st = payload.state;
    const cls = catalog.classes.find((c) => c.id === st.className);
    const key = `${st.className}|${st.ascendancy}`;
    if (treeView.focusKey === key) return;
    const prev = treeView.focusKey;
    treeView.focusKey = key;
    let targetId = cls && cls.startNode;
    if (prev) {
      const prevClass = prev.split('|')[0];
      const asc = cls && cls.ascendancies.find((a) => a.id === st.ascendancy);
      if (prevClass === st.className && asc && asc.startNode) targetId = asc.startNode;
    }
    focusTreeOnNode(targetId != null ? tree.nodes[targetId] : null, 6.5);
  }

  function treeTransform() {
    const b = tree.bounds;
    const w = drawState.width || 640;
    const h = drawState.height || 470;
    const bw = Math.max(1, b.maxX - b.minX);
    const bh = Math.max(1, b.maxY - b.minY);
    const scale = Math.min(w / bw, h / bh) * 0.93 * treeView.zoom;
    const cx = (b.minX + b.maxX) / 2;
    const cy = (b.minY + b.maxY) / 2;
    return {
      scale, cx, cy, w, h,
      toScreen(node) {
        return { x: (node.x - cx) * scale + w / 2 + treeView.panX, y: (node.y - cy) * scale + h / 2 + treeView.panY };
      },
    };
  }

  function makeArcSegment(a, b, from, to, cx, cy, radius) {
    const a1 = Math.atan2(from.y - cy, from.x - cx);
    const a2 = Math.atan2(to.y - cy, to.x - cx);
    let delta = a2 - a1;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    return { a, b, from, to, straight: false, cx, cy, radius, a1, delta };
  }

  function buildSegments() {
    if (drawState.segments && drawState.segments.tree === tree) return drawState.segments.list;
    const nodes = tree.nodes;
    const constants = tree.constants || {};
    const orbitRadii = constants.orbitRadii || [];
    const radiusOf = (orbit) => {
      const index = Math.abs(Number(orbit) || 0);
      return index > 0 && orbitRadii[index] !== undefined ? orbitRadii[index] : null;
    };
    const list = [];
    const seen = new Set();
    // PoB хранит каждую связь обычно только у одного узла (c — цель, co — орбита PoB).
    // Поэтому идём по всем c, а не по «connId < node.i» (иначе теряется половина рёбер),
    // и схлопываем пару, только если связь записана с двух сторон. Геометрию дуг задают
    // ec (точные центры из экспорта GGG) и gx/gy (центр группы PoB), а не co.
    for (const node of Object.values(nodes)) {
      const conns = node.c || [];
      for (let k = 0; k < conns.length; k++) {
        const connId = conns[k];
        const other = nodes[connId];
        if (!other) continue;
        const pairKey = node.i < connId ? `${node.i}-${connId}` : `${connId}-${node.i}`;
        if (seen.has(pairKey)) continue;
        seen.add(pairKey);
        // В игре дерево восхождений отдельное: не рисуем длинные связи «старт класса → колесо восхождения».
        if (Boolean(node.a) !== Boolean(other.a)) continue;
        // В игре не рисуются связи, касающиеся мастерств и узлов с hideConnection:
        // мастерства остаются на карте отдельными значками в центрах созвездий, а их
        // соединители скрыты (как в эталонном рендерере и клиенте игры).
        if ((node.f & 64) || (other.f & 64) || node.hc || other.hc) continue;
        // Точные центры дуг из официального экспорта GGG (ec, приходит из данных PoE2DB):
        // клиент игры рисует соединители по ним. Формула PoB BuildConnector не подходит:
        // у 245 рёбер восхождений её центры расходятся с GGG-центрами, а у 222 рёбер
        // PoB считает орбиту ненулевой там, где игра рисует прямую.
        const findEc = (u, v) => (u.ec || []).find((e) => e && Number(e.to) === v.i) || null;
        const meta = findEc(node, other) || findEc(other, node);
        let seg = { a: node, b: other, straight: true };
        // Центры GGG заданы в игровых координатах, а узлы восхождений у нас компактно
        // разложены по PoB — для них центры GGG не подходят, там только центр группы.
        if (!node.a && meta && Number(meta.orbit) !== 0 && Number.isFinite(meta.orbitX) && Number.isFinite(meta.orbitY)) {
          // Дуга ровно по центру из выгрузки игры (основное дерево: 1 748 дуг, оба конца
          // лежат на окружности с точностью до 0,1 ед.).
          const r = Math.hypot(node.x - meta.orbitX, node.y - meta.orbitY);
          if (r > 0) { seg = makeArcSegment(node, other, node, other, meta.orbitX, meta.orbitY, r); seg.arcSource = 'ggg'; }
        } else {
          // Дуга вокруг центра группы. Для основного дерева группа совпадает с GGG (gr),
          // а в восхождениях PoB перегруппировывает узлы, поэтому там сверяем сам центр
          // группы PoB (gx/gy) — иначе получались дуги не вокруг того центра.
          const sameGroup = node.a ? (node.gx === other.gx && node.gy === other.gy) : (node.gr != null && node.gr === other.gr);
          if (sameGroup && node.orb === other.orb && node.orb > 0) {
            const r = radiusOf(node.orb);
            const gx = Number(node.gx);
            const gy = Number(node.gy);
            if (r != null && Number.isFinite(gx) && Number.isFinite(gy)) {
              seg = makeArcSegment(node, other, node, other, gx, gy, r);
              seg.arcSource = 'group';
            }
          }
        }
        list.push(seg);
      }
    }
    drawState.segments = { tree, list };
    return list;
  }

  function traceSegment(ctx, seg) {
    if (seg.straight) {
      ctx.moveTo(seg.a.x, seg.a.y);
      ctx.lineTo(seg.b.x, seg.b.y);
      return;
    }
    // Без moveTo canvas соединял бы конец предыдущего сегмента с началом дуги
    // прямой линией — именно это давало «лишние связи» поверх дерева.
    ctx.moveTo(seg.from.x, seg.from.y);
    ctx.arc(seg.cx, seg.cy, seg.radius, seg.a1, seg.a1 + seg.delta, seg.delta < 0);
  }

  function iconForNode(node, kind) {
    if (!treeArt) return null;
    const sprites = tree.ru.sprites;
    if (kind === 'mastery') {
      const entry = treeArt.mastery.get(node.icon);
      if (!entry || !entry.ok) return null;
      const w = 84;
      const h = 84;
      return { img: entry.img, sx: 0, sy: 0, sw: entry.img.naturalWidth || 39, sh: entry.img.naturalHeight || 39, w, h };
    }
    const setKey = kind === 'keystone' ? 'keystone' : (kind === 'notable' || kind === 'jewel') ? 'notable' : 'normal';
    const set = sprites[setKey];
    if (!set) return null;
    const coord = set.coords && set.coords[node.icon];
    const entry = treeArt.images.get(set.file);
    if (!coord || !entry || !entry.ok) return null;
    const scale = kind === 'classStart' ? 2.2 : kind === 'ascStart' ? 1.25 : 1;
    return { img: entry.img, sx: coord.x, sy: coord.y, sw: coord.w, sh: coord.h, w: coord.w * 2 * scale, h: coord.h * 2 * scale };
  }

  function frameForNode(node, kind, allocated, canAllocate, hovered) {
    if (!treeArt || kind === 'mastery' || kind === 'classStart') return null;
    const sprites = tree.ru.sprites;
    const frameSet = sprites.frame;
    if (!frameSet) return null;
    const stateKey = allocated ? 'Allocated' : canAllocate ? 'CanAllocate' : 'Unallocated';
    let key = null;
    if (kind === 'keystone') key = `KeystoneFrame${stateKey}`;
    else if (kind === 'notable') key = node.a ? `AscendancyFrameNotable${stateKey}` : `NotableFrame${stateKey}`;
    else if (kind === 'jewel') key = `JewelFrame${stateKey}`;
    else if (kind === 'ascStart') key = 'AscendancyStartNode';
    else if (node.a) key = `AscendancyFrameNormal${stateKey}`;
    else if (allocated) key = 'PSSkillFrameActive';
    else if (hovered) key = 'PSSkillFrameHighlighted';
    else key = 'PSSkillFrame';
    const coord = key && frameSet.coords && frameSet.coords[key];
    const entry = treeArt.images.get(frameSet.file);
    if (!coord || !entry || !entry.ok) return null;
    return { img: entry.img, sx: coord.x, sy: coord.y, sw: coord.w, sh: coord.h, w: coord.w * 2, h: coord.h * 2 };
  }

  function drawSprite(ctx, node, sprite, alpha) {
    if (!sprite) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    if (sprite.circle) ctx.globalAlpha = alpha;
    ctx.drawImage(sprite.img, sprite.sx, sprite.sy, sprite.sw, sprite.sh, node.x - sprite.w / 2, node.y - sprite.h / 2, sprite.w, sprite.h);
    ctx.restore();
  }

  function drawNodeIcon(ctx, node, icon, alpha) {
    if (!icon) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(node.x, node.y, Math.min(icon.w, icon.h) / 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(icon.img, icon.sx, icon.sy, icon.sw, icon.sh, node.x - icon.w / 2, node.y - icon.h / 2, icon.w, icon.h);
    ctx.restore();
  }

  function attachCanvas() {
    const wrap = document.getElementById('lab-tree-wrap');
    canvas = document.getElementById('lab-tree-canvas');
    tooltipEl = document.getElementById('lab-tree-tooltip');
    if (!wrap || !canvas || !tree) return;
    ensureTreeArt();
    if (resizeObserver) { resizeObserver.disconnect(); resizeObserver = null; }
    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const w = Math.max(320, Math.floor(rect.width));
      const h = Math.max(360, Math.min(580, Math.round(w * 0.96)));
      wrap.style.height = `${h}px`;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      drawState.width = w;
      drawState.height = h;
      drawState.dpr = dpr;
      syncTreeFocus();
      drawTree();
    };
    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(wrap);
    resize();
  }

  function drawTree() {
    if (!canvas || !tree || !payload) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = drawState.width, h = drawState.height, dpr = drawState.dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const grad = ctx.createRadialGradient(w / 2, h / 2, 40, w / 2, h / 2, Math.max(w, h) * 0.72);
    grad.addColorStop(0, 'rgba(29, 36, 58, 0.55)');
    grad.addColorStop(1, 'rgba(9, 11, 17, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ensureTreeArt();
    const st = payload.state;
    const allocated = new Set(st.allocatedNodes || []);
    const startIds = startIdsFor(st);
    const tr = treeTransform();
    const px = 1 / tr.scale;
    const sprites = (tree.ru && tree.ru.sprites) || {};
    const hoverId = treeView.hoverId;
    const hoveredNode = hoverId != null ? tree.nodes[hoverId] : null;
    const preview = hoveredNode ? previewPath(st, hoverId) : null;
    const previewNodes = preview ? preview.path : new Set();
    const previewEdges = new Set();
    if (preview) {
      const arr = [...preview.path];
      for (let i = 1; i < arr.length; i++) {
        const a = arr[i - 1], b = arr[i];
        previewEdges.add(a < b ? `${a}-${b}` : `${b}-${a}`);
      }
    }

    // Видимые узлы (по текущему восхождению и границам экрана).
    const screenById = new Map();
    const visibleIds = new Set();
    for (const node of Object.values(tree.nodes)) {
      if (!nodeAllowed(node, st)) continue;
      const p = tr.toScreen(node);
      if (p.x < -90 || p.y < -90 || p.x > w + 90 || p.y > h + 90) continue;
      visibleIds.add(node.i);
      screenById.set(node.i, p);
    }

    ctx.save();
    ctx.translate(w / 2 + treeView.panX, h / 2 + treeView.panY);
    ctx.scale(tr.scale, tr.scale);
    ctx.translate(-tr.cx, -tr.cy);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Связи: дуги по орбитам, как в игре.
    const batches = new Map();
    const addSegment = (key, style, widthPx, seg) => {
      let batch = batches.get(key);
      if (!batch) { batch = { style, widthPx, list: [] }; batches.set(key, batch); }
      batch.list.push(seg);
    };
    const scale = tr.scale;
    // Как в игре и в эталонном рендерере: только оба выделенных конца дают золотую
    // линию; невыделенные — коричневые. Толщина растёт при приближении.
    const defaultWidth = Math.max(1.1, 9 * scale);
    const allocatedWidth = Math.max(2.4, 14 * scale);
    for (const seg of buildSegments()) {
      const a = seg.a, b = seg.b;
      if (!visibleIds.has(a.i) && !visibleIds.has(b.i)) continue;
      const allocA = allocated.has(a.i), allocB = allocated.has(b.i);
      const edgeKey = a.i < b.i ? `${a.i}-${b.i}` : `${b.i}-${a.i}`;
      if (previewEdges.has(edgeKey)) addSegment('preview', 'rgba(124, 200, 255, 0.95)', Math.max(2.6, 16 * scale), seg);
      else if (allocA && allocB) addSegment('alloc', '#e8c46a', allocatedWidth, seg);
      else if (previewNodes.has(a.i) || previewNodes.has(b.i)) addSegment('preview-dim', 'rgba(124, 200, 255, 0.5)', Math.max(1.8, 12 * scale), seg);
      // Цвет невыделенных линий — как в игре (тёмно-коричневый) и в эталонном рендерере.
      else addSegment('default', '#4f4636', defaultWidth, seg);
    }
    for (const [key, batch] of batches) {
      if (key === 'preview') {
        ctx.beginPath();
        for (const seg of batch.list) traceSegment(ctx, seg);
        ctx.strokeStyle = 'rgba(124, 200, 255, 0.16)';
        ctx.lineWidth = 7 * px;
        ctx.stroke();
      }
      if (key === 'alloc') {
        // Мягкое золотое свечение выделенного пути, как в игре (сама линия — без изменений).
        ctx.beginPath();
        for (const seg of batch.list) traceSegment(ctx, seg);
        ctx.strokeStyle = 'rgba(232, 196, 106, 0.13)';
        ctx.lineWidth = (batch.widthPx + 6) * px;
        ctx.stroke();
      }
      ctx.beginPath();
      for (const seg of batch.list) traceSegment(ctx, seg);
      ctx.strokeStyle = batch.style;
      // widthPx уже задана в экранных пикселях; canvas масштабирован на tr.scale.
      ctx.lineWidth = batch.widthPx * px;
      ctx.stroke();
    }

    // Медальоны стартов классов (фон под узлами).
    const groupSprite = sprites.group;
    const groupEntry = groupSprite ? treeArt && treeArt.images.get(groupSprite.file) : null;
    const groupImg = groupEntry && groupEntry.ok ? groupEntry.img : null;
    const startNodes = [];
    for (const node of Object.values(tree.nodes)) {
      if (!(node.f & 32)) continue;
      startNodes.push(node);
      if (groupImg) {
        const isCurrent = startIds.has(node.i);
        const key = isCurrent ? 'startNode:MainCircleActive' : 'startNode:MainCircle';
        const coord = groupSprite.coords && groupSprite.coords[key];
        if (coord) {
          const size = 820;
          ctx.save();
          ctx.globalAlpha = isCurrent ? 0.95 : 0.5;
          ctx.drawImage(groupImg, coord.x, coord.y, coord.w, coord.h, node.x - size / 2, node.y - size / 2, size, size);
          ctx.restore();
        }
      }
    }

    // Узлы.
    const searchIds = new Set(treeSearchResults.map((r) => r.node.i));
    const ranks = { small: 0, attribute: 0, jewel: 1, mastery: 1, notable: 2, keystone: 3, ascStart: 4, classStart: 5 };
    const drawList = [];
    for (const node of Object.values(tree.nodes)) {
      if (!visibleIds.has(node.i)) continue;
      drawList.push(node);
    }
    drawList.sort((a, b) => (ranks[nodeKind(a)] ?? 0) - (ranks[nodeKind(b)] ?? 0));
    drawState.nodes = [];
    for (const node of drawList) {
      const kind = nodeKind(node);
      const isAllocated = allocated.has(node.i);
      const isHover = hoverId === node.i;
      const isSearch = searchIds.has(node.i);
      const isPreview = previewNodes.has(node.i);
      let canAllocate = false;
      if (!isAllocated && nodeSelectable(node)) {
        for (const nb of buildAdjacency().get(node.i) || []) {
          if ((allocated.has(nb) || startIds.has(nb)) && nodeAllowed(tree.nodes[nb], st)) { canAllocate = true; break; }
        }
      }
      const icon = iconForNode(node, kind);
      const frame = frameForNode(node, kind, isAllocated, canAllocate, isHover);
      const alpha = isAllocated ? 1 : kind === 'mastery' ? 0.72 : canAllocate ? 0.94 : 0.66;

      if (isAllocated && kind !== 'classStart') {
        const radius = frame ? frame.w * 0.44 : icon ? Math.min(icon.w, icon.h) * 0.6 : 46;
        const glow = ctx.createRadialGradient(node.x, node.y, 0, node.x, node.y, radius);
        glow.addColorStop(0, 'rgba(255, 205, 120, 0.22)');
        glow.addColorStop(1, 'rgba(255, 205, 120, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(node.x, node.y, radius, 0, Math.PI * 2);
        ctx.fill();
      }

      if (kind === 'mastery') {
        ctx.save();
        ctx.beginPath();
        ctx.arc(node.x, node.y, 58, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(16, 20, 33, 0.86)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(190, 160, 110, 0.42)';
        ctx.lineWidth = 2.4 * px;
        ctx.stroke();
        ctx.restore();
        drawNodeIcon(ctx, node, icon, alpha);
        if (!icon) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(node.x, node.y, 34, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(120, 136, 170, 0.28)';
          ctx.fill();
          ctx.restore();
        }
      } else if (kind === 'classStart') {
        drawNodeIcon(ctx, node, icon, alpha);
      } else {
        drawNodeIcon(ctx, node, icon, alpha);
        if (frame) drawSprite(ctx, node, frame, isAllocated ? 1 : canAllocate ? 0.95 : 0.78);
        if (!icon) {
          const r = kind === 'keystone' ? 60 : kind === 'notable' ? 42 : 30;
          ctx.save();
          ctx.beginPath();
          ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(150, 165, 200, 0.3)';
          ctx.fill();
          ctx.restore();
        }
      }

      // Подсветка наведения, поиска и предпросмотра пути.
      let ringColor = null;
      if (isHover) ringColor = 'rgba(255, 255, 255, 0.92)';
      else if (isSearch) ringColor = 'rgba(118, 213, 165, 0.9)';
      else if (isPreview) ringColor = 'rgba(124, 200, 255, 0.85)';
      if (ringColor) {
        const r = frame ? frame.w * 0.52 : icon ? Math.max(icon.w, icon.h) * 0.5 + 2 : 34;
        ctx.save();
        ctx.beginPath();
        ctx.arc(node.x, node.y, r + 5 * px, 0, Math.PI * 2);
        ctx.strokeStyle = ringColor;
        ctx.globalAlpha = 0.3;
        ctx.lineWidth = 5 * px;
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
        ctx.lineWidth = 1.8 * px;
        ctx.stroke();
        ctx.restore();
      }

      const p = screenById.get(node.i);
      let hitWorld = 51;
      if (kind === 'keystone') hitWorld = 109;
      else if (kind === 'notable') hitWorld = node.a ? 100 : 76;
      else if (kind === 'jewel') hitWorld = 76;
      else if (kind === 'mastery') hitWorld = 58;
      else if (kind === 'classStart') hitWorld = 380;
      else if (kind === 'ascStart') hitWorld = 45;
      drawState.nodes.push({ node, sx: p.x, sy: p.y, r: Math.max(9, hitWorld * tr.scale) });
    }
    ctx.restore();

    // Подписи текущего класса/восхождения и стартов (в экранных координатах).
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const drawLabel = (text, x, y, color, size = 12.5) => {
      if (!text) return;
      ctx.font = `700 ${size}px Manrope, "Segoe UI", sans-serif`;
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(6, 8, 14, 0.92)';
      ctx.strokeText(text, x, y);
      ctx.fillStyle = color;
      ctx.fillText(text, x, y);
    };
    if (treeView.zoom >= 2.2) {
      for (const node of startNodes) {
        const p = screenById.get(node.i);
        if (!p) continue;
        if (startIds.has(node.i)) {
          const names = (node.cs || []).map(ruClass).join(' · ') || node.nr;
          drawLabel(names, p.x, p.y + 38, '#f0d9ae', 12.5);
        } else {
          drawLabel(node.nr, p.x, p.y + 30, 'rgba(214, 196, 164, 0.78)', 11);
        }
      }
      const cls = catalog.classes.find((c) => c.id === st.className);
      const asc = cls?.ascendancies.find((a) => a.id === st.ascendancy);
      if (asc?.startNode) {
        const node = tree.nodes[asc.startNode];
        const p = node && screenById.get(node.i);
        if (p) drawLabel(ruAsc(st.ascendancy), p.x, p.y + 32, 'rgba(160, 202, 255, 0.95)', 12);
      }
    }
    ctx.restore();
    if (canvas && canvas.parentElement) {
      canvas.parentElement.dataset.zoom = treeView.zoom.toFixed(2);
      canvas.parentElement.dataset.hover = hoverId == null ? '' : String(hoverId);
      canvas.parentElement.dataset.nodes = String(drawState.nodes.length);
      const segments = drawState.segments ? drawState.segments.list : [];
      canvas.parentElement.dataset.links = String(segments.length);
      canvas.parentElement.dataset.arcs = String(segments.filter((s) => !s.straight).length);
      canvas.parentElement.dataset.arcsGgg = String(segments.filter((s) => s.arcSource === 'ggg').length);
      canvas.parentElement.dataset.arcsGroup = String(segments.filter((s) => s.arcSource === 'group').length);
      canvas.parentElement.dataset.preview = preview ? [...preview.path].join(',') : '';
    }
  }

  function hitNode(clientX, clientY) {
    if (!canvas || !tree) return null;
    const rect = canvas.getBoundingClientRect();
    const sx = (clientX - rect.left) * (drawState.width / (rect.width || 1));
    const sy = (clientY - rect.top) * (drawState.height / (rect.height || 1));
    let best = null;
    let bestDist = Infinity;
    for (const item of drawState.nodes) {
      const d = Math.hypot(item.sx - sx, item.sy - sy);
      if (d <= item.r && d < bestDist) { best = item.node; bestDist = d; }
    }
    return best;
  }

  function tooltipFor(node) {
    if (!node || !payload) return '';
    const st = payload.state;
    const stats = nodeRuStats(node, st);
    const kind = nodeKind(node);
    let typeLabel = nodeTypeLabel(node);
    if (kind === 'classStart') typeLabel = 'Старт класса';
    const allocated = st.allocatedNodes.includes(node.i);
    let body;
    if (stats.length) body = stats.map((s) => `<span>${esc(s)}</span>`).join('');
    else if (kind === 'mastery') body = '<span class="is-muted">Мастерство: эффект выбирается в игре; в упрощённой модели не учитывается.</span>';
    else if (kind === 'classStart' || kind === 'ascStart') body = '<span class="is-muted">Стартовый узел</span>';
    else body = '<span class="is-muted">Без собственных статов (путь или сокет)</span>';
    const flavour = (node.fl || []).map((s) => `<span class="is-flavour">${esc(s)}</span>`).join('');
    const hint = allocated
      ? 'Клик — снять узел (и отключённые от старта)'
      : nodeSelectable(node)
        ? 'Клик — выделить (кратчайший путь)'
        : kind === 'mastery'
          ? 'Мастерство — только для ориентира'
          : kind === 'classStart' || kind === 'ascStart'
            ? 'Стартовый узел'
            : 'Транзитный узел';
    return `<b>${esc(ruNodeName(node))}</b><em>${esc(typeLabel)}${allocated ? ' · выделен' : ''}</em>${body}${flavour}<i>${hint}</i>`;
  }

  function bindCanvasEvents() {
    let hoverRaf = 0;
    root.addEventListener('mousemove', (event) => {
      if (!canvas || !canvas.contains(event.target) || !payload) return;
      if (dragging) {
        treeView.panX += event.clientX - dragging.x;
        treeView.panY += event.clientY - dragging.y;
        dragging = { x: event.clientX, y: event.clientY, moved: true };
        drawTree();
        return;
      }
      const node = hitNode(event.clientX, event.clientY);
      if (hoverRaf) return;
      hoverRaf = requestAnimationFrame(() => {
        hoverRaf = 0;
        const nextId = node ? node.i : null;
        if (nextId !== treeView.hoverId) {
          treeView.hoverId = nextId;
          canvas.style.cursor = nextId && nodeSelectable(node) ? 'pointer' : 'default';
          drawTree();
        }
        const wrapEl = root.querySelector('.lab-tree-wrap');
        if (tooltipEl && wrapEl) {
          if (node) {
            tooltipEl.innerHTML = tooltipFor(node);
            tooltipEl.hidden = false;
            const wrapRect = wrapEl.getBoundingClientRect();
            const tw = tooltipEl.offsetWidth || 300;
            const th = tooltipEl.offsetHeight || 160;
            const x = Math.max(8, Math.min(event.clientX - wrapRect.left + 14, wrapRect.width - tw - 8));
            const y = Math.max(8, Math.min(event.clientY - wrapRect.top + 14, wrapRect.height - th - 8));
            tooltipEl.style.left = `${x}px`;
            tooltipEl.style.top = `${y}px`;
          } else {
            tooltipEl.hidden = true;
          }
        }
      });
    });
    root.addEventListener('mousedown', (event) => {
      if (!canvas || !canvas.contains(event.target)) return;
      if (event.button !== 0) return;
      const node = hitNode(event.clientX, event.clientY);
      // Клик по узлу обрабатываем в mouseup; перетаскивание начинаем всегда.
      dragging = { x: event.clientX, y: event.clientY, moved: false, nodeId: node ? node.i : null };
    });
    window.addEventListener('mouseup', (event) => {
      if (!dragging) return;
      const d = dragging;
      dragging = null;
      if (d.moved) return;
      if (d.nodeId == null) return;
      if (!canvas || !payload) return;
      const node = tree.nodes[d.nodeId];
      if (!node) return;
      if (!nodeSelectable(node)) return;
      const allocated = payload.state.allocatedNodes.includes(node.i);
      treeAction({ type: allocated ? 'deallocate' : 'allocate', nodeId: node.i });
      void event;
    });
    root.addEventListener('mouseleave', () => {
      if (tooltipEl) tooltipEl.hidden = true;
      if (treeView.hoverId != null) { treeView.hoverId = null; if (canvas) drawTree(); }
    });
    root.addEventListener('wheel', (event) => {
      if (!canvas || !canvas.contains(event.target)) return;
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const cx = event.clientX - rect.left;
      const cy = event.clientY - rect.top;
      const oldZoom = treeView.zoom;
      const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15;
      const newZoom = Math.max(0.65, Math.min(32, oldZoom * factor));
      if (newZoom === oldZoom) return;
      // Зум относительно курсора: точка мира под курсором остаётся на месте.
      const ratio = newZoom / oldZoom;
      const w = drawState.width || 640;
      const h = drawState.height || 470;
      treeView.panX = (cx - w / 2) * (1 - ratio) + treeView.panX * ratio;
      treeView.panY = (cy - h / 2) * (1 - ratio) + treeView.panY * ratio;
      treeView.zoom = newZoom;
      drawTree();
    }, { passive: false });
  }

  // ─────────────────────────── события DOM ───────────────────────────
  function handleAction(action, el) {
    switch (action) {
      case 'pin-baseline': api.pinLabBaseline({}).then(applyEnvelope); break;
      case 'clear-baseline': api.pinLabBaseline({ clear: true }).then(applyEnvelope); break;
      case 'reset-lab': api.resetLab().then(applyEnvelope); break;
      case 'import-optimizer':
        api.importOptimizerToLab().then((r) => { applyEnvelope(r); if (r && r.ok) showToast('Герой импортирован в конфигуратор: класс, уровень, навык и поддержки перенесены.', 'success'); else showToast(r?.message || 'Импорт не удался', 'error'); });
        break;
      case 'allocate': treeAction({ type: 'allocate', nodeId: Number(el.dataset.node) }); break;
      case 'deallocate': treeAction({ type: 'deallocate', nodeId: Number(el.dataset.node) }); break;
      case 'tree-clear': treeAction({ type: 'clear-tree' }); break;
      case 'tree-reset': treeView.zoom = 1; treeView.panX = 0; treeView.panY = 0; drawTree(); break;
      case 'tree-zoom-in': treeView.zoom = Math.min(32, treeView.zoom * 1.25); drawTree(); break;
      case 'tree-zoom-out': treeView.zoom = Math.max(0.65, treeView.zoom / 1.25); drawTree(); break;
      case 'toggle-picker': pickerOpen = !pickerOpen; supportQuery = ''; render(); break;
      case 'pick-skill': pickSkill(el.dataset.skill); break;
      case 'remove-support': patch({ supports: payload.state.supports.filter((id) => id !== el.dataset.support) }); break;
      case 'add-support': {
        const id = el.dataset.support;
        if (!id || payload.state.supports.includes(id) || payload.state.supports.length >= 5) break;
        pickerOpen = false;
        patch({ supports: [...payload.state.supports, id] });
        break;
      }
      case 'remove-gear':
        api.removeLabGear(el.dataset.slot).then(applyEnvelope);
        break;
      default: break;
    }
  }

  function bindEvents() {
    root.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-action]');
      if (!btn || btn.disabled) return;
      if (btn.id === 'lab-import-help') return;
      handleAction(btn.dataset.action, btn);
    });

    root.addEventListener('input', (event) => {
      const t = event.target;
      if (t.id === 'lab-skill-search') {
        skillFilter = t.value;
        // Перерисовываем только список умений, чтобы не терять фокус поиска.
        updateSkillListDom();
        return;
      }
      if (t.id === 'lab-support-search') {
        supportQuery = t.value;
        render();
        return;
      }
      if (t.id === 'lab-tree-search') {
        treeQuery = t.value;
        updateTreeSearch();
        return;
      }
      if (t.id === 'lab-level') {
        // Во время перетаскивания обновляем только подпись, чтобы пересчёт не пересоздавал ползунок под курсором.
        const view = document.getElementById('lab-level-view');
        if (view) view.textContent = t.value;
        return;
      }
      if (t.id === 'lab-gem-level') {
        const view = document.getElementById('lab-gem-level-view');
        if (view) view.textContent = t.value;
        return;
      }
      if (t.id === 'lab-gem-quality') {
        const view = document.getElementById('lab-gem-quality-view');
        if (view) view.textContent = `${t.value}%`;
        return;
      }
    });

    root.addEventListener('change', (event) => {
      const t = event.target;
      if (t.id === 'lab-level') {
        patch({ level: Number(t.value) });
      } else if (t.id === 'lab-gem-level') {
        patch({ gemLevel: Number(t.value) });
      } else if (t.id === 'lab-gem-quality') {
        patch({ gemQuality: Number(t.value) });
      } else if (t.id === 'lab-name') {
        const v = t.value.trim() || 'Новый билд';
        patch({ name: v });
      } else if (t.id === 'lab-class') {
        treeAction({ type: 'set-class', className: t.value });
      } else if (t.id === 'lab-asc') {
        treeAction({ type: 'set-ascendancy', ascendancy: t.value });
      } else if (t.dataset?.attrNode) {
        patch({ attributeChoices: { [t.dataset.attrNode]: t.value } });
      } else if (t.dataset?.multiNode) {
        patch({ multiChoices: { [t.dataset.multiNode]: Number(t.value) } });
      }
    });
  }

  window.addEventListener('price-lens:view', (event) => {
    if (event.detail === 'lab') {
      if (!loaded) load(); else { attachCanvas(); }
    }
  });

  // ─────────────────────────── старт ───────────────────────────
  bindEvents();
  bindCanvasEvents();
  // Если вкладка активна при загрузке страницы (маловероятно), загружаем сразу; иначе — лениво при первом открытии.
  const initialActive = isActive();
  const bootTimer = setInterval(() => {
    if (loaded) { clearInterval(bootTimer); return; }
    if (isActive()) { clearInterval(bootTimer); load(); }
  }, 250);
  if (initialActive) load();
  void ensureLoaded;
})();
