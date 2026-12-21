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
