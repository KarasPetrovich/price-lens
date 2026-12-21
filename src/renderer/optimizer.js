'use strict';

(() => {
  const api = window.priceLens;
  const root = document.getElementById('optimizer-app');
  if (!api || !root) return;

  let payload = null;
  let advisorCatalog = null;
  let prices = {};
  let rates = {};
  let priceStatus = null;
  let importOpen = false;
  let importText = '';
  let importError = null;
  let busy = false;

  const SEVERITY_LABEL = { critical: 'Критично', warning: 'Важно', info: 'Рекомендация' };
  const CATEGORY_LABEL = { defense: 'Защита', resources: 'Ресурсы и атрибуты', offense: 'Урон и точность', gems: 'Камни умений', gear: 'Экипировка', data: 'Данные импорта' };
  const ICON = {
    check: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m5.5 12.5 4.2 4.2L18.8 7.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    warn: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3.8 21 19.4H3L12 3.8Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M12 9v4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="16.5" r="1" fill="currentColor"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 12h13M13 7l5 5-5 5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    file: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M7 3.5h6.3l3.7 3.8v13.2H7V3.5Z" stroke="currentColor" stroke-width="1.55" stroke-linejoin="round"/><path d="M13 3.7V7.6h3.8M9.5 12h5M9.5 15.3h5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    folder: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3.5 7.2c0-.8.6-1.4 1.4-1.4h4l1.8 2h8.4c.8 0 1.4.6 1.4 1.4v8.6c0 .8-.6 1.4-1.4 1.4H4.9c-.8 0-1.4-.6-1.4-1.4V7.2Z" stroke="currentColor" stroke-width="1.55" stroke-linejoin="round"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M19.2 8.6A8 8 0 1 0 20 13M19.5 4.2v4.8h-4.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 7h14M9 7V4.8h6V7M7.2 7l.8 12h8l.8-12M10 10.8v5M14 10.8v5" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    shield: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3.2 19.2 6v5.2c0 4.3-2.8 7.6-7.2 9.6-4.4-2-7.2-5.3-7.2-9.6V6L12 3.2Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="m9 12 2.1 2.1 4-4.2" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    target: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="8.4" stroke="currentColor" stroke-width="1.5"/><circle cx="12" cy="12" r="4" stroke="currentColor" stroke-width="1.5"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/></svg>',
    gem: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3 20 11l-8 9.5L4 11l8-8Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M12 3v8l8 0M12 11v9.5M12 11 4 11" stroke="currentColor" stroke-width=".8" stroke-opacity=".5"/></svg>',
    spark: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 2.8 14.6 9.4 21.2 12l-6.6 2.6L12 21.2l-2.6-6.6L2.8 12l6.6-2.6L12 2.8Z" stroke="currentColor" stroke-width="1.55" stroke-linejoin="round"/></svg>',
    bolt: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m13.3 2.8-7 10.1h5.1l-1 8.3 7.3-10.8h-5.2l.8-7.6Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
  };

  function esc(value) {
    return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  const fInt = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
  const fCompact = new Intl.NumberFormat('ru-RU', { notation: 'compact', maximumFractionDigits: 1 });
  const fDec = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
  const fTwo = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });

  function fmtInt(v) {
    return v == null || !Number.isFinite(Number(v)) ? '—' : fInt.format(Number(v));
  }
  function fmtCompact(v) {
    return v == null || !Number.isFinite(Number(v)) ? '—' : fCompact.format(Number(v));
  }
  function fmtNum(v) {
    if (v == null || !Number.isFinite(Number(v))) return '—';
    return Math.abs(v) < 10 ? fTwo.format(v) : fDec.format(v);
  }
  function nf(digits) { return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: digits, minimumFractionDigits: 0 }); }
  function formatPrice(quote) {
    if (!quote) return '—';
    const name = String(quote.name || '').toLowerCase();
    let currency = 'divine';
    if (name === 'exalted orb') currency = 'exalted';
    else if (name === 'chaos orb') currency = 'chaos';
    else if (!(quote.divineValue >= 0.5)) currency = quote.exaltedValue > 0 ? 'exalted' : 'chaos';
    const value = currency === 'divine' ? quote.divineValue : currency === 'exalted' ? quote.exaltedValue : quote.chaosValue;
    const digits = value >= 100 ? 1 : value >= 1 ? 2 : value >= 0.1 ? 3 : value >= 0.01 ? 4 : 6;
    return `${nf(digits).format(value)} ${currency === 'divine' ? 'Divine' : currency === 'exalted' ? 'Exalted' : 'Chaos'}`;
  }
  function relativeTime(iso) {
    const t = Date.parse(iso || '');
    if (!Number.isFinite(t)) return '—';
    const sec = Math.max(0, Math.round((Date.now() - t) / 1000));
    if (sec < 45) return 'только что';
    const min = Math.round(sec / 60);
    if (min < 60) return `${min} ${plural(min, 'минуту', 'минуты', 'минут')} назад`;
    const h = Math.floor(min / 60);
    if (h < 24) return `${h} ${plural(h, 'час', 'часа', 'часов')} назад`;
    return new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
  }
  function plural(n, one, few, many) {
    const m10 = Math.abs(n) % 10, m100 = Math.abs(n) % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
  }
  function clock(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }
  function showToast(text, type = 'info') {
    const region = document.getElementById('toast-region');
    if (!region) return;
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.innerHTML = `${type === 'error' ? ICON.warn : type === 'success' ? ICON.check : ICON.target}<span>${esc(text)}</span>`;
    region.appendChild(el);
    while (region.children.length > 4) region.firstElementChild.remove();
    setTimeout(() => { el.classList.add('is-leaving'); setTimeout(() => el.remove(), 220); }, type === 'error' ? 5600 : 3800);
  }
  function isActive() { return document.getElementById('view-optimizer')?.classList.contains('is-active'); }

  function formatDelta(key, info) {
    if (!info) return '';
    const d = info.delta;
    const sign = d > 0 ? '+' : '−';
    if (['fireResist', 'coldResist', 'lightningResist', 'chaosResist', 'hitChance', 'primaryQuality'].includes(key)) return `${sign}${fmtNum(Math.abs(d))} п.п.`;
    if (key === 'primaryLevel') return `${sign}${fmtNum(Math.abs(d))} ур.`;
    if (key === 'supportCount') return `${sign}${fmtNum(Math.abs(d))} поддерж.`;
    if (key === 'nodes') return `${sign}${fmtInt(Math.abs(d))} очк.`;
    if (key === 'spiritUnreserved' || (info.before < 0 && info.after >= 0)) return `${sign}${fmtNum(Math.abs(d))}`;
    if (info.percent != null) return `${sign}${fDec.format(Math.abs(info.percent))}%`;
    return `${sign}${fmtNum(Math.abs(d))}`;
  }
  function deltaBadge(key, delta) {
    const info = delta?.[key];
    if (!info) return '';
    const good = info.delta > 0;
    return `<span class="opt-delta ${good ? 'is-up' : 'is-down'}" title="Было ${esc(fmtNum(info.before))}, стало ${esc(fmtNum(info.after))}">${good ? '▲' : '▼'} ${esc(formatDelta(key, info))}</span>`;
  }

  function liveChip() {
    const chip = document.getElementById('optimizer-live-chip');
    if (!chip) return;
    const span = chip.querySelector('span');
    chip.classList.remove('is-live', 'is-ready', 'is-error');
    if (!payload?.imported) { span.textContent = 'PoB2 · ожидание импорта'; return; }
    if (payload.watch?.error) { chip.classList.add('is-error'); span.textContent = 'PoB2 · ошибка чтения файла'; return; }
    if (payload.watch?.active) { chip.classList.add('is-live'); span.textContent = 'PoB2 · автообновление включено'; return; }
    chip.classList.add('is-ready'); span.textContent = 'PoB2 · импорт актуален';
  }

  function importPanelHtml({ compact = false } = {}) {
    return (
      `<section class="opt-import-panel${compact ? ' is-compact' : ''}">` +
      `<div class="opt-import-head"><div class="opt-import-icon">${ICON.file}</div><div><div class="opt-card-eyebrow">ИМПОРТ ПЕРСОНАЖА</div><h3>${compact ? 'Обновить сборку из Path of Building 2' : 'Подключите героя из Path of Building 2'}</h3><p>${compact ? 'Вставьте новый Export Code или выберите сохранённый XML-файл. Предыдущие метрики сохранятся для сравнения.' : 'Оптимизатор работает с вашим реальным билдом: статами, камнями, деревом и экипировкой из PoB2. Это разрешённый способ получить данные героя без чтения памяти или экрана игры.'}</p></div></div>` +
      (compact ? '' : '<div class="opt-import-steps"><div><b>1</b><span>Откройте сборку в <strong>Path of Building 2</strong> для Path of Exile 2.</span></div><div><b>2</b><span>Нажмите <strong>Export → Copy Code</strong> или сохраните сборку как <strong>XML-файл</strong>.</span></div><div><b>3</b><span>Вставьте код ниже и нажмите «Импортировать», либо подключите XML-файл для автообновления.</span></div></div>') +
      `<div class="opt-import-actions"><button class="btn btn-primary" type="button" data-action="import-file"${busy ? ' disabled' : ''}>${ICON.folder}<span>Подключить файл PoB</span></button><span class="opt-import-or">или вставьте Export Code</span></div>` +
      `<textarea class="opt-import-textarea" id="opt-import-text" spellcheck="false" autocomplete="off" placeholder="Вставьте сюда Export Code из Path of Building 2…" aria-label="Export Code Path of Building 2">${esc(importText)}</textarea>` +
      '<div class="opt-import-foot"><span class="opt-import-privacy">Данные обрабатываются локально и не отправляются в сеть. Файл читается только после вашего выбора.</span><button class="btn btn-secondary btn-sm" type="button" data-action="import-text" id="opt-import-submit"' + (busy ? ' disabled' : '') + `>${ICON.spark}<span>${busy ? 'Анализируем…' : 'Импортировать код'}</span></button></div>` +
      (importError ? `<div class="opt-import-error">${ICON.warn}<span>${esc(importError)}</span></div>` : '') +
      '</section>'
    );
  }

  function renderOnboarding() {
    return (
      '<section class="opt-onboard">' +
      '<div class="opt-onboard-orbit">' + ICON.spark + '</div>' +
      '<div class="opt-card-eyebrow">ПЕРСОНАЛЬНЫЙ ОПТИМИЗАТОР</div>' +
      '<h2>Автоматическая диагностика вашего героя</h2>' +
      '<p>Price Lens разберёт экспорт Path of Building 2 и покажет, какие пороги не закрыты, что ограничивает урон или выживаемость и какие апгрейды дадут наибольший эффект следующими. После каждого сохранения подключённого файла советы и дельты пересчитываются автоматически.</p>' +
      '<div class="opt-feature-row"><div>' + ICON.shield + '<b>Реальные защиты</b><span>резисты, жизнь, ЭЩ, броня, уклонение, максимальные удары</span></div><div>' + ICON.bolt + '<b>Ресурсы и урон</b><span>Spirit, мана, точность, DPS, уровни и поддержки камней</span></div><div>' + ICON.target + '<b>План действий</b><span>ранжированные шаги и сравнение с предыдущим импортом</span></div></div>' +
      importPanelHtml() +
      '</section>'
    );
  }

  function renderToolbar() {
    const src = payload.source || {};
    const watch = payload.watch || {};
    const isFile = src.type === 'file';
    let watchNote = '';
    if (watch.error) {
      watchNote = `<div class="opt-watch-warning">${ICON.warn}<div><b>Последнее сохранение файла не удалось прочитать.</b><span>${esc(watch.error)} Показана предыдущая успешная версия сборки.</span></div></div>`;
    }
    return (
      '<section class="opt-toolbar">' +
      `<div class="opt-source"><span class="opt-source-icon">${isFile ? ICON.file : ICON.spark}</span><div><div class="opt-source-title"><b>${esc(src.label || 'Импорт PoB2')}</b>${watch.active && !watch.error ? '<span class="opt-auto-badge"><i></i>автообновление</span>' : ''}</div><span class="opt-source-sub">${isFile ? (watch.active ? 'Файл отслеживается: сохраните изменения в PoB — рекомендации обновятся сами.' : 'Файл не отслеживается. Подключите его снова для автообновления.') : 'Вставленный код · для автообновления подключите сохранённый XML-файл PoB.'} Обновлено ${esc(relativeTime(payload.importedAt))}.</span></div></div>` +
      `<div class="opt-toolbar-actions"><button class="btn btn-secondary btn-sm" type="button" data-action="toggle-import">${ICON.refresh}<span>Обновить импорт</span></button><button class="btn btn-danger-ghost btn-sm" type="button" data-action="clear"${busy ? ' disabled' : ''}>${ICON.trash}<span>Очистить</span></button></div>` +
      watchNote +
      '</section>'
    );
  }

  function renderHero(analysis) {
    const c = analysis.character;
    const ps = c.primarySkill;
    const asc = c.ascendClassName || c.className || 'Персонаж';
    const sub = c.ascendClassName && c.className ? c.className : 'Path of Building 2';
    const autoDetected = advisorCatalog.profiles.find((p) => p.id === analysis.detectedProfileId) || advisorCatalog.profiles[0];
    const options = [`<option value="auto">Авто — ${esc(autoDetected.name)}</option>`].concat(advisorCatalog.profiles.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}${p.ascendancy ? ' · ' + esc(p.ascendancy) : ''}</option>`)).join('');
    const reason = analysis.profileOverridden ? 'профиль выбран вручную' : analysis.detectionReason === 'skill' ? 'архетип определён по основному навыку' : analysis.detectionReason === 'ascendancy' ? 'предположение по восхождению' : 'универсальный профиль: узкий архетип не распознан';
    return (
      `<section class="opt-hero opt-hero-${esc(analysis.profileId)}">` +
      '<div class="opt-hero-main"><div class="opt-hero-emblem">' + ICON.shield + '</div><div><div class="opt-hero-kicker">ИМПОРТИРОВАННЫЙ ПЕРСОНАЖ · PoB2</div>' +
      `<h2>${esc(asc)} <span>· ${esc(c.level)} уровень</span></h2><div class="opt-hero-sub">${esc(sub)}${c.targetVersion ? ' · версия данных PoB ' + esc(c.targetVersion) : ''}</div>` +
      `<div class="opt-hero-tags">${ps ? `<span class="opt-hero-tag gold">${ICON.gem}${esc(ps.name)} · ${esc(ps.level)} ур. · качество ${esc(ps.quality)}%</span><span class="opt-hero-tag">${esc(ps.supportCount)} ${plural(ps.supportCount, 'поддержка', 'поддержки', 'поддержек')}</span>` : '<span class="opt-hero-tag">Основной навык не определён</span>'}<span class="opt-hero-tag">${esc(c.nodes)} ${plural(c.nodes, 'пассивный узел', 'пассивных узла', 'пассивных узлов')}</span><span class="opt-hero-tag">${esc(c.itemsCount)} ${plural(c.itemsCount, 'активный слот', 'активных слота', 'активных слотов')}</span></div></div></div>` +
      '<div class="opt-profile-box"><label for="opt-profile-select">ОПТИМИЗИРОВАТЬ ПО ПРОФИЛЮ</label>' +
      `<div class="select-wrap"><select id="opt-profile-select">${options}</select></div><div class="opt-profile-note"><b>${esc(analysis.profileName)}</b> · ${esc(reason)}. <button class="text-link text-link-sm opt-plan-link" type="button" data-action="open-advisor">Открыть полный план архетипа →</button></div></div>` +
      '</section>'
    );
  }

  function metricCard({ id, eyebrow, value, unit, sub, deltaKey, delta, iconSvg, tone = '' }) {
    const info = delta?.[deltaKey];
    return (
      `<div class="opt-metric ${tone}">` +
      `<div class="opt-metric-top"><span>${esc(eyebrow)}</span><span class="opt-metric-icon">${iconSvg}</span></div>` +
      `<div class="opt-metric-value">${esc(value)}${unit ? `<small>${esc(unit)}</small>` : ''}</div>` +
      `<div class="opt-metric-foot"><span>${esc(sub)}</span>${info ? `<span class="opt-delta ${info.delta > 0 ? 'is-up' : 'is-down'}">${info.delta > 0 ? '▲' : '▼'} ${esc(formatDelta(deltaKey, info))}</span>` : ''}</div>` +
      '</div>'
    );
  }

  function renderMetrics(analysis) {
    const m = analysis.metrics;
    const delta = payload.delta || {};
    const cards = [];
    cards.push(metricCard({ id: 'dps', eyebrow: 'DPS ОСНОВНОГО НАВЫКА', value: m.dps != null ? fmtCompact(m.dps) : '—', sub: m.dps != null ? `${fmtInt(m.dps)} по PoB${m.attackSpeed != null ? ` · ${fmtNum(m.attackSpeed)}/с` : ''}` : 'нет числовых данных', deltaKey: 'dps', delta, iconSvg: ICON.bolt, tone: 'gold' }));
    cards.push(metricCard({ id: 'ehp', eyebrow: 'ЭФФЕКТИВНЫЙ ПУЛ', value: m.ehp != null ? fmtCompact(m.ehp) : '—', sub: m.ehp != null ? `${fmtInt(m.ehp)} EHP по PoB` : 'PoB не сохранил TotalEHP', deltaKey: 'ehp', delta, iconSvg: ICON.shield, tone: 'green' }));
    const poolSub = [m.life != null ? `жизнь ${fmtInt(m.life)}` : '', m.energyShield ? `ЭЩ ${fmtInt(m.energyShield)}` : '', m.ward ? `барьер ${fmtInt(m.ward)}` : ''].filter(Boolean).join(' · ') || 'нет данных о пуле';
    cards.push(metricCard({ id: 'pool', eyebrow: 'ЖИЗНЬ + ЭЩ', value: m.pool != null ? fmtInt(m.pool) : '—', sub: poolSub, deltaKey: 'pool', delta, iconSvg: ICON.target, tone: m.pool != null && analysis.character.level >= 65 && m.pool < 1800 ? 'danger' : '' }));
    const freeSpirit = m.spiritUnreserved;
    cards.push(metricCard({ id: 'spirit', eyebrow: 'SPIRIT', value: freeSpirit != null ? fmtInt(freeSpirit) : '—', unit: m.spirit != null ? `из ${fmtInt(m.spirit)}` : '', sub: freeSpirit != null && freeSpirit < 0 ? 'резерв превышает запас' : 'свободный резерв Spirit', deltaKey: 'spiritUnreserved', delta, iconSvg: ICON.spark, tone: freeSpirit != null && freeSpirit < 0 ? 'danger' : 'violet' }));
    const manaFree = m.manaUnreserved != null ? m.manaUnreserved : m.mana;
    cards.push(metricCard({ id: 'mana', eyebrow: 'МАНА', value: manaFree != null ? fmtCompact(manaFree) : '—', unit: m.mana != null ? `из ${fmtCompact(m.mana)}` : '', sub: m.manaPerSecondCost != null ? `расход ${fmtNum(m.manaPerSecondCost)}/с${m.manaRegen != null ? ` · реген ${fmtNum(m.manaRegen)}/с` : ''}` : m.manaCost != null ? `стоимость навыка ${fmtInt(m.manaCost)}` : 'нет данных о расходе', deltaKey: 'manaUnreserved', delta, iconSvg: ICON.gem, tone: analysis.nextSteps.some((s) => s.id.startsWith('mana-')) ? 'danger' : 'blue' }));
    const layers = [m.armour ? `броня ${fmtCompact(m.armour)}` : '', m.evasion ? `уклонение ${fmtCompact(m.evasion)}` : '', m.deflectChance ? `deflect ${fmtNum(m.deflectChance)}%` : ''].filter(Boolean).join(' · ') || 'защитные слои не сохранены';
    const layerMain = m.deflectChance != null
      ? { value: `${fmtNum(m.deflectChance)}%`, unit: 'deflect' }
      : m.evasion != null
        ? { value: fmtCompact(m.evasion), unit: 'уклонение' }
        : m.armour != null
          ? { value: fmtCompact(m.armour), unit: 'броня' }
          : { value: '—', unit: '' };
    cards.push(metricCard({ id: 'layers', eyebrow: 'ЗАЩИТНЫЕ СЛОИ', value: layerMain.value, unit: layerMain.unit, sub: `${layers}${m.hitChance != null ? ` · попадания ${fmtNum(m.hitChance)}%` : ''}`, deltaKey: 'evasion', delta, iconSvg: ICON.target, tone: 'gold' }));
    return `<section class="opt-metrics">${cards.join('')}</section>`;
  }

  function renderResists(analysis) {
    const delta = payload.delta || {};
    const english = { fire: 'fireResist', cold: 'coldResist', lightning: 'lightningResist', chaos: 'chaosResist' };
    const glyphs = { fire: '🔥', cold: '❄', lightning: 'ϟ', chaos: '☠' };
    return (
      '<section class="opt-resists">' +
      '<div class="opt-resists-title"><span>СОПРОТИВЛЕНИЯ</span><small>стихийные — цель 75% · хаос — цель ≥ 0%</small></div>' +
      '<div class="opt-resists-grid">' +
      analysis.resistances.map((r) => {
        const info = delta[english[r.id]];
        return `<div class="opt-resist opt-resist-${esc(r.status)}"><span class="opt-resist-glyph">${glyphs[r.id] || '◆'}</span><div><small>${esc(r.label)}</small><b>${r.value == null ? '—' : esc(fmtNum(r.value)) + '%'}</b></div>${info ? `<span class="opt-resist-delta ${info.delta > 0 ? 'is-up' : 'is-down'}">${info.delta > 0 ? '▲' : '▼'} ${esc(formatDelta(english[r.id], info))}</span>` : `<span class="opt-resist-target">${r.target === 0 ? '≥ 0%' : r.target + '%'}</span>`}</div>`;
      }).join('') +
      '</div></section>'
    );
  }

  function renderSteps(analysis) {
    if (!analysis.nextSteps.length) {
      return '<section class="opt-card opt-steps-card"><div class="opt-card-head"><div><div class="opt-card-eyebrow">ЧТО ДЕЛАТЬ ДАЛЬШЕ</div><h3>Следующие шаги</h3><p>' + esc(analysis.summary) + '</p></div></div><div class="opt-all-clear">' + ICON.check + '<div><b>Базовые пороги закрыты</b><span>Критических узких мест по резистам, ресурсам, точности и основному навыку не найдено. Следующие крупные апгрейды сравнивайте в Path of Building: +5% урона за большую цену хуже закрытого защитного пробела.</span></div></div></section>';
    }
    return (
      '<section class="opt-card opt-steps-card"><div class="opt-card-head"><div><div class="opt-card-eyebrow">ЧТО ДЕЛАТЬ ДАЛЬШЕ</div><h3>Следующие шаги</h3><p>' + esc(analysis.summary) + ' Шаги отсортированы по серьёзности и влиянию на устойчивость сборки.</p></div><span class="opt-rank-count">' + analysis.nextSteps.length + ' ' + plural(analysis.nextSteps.length, 'шаг', 'шага', 'шагов') + '</span></div>' +
      '<div class="opt-steps">' + analysis.nextSteps.map((step) => (
        `<article class="opt-step opt-step-${esc(step.severity)}">` +
        `<div class="opt-step-rank">${String(step.rank).padStart(2, '0')}</div>` +
        '<div class="opt-step-body"><div class="opt-step-meta"><span class="opt-severity">' + esc(SEVERITY_LABEL[step.severity] || step.severityLabel) + '</span><span class="opt-step-category">' + esc(CATEGORY_LABEL[step.category] || step.category) + '</span></div>' +
        `<h4>${esc(step.title)}</h4><p class="opt-step-detail">${esc(step.detail)}</p>` +
        `<div class="opt-step-action"><span>${ICON.arrow}</span><div><b>Что сделать</b><p>${esc(step.action)}</p></div></div></div></article>`
      )).join('') + '</div></section>'
    );
  }

  function renderPositives(analysis) {
    return (
      '<section class="opt-card opt-passed-card"><div class="opt-card-head"><div><div class="opt-card-eyebrow">ДИАГНОСТИКА</div><h3>Пройденные проверки</h3><p>Что уже в порядке по данным PoB — это не нужно трогать в первую очередь.</p></div><span class="opt-passed-count">' + analysis.counts.passed + '</span></div>' +
      '<div class="opt-passed-list">' + analysis.positives.map((p) => `<div class="opt-passed-item"><span>${ICON.check}</span><p>${esc(p)}</p></div>`).join('') + '</div></section>'
    );
  }

  function renderHistory() {
    const hist = (payload.history || []).slice(0, 7);
    if (!hist.length) return '';
    return (
      '<section class="opt-card opt-history-card"><div class="opt-card-head"><div><div class="opt-card-eyebrow">ДИНАМИКА</div><h3>История импортов</h3><p>Каждое успешное обновление сохраняется, чтобы видеть эффект апгрейдов.</p></div></div>' +
      '<div class="opt-history">' + hist.map((h, i) => {
        const older = hist[i + 1];
        return `<div class="opt-history-row"><span class="opt-history-time">${esc(i === 0 ? 'Сейчас' : clock(h.at))}</span><div><small>DPS</small><b>${h.dps != null ? esc(fmtCompact(h.dps)) : '—'}</b></div><div><small>EHP</small><b>${h.ehp != null ? esc(fmtCompact(h.ehp)) : '—'}</b></div><div><small>Пул</small><b>${h.pool != null ? esc(fmtInt(h.pool)) : '—'}</b></div>${i === 0 ? '' : `<span class="opt-history-source">${h.source === 'file' ? 'файл' : 'код'}</span>`}</div>`;
      }).join('') + '</div></section>'
    );
  }

  function renderMarket(analysis) {
    const profile = advisorCatalog.profiles.find((p) => p.id === analysis.profileId) || advisorCatalog.profiles[0];
    const items = (profile.market || []).map((item) => {
      const q = prices[item.name];
      return `<div class="opt-market-row"><div><b>${esc(q?.displayNameRu || item.name)}</b><span>${esc(item.note)}</span></div><strong>${q ? esc(formatPrice(q)) : (priceStatus?.refreshing || !priceStatus?.updatedAt ? 'загружаем…' : '—')}</strong></div>`;
    }).join('');
    return (
      '<section class="opt-card opt-market-card"><div class="opt-card-head"><div><div class="opt-card-eyebrow">ЦЕНЫ ДЛЯ ПРОФИЛЯ</div><h3>Рыночные ориентиры</h3><p>Проверьте стоимость кандидатов на апгрейд через Ctrl+D перед покупкой.</p></div></div>' +
      `<div class="opt-market-profile"><span>${ICON.spark}</span>${esc(profile.name)}</div><div class="opt-market-list">${items}</div>` +
      `<div class="opt-market-foot"><i class="${priceStatus?.mode === 'live' ? '' : 'cache'}"></i>${priceStatus?.updatedAt ? 'Цены poe.ninja обновлены ' + esc(relativeTime(priceStatus.updatedAt)) : 'Ожидаем загрузку цен'}</div></section>`
    );
  }

  function renderGear(snapshot) {
    const rarityLabels = { unique: 'Уникальный', rare: 'Редкий', magic: 'Волшебный', normal: 'Обычный', relic: 'Реликвия' };
    const slots = snapshot.slots || [];
    return (
      '<section class="opt-card opt-gear-card"><div class="opt-card-head"><div><div class="opt-card-eyebrow">РАЗОБРАНО ИЗ ИМПОРТА</div><h3>Экипировка персонажа</h3><p>Активный набор предметов из PoB2. Названия и редкость — как в сборке.</p></div><span class="opt-rank-count">' + slots.length + ' слотов</span></div>' +
      '<div class="opt-gear-grid">' + slots.map((s) => `<div class="opt-gear-item rarity-${esc(s.rarity)}"><div class="opt-gear-head"><span>${esc(s.label)}</span><em>${esc(rarityLabels[s.rarity] || s.rarity)}</em></div><b>${esc(s.name)}</b><small>${esc(s.baseType && s.baseType !== s.name ? s.baseType + ' · ' : '')}${s.itemLevel ? 'ilvl ' + esc(s.itemLevel) : 'PoB2'}${s.sockets ? ' · сокетов: ' + esc(s.sockets) : ''}${s.corrupted ? ' · осквернён' : ''}</small></div>`).join('') + '</div></section>'
    );
  }

  function renderSkillsCard(snapshot) {
    const p = snapshot.primarySkill;
    if (!p) return '';
    const groups = (snapshot.skills || []).filter((g) => g.enabled).length;
    return (
      '<section class="opt-card opt-skill-card"><div class="opt-card-head"><div><div class="opt-card-eyebrow">ОСНОВНОЙ НАВЫК</div><h3>' + esc(p.name) + '</h3><p>' + esc(p.level) + ' уровень · качество ' + esc(p.quality) + '% · активных групп камней: ' + esc(groups) + '</p></div><span class="opt-passed-count gold">' + esc(p.supportCount) + ' поддерж.</span></div>' +
      '<div class="opt-support-label">Подключённые поддержки</div><div class="opt-support-chips">' + (p.supports?.length ? p.supports.map((s) => `<span>${esc(s)}</span>`).join('') : '<em>Поддержки не подключены</em>') + '</div></section>'
    );
  }

  function renderImported() {
    const analysis = payload.analysis;
    if (!analysis) return renderOnboarding();
    const counts = analysis.counts;
    return (
      renderToolbar() +
      (importOpen ? importPanelHtml({ compact: true }) : '') +
      renderHero(analysis) +
      `<section class="opt-summary"><div class="opt-summary-copy"><b>${esc(analysis.summary)}</b><span>Проверки выполняются локально по последнему импорту PoB2; после сохранения подключённого файла всё пересчитывается автоматически.</span></div><div class="opt-summary-chips">${counts.critical ? `<span class="opt-count danger">${counts.critical} критично</span>` : ''}${counts.warning ? `<span class="opt-count warning">${counts.warning} важно</span>` : ''}${counts.info ? `<span class="opt-count info">${counts.info} рекомендаций</span>` : ''}${counts.passed ? `<span class="opt-count ok">${counts.passed} пройдено</span>` : ''}</div></section>` +
      renderMetrics(analysis) +
      renderResists(analysis) +
      '<div class="opt-main-grid"><div class="opt-col-wide">' + renderSteps(analysis) + renderSkillsCard(payload.snapshot) + '</div><div class="opt-col-narrow">' + renderPositives(analysis) + renderHistory() + renderMarket(analysis) + '</div></div>' +
      renderGear(payload.snapshot)
    );
  }

  function render() {
    if (!advisorCatalog || !payload) return;
    liveChip();
    root.innerHTML = payload.imported ? renderImported() : renderOnboarding();
    const textarea = document.getElementById('opt-import-text');
    if (textarea) {
      textarea.addEventListener('input', () => { importText = textarea.value; if (importError) { importError = null; } });
      textarea.addEventListener('keydown', (event) => {
        if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); doImportText(); }
      });
    }
    const select = document.getElementById('opt-profile-select');
    if (select) select.value = payload.profileId || 'auto';
  }

  function applyPayload(next) {
    if (!next) return;
    payload = next;
    if (next.prices) prices = next.prices;
    if (next.rates) rates = next.rates;
    if (next.priceStatus) priceStatus = next.priceStatus;
  }

  async function doImportFile() {
    if (busy) return;
    busy = true;
    if (isActive()) render();
    try {
      const result = await api.importOptimizerFile();
      if (result?.canceled) return;
      if (!result?.ok) { importError = result?.message || 'Не удалось импортировать файл.'; importOpen = true; render(); showToast(importError, 'error'); return; }
      applyPayload(result.payload);
      importOpen = false; importError = null; importText = '';
      render();
      const a = payload.analysis;
      showToast(result.unchanged ? 'Файл не изменился — показана актуальная диагностика.' : `Герой импортирован. ${a ? a.summary : ''}`, 'success');
    } catch (error) {
      importError = 'Не удалось открыть файл сборки.'; render(); showToast(importError, 'error');
    } finally { busy = false; if (isActive()) render(); }
  }

  async function doImportText() {
    if (busy) return;
    const ta = document.getElementById('opt-import-text');
    if (ta) importText = ta.value;
    if (!importText.trim()) { importError = 'Вставьте Export Code из Path of Building 2 или выберите XML-файл.'; render(); return; }
    busy = true; importError = null; render();
    try {
      const result = await api.importOptimizerText(importText);
      if (!result?.ok) { importError = result?.message || 'Не удалось разобрать код сборки.'; render(); return; }
      applyPayload(result.payload);
      importOpen = false; importText = '';
      render();
      const a = payload.analysis;
      showToast(result.unchanged ? 'Сборка не изменилась — показана актуальная диагностика.' : `Персонаж импортирован. ${a ? a.summary : ''}`, 'success');
    } catch (error) {
      importError = 'Не удалось импортировать сборку.'; render();
    } finally { busy = false; if (isActive()) render(); }
  }

  root.addEventListener('click', async (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const actionEl = target.closest('[data-action]');
    if (!actionEl) return;
    const action = actionEl.dataset.action;
    if (action === 'import-file') { event.preventDefault(); doImportFile(); }
    else if (action === 'import-text') { event.preventDefault(); doImportText(); }
    else if (action === 'toggle-import') { importOpen = !importOpen; importError = null; render(); if (importOpen) setTimeout(() => document.getElementById('opt-import-text')?.focus(), 40); }
    else if (action === 'clear') {
      if (busy) return;
      busy = true;
      try { applyPayload(await api.clearOptimizer()); importOpen = false; importText = ''; importError = null; render(); showToast('Импорт очищен. Файл больше не отслеживается.', 'info'); } catch { showToast('Не удалось очистить импорт.', 'error'); } finally { busy = false; }
    } else if (action === 'open-advisor') {
      const profileId = payload.analysis?.profileId;
      try {
        if (profileId) await api.updateAdvisor({ profileId });
        document.querySelector('.nav-item[data-view="advisor"]')?.click();
      } catch { showToast('Не удалось открыть советник.', 'error'); }
    }
  });

  root.addEventListener('change', async (event) => {
    const target = event.target;
    if (target instanceof HTMLSelectElement && target.id === 'opt-profile-select') {
      try {
        const result = await api.setOptimizerProfile(target.value);
        if (result?.ok) { applyPayload(result.payload); render(); }
      } catch { showToast('Не удалось сменить профиль оптимизации.', 'error'); }
    }
  });

  api.onOptimizerUpdated((next) => {
    applyPayload(next);
    if (isActive()) render();
  });
  api.onAdvisorPrices((update) => {
    if (!update) return;
    if (update.prices) prices = update.prices;
    if (update.rates) rates = update.rates;
    if (update.priceStatus) priceStatus = { ...priceStatus, ...update.priceStatus };
    if (advisorCatalog && payload?.imported && isActive()) render();
  });
  window.addEventListener('price-lens:view', (event) => {
    if (event.detail === 'optimizer') {
      if (advisorCatalog && payload) render();
      else load();
    }
  });

  let loadingPromise = null;
  async function load() {
    if (loadingPromise) return loadingPromise;
    loadingPromise = (async () => {
      try {
        const [opt, adv] = await Promise.all([api.getOptimizer(), api.getAdvisor()]);
        advisorCatalog = adv.catalog;
        applyPayload(opt);
        render();
      } catch (error) {
        console.error('[price-lens] optimizer load failed', error);
        root.innerHTML = '<div class="advisor-error"><b>Не удалось загрузить оптимизатор</b><span>Перезапустите Price Lens и попробуйте снова.</span></div>';
      } finally { loadingPromise = null; }
    })();
    return loadingPromise;
  }
  load();
})();
