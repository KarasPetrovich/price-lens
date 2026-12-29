'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { BuildLab, parseStatLine, classifyDamagePhrase, passiveBudget, ascendancyBudget, defaultResistPenalty } = require('../src/core/build-lab');
const { CraftEngine, mulberry32 } = require('../src/core/craft-engine');

const lab = new BuildLab();
const craft = new CraftEngine();

function baseState(overrides = {}) {
  const st = lab.defaultState();
  st.className = 'Sorceress';
  st.ascendancy = 'Stormweaver';
  st.level = 90;
  st.primarySkillId = lab.activeByName.get('ice nova').id;
  st.gemLevel = 20;
  return lab.normalizeState({ ...st, ...overrides });
}

function findNotable(predicate) {
  for (const node of Object.values(lab.tree.nodes)) {
    if (!(node.f & 1) || node.a) continue;
    if (predicate(node)) return node;
  }
  return null;
}

function handledOps(node) {
  return (node.s || []).flatMap((line) => parseStatLine(line) || []);
}

function findLifeNotable() {
  return findNotable((node) => {
    const ops = handledOps(node);
    return ops.length === 1 && ops[0].k === 'inc' && ops[0].field === 'life';
  });
}

function findColdDamageNotable() {
  return findNotable((node) => {
    const ops = handledOps(node);
    return ops.length > 0 && ops.every((o) => o.k === 'damageInc' && (o.tokens.includes('cold') || o.tokens.includes('generic') || o.tokens.includes('elemental')));
  });
}

test('parseStatLine распознаёт атрибуты, жизнь, резисты, урон и добавленный урон', () => {
  assert.deepEqual(parseStatLine('+10 to Strength'), [{ k: 'attr', attr: 'str', v: 10 }]);
  assert.deepEqual(parseStatLine('+10 to all Attributes'), [{ k: 'attr', attr: 'all', v: 10 }]);
  assert.equal(parseStatLine('+(9-12) to Strength, Dexterity or Intelligence'), null);
  assert.deepEqual(parseStatLine('15% increased maximum Life'), [{ k: 'inc', field: 'life', v: 15, isMax: true }]);
  assert.deepEqual(parseStatLine('+120 to maximum Life'), [{ k: 'flat', field: 'life', v: 120 }]);
  assert.deepEqual(parseStatLine('+35% to Fire Resistance'), [{ k: 'res', type: 'fire', v: 35 }]);
  assert.deepEqual(parseStatLine('+20% to all Elemental Resistances'), [{ k: 'res', type: 'elem', v: 20 }]);
  assert.deepEqual(parseStatLine('25% increased Cold Damage'), [{ k: 'damageInc', tokens: ['cold'], v: 25 }]);
  assert.deepEqual(parseStatLine('18% increased Attack Speed'), [{ k: 'inc', field: 'attackSpeed', v: 18, isMax: false }]);
  assert.deepEqual(parseStatLine('Adds 5 to 12 Fire Damage to Attacks'), [{ k: 'added', type: 'fire', min: 5, max: 12, scope: 'attack' }]);
  assert.deepEqual(parseStatLine('Adds 5 to 12 Fire Damage'), [{ k: 'added', type: 'fire', min: 5, max: 12, scope: 'weaponOrAttack' }]);
  assert.deepEqual(parseStatLine('30% increased Armour, Evasion and Energy Shield').map((o) => o.field), ['armour', 'evasion', 'es']);
  assert.deepEqual(parseStatLine('30% more Spell Damage'), [{ k: 'damageMore', tokens: ['spell'], v: 30 }]);
  // условные и нечисловые строки не учитываются
  assert.equal(parseStatLine('30% increased Damage with Hits against Chilled Enemies'), null);
  assert.equal(parseStatLine('15% increased chance to Shock'), null);
  assert.equal(parseStatLine('25% increased Fire Damage over Time'), null);
  assert.deepEqual(classifyDamagePhrase('Damage with Spells'), ['spell']);
  assert.equal(classifyDamagePhrase('Fire Damage while Ignited'), null);
});

