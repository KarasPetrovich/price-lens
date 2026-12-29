'use strict';

/**
 * Движок «Конфигуратора крафта» Path of Exile 2.
 *
 * Моделирует применение валюты к предмету по правилам PoE 2.0/1.0:
 *  - редкость и лимиты аффиксов: Magic — до 1 префикса и 1 суффикса, Rare — до 3 и 3;
 *  - пул модов строится из ModItem.lua: мод доступен, если item level >= level мода и у базы
 *    есть тег с ненулевым весом; мод одной группы не может встретиться дважды;
 *  - Greater/Perfect версии валюты требуют минимальный уровень мода (35/50 для Regal/Exalted/Chaos,
 *    44/70 для Transmutation/Augmentation);
 *  - эссенции: Lesser/Essence/Greater превращают Magic в Rare и добавляют гарантированный мод,
 *    Perfect — заменяет случайный мод на гарантированный;
 *  - знамения (омены) действуют на следующую валюту: выбор типа аффикса, удаление двух аффиксов,
 *    удаление самого низкоуровневого мода и т. д.
 *
 * Всё вероятностное (roll значений, выбор модов, порядок удаления) воспроизводимо через seed.
 */

const defaultBases = require('./data/craft-bases.json');
const defaultMods = require('./data/craft-mods.json');
const defaultEssences = require('./data/craft-essences.json');

const MAGIC_MAX = 1;
const RARE_MAX = 3;
const MAX_ROUNDS = 64;

const CURRENCY_DEFS = [
  { id: 'transmutation', name: 'Orb of Transmutation', ru: 'Сфера превращения', action: 'add', minModLevel: 0, priceName: 'Orb of Transmutation' },
  { id: 'transmutation_greater', name: 'Greater Orb of Transmutation', ru: 'Усиленная сфера превращения', action: 'add', minModLevel: 44, priceName: 'Greater Orb of Transmutation' },
  { id: 'transmutation_perfect', name: 'Perfect Orb of Transmutation', ru: 'Совершенная сфера превращения', action: 'add', minModLevel: 70, priceName: 'Perfect Orb of Transmutation' },
  { id: 'augmentation', name: 'Orb of Augmentation', ru: 'Сфера усиления', action: 'add', minModLevel: 0, priceName: 'Orb of Augmentation' },
  { id: 'augmentation_greater', name: 'Greater Orb of Augmentation', ru: 'Усиленная сфера усиления', action: 'add', minModLevel: 44, priceName: 'Greater Orb of Augmentation' },
  { id: 'augmentation_perfect', name: 'Perfect Orb of Augmentation', ru: 'Совершенная сфера усиления', action: 'add', minModLevel: 70, priceName: 'Perfect Orb of Augmentation' },
  { id: 'regal', name: 'Regal Orb', ru: 'Regal Orb', action: 'add', minModLevel: 0, priceName: 'Regal Orb' },
  { id: 'regal_greater', name: 'Greater Regal Orb', ru: 'Greater Regal Orb', action: 'add', minModLevel: 35, priceName: 'Greater Regal Orb' },
  { id: 'regal_perfect', name: 'Perfect Regal Orb', ru: 'Perfect Regal Orb', action: 'add', minModLevel: 50, priceName: 'Perfect Regal Orb' },
  { id: 'exalted', name: 'Exalted Orb', ru: 'Сфера экзальтации', action: 'add', minModLevel: 0, priceName: 'Exalted Orb' },
  { id: 'exalted_greater', name: 'Greater Exalted Orb', ru: 'Усиленная сфера экзальтации', action: 'add', minModLevel: 35, priceName: 'Greater Exalted Orb' },
  { id: 'exalted_perfect', name: 'Perfect Exalted Orb', ru: 'Совершенная сфера экзальтации', action: 'add', minModLevel: 50, priceName: 'Perfect Exalted Orb' },
  { id: 'chaos', name: 'Chaos Orb', ru: 'Сфера хаоса', action: 'chaos', minModLevel: 0, priceName: 'Chaos Orb' },
  { id: 'chaos_greater', name: 'Greater Chaos Orb', ru: 'Усиленная сфера хаоса', action: 'chaos', minModLevel: 35, priceName: 'Greater Chaos Orb' },
  { id: 'chaos_perfect', name: 'Perfect Chaos Orb', ru: 'Совершенная сфера хаоса', action: 'chaos', minModLevel: 50, priceName: 'Perfect Chaos Orb' },
  { id: 'alchemy', name: 'Orb of Alchemy', ru: 'Сфера алхимии', action: 'alchemy', priceName: 'Orb of Alchemy' },
  { id: 'annulment', name: 'Orb of Annulment', ru: 'Сфера аннулирования', action: 'annulment', priceName: 'Orb of Annulment' },
  { id: 'divine', name: 'Divine Orb', ru: 'Божественная сфера', action: 'divine', priceName: 'Divine Orb' },
  { id: 'vaal', name: 'Vaal Orb', ru: 'Сфера Ваала', action: 'vaal', priceName: 'Vaal Orb' },
  { id: 'fracturing', name: 'Fracturing Orb', ru: 'Сфера раскалывания', action: 'fracture', priceName: 'Fracturing Orb' },
];

const OMENS = [
  { id: 'whittling', name: 'Omen of Whittling', forAction: 'chaos', desc: 'Следующая Сфера хаоса удаляет модификатор с наименьшим уровнем.' },
  { id: 'sinistral_erasure', name: 'Omen of Sinistral Erasure', forAction: 'chaos', desc: 'Следующая Сфера хаоса удаляет только префикс.' },
  { id: 'dextral_erasure', name: 'Omen of Dextral Erasure', forAction: 'chaos', desc: 'Следующая Сфера хаоса удаляет только суффикс.' },
  { id: 'sinistral_alchemy', name: 'Omen of Sinistral Alchemy', forAction: 'alchemy', desc: 'Следующая Сфера алхимии даёт максимум префиксов (3 префикса и 1 суффикс).' },
  { id: 'dextral_alchemy', name: 'Omen of Dextral Alchemy', forAction: 'alchemy', desc: 'Следующая Сфера алхимии даёт максимум суффиксов (1 префикс и 3 суффикса).' },
  { id: 'sinistral_coronation', name: 'Omen of Sinistral Coronation', forAction: 'regal', desc: 'Следующая Сфера царей добавит только префикс.' },
  { id: 'dextral_coronation', name: 'Omen of Dextral Coronation', forAction: 'regal', desc: 'Следующая Сфера царей добавит только суффикс.' },
  { id: 'homogenising_coronation', name: 'Omen of Homogenising Coronation', forAction: 'regal', desc: 'Следующая Сфера царей добавит мод того же типа, что уже есть на предмете.' },
  { id: 'sinistral_exaltation', name: 'Omen of Sinistral Exaltation', forAction: 'exalted', desc: 'Следующая Сфера возвышения добавит только префикс.' },
  { id: 'dextral_exaltation', name: 'Omen of Dextral Exaltation', forAction: 'exalted', desc: 'Следующая Сфера возвышения добавит только суффикс.' },
  { id: 'greater_exaltation', name: 'Omen of Greater Exaltation', forAction: 'exalted', desc: 'Следующая Сфера возвышения добавит два мода.' },
  { id: 'homogenising_exaltation', name: 'Omen of Homogenising Exaltation', forAction: 'exalted', desc: 'Следующая Сфера возвышения добавит мод того же типа, что уже есть на предмете.' },
  { id: 'sinistral_annulment', name: 'Omen of Sinistral Annulment', forAction: 'annulment', desc: 'Следующая Сфера отмены удалит только префикс.' },
  { id: 'dextral_annulment', name: 'Omen of Dextral Annulment', forAction: 'annulment', desc: 'Следующая Сфера отмены удалит только суффикс.' },
  { id: 'greater_annulment', name: 'Omen of Greater Annulment', forAction: 'annulment', desc: 'Следующая Сфера отмены удалит два мода.' },
  { id: 'sinistral_crystallisation', name: 'Omen of Sinistral Crystallisation', forAction: 'essence', desc: 'Следующая Совершенная сущность удалит только префикс.' },
  { id: 'dextral_crystallisation', name: 'Omen of Dextral Crystallisation', forAction: 'essence', desc: 'Следующая Совершенная сущность удалит только суффикс.' },
  { id: 'corruption', name: 'Omen of Corruption', forAction: 'vaal', desc: 'Следующая Сфера ваал всегда изменяет предмет.' },
];

