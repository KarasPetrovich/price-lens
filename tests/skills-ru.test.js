'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const skillsRuData = require('../src/core/data/game-skills-ru.json');
const skillsData = require('../src/core/data/game-skills.json');
const { BuildLab } = require('../src/core/build-lab');
const builder = require('../scripts/build-skills-ru');

const ROOT = path.join(__dirname, '..');

// Латинские римские цифры в названиях вроде «Изобильные сгустки II» — норма.
const LATIN_OK = /[IVX]{1,4}/g;

function visibleStrings(gem) {
  const out = [
    ['name', gem.name],
    ['type', gem.type],
    ['desc', gem.desc],
    ['qualityTitle', gem.qualityTitle],
    ['note', gem.note],
  ];
  (gem.tags || []).forEach((t, i) => out.push([`tags[${i}]`, t]));
  (gem.props || []).forEach((p, i) => {
    out.push([`props[${i}].l`, p.l]);
    out.push([`props[${i}].v`, p.v]);
  });
  (gem.reqs || []).forEach((p, i) => {
    out.push([`reqs[${i}].l`, p.l]);
    out.push([`reqs[${i}].v`, p.v]);
  });
  (gem.blocks || []).forEach((b, bi) => {
    out.push([`blocks[${bi}].title`, b.title]);
    (b.lines || []).forEach((line, li) => {
      out.push([`blocks[${bi}].lines[${li}].t`, line.t]);
      (line.v || []).forEach((v, vi) => out.push([`blocks[${bi}].lines[${li}].v[${vi}]`, v]));
    });
    (b.quality || []).forEach((line, li) => {
      out.push([`blocks[${bi}].quality[${li}].t`, line.t]);
      (line.v || []).forEach((v, vi) => out.push([`blocks[${bi}].quality[${li}].v[${vi}]`, v]));
    });
  });
  return out.filter(([, v]) => typeof v === 'string' && v);
}

test('game-skills-ru.json: русские игровые карточки покрывают все умения и поддержки', () => {
  const gems = skillsRuData.gems;
  assert.equal(Object.keys(gems).length, 1241);
  assert.equal(Object.keys(gems).length, skillsData.active.length + skillsData.supports.length);
  for (const skill of [...skillsData.active, ...skillsData.supports]) {
    assert.ok(gems[skill.id], `нет русской карточки: ${skill.id}`);
  }
  assert.equal(skillsRuData._meta.counts.total, 1241);
  assert.ok(skillsRuData._meta.counts.withDescription > 1200);
  assert.ok(skillsRuData._meta.counts.icons >= 1200);
});

test('game-skills-ru.json: видимые тексты на русском, без разметки и битых маркеров', () => {
  for (const [id, gem] of Object.entries(skillsRuData.gems)) {
    assert.ok(/[А-Яа-яЁё]/.test(gem.name), `название без кириллицы: ${id} → ${gem.name}`);
    assert.ok(gem.icon && fs.existsSync(path.join(ROOT, gem.icon)), `нет файла иконки: ${id} → ${gem.icon}`);
    for (const [where, value] of visibleStrings(gem)) {
      assert.ok(!/[\[\]|]/.test(value), `осталась игровая разметка (${where}) ${id}: ${value.slice(0, 90)}`);
      const latin = value.replace(LATIN_OK, '').match(/[A-Za-z]/);
      assert.ok(!latin, `латиница (${where}) ${id}: ${value.slice(0, 90)}`);
    }
    for (const line of [...(gem.blocks || []).flatMap((b) => [...(b.lines || []), ...(b.quality || [])])]) {
      for (const m of line.t.matchAll(/\u0001(\d+)\u0002/g)) {
        assert.ok(Array.isArray(line.v) && Number(m[1]) < line.v.length, `маркер без значения в ${id}: ${line.t}`);
      }
      assert.ok(!/[\u0001\u0002]/.test(line.t.replace(/\u0001\d+\u0002/g, '')), `битый маркер в ${id}: ${JSON.stringify(line.t)}`);
    }
  }
});

