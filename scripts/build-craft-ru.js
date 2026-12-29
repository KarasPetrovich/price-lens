'use strict';

/**
 * Сборка русской локализации для «Конфигуратора крафта».
 *
 * Источники:
 *   - официальные русские названия валют, эссенций и знамений — из уже собранной таблицы
 *     src/core/data/ru-aliases.json (poe.ninja + poe2db.tw/ru);
 *   - официальные русские названия баз предметов — со страниц poe2db.tw/ru/<Base_Name>;
 *   - тексты модов, имплиситов и баз — машинный перевод (Google Translate, публичный endpoint gtx)
 *     с защитой диапазонов (min-max) плейсхолдерами ⟦n⟧ и глоссарием игровых терминов.
 *
 * Результат кэшируется в scripts/.cache/craft-ru/, поэтому повторный запуск быстрый
 * и не дёргает сеть без необходимости. Итог: src/core/data/craft-ru.json.
 *
 * Запуск: node scripts/build-craft-ru.js
 */

const fs = require('node:fs');
const path = require('node:path');

const DATA_DIR = path.join(__dirname, '..', 'src', 'core', 'data');
const CACHE_DIR = path.join(__dirname, '.cache', 'craft-ru');
const MT_CACHE = path.join(CACHE_DIR, 'mt-cache.json');
const BASE_CACHE = path.join(CACHE_DIR, 'bases-cache.json');
const OUTPUT = path.join(DATA_DIR, 'craft-ru.json');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const hasCyrillic = (s) => /[А-Яа-яЁё]/.test(String(s || ''));

// ─────────────────────────── кэш ───────────────────────────
function loadJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}
function saveJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value), 'utf8');
  fs.renameSync(tmp, file);
}

