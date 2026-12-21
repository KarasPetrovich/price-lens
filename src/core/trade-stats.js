'use strict';

const { cleanLine, nameKey } = require('./text');

/**
 * Справочник статов официальной торговли Path of Exile 2.
 *
 * Trade2 отдаёт два локализованных справочника:
 *   GET https://www.pathofexile.com/api/trade2/data/stats
 *   GET https://ru.pathofexile.com/api/trade2/data/stats
 *
 * Строки предмета в буфере обмена и шаблоны статов используют один и тот же
 * локализованный текст, поэтому строка "+30 к максимуму здоровья" надёжно
 * сопоставляется с explicit.stat_3299347043 без таблицы переводов.
 */

const DOMAIN_TAGS = new Map([
  ['implicit', 'implicit'],
  ['rune', 'rune'],
  ['augment', 'rune'],
  ['fractured', 'fractured'],
  ['desecrated', 'desecrated'],
  ['crafted', 'crafted'],
  ['enchant', 'enchant'],
  ['pseudo', 'pseudo'],
  ['sanctum', 'sanctum'],
]);

const DOMAIN_PRIORITY = ['explicit', 'implicit', 'rune', 'fractured', 'crafted', 'desecrated', 'enchant', 'sanctum'];
const LOCAL_MARKER = /\((?:local|на предмете)\)/i;
const TRAILING_DOMAIN_TAG = /\s*\((implicit|rune|augment|fractured|desecrated|crafted|enchant|pseudo|sanctum)\)\s*$/i;
const ROLL_RANGE = /\s*\(\s*[+\-−]?\d+(?:[.,]\d+)?\s*(?:[-–—−]|\.\.|…)\s*[+\-−]?\d+(?:[.,]\d+)?\s*%?\s*\)/g;

/**
 * Расширенное описание предмета в PoE 2 показывает диапазон ролла прямо
 * в строке мода: "Добавляет от 1 до 6(6-10) урона от молнии" или
 * "65(65-84)% увеличение физического урона". Для сопоставления со
 * справочником Trade2 и отправки фильтра нужен только фактический ролл.
 */
function stripRollRanges(value) {
  return String(value ?? '').replace(ROLL_RANGE, '');
}

/**
 * Домен мода из служебной строки расширенного копирования:
 * "{ Очернённое Префикс ... }", "{ Desecrated Prefix ... }" и т. п.
 */
function domainHintFromMetadata(raw) {
  const text = String(raw ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/ё/g, 'е');
  if (!text) return null;
  if (/desecrat|очерн|оскверн/.test(text)) return 'desecrated';
  if (/fractur|раскол|закрепл/.test(text)) return 'fractured';
  if (/crafted|создан|ремесл/.test(text)) return 'crafted';
  if (/enchant|зачар/.test(text)) return 'enchant';
  if (/rune|augment|рун/.test(text)) return 'rune';
  if (/implicit|неявн/.test(text)) return 'implicit';
  if (/prefix|suffix|префикс|суффикс/.test(text)) return 'explicit';
  return null;
}

/**
 * Приводит строку стата или шаблон Trade2 к сравнимому виду:
 * числа и знаки перед ними заменяются на #, регистр и пунктуация — нормализуются.
 */
