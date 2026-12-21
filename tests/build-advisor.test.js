'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const advisor = require('../src/core/build-advisor');
const { normalizeBuildIndex, BuildMetaService, BUILD_META_URL } = require('../src/core/build-meta');
const { AdvisorStore } = require('../src/main/advisor-store');

test('каталог советника содержит универсальный чек-ап и четыре архетипа 1.0', () => {
  const catalog = advisor.getAdvisorCatalog();
  assert.deepEqual(catalog.profiles.map((p) => p.id), ['universal', 'poisonburst', 'masterAtArms', 'poisonAssassin', 'bloodyKnight']);
  assert.deepEqual(catalog.profiles.map((p) => p.ascendancy), [null, 'Acolyte of Chayula', 'Master at Arms', 'Assassin', 'Knight']);
  assert.equal(catalog.stages.length, 4);
  assert.equal(catalog.goals.length, 3);
  assert.equal(catalog.budgets.length, 3);
  for (const goal of catalog.goals) assert.ok(catalog.budgetAdvice);
  for (const id of Object.keys(catalog.budgetAdvice)) {
    assert.ok(catalog.budgetAdvice[id].title.length > 5);
    assert.ok(catalog.budgetAdvice[id].text.length > 80);
  }
});

test('каждый профиль заполнен и содержит советы для всех четырёх этапов', () => {
  for (const profile of advisor.PROFILES) {
    assert.ok(profile.name.length > 3, profile.id);
    assert.ok(profile.summary.length > 80, profile.id);
    assert.ok(profile.tags.length >= 3, profile.id);
    assert.ok(profile.priorities.length >= 6, profile.id);
    assert.ok(profile.pitfalls.length >= 4, profile.id);
    assert.ok(profile.skills.length >= 4, profile.id);
    assert.ok(profile.gear.length >= 8, profile.id);
    assert.ok(profile.market.length >= 3, profile.id);
    for (const goal of advisor.GOALS) assert.ok(profile.goals[goal.id]?.length > 40, `${profile.id}/${goal.id}`);
    for (const budget of advisor.BUDGETS) assert.ok(profile.budgetNotes[budget.id]?.length > 40, `${profile.id}/${budget.id}`);
    for (const stage of advisor.STAGES) {
      const tasks = advisor.checksForStage(profile, stage.id);
      assert.equal(tasks.length, 5, `${profile.id}/${stage.id}`);
      assert.ok(profile.roadmap[stage.id].summary.length > 30);
      for (const task of tasks) assert.ok(task.text.length > 25, task.id);
    }
    for (const priority of profile.priorities) {
      assert.ok(['critical', 'important', 'nice'].includes(priority.level), `${profile.id}: ${priority.name}`);
      assert.ok(priority.target.length > 5 && priority.note.length > 10);
    }
    for (const source of profile.sources) {
      assert.match(source.url, /^https:\/\//);
      assert.ok(source.title.length > 10);
    }
  }
  assert.equal(advisor.validTaskIds().size, 100);
});

test('уровень героя разбивается на четыре этапа развития', () => {
  assert.equal(advisor.LEVEL_STAGE(1), 'campaignStart');
  assert.equal(advisor.LEVEL_STAGE(30), 'campaignStart');
  assert.equal(advisor.LEVEL_STAGE(31), 'campaignLate');
  assert.equal(advisor.LEVEL_STAGE(64), 'campaignLate');
  assert.equal(advisor.LEVEL_STAGE(65), 'earlyMaps');
  assert.equal(advisor.LEVEL_STAGE(84), 'earlyMaps');
  assert.equal(advisor.LEVEL_STAGE(85), 'endgame');
  assert.equal(advisor.LEVEL_STAGE(100), 'endgame');
});

test('состояние советника нормализуется и защищено от мусора', () => {
  assert.deepEqual(advisor.normalizeAdvisorState(null), advisor.defaultAdvisorState());
  assert.equal(advisor.normalizeAdvisorState({ level: 999 }).level, 100);
  assert.equal(advisor.normalizeAdvisorState({ level: -5 }).level, 1);
  assert.equal(advisor.normalizeAdvisorState({ level: 'abc' }).level, 90);
  assert.equal(advisor.normalizeAdvisorState({ profileId: 'nope' }).profileId, 'universal');
  assert.equal(advisor.normalizeAdvisorState({ goal: 'nope' }).goal, 'balanced');
  assert.equal(advisor.normalizeAdvisorState({ budget: 'infinite' }).budget, 'medium');
  assert.deepEqual(advisor.normalizeAdvisorState({ checks: { 'poisonburst.campaignStart.0': true, evil: true } }).checks, { 'poisonburst.campaignStart.0': true });
});

test('patch советника принимает только известные задачи и сохраняет остальные отметки', () => {
  let state = advisor.applyAdvisorPatch(advisor.defaultAdvisorState(), {
    profileId: 'poisonburst',
    level: 72,
    goal: 'farming',
    budget: 'starter',
    checks: { 'poisonburst.campaignStart.0': true, 'poisonburst.campaignStart.1': false, 'fake.task.0': true },
  });
  assert.equal(state.profileId, 'poisonburst');
  assert.equal(state.level, 72);
  assert.equal(state.goal, 'farming');
  assert.equal(state.budget, 'starter');
  assert.deepEqual(state.checks, { 'poisonburst.campaignStart.0': true, 'poisonburst.campaignStart.1': false });
  state = advisor.applyAdvisorPatch(state, { checks: { 'poisonburst.campaignStart.0': false, 'poisonAssassin.endgame.4': true } });
  assert.deepEqual(state.checks, { 'poisonburst.campaignStart.0': false, 'poisonburst.campaignStart.1': false, 'poisonAssassin.endgame.4': true });
  assert.equal(advisor.getProfile('missing').id, 'universal');
});

test('AdvisorStore атомарно сохраняет состояние и сбрасывает только отметки', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'price-lens-advisor-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'advisor.json');
  const store = new AdvisorStore(file);
  assert.equal(store.getAll().profileId, 'universal');
  store.update({ profileId: 'bloodyKnight', level: 42, checks: { 'bloodyKnight.campaignLate.0': true } });
  const restored = new AdvisorStore(file);
  assert.equal(restored.getAll().profileId, 'bloodyKnight');
  assert.equal(restored.getAll().level, 42);
  assert.equal(restored.getAll().checks['bloodyKnight.campaignLate.0'], true);
  restored.resetChecks();
  assert.deepEqual(restored.getAll().checks, {});
  assert.equal(restored.getAll().profileId, 'bloodyKnight', 'профиль сохраняется при сбросе отметок');
  fs.writeFileSync(file, '{broken');
  assert.equal(new AdvisorStore(file).getAll().profileId, 'universal');
});

