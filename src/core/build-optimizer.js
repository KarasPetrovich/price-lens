'use strict';

const { getProfile } = require('./build-advisor');

const ELEMENTAL_RESISTS = [
  { id: 'fire', stat: 'FireResist', label: 'Огонь', genitive: 'огня' },
  { id: 'cold', stat: 'ColdResist', label: 'Холод', genitive: 'холода' },
  { id: 'lightning', stat: 'LightningResist', label: 'Молния', genitive: 'молнии' },
];

const PROFILE_BY_ASCENDANCY = {
  'Master at Arms': 'masterAtArms',
  Assassin: 'poisonAssassin',
  Knight: 'bloodyKnight',
};

const fInt = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
const fDec = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
const fTwo = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const fCompact = new Intl.NumberFormat('ru-RU', { notation: 'compact', maximumFractionDigits: 1 });

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function fmtInt(value) {
  return value == null ? '—' : fInt.format(value);
}

function fmtNum(value) {
  if (value == null) return '—';
  return Math.abs(value) < 10 ? fTwo.format(value) : fDec.format(value);
}

function signedPct(value) {
  if (value == null || !Number.isFinite(value)) return null;
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  return `${sign}${fDec.format(Math.abs(value))}%`;
}

/**
 * Автоопределение профиля по восхождению и основному навыку.
 * Это предположение; пользователь может переопределить его в интерфейсе.
 */
function detectProfile(snapshot) {
  const ascendancy = snapshot.ascendClassName || '';
  const skill = String(snapshot.primarySkill?.name || '').toLowerCase();
  if (/poisonburst/.test(skill)) return { profileId: 'poisonburst', reason: 'skill' };
  if (PROFILE_BY_ASCENDANCY[ascendancy]) return { profileId: PROFILE_BY_ASCENDANCY[ascendancy], reason: 'ascendancy' };
  return { profileId: 'universal', reason: 'fallback' };
}

/**
 * Числовой срез для карточек и сравнения импортов между собой.
 */
function extractMetrics(snapshot) {
  const s = snapshot?.stats || {};
  const val = (key) => finite(s[key]);
  const life = val('Life');
  const es = val('EnergyShield');
  const ward = val('Ward');
  const poolParts = [life, es, ward].filter((v) => v != null);
  const pool = poolParts.length ? poolParts.reduce((a, b) => a + b, 0) : null;
  const candidates = ['CombinedDPS', 'TotalDPS', 'WithDotDPS', 'WithPoisonDPS', 'TotalDot'].map(val).filter((v) => v != null && v > 0);
  let dps = candidates.length ? Math.max(...candidates) : null;
  if (dps == null && snapshot?.dpsSkills?.length) {
    dps = snapshot.dpsSkills.reduce((sum, entry) => sum + (entry.value || 0), 0) || null;
  }
  return {
    dps,
    hitDps: val('TotalDPS'),
    dotDps: val('TotalDotDPS') || val('TotalDot'),
    ehp: val('TotalEHP'),
    life,
    energyShield: es,
    ward,
    pool,
    mana: val('Mana'),
    manaUnreserved: val('ManaUnreserved'),
    manaCost: val('ManaCost'),
    manaPerSecondCost: val('ManaPerSecondCost'),
    manaRegen: val('ManaRegenRecovery'),
    manaLeech: val('ManaLeechGainRate'),
    spirit: val('Spirit'),
    spiritUnreserved: val('SpiritUnreserved'),
    armour: val('Armour'),
    evasion: val('Evasion'),
    deflection: val('DeflectionRating'),
    deflectChance: val('DeflectChance'),
    physicalMaxHit: val('PhysicalMaximumHitTaken'),
    fireResist: val('FireResist'),
    coldResist: val('ColdResist'),
    lightningResist: val('LightningResist'),
    chaosResist: val('ChaosResist'),
    hitChance: val('HitChance'),
    attackSpeed: val('Speed'),
    critChance: val('CritChance'),
    strength: val('Str'),
    dexterity: val('Dex'),
    intelligence: val('Int'),
    reqStrength: val('ReqStr'),
    reqDexterity: val('ReqDex'),
    reqIntelligence: val('ReqInt'),
    movement: val('EffectiveMovementSpeedMod'),
    supportCount: snapshot?.primarySkill?.supportCount ?? null,
    primaryLevel: snapshot?.primarySkill?.level ?? null,
    primaryQuality: snapshot?.primarySkill?.quality ?? null,
    nodes: snapshot?.tree?.allocatedNodes ?? null,
  };
}

