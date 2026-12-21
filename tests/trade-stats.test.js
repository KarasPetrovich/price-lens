'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeStatText,
  normalizeCoreStatText,
  stripRollRanges,
  domainHintFromMetadata,
  parseDomainTag,
  extractModNumbers,
  buildStatCatalog,
  buildItemCatalog,
} = require('../src/core/trade-stats');
const { parseItemText } = require('../src/core/item-parser');

const STATS_EN = {
  result: [
    {
      id: 'pseudo',
      entries: [{ id: 'pseudo.pseudo_total_life', text: '+# total maximum Life', type: 'pseudo' }],
    },
    {
      id: 'explicit',
      entries: [
        { id: 'explicit.stat_life', text: '# to maximum Life', type: 'explicit' },
        { id: 'explicit.stat_cold', text: 'Adds # to # Cold Damage', type: 'explicit' },
        { id: 'explicit.stat_fire_res', text: '#% to Fire Resistance', type: 'explicit' },
        { id: 'explicit.stat_speed', text: '#% increased Attack Speed', type: 'explicit' },
        { id: 'explicit.stat_speed_local', text: '#% increased Attack Speed (Local)', type: 'explicit' },
        { id: 'explicit.stat_es', text: '# to maximum Energy Shield', type: 'explicit' },
        { id: 'explicit.stat_es_local', text: '# to maximum Energy Shield (Local)', type: 'explicit' },
        { id: 'explicit.stat_accuracy', text: '# to Accuracy Rating', type: 'explicit' },
        { id: 'explicit.stat_accuracy_local', text: '# to Accuracy Rating (Local)', type: 'explicit' },
        { id: 'explicit.stat_block', text: '#% increased Block chance', type: 'explicit' },
        { id: 'explicit.stat_block_local', text: '#% increased Block chance (Local)', type: 'explicit' },
        { id: 'explicit.stat_culling', text: 'Culling Strike', type: 'explicit' },
      ],
    },
    {
      id: 'implicit',
      entries: [
        { id: 'implicit.stat_implicit_res', text: '#% to Cold Resistance', type: 'implicit' },
        { id: 'implicit.stat_life', text: '# to maximum Life', type: 'implicit' },
      ],
    },
    {
      id: 'rune',
      entries: [{ id: 'rune.stat_life', text: '# to maximum Life', type: 'augment' }],
    },
    {
      id: 'fractured',
      entries: [{ id: 'fractured.stat_life', text: '# to maximum Life', type: 'fractured' }],
    },
  ],
};

const STATS_RU = {
  result: [
    {
      id: 'explicit',
      entries: [
        { id: 'explicit.stat_life', text: '# к максимуму здоровья', type: 'explicit' },
        { id: 'explicit.stat_cold', text: 'Добавляет от # до # урона от холода', type: 'explicit' },
        { id: 'explicit.stat_speed_local', text: '#% повышение скорости атаки (На предмете)', type: 'explicit' },
        { id: 'explicit.stat_speed', text: '#% повышение скорости атаки', type: 'explicit' },
        { id: 'explicit.stat_es_local', text: '# к максимуму энергетического щита (На предмете)', type: 'explicit' },
      ],
    },
  ],
};

const ITEMS_EN = {
  result: [
    {
      id: 'weapon',
      entries: [{ type: 'Dualstring Bow' }, { type: 'Wand' }, { type: 'Test Bow' }],
    },
    {
      id: 'armour',
      entries: [{ type: 'Body Armour' }, { type: 'Gloves' }, { type: 'Shield' }, { type: 'Quiver' }],
    },
  ],
};

const ITEMS_RU = {
  result: [
    {
      id: 'weapon',
      entries: [{ type: 'Звенящий посох' }, { type: 'Спаренный лук' }],
    },
    {
      id: 'armour',
      entries: [{ type: 'Кольчужный жилет' }],
    },
  ],
};

test('normalizeStatText сравнивает шаблоны, знаки, числа и разметку Trade2', () => {
  assert.equal(normalizeStatText('+30 to maximum Life'), '# to maximum life');
  assert.equal(normalizeStatText('# to maximum Life'), '# to maximum life');
  assert.equal(normalizeStatText('Adds 7 to 11 [Cold|Cold] Damage'), 'adds # to # cold damage');
  assert.equal(normalizeStatText('−12% к сопротивлению огню'), '#% к сопротивлению огню');
  assert.equal(normalizeStatText('+15% increased Attack Speed\n'), '#% increased attack speed');
  assert.equal(normalizeStatText('Дарует 5 маны за каждого убитого врага'), 'дарует # маны за каждого убитого врага');
  assert.equal(normalizeCoreStatText('# to maximum Energy Shield (Local)'), '# to maximum energy shield');
  assert.equal(normalizeCoreStatText('# к максимуму энергетического щита (На предмете)'), '# к максимуму энергетического щита');
});

