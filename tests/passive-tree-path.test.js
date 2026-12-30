'use strict';

/**
 * Автопрокладка пути по дереву пассивов: кратчайший связный путь без прохода
 * через старты классов/восхождений и без смешивания основного дерева с восхождением.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { BuildLab } = require('../src/core/build-lab');

const lab = new BuildLab();

function isAdjacent(a, b) {
  return (a.c || []).includes(b.i) || (b.c || []).includes(a.i);
}

test('автопуть: связный кратчайший путь, старты только источники, без чужих восхождений', () => {
  const st = lab.defaultState();
  const cls = lab.tree.classes.find((c) => c.id === st.className);
  const startIds = new Set([cls.startNode, cls.ascendancies.find((a) => a.id === st.ascendancy).startNode]);
  let reachable = 0;
  for (const target of Object.values(lab.tree.nodes)) {
    if (!(target.f & 1) || target.a) continue;
    const path = lab._bfsPath(st, target.i);
    if (!path) continue;
    reachable++;
    assert.ok(startIds.has(path[0]), `путь ${target.i} начинается со старта`);
    for (let i = 1; i < path.length; i++) {
      const node = lab.tree.nodes[path[i]];
      const prev = lab.tree.nodes[path[i - 1]];
      assert.ok(!startIds.has(path[i]), `узел ${path[i]} не старт`);
      assert.ok(!node.a, `в основном пути нет узлов восхождения: ${target.i}`);
      assert.ok(isAdjacent(prev, node), `ребро ${prev.i}–${node.i} существует`);
    }
  }
  assert.ok(reachable > 1000, `достижимых ключевых пассивов: ${reachable}`);
  // Узлы без связей (татуировки, дары предметов) недостижимы и не должны выделяться.
  const degree = new Map();
  for (const node of Object.values(lab.tree.nodes)) {
    for (const conn of node.c || []) {
      if (!lab.tree.nodes[conn]) continue;
      degree.set(node.i, (degree.get(node.i) || 0) + 1);
      degree.set(conn, (degree.get(conn) || 0) + 1);
    }
  }
  const isolatedNotables = Object.values(lab.tree.nodes).filter((n) => (n.f & 1) && !n.a && !degree.get(n.i));
  assert.equal(isolatedNotables.length, 17);
  for (const node of isolatedNotables) assert.equal(lab._bfsPath(st, node.i), null);
});

test('выделение узла: путь детерминирован, содержит цель; чужой старт не выделяется; восхождение отдельно', () => {
  const st = lab.defaultState();
  const first = lab.allocateNode(st, 28992);
  const second = lab.allocateNode(st, 28992);
  assert.deepEqual(first.allocatedNodes, second.allocatedNodes);
  assert.deepEqual(first.allocatedNodes, [56651, 35234, 35660, 18548, 28992]);
  const path = lab._bfsPath(st, 28992);
  assert.equal(path[0], 50459);
  assert.equal(path[path.length - 1], 28992);
  for (let i = 1; i < path.length; i++) assert.ok(isAdjacent(lab.tree.nodes[path[i - 1]], lab.tree.nodes[path[i]]));

  // Старт чужого класса нельзя выделить или пройти сквозь него.
  const foreign = lab.allocateNode(st, 54447);
  assert.equal(foreign.allocatedNodes.length, 0);
  assert.ok(!lab._bfsPath(st, 28992).includes(54447));

  // Восхождение: путь к узлу восхождения идёт от его старта и не заходит в основное дерево.
  const ascState = lab.normalizeState({ ...st, className: 'Sorceress', ascendancy: 'Stormweaver' });
  const ascTarget = Object.values(lab.tree.nodes).find((n) => n.a === 'Stormweaver' && (n.f & 1));
  const ascPath = lab._bfsPath(ascState, ascTarget.i);
  assert.ok(ascPath && ascPath.length >= 2);
  assert.equal(ascPath[0], 40721);
  for (const id of ascPath) assert.equal(lab.tree.nodes[id].a, 'Stormweaver');
  const ascAlloc = lab.allocateNode(ascState, ascTarget.i);
  assert.ok(ascAlloc.allocatedNodes.includes(ascTarget.i));
  for (const id of ascAlloc.allocatedNodes) assert.equal(lab.tree.nodes[id].a, 'Stormweaver');
});
