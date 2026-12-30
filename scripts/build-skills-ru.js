'use strict';

/**
 * Сборка русской локализации умений и поддержек для «Конфигуратора билда».
 *
 * Источник — официальная русская локализация Path of Exile 2 на poe2db.tw:
 *   https://poe2db.tw/ru/Gem
 *   https://poe2db.tw/ru/hover?s=... (и CDN-кэш Poe_Data_GemEffects_hover)
 *
 * Скрипт берёт список камней из game-skills.json (данные PoB 2), сопоставляет их по
 * названию с русскими страницами poe2db и сохраняет разобранные игровые подсказки:
 * название, тип, теги, свойства, требования, описание, блоки характеристик и качество.
 * Небольшая часть новых камней на poe2db ещё не переведена — такие строки переводятся
 * машинно (Google gtx) с игровым глоссарием и кэшируются в scripts/.cache.
 * Иконки умений и элементы оформления игрового тултипа скачиваются в assets/.
 *
 * Запуск:
 *   node scripts/build-skills-ru.js
 *   node scripts/build-skills-ru.js --refresh   # заново скачать страницы, игнорируя кэш
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.join(__dirname, '..');
const SKILLS_FILE = path.join(ROOT, 'src', 'core', 'data', 'game-skills.json');
const OUT_FILE = path.join(ROOT, 'src', 'core', 'data', 'game-skills-ru.json');
const ICON_DIR = path.join(ROOT, 'assets', 'skill-icons');
const UI_DIR = path.join(ROOT, 'assets', 'skill-ui');
const CACHE_DIR = path.join(__dirname, '.cache', 'poe2db-skills');
const HOVER_DIR = path.join(CACHE_DIR, 'hover');
const ICON_CACHE_DIR = path.join(CACHE_DIR, 'icons');
const MT_CACHE_FILE = path.join(CACHE_DIR, 'mt-cache.json');
const INDEX_URL = 'https://poe2db.tw/ru/Gem';
const BASE_URL = 'https://poe2db.tw';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const REFRESH = process.argv.includes('--refresh');
const CONCURRENCY = 5;

const UI_ASSETS = [
  ['https://cdn.poe2db.tw/image/art/textures/interface/2d/2dart/uiimages/ingame/smarthover/gemhovertitle.webp', 'gemhovertitle.webp'],
  ['https://cdn.poe2db.tw/image/poe2/banner_1.0.0.webp', 'banner.webp'],
  ['https://cdn.poe2db.tw/image/item/popup/hybrid-title.webp', 'hybrid-title.webp'],
  ['https://cdn.poe2db.tw/image/item/popup/seperator-gem.webp', 'separator-gem.webp'],
];

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

async function fetchText(url, options = {}) {
  let lastError = null;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, Referer: INDEX_URL, ...(options.headers || {}) },
        signal: AbortSignal.timeout(30000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (error) {
      lastError = error;
      await sleep(350 * attempt);
    }
  }
  throw new Error(`Не удалось скачать ${url}: ${lastError?.message || lastError}`);
}

async function fetchBuffer(url) {
  let lastError = null;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, Referer: INDEX_URL },
        signal: AbortSignal.timeout(30000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (error) {
      lastError = error;
      await sleep(350 * attempt);
    }
  }
  throw new Error(`Не удалось скачать ${url}: ${lastError?.message || lastError}`);
}

async function runPool(items, worker, concurrency = CONCURRENCY) {
  let index = 0;
  let done = 0;
  async function next() {
    while (index < items.length) {
      const current = items[index++];
      await worker(current);
      done++;
      if (done % 100 === 0 || done === items.length) process.stdout.write(`  ${done}/${items.length}\n`);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => next()));
}

// ─────────────────────────── HTML → текст ───────────────────────────

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '—', mdash: '—',
  hellip: '…', laquo: '«', raquo: '»', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
};

function decodeEntities(text) {
  return String(text).replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, code) => {
    if (code[0] === '#') {
      const hex = code[1] === 'x' || code[1] === 'X';
      const num = Number.parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10);
      return Number.isFinite(num) ? String.fromCodePoint(num) : match;
    }
    return ENTITIES[code] ?? match;
  });
}

/** Извлекает innerHTML всех div с указанным CSS-классом (учитывая вложенные div). */
function extractDivs(html, className) {
  const out = [];
  const openRe = new RegExp(`<div\\b[^>]*class="[^"]*\\b${className}\\b[^"]*"[^>]*>`, 'gi');
  let match;
  while ((match = openRe.exec(html))) {
    const start = match.index + match[0].length;
    let depth = 1;
    let pos = start;
    const tagRe = /<\/div\s*>|<div\b[^>]*>/gi;
    tagRe.lastIndex = start;
    let tag;
    while ((tag = tagRe.exec(html))) {
      if (tag[0][1] === '/') depth--;
      else depth++;
      if (depth === 0) {
        pos = tag.index;
        break;
      }
    }
    if (depth === 0) out.push({ index: match.index, inner: html.slice(start, pos) });
  }
  return out;
}

function stripTags(html) {
  return decodeEntities(
    String(html)
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
  )
    .replace(/\u00a0/g, ' ')
    .trim();
}

/** Заменяет <span class="mod-value">…</span> (в т.ч. с вложенными span) на маркеры \u0001n\u0002. */
function extractModValues(html, values) {
  const OPEN = '<span class="mod-value">';
  let out = '';
  let i = 0;
  while (true) {
    const idx = html.indexOf(OPEN, i);
    if (idx < 0) { out += html.slice(i); break; }
    out += html.slice(i, idx);
    let pos = idx + OPEN.length;
    let depth = 1;
    const tagRe = /<\/span\s*>|<span\b[^>]*>/gi;
    tagRe.lastIndex = pos;
    let m;
    let done = false;
    while ((m = tagRe.exec(html))) {
      if (m[0][1] === '/') depth--;
      else depth++;
      if (depth === 0) {
        const value = stripTags(html.slice(pos, m.index)).replace(/\s+/g, ' ');
        values.push(value);
        out += `\u0001${values.length - 1}\u0002`;
        i = m.index + m[0].length;
        done = true;
        break;
      }
    }
    if (!done) { out += html.slice(idx); break; }
  }
  return out;
}

/** Строка с выделяемыми значениями (.mod-value) → { t, v }. */
function toRichLine(inner) {
  const values = [];
  let html = String(inner)
    .replace(/<span class="secondary collapse">[\s\S]*?<\/span>/gi, '')
    .replace(/<a\b[^>]*class="[^"]*(?:secondaryQualityMod|fa-circle-info)[^"]*"[^>]*>[\s\S]*?<\/a>/gi, '')
    .replace(/<a\b[^>]*class="[^"]*fa-circle-info[^"]*"[^>]*\/?>/gi, '');
  html = extractModValues(html, values);
  const text = stripTags(html)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ');
  const out = { t: text };
  if (values.length) out.v = values;
  return out;
}

function plain(value) {
  return stripTags(value).replace(/\s+/g, ' ').trim();
}