/**
 * Сравнение текущего импорта с предыдущим (если он был).
 */
function compareMetrics(previous, current) {
  if (!previous || !current) return {};
  const keys = ['dps', 'hitDps', 'dotDps', 'ehp', 'life', 'energyShield', 'pool', 'mana', 'manaUnreserved', 'spirit', 'spiritUnreserved', 'armour', 'evasion', 'deflection', 'fireResist', 'coldResist', 'lightningResist', 'chaosResist', 'hitChance', 'attackSpeed', 'nodes', 'supportCount', 'primaryLevel', 'primaryQuality'];
  const result = {};
  for (const key of keys) {
    const before = finite(previous[key]);
    const after = finite(current[key]);
    if (before == null || after == null) continue;
    const delta = after - before;
    if (Math.abs(delta) < 0.0001) continue;
    result[key] = { before, after, delta, percent: before !== 0 ? (delta / Math.abs(before)) * 100 : null };
  }
  return result;
}

function severityLabel(severity) {
  return severity === 'critical' ? 'Критично' : severity === 'warning' ? 'Важно' : 'Рекомендация';
}

/**
 * Автоматическая диагностика сборки и ранжированный список следующих шагов.
 * Работает только с переданным снимком PoB: никаких сетевых запросов и чтения игры.
 */
