'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseItemText, canonicalRarity } = require('../src/core/item-parser');

const EN_CURRENCY = [
  'Item Class: Stackable Currency',
  'Rarity: Currency',
  'Divine Orb',
  '--------',
  'Stack Size: 3/10',
  '--------',
  'Randomises the numeric values of the implicit modifiers of an item',
].join('\r\n');

const RU_CURRENCY = [
  'Класс предмета: Стопка валюты',
  'Редкость: Валюта',
  'Божественная сфера',
  '--------',
  'Размер стопки: 3 / 10',
  '--------',
  'Изменяет числовые значения свойств предмета',
].join('\n');

test('разбирает английскую валюту', () => {
  const result = parseItemText(EN_CURRENCY);
  assert.equal(result.ok, true);
  assert.equal(result.item.itemClass, 'Stackable Currency');
  assert.equal(result.item.rarity, 'currency');
  assert.equal(result.item.rarityLabelRu, 'Валюта');
  assert.equal(result.item.name, 'Divine Orb');
  assert.equal(result.item.baseType, 'Divine Orb');
  assert.equal(result.item.language, 'en');
  assert.deepEqual(result.item.stackSize, { value: 3, max: 10 });
  assert.equal(result.item.itemLevel, null);
});

test('разбирает русскую валюту', () => {
  const result = parseItemText(RU_CURRENCY);
  assert.equal(result.ok, true);
  assert.equal(result.item.itemClass, 'Стопка валюты');
  assert.equal(result.item.rarity, 'currency');
  assert.equal(result.item.name, 'Божественная сфера');
  assert.equal(result.item.baseType, 'Божественная сфера');
  assert.equal(result.item.language, 'ru');
  assert.deepEqual(result.item.stackSize, { value: 3, max: 10 });
});

test('разбирает русского уникального персонажа: имя, базу, уровень, осквернение', () => {
  const result = parseItemText(
    [
      'Класс предмета: Жезлы',
      'Редкость: Уникальный',
      'Клич искателя рун',
      'Руническая вилка',
      '--------',
      'Уровень предмета: 78',
      '--------',
      '+300 к максимуму рунического барьера',
      '--------',
      'Осквернённый',
    ].join('\n')
  );
  assert.equal(result.ok, true);
  assert.equal(result.item.rarity, 'unique');
  assert.equal(result.item.rarityLabelRu, 'Уникальный');
  assert.equal(result.item.name, 'Клич искателя рун');
  assert.equal(result.item.baseType, 'Руническая вилка');
  assert.equal(result.item.itemLevel, 78);
  assert.equal(result.item.corrupted, true);
  assert.equal(result.item.language, 'ru');
});

test('разбирает редкий предмет с качеством, гнёздами и свойствами', () => {
  const result = parseItemText(
    [
      'Item Class: Bows',
      'Rarity: Rare',
      'Honour Mark',
      'Dualstring Bow',
      '--------',
      'Quality: +20% (augmented)',
      'Physical Damage: 58-119 (augmented)',
      '--------',
      'Requirements:',
      'Level: 82, 178 Dex',
      '--------',
      'Sockets: S S',
      '--------',
      'Item Level: 82',
      '--------',
      '+2 to Level of all Bow Skills',
      '170% increased Physical Damage',
    ].join('\n')
  );
  assert.equal(result.ok, true);
  assert.equal(result.item.rarity, 'rare');
  assert.equal(result.item.rarityLabelRu, 'Редкий');
  assert.equal(result.item.name, 'Honour Mark');
  assert.equal(result.item.baseType, 'Dualstring Bow');
  assert.equal(result.item.quality, 20);
  assert.equal(result.item.itemLevel, 82);
  assert.equal(result.item.corrupted, false);
  assert.deepEqual(result.item.sockets, ['S', 'S']);
  assert.deepEqual(result.item.links, [1, 1]);
  assert.ok(result.item.mods.includes('+2 to Level of all Bow Skills'));
});