// ─────────────────────────── глоссарий ───────────────────────────
// В JavaScript \b не работает с кириллицей, поэтому границы слов задаём явными lookaround-проверками.
const WORD_START = '(?<![А-Яа-яЁёA-Za-z])';
const WORD_END = '(?![А-Яа-яЁёA-Za-z])';
function phrase(source, flags = 'gi') {
  const body = source.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  return new RegExp(`${WORD_START}${body}${WORD_END}`, flags);
}
const GLOSSARY = [
  // Заклинания / чары
  [phrase('скорость сотворения чар'), 'скорость сотворения заклинаний'],
  [phrase('скорости сотворения чар'), 'скорости сотворения заклинаний'],
  [phrase('урона от чар'), 'урона от заклинаний'],
  [phrase('урон от чар'), 'урон от заклинаний'],
  [phrase('урона чарами'), 'урона от заклинаний'],
  [phrase('к чарам'), 'к заклинаниям'],
  [phrase('чарами'), 'заклинаниями'],
  [phrase('чар'), 'заклинаний'],
  // Навыки (единообразие «навык» вместо «умение»)
  [phrase('умений'), 'навыков'],
  [phrase('умениями'), 'навыками'],
  [phrase('умениям'), 'навыкам'],
  [phrase('умениях'), 'навыках'],
  [phrase('умения'), 'навыки'],
  [phrase('умение'), 'навык'],
  [phrase('умении'), 'навыке'],
  // Фляги
  [phrase('настойки'), 'фляги'],
  [phrase('настоек'), 'фляг'],
  [phrase('настойкам'), 'флягам'],
  [phrase('настойками'), 'флягами'],
  [phrase('настойках'), 'флягах'],
  [phrase('настойке'), 'фляге'],
  [phrase('настойку'), 'флягу'],
  [phrase('настойка'), 'фляга'],
  [phrase('Флаконы', 'g'), 'Фляги'],
  [phrase('флаконы'), 'фляги'],
  [phrase('флакона'), 'фляги'],
  [phrase('флаконов'), 'фляг'],
  [phrase('флаконам'), 'флягам'],
  [phrase('флаконами'), 'флягами'],
  [phrase('флаконах'), 'флягах'],
  [phrase('флакону'), 'фляге'],
  [phrase('флаконе'), 'фляге'],
  [phrase('флакон'), 'фляга'],
  // Приспешники (Minion)
  [phrase('Миньоны', 'g'), 'Приспешники'],
  [phrase('Миньон-скелет-воин'), 'Приспешник-скелет-воин'],
  [phrase('миньонов'), 'приспешников'],
  [phrase('миньонами'), 'приспешниками'],
  [phrase('миньонам'), 'приспешникам'],
  [phrase('миньонах'), 'приспешниках'],
  [phrase('миньоны'), 'приспешники'],
  [phrase('миньона'), 'приспешника'],
  [phrase('миньоне'), 'приспешнике'],
  [phrase('миньону'), 'приспешнику'],
  [phrase('миньон'), 'приспешник'],
  // Обереги (Charm)
  [phrase('очарования'), 'оберега'],
  [phrase('очарование'), 'оберег'],
  [phrase('очарований'), 'оберегов'],
  [phrase('очарованиям'), 'оберегам'],
  [phrase('очарованиями'), 'оберегами'],
  // Точность (Accuracy)
  [phrase('меткости'), 'точности'],
  [phrase('меткостью'), 'точностью'],
  [phrase('меткость'), 'точность'],
  // Формулировки increased/reduced и Gain
  [phrase('повышение'), 'увеличение'],
  [phrase('снижение'), 'уменьшение'],
  [/^получите(?![А-Яа-яЁёA-Za-z])/i, 'Даёт'],
  [/^получайте(?![А-Яа-яЁёA-Za-z])/i, 'Даёт'],
  [phrase('превышающий'), 'превосходящий'],
  [phrase('превышающего'), 'превосходящего'],
  [phrase('превышающему'), 'превосходящему'],
  // Прочее
  [phrase('найденных предметов'), 'находимых предметов'],
  [phrase('скорость перезарядки'), 'скорость восстановления'],
  [phrase('скорости перезарядки'), 'скорости восстановления'],
  [phrase('перезарядки энергетического щита'), 'восстановления энергетического щита'],
  [phrase('Предоставляет навык:'), 'Даёт навык:'],
  [phrase('Дает навык:'), 'Даёт навык:'],
  [/Даёт навык: Уровень/g, 'Даёт навык: уровень'],
  [phrase('Размещённые камни'), 'Установленные камни'],
  [phrase('оскверненный'), 'осквернённый'],
  [phrase('оскверненная'), 'осквернённая'],
  [phrase('оскверненное'), 'осквернённое'],
  [phrase('оскверненные'), 'осквернённые'],
  [phrase('оскверненных'), 'осквернённых'],
  [phrase('оскверненными'), 'осквернёнными'],
  [phrase('Размещенные камни'), 'Установленные камни'],
  [/ к (Силе|Ловкости|Интеллекту|Духу|Броне|Уклонению)(?![А-Яа-яЁёA-Za-z])/g, (m, word) => ` к ${word.toLowerCase()}`],
  // Рунический барьер (Runic Ward)
  [phrase('Runic Ward'), 'рунический барьер'],
  [phrase('рунического варда'), 'рунического барьера'],
  [phrase('Рунического варда'), 'рунического барьера'],
  [phrase('рунического оберега'), 'рунического барьера'],
  [phrase('Рунического оберега'), 'рунического барьера'],
  [phrase('рунический оберег'), 'рунический барьер'],
  [phrase('Рунический оберег'), 'рунический барьер'],
  [phrase('руническим оберегом'), 'руническим барьером'],
  [phrase('руническому оберегу'), 'руническому барьеру'],
  // Глагольные формы
  [/^Похищать(?![А-Яа-яЁёA-Za-z])/i, 'Похищает'],
  [/^Восстановите(?![А-Яа-яЁёA-Za-z])/i, 'Восстанавливает'],
  [phrase('любого фляги'), 'любой фляги'],
];

