'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { PobImportError, importPobText, decodePobText, parseItemRaw } = require('../src/core/pob-importer');
const { analyzeBuild, extractMetrics, compareMetrics, detectProfile } = require('../src/core/build-optimizer');
const { OptimizerService } = require('../src/main/optimizer-service');

function xmlEscape(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const HEALTHY_STATS = {
  Life: 2500,
  EnergyShield: 500,
  Mana: 900,
  ManaUnreserved: 800,
  ManaCost: 60,
  ManaPerSecondCost: 80,
  ManaRegenRecovery: 100,
  ManaLeechGainRate: 0,
  Spirit: 160,
  SpiritUnreserved: 64,
  TotalDPS: 1500000,
  CombinedDPS: 1550000,
  TotalEHP: 30000,
  PhysicalMaximumHitTaken: 6000,
  Armour: 12000,
  Evasion: 3000,
  DeflectChance: 55,
  FireResist: 75,
  ColdResist: 76,
  LightningResist: 75,
  ChaosResist: 25,
  Str: 180,
  ReqStr: 150,
  Dex: 170,
  ReqDex: 150,
  Int: 150,
  ReqInt: 100,
  HitChance: 100,
  Speed: 2.1,
  CritChance: 35,
  EffectiveMovementSpeedMod: 1.5,
};

const HEALTHY_SLOTS = [
  ['Weapon 1', 1],
  ['Helmet', 2],
  ['Body Armour', 3],
  ['Gloves', 4],
  ['Boots', 5],
  ['Amulet', 6],
  ['Ring 1', 7],
  ['Ring 2', 8],
  ['Belt', 9],
  ['Flask 1', 10],
];

const HEALTHY_ITEMS = [
  [1, ['Rarity: UNIQUE', 'Test Blade', 'Cutlass', 'Quality: 20', 'Sockets: S S S', 'Rune: Iron Rune', 'Implicits: 0', '+100 to Accuracy Rating', 'Corrupted'].join('\n')],
  [2, ['Rarity: RARE', 'Storm Crown', 'Expert Helmet', 'Evasion: 800', 'Item Level: 82', 'Sockets: S S S', 'Rune: Iron Rune', 'Rune: Iron Rune', 'Implicits: 0', '+80 to maximum Life', '+30% to Fire Resistance'].join('\n')],
  [3, ['Rarity: RARE', 'Storm Wrap', 'Expert Vest', 'Item Level: 82', 'Sockets: S S S S', 'Implicits: 0', '+120 to maximum Life'].join('\n')],
  [4, ['Rarity: RARE', 'Storm Grips', 'Expert Gloves', 'Item Level: 82', 'Implicits: 0', '+15% to Attack Speed'].join('\n')],
  [5, ['Rarity: RARE', 'Storm Stride', 'Expert Boots', 'Item Level: 82', 'Implicits: 0', '30% increased Movement Speed'].join('\n')],
  [6, ['Rarity: RARE', 'Storm Charm', 'Stellar Amulet', 'Item Level: 82', 'Implicits: 0', '+60 to Spirit'].join('\n')],
  [7, ['Rarity: RARE', 'Storm Loop', 'Sapphire Ring', 'Item Level: 82', 'Implicits: 0', '+40% to Cold Resistance'].join('\n')],
  [8, ['Rarity: MAGIC', 'Storm Band of Warmth', 'Ruby Ring', 'Item Level: 81', 'Implicits: 0', '+35% to Fire Resistance'].join('\n')],
  [9, ['Rarity: RARE', 'Storm Clasp', 'Heavy Belt', 'Item Level: 82', 'Implicits: 0', '+100 to maximum Life'].join('\n')],
  [10, ['Rarity: MAGIC', 'Divine Life Flask of Restoration', 'Ultimate Life Flask', 'Item Level: 80', 'Implicits: 0'].join('\n')],
];

const SUPPORTS = ['Rapid Attacks II', 'Martial Tempo II', 'Primal Armament II', 'Overabundance II', 'Durability'];

function buildXml(options = {}) {
  const stats = { ...HEALTHY_STATS, ...(options.stats || {}) };
  const ascendancy = options.ascendancy ?? 'Master at Arms';
  const className = options.className ?? 'Duelist';
  const level = options.level ?? 95;
  const primaryName = options.primaryName ?? 'Cyclone';
  const primaryLevel = options.primaryLevel ?? 20;
  const primaryQuality = options.primaryQuality ?? 20;
  const supportCount = options.supportCount ?? 5;
  const items = options.items ?? HEALTHY_ITEMS;
  const slots = options.slots ?? HEALTHY_SLOTS;
  const mainSocketGroup = options.mainSocketGroup ?? 1;
  const statXml = Object.entries(stats).map(([k, v]) => `<PlayerStat stat="${k}" value="${v}"/>`).join('');
  const gems = [`<Gem nameSpec="${xmlEscape(primaryName)}" level="${primaryLevel}" quality="${primaryQuality}" enabled="true" gemId="Metadata/Items/Gems/SkillGemTest"/>`]
    .concat(SUPPORTS.slice(0, supportCount).map((name, i) => `<Gem nameSpec="${xmlEscape(name)}" level="1" quality="0" enabled="true" gemId="Metadata/Items/Gems/SupportGemTest${i}"/>`))
    .join('');
  const itemsXml = items.map(([id, raw]) => `<Item id="${id}">${xmlEscape(raw)}</Item>`).join('');
  const slotsXml = slots.map(([name, id]) => `<Slot name="${name}" itemId="${id}"${name.startsWith('Flask') || name.startsWith('Charm') ? ' active="true"' : ''}/>`).join('');
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<PathOfBuilding2>',
    `<Build ascendClassName="${xmlEscape(ascendancy)}" className="${xmlEscape(className)}" level="${level}" mainSocketGroup="${mainSocketGroup}" targetVersion="0_1" viewMode="TREE">`,
    statXml,
    '</Build>',
    `<Skills activeSkillSet="1"><SkillSet id="1"><Skill enabled="true" mainActiveSkill="1">${gems}</Skill><Skill enabled="true"><Gem nameSpec="Herald of Ash" level="18" quality="0" enabled="true" gemId="Metadata/Items/Gems/SkillGemHerald"/></Skill></SkillSet></Skills>`,
    `<Items activeItemSet="1">${itemsXml}<ItemSet id="1" title="Default" weaponSet="1">${slotsXml}</ItemSet></Items>`,
    `<Tree activeSpec="1"><Spec treeVersion="0_5" classId="1" nodes="${Array.from({ length: options.nodes ?? 120 }, (_, i) => i + 1).join(',')}"><Sockets><Socket nodeId="1" itemId="0"/><Socket nodeId="2" itemId="0"/></Sockets></Spec></Tree>`,
    '</PathOfBuilding2>',
  ].join('');
}

