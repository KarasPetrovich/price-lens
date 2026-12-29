'use strict';

/**
 * Русская локализация «Конфигуратора крафта».
 * Данные (craft-ru.json) собираются скриптом scripts/build-craft-ru.js:
 *  - официальные названия валют, эссенций и знамений (poe.ninja RU / poe2db.tw/ru);
 *  - официальные названия баз предметов (poe2db.tw/ru);
 *  - русские шаблоны строк модов и имплиситов (с сохранением диапазонов (min-max)).
 */

const data = require('./data/craft-ru.json');

const VARIANT_PREFIX_RE = /^\{variant:\d+\}/;

function ruModTemplate(line) {
  const key = String(line ?? '');
  if (Object.prototype.hasOwnProperty.call(data.modLines, key)) return data.modLines[key];
  const bare = key.replace(VARIANT_PREFIX_RE, '');
  if (Object.prototype.hasOwnProperty.call(data.modLines, bare)) return data.modLines[bare];
  return key;
}

function ruModTemplates(lines) {
  return (Array.isArray(lines) ? lines : []).map((line) => ruModTemplate(line));
}

/** Русские шаблоны имплиситов базы: префикс {variant:N} в интерфейсе не показываем. */
function ruImplicitLines(implicit) {
  return String(implicit || '')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((line) => ruModTemplate(line).replace(VARIANT_PREFIX_RE, ''));
}

function ruBaseName(name) {
  const key = String(name ?? '');
  return data.baseNames[key] || key;
}

function ruCurrency(id, fallback) {
  return data.currencies[id] || fallback || id;
}

function ruEssence(name) {
  return data.essences[name] || name;
}

function ruOmen(id, fallback) {
  return data.omens[id] || fallback || id;
}

/** Русское название любой «единицы стоимости» из симулятора: валюта, эссенция или знамение. */
function ruCostKeyName(key, fallback) {
  const raw = String(key || '');
  if (raw.startsWith('omen:')) return ruOmen(raw.slice('omen:'.length), fallback);
  if (raw.startsWith('essence:')) return fallback || raw;
  return ruCurrency(raw, fallback);
}

module.exports = {
  data,
  ruModTemplate,
  ruModTemplates,
  ruImplicitLines,
  ruBaseName,
  ruCurrency,
  ruEssence,
  ruOmen,
  ruCostKeyName,
};