// Ручные правки для строк, где машинный перевод искажает смысл игровых терминов.
const MOD_OVERRIDES = {
  '+1 Prefix Modifier allowed': '+1 к допустимому числу префиксов',
  '+2 Prefix Modifiers allowed': '+2 к допустимому числу префиксов',
  '-1 Prefix Modifier allowed': '−1 к допустимому числу префиксов',
  '-2 Prefix Modifiers allowed': '−2 к допустимому числу префиксов',
  '+1 Suffix Modifier allowed': '+1 к допустимому числу суффиксов',
  '+2 Suffix Modifiers allowed': '+2 к допустимому числу суффиксов',
  '-1 Suffix Modifier allowed': '−1 к допустимому числу суффиксов',
  '-2 Suffix Modifiers allowed': '−2 к допустимому числу суффиксов',
  'Grants Skill: Level (1-20)': 'Даёт навык: уровень (1-20)',
  'Grants Skill: Level (1-20) Bone Blast': 'Даёт навык: уровень (1-20) Костяной взрыв',
  '{variant:34}Grants Skill: Level (1-20) Iron Ward': '{variant:34}Даёт навык: уровень (1-20) Железный барьер',
  'Has (1-3) Charm Slot': 'Имеет (1-3) слота для оберегов',
  'Life Leech can Overflow maximum Life': 'Похищение жизни может превысить максимум здоровья',
  'Charms applied to you have (15-25)% increased Effect': 'Наложенные на вас обереги имеют на (15-25)% увеличенный эффект',
  'Charms gain (0.08-0.17) charges per Second': 'Обереги получают (0.08-0.17) заряда в секунду',
  'Charms gain (0.13-0.27) charges per Second': 'Обереги получают (0.13-0.27) заряда в секунду',
  'Recover (32-45) Runic Ward when a Charm is used': 'Восстанавливает (32-45) рунический барьер при использовании оберега',
};

function applyGlossary(text) {
  let out = String(text || '').trim();
  for (const [re, replacement] of GLOSSARY) out = out.replace(re, replacement);
  // Google иногда добавляет точку в конце — убираем, как в игровых подсказках.
  out = out.replace(/\s*\.\s*$/, '').trim();
  out = out.replace(/\s{2,}/g, ' ');
  return out;
}

// ─────────────────────────── перевод через Google gtx ───────────────────────────
let lastRequestAt = 0;
async function gtxRequest(text) {
  const minGap = 120;
  const wait = Math.max(0, lastRequestAt + minGap - Date.now());
  if (wait) await sleep(wait);
  lastRequestAt = Date.now();
  const body = new URLSearchParams({ client: 'gtx', sl: 'en', tl: 'ru', dt: 't', q: text }).toString();
  const res = await fetch('https://translate.googleapis.com/translate_a/single', {
    method: 'POST',
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Safari/537.36',
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
    },
    body,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (!Array.isArray(data?.[0])) throw new Error('bad response');
  return data[0].map((part) => (Array.isArray(part) ? part[0] : '')).join('');
}

function protectRanges(text) {
  const ranges = [];
  const protectedText = String(text).replace(/\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/g, (match) => {
    ranges.push(match);
    return `⟦${ranges.length - 1}⟧`;
  });
  return { protectedText, ranges };
}

function restoreRanges(text, ranges) {
  let restored = String(text);
  let ok = true;
  restored = restored.replace(/⟦\s*(\d+)\s*⟧/g, (match, index) => {
    const value = ranges[Number(index)];
    if (value == null) {
      ok = false;
      return match;
    }
    return value;
  });
  if (/[⟦⟧]/.test(restored)) ok = false;
  return { restored, ok };
}

function translateClean(text) {
  return applyGlossary(text);
}

async function translateSingle(source) {
  const { protectedText, ranges } = protectRanges(source);
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const translated = await gtxRequest(protectedText);
      const { restored, ok } = restoreRanges(translated, ranges);
      if (!ok) {
        lastError = new Error('потеряны плейсхолдеры диапазонов');
        continue;
      }
      const raw = restored.trim();
      if (!hasCyrillic(raw)) {
        lastError = new Error('нет кириллицы в переводе');
        continue;
      }
      return raw;
    } catch (error) {
      lastError = error;
      await sleep(500 * (attempt + 1));
    }
  }
  throw lastError || new Error('translate failed');
}