test('game-skills-ru.json: ключевые строки совпадают с русской игрой', () => {
  const fireball = skillsRuData.gems['Metadata/Items/Gems/SkillGemFireball'];
  assert.equal(fireball.name, 'Огненный шар');
  assert.equal(fireball.type, 'Чары');
  assert.deepEqual(fireball.tags, ['Снаряд', 'Область', 'Огонь', 'Повторяемое']);
  assert.equal(fireball.props.find((p) => p.l === 'Скорость снарядов').v, '10.4 м/с');
  assert.ok(fireball.desc.startsWith('Герой бросает большой огненный шар'));
  assert.equal(fireball.qualityTitle, 'Дополнительные эффекты от качества:');
  assert.ok(fireball.note.includes('окне умений'));
  const strike = fireball.blocks.find((b) => b.title === 'Снаряд');
  assert.equal(strike.lines[0].t, 'Наносит от \u00010\u0002 до \u00011\u0002 урона от огня');
  assert.deepEqual(strike.lines[0].v, ['(16—266)', '(24—399)']);
  assert.equal(strike.quality[0].t, '\u00010\u0002% шанс выпустить 2 дополнительных снаряда');

  const support = skillsRuData.gems['Metadata/Items/Gems/SkillGemConsideredCastingSupport'] || null;
  const anySupport = skillsData.supports.map((s) => skillsRuData.gems[s.id]).find((g) => g && g.type === 'Поддержка');
  assert.ok(anySupport, 'нет ни одной поддержки с типом «Поддержка»');
  assert.ok(anySupport.note.includes('Вставьте в гнездо'));
  if (support) assert.equal(support.type, 'Поддержка');
});

test('build-skills-ru: чистка игровой разметки, единиц и опечаток локализации', () => {
  assert.equal(builder.stripGameMarkup('Наносит [Fire|огненный] урон [[Spell|чары]]'), 'Наносит огненный урон чары');
  assert.equal(builder.cleanText('Скорость снарядов: 10.4 metres per Second'), 'Скорость снарядов: 10.4 м/с');
  assert.equal(builder.cleanText('Ускорение cнарядов'), 'Ускорение снарядов');
  assert.equal(builder.cleanText('Cнаряды от усиленных умений'), 'Снаряды от усиленных умений');
  assert.equal(builder.cleanText('Строка\n[DNT-UNUSED] служебная'), 'Строка');
  assert.equal(builder.normalizeKey('Fireball'), 'fireball');
  assert.equal(builder.hasEnglish('Огненный шар II'), false);
  assert.equal(builder.hasEnglish('Fireball'), true);
});

