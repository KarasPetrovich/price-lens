'use strict';

/**
 * «Конфигуратор билда» — локальный калькулятор характеристик и план прокачки.
 *
 * Это прозрачная упрощённая модель, а не полный движок Path of Building:
 *  - защиты считаются по формулам PoB 2: жизнь = 12 × (уровень + 16) + 2 × Сила + плоские моды,
 *    затем % увеличения; мана = 4 × (уровень + 30) + 2 × Интеллект; точность = 6 × (уровень − 6) + 6 × Ловкость;
 *  - броня/уклонение/энергощит складываются из баз предметов (с качеством и локальными % модами),
 *    затем к сумме применяются глобальные % увеличения;
 *  - сопротивления = штраф сложности + сумму плоских модов;
 *  - DPS: для заклинаний — базовый урон камня на уровне + добавленный урон, умноженный на (1 + суммарный increased)
 *    и на произведение MORE-множителей; для атак — урон оружия × множитель навыка (baseMultiplier) + добавленный урон.
 *    Учитываются криты, скорость и шанс попадания (формула PoB против эталонного уклонения монстра уровня героя);
 *  - DoT, ailments, условные модификаторы ("против замороженных", "пока действует…") не моделируются
 *    и попадают в список «не учтено».
 *
 * Данные об умениях, дереве и базах — из Path of Building Community (PoE2), см. scripts/build-game-data.js.
 */

// Дерево с русской локализацией, реальными игровыми координатами и иконками
// (собирается scripts/build-passive-ru.js из выгрузки poe2db.tw/ru поверх PoB2).
const treeData = require('./data/game-tree-ru.json');
const skillsData = require('./data/game-skills.json');
const skillsRuData = require('./data/game-skills-ru.json');
const constantsData = require('./data/game-constants.json');
const basesData = require('./data/craft-bases.json');

const SLOT_LABELS = {
  weapon: 'Оружие',
  offhand: 'Левая рука',
  helmet: 'Шлем',
  body: 'Нагрудник',
  gloves: 'Перчатки',
  boots: 'Обувь',
  amulet: 'Амулет',
  ring1: 'Кольцо 1',
  ring2: 'Кольцо 2',
  belt: 'Пояс',
};
const GEAR_SLOTS = Object.keys(SLOT_LABELS);

const NODE_NOTABLE = 1;
const NODE_KEYSTONE = 2;
const NODE_ATTRIBUTE = 4;
const NODE_JEWEL = 8;
const NODE_ASC_START = 16;
const NODE_CLASS_START = 32;
const NODE_IMAGE = 64;
const NODE_CHOICE = 128;

const DAMAGE_TYPE_KEYS = ['physical', 'fire', 'cold', 'lightning', 'chaos'];
const DAMAGE_TYPE_LABELS = { physical: 'Физический', fire: 'Огонь', cold: 'Холод', lightning: 'Молния', chaos: 'Хаос' };

const RESIST_LABELS = {
  fire: { label: 'Огонь', genitive: 'огня' },
  cold: { label: 'Холод', genitive: 'холода' },
  lightning: { label: 'Молния', genitive: 'молнии' },
  chaos: { label: 'Хаос', genitive: 'хаоса' },
};

// Внутренние теги PoB2 → русские подписи в сообщениях о несовместимости поддержек.
const SUPPORT_TAG_LABELS = {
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
  hazard: 'опасная зона', offering: 'подношение', companion: 'спутник', wall: 'стена', storm: 'буря',
  singlelevelskill: 'умение одного уровня', skillgrantedbysupport: 'умение от поддержки',
};

