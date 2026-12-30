'use strict';

/**
 * Сборка компактных игровых данных для «Конфигуратора билда» и «Конфигуратора крафта».
 *
 * Источник — открытые табличные данные Path of Building Community (PoE2):
 *   https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2
 * (файлы ModItem.lua, Bases/*.lua, Gems.lua, Essence.lua, Skills/*.lua, TreeData/1_0/tree.json, Misc.lua).
 * Скрипт скачивает их во временный кеш (или читает локальную копию через --source) и сохраняет
 * нормализованные JSON в src/core/data/.
 *
 * Запуск:
 *   node scripts/build-game-data.js
 *   node scripts/build-game-data.js --source C:\path\to\PathOfBuilding-PoE2\src
 */

const fs = require('node:fs');
const path = require('node:path');
const { parseLuaModule } = require('./lib/lua-table');

const COMMIT = 'cce19dded62c037ef570ebbcb7080dc18adb83cb';
const RAW_BASE = `https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/${COMMIT}/src`;
const OUT_DIR = path.join(__dirname, '..', 'src', 'core', 'data');
const CACHE_DIR = path.join(__dirname, '.cache', 'pob2', COMMIT.slice(0, 12));

const BASE_FILES = ['amulet', 'axe', 'belt', 'body', 'boots', 'bow', 'buckler', 'claw', 'crestshield', 'crossbow', 'dagger', 'flail', 'flask', 'focus', 'gloves', 'helmet', 'jewel', 'mace', 'quarterstaff', 'quiver', 'ring', 'sceptre', 'spear', 'staff', 'sword', 'talisman', 'targe', 'towershield', 'traptool', 'wand'];
const SKILL_FILES = ['act_dex', 'act_int', 'act_str', 'other', 'sup_dex', 'sup_int', 'sup_str'];
const REQUIRED_FILES = [
  'Data/ModItem.lua',
  'Data/ModCorrupted.lua',
  'Data/ModItemExclusive.lua',
  'Data/Gems.lua',
  'Data/Essence.lua',
  'Data/Misc.lua',
  'TreeData/1_0/tree.json',
  ...BASE_FILES.map((name) => `Data/Bases/${name}.lua`),
  ...SKILL_FILES.map((name) => `Data/Skills/${name}.lua`),
];

const args = process.argv.slice(2);
const sourceArgIndex = args.indexOf('--source');
const localSource = sourceArgIndex >= 0 ? path.resolve(args[sourceArgIndex + 1] || '') : null;

