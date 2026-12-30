'use strict';

const { cleanLine, containsCyrillic } = require('./text');

const MAX_ITEM_TEXT_LENGTH = 60000;
const SEPARATOR = /^\s*-{6,}\s*$/;
const STATUS_LINE =
  /^(?:corrupted|оскверн[её]нн(?:ый|ая|ое)|осквернено|fractured item|split|mirrored|unidentified|identified|sanctified|desecrated|twice corrupted|фрагментированный предмет|расколотый предмет|раздел[её]нный предмет|отраж[её]нный предмет|неопознанный|опознанный|освящ[её]нн(?:ый|ая|ое)|освящено|очерн[её]нн(?:ый|ая|ое)|очернено|дважды оскверн[её]нн(?:ый|ая|ое)|дважды осквернено)$/i;

/**
 * Служебные строки блока свойств и требований всегда имеют вид "Метка: ..."
 * (Quality, Physical Damage, Level, Sockets, Note и т. п.). Строки модов
 * в буфере игры, как правило, двоеточий не содержат.
 */
function isPropertyLine(line) {
  if (!line) return true;
  if (STATUS_LINE.test(line)) return true;
  if (/:$/.test(line)) return true;
  return /^[A-Za-zА-Яа-яЁё][^:]{0,48}:\s+\S/.test(line);
}

// Метки, которые игра пишет в буфер обмена. Английский клиент — основной,
// русский поддержан для официальной локализации PoE 2.
const HEADER_LABELS = {
  itemClass: /^(?:item class|класс предмета)\s*:\s*(.+)$/i,
  rarity: /^(?:rarity|редкость)\s*:\s*(.+)$/i,
  itemLevel: /^(?:item level|уровень предмета)\s*:\s*(\d+)/i,
  quality: /^(?:quality|качество)\s*:\s*\+?(\d+)%/i,
  stackSize: /^(?:stack size|размер стопки|количество)\s*:\s*(\d+)(?:\s*\/\s*(\d+))?/i,
  sockets: /^(?:sockets|гн[её]зда)\s*:\s*(.+)$/i,
};

// Боевые и защитные свойства из блока характеристик предмета. Значения могут
// сопровождаться пометкой «(augmented)» / «(усилено)» — она отбрасывается.
const PROPERTY_LABELS = {
  physicalDamage: /^(?:physical damage|физический урон)\s*:\s*(.+)$/i,
  elementalDamage: /^(?:elemental damage|урон от стихий)\s*:\s*(.+)$/i,
  chaosDamage: /^(?:chaos damage|урон от хаоса)\s*:\s*(.+)$/i,
  attacksPerSecond: /^(?:attacks per second|атак(?:и)? в секунду)\s*:\s*(.+)$/i,
  criticalStrikeChance: /^(?:critical strike chance|шанс критического удара|критический шанс)\s*:\s*(.+)$/i,
  armour: /^(?:armour|броня)\s*:\s*(.+)$/i,
  evasion: /^(?:evasion rating|уклонение|рейтинг уклонения)\s*:\s*(.+)$/i,
  energyShield: /^(?:energy shield|энергетический щит)\s*:\s*(.+)$/i,
  runicWard: /^(?:runic ward|рунический барьер|руническая защита)\s*:\s*(.+)$/i,
  spirit: /^(?:spirit|дух)\s*:\s*(.+)$/i,
};

const RARITY_ALIASES = new Map([
  ['normal', 'normal'],
  ['обычный', 'normal'],
  ['magic', 'magic'],
  ['волшебный', 'magic'],
  ['rare', 'rare'],
  ['редкий', 'rare'],
  ['unique', 'unique'],
  ['уникальный', 'unique'],
  ['currency', 'currency'],
  ['валюта', 'currency'],
  ['gem', 'gem'],
  ['камень', 'gem'],
  ['divination card', 'divination card'],
  ['гадальная карта', 'divination card'],
  ['sanctum relic', 'relic'],
  ['реликвия', 'relic'],
]);