// Подписи областей действия поддержек в строках «применено».
const SUPPORT_TOKEN_LABELS = {
  generic: 'общий',
  spell: 'чары',
  attack: 'атака',
  melee: 'ближний бой',
  projectile: 'снаряд',
  elemental: 'стихийный',
  fire: 'огонь',
  cold: 'холод',
  lightning: 'молния',
  chaos: 'хаос',
  physical: 'физический',
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function finiteOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

// ─────────────────────────── Парсер строк модов ───────────────────────────

const CONDITIONAL_RE = /\b(against|while|if|when|per|each|on |after|using|wielding|dual|unarmed|totem|minion|companion|taken|reserved|low life|full life|rare|unique|nearby|recently|stationary|moving|sprinting|chilled|frozen|shocked|slowed|ignited|poisoned|blinded|maimed|heavy stunned|pinned|ailment|poison|bleed|ignite|over time|hits|enemies|enemy|that you|you've|you have)\b/;

/**
 * Разобрать фразу урона ("Fire", "Spell", "Elemental Attack", "Damage with Spells") в токены.
 * Возвращает null, если фраза условная или не про урон.
 */
function classifyDamagePhrase(phrase) {
  let p = String(phrase || '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!p) return ['generic'];
  p = p.replace(/^damage with /, '').replace(/^damage /, '');
  if (CONDITIONAL_RE.test(p)) return null;
  const tokens = [];
  // "elemental attack", "fire spell" и т. п.
  const words = p.split(/[\s,]+/).filter(Boolean);
  for (let word of words) {
    word = word.replace(/s$/, (m, offset, str) => (['spells', 'attacks', 'projectiles'].includes(str) ? '' : m));
    if (word === 'physical') tokens.push('physical');
    else if (word === 'fire') tokens.push('fire');
    else if (word === 'cold') tokens.push('cold');
    else if (word === 'lightning') tokens.push('lightning');
    else if (word === 'chaos') tokens.push('chaos');
    else if (word === 'elemental') tokens.push('elemental');
    else if (word === 'spell') tokens.push('spell');
    else if (word === 'attack') tokens.push('attack');
    else if (word === 'projectile') tokens.push('projectile');
    else if (word === 'melee') tokens.push('melee');
    else if (word === 'area') tokens.push('area');
    else if (word === 'weapon') tokens.push('weapon');
    else if (word === 'and' || word === 'or' || word === 'with') continue;
    else return null;
  }
  if (!tokens.length) return null;
  return [...new Set(tokens)];
}

const FIELD_PHRASES = [
  [/^maximum life$/, 'life'],
  [/^life$/, 'life'],
  [/^maximum mana$/, 'mana'],
  [/^mana$/, 'mana'],
  [/^maximum energy shield$/, 'es'],
  [/^energy shield$/, 'es'],
  [/^maximum spirit$/, 'spirit'],
  [/^spirit$/, 'spirit'],
  [/^armour$/, 'armour'],
  [/^evasion rating$/, 'evasion'],
  [/^accuracy rating$/, 'accuracy'],
  [/^mana regeneration rate$/, 'manaRegen'],
  [/^life regeneration rate$/, 'lifeRegen'],
  [/^movement speed$/, 'moveSpeed'],
  [/^attack speed$/, 'attackSpeed'],
  [/^cast speed$/, 'castSpeed'],
  [/^critical hit chance for spells$/, 'critSpell'],
  [/^critical hit chance$/, 'crit'],
  [/^critical damage bonus$/, 'critBonus'],
  [/^strength$/, 'str'],
  [/^dexterity$/, 'dex'],
  [/^intelligence$/, 'int'],
];

const DEFENCE_MULTI_PHRASES = [
  [/^armour, evasion and energy shield$/, ['armour', 'evasion', 'es']],
  [/^armour and evasion$/, ['armour', 'evasion']],
  [/^armour and energy shield$/, ['armour', 'es']],
  [/^evasion and energy shield$/, ['evasion', 'es']],
];

function parseStatLine(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const t = raw.replace(/\s+/g, ' ');
  let m;

  // Атрибуты
  if ((m = /^\+(\d+(?:\.\d+)?) to all Attributes$/i.exec(t))) return [{ k: 'attr', attr: 'all', v: Number(m[1]) }];
  if ((m = /^\+(\d+(?:\.\d+)?) to (Strength|Dexterity|Intelligence)$/i.exec(t))) return [{ k: 'attr', attr: m[2].toLowerCase().slice(0, 3), v: Number(m[1]) }];
  if ((m = /^\+(\d+(?:\.\d+)?) to (Strength|Dexterity|Intelligence) and (Strength|Dexterity|Intelligence)$/i.exec(t))) {
    return [{ k: 'attr', attr: m[2].toLowerCase().slice(0, 3), v: Number(m[1]) }, { k: 'attr', attr: m[3].toLowerCase().slice(0, 3), v: Number(m[1]) }];
  }
  if ((m = /^\+(\d+(?:\.\d+)?) to (Strength|Dexterity|Intelligence), (Strength|Dexterity|Intelligence) or (Strength|Dexterity|Intelligence)$/i.exec(t))) {
    // "к Силе, Ловкости или Интеллекту" — выбор игрока; учитываем как средний бонус к каждому варианту нельзя, помечаем как неучитываемое.
    return null;
  }

  // Сопротивления
  if ((m = /^([+-]?\d+(?:\.\d+)?)% to all Elemental Resistances$/i.exec(t))) return [{ k: 'res', type: 'elem', v: Number(m[1]) }];
  if ((m = /^([+-]?\d+(?:\.\d+)?)% to all Resistances$/i.exec(t))) return [{ k: 'res', type: 'all', v: Number(m[1]) }];
  if ((m = /^([+-]?\d+(?:\.\d+)?)% to (Fire|Cold|Lightning|Chaos) Resistance$/i.exec(t))) return [{ k: 'res', type: m[2].toLowerCase(), v: Number(m[1]) }];
  if ((m = /^([+-]?\d+(?:\.\d+)?)% to (Fire|Cold|Lightning) and (Fire|Cold|Lightning) Resistances$/i.exec(t))) {
    return [{ k: 'res', type: m[2].toLowerCase(), v: Number(m[1]) }, { k: 'res', type: m[3].toLowerCase(), v: Number(m[1]) }];
  }

  // Плоские моды
  if ((m = /^\+(\d+(?:\.\d+)?) to maximum (Life|Mana|Energy Shield|Spirit)$/i.exec(t))) {
    const field = { life: 'life', mana: 'mana', 'energy shield': 'es', spirit: 'spirit' }[m[2].toLowerCase()];
    return [{ k: 'flat', field, v: Number(m[1]) }];
  }
  if ((m = /^\+(\d+(?:\.\d+)?) to Accuracy Rating$/i.exec(t))) return [{ k: 'flat', field: 'accuracy', v: Number(m[1]) }];
  if ((m = /^\+(\d+(?:\.\d+)?) to Armour$/i.exec(t))) return [{ k: 'flat', field: 'armour', v: Number(m[1]) }];
  if ((m = /^\+(\d+(?:\.\d+)?) to Evasion Rating$/i.exec(t))) return [{ k: 'flat', field: 'evasion', v: Number(m[1]) }];
  if ((m = /^Regenerate (\d+(?:\.\d+)?) Life per second$/i.exec(t))) return [{ k: 'flat', field: 'lifeRegen', v: Number(m[1]) }];
  if ((m = /^Regenerate (\d+(?:\.\d+)?)% of Life per second$/i.exec(t))) return [{ k: 'lifeRegenPct', v: Number(m[1]) }];
  if ((m = /^(\d+(?:\.\d+)?) Life Regeneration per second$/i.exec(t))) return [{ k: 'flat', field: 'lifeRegen', v: Number(m[1]) }];

  // Добавленный урон
  if ((m = /^Adds (\d+(?:\.\d+)?) to (\d+(?:\.\d+)?) (Physical|Fire|Cold|Lightning|Chaos) Damage( to Attacks| to Spells)?$/i.exec(t))) {
    const type = m[3].toLowerCase();
    const scope = m[4] ? (m[4].trim().toLowerCase() === 'to spells' ? 'spell' : 'attack') : 'weaponOrAttack';
    return [{ k: 'added', type, min: Number(m[1]), max: Number(m[2]), scope }];
  }

  // MORE / LESS урон
  if ((m = /^(\d+(?:\.\d+)?)% (more|less) (.+)$/i.exec(t))) {
    const phrase = m[3].replace(/ damage$/i, '').replace(/^damage$/i, '');
    const tokens = classifyDamagePhrase(phrase);
    if (tokens) {
      const value = Number(m[1]) * (m[2].toLowerCase() === 'less' ? -1 : 1);
      return [{ k: 'damageMore', tokens, v: value }];
    }
    return null;
  }

  // INCREASED / REDUCED
  if ((m = /^(\d+(?:\.\d+)?)% (increased|reduced) (.+)$/i.exec(t))) {
    const value = Number(m[1]) * (m[2].toLowerCase() === 'reduced' ? -1 : 1);
    const phrase = m[3].trim().toLowerCase().replace(/\s+/g, ' ');
    const maxWord = /^maximum /.test(phrase);
    const cleaned = phrase.replace(/^maximum /, '');
    for (const [re, fields] of DEFENCE_MULTI_PHRASES) {
      if (re.test(cleaned)) return fields.map((field) => ({ k: 'inc', field, v: value, isMax: maxWord, multi: true }));
    }
    for (const [re, field] of FIELD_PHRASES) {
      if (re.test(cleaned)) return [{ k: 'inc', field, v: value, isMax: maxWord }];
    }
    // Урон: "Fire Damage", "Spell Damage", "Elemental Attack Damage" и т. п.
    if (/damage$/.test(cleaned) || /damage with /.test(cleaned)) {
      let phrase2 = cleaned.replace(/ damage$/, '').replace(/^damage with /, '').replace(/^damage /, '');
      if (phrase2 === '' || phrase2 === 'all') return [{ k: 'damageInc', tokens: ['generic'], v: value }];
      // "increased Attack Damage" / "increased Spell Damage" / "increased Damage with Attacks"
      const tokens = classifyDamagePhrase(phrase2);
      if (tokens) return [{ k: 'damageInc', tokens, v: value }];
    }
    return null;
  }

  // "X% more Attack Speed" / "X% increased Attack Speed" уже разобраны выше (field speed).
  return null;
}

// ─────────────────────────── Сумка модификаторов ───────────────────────────

function createBag() {
  return {
    attrFlat: { str: 0, dex: 0, int: 0 },
    attrInc: { str: 0, dex: 0, int: 0 },
    flat: { life: 0, mana: 0, es: 0, armour: 0, evasion: 0, accuracy: 0, spirit: 0, lifeRegen: 0 },
    inc: { life: 0, mana: 0, es: 0, armour: 0, evasion: 0, spirit: 0, accuracy: 0, manaRegen: 0, lifeRegen: 0, moveSpeed: 0 },
    res: { fire: 0, cold: 0, lightning: 0, chaos: 0 },
    damageInc: {},
    damageMore: [],
    speedInc: { attack: 0, cast: 0 },
    speedMore: { attack: [], cast: [] },
    critInc: 0,
    critSpellInc: 0,
    critBonus: 0,
    critMore: [],
    critSpellMore: [],
    added: { attack: {}, spell: {} },
    lifeRegenPct: 0,
    attackCount: 0,
    castCount: 0,
  };
}

function cloneBag(bag) {
  return JSON.parse(JSON.stringify(bag));
}

/** Применить операции строки к сумке с учётом контекста (дерево / предмет / поддержка). */
function applyOps(bag, ops, ctx = {}) {
  const gear = ctx.gear || null; // аккумулятор предмета при разборе экипировки
  for (const op of ops) {
    switch (op.k) {
      case 'attr':
        if (op.attr === 'all') {
          bag.attrFlat.str += op.v;
          bag.attrFlat.dex += op.v;
          bag.attrFlat.int += op.v;
        } else bag.attrFlat[op.attr] += op.v;
        break;
      case 'res':
        if (op.type === 'all') {
          bag.res.fire += op.v;
          bag.res.cold += op.v;
          bag.res.lightning += op.v;
          bag.res.chaos += op.v;
        } else if (op.type === 'elem') {
          bag.res.fire += op.v;
          bag.res.cold += op.v;
          bag.res.lightning += op.v;
        } else bag.res[op.type] += op.v;
        break;
      case 'flat':
        if (gear && ctx.localDefence && (op.field === 'armour' || op.field === 'evasion')) {
          if (op.field === 'armour') gear.localArmourFlat += op.v;
          else gear.localEvasionFlat += op.v;
          break;
        }
        if (op.field === 'lifeRegen') bag.flat.lifeRegen += op.v;
        else bag.flat[op.field] += op.v;
        break;
      case 'lifeRegenPct':
        bag.lifeRegenPct += op.v;
        break;
      case 'inc': {
        if (op.field === 'attackSpeed') {
          if (gear && ctx.weapon) gear.localApsInc += op.v;
          else bag.speedInc.attack += op.v;
          break;
        }
        if (op.field === 'castSpeed') {
          bag.speedInc.cast += op.v;
          break;
        }
        if (op.field === 'crit') {
          bag.critInc += op.v;
          break;
        }
        if (op.field === 'critSpell') {
          bag.critSpellInc += op.v;
          break;
        }
        if (op.field === 'critBonus') {
          bag.critBonus += op.v;
          break;
        }
        if (op.field === 'str' || op.field === 'dex' || op.field === 'int') {
          bag.attrInc[op.field] += op.v;
          break;
        }
        if (gear && ctx.localDefence && (op.field === 'armour' || op.field === 'evasion' || (op.field === 'es' && !op.isMax))) {
          if (op.field === 'armour') gear.localArmourInc += op.v;
          else if (op.field === 'evasion') gear.localEvasionInc += op.v;
          else gear.localEsInc += op.v;
          break;
        }
        if (op.field in bag.inc) bag.inc[op.field] += op.v;
        break;
      }
      case 'damageInc': {
        if (gear && ctx.weapon && op.tokens.length === 1 && op.tokens[0] === 'physical') {
          gear.localPhysInc += op.v;
          break;
        }
        for (const token of op.tokens) {
          bag.damageInc[token] = (bag.damageInc[token] || 0) + op.v;
        }
        break;
      }
      case 'damageMore':
        bag.damageMore.push({ tokens: op.tokens, v: op.v, source: ctx.sourceLabel || '' });
        break;
      case 'added': {
        let scope = op.scope;
        if (scope === 'weaponOrAttack') {
          if (gear && ctx.weapon) {
            gear.localAdded[op.type] = gear.localAdded[op.type] || { min: 0, max: 0 };
            gear.localAdded[op.type].min += op.min;
            gear.localAdded[op.type].max += op.max;
            break;
          }
          scope = 'attack';
        }
        const bucket = bag.added[scope];
        bucket[op.type] = bucket[op.type] || { min: 0, max: 0 };
        bucket[op.type].min += op.min;
        bucket[op.type].max += op.max;
        break;
      }
      default:
        break;
    }
  }
}

// ─────────────────────────── Бюджет очков ───────────────────────────

const QUEST_POINTS = [
  [10, 2],
  [18, 4],
  [26, 6],
  [34, 9],
  [45, 12],
  [55, 15],
  [65, 18],
  [75, 21],
  [85, 23],
  [92, 24],
];
const ASCENDANCY_THRESHOLDS = [
  [25, 2],
  [45, 4],
  [65, 6],
  [80, 8],
];

function passiveBudget(level) {
  let bonus = 0;
  for (const [lvl, pts] of QUEST_POINTS) if (level >= lvl) bonus = pts;
  return Math.max(0, level - 1) + bonus;
}

function ascendancyBudget(level) {
  let pts = 0;
  for (const [lvl, value] of ASCENDANCY_THRESHOLDS) if (level >= lvl) pts = value;
  return pts;
}

function defaultResistPenalty(level) {
  if (level >= 65) return -60;
  if (level >= 50) return -40;
  if (level >= 35) return -30;
  if (level >= 20) return -20;
  if (level >= 10) return -10;
  return 0;
}

// ─────────────────────────── Движок ───────────────────────────

class BuildLab {
  constructor(data = {}) {
    this.tree = data.tree || treeData;
    this.skills = data.skills || skillsData;
    this.skillsRu = data.skillsRu || skillsRuData;
    this.constants = (data.constants || constantsData).character || constantsData.character;
    this.bases = data.bases || basesData;
    this.baseById = new Map(this.bases.map((b) => [b.id, b]));
    this.classById = new Map(this.tree.classes.map((c) => [c.id, c]));
    this.activeById = new Map(this.skills.active.map((s) => [s.id, s]));
    this.supportById = new Map(this.skills.supports.map((s) => [s.id, s]));
    this.activeByName = new Map();
    for (const skill of this.skills.active) {
      const key = skill.name.toLowerCase();
      if (!this.activeByName.has(key)) this.activeByName.set(key, skill);
    }
    this.supportByName = new Map();
    for (const sup of this.skills.supports) {
      const key = sup.name.toLowerCase();
      if (!this.supportByName.has(key)) this.supportByName.set(key, sup);
    }
    this._opsCache = new Map();
    this._adjacency = null;
    this._nodeOpsCache = new Map();
    this._supportEffectCache = new Map();
    this._catalogCache = null;
  }

  /** Русская игровая карточка умения (или null, если локализации нет). */
  skillRu(id) {
    return (this.skillsRu && this.skillsRu.gems && this.skillsRu.gems[id]) || null;
  }

  /** Русское название умения/поддержки с откатом на английское. */
  skillRuName(id, fallback) {
    const ru = this.skillRu(id);
    return (ru && ru.name) || fallback || '';
  }

  // ── Справочник для интерфейса ──
  catalog() {
    if (this._catalogCache) return this._catalogCache;
    const catalog = {
      classes: this.tree.classes.map((c) => ({
        id: c.id,
        nameRu: c.nameRu || c.id,
        str: c.str,
        dex: c.dex,
        int: c.int,
        startNode: c.startNode,
        ascendancies: c.ascendancies.map((a) => ({ ...a, nameRu: a.nameRu || a.id })),
      })),
      slots: GEAR_SLOTS.map((id) => ({ id, label: SLOT_LABELS[id] })),
      skills: this.skills.active
        .map((s) => {
          const ru = this.skillRu(s.id);
          return {
            id: s.id,
            name: s.name,
            nameRu: (ru && ru.name) || s.name,
            kind: s.kind,
            typeRu: (ru && ru.type) || '',
            hasDamage: Boolean(s.hasDamage),
            tags: s.tags,
            tagsRu: (ru && ru.tags) || [],
            tagString: s.tagString,
            req: s.req,
            weaponRequirements: s.weaponRequirements || '',
            tier: s.tier,
            maxLevel: s.maxLevel,
            naturalMaxLevel: s.naturalMaxLevel || 20,
            levelReqs: s.levels.map((row) => (typeof row.r === 'number' ? row.r : null)),
            ru,
          };
        })
        .sort((a, b) => a.nameRu.localeCompare(b.nameRu, 'ru')),
      allSkillCount: this.skills.active.length,
      supports: this.skills.supports.map((s) => {
        const ru = this.skillRu(s.id);
        return {
          id: s.id,
          name: s.name,
          nameRu: (ru && ru.name) || s.name,
          typeRu: (ru && ru.type) || 'Поддержка',
          family: s.family,
          tier: s.tier,
          tags: s.tags,
          reqTypes: s.reqTypes,
          excludeTypes: s.excludeTypes,
          description: s.description,
          descriptionRu: (ru && ru.desc) || '',
          ru,
        };
      }),
      nodeCount: Object.keys(this.tree.nodes).length,
      constants: {
        maxResist: this.constants.maxResist ?? 75,
        source: (dataSource() || {}),
        skillsRu: (this.skillsRu && this.skillsRu._meta) || null,
        passiveRu: (this.tree && this.tree.ru) || null,
      },
    };
    this._catalogCache = catalog;
    return catalog;
  }

  defaultState() {
    const cls = this.tree.classes.find((c) => c.id === 'Ranger') || this.tree.classes[0];
    const skill = this.skills.active.find((s) => s.name === 'Ice Nova' && s.hasDamage) || this.skills.active.find((s) => s.hasDamage);
    return {
      version: 1,
      name: 'Новый билд',
      className: cls.id,
      ascendancy: cls.ascendancies[0]?.id || '',
      level: 70,
      allocatedNodes: [],
      attributeChoices: {},
      multiChoices: {},
      primarySkillId: skill?.id || '',
      gemLevel: 20,
      gemQuality: 0,
      supports: [],
      gear: [],
      options: { resistPenalty: 'auto' },
      baseline: null,
    };
  }

  normalizeState(input) {
    const base = this.defaultState();
    const state = { ...base, ...(input && typeof input === 'object' ? input : {}) };
    if (!this.classById.has(state.className)) state.className = base.className;
    const cls = this.classById.get(state.className);
    if (!cls.ascendancies.some((a) => a.id === state.ascendancy)) state.ascendancy = cls.ascendancies[0]?.id || '';
    state.level = clamp(Math.trunc(Number(state.level) || 1), 1, 100);
    state.allocatedNodes = [...new Set((Array.isArray(state.allocatedNodes) ? state.allocatedNodes : []).map(Number).filter((id) => this.tree.nodes[id]))];
    state.attributeChoices = state.attributeChoices && typeof state.attributeChoices === 'object' ? { ...state.attributeChoices } : {};
    state.multiChoices = state.multiChoices && typeof state.multiChoices === 'object' ? { ...state.multiChoices } : {};
    if (!this.activeById.has(state.primarySkillId)) state.primarySkillId = base.primarySkillId;
    const skill = this.activeById.get(state.primarySkillId);
    state.gemLevel = clamp(Math.trunc(Number(state.gemLevel) || 1), 1, Math.min(40, skill?.maxLevel || 20));
    state.gemQuality = clamp(Math.trunc(Number(state.gemQuality) || 0), 0, 23);
    const supports = Array.isArray(state.supports) ? state.supports.filter((id) => this.supportById.has(id)) : [];
    state.supports = [...new Set(supports)].slice(0, 5);
    state.gear = Array.isArray(state.gear) ? state.gear.filter((g) => g && typeof g === 'object').slice(0, 16).map((g) => this._normalizeGearItem(g)) : [];
    state.options = { ...base.options, ...(state.options && typeof state.options === 'object' ? state.options : {}) };
    state.baseline = state.baseline && typeof state.baseline === 'object' ? state.baseline : null;
    if (typeof state.name !== 'string' || !state.name.trim()) state.name = 'Новый билд';
    state.name = state.name.slice(0, 80);
    return state;
  }

  _normalizeGearItem(g) {
    const base = g.baseId ? this.baseById.get(g.baseId) : null;
    const lines = g.lines && typeof g.lines === 'object' ? g.lines : {};
    const explicits = Array.isArray(lines.explicits) ? lines.explicits.filter((l) => typeof l === 'string').slice(0, 20) : Array.isArray(g.mods) ? g.mods.filter((l) => typeof l === 'string').slice(0, 20) : [];
    const implicits = Array.isArray(lines.implicits) ? lines.implicits.filter((l) => typeof l === 'string').slice(0, 6) : [];
    const slot = GEAR_SLOTS.includes(g.slot) ? g.slot : base ? this.defaultSlotForBase(base) : 'amulet';
    return {
      id: String(g.id || `${slot}:${base?.id || g.baseName || g.name || 'item'}`),
      slot,
      baseId: base ? base.id : '',
      baseName: base?.name || String(g.baseName || g.baseType || g.name || 'Предмет'),
      baseType: base?.type || String(g.baseType || ''),
      itemLevel: clamp(Math.trunc(Number(g.itemLevel) || 1), 1, 100),
      quality: clamp(Math.trunc(Number(g.quality) || 0), 0, 20),
      rarity: ['normal', 'magic', 'rare'].includes(g.rarity) ? g.rarity : 'rare',
      name: String(g.name || base?.name || g.baseName || 'Предмет').slice(0, 120),
      lines: { implicits, explicits },
    };
  }

  defaultSlotForBase(base) {
    const type = base.type;
    if (['Helmet', 'Body Armour', 'Gloves', 'Boots', 'Belt', 'Amulet'].includes(type)) {
      return { Helmet: 'helmet', 'Body Armour': 'body', Gloves: 'gloves', Boots: 'boots', Belt: 'belt', Amulet: 'amulet' }[type];
    }
    if (type === 'Ring') return 'ring1';
    if (['Buckler', 'Crest Shield', 'Focus', 'Targe', 'Tower Shield', 'Quiver'].includes(type)) return 'offhand';
    return 'weapon';
  }

  // ── Граф дерева ──

  _graph() {
    if (this._adjacency) return this._adjacency;
    const adj = new Map();
    for (const node of Object.values(this.tree.nodes)) {
      if (!adj.has(node.i)) adj.set(node.i, []);
      for (const conn of node.c || []) {
        if (!this.tree.nodes[conn]) continue;
        if (!adj.has(conn)) adj.set(conn, []);
        adj.get(node.i).push(conn);
        adj.get(conn).push(node.i);
      }
    }
    this._adjacency = adj;
    return adj;
  }

  _nodeAllowed(node, state) {
    if (!node) return false;
    if (node.f & NODE_IMAGE) return false;
    if (node.f & NODE_CHOICE) return false;
    if (node.a && node.a !== state.ascendancy) return false;
    return true;
  }

  _startNodes(state) {
    const cls = this.classById.get(state.className);
    const starts = [];
    if (cls?.startNode && this.tree.nodes[cls.startNode]) starts.push(cls.startNode);
    if (state.ascendancy) {
      const asc = cls?.ascendancies.find((a) => a.id === state.ascendancy);
      if (asc?.startNode && this.tree.nodes[asc.startNode]) starts.push(asc.startNode);
    }
    return starts;
  }

  _isStartNode(node) {
    return Boolean(node && node.f & (NODE_CLASS_START | NODE_ASC_START));
  }

  _isSelectable(node) {
    if (!node) return false;
    if (node.f & (NODE_IMAGE | NODE_CHOICE | NODE_JEWEL)) return false;
    if (node.f & (NODE_CLASS_START | NODE_ASC_START)) return false;
    return true;
  }

  /** Кратчайший путь от текущих стартовых/выделенных узлов до target. */
  _bfsPath(state, targetId) {
    const adj = this._graph();
    const allowed = new Set();
    const sources = new Set();
    for (const id of [...this._startNodes(state), ...state.allocatedNodes]) {
      const node = this.tree.nodes[id];
      if (this._nodeAllowed(node, state)) sources.add(id);
    }
    const queue = [...sources];
    const parent = new Map();
    for (const id of queue) parent.set(id, null);
    let found = false;
    while (queue.length) {
      const current = queue.shift();
      if (current === targetId) {
        found = true;
        break;
      }
      for (const next of adj.get(current) || []) {
        if (parent.has(next)) continue;
        const node = this.tree.nodes[next];
        if (!this._nodeAllowed(node, state)) continue;
        // Как в PoB/игре: сквозь старты классов и восхождений ходить нельзя, а основное
        // дерево и дерево выбранного восхождения — отдельные графы (кроме стартов-источников).
        if (this._isStartNode(node)) continue;
        const current_node = this.tree.nodes[current];
        if (current_node && node.a !== current_node.a) continue;
        parent.set(next, current);
        queue.push(next);
      }
    }
    if (!found) return null;
    const path = [];
    let cur = targetId;
    while (cur != null) {
      path.push(cur);
      cur = parent.get(cur);
    }
    return path.reverse();
  }

  /** Выделить узел с автоматическим путём до него. Возвращает новый state. */
  allocateNode(stateInput, nodeId) {
    const state = this.normalizeState(stateInput);
    const id = Number(nodeId);
    const node = this.tree.nodes[id];
    if (!node || !this._nodeAllowed(node, state)) return state;
    if (state.allocatedNodes.includes(id) && !this._isStartNode(node)) return state;
    const path = this._bfsPath(state, id);
    if (!path) return state;
    const set = new Set(state.allocatedNodes);
    for (const pid of path) {
      const pnode = this.tree.nodes[pid];
      if (pnode && this._isSelectable(pnode)) set.add(pid);
    }
    state.allocatedNodes = [...set];
    return state;
  }

  /** Снять узел и все узлы, оставшиеся без связи со стартом. */
  deallocateNode(stateInput, nodeId) {
    const state = this.normalizeState(stateInput);
    const id = Number(nodeId);
    if (!state.allocatedNodes.includes(id)) return state;
    const remaining = new Set(state.allocatedNodes.filter((n) => n !== id));
    const adj = this._graph();
    const reachable = new Set();
    const queue = [];
    for (const start of this._startNodes(state)) {
      if (this._nodeAllowed(this.tree.nodes[start], state)) {
        reachable.add(start);
        queue.push(start);
      }
    }
    // Стартовые узлы классов/восхождений соединяются с выделенными узлами только через allocated-путь.
    while (queue.length) {
      const current = queue.shift();
      for (const next of adj.get(current) || []) {
        if (reachable.has(next)) continue;
        const nextNode = this.tree.nodes[next];
        if (!this._nodeAllowed(nextNode, state)) continue;
        // Старты классов/восхождений уже добавлены как источники; проходить сквозь них
        // и смешивать основное дерево с деревом восхождения нельзя.
        if (this._isStartNode(nextNode)) continue;
        if (nextNode.a !== this.tree.nodes[current]?.a) continue;
        if (!remaining.has(next)) continue;
        reachable.add(next);
        queue.push(next);
      }
    }
    state.allocatedNodes = [...remaining].filter((n) => reachable.has(n));
    return state;
  }

  setClass(stateInput, className, ascendancy) {
    const state = this.normalizeState(stateInput);
    if (!this.classById.has(className)) return state;
    const cls = this.classById.get(className);
    state.className = className;
    state.ascendancy = cls.ascendancies.some((a) => a.id === ascendancy) ? ascendancy : cls.ascendancies[0]?.id || '';
    // Оставляем только узлы, достижимые от нового старта в новой конфигурации.
    const adj = this._graph();
    const reachable = new Set();
    const queue = [];
    for (const start of this._startNodes(state)) {
      reachable.add(start);
      queue.push(start);
    }
    const allowedAllocated = new Set(state.allocatedNodes);
    const starts = new Set(this._startNodes(state));
    const seen = new Set();
    while (queue.length) {
      const current = queue.shift();
      if (seen.has(current)) continue;
      seen.add(current);
      for (const next of adj.get(current) || []) {
        if (seen.has(next)) continue;
        const node = this.tree.nodes[next];
        if (!this._nodeAllowed(node, state)) continue;
        if (starts.has(next)) {
          reachable.add(next);
          queue.push(next);
          continue;
        }
        if (allowedAllocated.has(next)) {
          reachable.add(next);
          queue.push(next);
        }
      }
    }
    // Для обычных узлов путь может идти только по выделенным узлам; стартовые узлы считаются всегда доступными.
    state.allocatedNodes = state.allocatedNodes.filter((id) => reachable.has(id));
    return this.normalizeState(state);
  }

  setAscendancy(stateInput, ascendancy) {
    const state = this.normalizeState(stateInput);
    return this.setClass(state, state.className, ascendancy);
  }

  _nodeStatTexts(node, state) {
    if (!node) return [];
    if (node.f & NODE_ATTRIBUTE) {
      const choice = state.attributeChoices[node.i] || 'strength';
      const opts = node.o || [];
      const opt = opts.find((o) => o.n.toLowerCase() === choice) || opts[0];
      return opt ? opt.s : node.s || [];
    }
    if (node.f & NODE_CHOICE || (node.o && node.o.length && !(node.f & NODE_ATTRIBUTE))) {
      const index = clamp(Math.trunc(Number(state.multiChoices[node.i]) || 0), 0, Math.max(0, node.o.length - 1));
      return node.o[index]?.s || [];
    }
    return node.s || [];
  }

  /** Русские строки статов узла для интерфейса (английские остаются для расчётов). */
  _nodeRuStatTexts(node, state) {
    if (!node) return [];
    if (node.f & NODE_ATTRIBUTE) {
      const choice = state.attributeChoices[node.i] || 'strength';
      // Выбор хранится по английскому ключу PoB (strength/dexterity/…), а тексты — русские из node.or.
      const idx = Math.max(0, (node.o || []).findIndex((o) => o.n.toLowerCase() === choice));
      const opt = (node.or || [])[idx] || (node.or || [])[0];
      return (opt && opt.s) || node.sr || [];
    }
    if (node.f & NODE_CHOICE || (node.or && node.or.length && !(node.f & NODE_ATTRIBUTE))) {
      const index = clamp(Math.trunc(Number(state.multiChoices[node.i]) || 0), 0, Math.max(0, node.or.length - 1));
      return node.or[index]?.s || node.sr || [];
    }
    return node.sr || [];
  }

  _opsForText(text) {
    if (!this._opsCache.has(text)) this._opsCache.set(text, parseStatLine(text));
    return this._opsCache.get(text);
  }

  _nodeOps(node, state) {
    const key = `${node.i}|${state.attributeChoices[node.i] || ''}|${state.multiChoices[node.i] ?? ''}`;
    if (this._nodeOpsCache.has(key)) return this._nodeOpsCache.get(key);
    const result = { handled: [], unhandled: [] };
    for (const text of this._nodeStatTexts(node, state)) {
      const ops = this._opsForText(text);
      if (ops) result.handled.push({ text, ops });
      else result.unhandled.push(text);
    }
    this._nodeOpsCache.set(key, result);
    return result;
  }

  // ── Сбор модификаторов ──

  _buildContext(state) {
    const bag = createBag();
    const unhandled = new Map();
    const addUnhandled = (text, source) => {
      const key = `${text}`;
      const entry = unhandled.get(key) || { text, count: 0, sources: new Set() };
      entry.count++;
      entry.sources.add(source);
      unhandled.set(key, entry);
    };
    const addText = (text, ctx) => {
      const ops = this._opsForText(text);
      if (!ops) {
        addUnhandled(text, ctx.sourceLabel || ctx.source || '');
        return;
      }
      applyOps(bag, ops, ctx);
    };

    // ── Дерево ──
    const classNode = this.classById.get(state.className);
    const startIds = new Set(this._startNodes(state));
    const itemAccs = [];
    let pointsSpent = 0;
    let ascPointsSpent = 0;
    let nodeCount = 0;
    for (const id of state.allocatedNodes) {
      const node = this.tree.nodes[id];
      if (!node || startIds.has(id)) continue;
      if (!this._nodeAllowed(node, state)) continue;
      if (this._isStartNode(node)) continue;
      nodeCount++;
      if (node.a) ascPointsSpent++;
      else pointsSpent++;
      const info = this._nodeOps(node, state);
      for (const { text, ops } of info.handled) applyOps(bag, ops, { source: 'tree', sourceLabel: 'Дерево пассивов' });
      for (const text of info.unhandled) addUnhandled(text, `Пассив: ${node.nr || node.n || node.i}`);
    }

    // ── Экипировка ──
    for (const gearItem of state.gear) {
      const base = gearItem.baseId ? this.baseById.get(gearItem.baseId) : null;
      const isWeapon = Boolean(base?.weapon);
      const isArmour = Boolean(base?.armour);
      const acc = {
        id: gearItem.id,
        slot: gearItem.slot,
        name: gearItem.name,
        baseName: base?.name || gearItem.baseName,
        baseType: base?.type || gearItem.baseType,
        baseId: gearItem.baseId,
        quality: gearItem.quality,
        localArmourInc: 0,
        localEvasionInc: 0,
        localEsInc: 0,
        localArmourFlat: 0,
        localEvasionFlat: 0,
        localPhysInc: 0,
        localApsInc: 0,
        localAdded: {},
        base,
        weapon: null,
        defence: { armour: 0, evasion: 0, es: 0 },
      };
      const ctxBase = { source: 'gear', sourceLabel: `Предмет: ${gearItem.name}`, gear: acc, localDefence: isArmour, weapon: isWeapon };
      for (const line of gearItem.lines.implicits) addText(line, ctxBase);
      for (const line of gearItem.lines.explicits) addText(line, ctxBase);
      if (base?.armour) {
        const q = 1 + acc.quality / 100;
        acc.defence.armour = Math.floor(((base.armour.Armour || 0) * q + acc.localArmourFlat) * (1 + acc.localArmourInc / 100));
        acc.defence.evasion = Math.floor(((base.armour.Evasion || 0) * q + acc.localEvasionFlat) * (1 + acc.localEvasionInc / 100));
        acc.defence.es = Math.floor((base.armour.EnergyShield || 0) * q * (1 + acc.localEsInc / 100));
      }
      if (base?.weapon) {
        const w = base.weapon;
        const q = 1 + acc.quality / 100;
        const types = {};
        const addType = (type, min, max) => {
          types[type] = types[type] || { min: 0, max: 0 };
          types[type].min += min;
          types[type].max += max;
        };
        addType('physical', (w.PhysicalMin || 0) * q * (1 + acc.localPhysInc / 100), (w.PhysicalMax || 0) * q * (1 + acc.localPhysInc / 100));
        for (const [key, type] of [['Fire', 'fire'], ['Cold', 'cold'], ['Lightning', 'lightning'], ['Chaos', 'chaos']]) {
          if (w[`${key}Min`] || w[`${key}Max`]) addType(type, (w[`${key}Min`] || 0) * q, (w[`${key}Max`] || 0) * q);
        }
        for (const [type, add] of Object.entries(acc.localAdded)) addType(type, add.min, add.max);
        acc.weapon = {
          types,
          crit: Number(w.CritChanceBase) || 5,
          aps: (Number(w.AttackRateBase) || 1.2) * (1 + acc.localApsInc / 100),
        };
      }
      itemAccs.push(acc);
    }

    // ── Умения и поддержки ──
    const skill = this.activeById.get(state.primarySkillId) || null;
    const supportResults = [];
    if (skill) {
      for (const supId of state.supports) {
        const sup = this.supportById.get(supId);
        if (!sup) continue;
        const compat = this._supportCompatibility(sup, skill);
        const effect = compat.compatible ? this._deriveSupportEffect(sup, skill) : null;
        const supName = this.skillRuName(sup.id, sup.name);
        supportResults.push({ support: sup, compatible: compat.compatible, reason: compat.reason, effect });
        if (effect) {
          if (effect.moreByType.length) {
            for (const entry of effect.moreByType) bag.damageMore.push({ tokens: entry.tokens, v: entry.v, source: supName });
          }
          if (effect.attackSpeedMore) bag.speedMore.attack.push({ v: effect.attackSpeedMore, source: supName });
          if (effect.castSpeedMore) bag.speedMore.cast.push({ v: effect.castSpeedMore, source: supName });
          if (effect.critMore) {
            if (effect.critScope === 'spell') bag.critSpellMore.push({ v: effect.critMore, source: supName });
            else bag.critMore.push({ v: effect.critMore, source: supName });
          }
          if (effect.critBonus) bag.critBonus += effect.critBonus;
          if (effect.addedAttack) {
            for (const [type, v] of Object.entries(effect.addedAttack)) {
              bag.added.attack[type] = bag.added.attack[type] || { min: 0, max: 0 };
              bag.added.attack[type].min += v.min;
              bag.added.attack[type].max += v.max;
            }
          }
          if (effect.addedSpell) {
            for (const [type, v] of Object.entries(effect.addedSpell)) {
              bag.added.spell[type] = bag.added.spell[type] || { min: 0, max: 0 };
              bag.added.spell[type].min += v.min;
              bag.added.spell[type].max += v.max;
            }
          }
          if (effect.gainAsExtra) {
            for (const [type, pct] of Object.entries(effect.gainAsExtra)) {
              bag.damageMore.push({ tokens: [type], v: pct, source: `${supName} (доп. урон)` });
            }
          }
          if (effect.flatStatLines) {
            for (const line of effect.flatStatLines) addText(line, { source: 'support', sourceLabel: `Поддержка: ${supName}` });
          }
        }
      }
    }

    // ── Доход от % атрибутов ──
    const cls = classNode || this.tree.classes[0];
    const finalAttr = {};
    for (const [attr, baseKey] of [['str', 'str'], ['dex', 'dex'], ['int', 'int']]) {
      const baseValue = Number(cls[baseKey]) || 0;
      finalAttr[attr] = Math.floor((baseValue + bag.attrFlat[attr]) * (1 + bag.attrInc[attr] / 100));
    }
    const attrBonusLife = finalAttr.str * (this.constants.strLifePerPoint ?? 2);
    const attrBonusMana = finalAttr.int * (this.constants.intManaPerPoint ?? 2);
    const itemArmour = itemAccs.reduce((s, a) => s + a.defence.armour, 0);
    const itemEvasion = itemAccs.reduce((s, a) => s + a.defence.evasion, 0);
    const itemEs = itemAccs.reduce((s, a) => s + a.defence.es, 0);

    const c = this.constants;
    const lifeBase = (c.lifePerLevel ?? 12) * (state.level + (c.lifeLevelOffset ?? 16)) + attrBonusLife + bag.flat.life;
    const life = Math.floor(lifeBase * (1 + bag.inc.life / 100));
    const manaBase = (c.manaPerLevel ?? 4) * (state.level + (c.manaLavelOffset ?? 30)) + attrBonusMana + bag.flat.mana;
    const mana = Math.floor(manaBase * (1 + bag.inc.mana / 100));
    const es = Math.floor((itemEs + bag.flat.es) * (1 + bag.inc.es / 100));
    const armour = Math.floor((itemArmour + bag.flat.armour) * (1 + bag.inc.armour / 100));
    const evasion = Math.floor(((c.baseEvasionRating ?? 7) + itemEvasion + bag.flat.evasion) * (1 + bag.inc.evasion / 100));
    const spirit = Math.floor(bag.flat.spirit * (1 + bag.inc.spirit / 100));
    const accuracyBase = (c.accuracyPerLevel ?? 6) * (state.level - 6) + (c.dexAccuracyPerPoint ?? 6) * finalAttr.dex + bag.flat.accuracy;
    const accuracy = Math.floor(accuracyBase * (1 + bag.inc.accuracy / 100));
    const moveSpeed = 1 + bag.inc.moveSpeed / 100;
    const manaRegenPerSecond = mana * ((c.manaRegenPercentPerMinute ?? 240) / 60 / 100) * (1 + bag.inc.manaRegen / 100);
    const lifeRegenPerSecond = bag.flat.lifeRegen * (1 + bag.inc.lifeRegen / 100) + life * (bag.lifeRegenPct / 100);

    const penaltyRaw = state.options?.resistPenalty;
    const penalty = penaltyRaw === 'auto' || penaltyRaw == null ? defaultResistPenalty(state.level) : clamp(Number(penaltyRaw) || 0, -60, 0);
    const maxResist = c.maxResist ?? 75;
    const resistValues = {
      fire: penalty + bag.res.fire,
      cold: penalty + bag.res.cold,
      lightning: penalty + bag.res.lightning,
      chaos: bag.res.chaos,
    };

    return {
      bag,
      unhandled: [...unhandled.values()],
      itemAccs,
      skill,
      supportResults,
      finalAttr,
      accuracy,
      life,
      mana,
      es,
      armour,
      evasion,
      spirit,
      moveSpeed,
      manaRegenPerSecond,
      lifeRegenPerSecond,
      penalty,
      maxResist,
      resistValues,
      pointsSpent,
      ascPointsSpent,
      nodeCount,
      lifeBase,
      manaBase,
      lifeComponents: { base: (c.lifePerLevel ?? 12) * (state.level + (c.lifeLevelOffset ?? 16)), attrBonus: attrBonusLife, flat: bag.flat.life, inc: bag.inc.life },
      esComponents: { itemEs, flat: bag.flat.es, inc: bag.inc.es },
    };
  }

  _supportCompatibility(sup, skill) {
    const tags = new Set(skill.tags || []);
    const label = (tag) => SUPPORT_TAG_LABELS[tag] || '';
    for (const ex of sup.excludeTypes || []) {
      if (tags.has(ex)) {
        const text = label(ex);
        return { compatible: false, reason: text ? `навык имеет исключающий тег «${text}»` : 'навык относится к исключённому типу' };
      }
    }
    if ((sup.reqTypes || []).length) {
      const hit = sup.reqTypes.some((req) => tags.has(req));
      if (!hit) {
        const reqs = [...new Set(sup.reqTypes.map(label).filter(Boolean))];
        return { compatible: false, reason: reqs.length ? `не подходит по тегам (нужен один из: ${reqs.join(', ')})` : 'не подходит по типу умения' };
      }
    }
    return { compatible: true, reason: '' };
  }

  /**
   * Эвристическое извлечение эффекта поддержки из числовых статов (constantStats уровня 1).
   * Безусловные MORE-множители урона/скорости/крита учитываются в расчёте; остальные статы
   * показываются как «прочие эффекты» и не влияют на DPS.
   */
  _deriveSupportEffect(sup, skill) {
    const cacheKey = `${sup.id}|${skill.id}`;
    if (this._supportEffectCache.has(cacheKey)) return this._supportEffectCache.get(cacheKey);
    const skillTags = new Set(skill.tags || []);
    const moreByType = [];
    const applied = [];
    const notes = [];
    const ignored = [];
    let attackSpeedMore = 0;
    let castSpeedMore = 0;
    let critMore = 0;
    let critScope = 'all';
    let critBonus = 0;
    const addedAttack = {};
    const addedSpell = {};
    const gainAsExtra = {};
    const flatStatLines = [];
    // Условные/специальные статы не считаем безусловным MORE-множителем.
    const specialWords = /(?:^|_)(after|vs|per|if|when|while|against|from|with|on|at|to|for|stored|taken|increased_taken|dot|ailment|poison|bleed|ignite|minion|minions|totem|enemy|enemies|buff|debuff|duration|radius|chain|pierce|fork|stack|stack|reserved|reservation|cost|cooldown|leech|regen|recovery|curse|aura|ground|corpse|combo|charge|chance_to|kill|spread|explode|burst|shade|trigger|skill_effect|area_of_effect|projectile_speed|movement|stun|stun_|freeze|chill|shock|electrocute|blind|maim|pin|warcry|flask|charm|rarity|quantity|maximum|minimum|threshold|when)(?:_|$)/;
    for (const [stat, rawValue] of Object.entries(sup.stats || {})) {
      const value = Number(rawValue);
      if (!Number.isFinite(value)) continue;
      let m;
      let handled = false;
      // Скорость атаки / сотворения
      if ((m = /^support_.*attack_speed_\+%_final$/.exec(stat)) || /^support_.*_attack_speed_\+%_final$/.exec(stat)) {
        if (!specialWords.test(stat)) {
          attackSpeedMore += value;
          applied.push(`${value >= 0 ? '+' : ''}${value}% к скорости атаки (больше)`);
          handled = true;
        }
      } else if (/^support_.*cast_speed_\+%_final$/.exec(stat)) {
        if (!specialWords.test(stat)) {
          castSpeedMore += value;
          applied.push(`${value >= 0 ? '+' : ''}${value}% к скорости сотворения (больше)`);
          handled = true;
        }
      } else if (/^support_.*critical.*(chance|strike).*_\+%_final$/.exec(stat)) {
        if (!specialWords.test(stat)) {
          critMore += value;
          critScope = /spell/.test(stat) ? 'spell' : 'all';
          applied.push(`${value >= 0 ? '+' : ''}${value}% к шансу крита (больше)`);
          handled = true;
        }
      } else if (/^support_.*(critical.*damage|critical.*multiplier).*_\+%_final$/.exec(stat)) {
        if (!specialWords.test(stat)) {
          critBonus += value;
          applied.push(`${value >= 0 ? '+' : ''}${value}% к бонусу критического урона`);
          handled = true;
        }
      } else if ((m = /^non_skill_base_all_damage_%_to_gain_as_(physical|fire|cold|lightning|chaos)$/.exec(stat))) {
        gainAsExtra[m[1]] = value;
        applied.push(`${value}% урона в виде ${DAMAGE_TYPE_LABELS[m[1]].toLowerCase()}`);
        handled = true;
      } else if ((m = /^(attack|spell)_(minimum|maximum)_added_(physical|fire|cold|lightning|chaos)_damage$/.exec(stat))) {
        const scope = m[1] === 'attack' ? addedAttack : addedSpell;
        scope[m[3]] = scope[m[3]] || { min: 0, max: 0 };
        scope[m[3]][m[2] === 'minimum' ? 'min' : 'max'] += value;
        handled = true;
      } else if (/_damage_\+%_final$/.test(stat)) {
        const isSpell = /spell/.test(stat);
        const isAttack = /attack|melee|projectile/.test(stat) && !isSpell;
        const typeMatch = /(physical|fire|cold|lightning|chaos|elemental)/.exec(stat);
        if (specialWords.test(stat) || (isSpell && skill.kind !== 'spell') || (isAttack && skill.kind !== 'attack')) {
          ignored.push(`${stat} = ${value}`);
        } else {
          let tokens;
          if (typeMatch) {
            const t = typeMatch[1];
            tokens = t === 'elemental' ? ['elemental'] : [t];
          } else if (isSpell) tokens = ['spell'];
          else if (/melee/.test(stat)) tokens = ['melee'];
          else if (/projectile/.test(stat)) tokens = ['projectile'];
          else if (isAttack) tokens = ['attack'];
          else tokens = ['generic'];
          moreByType.push({ tokens, v: value });
          const tokenLabels = tokens.map((t) => SUPPORT_TOKEN_LABELS[t] || t);
          applied.push(`${value >= 0 ? '+' : ''}${value}% больше урона${value < 0 ? ' (меньше)' : ''} (${tokenLabels.join(', ')})`);
          handled = true;
        }
      }
      if (!handled) ignored.push(`${stat} = ${value}`);
    }
    // addedAttack / addedSpell применяются только к своему типу навыка
    const effect = {
      moreByType,
      attackSpeedMore: skill.kind === 'attack' ? attackSpeedMore : 0,
      castSpeedMore: skill.kind === 'spell' ? castSpeedMore : 0,
      critMore,
      critScope,
      critBonus,
      addedAttack: skill.kind === 'attack' ? addedAttack : {},
      addedSpell: skill.kind === 'spell' ? addedSpell : {},
      gainAsExtra,
      flatStatLines,
      applied,
      notes,
      ignored,
      description: sup.description,
    };
    this._supportEffectCache.set(cacheKey, effect);
    return effect;
  }

  _tokensMatch(tokens, damageType, scope) {
    // tokens: ['fire'], ['spell'], ['elemental','attack'], ['generic'] ...
    for (const token of tokens) {
      if (token === 'generic') continue;
      if (DAMAGE_TYPE_KEYS.includes(token) && token !== damageType) return false;
      if (token === 'elemental' && (damageType === 'chaos' || damageType === 'physical')) return false;
      if (token === 'spell' && scope.kind !== 'spell') return false;
      if ((token === 'attack' || token === 'melee') && scope.kind !== 'attack') return false;
      if (token === 'weapon' && scope.kind !== 'attack') return false;
      if (token === 'projectile' && !scope.tags.has('projectile')) return false;
      if (token === 'area' && !scope.tags.has('area')) return false;
    }
    return true;
  }

  computeDps(state, ctx) {
    const skill = ctx.skill;
    if (!skill) return { dps: null, reason: 'Навык не выбран.' };
    if (!skill.hasDamage) return { dps: null, reason: 'У выбранного навыка нет прямого урона в упрощённой модели (DoT, призывы или вспомогательный навык).' };
    const levelData = skill.levels[state.gemLevel - 1] || skill.levels[skill.levels.length - 1] || {};
    const bag = ctx.bag;
    const tags = new Set(skill.tags || []);
    const scope = { kind: skill.kind, tags };
    const qualityMult = 1 + state.gemQuality / 200; // небольшой бонус качества, чтобы ползунок влиял на урон
    const typeEntries = [];
    let attackRate = 0;
    let castRate = 0;
    let weaponCrit = 5;
    let baseCrit = Number(levelData.c) || 5;
    const weaponAcc = ctx.itemAccs.find((a) => a.slot === 'weapon' && a.weapon) || ctx.itemAccs.find((a) => a.weapon) || null;

    if (skill.kind === 'spell') {
      const d = levelData.d || {};
      const added = bag.added.spell || {};
      for (const type of DAMAGE_TYPE_KEYS) {
        const base = Array.isArray(d[damageTypeLetter(type)]) ? d[damageTypeLetter(type)] : null;
        const add = added[type];
        const hasBase = base && (base[0] > 0 || base[1] > 0);
        const hasAdd = add && (add.min > 0 || add.max > 0);
        if (!hasBase && !hasAdd) continue;
        const avgBase = hasBase ? ((base[0] + base[1]) / 2) * qualityMult : 0;
        const avgAdded = hasAdd ? (add.min + add.max) / 2 : 0;
        typeEntries.push({ type, avgBase, avgAdded });
      }
      const castTime = Number(skill.castTime) || 1;
      const speedInc = bag.speedInc.cast;
      const more = bag.speedMore.cast.reduce((acc, e) => acc * (1 + e.v / 100), 1);
      castRate = (1 / castTime) * (1 + speedInc / 100) * more;
      baseCrit = Number(levelData.c) || 5;
      weaponCrit = baseCrit;
    } else if (skill.kind === 'attack') {
      const mult = Number(levelData.m) || 1;
      const weapon = weaponAcc?.weapon || null;
      const weaponTypes = weapon ? weapon.types : { physical: { min: 1, max: 3 } };
      const added = bag.added.attack || {};
      for (const type of DAMAGE_TYPE_KEYS) {
        const w = weaponTypes[type];
        const add = added[type];
        const hasW = w && (w.min > 0 || w.max > 0);
        const hasAdd = add && (add.min > 0 || add.max > 0);
        if (!hasW && !hasAdd) continue;
        const avgBase = hasW ? (((w.min + w.max) / 2) * mult * qualityMult) : 0;
        const avgAdded = hasAdd ? ((add.min + add.max) / 2) * mult : 0;
        typeEntries.push({ type, avgBase, avgAdded });
      }
      const apsMult = 1 + (Number(levelData.a) || 0) / 100;
      const baseAps = weapon ? weapon.aps : 1.3;
      const more = bag.speedMore.attack.reduce((acc, e) => acc * (1 + e.v / 100), 1);
      attackRate = baseAps * apsMult * (1 + bag.speedInc.attack / 100) * more;
      baseCrit = weapon ? weapon.crit : 5;
    } else {
      return { dps: null, reason: 'Тип навыка не поддерживается для расчёта DPS.' };
    }

    // Суммарные increased и MORE по каждому типу урона
    let moreProductForAll = 1;
    const typeBreakdown = [];
    let totalAvg = 0;
    for (const entry of typeEntries) {
      const type = entry.type;
      const inc =
        (bag.damageInc.generic || 0) +
        (bag.damageInc[type] || 0) +
        (type !== 'chaos' && type !== 'physical' ? bag.damageInc.elemental || 0 : 0) +
        (bag.damageInc[skill.kind] || 0) +
        (tags.has('projectile') ? bag.damageInc.projectile || 0 : 0) +
        (tags.has('area') ? bag.damageInc.area || 0 : 0) +
        (tags.has('melee') ? bag.damageInc.melee || 0 : 0) +
        (skill.kind === 'attack' ? bag.damageInc.weapon || 0 : 0);
      let more = 1;
      for (const mod of bag.damageMore) {
        if (this._tokensMatch(mod.tokens, type, scope)) more *= 1 + mod.v / 100;
      }
      const avgHit = (entry.avgBase + entry.avgAdded) * (1 + inc / 100) * more;
      totalAvg += avgHit;
      typeBreakdown.push({ type, avgBase: entry.avgBase, avgAdded: entry.avgAdded, inc, more, avgHit, label: DAMAGE_TYPE_LABELS[type] });
    }
    void moreProductForAll;

    // Криты
    const critInc = bag.critInc + (skill.kind === 'spell' ? bag.critSpellInc : 0);
    const critMore = (skill.kind === 'spell' ? [...bag.critMore, ...bag.critSpellMore] : bag.critMore).reduce((acc, e) => acc * (1 + e.v / 100), 1);
    const critChance = clamp(baseCrit * (1 + critInc / 100) * critMore, 0, 100);
    const critMultiplier = 2 + bag.critBonus / 100;
    const critFactor = 1 + (critChance / 100) * (critMultiplier - 1);

    // Шанс попадания: для атак — формула PoB против эталонного монстра уровня героя; заклинания в PoE 2 попадают всегда.
    let hitChance = 100;
    if (skill.kind === 'attack') {
      const table = this.constants.monsterEvasion || [];
      const enemyEvasion = table[clamp(state.level - 1, 0, table.length - 1)] || 100;
      const acc = Math.max(0, ctx.accuracy);
      hitChance = acc < 0 ? 5 : clamp(Math.round((acc * 1.25) / (acc + enemyEvasion * 0.3) * 100), 5, 100);
    }
    const rate = skill.kind === 'spell' ? castRate : attackRate;
    const dps = totalAvg * critFactor * rate * (hitChance / 100);
    void weaponCrit;

    return {
      dps,
      avgHit: totalAvg,
      rate,
      rateLabel: skill.kind === 'spell' ? 'сотворений/с' : 'атак/с',
      castTime: Number(skill.castTime) || null,
      critChance,
      critMultiplier,
      critFactor,
      hitChance,
      baseCrit,
      types: typeBreakdown,
      gemLevelData: levelData,
      kind: skill.kind,
    };
  }

  _metricsFromCtx(state, ctx) {
    const dps = this.computeDps(state, ctx);
    const m = {
      life: ctx.life,
      energyShield: ctx.es,
      pool: ctx.life + ctx.es,
      mana: ctx.mana,
      spirit: ctx.spirit,
      armour: ctx.armour,
      evasion: ctx.evasion,
      fireResist: ctx.resistValues.fire,
      coldResist: ctx.resistValues.cold,
      lightningResist: ctx.resistValues.lightning,
      chaosResist: ctx.resistValues.chaos,
      str: ctx.finalAttr.str,
      dex: ctx.finalAttr.dex,
      int: ctx.finalAttr.int,
      accuracy: ctx.accuracy,
      dps: dps.dps,
      hitChance: dps.hitChance ?? null,
      rate: dps.rate ?? null,
      critChance: dps.critChance ?? null,
      critMultiplier: dps.critMultiplier ?? null,
      moveSpeed: ctx.moveSpeed,
      manaRegen: ctx.manaRegenPerSecond,
      lifeRegen: ctx.lifeRegenPerSecond,
    };
    return { m, dps };
  }

  compute(stateInput, options = {}) {
    const state = this.normalizeState(stateInput);
    const ctx = this._buildContext(state);
    const { m: metrics, dps } = this._metricsFromCtx(state, ctx);
    const skill = ctx.skill;
    const cls = this.classById.get(state.className);

    // Бюджет очков
    const passivesAvailable = passiveBudget(state.level);
    const ascAvailable = ascendancyBudget(state.level);
    const budget = {
      passives: { spent: ctx.pointsSpent, available: passivesAvailable, over: Math.max(0, ctx.pointsSpent - passivesAvailable) },
      ascendancy: { spent: ctx.ascPointsSpent, available: ascAvailable, over: Math.max(0, ctx.ascPointsSpent - ascAvailable) },
    };

    // Сопротивления
    const resistances = [];
    for (const key of ['fire', 'cold', 'lightning']) {
      const value = ctx.resistValues[key];
      const deficit = Math.max(0, ctx.maxResist - value);
      resistances.push({ id: key, label: RESIST_LABELS[key].label, value, target: ctx.maxResist, deficit, status: value < 0 || deficit >= 20 ? 'critical' : deficit > 0 ? 'warning' : 'ok' });
    }
    const chaosValue = ctx.resistValues.chaos;
    resistances.push({ id: 'chaos', label: 'Хаос', value: chaosValue, target: 0, deficit: Math.max(0, -chaosValue), status: chaosValue < 0 ? 'warning' : 'ok' });

    // Информация о навыке
    const skillInfo = this._skillInfo(state, skill);

    // Поддержки
    const supports = ctx.supportResults.map((row) => {
      const ru = this.skillRu(row.support.id);
      return {
        id: row.support.id,
        name: (ru && ru.name) || row.support.name,
        nameEn: row.support.name,
        typeRu: (ru && ru.type) || 'Поддержка',
        tier: row.support.tier,
        compatible: row.compatible,
        reason: row.reason,
        description: (ru && ru.desc) || row.support.description,
        descriptionEn: row.support.description,
        applied: row.effect?.applied || [],
        ignored: row.effect?.ignored || [],
        tags: row.support.tags,
        reqTypes: row.support.reqTypes,
        excludeTypes: row.support.excludeTypes,
      };
    });

    // Незадействованные эффекты
    const unhandled = ctx.unhandled
      .map((u) => ({ text: u.text, count: u.count, sources: [...u.sources].slice(0, 4) }))
      .sort((a, b) => b.count - a.count || a.text.localeCompare(b.text));

    // Предупреждения и следующие шаги
    const warnings = this._buildWarnings(state, ctx, metrics, dps, budget, skillInfo, supports, resistances);

    // Рекомендации: узлы и поддержки
    let recommendations = { nodes: [], ascendancyNodes: [], supports: [], notable: '' };
    if (options.recommendations !== false) {
      recommendations = this._recommend(state, ctx, metrics, dps);
    }

    // Дельта к зафиксированной базе
    let baselineDelta = null;
    if (state.baseline?.metrics) {
      baselineDelta = this._delta(state.baseline.metrics, metrics);
    }

    return {
      state,
      character: {
        name: state.name,
        className: state.className,
        ascendancy: state.ascendancy,
        title: state.ascendancy || state.className,
        level: state.level,
        nodes: ctx.nodeCount,
        gearCount: state.gear.length,
      },
      metrics,
      dps: {
        ...dps,
        reason: dps.reason || '',
      },
      resistances,
      budget,
      skill: skillInfo,
      supports,
      breakdown: {
        life: ctx.lifeComponents,
        es: ctx.esComponents,
        items: ctx.itemAccs.map((a) => ({
          slot: a.slot,
          label: SLOT_LABELS[a.slot] || a.slot,
          name: a.name,
          baseName: a.baseName,
          baseType: a.baseType,
          defence: a.defence,
          weapon: a.weapon ? { types: a.weapon.types, aps: a.weapon.aps, crit: a.weapon.crit } : null,
        })),
        resistPenalty: ctx.penalty,
        maxResist: ctx.maxResist,
        spiritRaw: ctx.spirit,
        moveSpeed: ctx.moveSpeed,
        manaRegen: ctx.manaRegenPerSecond,
        lifeRegen: ctx.lifeRegenPerSecond,
        baselineDelta,
      },
      unhandled,
      warnings,
      recommendations,
      computedAt: new Date().toISOString(),
    };
  }

  _skillInfo(state, skill) {
    if (!skill) return null;
    const levelData = skill.levels[state.gemLevel - 1] || null;
    const requiredLevel = levelData && typeof levelData.r === 'number' ? levelData.r : null;
    const levelOk = requiredLevel == null ? true : state.level >= requiredLevel;
    const req = { str: 0, dex: 0, int: 0 };
    for (const key of ['str', 'dex', 'int']) {
      const maxReq = Number(skill.req?.[key]) || 0;
      req[key] = maxReq ? Math.ceil((maxReq * Math.min(20, state.gemLevel)) / 20) : 0;
    }
    const naturalMax = Math.min(skill.maxLevel, Number(skill.naturalMaxLevel) || 20);
    const maxLevelForCharacter = skill.levels.reduce((best, row, index) => (index + 1 <= naturalMax && typeof row.r === 'number' && row.r <= state.level ? index + 1 : best), 1);
    const ru = this.skillRu(skill.id);
    return {
      id: skill.id,
      name: (ru && ru.name) || skill.name,
      nameEn: skill.name,
      kind: skill.kind,
      typeRu: (ru && ru.type) || '',
      tags: skill.tags,
      tagsRu: (ru && ru.tags) || [],
      tagString: (ru && ru.tags && ru.tags.join(', ')) || skill.tagString,
      level: state.gemLevel,
      quality: state.gemQuality,
      maxLevel: Math.min(40, skill.maxLevel),
      naturalMaxLevel: naturalMax,
      requiredLevel,
      levelOk,
      maxLevelForCharacter: Math.min(naturalMax, maxLevelForCharacter),
      req,
      weaponRequirements: skill.weaponRequirements || '',
      baseMultiplier: levelData?.m ?? null,
      castTime: skill.castTime ?? null,
      manaCost: levelData?.mana ?? (levelData?.mpm != null ? levelData.mpm : null),
      manaCostIsPerMinute: levelData?.mana == null && levelData?.mpm != null,
      spirit: levelData?.s ?? 0,
    };
  }

  _delta(prev, cur) {
    const out = {};
    const keys = ['dps', 'pool', 'life', 'energyShield', 'mana', 'spirit', 'armour', 'evasion', 'fireResist', 'coldResist', 'lightningResist', 'chaosResist', 'str', 'dex', 'int', 'accuracy', 'hitChance', 'critChance', 'lifeRegen', 'manaRegen'];
    for (const key of keys) {
      const before = finiteOrNull(prev[key]);
      const after = finiteOrNull(cur[key]);
      if (before == null || after == null) continue;
      const delta = after - before;
      if (Math.abs(delta) < 0.0001) continue;
      out[key] = { before, after, delta, percent: before !== 0 ? (delta / Math.abs(before)) * 100 : null };
    }
    return out;
  }

  _buildWarnings(state, ctx, metrics, dps, budget, skillInfo, supports, resistances) {
    const warnings = [];
    const add = (severity, score, category, id, title, detail, action) => warnings.push({ id, severity, score: Math.round(score), category, title, detail, action });
    // Резисты
    for (const res of resistances) {
      if (res.id === 'chaos') {
        if (res.value < 0) add('warning', 100 + Math.abs(res.value), 'defense', 'resist-chaos', 'Сопротивление хаосу в минусе', `Сейчас ${fmtNum(res.value)}%.`, 'Доберите хаос-сопротивление на кольцах, амулете, поясе или дереве.');
        continue;
      }
      if (res.deficit > 0) {
        const critical = res.value < 0 || res.deficit >= 20;
        add(critical ? 'critical' : 'warning', 130 + res.deficit * 1.6, 'defense', `resist-${res.id}`, `Не хватает ${fmtNum(res.deficit)}% сопротивления: ${res.label.toLowerCase()}`, `Сейчас ${fmtNum(res.value)}% из ${res.target}% (со штрафом ${ctx.penalty}%).`, `Доберите ${RESIST_LABELS[res.id].genitive} на экипировке или пассивных умениях.`);
      }
    }
    // Уровень камня
    if (skillInfo) {
      if (!skillInfo.levelOk) {
        add('critical', 160, 'gems', 'gem-level-req', `Уровень камня ${skillInfo.level} требует уровень героя ${skillInfo.requiredLevel}`, `Сейчас уровень героя ${state.level}.`, 'Снизьте уровень камня в конфигураторе или поднимите уровень героя.');
      } else if (state.level >= 65 && state.gemLevel < Math.min(20, skillInfo.maxLevelForCharacter)) {
        add('warning', 90 + (20 - state.gemLevel), 'gems', 'gem-level-low', `Основной камень ${state.gemLevel} уровня — есть куда расти`, `На уровне героя ${state.level} доступен камень до ${Math.min(20, skillInfo.maxLevelForCharacter)} уровня.`, 'Поднимите уровень камня: каждый уровень повышает базовый урон навыка.');
      }
      // Атрибуты
      const attrRows = [
        ['str', 'Силы', metrics.str],
        ['dex', 'Ловкости', metrics.dex],
        ['int', 'Интеллекта', metrics.int],
      ];
      for (const [key, label, have] of attrRows) {
        const need = skillInfo.req[key];
        if (need > have) add('critical', 150 + (need - have) * 0.2, 'resources', `attr-${key}`, `Не хватает ${fmtNum(need - have)} ${label} для камня`, `Для «${skillInfo.name}» ${skillInfo.level} ур. нужно ~${need} ${label.toLowerCase()}, у героя ${have}. Требование к атрибутам оценено линейно по уровню камня.`, 'Добавьте атрибут на экипировке, в пассивах или снизьте уровень камня.');
      }
      if (skillInfo.maxLevelForCharacter < state.gemLevel) {
        // уже покрыто levelOk
      }
    }
    // Поддержки
    const compatible = supports.filter((s) => s.compatible);
    const incompatible = supports.filter((s) => !s.compatible);
    for (const sup of incompatible) {
      add('warning', 86, 'gems', `support-incompat-${sup.id}`, `Поддержка «${sup.name}» не подходит навыку`, `Причина: ${sup.reason}. Её эффект не учитывается в расчёте.`, 'Замените поддержку на совместимую по тегам навыка.');
    }
    if (skillInfo && compatible.length < 4) {
      add(compatible.length <= 1 ? 'warning' : 'info', 60 + (4 - compatible.length) * 6, 'gems', 'supports-few', `У основного навыка ${compatible.length} ${plural(compatible.length, 'поддержка', 'поддержки', 'поддержек')}`, 'Для комфортного урона обычно используют 4–5 совместимых поддержек.', 'Посмотрите блок «Что взять следующим»: там поддержки, которые дадут наибольший прирост DPS в текущей конфигурации.');
    }
    // Пул жизни/ЭЩ
    if (state.level >= 65) {
      if (metrics.pool < 1200 && state.level >= 80) add('critical', 150, 'defense', 'pool-low', 'Очень небольшой пул жизни и энергощита', `Суммарно ${fmtInt(metrics.pool)} (жизнь ${fmtInt(metrics.life)}, ЭЩ ${fmtInt(metrics.energyShield)}) на уровне ${state.level}.`, 'Добавьте жизнь/ЭЩ на экипировке и в пассивах.');
      else if (metrics.pool < 1800) add('warning', 108, 'defense', 'pool-low', 'Небольшой пул жизни и энергощита', `Суммарно ${fmtInt(metrics.pool)} (жизнь ${fmtInt(metrics.life)}, ЭЩ ${fmtInt(metrics.energyShield)}).`, 'Ищите +жизнь/+ЭЩ на свободных слотах и самоцветах.');
    }
    // Точность
    if (dps.dps != null && dps.hitChance != null && dps.hitChance < 100) {
      const critical = dps.hitChance < 90;
      add(critical ? 'critical' : 'warning', 115 + (100 - dps.hitChance) * 0.6, 'offense', 'hit-chance', `Шанс попадания ${fmtNum(dps.hitChance)}%`, `Точность ${fmtInt(ctx.accuracy)} против эталонного монстра ${state.level} уровня. Промахи не наносят урон.`, 'Добавьте точность на оружии, перчатках, кольцах или в пассивах.');
    }
    // Атака без оружия
    if (skillInfo?.kind === 'attack' && !ctx.itemAccs.some((a) => a.slot === 'weapon' && a.weapon)) {
      add('info', 70, 'gear', 'weapon-missing', 'Для атакующего навыка не выбрано оружие', 'DPS считается по базовому безоружному урону (1–3) и может сильно отличаться от реального.', 'Примерьте оружие из конфигуратора крафта или импортируйте сборку из PoB2.');
    }
    // Очки пассивов
    if (budget.passives.over > 0) {
      add('warning', 95, 'tree', 'passive-over', `Пассивных очков больше доступного на ${budget.passives.over}`, `Выделено ${budget.passives.spent}, ориентир для уровня ${state.level} — ${budget.passives.available} (уровень − 1 + награды заданий).`, 'Снимите лишние узлы или повысьте уровень героя. Ориентир по очкам заданий может отличаться от вашего прогресса.');
    }
    if (budget.ascendancy.over > 0) {
      add('warning', 96, 'tree', 'asc-points-over', `Очков восхождения больше доступного на ${budget.ascendancy.over}`, `Выделено ${budget.ascendancy.spent}, ориентир для уровня ${state.level} — ${budget.ascendancy.available}.`, 'Снимите лишние узлы восхождения или повысьте уровень героя.');
    }
    // Незакрытые баги данных
    if (ctx.skill && state.level >= 40 && ctx.pointsSpent === 0) {
      add('info', 55, 'tree', 'tree-empty', 'Пассивные умения не выбраны', 'Сейчас в конфигурации нет выделенных пассивных узлов — характеристики близки к базовым.', 'Нажмите на узлы на карте дерева или выберите рекомендуемые в блоке «Что взять следующим».');
    }
    warnings.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
    return warnings;
  }

  _recommend(state, ctx, metrics, dps) {
    const result = { nodes: [], ascendancyNodes: [], supports: [], notable: '' };
    const allocated = new Set(state.allocatedNodes);
    const candidates = [];
    for (const node of Object.values(this.tree.nodes)) {
      if (allocated.has(node.i)) continue;
      if (node.f & (NODE_IMAGE | NODE_CHOICE | NODE_CLASS_START | NODE_ASC_START | NODE_JEWEL)) continue;
      if (node.a && node.a !== state.ascendancy) continue;
      if (!(node.f & (NODE_NOTABLE | NODE_KEYSTONE)) && !(node.f & NODE_ATTRIBUTE)) continue;
      if (!node.a && !(node.f & NODE_NOTABLE) && !(node.f & NODE_KEYSTONE)) continue; // обычные малые узлы не перебираем
      candidates.push(node);
    }
    const basePool = metrics.pool;
    const baseDps = dps.dps || 0;
    const baseRes = [ctx.resistValues.fire, ctx.resistValues.cold, ctx.resistValues.lightning];
    const scored = [];
    for (const node of candidates) {
      const info = this._nodeOps(node, state);
      if (!info.handled.length) continue;
      const bag2 = cloneBag(ctx.bag);
      for (const { ops } of info.handled) applyOps(bag2, ops, { source: 'tree' });
      const ctx2 = this._recalcContext(state, ctx, bag2);
      const next = this._metricsFromCtx(state, ctx2).m;
      const dpsGain = baseDps > 0 && next.dps != null ? ((next.dps - baseDps) / baseDps) * 100 : 0;
      const poolDelta = next.pool - basePool;
      const poolPct = basePool > 0 ? (poolDelta / basePool) * 100 : 0;
      const nextRes = [next.fireResist, next.coldResist, next.lightningResist];
      let resistScore = 0;
      let resistGained = 0;
      for (let i = 0; i < 3; i++) {
        const beforeDef = Math.max(0, (ctx.maxResist - baseRes[i]) / 20);
        const afterDef = Math.max(0, (ctx.maxResist - nextRes[i]) / 20);
        const gained = Math.min(ctx.maxResist, nextRes[i]) - Math.min(ctx.maxResist, baseRes[i]);
        resistGained += gained;
        resistScore += (beforeDef - afterDef) * 8;
      }
      const chaosGain = next.chaosResist - metrics.chaosResist;
      const score = Math.max(dpsGain, poolPct * 0.9) + resistScore + Math.max(0, chaosGain) * 0.25 + Math.max(0, (next.spirit - metrics.spirit)) * 0.15;
      scored.push({
        id: node.i,
        name: node.nr || node.n,
        kind: node.a ? 'ascendancy' : node.f & NODE_KEYSTONE ? 'keystone' : node.f & NODE_ATTRIBUTE ? 'attribute' : 'notable',
        ascendancy: node.a || null,
        ascendancyRu: node.aRu || node.a || null,
        stats: this._nodeRuStatTexts(node, state).slice(0, 4),
        dpsGain,
        poolDelta,
        resistGained,
        score,
      });
    }
    scored.sort((a, b) => b.score - a.score);
    result.nodes = scored.filter((n) => !n.ascendancy && (n.dpsGain > 0.05 || Math.abs(n.poolDelta) >= 20 || n.resistGained > 0)).slice(0, 6);
    if (state.ascendancy) result.ascendancyNodes = scored.filter((n) => n.ascendancy === state.ascendancy).slice(0, 4);

    // Поддержки: прирост DPS от добавления каждой совместимой поддержки
    if (ctx.skill && dps.dps != null && state.supports.length < 5) {
      const used = new Set(state.supports);
      const baseMetrics = metrics;
      const rows = [];
      for (const sup of this.skills.supports) {
        if (used.has(sup.id)) continue;
        const compat = this._supportCompatibility(sup, ctx.skill);
        if (!compat.compatible) continue;
        const effect = this._deriveSupportEffect(sup, ctx.skill);
        if (!effect || (!effect.moreByType.length && !effect.attackSpeedMore && !effect.castSpeedMore && !effect.critMore && !effect.critBonus && !Object.keys(effect.addedAttack).length && !Object.keys(effect.addedSpell).length && !Object.keys(effect.gainAsExtra).length)) continue;
        const state2 = { ...state, supports: [...state.supports, sup.id] };
        const ctx2 = this._buildContext(state2);
        const next = this._metricsFromCtx(state2, ctx2).m;
        if (next.dps == null) continue;
        const gain = baseMetrics.dps > 0 ? ((next.dps - baseMetrics.dps) / baseMetrics.dps) * 100 : 0;
        if (gain <= 0.01) continue;
        rows.push({ id: sup.id, name: this.skillRuName(sup.id, sup.name), tier: sup.tier, family: sup.family, gain, applied: effect.applied.slice(0, 3) });
      }
      rows.sort((a, b) => b.gain - a.gain);
      result.supports = rows.slice(0, 6);
      result.notable = `Всего совместимых поддержек с ненулевым эффектом в модели: ${rows.length}.`;
    }
    return result;
  }

  _recalcContext(state, ctx, bag2) {
    // Пересчитываем производные характеристики при изменённой сумке (без пересборки экипировки).
    const c = this.constants;
    const finalAttr = {};
    for (const attr of ['str', 'dex', 'int']) {
      const cls = this.classById.get(state.className);
      finalAttr[attr] = Math.floor(((Number(cls?.[attr]) || 0) + bag2.attrFlat[attr]) * (1 + bag2.attrInc[attr] / 100));
    }
    const itemArmour = ctx.itemAccs.reduce((s, a) => s + a.defence.armour, 0);
    const itemEvasion = ctx.itemAccs.reduce((s, a) => s + a.defence.evasion, 0);
    const itemEs = ctx.itemAccs.reduce((s, a) => s + a.defence.es, 0);
    const lifeBase = (c.lifePerLevel ?? 12) * (state.level + (c.lifeLevelOffset ?? 16)) + finalAttr.str * (c.strLifePerPoint ?? 2) + bag2.flat.life;
    const life = Math.floor(lifeBase * (1 + bag2.inc.life / 100));
    const manaBase = (c.manaPerLevel ?? 4) * (state.level + (c.manaLavelOffset ?? 30)) + finalAttr.int * (c.intManaPerPoint ?? 2) + bag2.flat.mana;
    const mana = Math.floor(manaBase * (1 + bag2.inc.mana / 100));
    const es = Math.floor((itemEs + bag2.flat.es) * (1 + bag2.inc.es / 100));
    const armour = Math.floor((itemArmour + bag2.flat.armour) * (1 + bag2.inc.armour / 100));
    const evasion = Math.floor(((c.baseEvasionRating ?? 7) + itemEvasion + bag2.flat.evasion) * (1 + bag2.inc.evasion / 100));
    const spirit = Math.floor(bag2.flat.spirit * (1 + bag2.inc.spirit / 100));
    const accuracyBase = (c.accuracyPerLevel ?? 6) * (state.level - 6) + (c.dexAccuracyPerPoint ?? 6) * finalAttr.dex + bag2.flat.accuracy;
    const accuracy = Math.floor(accuracyBase * (1 + bag2.inc.accuracy / 100));
    const penalty = ctx.penalty;
    return {
      ...ctx,
      bag: bag2,
      finalAttr,
      life,
      mana,
      es,
      armour,
      evasion,
      spirit,
      accuracy,
      resistValues: {
        fire: penalty + bag2.res.fire,
        cold: penalty + bag2.res.cold,
        lightning: penalty + bag2.res.lightning,
        chaos: bag2.res.chaos,
      },
    };
  }

  // ─────────────────────────── Импорт из PoB2 ───────────────────────────

  /** Собрать стартовое состояние конфигуратора из снимка оптимизатора (pob-importer). */
  stateFromOptimizer(snapshot) {
    const state = this.defaultState();
    if (!snapshot || snapshot.format !== 'pob2') return state;
    let cls = this.tree.classes.find((c) => c.id.toLowerCase() === String(snapshot.className || '').toLowerCase());
    const ascName = String(snapshot.ascendClassName || '');
    if (!cls && ascName) cls = this.tree.classes.find((c) => c.ascendancies.some((a) => a.id.toLowerCase() === ascName.toLowerCase()));
    if (cls) {
      state.className = cls.id;
      const asc = cls.ascendancies.find((a) => a.id.toLowerCase() === ascName.toLowerCase());
      state.ascendancy = asc?.id || cls.ascendancies[0]?.id || '';
    }
    state.level = clamp(Math.trunc(Number(snapshot.level) || 1), 1, 100);
    const primaryName = String(snapshot.primarySkill?.name || '').toLowerCase();
    if (primaryName && this.activeByName.has(primaryName)) {
      const found = this.activeByName.get(primaryName);
      if (found.hasDamage) {
        state.primarySkillId = found.id;
        state.gemLevel = clamp(Math.trunc(Number(snapshot.primarySkill?.level) || 1), 1, Math.min(40, found.maxLevel));
        state.gemQuality = clamp(Math.trunc(Number(snapshot.primarySkill?.quality) || 0), 0, 23);
      }
    }
    const supports = [];
    for (const name of snapshot.primarySkill?.supports || []) {
      const sup = this.supportByName.get(String(name).toLowerCase());
      if (sup && !supports.includes(sup.id)) supports.push(sup.id);
    }
    state.supports = supports.slice(0, 5);
    // Экипировка: переносим только базы и названия (моды из снимка PoB не сохраняются).
    const gear = [];
    const usedSlots = new Set();
    for (const slot of snapshot.slots || []) {
      const label = String(slot.label || slot.slot || '');
      let target = null;
      if (/Оружие 1/i.test(label) || /^Weapon 1$/i.test(slot.slot)) target = 'weapon';
      else if (/Шлем/i.test(label)) target = 'helmet';
      else if (/Нагрудник/i.test(label)) target = 'body';
      else if (/Перчатки/i.test(label)) target = 'gloves';
      else if (/Обувь/i.test(label)) target = 'boots';
      else if (/Пояс/i.test(label)) target = 'belt';
      else if (/Амулет/i.test(label)) target = 'amulet';
      else if (/Кольцо 1/i.test(label)) target = 'ring1';
      else if (/Кольцо 2/i.test(label)) target = 'ring2';
      else if (/Фляга|Оберег|Наруч|Поножи|Swap|альтернатив/i.test(label)) continue;
      if (!target || usedSlots.has(target)) continue;
      const baseName = String(slot.baseType || slot.name || '').toLowerCase();
      const base = this.bases.find((b) => b.name.toLowerCase() === baseName && (target === 'weapon' ? b.weapon : true));
      usedSlots.add(target);
      gear.push({
        id: `pob:${target}:${base?.id || baseName}`,
        slot: target,
        baseId: base?.id || '',
        baseName: base?.name || slot.baseType || slot.name || 'Предмет',
        baseType: base?.type || '',
        itemLevel: clamp(Math.trunc(Number(slot.itemLevel) || state.level), 1, 100),
        quality: clamp(Math.trunc(Number(slot.quality) || 0), 0, 20),
        rarity: slot.rarity || 'rare',
        name: slot.name || slot.baseType || 'Предмет',
        lines: { implicits: [], explicits: [] },
      });
    }
    state.gear = gear;
    state.name = `${ascName || snapshot.className || 'Персонаж'} · PoB2`;
    return this.normalizeState(state);
  }
}

function damageTypeLetter(type) {
  return { physical: 'p', fire: 'f', cold: 'c', lightning: 'l', chaos: 'x' }[type];
}

function dataSource() {
  try {
    return constantsData.source || null;
  } catch {
    return null;
  }
}

const fInt = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
const fDec = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
function fmtInt(v) {
  return v == null || !Number.isFinite(v) ? '—' : fInt.format(v);
}
function fmtNum(v) {
  return v == null || !Number.isFinite(v) ? '—' : fDec.format(v);
}
function plural(n, one, few, many) {
  const m10 = Math.abs(n) % 10;
  const m100 = Math.abs(n) % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

module.exports = {
  BuildLab,
  parseStatLine,
  classifyDamagePhrase,
  passiveBudget,
  ascendancyBudget,
  defaultResistPenalty,
  SLOT_LABELS,
  GEAR_SLOTS,
  NODE_FLAGS: { NODE_NOTABLE, NODE_KEYSTONE, NODE_ATTRIBUTE, NODE_JEWEL, NODE_ASC_START, NODE_CLASS_START, NODE_IMAGE, NODE_CHOICE },
};
