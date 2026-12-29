'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { CraftEngine, mulberry32, renderTemplateLines } = require('../src/core/craft-engine');

const engine = new CraftEngine();
const rings = engine.bases.filter((b) => b.type === 'Ring');
const ring = rings.find((b) => b.name === 'Sapphire Ring') || rings[0];
const bodyBase = engine.bases.find((b) => b.type === 'Body Armour' && b.req.level >= 40 && b.req.level <= 60 && b.armour);
const lifeEssence = engine.essences.find((e) => e.name === 'Essence of the Body');
const perfectLifeEssence = engine.essences.find((e) => e.name === 'Perfect Essence of the Body');

function makeRare(baseId, itemLevel, seed = 1) {
  const rng = mulberry32(seed);
  let item = engine.createItem({ baseId, itemLevel, rng });
  for (const currency of ['transmutation', 'augmentation', 'regal', 'exalted', 'exalted', 'exalted']) {
    const res = engine.applyCurrency(item, currency, { rng });
    assert.equal(res.ok, true, `${currency}: ${res.error || ''}`);
    item = res.item;
  }
  return item;
}

test('пул модов учитывает теги базы, item level и положительные веса', () => {
  const pool = engine.poolFor(ring.id, 80);
  assert.ok(pool.prefixes.length > 100);
  assert.ok(pool.suffixes.length > 100);
  assert.ok(pool.corrupted.length > 0);
  const low = engine.poolFor(ring.id, 1);
  assert.ok(low.prefixes.every((entry) => entry.level <= 1));
  assert.ok(low.prefixes.length < pool.prefixes.length);
  // У кольца не должно быть модов брони (тег body_armour есть только у брони)
  const bodyOnly = pool.prefixes.find((entry) => entry.id === 'LocalIncreasedArmourAndEvasion5');
  assert.equal(bodyOnly, undefined);
  // Вес каждого мода положителен
  assert.ok(pool.prefixes.every((entry) => entry.weight > 0));
  // Каждая база имеет тег, по которому мод выбирается по максимальному весу
  assert.ok(ring.tags.includes('default'));
});

test('Transmutation → Augmentation → Regal → Exalted заполняют предмет до 6 аффиксов', () => {
  const rng = mulberry32(10);
  let item = engine.createItem({ baseId: ring.id, itemLevel: 80, rng });
  assert.equal(item.rarity, 'normal');
  let res = engine.applyCurrency(item, 'transmutation', { rng });
  assert.equal(res.ok, true);
  item = res.item;
  assert.equal(item.rarity, 'magic');
  assert.equal(item.mods.length, 1);
  res = engine.applyCurrency(item, 'augmentation', { rng });
  assert.equal(res.ok, true);
  item = res.item;
  assert.equal(item.mods.length, 2);
  const third = engine.applyCurrency(item, 'augmentation', { rng });
  assert.equal(third.ok, false);
  assert.equal(third.code, 'ITEM_FULL');
  res = engine.applyCurrency(item, 'regal', { rng });
  assert.equal(res.ok, true);
  item = res.item;
  assert.equal(item.rarity, 'rare');
  assert.equal(item.mods.length, 3);
  for (let i = 0; i < 3; i++) {
    res = engine.applyCurrency(item, 'exalted', { rng });
    assert.equal(res.ok, true);
    item = res.item;
  }
  assert.equal(item.mods.length, 6);
  assert.equal(engine.counts(item).p, 3);
  assert.equal(engine.counts(item).s, 3);
  const full = engine.applyCurrency(item, 'exalted', { rng });
  assert.equal(full.ok, false);
  assert.equal(full.code, 'ITEM_FULL');
  // Моды не повторяют группу
  assert.equal(new Set(item.mods.map((m) => m.group)).size, 6);
});