test('базовые формулы жизни, маны, точности и бюджет очков совпадают с формулами PoB 2', () => {
  const st = baseState({ level: 1, gemLevel: 1, gear: [], supports: [], allocatedNodes: [] });
  st.primarySkillId = lab.activeByName.get('ice nova').id;
  const res = lab.compute({ ...st, className: 'Sorceress', ascendancy: 'Stormweaver' }, { recommendations: false });
  const cls = lab.tree.classes.find((c) => c.id === 'Sorceress');
  // жизнь = 12 × (уровень + 16) + 2 × Сила
  assert.equal(res.metrics.life, 12 * (1 + 16) + 2 * cls.str);
  // мана = 4 × (уровень + 30) + 2 × Интеллект
  assert.equal(res.metrics.mana, 4 * (1 + 30) + 2 * cls.int);
  // точность = 6 × (уровень − 6) + 6 × Ловкость
  assert.equal(res.metrics.accuracy, 6 * (1 - 6) + 6 * cls.dex);
  assert.equal(res.metrics.str, cls.str);
  assert.equal(res.metrics.dex, cls.dex);
  assert.equal(res.metrics.int, cls.int);
  assert.equal(res.budget.passives.available, passiveBudget(1));
  assert.equal(res.budget.ascendancy.available, ascendancyBudget(1));
  assert.equal(passiveBudget(1), 0);
  assert.equal(passiveBudget(100), 123);
  assert.equal(ascendancyBudget(24), 0);
  assert.equal(ascendancyBudget(25), 2);
  assert.equal(ascendancyBudget(80), 8);
  assert.equal(defaultResistPenalty(10), -10);
  assert.equal(defaultResistPenalty(70), -60);
});

test('DPS заклинания считается из базового урона камня, крита и скорости сотворения', () => {
  const st = baseState({ level: 1, gemLevel: 1, gemQuality: 0, supports: [], gear: [], allocatedNodes: [] });
  const res = lab.compute(st, { recommendations: false });
  const ice = lab.activeByName.get('ice nova');
  const lv1 = ice.levels[0];
  const avg = (lv1.d.c[0] + lv1.d.c[1]) / 2;
  const expected = avg * (1 + (lv1.c / 100) * (2 - 1)) * (1 / ice.castTime);
  assert.ok(Math.abs(res.metrics.dps - expected) < 1e-6, `${res.metrics.dps} vs ${expected}`);
  assert.equal(res.dps.kind, 'spell');
  assert.equal(res.dps.hitChance, 100);
  // Качество камня немного повышает урон в модели
  const q = lab.compute({ ...st, gemQuality: 20 }, { recommendations: false });
  assert.ok(q.metrics.dps > res.metrics.dps);
});

test('выделение узла строит кратчайший путь, снятие убирает потерявшие связь узлы', () => {
  const st = baseState({ level: 90, allocatedNodes: [] });
  const notable = findLifeNotable();
  assert.ok(notable, 'не найден ключевой узел с increased maximum Life');
  const allocated = lab.allocateNode(st, notable.i);
  assert.ok(allocated.allocatedNodes.includes(notable.i));
  assert.ok(allocated.allocatedNodes.length >= 1);
  const res = lab.compute(allocated, { recommendations: false });
  assert.equal(res.budget.passives.spent, allocated.allocatedNodes.length);
  // Снятие целевого узла убирает только его: малые узлы пути остаются выделенными (как в PoB)
  const removed = lab.deallocateNode(allocated, notable.i);
  assert.ok(!removed.allocatedNodes.includes(notable.i));
  assert.equal(removed.allocatedNodes.length, allocated.allocatedNodes.length - 1);
  // Снятие промежуточного узла пути отключает всё, что потеряло связь со стартом
  const path = lab._bfsPath(st, notable.i);
  assert.ok(path.length > 3);
  const cut = lab.deallocateNode(allocated, path[1]);
  assert.ok(!cut.allocatedNodes.includes(notable.i));
  assert.ok(cut.allocatedNodes.length < allocated.allocatedNodes.length - 1);
  assert.equal(cut.allocatedNodes.length, 0, 'первый узел пути — единственная связь со стартом');
  // Повторное выделение уже выделенного узла не меняет набор
  const again = lab.allocateNode(allocated, notable.i);
  assert.deepEqual(again.allocatedNodes.sort(), allocated.allocatedNodes.sort());
  // Нельзя выделить узел чужого восхождения
  const foreign = Object.values(lab.tree.nodes).find((n) => n.a && n.a !== 'Stormweaver' && (n.f & 1));
  const bad = lab.allocateNode(st, foreign.i);
  assert.ok(!bad.allocatedNodes.includes(foreign.i));
});

