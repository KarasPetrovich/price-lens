'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const craftRu = require('../src/core/craft-ru');
const { CraftEngine, mulberry32 } = require('../src/core/craft-engine');

const engine = new CraftEngine();

test('craft-ru.json: все шаблоны модов переведены и сохраняют диапазоны роллов', () => {
  const data = craftRu.data;
  const entries = Object.entries(data.modLines);
  assert.ok(entries.length > 2000);
  const rangeRe = /\(-?\d+(?:\.\d+)?--?\d+(?:\.\d+)?\)/g;
  for (const [source, translated] of entries) {
    assert.ok(/[А-Яа-яЁё]/.test(translated), `нет кириллицы в переводе: ${source}`);
    assert.ok(!/[⟦⟧]/.test(translated), `остался плейсхолдер: ${source}`);
    const sourceRanges = (source.match(rangeRe) || []).length;
    const translatedRanges = (translated.match(rangeRe) || []).length;
    assert.equal(translatedRanges, sourceRanges, `диапазоны не совпали: ${source} → ${translated}`);
    const bare = translated.replace(/\([^)]*\)/g, '').replace(/\{[^}]*\}/g, '');
    assert.ok(!/[A-Za-z]{2,}/.test(bare), `в переводе остались английские слова: ${source} → ${translated}`);
  }
  assert.equal(data.modLines['Grants Skill: Level (1-20) Bone Blast'], 'Даёт навык: уровень (1-20) Костяной взрыв');
  assert.equal(data.modLines['Has (1-3) Charm Slot'], 'Имеет (1-3) слота для оберегов');
});

test('craft-ru: официальные названия валют, эссенций, знамений и баз', () => {
  const data = craftRu.data;
  for (const [id, ru] of Object.entries(data.currencies)) {
    assert.ok(/[А-Яа-яЁё]/.test(ru), `валюта без перевода: ${id}`);
  }
  for (const [name, ru] of Object.entries(data.essences)) {
    assert.ok(/[А-Яа-яЁё]/.test(ru), `эссенция без перевода: ${name}`);
  }
  for (const [id, ru] of Object.entries(data.omens)) {
    assert.ok(/[А-Яа-яЁё]/.test(ru), `знамение без перевода: ${id}`);
  }
  assert.equal(craftRu.ruCurrency('divine'), 'Божественная сфера');
  assert.equal(craftRu.ruCurrency('exalted'), 'Сфера возвышения');
  assert.equal(craftRu.ruCurrency('vaal'), 'Сфера ваал');
  assert.equal(craftRu.ruBaseName('Shortbow'), 'Короткий лук');
  assert.equal(craftRu.ruBaseName('Ring'), 'Кольцо');
  assert.match(craftRu.ruEssence('Perfect Essence of the Body'), /Совершенная сущность/);
  assert.ok(craftRu.ruOmen('sinistral_coronation').includes('коронации левши'));
  // Фолбэк при отсутствии перевода
  assert.equal(craftRu.ruCurrency('unknown-id', 'Fallback'), 'Fallback');
  assert.equal(craftRu.ruBaseName('Unknown Base'), 'Unknown Base');
});

test('craft-ru: имплиситы очищаются от служебного префикса {variant:N}', () => {
  const lines = craftRu.ruImplicitLines('{variant:34}Grants Skill: Level (1-20) Iron Ward');
  assert.equal(lines.length, 1);
  assert.ok(!lines[0].includes('{variant:'));
  assert.ok(lines[0].includes('Даёт навык'));
  assert.ok(lines[0].includes('(1-20)'), 'диапазон уровня навыка должен сохраниться');
  assert.deepEqual(craftRu.ruImplicitLines(''), []);
  // ruModTemplate находит перевод и для ключа с префиксом варианта
  const withVariant = Object.keys(craftRu.data.modLines).find((key) => key.startsWith('{variant:'));
  assert.ok(withVariant, 'в данных должны быть вариантные ключи');
  assert.equal(craftRu.ruModTemplate(withVariant), craftRu.data.modLines[withVariant]);
});

test('движок крафта отдаёт русские названия валют, эссенций и знамений', () => {
  assert.equal(engine.getCurrencyDef('transmutation').ru, 'Сфера превращения');
  assert.equal(engine.getCurrencyDef('regal').ru, 'Сфера царей');
  assert.equal(engine.getCurrencyDef('annulment').ru, 'Сфера отмены');
  assert.equal(engine.getCurrencyDef('divine').ru, 'Божественная сфера');
  assert.equal(engine.getCurrencyDef('vaal').ru, 'Сфера ваал');
  const omen = engine.omens.find((o) => o.id === 'whittling');
  assert.ok(omen && /[А-Яа-яЁё]/.test(omen.ru));
  assert.ok(omen.desc.includes('Сфера хаоса'));
  const essence = engine.essences.find((e) => e.name === 'Essence of the Body');
  const listed = engine.listEssences().find((e) => e.id === essence.id);
  assert.ok(listed && /[А-Яа-яЁё]/.test(listed.ru));
  // Поиск баз работает и по русскому названию
  const ringsRu = engine.searchBases({ query: 'кольцо', limit: 20 });
  assert.ok(ringsRu.length > 0);
  assert.ok(ringsRu.every((b) => craftRu.ruBaseName(b.name).toLowerCase().includes('кольцо')));
});

test('движок крафта: nextStepReport и события используют русские подписи и rolls', () => {
  const ring = engine.bases.find((b) => b.type === 'Ring');
  const rng = mulberry32(42);
  const item = engine.createItem({ baseId: ring.id, itemLevel: 80, rng });
  const report = engine.nextStepReport(item, [{ group: 'IncreasedLife' }]);
  assert.ok(report.length > 0);
  for (const row of report) {
    assert.ok(!/Orb|Omen|Essence/i.test(row.label), `английская подпись шага: ${row.label}`);
  }
  // События применения валюты несут rolls и русский текст для Vaal
  const applied = engine.applyCurrency(item, 'transmutation', { rng: mulberry32(7) });
  assert.equal(applied.ok, true);
  const added = applied.events.find((ev) => ev.kind === 'added');
  assert.ok(added && Array.isArray(added.rolls) && added.rolls.length > 0);
  assert.ok(Array.isArray(added.lines) && added.lines.length > 0);
  // Прогоняем Vaal Orb по нескольким seed и проверяем, что в текстах нет «Vaal Orb»
  let sawVaalText = false;
  for (let seed = 1; seed < 60 && !sawVaalText; seed++) {
    const magic = engine.applyCurrency(item, 'transmutation', { rng: mulberry32(seed) }).item;
    const res = engine.applyCurrency(magic, 'vaal', { rng: mulberry32(seed + 1000) });
    if (res.ok) {
      for (const ev of res.events) {
        if (ev.kind === 'vaal_text') {
          sawVaalText = true;
          assert.ok(!/Vaal Orb/.test(ev.text), `английский текст события: ${ev.text}`);
          assert.ok(/Сфера ваал/.test(ev.text), `нет русского названия в событии: ${ev.text}`);
        }
      }
    }
  }
  assert.ok(sawVaalText, 'не удалось получить событие vaal_text');
});