test('Greater/Perfect валюты требуют минимальный уровень мода', () => {
  const rng = mulberry32(11);
  const item = engine.createItem({ baseId: ring.id, itemLevel: 85, rng });
  const res = engine.applyCurrency(item, 'transmutation_greater', { rng });
  assert.equal(res.ok, true);
  const mod = res.item.mods[0];
  assert.ok(mod.level >= 44, `уровень мода ${mod.level} должен быть >= 44`);
  const perfect = engine.applyCurrency(item, 'transmutation_perfect', { rng });
  assert.ok(perfect.item.mods[0].level >= 70);
  // На низком item level Perfect-сфера не находит модов и не ломает предмет
  const lowItem = engine.createItem({ baseId: ring.id, itemLevel: 30, rng });
  const fail = engine.applyCurrency(lowItem, 'transmutation_perfect', { rng });
  assert.equal(fail.ok, false);
  assert.equal(fail.code, 'NO_MODS');
  assert.equal(lowItem.rarity, 'normal');
});

test('Orb of Alchemy создаёт редкий предмет с 4 модами, знамения управляют типами', () => {
  const rng = mulberry32(12);
  const normal = engine.createItem({ baseId: ring.id, itemLevel: 80, rng });
  const plain = engine.applyCurrency(normal, 'alchemy', { rng });
  assert.equal(plain.ok, true);
  assert.equal(plain.item.rarity, 'rare');
  assert.equal(plain.item.mods.length, 4);
  const sin = engine.applyCurrency(normal, 'alchemy', { rng, omen: 'sinistral_alchemy' });
  assert.equal(sin.ok, true);
  const counts = engine.counts(sin.item);
  assert.equal(counts.p, 3);
  assert.equal(counts.s, 1);
  const dex = engine.applyCurrency(normal, 'alchemy', { rng, omen: 'dextral_alchemy' });
  assert.equal(engine.counts(dex.item).s, 3);
  assert.equal(engine.counts(dex.item).p, 1);
  // Алхимия на волшебном предмете заменяет моды
  const magic = engine.applyCurrency(normal, 'transmutation', { rng }).item;
  const fromMagic = engine.applyCurrency(magic, 'alchemy', { rng });
  assert.equal(fromMagic.ok, true);
  assert.equal(fromMagic.item.mods.length, 4);
});

test('Chaos Orb заменяет один мод, знамение обстругивания убирает самый низкоуровневый', () => {
  const item = makeRare(ring.id, 80, 13);
  assert.equal(item.mods.length, 6);
  const rng = mulberry32(14);
  const res = engine.applyCurrency(item, 'chaos', { rng });
  assert.equal(res.ok, true);
  assert.equal(res.item.mods.length, 6);
  assert.equal(res.events.filter((e) => e.kind === 'removed').length, 1);
  assert.equal(res.events.filter((e) => e.kind === 'added').length, 1);
  // сырой предмет не мутирован
  assert.equal(item.mods.length, 6);
  const lowest = Math.min(...item.mods.map((m) => m.level));
  const whittle = engine.applyCurrency(item, 'chaos', { rng, omen: 'whittling' });
  assert.equal(whittle.ok, true);
  const removedEvent = whittle.events.find((e) => e.kind === 'removed');
  const removedMod = item.mods.find((m) => m.id === removedEvent.modId);
  assert.equal(removedMod.level, lowest);
  // Знамение левого стирания удаляет только префикс
  const pref = engine.applyCurrency(item, 'chaos', { rng, omen: 'sinistral_erasure' });
  const removedPref = pref.events.find((e) => e.kind === 'removed');
  assert.equal(removedPref.type, 'p');
});