test('узлы дерева меняют жизнь и урон', () => {
  const st = baseState({ level: 90, allocatedNodes: [] });
  const base = lab.compute(st, { recommendations: false });
  const lifeNotable = findLifeNotable();
  assert.ok(lifeNotable, 'не найден ключевой узел с increased maximum Life');
  const incLife = handledOps(lifeNotable)[0].v;
  const withLife = lab.compute(lab.allocateNode(st, lifeNotable.i), { recommendations: false });
  assert.ok(withLife.metrics.life > base.metrics.life);
  // Прирост не меньше вклада самого ключевого узла (малые узлы пути могут добавить ещё)
  assert.ok(withLife.metrics.life >= Math.floor(base.metrics.life * (1 + incLife / 100)));
  const damageNotable = findColdDamageNotable();
  assert.ok(damageNotable, 'не найден ключевой узел с increased Cold Damage');
  const withDamage = lab.compute(lab.allocateNode(st, damageNotable.i), { recommendations: false });
  assert.ok(withDamage.metrics.dps > base.metrics.dps);
});

test('экипировка из конфигуратора крафта добавляет жизнь, резисты и локальный урон оружия', () => {
  const rng = mulberry32(3);
  const ringBase = craft.bases.find((b) => b.name === 'Sapphire Ring');
  let item = craft.createItem({ baseId: ringBase.id, itemLevel: 80, quality: 20, rng });
  item = craft.applyCurrency(item, 'transmutation', { rng }).item;
  item = craft.applyCurrency(item, 'augmentation', { rng }).item;
  item = craft.applyCurrency(item, 'regal', { rng }).item;
  item = craft.applyCurrency(item, 'exalted', { rng }).item;
  // Добавим известные моды напрямую, чтобы проверить разбор строк
  item.mods.push({ uid: 9001, id: 'IncreasedLife5', type: 'p', group: 'IncreasedLife', level: 36, rolls: [50], fractured: false });
  item.mods = item.mods.slice(-5);
  const lines = craft.itemModLines(item);
  assert.ok(lines.explicits.some((l) => /\+\d+ to maximum Life/.test(l)));
  const st = baseState({ level: 90, allocatedNodes: [], gear: [{ id: 'ring-test', slot: 'ring1', baseId: ringBase.id, baseName: ringBase.name, baseType: ringBase.type, itemLevel: 80, quality: 20, rarity: 'rare', name: 'Test Ring', lines }] });
  const res = lab.compute(st, { recommendations: false });
  const base = lab.compute({ ...st, gear: [] }, { recommendations: false });
  assert.ok(res.metrics.life > base.metrics.life);
  // Имплицит Sapphire Ring: +(20-30)% к холоду — с штрафом -60 на 90 уровне итог должен быть > -60
  assert.ok(res.metrics.coldResist > -60, `cold resist ${res.metrics.coldResist}`);
  // Локальные моды оружия: "60% increased Physical Damage" и "Adds 5 to 10 Physical Damage" увеличивают DPS атаки
  const bow = craft.bases.find((b) => b.type === 'Bow' && b.req.level <= 20);
  const weaponLines = { implicits: [], explicits: ['60% increased Physical Damage', 'Adds 5 to 10 Physical Damage', '15% increased Attack Speed'] };
  const atk = lab.activeByName.get('detonating arrow') || lab.skills.active.find((s) => s.kind === 'attack');
  assert.ok(atk);
  const stAtk = baseState({ level: 90, primarySkillId: atk.id, gemLevel: 1, supports: [], allocatedNodes: [], gear: [] });
  const noWeapon = lab.compute(stAtk, { recommendations: false });
  const withWeapon = lab.compute({ ...stAtk, gear: [{ id: 'w1', slot: 'weapon', baseId: bow.id, baseName: bow.name, baseType: bow.type, itemLevel: 20, quality: 20, rarity: 'rare', name: 'Test Bow', lines: weaponLines }] }, { recommendations: false });
  assert.ok(noWeapon.metrics.dps > 0);
  assert.ok(withWeapon.metrics.dps > noWeapon.metrics.dps * 2, `${withWeapon.metrics.dps} vs ${noWeapon.metrics.dps}`);
  assert.ok(withWeapon.warnings.some((w) => w.id === 'weapon-missing') === false);
  assert.ok(noWeapon.warnings.some((w) => w.id === 'weapon-missing'));
  assert.equal(withWeapon.warnings.some((w) => w.id === 'weapon-missing'), false);
});

