'use strict';

/**
 * Сборка русской локализации и игровой раскладки дерева пассивов для
 * «Конфигуратора билда».
 *
 * Источник — русская выгрузка дерева Path of Exile 2 на poe2db.tw:
 *   https://poe2db.tw/data/passive-skill-tree/1.0/data_ru.json
 * Там есть точные игровые координаты узлов (x/y), классы, русские названия и
 * описания статов, группы/орбиты, пути к иконкам и спрайты иконок/рамок.
 *
 * Скрипт объединяет выгрузку с английским деревом Path of Building 2
 * (src/core/data/game-tree.json): английские name/stats остаются для расчётов,
 * добавляются русские nr/sr, реальные координаты, иконки и метаданные
 * отрисовки. Результат: src/core/data/game-tree-ru.json.
 *
 * Ассеты складываются в assets/passive-tree/: skills.webp (иконки узлов),
 * frame.webp (рамки), group-background.webp (медальоны стартов классов) и
 * mastery/*.png (иконки мастерств, которых нет в общем спрайте).
 *
 * Запуск:
 *   node scripts/build-passive-ru.js
 *   node scripts/build-passive-ru.js --refresh   # заново скачать выгрузку и ассеты
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.join(__dirname, '..');
const CACHE_DIR = path.join(__dirname, '.cache', 'poe2db-tree');
const DATA_URL = 'https://poe2db.tw/data/passive-skill-tree/1.0/data_ru.json';
const GGG_DATA_URL = 'https://raw.githubusercontent.com/grindinggear/poe2-skilltree-export/main/data.json';
const ASSET_BASE = 'https://poe2db.tw/data/passive-skill-tree/1.0/assets/';
const ICON_BASE = 'https://poe2db.tw/image/';
const REFERER = 'https://poe2db.tw/ru/passive-skill-tree/';
const TREE_FILE = path.join(ROOT, 'src', 'core', 'data', 'game-tree.json');
const OUT_FILE = path.join(ROOT, 'src', 'core', 'data', 'game-tree-ru.json');
const ASSET_DIR = path.join(ROOT, 'assets', 'passive-tree');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const REFRESH = process.argv.includes('--refresh');

// Узел PoB «Minion Damage» (13254) в выгрузке PoE2DB имеет другой skill id.
const NODE_ALIASES = { 13254: 47442 };

// 39 названий новых узлов 1.0 в выгрузке PoE2DB ещё не переведены — переводим вручную.
const NAME_RU_OVERRIDES = {
  'Clawed Hammer': 'Когтистый молот',
  'Deadly Current': 'Смертельный поток',
  'Elemental': 'Стихийное',
  'Weapon Mastery: Malice': 'Оружейное мастерство: Злоба',
  'Glaciated': 'Заледеневший',
  'Weapon Mastery: Conviction': 'Оружейное мастерство: Убеждённость',
  'Grandstanding': 'Показуха',
  'Heat Mirage': 'Тепловой мираж',
  'Weapon Mastery: Consideration': 'Оружейное мастерство: Осмотрительность',
  'Weapon Mastery: Bombardment': 'Оружейное мастерство: Бомбардировка',
  'First Blood': 'Первая кровь',
  'Marked for Death': 'Меченый смертью',
  'Full Counter': 'Полное парирование',
  'Trap Damage': 'Урон от ловушек',
  'Blade Capacitor': 'Клинковый накопитель',
  'Trap Cooldown Recovery Rate': 'Скорость перезарядки ловушек',
  'Lethal Venom': 'Смертельный яд',
  'Giants Bellow': 'Рёв гигантов',
  'Formative Years': 'Годы становления',
  'Avalanche': 'Лавина',
  'Congelation': 'Замерзание',
  'Weapon Mastery: Ruin': 'Оружейное мастерство: Разрушение',
  'Myriad Flurry': 'Многократный шквал',
  'Weapon Mastery: Determination': 'Оружейное мастерство: Решимость',
  'Weapon Mastery: Pinpoint': 'Оружейное мастерство: Точность',
  'Blade Transistor': 'Клинковый транзистор',
  'Manifold Master': 'Мастер множества',
  'Forged in Pain': 'Закалённый в боли',
  'Specialty Sapper': 'Особый сапёр',
  'Stopping Power': 'Останавливающая сила',
  'Groundbreaking': 'Земляной прорыв',
  'Defensive Styles': 'Защитные стили',
  'Stomped': 'Растоптанный',
  'Danger Close': 'Опасная близость',
};

// Варианты узлов «Характеристика» (PoB хранит их английскими опциями).
const ATTRIBUTE_RU = {
  Strength: { n: 'Сила', s: ['+5 к силе'] },
  Dexterity: { n: 'Ловкость', s: ['+5 к ловкости'] },
  Intelligence: { n: 'Интеллект', s: ['+5 к интеллекту'] },
  Damage: { n: 'Урон', s: ['5% увеличение урона'] },
  Defences: { n: 'Защита', s: ['5% увеличение брони, уклонения и энергетического щита'] },
  'Cost Efficiency': { n: 'Эффективность расхода', s: ['5% увеличение эффективности расхода ресурсов'] },
};

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

async function fetchBuffer(url) {
  let lastError = null;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, Referer: REFERER },
        signal: AbortSignal.timeout(60000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (error) {
      lastError = error;
      await sleep(500 * attempt);
    }
  }
  throw new Error(`Не удалось скачать ${url}: ${lastError?.message || lastError}`);
}

function writeFileAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

function cleanStat(raw) {
  return String(raw ?? '')
    .replace(/\[([^\]|]+)\|([^\]]+)\]/g, '$2')
    .replace(/\[([^\]]+)\]/g, '$1')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanStats(list) {
  const out = [];
  for (const raw of list || []) {
    for (const part of String(raw).split(/\r?\n/)) {
      const line = cleanStat(part);
      if (line) out.push(line);
    }
  }
  return out;
}

async function loadTreeData() {
  const cacheFile = path.join(CACHE_DIR, 'data_ru.json');
  if (!REFRESH && fs.existsSync(cacheFile)) {
    return JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
  }
  process.stdout.write('Скачиваю выгрузку дерева poe2db.tw/ru…\n');
  const buf = await fetchBuffer(DATA_URL);
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(cacheFile, buf);
  return JSON.parse(buf.toString('utf8'));
}

/** Официальный экспорт GGG: нужен флаг hideConnection (в PoB он есть только у 7 узлов, в игре — у 19). */
async function loadHideConnections() {
  const cacheFile = path.join(CACHE_DIR, 'ggg-data.json');
  let data;
  if (!REFRESH && fs.existsSync(cacheFile)) {
    data = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
  } else {
    process.stdout.write('Скачиваю официальный экспорт GGG (hideConnection)…\n');
    const buf = await fetchBuffer(GGG_DATA_URL);
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFileSync(cacheFile, buf);
    data = JSON.parse(buf.toString('utf8'));
  }
  return new Set(Object.values(data.nodes || {})
    .filter((node) => node && node.hideConnection)
    .map((node) => Number(node.skill))
    .filter(Number.isFinite));
}