const craftRu = require('./craft-ru');

// Официальные русские названия валют и знамений (из craft-ru.json, собранного по poe.ninja RU / poe2db.tw/ru).
for (const def of CURRENCY_DEFS) def.ru = craftRu.ruCurrency(def.id, def.ru || def.name);
for (const omen of OMENS) omen.ru = craftRu.ruOmen(omen.id, omen.name);

const OMEN_BY_ID = new Map(OMENS.map((o) => [o.id, o]));
const CURRENCY_BY_ID = new Map(CURRENCY_DEFS.map((c) => [c.id, c]));

const RANGE_RE = /\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/g;

function mulberry32(seed) {
  let a = (Number(seed) >>> 0) || 0x9e3779b9;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalizeTypeKey(value) {
  return String(value || '').replace(/\s+/g, '').toLowerCase();
}

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function countRanges(lines) {
  let count = 0;
  for (const line of lines || []) {
    RANGE_RE.lastIndex = 0;
    while (RANGE_RE.exec(line)) count++;
  }
  return count;
}

function rollLines(lines, rng) {
  const rolls = [];
  for (const line of lines || []) {
    RANGE_RE.lastIndex = 0;
    let m;
    while ((m = RANGE_RE.exec(line))) {
      const lo = Number(m[1]);
      const hi = Number(m[2]);
      const isInt = Number.isInteger(lo) && Number.isInteger(hi);
      const value = lo + (hi - lo) * rng();
      rolls.push(isInt ? Math.round(value) : Math.round(value * 100) / 100);
    }
  }
  return rolls;
}

function renderTemplateLines(lines, rolls = []) {
  let index = 0;
  return (lines || []).map((line) => {
    RANGE_RE.lastIndex = 0;
    return line.replace(RANGE_RE, (whole, lo, hi) => {
      const value = index < rolls.length ? rolls[index] : Number(lo);
      index++;
      const isInt = Number.isInteger(Number(lo)) && Number.isInteger(Number(hi));
      return isInt ? String(Math.round(Number(value))) : String(Number(Number(value).toFixed(2)));
    });
  });
}

function formatValue(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return String(value ?? '');
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100);
}

function inferEssenceModType(essence, mod) {
  if (mod.t === 'p') return 'p';
  if (mod.t === 's') return 's';
  const kind = String(essence.kind || '').toLowerCase();
  const name = String(essence.name || '').toLowerCase();
  if (/resist|attribute|granted/.test(kind) || /resistance|infinite|attributes/.test(name)) return 's';
  return 'p';
}

class CraftEngine {
  constructor(data = {}) {
    this.bases = data.bases || defaultBases;
    this.mods = data.mods || defaultMods;
    this.essences = data.essences || defaultEssences;
    this.currencies = CURRENCY_DEFS;
    this.omens = OMENS;
    this.baseById = new Map(this.bases.map((b) => [b.id, b]));
    this.essenceById = new Map(this.essences.map((e) => [e.id, e]));
    this.currencyById = CURRENCY_BY_ID;
    this._poolCache = new Map();
    this._tierCache = null;
    this._uid = 0;
  }

  // ─────────────────────────── Справочники ───────────────────────────

  listBaseTypes() {
    const map = new Map();
    for (const base of this.bases) {
      map.set(base.type, (map.get(base.type) || 0) + 1);
    }
    return [...map.entries()].map(([type, count]) => ({ type, count })).sort((a, b) => a.type.localeCompare(b.type));
  }