test('различает связанные и одиночные гнёзда', () => {
  const result = parseItemText(
    ['Item Class: Body Armours', 'Rarity: Rare', 'Test Wrap', 'Vaal Regalia', '--------', 'Sockets: S-S-S S', '--------', 'Item Level: 80'].join('\n')
  );
  assert.equal(result.ok, true);
  assert.deepEqual(result.item.sockets, ['S', 'S', 'S', 'S']);
  assert.deepEqual(result.item.links, [3, 1]);
});

test('распознаёт магический предмет и волшебный тип редкости', () => {
  const result = parseItemText(
    ['Класс предмета: Посохи', 'Редкость: Волшебный', 'Синеватый Звенящий посох усвоения', '--------', 'Качество: +12%', '--------', 'Уровень предмета: 84'].join('\n')
  );
  assert.equal(result.ok, true);
  assert.equal(result.item.rarity, 'magic');
  assert.equal(result.item.name, 'Синеватый Звенящий посох усвоения');
  assert.equal(result.item.baseType, result.item.name);
  assert.equal(result.item.quality, 12);
  assert.equal(result.item.itemLevel, 84);
});

test('распознаёт обычный предмет с одной строкой названия', () => {
  const parsed = parseItemText(
    ['Класс предмета: Нательные доспехи', 'Редкость: Обычный', 'Образцовый Дублёный плащ', '--------', 'Уклонение: 285', '--------', 'Уровень предмета: 80'].join('\n')
  );
  assert.equal(parsed.ok, true);
  assert.equal(parsed.item.rarity, 'normal');
  assert.equal(parsed.item.name, 'Образцовый Дублёный плащ');
  assert.equal(parsed.item.itemLevel, 80);
});

test('не принимает за предмет произвольный текст и пустой буфер', () => {
  for (const input of ['', '   ', null, undefined, 'просто текст', 'npx @deepseek-ai/dsh web']) {
    const result = parseItemText(input);
    assert.equal(result.ok, false);
    assert.ok(['EMPTY', 'NOT_AN_ITEM'].includes(result.error));
  }
  assert.equal(parseItemText('Rarity: Rare\nname\nbase').ok, false, 'без разделителя это не буфер предмета');
  assert.equal(parseItemText('Some text\nRarity: Rare\nname\nbase\n--------').ok, false);
  assert.equal(parseItemText('Rarity: Rare\n--------\n').ok, false, 'без названия');
  assert.equal(parseItemText('x'.repeat(70000)).ok, false);
});

test('canonicalRarity понимает английские и русские значения', () => {
  assert.equal(canonicalRarity('Unique'), 'unique');
  assert.equal(canonicalRarity('Уникальный'), 'unique');
  assert.equal(canonicalRarity('Rare'), 'rare');
  assert.equal(canonicalRarity('Волшебный'), 'magic');
  assert.equal(canonicalRarity('Currency'), 'currency');
  assert.equal(canonicalRarity('Валюта'), 'currency');
  assert.equal(canonicalRarity('Something new'), 'unknown');
});

test('извлекает DPS-свойства оружия: урон, скорость атаки, крит, качество и ilvl', () => {
  const result = parseItemText(
    [
      'Item Class: Bows',
      'Rarity: Rare',
      'Honour Mark',
      'Dualstring Bow',
      '--------',
      'Quality: +20% (augmented)',
      'Physical Damage: 58-119 (augmented)',
      'Elemental Damage: 10-20, 30-40 (augmented)',
      'Chaos Damage: 5-9',
      'Attacks per Second: 1.60 (augmented)',
      'Critical Strike Chance: 5.00% (augmented)',
      '--------',
      'Item Level: 82',
      '--------',
      '+2 to Level of all Bow Skills',
    ].join('\n')
  );
  assert.equal(result.ok, true);
  const item = result.item;
  assert.deepEqual(item.physicalDamage, { min: 58, max: 119 });
  assert.deepEqual(item.elementalDamage, { min: 40, max: 60 }, 'диапазоны стихий суммируются');
  assert.deepEqual(item.chaosDamage, { min: 5, max: 9 });
  assert.equal(item.attacksPerSecond, 1.6);
  assert.equal(item.criticalStrikeChance, 5);
  assert.equal(item.quality, 20);
  assert.equal(item.itemLevel, 82);
});

