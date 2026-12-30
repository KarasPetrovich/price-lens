'use strict';

/**
 * Пересчёт цен между Divine, Exalted и Chaos.
 *
 * Модуль работает и в Node (тесты, main), и в renderer как глобальный
 * `PriceLensCurrency`: политика CSP разрешает только локальные скрипты,
 * поэтому отдельная сборка не нужна.
 */
(function init(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PriceLensCurrency = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function createCurrencyTools() {
  const CURRENCIES = Object.freeze([
    { id: 'divine', label: 'Divine' },
    { id: 'exalted', label: 'Exalted' },
    { id: 'chaos', label: 'Chaos' },
  ]);
  const LABELS = Object.freeze({ divine: 'Divine', exalted: 'Exalted', chaos: 'Chaos' });
  const IDS = Object.freeze(CURRENCIES.map((currency) => currency.id));

  function positive(value) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : null;
  }

  /** Курс выбранной валюты к Divine: 1 Divine = rates.exalted Exalted. */
  function rateFor(currency, rates = {}) {
    if (currency === 'divine') return 1;
    if (currency === 'exalted') return positive(rates?.exalted);
    if (currency === 'chaos') return positive(rates?.chaos);
    return null;
  }

  function fromDivine(value, currency, rates = {}) {
    const number = Number(value);
    if (!Number.isFinite(number)) return null;
    const rate = rateFor(currency, rates);
    return rate == null ? null : number * rate;
  }

  function toDivine(value, currency, rates = {}) {
    const number = Number(value);
    if (!Number.isFinite(number)) return null;
    const rate = rateFor(currency, rates);
    return rate == null ? null : number / rate;
  }

  function normalize(currency) {
    return IDS.includes(currency) ? currency : 'divine';
  }

  function available(rates = {}) {
    return CURRENCIES.filter((currency) => rateFor(currency.id, rates) != null);
  }

  return { CURRENCIES, LABELS, IDS, rateFor, fromDivine, toDivine, normalize, available };
});