function encodeCode(xml, mode = 'base64') {
  const compressed = zlib.deflateSync(Buffer.from(xml, 'utf8'));
  if (mode === 'base64url') return compressed.toString('base64url');
  if (mode === 'urlencoded') return encodeURIComponent(compressed.toString('base64'));
  return compressed.toString('base64');
}

test('импортирует XML PoB2 и корректно извлекает героя, статы, навык, предметы и дерево', () => {
  const xml = buildXml();
  const { snapshot, xmlBytes } = importPobText(xml);
  assert.ok(xmlBytes > 500);
  assert.equal(snapshot.format, 'pob2');
  assert.equal(snapshot.className, 'Duelist');
  assert.equal(snapshot.ascendClassName, 'Master at Arms');
  assert.equal(snapshot.level, 95);
  assert.equal(snapshot.stats.TotalDPS, 1500000);
  assert.equal(snapshot.stats.Life, 2500);
  assert.equal(snapshot.stats.SpiritUnreserved, 64);
  assert.equal(snapshot.primarySkill.name, 'Cyclone');
  assert.equal(snapshot.primarySkill.level, 20);
  assert.equal(snapshot.primarySkill.quality, 20);
  assert.equal(snapshot.primarySkill.supportCount, 5);
  assert.deepEqual(snapshot.primarySkill.supports, SUPPORTS);
  assert.equal(snapshot.skills.length, 2);
  assert.equal(snapshot.skills[0].isPrimary, true);
  assert.equal(snapshot.skills[1].isPrimary, false);
  assert.equal(snapshot.slots.length, 10);
  const helmet = snapshot.slots.find((s) => s.slot === 'Helmet');
  assert.equal(helmet.rarity, 'rare');
  assert.equal(helmet.name, 'Storm Crown');
  assert.equal(helmet.baseType, 'Expert Helmet');
  assert.equal(helmet.itemLevel, 82);
  assert.equal(helmet.sockets, 3);
  assert.deepEqual(helmet.runes, ['Iron Rune', 'Iron Rune']);
  assert.equal(snapshot.slots.find((s) => s.slot === 'Helmet').label, 'Шлем');
  assert.equal(snapshot.slots.find((s) => s.slot === 'Body Armour').label, 'Нагрудник');
  const weapon = Object.values(snapshot.items).find((i) => i.name === 'Test Blade');
  assert.equal(weapon.rarity, 'unique');
  assert.equal(weapon.corrupted, true);
  assert.equal(weapon.quality, 20);
  assert.equal(snapshot.tree.allocatedNodes, 120);
  assert.equal(snapshot.tree.treeVersion, '0_5');
  assert.equal(snapshot.slots.find((s) => s.rarity === 'magic').name, 'Storm Band of Warmth');
});