function normalizeStatText(value) {
  let text = stripRollRanges(String(value ?? ''))
    .normalize('NFKC')
    .replace(/\u00A0/g, ' ')
    .replace(/\r?\n/g, ' ');
  // Trade2 иногда размечает слова как [Cold|холода]; для сопоставления
  // достаточно видимой части.
  text = text.replace(/\[([^[\]|]+)\|([^[\]|]+)\]/g, '$1');
  text = text.replace(/[−–—]/g, '-').replace(/[’‘`´]/g, "'");
  text = text.replace(/(^|[\s(])\+(?=\s*(?:\d|#))/g, '$1');
  text = text.replace(/(^|[\s(])-\s*(?=\d)/g, '$1');
  text = text.replace(/\d+(?:[.,]\d+)?/g, '#');
  text = text.replace(/-\s*#/g, '#');
  text = text.toLowerCase().replace(/ё/g, 'е');
  return text
    .replace(/[^a-zа-я0-9#%]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Вариант шаблона без пометки (Local) / (На предмете). Она есть только
 * у справочника Trade2 и никогда не пишется в строке мода из буфера.
 */
function normalizeCoreStatText(value) {
  return normalizeStatText(String(value ?? '').replace(new RegExp(LOCAL_MARKER.source, 'gi'), ' '));
}

/**
 * Отделяет от строки мода доменную пометку, которую добавляет расширенное
 * копирование: (implicit), (rune), (fractured), (desecrated) и т. п.
 */
function parseDomainTag(rawLine) {
  let text = cleanLine(rawLine);
  const tags = [];
  for (let i = 0; i < 3; i++) {
    text = stripRollRanges(text).trim();
    const match = TRAILING_DOMAIN_TAG.exec(text);
    if (!match) break;
    tags.unshift(match[1].toLowerCase());
    text = text.slice(0, match.index).trim();
  }
  text = stripRollRanges(text).trim();
  const explicitDomain =
    [...tags]
      .reverse()
      .map((tag) => DOMAIN_TAGS.get(tag))
      .find(Boolean) || null;
  return { text, domainHint: explicitDomain, domainTags: tags };
}

/** Числа мода в порядке появления; запятая поддерживается как десятичный разделитель. */
function extractModNumbers(rawLine) {
  const { text } = parseDomainTag(rawLine);
  const matches = text.match(/[+\-−]?\d+(?:[.,]\d+)?/g) || [];
  return matches
    .map((token) => Number(token.replace('−', '-').replace(',', '.')))
    .filter((number) => Number.isFinite(number));
}

function isLocalTemplate(text) {
  return LOCAL_MARKER.test(String(text ?? ''));
}

function isUsableGroup(groupId) {
  // pseudo-статы — это агрегаты торгового сайта, а не мод предмета;
  // остальные группы (explicit, implicit, rune, fractured и т. д.) реальны.
  return groupId !== 'pseudo' && groupId !== 'skill';
}

function addToIndex(map, key, entry) {
  if (!key) return;
  const list = map.get(key);
  if (list) list.push(entry);
  else map.set(key, [entry]);
}

/**
 * Строит индекс по ответу /api/trade2/data/stats.
 * @param {{result?: Array}} payload
 */
function buildStatCatalog(payload) {
  const exact = new Map();
  const core = new Map();
  const entries = [];
  const groups = Array.isArray(payload?.result) ? payload.result : [];

  for (const group of groups) {
    if (!group || !Array.isArray(group.entries)) continue;
    for (const raw of group.entries) {
      if (!raw || typeof raw.id !== 'string' || typeof raw.text !== 'string') continue;
      const domain = raw.id.split('.')[0];
      if (!isUsableGroup(domain)) continue;
      const entry = {
        id: raw.id,
        statKey: raw.id.slice(raw.id.indexOf('.') + 1),
        text: raw.text,
        group: domain,
        type: raw.type || domain,
        isLocal: isLocalTemplate(raw.text),
        normalized: normalizeStatText(raw.text),
        coreNormalized: normalizeCoreStatText(raw.text),
      };
      if (!entry.normalized) continue;
      entries.push(entry);
      addToIndex(exact, entry.normalized, entry);
      addToIndex(core, entry.coreNormalized, entry);
    }
  }

  function pickCandidate(candidates, options = {}) {
    if (!candidates.length) return null;
    const {
      domainHint = null,
      preferredDomains = DOMAIN_PRIORITY,
      itemCategory = '',
      itemClass = '',
      rawText = '',
    } = options;
    let pool = candidates;
    const domains = domainHint ? [domainHint] : preferredDomains;
    for (const domain of domains) {
      const subset = pool.filter((entry) => entry.group === domain);
      if (subset.length) {
        pool = subset;
        break;
      }
    }
    // (Local) есть и у глобальных, и у локальных версий одного мода.
    // Какие именно версии локальные, зависит от типа стата и слота:
    // защита локальна для брони, скорость атаки и меткость — для оружия,
    // блок — для щитов/фокусов. На перчатках скорость атаки глобальная.
    const coreText = pool.find((entry) => entry.isLocal)?.coreNormalized || pool[0].coreNormalized;
    const classText = String(itemClass || '');
    const isShieldLike = /(?:shield|buckler|focus|щит|фокус|баклер)/i.test(classText);
    const isQuiver = /(?:quiver|колчан)/i.test(classText);
    const isDefenceStat =
      /(?:maximum energy shield|evasion rating|to armour|increased energy shield|increased evasion rating|increased armour)/.test(
        coreText
      ) || /(?:энергетического щита|уклонени|к броне|брони|броню)/.test(coreText);
    const isWeaponLocalStat =
      /(?:increased attack speed|to accuracy rating)/.test(coreText) || /(?:скорости атаки|меткости)/.test(coreText);
    const isBlockStat = /increased block chance/.test(coreText) || /шанса блока/.test(coreText);
    const wantsLocal =
      LOCAL_MARKER.test(rawText) ||
      (isDefenceStat && itemCategory === 'armour' && !isQuiver) ||
      (isWeaponLocalStat && itemCategory === 'weapon') ||
      (isBlockStat && itemCategory === 'armour' && isShieldLike);
    const local = pool.filter((entry) => entry.isLocal === wantsLocal);
    if (local.length) pool = local;
    else {
      const fallback = pool.filter((entry) => entry.isLocal !== wantsLocal);
      if (fallback.length) pool = fallback;
    }
    // Порядок в справочнике Trade2 стабилен; из одинаковых по смыслу
    // вариантов берём первый.
    return pool[0] || null;
  }

  function matchLine(rawLine, options = {}) {
    if (typeof rawLine !== 'string') return null;
    const parsed = parseDomainTag(rawLine);
    if (!parsed.text) return null;
    const normalized = normalizeStatText(parsed.text);
    const coreNormalized = normalizeCoreStatText(parsed.text);
    const candidates = [];
    const seen = new Set();
    for (const entry of [...(exact.get(normalized) || []), ...(core.get(coreNormalized) || [])]) {
      if (seen.has(entry.id)) continue;
      seen.add(entry.id);
      candidates.push(entry);
    }
    const chosen = pickCandidate(candidates, {
      domainHint: parsed.domainHint || options.domainHint || null,
      preferredDomains: options.preferredDomains || DOMAIN_PRIORITY,
      itemCategory: options.itemCategory || '',
      itemClass: options.itemClass || '',
      rawText: parsed.text,
    });
    if (!chosen) return null;
    return {
      ...chosen,
      raw: parsed.text,
      domainHint: parsed.domainHint || null,
    };
  }

  return {
    size: entries.length,
    entries,
    exact,
    core,
    matchLine,
    hasExact: (text) => exact.has(normalizeStatText(text)),
  };
}

/**
 * Индекс базовых типов из /api/trade2/data/items. Для магических предметов
 * имя содержит префикс/суффикс, поэтому базовый тип ищется как самое длинное
 * название базы внутри имени.
 */
function buildItemCatalog(payload) {
  const byKey = new Map();
  const groups = Array.isArray(payload?.result) ? payload.result : [];
  for (const group of groups) {
    if (!group || !Array.isArray(group.entries)) continue;
    for (const raw of group.entries) {
      if (!raw || typeof raw.type !== 'string') continue;
      const type = cleanLine(raw.type);
      const key = nameKey(type);
      if (!key) continue;
      const list = byKey.get(key) || [];
      // В одной группе один и тот же тип может повторяться с разным text/name
      // (особые реликвии); категория у них одинаковая.
      if (!list.some((entry) => entry.type === type)) list.push({ type, category: group.id || '' });
      byKey.set(key, list);
    }
  }

  function exact(name) {
    return (byKey.get(nameKey(name)) || [])[0] || null;
  }

  function findBaseInName(name) {
    const full = nameKey(name);
    if (!full) return null;
    let best = null;
    let bestLength = 0;
    const padded = ` ${full} `;
    for (const [key, list] of byKey) {
      if (key.length < 3 || key.length <= bestLength) continue;
      if (!padded.includes(` ${key} `)) continue;
      bestLength = key.length;
      best = list[0];
    }
    return best;
  }

  return { size: [...byKey.values()].reduce((sum, list) => sum + list.length, 0), byKey, exact, findBaseInName };
}

module.exports = {
  DOMAIN_TAGS,
  DOMAIN_PRIORITY,
  stripRollRanges,
  domainHintFromMetadata,
  normalizeStatText,
  normalizeCoreStatText,
  parseDomainTag,
  extractModNumbers,
  buildStatCatalog,
  buildItemCatalog,
};
