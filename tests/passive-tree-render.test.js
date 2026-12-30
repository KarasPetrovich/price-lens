'use strict';

/**
 * Геометрия связей дерева пассивов для отрисовки — как в клиенте игры:
 *  - не рисуются связи мастерств (f & 64), hideConnection-узлов (hc) и межклассовые;
 *  - дуги основного дерева строятся по точным центрам orbitX/orbitY из экспорта GGG (ec);
 *  - у восхождений (компактная раскладка PoB) — дуги вокруг центра группы PoB, иначе прямая;
 *  - оба конца каждой дуги лежат на её окружности.
 * Тест повторяет правила buildSegments из src/renderer/lab.js на данных.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { BuildLab } = require('../src/core/build-lab');

const tree = new BuildLab().tree;
const nodes = Object.values(tree.nodes);
const orbitRadii = tree.constants.orbitRadii || [];
const radiusOf = (orbit) => {
  const index = Math.abs(Number(orbit) || 0);
  return index > 0 && orbitRadii[index] !== undefined ? orbitRadii[index] : null;
};

function collectSegments() {
  const seen = new Set();
  const list = [];
  const skipped = { crossAsc: 0, mastery: 0, hideConnection: 0 };
  const findEc = (u, v) => (u.ec || []).find((e) => e && Number(e.to) === v.i) || null;
  for (const node of nodes) {
    const conns = node.c || [];
    for (let k = 0; k < conns.length; k++) {
      const connId = conns[k];
      const other = tree.nodes[connId];
      if (!other) continue;
      const key = node.i < connId ? `${node.i}-${connId}` : `${connId}-${node.i}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (Boolean(node.a) !== Boolean(other.a)) { skipped.crossAsc++; continue; }
      if ((node.f & 64) || (other.f & 64)) { skipped.mastery++; continue; }
      if (node.hc || other.hc) { skipped.hideConnection++; continue; }
      const meta = findEc(node, other) || findEc(other, node);
      let seg = { a: node, b: other, straight: true, source: 'straight' };
      if (!node.a && meta && Number(meta.orbit) !== 0 && Number.isFinite(meta.orbitX) && Number.isFinite(meta.orbitY)) {
        const radius = Math.hypot(node.x - meta.orbitX, node.y - meta.orbitY);
        if (radius > 0) seg = { a: node, b: other, straight: false, cx: meta.orbitX, cy: meta.orbitY, radius, source: 'ggg' };
      } else {
        const sameGroup = node.a ? (node.gx === other.gx && node.gy === other.gy) : (node.gr != null && node.gr === other.gr);
        if (sameGroup && node.orb === other.orb && node.orb > 0) {
          const radius = radiusOf(node.orb);
          if (radius != null && Number.isFinite(node.gx) && Number.isFinite(node.gy)) {
            seg = { a: node, b: other, straight: false, cx: node.gx, cy: node.gy, radius, source: 'group' };
          }
        }
      }
      list.push(seg);
    }
  }
  return { list, skipped, seen: seen.size };
}

test('связи дерева как в игре: 5 672 ребра, 2 890 дуг, без мастерств и hideConnection', () => {
  const { list, skipped, seen } = collectSegments();
  assert.equal(seen, 6462, 'уникальных рёбер в данных PoB');
  assert.deepEqual(skipped, { crossAsc: 30, mastery: 741, hideConnection: 19 });

  const arcs = list.filter((s) => !s.straight);
  const ggg = arcs.filter((s) => s.source === 'ggg');
  const group = arcs.filter((s) => s.source === 'group');
  assert.equal(list.length, 5672);
  assert.equal(arcs.length, 2890);
  assert.equal(ggg.length, 1748);
  assert.equal(group.length, 1142);
  assert.equal(list.filter((s) => s.straight).length, 2782);

  // Ни одно нарисованное ребро не касается мастерства или hideConnection-узла.
  for (const seg of list) {
    assert.ok(!(seg.a.f & 64) && !(seg.b.f & 64), `мастерство в ребре ${seg.a.i}-${seg.b.i}`);
    assert.ok(!seg.a.hc && !seg.b.hc, `hideConnection в ребре ${seg.a.i}-${seg.b.i}`);
    assert.equal(Boolean(seg.a.a), Boolean(seg.b.a), `межклассовое ребро ${seg.a.i}-${seg.b.i}`);
  }

  // Каждая дуга начинается и заканчивается ровно на своих узлах (допуск 1 ед. из данных).
  let maxDeviation = 0;
  for (const seg of arcs) {
    assert.ok(seg.radius > 0, `радиус дуги ${seg.a.i}-${seg.b.i}`);
    const d1 = Math.abs(Math.hypot(seg.a.x - seg.cx, seg.a.y - seg.cy) - seg.radius);
    const d2 = Math.abs(Math.hypot(seg.b.x - seg.cx, seg.b.y - seg.cy) - seg.radius);
    maxDeviation = Math.max(maxDeviation, d1, d2);
  }
  assert.ok(maxDeviation < 1, `концы дуг на окружности: отклонение ${maxDeviation.toFixed(3)}`);

  // GGG-центры используются только для основного дерева: у восхождений координаты PoB
  // компактные, там 245 рёбер с ненулевой орбитой GGG рисуются прямыми/по центру группы PoB.
  for (const seg of ggg) assert.ok(!seg.a.a, `GGG-дуга в восхождении ${seg.a.i}-${seg.b.i}`);
  const ascEdges = list.filter((s) => s.a.a);
  assert.equal(ascEdges.length, 472);
  assert.equal(ascEdges.filter((s) => s.source === 'ggg').length, 0);
  assert.equal(ascEdges.filter((s) => s.source === 'group').length, 83);
  assert.equal(ascEdges.filter((s) => s.straight).length, 389);

  // Контрольные дуги: центры взяты из GGG, а не из формулы PoB.
  const e143 = list.find((s) => (s.a.i === 143 && s.b.i === 7432) || (s.a.i === 7432 && s.b.i === 143));
  assert.equal(e143.straight, false);
  assert.equal(e143.cx, 1073.17);
  assert.equal(e143.cy, -10218.6);
  // Ребро 16–41619 — восхождение (Pathfinder): его GGG-центр (16147.8; 6724.33) задан в
  // игровых координатах восхождений и к компактной раскладке PoB не подходит — прямая.
  const e16 = list.find((s) => (s.a.i === 16 && s.b.i === 41619) || (s.a.i === 41619 && s.b.i === 16));
  assert.equal(e16.straight, true);
  const e74 = list.find((s) => (s.a.i === 74 && s.b.i === 24475) || (s.a.i === 24475 && s.b.i === 74));
  assert.equal(e74.straight, true, 'у восхождения 74 PoB-раскладка — дуга GGG не применяется');
});

test('дуги основного дерева: GGG-центры дают точные окружности (отклонение ≤ 0,2 ед.)', () => {
  const { list } = collectSegments();
  const ggg = list.filter((s) => s.source === 'ggg');
  assert.equal(ggg.length, 1748);
  let maxDeviation = 0;
  for (const seg of ggg) {
    const d1 = Math.abs(Math.hypot(seg.a.x - seg.cx, seg.a.y - seg.cy) - seg.radius);
    const d2 = Math.abs(Math.hypot(seg.b.x - seg.cx, seg.b.y - seg.cy) - seg.radius);
    maxDeviation = Math.max(maxDeviation, d1, d2);
  }
  assert.ok(maxDeviation <= 0.2, `отклонение GGG-дуг ${maxDeviation.toFixed(3)}`);
  // Формула PoB BuildConnector давала бы здесь другой центр: у ребра 16–41619 (восхождение)
  // её центр отличается от GGG-центра (16147.8; 6724.33), а у основного ребра 143–7432
  // игровой центр (1073.17; −10218.6) и радиус 488 не совпадают с формулой PoB.
  const e143 = ggg.find((s) => s.a.i === 143 && s.b.i === 7432);
  assert.ok(e143, 'ребро 143–7432 — дуга GGG');
  assert.equal(Number(e143.radius.toFixed(1)), 488.0);
});
