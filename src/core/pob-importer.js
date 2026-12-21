'use strict';

const zlib = require('node:zlib');
const { XMLParser } = require('fast-xml-parser');

const MAX_CODE_CHARS = 3_000_000;
const MAX_XML_BYTES = 12 * 1024 * 1024;

class PobImportError extends Error {
  constructor(message, code = 'INVALID') {
    super(message);
    this.name = 'PobImportError';
    this.code = code;
  }
}

function arr(value) {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
}

function num(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function int(value, fallback = 0) {
  const n = num(value);
  return n == null ? fallback : Math.trunc(n);
}

function truthyAttr(value, fallback = true) {
  if (value == null) return fallback;
  if (typeof value === 'boolean') return value;
  return String(value).toLowerCase() === 'true';
}

/**
 * PoB2 Export Code — URL-safe или обычный base64 от zlib-сжатого XML.
 * Также принимает уже распакованный XML.
 */
function decodePobText(input) {
  if (typeof input !== 'string') throw new PobImportError('Нет текста для импорта.', 'EMPTY');
  let text = input.replace(/^\uFEFF/, '').trim();
  if (!text) throw new PobImportError('Вставьте код экспорта Path of Building 2 или XML сборки.', 'EMPTY');
  if (text.length > MAX_CODE_CHARS) throw new PobImportError('Слишком большой объём данных для импорта.', 'TOO_LARGE');
  if (/^https?:\/\//i.test(text)) {
    throw new PobImportError('Ссылки пока не загружаются напрямую. В PoB2 нажмите Export → Copy Code и вставьте сам код.', 'URL_NOT_SUPPORTED');
  }
  if (text.startsWith('<')) return text;
  if (/%[0-9A-Fa-f]{2}/.test(text)) {
    try {
      text = decodeURIComponent(text);
    } catch {
      throw new PobImportError('Не удалось декодировать URL-обёртку кода.', 'DECODE_FAILED');
    }
    if (text.trim().startsWith('<')) return text.trim();
    text = text.trim();
  }
  let normalized = text.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(normalized)) {
    throw new PobImportError('Это не похоже на код экспорта PoB2 или XML сборки.', 'DECODE_FAILED');
  }
  while (normalized.length % 4 !== 0) normalized += '=';
  try {
    const compressed = Buffer.from(normalized, 'base64');
    const inflated = zlib.inflateSync(compressed, { maxOutputLength: MAX_XML_BYTES });
    const xml = inflated.toString('utf8').replace(/^\uFEFF/, '');
    if (!xml.trimStart().startsWith('<')) throw new Error('not xml');
    return xml;
  } catch {
    throw new PobImportError('Не удалось распаковать код. Убедитесь, что это свежий Export Code из Path of Building 2 для PoE 2.', 'DECODE_FAILED');
  }
}

function compactXmlText(value) {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && typeof value['#text'] === 'string') return value['#text'];
  return String(value);
}

function parseItemRaw(raw) {
  const lines = compactXmlText(raw)
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const rarityIndex = lines.findIndex((line) => /^Rarity:\s*/i.test(line));
  if (rarityIndex < 0) return null;
  const rarityRaw = lines[rarityIndex].replace(/^Rarity:\s*/i, '').trim().toLowerCase();
  const rarity = ['normal', 'magic', 'rare', 'unique', 'relic', 'currency', 'gem'].includes(rarityRaw) ? rarityRaw : rarityRaw || 'unknown';
  const following = lines.slice(rarityIndex + 1);
  const name = following[0] || '';
  let baseType = name;
  if (following[1] && !following[1].includes(':')) baseType = following[1];
  let itemLevel = null;
  let quality = null;
  let sockets = 0;
  let implicits = 0;
  let corrupted = false;
  const runes = [];
  const metadata = [];
  for (const line of lines) {
    let m = /^Item Level:\s*(\d+)/i.exec(line);
    if (m) itemLevel = Number(m[1]);
    m = /^Quality:\s*\+?(\d+)%?/i.exec(line);
    if (m) quality = Number(m[1]);
    m = /^Sockets:\s*(.+)$/i.exec(line);
    if (m) sockets = (m[1].match(/[A-Za-z]/g) || []).length;
    m = /^Implicits:\s*(\d+)/i.exec(line);
    if (m) implicits = Number(m[1]);
    if (/^Runes?\s*:/i.test(line)) {
      runes.push(line.replace(/^Runes?\s*:\s*/i, '').trim());
    }
    if (/^Corrupted\b/i.test(line)) corrupted = true;
    if (/^(Item Level|Quality|Sockets|LevelReq|Unique ID|Implicits|Runes?|Corrupted|Limited to|Radius|Variant|Selected Variant|Requires|Note|Source|Split|Mirrored|History|Charm Slots|Rune Slots|Allocates|Enchant)/i.test(line)) {
      metadata.push(line);
    }
  }
  return { rarity, name, baseType, itemLevel, quality, sockets, runes, corrupted, implicits, metadata };
}