test('Annulment снимает моды, не меняя редкость; знамения ограничивают выбор', () => {
  const item = makeRare(ring.id, 80, 15);
  const rng = mulberry32(16);
  const one = engine.applyCurrency(item, 'annulment', { rng });
  assert.equal(one.ok, true);
  assert.equal(one.item.rarity, 'rare');
  assert.equal(one.item.mods.length, 5);
  const pBefore = engine.counts(item).p;
  const sin = engine.applyCurrency(item, 'annulment', { rng, omen: 'sinistral_annulment' });
  assert.equal(sin.ok, true);
  assert.equal(engine.counts(sin.item).p, pBefore - 1);
  const sBefore = engine.counts(item).s;
  const dex = engine.applyCurrency(item, 'annulment', { rng, omen: 'dextral_annulment' });
  assert.equal(engine.counts(dex.item).s, sBefore - 1);
  // Greater Annulment снимает 2 мода
  const greater = engine.applyCurrency(item, 'annulment', { rng, omen: 'greater_annulment' });
  assert.equal(greater.ok, true);
  assert.equal(greater.item.mods.length, 4);
  assert.equal(engine.applyCurrency(greater.item, 'annulment', { rng, omen: 'greater_annulment' }).item.mods.length, 2);
});

test('Divine Orb перебрасывает значения, не меняя набор модов', () => {
  const item = makeRare(ring.id, 80, 17);
  const rng = mulberry32(18);
  const res = engine.applyCurrency(item, 'divine', { rng });
  assert.equal(res.ok, true);
  assert.deepEqual(res.item.mods.map((m) => m.id), item.mods.map((m) => m.id));
  assert.deepEqual(res.item.mods.map((m) => m.group), item.mods.map((m) => m.group));
  // Детерминизм: тот же seed — тот же результат
  const again = engine.applyCurrency(item, 'divine', { rng: mulberry32(18) });
  assert.deepEqual(again.item.mods.map((m) => m.rolls), res.item.mods.map((m) => m.rolls));
});

test('Vaal Orb оскверняет предмет и блокирует дальнейшие изменения', () => {
  const item = makeRare(ring.id, 80, 19);
  const rng = mulberry32(20);
  const res = engine.applyCurrency(item, 'vaal', { rng });
  assert.equal(res.ok, true);
  assert.equal(res.item.corrupted, true);
  assert.ok(res.events.some((e) => e.kind === 'corrupted'));
  for (const currency of ['exalted', 'chaos', 'divine', 'annulment', 'vaal']) {
    const next = engine.applyCurrency(res.item, currency, { rng });
    assert.equal(next.ok, false, currency);
    assert.equal(next.code, 'CORRUPTED');
  }
  // Знамение осквернения никогда не даёт исход «без изменений»
  for (let seed = 1; seed <= 30; seed++) {
    const outcome = engine.applyCurrency(item, 'vaal', { rng: mulberry32(seed), omen: 'corruption' });
    assert.equal(outcome.ok, true);
    assert.ok(outcome.events.some((e) => e.kind === 'rerolled' || e.kind === 'removed' || e.kind === 'corrupted_mod'), `seed ${seed}`);
  }
});

test('Fracturing Orb закрепляет мод, и его нельзя снять Chaos/Annulment', () => {
  const item = makeRare(ring.id, 80, 21);
  const rng = mulberry32(22);
  const res = engine.applyCurrency(item, 'fracturing', { rng });
  assert.equal(res.ok, true);
  const fractured = res.item.mods.filter((m) => m.fractured);
  assert.equal(fractured.length, 1);
  // повторное раскалывание запрещено
  const again = engine.applyCurrency(res.item, 'fracturing', { rng });
  assert.equal(again.ok, false);
  assert.equal(again.code, 'ALREADY_FRACTURED');
  // много раз снимаем аннулированием: закреплённый мод всегда остаётся
  let cur = res.item;
  for (let i = 0; i < 4; i++) {
    const step = engine.applyCurrency(cur, 'annulment', { rng });
    assert.equal(step.ok, true);
    cur = step.item;
    assert.ok(cur.mods.some((m) => m.uid === fractured[0].uid && m.fractured));
  }
  // на предмете с < 4 модами раскалывать нельзя
  const small = engine.createItem({ baseId: ring.id, itemLevel: 80, rng });
  const enchanted = engine.applyCurrency(small, 'transmutation', { rng }).item;
  assert.equal(engine.applyCurrency(enchanted, 'fracturing', { rng }).code, 'WRONG_RARITY');
});