test('поддержки: совместимость по тегам и эффект MORE урона и скорости', () => {
  const ice = lab.activeByName.get('ice nova');
  const st = baseState({ primarySkillId: ice.id, supports: [], level: 90 });
  const base = lab.compute(st, { recommendations: false });
  const cc = lab.supportByName.get('considered casting');
  assert.ok(cc);
  const ccState = lab.normalizeState({ ...st, supports: [cc.id] });
  const withCC = lab.compute(ccState, { recommendations: false });
  // +35% more damage и −15% cast speed → 1.35 × 0.85 = 1.1475
  assert.ok(Math.abs(withCC.metrics.dps / base.metrics.dps - 1.35 * 0.85) < 1e-6, `${withCC.metrics.dps / base.metrics.dps}`);
  const sup = withCC.supports[0];
  assert.equal(sup.compatible, true);
  assert.ok(sup.applied.length >= 2);
  // Elemental Focus: +25% more elemental damage, совместим с Ice Nova (тег hit)
  const ef = lab.supportByName.get('elemental focus');
  const withEF = lab.compute(lab.normalizeState({ ...st, supports: [ef.id] }), { recommendations: false });
  assert.equal(withEF.supports[0].compatible, true);
  assert.ok(Math.abs(withEF.metrics.dps / base.metrics.dps - 1.25) < 1e-6);
  // Несовместимая поддержка: что-то требующее тег, которого у Ice Nova нет (например, warcry или bow)
  const incompatible = lab.skills.supports.find((s) => (s.reqTypes || []).length && !s.reqTypes.some((t) => ice.tags.includes(t)) && !(s.excludeTypes || []).some((t) => ice.tags.includes(t)));
  assert.ok(incompatible, 'не найдена несовместимая поддержка');
  const withBad = lab.compute(lab.normalizeState({ ...st, supports: [incompatible.id] }), { recommendations: false });
  assert.equal(withBad.supports[0].compatible, false);
  assert.ok(Math.abs(withBad.metrics.dps - base.metrics.dps) < 1e-6);
  assert.ok(withBad.warnings.some((w) => w.id === `support-incompat-${incompatible.id}`));
});

test('резисты, нехватка атрибутов и уровня камня попадают в предупреждения', () => {
  const st = baseState({ level: 90, gemLevel: 20, gear: [], allocatedNodes: [] });
  const res = lab.compute(st, { recommendations: false });
  // Без экипировки и пассивов стихийные резисты = −60
  for (const key of ['fire', 'cold', 'lightning']) {
    const row = res.resistances.find((r) => r.id === key);
    assert.equal(row.value, -60);
    assert.equal(row.deficit, 135);
    assert.ok(res.warnings.some((w) => w.id === `resist-${key}` && w.severity === 'critical'));
  }
  // Интеллект базовый 15, требование Ice Nova 20 ур. — 100
  assert.ok(res.warnings.some((w) => w.id === 'attr-int'));
  assert.equal(res.skill.req.int, 100);
  // Уровень камня выше доступного герою
  const low = lab.compute(baseState({ level: 20, gemLevel: 20 }), { recommendations: false });
  assert.equal(low.skill.levelOk, false);
  assert.ok(low.warnings.some((w) => w.id === 'gem-level-req'));
});

test('дельты к зафиксированной базе считаются при изменении состояния', () => {
  const st = baseState({ level: 90, gear: [], allocatedNodes: [] });
  const first = lab.compute(st, { recommendations: false });
  const pinned = lab.normalizeState({ ...st, baseline: { metrics: first.metrics, pinnedAt: new Date().toISOString() } });
  const lifeNotable = findLifeNotable();
  const grown = lab.compute(lab.allocateNode(pinned, lifeNotable.i), { recommendations: false });
  const delta = grown.breakdown.baselineDelta;
  assert.ok(delta.life);
  assert.ok(delta.life.after > delta.life.before);
  assert.ok(delta.life.percent > 0);
});