test('принимает Export Code в base64, base64url и URL-encoded виде', () => {
  const xml = buildXml();
  for (const mode of ['base64', 'base64url', 'urlencoded']) {
    const code = encodeCode(xml, mode);
    const { snapshot } = importPobText(`  ${code}\n`);
    assert.equal(snapshot.ascendClassName, 'Master at Arms', mode);
    assert.equal(snapshot.primarySkill.name, 'Cyclone', mode);
  }
  assert.equal(decodePobText(xml.trim()).length, xml.trim().length);
});

test('понятно отклоняет пустой, мусорный, слишком большой и чужой формат', () => {
  assert.throws(() => importPobText(''), (e) => e instanceof PobImportError && e.code === 'EMPTY');
  assert.throws(() => importPobText('   '), (e) => e.code === 'EMPTY');
  assert.throws(() => importPobText('https://pobb.in/example'), (e) => e.code === 'URL_NOT_SUPPORTED');
  assert.throws(() => importPobText('это точно не код сборки!'), (e) => e.code === 'DECODE_FAILED');
  assert.throws(() => importPobText(zlib.deflateSync(Buffer.from('<NotPoB/>')).toString('base64')), (e) => e.code === 'WRONG_GAME');
  assert.throws(() => importPobText('<PathOfBuilding><Build/></PathOfBuilding>'), (e) => e.code === 'WRONG_GAME');
  assert.throws(() => importPobText('<!DOCTYPE x [<!ENTITY a "x">]><PathOfBuilding2/>'), (e) => e.code === 'UNSAFE_XML');
  assert.throws(() => importPobText('<hello/>'), (e) => e.code === 'WRONG_GAME');
  assert.throws(() => importPobText('A'.repeat(3_000_001)), (e) => e.code === 'TOO_LARGE');
});

test('parseItemRaw разбирает редкость, базу, качество, гнёзда, руны и осквернение', () => {
  const item = parseItemRaw(['Rarity: RARE', 'Doom Song', 'Expert Bow', 'Quality: +20%', 'Sockets: S-S S S', 'Rune: Iron Rune', 'Item Level: 82', 'Corrupted', 'Implicits: 0', '+100 to Accuracy Rating'].join('\n'));
  assert.equal(item.rarity, 'rare');
  assert.equal(item.name, 'Doom Song');
  assert.equal(item.baseType, 'Expert Bow');
  assert.equal(item.quality, 20);
  assert.equal(item.sockets, 4);
  assert.deepEqual(item.runes, ['Iron Rune']);
  assert.equal(item.itemLevel, 82);
  assert.equal(item.corrupted, true);
  assert.equal(item.implicits, 0);
  assert.equal(parseItemRaw('не предмет'), null);
});

