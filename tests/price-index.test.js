'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { PriceIndex } = require('../src/core/price-index');
const aliases = require('../src/core/data/ru-aliases.json');
const { parseItemText } = require('../src/core/item-parser');

function exchangeQuote(id, name, primaryValue, extra = {}) {
  return {
    id: `x:Test:${id}`,
    apiId: id,
    kind: 'exchange',
    category: 'Currency',
    categoryLabel: 'Валюта',
    name,
    baseType: '',
    rarity: 'currency',
    detailsId: id,
    icon: 'https://assets.poe.ninja/icon.webp',
    primaryValue,
    volume: 100,
    listingCount: null,
    corrupted: false,
    trend: 1.5,
    ...extra,
  };
}

function uniqueQuote(id, name, baseType, primaryValue, extra = {}) {
  return {
    id: `u:Test:${id}`,
    kind: 'unique',
    category: 'UniqueWeapons',
    categoryLabel: 'Уникальное оружие',
    name,
    baseType,
    rarity: 'unique',
    detailsId: '',
    icon: 'https://web.poecdn.com/icon.png',
    primaryValue,
    volume: null,
    listingCount: 10,
    corrupted: false,
    trend: 5,
    ...extra,
  };
}

const snapshot = {
  rates: { exalted: 334.1, chaos: 25.33 },
  exchange: {
    Currency: {
      quotes: [
        exchangeQuote('divine', 'Divine Orb', 1, { volume: 252810 }),
        exchangeQuote('exalted', 'Exalted Orb', 0.002993),
        exchangeQuote('chaos', 'Chaos Orb', 0.03947),
        exchangeQuote('chance', 'Orb of Chance', 0.01172),
      ],
    },
    Runes: {
      quotes: [exchangeQuote('adept-rune', 'Adept Rune', 0.01084, { category: 'Runes', categoryLabel: 'Руны', volume: 0.53, trend: 102.7 })],
    },
  },
  stash: {
    UniqueWeapons: {
      quotes: [
        uniqueQuote(1, "Runeseeker's Call", 'Runic Fork', 240, { listingCount: 24 }),
        uniqueQuote(2, "Runeseeker's Call", 'Runemastered Runic Fork', 255.5, { listingCount: 12 }),
      ],
    },
    UniqueAccessories: {
      quotes: [
        uniqueQuote(3, 'Headhunter', 'Heavy Belt', 382, { category: 'UniqueAccessories', categoryLabel: 'Уникальные аксессуары', listingCount: 162, trend: 36.4 }),
      ],
    },
  },
};

const index = new PriceIndex(snapshot, aliases);
const parse = (lines) => {
  const result = parseItemText(lines.join('\n'));
  assert.equal(result.ok, true);
  return result.item;
};

test('находит валюту по английскому названию и считает эквиваленты', () => {
  const result = index.lookup(parse(['Item Class: Stackable Currency', 'Rarity: Currency', 'Divine Orb', '--------', 'Stack Size: 1/10']));
  assert.equal(result.found, true);
  assert.equal(result.quote.name, 'Divine Orb');
  assert.equal(result.quote.divineValue, 1);
  assert.ok(Math.abs(result.quote.exaltedValue - 334.1) < 1e-9);
  assert.ok(Math.abs(result.quote.chaosValue - 25.33) < 1e-9);
  assert.equal(result.match, 'exact');
});

test('находит валюту и руну по русскому названию из буфера обмена', () => {
  const divine = index.lookup(parse(['Класс предмета: Стопка валюты', 'Редкость: Валюта', 'Божественная сфера', '--------', 'Размер стопки: 3 / 10']));
  assert.equal(divine.found, true);
  assert.equal(divine.quote.name, 'Divine Orb');
  assert.equal(divine.match, 'localized');
  assert.equal(divine.quote.displayNameRu, 'Божественная сфера');

  const rune = index.lookup(parse(['Класс предмета: Руны', 'Редкость: Валюта', 'Руна искусности', '--------', 'Размер стопки: 4 / 20']));
  assert.equal(rune.found, true);
  assert.equal(rune.quote.name, 'Adept Rune');
  assert.equal(rune.quote.categoryLabel, 'Руны');
  assert.ok(Math.abs(rune.quote.exaltedValue - 0.01084 * 334.1) < 1e-9);
});