test('рекомендации предлагают узлы и поддержки с измеримым приростом', () => {
  const st = baseState({ level: 90, allocatedNodes: [], supports: [] });
  const res = lab.compute(st);
  assert.ok(Array.isArray(res.recommendations.nodes));
  assert.ok(res.recommendations.nodes.length > 0);
  for (const row of res.recommendations.nodes.slice(0, 3)) {
    assert.ok(row.score > 0);
    assert.ok(row.dpsGain > 0 || row.poolDelta > 0 || row.resistGained > 0);
  }
  assert.ok(res.recommendations.supports.length > 0);
  for (const row of res.recommendations.supports) assert.ok(row.gain > 0);
  // Рекомендованный узел действительно даёт заявленный прирост DPS
  const candidate = res.recommendations.nodes.find((n) => n.dpsGain > 1);
  assert.ok(candidate);
  const after = lab.compute(lab.allocateNode(st, candidate.id), { recommendations: false });
  assert.ok(after.metrics.dps > res.metrics.dps);
});

test('stateFromOptimizer переносит класс, восхождение, уровень, навык, поддержки и базы предметов', () => {
  const snapshot = {
    format: 'pob2',
    className: 'Sorceress',
    ascendClassName: 'Stormweaver',
    level: 92,
    primarySkill: { name: 'Ice Nova', level: 21, quality: 15, supports: ['Considered Casting', 'Unknown Support'] },
    slots: [
      { slot: 'Helmet', label: 'Шлем', name: 'Storm Crown', baseType: 'Feathered Tiara', itemLevel: 84, quality: 20, rarity: 'rare' },
      { slot: 'Ring 1', label: 'Кольцо 1', name: 'Doom Loop', baseType: 'Sapphire Ring', itemLevel: 80, quality: 0, rarity: 'rare' },
      { slot: 'Flask 1', label: 'Фляга 1', name: 'Life Flask', baseType: 'Life Flask', itemLevel: 60, quality: 0, rarity: 'normal' },
    ],
  };
  const st = lab.stateFromOptimizer(snapshot);
  assert.equal(st.className, 'Sorceress');
  assert.equal(st.ascendancy, 'Stormweaver');
  assert.equal(st.level, 92);
  assert.equal(st.primarySkillId, lab.activeByName.get('ice nova').id);
  assert.equal(st.gemLevel, 21);
  assert.equal(st.gemQuality, 15);
  assert.equal(st.supports.length, 1);
  assert.equal(st.supports[0], lab.supportByName.get('considered casting').id);
  const slots = st.gear.map((g) => g.slot).sort();
  assert.deepEqual(slots, ['helmet', 'ring1']);
  const ring = st.gear.find((g) => g.slot === 'ring1');
  assert.equal(ring.baseId, craft.bases.find((b) => b.name === 'Sapphire Ring').id);
  // Импорт из PoB без модов не роняет расчёт
  const res = lab.compute(st, { recommendations: false });
  assert.ok(res.metrics.life > 0);
  assert.equal(res.character.gearCount, 2);
});

test('смена класса и восхождения отбрасывает недоступные узлы', () => {
  const st = baseState({ level: 90, allocatedNodes: [] });
  const ascNode = Object.values(lab.tree.nodes).find((n) => n.a === 'Stormweaver' && (n.f & 1));
  assert.ok(ascNode);
  const withAsc = lab.allocateNode(st, ascNode.i);
  assert.ok(withAsc.allocatedNodes.includes(ascNode.i));
  const switched = lab.setAscendancy(withAsc, 'Chronomancer');
  assert.equal(switched.ascendancy, 'Chronomancer');
  assert.ok(!switched.allocatedNodes.includes(ascNode.i));
  const otherClass = lab.setClass(switched, 'Warrior', 'Titan');
  assert.equal(otherClass.className, 'Warrior');
  assert.equal(otherClass.ascendancy, 'Titan');
  // После смены класса выделенные узлы остаются только доступные новому старту (дерево сбрасывается до связного пути)
  const res = lab.compute(otherClass, { recommendations: false });
  assert.equal(res.character.className, 'Warrior');
});