test('здоровый персонаж не получает ложных шагов, а пройденные проверки перечислены', () => {
  const snapshot = importPobText(buildXml()).snapshot;
  const analysis = analyzeBuild(snapshot);
  assert.equal(analysis.profileId, 'masterAtArms');
  assert.equal(analysis.detectionReason, 'ascendancy');
  assert.equal(analysis.counts.total, 0);
  assert.equal(analysis.counts.critical, 0);
  assert.ok(analysis.counts.passed >= 10);
  assert.deepEqual(analysis.nextSteps, []);
  assert.match(analysis.summary, /Явных узких мест/);
  assert.ok(analysis.positives.some((p) => p.includes('Огонь: 75%')));
  assert.ok(analysis.positives.some((p) => p.includes('Основной навык: Cyclone')));
  assert.ok(analysis.positives.some((p) => p.includes('Шанс попадания 100%')));
  assert.equal(analysis.metrics.pool, 3000);
  assert.equal(analysis.metrics.dps, 1550000);
});

test('слабый персонаж получает конкретные критические, важные и информационные шаги', () => {
  const snapshot = importPobText(buildXml({
    level: 90,
    stats: { Life: 850, EnergyShield: 0, Ward: 0, TotalEHP: 3000, PhysicalMaximumHitTaken: 700, Mana: 300, ManaUnreserved: 30, ManaCost: 80, ManaPerSecondCost: 140, ManaRegenRecovery: 20, Spirit: 100, SpiritUnreserved: -20, FireResist: 60, ColdResist: 50, LightningResist: 70, ChaosResist: -15, Str: 100, ReqStr: 150, HitChance: 85, TotalDPS: 50000, CombinedDPS: 52000 },
    primaryLevel: 15,
    primaryQuality: 5,
    supportCount: 2,
    slots: HEALTHY_SLOTS.filter(([name]) => !['Helmet', 'Boots'].includes(name)),
    nodes: 70,
  })).snapshot;
  const analysis = analyzeBuild(snapshot, { profileId: 'universal' });
  const ids = analysis.nextSteps.map((s) => s.id);
  for (const expected of ['spirit-negative', 'mana-cast', 'attr-Str', 'resist-fire', 'resist-cold', 'resist-lightning', 'resist-chaos', 'hit-chance', 'supports-few', 'gem-level', 'pool-low', 'phys-max-hit', 'gear-slots']) {
    assert.ok(ids.includes(expected), `нет шага ${expected}`);
  }
  assert.equal(analysis.profileOverridden, true);
  assert.equal(analysis.profileId, 'universal');
  assert.equal(analysis.nextSteps[0].id, 'spirit-negative');
  assert.equal(analysis.nextSteps[0].severity, 'critical');
  assert.equal(analysis.nextSteps[0].rank, 1);
  for (let i = 0; i < analysis.nextSteps.length; i++) {
    const step = analysis.nextSteps[i];
    assert.equal(step.rank, i + 1);
    assert.ok(step.title.length > 8 && step.detail.length > 15 && step.action.length > 25, step.id);
    assert.ok(['critical', 'warning', 'info'].includes(step.severity));
    if (i > 0) assert.ok(analysis.nextSteps[i - 1].score >= step.score, 'шаги отсортированы по приоритету');
  }
  const attr = analysis.nextSteps.find((s) => s.id === 'attr-Str');
  assert.match(attr.title, /50/);
  const fire = analysis.resistances.find((r) => r.id === 'fire');
  assert.equal(fire.status, 'warning');
  assert.equal(fire.deficit, 15);
  assert.equal(analysis.resistances.find((r) => r.id === 'cold').status, 'critical');
  assert.equal(analysis.resistances.find((r) => r.id === 'chaos').status, 'warning');
  const gear = analysis.nextSteps.find((s) => s.id === 'gear-slots');
  assert.match(gear.title, /шлем/);
  assert.match(gear.title, /обувь/);
  assert.equal(analysis.counts.critical + analysis.counts.warning + analysis.counts.info, analysis.counts.total);
});

test('низкий расход маны и четвёртая поддержка дают мягкие рекомендации, а не ложную критичность', () => {
  const snapshot = importPobText(buildXml({ stats: { ManaPerSecondCost: 150, ManaRegenRecovery: 40, ManaLeechGainRate: 0, ChaosResist: 5, HitChance: 97 }, supportCount: 4, primaryQuality: 10, level: 70 })).snapshot;
  const analysis = analyzeBuild(snapshot);
  const sustain = analysis.nextSteps.find((s) => s.id === 'mana-sustain');
  assert.equal(sustain.severity, 'warning');
  assert.match(sustain.detail, /150/);
  assert.equal(analysis.nextSteps.find((s) => s.id === 'supports-one-free').severity, 'info');
  assert.equal(analysis.nextSteps.find((s) => s.id === 'gem-quality').severity, 'info');
  assert.equal(analysis.nextSteps.find((s) => s.id === 'hit-chance').severity, 'warning');
  assert.equal(analysis.nextSteps.find((s) => s.id === 'resist-chaos-low').severity, 'info');
});