function sampleIndex() {
  return {
    leagueBuilds: [
      {
        leagueName: 'Conquerors of Wraeclast',
        total: 124059,
        hardcore: false,
        statistics: [
          { class: 'Master at Arms', percentage: 23.35, trend: 1 },
          { class: 'Acolyte of Chayula', percentage: 13.87, trend: 1 },
          { class: 'Infiltrator', percentage: 9.64, trend: -1 },
        ],
      },
      { leagueName: 'HC Conquerors of Wraeclast', total: 5638, hardcore: true, statistics: [{ class: 'Master at Arms', percentage: 14.16, trend: 1 }] },
      { leagueName: 'SSF Conquerors of Wraeclast', total: 7161, hardcore: false, statistics: [{ class: 'Titan', percentage: 10.8, trend: 1 }] },
      { leagueName: 'HC SSF Conquerors of Wraeclast', total: 4811, hardcore: true, statistics: [{ class: 'Titan', percentage: 12, trend: 1 }] },
      { leagueName: 'Standard', total: 574, statistics: [{ class: 'Something', percentage: 50 }] },
      { leagueName: 'Private League (PL123)', total: 9999, statistics: [{ class: 'Private', percentage: 99 }] },
      { leagueName: 'Forbidden Rites', total: 124083, statistics: [{ class: 'Old League', percentage: 99 }] },
    ],
  };
}