async function ensureAsset(file) {
  const target = path.join(ASSET_DIR, file);
  const cached = path.join(CACHE_DIR, 'assets', path.basename(file));
  if (!REFRESH && fs.existsSync(cached)) {
    writeFileAtomic(target, fs.readFileSync(cached));
    return target;
  }
  if (!REFRESH && fs.existsSync(target)) return target;
  const buf = await fetchBuffer(ASSET_BASE + file);
  fs.mkdirSync(path.dirname(cached), { recursive: true });
  fs.writeFileSync(cached, buf);
  writeFileAtomic(target, buf);
  return target;
}

async function ensureMasteryIcons(iconPaths) {
  const unique = [...new Set(iconPaths.filter(Boolean))].sort();
  const usedNames = new Set();
  const map = {};
  let downloaded = 0;
  const missing = [];
  fs.mkdirSync(path.join(ASSET_DIR, 'mastery'), { recursive: true });
  for (const iconPath of unique) {
    const base = path.basename(iconPath);
    let local = base;
    if (usedNames.has(local)) {
      local = `${crypto.createHash('sha1').update(iconPath).digest('hex').slice(0, 8)}-${base}`;
    }
    usedNames.add(local);
    const cacheFile = path.join(CACHE_DIR, 'assets', 'mastery', local);
    const target = path.join(ASSET_DIR, 'mastery', local);
    if (!REFRESH && fs.existsSync(cacheFile)) {
      writeFileAtomic(target, fs.readFileSync(cacheFile));
    } else if (!REFRESH && fs.existsSync(target)) {
      // уже лежит в ассетах
    } else {
      try {
        const buf = await fetchBuffer(ICON_BASE + iconPath.split('/').map(encodeURIComponent).join('/'));
        fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
        fs.writeFileSync(cacheFile, buf);
        writeFileAtomic(target, buf);
        downloaded++;
      } catch (error) {
        missing.push(`${iconPath} (${error.message})`);
        continue;
      }
    }
    map[iconPath] = `mastery/${local}`;
  }
  return { map, count: unique.length, downloaded, missing };
}