test('автоопределение профиля использует навык и восхождение, но допускает ручное переопределение', () => {
  assert.equal(detectProfile({ ascendClassName: 'Acolyte of Chayula', primarySkill: { name: 'Poisonburst Arrow' } }).profileId, 'poisonburst');
  assert.equal(detectProfile({ ascendClassName: 'Acolyte of Chayula', primarySkill: { name: 'Unknown Skill' } }).profileId, 'universal');
  assert.equal(detectProfile({ ascendClassName: 'Assassin', primarySkill: { name: 'Viper Strike' } }).profileId, 'poisonAssassin');
  assert.equal(detectProfile({ ascendClassName: 'Knight', primarySkill: { name: 'Charged Slash' } }).profileId, 'bloodyKnight');
  assert.equal(detectProfile({ ascendClassName: 'Amazon', primarySkill: { name: 'Ice Shot' } }).profileId, 'universal');
  const snapshot = importPobText(buildXml({ ascendancy: 'Amazon', className: 'Huntress', primaryName: 'Ice Shot' })).snapshot;
  const auto = analyzeBuild(snapshot);
  assert.equal(auto.profileId, 'universal');
  assert.equal(auto.detectionReason, 'fallback');
  const manual = analyzeBuild(snapshot, { profileId: 'poisonburst' });
  assert.equal(manual.profileId, 'poisonburst');
  assert.equal(manual.profileOverridden, true);
  assert.equal(manual.profileName, 'Poisonburst Arrow');
});

test('compareMetrics показывает прирост DPS, пула и изменения сопротивлений между импортами', () => {
  const before = extractMetrics(importPobText(buildXml()).snapshot);
  const after = extractMetrics(importPobText(buildXml({ stats: { TotalDPS: 1800000, CombinedDPS: 1900000, Life: 3000, FireResist: 60 } })).snapshot);
  const delta = compareMetrics(before, after);
  assert.ok(Math.abs(delta.dps.percent - ((1900000 - 1550000) / 1550000) * 100) < 1e-9);
  assert.equal(delta.life.delta, 500);
  assert.equal(delta.fireResist.delta, -15);
  assert.equal(delta.spirit, undefined, 'неизменившиеся метрики не попадают в дельту');
  assert.deepEqual(compareMetrics(null, after), {});
});

test('OptimizerService импортирует код, хранит историю, считает дельту и переживает перезапуск', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'price-lens-optimizer-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'optimizer.json');
  const service = new OptimizerService({ filePath: file });
  t.after(() => service.dispose());
  assert.equal(service.getPayload().imported, false);
  const first = service.importText(encodeCode(buildXml()), { type: 'paste' });
  assert.equal(first.unchanged, false);
  assert.equal(first.analysis.profileId, 'masterAtArms');
  assert.equal(first.analysis.counts.total, 0);
  assert.deepEqual(first.delta, {});
  let payload = service.getPayload();
  assert.equal(payload.imported, true);
  assert.equal(payload.analysis.counts.total, 0);
  assert.equal(payload.history.length, 1);
  assert.equal(payload.snapshot.primarySkill.name, 'Cyclone');
  assert.equal(payload.source.type, 'paste');
  assert.equal(payload.watch.active, false);

  const again = service.importText(encodeCode(buildXml()), { type: 'paste' });
  assert.equal(again.unchanged, true);
  assert.equal(service.getPayload().history.length, 1, 'одинаковый импорт не засоряет историю');

  const second = service.importText(encodeCode(buildXml({ stats: { TotalDPS: 1800000, CombinedDPS: 1900000, Life: 3000 } })), { type: 'paste' });
  assert.equal(second.unchanged, false);
  assert.ok(second.delta.dps.percent > 20);
  assert.equal(second.delta.life.delta, 500);
  payload = service.getPayload();
  assert.equal(payload.history.length, 2);
  assert.equal(payload.history[0].source, 'paste');

  // Новый экземпляр читает сохранённый импорт и последнюю дельту.
  service.dispose();
  const restored = new OptimizerService({ filePath: file });
  t.after(() => restored.dispose());
  const restoredPayload = restored.getPayload();
  assert.equal(restoredPayload.imported, true);
  assert.equal(restoredPayload.snapshot.primarySkill.name, 'Cyclone');
  assert.equal(restoredPayload.delta.life.delta, 500);
  let events = 0;
  restored.on('updated', () => events++);
  const changedProfile = restored.setProfile('universal');
  assert.equal(changedProfile.profileId, 'universal');
  assert.equal(changedProfile.analysis.profileId, 'universal');
  assert.equal(changedProfile.analysis.profileOverridden, true);
  assert.equal(events, 1);
  assert.throws(() => restored.setProfile('evil'), /Неизвестный профиль/);

  const cleared = restored.clear();
  assert.equal(cleared.imported, false);
  assert.equal(cleared.analysis, null);
  assert.equal(cleared.history.length, 0);
  assert.equal(new OptimizerService({ filePath: file }).getPayload().imported, false);
});