const RARITY_LABELS_RU = {
  normal: 'Обычный',
  magic: 'Волшебный',
  rare: 'Редкий',
  unique: 'Уникальный',
  currency: 'Валюта',
  gem: 'Камень',
  'divination card': 'Гадальная карта',
  relic: 'Реликвия',
  unknown: 'Предмет',
};

function canonicalRarity(raw) {
  const value = cleanLine(raw).toLowerCase();
  if (RARITY_ALIASES.has(value)) return RARITY_ALIASES.get(value);
  for (const [alias, canonical] of RARITY_ALIASES) {
    if (value.startsWith(alias + ' ')) return canonical;
  }
  return 'unknown';
}

function firstMatch(lines, pattern) {
  for (const line of lines) {
    const match = pattern.exec(line);
    if (match) return match;
  }
  return null;
}

/**
 * Число из строки свойства: «1,60» → 1.6, «1 234» → 1234, «5.00%» → 5.
 * Пометки вида «(augmented)» / «(усилено)» игнорируются.
 */
function parseDisplayNumber(raw) {
  if (raw == null) return null;
  const text = String(raw).replace(/\u00A0/g, ' ').replace(/\([^)]*\)/g, ' ').trim();
  const match = /^([0-9][0-9\s.,]*)/.exec(text);
  if (!match) return null;
  let number = match[1].trim();
  if (/^\d{1,3}(?: \d{3})+(?:[.,]\d+)?$/.test(number)) number = number.replace(/ /g, '').replace(',', '.');
  else if (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(number)) number = number.replace(/,/g, '');
  else number = number.replace(',', '.');
  const value = Number(number);
  return Number.isFinite(value) ? value : null;
}

/** Диапазоны урона: «58-119», «10-20, 30-40» → суммарные min/max. */
function parseDamageRanges(raw) {
  if (raw == null) return null;
  const text = String(raw).replace(/\u00A0/g, ' ').replace(/\([^)]*\)/g, ' ');
  const pairs = [...text.matchAll(/(\d+(?:[.,]\d+)?)\s*[-–—]\s*(\d+(?:[.,]\d+)?)/g)];
  if (pairs.length) {
    let min = 0;
    let max = 0;
    for (const pair of pairs) {
      const low = parseDisplayNumber(pair[1]);
      const high = parseDisplayNumber(pair[2]);
      if (low == null || high == null) continue;
      min += low;
      max += high;
    }
    if (min !== 0 || max !== 0) return { min: Math.min(min, max), max: Math.max(min, max) };
  }
  const single = parseDisplayNumber(text);
  return single == null ? null : { min: single, max: single };
}

function propertyValue(lines, pattern) {
  const match = firstMatch(lines, pattern);
  return match ? cleanLine(match[1]) : null;
}

/**
 * Разбирает обычный текст предмета, скопированный из Path of Exile 2
 * (Ctrl+C в игре). Не бросает исключений на не-предметах: возвращает
 * { ok: false, error }.
 */