test('stripRollRanges убирает диапазоны роллов расширенного копирования PoE 2', () => {
  assert.equal(
    stripRollRanges('Добавляет от 13(9-13) до 21(14-22) урона от холода'),
    'Добавляет от 13 до 21 урона от холода'
  );
  assert.equal(stripRollRanges('65(65-84)% увеличение физического урона'), '65% увеличение физического урона');
  assert.equal(stripRollRanges('+51(41-60) к меткости'), '+51 к меткости');
  assert.equal(stripRollRanges('Adds 1 to 6(6-10) Lightning Damage'), 'Adds 1 to 6 Lightning Damage');
  assert.equal(stripRollRanges('15% увеличение радиуса обзора'), '15% увеличение радиуса обзора');
  assert.equal(normalizeStatText('Добавляет от 13(9-13) до 21(14-22) урона от холода'), normalizeStatText('Добавляет от # до # урона от холода'));
  assert.equal(normalizeStatText('65(65-84)% увеличение физического урона'), normalizeStatText('65% увеличение физического урона'));
  assert.deepEqual(extractModNumbers('Добавляет от 13(9-13) до 21(14-22) урона от холода'), [13, 21]);
  assert.deepEqual(extractModNumbers('+51(41-60) к меткости'), [51]);
});

test('domainHintFromMetadata распознаёт домен из служебной строки расширенного копирования', () => {
  assert.equal(domainHintFromMetadata('{ Очернённое Префикс "Гнетущий" (Уровень: 6) — Урон, Физический, Атака }'), 'desecrated');
  assert.equal(domainHintFromMetadata('{ Desecrated Prefix "X" (Tier: 1) — Damage }'), 'desecrated');
  assert.equal(domainHintFromMetadata('{ Fractured Suffix "Y" (Tier: 2) }'), 'fractured');
  assert.equal(domainHintFromMetadata('{ Crafted Prefix "Z" }'), 'crafted');
  assert.equal(domainHintFromMetadata('{ Enchanted Suffix }'), 'enchant');
  assert.equal(domainHintFromMetadata('{ Rune Prefix }'), 'rune');
  assert.equal(domainHintFromMetadata('{ Префикс "Покалывающий" (Уровень: 10) — Урон }'), 'explicit');
  assert.equal(domainHintFromMetadata('{ Суффикс "мангуста" (Уровень: 8) — Характеристика }'), 'explicit');
  assert.equal(domainHintFromMetadata('обычная строка'), null);
});

test('parseDomainTag снимает доменные пометки расширенного копирования', () => {
  assert.deepEqual(parseDomainTag('15% increased Attack Speed (rune)'), {
    text: '15% increased Attack Speed',
    domainHint: 'rune',
    domainTags: ['rune'],
  });
  const fractured = parseDomainTag('+30 to maximum Life (implicit) (fractured)');
  assert.equal(fractured.text, '+30 to maximum Life');
  assert.equal(fractured.domainHint, 'fractured');
  const local = parseDomainTag('+120 to maximum Energy Shield (Local)');
  assert.equal(local.domainHint, null);
  assert.equal(local.text, '+120 to maximum Energy Shield (Local)');
});

test('extractModNumbers поддерживает диапазоны, проценты и минус', () => {
  assert.deepEqual(extractModNumbers('Adds 7 to 11 Cold Damage'), [7, 11]);
  assert.deepEqual(extractModNumbers('Добавляет от 7 до 11 урона от холода'), [7, 11]);
  assert.deepEqual(extractModNumbers('25% increased Attack Speed (rune)'), [25]);
  assert.deepEqual(extractModNumbers('−12% to Fire Resistance'), [-12]);
  assert.deepEqual(extractModNumbers('+0.5 Life Regeneration per second'), [0.5]);
  assert.deepEqual(extractModNumbers('Culling Strike'), []);
});

test('каталог статов сопоставляет английские и русские строки с id Trade2', () => {
  const en = buildStatCatalog(STATS_EN);
  const ru = buildStatCatalog(STATS_RU);
  assert.equal(en.matchLine('+30 to maximum Life').id, 'explicit.stat_life');
  assert.equal(en.matchLine('+30 to maximum Life (implicit)').id, 'implicit.stat_life');
  assert.equal(en.matchLine('+30 to maximum Life (rune)').id, 'rune.stat_life');
  assert.equal(en.matchLine('+30 to maximum Life (fractured)').id, 'fractured.stat_life');
  assert.equal(en.matchLine('Adds 7 to 11 Cold Damage').id, 'explicit.stat_cold');
  assert.equal(en.matchLine('Culling Strike').filterValue, undefined);
  assert.equal(en.matchLine('+30 total maximum Life'), null, 'pseudo-статы не подменяют реальный мод');
  assert.equal(ru.matchLine('+30 к максимуму здоровья').id, 'explicit.stat_life');
  assert.equal(ru.matchLine('Добавляет от 7 до 11 урона от холода').id, 'explicit.stat_cold');
  assert.equal(ru.matchLine('25% повышение скорости атаки (На предмете)', { itemCategory: 'weapon', itemClass: 'Посохи' }).id, 'explicit.stat_speed_local');
});