async function main() {
  const data = await loadTreeData();
  const tree = JSON.parse(fs.readFileSync(TREE_FILE, 'utf8'));
  const ruNodes = data.nodes || {};
  const ruClasses = data.classes || [];
  const ruOverrides = data.skillOverrides || {};
  const hideConnections = await loadHideConnections();

  // Внутренние имена классов PoE2DB (префикс id восхождений: Witch1 → Witch…)
  // совпадают с id классов в PoB.
  const classNames = {};
  const ascNames = {};
  for (const cls of ruClasses) {
    const ids = (cls.ascendancies || []).map((a) => a.id).filter(Boolean);
    const prefix = ids.length ? ids[0].replace(/\d+[a-z]?$/i, '') : '';
    if (prefix && !classNames[prefix]) classNames[prefix] = cls.name;
    for (const asc of cls.ascendancies || []) {
      if (asc && asc.id && asc.name) ascNames[asc.id] = asc.name;
    }
  }

  const ruNodeFor = (id) => ruNodes[id] || (NODE_ALIASES[id] ? ruNodes[NODE_ALIASES[id]] : null);

  // Английское имя восхождения PoB → русское имя из выгрузки (через стартовый узел).
  const pobAscRu = {};
  for (const cls of tree.classes || []) {
    for (const asc of cls.ascendancies || []) {
      const ru = ruNodeFor(asc.startNode);
      const internal = ru && ru.ascendancyName;
      if (internal && ascNames[internal]) pobAscRu[asc.id] = ascNames[internal];
    }
  }

  let localized = 0;
  const missing = [];
  const masteryIcons = [];
  for (const node of Object.values(tree.nodes)) {
    const ru = ruNodeFor(node.i);
    if (!ru) { missing.push(`${node.i}:${node.n}`); continue; }
    localized++;
    // Координаты остаются из game-tree.json (PoB2): основное дерево совпадает с игрой (и с
    // выгрузкой PoE2DB), а колёса восхождений PoB компактно раскладывает по кольцу у края.
    node.nr = NAME_RU_OVERRIDES[ru.name] || ru.name || node.n;
    node.sr = cleanStats(ru.stats);
    node.icon = ru.icon || '';
    node.gr = ru.group;
    node.orb = ru.orbit;
    node.oi = ru.orbitIndex;
    if (hideConnections.has(node.i)) node.hc = 1;
    if (node.a) node.aRu = pobAscRu[node.a] || (ru.ascendancyName && ascNames[ru.ascendancyName]) || node.a;
    // У стартов восхождений в выгрузке иногда старое имя узла — берём официальное имя восхождения.
    if ((node.f & 16) && node.aRu && /[А-Яа-яЁё]/.test(node.aRu)) node.nr = node.aRu;
    if (node.f & 64) masteryIcons.push(ru.icon);
    if (Array.isArray(ru.flavourText)) {
      const flavour = ru.flavourText.map(cleanStat).filter((s) => s && /[А-Яа-яЁё]/.test(s));
      if (flavour.length) node.fl = flavour;
    }
    // Русские варианты выбора: атрибуты (PoB хранит английские названия) и multiple-choice узлы
    // (их варианты в PoE2DB лежат в variantEffects и skillOverrides в том же порядке).
    if (Array.isArray(node.o) && node.o.length) {
      let optionsRu = null;
      if (node.f & 4) {
        optionsRu = node.o.map((opt) => ATTRIBUTE_RU[opt.n] || { n: opt.n, s: opt.s });
      } else if (Array.isArray(ru.variantEffects) && ru.variantEffects.length === node.o.length) {
        optionsRu = node.o.map((opt, index) => {
          const effect = ru.variantEffects[index] && ru.variantEffects[index].effect;
          const ov = effect != null ? ruOverrides[String(effect)] : null;
          if (ov && ov.name) return { n: cleanStat(ov.name), s: cleanStats(ov.stats) };
          return { n: opt.n, s: opt.s };
        });
      }
      if (optionsRu) node.or = optionsRu;
    }
    if (Array.isArray(ru.connections) && ru.connections.length) {
      node.ec = ru.connections.map((conn) => {
        const entry = { to: Number(conn.to) };
        if (conn.orbit !== undefined) entry.orbit = conn.orbit;
        if (conn.orbitX !== undefined) entry.orbitX = conn.orbitX;
        if (conn.orbitY !== undefined) entry.orbitY = conn.orbitY;
        return entry;
      });
    }
  }
  if (missing.length) throw new Error(`Нет русских данных для узлов: ${missing.slice(0, 10).join(', ')}`);

  for (const cls of tree.classes || []) {
    cls.nameRu = classNames[cls.id] || cls.id;
    for (const asc of cls.ascendancies || []) asc.nameRu = pobAscRu[asc.id] || asc.id;
  }
  const classMissing = (tree.classes || []).filter((c) => !c.nameRu || c.nameRu === c.id).map((c) => c.id);
  const ascMissing = (tree.classes || []).flatMap((c) => c.ascendancies || []).filter((a) => !a.nameRu || a.nameRu === a.id).map((a) => a.id);
  if (classMissing.length) throw new Error(`Нет русских названий классов: ${classMissing.join(', ')}`);
  if (ascMissing.length) throw new Error(`Нет русских названий восхождений: ${ascMissing.join(', ')}`);

  // Спрайты иконок и рамок: файлы и координаты в атласе.
  const sprites = data.sprites || {};
  const normalCoords = sprites.normalActive && sprites.normalActive['0.5'] ? sprites.normalActive['0.5'].coords : {};
  const notableCoords = sprites.notableActive && sprites.notableActive['0.5'] ? sprites.notableActive['0.5'].coords : {};
  const keystoneCoords = sprites.keystoneActive && sprites.keystoneActive['0.5'] ? sprites.keystoneActive['0.5'].coords : {};
  const frameCoords = sprites.frame && sprites.frame['0.5'] ? sprites.frame['0.5'].coords : {};
  await ensureAsset('skills.webp');
  await ensureAsset('frame.webp');
  await ensureAsset('group-background.webp');
  const mastery = await ensureMasteryIcons(masteryIcons);

  const xs = Object.values(tree.nodes).map((n) => n.x);
  const ys = Object.values(tree.nodes).map((n) => n.y);
  const bounds = {
    minX: Math.min(...xs), maxX: Math.max(...xs),
    minY: Math.min(...ys), maxY: Math.max(...ys),
  };

  tree.version = '1.0';
  tree.bounds = bounds;
  tree.ru = {
    source: DATA_URL,
    sourceVersion: String(data.tree || '1.0'),
    generatedAt: new Date().toISOString(),
    counts: {
      nodes: Object.keys(tree.nodes).length,
      localized,
      classes: (tree.classes || []).length,
      ascendancies: Object.values(pobAscRu).length,
      icons: Object.keys(normalCoords).length + Object.keys(notableCoords).length + Object.keys(keystoneCoords).length,
      masteryIcons: Object.keys(mastery.map).length,
      hideConnections: hideConnections.size,
    },
    classNames,
    ascNames: pobAscRu,
    sprites: {
      normal: { file: 'skills.webp', coords: normalCoords },
      notable: { file: 'skills.webp', coords: notableCoords },
      keystone: { file: 'skills.webp', coords: keystoneCoords },
      frame: { file: 'frame.webp', coords: frameCoords },
      group: {
        file: 'group-background.webp',
        coords: {
          'startNode:MainCircleActive': { x: 0, y: 0, w: 2000, h: 2000 },
          'startNode:MainCircle': { x: 2000, y: 0, w: 2000, h: 2000 },
        },
      },
    },
    masteryIcons: mastery.map,
  };

  writeFileAtomic(OUT_FILE, `${JSON.stringify(tree)}\n`);
  const size = fs.statSync(OUT_FILE).size;
  console.log(`Узлов: ${Object.keys(tree.nodes).length}, локализовано: ${localized}, классов: ${(tree.classes || []).length}, восхождений: ${Object.keys(pobAscRu).length}`);
  console.log(`Иконок в спрайте: ${Object.keys(normalCoords).length} обычных, ${Object.keys(notableCoords).length} ключевых, ${Object.keys(keystoneCoords).length} кейстонов; мастерств: ${mastery.count} (скачано ${mastery.downloaded}, недоступно ${mastery.missing.length})`);
  if (mastery.missing.length) console.log(`  без иконки: ${mastery.missing.slice(0, 6).join('; ')}${mastery.missing.length > 6 ? '…' : ''}`);
  console.log(`Границы: x ${bounds.minX}…${bounds.maxX}, y ${bounds.minY}…${bounds.maxY}`);
  console.log(`Записано: ${path.relative(ROOT, OUT_FILE)} (${(size / 1024 / 1024).toFixed(2)} МБ)`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