test('находит русского уникального персонажа без английских названий в клиенте', () => {
  const item = parse(['Класс предмета: Пояса', 'Редкость: Уникальный', 'Охотник за головами', 'Тяжёлый ремень', '--------', 'Уровень предмета: 78']);
  const result = index.lookup(item);
  assert.equal(result.found, true);
  assert.equal(result.quote.name, 'Headhunter');
  assert.equal(result.match, 'localized');
  assert.equal(result.variantUncertain, false);
  assert.equal(result.quote.listingCount, 162);
  assert.equal(result.quote.displayNameRu, 'Охотник за головами');
});

test('уникальные предметы с одинаковым именем различаются по базовому типу', () => {
  const upgraded = index.lookup(parse(['Item Class: Wands', 'Rarity: Unique', "Runeseeker's Call", 'Runemastered Runic Fork', '--------', 'Item Level: 82']));
  assert.equal(upgraded.found, true);
  assert.equal(upgraded.quote.baseType, 'Runemastered Runic Fork');
  assert.equal(upgraded.quote.primaryValue, 255.5);
  assert.equal(upgraded.variantUncertain, false);
  assert.equal(upgraded.match, 'name+base');

  const regular = index.lookup(parse(['Item Class: Wands', 'Rarity: Unique', "Runeseeker's Call", 'Runic Fork', '--------', 'Item Level: 82']));
  assert.equal(regular.quote.baseType, 'Runic Fork');
  assert.equal(regular.quote.primaryValue, 240);
  assert.equal(regular.variantUncertain, false);
});

test('русский ввод для уникали с несколькими базами выбирает самый ликвидный вариант и помечает неопределённость', () => {
  const result = index.lookup(parse(['Класс предмета: Жезлы', 'Редкость: Уникальный', 'Клич искателя рун', 'Руническая вилка', '--------', 'Уровень предмета: 78']));
  assert.equal(result.found, true);
  assert.equal(result.quote.name, "Runeseeker's Call");
  assert.equal(result.quote.baseType, 'Runic Fork');
  assert.equal(result.variantUncertain, true);
  assert.equal(result.match, 'localized-name');
  assert.equal(result.alternatives.length, 1);
  assert.equal(result.alternatives[0].baseType, 'Runemastered Runic Fork');
});

test('при наличии осквернённой версии выбирается соответствующая цена', () => {
  const custom = {
    rates: { exalted: 100, chaos: 10 },
    exchange: {},
    stash: {
      UniqueWeapons: {
        quotes: [
          uniqueQuote(10, 'Test Unique', 'Test Base', 10, { corrupted: false, listingCount: 50 }),
          uniqueQuote(11, 'Test Unique', 'Test Base', 7, { corrupted: true, listingCount: 3 }),
        ],
      },
    },
  };
  const idx = new PriceIndex(custom, { exchange: {}, unique: {}, ru: {} });
  const normal = idx.lookup(parse(['Item Class: Wands', 'Rarity: Unique', 'Test Unique', 'Test Base', '--------', 'Item Level: 80']));
  const corrupted = idx.lookup(parse(['Item Class: Wands', 'Rarity: Unique', 'Test Unique', 'Test Base', '--------', 'Corrupted']));
  assert.equal(normal.quote.primaryValue, 10);
  assert.equal(normal.quote.corrupted, false);
  assert.equal(corrupted.quote.primaryValue, 7);
  assert.equal(corrupted.quote.corrupted, true);
  assert.equal(corrupted.variantUncertain, false);
});

test('редкий предмет с именем уникального не получает уникальную цену', () => {
  const result = index.lookup(parse(['Item Class: Belts', 'Rarity: Rare', 'Headhunter', 'Heavy Belt', '--------', 'Item Level: 80']));
  assert.equal(result.found, false);
  assert.equal(result.reason, 'unsupported_rarity');
});