  searchBases({ type = '', query = '', limit = 80 } = {}) {
    const q = String(query || '').trim().toLowerCase();
    const out = [];
    for (const base of this.bases) {
      if (type && base.type !== type) continue;
      if (q) {
        const hay = `${base.name} ${base.type} ${craftRu.ruBaseName(base.name)}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      out.push(base);
      if (out.length >= limit) break;
    }
    return out;
  }

  getBase(baseId) {
    return this.baseById.get(baseId) || null;
  }

  getCurrencyDef(id) {
    if (typeof id === 'string' && id.startsWith('essence:')) {
      const essence = this.essenceById.get(id.slice('essence:'.length));
      if (!essence) return null;
      return {
        id,
        name: essence.name,
        ru: craftRu.ruEssence(essence.name),
        action: 'essence',
        essenceId: essence.id,
        tier: essence.tier,
        priceName: essence.name,
      };
    }
    return this.currencyById.get(id) || null;
  }

  getOmen(id) {
    return OMEN_BY_ID.get(id) || null;
  }

  currencyPriceName(id) {
    if (OMEN_BY_ID.has(id)) return OMEN_BY_ID.get(id).name;
    const def = this.getCurrencyDef(id);
    return def ? def.priceName : null;
  }

  /** Список валют для панели крафта, сгруппированный по действию. */
  listCurrencies() {
    return CURRENCY_DEFS.map((c) => ({ ...c }));
  }

  listEssences() {
    return this.essences.map((e) => ({ id: e.id, name: e.name, ru: craftRu.ruEssence(e.name), tier: e.tier, tierLevel: e.tierLevel, kind: e.kind }));
  }

  // ─────────────────────────── Пул модов ───────────────────────────

  poolFor(baseId, itemLevel) {
    const key = `${baseId}|${itemLevel}`;
    let cached = this._poolCache.get(key);
    if (cached) return cached;
    const base = this.getBase(baseId);
    if (!base) throw new Error(`Неизвестная база: ${baseId}`);
    const tagSet = new Set(base.tags || []);
    const prefixes = [];
    const suffixes = [];
    const corrupted = [];
    for (const [id, mod] of Object.entries(this.mods)) {
      if (mod.lv > itemLevel) continue;
      let weight = 0;
      for (const [tag, w] of Object.entries(mod.w || {})) {
        if (tagSet.has(tag) && w > weight) weight = w;
      }
      if (!weight) continue;
      const entry = { id, mod, weight, type: mod.t, level: mod.lv, group: mod.g };
      if (mod.t === 'p') prefixes.push(entry);
      else if (mod.t === 's') suffixes.push(entry);
      else if (mod.t === 'c') corrupted.push(entry);
    }
    cached = { prefixes, suffixes, corrupted };
    this._poolCache.set(key, cached);
    return cached;
  }

  /** Тир мода внутри его группы (T1 — самый высокий уровень). */
  tierInfo(modId) {
    if (!this._tierCache) {
      const map = new Map();
      for (const mod of Object.values(this.mods)) {
        if (mod.t !== 'p' && mod.t !== 's') continue;
        const key = `${mod.g}|${mod.t}`;
        if (!map.has(key)) map.set(key, new Set());
        map.get(key).add(mod.lv);
      }
      this._tierCache = new Map();
      for (const [key, levels] of map) {
        const sorted = [...levels].sort((a, b) => b - a);
        this._tierCache.set(key, sorted);
      }
    }
    const mod = this.mods[modId];
    if (!mod || (mod.t !== 'p' && mod.t !== 's')) return { tier: null, tiers: 0 };
    const levels = this._tierCache.get(`${mod.g}|${mod.t}`) || [];
    const index = levels.indexOf(mod.lv);
    return { tier: index >= 0 ? index + 1 : null, tiers: levels.length };
  }

  // ─────────────────────────── Создание предмета ───────────────────────────

  createItem({ baseId, itemLevel = 80, quality = 0, rng = Math.random } = {}) {
    const base = this.getBase(baseId);
    if (!base) throw new Error(`Неизвестная база: ${baseId}`);
    const ilvl = Math.max(1, Math.min(100, Math.trunc(Number(itemLevel) || 1)));
    const item = {
      baseId: base.id,
      baseName: base.name,
      baseType: base.type,
      itemLevel: ilvl,
      quality: Math.max(0, Math.min(20, Math.trunc(Number(quality) || 0))),
      rarity: 'normal',
      corrupted: false,
      mods: [],
      corruptMods: [],
      implicit: null,
    };
    if (base.implicit) {
      const lines = String(base.implicit).split('\n').map((s) => s.trim()).filter(Boolean);
      const rolls = rollLines(lines, rng);
      item.implicit = { lines, rolls };
    }
    if (base.weapon) item.weapon = { ...base.weapon };
    if (base.armour) item.armour = { ...base.armour };
    return item;
  }

  maxAffixes(item) {
    if (item.rarity === 'magic') return { p: MAGIC_MAX, s: MAGIC_MAX };
    if (item.rarity === 'rare') return { p: RARE_MAX, s: RARE_MAX };
    return { p: 0, s: 0 };
  }

  counts(item) {
    let p = 0;
    let s = 0;
    for (const mod of item.mods || []) {
      if (mod.type === 'p') p++;
      else if (mod.type === 's') s++;
    }
    return { p, s, total: p + s };
  }

  openSlots(item) {
    const caps = this.maxAffixes(item);
    const c = this.counts(item);
    return { p: Math.max(0, caps.p - c.p), s: Math.max(0, caps.s - c.s) };
  }

  _makeInstance(modId, rng, extra = {}) {
    const mod = this.mods[modId];
    if (!mod) return null;
    const rolls = rollLines(mod.l, rng);
    const inst = {
      uid: ++this._uid,
      id: modId,
      type: extra.type || mod.t,
      group: mod.g,
      level: mod.lv,
      rolls,
      fractured: false,
    };
    if (extra.essence) inst.essence = true;
    return inst;
  }

  /** Кандидаты на добавление с учётом открытых слотов, групп и минимального уровня мода. */
  _addCandidates(item, minModLevel = 0) {
    const pool = this.poolFor(item.baseId, item.itemLevel);
    const usedGroups = new Set([...(item.mods || []), ...(item.corruptMods || [])].map((m) => m.group));
    const filter = (list) => list.filter((entry) => entry.level >= minModLevel && !usedGroups.has(entry.group));
    return { prefix: filter(pool.prefixes), suffix: filter(pool.suffixes) };
  }

  _weightedPick(list, rng) {
    let total = 0;
    for (const entry of list) total += entry.weight;
    if (total <= 0) return null;
    let roll = rng() * total;
    for (const entry of list) {
      roll -= entry.weight;
      if (roll < 0) return entry;
    }
    return list[list.length - 1];
  }

  _pickTypeByHomogenising(item, candidates, open, rng = Math.random) {
    const types = new Set((item.mods || []).map((m) => m.type));
    const options = [];
    for (const type of types) {
      if (type !== 'p' && type !== 's') continue;
      if (open[type] <= 0) continue;
      const list = type === 'p' ? candidates.prefix : candidates.suffix;
      if (list.length) options.push(type);
    }
    if (!options.length) return null;
    return options[Math.floor(rng() * options.length)];
  }

  /**
   * Добавить случайный мод. forceType: 'p' | 's' | 'homogenising' | null.
   * Возвращает { ok, entry?, code?, message? }.
   */
  _addRandomMod(item, { minModLevel = 0, forceType = null, rng }) {
    if (item.rarity !== 'magic' && item.rarity !== 'rare') {
      return { ok: false, code: 'WRONG_RARITY', message: 'Случайный мод можно добавить только на магический или редкий предмет.' };
    }
    const open = this.openSlots(item);
    if (open.p <= 0 && open.s <= 0) {
      return { ok: false, code: 'ITEM_FULL', message: 'На предмете нет свободных слотов для аффиксов.' };
    }
    const candidates = this._addCandidates(item, minModLevel);
    let type = forceType;
    if (type === 'homogenising') {
      type = this._pickTypeByHomogenising(item, candidates, open, rng);
      if (!type) return { ok: false, code: 'NO_MOD_FOR_OMEN', message: 'Нет подходящего типа мода для однородного добавления: нужный тип уже заполнен или пул пуст.' };
    }
    if (type) {
      if (open[type] <= 0) {
        return { ok: false, code: type === 'p' ? 'NO_PREFIX_SLOT' : 'NO_SUFFIX_SLOT', message: type === 'p' ? 'Все слоты префиксов заняты.' : 'Все слоты суффиксов заняты.' };
      }
      const list = type === 'p' ? candidates.prefix : candidates.suffix;
      if (!list.length) {
        return { ok: false, code: 'NO_MODS', message: `Для этого предмета нет подходящих ${type === 'p' ? 'префиксов' : 'суффиксов'}${minModLevel ? ` с уровнем мода ${minModLevel}+` : ''}.` };
      }
      const picked = this._weightedPick(list, rng);
      return { ok: true, entry: picked, type };
    }
    const prefixWeight = open.p > 0 ? candidates.prefix.reduce((s, e) => s + e.weight, 0) : 0;
    const suffixWeight = open.s > 0 ? candidates.suffix.reduce((s, e) => s + e.weight, 0) : 0;
    if (prefixWeight + suffixWeight <= 0) {
      return { ok: false, code: 'NO_MODS', message: `Пул модов пуст${minModLevel ? ` для уровня мода ${minModLevel}+` : ''}.` };
    }
    // Сначала тип аффикса по суммарному весу, затем мод по весу внутри типа.
    const typeRoll = rng() * (prefixWeight + suffixWeight);
    if (typeRoll < prefixWeight) {
      return { ok: true, entry: this._weightedPick(candidates.prefix, rng), type: 'p' };
    }
    return { ok: true, entry: this._weightedPick(candidates.suffix, rng), type: 's' };
  }

  _addInstance(item, entry, rng, extra = {}) {
    const inst = this._makeInstance(entry.id, rng, { type: entry.type, ...extra });
    item.mods.push(inst);
    return inst;
  }

  // ─────────────────────────── Действия валютой ───────────────────────────

  _omenFor(options, action) {
    if (!options || !options.omen) return { omen: null };
    const omen = OMEN_BY_ID.get(options.omen);
    if (!omen) return { error: { ok: false, code: 'INVALID_OMEN', message: 'Неизвестное знамение.' } };
    if (omen.forAction !== action) {
      return { error: { ok: false, code: 'OMEN_NOT_APPLICABLE', message: `«${omen.ru}» не действует на эту валюту.` } };
    }
    return { omen };
  }

  /**
   * Проверить, можно ли применить валюту к предмету (без изменения состояния).
   */
  _family(currencyId) {
    if (currencyId.startsWith('transmutation')) return 'transmutation';
    if (currencyId.startsWith('augmentation')) return 'augmentation';
    if (currencyId.startsWith('regal')) return 'regal';
    if (currencyId.startsWith('exalted')) return 'exalted';
    if (currencyId.startsWith('chaos')) return 'chaos';
    if (currencyId.startsWith('essence:')) return 'essence';
    const def = this.getCurrencyDef(currencyId);
    return def ? def.action : null;
  }

  canApply(item, currencyId, options = {}) {
    const def = this.getCurrencyDef(currencyId);
    if (!def) return { ok: false, code: 'UNKNOWN_ACTION', message: 'Неизвестная валюта.' };
    const action = def.action;
    const omenCheck = this._omenFor(options, this._family(currencyId));
    if (omenCheck.error) return omenCheck.error;
    const omen = omenCheck.omen;
    if (!omen && options.omen) return { ok: false, code: 'OMEN_NOT_APPLICABLE', message: 'Знамение не подходит к этой валюте.' };
    if (item.corrupted) return { ok: false, code: 'CORRUPTED', message: 'Осквернённый предмет нельзя изменять валютой.' };
    if (action === 'add') {
      if (currencyId.startsWith('transmutation')) {
        if (item.rarity !== 'normal') return { ok: false, code: 'WRONG_RARITY', message: 'Сфера превращения применяется только к обычному предмету.' };
        return { ok: true, message: 'Обычный → волшебный, +1 случайный мод.' };
      }
      if (currencyId.startsWith('augmentation')) {
        if (item.rarity !== 'magic') return { ok: false, code: 'WRONG_RARITY', message: 'Сфера усиления применяется только к волшебному предмету.' };
        if (this.openSlots(item).p + this.openSlots(item).s <= 0) return { ok: false, code: 'ITEM_FULL', message: 'У волшебного предмета уже 2 аффикса.' };
        return { ok: true, message: 'Волшебный предмет, +1 случайный мод.' };
      }
      if (currencyId.startsWith('regal')) {
        if (item.rarity !== 'magic') return { ok: false, code: 'WRONG_RARITY', message: 'Regal Orb применяется только к волшебному предмету.' };
        return { ok: true, message: 'Волшебный → редкий, +1 случайный мод.' };
      }
      if (currencyId.startsWith('exalted')) {
        if (item.rarity !== 'rare') return { ok: false, code: 'WRONG_RARITY', message: 'Exalted Orb применяется только к редкому предмету.' };
        if (this.openSlots(item).p + this.openSlots(item).s <= 0) return { ok: false, code: 'ITEM_FULL', message: 'У редкого предмета уже 6 аффиксов.' };
        const needed = omen?.id === 'greater_exaltation' ? Math.min(2, this.openSlots(item).p + this.openSlots(item).s) : 1;
        return { ok: true, message: `Редкий предмет, +${needed} случайный${needed > 1 ? 'х' : ''} мод${needed > 1 ? 'а' : ''}.` };
      }
      return { ok: false, code: 'UNKNOWN_ACTION', message: 'Неизвестное действие.' };
    }
    if (action === 'alchemy') {
      if (item.rarity !== 'normal' && item.rarity !== 'magic') return { ok: false, code: 'WRONG_RARITY', message: 'Сфера алхимии применяется к обычному или волшебному предмету.' };
      return { ok: true, message: '→ редкий предмет с 4 случайными модами. Текущие моды не сохраняются.' };
    }
    if (action === 'chaos') {
      if (item.rarity !== 'rare') return { ok: false, code: 'WRONG_RARITY', message: 'Сфера хаоса применяется только к редкому предмету.' };
      const removable = this._removable(item);
      if (!removable.length) return { ok: false, code: 'NO_MODS', message: 'На предмете нет модов, которые можно удалить.' };
      if (omen?.id === 'sinistral_erasure' && !removable.some((m) => m.type === 'p')) return { ok: false, code: 'NO_PREFIX', message: 'На предмете нет съёмного префикса.' };
      if (omen?.id === 'dextral_erasure' && !removable.some((m) => m.type === 's')) return { ok: false, code: 'NO_SUFFIX', message: 'На предмете нет съёмного суффикса.' };
      return { ok: true, message: 'Удаляет 1 случайный мод и добавляет 1 новый.' };
    }
    if (action === 'annulment') {
      if (item.rarity !== 'magic' && item.rarity !== 'rare') return { ok: false, code: 'WRONG_RARITY', message: 'Сфера аннулирования применяется к волшебному или редкому предмету.' };
      const removable = this._removable(item);
      if (!removable.length) return { ok: false, code: 'NO_MODS', message: 'На предмете нет модов для удаления.' };
      let list = removable;
      if (omen?.id === 'sinistral_annulment') list = removable.filter((m) => m.type === 'p');
      if (omen?.id === 'dextral_annulment') list = removable.filter((m) => m.type === 's');
      if (!list.length) return { ok: false, code: 'NO_PREFIX', message: omen.id === 'sinistral_annulment' ? 'На предмете нет съёмного префикса.' : 'На предмете нет съёмного суффикса.' };
      const need = omen?.id === 'greater_annulment' ? 2 : 1;
      if (list.length < need) return { ok: false, code: 'NOT_ENOUGH_MODS', message: 'Недостаточно съёмных модов для этого знамения.' };
      return { ok: true, message: need === 2 ? 'Удаляет 2 случайных мода.' : 'Удаляет 1 случайный мод.' };
    }
    if (action === 'divine') {
      if (item.rarity === 'normal') return { ok: false, code: 'WRONG_RARITY', message: 'На обычном предмете нечего перебрасывать.' };
      const rollable = this._rollableInstances(item);
      if (!rollable.length) return { ok: false, code: 'NOTHING_TO_REROLL', message: 'На предмете нет числовых диапазонов для переброса.' };
      return { ok: true, message: 'Перебрасывает числовые значения модов.' };
    }
    if (action === 'vaal') {
      if (item.rarity !== 'magic' && item.rarity !== 'rare') return { ok: false, code: 'WRONG_RARITY', message: 'В упрощённой модели Vaal Orb применяется к волшебным и редким предметам.' };
      return { ok: true, message: 'Оскверняет предмет; один из 4 равновероятных исходов.' };
    }
    if (action === 'fracture') {
      if (item.rarity !== 'rare') return { ok: false, code: 'WRONG_RARITY', message: 'Fracturing Orb применяется только к редкому предмету.' };
      if ((item.mods || []).some((m) => m.fractured)) return { ok: false, code: 'ALREADY_FRACTURED', message: 'На предмете уже есть закреплённый (fractured) мод.' };
      if ((item.mods || []).length < 4) return { ok: false, code: 'NOT_ENOUGH_MODS', message: 'Для раскалывания нужно минимум 4 мода на редком предмете.' };
      return { ok: true, message: 'Закрепляет 1 случайный мод: его нельзя будет снять Chaos/Annulment.' };
    }
    if (action === 'essence') {
      const essence = this.essenceById.get(def.essenceId);
      if (!essence) return { ok: false, code: 'UNKNOWN_ACTION', message: 'Эссенция не найдена.' };
      const resolved = this._resolveEssence(essence, item);
      if (!resolved.ok) return resolved;
      if (omen && omen.forAction === 'essence' && essence.tier !== 'perfect') {
        return { ok: false, code: 'OMEN_NOT_APPLICABLE', message: 'Знамения кристаллизации действуют только на Perfect-эссенции.' };
      }
      if (essence.tier === 'perfect') {
        if (item.rarity !== 'rare') return { ok: false, code: 'WRONG_RARITY', message: 'Perfect-эссенция применяется только к редкому предмету и заменяет один мод.' };
        const removable = this._removable(item);
        let allowed = removable;
        if (omen?.id === 'sinistral_crystallisation') allowed = removable.filter((m) => m.type === 'p');
        if (omen?.id === 'dextral_crystallisation') allowed = removable.filter((m) => m.type === 's');
        if (!allowed.length) return { ok: false, code: 'NO_MODS', message: 'Нет подходящего мода для замены (проверьте знамение кристаллизации).' };
        return { ok: true, message: `Заменяет 1 случайный мод на гарантированный: ${resolved.mod.l.join(' / ')}.` };
      }
      if (item.rarity !== 'magic') return { ok: false, code: 'WRONG_RARITY', message: 'Эта эссенция применяется к волшебному предмету: он станет редким с гарантированным модом.' };
      const open = this.openSlots({ ...item, rarity: 'rare' });
      const type = resolved.type;
      if (open[type] <= 0) return { ok: false, code: 'ITEM_FULL', message: 'На редком предмете не осталось слота для этого типа аффикса.' };
      return { ok: true, message: `Волшебный → редкий, гарантированный мод: ${resolved.mod.l.join(' / ')}.` };
    }
    return { ok: false, code: 'UNKNOWN_ACTION', message: 'Неизвестное действие.' };
  }

  _removable(item) {
    return (item.mods || []).filter((m) => !m.fractured);
  }

  _rollableInstances(item) {
    const list = [];
    for (const mod of item.mods || []) {
      if (mod.fractured) continue;
      if (countRanges(this.mods[mod.id]?.l) > 0) list.push(mod);
    }
    for (const mod of item.corruptMods || []) {
      if (countRanges(this.mods[mod.id]?.l) > 0) list.push(mod);
    }
    if (item.implicit && countRanges(item.implicit.lines) > 0) list.push({ __implicit: true });
    return list;
  }

  _resolveEssence(essence, item) {
    const base = this.getBase(item.baseId);
    const baseKey = normalizeTypeKey(base.type);
    let modId = null;
    for (const [label, id] of Object.entries(essence.mods || {})) {
      if (normalizeTypeKey(label) === baseKey) {
        modId = id;
        break;
      }
    }
    // Особый случай: Quarterstaff в данных PoB числится как Warstaff.
    if (!modId && baseKey === 'quarterstaff') {
      for (const [label, id] of Object.entries(essence.mods || {})) {
        if (normalizeTypeKey(label) === 'warstaff') { modId = id; break; }
      }
    }
    if (!modId) return { ok: false, code: 'ESSENCE_NOT_APPLICABLE', message: `Эссенция «${essence.name}» не подходит для базы типа «${base.type}».` };
    const mod = this.mods[modId];
    if (!mod) return { ok: false, code: 'ESSENCE_UNSUPPORTED', message: `Для эссенции «${essence.name}» в данных нет описания гарантированного мода.` };
    return { ok: true, modId, mod, type: inferEssenceModType(essence, mod) };
  }

  _rerollInstance(inst, rng) {
    const mod = this.mods[inst.id];
    if (!mod) return false;
    const rolls = rollLines(mod.l, rng);
    if (!rolls.length) return false;
    const changed = JSON.stringify(inst.rolls) !== JSON.stringify(rolls);
    inst.rolls = rolls;
    return changed;
  }

  /**
   * Применить валюту. Возвращает новый объект item (исходный не изменяется) и события.
   * @param {object} item
   * @param {string} currencyId
   * @param {{ omen?: string, rng?: Function }} options
   */
  applyCurrency(item, currencyId, options = {}) {
    const rng = typeof options.rng === 'function' ? options.rng : Math.random;
    const check = this.canApply(item, currencyId, options);
    if (!check.ok) return { ok: false, code: check.code, error: check.message, message: check.message, item };
    const def = this.getCurrencyDef(currencyId);
    const action = def.action;
    const omen = options.omen ? OMEN_BY_ID.get(options.omen) : null;
    const next = deepClone(item);
    const events = [];
    let changed = false;

    const addOne = (opts) => {
      const res = this._addRandomMod(next, { ...opts, rng });
      if (!res.ok) return res;
      const inst = this._addInstance(next, res.entry, rng);
      events.push({ kind: 'added', type: inst.type, modId: inst.id, group: inst.group, lines: renderTemplateLines(res.entry.mod.l, inst.rolls), rolls: inst.rolls.slice(), level: inst.level });
      changed = true;
      return res;
    };

    if (action === 'add') {
      if (currencyId.startsWith('transmutation')) {
        next.rarity = 'magic';
        events.push({ kind: 'rarity', text: 'Обычный → Волшебный' });
        changed = true;
        const res = addOne({ minModLevel: def.minModLevel || 0 });
        if (!res.ok) return { ok: false, code: res.code, error: res.message, message: res.message, item };
      } else if (currencyId.startsWith('augmentation')) {
        const res = addOne({ minModLevel: def.minModLevel || 0 });
        if (!res.ok) return { ok: false, code: res.code, error: res.message, message: res.message, item };
      } else if (currencyId.startsWith('regal')) {
        next.rarity = 'rare';
        events.push({ kind: 'rarity', text: 'Волшебный → Редкий' });
        let forceType = null;
        if (omen?.id === 'sinistral_coronation') forceType = 'p';
        if (omen?.id === 'dextral_coronation') forceType = 's';
        if (omen?.id === 'homogenising_coronation') forceType = 'homogenising';
        const res = addOne({ minModLevel: def.minModLevel || 0, forceType });
        if (!res.ok) return { ok: false, code: res.code, error: res.message, message: res.message, item };
        changed = true;
      } else if (currencyId.startsWith('exalted')) {
        let forceType = null;
        if (omen?.id === 'sinistral_exaltation') forceType = 'p';
        if (omen?.id === 'dextral_exaltation') forceType = 's';
        if (omen?.id === 'homogenising_exaltation') forceType = 'homogenising';
        const count = omen?.id === 'greater_exaltation' ? 2 : 1;
        for (let i = 0; i < count; i++) {
          if (next.rarity !== 'rare') break;
          const res = addOne({ minModLevel: def.minModLevel || 0, forceType });
          if (!res.ok) {
            if (i === 0) return { ok: false, code: res.code, error: res.message, message: res.message, item };
            break; // Greater Exaltation: второй мод не поместился — первый остаётся
          }
        }
      }
    } else if (action === 'alchemy') {
      next.rarity = 'rare';
      next.mods = [];
      events.push({ kind: 'rarity', text: `${item.rarity === 'magic' ? 'Волшебный' : 'Обычный'} → Редкий` });
      changed = true;
      let planTypes = null;
      if (omen?.id === 'sinistral_alchemy') planTypes = ['p', 'p', 'p', 's'];
      if (omen?.id === 'dextral_alchemy') planTypes = ['s', 's', 's', 'p'];
      let added = 0;
      for (let i = 0; i < 4; i++) {
        const forceType = planTypes ? planTypes[i] : null;
        const res = this._addRandomMod(next, { minModLevel: 0, forceType, rng });
        if (!res.ok) {
          if (forceType) continue; // например, пул нужного типа исчерпан — добираем остальные
          break;
        }
        const inst = this._addInstance(next, res.entry, rng);
        events.push({ kind: 'added', type: inst.type, modId: inst.id, group: inst.group, lines: renderTemplateLines(res.entry.mod.l, inst.rolls), rolls: inst.rolls.slice(), level: inst.level });
        added++;
      }
      if (!added) return { ok: false, code: 'NO_MODS', error: 'Пул модов пуст для этой базы.', message: 'Пул модов пуст для этой базы.', item };
    } else if (action === 'chaos') {
      const removal = this._chooseRemoval(next, omen, rng);
      if (!removal.ok) return { ...removal, error: removal.error, message: removal.error, item };
      const removed = this._removeMod(next, removal.ids);
      events.push(...removed.events);
      changed = true;
      // Если новый мод добавить невозможно, возвращаем ошибку — исходный предмет не меняется.
      const addRes = addOne({ minModLevel: def.minModLevel || 0 });
      if (!addRes.ok) return { ok: false, code: addRes.code, error: addRes.message, message: addRes.message, item };
    } else if (action === 'annulment') {
      const count = omen?.id === 'greater_annulment' ? 2 : 1;
      for (let i = 0; i < count; i++) {
        const removal = this._chooseRemoval(next, i === 0 ? omen : null, rng);
        if (!removal.ok) {
          if (i === 0) return { ...removal, error: removal.error, message: removal.error, item };
          break;
        }
        const removed = this._removeMod(next, removal.ids);
        events.push(...removed.events);
        changed = true;
      }
    } else if (action === 'divine') {
      for (const inst of next.mods || []) {
        if (inst.fractured) continue;
        const mod = this.mods[inst.id];
        if (!mod) continue;
        inst.rolls = rollLines(mod.l, rng);
        events.push({ kind: 'rerolled', modId: inst.id, lines: renderTemplateLines(mod.l, inst.rolls), rolls: inst.rolls.slice() });
        changed = true;
      }
      for (const inst of next.corruptMods || []) {
        const mod = this.mods[inst.id];
        if (!mod) continue;
        inst.rolls = rollLines(mod.l, rng);
        events.push({ kind: 'rerolled', modId: inst.id, lines: renderTemplateLines(mod.l, inst.rolls), rolls: inst.rolls.slice() });
        changed = true;
      }
      if (next.implicit) {
        const rolls = rollLines(next.implicit.lines, rng);
        const diff = JSON.stringify(rolls) !== JSON.stringify(next.implicit.rolls);
        next.implicit.rolls = rolls;
        if (diff) {
          events.push({ kind: 'rerolled', lines: renderTemplateLines(next.implicit.lines, rolls), rolls: rolls.slice(), implicit: true });
          changed = true;
        }
      }
      if (!changed) events.push({ kind: 'none', text: 'Значения не изменились.' });
    } else if (action === 'fracture') {
      const candidates = (next.mods || []).filter((m) => !m.fractured);
      const pick = candidates[Math.floor(rng() * candidates.length)];
      pick.fractured = true;
      events.push({ kind: 'fractured', modId: pick.id, type: pick.type, lines: renderTemplateLines(this.mods[pick.id].l, pick.rolls), rolls: pick.rolls.slice() });
      changed = true;
    } else if (action === 'vaal') {
      const outcome = this._vaalOutcome(next, rng, omen);
      next.corrupted = true;
      events.push(...outcome.events);
      events.push({ kind: 'corrupted', text: 'Предмет осквернён.' });
      changed = true;
    } else if (action === 'essence') {
      const essence = this.essenceById.get(def.essenceId);
      const resolved = this._resolveEssence(essence, next);
      if (!resolved.ok) return resolved;
      if (essence.tier === 'perfect') {
        const removable = this._removable(next);
        let allowed = removable;
        if (omen?.id === 'sinistral_crystallisation') allowed = removable.filter((m) => m.type === 'p');
        if (omen?.id === 'dextral_crystallisation') allowed = removable.filter((m) => m.type === 's');
        const open = this.openSlots(next);
        const type = resolved.type;
        // Если слот нужного типа занят, удалять можно только мод этого типа, иначе новый мод не поместится.
        let pool = allowed;
        if (open[type] <= 0) {
          pool = allowed.filter((m) => m.type === type);
          if (!pool.length) {
            const msg = 'Слот нужного типа занят, а подходящего для замены мода нет (проверьте знамение кристаллизации).';
            return { ok: false, code: 'NO_SLOT_CANDIDATE', error: msg, message: msg, item };
          }
        }
        const sameGroup = pool.find((m) => m.group === resolved.mod.g);
        const target = sameGroup || pool[Math.floor(rng() * pool.length)];
        if (!target) return { ok: false, code: 'NO_MODS', error: 'Нет мода для замены.', message: 'Нет мода для замены.', item };
        const removed = this._removeMod(next, [target.uid]);
        events.push(...removed.events);
        const inst = this._makeInstance(resolved.modId, rng, { type, essence: true });
        next.mods.push(inst);
        events.push({ kind: 'added', type: inst.type, modId: inst.id, group: inst.group, lines: renderTemplateLines(resolved.mod.l, inst.rolls), rolls: inst.rolls.slice(), level: inst.level, essence: true });
        changed = true;
      } else {
        next.rarity = 'rare';
        events.push({ kind: 'rarity', text: 'Волшебный → Редкий (эссенция)' });
        // Если на предмете уже есть мод той же группы — заменяем его, иначе добавляем.
        const existing = (next.mods || []).find((m) => m.group === resolved.mod.g && !m.fractured);
        if (existing) {
          const removed = this._removeMod(next, [existing.uid]);
          events.push(...removed.events);
        }
        const inst = this._makeInstance(resolved.modId, rng, { type: resolved.type, essence: true });
        next.mods.push(inst);
        events.push({ kind: 'added', type: inst.type, modId: inst.id, group: inst.group, lines: renderTemplateLines(resolved.mod.l, inst.rolls), rolls: inst.rolls.slice(), level: inst.level, essence: true });
        changed = true;
      }
    }

    if (!changed) {
      return { ok: false, code: 'NO_EFFECT', error: 'Действие не изменило предмет.', message: 'Действие не изменило предмет.', item };
    }
    return {
      ok: true,
      item: next,
      currency: currencyId,
      currencyName: def.name,
      omen: omen ? omen.id : null,
      events,
    };
  }

  _chooseRemoval(item, omen, rng = Math.random) {
    let list = this._removable(item);
    if (!list.length) return { ok: false, code: 'NO_MODS', error: 'На предмете нет съёмных модов.' };
    if (omen?.id === 'sinistral_erasure' || omen?.id === 'sinistral_annulment') list = list.filter((m) => m.type === 'p');
    if (omen?.id === 'dextral_erasure' || omen?.id === 'dextral_annulment') list = list.filter((m) => m.type === 's');
    if (!list.length) return { ok: false, code: 'NO_PREFIX', error: 'На предмете нет съёмного аффикса нужного типа.' };
    if (omen?.id === 'whittling') {
      const minLevel = Math.min(...list.map((m) => m.level));
      list = list.filter((m) => m.level === minLevel);
    }
    const pick = list[Math.floor(rng() * list.length)];
    return { ok: true, ids: [pick.uid] };
  }

  _removeMod(item, uids) {
    const events = [];
    const set = new Set(uids);
    const kept = [];
    for (const mod of item.mods || []) {
      if (set.has(mod.uid)) {
        const def = this.mods[mod.id];
        events.push({ kind: 'removed', modId: mod.id, group: mod.group, type: mod.type, lines: renderTemplateLines(def?.l || [], mod.rolls), rolls: (mod.rolls || []).slice() });
      } else {
        kept.push(mod);
      }
    }
    item.mods = kept;
    return { events };
  }

  _vaalOutcome(item, rng, omen) {
    const events = [];
    const hasMods = (item.mods || []).length > 0;
    const outcomes = omen?.id === 'corruption' ? [1, 2, 3] : [0, 1, 2, 3];
    let outcome = outcomes[Math.floor(rng() * outcomes.length)];
    // Недоступные исходы откатываются к «без изменений».
    if (outcome === 1 && !hasMods) outcome = 0;
    if (outcome === 2 && !hasMods) outcome = 0;
    if (outcome === 3) {
      const pool = this.poolFor(item.baseId, item.itemLevel).corrupted;
      const usedGroups = new Set((item.corruptMods || []).map((m) => m.group));
      const candidates = pool.filter((entry) => !usedGroups.has(entry.group));
      if (!candidates.length) {
        outcome = hasMods ? 1 : 0;
      } else {
        const pick = this._weightedPick(candidates, rng);
        const inst = this._makeInstance(pick.id, rng, { type: 'c' });
        item.corruptMods = item.corruptMods || [];
        item.corruptMods.push(inst);
        events.push({ kind: 'corrupted_mod', modId: inst.id, group: inst.group, lines: renderTemplateLines(pick.mod.l, inst.rolls), rolls: inst.rolls.slice() });
        return { outcome: 3, events };
      }
    }
    if (outcome === 1) {
      for (const inst of item.mods || []) {
        const mod = this.mods[inst.id];
        if (!mod) continue;
        inst.rolls = rollLines(mod.l, rng);
        events.push({ kind: 'rerolled', modId: inst.id, lines: renderTemplateLines(mod.l, inst.rolls), rolls: inst.rolls.slice() });
      }
      if (item.implicit) {
        item.implicit.rolls = rollLines(item.implicit.lines, rng);
        events.push({ kind: 'rerolled', lines: renderTemplateLines(item.implicit.lines, item.implicit.rolls), rolls: item.implicit.rolls.slice(), implicit: true });
      }
      events.push({ kind: 'vaal_text', text: 'Сфера ваал перебросила числовые значения модов.' });
      return { outcome: 1, events };
    }
    if (outcome === 2) {
      const removable = this._removable(item);
      if (removable.length) {
        const pick = removable[Math.floor(rng() * removable.length)];
        this._removeMod(item, [pick.uid]);
        events.push({ kind: 'removed', modId: pick.id, group: pick.group, type: pick.type, lines: renderTemplateLines(this.mods[pick.id]?.l || [], pick.rolls), rolls: (pick.rolls || []).slice() });
      }
      const addRes = this._addRandomMod(item, { minModLevel: 0, rng });
      if (addRes.ok) {
        const inst = this._addInstance(item, addRes.entry, rng);
        events.push({ kind: 'added', type: inst.type, modId: inst.id, group: inst.group, lines: renderTemplateLines(addRes.entry.mod.l, inst.rolls), rolls: inst.rolls.slice(), level: inst.level });
      }
      events.push({ kind: 'vaal_text', text: 'Сфера ваал заменила один из модов.' });
      return { outcome: 2, events };
    }
    events.push({ kind: 'vaal_text', text: 'Сфера ваал не изменила моды — предмет только осквернён.' });
    return { outcome: 0, events };
  }

  // ─────────────────────────── Вероятности и цели ───────────────────────────

  static normalizeTargets(targets) {
    const out = [];
    for (const target of targets || []) {
      if (!target) continue;
      if (typeof target === 'string') {
        out.push(target.includes('|') ? { group: target } : { id: target });
      } else if (target.id) out.push({ id: target.id });
      else if (target.group) out.push({ group: target.group });
    }
    return out;
  }

  modMatchesTarget(mod, target) {
    if (target.id) return mod.id === target.id;
    return mod.group === target.group;
  }

  itemMatchesTargets(item, targets, modId = null) {
    const list = CraftEngine.normalizeTargets(targets);
    if (!list.length) return false;
    const present = [...(item.mods || []), ...(item.corruptMods || [])];
    for (const target of list) {
      if (modId) {
        const candidate = { id: modId, group: this.mods[modId]?.g };
        if (this.modMatchesTarget(candidate, target)) return true;
        continue;
      }
      if (!present.some((mod) => this.modMatchesTarget(mod, target))) return false;
    }
    return true;
  }

  /**
   * Вероятность, что следующий случайный мод (для указанного типа/без него) окажется целевым.
   * Возвращает { chance, perTarget, eligible, totalWeight, targetWeight }.
   */
  addChance(currentItem, { minModLevel = 0, forceType = null, targets = [] } = {}) {
    const list = CraftEngine.normalizeTargets(targets);
    if (!list.length) return { chance: null, perTarget: {}, eligible: 0, totalWeight: 0, targetWeight: 0 };
    const open = this.openSlots(currentItem);
    const candidates = this._addCandidates(currentItem, minModLevel);
    const types = forceType === 'p' || forceType === 's' ? [forceType] : ['p', 's'].filter((t) => open[t] > 0);
    let totalWeight = 0;
    let targetWeight = 0;
    let eligible = 0;
    const perTarget = {};
    for (const type of types) {
      if (open[type] <= 0) continue;
      const pool = type === 'p' ? candidates.prefix : candidates.suffix;
      totalWeight += pool.reduce((sum, entry) => sum + entry.weight, 0);
      eligible += pool.length;
    }
    if (totalWeight <= 0) return { chance: 0, perTarget, eligible, totalWeight: 0, targetWeight: 0 };
    // Сначала выбирается тип аффикса пропорционально суммарному весу пула, затем мод внутри типа.
    // Поэтому вероятность каждого мода = его вес / суммарный вес всех доступных модов.
    const rawPerTarget = {};
    for (const type of types) {
      if (open[type] <= 0) continue;
      const pool = type === 'p' ? candidates.prefix : candidates.suffix;
      for (const entry of pool) {
        for (const target of list) {
          if (!this.modMatchesTarget(entry, target)) continue;
          targetWeight += entry.weight;
          const key = target.id || `group:${target.group}`;
          rawPerTarget[key] = (rawPerTarget[key] || 0) + entry.weight;
        }
      }
    }
    for (const [key, weight] of Object.entries(rawPerTarget)) perTarget[key] = weight / totalWeight;
    return {
      chance: targetWeight / totalWeight,
      perTarget,
      eligible,
      totalWeight,
      targetWeight: targetWeight / totalWeight,
    };
  }

  _removalProbability(item, omen) {
    let list = this._removable(item);
    if (!list.length) return [];
    if (omen?.id === 'sinistral_erasure' || omen?.id === 'sinistral_annulment') list = list.filter((m) => m.type === 'p');
    if (omen?.id === 'dextral_erasure' || omen?.id === 'dextral_annulment') list = list.filter((m) => m.type === 's');
    if (!list.length) return [];
    if (omen?.id === 'whittling') {
      const minLevel = Math.min(...list.map((m) => m.level));
      list = list.filter((m) => m.level === minLevel);
    }
    const p = 1 / list.length;
    return list.map((mod) => ({ mod, probability: p }));
  }

  /**
   * Шансы для текущего состояния: какие валюты доступны и с какой вероятностью дадут целевой мод.
   * targets — массив { id } / { group }.
   */
  nextStepReport(item, targets = []) {
    const list = CraftEngine.normalizeTargets(targets);
    const rows = [];
    const push = (currencyId, label, extra = {}) => {
      const def = this.getCurrencyDef(currencyId);
      if (!def) return;
      const check = this.canApply(item, currencyId, extra.options || {});
      const row = {
        currencyId,
        label: label || def.ru || def.name,
        available: check.ok,
        reason: check.ok ? '' : check.message,
        chance: null,
        perTarget: {},
        note: '',
      };
      if (check.ok && list.length) {
        if (def.action === 'add') {
          const forceType = extra.forceType || null;
          const info = this.addChance(item, { minModLevel: def.minModLevel || 0, forceType, targets: list });
          row.chance = info.chance;
          row.perTarget = info.perTarget;
        } else if (def.action === 'chaos') {
          const omen = extra.options?.omen ? OMEN_BY_ID.get(extra.options.omen) : null;
          const removal = this._removalProbability(item, omen);
          if (removal.length) {
            let expected = 0;
            let loseTarget = 0;
            for (const { mod, probability } of removal) {
              if (list.some((t) => this.modMatchesTarget(mod, t))) loseTarget += probability;
              const clone = deepClone(item);
              clone.mods = clone.mods.filter((m) => m.uid !== mod.uid);
              const info = this.addChance(clone, { minModLevel: def.minModLevel || 0, targets: list });
              expected += probability * (info.chance || 0);
            }
            row.chance = expected;
            row.note = loseTarget > 0 ? `Риск потерять целевой мод при удалении: ${(loseTarget * 100).toFixed(1)}%.` : 'Целевые моды при удалении не затрагиваются.';
          }
        } else if (def.action === 'essence') {
          const essence = this.essenceById.get(def.essenceId);
          const resolved = this._resolveEssence(essence, item);
          if (resolved.ok) {
            const hit = list.some((t) => this.modMatchesTarget({ id: resolved.modId, group: resolved.mod.g }, t));
            row.chance = hit ? 1 : 0;
            if (hit) row.perTarget[list.find((t) => this.modMatchesTarget({ id: resolved.modId, group: resolved.mod.g }, t)).id || `group:${resolved.mod.g}`] = 1;
          }
        }
      }
      rows.push(row);
    };
    if (item.corrupted) return rows;
    const curName = (id) => this.getCurrencyDef(id)?.ru || id;
    const omenName = (id) => craftRu.ruOmen(id, OMEN_BY_ID.get(id)?.name || id);
    const withOmen = (id, omenId, extra) => push(id, `${curName(id)} + ${omenName(omenId)}`, { ...extra, options: { ...(extra.options || {}), omen: omenId } });
    if (item.rarity === 'normal') {
      push('transmutation');
      push('transmutation_greater');
      push('transmutation_perfect');
      push('alchemy');
    } else if (item.rarity === 'magic') {
      push('augmentation');
      push('augmentation_greater');
      push('augmentation_perfect');
      push('regal');
      push('regal_greater');
      push('regal_perfect');
      withOmen('regal', 'sinistral_coronation', { forceType: 'p' });
      withOmen('regal', 'dextral_coronation', { forceType: 's' });
      for (const essence of this.essences) {
        if (essence.tier === 'perfect') continue;
        if (!this._resolveEssence(essence, item).ok) continue;
        push(`essence:${essence.id}`, craftRu.ruEssence(essence.name));
      }
      push('annulment');
      push('divine');
      push('vaal');
    } else if (item.rarity === 'rare') {
      push('exalted');
      push('exalted_greater');
      push('exalted_perfect');
      withOmen('exalted', 'sinistral_exaltation', { forceType: 'p' });
      withOmen('exalted', 'dextral_exaltation', { forceType: 's' });
      push('chaos');
      push('chaos_greater');
      push('chaos_perfect');
      withOmen('chaos', 'whittling', {});
      withOmen('chaos', 'sinistral_erasure', {});
      withOmen('chaos', 'dextral_erasure', {});
      for (const essence of this.essences) {
        if (essence.tier !== 'perfect') continue;
        if (!this._resolveEssence(essence, item).ok) continue;
        push(`essence:${essence.id}`, craftRu.ruEssence(essence.name));
      }
      push('annulment');
      push('divine');
      push('vaal');
      push('fracturing');
    }
    return rows;
  }

  // ─────────────────────────── Текст предмета ───────────────────────────

  renderedLines(inst) {
    const mod = this.mods[inst.id];
    if (!mod) return [];
    return renderTemplateLines(mod.l, inst.rolls);
  }

  displayName(item) {
    const base = this.getBase(item.baseId);
    const baseName = base?.name || item.baseName;
    if (item.rarity === 'magic' || item.rarity === 'rare') {
      const prefixes = (item.mods || []).filter((m) => m.type === 'p' && m.affix);
      const suffixes = (item.mods || []).filter((m) => m.type === 's' && m.affix);
      if (item.rarity === 'magic') {
        return `${prefixes[0]?.affix ? prefixes[0].affix + ' ' : ''}${baseName}${suffixes[0]?.affix ? ' ' + suffixes[0].affix : ''}`;
      }
      return `${prefixes[0]?.affix || 'Crafted'} ${baseName}`;
    }
    return baseName;
  }

  formatItemText(item) {
    const base = this.getBase(item.baseId);
    const rarityLabel = item.rarity === 'rare' ? 'Rare' : item.rarity === 'magic' ? 'Magic' : 'Normal';
    const lines = [];
    lines.push(`Item Class: ${base?.type || item.baseType}`);
    lines.push(`Rarity: ${rarityLabel}`);
    lines.push(this.displayName(item));
    if (item.rarity !== 'normal') lines.push(base?.name || item.baseName);
    lines.push(`Item Level: ${item.itemLevel}`);
    if (item.quality > 0) lines.push(`Quality: +${item.quality}%`);
    lines.push('--------');
    if (item.implicit) {
      for (const line of renderTemplateLines(item.implicit.lines, item.implicit.rolls)) lines.push(line);
      lines.push('--------');
    }
    for (const mod of item.mods || []) {
      for (const line of this.renderedLines(mod)) lines.push(mod.fractured ? `${line} (fractured)` : line);
    }
    if ((item.corruptMods || []).length) {
      lines.push('--------');
      for (const mod of item.corruptMods) for (const line of this.renderedLines(mod)) lines.push(line);
    }
    lines.push('--------');
    if (item.corrupted) lines.push('Corrupted');
    return lines.join('\n');
  }

  /** Строки модов для конфигуратора билда: { implicits, explicits } (английский текст). */
  itemModLines(item) {
    const implicits = item.implicit ? renderTemplateLines(item.implicit.lines, item.implicit.rolls) : [];
    const explicits = [];
    for (const mod of item.mods || []) {
      const rendered = this.renderedLines(mod);
      if ((mod.type === 'p' || mod.type === 's') && rendered.length) explicits.push(...rendered);
    }
    return { implicits, explicits };
  }

  // ─────────────────────────── Монте-Карло симуляция ───────────────────────────

  /**
   * План крафта: массив шагов { currency, omen?, options? }.
   * Пресеты:
   *  - classic: Transmutation → Augmentation → Regal → Exalted ×3
   *  - alchemy: Orb of Alchemy → Exalted ×2
   *  - essence: Transmutation → Essence → Exalted ×4
   */
  static planSteps(plan = {}) {
    const kind = plan.kind || 'classic';
    if (Array.isArray(plan.steps) && plan.steps.length) {
      return plan.steps.map((step) => ({ currency: step.currency, omen: step.omen || null }));
    }
    if (kind === 'alchemy') {
      const steps = [{ currency: 'alchemy', omen: plan.omen || null }];
      const fill = plan.fillCurrency || 'exalted';
      for (let i = 0; i < 2; i++) steps.push({ currency: fill });
      return steps;
    }
    if (kind === 'essence') {
      const steps = [{ currency: 'transmutation', omen: null }, { currency: `essence:${plan.essenceId}`, omen: plan.omen || null }];
      const fill = plan.fillCurrency || 'exalted';
      for (let i = 0; i < 4; i++) steps.push({ currency: fill });
      return steps;
    }
    const steps = [{ currency: 'transmutation' }, { currency: 'augmentation' }, { currency: 'regal' }];
    for (let i = 0; i < 3; i++) steps.push({ currency: plan.fillCurrency || 'exalted' });
    return steps;
  }

  /**
   * Монте-Карло: каждая попытка — новый предмет с нуля и последовательное применение шагов плана.
   * Успех — все целевые моды присутствуют в конце попытки. Если цель достигнута раньше, оставшиеся шаги не выполняются.
   */
  simulate({ baseId, itemLevel = 80, targets = [], plan = {}, trials = 2000, seed = 1 } = {}) {
    const started = Date.now();
    const targetList = CraftEngine.normalizeTargets(targets);
    const steps = CraftEngine.planSteps(plan);
    const count = Math.max(1, Math.min(20000, Math.trunc(Number(trials) || 2000)));
    const rng = mulberry32(seed);
    const totalCounts = {};
    const successCostCounts = {};
    let successes = 0;
    let attempts = 0;
    const stepsUsedOnSuccess = [];
    const histBuckets = [1, 2, 3, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
    const histogram = {};
    let firstSuccessSample = null;
    const base = this.getBase(baseId);
    if (!base) return { ok: false, error: 'База не найдена.' };
    if (!steps.length) return { ok: false, error: 'План крафта пуст.' };
    const stepErrors = [];
    for (let trial = 0; trial < count; trial++) {
      let item = this.createItem({ baseId, itemLevel, rng });
      const runCounts = {};
      let usedSteps = 0;
      let aborted = false;
      let reached = targetList.length > 0 && this.itemMatchesTargets(item, targetList);
      for (const step of steps) {
        if (reached) break;
        const res = this.applyCurrency(item, step.currency, { omen: step.omen || undefined, rng });
        usedSteps++;
        if (!res.ok) {
          const stopCodes = new Set(['ITEM_FULL', 'NO_MODS', 'WRONG_RARITY', 'NO_PREFIX', 'NO_SUFFIX', 'NOT_ENOUGH_MODS', 'NO_PREFIX_SLOT', 'NO_SUFFIX_SLOT', 'NO_MOD_FOR_OMEN']);
          if (!stopCodes.has(res.code)) {
            aborted = true;
            if (stepErrors.length < 3) stepErrors.push(res.error || res.code);
          }
          break;
        }
        item = res.item;
        runCounts[step.currency] = (runCounts[step.currency] || 0) + 1;
        if (step.omen) runCounts[`omen:${step.omen}`] = (runCounts[`omen:${step.omen}`] || 0) + 1;
        if (targetList.length > 0 && this.itemMatchesTargets(item, targetList)) reached = true;
      }
      attempts++;
      for (const [key, value] of Object.entries(runCounts)) totalCounts[key] = (totalCounts[key] || 0) + value;
      const success = !aborted && (targetList.length > 0 ? reached : true);
      if (success) {
        successes++;
        for (const [key, value] of Object.entries(runCounts)) successCostCounts[key] = (successCostCounts[key] || 0) + value;
        stepsUsedOnSuccess.push(usedSteps);
        if (!firstSuccessSample) firstSuccessSample = { item, steps: usedSteps };
      }
      void histBuckets;
    }
    const perSuccess = {};
    const perAttempt = {};
    for (const [key, value] of Object.entries(totalCounts)) {
      perAttempt[key] = value / attempts;
      if (successes > 0) perSuccess[key] = value / successes;
    }
    const successRate = successes / attempts;
    void histogram;
    return {
      ok: true,
      trials: attempts,
      steps: steps.length,
      targets: targetList,
      successes,
      successRate,
      expectedAttempts: successRate > 0 ? 1 / successRate : null,
      totalCounts,
      perAttempt,
      perSuccess,
      stepErrors,
      sample: firstSuccessSample,
      elapsedMs: Date.now() - started,
    };
  }
}

module.exports = {
  CraftEngine,
  CURRENCY_DEFS,
  OMENS,
  MAGIC_MAX,
  RARE_MAX,
  mulberry32,
  renderTemplateLines,
  rollLines,
  parseRangesCount: countRanges,
  formatValue,
};