test('Эссенции: обычная делает Magic → Rare с гарантированным модом, Perfect заменяет мод', () => {
  const rng = mulberry32(23);
  const normal = engine.createItem({ baseId: bodyBase.id, itemLevel: 80, rng });
  // обычная эссенция не работает на Normal
  assert.equal(engine.applyCurrency(normal, `essence:${lifeEssence.id}`, { rng }).code, 'WRONG_RARITY');
  const magic = engine.applyCurrency(normal, 'transmutation', { rng }).item;
  const res = engine.applyCurrency(magic, `essence:${lifeEssence.id}`, { rng });
  assert.equal(res.ok, true);
  assert.equal(res.item.rarity, 'rare');
  const guaranteed = res.item.mods.find((m) => m.id === 'IncreasedLife7');
  assert.ok(guaranteed, 'должен быть гарантированный мод IncreasedLife7');
  assert.equal(guaranteed.essence, true);
  assert.equal(guaranteed.type, 'p');
  // Perfect-эссенция требует Rare и заменяет мод
  assert.equal(engine.applyCurrency(magic, `essence:${perfectLifeEssence.id}`, { rng }).code, 'WRONG_RARITY');
  const rare = makeRare(bodyBase.id, 80, 24);
  const perfect = engine.applyCurrency(rare, `essence:${perfectLifeEssence.id}`, { rng });
  assert.equal(perfect.ok, true);
  assert.equal(perfect.item.mods.length, rare.mods.length);
  assert.ok(perfect.item.mods.some((m) => m.id === 'EssenceIncreasedLifePercent1'));
  // Неподходящая типу базы эссенция
  const weaponEssence = engine.essences.find((e) => e.kind === 'Physical' && e.tier === 'normal');
  const wrong = engine.applyCurrency(magic, `essence:${weaponEssence.id}`, { rng });
  assert.equal(wrong.ok, false);
  assert.equal(wrong.code, 'ESSENCE_NOT_APPLICABLE');
});

test('Очки шанса: addChance и nextStepReport считают долю веса целевых модов', () => {
  // Для normal-предмета openSlots = 0, поэтому шанс нулевой
  const normal = engine.createItem({ baseId: ring.id, itemLevel: 80, rng: mulberry32(25) });
  const info = engine.addChance(normal, { forceType: 'p', targets: [{ group: 'IncreasedLife' }] });
  assert.equal(info.chance, 0);
  // Ищем seed, при котором Transmutation даёт суффикс: тогда у магического предмета открыт префикс
  let magic = null;
  for (let seed = 1; seed < 200 && !magic; seed++) {
    const candidate = engine.applyCurrency(normal, 'transmutation', { rng: mulberry32(seed) }).item;
    if (candidate.mods[0]?.type === 's') magic = candidate;
  }
  assert.ok(magic, 'не найден суффиксный магический предмет');
  assert.equal(engine.openSlots(magic).p, 1);
  const report = engine.nextStepReport(magic, [{ group: 'IncreasedLife' }]);
  const row = report.find((r) => r.currencyId === 'regal');
  assert.ok(row);
  assert.equal(row.available, true);
  assert.ok(typeof row.chance === 'number' && row.chance > 0 && row.chance <= 1);
  // Сумма perTarget по всем модам группы должна равняться chance
  const sumPer = Object.values(row.perTarget).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sumPer - row.chance) < 1e-9);
  // Предзнаменование коронации левши ограничивает пул только префиксами
  const forced = report.find((r) => r.label.includes('коронации левши'));
  assert.ok(forced && forced.available);
  assert.ok(forced.chance >= row.chance);
  // Для осквернённого предмета действий нет
  const corrupted = { ...magic, corrupted: true };
  assert.equal(engine.nextStepReport(corrupted, [{ group: 'IncreasedLife' }]).length, 0);
});

