'use strict';

/**
 * Русское дерево пассивов: реальная игровая раскладка PoE 2 (1.0), русские
 * названия и описания, иконки/рамки, варианты выбора и рекомендации на русском.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { BuildLab } = require('../src/core/build-lab');

const ROOT = path.join(__dirname, '..');
const ruTree = require('../src/core/data/game-tree-ru.json');
const enTree = require('../src/core/data/game-tree.json');
const ASSET_DIR = path.join(ROOT, 'assets', 'passive-tree');
const lab = new BuildLab();

const CYR = /[А-Яа-яЁё]/;
const MARKUP = /\[\w+\||<\/?[a-z]/i;

test('русское дерево: все 5459 узлов локализованы, английские поля сохранены для расчётов', () => {
  const nodes = Object.values(ruTree.nodes);
  assert.equal(nodes.length, 5459);
  assert.equal(Object.keys(enTree.nodes).length, 5459);
  for (const node of nodes) {
    const en = enTree.nodes[node.i];
    assert.ok(en, `узел ${node.i} есть в английском дереве`);
    assert.ok(Number.isFinite(node.x) && Number.isFinite(node.y), `координаты узла ${node.i}`);
    assert.match(node.nr || '', CYR, `русское имя узла ${node.i}`);
    assert.ok(Array.isArray(node.sr), `sr узла ${node.i}`);
    assert.deepEqual(node.s, en.s, `английские статы узла ${node.i} не изменены`);
    assert.equal(node.n, en.n);
    for (const line of [...(node.sr || []), ...(node.fl || [])]) assert.doesNotMatch(line, MARKUP, `разметка в узле ${node.i}`);
    for (const line of node.sr || []) assert.match(line, CYR, `русская строка узла ${node.i}: ${line}`);
  }
  assert.equal(ruTree.ru.counts.nodes, 5459);
  assert.equal(ruTree.ru.counts.localized, 5459);
  assert.equal(ruTree.version, '1.0');

  assert.equal(ruTree.nodes['4'].nr, 'Шанс наложить шок');
  assert.equal(ruTree.nodes['4'].sr[0], '15% увеличение шанса наложения шока');
  assert.equal(ruTree.nodes['52'].nr, 'Обет фанатика');
  assert.equal(ruTree.nodes['44017'].nr, 'Точные удары');
  assert.deepEqual(ruTree.nodes['44017'].s, ['Accuracy Rating is Doubled', 'Never deal Critical Hits']);
});

test('раскладка: основное дерево совпадает с игрой, старты классов — в центре, колёса восхождений — по краю', () => {
  const nodes = Object.values(ruTree.nodes);
  const bounds = ruTree.bounds;
  assert.equal(bounds.minX, Math.min(...nodes.map((n) => n.x)));
  assert.equal(bounds.maxX, Math.max(...nodes.map((n) => n.x)));
  assert.equal(bounds.minY, Math.min(...nodes.map((n) => n.y)));
  assert.equal(bounds.maxY, Math.max(...nodes.map((n) => n.y)));

  // Контрольные точки из выгрузки PoE2DB/официального экспорта 1.0.
  assert.ok(Math.abs(ruTree.nodes['4'].x - 3249.4) < 0.2);
  assert.ok(Math.abs(ruTree.nodes['4'].y - 4552.8) < 0.2);
  assert.ok(Math.abs(ruTree.nodes['52'].x - -8682.2) < 0.2);
  assert.ok(Math.abs(ruTree.nodes['52'].y - -4609.9) < 0.2);
  assert.ok(Math.abs(ruTree.nodes['44017'].x - -7860.5) < 0.2);
  assert.ok(Math.abs(ruTree.nodes['44017'].y - 2931.7) < 0.2);

  // Все шесть стартов классов — на маленьком шестиугольнике в центре (радиус ≈1470).
  const starts = nodes.filter((n) => n.f & 32);
  assert.equal(starts.length, 6);
  for (const node of starts) {
    const r = Math.hypot(node.x, node.y);
    assert.ok(r > 1400 && r < 1500, `радиус старта ${node.i}: ${r}`);
  }
  // Основное дерево (4 951 узел без восхождений) компактное, колёса восхождений — снаружи.
  const main = nodes.filter((n) => !n.a);
  const asc = nodes.filter((n) => n.a);
  assert.equal(main.length, 4951);
  assert.ok(Math.min(...main.map((n) => n.x)) > -13000);
  assert.ok(Math.max(...main.map((n) => n.x)) < 13000);
  assert.ok(Math.min(...main.map((n) => n.y)) > -13000);
  assert.ok(Math.max(...main.map((n) => n.y)) < 13000);
  assert.ok(Math.max(...asc.map((n) => Math.hypot(n.x, n.y))) < 17200);
});

test('классы, восхождения и старты названы по-русски как в игре', () => {
  assert.equal(ruTree.ru.classNames.Ranger, 'Охотница');
  assert.equal(ruTree.ru.classNames.Huntress, 'Копейщица');
  assert.equal(ruTree.ru.classNames.Witch, 'Ведьма');
  assert.equal(ruTree.ru.classNames.Marauder, 'Дикарь');
  assert.equal(ruTree.ru.ascNames.Stormweaver, 'Ткач бурь');
  assert.equal(ruTree.ru.ascNames.Invoker, 'Заклинатель стихий');
  assert.equal(ruTree.ru.ascNames['Acolyte of Chayula'], 'Служитель Чаюлы');
  assert.equal(ruTree.ru.ascNames.Witchhunter, 'Охотник на ведьм');

  const ranger = ruTree.classes.find((c) => c.id === 'Ranger');
  assert.equal(ranger.nameRu, 'Охотница');
  assert.equal(ranger.ascendancies.find((a) => a.id === 'Deadeye').nameRu, 'Снайпер');

  // Старты восхождений: официальные имена 1.0, а не устаревшие имена узлов из выгрузки.
  assert.equal(ruTree.nodes['9994'].nr, 'Заклинатель стихий');
  assert.equal(ruTree.nodes['23710'].nr, 'Лич');
  assert.equal(ruTree.nodes['33812'].nr, 'Вестник войны');
  assert.equal(ruTree.nodes['55536'].nr, 'Легионер каменитов');
  assert.equal(ruTree.nodes['30'].aRu, 'Снайпер');

  const catalog = lab.catalog();
  assert.equal(catalog.classes.find((c) => c.id === 'Ranger').nameRu, 'Охотница');
  assert.equal(catalog.classes.find((c) => c.id === 'Ranger').ascendancies.find((a) => a.id === 'Deadeye').nameRu, 'Снайпер');
  assert.equal(catalog.constants.passiveRu.counts.localized, 5459);
});

test('иконки, рамки и медальоны: ассеты на месте, почти все узлы имеют спрайт', () => {
  for (const file of ['skills.webp', 'frame.webp', 'group-background.webp']) {
    const p = path.join(ASSET_DIR, file);
    assert.ok(fs.existsSync(p), `${file} существует`);
    assert.ok(fs.statSync(p).size > 50000, `${file} не пустой`);
  }
  const sprites = ruTree.ru.sprites;
  assert.deepEqual(Object.keys(sprites).sort(), ['frame', 'group', 'keystone', 'normal', 'notable']);
  assert.equal(Object.keys(sprites.normal.coords).length, 246);
  assert.equal(Object.keys(sprites.notable.coords).length, 532);
  assert.equal(Object.keys(sprites.keystone.coords).length, 38);
  for (const frame of ['PSSkillFrame', 'PSSkillFrameActive', 'PSSkillFrameHighlighted', 'NotableFrameUnallocated', 'NotableFrameCanAllocate', 'NotableFrameAllocated', 'KeystoneFrameAllocated', 'JewelFrameUnallocated', 'AscendancyFrameNormalUnallocated', 'AscendancyFrameNotableAllocated', 'AscendancyStartNode']) {
    assert.ok(sprites.frame.coords[frame], `рамка ${frame} есть в спрайте`);
  }
  assert.ok(sprites.group.coords['startNode:MainCircle'] && sprites.group.coords['startNode:MainCircleActive']);

  const masteryIcons = ruTree.ru.masteryIcons;
  assert.ok(Object.keys(masteryIcons).length >= 51);
  for (const file of Object.values(masteryIcons)) assert.ok(fs.existsSync(path.join(ASSET_DIR, file)), `иконка мастерства ${file}`);
  const missingMastery = Object.values(ruTree.nodes).filter((n) => (n.f & 64) && n.icon && !masteryIcons[n.icon]);
  assert.ok(missingMastery.length <= 4, `недоступных иконок мастерств: ${missingMastery.length}`);

  let withSprite = 0;
  for (const node of Object.values(ruTree.nodes)) {
    if (node.f & 64) { if (masteryIcons[node.icon]) withSprite++; continue; }
    const key = node.f & 2 ? 'keystone' : (node.f & 1 || node.f & 8) ? 'notable' : 'normal';
    if (node.icon && sprites[key].coords[node.icon]) withSprite++;
    else if (!node.icon) withSprite++;
  }
  assert.ok(withSprite >= 5410, `узлов с иконкой/спрайтом: ${withSprite}`);
  assert.ok(sprites.normal.coords[ruTree.nodes['4'].icon]);
  assert.ok(sprites.keystone.coords[ruTree.nodes['52'].icon]);
  assert.ok(sprites.notable.coords[ruTree.nodes['30'].icon]);
});

test('варианты выбора узлов переведены: атрибуты и multiple-choice', () => {
  const withOptions = Object.values(ruTree.nodes).filter((n) => Array.isArray(n.o) && n.o.length);
  assert.equal(withOptions.length, 326);
  for (const node of withOptions) {
    assert.ok(Array.isArray(node.or) && node.or.length === node.o.length, `варианты узла ${node.i}`);
    for (const opt of node.or) {
      assert.match(opt.n, CYR, `название варианта узла ${node.i}: ${opt.n}`);
      for (const line of opt.s) assert.match(line, CYR, `стат варианта узла ${node.i}: ${line}`);
    }
  }

  const attr = ruTree.nodes['722'];
  assert.deepEqual(attr.or.map((o) => o.n), ['Сила', 'Ловкость', 'Интеллект', 'Урон', 'Защита', 'Эффективность расхода']);
  assert.deepEqual(attr.or[4].s, ['5% увеличение брони, уклонения и энергетического щита']);
  assert.deepEqual(attr.or[5].s, ['5% увеличение эффективности расхода ресурсов']);

  const mc = ruTree.nodes['635'];
  assert.deepEqual(mc.or.map((o) => o.n), ['Красные сабли', 'Немой ветер', 'Морская гниль']);
  assert.match(mc.or[0].s[0], CYR);
  assert.match(ruTree.nodes['3781'].or[0].s[0], CYR);

  // Расчёт по-прежнему идёт по английским статам, а интерфейс — по русским.
  const state = { ...lab.defaultState(), attributeChoices: { 722: 'damage' }, multiChoices: { 635: 1 } };
  assert.deepEqual(lab._nodeRuStatTexts(attr, state), ['5% увеличение урона']);
  assert.deepEqual(lab._nodeStatTexts(attr, state), ['5% increased Damage']);
  const ruMc = lab._nodeRuStatTexts(mc, state);
  const enMc = lab._nodeStatTexts(mc, state);
  assert.match(ruMc[0], CYR);
  assert.match(enMc[0], /Grants Skill/);
});

test('рекомендации и каталог используют русские названия и описания узлов', () => {
  const st = lab.defaultState();
  st.className = 'Sorceress';
  st.ascendancy = 'Stormweaver';
  st.level = 90;
  st.primarySkillId = lab.activeByName.get('ice nova').id;
  st.gemLevel = 20;
  st.allocatedNodes = [];
  st.gear = [];
  st.supports = [];
  const res = lab.compute(lab.normalizeState(st));
  assert.ok(res.recommendations.nodes.length > 0);
  for (const row of res.recommendations.nodes) {
    assert.match(row.name, CYR, `имя рекомендации: ${row.name}`);
    assert.ok((row.stats || []).length > 0);
    for (const line of row.stats) assert.match(line, CYR, `стат рекомендации: ${line}`);
  }
  assert.equal(ruTree.nodes['44017'].nr, 'Точные удары');
});

test('связи PoB сохранены полностью: все рёбра, орбиты и центры групп для дуг', () => {
  const nodes = Object.values(ruTree.nodes);
  let directed = 0;
  for (const node of nodes) {
    assert.ok(Array.isArray(node.co), `co узла ${node.i}`);
    assert.equal(node.co.length, (node.c || []).length, `c/co узла ${node.i}`);
    assert.ok(Number.isFinite(node.gx) && Number.isFinite(node.gy), `центр группы узла ${node.i}`);
    directed += (node.c || []).length;
  }
  assert.equal(directed, 6474);

  const seen = new Set();
  let valid = 0;
  let missing = 0;
  let withOrbit = 0;
  let negative = 0;
  let huge = 0;
  let sameOrbit = 0;
  let crossAsc = 0;
  const degree = new Map();
  for (const node of nodes) {
    for (let k = 0; k < (node.c || []).length; k++) {
      const connId = node.c[k];
      const other = ruTree.nodes[connId];
      if (other) {
        degree.set(node.i, (degree.get(node.i) || 0) + 1);
        degree.set(connId, (degree.get(connId) || 0) + 1);
      }
      const key = node.i < connId ? `${node.i}-${connId}` : `${connId}-${node.i}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (!other) { missing++; continue; }
      valid++;
      const orbit = Number(node.co[k]) || 0;
      if (orbit !== 0) {
        withOrbit++;
        if (orbit < 0) negative++;
        if (orbit === 2147483647) huge++;
      } else if (node.gr != null && node.gr === other.gr && node.orb === other.orb) {
        sameOrbit++;
      }
      if (Boolean(node.a) !== Boolean(other.a)) crossAsc++;
    }
  }
  assert.equal(seen.size, 6474);
  assert.equal(valid, 6462);
  assert.equal(missing, 12);
  assert.equal(withOrbit, 2232);
  assert.equal(negative, 977);
  assert.equal(huge, 232);
  assert.equal(sameOrbit, 1049);
  assert.equal(crossAsc, 30);

  const isolated = nodes.filter((n) => !(n.f & (16 | 32)) && !degree.get(n.i));
  assert.equal(isolated.length, 42);
  assert.ok(isolated.some((n) => n.i === 3663), 'Благословение Каома без связей');
  assert.ok(isolated.every((n) => !(n.f & (16 | 32))));

  // Контрольные орбиты: положительная, отрицательная и служебная «прямая».
  const i16 = ruTree.nodes['16'].c.indexOf(41619);
  assert.ok(i16 >= 0);
  assert.equal(ruTree.nodes['16'].co[i16], 7);
  const i74 = ruTree.nodes['74'].c.indexOf(24475);
  assert.ok(i74 >= 0);
  assert.equal(ruTree.nodes['74'].co[i74], -9);
  const i144 = ruTree.nodes['144'].c.indexOf(26598);
  assert.ok(i144 >= 0);
  assert.equal(ruTree.nodes['144'].co[i144], 2147483647);
});

test('hideConnection из официального экспорта GGG: 19 узлов, связи к ним не рисуются', () => {
  const hcIds = Object.values(ruTree.nodes).filter((n) => n.hc).map((n) => n.i).sort((a, b) => a - b);
  assert.deepEqual(hcIds, [110, 8478, 8525, 9997, 13437, 13772, 16276, 18262, 18378, 20195, 22908, 25438, 32805, 46444, 49122, 49340, 60913, 61039, 64962]);
  assert.equal(ruTree.ru.counts.hideConnections, 19);
  // В PoB флаг isHideConnection стоит только у 7 узлов (все — Weapon Mastery), остальные 12
  // приходят только из выгрузки GGG. Например, «Internal Layer» и «Leather Bindings».
  for (const id of ['110', '8525', '9997', '13772', '16276', '20195', '22908', '25438', '49340', '60913', '61039', '64962']) {
    assert.equal(ruTree.nodes[id].hc, 1, `узел ${id} помечен hideConnection`);
  }
  for (const id of ['8478', '13437', '18262', '18378', '32805', '46444', '49122']) {
    assert.equal(ruTree.nodes[id].hc, 1, `оружие ${id} помечено hideConnection`);
  }
  // hc-узлы не имеют собственных связей: в графе они висят только входящими рёбрами.
  for (const id of hcIds) assert.equal(ruTree.nodes[id].c.length, 0, `hc-узел ${id} без c`);
  // Все 19 входящих рёбер действительно есть в данных (иначе фильтр ничего бы не менял).
  let incomingEdges = 0;
  for (const node of Object.values(ruTree.nodes)) {
    for (const to of node.c || []) if (ruTree.nodes[to] && ruTree.nodes[to].hc) incomingEdges++;
  }
  assert.equal(incomingEdges, 19);
});

test('точные центры дуг из GGG (ec): 1 790 узлов, 2 231 связь, 1 995 ненулевых орбит', () => {
  const nodes = Object.values(ruTree.nodes);
  const withEc = nodes.filter((n) => Array.isArray(n.ec) && n.ec.length);
  assert.equal(withEc.length, 1790);
  let entries = 0;
  let nonzero = 0;
  let withCenter = 0;
  let withAnyCenter = 0;
  for (const node of withEc) {
    entries += node.ec.length;
    for (const conn of node.ec) {
      assert.ok(Number.isFinite(Number(conn.to)), `ec.to узла ${node.i}`);
      if (Number.isFinite(conn.orbitX) && Number.isFinite(conn.orbitY)) withAnyCenter++;
      if (Number(conn.orbit) !== 0) {
        nonzero++;
        assert.ok(Number.isFinite(conn.orbitX) && Number.isFinite(conn.orbitY), `центр дуги ${node.i}→${conn.to}`);
        withCenter++;
      }
    }
  }
  assert.equal(entries, 2231);
  assert.equal(nonzero, 1995);
  assert.equal(withCenter, 1995);
  assert.equal(withAnyCenter, 1999);
  assert.deepEqual(ruTree.nodes['16'].ec, [{ to: 41619, orbit: 6, orbitX: 16147.8, orbitY: 6724.33 }]);
  assert.deepEqual(ruTree.nodes['74'].ec[0], { to: 24475, orbit: 8, orbitX: 18450.4, orbitY: -6607.03 });
  // Центр из GGG — не то же самое, что формула PoB: у узла 16 орбита PoB 7, а в игре центр 16147.8/6724.33.
  assert.equal(ruTree.nodes['16'].co[0], 7);
});