function analyzeBuild(snapshot, options = {}) {
  if (!snapshot || snapshot.format !== 'pob2') throw new Error('analyzeBuild: требуется снимок PoB2');
  const s = snapshot.stats || {};
  const level = snapshot.level || 1;
  const metrics = extractMetrics(snapshot);
  const detected = detectProfile(snapshot);
  const override = options.profileId && options.profileId !== 'auto' ? options.profileId : null;
  const selectedProfileId = override || detected.profileId;
  const profile = getProfile(selectedProfileId);
  const findings = [];
  const positives = [];

  function add(severity, score, category, id, title, detail, action) {
    findings.push({ id, severity, score: Math.round(score), category, title, detail, action, severityLabel: severityLabel(severity) });
  }
  function pass(text) {
    positives.push(text);
  }

  // ── Сопротивления ──
  const resistances = [];
  for (const entry of ELEMENTAL_RESISTS) {
    const value = finite(s[entry.stat]);
    if (value == null) {
      resistances.push({ id: entry.id, label: entry.label, value: null, target: 75, status: 'unknown' });
      continue;
    }
    const deficit = Math.max(0, 75 - value);
    if (deficit > 0) {
      const critical = value < 0 || deficit >= 20;
      resistances.push({ id: entry.id, label: entry.label, value, target: 75, status: critical ? 'critical' : 'warning', deficit });
      add(
        critical ? 'critical' : 'warning',
        132 + deficit * 1.5,
        'defense',
        `resist-${entry.id}`,
        `Не хватает ${fmtNum(deficit)}% сопротивления: ${entry.label.toLowerCase()}`,
        `Сейчас ${fmtNum(value)}% из 75%. До капа не хватает ${fmtNum(deficit)}%.`,
        `Доберите сопротивление ${entry.genitive} на кольце, амулете, поясе, самоцветах или обуви. После замены проверьте, что два других резиста не просели.`
      );
    } else {
      resistances.push({ id: entry.id, label: entry.label, value, target: 75, status: 'ok' });
      pass(`${entry.label}: ${fmtNum(value)}% — кап закрыт`);
    }
  }
  const chaos = finite(s.ChaosResist);
  if (chaos == null) {
    resistances.push({ id: 'chaos', label: 'Хаос', value: null, target: 0, status: 'unknown' });
  } else if (chaos < 0) {
    resistances.push({ id: 'chaos', label: 'Хаос', value: chaos, target: 0, status: 'warning' });
    add(
      'warning',
      98 + Math.abs(chaos),
      'defense',
      'resist-chaos',
      'Сопротивление хаосу в минусе',
      `Сейчас ${fmtNum(chaos)}%. Отрицательное значение увеличивает урон от хаоса.`,
      'Выведите хаос-резист хотя бы в 0%, затем по возможности к 20–30%+: кольца, амулет, пояс, самоцветы или базовая экипировка.'
    );
  } else if (chaos < 20 && level >= 65) {
    resistances.push({ id: 'chaos', label: 'Хаос', value: chaos, target: 20, status: 'info' });
    add('info', 34, 'defense', 'resist-chaos-low', 'Невысокое сопротивление хаосу', `Сейчас ${fmtNum(chaos)}%. Для комфорта в эндгейме часто стремятся к 20–30%+.`, 'Если есть свободные аффиксы или самоцветы, добавьте хаос-резист, не жертвуя элементальными капами.');
  } else {
    resistances.push({ id: 'chaos', label: 'Хаос', value: chaos, target: 0, status: 'ok' });
    pass(`Хаос-сопротивление: ${fmtNum(chaos)}%`);
  }

  // ── Атрибуты ──
  const attributes = [
    { key: 'Str', reqKey: 'ReqStr', label: 'Силы', nominative: 'Сила' },
    { key: 'Dex', reqKey: 'ReqDex', label: 'Ловкости', nominative: 'Ловкость' },
    { key: 'Int', reqKey: 'ReqInt', label: 'Интеллекта', nominative: 'Интеллект' },
  ];
  let attributesOk = 0;
  let attributesChecked = 0;
  for (const attr of attributes) {
    const have = finite(s[attr.key]);
    const req = finite(s[attr.reqKey]);
    if (have == null || req == null) continue;
    attributesChecked++;
    if (have < req) {
      const deficit = req - have;
      add(
        'critical',
        142 + deficit * 0.3,
        'resources',
        `attr-${attr.key}`,
        `Не хватает ${fmtNum(deficit)} ${attr.label}`,
        `Требуется ${fmtInt(req)}, у героя ${fmtInt(have)}. Невыполненное требование может отключать снаряжение или камни.`,
        `Добавьте ${attr.nominative} на амулете, кольцах, перчатках, поясе или самоцветах либо перераспределите пассивные умения. После импорта проверьте, что требование стало зелёным.`
      );
    } else {
      attributesOk++;
    }
  }
  if (attributesChecked > 0 && attributesOk === attributesChecked) {
    pass(`Атрибуты покрывают требования: Сила ${fmtInt(s.Str)}, Ловкость ${fmtInt(s.Dex)}, Интеллект ${fmtInt(s.Int)}`);
  }

  // ── Spirit ──
  const spirit = finite(s.Spirit);
  const spiritFree = finite(s.SpiritUnreserved);
  if (spiritFree != null) {
    if (spiritFree < 0) {
      add(
        'critical',
        178 + Math.min(40, Math.abs(spiritFree) * 0.2),
        'resources',
        'spirit-negative',
        'Spirit в минусе: резерв превышает запас',
        `Свободно ${fmtInt(spiritFree)} Spirit${spirit != null ? ` при общем запасе ${fmtInt(spirit)}` : ''}. В PoB включено больше резервов, чем позволяет герой.`,
        'Отключите одну из аур или стоек либо добавьте Spirit на амулете/нагруднике и проверьте, что резерв снова положительный. Если это не реальная проблема, обновите импорт из PoB.'
      );
    } else {
      pass(`Spirit сбалансирован: свободно ${fmtInt(spiritFree)}${spirit != null ? ` из ${fmtInt(spirit)}` : ''}`);
    }
  }

  // ── Мана ──
  const mana = finite(s.Mana);
  const manaFree = finite(s.ManaUnreserved);
  const manaCost = finite(s.ManaCost);
  const manaPerSecond = finite(s.ManaPerSecondCost);
  const manaRegen = finite(s.ManaRegenRecovery);
  const manaLeech = finite(s.ManaLeechGainRate);
  if (manaFree != null && manaCost != null && manaCost > 0 && manaFree < manaCost) {
    add(
      'critical',
      168,
      'resources',
      'mana-cast',
      'Свободной маны не хватает даже на одно использование навыка',
      `Свободно ${fmtInt(manaFree)} маны, стоимость основного навыка — ${fmtInt(manaCost)}.`,
      'Снимите лишний резерв маны, добавьте максимум маны или снижение стоимости заклинаний/атак. Проверьте, что свободной маны хватает на комфортную ротацию.'
    );
  } else if (manaPerSecond != null && manaPerSecond > 0) {
    const regeneration = Math.max(0, manaRegen || 0) + Math.max(0, manaLeech || 0);
    if (manaPerSecond > regeneration) {
      add(
        'warning',
        104,
        'resources',
        'mana-sustain',
        'Расход маны выше устойчивого восстановления',
        `Основной навык требует ${fmtNum(manaPerSecond)} маны в секунду. Реген${manaRegen != null ? ` ${fmtNum(manaRegen)}/с` : ' не сохранён'}${manaLeech != null ? `, leech ${fmtNum(manaLeech)}/с` : ''}; устойчивого восстановления не хватает.`,
        'Проверьте источник маны: leech с атак, реген маны на кольце/амулете, снижение стоимости навыков, флягу или отказ от лишнего резерва. Ориентируйтесь на запас, которого хватает на длинный бой, а не только на один каст.'
      );
    } else {
      pass(`Мана восстанавливается быстрее расхода: ${fmtNum(regeneration)}/с против ${fmtNum(manaPerSecond)}/с`);
    }
  } else if (manaFree != null && manaCost != null && manaCost > 0) {
    pass(`Свободной маны хватает на навык: ${fmtInt(manaFree)} против стоимости ${fmtInt(manaCost)}`);
  }

  // ── Прямой пул и максимальные удары ──
  if (metrics.pool != null && level >= 65) {
    if (metrics.pool < 1200 && level >= 80) {
      add('critical', 154, 'defense', 'pool-low', 'Очень небольшой прямой пул жизни и щитов', `Жизнь${metrics.life != null ? ` ${fmtInt(metrics.life)}` : ''}${metrics.energyShield != null ? ` + ЭЩ ${fmtInt(metrics.energyShield)}` : ''}${metrics.ward != null ? ` + рунический барьер ${fmtInt(metrics.ward)}` : ''} = ${fmtInt(metrics.pool)} на уровне ${level}.`, 'Добавьте жизнь и/или энергетический щит на броню, кольца, амулет и дерево. Уклонение и блок помогают, но не заменяют запас, позволяющий пережить серию ошибок.');
    } else if (metrics.pool < 1800) {
      add('warning', 110, 'defense', 'pool-low', 'Небольшой прямой пул жизни и щитов', `Суммарно ${fmtInt(metrics.pool)} (жизнь${metrics.life != null ? ` ${fmtInt(metrics.life)}` : ''}${metrics.energyShield != null ? `, ЭЩ ${fmtInt(metrics.energyShield)}` : ''}). Для эндгейма это небольшой запас.`, 'Ищите +жизнь/+ЭЩ на свободных слотах и самоцветах. Сначала поднимите пул, затем добавляйте урон.');
    } else {
      pass(`Прямой пул: ${fmtInt(metrics.pool)} (жизнь${metrics.life != null ? ' ' + fmtInt(metrics.life) : ''}${metrics.energyShield ? ' + ЭЩ ' + fmtInt(metrics.energyShield) : ''})`);
    }
  }
  const physMax = finite(s.PhysicalMaximumHitTaken);
  if (level >= 65 && physMax != null && metrics.life > 0 && physMax < metrics.life * 1.05) {
    add('warning', 92, 'defense', 'phys-max-hit', 'Физический максимальный удар ниже запаса жизни', `PoB оценивает максимальный переживаемый физический удар в ${fmtInt(physMax)} при жизни ${fmtInt(metrics.life)}.`, 'Добавьте броню, физическое снижение урона или запас жизни. Проверьте также источник уязвимости в конфигурации PoB.');
  }
  if (metrics.ehp != null && metrics.ehp > 0) {
    pass(`Эффективный пул по PoB: ${fmtInt(metrics.ehp)}`);
  }

  // ── Точность атакующих сборок ──
  const hitChance = finite(s.HitChance);
  if (hitChance != null) {
    if (hitChance < 100) {
      const critical = hitChance < 90;
      add(
        critical ? 'critical' : 'warning',
        118 + (100 - hitChance) * 0.6,
        'offense',
        'hit-chance',
        `Шанс попадания ${fmtNum(hitChance)}% — часть атак промахивается`,
        `Промах не наносит урон и не накладывает эффекты атаки. До 100% не хватает ${fmtNum(100 - hitChance)} п.п.`,
        'Добавьте точность на оружии, перчатках, кольцах или амулете, ловкость либо подходящие пассивные умения. Перепроверьте Hit Chance в PoB после апгрейда.'
      );
    } else {
      pass(`Шанс попадания ${fmtNum(hitChance)}%${metrics.attackSpeed != null ? ` · скорость ${fmtNum(metrics.attackSpeed)}/с` : ''}`);
    }
  }

  // ── Основной навык и камни ──
  const primary = snapshot.primarySkill;
  if (!primary) {
    add('warning', 88, 'gems', 'primary-missing', 'Основной навык не определён', 'В активном наборе PoB не найден включённый основной навык с камнями.', 'На вкладке Skills выберите основной навык и его группу, затем сохраните сборку и повторите импорт.');
  } else {
    const supports = primary.supportCount || 0;
    if (supports <= 3) {
      const critical = supports <= 1;
      add(
        critical ? 'critical' : 'warning',
        critical ? 122 : 82 + (3 - supports) * 5,
        'gems',
        'supports-few',
        supports <= 1 ? 'У основного навыка почти нет поддержек' : `У основного навыка только ${supports} ${supports === 1 ? 'поддержка' : 'поддержки'}`,
        `${primary.name}: ${supports} активных поддержек${primary.supports?.length ? ` (${primary.supports.join(', ')})` : ''}.`,
        supports <= 1
          ? 'Добавьте 4–5 поддержек, соответствующих тегам навыка. Начните с усиления основного урона и скорости применения, затем добавьте площадь/пробитие по ситуации.'
          : 'Проверьте, есть ли смысл добавить ещё поддержку под основной тип урона. Не ставьте поддержку, которая противоречит механике навыка или делает ману неуправляемой.'
      );
    } else if (supports === 4) {
      add('info', 38, 'gems', 'supports-one-free', 'У основного навыка 4 поддержки — есть свободный слот', `${primary.name}: ${primary.supports.join(', ')}.`, 'Если в основном сокете есть свободный слот и подходящая поддержка, добавьте её. Следите за итоговой стоимостью маны и Spirit.');
    } else {
      pass(`Основной навык: ${primary.name}, ${primary.level} ур., качество ${primary.quality}% · поддержек: ${supports}`);
    }
    if (level >= 65 && primary.level < 20) {
      add('warning', 86 + Math.min(20, 20 - primary.level), 'gems', 'gem-level', `Уровень основного камня ${primary.name} — ${primary.level}`, `Для уровня героя ${level} основной камень ниже 20 уровня. Уровни навыка обычно дают заметный прирост базового урона.`, 'Поднимите уровень камня подходящей валютой/Uncut Gem или приобретите прокачанный камень. После повышения проверьте требования атрибутов и ману.');
    }
    if (level >= 65 && primary.level >= 20 && primary.quality < 20) {
      add('info', 32, 'gems', 'gem-quality', `Качество ${primary.name}: ${primary.quality}%`, 'Основной камень уже 20 уровня, но качество ниже 20%.', 'Добавьте качество через Gemcutter’s Prism, если эффект качества действительно усиливает ваш основной навык. Сначала сравните цену с альтернативными апгрейдами.');
    }
  }

  // ── Комплектность экипировки ──
  const slotNames = new Set((snapshot.slots || []).map((slot) => slot.slot));
  const importantSlots = [
    ['Helmet', 'шлем'],
    ['Body Armour', 'нагрудник'],
    ['Gloves', 'перчатки'],
    ['Boots', 'обувь'],
    ['Belt', 'пояс'],
    ['Amulet', 'амулет'],
    ['Ring 1', 'первое кольцо'],
    ['Ring 2', 'второе кольцо'],
  ];
  const emptyImportant = importantSlots.filter(([slot]) => !slotNames.has(slot)).map(([, label]) => label);
  if (emptyImportant.length > 0) {
    add('info', 24, 'gear', 'gear-slots', `В PoB не заполнены слоты: ${emptyImportant.join(', ')}`, 'Импорт не содержит активных предметов в этих слотах. Это может быть как реальным пропуском, так и особенностью сохранённого набора.', 'Если слот действительно пуст, добавьте предмет с защитными характеристиками и сопротивлениями. Если предмет надет, проверьте активный Item Set в PoB и повторите экспорт.');
  } else {
    pass(`Экипировка в PoB заполнена: ${snapshot.slots.length} активных слотов, ${snapshot.tree?.socketedJewels || 0} самоцветов в дереве`);
  }

  // ── Данные DPS ──
  if (metrics.dps == null || metrics.dps <= 0) {
    add('info', 45, 'data', 'dps-missing', 'В импорте нет числового DPS основного навыка', 'PoB мог не сохранить итоговый DPS, если на вкладке Calcs не выбран основной навык.', 'Откройте Calcs, выберите основной навык и сохраните сборку. Без этого оптимизатор не сможет отслеживать прирост урона между импортами.');
  } else {
    pass(`DPS основного навыка по PoB: ${fCompact.format(metrics.dps)} (${fmtInt(metrics.dps)})`);
  }

  findings.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const nextSteps = findings.map((finding, index) => ({ ...finding, rank: index + 1 }));
  const criticalCount = nextSteps.filter((step) => step.severity === 'critical').length;
  const warningCount = nextSteps.filter((step) => step.severity === 'warning').length;

  return {
    schema: 1,
    generatedAt: new Date().toISOString(),
    profileId: selectedProfileId,
    profileName: profile.name,
    detectedProfileId: detected.profileId,
    detectionReason: detected.reason,
    profileOverridden: Boolean(override),
    character: {
      level,
      className: snapshot.className,
      ascendClassName: snapshot.ascendClassName,
      title: snapshot.ascendClassName || snapshot.className || 'Персонаж PoB2',
      targetVersion: snapshot.targetVersion,
      treeVersion: snapshot.treeVersion,
      nodes: snapshot.tree?.allocatedNodes || 0,
      itemsCount: snapshot.slots?.length || 0,
      primarySkill: primary,
    },
    metrics,
    resistances,
    positives,
    nextSteps,
    counts: { total: nextSteps.length, critical: criticalCount, warning: warningCount, info: nextSteps.length - criticalCount - warningCount, passed: positives.length },
    summary: nextSteps.length === 0 ? 'Явных узких мест по базовым порогам не найдено. Сравнивайте крупные апгрейды в PoB и следите за динамикой после импорта.' : `Найдено ${nextSteps.length} ${nextSteps.length === 1 ? 'направление' : nextSteps.length < 5 ? 'направления' : 'направлений'} для следующего улучшения. Начинайте сверху.`,
  };
}

module.exports = { analyzeBuild, extractMetrics, compareMetrics, detectProfile, ELEMENTAL_RESISTS, signedPct };