test('build-skills-ru: parseHover разбирает карточку poe2db и отбрасывает скрытые блоки', () => {
  const fixture = `
<div class="newItemPopup GemPopup">
  <div class="itemHeader doubleLine">
    <img loading="lazy" class="gemSkill" src="https://cdn.poe2db.tw/image/art/2dart/skillicons/4k/fireball.webp"/>
    <div class="itemName">
      <span class="lc">Огненный шар</span>
    </div>
    <div class="itemName typeLine">
      <span class="lc"><span class="GemTags"><span class="KeywordPopups" data-hover="?s=1">Чары</span></span></span>
    </div>
  </div>
  <div class="content">
    <div class="Stats">
      <div class="property"><span class="GemTags"><span class="KeywordPopups">Снаряд</span></span>, <span class="GemTags"><span class="KeywordPopups">Огонь</span></span></div>
      <div class="property">Ранг: <span class='colourDefault'>3</span></div>
      <div class="property">Скорость снарядов: <span class='colourDefault'>10.4 metres per Second</span></div>
      <div class="requirements">Требуется:  <span class="colourDefault">Уровень (6<span class="ndash">—</span>90)</span>, <span class="colourDefault">(14<span class="ndash">—</span>157) Инт.</span></div>
      <div class="separator"></div>
      <div class="secDescrText">Герой бросает большой огненный шар.</div>
      <div class="explicitMod"><span class="secondary collapse">base is projectile [1]</span></div>
      <div class="quality-text"><br />
<span class="white">Дополнительные эффекты от качества:</span></div>
      <div class="qualityMod"><span class="mod-value">+(0<span class="ndash">—</span>10)</span>% шанс выпустить 2 дополнительных снаряда</div>
      <div class="secondaryQualityMod">+<span class="mod-value">(0<span class="ndash">—</span>10)</span>% chance to fire 8 additional Projectiles <a class="fa-solid fa-circle-info secondaryQualityMod" href="Advanced_Thaumaturgy"></a></div>
    </div>
    <div class="hybridHeader gemTabs">
      <div class="TextGem TitleBar"><span class="ItemType align-middle">Снаряд</span></div>
    </div>
    <div class="Stats">
      <div class="explicitMod">Наносит от <span class="mod-value">(16<span class="ndash">—</span>266)</span> до <span class="mod-value">(24<span class="ndash">—</span>399)</span> урона от огня</div>
      <div class="explicitMod"><span class="secondary collapse">projectile uses contact position [1]</span></div>
    </div>
    <div class="hybridHeader gemTabs">
      <div class="TextGem TitleBar"><span class="ItemType align-middle">Скрыто</span></div>
    </div>
    <div class="Stats">
      <div class="explicitMod">служебный скрытый стат</div>
    </div>
    <div class="separator"></div>
    <div class="default fst-italic">
      Умениями можно управлять в окне умений.
    </div>
    <div>Fireball</div>
  </div>
</div>`;
  const parsed = builder.parseHover(fixture);
  assert.equal(parsed.name, 'Огненный шар');
  assert.equal(parsed.type, 'Чары');
  assert.deepEqual(parsed.tags, ['Снаряд', 'Огонь']);
  assert.deepEqual(parsed.props, [
    { l: 'Ранг', v: '3' },
    { l: 'Скорость снарядов', v: '10.4 metres per Second' },
  ]);
  assert.deepEqual(parsed.reqs, [{ l: 'Требуется', v: 'Уровень (6—90), (14—157) Инт.' }]);
  assert.equal(parsed.desc, 'Герой бросает большой огненный шар.');
  assert.equal(parsed.note, 'Умениями можно управлять в окне умений.');
  assert.equal(parsed.qualityTitle, 'Дополнительные эффекты от качества:');
  assert.match(parsed.iconUrl, /fireball\.webp$/);
  assert.equal(parsed.blocks.length, 2, 'скрытый блок и пустые моды не попадают в карточку');
  assert.equal(parsed.blocks[0].title, '');
  assert.equal(parsed.blocks[0].lines.length, 0);
  assert.equal(parsed.blocks[0].quality.length, 1);
  assert.equal(parsed.blocks[0].quality[0].t, '\u00010\u0002% шанс выпустить 2 дополнительных снаряда');
  assert.deepEqual(parsed.blocks[0].quality[0].v, ['+(0—10)']);
  assert.equal(parsed.blocks[1].title, 'Снаряд');
  assert.equal(parsed.blocks[1].lines.length, 1);
  assert.equal(parsed.blocks[1].lines[0].t, 'Наносит от \u00010\u0002 до \u00011\u0002 урона от огня');
  assert.deepEqual(parsed.blocks[1].lines[0].v, ['(16—266)', '(24—399)']);
  assert.equal(builder.cleanText(parsed.props[1].v), '10.4 м/с');
});