async function translateMany(sources, cache, label) {
  const missing = sources.filter((s) => !(s in cache));
  console.log(`[${label}] всего ${sources.length}, в кэше ${sources.length - missing.length}, перевести ${missing.length}`);
  const batchSize = 22;
  let done = 0;
  for (let i = 0; i < missing.length; i += batchSize) {
    const batch = missing.slice(i, i + batchSize);
    const protectedBatch = batch.map((s) => protectRanges(s));
    const joined = protectedBatch.map((p) => p.protectedText).join('\n');
    let results = null;
    try {
      const raw = await gtxRequest(joined);
      const parts = raw.split('\n').map((s) => s.trim()).filter((s, idx, arr) => !(s === '' && idx === arr.length - 1));
      if (parts.length === batch.length) results = parts;
    } catch (error) {
      console.warn(`  батч не переведён целиком (${error.message}), переводим построчно`);
    }
    for (let k = 0; k < batch.length; k++) {
      const source = batch[k];
      let value = null;
      if (results) {
        const { restored, ok } = restoreRanges(results[k], protectedBatch[k].ranges);
        const raw = ok ? restored.trim() : '';
        if (ok && hasCyrillic(raw)) value = raw;
      }
      if (value == null) {
        try {
          value = await translateSingle(source);
        } catch (error) {
          console.warn(`  не удалось перевести: ${source} (${error.message})`);
          value = null;
        }
      }
      cache[source] = value;
      done++;
    }
    if (done % 110 === 0 || i + batchSize >= missing.length) {
      saveJson(MT_CACHE, cache);
      console.log(`  ${label}: ${done}/${missing.length}`);
    }
    await sleep(180);
  }
  saveJson(MT_CACHE, cache);
}

// ─────────────────────────── базы с poe2db.tw/ru ───────────────────────────
function titleToRuName(html) {
  const m = /<title>([^<]+?)\s*-\s*PoE2DB/i.exec(html);
  if (!m) return null;
  const title = m[1].trim();
  if (!hasCyrillic(title) || /^404/i.test(title)) return null;
  return title;
}