function splitLabel(text) {
  const idx = text.indexOf(':');
  if (idx <= 0) return { l: '', v: text };
  return { l: text.slice(0, idx).trim(), v: text.slice(idx + 1).trim() };
}

function normalizeKey(value) {
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function slugify(value) {
  const base = String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (base) return base.slice(0, 80);
  return 'gem_' + crypto.createHash('sha1').update(String(value)).digest('hex').slice(0, 10);
}

// ─────────────────────────── локализация остатков ───────────────────────────

const NAME_OVERRIDES = {
  'Bolstered Bulwark': 'Укреплённый оплот',
  'Fervent Cry': 'Пылкий клич',
  'Rapid Reposition': 'Стремительное смещение',
  'Ускорение cнарядов': 'Ускорение снарядов',
};

const VALUE_REPLACEMENTS = [
  [/\bmetres?\s+per\s+Second\b/gi, 'м/с'],
  [/\bUnarmed\b/g, 'Без оружия'],
  [/\bThrown Shield\b/g, 'Метательные щиты'],
];

function pluralRu(n, one, few, many) {
  const abs = Math.abs(n);
  const m10 = abs % 10;
  const m100 = abs % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

/** Чистит игровую разметку [Keyword|Текст] → Текст. */
function stripGameMarkup(text) {
  return String(text ?? '')
    // [Key|Текст], [[Key|Текст], Key|Текст] (ключ может быть латиницей или кириллицей;
    // встречаются опечатки без открывающей или закрывающей скобки)
    .replace(/\[*[A-Za-zА-Яа-яЁё][A-Za-zА-Яа-яЁё0-9_]*\|([^\[\]\n]+?)(?:\]+|$)/g, '$1');
}

/** Убирает строки [DNT-UNUSED], которые не показываются в игре. */
function dropUnusedLines(text) {
  return String(text ?? '')
    .split('\n')
    .filter((line) => !/\[DNT-UNUSED\]/i.test(line))
    .join('\n');
}

function localizeUnits(text) {
  let out = String(text ?? '');
  for (const [re, ru] of VALUE_REPLACEMENTS) out = out.replace(re, ru);
  // 3 Times → 3 раза; (3—6) Times → (3—6) раз; (3 Times) → (3 раза)
  out = out.replace(/\(([^()]*)\)\s+Times\b/gi, '($1) раз');
  out = out.replace(/(\d+)\s+Times\b/gi, (m, n) => `${n} ${pluralRu(Number(n), 'раз', 'раза', 'раз')}`);
  // (Spell) / (Attack) в заголовках блоков характеристик
  out = out.replace(/\(\s*Spell\s*\)/gi, '(Чары)').replace(/\(\s*Attack\s*\)/gi, '(Атака)');
  return out;
}

function cleanText(text) {
  let out = dropUnusedLines(text);
  out = stripGameMarkup(out);
  out = localizeUnits(out);
  // Опечатки исходной локализации: латинская c/C внутри русских слов («Cнаряды», «cнарядов»).
  out = out
    .replace(/([А-Яа-яЁё])c(?=[А-Яа-яЁё])/g, '$1с')
    .replace(/([А-Яа-яЁё])C(?=[а-яё])/g, '$1С')
    .replace(/(^|[^A-Za-z])C(?=[а-яё])/g, '$1С')
    .replace(/(^|[^A-Za-z])c(?=[а-яё])/g, '$1с');
  return out
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

// ─────────────────────────── машинный перевод (gtx) ───────────────────────────

/** Английские игровые термины, которые не отдаём Google: подставляем маркеры ⟦n⟧. */
const TERM_GLOSSARY = [
  ['Supported Skills', 'усиленные умения'],
  ['Socketed Sword Skills', 'умения меча в гнёздах'],
  ['Socketed Attacks', 'атаки в гнёздах'],
  ['Socketed Spells', 'чары в гнёздах'],
  ['Socketed Skills', 'умения в гнёздах'],
  ['Socketed Traps', 'ловушки в гнёздах'],
  ['Heavy Stunned targets', 'цели под сильным оглушением'],
  ['Heavy Stunned', 'под сильным оглушением'],
  ['Heavy Stun buildup', 'накопление шкалы сильного оглушения'],
  ['Heavy Stun', 'сильное оглушение'],
  ['Power Charges', 'заряды энергии'],
  ['Power Charge', 'заряд энергии'],
  ['Frenzy Charges', 'заряды ярости'],
  ['Frenzy Charge', 'заряд ярости'],
  ['Endurance Charges', 'заряды выносливости'],
  ['Endurance Charge', 'заряд выносливости'],
  ['Ailment Threshold', 'порог негативного эффекта'],
  ['Elemental Damage', 'стихийный урон'],
  ['Fire Damage', 'урон от огня'],
  ['Cold Damage', 'урон от холода'],
  ['Lightning Damage', 'урон от молнии'],
  ['Physical Damage', 'физический урон'],
  ['Chaos Damage', 'урон хаосом'],
  ['Spell Damage', 'урон от чар'],
  ['Attack Damage', 'урон от атак'],
  ['Damage over Time', 'постепенный урон'],
  ['Critical Hit', 'критический удар'],
  ['Critical Damage', 'критический урон'],
  ['Critically Hit', 'критическим ударом'],
  ['Killing Blow', 'смертельный удар'],
  ['Killing Blows', 'смертельные удары'],
  ['Blood Loss', 'кровопотеря'],
  ['Blood Sacrament', 'кровавое причастие'],
  ['Corrupted Blood', 'осквернённая кровь'],
  ['Blood Ground', 'кровавая земля'],
  ['Sand Disks', 'песчаные диски'],
  ['Sand Disk', 'песчаный диск'],
  ['Casting', 'сотворение чар'],
  ['Spells', 'чары'],
  ['Spell', 'чары'],
  ['Attacks', 'атаки'],
  ['Attack', 'атака'],
  ['Slams', 'мощные удары'],
  ['Slam', 'мощный удар'],
  ['Strikes', 'удары'],
  ['Strike', 'удар'],
  ['Projectiles', 'снаряды'],
  ['Projectile', 'снаряд'],
  ['Minions', 'приспешники'],
  ['Minion', 'приспешник'],
  ['Companions', 'компаньоны'],
  ['Companion', 'компаньон'],
  ['Traps', 'ловушки'],
  ['Trap', 'ловушка'],
  ['Totems', 'тотемы'],
  ['Totem', 'тотем'],
  ['Curses', 'проклятия'],
  ['Curse', 'проклятие'],
  ['Marks', 'метки'],
  ['Mark', 'метка'],
  ['Bleeding', 'кровотечение'],
  ['Freezing', 'заморозка'],
  ['Freeze', 'заморозка'],
  ['Frozen', 'замороженный'],
  ['Chilled', 'охлаждённый'],
  ['Chill', 'охлаждение'],
  ['Ignite', 'поджог'],
  ['Ignited', 'подожжённый'],
  ['Shock', 'шок'],
  ['Shocked', 'под шоком'],
  ['Electrocute', 'электризация'],
  ['Electrocuted', 'электризованный'],
  ['Poison', 'яд'],
  ['Poisoned', 'отравленный'],
  ['Impale', 'пронзание'],
  ['Pinned', 'пригвождённый'],
  ['Pin', 'пригвождение'],
  ['Stunned', 'оглушённый'],
  ['Stun', 'оглушение'],
  ['Blinded', 'ослеплённый'],
  ['Blind', 'ослепление'],
  ['Blinding', 'ослепление'],
  ['Parried', 'парированный'],
  ['Blocking', 'блокирование'],
  ['Block', 'блокирование'],
  ['Stealth', 'скрытность'],
  ['Triggering', 'срабатывание'],
  ['Triggered', 'срабатывает'],
  ['Triggers', 'вызывает срабатывание'],
  ['Trigger', 'срабатывание'],
  ['Trigger Spark', 'вызывает срабатывание «Искры»'],
  ['Buff', 'положительный эффект'],
  ['Debuff', 'отрицательный эффект'],
  ['Presence', 'присутствие'],
  ['Glory', 'слава'],
  ['Rage', 'ярость'],
  ['Energy', 'энергия'],
  ['Life', 'здоровье'],
  ['Mana', 'мана'],
  ['Spirit', 'дух'],
  ['Armour', 'броня'],
  ['Evasion', 'уклонение'],
  ['Energy Shield', 'энергетический щит'],
  ['Resistances', 'сопротивления'],
  ['Resistance', 'сопротивление'],
  ['Area of Effect', 'область действия'],
  ['Rarity', 'редкость'],
  ['Skill Speed', 'скорость умений'],
  ['Cast Speed', 'скорость сотворения чар'],
  ['Attack Speed', 'скорость атаки'],
  ['Cooldown Recovery Rate', 'скорость восстановления перезарядки'],
  ['Cooldown', 'перезарядка'],
  ['Crossbow', 'самострел'],
  ['Quarterstaff', 'боевой посох'],
  ['Spears', 'копья'],
  ['Spear', 'копьё'],
  ['Arrows', 'стрелы'],
  ['Arrow', 'стрела'],
  ['Swords', 'мечи'],
  ['Sword', 'меч'],
  ['Shield', 'щит'],
  ['Dismember', 'расчленяет'],
  ['Weakness', 'слабость'],
  ['Skill', 'умение'],
  ['Skills', 'умения'],
];

const FRAGMENT_OVERRIDES = {
  Hit: 'удара',
  causing: 'вызывая',
  'in your': 'в вашем',
};

/**
 * Ручная вычитка строк, которых ещё нет в русской локализации poe2db (новые умения 0.3–0.4).
 * Машинный перевод для игровых терминов получается корявым, поэтому такие строки переведены
 * вручную по официальной терминологии (сильное оглушение, насыщение холодом, слава, ползучесть и т.д.).
 * Ключ — очищенный исходный английский текст, значение — русский перевод.
 */
const MANUAL_TRANSLATIONS = {
  "Conjure a frozen Bloodmoon that hovers above you and grows each time you recast this spell. After a short duration, the Bloodmoon launches at an enemy, dealing Cold damage in an area on impact and prioritising the last enemy targeted. The area of the impact and likelihood of Freezing and inflicting Bleeding on enemies increases with the size of the Bloodmoon. Consumes a Cold Infusion if possible to create Chilled Ground and Trigger Ice Fragments. The Bloodmoon does not collide with enemies.":
    'Вы создаёте застывшую Кровавую луну, которая парит над вами и растёт при каждом повторном сотворении этих чар. Спустя короткое время Кровавая луна устремляется к врагу, нанося урон от холода по области при попадании и выбирая приоритетной последнюю выбранную цель. С увеличением размера Кровавой луны растут область попадания, а также вероятность заморозить врагов и вызвать у них кровотечение. По возможности поглощает насыщение холодом, создавая охлаждённую землю и вызывая срабатывание «Кусков льда». Кровавая луна не сталкивается с врагами.',
  "Your Blackguard training showed you the power of shocking brutality. Your Slams Trigger Blades of the Blackguard to erupt at their target location, dealing damage to nearby targets. These blades can be charged with Chaining Lightning beams, causing them to fire their own periodic Chain Lightning.":
    'Обучение в Чёрной страже показало вам силу шокирующей жестокости. Ваши мощные удары вызывают срабатывание «Клинков Чёрной стражи» в выбранном месте, нанося урон ближайшим целям. Эти клинки можно зарядить цепными лучами молнии, после чего они периодически выпускают собственную цепную молнию.',
  "When Hit, release a Nova of fiery vengeance, dealing Spell Fire Damage and Blinding enemies Hit.":
    'При получении удара высвобождает кольцо пламенной мести, наносящее урон от огня от чар и ослепляющее поражённых врагов.',
  "Send a nova of Blood in all directions, dealing Physical Attack damage that is not based on your Weapon and leaves a pool of Blood Ground.":
    'Во все стороны расходится кольцо крови, наносящее физический урон от атак, не зависящий от вашего оружия, и оставляющее лужу кровавой земли.',
  "Targets you Pin become assailed by horrific screams taking Physical Hit damage on an interval until they are no longer Pinned.":
    'Цели, которые вы пригвождаете, подвергаются ужасающим крикам, периодически получая физический урон от ударов, пока остаются пригвождёнными.',
  "Consumes your Frenzy Charges to teleport to enemies around you and Strike them. Killing blows Dismember enemies and prolong the Skill use, causing you to teleport and Strike even more times in a larger area.":
    'Поглощает ваши заряды ярости, чтобы телепортироваться к врагам вокруг вас и нанести им удары. Смертельные удары расчленяют врагов и продлевают использование умения, заставляя вас телепортироваться и наносить удары ещё больше раз на большей площади.',
  "Whirl around you, Striking with both of your Swords. Hitting a Parried target Consumes the Debuff to cause an explosion of gore that inflicts Bleeding, and Hitting an enemy that is Primed for Stun will Heavy Stun them. Holding down the Skill places you in a Ready Stance. This Skill can place you in both Blood and Sand Stances. Gain Blood Stance if you caused a blood explosion and Sand Stance if you Heavy Stunned an enemy with this Skill. Consumes a Frenzy Charge if possible to cause Blood explosions on Hit, send out Sand Disks on use, and automatically enter Blood and Sand Stance.":
    'Кружитесь вокруг себя, нанося удары обоими мечами. Попадание по парированной цели поглощает этот отрицательный эффект, вызывая взрыв крови, который накладывает кровотечение; попадание по врагу, готовому к оглушению, наносит ему сильное оглушение. Удерживание умения переводит вас в стойку готовности. Это умение может переводить вас в стойку крови и стойку песка. Вы получаете стойку крови, если вызвали взрыв крови, и стойку песка, если нанесли этому врагу сильное оглушение этим умением. По возможности поглощает заряд ярости, чтобы вызывать взрывы крови при попадании, выпускать песчаные диски при использовании и автоматически переходить в стойку крови и песка.',
  "Send forward a Large Blade when you Heavy Stun an enemy to deal large damage and Impale.":
    'Направляет вперёд большой клинок, когда вы наносите сильное оглушение врагу, нанося большой урон и применяя пронзание.',
  "Ready your Quarterstaff to parry the next Hit you would take, Blocking the Hit and retaliating with a quick sweep that leaves enemies Blind and off balance, causing them to take massively increased Attack damage for a short duration. Blocking causes you to accumulate Heavy Stun buildup. You cannot Evade a Hit you could Block, but Evasion instead grants an equal chance to avoid this Heavy Stun buildup.":
    'Приготовьте боевой посох, чтобы парировать следующий удар, который должны получить: блокируя удар, вы наносите быстрый ответный взмах, который ослепляет врагов и выводит их из равновесия, из-за чего они на короткое время получают значительно больше урона от атак. Блокирование заставляет вас накапливать шкалу сильного оглушения. Вы не можете уклониться от удара, который могли бы заблокировать, но уклонение вместо этого даёт равный шанс избежать этого накопления шкалы сильного оглушения.',
  "Wind Blades немедленно активируются на пораженных врагах, нанося на \u00010\u0002% больше урона":
    'Клинки ветра немедленно активируются на поражённых врагах, нанося на \u00010\u0002% больше урона',
  "Barely scraping a living surrounded by the sands of a harsh desert has taught you many tricks. Trigger a Sand Disk when you Heavy Stun a target.":
    'Жизнь среди песков суровой пустыни, когда вы едва сводите концы с концами, научила вас многим уловкам. Вызывайте срабатывание песчаного диска, когда наносите сильное оглушение цели.',
  "Conjure a Frozen Shard that hovers above you and grows each time you recast this spell. After a short duration, the Shard launches at an enemy, dealing Cold damage in an area on impact and prioritising the last enemy targeted. The area of the impact grows the larger the Shard becomes. Consumes a Cold Infusion if possible to create Chilled Ground and Trigger Ice Fragments. The Frozen Shard does not collide with enemies.":
    'Вы создаёте застывший осколок, который парит над вами и растёт при каждом повторном сотворении этих чар. Спустя короткое время осколок устремляется к врагу, нанося урон от холода по области при попадании и выбирая приоритетной последнюю выбранную цель. Чем крупнее становится осколок, тем больше область попадания. По возможности поглощает насыщение холодом, создавая охлаждённую землю и вызывая срабатывание «Кусков льда». Застывший осколок не сталкивается с врагами.',
  "Dash to your target and gut them to Inflict a Weakness, with Heavy Stunned targets having more of their Life affected. Enemies which have had a Weakness applied this way are immune to additional Inflicted Weaknesses until they are Heavy Stunned. Apply an additional Weakness if used while dual-wielding.":
    'Рывком приблизьтесь к цели и вспорите её, накладывая слабость; на целях под сильным оглушением затрагивается большая часть их здоровья. Враги, на которых слабость была наложена таким образом, невосприимчивы к дополнительным наложенным слабостям, пока не окажутся под сильным оглушением. При использовании с двумя оружиями в руках накладывается дополнительная слабость.',
  "Sacrifices вплоть до \u00010\u0002 здоровья":
    'Жертвует вплоть до \u00010\u0002 здоровья',
  "Your formative years were bathed in blood. Your Physical Hits cause Blood Loss, and Leech Life based on the target's Blood Loss.":
    'Ваши юные годы прошли в крови. Ваши физические удары вызывают кровопотерю, а вы похищаете здоровье в зависимости от кровопотери цели.',
  "Sacrifice a portion of your Life to gain Blood Sacrament, causing your Attack Hits to always inflict Bleeding and enemies in your Presence to gain Corrupted Blood. Duration is extended based on Life sacrificed.":
    'Пожертвуйте частью своего здоровья, чтобы получить кровавое причастие: ваши удары от атак всегда будут накладывать кровотечение, а враги в вашем присутствии получат осквернённую кровь. Длительность увеличивается в зависимости от пожертвованного здоровья.',
  "Fires explosive blood-filled Fragments which deal Physical Damage in an Area based on a percentage of the expected Damage of the Bleeding on the target. Cannot inflict Bleeding.":
    'Выпускает взрывные фрагменты, наполненные кровью, которые наносят физический урон по области в зависимости от процента ожидаемого урона от кровотечения на цели. Не может накладывать кровотечение.',
  "Single out your prey and close in for the kill, entering Stealth and creating a Shade. A random nearby enemy is chosen as your Prey, and all other nearby enemies are Deathtouched, reducing their detection range. Killing your Prey heals you and Triggers a bloodsoaked dagger that Chains between Deathtouched enemies. This Skill can be used while using other Skills to interrupt them.":
    'Выделите свою добычу и приблизьтесь для убийства, входя в скрытность и создавая тень. Случайный ближайший враг выбирается вашей добычей, а все остальные ближайшие враги отмечаются смертью, что уменьшает дальность их обнаружения. Убийство вашей добычи исцеляет вас и вызывает срабатывание окровавленного кинжала, который перескакивает между отмеченными смертью врагами. Это умение можно использовать во время использования других умений, прерывая их.',
  "\u00010\u0002% more Electrocute Buildup for each 1% of enemy's Ailment Threshold dealt by the affected Ignite per second":
    'На \u00010\u0002% больше накопления электризации за каждый 1% порога состояний врага, наносимый поражённым поджогом в секунду',
  "Call forth Hazardous Breach hands which create crushing vacuums when enemies stray too close. Crushing vacuums deal extra Chaos damage for every Curse inflicted on targets.":
    'Вы призываете руки Опасного разлома, которые создают сокрушительную воронку, когда враги подходят слишком близко. Сокрушительные воронки наносят дополнительный урон хаосом за каждое проклятие, наложенное на цели.',
  "Consumes Freeze on Hit to cause an icy blast":
    'Поглощает заморозку при попадании, вызывая ледяной взрыв',
  "Consumes Ignite on Hit to fire Projectiles":
    'Поглощает поджог при попадании, выпуская снаряды',
  "Charge your weapon and hurl it at the target location, creating an electrified Conduit. Striking the Conduit Triggers Living Conduits to emerge and fire lightning bolts at enemies. Arrows, thrown Spears, and Crossbow bolts that pass through the Conduit cause it to Trigger deadly Brinerot Arcs. Reusing this Skill recalls your weapon.":
    'Зарядите оружие и метните его в выбранное место, создав наэлектризованный проводник. Удар по проводнику вызывает появление живых проводников, которые стреляют молниями во врагов. Стрелы, метательные копья и болты самострела, проходящие через проводник, вызывают срабатывание смертоносных дуг Бринерот. Повторное использование этого умения возвращает ваше оружие.',
  "Triggers when your Marks activate to create a burst of smoke which Blinds nearby audience members, grants you Stealth, and leaves a Shade where you stood.":
    'Срабатывает при активации ваших меток, создавая вспышку дыма, которая ослепляет ближайших зрителей, дарует вам скрытность и оставляет тень на месте, где вы стояли.',
  "Summons an Undead copy of yourself which casts socketed Spells in order.":
    'Призывает неживую копию вас самих, которая по очереди сотворяет чары из гнёзд.',
  "Consumes 10 Energy per \u00010\u0002 seconds of Base Skill Attack Time of Socketed Attacks to create a visage which uses that Attack":
    'Поглощает 10 энергии за каждые \u00010\u0002 сек. базового времени атаки умения у атак в гнёздах, создавая облик, использующий эту атаку',
  "Load your Crossbow with stakes that Pierce Normal and Magic enemies, inflicting Impale on Hit based on the Power of the target. The stake embeds in the final target or the ground and Detonates after a short delay, dealing more damage for each Impale on the target it is embedded in. Ammunition for this Skill cannot be Reloaded manually.":
    'Зарядите самострел кольями, которые пронзают обычных и волшебных врагов, нанося пронзание при попадании в зависимости от силы цели. Кол вонзается в последнюю цель или в землю и детонирует спустя короткую задержку, нанося больше урона за каждое пронзание на цели, в которую он вонзился. Боеприпасы этого умения нельзя перезарядить вручную.',
  "Each Poison affecting enemies you kill is Spread to":
    'Каждый яд, действующий на убитых вами врагов, распространяется на',
  "\u00010\u0002 enemies within metres":
    '\u00010\u0002 врагов в радиусе действия',
  "Накладывает расщепление брони при нанесении Hit":
    'Накладывает расщепление брони при нанесении удара',
  "Your supernaturally enhanced reflexes allow you to turn the tables on enemies. This Skill is automatically Triggered when you are Hit, causing you to enter Stealth, create a Shade, and dull the senses of enemies around you, reducing their ability to detect you as if they were Blinded.":
    'Ваши сверхъестественно обострённые рефлексы позволяют вам перехватить инициативу. Это умение автоматически срабатывает, когда вы получаете удар: вы входите в скрытность, создаёте тень и притупляете чувства окружающих врагов, снижая их способность обнаруживать вас, как если бы они были ослеплены.',
  "Положительный эффект заставляет весь стихийный урон влиять на силу Горючести and поджога, шанс наложения шока и накопление шкалы заморозки":
    'Положительный эффект заставляет весь стихийный урон влиять на силу Горючести и поджога, шанс наложения шока и накопление шкалы заморозки',
  "Slice through the fabric of reality itself. The fractured shards of existence reform into an invulnerable Reflection of you from a different reality. The Reflection acts on its own, using your Socketed Sword Skills and paying their costs with your resources.":
    'Разрежьте саму ткань реальности. Расколотые осколки бытия вновь собираются в неуязвимое Отражение — вашу копию из иной реальности. Отражение действует само по себе, используя умения меча в гнёздах и оплачивая их расход из ваших ресурсов.',
  "Build Glory by Hitting enemies with Attacks. When you have maximum Glory, whip up a deadly Sand Disk that remains centred on you for a duration, dealing damage to nearby enemies at an interval. Creating additional Sand Disks while the disk is attached to you extends its duration, up to a maximum extension.":
    'Накапливайте славу, нанося удары по врагам атаками. При максимуме славы создайте смертоносный песчаный диск, который в течение некоторого времени остаётся при вас, периодически нанося урон ближайшим врагам. Создание дополнительных песчаных дисков, пока диск прикреплён к вам, продлевает его длительность вплоть до максимального продления.',
  "Build Glory by applying Shock. When at maximum Glory, Buff your weapons with Lightning for a duration, Triggering Charged Bolts on Melee Hit and gaining added Lightning damage with Attacks.":
    'Накапливайте славу, накладывая шок. При максимуме славы ваше оружие на время заряжается молнией: удары ближнего боя вызывают срабатывание заряженных болтов, а атаки получают добавленный урон от молнии.',
  "Creates Skittering Stone Minions when Slamming.":
    'Создаёт приспешников «Ходячий камень» при мощных ударах.',
  "While active, Fire Spells you or your Meta Minions use will also manifest a Spirit of Solerai for a short time. These invulnerable Spirits seek out enemies and cast your Spiritfire Spell.":
    'Пока умение активно, огненные чары, используемые вами или вашими мета-приспешниками, также будут на короткое время призывать духа Солераи. Эти неуязвимые духи разыскивают врагов и сотворяют ваши чары «Духовный огонь».',
  "Creates a Sand Mimic of yourself, suspended in time at the point of casting the Triggering Spell. If you reach the Limit of Sand Mimics, they will all finish casting their Spells and disappear.":
    'Создаёт песчаного мимика — вашу копию, застывшую во времени в точке сотворения чар, вызвавших срабатывание. Если вы достигаете предела песчаных мимиков, все они завершают сотворение своих чар и исчезают.',
  "Coat your weapon in frost and hurl it at the target location, enveloping it in an icy Tempest. Arrows, thrown Spears, and Crossbow bolts that touch the Tempest are copied and Trigger a burst of ice at the end of their flight. Slamming the Tempest Triggers bursts of ice under nearby enemies. Reusing this Skill recalls your weapon. Returning Projectiles cannot be copied.":
    'Покройте оружие инеем и метните его в выбранное место, окутав его ледяной бурей. Стрелы, метательные копья и болты самострела, коснувшиеся бури, копируются и вызывают срабатывание взрыва льда в конце полёта. Мощный удар по буре вызывает срабатывание взрывов льда под ближайшими врагами. Повторное использование этого умения возвращает ваше оружие. Возвращающиеся снаряды не могут быть скопированы.',
  "Throws all Socketed Traps at once, expending their cooldowns. Traps that Trigger immediately on arming do so in the order they are Socketed, from left to right. If a Socketed Skill has no Cooldowns available or this Skill throws more Traps than the number of Socketed Skills, the next Trap in order is thrown.":
    'Одновременно бросает все ловушки в гнёздах, расходуя их перезарядки. Ловушки, которые должны сработать сразу после взведения, срабатывают в порядке размещения в гнёздах — слева направо. Если у умения в гнезде нет доступных перезарядок или это умение бросает больше ловушек, чем количество умений в гнёздах, бросается следующая по порядку ловушка.',
  "Когда вы замораживаете цель усиленными умениями, вы и союзники in your присутствии в течение \u00010\u0002 секунд(-ы) наносите 1% урона в виде урона от холода за каждые 2 единицы свирепости у вас":
    'Когда вы замораживаете цель усиленными умениями, вы и союзники в вашем присутствии в течение \u00010\u0002 секунд(-ы) наносите 1% урона в виде урона от холода за каждые 2 единицы свирепости у вас',
  "Generate a Power Charge with Supported Skills provides a Buff that causes your next \u00010\u0002 Spell casts to Trigger Spark":
    'Создание заряда энергии усиленными умениями дарует положительный эффект, благодаря которому ваши следующие \u00010\u0002 сотворений чар вызывают срабатывание «Искры»',
  "Усиливает умения, создающие облака ядовитого газа, causing them to be riddled with vipers that periodically bite enemies, damaging and Slowing them.":
    'Усиливает умения, создающие облака ядовитого газа, в результате чего в них появляются гадюки, которые периодически кусают врагов, нанося им урон и замедляя их.',
  "Spends an Endurance Charge to create multiple Fissures when you Slam.":
    'Тратит заряд выносливости, чтобы создать несколько расселин при совершении мощного удара.',
  "Усиливает самостоятельно используемые вами атаки, наносящие удары, и заставляет их отсекать куски плоти от целей при наложении causing кровотечения.":
    'Усиливает самостоятельно используемые вами атаки, наносящие удары, и заставляет их отсекать куски плоти от целей при наложении кровотечения.',
  "Усиленные умения создают заряженную землю на \u00010\u0002 секунд(-ы) при нанесении ими Critically Hit, но не чаще одного раза за использование умения":
    'Усиленные умения создают заряженную землю на \u00010\u0002 секунд(-ы) при нанесении ими критического удара, но не чаще одного раза за использование умения',
};

const POST_FIXES = [
  [/\bнавык(и|ов|ам|ами|ах|а|у|ом|е)?\b/gi, (m) => {
    const map = { навык: 'умение', навыка: 'умения', навыку: 'умению', навыком: 'умением', навыке: 'умении', навыки: 'умения', навыков: 'умений', навыкам: 'умениям', навыками: 'умениями', навыках: 'умениях' };
    return map[m.toLowerCase()] || 'умения';
  }],
  [/\bзаклинани(е|я|й|ям|ями|ях|ю|ем|и)\b/gi, (m) => {
    const map = { заклинание: 'чары', заклинания: 'чар', заклинаний: 'чар', заклинаниям: 'чарам', заклинаниями: 'чарами', заклинаниях: 'чарах', заклинанию: 'чарам', заклинанием: 'чарами', заклинании: 'чарах' };
    return map[m.toLowerCase()] || 'чары';
  }],
  [/\bбафф(ы|ов|ам|ами|ах|а|у|ом|е)?\b/gi, 'положительный эффект'],
  [/\bдебафф(ы|ов|ам|ами|ах|а|у|ом|е)?\b/gi, 'отрицательный эффект'],
  [/\((\d+)\)\s*%/g, '$1%'],
  [/(\d)\s+%/g, '$1%'],
  [/([\u0002)])\s+%/g, '$1%'],
  [/\s+([,.;:!?])/g, '$1'],
  [/\s{2,}/g, ' '],
];

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasEnglish(text) {
  if (!text) return false;
  const stripped = String(text)
    .replace(/\b[IVX]{1,4}\b/g, '')
    .replace(/\[[^\]]*\]/g, '');
  return /[A-Za-z]{2,}/.test(stripped);
}

function applyPostFixes(text) {
  let out = String(text ?? '');
  for (const [re, rep] of POST_FIXES) out = out.replace(re, rep);
  return out.trim();
}

/** Защищает маркеры значений и термины глоссария токенами ⟦n⟧. */
function protectForGtx(text) {
  const restore = [];
  const token = (value) => {
    const idx = restore.length;
    restore.push(value);
    return `⟦${idx}⟧`;
  };
  let out = String(text).replace(/\u0001(\d+)\u0002/g, (m) => token(m));
  for (const [term, ru] of TERM_GLOSSARY) {
    const re = new RegExp(`(?<![A-Za-z])${escapeRegex(term)}(?![A-Za-z])`, 'gi');
    out = out.replace(re, () => token(ru));
  }
  return { text: out, restore };
}

function restoreFromGtx(text, restore) {
  let ok = true;
  const out = String(text).replace(/⟦\s*(\d+)\s*⟧/g, (m, idx) => {
    const value = restore[Number(idx)];
    if (value == null) { ok = false; return m; }
    return value;
  });
  if (/[⟦⟧]/.test(out)) ok = false;
  return { text: out, ok };
}

let lastGtxAt = 0;
async function gtxRequest(text, sourceLang) {
  const wait = Math.max(0, lastGtxAt + 140 - Date.now());
  if (wait) await sleep(wait);
  lastGtxAt = Date.now();
  const body = new URLSearchParams({ client: 'gtx', sl: sourceLang, tl: 'ru', dt: 't', q: text }).toString();
  const res = await fetch('https://translate.googleapis.com/translate_a/single', {
    method: 'POST',
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Safari/537.36',
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
    },
    body,
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (!Array.isArray(data?.[0])) throw new Error('bad response');
  return data[0].map((part) => (Array.isArray(part) ? part[0] : '')).join('');
}

function hasCyrillic(text) { return /[А-Яа-яЁё]/.test(text); }

/** Переводит одну реплику целиком (англ. → рус.). */
async function translateFull(source) {
  const { text: protectedText, restore } = protectForGtx(source);
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const raw = await gtxRequest(protectedText, 'en');
      const { text, ok } = restoreFromGtx(raw, restore);
      if (ok && hasCyrillic(text)) return applyPostFixes(text);
    } catch { /* повтор */ }
    await sleep(400 * attempt);
  }
  return '';
}