function parseItemText(rawText) {
  if (typeof rawText !== 'string') {
    return { ok: false, error: 'EMPTY' };
  }
  let text = rawText.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (!text) return { ok: false, error: 'EMPTY' };
  if (text.length > MAX_ITEM_TEXT_LENGTH) return { ok: false, error: 'NOT_AN_ITEM' };

  // В некоторых сборках перед текстом встречаются служебные управляющие
  // последовательности. Убираем только явно непечатаемые символы в начале.
  text = text.replace(/^[\u0000-\u0008\u000B\u000C\u000E-\u001F]+/, '');
  const lines = text.split('\n').map((line) => cleanLine(line.replace(/\u0000/g, '')));

  let cursor = 0;
  while (cursor < lines.length && lines[cursor] === '') cursor++;
  // Первая строка заголовка обязательна: это защищает от случайного текста
  // из буфера обмена, в котором где-то ниже встречается слово Rarity.
  const first = lines[cursor] || '';
  if (!HEADER_LABELS.itemClass.test(first) && !HEADER_LABELS.rarity.test(first)) {
    return { ok: false, error: 'NOT_AN_ITEM' };
  }

  const header = [];
  let separatorIndex = -1;
  for (let i = cursor; i < lines.length; i++) {
    if (SEPARATOR.test(lines[i])) {
      separatorIndex = i;
      break;
    }
    header.push(lines[i]);
  }
  if (separatorIndex === -1) return { ok: false, error: 'NOT_AN_ITEM' };

  let itemClass = '';
  let rarityRaw = '';
  let rarityIndex = -1;
  for (let i = 0; i < header.length; i++) {
    const classMatch = HEADER_LABELS.itemClass.exec(header[i]);
    if (classMatch && !itemClass) itemClass = cleanLine(classMatch[1]);
    const rarityMatch = HEADER_LABELS.rarity.exec(header[i]);
    if (rarityMatch && rarityIndex === -1) {
      rarityRaw = cleanLine(rarityMatch[1]);
      rarityIndex = i;
    }
  }
  if (rarityIndex === -1) return { ok: false, error: 'NOT_AN_ITEM' };

  const nameLines = [];
  for (let i = rarityIndex + 1; i < header.length; i++) {
    const line = header[i];
    if (!line || HEADER_LABELS.itemClass.test(line) || HEADER_LABELS.rarity.test(line)) continue;
    nameLines.push(line);
  }
  if (nameLines.length === 0) return { ok: false, error: 'NOT_AN_ITEM' };

  let name = nameLines[0];
  let baseType = nameLines.length >= 2 ? nameLines[1] : nameLines[0];

  const bodyLines = lines.slice(separatorIndex + 1);
  const sections = [];
  let current = [];
  for (const line of bodyLines) {
    if (SEPARATOR.test(line)) {
      if (current.length) sections.push(current);
      current = [];
    } else if (line) {
      current.push(line);
    }
  }
  if (current.length) sections.push(current);
  const allLines = [...header, ...bodyLines.filter((line) => line && !SEPARATOR.test(line))];
  const modLines = [];
  sections.forEach((section, sectionIndex) => {
    let pendingMeta = null;
    for (const line of section) {
      // Расширенное копирование PoE 2 добавляет перед модом служебную
      // строку вида "{ Префикс ... }" или "{ Очернённое Префикс ... }".
      // Она не является модом, но помогает определить домен следующей строки.
      if (/^\{.*\}$/.test(line)) {
        pendingMeta = line;
        continue;
      }
      if (isPropertyLine(line)) continue;
      modLines.push({ text: line, sectionIndex, meta: pendingMeta });
      pendingMeta = null;
    }
  });
  const lastModSectionIndex = modLines.reduce((last, line) => Math.max(last, line.sectionIndex), -1);

  const itemLevelMatch = firstMatch(allLines, HEADER_LABELS.itemLevel);
  const qualityMatch = firstMatch(allLines, HEADER_LABELS.quality);
  const stackMatch = firstMatch(allLines, HEADER_LABELS.stackSize);
  const socketsMatch = firstMatch(allLines, HEADER_LABELS.sockets);

  const rarity = canonicalRarity(rarityRaw);
  const lineIs = (pattern) => allLines.some((line) => pattern.test(line.trim()));
  const twiceCorrupted = lineIs(/^(?:twice corrupted|дважды оскверн[её]нн(?:ый|ая|ое)|дважды осквернено)$/i);
  const corrupted = lineIs(/^(?:corrupted|оскверн[её]нн(?:ый|ая|ое)|осквернено)$/i) || twiceCorrupted;
  const unidentified = lineIs(/^(?:unidentified|неопознанный)$/i);
  const fractured = lineIs(/^(?:fractured item|фрагментированный предмет|расколотый предмет)$/i);
  const split = lineIs(/^(?:split|раздел[её]нный предмет)$/i);
  const mirrored = lineIs(/^(?:mirrored|отраж[её]нный предмет)$/i);
  const sanctified = lineIs(/^(?:sanctified|освящ[её]нн(?:ый|ая|ое)|освящено)$/i);
  const desecrated =
    lineIs(/^(?:desecrated|очерн[её]нн(?:ый|ая|ое)|очернено)$/i) ||
    allLines.some((line) => /^\{.*\}$/.test(line) && /(?:desecrated|очерн[её]н)/i.test(line)) ||
    modLines.some((line) => /(?:^|\s)\(desecrated\)|очерн[её]нн/i.test(line.text));

  const physicalDamage = parseDamageRanges(propertyValue(allLines, PROPERTY_LABELS.physicalDamage));
  const elementalDamage = parseDamageRanges(propertyValue(allLines, PROPERTY_LABELS.elementalDamage));
  const chaosDamage = parseDamageRanges(propertyValue(allLines, PROPERTY_LABELS.chaosDamage));
  const attacksPerSecond = parseDisplayNumber(propertyValue(allLines, PROPERTY_LABELS.attacksPerSecond));
  const criticalStrikeChance = parseDisplayNumber(propertyValue(allLines, PROPERTY_LABELS.criticalStrikeChance));
  const armour = parseDisplayNumber(propertyValue(allLines, PROPERTY_LABELS.armour));
  const evasion = parseDisplayNumber(propertyValue(allLines, PROPERTY_LABELS.evasion));
  const energyShield = parseDisplayNumber(propertyValue(allLines, PROPERTY_LABELS.energyShield));
  const runicWard = parseDisplayNumber(propertyValue(allLines, PROPERTY_LABELS.runicWard));
  const spirit = parseDisplayNumber(propertyValue(allLines, PROPERTY_LABELS.spirit));

  let sockets = [];
  let links = [];
  if (socketsMatch) {
    const socketPart = cleanLine(socketsMatch[1]);
    // «S-S-S S» — цепочка из трёх связанных гнёзд и одно отдельное.
    for (const group of socketPart.split(/\s+/).filter(Boolean)) {
      const parts = group
        .replace(/[^A-Za-zА-Яа-яЁё-]/g, '')
        .split('-')
        .filter(Boolean);
      for (const part of parts) {
        for (const char of part) sockets.push(char);
      }
      links.push(parts.reduce((sum, part) => sum + Array.from(part).length, 0));
    }
    links = links.filter((count) => count > 0);
  }

  // Некоторые предметы (например, самоцветы) не имеют отдельной строки
  // базового типа. Для них baseType совпадает с названием.
  if (rarity === 'normal' && nameLines.length === 1) baseType = name;
  // У уникальных предметов и редкого снаряжения в буфере всегда две строки:
  // имя и базовый тип. У валюты/камней — одна.

  const language = containsCyrillic(name) ? 'ru' : 'en';
  const rarityLabelRu = RARITY_LABELS_RU[rarity] || RARITY_LABELS_RU.unknown;

  return {
    ok: true,
    item: {
      itemClass,
      rarity,
      rarityRaw,
      rarityLabelRu,
      name,
      baseType,
      language,
      itemLevel: itemLevelMatch ? Number(itemLevelMatch[1]) : null,
      quality: qualityMatch ? Number(qualityMatch[1]) : null,
      stackSize: stackMatch
        ? { value: Number(stackMatch[1]), max: stackMatch[2] ? Number(stackMatch[2]) : null }
        : null,
      sockets,
      links,
      corrupted,
      unidentified,
      fractured,
      split,
      mirrored,
      sanctified,
      twiceCorrupted,
      desecrated,
      physicalDamage,
      elementalDamage,
      chaosDamage,
      attacksPerSecond,
      criticalStrikeChance,
      armour,
      evasion,
      energyShield,
      runicWard,
      spirit,
      sectionsCount: sections.length,
      mods: sections.slice(1).flat().filter((line) => !/^(?:requirements|требуется)\s*:/i.test(line)),
      modLines: modLines.map((line) => ({
        ...line,
        isLastSection: line.sectionIndex === lastModSectionIndex,
      })),
    },
  };
}

module.exports = { parseItemText, canonicalRarity, RARITY_LABELS_RU, HEADER_LABELS };