test('локальные и глобальные версии статов различаются по слоту', () => {
  const en = buildStatCatalog(STATS_EN);
  const weaponSpeed = en.matchLine('12% increased Attack Speed', { itemCategory: 'weapon', itemClass: 'Bows' });
  const glovesSpeed = en.matchLine('12% increased Attack Speed', { itemCategory: 'armour', itemClass: 'Gloves' });
  assert.equal(weaponSpeed.id, 'explicit.stat_speed_local');
  assert.equal(glovesSpeed.id, 'explicit.stat_speed');

  const bodyEs = en.matchLine('+120 to maximum Energy Shield', { itemCategory: 'armour', itemClass: 'Body Armour' });
  const quiverEs = en.matchLine('+120 to maximum Energy Shield', { itemCategory: 'armour', itemClass: 'Quiver' });
  const ringEs = en.matchLine('+120 to maximum Energy Shield', { itemCategory: 'accessory', itemClass: 'Rings' });
  assert.equal(bodyEs.id, 'explicit.stat_es_local');
  assert.equal(bodyEs.isLocal, true);
  assert.equal(quiverEs.id, 'explicit.stat_es');
  assert.equal(ringEs.id, 'explicit.stat_es');

  assert.equal(
    en.matchLine('18% increased Block chance', { itemCategory: 'armour', itemClass: 'Shield' }).id,
    'explicit.stat_block_local'
  );
  assert.equal(
    en.matchLine('18% increased Block chance', { itemCategory: 'armour', itemClass: 'Body Armour' }).id,
    'explicit.stat_block'
  );
  assert.equal(
    en.matchLine('+120 to Accuracy Rating', { itemCategory: 'weapon', itemClass: 'Bows' }).id,
    'explicit.stat_accuracy_local'
  );
  assert.equal(
    en.matchLine('+120 to Accuracy Rating', { itemCategory: 'armour', itemClass: 'Gloves' }).id,
    'explicit.stat_accuracy'
  );
});

test('каталог базовых типов находит базу внутри имени магического предмета', () => {
  const en = buildItemCatalog(ITEMS_EN);
  const ru = buildItemCatalog(ITEMS_RU);
  assert.deepEqual(en.exact('Dualstring Bow'), { type: 'Dualstring Bow', category: 'weapon' });
  assert.deepEqual(en.findBaseInName('Frostbound Dualstring Bow of Fire'), { type: 'Dualstring Bow', category: 'weapon' });
  assert.deepEqual(en.findBaseInName('Frostbound Wand'), { type: 'Wand', category: 'weapon' });
  assert.deepEqual(ru.findBaseInName('Синеватый Звенящий посох усвоения'), { type: 'Звенящий посох', category: 'weapon' });
  assert.equal(en.findBaseInName('Unknown Thing'), null);
});

test('парсер сохраняет структурированные строки модов без свойств и требований', () => {
  const parsed = parseItemText(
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
      'Adds 7 to 11 Cold Damage',
      '170% increased Physical Damage',
      '--------',
      'Corrupted',
    ].join('\n')
  );
  assert.equal(parsed.ok, true);
  assert.deepEqual(
    parsed.item.modLines.map((line) => line.text),
    ['Adds 7 to 11 Cold Damage', '170% increased Physical Damage']
  );
  assert.ok(parsed.item.modLines.every((line) => line.isLastSection === true));
});

test('парсер расширенного копирования прикрепляет метаданные к моду и не считает их модами', () => {
  const parsed = parseItemText(
    [
      'Класс предмета: Двуручные мечи',
      'Редкость: Редкий',
      'Вихревой свежеватель',
      'Изогнутый клинок',
      '--------',
      'Уровень предмета: 55',
      '--------',
      '{ Префикс "Покалывающий" (Уровень: 10) — Урон, Стихийный, Молния, Атака }',
      'Добавляет от 1 до 6(6-10) урона от молнии',
      '{ Очернённое Префикс "Гнетущий" (Уровень: 6) — Урон, Физический, Атака }',
      '65(65-84)% увеличение физического урона',
      '{ Суффикс "мангуста" (Уровень: 8) — Характеристика }',
      '+7(5-8) к ловкости',
    ].join('\n')
  );
  assert.equal(parsed.ok, true);
  assert.equal(parsed.item.modLines.length, 3);
  assert.equal(parsed.item.modLines[1].text, '65(65-84)% увеличение физического урона');
  assert.match(parsed.item.modLines[1].meta, /Очернённое/);
  assert.equal(parsed.item.modLines[2].meta, '{ Суффикс "мангуста" (Уровень: 8) — Характеристика }');
});