function cachePath(rel) {
  return path.join(CACHE_DIR, rel.replace(/\//g, path.sep));
}

async function ensureFiles() {
  const missing = REQUIRED_FILES.filter((rel) => {
    if (localSource) return !fs.existsSync(path.join(localSource, rel.replace(/\//g, path.sep)));
    return !fs.existsSync(cachePath(rel));
  });
  if (localSource && missing.length) {
    throw new Error(`В --source не найдены файлы: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? '…' : ''}`);
  }
  if (localSource) return;
  for (const rel of missing) {
    const dest = cachePath(rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    process.stdout.write(`Скачиваем ${rel}… `);
    const res = await fetch(`${RAW_BASE}/${rel}`);
    if (!res.ok) throw new Error(`Не удалось скачать ${rel}: HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(dest, buf);
    console.log(`${(buf.length / 1024).toFixed(0)} КБ`);
  }
}

function readSource(rel) {
  const file = localSource ? path.join(localSource, rel.replace(/\//g, path.sep)) : cachePath(rel);
  return fs.readFileSync(file, 'utf8');
}

function parseLua(rel) {
  return parseLuaModule(readSource(rel));
}

function arrKeys(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value.map(String);
  return Object.keys(value);
}

function writeJson(name, value) {
  const file = path.join(OUT_DIR, name);
  fs.writeFileSync(file, JSON.stringify(value), 'utf8');
  const kb = (fs.statSync(file).size / 1024).toFixed(0);
  console.log(`  → ${name}: ${kb} КБ`);
}

// ─────────────────────────── Базы предметов ───────────────────────────

const KEEP_BASE_TYPES = new Set([
  'Amulet', 'Belt', 'Ring', 'Body Armour', 'Helmet', 'Gloves', 'Boots', 'Quiver',
  'Bow', 'Crossbow', 'Claw', 'Dagger', 'Flail', 'One Hand Axe', 'One Hand Mace', 'One Hand Sword',
  'Quarterstaff', 'Sceptre', 'Spear', 'Staff', 'Two Hand Axe', 'Two Hand Mace', 'Two Hand Sword', 'Wand',
  'Buckler', 'Crest Shield', 'Focus', 'Targe', 'Tower Shield', 'Talisman',
]);

function buildBases() {
  const bases = {};
  for (const name of BASE_FILES) {
    const parsed = parseLua(`Data/Bases/${name}.lua`);
    const table = parsed.itemBases || parsed[Object.keys(parsed)[0]] || {};
    Object.assign(bases, table);
  }
  const out = [];
  for (const [id, base] of Object.entries(bases)) {
    if (!base || typeof base !== 'object' || !base.name || !base.type) continue;
    if (base.hidden) continue;
    if (!KEEP_BASE_TYPES.has(base.type)) continue;
    const req = base.req && typeof base.req === 'object' && !Array.isArray(base.req) ? base.req : {};
    const entry = {
      id,
      name: base.name,
      type: base.type,
      tags: arrKeys(base.tags).filter((tag) => base.tags[tag]),
      req: { level: Number(req.level) || 0, str: Number(req.str) || 0, dex: Number(req.dex) || 0, int: Number(req.int) || 0 },
    };
    if (base.subType) entry.subType = base.subType;
    if (base.implicit) entry.implicit = base.implicit;
    if (base.quality) entry.quality = base.quality;
    if (base.socketLimit) entry.sockets = base.socketLimit;
    if (base.armour && typeof base.armour === 'object') {
      const armour = {};
      for (const key of ['Armour', 'Evasion', 'EnergyShield', 'Ward', 'BlockChance', 'MovementPenalty']) {
        if (base.armour[key] != null) armour[key] = base.armour[key];
      }
      if (Object.keys(armour).length) entry.armour = armour;
    }
    if (base.weapon && typeof base.weapon === 'object') {
      const weapon = {};
      for (const key of ['PhysicalMin', 'PhysicalMax', 'FireMin', 'FireMax', 'ColdMin', 'ColdMax', 'LightningMin', 'LightningMax', 'ChaosMin', 'ChaosMax', 'CritChanceBase', 'AttackRateBase', 'ReloadTimeBase', 'Range']) {
        if (base.weapon[key] != null) weapon[key] = base.weapon[key];
      }
      if (Object.keys(weapon).length) entry.weapon = weapon;
    }
    if (base.spirit) entry.spirit = Number(base.spirit) || 0;
    if (base.flask) entry.flask = true;
    out.push(entry);
  }
  out.sort((a, b) => a.type.localeCompare(b.type) || a.req.level - b.req.level || a.name.localeCompare(b.name));
  return out;
}

// ─────────────────────────── Моды предметов ───────────────────────────

function readModFile(rel, out, options = {}) {
  const raw = parseLua(rel);
  for (const [id, mod] of Object.entries(raw)) {
    if (!mod || typeof mod !== 'object') continue;
    if (options.prefix && !id.startsWith(options.prefix)) continue;
    const rawType = mod.type === 'Prefix' ? 'p' : mod.type === 'Suffix' ? 's' : mod.type === 'Corrupted' ? 'c' : null;
    // Моды без типа (например, особые моды эссенций) включаются только при явном options.keepUntyped.
    const type = rawType || (options.keepUntyped ? 'e' : null);
    if (!type) continue;
    const lines = [];
    for (let i = 1; i <= 6; i++) {
      const text = mod[String(i)];
      if (typeof text === 'string' && text.trim()) lines.push(text.trim());
    }
    if (!lines.length) continue;
    const weights = {};
    const keys = arrKeys(mod.weightKey);
    const vals = Array.isArray(mod.weightVal) ? mod.weightVal : [];
    for (let i = 0; i < keys.length; i++) {
      const w = Number(vals[i]) || 0;
      if (w > 0) weights[keys[i]] = w;
    }
    const entry = {
      t: type,
      affix: mod.affix || '',
      l: lines,
      lv: Number(mod.level) || 0,
      g: mod.group || id,
      w: weights,
    };
    const tags = arrKeys(mod.modTags);
    if (tags.length) entry.tags = tags;
    out[id] = entry;
  }
}

function buildMods() {
  const out = {};
  readModFile('Data/ModItem.lua', out);
  readModFile('Data/ModCorrupted.lua', out);
  // Особые моды эссенций (EssenceDisplay*, EssenceGrantedPassive) лежат в ModItemExclusive и не имеют типа.
  readModFile('Data/ModItemExclusive.lua', out, { prefix: 'Essence', keepUntyped: true });
  return out;
}

// ─────────────────────────── Эссенции ───────────────────────────

function buildEssences() {
  const raw = parseLua('Data/Essence.lua');
  const out = [];
  for (const [id, ess] of Object.entries(raw)) {
    if (!ess || typeof ess !== 'object' || !ess.name) continue;
    const mods = {};
    for (const [itemType, modId] of Object.entries(ess.mods || {})) {
      mods[itemType] = modId;
    }
    let tier = 'normal';
    if (/^Lesser Essence/i.test(ess.name)) tier = 'lesser';
    else if (/^Greater Essence/i.test(ess.name)) tier = 'greater';
    else if (/^Perfect Essence/i.test(ess.name)) tier = 'perfect';
    else if (/^Essence/i.test(ess.name)) tier = 'normal';
    else continue;
    out.push({ id, name: ess.name, kind: ess.type || '', tier, tierLevel: Number(ess.tierLevel) || 0, mods });
  }
  const order = { lesser: 0, normal: 1, greater: 2, perfect: 3 };
  out.sort((a, b) => order[a.tier] - order[b.tier] || a.kind.localeCompare(b.kind));
  return out;
}

// ─────────────────────────── Умения и поддержки ───────────────────────────

const DAMAGE_TYPES = { physical: 'p', fire: 'f', cold: 'c', lightning: 'l', chaos: 'x' };

function normalizeTypeRef(value) {
  if (value == null) return null;
  if (typeof value === 'string') {
    const m = /SkillType\.(\w+)/.exec(value);
    return m ? m[1].toLowerCase() : value.toLowerCase();
  }
  if (typeof value === 'object') {
    if (typeof value.__ref === 'string') return normalizeTypeRef(value.__ref);
    const keys = Object.keys(value);
    if (keys.length === 1 && /^\d+$/.test(keys[0])) return normalizeTypeRef(value[keys[0]]);
  }
  return null;
}

function numericStats(statSet) {
  const result = {};
  for (const pair of statSet.constantStats || []) {
    if (!Array.isArray(pair)) continue;
    const name = typeof pair[0] === 'string' ? pair[0] : pair[0]?.__ref;
    const value = Number(pair[1]);
    if (name && Number.isFinite(value)) result[name] = value;
  }
  const statNames = (statSet.stats || []).map((s) => (typeof s === 'string' ? s : null));
  const levelKeys = statSet.levels && typeof statSet.levels === 'object' ? Object.keys(statSet.levels) : [];
  const firstKey = levelKeys.sort((a, b) => Number(a) - Number(b))[0];
  const firstLevel = firstKey != null ? statSet.levels[firstKey] : null;
  if (firstLevel && typeof firstLevel === 'object') {
    statNames.forEach((name, index) => {
      const value = Number(firstLevel[String(index + 1)]);
      if (name && Number.isFinite(value)) result[name] = value;
    });
  }
  return result;
}

function buildSkills() {
  const gems = parseLua('Data/Gems.lua');
  const skills = {};
  for (const name of SKILL_FILES) {
    const parsed = parseLua(`Data/Skills/${name}.lua`);
    Object.assign(skills, parsed.skills || parsed[Object.keys(parsed)[0]] || {});
  }
  const active = [];
  const supports = [];
  for (const [gemId, gem] of Object.entries(gems)) {
    if (!gem || typeof gem !== 'object' || !gem.name) continue;
    const skillId = gem.grantedEffectId || gem.additionalGrantedEffectId1 || '';
    const skill = skills[skillId];
    const tags = arrKeys(gem.tags).filter((tag) => gem.tags[tag]);
    const req = { str: Number(gem.reqStr) || 0, dex: Number(gem.reqDex) || 0, int: Number(gem.reqInt) || 0 };
    if (gem.gemType === 'Support') {
      const statSet = skill?.statSets?.[1];
      const stats = statSet ? numericStats(statSet) : {};
      const entry = {
        id: gemId,
        name: gem.name,
        skillId,
        family: gem.gemFamily || '',
        tier: Number(gem.Tier) || 0,
        tags,
        reqTypes: (skill?.requireSkillTypes || []).map(normalizeTypeRef).filter(Boolean),
        excludeTypes: (skill?.excludeSkillTypes || []).map(normalizeTypeRef).filter(Boolean),
        description: String(gem.description || skill?.description || '').slice(0, 500),
        stats,
      };
      if (gem.weaponRequirements) entry.weaponRequirements = gem.weaponRequirements;
      supports.push(entry);
      continue;
    }
    if (!skill) continue;
    const statSet = skill.statSets?.[1];
    const statNames = (statSet?.stats || []).map((s) => (typeof s === 'string' ? s : null));
    const damageIndexes = [];
    statNames.forEach((name, index) => {
      const m = /^(spell|secondary)_(minimum|maximum)_base_(physical|fire|cold|lightning|chaos)_damage$/.exec(name || '');
      if (m) damageIndexes.push({ index, part: m[2] === 'minimum' ? 0 : 1, type: m[3], scope: m[1] });
    });
    const setLevels = statSet?.levels && typeof statSet.levels === 'object' ? statSet.levels : {};
    const topLevels = skill.levels && typeof skill.levels === 'object' ? skill.levels : {};
    const maxLevel = Math.max(Number(gem.naturalMaxLevel) || 20, ...Object.keys(topLevels).map(Number).filter(Number.isFinite), 1);
    const levels = [];
    let directDamage = false;
    let attackMultiplier = false;
    for (let level = 1; level <= Math.min(40, maxLevel); level++) {
      const top = topLevels[String(level)] && typeof topLevels[String(level)] === 'object' ? topLevels[String(level)] : {};
      const row = {};
      const reqLevel = Number(top.levelRequirement);
      if (Number.isFinite(reqLevel)) row.r = reqLevel;
      const crit = Number(top.critChance);
      if (Number.isFinite(crit)) row.c = crit;
      const mult = Number(top.baseMultiplier);
      if (Number.isFinite(mult)) {
        row.m = mult;
        if (mult > 0) attackMultiplier = true;
      }
      const apsMult = Number(top.attackSpeedMultiplier);
      if (Number.isFinite(apsMult)) row.a = apsMult;
      const cost = top.cost && typeof top.cost === 'object' ? top.cost : {};
      if (Number.isFinite(Number(cost.Mana))) row.mana = Number(cost.Mana);
      if (Number.isFinite(Number(cost.ManaPerMinute))) row.mpm = Number(cost.ManaPerMinute);
      const spirit = Number(top.spiritReservationFlat);
      if (Number.isFinite(spirit) && spirit > 0) row.s = spirit;
      const values = setLevels[String(level)];
      if (values && typeof values === 'object' && damageIndexes.length) {
        const d = {};
        for (const item of damageIndexes) {
          const raw = Number(values[String(item.index + 1)]);
          if (!Number.isFinite(raw)) continue;
          const key = DAMAGE_TYPES[item.type];
          if (!d[key]) d[key] = [0, 0];
          d[key][item.part] = raw;
        }
        const keys = Object.keys(d);
        if (keys.length) {
          row.d = d;
          directDamage = true;
        }
      }
      levels.push(row);
    }
    if (!levels.length) continue;
    const statNamesAll = (skill.statSets?.[1]?.stats || []).map((s) => (typeof s === 'string' ? s : ''));
    const dealsNoDamage = statNamesAll.includes('base_deal_no_damage');
    const isAttack = gem.gemType === 'Attack' || tags.includes('attack');
    const hasDamage = !dealsNoDamage && (directDamage || (isAttack && attackMultiplier));
    const kind = directDamage ? 'spell' : isAttack && attackMultiplier ? 'attack' : /Minion/i.test(gem.gemType || '') ? 'minion' : 'other';
    const skillTypeRefs = Object.keys(skill.skillTypes || {})
      .map((key) => key.replace(/^SkillType\./, '').replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase())
      .filter(Boolean);
    const allTags = [...new Set([...tags, ...skillTypeRefs])];
    const entry = {
      id: gemId,
      name: gem.name,
      skillId,
      gemType: gem.gemType || '',
      kind,
      tags: allTags,
      gemTags: tags,
      tagString: gem.tagString || '',
      req,
      tier: Number(gem.Tier) || 0,
      maxLevel: Math.min(40, maxLevel),
      naturalMaxLevel: Number(gem.naturalMaxLevel) || 20,
      hasDamage,
      levels,
    };
    if (gem.weaponRequirements) entry.weaponRequirements = gem.weaponRequirements;
    if (skill.castTime != null) entry.castTime = Number(skill.castTime) || 0;
    if (skill.description) entry.description = String(skill.description).slice(0, 400);
    active.push(entry);
  }
  active.sort((a, b) => Number(b.hasDamage) - Number(a.hasDamage) || a.name.localeCompare(b.name));
  supports.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return { active, supports };
}

// ─────────────────────────── Дерево пассивных умений ───────────────────────────

const NODE_FLAGS = { notable: 1, keystone: 2, attribute: 4, jewel: 8, ascendancyStart: 16, classStart: 32, image: 64, choice: 128 };

function buildTree(constants) {
  const tree = JSON.parse(readSource('TreeData/1_0/tree.json'));
  const orbitRadii = tree.constants.orbitRadii || [];
  const orbitAngles = tree.constants.orbitAnglesByOrbit || [];
  const groups = tree.groups || [];
  const nodeEntries = {};
  for (const [id, node] of Object.entries(tree.nodes || {})) {
    if (!node || typeof node !== 'object') continue;
    const stats = (node.stats || []).filter((s) => typeof s === 'string' && s.trim());
    let flags = 0;
    if (node.isNotable) flags |= NODE_FLAGS.notable;
    if (node.isKeystone) flags |= NODE_FLAGS.keystone;
    if (node.isAttribute) flags |= NODE_FLAGS.attribute;
    if (node.isJewelSocket) flags |= NODE_FLAGS.jewel;
    if (node.isAscendancyStart) flags |= NODE_FLAGS.ascendancyStart;
    if (node.classesStart) flags |= NODE_FLAGS.classStart;
    if (node.isOnlyImage && !stats.length && !node.isNotable && !node.isKeystone) flags |= NODE_FLAGS.image;
    if (node.isMultipleChoiceOption) flags |= NODE_FLAGS.choice;
    // В выгрузке PoB node.group — 1-based индекс в массиве groups (в Lua массивы с 1).
    const group = groups[Number(node.group) - 1] || {};
    const orbit = Number(node.orbit) || 0;
    const absOrbit = Math.abs(orbit);
    const radius = absOrbit < orbitRadii.length ? orbitRadii[absOrbit] : 0;
    const angles = absOrbit < orbitAngles.length ? orbitAngles[absOrbit] : [0];
    const angle = angles[Number(node.orbitIndex)] || 0;
    // Та же формула, что в PoB2 (PassiveTree.lua): x = gx + sin(angle)·r, y = gy − cos(angle)·r.
    const x = Math.round(((Number(group.x) || 0) + Math.sin(angle) * radius) * 10) / 10;
    const y = Math.round(((Number(group.y) || 0) - Math.cos(angle) * radius) * 10) / 10;
    // В PoB связи обычно односторонние (ребро лежит только у одного узла) и несут orbit —
    // знак и номер орбиты для отрисовки дуги. Для связности графа c симметризуется в build-lab,
    // а co (параллельно c) нужен рендереру, чтобы рисовать все рёбра и дуги как в PoB/игре.
    const connections = (node.connections || [])
      .map((conn) => ({ to: Number(conn.id), orbit: Number(conn.orbit) || 0 }))
      .filter((conn) => Number.isFinite(conn.to));
    const entry = {
      i: Number(id),
      n: node.name || '',
      s: stats,
      c: connections.map((conn) => conn.to),
      co: connections.map((conn) => conn.orbit),
      gx: Math.round((Number(group.x) || 0) * 100) / 100,
      gy: Math.round((Number(group.y) || 0) * 100) / 100,
      x,
      y,
      f: flags,
    };
    if (node.ascendancyName) entry.a = node.ascendancyName;
    if (node.classesStart) entry.cs = node.classesStart.filter((name) => typeof name === 'string');
    if (node.options && node.options.length) {
      entry.o = node.options
        .filter((opt) => opt && Array.isArray(opt.stats))
        .map((opt) => ({ n: opt.name || '', s: opt.stats.filter((s) => typeof s === 'string') }));
    }
    if (node.isFreeAllocate) entry.free = 1;
    if (node.isMultipleChoice && !node.options) entry.mc = 1;
    nodeEntries[id] = entry;
  }

  // Классы и восхождения: стартовый узел класса и восхождения.
  // В данных PoB у каждого восхождения есть узел-старт (isAscendancyStart + ascendancyName).
  const ascStartByName = new Map();
  for (const node of Object.values(nodeEntries)) {
    if (node.f & NODE_FLAGS.ascendancyStart && node.a) ascStartByName.set(node.a, node.i);
  }
  const classes = (tree.classes || []).map((cls) => {
    const start = Object.values(nodeEntries).find((node) => Array.isArray(node.cs) && node.cs.includes(cls.name));
    const seen = new Set();
    const ascendancies = [];
    for (const asc of cls.ascendancies || []) {
      if (!asc?.id || !asc?.name || seen.has(asc.id)) continue;
      if (!ascStartByName.has(asc.name)) continue; // восхождение без собственных узлов (например, ещё не добавленное в дерево)
      seen.add(asc.id);
      ascendancies.push({ id: asc.id, name: asc.name, startNode: ascStartByName.get(asc.name) });
    }
    return {
      id: cls.name,
      str: Number(cls.base_str) || 0,
      dex: Number(cls.base_dex) || 0,
      int: Number(cls.base_int) || 0,
      startNode: start ? start.i : null,
      ascendancies,
    };
  });
  // Порядок классов — как в дереве PoB (сила → ловкость → интеллект → гибриды).
  const integerIds = Object.fromEntries((tree.classes || []).map((c) => [c.name, c.integerId]));
  classes.sort((a, b) => (integerIds[a.id] ?? 99) - (integerIds[b.id] ?? 99));
  const xs = Object.values(nodeEntries).map((n) => n.x);
  const ys = Object.values(nodeEntries).map((n) => n.y);
  return {
    version: String(tree.tree || '1_0'),
    bounds: { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) },
    classes,
    constants: {
      orbitRadii,
      skillsPerOrbit: tree.constants.skillsPerOrbit,
      characterAttributes: tree.constants.characterAttributes,
      classIds: tree.constants.classes,
    },
    nodes: nodeEntries,
  };
}

function extractCharacterConstants() {
  const text = readSource('Data/Misc.lua');
  const block = /data\.characterConstants\s*=\s*\{([\s\S]*?)\n\}/.exec(text);
  const wanted = {
    life_per_level: 12,
    mana_per_level: 4,
    accuracy_rating_per_level: 6,
    base_evasion_rating: 7,
    base_critical_hit_damage_bonus: 100,
    base_maximum_all_resistances_cent: 75,
    character_inherent_mana_regeneration_rate_per_minute_percent: 240,
  };
  const found = {};
  if (block) {
    for (const line of block[1].split(/\r?\n/)) {
      const m = /^\s*\["([^"]+)"\]\s*=\s*(-?[\d.]+)/.exec(line);
      if (m) found[m[1]] = Number(m[2]);
    }
  }
  let monsterEvasion = [];
  const evasionMatch = /data\.monsterEvasionTable\s*=\s*\{([\s\S]*?)\}/.exec(text);
  if (evasionMatch) {
    monsterEvasion = evasionMatch[1]
      .split(',')
      .map((part) => Number(part.trim()))
      .filter((n) => Number.isFinite(n));
  }
  return {
    monsterEvasion,
    lifePerLevel: found.life_per_level ?? wanted.life_per_level,
    manaPerLevel: found.mana_per_level ?? wanted.mana_per_level,
    accuracyPerLevel: found.accuracy_rating_per_level ?? wanted.accuracy_rating_per_level,
    baseEvasionRating: found.base_evasion_rating ?? wanted.base_evasion_rating,
    baseCritBonus: found.base_critical_hit_damage_bonus ?? wanted.base_critical_hit_damage_bonus,
    maxResist: found['base_maximum_all_resistances_%'] ?? 75,
    manaRegenPercentPerMinute: found['character_inherent_mana_regeneration_rate_per_minute_%'] ?? 240,
    lifeLevelOffset: 16,
    manaLavelOffset: 30,
    strLifePerPoint: 2,
    intManaPerPoint: 2,
    dexAccuracyPerPoint: 6,
    defaultResistPenalty: -60,
  };
}

async function main() {
  await ensureFiles();
  fs.mkdirSync(OUT_DIR, { recursive: true });
  console.log('Сборка игровых данных из Path of Building Community (PoE2)…');
  const bases = buildBases();
  console.log(`Базы: ${bases.length}`);
  writeJson('craft-bases.json', bases);
  const mods = buildMods();
  console.log(`Моды: ${Object.keys(mods).length}`);
  writeJson('craft-mods.json', mods);
  const essences = buildEssences();
  console.log(`Эссенции: ${essences.length}`);
  writeJson('craft-essences.json', essences);
  const skills = buildSkills();
  console.log(`Активные умения: ${skills.active.length}, поддержки: ${skills.supports.length}`);
  writeJson('game-skills.json', skills);
  const character = extractCharacterConstants();
  const tree = buildTree(character);
  console.log(`Узлы дерева: ${Object.keys(tree.nodes).length}, классов: ${tree.classes.length}`);
  writeJson('game-tree.json', tree);
  writeJson('game-constants.json', {
    source: {
      name: 'Path of Building Community — Path of Building PoE2',
      url: 'https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2',
      commit: COMMIT,
      generatedAt: new Date().toISOString(),
    },
    character,
  });
  console.log('Готово.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