test('OptimizerService возвращает понятные ошибки импорта и не портит сохранённую сборку', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'price-lens-optimizer-bad-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const service = new OptimizerService({ filePath: path.join(dir, 'optimizer.json') });
  t.after(() => service.dispose());
  assert.throws(() => service.importText('not-a-pob-code'), (e) => e.code === 'DECODE_FAILED');
  assert.throws(() => service.importFile(path.join(dir, 'missing.xml')), (e) => e.code === 'FILE_NOT_FOUND');
  const good = service.importText(encodeCode(buildXml()), { type: 'paste' });
  assert.equal(good.unchanged, false);
  assert.throws(() => service.importText('<PathOfBuilding2><Build/></PathOfBuilding2>'), PobImportError);
  assert.equal(service.getPayload().snapshot.stats.Life, 2500, 'последний успешный импорт сохранён');
});

test('подключённый XML-файл автоматически переимпортируется при сохранении изменений', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'price-lens-optimizer-watch-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const buildPath = path.join(dir, 'my-hero.xml');
  fs.writeFileSync(buildPath, buildXml(), 'utf8');
  const service = new OptimizerService({ filePath: path.join(dir, 'optimizer.json'), watchInterval: 40 });
  t.after(() => service.dispose());
  let updates = 0;
  let changes = 0;
  service.on('updated', () => updates++);
  service.on('changed', () => changes++);
  const first = service.importFile(buildPath);
  assert.equal(first.unchanged, false);
  assert.equal(first.watch.active, true);
  assert.equal(service.getPayload().watch.path, path.resolve(buildPath));
  assert.equal(service.getPayload().snapshot.stats.Life, 2500);

  await new Promise((r) => setTimeout(r, 30));
  fs.writeFileSync(buildPath, buildXml({ stats: { Life: 3100, TotalDPS: 2100000, CombinedDPS: 2100000 } }), 'utf8');
  const deadline = Date.now() + 4000;
  while (Date.now() < deadline && service.getPayload().history.length < 2) await new Promise((r) => setTimeout(r, 50));
  const payload = service.getPayload();
  assert.equal(payload.history.length, 2, 'изменение файла создало новый снимок');
  assert.equal(payload.snapshot.stats.Life, 3100);
  assert.ok(payload.delta.life.delta >= 600);
  assert.ok(payload.delta.dps.percent > 20);
  assert.equal(payload.watch.error, null);
  assert.ok(updates >= 2);
  assert.ok(changes >= 1);

  // Повреждённый файл не должен уничтожать последнюю удачную сборку.
  fs.writeFileSync(buildPath, '{"not":"pob"}', 'utf8');
  const errorDeadline = Date.now() + 4000;
  while (Date.now() < errorDeadline && !service.getPayload().watch.error) await new Promise((r) => setTimeout(r, 50));
  assert.ok(service.getPayload().watch.error, 'ошибка чтения отражена в состоянии');
  assert.equal(service.getPayload().snapshot.stats.Life, 3100, 'последний успешный снимок сохранён');
  assert.equal(service.getPayload().history.length, 2);
});