/** Переводит англоязычные фрагменты внутри русского текста. */
async function translateFragments(line) {
  const chunkRe = /[A-Za-z][A-Za-z0-9'’\-]*(?:[ \t,;:.!?()'’\-]+[A-Za-z0-9][A-Za-z0-9'’\-]*)*/g;
  const chunks = [...line.matchAll(chunkRe)].map((m) => m[0]).filter((c) => hasEnglish(c) && !/^[IVX]+$/.test(c));
  if (!chunks.length) return line;
  let out = line;
  for (const chunk of chunks) {
    const trimmed = chunk.trim();
    const override = FRAGMENT_OVERRIDES[trimmed] || FRAGMENT_OVERRIDES[trimmed.toLowerCase()];
    let ru = override;
    if (!ru) {
      const { text: protectedText, restore } = protectForGtx(trimmed);
      try {
        const raw = await gtxRequest(protectedText, 'en');
        const restored = restoreFromGtx(raw, restore);
        if (restored.ok && hasCyrillic(restored.text)) ru = applyPostFixes(restored.text);
      } catch { /* оставляем как есть */ }
    }
    if (ru) out = out.replace(chunk, ru);
  }
  return out;
}

async function translateText(text, cache) {
  if (!hasEnglish(text)) return text;
  const lines = String(text).split('\n');
  const out = [];
  for (const line of lines) {
    if (!hasEnglish(line)) { out.push(line); continue; }
    if (Object.prototype.hasOwnProperty.call(MANUAL_TRANSLATIONS, line)) {
      cache[line] = MANUAL_TRANSLATIONS[line];
      out.push(MANUAL_TRANSLATIONS[line]);
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(cache, line)) {
      out.push(cache[line] ?? line);
      continue;
    }
    let translated = '';
    if (hasCyrillic(line)) {
      translated = await translateFragments(line);
    } else {
      translated = await translateFull(line);
    }
    cache[line] = translated || null;
    if (!translated) console.warn(`  не переведено: ${line.slice(0, 80)}`);
    out.push(translated || line);
  }
  return out.join('\n');
}

// ─────────────────────────── индекс камней ───────────────────────────

function parseIndex(html) {
  const entries = [];
  const parts = html.split('<div class="col"><div class="d-flex border-top rounded">').slice(1);
  for (const part of parts) {
    const hrefM = /href="\/ru\/([^"#?]+)"/.exec(part);
    if (!hrefM) continue;
    const nameM = /flex-grow-1 ms-2"><div><a[^>]*>([^<]+)<\/a>/.exec(part);
    if (!nameM) continue;
    const hoverM = /data-hover="([^"]+)"/.exec(part);
    const iconM = /<img[^>]+src="([^"]+)"/.exec(part);
    const slug = decodeURIComponent(hrefM[1]);
    entries.push({
      slug,
      key: normalizeKey(slug),
      name: decodeEntities(nameM[1]).trim(),
      hover: hoverM ? decodeEntities(hoverM[1]) : '',
      iconUrl: iconM ? decodeEntities(iconM[1]) : '',
    });
  }
  return entries;
}