test('normalizeBuildIndex оставляет только четыре основных режима текущей лиги', () => {
  const normalized = normalizeBuildIndex(sampleIndex());
  assert.equal(normalized.league, 'Conquerors of Wraeclast');
  assert.deepEqual(normalized.leagues.map((l) => l.id), ['sc', 'hc', 'ssf', 'hcssf']);
  assert.deepEqual(normalized.leagues.map((l) => l.label), ['Softcore', 'Hardcore', 'SSF', 'HC SSF']);
  assert.equal(normalized.leagues[0].total, 124059);
  assert.equal(normalized.leagues[0].statistics[0].ascendancy, 'Master at Arms');
  assert.equal(normalized.leagues[2].ssf, true);
  assert.equal(normalized.leagues[1].hardcore, true);
  assert.equal(normalized.leagues.some((l) => l.name.includes('Private') || l.name === 'Forbidden Rites'), false);
  assert.equal(normalizeBuildIndex({}), null);
  assert.equal(normalizeBuildIndex({ leagueBuilds: [{ leagueName: 'X', statistics: [] }] }), null);
});

test('BuildMetaService кеширует статистику, читает кеш с диска и переживает сбой сети', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'price-lens-meta-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let calls = 0;
  let fail = false;
  let now = Date.parse('2026-12-20T21:00:00.000Z');
  const fetchImpl = async (url, init) => {
    calls++;
    assert.equal(url, BUILD_META_URL);
    assert.equal(init.headers.Accept, 'application/json');
    if (fail) throw new Error('network down');
    return new Response(JSON.stringify(sampleIndex()), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const service = new BuildMetaService({ dataDir: dir, fetchImpl, ttlMs: 60000, now: () => now });
  const fresh = await service.get();
  assert.equal(calls, 1);
  assert.equal(fresh.cached, false);
  assert.equal(fresh.stale, false);
  assert.equal(fresh.error, null);
  assert.equal(fresh.leagues.length, 4);
  assert.equal(fresh.fetchedAt, '2026-12-20T21:00:00.000Z');
  await service.get();
  assert.equal(calls, 1, 'свежий кеш не запрашивает сеть');

  // Второй экземпляр читает диск и тоже не ходит в сеть.
  const reader = new BuildMetaService({ dataDir: dir, fetchImpl, ttlMs: 60000, now: () => now + 1000 });
  const fromDisk = await reader.get();
  assert.equal(calls, 1);
  assert.equal(fromDisk.cached, true);
  assert.equal(fromDisk.leagues[0].statistics[0].ascendancy, 'Master at Arms');

  // Устаревший кеш + сеть упала → отдаём старые данные с пометкой stale.
  fail = true;
  now += 120000;
  const stale = await reader.get();
  assert.equal(calls, 2);
  assert.equal(stale.cached, true);
  assert.equal(stale.stale, true);
  assert.match(stale.error, /network down/);
  assert.equal(stale.leagues.length, 4);

  // Принудительное обновление после восстановления сети.
  fail = false;
  const forced = await reader.get({ force: true });
  assert.equal(calls, 3, 'первый экземпляр — 1, второй: неудачное и успешное принудительное обновление');
  assert.equal(forced.stale, false);
});

test('BuildMetaService без кеша и сети возвращает пустой срез без исключения', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'price-lens-meta-fail-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const service = new BuildMetaService({ dataDir: dir, fetchImpl: async () => { throw new Error('offline'); } });
  const result = await service.get();
  assert.deepEqual(result.leagues, []);
  assert.equal(result.fetchedAt, null);
  assert.match(result.error, /offline/);
});
