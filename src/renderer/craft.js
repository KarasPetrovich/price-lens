'use strict';

(() => {
  const api = window.priceLens;
  const root = document.getElementById('craft-app');
  if (!api || !root) return;

  // ─────────────────────────── константы ───────────────────────────

  const TYPE_RU = {
    Ring: 'Кольцо',
    Amulet: 'Амулет',
    Belt: 'Пояс',
    'Body Armour': 'Нагрудник',
    Helmet: 'Шлем',
    Gloves: 'Перчатки',
    Boots: 'Обувь',
    Bow: 'Лук',
    Crossbow: 'Арбалет',
    Claw: 'Коготь',
    Dagger: 'Кинжал',
    Flail: 'Цеп',
    'One Hand Axe': 'Топор (1Р)',
    'One Hand Mace': 'Булава (1Р)',
    'One Hand Sword': 'Меч (1Р)',
    Quarterstaff: 'Посох-шест',
    Sceptre: 'Скипетр',
    Spear: 'Копьё',
    Staff: 'Посох',
    'Two Hand Axe': 'Топор (2Р)',
    'Two Hand Mace': 'Молот (2Р)',
    'Two Hand Sword': 'Меч (2Р)',
    Wand: 'Жезл',
    Buckler: 'Баклер',
    'Crest Shield': 'Щит-гребень',
    Focus: 'Фокус',
    Targe: 'Тарж',
    'Tower Shield': 'Башенный щит',
    Talisman: 'Талисман',
    Quiver: 'Колчан',
  };

  // Теги модов (служебные метки пула) — показываем по-русски.
  const TAG_RU = {
    damage: 'урон',
    elemental: 'стихийный',
    attack: 'атака',
    defences: 'защита',
    resource: 'ресурс',
    elemental_damage: 'стихийный урон',
    caster: 'заклинания',
    cold: 'холод',
    fire: 'огонь',
    lightning: 'молния',
    energy_shield: 'энергощит',
    evasion: 'уклонение',
    life: 'здоровье',
    mana: 'мана',
    physical: 'физический',
    chaos: 'хаос',
    gem: 'камень',
    armour: 'броня',
    critical: 'крит',
    resistance: 'сопротивление',
    ailment: 'недуг',
    caster_damage: 'урон заклинаний',
    speed: 'скорость',
    minion: 'приспешники',
    elemental_resistance: 'стихийное сопротивление',
    physical_damage: 'физический урон',
    chaos_damage: 'урон хаосом',
    attribute: 'характеристика',
    fire_resistance: 'сопротивление огню',
    cold_resistance: 'сопротивление холоду',
    lightning_resistance: 'сопротивление молнии',
    caster_speed: 'скорость заклинаний',
    flask: 'фляга',
    caster_critical: 'крит заклинаний',
    block: 'блок',
    mutatedunique_vaal: 'осквернённый уникальный',
    chaos_resistance: 'сопротивление хаосу',
    charm: 'оберег',
    minion_damage: 'урон приспешников',
    poison: 'яд',
    bleed: 'кровотечение',
    drop: 'выпадение',
    curse: 'проклятие',
    has_attack_mod: 'мод атаки',
    flat_life_regen: 'регенерация здоровья',
    skill: 'навык',
    minion_speed: 'скорость приспешников',
    aura: 'аура',
    dot_multi: 'урон по времени',
    minion_resistance: 'сопротивление приспешников',
    power_charge: 'энергетический заряд',
    runic_ward: 'рунический барьер',
    melee: 'ближний бой',
    endurance_charge: 'заряд выносливости',
    frenzy_charge: 'заряд ярости',
    blue_herring: 'ложный след',
    dexterity: 'ловкость',
    strength: 'сила',
    intelligence: 'интеллект',
    chaos_warband: 'отряд хаоса',
  };

  const WEAPON_TYPES = new Set([
    'Bow', 'Crossbow', 'Claw', 'Dagger', 'Flail', 'One Hand Axe', 'One Hand Mace', 'One Hand Sword',
    'Quarterstaff', 'Sceptre', 'Spear', 'Staff', 'Two Hand Axe', 'Two Hand Mace', 'Two Hand Sword', 'Wand', 'Talisman',
  ]);

  const ARMOUR_TYPES = new Set([
    'Body Armour', 'Helmet', 'Gloves', 'Boots', 'Buckler', 'Crest Shield', 'Focus', 'Targe', 'Tower Shield',
  ]);

  const CURRENCY_GROUPS = [
    {
      id: 'start',
      title: 'Редкость и старт',
      hint: 'Обычный → волшебный → редкий',
      ids: ['transmutation', 'transmutation_greater', 'transmutation_perfect', 'alchemy', 'regal', 'regal_greater', 'regal_perfect'],
    },
    {
      id: 'add',
      title: 'Добавить моды',
      hint: 'Свободные слоты аффиксов',
      ids: ['augmentation', 'augmentation_greater', 'augmentation_perfect', 'exalted', 'exalted_greater', 'exalted_perfect'],
    },
    {
      id: 'change',
      title: 'Изменить редкий предмет',
      hint: 'Замена, отмена, Божественная сфера, Сфера ваал, раскалывание',
      ids: ['chaos', 'chaos_greater', 'chaos_perfect', 'annulment', 'divine', 'vaal', 'fracturing'],
    },
  ];

  const ESSENCE_TIERS = [
    { id: 'lesser', label: 'Малые', ru: 'Малая сущность' },
    { id: 'normal', label: 'Обычные', ru: 'Сущность' },
    { id: 'greater', label: 'Большие', ru: 'Большая сущность' },
    { id: 'perfect', label: 'Совершенные', ru: 'Совершенная сущность' },
  ];

  const RARITY = {
    normal: { label: 'Обычный', caps: { p: 0, s: 0 } },
    magic: { label: 'Волшебный', caps: { p: 1, s: 1 } },
    rare: { label: 'Редкий', caps: { p: 3, s: 3 } },
  };

  const FAMILY_LABEL = {
    chaos: 'Сфера хаоса',
    alchemy: 'Сфера алхимии',
    regal: 'Сфера царей',
    exalted: 'Сфера возвышения',
    annulment: 'Сфера отмены',
    essence: 'Совершенные сущности',
    vaal: 'Сфера ваал',
  };

  const FILL_CURRENCIES = [
    { id: 'exalted', label: 'Сфера возвышения' },
    { id: 'exalted_greater', label: 'Большая сфера возвышения' },
    { id: 'exalted_perfect', label: 'Совершенная сфера возвышения' },
  ];

  const TRIAL_OPTIONS = [500, 2000, 5000];

  const PLAN_OPTIONS = [
    { id: 'classic', label: 'Классика: Сфера превращения → Сфера усиления → Сфера царей → Сфера возвышения ×3' },
    { id: 'alchemy', label: 'С алхимии: Сфера алхимии → Сфера возвышения ×2' },
    { id: 'essence', label: 'Через сущность: Сфера превращения → Сущность → Сфера возвышения ×4' },
  ];

  const SAFE_ACTIONS = new Set(['toggle-picker', 'clear-target-search', 'clear-base-search', 'retry-load']);

  const ICON = {
    search: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.2" stroke="currentColor" stroke-width="1.7"/><path d="m15.6 15.6 4.2 4.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    copy: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="8" y="8" width="11" height="12" rx="2" stroke="currentColor" stroke-width="1.55"/><path d="M16 8V6.2c0-.9-.7-1.6-1.6-1.6H6.8c-.9 0-1.6.7-1.6 1.6V15c0 .9.7 1.6 1.6 1.6H8" stroke="currentColor" stroke-width="1.55" stroke-linecap="round"/></svg>',
    equip: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M9 4.2 5.2 6.4 3.6 10l3 1.7.8-1.5v8.6c0 .6.5 1.1 1.1 1.1h7c.6 0 1.1-.5 1.1-1.1V10.2l.8 1.5 3-1.7-1.6-3.6L15 4.2c-.4 1.4-1.5 2.2-3 2.2s-2.6-.8-3-2.2Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
    undo: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M8.5 6.2 4.6 10l3.9 3.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 10h8.2a5.2 5.2 0 0 1 0 10.4H9.4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
    chevron: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m6.5 9 5.5 5.5L17.5 9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m5.2 12.4 4.4 4.4 9.2-9.6" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
    minus: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 12h14" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M19.2 8.6A8 8 0 1 0 20 13M19.5 4.2v4.8h-4.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    warn: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3.8 21 19.4H3L12 3.8Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M12 9v4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="16.5" r="1" fill="currentColor"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="8.4" stroke="currentColor" stroke-width="1.55"/><path d="M12 10.5v5.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="12" cy="7.8" r=".95" fill="currentColor"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="5.2" y="10.2" width="13.6" height="9.8" rx="2.2" stroke="currentColor" stroke-width="1.55"/><path d="M8.2 10.2V7.8a3.8 3.8 0 0 1 7.6 0v2.4M12 14.2v2.4" stroke="currentColor" stroke-width="1.55" stroke-linecap="round"/></svg>',
    spark: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 2.8 14.6 9.4 21.2 12l-6.6 2.6L12 21.2l-2.6-6.6L2.8 12l6.6-2.6L12 2.8Z" stroke="currentColor" stroke-width="1.55" stroke-linejoin="round"/></svg>',
    gem: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3 20 11l-8 9.5L4 11l8-8Z" stroke="currentColor" stroke-width="1.45" stroke-linejoin="round"/><path d="M12 3v8l8 0M12 11v9.5M12 11 4 11" stroke="currentColor" stroke-width=".8" stroke-opacity=".5"/></svg>',
    sword: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M19.8 4.2 9.2 14.8M19.8 4.2h-4.3M19.8 4.2v4.3M12 12l-1.9 1.9M8.4 15.6l-3.9 3.9M7.7 14.3l3.6 3.6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    shield: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3.2 19.2 6v5.2c0 4.3-2.8 7.6-7.2 9.6-4.4-2-7.2-5.3-7.2-9.6V6L12 3.2Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="m9 12 2.1 2.1 4-4.2" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    target: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="8.2" stroke="currentColor" stroke-width="1.55"/><circle cx="12" cy="12" r="4" stroke="currentColor" stroke-width="1.55"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/></svg>',
  };

  // ─────────────────────────── состояние ───────────────────────────

  const state = {
    picker: { baseType: '', baseId: null, query: '', itemLevel: 80, quality: 0 },
    pickerOpen: true,
    bases: [],
    basesLoading: false,
    basesError: null,
    targetSearch: '',
    targets: [],
    targetsContext: '',
    essenceTab: 'normal',
    omen: '',
    plan: { kind: 'classic', essenceId: null, fillCurrency: 'exalted', trials: 2000, seed: '' },
    log: [],
    sim: { result: null, error: null },
  };

  let payload = null;
  let loaded = false;
  let loadError = null;
  let loadingPromise = null;
  let pickerInitialized = false;
  let busy = null;
  let baseSearchTimer = null;
  let baseSearchSeq = 0;
  let initialBaseSelectionDone = false;
  let pickerCommitTimer = null;
  let targetRev = 0;
  let targetChain = Promise.resolve();
  const poolCache = new Map();
  const poolInflight = new Map();
  let poolError = null;
  const eventLines = new Map();

  // ─────────────────────────── утилиты ───────────────────────────

  function esc(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  const nfCache = new Map();
  const fSig = new Intl.NumberFormat('ru-RU', { maximumSignificantDigits: 3 });
  const fInt = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });

  function nf(digits) {
    const key = Math.max(0, Math.min(20, Number(digits) || 0));
    if (!nfCache.has(key)) nfCache.set(key, new Intl.NumberFormat('ru-RU', { maximumFractionDigits: key, minimumFractionDigits: 0 }));
    return nfCache.get(key);
  }

  function fmtNum(value, digits = 2) {
    const n = Number(value);
    if (!Number.isFinite(n)) return '—';
    return nf(digits).format(n);
  }

  function fmtStat(value, digits = 0) {
    const n = Number(value);
    if (!Number.isFinite(n)) return '—';
    return nf(digits).format(n);
  }

  function fmtInt(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return '—';
    return fInt.format(n);
  }

  function fmtSig(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return '—';
    return fSig.format(n);
  }

  function fmtQty(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return '—';
    if (n === 0) return '0';
    const a = Math.abs(n);
    if (a >= 1000) return nf(0).format(n);
    if (a >= 100) return nf(1).format(n);
    if (a >= 10) return nf(1).format(n);
    if (a >= 1) return nf(2).format(n);
    if (a >= 0.01) return nf(3).format(n);
    return fSig.format(n);
  }

  function formatChance(prob) {
    if (prob == null || prob === '') return '—';
    const p = Number(prob);
    if (!Number.isFinite(p)) return '—';
    const pct = Math.max(0, Math.min(100, p * 100));
    if (pct === 0) return '0%';
    if (pct >= 99.95) return '100%';
    let digits;
    if (pct >= 99) digits = 1;
    else if (pct >= 10) digits = 0;
    else if (pct >= 1) digits = 1;
    else digits = Math.max(2, 2 - Math.floor(Math.log10(pct)));
    digits = Math.min(12, digits);
    return `${nf(digits).format(pct)}%`;
  }

  function plural(n, one, few, many) {
    const m10 = Math.abs(Number(n)) % 10;
    const m100 = Math.abs(Number(n)) % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
  }

  function relativeTime(iso) {
    const t = Date.parse(iso || '');
    if (!Number.isFinite(t)) return '—';
    const sec = Math.max(0, Math.round((Date.now() - t) / 1000));
    if (sec < 45) return 'только что';
    const min = Math.round(sec / 60);
    if (min < 60) return `${min} ${plural(min, 'минуту', 'минуты', 'минут')} назад`;
    const h = Math.floor(min / 60);
    if (h < 24) return `${h} ${plural(h, 'час', 'часа', 'часов')} назад`;
    return new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
  }

  function clampInt(raw, min, max, fallback) {
    if (raw === '' || raw == null) return fallback;
    const n = Number(raw);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.trunc(n)));
  }

  function showToast(text, type = 'info') {
    const region = document.getElementById('toast-region');
    if (!region) return;
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.innerHTML = `${type === 'error' ? ICON.warn : type === 'success' ? ICON.check : ICON.info}<span>${esc(text)}</span>`;
    region.appendChild(el);
    while (region.children.length > 4) region.firstElementChild.remove();
    const ttl = type === 'error' ? 5600 : 3800;
    setTimeout(() => {
      el.classList.add('is-leaving');
      setTimeout(() => el.remove(), 220);
    }, ttl);
  }

  function isActive() {
    return document.getElementById('view-craft')?.classList.contains('is-active') === true;
  }

  // ─────────────────────────── данные и доступ ───────────────────────────

  function item() {
    return payload?.item || null;
  }

  function priceMap() {
    return payload?.prices && typeof payload.prices === 'object' ? payload.prices : {};
  }

  function currencyList() {
    return Array.isArray(payload?.currencies) ? payload.currencies : [];
  }

  function essenceList() {
    return Array.isArray(payload?.essences) ? payload.essences : [];
  }

  function omenList() {
    return Array.isArray(payload?.omens) ? payload.omens : [];
  }

  function findCurrencyDef(id) {
    return currencyList().find((c) => c && c.id === id) || null;
  }

  function findEssence(id) {
    return essenceList().find((e) => e && e.id === id) || null;
  }

  function findOmen(id) {
    return omenList().find((o) => o && o.id === id) || null;
  }

  function essenceIdFromCurrency(currencyId) {
    return typeof currencyId === 'string' && currencyId.startsWith('essence:') ? currencyId.slice('essence:'.length) : null;
  }

  function currencyDefFor(currencyId) {
    const essenceId = essenceIdFromCurrency(currencyId);
    if (essenceId) {
      const essence = findEssence(essenceId);
      if (!essence) return null;
      return { id: currencyId, name: essence.name, ru: essence.ru || essence.name, action: 'essence', tier: essence.tier, priceName: essence.name };
    }
    return findCurrencyDef(currencyId);
  }

  // Русские подписи: используем официальные названия из craft-ru.json, при отсутствии — английский фолбэк.
  function essenceRuFull(essence) {
    return essence ? essence.ru || essence.name || '' : '';
  }

  function essenceRuShort(essence) {
    const full = essenceRuFull(essence);
    return String(full).replace(/^(?:Малая|Большая|Совершенная)\s+(сущность\s+.*)$/i, (_m, rest) => rest.charAt(0).toUpperCase() + rest.slice(1));
  }

  function omenRu(omen) {
    return omen ? omen.ru || omen.name || '' : '';
  }

  function currencyRuName(def) {
    if (!def) return '';
    if (def.action === 'essence') return essenceRuShort(def);
    return def.ru || def.name || '';
  }

  function baseRu(base) {
    return base ? base.ruName || base.name || '' : '';
  }

  function poolEntryLines(entry) {
    if (!entry) return [];
    return Array.isArray(entry.linesRu) && entry.linesRu.length ? entry.linesRu : Array.isArray(entry.lines) ? entry.lines : [];
  }

  function typeRu(type) {
    return TYPE_RU[type] || type || 'Предмет';
  }

  function tagRu(tag) {
    return TAG_RU[tag] || tag;
  }

  function rarityMeta(rarity) {
    return RARITY[rarity] || RARITY.normal;
  }

  function activeContext() {
    const it = item();
    if (it) return { baseId: it.baseId, itemLevel: clampInt(it.itemLevel, 1, 100, 80) };
    return { baseId: state.picker.baseId, itemLevel: clampInt(state.picker.itemLevel, 1, 100, 80) };
  }

  function ctxKey(ctx) {
    return ctx && ctx.baseId ? `${ctx.baseId}|${ctx.itemLevel}` : '';
  }

  function selectedPickerBase() {
    if (!state.picker.baseId) return null;
    return state.bases.find((b) => b && b.id === state.picker.baseId) || null;
  }

  function currentBase() {
    const it = item();
    if (it) {
      if (payload?.base) return payload.base;
      return { id: it.baseId, name: it.baseName || it.baseId, ruName: it.baseName || it.baseId, type: it.baseType || '' };
    }
    return selectedPickerBase();
  }

  function baseGlyph(base, it) {
    const type = base?.type || it?.baseType || '';
    if (base?.weapon || it?.weapon || WEAPON_TYPES.has(type)) return ICON.sword;
    if (base?.armour || it?.armour || ARMOUR_TYPES.has(type)) return ICON.shield;
    return ICON.gem;
  }

  function currencyFamily(currencyId) {
    if (!currencyId) return null;
    if (currencyId.startsWith('essence:')) return 'essence';
    if (currencyId === 'alchemy') return 'alchemy';
    if (currencyId.startsWith('chaos')) return 'chaos';
    if (currencyId.startsWith('regal')) return 'regal';
    if (currencyId.startsWith('exalted')) return 'exalted';
    if (currencyId === 'annulment') return 'annulment';
    if (currencyId === 'vaal') return 'vaal';
    return null;
  }

  function omenMatchesCurrency(omenId, currencyId) {
    const omen = findOmen(omenId);
    if (!omen) return false;
    if (omen.forAction === 'essence') {
      const essence = findEssence(essenceIdFromCurrency(currencyId));
      return Boolean(essence && essence.tier === 'perfect');
    }
    return currencyFamily(currencyId) === omen.forAction;
  }

  function finiteOrNull(value) {
    if (value == null || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  function priceLabel(quote) {
    if (!quote || typeof quote !== 'object') return '';
    const divine = finiteOrNull(quote.divine);
    const exalted = finiteOrNull(quote.exalted);
    const chaos = finiteOrNull(quote.chaos);
    if (divine != null && divine >= 1) return `${fmtSig(divine)} див.`;
    if (exalted != null && exalted < 50) return `${fmtSig(exalted)} экз.`;
    if (chaos != null) return `${fmtSig(chaos)} хаос`;
    if (divine != null) return `${fmtSig(divine)} див.`;
    if (exalted != null) return `${fmtSig(exalted)} экз.`;
    return '';
  }

  function priceStatusText() {
    const ps = payload?.priceStatus || null;
    let label = 'Цены ещё не загружены';
    if (ps?.mode === 'live') label = 'Живые цены poe.ninja';
    else if (ps?.mode === 'cache') label = 'Сохранённый кэш poe.ninja';
    else if (ps?.mode === 'degraded') label = 'Цены из кэша — сеть недоступна';
    else if (ps?.mode === 'empty') label = 'Прайс poe.ninja пока пуст';
    const bits = [label];
    if (ps?.league) bits.push(ps.league);
    if (ps?.updatedAt) bits.push(`обновлено ${relativeTime(ps.updatedAt)}`);
    return bits.join(' · ');
  }

  function essenceTierInfo(tier) {
    return ESSENCE_TIERS.find((t) => t.id === tier) || ESSENCE_TIERS[1];
  }

  function essenceShortName(name) {
    return String(name || '').replace(/^(?:Lesser|Greater|Perfect)\s+(Essence of .*)$/i, '$1');
  }

  function ensurePlanDefaults() {
    const available = essenceList().filter((e) => e && e.tier !== 'perfect');
    if (!available.length) {
      state.plan.essenceId = null;
      return;
    }
    if (!available.some((e) => e.id === state.plan.essenceId)) {
      const preferred = available.find((e) => e.tier === 'normal') || available[0];
      state.plan.essenceId = preferred.id;
    }
  }

  function syncEssenceTab(force = false) {
    const rarity = item()?.rarity;
    if (force) {
      state.essenceTab = rarity === 'rare' ? 'perfect' : 'normal';
      return;
    }
    if (rarity === 'rare' && state.essenceTab !== 'perfect') state.essenceTab = 'perfect';
    else if (rarity && rarity !== 'rare' && state.essenceTab === 'perfect') state.essenceTab = 'normal';
  }

  // ─────────────────────────── загрузка и слияние payload ───────────────────────────

  function applyPayload(next) {
    if (!next || typeof next !== 'object') return;
    const prevRarity = item()?.rarity || null;
    const nextPrices = next.prices && typeof next.prices === 'object' ? next.prices : (payload?.prices || {});
    payload = {
      ...(payload || {}),
      ...next,
      ok: next.ok !== false,
      item: Object.prototype.hasOwnProperty.call(next, 'item') ? next.item : (payload?.item || null),
      text: typeof next.text === 'string' ? next.text : (payload?.text || ''),
      prices: nextPrices,
      targets: Array.isArray(next.targets) ? next.targets : (payload?.targets || []),
      report: Array.isArray(next.report) ? next.report : [],
      currencies: Array.isArray(next.currencies) ? next.currencies : (payload?.currencies || []),
      essences: Array.isArray(next.essences) ? next.essences : (payload?.essences || []),
      omens: Array.isArray(next.omens) ? next.omens : (payload?.omens || []),
      baseTypes: Array.isArray(next.baseTypes) ? next.baseTypes : (payload?.baseTypes || []),
      historyDepth: Number.isFinite(Number(next.historyDepth)) ? Math.max(0, Number(next.historyDepth)) : (Number(payload?.historyDepth) || 0),
      priceStatus: next.priceStatus || payload?.priceStatus || null,
      base: Object.prototype.hasOwnProperty.call(next, 'base') ? next.base : (payload?.base || null),
      reportError: next.reportError || null,
    };
    state.targets = (payload.targets || [])
      .map((t) => (t && t.id ? { id: String(t.id) } : t && t.group ? { group: String(t.group) } : null))
      .filter(Boolean)
      .slice(0, 8);
    if (state.omen && !findOmen(state.omen)) state.omen = '';
    ensurePlanDefaults();
    const nextRarity = payload.item?.rarity || null;
    if (nextRarity !== prevRarity) {
      if (payload.item) syncEssenceTab(false);
      else state.essenceTab = 'normal';
    }
  }

  function applyPricePush(update) {
    if (!payload || !update) return;
    if (update.prices && typeof update.prices === 'object') {
      payload.prices = { ...(payload.prices || {}), ...update.prices };
    }
    if (update.priceStatus && typeof update.priceStatus === 'object') {
      payload.priceStatus = { ...(payload.priceStatus || {}), ...update.priceStatus };
    }
  }

  function initPickerFromPayload() {
    if (pickerInitialized || !payload) return;
    pickerInitialized = true;
    const it = payload.item;
    if (it) {
      state.picker.baseType = it.baseType || payload.base?.type || '';
      state.picker.baseId = it.baseId || null;
      state.picker.itemLevel = clampInt(it.itemLevel, 1, 100, 80);
      state.picker.quality = clampInt(it.quality, 0, 20, 0);
      state.picker.query = '';
      state.pickerOpen = false;
    } else {
      const types = Array.isArray(payload.baseTypes) ? payload.baseTypes : [];
      const preferred = types.find((t) => t && t.type === 'Ring') || types[0];
      state.picker.baseType = preferred?.type || '';
      state.picker.baseId = null;
      state.picker.itemLevel = 80;
      state.picker.quality = 0;
      state.pickerOpen = true;
    }
    syncEssenceTab(true);
    ensurePlanDefaults();
  }

  function loadingHtml() {
    return '<div class="advisor-loading"><div class="lens-spinner"></div><div><b>Загружаем конфигуратор крафта…</b><span>Подключаем базы предметов, пул модов и цены валют</span></div></div>';
  }

  async function ensureLoaded() {
    if (loaded) return;
    if (loadingPromise) return loadingPromise;
    loadingPromise = (async () => {
      try {
        const data = await api.getCraft();
        if (!data || data.ok === false) throw new Error(data?.message || 'Конфигуратор крафта вернул пустой ответ.');
        applyPayload(data);
        initPickerFromPayload();
        state.targetsContext = payload.item ? ctxKey(activeContext()) : (state.targets.length ? null : ctxKey(activeContext()));
        loaded = true;
        loadError = null;
        state.basesLoading = true;
        state.basesError = null;
        if (isActive()) render();
        await Promise.allSettled([refreshBases(), ensurePoolForActive()]);
      } catch (error) {
        console.error('[price-lens] craft load failed', error);
        loaded = false;
        loadError = error?.message || 'Не удалось загрузить конфигуратор крафта.';
        if (isActive()) renderLoadError();
        else liveChip();
      } finally {
        loadingPromise = null;
      }
    })();
    return loadingPromise;
  }

  // ─────────────────────────── базы ───────────────────────────

  async function refreshBases({ focusSearch = false, forceFocus = false, showLoading = false } = {}) {
    const seq = ++baseSearchSeq;
    state.basesLoading = true;
    state.basesError = null;
    if (showLoading) state.bases = [];
    let selectionChanged = false;
    try {
      const list = await api.searchCraftBases({ type: state.picker.baseType, query: state.picker.query, limit: 60 });
      if (seq !== baseSearchSeq) return;
      state.bases = Array.isArray(list) ? list : [];
      // Текущая база предмета могла не попасть в первые 60 результатов (например, нагрудники):
      // добавляем её в начало, чтобы выбор не «прыгал» при открытии панели.
      const itNow = payload?.item;
      if (
        itNow && payload?.base && !state.picker.query &&
        state.picker.baseId === itNow.baseId &&
        state.picker.baseType === (itNow.baseType || payload.base.type) &&
        !state.bases.some((b) => b.id === payload.base.id)
      ) {
        state.bases = [payload.base, ...state.bases].slice(0, 61);
      }
      if (!state.bases.some((b) => b.id === state.picker.baseId)) {
        const nextId = state.bases[0]?.id || null;
        if (nextId !== state.picker.baseId) selectionChanged = true;
        state.picker.baseId = nextId;
      }
    } catch (error) {
      if (seq !== baseSearchSeq) return;
      console.error('[price-lens] craft bases failed', error);
      state.bases = [];
      state.basesError = error?.message || 'Не удалось загрузить список баз.';
      if (state.picker.baseId) {
        state.picker.baseId = null;
        selectionChanged = true;
      }
    }
    if (seq !== baseSearchSeq) return;
    state.basesLoading = false;
    const activeId = document.activeElement?.id || '';
    const searchEl = document.getElementById('craft-base-search');
    const keepFocus = focusSearch && (forceFocus || activeId === 'craft-base-search');
    const caret = keepFocus && searchEl instanceof HTMLInputElement ? searchEl.selectionStart : null;
    if (!payload?.item && selectionChanged) {
      pickerContextChanged({ adoptTargets: !initialBaseSelectionDone });
    } else if (loaded && isActive()) {
      render();
    }
    if (!state.basesError) initialBaseSelectionDone = true;
    if (keepFocus) focusInput('craft-base-search', caret);
  }

  function focusInput(id, caret) {
    const el = document.getElementById(id);
    if (!(el instanceof HTMLInputElement)) return;
    el.focus({ preventScroll: true });
    if (caret != null) {
      try {
        const pos = Math.max(0, Math.min(el.value.length, Number(caret) || 0));
        el.setSelectionRange(pos, pos);
      } catch {
        /* некоторые типы input не поддерживают setSelectionRange */
      }
    }
  }

  function scheduleBaseSearch() {
    if (baseSearchTimer) clearTimeout(baseSearchTimer);
    baseSearchTimer = setTimeout(() => {
      baseSearchTimer = null;
      if (busy) return;
      refreshBases({ focusSearch: true });
    }, 240);
  }

  async function changeBaseType(value) {
    if (busy) return;
    if (baseSearchTimer) {
      clearTimeout(baseSearchTimer);
      baseSearchTimer = null;
    }
    state.picker.baseType = value;
    state.picker.query = '';
    state.picker.baseId = null;
    state.bases = [];
    state.basesError = null;
    state.basesLoading = true;
    render();
    await refreshBases();
  }

  async function clearBaseSearch() {
    if (baseSearchTimer) {
      clearTimeout(baseSearchTimer);
      baseSearchTimer = null;
    }
    baseSearchSeq++;
    state.picker.query = '';
    state.basesLoading = true;
    await refreshBases({ focusSearch: true, forceFocus: true });
  }

  async function retryBases() {
    if (busy || state.basesLoading) return;
    state.basesError = null;
    state.basesLoading = true;
    render();
    await refreshBases();
  }

  function selectBase(baseId) {
    if (busy || !baseId || state.picker.baseId === baseId) return;
    if (!state.bases.some((b) => b.id === baseId)) return;
    state.picker.baseId = baseId;
    pickerContextChanged();
  }

  // ─────────────────────────── пул модов ───────────────────────────

  function tierTextOf(tier) {
    const n = finiteOrNull(tier);
    return n != null ? `T${n}` : '';
  }

  function comparePoolEntries(a, b) {
    const ta = a.type === 'p' ? 0 : 1;
    const tb = b.type === 'p' ? 0 : 1;
    if (ta !== tb) return ta - tb;
    const ra = finiteOrNull(a.tier) ?? 999;
    const rb = finiteOrNull(b.tier) ?? 999;
    if (ra !== rb) return ra - rb;
    return String(a.group || '').localeCompare(String(b.group || '')) || (Number(b.level) || 0) - (Number(a.level) || 0);
  }

  function makePool(res) {
    const prefixes = Array.isArray(res?.prefixes) ? res.prefixes.filter(Boolean) : [];
    const suffixes = Array.isArray(res?.suffixes) ? res.suffixes.filter(Boolean) : [];
    const map = new Map();
    for (const entry of prefixes) map.set(entry.id, entry);
    for (const entry of suffixes) map.set(entry.id, entry);
    return {
      prefixes,
      suffixes,
      map,
      sorted: [...prefixes, ...suffixes].sort(comparePoolEntries),
    };
  }

  function getActivePool() {
    const ctx = activeContext();
    if (!ctx.baseId) return null;
    return poolCache.get(ctxKey(ctx)) || null;
  }

  function activePoolEntry(id) {
    return getActivePool()?.map.get(id) || null;
  }

  function ensurePoolForActive() {
    const ctx = activeContext();
    if (!ctx.baseId) return Promise.resolve();
    const key = ctxKey(ctx);
    poolError = null;
    if (poolCache.has(key)) return Promise.resolve();
    if (poolInflight.has(key)) return poolInflight.get(key);
    const task = (async () => {
      try {
        const res = await api.getCraftPool({ baseId: ctx.baseId, itemLevel: ctx.itemLevel });
        if (!res || res.ok === false) throw new Error(res?.message || 'Не удалось загрузить пул модов.');
        poolCache.set(key, makePool(res));
      } catch (error) {
        console.error('[price-lens] craft pool failed', error);
        if (ctxKey(activeContext()) === key) poolError = error?.message || 'Не удалось загрузить пул модов.';
      } finally {
        poolInflight.delete(key);
        if (loaded && isActive()) render();
      }
    })();
    poolInflight.set(key, task);
    return task;
  }

  function retryPool() {
    if (busy) return;
    poolError = null;
    const task = ensurePoolForActive();
    if (loaded && isActive()) render();
    return task;
  }

  function invalidateSimulation() {
    state.sim.result = null;
    state.sim.error = null;
  }

  function pickerContextChanged({ adoptTargets = false } = {}) {
    if (payload?.item) {
      if (loaded && isActive()) render();
      return;
    }
    invalidateSimulation();
    const key = ctxKey(activeContext());
    if (adoptTargets && state.targets.length && state.targetsContext == null) {
      // Цели были сохранены без предмета: при первом выборе базы считаем их относящимися к ней.
      state.targetsContext = key;
    } else if (state.targets.length && state.targetsContext !== key) {
      setTargetsLocal([], key);
    }
    ensurePoolForActive();
    if (loaded && isActive()) render();
  }

  // ─────────────────────────── цели крафта ───────────────────────────

  function targetKey(target) {
    if (!target) return '';
    return target.id ? `id:${target.id}` : target.group ? `group:${target.group}` : '';
  }

  function targetGroupOf(target, pool) {
    if (!target) return null;
    if (target.group) return target.group;
    return pool?.map.get(target.id)?.group || activePoolEntry(target.id)?.group || null;
  }

  function setTargetsLocal(nextTargets, contextKey = ctxKey(activeContext())) {
    state.targets = (nextTargets || [])
      .map((t) => (t && t.id ? { id: String(t.id) } : t && t.group ? { group: String(t.group) } : null))
      .filter(Boolean)
      .slice(0, 8);
    state.targetsContext = contextKey;
    const rev = ++targetRev;
    const snapshot = state.targets.map((t) => (t.id ? { id: t.id } : { group: t.group }));
    invalidateSimulation();
    targetChain = targetChain
      .then(async () => {
        try {
          const next = await api.setCraftTargets(snapshot);
          if (rev === targetRev && next && next.ok !== false) {
            applyPayload(next);
            state.targetsContext = contextKey;
            ensurePoolForActive();
            if (loaded && isActive()) render();
          }
        } catch (error) {
          console.error('[price-lens] craft targets sync failed', error);
          if (rev === targetRev) showToast('Не удалось сохранить цели крафта. Попробуйте ещё раз.', 'error');
        }
      })
      .catch((error) => {
        console.error('[price-lens] craft targets chain failed', error);
      });
    return targetChain;
  }

  function flushTargetSync() {
    return targetChain;
  }

  function addTarget(target) {
    if (busy || !target) return;
    if (state.targets.length >= 8) {
      showToast('Можно выбрать не больше 8 целевых модов.', 'info');
      return;
    }
    const key = targetKey(target);
    if (!key || state.targets.some((t) => targetKey(t) === key)) return;
    const pool = getActivePool();
    const group = targetGroupOf(target, pool);
    if (group && state.targets.some((t) => targetGroupOf(t, pool) === group)) {
      showToast('В этой группе уже выбрана цель: мод одной группы не может встретиться дважды.', 'info');
      return;
    }
    setTargetsLocal([...state.targets, target.group ? { group: target.group } : { id: target.id }]);
    render();
  }

  function removeTarget(key) {
    if (busy || !key) return;
    const next = state.targets.filter((t) => targetKey(t) !== key);
    if (next.length === state.targets.length) return;
    setTargetsLocal(next);
    render();
  }

  function clearTargets() {
    if (busy || !state.targets.length) return;
    setTargetsLocal([]);
    render();
  }

  function filteredPool(pool) {
    if (!pool) return [];
    const q = state.targetSearch.trim().toLowerCase();
    if (!q) return pool.sorted;
    const words = q.split(/\s+/).filter(Boolean);
    return pool.sorted.filter((entry) => {
      const hay = `${(entry.lines || []).join(' ')} ${poolEntryLines(entry).join(' ')} ${entry.affix || ''} ${entry.group || ''} ${(entry.tags || []).join(' ')} ${(entry.tags || []).map(tagRu).join(' ')} ${tierTextOf(entry.tier)}`.toLowerCase();
      return words.every((word) => hay.includes(word));
    });
  }

  function groupRuLines(group, pool = getActivePool()) {
    const members = pool ? pool.sorted.filter((e) => e.group === group) : [];
    const sample = members[0] ? poolEntryLines(members[0])[0] : '';
    return { members, sample };
  }

  function targetCountLabel(filteredCount, pool) {
    const total = (pool?.prefixes.length || 0) + (pool?.suffixes.length || 0);
    const query = state.targetSearch.trim();
    let text = `Показано ${fmtInt(filteredCount)} из ${fmtInt(total)}`;
    if (query) text += ` · фильтр «${query.length > 32 ? `${query.slice(0, 32)}…` : query}»`;
    return text;
  }

  function targetDisplayInfo(target, pool) {
    if (target.group) {
      const { members, sample } = groupRuLines(target.group, pool);
      const type = members[0]?.type || null;
      const badgeCls = type === 'p' ? 'is-p' : type === 's' ? 'is-s' : 'is-group';
      const badgeText = type === 'p' ? 'П' : type === 's' ? 'С' : 'ГР';
      const badgeTitle = type === 'p' ? 'Префикс: любой тир' : type === 's' ? 'Суффикс: любой тир' : 'Любой тир группы';
      const groupText = sample ? `Любой тир: ${sample}` : 'Любой тир группы';
      return {
        badgeHtml: `<span class="craft-type-badge ${badgeCls}" title="${esc(badgeTitle)}" aria-label="${esc(badgeTitle)}">${badgeText}</span>`,
        chipText: groupText,
        tierText: '',
        fullTitle: `${groupText}${members.length ? ` · доступно тиров: ${members.length}` : ''}`,
      };
    }
    const entry = pool?.map.get(target.id) || activePoolEntry(target.id);
    if (entry) {
      const tierText = tierTextOf(entry.tier);
      const lines = poolEntryLines(entry);
      const shown = lines.length ? lines : [entry.affix || target.id];
      return {
        badgeHtml: modTypeBadge(entry.type),
        chipText: `${shown[0]}${shown.length > 1 ? ' …' : ''}`,
        tierText,
        fullTitle: `${shown.join(' / ')}${tierText ? ` · ${tierText}` : ''} · ур. ${entry.level}`,
      };
    }
    return {
      badgeHtml: '<span class="craft-type-badge is-m" title="Мод">М</span>',
      chipText: target.id,
      tierText: '',
      fullTitle: target.id,
    };
  }

  function targetLabelByKey(key) {
    const raw = String(key || '');
    if (raw.startsWith('group:')) {
      const { sample } = groupRuLines(raw.slice('group:'.length));
      return sample ? `Любой тир: ${sample}` : 'Любой тир группы';
    }
    const entry = activePoolEntry(raw);
    if (entry) return `${poolEntryLines(entry).join(' / ') || raw}${tierTextOf(entry.tier) ? ` · ${tierTextOf(entry.tier)}` : ''}`;
    return raw;
  }

  // ─────────────────────────── моды и строки ───────────────────────────

  function modTypeBadge(type) {
    const map = {
      p: ['is-p', 'П', 'Префикс'],
      s: ['is-s', 'С', 'Суффикс'],
      c: ['is-c', 'О', 'Осквернённый мод'],
      e: ['is-e', 'Э', 'Мод сущности'],
    };
    const info = map[type] || ['is-m', 'М', 'Мод'];
    return `<span class="craft-type-badge ${info[0]}" title="${esc(info[2])}" aria-label="${esc(info[2])}">${info[1]}</span>`;
  }

  function renderLines(lines, rolls) {
    let index = 0;
    const list = Array.isArray(rolls) ? rolls : [];
    return (Array.isArray(lines) ? lines : []).map((line) => String(line ?? '').replace(/^\{variant:\d+\}/, '').replace(/\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/g, (_whole, lo, hi) => {
      const raw = index < list.length ? list[index] : lo;
      index++;
      const loNum = Number(lo);
      const hiNum = Number(hi);
      const rawNum = Number(raw);
      const value = Number.isFinite(rawNum) ? rawNum : (Number.isFinite(loNum) ? loNum : 0);
      const isInt = Number.isInteger(loNum) && Number.isInteger(hiNum);
      if (isInt) return String(Math.round(value));
      return String(Number(value.toFixed(2)));
    }));
  }

  function modDisplayLines(mod) {
    if (!mod) return [];
    const rolls = mod.rolls || [];
    // 1) Русский шаблон из ответа main (работает и для осквернённых имплиситов, и после перезапуска).
    const ruFromPayload = payload && payload.modLinesRu ? payload.modLinesRu[mod.id] : null;
    if (Array.isArray(ruFromPayload) && ruFromPayload.length) {
      const rendered = renderLines(ruFromPayload, rolls);
      if (rendered.length) return rendered;
    }
    // 2) Русский шаблон из пула модов базы.
    const entry = activePoolEntry(mod.id);
    if (entry && Array.isArray(entry.linesRu) && entry.linesRu.length) {
      const rendered = renderLines(entry.linesRu, rolls);
      if (rendered.length) return rendered;
    }
    // 3) Английские шаблоны — только как запасной вариант.
    if (entry && Array.isArray(entry.lines) && entry.lines.length) {
      const rendered = renderLines(entry.lines, rolls);
      if (rendered.length) return rendered;
    }
    const templateLines = payload && payload.modLines ? payload.modLines[mod.id] : null;
    if (Array.isArray(templateLines) && templateLines.length) {
      const rendered = renderLines(templateLines, rolls);
      if (rendered.length) return rendered;
    }
    const fromEvent = eventLines.get(mod.id);
    if (Array.isArray(fromEvent) && fromEvent.length) return fromEvent.slice();
    return [`[${mod.id || 'unknown'}]`];
  }

  function renderModCard(mod, { corrupt = false } = {}) {
    if (!mod) return '';
    const entry = corrupt ? null : activePoolEntry(mod.id);
    const type = mod.type || entry?.type || (corrupt ? 'c' : '');
    const lines = modDisplayLines(mod);
    const tierNum = finiteOrNull(entry?.tier);
    const tier = !corrupt ? tierNum : null;
    const level = finiteOrNull(mod.level) ?? finiteOrNull(entry?.level);
    const marks = [];
    if (mod.fractured) marks.push('<span class="craft-mark is-fractured">закреплён</span>');
    if (mod.essence) marks.push('<span class="craft-mark is-essence">сущность</span>');
    const lineHtml = lines.map((line) => `<div class="craft-mod-line">${esc(line)}${mod.fractured ? ' <span class="craft-fractured-tag">(закреплён)</span>' : ''}</div>`).join('');
    return (
      `<div class="craft-mod${mod.fractured ? ' is-fractured' : ''}${mod.essence ? ' is-essence' : ''}">` +
      '<div class="craft-mod-head">' +
      modTypeBadge(corrupt && type !== 'c' ? 'c' : type) +
      '<div class="craft-mod-meta">' +
      (tier ? `<span class="craft-tier" title="Тир мода">T${esc(tier)}</span>` : '') +
      (level != null ? `<span class="craft-mod-level" title="Уровень мода">ур. ${esc(level)}</span>` : '') +
      marks.join('') +
      '</div></div>' +
      `<div class="craft-mod-lines">${lineHtml}</div>` +
      '</div>'
    );
  }

  // ─────────────────────────── отрисовка: каркас и топбар ───────────────────────────

  function liveChip() {
    const chip = document.getElementById('craft-live-chip');
    if (!chip) return;
    const span = chip.querySelector('span');
    if (!span) return;
    chip.classList.remove('is-live', 'is-ready', 'is-error');
    if (loadError) {
      chip.classList.add('is-error');
      span.textContent = 'Крафт · ошибка загрузки';
      return;
    }
    if (!payload) {
      span.textContent = 'Крафт · ожидание базы';
      return;
    }
    const it = payload.item;
    if (!it) {
      chip.classList.add('is-ready');
      span.textContent = 'Крафт · ожидание базы';
      return;
    }
    if (it.corrupted) {
      chip.classList.add('is-error');
      span.textContent = 'Крафт · предмет осквернён';
      return;
    }
    chip.classList.add('is-live');
    span.textContent = 'Крафт · предмет создан';
  }

  function renderLoadError() {
    liveChip();
    root.innerHTML =
      '<div class="craft-card craft-load-error">' +
      `<div class="craft-empty-icon is-error">${ICON.warn}</div>` +
      '<b>Не удалось загрузить конфигуратор крафта</b>' +
      `<span>${esc(loadError || 'Проверьте приложение и попробуйте ещё раз.')}</span>` +
      `<button class="btn btn-secondary btn-sm" type="button" data-action="retry-load">${ICON.refresh}<span>Повторить</span></button>` +
      '</div>';
  }

  function renderTopbar() {
    const it = item();
    if (!it) {
      return (
        '<section class="craft-topbar is-empty">' +
        `<span class="craft-topbar-icon">${ICON.gem}</span>` +
        '<div class="craft-topbar-copy">' +
        '<span class="craft-topbar-kicker">ТЕКУЩИЙ ПРЕДМЕТ</span>' +
        '<div class="craft-topbar-title"><b>Предмет не создан</b></div>' +
        '<span class="craft-topbar-sub">Выберите базу слева и создайте предмет, чтобы начать крафт.</span>' +
        '</div></section>'
      );
    }
    const base = payload.base || {};
    const baseName = baseRu(base) || it.baseName || 'Предмет';
    const rawType = base.type || it.baseType || '';
    const info = rarityMeta(it.rarity);
    const depth = Math.max(0, Number(payload.historyDepth) || 0);
    const disabled = busy ? ' disabled' : '';
    const undoLabel = busy === 'undo' ? 'Отменяем…' : `Отменить${depth > 1 ? ` ×${depth}` : ''}`;
    return (
      '<section class="craft-topbar">' +
      `<span class="craft-topbar-icon">${baseGlyph(base, it)}</span>` +
      '<div class="craft-topbar-copy">' +
      '<span class="craft-topbar-kicker">ТЕКУЩИЙ ПРЕДМЕТ</span>' +
      `<div class="craft-topbar-title"><b>${esc(baseName)}</b><span class="craft-chip craft-rarity-chip is-${esc(it.rarity || 'normal')}">${esc(info.label)}</span>${it.corrupted ? '<span class="craft-chip is-corrupted">Осквернён</span>' : ''}</div>` +
      `<span class="craft-topbar-sub">${esc(typeRu(rawType))} · уровень предмета ${esc(it.itemLevel)} · качество +${esc(it.quality || 0)}%</span>` +
      '</div>' +
      '<div class="craft-topbar-actions">' +
      `<button class="btn btn-secondary btn-sm" type="button" data-action="copy-text" title="Скопировать текст предмета в формате игры"${disabled}>${ICON.copy}<span>${busy === 'copy' ? 'Копируем…' : 'Скопировать текст'}</span></button>` +
      `<button class="btn btn-secondary btn-sm" type="button" data-action="equip-item" title="Добавить предмет в экипировку конфигуратора билда"${disabled}>${ICON.equip}<span>${busy === 'equip' ? 'Примеряем…' : 'Примерить в билде'}</span></button>` +
      (depth > 0
        ? `<button class="btn btn-ghost btn-sm craft-undo-btn" type="button" data-action="undo" title="Доступно шагов отмены: ${esc(depth)}"${disabled}>${ICON.undo}<span>${esc(undoLabel)}</span></button>`
        : '') +
      '</div></section>'
    );
  }

  function panelHead(eyebrow, title, sub, right = '') {
    return (
      '<div class="craft-panel-head">' +
      '<div class="craft-panel-head-copy">' +
      `<div class="craft-panel-eyebrow">${esc(eyebrow)}</div>` +
      `<h3 class="craft-panel-title">${esc(title)}</h3>` +
      (sub ? `<p class="craft-panel-sub">${esc(sub)}</p>` : '') +
      '</div>' +
      (right || '') +
      '</div>'
    );
  }

  // ─────────────────────────── отрисовка: выбор базы ───────────────────────────

  function baseRequirementText(base) {
    const req = base?.req || {};
    const bits = [];
    if (Number(req.level) > 0) bits.push(`ур. ${Number(req.level)}`);
    if (Number(req.str) > 0) bits.push(`сила ${Number(req.str)}`);
    if (Number(req.dex) > 0) bits.push(`ловк. ${Number(req.dex)}`);
    if (Number(req.int) > 0) bits.push(`инт. ${Number(req.int)}`);
    return bits.length ? `треб. ${bits.join(' · ')}` : 'без требований';
  }

  function baseStatSummary(base) {
    const bits = [];
    const w = base?.weapon || null;
    const a = base?.armour || null;
    if (w) {
      const pmin = Number(w.PhysicalMin);
      const pmax = Number(w.PhysicalMax);
      if (Number.isFinite(pmin) || Number.isFinite(pmax)) bits.push(`физ. урон ${fmtStat(Number.isFinite(pmin) ? pmin : 0, 0)}–${fmtStat(Number.isFinite(pmax) ? pmax : 0, 0)}`);
      if (finiteOrNull(w.CritChanceBase) != null) bits.push(`крит ${fmtStat(Number(w.CritChanceBase), 1)}%`);
      if (finiteOrNull(w.AttackRateBase) != null) bits.push(`${fmtStat(Number(w.AttackRateBase), 2)} атак/с`);
    }
    if (a) {
      if (Number(a.Armour) > 0) bits.push(`броня ${fmtStat(Number(a.Armour), 0)}`);
      if (Number(a.Evasion) > 0) bits.push(`уклонение ${fmtStat(Number(a.Evasion), 0)}`);
      if (Number(a.EnergyShield) > 0) bits.push(`ЭЩ ${fmtStat(Number(a.EnergyShield), 0)}`);
      if (Number(a.Ward) > 0) bits.push(`рун. барьер ${fmtStat(Number(a.Ward), 0)}`);
      if (Number(a.BlockChance) > 0) bits.push(`блок ${fmtStat(Number(a.BlockChance), 0)}%`);
    }
    return bits.length ? bits.join(' · ') : 'без боевых характеристик';
  }

  function baseTypeOptionsHtml() {
    const types = Array.isArray(payload?.baseTypes) ? payload.baseTypes : [];
    const counts = new Map(types.filter((t) => t && t.type).map((t) => [t.type, t.count]));
    const names = [...new Set([...types.map((t) => t?.type), state.picker.baseType].filter(Boolean))];
    names.sort((a, b) => typeRu(a).localeCompare(typeRu(b), 'ru'));
    return names
      .map((type) => `<option value="${esc(type)}"${type === state.picker.baseType ? ' selected' : ''}>${esc(typeRu(type))}${counts.has(type) ? ` · ${esc(counts.get(type))}` : ''}</option>`)
      .join('');
  }

  function renderBaseOption(base) {
    const selected = base.id === state.picker.baseId;
    const glyph = baseGlyph(base);
    const summary = baseStatSummary(base);
    const disabled = busy ? ' disabled' : '';
    const ruName = baseRu(base) || base.id;
    return (
      `<button class="craft-base-option${selected ? ' is-selected' : ''}" type="button" data-action="select-base" data-base-id="${esc(base.id)}" title="${esc(`${ruName} · ${baseRequirementText(base)} · ${summary}`)}"${disabled}>` +
      `<span class="craft-base-mark">${glyph}</span>` +
      '<span class="craft-base-copy">' +
      `<b>${esc(ruName)}</b>` +
      `<small>${esc(typeRu(base.type))} · ${esc(baseRequirementText(base))}</small>` +
      `<em>${esc(summary)}</em>` +
      '</span>' +
      `<span class="craft-base-check">${ICON.check}</span>` +
      '</button>'
    );
  }

  function renderBasePicker() {
    const it = item();
    if (it && !state.pickerOpen) {
      const base = payload.base || {};
      const baseName = baseRu(base) || it.baseName || 'Предмет';
      const rawType = base.type || it.baseType || '';
      return (
        '<section class="craft-card craft-base-card is-compact">' +
        '<div class="craft-base-compact">' +
        `<span class="craft-base-compact-icon">${baseGlyph(base, it)}</span>` +
        '<div class="craft-base-compact-copy">' +
        '<span class="craft-panel-eyebrow">ТЕКУЩАЯ БАЗА</span>' +
        `<b>${esc(baseName)}</b>` +
        `<small>${esc(typeRu(rawType))} · уровень предмета ${esc(it.itemLevel)} · качество +${esc(it.quality || 0)}%</small>` +
        '</div>' +
        `<button class="btn btn-secondary btn-sm" type="button" data-action="toggle-picker"${busy ? ' disabled' : ''}>${ICON.refresh}<span>Сменить базу</span></button>` +
        '</div></section>'
      );
    }

    const expanded = !it || state.pickerOpen;
    const toggleBtn = it
      ? `<button class="btn btn-ghost btn-sm craft-head-toggle" type="button" data-action="toggle-picker"${busy ? ' disabled' : ''}>${ICON.chevron}<span>Свернуть</span></button>`
      : '';
    let body = '';
    if (it) {
      body += `<div class="craft-callout is-warn">${ICON.warn}<span>Создание нового предмета перезапишет текущий и очистит историю отмены. Цели крафта сохранятся, только если база и уровень предмета останутся прежними.</span></div>`;
    }
    body +=
      '<div class="craft-field">' +
      '<label class="craft-label" for="craft-base-type">Тип базы</label>' +
      `<div class="select-wrap"><select id="craft-base-type"${busy ? ' disabled' : ''}>${baseTypeOptionsHtml()}</select></div>` +
      '</div>' +
      '<div class="craft-field">' +
      '<div class="craft-slider-head">' +
      '<label class="craft-label" for="craft-item-level-num">Уровень предмета</label>' +
      '<span class="craft-slider-value"><output id="craft-item-level-output" for="craft-item-level-range" hidden>' + esc(state.picker.itemLevel) + '</output><input class="craft-num" id="craft-item-level-num" type="number" min="1" max="100" step="1" value="' + esc(state.picker.itemLevel) + '" aria-label="Уровень предмета" inputmode="numeric"' + (busy ? ' disabled' : '') + ' /></span>' +
      '</div>' +
      `<input class="craft-range" id="craft-item-level-range" type="range" min="1" max="100" step="1" value="${esc(state.picker.itemLevel)}" aria-label="Уровень предмета (ползунок)"${busy ? ' disabled' : ''} />` +
      '<small class="craft-slider-note">Чем выше уровень, тем больше модов доступно в пуле.</small>' +
      '</div>' +
      '<div class="craft-field">' +
      '<div class="craft-slider-head">' +
      '<label class="craft-label" for="craft-quality-num">Качество, %</label>' +
      '<span class="craft-slider-value"><output id="craft-quality-output" for="craft-quality-range" hidden>' + esc(state.picker.quality) + '%</output><input class="craft-num" id="craft-quality-num" type="number" min="0" max="20" step="1" value="' + esc(state.picker.quality) + '" aria-label="Качество предмета" inputmode="numeric"' + (busy ? ' disabled' : '') + ' /></span>' +
      '</div>' +
      `<input class="craft-range" id="craft-quality-range" type="range" min="0" max="20" step="1" value="${esc(state.picker.quality)}" aria-label="Качество предмета (ползунок)"${busy ? ' disabled' : ''} />` +
      '</div>';

    body +=
      '<div class="craft-search">' +
      ICON.search +
      `<input id="craft-base-search" type="text" value="${esc(state.picker.query)}" placeholder="Поиск базы: кольцо, Shortbow, Ring…" autocomplete="off" spellcheck="false" enterkeyhint="search" aria-label="Поиск базы по названию"${busy ? ' disabled' : ''} />` +
      `<button class="craft-search-clear" type="button" data-action="clear-base-search" aria-label="Очистить поиск базы" title="Очистить поиск"${state.picker.query ? '' : ' hidden'}${busy ? ' disabled' : ''}>×</button>` +
      '</div>';

    const selected = selectedPickerBase();
    body += `<div class="craft-base-results-head"><span>${state.basesLoading ? 'Обновляем список…' : `Найдено баз: ${fmtInt(state.bases.length)}`}</span><span>${selected ? 'выбрана одна база' : 'выберите базу'}</span></div>`;

    let resultsHtml = '';
    if (state.basesError) {
      resultsHtml = `<div class="craft-inline-state is-error">${ICON.warn}<span>${esc(state.basesError)}</span><button class="btn btn-secondary btn-sm" type="button" data-action="retry-bases"${busy ? ' disabled' : ''}>${ICON.refresh}<span>Повторить</span></button></div>`;
    } else if (state.bases.length) {
      resultsHtml = state.bases.map(renderBaseOption).join('');
    } else if (state.basesLoading) {
      resultsHtml = `<div class="craft-inline-state"><span class="craft-spinner is-light"></span><span>Загружаем базы предметов…</span></div>`;
    } else {
      resultsHtml = '<div class="craft-inline-state"><span>По запросу ничего не найдено. Поиск идёт по русскому или английскому названию базы — например, «кольцо» или Shortbow.</span></div>';
    }

    body +=
      `<div class="craft-base-results" id="craft-base-results">${resultsHtml}</div>` +
      '<div class="craft-picked">' +
      '<span>Выбрано</span>' +
      `<b>${selected ? esc(baseRu(selected)) : '—'}</b>` +
      `<small>${selected ? esc(`${typeRu(selected.type)} · ${baseRequirementText(selected)}`) : (state.basesLoading ? 'Загружаем список баз…' : 'Выберите базу из списка выше')}</small>` +
      '</div>' +
      `<button class="btn btn-primary craft-create-btn" type="button" data-action="create-item"${!selected || busy ? ' disabled' : ''}>` +
      (busy === 'create' ? '<span class="craft-spinner"></span><span>Создаём предмет…</span>' : `${ICON.plus}<span>${it ? 'Создать новый предмет' : 'Создать предмет'}</span>`) +
      '</button>' +
      `<div class="craft-picker-hint">${it ? 'Текущий предмет и история отмены будут заменены новым обычным предметом.' : `Новый обычный предмет: ${selected ? esc(baseRu(selected)) : 'база не выбрана'} · уровень предмета ${esc(state.picker.itemLevel)} · качество +${esc(state.picker.quality)}%.`}</div>`;

    return (
      '<section class="craft-card craft-base-card">' +
      panelHead('01 · ОСНОВА', it ? 'Новый предмет' : 'Создание предмета', it ? 'Смена базы начнёт крафт заново.' : 'Выберите базу, уровень предмета и качество.', toggleBtn) +
      (expanded ? body : '') +
      '</section>'
    );
  }

  // ─────────────────────────── отрисовка: превью предмета ───────────────────────────

  function renderImplicit(it, base) {
    let lines = [];
    let rolls = [];
    const ruTemplates = payload && Array.isArray(payload.implicitRu) && payload.implicitRu.length
      ? payload.implicitRu
      : base && Array.isArray(base.implicitRu) && base.implicitRu.length
        ? base.implicitRu
        : null;
    if (it.implicit && Array.isArray(it.implicit.lines) && it.implicit.lines.length) {
      lines = ruTemplates || it.implicit.lines;
      rolls = Array.isArray(it.implicit.rolls) ? it.implicit.rolls : [];
    } else if (ruTemplates) {
      lines = ruTemplates;
    } else if (!it.implicit && base?.implicit) {
      lines = String(base.implicit).split('\n').map((s) => s.trim()).filter(Boolean);
    }
    if (!lines.length) return '';
    const rendered = renderLines(lines, rolls);
    return (
      '<div class="craft-item-implicit">' +
      '<div class="craft-implicit-label">Имплицит</div>' +
      rendered.map((line) => `<div class="craft-implicit-line">${esc(line)}</div>`).join('') +
      '</div>'
    );
  }

  function renderAffixSection(kind, title, mods, cap) {
    const count = mods.length;
    let body = mods.map((mod) => renderModCard(mod)).join('');
    const free = Math.max(0, cap - count);
    if (cap > 0) {
      for (let i = 0; i < free; i++) body += `<div class="craft-slot-empty">Свободный слот ${kind === 'p' ? 'префикса' : 'суффикса'}</div>`;
    } else {
      body += '<div class="craft-slot-empty is-muted">У обычного предмета нет аффиксов</div>';
    }
    return (
      `<div class="craft-affix-section craft-affix-${kind}">` +
      `<div class="craft-section-label"><span>${esc(title)}</span><span class="craft-section-count">${esc(count)}/${esc(cap)}</span></div>` +
      `<div class="craft-mod-list">${body}</div>` +
      '</div>'
    );
  }

  function collectBaseStats(base, it) {
    const rows = [];
    const weapon = base?.weapon || it?.weapon || null;
    const armour = base?.armour || it?.armour || null;

    function num(value) {
      if (value == null || value === '') return null;
      const n = Number(value);
      return Number.isFinite(n) ? n : null;
    }

    if (weapon) {
      const pmin = num(weapon.PhysicalMin);
      const pmax = num(weapon.PhysicalMax);
      if (pmin != null || pmax != null) rows.push({ label: 'Физ. урон', value: `${fmtStat(pmin ?? 0, 0)}–${fmtStat(pmax ?? 0, 0)}` });
      const elemental = [
        ['Fire', 'Урон огнём'],
        ['Cold', 'Урон холодом'],
        ['Lightning', 'Урон молнией'],
        ['Chaos', 'Урон хаосом'],
      ];
      for (const [key, label] of elemental) {
        const min = num(weapon[`${key}Min`]);
        const max = num(weapon[`${key}Max`]);
        if (min != null || max != null) rows.push({ label, value: `${fmtStat(min ?? 0, 0)}–${fmtStat(max ?? 0, 0)}` });
      }
      const crit = num(weapon.CritChanceBase);
      if (crit != null) rows.push({ label: 'Крит. шанс', value: `${fmtStat(crit, 1)}%` });
      const aps = num(weapon.AttackRateBase);
      if (aps != null) rows.push({ label: 'Атак в секунду', value: fmtStat(aps, 2) });
      const reload = num(weapon.ReloadTimeBase);
      if (reload != null) rows.push({ label: 'Перезарядка', value: `${fmtStat(reload, 2)} с` });
    }

    if (armour) {
      const defences = [
        ['Armour', 'Броня'],
        ['Evasion', 'Уклонение'],
        ['EnergyShield', 'Энергощит'],
        ['Ward', 'Рунический барьер'],
      ];
      for (const [key, label] of defences) {
        const value = num(armour[key]);
        if (value != null && value > 0) rows.push({ label, value: fmtStat(value, 0) });
      }
      const block = num(armour.BlockChance);
      if (block != null && block > 0) rows.push({ label: 'Блок', value: `${fmtStat(block, 1)}%` });
      const move = num(armour.MovementPenalty);
      if (move != null && move > 0) rows.push({ label: 'Штраф к скорости', value: `−${fmtStat(move * 100, 1)}%` });
    }
    return rows;
  }

  function previewActionButtons() {
    const disabled = busy ? ' disabled' : '';
    return (
      '<div class="craft-item-actions">' +
      `<button class="btn btn-secondary btn-sm" type="button" data-action="copy-text"${disabled}>${ICON.copy}<span>${busy === 'copy' ? 'Копируем…' : 'Скопировать текст'}</span></button>` +
      `<button class="btn btn-primary btn-sm craft-equip-btn" type="button" data-action="equip-item"${disabled}>${ICON.equip}<span>${busy === 'equip' ? 'Примеряем…' : 'Примерить в билде'}</span></button>` +
      '</div>'
    );
  }

  function renderItemPreview() {
    const it = item();
    if (!it) {
      return (
        '<section class="craft-card craft-item-empty">' +
        `<div class="craft-empty-icon">${ICON.gem}</div>` +
        '<h3>Предмет ещё не создан</h3>' +
        '<p>Выберите базу в панели выше и нажмите «Создать предмет». Здесь появится карточка предмета в стиле игрового тултипа: имплицит, префиксы, суффиксы, осквернённые моды и характеристики базы.</p>' +
        '</section>'
      );
    }

    const base = payload.base || {};
    const baseName = baseRu(base) || it.baseName || 'Предмет';
    const rawType = base.type || it.baseType || '';
    const rarity = RARITY[it.rarity] ? it.rarity : 'normal';
    const info = rarityMeta(rarity);
    const mods = Array.isArray(it.mods) ? it.mods : [];
    const prefixes = mods.filter((m) => m && m.type === 'p');
    const suffixes = mods.filter((m) => m && m.type === 's');
    const corruptMods = Array.isArray(it.corruptMods) ? it.corruptMods : [];
    const hasFractured = mods.some((m) => m && m.fractured);
    const hasEssence = mods.some((m) => m && m.essence);
    const implicitHtml = renderImplicit(it, base);
    const stats = collectBaseStats(base, it);

    const chips = [
      `<span class="craft-chip craft-rarity-chip is-${esc(rarity)}">${esc(info.label)}</span>`,
      `<span class="craft-chip">Уровень предмета ${esc(it.itemLevel)}</span>`,
      `<span class="craft-chip is-quality">Качество +${esc(it.quality || 0)}%</span>`,
      hasFractured ? '<span class="craft-chip is-fractured">Есть закреплённый мод</span>' : '',
      hasEssence ? '<span class="craft-chip is-essence">Мод сущности</span>' : '',
      it.corrupted ? '<span class="craft-chip is-corrupted">Осквернён</span>' : '',
    ].join('');

    const corruptSection = corruptMods.length
      ? '<div class="craft-item-corrupt">' +
        '<div class="craft-tooltip-divider"></div>' +
        `<div class="craft-section-label"><span>Осквернённые моды</span><span class="craft-section-count">${esc(corruptMods.length)}</span></div>` +
        `<div class="craft-mod-list">${corruptMods.map((mod) => renderModCard(mod, { corrupt: true })).join('')}</div>` +
        '</div>'
      : '';

    const corruptedBanner = it.corrupted
      ? `<div class="craft-corrupted-banner">${ICON.lock}<div><b>Предмет осквернён — дальнейшие изменения невозможны</b><span>Валюты и предзнаменования больше не действуют. Можно отменить последний шаг или создать новый предмет на другой базе.</span></div></div>`
      : '';

    const statsHtml =
      '<div class="craft-base-stats">' +
      '<div class="craft-stats-title"><span>Характеристики базы</span><small>базовые значения</small></div>' +
      (stats.length
        ? `<div class="craft-stats-grid">${stats.map((s) => `<div class="craft-stat"><span>${esc(s.label)}</span><b>${esc(s.value)}</b></div>`).join('')}</div>`
        : '<div class="craft-stat-empty">У этой базы нет защитных или оружейных характеристик.</div>') +
      '</div>';

    return (
      `<section class="craft-card craft-item-card craft-rarity-${esc(rarity)}${it.corrupted ? ' is-corrupted' : ''}">` +
      '<div class="craft-item-tooltip">' +
      '<div class="craft-item-head">' +
      `<div class="craft-item-kicker">${esc(info.label)} предмет</div>` +
      `<h3 class="craft-item-name">${esc(baseName)}</h3>` +
      `<div class="craft-item-type">${esc(typeRu(rawType))}</div>` +
      `<div class="craft-item-chips">${chips}</div>` +
      '</div>' +
      (implicitHtml ? `<div class="craft-tooltip-divider"></div>${implicitHtml}` : '') +
      '<div class="craft-tooltip-divider"></div>' +
      renderAffixSection('p', 'Префиксы', prefixes, info.caps.p) +
      renderAffixSection('s', 'Суффиксы', suffixes, info.caps.s) +
      corruptSection +
      corruptedBanner +
      statsHtml +
      '</div>' +
      previewActionButtons() +
      '</section>'
    );
  }

  // ─────────────────────────── отрисовка: инструменты крафта ───────────────────────────

  function currencyAvailability(currencyId, def) {
    const it = item();
    if (!it) return { disabled: true, reason: 'Сначала создайте предмет' };
    if (it.corrupted) return { disabled: true, reason: 'Предмет осквернён — изменения невозможны' };
    if (def?.minModLevel && Number(it.itemLevel) < Number(def.minModLevel)) {
      return { disabled: true, reason: `Нужен предмет с уровнем ≥ ${def.minModLevel}: валюта добавляет моды уровня ${def.minModLevel}+` };
    }
    const rarity = it.rarity || 'normal';
    const mods = Array.isArray(it.mods) ? it.mods : [];
    const total = mods.length;
    const removable = mods.filter((m) => m && !m.fractured);
    const id = currencyId;

    if (id.startsWith('transmutation')) {
      return rarity === 'normal' ? { disabled: false, reason: '' } : { disabled: true, reason: 'Применяется только к обычному предмету' };
    }
    if (id === 'alchemy') {
      return rarity === 'normal' || rarity === 'magic'
        ? { disabled: false, reason: '' }
        : { disabled: true, reason: 'Применяется только к обычному или волшебному предмету' };
    }
    if (id.startsWith('regal')) {
      return rarity === 'magic' ? { disabled: false, reason: '' } : { disabled: true, reason: 'Применяется только к волшебному предмету' };
    }
    if (id.startsWith('augmentation')) {
      if (rarity !== 'magic') return { disabled: true, reason: 'Применяется только к волшебному предмету' };
      if (total >= 2) return { disabled: true, reason: 'У волшебного предмета уже 2 аффикса' };
      return { disabled: false, reason: '' };
    }
    if (id.startsWith('exalted')) {
      if (rarity !== 'rare') return { disabled: true, reason: 'Применяется только к редкому предмету' };
      if (total >= 6) return { disabled: true, reason: 'У редкого предмета уже 6 аффиксов' };
      return { disabled: false, reason: '' };
    }
    if (id.startsWith('chaos')) {
      if (rarity !== 'rare') return { disabled: true, reason: 'Применяется только к редкому предмету' };
      if (!removable.length) return { disabled: true, reason: mods.length ? 'Все моды закреплены' : 'На предмете нет модов' };
      return { disabled: false, reason: '' };
    }
    if (id === 'annulment') {
      if (rarity !== 'magic' && rarity !== 'rare') return { disabled: true, reason: 'Применяется к волшебному или редкому предмету' };
      if (!removable.length) return { disabled: true, reason: mods.length ? 'Все моды закреплены' : 'На предмете нет модов' };
      return { disabled: false, reason: '' };
    }
    if (id === 'divine') {
      if (rarity === 'normal') return { disabled: true, reason: 'На обычном предмете нечего перебрасывать' };
      return { disabled: false, reason: '' };
    }
    if (id === 'vaal') {
      return rarity === 'magic' || rarity === 'rare'
        ? { disabled: false, reason: '' }
        : { disabled: true, reason: 'В этой модели Сфера ваал применяется к волшебному или редкому предмету' };
    }
    if (id === 'fracturing') {
      if (rarity !== 'rare') return { disabled: true, reason: 'Применяется только к редкому предмету' };
      if (mods.some((m) => m && m.fractured)) return { disabled: true, reason: 'На предмете уже есть закреплённый мод' };
      if (mods.length < 4) return { disabled: true, reason: 'Нужно минимум 4 мода на редком предмете' };
      return { disabled: false, reason: '' };
    }
    return { disabled: false, reason: '' };
  }

  function essenceAvailability(essence) {
    const it = item();
    if (!it) return { disabled: true, reason: 'Сначала создайте предмет' };
    if (it.corrupted) return { disabled: true, reason: 'Предмет осквернён — изменения невозможны' };
    const rarity = it.rarity || 'normal';
    const mods = Array.isArray(it.mods) ? it.mods : [];
    if (essence.tier === 'perfect') {
      if (rarity !== 'rare') return { disabled: true, reason: 'Совершенная сущность применяется только к редкому предмету' };
      if (!mods.some((m) => m && !m.fractured)) return { disabled: true, reason: 'Нужен незакреплённый мод для замены' };
      return { disabled: false, reason: '' };
    }
    if (rarity !== 'magic') return { disabled: true, reason: 'Применяется к волшебному предмету: он станет редким' };
    return { disabled: false, reason: '' };
  }

  function currencyButtonHtml(currencyId, def, options = {}) {
    const availability = options.essence ? essenceAvailability(options.essence) : currencyAvailability(currencyId, def);
    const disabled = Boolean(busy || availability.disabled);
    const priceText = priceLabel(priceMap()[currencyId]);
    const omenMatch = !disabled && Boolean(state.omen) && omenMatchesCurrency(state.omen, currencyId);
    const titleParts = [];
    const ruTitle = def.ru || def.name;
    if (availability.disabled) titleParts.push(availability.reason);
    else if (busy) titleParts.push('Выполняется действие…');
    else titleParts.push(`Применить: ${ruTitle}`);
    if (def.minModLevel) titleParts.push(`моды от ${def.minModLevel} уровня`);
    if (options.essence) titleParts.push(`полное название: ${essenceRuFull(options.essence)}`);
    titleParts.push(priceText ? `Цена: ${priceText}` : 'Цена: нет в кэше poe.ninja');
    if (omenMatch) titleParts.push('Совместимо с выбранным предзнаменованием');
    const displayName = options.displayName || ruTitle;
    const metaLabel = options.metaLabel != null ? options.metaLabel : '';
    return (
      `<button class="craft-currency${omenMatch ? ' is-omen-match' : ''}${options.essence ? ' craft-essence-btn' : ''}" type="button" data-action="apply-currency" data-currency="${esc(currencyId)}" title="${esc(titleParts.join(' · '))}" aria-label="${esc(`${displayName}. ${availability.disabled ? availability.reason : 'Применить'}`)}"${disabled ? ' disabled' : ''}>` +
      `<span class="craft-currency-name">${esc(displayName)}</span>` +
      `<span class="craft-currency-meta">${metaLabel ? `<span class="craft-currency-ru">${esc(metaLabel)}</span>` : ''}${priceText ? `<span class="craft-currency-cost">${esc(priceText)}</span>` : ''}</span>` +
      '</button>'
    );
  }

  function renderEssenceGroup() {
    const essences = essenceList();
    if (!essences.length) return '';
    const groups = ESSENCE_TIERS.map((tier) => ({
      ...tier,
      items: essences
        .filter((e) => e && e.tier === tier.id)
        .sort((a, b) => essenceRuShort(a).localeCompare(essenceRuShort(b), 'ru')),
    }));
    if (!groups.some((g) => g.id === state.essenceTab)) state.essenceTab = 'normal';
    const active = groups.find((g) => g.id === state.essenceTab) || groups[1] || groups[0];
    const tabs = groups
      .map((g) => (
        `<button class="craft-essence-tab${g.id === active.id ? ' is-active' : ''}" type="button" role="tab" aria-selected="${g.id === active.id ? 'true' : 'false'}" data-action="essence-tab" data-tier="${esc(g.id)}" id="craft-essence-tab-${esc(g.id)}"${busy ? ' disabled' : ''}>${esc(g.label)} <i>${esc(g.items.length)}</i></button>`
      ))
      .join('');
    const list = active.items.length
      ? `<div class="craft-tools-grid craft-essence-grid">${active.items.map((essence) => currencyButtonHtml(`essence:${essence.id}`, { id: `essence:${essence.id}`, name: essence.name, ru: essence.ru || essence.name, action: 'essence', tier: essence.tier }, { essence, displayName: essenceRuShort(essence), metaLabel: `${essenceTierInfo(essence.tier).ru}${essence.tierLevel != null ? ` · ур. ${essence.tierLevel}` : ''}` })).join('')}</div>`
      : '<div class="craft-pool-empty">В этой категории нет сущностей.</div>';
    const hint = active.id === 'perfect'
      ? 'Заменяют один случайный мод на редком предмете; с предзнаменованиями кристаллизации — выбранный тип аффикса.'
      : 'Волшебный предмет становится редким и получает гарантированный мод сущности.';
    return (
      '<div class="craft-tool-group craft-essence-group">' +
      `<div class="craft-tool-group-head"><h4>Сущности</h4><span>${esc(hint)}</span></div>` +
      `<div class="craft-essence-tabs" role="tablist" aria-label="Тиры сущностей">${tabs}</div>` +
      list +
      '</div>'
    );
  }

  function renderOmenBox() {
    const omens = omenList();
    if (!omens.length) return '';
    const selected = findOmen(state.omen);
    const options = ['<option value="">Без предзнаменования</option>']
      .concat(omens.map((omen) => {
        const priceText = priceLabel(priceMap()[`omen:${omen.id}`]);
        const family = FAMILY_LABEL[omen.forAction] || omen.forAction || 'валюты';
        const label = `${omenRu(omen)} — действует на: ${family}${priceText ? ` · ${priceText}` : ''}`;
        return `<option value="${esc(omen.id)}"${selected && selected.id === omen.id ? ' selected' : ''}>${esc(label)}</option>`;
      }))
      .join('');
    let detail = '';
    if (selected) {
      const priceText = priceLabel(priceMap()[`omen:${selected.id}`]);
      const family = FAMILY_LABEL[selected.forAction] || selected.forAction || '';
      detail =
        '<div class="craft-omen-detail">' +
        `<span class="craft-omen-detail-tag">${esc(family)}</span>` +
        '<div class="craft-omen-detail-copy">' +
        `<p>${esc(selected.desc || '')}</p>` +
        `<small>${priceText ? `Цена: ${esc(priceText)}` : 'Цена: нет в кэше poe.ninja'} · ${selected.forAction === 'essence' ? 'только для Совершенных сущностей' : 'на следующую подходящую валюту'}</small>` +
        '</div>' +
        `<button class="craft-omen-clear" type="button" data-action="clear-omen"${busy ? ' disabled' : ''}>Снять</button>` +
        '</div>';
    }
    return (
      `<div class="craft-omen-box${selected ? ' is-armed' : ''}">` +
      '<div class="craft-omen-head"><label class="craft-label" for="craft-omen-select">Предзнаменование на следующую валюту</label><span class="craft-omen-state">' + (selected ? 'выбрано' : 'не выбрано') + '</span></div>' +
      `<div class="select-wrap"><select id="craft-omen-select" aria-label="Предзнаменование на следующую валюту"${busy ? ' disabled' : ''}>${options}</select></div>` +
      detail +
      (selected ? '<div class="craft-omen-hint">Выберите валюту подходящего семейства — предзнаменование спишется только после успешного применения.</div>' : '') +
      '</div>'
    );
  }

  function logToneIcon(tone) {
    switch (tone) {
      case 'add':
        return ICON.plus;
      case 'remove':
        return ICON.minus;
      case 'gold':
        return ICON.spark;
      case 'reroll':
        return ICON.refresh;
      case 'corrupt':
        return ICON.warn;
      case 'danger':
        return ICON.lock;
      case 'fracture':
        return ICON.shield;
      default:
        return ICON.check;
    }
  }

  function renderLogBox() {
    const entries = state.log.slice(0, 8);
    const body = entries.length
      ? `<div class="craft-log-list">${entries.map((entry) => (
        `<div class="craft-log-row is-${esc(entry.tone || 'neutral')}">` +
        `<span class="craft-log-icon">${logToneIcon(entry.tone)}</span>` +
        `<div class="craft-log-copy"><span class="craft-log-label">${esc(entry.label || 'Событие')}</span><p>${esc(entry.text || '')}</p></div>` +
        '</div>'
      )).join('')}</div>`
      : `<div class="craft-log-empty">${ICON.spark}<span>Здесь появятся результаты применения валют: добавленные и удалённые моды, смена редкости и исходы Сферы ваал. Показаны последние 8 событий.</span></div>`;
    return (
      '<div class="craft-log">' +
      `<div class="craft-log-head"><span class="craft-label">Журнал действий</span><small>${entries.length ? `последние ${entries.length} из ${state.log.length}` : 'пока пусто'}</small></div>` +
      body +
      '</div>'
    );
  }

  function renderToolbox() {
    const it = item();
    let body = '';
    if (!it) {
      body += `<div class="craft-callout">${ICON.info}<span>Создайте предмет в панели слева — после этого валюты, сущности и предзнаменования станут доступны.</span></div>`;
    } else if (it.corrupted) {
      body += `<div class="craft-callout is-error">${ICON.lock}<span><b>Предмет осквернён — дальнейшие изменения невозможны.</b> Валюты и сущности заблокированы; можно отменить последний шаг (если доступна история) или создать новый предмет.</span></div>`;
    }

    const byId = new Map(currencyList().filter((c) => c && c.id).map((c) => [c.id, c]));
    for (const group of CURRENCY_GROUPS) {
      const defs = group.ids.map((id) => byId.get(id)).filter(Boolean);
      if (!defs.length) continue;
      body +=
        `<div class="craft-tool-group craft-tool-group-${esc(group.id)}">` +
        `<div class="craft-tool-group-head"><h4>${esc(group.title)}</h4><span>${esc(group.hint)}</span></div>` +
        `<div class="craft-tools-grid">${defs.map((def) => currencyButtonHtml(def.id, def)).join('')}</div>` +
        '</div>';
    }

    body += renderEssenceGroup();
    body += renderOmenBox();
    body += renderLogBox();
    body += `<div class="craft-price-foot"><i class="${payload.priceStatus?.mode === 'live' ? 'is-live' : ''}"></i><span>${esc(priceStatusText())}</span></div>`;

    return (
      '<section class="craft-card craft-tools-card">' +
      panelHead('02 · ВАЛЮТЫ И ПРЕДЗНАМЕНОВАНИЯ', 'Инструменты крафта', 'Нажмите на валюту, чтобы применить её к предмету. Предзнаменование действует только на следующую подходящую валюту.') +
      body +
      '</section>'
    );
  }

  // ─────────────────────────── отрисовка: шансы следующего шага ───────────────────────────

  function perTargetTooltip(row) {
    const entries = Object.entries(row?.perTarget || {});
    if (!entries.length) return '';
    return `Вероятность по целям: ${entries.map(([key, prob]) => `${targetLabelByKey(key)} — ${formatChance(prob)}`).join('; ')}`;
  }

  function renderChances() {
    const it = item();
    let body = '';
    const targetsCount = state.targets.length;

    if (!targetsCount) {
      body = `<div class="craft-empty-state">${ICON.target || ICON.spark}<div><b>Цели крафта не выбраны</b><span>Отметьте один или несколько целевых модов в блоке «Цель крафта» ниже — здесь появятся шансы следующего шага и цена клика.</span></div></div>`;
    } else if (!it) {
      body = `<div class="craft-empty-state">${ICON.info}<div><b>Шансы появятся после создания предмета</b><span>Цели уже сохранены (${esc(targetsCount)}/8). Создайте предмет на выбранной базе слева — и таблица заполнится доступными действиями.</span></div></div>`;
    } else if (it.corrupted) {
      body = `<div class="craft-empty-state is-corrupt">${ICON.lock}<div><b>Предмет осквернён</b><span>Дальнейшие изменения невозможны, поэтому шансы следующего шага не рассчитываются. Отмените последний шаг или создайте новый предмет.</span></div></div>`;
    } else if (payload.reportError) {
      body = `<div class="craft-callout is-error">${ICON.warn}<span>Не удалось рассчитать шансы: ${esc(payload.reportError)}</span></div>`;
    } else {
      const rows = (Array.isArray(payload.report) ? payload.report : [])
        .filter((row) => row && row.available && row.chance != null && Number.isFinite(Number(row.chance)))
        .sort((a, b) => Number(b.chance) - Number(a.chance) || String(a.label || '').localeCompare(String(b.label || ''), 'ru'));
      if (!rows.length) {
        body = `<div class="craft-empty-state">${ICON.info}<div><b>Нет доступных действий с рассчитанным шансом</b><span>Для текущего состояния предмета цели недостижимы за один шаг: например, все слоты заняты или пул подходящих модов пуст. Загляните в симулятор ниже.</span></div></div>`;
      } else {
        const top = rows.slice(0, 12);
        const maxChance = Math.max(...top.map((r) => Number(r.chance)), 0.0001);
        body = `<div class="craft-chance-list">${top.map((row, index) => {
          const chance = Number(row.chance);
          const width = Math.max(4, Math.min(100, Math.round((chance / maxChance) * 100)));
          const priceText = priceLabel(priceMap()[row.currencyId]);
          const hasOmen = /Предзнаменование/i.test(String(row.label || ''));
          const costHtml = priceText
            ? `≈ ${esc(priceText)}${hasOmen ? ' <em>+ предзнаменование</em>' : ''}`
            : `цена неизвестна${hasOmen ? ' <em>+ предзнаменование</em>' : ''}`;
          const tooltip = perTargetTooltip(row);
          return (
            `<div class="craft-chance-row"${tooltip ? ` title="${esc(tooltip)}"` : ''}>` +
            `<span class="craft-chance-rank">${esc(String(index + 1).padStart(2, '0'))}</span>` +
            '<div class="craft-chance-main">' +
            `<div class="craft-chance-top"><span class="craft-chance-name">${esc(row.label || row.currencyId || 'Действие')}</span><span class="craft-chance-value">${esc(formatChance(chance))}</span></div>` +
            `<div class="craft-chance-bar"><i data-width="${width}"></i></div>` +
            `<div class="craft-chance-foot"><span class="craft-chance-cost">${costHtml}</span></div>` +
            (row.note ? `<div class="craft-chance-note">${esc(row.note)}</div>` : '') +
            '</div></div>'
          );
        }).join('')}</div>`;
        if (rows.length > top.length) {
          body += `<div class="craft-chance-more">Показаны лучшие 12 из ${esc(rows.length)} доступных действий. Остальные варианты — в симуляторе или после следующего шага.</div>`;
        }
      }
    }

    return (
      '<section class="craft-card craft-chances-card" id="craft-chances">' +
      panelHead('03 · СЛЕДУЮЩИЙ ШАГ', 'Шансы следующего шага', 'Вероятность, что следующий случайный мод окажется одним из целевых. Строки отсортированы по шансу и не применяют валюту по клику.') +
      body +
      '</section>'
    );
  }

  // ─────────────────────────── отрисовка: целевые моды ───────────────────────────

  function targetChipHtml(target, pool) {
    const info = targetDisplayInfo(target, pool);
    return (
      `<span class="craft-target-chip${target.group ? ' is-group' : ''}" title="${esc(info.fullTitle)}">` +
      info.badgeHtml +
      `<span class="craft-chip-text">${esc(info.chipText)}</span>` +
      (info.tierText ? `<span class="craft-chip-tier">${esc(info.tierText)}</span>` : '') +
      `<button class="craft-chip-remove" type="button" data-action="remove-target" data-target-key="${esc(targetKey(target))}" aria-label="Убрать цель: ${esc(info.fullTitle)}" title="Убрать цель"${busy ? ' disabled' : ''}>×</button>` +
      '</span>'
    );
  }

  function renderSelectedTargets(pool) {
    if (!state.targets.length) {
      return '<div class="craft-targets-empty">Цели не выбраны — шансы следующего шага и симулятор ждут хотя бы один мод.</div>';
    }
    return (
      '<div class="craft-targets-head"><span class="craft-label">Выбранные цели</span>' +
      `<button class="craft-clear-link" type="button" data-action="clear-targets"${busy ? ' disabled' : ''}>Очистить все</button></div>` +
      `<div class="craft-targets-selected">${state.targets.map((target) => targetChipHtml(target, pool)).join('')}</div>`
    );
  }

  function targetListHtml(pool, filtered) {
    if (!filtered.length) {
      return `<div class="craft-pool-empty">${state.targetSearch.trim() ? 'Ничего не найдено. Поиск идёт по русскому или английскому тексту мода, группе и тегам.' : 'В пуле этой базы нет доступных модов.'}</div>`;
    }
    const exactIds = new Set(state.targets.filter((t) => t.id).map((t) => t.id));
    const targetGroups = new Set(state.targets.map((t) => targetGroupOf(t, pool)).filter(Boolean));
    const limitReached = state.targets.length >= 8;
    return filtered.map((entry) => {
      const isExact = exactIds.has(entry.id);
      const isGrouped = targetGroups.has(entry.group);
      let blockReason = '';
      if (isExact) blockReason = 'Этот мод уже выбран целью.';
      else if (isGrouped) blockReason = 'В этой группе уже есть цель: моды одной группы не могут встретиться дважды.';
      else if (limitReached) blockReason = 'Достигнут лимит 8 целей.';
      const blocked = Boolean(busy || blockReason);
      const tierText = tierTextOf(entry.tier);
      const exactTitle = blockReason || `Добавить точный мод${tierText ? ` ${tierText}` : ''} (ур. ${entry.level})`;
      const ruLines = poolEntryLines(entry);
      const groupTitle = blockReason || `Добавить цель «любой тир»: ${ruLines[0] || entry.group}`;
      const linesHtml = (ruLines.length ? ruLines : [entry.affix || entry.id]).map((line) => `<div>${esc(line)}</div>`).join('');
      const tags = Array.isArray(entry.tags) ? entry.tags.slice(0, 2).map(tagRu) : [];
      return (
        `<div class="craft-pool-row${isGrouped ? ' is-grouped' : ''}${isExact ? ' is-exact' : ''}${blockReason && !isGrouped ? ' is-blocked' : ''}">` +
        modTypeBadge(entry.type) +
        '<div class="craft-pool-copy">' +
        `<div class="craft-pool-lines">${linesHtml}</div>` +
        '<div class="craft-pool-meta">' +
        (tierText ? `<span class="craft-tier" title="Тир мода">${esc(tierText)}</span>` : '') +
        `<span title="Уровень мода">ур. ${esc(entry.level)}</span>` +
        (tags.length ? `<span class="craft-pool-tags">${esc(tags.join(' · '))}</span>` : '') +
        '</div></div>' +
        '<div class="craft-pool-actions">' +
        `<button class="craft-add-btn" type="button" data-action="add-target" data-mod-id="${esc(entry.id)}" title="${esc(exactTitle)}" aria-label="${esc(exactTitle)}"${blocked ? ' disabled' : ''}>${isExact ? ICON.check : '+'}</button>` +
        `<button class="craft-group-btn" type="button" data-action="add-target-group" data-group="${esc(entry.group)}" title="${esc(groupTitle)}" aria-label="${esc(groupTitle)}"${blocked ? ' disabled' : ''}>любой тир</button>` +
        '</div></div>'
      );
    }).join('');
  }

  function updateTargetListOnly() {
    const pool = getActivePool();
    const box = document.getElementById('craft-target-list');
    if (!pool || !box) return;
    const filtered = filteredPool(pool);
    box.innerHTML = targetListHtml(pool, filtered);
    const summary = document.getElementById('craft-target-summary');
    if (summary) summary.textContent = targetCountLabel(filtered.length, pool);
    box.scrollTop = 0;
  }

  function renderTargets() {
    const pool = getActivePool();
    const ctx = activeContext();
    const count = state.targets.length;
    const poolBase = currentBase();
    const poolBaseName = baseRu(poolBase) || (item()?.baseName) || 'выбранная база';
    const headerRight = `<span class="craft-pill is-gold">${esc(count)} / 8</span>`;
    let body = renderSelectedTargets(pool);

    if (!ctx.baseId) {
      body += '<div class="craft-pool-empty">Выберите базу предмета — пул доступных модов появится здесь.</div>';
    } else if (!pool && poolError) {
      body += `<div class="craft-inline-state is-error">${ICON.warn}<span>${esc(poolError)}</span><button class="btn btn-secondary btn-sm" type="button" data-action="retry-pool"${busy ? ' disabled' : ''}>${ICON.refresh}<span>Повторить</span></button></div>`;
    } else if (!pool) {
      body += `<div class="craft-inline-state"><span class="craft-spinner is-light"></span><span>Загружаем пул модов: ${esc(poolBaseName)} · уровень предмета ${esc(ctx.itemLevel)}…</span></div>`;
    } else {
      const filtered = filteredPool(pool);
      const summary = targetCountLabel(filtered.length, pool);
      body +=
        '<div class="craft-search craft-search-compact">' +
        ICON.search +
        `<input id="craft-target-search" type="text" value="${esc(state.targetSearch)}" placeholder="Поиск по тексту мода, группе или тегу…" autocomplete="off" spellcheck="false" aria-label="Поиск по пулу модов" />` +
        `<button class="craft-search-clear" type="button" data-action="clear-target-search" aria-label="Очистить поиск по модам" title="Очистить поиск"${state.targetSearch ? '' : ' hidden'}>×</button>` +
        '</div>' +
        '<div class="craft-pool-bar">' +
        `<span class="craft-pool-summary" id="craft-target-summary">${esc(summary)}</span>` +
        `<span class="craft-pool-base">${esc(poolBaseName)} · уровень предмета ${esc(ctx.itemLevel)}</span>` +
        '</div>' +
        (count >= 8 ? '<div class="craft-pool-limit">Достигнут лимит 8 целей — снимите одну из выбранных, чтобы добавить другую.</div>' : '') +
        `<div class="craft-pool-list" id="craft-target-list">${targetListHtml(pool, filtered)}</div>` +
        '<div class="craft-pool-hint"><b>+</b> — точный тир мода; <b>любой тир</b> — засчитывает любую версию группы. Мод одной группы может встретиться на предмете только один раз.</div>';
    }

    return (
      '<section class="craft-card craft-targets-card" id="craft-targets">' +
      panelHead('04 · ЦЕЛЬ КРАФТА', 'Целевые моды', 'Отметьте до 8 модов, которые должны быть на предмете. Цели сохраняются и работают до создания предмета, а затем обновляют шансы и симулятор.', headerRight) +
      body +
      '</section>'
    );
  }

  // ─────────────────────────── отрисовка: симулятор ───────────────────────────

  function divineToExalted(divine, exaltedRate) {
    const d = Number(divine);
    const rate = Number(exaltedRate);
    if (!Number.isFinite(d) || !Number.isFinite(rate) || rate <= 0) return '';
    return `≈ ${fmtSig(d * rate)} экз.`;
  }

  function costRowName(row) {
    const key = String(row?.key || '');
    if (row?.ruName) return row.ruName;
    if (key.startsWith('omen:')) {
      const omen = findOmen(key.slice('omen:'.length));
      if (omen) return omenRu(omen);
    }
    if (key.startsWith('essence:')) {
      const essence = findEssence(key.slice('essence:'.length));
      if (essence) return essenceRuShort(essence);
    }
    const def = findCurrencyDef(key);
    if (def) return def.ru || def.name;
    return row?.name || key;
  }

  function simMetricHtml(label, value, unit, sub, tone = '') {
    return (
      `<div class="craft-sim-metric${tone ? ` ${tone}` : ''}">` +
      `<span class="craft-sim-metric-label">${esc(label)}</span>` +
      `<b class="craft-sim-metric-value">${esc(value)}${unit ? `<small>${esc(unit)}</small>` : ''}</b>` +
      `<em>${esc(sub || '')}</em>` +
      '</div>'
    );
  }

  function planShortLabel(meta) {
    if (!meta) return '';
    if (meta.kind === 'alchemy') return 'С алхимии';
    if (meta.kind === 'essence') return `Через сущность${meta.essenceName ? ` (${meta.essenceName})` : ''}`;
    return 'Классика';
  }

  function renderSimResult() {
    if (state.sim.error) {
      return `<div class="craft-sim-error">${ICON.warn}<div><b>Симуляция не выполнена</b><span>${esc(state.sim.error)}</span></div></div>`;
    }
    const res = state.sim.result;
    if (!res) {
      return (
        '<div class="craft-sim-idle">' +
        ICON.spark +
        '<div><b>Симулятор ещё не запускался</b><span>' +
        (state.targets.length
          ? 'Выберите план и число попыток, затем запустите расчёт — покажем шанс успеха, ожидаемые попытки и стоимость по ценам poe.ninja.'
          : 'Сначала выберите целевые моды в блоке «Цель крафта» выше.') +
        '</span></div></div>'
      );
    }

    const s = res.simulation || {};
    const c = res.costs || null;
    const meta = res.meta || {};
    const trials = Number(s.trials) || 0;
    const successes = Number(s.successes) || 0;
    const rate = Number(s.successRate);
    const rateText = Number.isFinite(rate) ? formatChance(rate) : '—';
    const expected = s.expectedAttempts != null && Number.isFinite(Number(s.expectedAttempts)) ? fmtQty(Number(s.expectedAttempts)) : '—';
    const incomplete = Boolean(c && c.complete === false);
    const costAttempt = c && c.perAttemptDivine != null && Number.isFinite(Number(c.perAttemptDivine)) ? Number(c.perAttemptDivine) : null;
    const costSuccess = c && c.perSuccessDivine != null && Number.isFinite(Number(c.perSuccessDivine)) ? Number(c.perSuccessDivine) : null;
    const approxAttempt = costAttempt != null ? divineToExalted(costAttempt, c?.rates?.exalted) : '';
    const approxSuccess = costSuccess != null ? divineToExalted(costSuccess, c?.rates?.exalted) : '';
    const prefix = incomplete ? 'от ' : '';
    const rateTone = Number.isFinite(rate) && rate >= 0.1 ? 'is-good' : Number.isFinite(rate) && rate > 0 ? 'is-gold' : 'is-low';

    const metrics =
      '<div class="craft-sim-metrics">' +
      simMetricHtml('Шанс успеха', rateText, '', `${fmtInt(successes)} из ${fmtInt(trials)} ${plural(trials, 'попытки', 'попыток', 'попыток')}`, rateTone) +
      simMetricHtml('Попыток до успеха', expected, expected !== '—' ? 'в среднем' : '', expected !== '—' ? 'ожидание при данном плане' : 'цель не достигнута', 'is-gold') +
      simMetricHtml('Цена попытки', costAttempt != null ? `${prefix}${fmtSig(costAttempt)}` : '—', costAttempt != null ? 'див.' : '', approxAttempt || (costAttempt != null ? 'известная часть стоимости' : successes === 0 ? 'успехов не было' : 'нет цен в кэше'), '') +
      simMetricHtml('Цена успеха', costSuccess != null ? `${prefix}${fmtSig(costSuccess)}` : '—', costSuccess != null ? 'див.' : '', approxSuccess || (costSuccess != null ? 'известная часть стоимости' : successes === 0 ? 'успехов не было' : 'нет цен в кэше'), 'is-gold') +
      '</div>';

    let warning = '';
    if (incomplete) {
      warning = `<div class="craft-callout is-warn">${ICON.warn}<span><b>Часть цен отсутствует в кэше poe.ninja.</b> Итоговая стоимость показана по известным позициям и может быть неполной; строки без цены отмечены в таблице.</span></div>`;
    }

    const rows = Array.isArray(c?.rows) ? c.rows : [];
    let table = '';
    if (rows.length) {
      table =
        '<div class="craft-sim-table-wrap"><table class="craft-sim-table">' +
        '<thead><tr><th>Ресурс</th><th>За попытку</th><th>За успех</th><th>Цена успеха</th></tr></thead><tbody>' +
        rows.map((row) => {
          const unit = row.unitDivine != null && Number.isFinite(Number(row.unitDivine)) ? `≈ ${fmtSig(Number(row.unitDivine))} див. / шт.` : 'нет цены в кэше';
          const cost = row.costPerSuccess != null && Number.isFinite(Number(row.costPerSuccess)) ? `${fmtSig(Number(row.costPerSuccess))} <small>див.</small>` : '<span class="is-missing">—</span>';
          return (
            '<tr>' +
            `<td><b>${esc(costRowName(row))}</b><small${row.unitDivine == null ? ' class="is-missing"' : ''}>${esc(unit)}</small></td>` +
            `<td>${esc(fmtQty(row.perAttempt))}</td>` +
            `<td>${esc(fmtQty(row.perSuccess))}</td>` +
            `<td class="is-cost">${cost}</td>` +
            '</tr>'
          );
        }).join('') +
        '</tbody></table></div>';
    } else {
      table = `<div class="craft-pool-empty">${successes === 0 ? 'Успешных попыток не было — расходы валют по успешным крафтам не рассчитаны.' : 'Нет данных о расходах валют для этого плана.'}</div>`;
    }

    const stepErrors = Array.isArray(s.stepErrors) ? s.stepErrors.filter(Boolean) : [];
    const errorsHtml = stepErrors.length
      ? `<div class="craft-sim-errors">${ICON.warn}<div><b>Ошибки шагов плана</b><ul>${stepErrors.map((err) => `<li>${esc(err)}</li>`).join('')}</ul></div></div>`
      : '';
    const zeroHtml = successes === 0 && !stepErrors.length
      ? `<div class="craft-callout is-warn">${ICON.info}<span><b>Ни одна из ${esc(fmtInt(trials))} попыток не достигла цели.</b> Проверьте, что выбранные моды могут встретиться на этой базе и помещаются в шаги плана; при необходимости увеличьте число целей или выберите другой план.</span></div>`
      : '';

    const metaBits = [
      `План: ${planShortLabel(meta)}${meta.fillName ? ` · добивка: ${meta.fillName}` : ''}`,
      `Зерно: ${res.seed}`,
      `${fmtInt(s.elapsedMs)} мс`,
      `${fmtInt(trials)} ${plural(trials, 'попытка', 'попытки', 'попыток')}`,
      'Цены — на момент расчёта',
    ];

    return (
      `<div class="craft-sim-result">${metrics}${warning}${errorsHtml}${zeroHtml}${table}` +
      `<div class="craft-sim-meta">${metaBits.map((bit) => `<span>${esc(bit)}</span>`).join('')}</div>` +
      '</div>'
    );
  }

  function renderSimulator() {
    ensurePlanDefaults();
    const plan = state.plan;
    const ctx = activeContext();
    const base = currentBase();
    const baseName = baseRu(base) || (item()?.baseName) || 'База не выбрана';
    const rawType = base?.type || item()?.baseType || '';
    const ctxLine = `${baseName}${rawType ? ` · ${typeRu(rawType)}` : ''} · уровень предмета ${ctx.itemLevel} · цели: ${state.targets.length}/8`;

    const planOptions = PLAN_OPTIONS
      .map((p) => `<option value="${esc(p.id)}"${p.id === plan.kind ? ' selected' : ''}>${esc(p.label)}</option>`)
      .join('');

    let essenceField = '';
    if (plan.kind === 'essence') {
      const groups = ESSENCE_TIERS
        .filter((t) => t.id !== 'perfect')
        .map((t) => ({
          ...t,
          items: essenceList()
            .filter((e) => e && e.tier === t.id)
            .sort((a, b) => essenceRuShort(a).localeCompare(essenceRuShort(b), 'ru')),
        }))
        .filter((g) => g.items.length);
      const options = groups.length
        ? groups.map((g) => `<optgroup label="${esc(g.label)}">${g.items.map((e) => `<option value="${esc(e.id)}"${e.id === plan.essenceId ? ' selected' : ''}>${esc(essenceRuShort(e))}</option>`).join('')}</optgroup>`).join('')
        : '<option value="">Нет доступных сущностей</option>';
      essenceField =
        '<div class="craft-field">' +
        '<label class="craft-label" for="craft-essence-select">Сущность для плана (не Совершенная)</label>' +
        `<div class="select-wrap"><select id="craft-essence-select"${busy ? ' disabled' : ''}>${options}</select></div>` +
        '<small class="craft-slider-note">Сущность должна подходить типу базы; если нет — симулятор покажет ошибку шага.</small>' +
        '</div>';
    }

    const fillOptions = FILL_CURRENCIES
      .map((f) => `<option value="${esc(f.id)}"${f.id === plan.fillCurrency ? ' selected' : ''}>${esc(f.label)}</option>`)
      .join('');
    const trialOptions = TRIAL_OPTIONS
      .map((n) => `<option value="${esc(n)}"${Number(plan.trials) === n ? ' selected' : ''}>${esc(fmtInt(n))}</option>`)
      .join('');

    const missing = [];
    if (!state.targets.length) missing.push('целевые моды');
    if (!ctx.baseId) missing.push('база предмета');
    if (plan.kind === 'essence' && !plan.essenceId) missing.push('сущность');
    const canRun = !busy && missing.length === 0;
    const hint = missing.length
      ? `Чтобы запустить расчёт, выберите: ${missing.join(', ')}.`
      : plan.kind === 'essence'
        ? 'Если сущность не подходит базе, в отчёте появится ошибка шага.'
        : 'Расчёт идёт локально и не меняет текущий предмет.';

    const controls =
      '<div class="craft-sim-box">' +
      '<div class="craft-sim-controls">' +
      '<div class="craft-field">' +
      '<label class="craft-label" for="craft-plan-select">План крафта</label>' +
      `<div class="select-wrap"><select id="craft-plan-select"${busy ? ' disabled' : ''}>${planOptions}</select></div>` +
      '</div>' +
      essenceField +
      '<div class="craft-sim-grid">' +
      '<div class="craft-field">' +
      '<label class="craft-label" for="craft-fill-select">Финальная добивка</label>' +
      `<div class="select-wrap"><select id="craft-fill-select"${busy ? ' disabled' : ''}>${fillOptions}</select></div>` +
      '</div>' +
      '<div class="craft-field">' +
      '<label class="craft-label" for="craft-trials-select">Попыток</label>' +
      `<div class="select-wrap"><select id="craft-trials-select"${busy ? ' disabled' : ''}>${trialOptions}</select></div>` +
      '</div>' +
      '<div class="craft-field">' +
      '<label class="craft-label" for="craft-seed-input">Зерно генератора (необязательно)</label>' +
      `<input class="craft-text-input" id="craft-seed-input" type="number" min="1" max="2147483647" step="1" inputmode="numeric" placeholder="случайный" value="${esc(plan.seed)}" autocomplete="off"${busy ? ' disabled' : ''} />` +
      '</div>' +
      '</div>' +
      '</div>' +
      '<div class="craft-sim-run">' +
      `<button class="btn btn-primary craft-sim-run-btn" type="button" data-action="simulate" title="${esc(missing.length ? hint : 'Запустить симуляцию Монте-Карло')}"${canRun ? '' : ' disabled'}>` +
      (busy === 'simulate' ? '<span class="craft-spinner"></span><span>Считаем…</span>' : `${ICON.spark}<span>Запустить симуляцию</span>`) +
      '</button>' +
      `<span class="craft-sim-run-hint">${esc(hint)}</span>` +
      '</div>' +
      '</div>';

    return (
      '<section class="craft-card craft-sim-card" id="craft-simulator">' +
      panelHead('05 · МОНТЕ-КАРЛО', 'Симулятор крафта', 'Оценивает план крафта с нуля: каждая попытка создаёт новый предмет и применяет шаги, пока не собраны все целевые моды.') +
      `<div class="craft-sim-context"><span class="craft-sim-context-dot"></span><span>Расчёт для: ${esc(ctxLine)}</span></div>` +
      controls +
      renderSimResult() +
      '</section>'
    );
  }

  function renderFootnote() {
    return (
      '<div class="craft-footnote"><b>Упрощённая модель:</b> веса модов равны 1, Большие и Совершенные сферы требуют минимальный уровень мода, Сфера ваал имеет 4 равновероятных исхода; цены — из кэша poe.ninja и могут отсутствовать.</div>'
    );
  }

  // ─────────────────────────── главный рендер ───────────────────────────

  function render() {
    if (!payload) {
      if (loadError) renderLoadError();
      else liveChip();
      return;
    }
    liveChip();
    const targetScroll = document.getElementById('craft-target-list')?.scrollTop || 0;
    const baseScroll = document.getElementById('craft-base-results')?.scrollTop || 0;
    // Если перерисовка вызвана фоновым событием (цены, загрузка пула), не отбираем фокус у поля ввода.
    const activeNow = document.activeElement;
    let keepField = null;
    if (activeNow && activeNow.id && ['INPUT', 'SELECT', 'TEXTAREA'].includes(activeNow.tagName)) {
      keepField = { id: activeNow.id, start: null, end: null };
      try {
        if (activeNow.tagName === 'INPUT' && typeof activeNow.selectionStart === 'number') {
          keepField.start = activeNow.selectionStart;
          keepField.end = activeNow.selectionEnd;
        }
      } catch {
        /* числовые input не поддерживают selectionStart */
      }
    }
    root.innerHTML =
      renderTopbar() +
      '<div class="craft-layout">' +
      '<div class="craft-left">' +
      renderBasePicker() +
      renderItemPreview() +
      '</div>' +
      '<div class="craft-right">' +
      renderToolbox() +
      renderChances() +
      renderTargets() +
      renderSimulator() +
      renderFootnote() +
      '</div>' +
      '</div>';
    root.querySelectorAll('[data-width]').forEach((el) => {
      el.style.width = `${Math.max(0, Math.min(100, Number(el.dataset.width) || 0))}%`;
    });
    if (targetScroll) {
      const list = document.getElementById('craft-target-list');
      if (list) list.scrollTop = targetScroll;
    }
    if (baseScroll) {
      const list = document.getElementById('craft-base-results');
      if (list) list.scrollTop = baseScroll;
    }
    if (keepField) {
      const field = document.getElementById(keepField.id);
      if (field && !field.disabled && typeof field.focus === 'function') {
        field.focus({ preventScroll: true });
        if (keepField.start != null && typeof field.setSelectionRange === 'function') {
          try {
            field.setSelectionRange(keepField.start, keepField.end ?? keepField.start);
          } catch {
            /* ignore */
          }
        }
      }
    }
  }

  // ─────────────────────────── журнал и события ───────────────────────────

  function addLog(label, text, tone = 'neutral') {
    if (!text) return;
    state.log.unshift({ label, text, tone });
    if (state.log.length > 30) state.log.length = 30;
  }

  // Русский шаблон строк для события: из снимка прошлого payload (удалённые моды),
  // нового payload (добавленные моды), пула базы или карты событий.
  function eventRuTemplate(ev, prev) {
    if (!ev || typeof ev !== 'object') return null;
    if (ev.modId) {
      const fromPrev = prev && prev.modLinesRu ? prev.modLinesRu[ev.modId] : null;
      if (Array.isArray(fromPrev) && fromPrev.length) return fromPrev;
      const fromPayload = payload && payload.modLinesRu ? payload.modLinesRu[ev.modId] : null;
      if (Array.isArray(fromPayload) && fromPayload.length) return fromPayload;
      const fromEvent = eventLines.get(ev.modId);
      if (Array.isArray(fromEvent) && fromEvent.length) return fromEvent;
      const entry = activePoolEntry(ev.modId);
      if (entry && Array.isArray(entry.linesRu) && entry.linesRu.length) return entry.linesRu;
      return null;
    }
    if (ev.implicit) {
      if (prev && Array.isArray(prev.implicitRu) && prev.implicitRu.length) return prev.implicitRu;
      if (payload && Array.isArray(payload.implicitRu) && payload.implicitRu.length) return payload.implicitRu;
    }
    return null;
  }

  function describeEvent(ev, prev) {
    if (!ev || typeof ev !== 'object') return '';
    const template = eventRuTemplate(ev, prev);
    const ruLines = template ? renderLines(template, Array.isArray(ev.rolls) ? ev.rolls : []) : [];
    const lineText = ruLines.length
      ? ruLines.join(' / ')
      : Array.isArray(ev.lines) && ev.lines.length
        ? ev.lines.join(' / ')
        : '';
    switch (ev.kind) {
      case 'added': {
        const title = ev.type === 'p' ? 'Добавлен префикс' : ev.type === 's' ? 'Добавлен суффикс' : 'Добавлен мод';
        return `${title}: ${lineText || '—'}${ev.essence ? ' (сущность)' : ''}`;
      }
      case 'removed': {
        const title = ev.type === 'p' ? 'Удалён префикс' : ev.type === 's' ? 'Удалён суффикс' : 'Удалён мод';
        return `${title}: ${lineText || '—'}`;
      }
      case 'rarity':
        return `Редкость: ${ev.text || 'изменена'}`;
      case 'rerolled':
        return ev.implicit ? 'Переброшено значение имплицита.' : `Новые значения: ${lineText || '—'}`;
      case 'fractured':
        return `Закреплён ${ev.type === 'p' ? 'префикс' : ev.type === 's' ? 'суффикс' : 'мод'}: ${lineText || '—'}`;
      case 'corrupted_mod':
        return `Осквернённый мод: ${lineText || '—'}`;
      case 'corrupted':
        return 'Предмет осквернён — дальнейшие изменения невозможны.';
      case 'vaal_text':
        return ev.text || 'Сфера ваал изменила предмет.';
      case 'none':
        return ev.text || 'Значения не изменились.';
      default:
        return ev.text || lineText || '';
    }
  }

  function eventTone(ev) {
    switch (ev?.kind) {
      case 'added':
      case 'fractured':
        return 'add';
      case 'removed':
        return 'remove';
      case 'rarity':
        return 'gold';
      case 'rerolled':
        return 'reroll';
      case 'corrupted_mod':
      case 'vaal_text':
        return 'corrupt';
      case 'corrupted':
        return 'danger';
      default:
        return 'neutral';
    }
  }

  function addEventsToLog(events, currencyName, prev) {
    const label = currencyName || 'Событие';
    for (const ev of Array.isArray(events) ? events : []) {
      const text = describeEvent(ev, prev);
      if (text) addLog(label, text, eventTone(ev));
    }
  }

  // ─────────────────────────── действия ───────────────────────────

  async function createItemFlow() {
    if (busy) return;
    if (pickerCommitTimer) {
      clearTimeout(pickerCommitTimer);
      pickerCommitTimer = null;
    }
    const base = selectedPickerBase();
    if (!base) {
      showToast('Выберите базу предмета.', 'error');
      return;
    }
    const newKey = ctxKey({ baseId: base.id, itemLevel: state.picker.itemLevel });
    busy = 'create';
    render();
    try {
      await flushTargetSync();
      let clearedTargets = false;
      if (state.targets.length && state.targetsContext !== newKey) {
        try {
          await api.setCraftTargets([]);
        } catch (error) {
          console.error('[price-lens] craft targets clear failed', error);
        }
        state.targets = [];
        state.targetsContext = newKey;
        targetRev++;
        clearedTargets = true;
      }
      const res = await api.newCraftItem({ baseId: base.id, itemLevel: state.picker.itemLevel, quality: state.picker.quality });
      if (!res || res.ok === false) {
        showToast(res?.message || 'Не удалось создать предмет.', 'error');
        return;
      }
      applyPayload(res);
      if (clearedTargets) {
        state.targets = [];
        payload.targets = [];
        payload.report = [];
      }
      state.targetsContext = newKey;
      eventLines.clear();
      state.log = [];
      state.sim = { result: null, error: null };
      state.pickerOpen = false;
      state.omen = '';
      poolError = null;
      addLog('Создание', `Создан предмет: ${baseRu(base)} · уровень предмета ${state.picker.itemLevel} · качество +${state.picker.quality}%.`, 'gold');
      ensurePoolForActive();
      showToast(clearedTargets ? 'Предмет создан. Цели крафта сброшены, так как база или уровень предмета изменились.' : 'Предмет создан. Можно применять валюту.', 'success');
    } catch (error) {
      console.error('[price-lens] craft create failed', error);
      showToast('Не удалось создать предмет. Попробуйте ещё раз.', 'error');
    } finally {
      busy = null;
      if (loaded && isActive()) render();
    }
  }

  async function applyCurrencyFlow(currencyId) {
    if (busy) return;
    const it = item();
    if (!it) {
      showToast('Сначала создайте предмет.', 'error');
      return;
    }
    if (it.corrupted) {
      showToast('Предмет осквернён — дальнейшие изменения невозможны.', 'error');
      return;
    }
    const def = currencyDefFor(currencyId);
    if (!def) {
      showToast('Неизвестная валюта.', 'error');
      return;
    }
    const request = { currencyId };
    if (state.omen) {
      if (!omenMatchesCurrency(state.omen, currencyId)) {
        showToast('Предзнаменование не действует на эту валюту', 'error');
        return;
      }
      request.omen = state.omen;
    }

    const prev = {
      modLinesRu: payload?.modLinesRu ? { ...payload.modLinesRu } : {},
      implicitRu: Array.isArray(payload?.implicitRu) ? payload.implicitRu.slice() : [],
    };
    busy = 'apply';
    render();
    try {
      await flushTargetSync();
      const res = await api.applyCraftCurrency(request);
      if (!res || res.ok === false) {
        showToast(res?.message || 'Действие невозможно.', 'error');
        return;
      }
      const events = Array.isArray(res.events) ? res.events : [];
      for (const ev of events) {
        if (!ev || !ev.modId) continue;
        const ruTemplate = prev.modLinesRu[ev.modId];
        const lines = Array.isArray(ruTemplate) && ruTemplate.length ? ruTemplate : Array.isArray(ev.lines) ? ev.lines : [];
        if (lines.length) eventLines.set(ev.modId, lines.slice());
      }
      if (res.payload) applyPayload(res.payload);
      const usedOmen = request.omen ? findOmen(request.omen) : null;
      state.omen = '';
      state.sim.error = null;
      addEventsToLog(events, currencyRuName(def), prev);
      if (usedOmen) addLog('Предзнаменование', `${omenRu(usedOmen)} — применено вместе с: ${currencyRuName(def)}.`, 'gold');
      ensurePoolForActive();
    } catch (error) {
      console.error('[price-lens] craft apply failed', error);
      showToast('Не удалось применить валюту. Попробуйте ещё раз.', 'error');
    } finally {
      busy = null;
      if (loaded && isActive()) render();
    }
  }

  async function undoFlow() {
    if (busy) return;
    busy = 'undo';
    render();
    try {
      await flushTargetSync();
      const res = await api.undoCraft();
      if (res && res.payload) applyPayload(res.payload);
      if (res?.ok) {
        addLog('Отмена', 'Возвращено предыдущее состояние предмета.', 'neutral');
        ensurePoolForActive();
        showToast('Последнее действие отменено.', 'success');
      } else {
        showToast('Отменять нечего.', 'info');
      }
    } catch (error) {
      console.error('[price-lens] craft undo failed', error);
      showToast('Не удалось отменить действие. Попробуйте ещё раз.', 'error');
    } finally {
      busy = null;
      if (loaded && isActive()) render();
    }
  }

  async function copyFlow() {
    if (busy || !item()) return;
    busy = 'copy';
    render();
    try {
      const res = await api.copyCraftText();
      if (res?.ok) showToast('Текст предмета скопирован в буфер обмена.', 'success');
      else showToast(res?.message || 'Не удалось скопировать текст предмета.', 'error');
    } catch (error) {
      console.error('[price-lens] craft copy failed', error);
      showToast('Не удалось скопировать текст предмета.', 'error');
    } finally {
      busy = null;
      if (loaded && isActive()) render();
    }
  }

  async function equipFlow() {
    if (busy || !item()) return;
    busy = 'equip';
    render();
    try {
      const res = await api.equipLabItem({ item: item() });
      if (res?.ok) {
        showToast(`Предмет добавлен в конфигуратор билда (слот ${res.slotLabel || res.slot || 'экипировки'}).`, 'success');
      } else {
        showToast(res?.message || 'Не удалось примерить предмет в билде.', 'error');
      }
    } catch (error) {
      console.error('[price-lens] craft equip failed', error);
      showToast('Не удалось примерить предмет в билде.', 'error');
    } finally {
      busy = null;
      if (loaded && isActive()) render();
    }
  }

  async function runSimulation() {
    if (busy) return;
    if (pickerCommitTimer) {
      clearTimeout(pickerCommitTimer);
      pickerCommitTimer = null;
      if (!item()) {
        pickerContextChanged();
        showToast('Параметры базы изменились — проверьте цели и запустите расчёт снова.', 'info');
        return;
      }
    }
    if (!state.targets.length) {
      showToast('Сначала выберите хотя бы один целевой мод.', 'info');
      return;
    }
    const ctx = activeContext();
    if (!ctx.baseId) {
      showToast('Сначала выберите базу предмета.', 'error');
      return;
    }
    ensurePlanDefaults();
    const kind = ['classic', 'alchemy', 'essence'].includes(state.plan.kind) ? state.plan.kind : 'classic';
    const fillCurrency = FILL_CURRENCIES.some((f) => f.id === state.plan.fillCurrency) ? state.plan.fillCurrency : 'exalted';
    const trials = TRIAL_OPTIONS.includes(Number(state.plan.trials)) ? Number(state.plan.trials) : 2000;
    if (kind === 'essence' && !state.plan.essenceId) {
      showToast('Выберите сущность для плана крафта.', 'error');
      return;
    }
    const seedRaw = String(state.plan.seed ?? '').trim();
    let seed;
    if (seedRaw === '') {
      seed = Math.floor(Math.random() * 2147483646) + 1;
    } else {
      const parsed = Number(seedRaw);
      seed = Number.isFinite(parsed) ? Math.max(1, Math.min(2147483647, Math.trunc(parsed))) : Math.floor(Math.random() * 2147483646) + 1;
      state.plan.seed = String(seed);
    }
    const requestPlan = { kind, fillCurrency };
    if (kind === 'essence') requestPlan.essenceId = state.plan.essenceId;

    busy = 'simulate';
    state.sim = { result: null, error: null };
    render();
    try {
      await flushTargetSync();
      const targets = state.targets.map((t) => (t.id ? { id: t.id } : { group: t.group }));
      const res = await api.simulateCraft({ baseId: ctx.baseId, itemLevel: ctx.itemLevel, targets, plan: requestPlan, trials, seed });
      if (!res || res.ok === false) {
        const message = res?.message || 'Симуляция не удалась.';
        state.sim = { result: null, error: message };
        showToast(message, 'error');
        return;
      }
      const essence = kind === 'essence' ? findEssence(requestPlan.essenceId) : null;
      const fillDef = findCurrencyDef(fillCurrency);
      state.sim = {
        result: {
          simulation: res.simulation || {},
          costs: res.costs || null,
          seed,
          meta: {
            kind,
            essenceName: essence ? essenceRuShort(essence) : '',
            fillName: fillDef?.ru || fillDef?.name || fillCurrency,
          },
        },
        error: null,
      };
    } catch (error) {
      console.error('[price-lens] craft simulate failed', error);
      state.sim = { result: null, error: 'Не удалось выполнить симуляцию. Попробуйте ещё раз.' };
      showToast('Не удалось выполнить симуляцию. Попробуйте ещё раз.', 'error');
    } finally {
      busy = null;
      if (loaded && isActive()) render();
    }
  }

  // ─────────────────────────── выбор базы: поля и синхронизация ───────────────────────────

  function syncPickerPair(which, value) {
    const isLevel = which === 'level';
    const range = document.getElementById(isLevel ? 'craft-item-level-range' : 'craft-quality-range');
    const num = document.getElementById(isLevel ? 'craft-item-level-num' : 'craft-quality-num');
    const out = document.getElementById(isLevel ? 'craft-item-level-output' : 'craft-quality-output');
    if (range instanceof HTMLInputElement) range.value = String(value);
    if (num instanceof HTMLInputElement) num.value = String(value);
    if (out instanceof HTMLOutputElement) out.textContent = isLevel ? String(value) : `${value}%`;
  }

  function commitPickerValue(which, raw) {
    const isLevel = which === 'level';
    const min = isLevel ? 1 : 0;
    const max = isLevel ? 100 : 20;
    const fallback = isLevel ? state.picker.itemLevel : state.picker.quality;
    const value = clampInt(raw, min, max, fallback);
    syncPickerPair(which, value);
    if (!isLevel) {
      state.picker.quality = value;
      return;
    }
    if (state.picker.itemLevel === value) return;
    state.picker.itemLevel = value;
    if (pickerCommitTimer) clearTimeout(pickerCommitTimer);
    pickerCommitTimer = setTimeout(() => {
      pickerCommitTimer = null;
      if (payload?.item) return;
      pickerContextChanged();
    }, 160);
  }

  function schedulePickerPreview(which, raw) {
    const isLevel = which === 'level';
    const value = clampInt(raw, isLevel ? 1 : 0, isLevel ? 100 : 20, isLevel ? state.picker.itemLevel : state.picker.quality);
    const num = document.getElementById(isLevel ? 'craft-item-level-num' : 'craft-quality-num');
    const out = document.getElementById(isLevel ? 'craft-item-level-output' : 'craft-quality-output');
    if (num instanceof HTMLInputElement) num.value = String(value);
    if (out instanceof HTMLOutputElement) out.textContent = isLevel ? String(value) : `${value}%`;
  }

  function clearTargetSearch() {
    state.targetSearch = '';
    const input = document.getElementById('craft-target-search');
    if (input instanceof HTMLInputElement) {
      input.value = '';
      input.focus({ preventScroll: true });
    }
    const clearBtn = root.querySelector('[data-action="clear-target-search"]');
    if (clearBtn instanceof HTMLElement) clearBtn.hidden = true;
    updateTargetListOnly();
  }

  function retryLoad() {
    if (loadingPromise) return loadingPromise;
    loadError = null;
    root.innerHTML = loadingHtml();
    liveChip();
    return ensureLoaded();
  }

  // ─────────────────────────── события ───────────────────────────

  root.addEventListener('click', async (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const el = target.closest('[data-action]');
    if (!el) return;
    if (el instanceof HTMLButtonElement && el.disabled) return;
    const action = el.dataset.action || '';
    if (busy && !SAFE_ACTIONS.has(action)) return;

    try {
      if (action === 'toggle-picker') {
        if (!item()) return;
        state.pickerOpen = !state.pickerOpen;
        render();
      } else if (action === 'select-base') {
        selectBase(el.dataset.baseId || '');
      } else if (action === 'create-item') {
        await createItemFlow();
      } else if (action === 'apply-currency') {
        await applyCurrencyFlow(el.dataset.currency || '');
      } else if (action === 'undo') {
        await undoFlow();
      } else if (action === 'copy-text') {
        await copyFlow();
      } else if (action === 'equip-item') {
        await equipFlow();
      } else if (action === 'essence-tab') {
        const tier = el.dataset.tier || 'normal';
        if (ESSENCE_TIERS.some((t) => t.id === tier)) {
          state.essenceTab = tier;
          render();
        }
      } else if (action === 'add-target') {
        addTarget({ id: el.dataset.modId || '' });
      } else if (action === 'add-target-group') {
        addTarget({ group: el.dataset.group || '' });
      } else if (action === 'remove-target') {
        removeTarget(el.dataset.targetKey || '');
      } else if (action === 'clear-targets') {
        clearTargets();
      } else if (action === 'clear-omen') {
        state.omen = '';
        render();
      } else if (action === 'clear-base-search') {
        await clearBaseSearch();
      } else if (action === 'clear-target-search') {
        clearTargetSearch();
      } else if (action === 'retry-bases') {
        await retryBases();
      } else if (action === 'retry-pool') {
        await retryPool();
      } else if (action === 'retry-load') {
        await retryLoad();
      } else if (action === 'simulate') {
        await runSimulation();
      }
    } catch (error) {
      console.error('[price-lens] craft action failed', action, error);
      busy = null;
      showToast('Не удалось выполнить действие. Попробуйте ещё раз.', 'error');
      if (loaded && isActive()) render();
    }
  });

  root.addEventListener('input', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const id = target.id;

    if (id === 'craft-base-search' && target instanceof HTMLInputElement) {
      state.picker.query = target.value;
      baseSearchSeq++;
      if (baseSearchTimer) clearTimeout(baseSearchTimer);
      scheduleBaseSearch();
    } else if (id === 'craft-target-search' && target instanceof HTMLInputElement) {
      state.targetSearch = target.value;
      const clearBtn = root.querySelector('[data-action="clear-target-search"]');
      if (clearBtn instanceof HTMLElement) clearBtn.hidden = target.value.length === 0;
      updateTargetListOnly();
    } else if (id === 'craft-seed-input' && target instanceof HTMLInputElement) {
      state.plan.seed = target.value;
    } else if (id === 'craft-item-level-range' && target instanceof HTMLInputElement) {
      schedulePickerPreview('level', target.value);
    } else if (id === 'craft-quality-range' && target instanceof HTMLInputElement) {
      schedulePickerPreview('quality', target.value);
    }
  });

  root.addEventListener('change', async (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const id = target.id;

    if (target instanceof HTMLSelectElement) {
      if (busy) return;
      if (id === 'craft-base-type') {
        await changeBaseType(target.value);
      } else if (id === 'craft-omen-select') {
        state.omen = findOmen(target.value) ? target.value : '';
        render();
      } else if (id === 'craft-plan-select') {
        state.plan.kind = ['classic', 'alchemy', 'essence'].includes(target.value) ? target.value : 'classic';
        ensurePlanDefaults();
        invalidateSimulation();
        render();
      } else if (id === 'craft-essence-select') {
        state.plan.essenceId = target.value || null;
        invalidateSimulation();
        render();
      } else if (id === 'craft-fill-select') {
        state.plan.fillCurrency = FILL_CURRENCIES.some((f) => f.id === target.value) ? target.value : 'exalted';
        invalidateSimulation();
        render();
      } else if (id === 'craft-trials-select') {
        const n = Number(target.value);
        state.plan.trials = TRIAL_OPTIONS.includes(n) ? n : 2000;
        invalidateSimulation();
        render();
      }
    } else if (target instanceof HTMLInputElement) {
      if (id === 'craft-item-level-range' || id === 'craft-item-level-num') {
        if (!busy) commitPickerValue('level', target.value);
      } else if (id === 'craft-quality-range' || id === 'craft-quality-num') {
        if (!busy) commitPickerValue('quality', target.value);
      } else if (id === 'craft-seed-input') {
        state.plan.seed = target.value.trim();
      }
    }
  });

  // ─────────────────────────── подписки и запуск ───────────────────────────

  if (typeof api.onCraftPrices === 'function') {
    api.onCraftPrices((update) => {
      applyPricePush(update);
      if (loaded && isActive()) render();
    });
  }

  window.addEventListener('price-lens:view', (event) => {
    if (event.detail !== 'craft') return;
    ensureLoaded().then(() => {
      if (loaded && isActive()) render();
    });
  });

  liveChip();
  if (isActive()) ensureLoaded();
})();