async function loadIndex() {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const file = path.join(CACHE_DIR, 'index-Gem.html');
  if (!REFRESH && fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
  const html = await fetchText(INDEX_URL);
  fs.writeFileSync(file, html, 'utf8');
  return html;
}

// ─────────────────────────── разбор подсказки ───────────────────────────

function parseHover(html) {
  const nameM = /<div class="itemName">\s*<span class="lc">([\s\S]*?)<\/span>/.exec(html);
  const typeM = /<div class="itemName typeLine">\s*<span class="lc">([\s\S]*?)<\/span>/.exec(html);
  const name = nameM ? plain(nameM[1]) : '';
  const type = typeM ? plain(typeM[1]) : '';
  const iconM = /<img[^>]+class="(?:gemSkill|supportIcon)"[^>]+src="([^"]+)"/.exec(html)
    || /<img[^>]+src="([^"]+)"[^>]+class="(?:gemSkill|supportIcon)"/.exec(html);
  const descM = /<div class="secDescrText">([\s\S]*?)<\/div>/.exec(html);
  const noteM = /<div class="default fst-italic">([\s\S]*?)<\/div>/.exec(html);

  const statsBlocks = extractDivs(html, 'Stats');
  const headers = extractDivs(html, 'hybridHeader');
  const firstStats = statsBlocks[0]?.inner || '';

  const tags = [];
  const props = [];
  for (const prop of extractDivs(firstStats, 'property')) {
    if (/class="[^"]*GemTags/.test(prop.inner)) {
      for (const kw of prop.inner.matchAll(/<span class="KeywordPopups"[^>]*>([\s\S]*?)<\/span>/g)) {
        const tag = plain(kw[1]);
        if (tag && !tags.includes(tag)) tags.push(tag);
      }
      if (!tags.length) {
        const raw = plain(prop.inner);
        for (const part of raw.split(',')) {
          const tag = part.trim();
          if (tag && !tags.includes(tag)) tags.push(tag);
        }
      }
      continue;
    }
    const text = plain(prop.inner);
    if (!text) continue;
    const kv = splitLabel(text);
    props.push(kv.l ? { l: kv.l, v: kv.v } : { l: '', v: text });
  }

  const reqs = [];
  for (const req of extractDivs(firstStats, 'requirements')) {
    const text = plain(req.inner);
    if (!text) continue;
    const kv = splitLabel(text);
    reqs.push(kv.l ? { l: kv.l, v: kv.v } : { l: '', v: text });
  }

  const desc = descM ? plain(descM[1]) : '';
  const note = noteM ? plain(noteM[1]) : '';
  const qualityTitleM = /<div class="quality-text">([\s\S]*?)<\/div>/.exec(html);
  const qualityTitle = qualityTitleM ? plain(qualityTitleM[1]) : '';

  const collectMods = (statsInner) => {
    const lines = [];
    const quality = [];
    for (const mod of extractDivs(statsInner, 'explicitMod')) {
      const line = toRichLine(mod.inner);
      if (line.t) lines.push(line);
    }
    for (const mod of extractDivs(statsInner, 'qualityMod')) {
      const line = toRichLine(mod.inner);
      if (line.t) quality.push(line);
    }
    return { lines, quality };
  };

  const blocks = [];
  const first = collectMods(firstStats);
  if (first.lines.length || first.quality.length) {
    blocks.push({ title: '', lines: first.lines, quality: first.quality });
  }
  for (let i = 1; i < statsBlocks.length; i++) {
    const header = headers[i - 1];
    const title = header ? plain(header.inner) : '';
    if (!title || /^(Скрыто|Hidden)$/i.test(title)) continue; // служебные скрытые наборы статов poe2db
    const mods = collectMods(statsBlocks[i].inner);
    if (mods.lines.length || mods.quality.length) {
      blocks.push({ title, lines: mods.lines, quality: mods.quality });
    }
  }

  return { name, type, tags, props, reqs, desc, note, qualityTitle, blocks, iconUrl: iconM ? iconM[1] : '' };
}