test('честно различает причины отсутствия цены', () => {
  const magic = index.lookup(parse(['Item Class: Wands', 'Rarity: Magic', 'Sturdy Test Wand', '--------', 'Item Level: 40']));
  assert.equal(magic.found, false);
  assert.equal(magic.reason, 'unsupported_rarity');

  const missingUnique = index.lookup(parse(['Item Class: Belts', 'Rarity: Unique', 'Unknown Unique', 'Heavy Belt', '--------', 'Item Level: 80']));
  assert.equal(missingUnique.found, false);
  assert.equal(missingUnique.reason, 'unique_not_found');

  const unknownCurrency = index.lookup(parse(['Item Class: Stackable Currency', 'Rarity: Currency', 'Orb of Imaginary Things', '--------', 'Stack Size: 1/10']));
  assert.equal(unknownCurrency.found, false);
  assert.equal(unknownCurrency.reason, 'not_found');

  const unknownRussian = index.lookup(parse(['Класс предмета: Стопка валюты', 'Редкость: Валюта', 'Неведомая сфера', '--------', 'Размер стопки: 1 / 10']));
  assert.equal(unknownRussian.found, false);
  assert.equal(unknownRussian.reason, 'untranslated');
  assert.equal(unknownRussian.englishName, undefined);
});

test('поиск работает по русским и английским названиям и базовым типам', () => {
  assert.equal(index.search('divine')[0].name, 'Divine Orb');
  assert.equal(index.search('DIVINE ORB')[0].name, 'Divine Orb');
  const ru = index.search('сфера');
  assert.ok(ru.some((q) => q.name === 'Divine Orb'));
  assert.ok(ru.some((q) => q.name === 'Chaos Orb'));
  assert.equal(index.search('руна искусности')[0].name, 'Adept Rune');
  assert.equal(index.search('headhunter')[0].name, 'Headhunter');
  assert.equal(index.search('ремень').some((q) => q.name === 'Headhunter'), true);
  assert.equal(index.search('лук').some((q) => q.name === 'Headhunter'), false);
  assert.deepEqual(index.search(''), []);
  assert.equal(index.search('divine', 1).length, 1);
  // Апострофы разных видов не мешают поиску.
  assert.equal(index.search('runeseeker’s call').length, 2);
});

test('Featured возвращает только существующие в индексе популярные предметы', () => {
  const featured = index.getFeatured(12);
  assert.deepEqual(featured.map((q) => q.name), ['Divine Orb', 'Exalted Orb', 'Chaos Orb', 'Headhunter']);
  assert.deepEqual(index.getCategoryCounts().map((c) => c.label).sort(), ['Валюта', 'Руны', 'Уникальные аксессуары', 'Уникальное оружие'].sort());
});

test('пустой снимок не падает и возвращает пустые результаты', () => {
  const empty = new PriceIndex(null, aliases);
  assert.deepEqual(empty.quotes, []);
  assert.deepEqual(empty.search('Divine'), []);
  assert.deepEqual(empty.getFeatured(), []);
  const lookup = empty.lookup(parse(['Item Class: Currency', 'Rarity: Currency', 'Divine Orb', '--------', 'Stack Size: 1/10']));
  assert.equal(lookup.found, false);
});

test('таблица русских названий покрывает все категории текущего каталога', () => {
  assert.ok(aliases._meta.ruNames > 950);
  assert.equal(aliases._meta.stats['exchange:Currency'], '53/53');
  assert.equal(aliases._meta.stats['exchange:Runes'], '144/144');
  assert.equal(aliases._meta.stats['unique:UniqueArmours'], '447/447');
  for (const [category, stat] of Object.entries(aliases._meta.stats)) {
    const [have, total] = stat.split('/').map(Number);
    assert.equal(have, total, `${category}: ${stat}`);
  }
});