const SLOT_LABELS = {
  'Weapon 1': 'Оружие 1',
  'Weapon 2': 'Оружие 2',
  'Weapon 1 Swap': 'Оружие 1 · альтернативное',
  'Weapon 2 Swap': 'Оружие 2 · альтернативное',
  Helmet: 'Шлем',
  'Body Armour': 'Нагрудник',
  Gloves: 'Перчатки',
  Boots: 'Обувь',
  Amulet: 'Амулет',
  'Ring 1': 'Кольцо 1',
  'Ring 2': 'Кольцо 2',
  'Ring 3': 'Кольцо 3',
  Belt: 'Пояс',
  'Charm 1': 'Оберег 1',
  'Charm 2': 'Оберег 2',
  'Charm 3': 'Оберег 3',
  'Flask 1': 'Фляга 1',
  'Flask 2': 'Фляга 2',
  'Flask 3': 'Фляга 3',
  'Arm 1': 'Наруч 1',
  'Arm 2': 'Наруч 2',
  'Leg 1': 'Поножи 1',
  'Leg 2': 'Поножи 2',
};

function normalizePobXml(rawXml) {
  if (typeof rawXml !== 'string' || !rawXml.trim()) throw new PobImportError('Пустой XML сборки.', 'EMPTY');
  if (Buffer.byteLength(rawXml, 'utf8') > MAX_XML_BYTES) throw new PobImportError('XML сборки слишком большой.', 'TOO_LARGE');
  if (/<!DOCTYPE/i.test(rawXml)) throw new PobImportError('XML с DOCTYPE не поддерживается в целях безопасности.', 'UNSAFE_XML');
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '',
    textNodeName: '#text',
    trimValues: false,
    parseTagValue: false,
    parseAttributeValue: false,
    processEntities: true,
    allowBooleanAttributes: true,
  });
  let parsed;
  try {
    parsed = parser.parse(rawXml);
  } catch {
    throw new PobImportError('Не удалось разобрать XML сборки. Файл может быть повреждён.', 'BAD_XML');
  }
  if (parsed?.PathOfBuilding && !parsed?.PathOfBuilding2) {
    throw new PobImportError('Это сборка Path of Building 1. Нужен экспорт из Path of Building 2 для PoE 2.', 'WRONG_GAME');
  }
  const root = parsed?.PathOfBuilding2;
  if (!root || typeof root !== 'object') {
    throw new PobImportError('В данных нет корневого элемента PathOfBuilding2.', 'WRONG_GAME');
  }
  const build = root.Build && typeof root.Build === 'object' ? root.Build : {};
  const hasIdentity = Boolean(build.className || build.ascendClassName || build.level);
  if (!hasIdentity && !root.Skills) {
    throw new PobImportError('XML не похож на сборку Path of Building 2.', 'INVALID_STRUCTURE');
  }
  const stats = {};
  for (const entry of arr(build.PlayerStat)) {
    if (!entry || typeof entry !== 'object' || typeof entry.stat !== 'string') continue;
    const value = num(entry.value);
    if (value != null) stats[entry.stat] = value;
  }
  const dpsSkills = arr(build.FullDPSSkill)
    .map((entry) => ({ name: String(entry?.stat || '').trim(), value: num(entry?.value) }))
    .filter((entry) => entry.name && entry.value != null && entry.value > 0);

  const skillSets = arr(root.Skills?.SkillSet);
  const activeSkillSetId = int(root.Skills?.activeSkillSet, 1);
  const skillSet = skillSets.find((set) => int(set?.id, 1) === activeSkillSetId) || skillSets[0] || {};
  const rawGroups = arr(skillSet.Skill).filter((g) => g && typeof g === 'object' && !truthyAttr(g.removed, false));
  const groups = rawGroups.map((group, idx) => {
    const gems = arr(group.Gem)
      .filter((g) => g && typeof g === 'object')
      .map((gem) => ({
        nameSpec: String(gem.nameSpec || gem.skillId || '').trim(),
        level: int(gem.level, 1),
        quality: int(gem.quality, 0),
        enabled: truthyAttr(gem.enabled, true),
        gemId: String(gem.gemId || ''),
        skillId: String(gem.skillId || ''),
        corrupted: truthyAttr(gem.corrupted, false),
      }))
      .filter((g) => g.nameSpec);
    let mainIndex = int(group.mainActiveSkill, 0) - 1;
    if (mainIndex < 0 || mainIndex >= gems.length) mainIndex = 0;
    if (!gems[mainIndex]?.enabled) mainIndex = Math.max(0, gems.findIndex((g) => g.enabled));
    const enabled = truthyAttr(group.enabled ?? group.active, true);
    return {
      index: idx + 1,
      enabled,
      mainActiveSkill: int(group.mainActiveSkill, 0) || null,
      label: typeof group.label === 'string' ? group.label : '',
      slot: typeof group.slot === 'string' ? group.slot : '',
      gems,
      mainIndex,
    };
  });
  const wantedMain = int(build.mainSocketGroup, 0);
  let primaryGroup = groups.find((group) => group.index === wantedMain && group.enabled && group.gems.length);
  if (!primaryGroup) {
    primaryGroup = groups
      .filter((group) => group.enabled && group.gems.length)
      .sort((a, b) => b.gems.length - a.gems.length || (b.mainActiveSkill ? 1 : 0) - (a.mainActiveSkill ? 1 : 0))[0] || null;
  }
  const primaryGem = primaryGroup ? primaryGroup.gems[primaryGroup.mainIndex] : null;
  const primarySupports = primaryGroup ? primaryGroup.gems.filter((g, i) => i !== primaryGroup.mainIndex && g.enabled) : [];
  const skills = groups.map((group) => ({
    index: group.index,
    enabled: group.enabled,
    label: group.label,
    slot: group.slot,
    isPrimary: Boolean(primaryGroup && group.index === primaryGroup.index),
    main: group.gems[group.mainIndex]?.nameSpec || '',
    gems: group.gems,
  }));
  const primarySkill = primaryGem
    ? {
        groupId: primaryGroup.index,
        name: primaryGem.nameSpec,
        level: primaryGem.level,
        quality: primaryGem.quality,
        corrupted: primaryGem.corrupted,
        supportCount: primarySupports.length,
        supports: primarySupports.map((g) => g.nameSpec),
        totalGems: primaryGroup.gems.filter((g) => g.enabled).length,
      }
    : null;

  const items = {};
  for (const rawItem of arr(root.Items?.Item)) {
    if (!rawItem || typeof rawItem !== 'object') continue;
    const id = String(rawItem.id ?? '');
    if (!id) continue;
    const parsedItem = parseItemRaw(rawItem['#text'] ?? rawItem);
    if (parsedItem) items[id] = { id, ...parsedItem };
  }
  const itemSets = arr(root.Items?.ItemSet);
  const activeItemSetId = int(root.Items?.activeItemSet, 1);
  const itemSet = itemSets.find((set) => int(set?.id, 1) === activeItemSetId) || itemSets[0] || {};
  const slots = [];
  for (const slot of arr(itemSet.Slot)) {
    if (!slot || typeof slot !== 'object') continue;
    const itemId = String(slot.itemId ?? '0');
    if (!itemId || itemId === '0') continue;
    if (slot.active != null && !truthyAttr(slot.active, true)) continue;
    const item = items[itemId];
    if (!item) continue;
    slots.push({
      slot: String(slot.name || ''),
      label: SLOT_LABELS[slot.name] || String(slot.name || 'Слот'),
      itemId,
      rarity: item.rarity,
      name: item.name,
      baseType: item.baseType,
      itemLevel: item.itemLevel,
      quality: item.quality,
      sockets: item.sockets,
      runes: item.runes,
      corrupted: item.corrupted,
    });
  }
  const specs = arr(root.Tree?.Spec);
  const activeSpecId = int(root.Tree?.activeSpec, 1);
  const spec = specs.find((s) => int(s?.id, 1) === activeSpecId) || specs[0] || {};
  const allocatedNodes = String(spec.nodes || '').split(',').map((s) => s.trim()).filter(Boolean);
  const socketedJewels = arr(spec.Sockets?.Socket).filter((s) => s && String(s.itemId || '0') !== '0').length;

  return {
    schema: 1,
    format: 'pob2',
    targetVersion: String(build.targetVersion || '').trim(),
    treeVersion: String(spec.treeVersion || '').trim(),
    level: Math.max(1, Math.min(100, int(build.level, 1))),
    className: String(build.className || '').trim(),
    ascendClassName: String(build.ascendClassName || '').trim(),
    stats,
    dpsSkills,
    primarySkill,
    skills,
    items,
    slots,
    tree: { allocatedNodes: allocatedNodes.length, treeVersion: String(spec.treeVersion || '').trim(), socketedJewels },
    summary: {
      enabledGroups: skills.filter((g) => g.enabled).length,
      equippedSlots: slots.length,
      rareOrUniqueItems: Object.values(items).filter((item) => ['rare', 'unique'].includes(item.rarity)).length,
    },
  };
}

/**
 * Главная точка входа импорта: код экспорта PoB2, URL-encoded код или XML.
 */
function importPobText(input) {
  const xml = decodePobText(input);
  const snapshot = normalizePobXml(xml);
  return { snapshot, xmlBytes: Buffer.byteLength(xml, 'utf8') };
}

module.exports = { PobImportError, decodePobText, normalizePobXml, importPobText, parseItemRaw, SLOT_LABELS, MAX_CODE_CHARS, MAX_XML_BYTES };