test('Монте-Карло симуляция детерминирована по seed и считает стоимость по валютам', () => {
  const targets = [{ group: 'IncreasedLife' }, { group: 'FireResistance' }];
  const classic = engine.simulate({ baseId: ring.id, itemLevel: 80, targets, plan: { kind: 'classic' }, trials: 400, seed: 99 });
  const classicAgain = engine.simulate({ baseId: ring.id, itemLevel: 80, targets, plan: { kind: 'classic' }, trials: 400, seed: 99 });
  assert.equal(classic.ok, true);
  assert.equal(classic.successRate, classicAgain.successRate);
  assert.deepEqual(classic.perSuccess, classicAgain.perSuccess);
  assert.ok(classic.successRate > 0 && classic.successRate < 1);
  assert.ok(Math.abs(classic.expectedAttempts - 1 / classic.successRate) < 1e-9);
  assert.equal(classic.perAttempt.transmutation, 1);
  // В каждой попытке не больше 6 применений валюты
  assert.ok(classic.perAttempt.transmutation + classic.perAttempt.augmentation + classic.perAttempt.regal + classic.perAttempt.exalted <= 6.0001);
  // Эссенция тела гарантирует IncreasedLife → успех при цели только на эту группу равен 100%
  const essencePlan = engine.simulate({ baseId: bodyBase.id, itemLevel: 80, targets: [{ group: 'IncreasedLife' }], plan: { kind: 'essence', essenceId: lifeEssence.id }, trials: 200, seed: 5 });
  assert.equal(essencePlan.ok, true);
  assert.equal(essencePlan.successRate, 1);
  assert.ok(essencePlan.perSuccess[`essence:${lifeEssence.id}`] > 0);
  const exaltsUsed = essencePlan.perSuccess.exalted || 0;
  assert.ok(exaltsUsed >= 0 && exaltsUsed <= 4);
  // План без целей отклоняется уровнем выше (main), движок возвращает успех 100% при пустых целях — проверяем только структуру
  assert.equal(classic.stepErrors.length, 0);
});

test('renderTemplateLines подставляет значения роллов по порядку и форматирует предмет', () => {
  const lines = renderTemplateLines(['Adds (5-7) to (9-12) Physical Damage', '+(100-119) to maximum Life'], [6, 11, 105]);
  assert.deepEqual(lines, ['Adds 6 to 11 Physical Damage', '+105 to maximum Life']);
  const item = makeRare(ring.id, 80, 26);
  const text = engine.formatItemText(item);
  assert.match(text, /^Item Class: Ring/);
  assert.match(text, /Rarity: Rare/);
  assert.match(text, /Item Level: 80/);
  assert.match(text, /--------/);
  assert.ok(!/\(\d+-\d+\)/.test(text), 'в тексте предмета не должно оставаться шаблонных диапазонов');
  const linesMap = engine.itemModLines(item);
  assert.equal(linesMap.explicits.length, 6);
  assert.ok(linesMap.implicits.length >= 1);
});

test('Омены не применяются к неподходящей валюте', () => {
  const item = makeRare(ring.id, 80, 27);
  const rng = mulberry32(28);
  const bad = engine.applyCurrency(item, 'exalted', { rng, omen: 'whittling' });
  assert.equal(bad.ok, false);
  assert.equal(bad.code, 'OMEN_NOT_APPLICABLE');
  assert.equal(engine.applyCurrency(item, 'exalted', { rng, omen: 'unknown' }).code, 'INVALID_OMEN');
  // Greater Exaltation добавляет 2 мода, если есть 2 свободных слота
  const partial = { ...item, mods: item.mods.slice(0, 4) };
  const res = engine.applyCurrency(partial, 'exalted', { rng, omen: 'greater_exaltation' });
  assert.equal(res.ok, true);
  assert.equal(res.item.mods.length, 6);
  // Гомогенизирующая экзальтация добавляет мод того же типа, что уже есть
  const hom = engine.applyCurrency(partial, 'exalted', { rng, omen: 'homogenising_exaltation' });
  assert.equal(hom.ok, true);
  const added = hom.events.find((e) => e.kind === 'added');
  const existingTypes = new Set(partial.mods.map((m) => m.type));
  assert.ok(existingTypes.has(added.type));
});