test('неогранённые камни: английское и русское название, множественная форма и уровень', () => {
  const uncutSnapshot = {
    rates: { exalted: 361.9, chaos: 13.49 },
    exchange: {
      UncutGems: {
        quotes: [
          exchangeQuote('uncut-skill-gem-level-5', 'Uncut Skill Gem (Level 5)', 0.02, {
            apiId: 'uncut-skill-gem-level-5',
            detailsId: 'uncut-skill-gem-level-5',
            category: 'UncutGems',
            categoryLabel: 'Неогранённые камни',
          }),
        ],
      },
    },
    stash: {},
  };
  const idx = new PriceIndex(uncutSnapshot, aliases);
  const en = idx.lookup(parse(['Item Class: Uncut Gems', 'Rarity: Currency', 'Uncut Skill Gem (Level 5)', '--------', 'Stack Size: 3/10']));
  assert.equal(en.found, true);
  assert.equal(en.quote.name, 'Uncut Skill Gem (Level 5)');
  assert.equal(en.quote.categoryLabel, 'Неогранённые камни');
  assert.equal(en.match, 'exact');

  const ru = idx.lookup(parse(['Класс предмета: Неогранённые камни', 'Редкость: Валюта', 'Неогранённый камень умения (уровень 5)', '--------', 'Размер стопки: 3 / 10']));
  assert.equal(ru.found, true);
  assert.equal(ru.quote.name, 'Uncut Skill Gem (Level 5)');
  assert.equal(ru.match, 'localized');
  assert.equal(ru.quote.displayNameRu, 'Неогранённый камень умения (уровень 5)');

  // Вариант без ё и во множественном числе тоже распознаётся шаблоном.
  const plural = idx.lookup(parse(['Класс предмета: Неогранённые камни', 'Редкость: Валюта', 'Неограненный камень умений (уровень 5)', '--------', 'Размер стопки: 1 / 10']));
  assert.equal(plural.found, true);
  assert.equal(plural.quote.name, 'Uncut Skill Gem (Level 5)');
});

test('неопознанный уникальный предмет: кандидаты по базе и диапазон цен', () => {
  const unidSnapshot = {
    rates: { exalted: 100, chaos: 10 },
    exchange: {},
    stash: {
      UniqueAccessories: {
        quotes: [
          uniqueQuote(1, 'Headhunter', 'Heavy Belt', 382, { listingCount: 162 }),
          uniqueQuote(2, 'Mageblood', 'Heavy Belt', 500, { listingCount: 40 }),
          uniqueQuote(3, 'Ingenuity', 'Utility Belt', 0.01, { listingCount: 500 }),
        ],
      },
    },
  };
  const idx = new PriceIndex(unidSnapshot, { exchange: {}, unique: {}, ru: {} });
  const unid = idx.lookup(parse(['Item Class: Belts', 'Rarity: Unique', 'Heavy Belt', '--------', 'Item Level: 80', '--------', 'Unidentified']));
  assert.equal(unid.found, false);
  assert.equal(unid.reason, 'unidentified_unique');
  assert.equal(unid.baseType, 'Heavy Belt');
  assert.equal(unid.candidates.length, 2);
  assert.equal(unid.candidates[0].name, 'Headhunter', 'сортировка по числу предложений');
  assert.equal(unid.candidates[1].name, 'Mageblood');
  assert.equal(unid.candidates[0].minDivineValue, 382);
  assert.equal(unid.candidates[1].maxDivineValue, 500);
  assert.deepEqual(unid.range, { min: 382, max: 500 });

  const known = idx.lookup(parse(['Item Class: Belts', 'Rarity: Unique', 'Headhunter', 'Heavy Belt', '--------', 'Item Level: 80']));
  assert.equal(known.found, true);
  assert.equal(known.quote.primaryValue, 382);

  const unknownBase = idx.lookup(parse(['Item Class: Belts', 'Rarity: Unique', 'Unknown Base', '--------', 'Item Level: 80', '--------', 'Unidentified']));
  assert.equal(unknownBase.found, false);
  assert.equal(unknownBase.reason, 'unique_not_found');
});
