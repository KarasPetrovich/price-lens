'use strict';

/**
 * Ключ для сравнения названий предметов:
 * регистр, тип апострофа, лишние пробелы и неразрывные пробелы не важны.
 */
function nameKey(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .replace(/[\u2018\u2019\u02BC\u0060\u00B4]/g, "'")
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/\u00A0/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Компактный ключ для сопоставления английского названия со слагом poe2db:
 * "Architect's Orb" и "Architects_Orb" дают один и тот же ключ.
 */
function slugKey(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '');
}

function containsCyrillic(value) {
  return /[А-Яа-яЁё]/.test(String(value ?? ''));
}

function cleanLine(value) {
  return String(value ?? '')
    .replace(/\u00A0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

module.exports = { nameKey, slugKey, containsCyrillic, cleanLine };
