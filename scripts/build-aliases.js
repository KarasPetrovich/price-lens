'use strict';

/**
 * Сборка офлайн-таблицы русских названий для сопоставления с англоязычными
 * котировками poe.ninja.
 *
 * Источники:
 *   - английские названия предметов: публичный API poe.ninja (текущая лига);
 *   - русские названия: страницы poe2db.tw/ru (официальная русская локализация).
 *
 * Скрипт запускается только разработчиком при обновлении игры. Готовый
 * компактный JSON кладётся в src/core/data/ru-aliases.json и работает офлайн.
 *
 * Использование:
 *   node scripts/build-aliases.js <папка с сохранёнными HTML poe2db>
 */

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { slugKey, nameKey, cleanLine } = require('../src/core/text');
const {
  EXCHANGE_CATEGORIES,
  UNIQUE_CATEGORIES,
  createPoeNinjaProvider,
} = require('../src/core/providers/poe-ninja');

const htmlDir = process.argv[2];
const outputPath = path.join(__dirname, '..', 'src', 'core', 'data', 'ru-aliases.json');
const catalogCache = path.join(os.tmpdir(), 'price-lens-catalog-en.json');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function decodeEntities(text) {
  return String(text)
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;|&#x27;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)));
}

function stripTags(html) {
  return decodeEntities(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

async function loadEnglishCatalog() {
  if (fs.existsSync(catalogCache)) {
    try {
      return JSON.parse(fs.readFileSync(catalogCache, 'utf8'));
    } catch {
      /* rebuild */
    }
  }
  const provider = createPoeNinjaProvider({ retries: 3, retryDelayMs: 1500 });
  const leagues = await provider.fetchLeagues();
  if (!leagues.length) throw new Error('poe.ninja не вернул лиги');
  const league = leagues[0].id;
  const exchange = {};
  const uniques = {};
  for (const meta of EXCHANGE_CATEGORIES) {
    const data = await provider.fetchExchange(meta.type, league);
    exchange[meta.type] = (data.items || []).map((item) => item.name).filter(Boolean);
    console.log(`EN exchange ${meta.type}: ${exchange[meta.type].length}`);
    await sleep(250);
  }
  for (const meta of UNIQUE_CATEGORIES) {
    const data = await provider.fetchStash(meta.type, league);
    uniques[meta.type] = data.lines.filter((l) => l && l.name).map((l) => ({ name: l.name, baseType: l.baseType || '' }));
    console.log(`EN stash ${meta.type}: ${uniques[meta.type].length}`);
    await sleep(250);
  }
  const result = { league, generatedAt: new Date().toISOString(), exchange, uniques };
  fs.writeFileSync(catalogCache, JSON.stringify(result));
  return result;
}

function parsePoe2Db(dir) {
  // slugKey -> русское название (обменные предметы)
  const exchangeRu = new Map();
  // slugKey -> { name, baseType } (уникальные предметы)
  const uniqueRu = new Map();
  for (const fileName of fs.readdirSync(dir)) {
    if (!fileName.endsWith('.html') || fileName.startsWith('probe-404')) continue;
    const html = fs.readFileSync(path.join(dir, fileName), 'utf8');
    const links = html.matchAll(/<a\b[^>]*href="([^"\/#][^"]*)"[^>]*>([\s\S]*?)<\/a>/g);
    for (const match of links) {
      const slug = decodeURIComponent(match[1]);
      const text = stripTags(match[2]);
      if (!text || !/[А-Яа-яЁё]/.test(text)) continue;
      if (/^https?:/i.test(match[1]) || /\s\/\s*\d+\s*$/.test(text)) continue;
      if (/\bCalc\b/.test(text)) continue;
      const key = slugKey(slug);
      if (key && !exchangeRu.has(key)) exchangeRu.set(key, text);
    }
    const uniqueSpans = html.matchAll(
      /href="\/ru\/([^"\/]+)"[^>]*>\s*<span class="uniqueName">([\s\S]*?)<\/span>\s*<span class="uniqueTypeLine">([\s\S]*?)<\/span>/g
    );
    for (const match of uniqueSpans) {
      const key = slugKey(decodeURIComponent(match[1]));
      if (!key) continue;
      const name = cleanLine(decodeEntities(match[2].replace(/<[^>]+>/g, '')));
      const baseType = cleanLine(decodeEntities(match[3].replace(/<[^>]+>/g, '')));
      if (name) uniqueRu.set(key, { name, baseType });
    }
  }
  return { exchangeRu, uniqueRu };
}

async function fetchMissingExchange(names) {
  const cacheDir = path.join(os.tmpdir(), 'poe2db-ru-direct');
  fs.mkdirSync(cacheDir, { recursive: true });
  const result = new Map();
  let index = 0;
  for (const enName of names) {
    index++;
    const slug = enName
      .replace(/['’]/g, '')
      .replace(/&/g, 'and')
      .replace(/[^A-Za-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    const cachePath = path.join(cacheDir, `${slug}.html`);
    let html = '';
    if (fs.existsSync(cachePath)) {
      html = fs.readFileSync(cachePath, 'utf8');
    } else {
      try {
        const response = await fetch(`https://poe2db.tw/ru/${encodeURIComponent(slug)}`, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36' },
          signal: AbortSignal.timeout(20000),
        });
        if (response.ok) html = await response.text();
      } catch {
        html = '';
      }
      fs.writeFileSync(cachePath, html);
      await sleep(320);
    }
    const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? cleanLine(decodeEntities(titleMatch[1])) : '';
    if (!title || !title.includes('PoE2DB')) continue;
    const ruName = title.replace(/\s*[-–—]\s*PoE2DB.*$/i, '').trim();
    if (!ruName || !/[А-Яа-яЁё]/.test(ruName)) continue;
    // В <title> некоторые страницы добавляют уточнение после названия через
    // вертикальную черту. Берём часть до разделителя.
    const cleanName = ruName.split('|')[0].trim();
    if (cleanName) {
      result.set(slugKey(enName), cleanName);
      console.log(`  RU direct ${index}/${names.length}: ${enName} → ${cleanName}`);
    }
  }
  return result;
}

(async () => {
  if (!htmlDir || !fs.existsSync(htmlDir)) {
    console.error('Укажите папку с HTML-страницами poe2db.tw/ru');
    process.exit(2);
  }
  const [catalog, db] = [await loadEnglishCatalog(), parsePoe2Db(htmlDir)];
  const aliases = {
    _meta: {
      generatedAt: new Date().toISOString(),
      league: catalog.league,
      sources: ['https://poe.ninja/poe2/', 'https://poe2db.tw/ru/'],
      note: 'Офлайн-таблица соответствия русских названий английским. Названия принадлежат их правообладателям.',
    },
    exchange: {},
    unique: {},
    ru: {},
  };

  const stats = {};
  function addRu(ruName, enName, kind) {
    const key = nameKey(ruName);
    if (!key) return;
    const list = aliases.ru[key] || (aliases.ru[key] = []);
    if (!list.some((entry) => entry.en === enName && entry.kind === kind)) {
      list.push({ en: enName, kind });
    }
  }

  const missingExchange = [];
  const missingExchangeNames = [];
  for (const [type, names] of Object.entries(catalog.exchange)) {
    let matched = 0;
    for (const enName of names) {
      const ruName = db.exchangeRu.get(slugKey(enName));
      if (!ruName) {
        missingExchange.push(`${type}: ${enName}`);
        missingExchangeNames.push(enName);
        continue;
      }
      aliases.exchange[slugKey(enName)] = ruName;
      addRu(ruName, enName, 'exchange');
      matched++;
    }
    stats[`exchange:${type}`] = `${matched}/${names.length}`;
  }

  // Часть новых предметов отсутствует в сводных таблицах категорий, но имеет
  // собственную страницу с русским названием. Догружаем только недостающие.
  if (missingExchangeNames.length && !process.argv.includes('--no-direct')) {
    const uniqueMissing = [...new Set(missingExchangeNames)];
    console.log(`\nДогружаем ${uniqueMissing.length} отдельных страниц poe2db…`);
    const direct = await fetchMissingExchange(uniqueMissing);
    for (const [type, names] of Object.entries(catalog.exchange)) {
      let matched = 0;
      let missing = 0;
      for (const enName of names) {
        const ruName = aliases.exchange[slugKey(enName)] || direct.get(slugKey(enName));
        if (!ruName) {
          missing++;
          continue;
        }
        aliases.exchange[slugKey(enName)] = ruName;
        addRu(ruName, enName, 'exchange');
        matched++;
      }
      stats[`exchange:${type}`] = `${matched}/${names.length}`;
      if (missing) missingExchange.push(`[после догрузки] ${type}: осталось ${missing}`);
    }
  }

  // Несколько свежих предметов ещё не описаны на poe2db отдельной страницей.
  // Русские названия взяты из официальной локализации (poe2dictionary).
  for (let level = 13; level <= 20; level++) {
    const enName = `Thaumaturgic Flux (Level ${level})`;
    const ruName = `Чародейский расплав (Уровень ${level})`;
    aliases.exchange[slugKey(enName)] = ruName;
    addRu(ruName, enName, 'exchange');
  }
  const zarokhEn = "Zarokh's Reliquary Key: Against the Darkness";
  const zarokhRu = 'Ключ от Реликвария Зарока: Противление тьме';
  aliases.exchange[slugKey(zarokhEn)] = zarokhRu;
  addRu(zarokhRu, zarokhEn, 'exchange');
  // Неогранённые камни: poe.ninja отдаёт уровни отдельными позициями, а в
  // сводных таблицах poe2db их может не быть. Русские шаблоны взяты из
  // официального каталога Trade2 («Неогранённый камень умения (уровень N)»).
  const uncutTemplates = {
    Skill: 'Неогранённый камень умения',
    Support: 'Неогранённый камень поддержки',
    Spirit: 'Неогранённый камень духа',
  };
  for (const enName of catalog.exchange.UncutGems || []) {
    const match = /^Uncut (Skill|Support|Spirit) Gem \(Level (\d+)\)$/.exec(enName);
    if (!match) continue;
    const ruName = `${uncutTemplates[match[1]]} (уровень ${match[2]})`;
    aliases.exchange[slugKey(enName)] = ruName;
    addRu(ruName, enName, 'exchange');
  }
  // Пересчитываем итоговую статистику после ручных дополнений.
  for (const [type, names] of Object.entries(catalog.exchange)) {
    const matched = names.filter((enName) => Boolean(aliases.exchange[slugKey(enName)])).length;
    stats[`exchange:${type}`] = `${matched}/${names.length}`;
  }

  const missingUnique = [];
  for (const [type, rows] of Object.entries(catalog.uniques)) {
    let matched = 0;
    for (const row of rows) {
      const found = db.uniqueRu.get(slugKey(row.name));
      if (!found) {
        missingUnique.push(`${type}: ${row.name} / ${row.baseType}`);
        continue;
      }
      aliases.unique[slugKey(row.name)] = { name: found.name, baseType: found.baseType };
      addRu(found.name, row.name, 'unique');
      matched++;
    }
    stats[`unique:${type}`] = `${matched}/${rows.length}`;
  }

  const totalRu = Object.keys(aliases.ru).length;
  const ambiguous = Object.values(aliases.ru).filter((list) => list.length > 1);
  aliases._meta.stats = stats;
  aliases._meta.ruNames = totalRu;
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, JSON.stringify(aliases), 'utf8');
  console.log('\nCoverage:', stats);
  console.log(`Russian lookup keys: ${totalRu}; collisions: ${ambiguous.length}; bytes: ${fs.statSync(outputPath).size}`);
  if (missingExchange.length) console.log(`\nMissing exchange (${missingExchange.length}):\n` + missingExchange.join('\n'));
  if (missingUnique.length) console.log(`\nMissing unique (${missingUnique.length}):\n` + missingUnique.join('\n'));
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
