'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const currency = require('../src/core/currency');

const RATES = { exalted: 361.9, chaos: 13.49 };

test('курсы и пересчёт из Divine в Divine, Exalted и Chaos', () => {
  assert.equal(currency.rateFor('divine', RATES), 1);
  assert.equal(currency.rateFor('exalted', RATES), 361.9);
  assert.equal(currency.rateFor('chaos', RATES), 13.49);
  assert.equal(currency.rateFor('mirror', RATES), null);

  assert.equal(currency.fromDivine(2, 'divine', RATES), 2);
  assert.ok(Math.abs(currency.fromDivine(2, 'exalted', RATES) - 723.8) < 1e-9);
  assert.ok(Math.abs(currency.fromDivine(2, 'chaos', RATES) - 26.98) < 1e-9);
  assert.ok(Math.abs(currency.toDivine(361.9, 'exalted', RATES) - 1) < 1e-9);
  assert.ok(Math.abs(currency.toDivine(13.49, 'chaos', RATES) - 1) < 1e-9);
});

test('без загруженного курса невыбранная валюта недоступна, Divine работает всегда', () => {
  assert.equal(currency.rateFor('exalted', {}), null);
  assert.equal(currency.fromDivine(5, 'exalted', {}), null);
  assert.equal(currency.fromDivine(5, 'divine', {}), 5);
  assert.deepEqual(currency.available({}).map((item) => item.id), ['divine']);
  assert.deepEqual(currency.available({ exalted: 100 }).map((item) => item.id), ['divine', 'exalted']);
  assert.deepEqual(currency.available(RATES).map((item) => item.id), ['divine', 'exalted', 'chaos']);
});

test('normalize не пропускает неизвестную валюту и сохраняет допустимую', () => {
  assert.equal(currency.normalize('chaos'), 'chaos');
  assert.equal(currency.normalize('exalted'), 'exalted');
  assert.equal(currency.normalize('divine'), 'divine');
  assert.equal(currency.normalize('mirror'), 'divine');
  assert.equal(currency.normalize(null), 'divine');
  assert.deepEqual(currency.CURRENCIES.map((item) => item.label), ['Divine', 'Exalted', 'Chaos']);
});