async function fetchRuBaseName(enName) {
  const headers = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Safari/537.36' };
  const slugVariants = [];
  const baseSlug = enName.replace(/\s+/g, '_');
  slugVariants.push(baseSlug);
  const noApos = enName.replace(/['’]/g, '').replace(/\s+/g, '_');
  if (noApos !== baseSlug) slugVariants.push(noApos);
  for (const slug of slugVariants) {
    try {
      const res = await fetch(`https://poe2db.tw/ru/${encodeURIComponent(slug)}`, { headers });
      if (!res.ok) continue;
      const html = await res.text();
      const name = titleToRuName(html);
      if (name) return name;
    } catch {
      /* пробуем следующий вариант */
    }
  }
  return null;
}

async function resolveBaseNames(names, cache) {
  const missing = names.filter((n) => !(n in cache));
  console.log(`[базы] всего ${names.length}, в кэше ${names.length - missing.length}, запросить ${missing.length}`);
  let index = 0;
  let done = 0;
  const concurrency = 4;
  async function worker() {
    while (index < missing.length) {
      const current = missing[index++];
      let ru = null;
      try {
        ru = await fetchRuBaseName(current);
      } catch {
        ru = null;
      }
      cache[current] = ru || '';
      done++;
      if (done % 100 === 0) {
        saveJson(BASE_CACHE, cache);
        console.log(`  базы: ${done}/${missing.length}`);
      }
      await sleep(60);
    }
  }
  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  saveJson(BASE_CACHE, cache);
}

// ─────────────────────────── основная сборка ───────────────────────────
async function main() {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const mods = loadJson(path.join(DATA_DIR, 'craft-mods.json'), null);
  const bases = loadJson(path.join(DATA_DIR, 'craft-bases.json'), null);
  const essences = loadJson(path.join(DATA_DIR, 'craft-essences.json'), null);
  const ruAliases = loadJson(path.join(DATA_DIR, 'ru-aliases.json'), { exchange: {} });
  if (!mods || !bases || !essences) throw new Error('Не найдены craft-*.json — сначала запустите scripts/build-game-data.js');
  const exchange = ruAliases.exchange || {};
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

  // 1) Тексты модов, имплиситов и осквернённых имплиситов.
  const modTemplates = new Set();
  for (const mod of Object.values(mods)) for (const line of mod.l || []) modTemplates.add(line);
  const implicitTemplates = new Set();
  for (const base of bases) {
    if (!base.implicit) continue;
    for (const line of String(base.implicit).split('\n')) {
      const trimmed = line.trim();
      if (trimmed) implicitTemplates.add(trimmed);
    }
  }
  const allTemplates = [...new Set([...modTemplates, ...implicitTemplates])].sort();
  const mtCache = loadJson(MT_CACHE, {});
  await translateMany(allTemplates, mtCache, 'моды');
  const modLines = {};
  let translatedCount = 0;
  for (const source of allTemplates) {
    const value = mtCache[source];
    if (value) {
      // В кэше лежит «сырой» перевод; глоссарий и ручные правки применяются при сборке,
      // поэтому улучшение глоссария не требует повторных сетевых запросов.
      modLines[source] = MOD_OVERRIDES[source] || applyGlossary(value);
      translatedCount++;
    }
  }
  console.log(`Переведено шаблонов: ${translatedCount} из ${allTemplates.length}`);

  // 2) Названия баз с poe2db.tw/ru.
  const baseNames = {};
  const uniqueBaseNames = [...new Set(bases.map((b) => b.name).filter(Boolean))];
  const baseCache = loadJson(BASE_CACHE, {});
  await resolveBaseNames(uniqueBaseNames, baseCache);
  let baseOk = 0;
  for (const name of uniqueBaseNames) {
    if (baseCache[name]) {
      baseNames[name] = baseCache[name];
      baseOk++;
    } else {
      baseNames[name] = ''; // в рантайме останется английское название
    }
  }
  console.log(`Названий баз с poe2db: ${baseOk} из ${uniqueBaseNames.length}`);

  // 3) Валюты, эссенции, знамения — официальные названия из ru-aliases + ручные дополнения по шаблону.
  const { CURRENCY_DEFS, OMENS } = require('../src/core/craft-engine');
  const currencies = {};
  for (const def of CURRENCY_DEFS) {
    currencies[def.id] = exchange[norm(def.priceName)] || def.ru || def.name;
  }
  const essencesRu = {};
  for (const essence of essences) essencesRu[essence.name] = exchange[norm(essence.name)] || essence.name;
  const omenOverrides = {
    sinistral_alchemy: 'Предзнаменование алхимии левши',
    dextral_alchemy: 'Предзнаменование алхимии правши',
    sinistral_coronation: 'Предзнаменование коронации левши',
    dextral_coronation: 'Предзнаменование коронации правши',
    homogenising_coronation: 'Предзнаменование однородной коронации',
    homogenising_exaltation: 'Предзнаменование однородного возвышения',
    greater_annulment: 'Предзнаменование великого очищения',
    corruption: 'Предзнаменование осквернения',
  };
  const omens = {};
  for (const omen of OMENS) omens[omen.id] = omenOverrides[omen.id] || exchange[norm(omen.name)] || omen.name;

  const result = {
    generatedAt: new Date().toISOString(),
    sources: ['poe2db.tw/ru', 'ru-aliases.json (poe.ninja RU)', 'Google Translate gtx (моды и имплиситы)'],
    stats: { templates: allTemplates.length, translated: translatedCount, baseNames: uniqueBaseNames.length, baseNamesRu: baseOk },
    currencies,
    essences: essencesRu,
    omens,
    modLines,
    baseNames,
  };
  saveJson(OUTPUT, result);
  console.log(`Готово: ${OUTPUT} (${(fs.statSync(OUTPUT).size / 1024).toFixed(0)} КБ)`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