test('извлекает защиту: броню, уклонение, ЭЩ, рунический барьер и дух', () => {
  const result = parseItemText(
    [
      'Item Class: Body Armours',
      'Rarity: Rare',
      'Storm Wrap',
      'Vaal Regalia',
      '--------',
      'Quality: +20% (augmented)',
      'Armour: 1 234 (augmented)',
      'Evasion Rating: 456 (augmented)',
      'Energy Shield: 78',
      'Runic Ward: 12',
      'Spirit: 30',
      '--------',
      'Item Level: 80',
      '--------',
      '+120 to maximum Life',
    ].join('\n')
  );
  assert.equal(result.ok, true);
  const item = result.item;
  assert.equal(item.armour, 1234);
  assert.equal(item.evasion, 456);
  assert.equal(item.energyShield, 78);
  assert.equal(item.runicWard, 12);
  assert.equal(item.spirit, 30);
});

test('русские метки свойств: физический урон, стихии, скорость атаки, защита', () => {
  const result = parseItemText(
    [
      'Класс предмета: Луки',
      'Редкость: Редкий',
      'Метка бури',
      'Звенящий лук',
      '--------',
      'Качество: +20%',
      'Физический урон: 58-119 (усилено)',
      'Урон от стихий: 10-20, 30-40 (усилено)',
      'Атак в секунду: 1,60',
      'Шанс критического удара: 5.00%',
      '--------',
      'Броня: 123 (усилено)',
      'Уклонение: 456',
      'Энергетический щит: 78',
      'Рунический барьер: 12',
      'Дух: 30',
      '--------',
      'Уровень предмета: 82',
    ].join('\n')
  );
  assert.equal(result.ok, true);
  const item = result.item;
  assert.equal(item.language, 'ru');
  assert.deepEqual(item.physicalDamage, { min: 58, max: 119 });
  assert.deepEqual(item.elementalDamage, { min: 40, max: 60 });
  assert.equal(item.attacksPerSecond, 1.6, 'десятичная запятая');
  assert.equal(item.criticalStrikeChance, 5);
  assert.equal(item.armour, 123);
  assert.equal(item.evasion, 456);
  assert.equal(item.energyShield, 78);
  assert.equal(item.runicWard, 12);
  assert.equal(item.spirit, 30);
});

test('флаги состояний: unidentified, fractured, split, mirrored, sanctified, desecrated, twice corrupted', () => {
  const base = (status) => ['Item Class: Bows', 'Rarity: Rare', 'Test', 'Test Bow', '--------', 'Item Level: 80', '--------', '+80 to maximum Life', '--------', status].join('\n');
  const unid = parseItemText(base('Unidentified')).item;
  assert.equal(unid.unidentified, true);
  assert.equal(unid.corrupted, false);
  const fractured = parseItemText(base('Fractured Item')).item;
  assert.equal(fractured.fractured, true);
  assert.equal(fractured.split, false);
  const split = parseItemText(base('Split')).item;
  assert.equal(split.split, true);
  const mirrored = parseItemText(base('Mirrored')).item;
  assert.equal(mirrored.mirrored, true);
  const sanctified = parseItemText(base('Sanctified')).item;
  assert.equal(sanctified.sanctified, true);
  const desecrated = parseItemText(base('Desecrated')).item;
  assert.equal(desecrated.desecrated, true);
  const twice = parseItemText(base('Twice Corrupted')).item;
  assert.equal(twice.twiceCorrupted, true);
  assert.equal(twice.corrupted, true, 'дважды осквернённый предмет считается осквернённым');

  // Очернённый мод в расширенном копировании тоже выставляет флаг.
  const meta = parseItemText(
    [
      'Item Class: Bows',
      'Rarity: Rare',
      'Test',
      'Test Bow',
      '--------',
      '{ Очернённое Префикс "Гнетущий" (Уровень: 6) — Урон, Физический, Атака }',
      '65(65-84)% увеличение физического урона',
    ].join('\n')
  ).item;
  assert.equal(meta.desecrated, true);
  assert.equal(meta.fractured, false);
});