// ─────────────────────────── загрузка и сборка ───────────────────────────

async function loadHover(entry, key) {
  fs.mkdirSync(HOVER_DIR, { recursive: true });
  const file = path.join(HOVER_DIR, key + '.html');
  if (!REFRESH && fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
  if (!entry.hover) throw new Error('нет ссылки data-hover');
  const url = entry.hover.startsWith('?') ? `${BASE_URL}/ru/hover${entry.hover}` : entry.hover;
  const html = await fetchText(url);
  fs.writeFileSync(file, html, 'utf8');
  return html;
}

async function downloadIcon(entry, stem) {
  const url = entry.iconUrl;
  if (!url) return '';
  const slug = stem || slugify(entry.slug);
  const cached = path.join(ICON_CACHE_DIR, slug + '.webp');
  fs.mkdirSync(ICON_CACHE_DIR, { recursive: true });
  let buf;
  if (!REFRESH && fs.existsSync(cached)) buf = fs.readFileSync(cached);
  else {
    try {
      buf = await fetchBuffer(url);
    } catch (error) {
      console.warn(`\n  иконка не скачана для ${entry.slug}: ${error.message}`);
      return '';
    }
    fs.writeFileSync(cached, buf);
  }
  fs.mkdirSync(ICON_DIR, { recursive: true });
  fs.writeFileSync(path.join(ICON_DIR, slug + '.webp'), buf);
  return `assets/skill-icons/${slug}.webp`;
}

async function downloadUiAssets() {
  fs.mkdirSync(UI_DIR, { recursive: true });
  for (const [url, name] of UI_ASSETS) {
    const file = path.join(UI_DIR, name);
    if (!REFRESH && fs.existsSync(file) && fs.statSync(file).size > 0) continue;
    try {
      const buf = await fetchBuffer(url);
      fs.writeFileSync(file, buf);
    } catch (error) {
      console.warn(`  элемент оформления не скачан (${name}): ${error.message}`);
    }
  }
}

async function main() {
  const skillsData = JSON.parse(fs.readFileSync(SKILLS_FILE, 'utf8'));
  const all = [...skillsData.active.map((s) => ({ gem: s, kind: 'active' })), ...skillsData.supports.map((s) => ({ gem: s, kind: 'support' }))];
  console.log(`Умений в game-skills.json: ${all.length} (активных ${skillsData.active.length}, поддержек ${skillsData.supports.length})`);

  console.log('Загружаем индекс poe2db.tw/ru/Gem…');
  const indexHtml = await loadIndex();
  const entries = parseIndex(indexHtml);
  // В индексе poe2db встречаются одноимённые активные умения и поддержки (Unleash, Crater и др.);
  // различаем их по иконке: у поддержек она лежит в каталоге /support/.
  const isSupportEntry = (entry) => /\/support\//i.test(entry.iconUrl || '');
  const groups = new Map();
  for (const entry of entries) {
    if (!groups.has(entry.key)) groups.set(entry.key, []);
    groups.get(entry.key).push(entry);
  }
  const byKey = new Map();
  const byKeySupport = new Map();
  for (const [key, list] of groups) {
    byKey.set(key, list.find((entry) => !isSupportEntry(entry)) || list[0]);
    byKeySupport.set(key, list.find(isSupportEntry) || list[0]);
  }
  console.log(`Записей в индексе: ${entries.length}, уникальных ключей: ${byKey.size}`);

  const missing = [];
  const queue = [];
  for (const item of all) {
    const { gem, kind } = item;
    const key = normalizeKey(gem.name);
    const active = byKey.get(key);
    const support = byKeySupport.get(key);
    const entry = kind === 'support' ? (support || active) : (active || support);
    if (!entry) { missing.push(`${kind}: ${gem.name}`); continue; }
    const collides = Boolean(active && support && active !== support);
    const variant = collides ? (kind === 'support' ? 'support' : 'active') : '';
    queue.push({
      gem,
      kind,
      entry,
      cacheKey: variant === 'support' ? `${key}--support` : key,
      iconSlug: variant === 'support' ? `${slugify(entry.slug)}-support` : slugify(entry.slug),
      slug: variant === 'support' ? `${entry.slug}-support` : entry.slug,
    });
  }

  console.log(`Скачиваем и разбираем подсказки: ${queue.length}…`);
  const rawItems = [];
  let icons = 0;
  await runPool(queue, async ({ gem, kind, entry, cacheKey, iconSlug, slug }) => {
    try {
      const html = await loadHover(entry, cacheKey);
      const parsed = parseHover(html);
      const iconPath = await downloadIcon(entry, iconSlug);
      if (iconPath) icons++;
      rawItems.push({ gem, kind, entry, slug, parsed, iconPath });
    } catch (error) {
      missing.push(`${kind}: ${gem.name} — ${error.message}`);
    }
  });

  if (missing.length) {
    console.warn(`\nНе сопоставлено/не разобрано (${missing.length}):\n  ${missing.join('\n  ')}`);
  }

  console.log('Локализуем оставшиеся английские строки…');
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  let mtCache = {};
  if (fs.existsSync(MT_CACHE_FILE)) {
    try { mtCache = JSON.parse(fs.readFileSync(MT_CACHE_FILE, 'utf8')); } catch { mtCache = {}; }
  }
  const cacheBefore = Object.keys(mtCache).length;

  const cleanPair = async (text) => translateText(cleanText(text), mtCache);
  const cleanLine = async (line) => {
    const t = await cleanPair(line.t);
    if (!t) return null;
    const out = { t };
    if (line.v) out.v = line.v.map((v) => cleanText(v));
    return out;
  };

  const gems = {};
  let translated = 0;
  for (const item of rawItems) {
    const { gem, entry, parsed, iconPath, slug } = item;
    let name = cleanText(parsed.name || entry.name || gem.name);
    if (NAME_OVERRIDES[name]) name = NAME_OVERRIDES[name];
    if (!hasCyrillic(name)) name = NAME_OVERRIDES[name] || name;

    const type = cleanText(parsed.type);
    const tags = parsed.tags.map((t) => cleanText(t)).filter(Boolean);
    const props = [];
    for (const p of parsed.props) {
      const l = cleanText(p.l);
      const v = await cleanPair(p.v);
      props.push(l ? { l, v } : { l: '', v });
    }
    const reqs = [];
    for (const r of parsed.reqs) {
      const l = cleanText(r.l);
      const v = await cleanPair(r.v);
      reqs.push(l ? { l, v } : { l: '', v });
    }
    const desc = await cleanPair(parsed.desc || '');
    const note = cleanText(parsed.note || '');
    const qualityTitle = cleanText(parsed.qualityTitle || '');
    const blocks = [];
    for (const b of parsed.blocks) {
      const title = await cleanPair(b.title || '');
      const lines = [];
      for (const l of b.lines) { const line = await cleanLine(l); if (line) lines.push(line); }
      const quality = [];
      for (const l of b.quality) { const line = await cleanLine(l); if (line) quality.push(line); }
      if (lines.length || quality.length) {
        const block = { title, lines, quality };
        blocks.push(block);
      }
    }
    if (desc && hasCyrillic(desc) !== hasCyrillic(parsed.desc || '')) translated++;
    const out = { name, type, tags, props, reqs, desc, blocks, slug };
    if (qualityTitle) out.qualityTitle = qualityTitle;
    if (note) out.note = note;
    if (iconPath) out.icon = iconPath;
    gems[gem.id] = out;
  }

  if (REFRESH) {
    // При --refresh кэш переводов не сбрасываем: это дорогие ручные/машинные строки.
  }
  fs.writeFileSync(MT_CACHE_FILE, JSON.stringify(mtCache, null, 1), 'utf8');
  const newTranslations = Object.keys(mtCache).length - cacheBefore;

  await downloadUiAssets();

  const withDesc = Object.values(gems).filter((g) => g.desc && g.desc.trim()).length;
  const withBlocks = Object.values(gems).filter((g) => g.blocks.length).length;
  const payload = {
    _meta: {
      generatedAt: new Date().toISOString(),
      source: {
        name: 'PoE2DB — Path of Exile 2 (русская локализация)',
        url: INDEX_URL,
        note: 'Названия, описания, характеристики и иконки умений принадлежат их правообладателям.',
      },
      counts: {
        total: Object.keys(gems).length,
        active: skillsData.active.filter((s) => gems[s.id]).length,
        supports: skillsData.supports.filter((s) => gems[s.id]).length,
        withDescription: withDesc,
        withStatBlocks: withBlocks,
        icons,
        translated,
      },
    },
    gems,
  };
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(payload), 'utf8');
  const kb = (fs.statSync(OUT_FILE).size / 1024).toFixed(0);
  console.log(`\nГотово: ${Object.keys(gems).length}/${all.length} умений (${withDesc} с описанием, ${withBlocks} с блоками статов, ${icons} иконок, новых переводов: ${newTranslations}).`);
  console.log(`  → ${path.relative(ROOT, OUT_FILE)}: ${kb} КБ`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

module.exports = {
  parseHover,
  parseIndex,
  cleanText,
  stripGameMarkup,
  localizeUnits,
  normalizeKey,
  hasEnglish,
  applyPostFixes,
  translateText,
};