test('BuildLab: каталог и расчёт отдают русские названия, типы и эффекты умений', () => {
  const lab = new BuildLab();
  const catalog = lab.catalog();
  assert.equal(catalog.skills.length, 583, 'в каталог входят все активные умения, а не только с прямым уроном');
  assert.equal(catalog.supports.length, 658);
  assert.equal(lab.catalog(), catalog, 'каталог кешируется');
  for (const s of catalog.skills) {
    assert.ok(s.nameRu && /[А-Яа-яЁё]/.test(s.nameRu), `нет русского имени: ${s.name}`);
    assert.ok(s.ru && s.ru.name === s.nameRu, `нет русской карточки: ${s.name}`);
  }
  for (const s of catalog.supports) {
    assert.ok(s.nameRu && /[А-Яа-яЁё]/.test(s.nameRu), `нет русского имени поддержки: ${s.name}`);
    assert.ok(s.ru && (s.ru.desc || (s.ru.blocks || []).length), `поддержка без русского описания и статов: ${s.name}`);
    assert.equal(s.ru.type, 'Поддержка', `поддержка получила карточку другого типа: ${s.name}`);
    assert.equal(s.typeRu, 'Поддержка');
  }
  // Одноимённые умение и поддержка (Unleash) не должны перекрывать друг друга.
  const unleashSkills = catalog.skills.filter((s) => s.slug === 'Unleash' || s.ru?.slug === 'Unleash');
  const unleashSupport = catalog.supports.find((s) => s.name === 'Unleash');
  assert.equal(unleashSupport.ru.type, 'Поддержка');
  assert.ok(unleashSupport.nameRu === 'Высвобождение');
  if (unleashSkills.length) assert.ok(unleashSkills[0].ru.type !== 'Поддержка');
  assert.ok(unleashSupport.ru.icon.endsWith('-support.webp'), 'иконка поддержки не должна перекрывать иконку умения');
  const fireball = catalog.skills.find((s) => s.name === 'Fireball');
  const herald = catalog.skills.find((s) => s.name === 'Herald of Ash');
  assert.ok(fireball && herald);
  assert.equal(lab.skillRuName(fireball.id, 'Fireball'), 'Огненный шар');
  assert.equal(lab.skillRuName('unknown-gem', 'Fallback'), 'Fallback');

  const base = { ...lab.defaultState(), level: 90, gemLevel: 20, primarySkillId: fireball.id };
  const withSupports = lab.normalizeState({
    ...base,
    supports: catalog.supports
      .filter((s) => (s.reqTypes || []).length && !s.excludeTypes?.length && (s.reqTypes.includes('hit') || s.reqTypes.includes('spell')))
      .map((s) => s.id)
      .filter((id) => lab._supportCompatibility(lab.supportById.get(id), lab.activeById.get(fireball.id)).compatible)
      .slice(0, 4),
  });
  assert.equal(withSupports.supports.length, 4);
  const res = lab.compute(withSupports, { recommendations: true });
  assert.equal(res.skill.name, 'Огненный шар');
  assert.equal(res.skill.nameEn, 'Fireball');
  assert.equal(res.skill.typeRu, 'Чары');
  assert.equal(res.skill.tagString, 'Снаряд, Область, Огонь, Повторяемое');
  assert.ok(res.skill.tags.includes('spell'), 'английские теги остаются для логики совместимости');
  assert.equal(res.supports.length, 4);
  for (const sup of res.supports) {
    assert.ok(/[А-Яа-яЁё]/.test(sup.name), `имя поддержки не на русском: ${sup.name}`);
    assert.equal(sup.typeRu, 'Поддержка');
    assert.ok(sup.description == null || sup.description === '' || /[А-Яа-яЁё]/.test(sup.description));
    for (const line of sup.applied) {
      assert.ok(!/[A-Za-z]/.test(line), `латиница в эффекте поддержки: ${line}`);
    }
  }
  for (const rec of res.recommendations.supports) {
    assert.ok(/[А-Яа-яЁё]/.test(rec.name), `рекомендация поддержки не на русском: ${rec.name}`);
    for (const line of rec.applied || []) assert.ok(!/[A-Za-z]/.test(line), `латиница в рекомендации: ${line}`);
  }
  // Берём рекомендованные поддержки (у них гарантированно есть учтённый эффект) и проверяем русские строки «применено».
  const recIds = res.recommendations.supports.slice(0, 4).map((s) => s.id);
  assert.equal(recIds.length, 4);
  const resRec = lab.compute(lab.normalizeState({ ...base, supports: recIds }), { recommendations: false });
  assert.ok(resRec.supports.some((s) => s.applied.length), 'хотя бы одна поддержка даёт учтённый эффект');
  for (const sup of resRec.supports) {
    assert.ok(/[А-Яа-яЁё]/.test(sup.name));
    for (const line of sup.applied) assert.ok(!/[A-Za-z]/.test(line), `латиница в эффекте поддержки: ${line}`);
  }

  const heraldRes = lab.compute(lab.normalizeState({ ...base, primarySkillId: herald.id }), { recommendations: false });
  assert.equal(heraldRes.skill.name, 'Вестник пепла');
  assert.equal(heraldRes.dps.dps, null);
  assert.ok(heraldRes.dps.reason && /[А-Яа-яЁё]/.test(heraldRes.dps.reason));
});
