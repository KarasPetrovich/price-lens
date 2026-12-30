'use strict';

const { nameKey, slugKey, containsCyrillic } = require('./text');

const UNCUT_GEM_NAMES = {
  'неограненный камень умения': 'Uncut Skill Gem',
  'неограненный камень умений': 'Uncut Skill Gem',
  'неограненный камень поддержки': 'Uncut Support Gem',
  'неограненный камень духа': 'Uncut Spirit Gem',
  'uncut skill gem': 'Uncut Skill Gem',
  'uncut support gem': 'Uncut Support Gem',
  'uncut spirit gem': 'Uncut Spirit Gem',
};

/**
 * «Неогранённый камень умения (уровень 13)» / «Uncut Skill Gem (Level 13)» →
 * каноническое английское имя, как в каталоге poe.ninja. Возвращает null для
 * остальных предметов.
 */
function normalizeUncutGemName(raw) {
  const text = String(raw ?? '').replace(/\u00A0/g, ' ').trim();
  const match = /^(.*?)\s*\((?:level|уровень)\s*(\d+)\)\s*$/i.exec(text);
  if (!match) return null;
  const level = Number(match[2]);
  if (!Number.isInteger(level) || level <= 0) return null;
  const base = match[1].trim().toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ');
  const canonical = UNCUT_GEM_NAMES[base];
  return canonical ? `${canonical} (Level ${level})` : null;
}

/**
 * Локальный поисковый индекс по снимку котировок.
 * Никаких сетевых запросов здесь нет: поиск цены по предмету происходит
 * мгновенно, в том числе без интернета, если снимок уже сохранён.
 */
class PriceIndex {
  constructor(snapshot, aliases = { exchange: {}, unique: {}, ru: {} }) {
    this.snapshot = snapshot;
    this.aliases = aliases;
    this.quotes = [];
    this.exchangeByName = new Map();
    this.exchangeByApiId = new Map();
    this.exchangeByDetailsId = new Map();
    this.uniquesByName = new Map();
    this.unidentifiedByBase = new Map();
    this.rates = {
      exalted: Number(snapshot?.rates?.exalted) || null,
      chaos: Number(snapshot?.rates?.chaos) || null,
    };
    this._build();
  }

  _build() {
    const snap = this.snapshot;
    if (!snap) return;
    const all = [];
    for (const bucket of [snap.exchange, snap.stash]) {
      if (!bucket) continue;
      for (const group of Object.values(bucket)) {
        if (group && Array.isArray(group.quotes)) all.push(...group.quotes);
      }
    }
    for (const raw of all) {
      if (!raw || !raw.name) continue;
      const compact = slugKey(raw.name);
      let displayNameRu = '';
      let displayBaseRu = '';
      if (raw.kind === 'unique') {
        const loc = this.aliases.unique?.[compact];
        if (loc) {
          displayNameRu = loc.name || '';
          displayBaseRu = loc.baseType || '';
        }
      } else {
        displayNameRu = this.aliases.exchange?.[compact] || '';
      }
      const quote = {
        ...raw,
        displayNameRu,
        displayBaseRu,
        divineValue: raw.primaryValue,
        exaltedValue: this.rates.exalted != null ? raw.primaryValue * this.rates.exalted : null,
        chaosValue: this.rates.chaos != null ? raw.primaryValue * this.rates.chaos : null,
      };
      this.quotes.push(quote);
      if (quote.kind === 'exchange') {
        const key = nameKey(quote.name);
        if (!this.exchangeByName.has(key)) this.exchangeByName.set(key, quote);
        if (quote.apiId) this.exchangeByApiId.set(String(quote.apiId).toLowerCase(), quote);
        if (quote.detailsId) this.exchangeByDetailsId.set(nameKey(quote.detailsId), quote);
      } else {
        const key = nameKey(quote.name);
        const list = this.uniquesByName.get(key) || [];
        list.push(quote);
        this.uniquesByName.set(key, list);
        const baseKey = nameKey(quote.baseType || '');
        if (baseKey) {
          let groups = this.unidentifiedByBase.get(baseKey);
          if (!groups) {
            groups = new Map();
            this.unidentifiedByBase.set(baseKey, groups);
          }
          const groupKey = nameKey(quote.name);
          let group = groups.get(groupKey);
          if (!group) {
            group = {
              name: quote.name,
              displayNameRu: quote.displayNameRu || '',
              baseType: quote.baseType || '',
              quotes: [],
            };
            groups.set(groupKey, group);
          }
          if (!group.displayNameRu && quote.displayNameRu) group.displayNameRu = quote.displayNameRu;
          group.quotes.push(quote);
        }
      }
    }
    for (const list of this.uniquesByName.values()) {
      list.sort((a, b) => {
        const lc = (b.listingCount || 0) - (a.listingCount || 0);
        return lc !== 0 ? lc : a.primaryValue - b.primaryValue;
      });
    }
    // Кандидаты для неопознанного уникального предмета: группируем по базе,
    // внутри — по имени уникального предмета и диапазону цен.
    for (const [baseKey, groups] of this.unidentifiedByBase) {
      const candidates = [...groups.values()]
        .map((group) => {
          const values = group.quotes.map((quote) => quote.divineValue).filter((value) => Number.isFinite(value) && value > 0);
          if (!values.length) return null;
          return {
            name: group.name,
            displayNameRu: group.displayNameRu,
            baseType: group.baseType,
            minDivineValue: Math.min(...values),
            maxDivineValue: Math.max(...values),
            divineValue: Math.min(...values),
            listingCount: group.quotes.reduce((sum, quote) => sum + (Number(quote.listingCount) || 0), 0),
            variants: group.quotes.length,
          };
        })
        .filter(Boolean)
        .sort((a, b) => b.listingCount - a.listingCount || b.maxDivineValue - a.maxDivineValue || a.name.localeCompare(b.name));
      if (candidates.length) this.unidentifiedByBase.set(baseKey, candidates);
      else this.unidentifiedByBase.delete(baseKey);
    }
  }

  /**
   * Возвращает английское каноническое название и вид из русской таблицы.
   */
  resolveAlias(rawName, rarity) {
    const entries = this.aliases.ru?.[nameKey(rawName)];
    if (!Array.isArray(entries) || entries.length === 0) return null;
    const preferred = rarity === 'unique' ? 'unique' : 'exchange';
    return entries.find((entry) => entry.kind === preferred) || entries[0];
  }

  /**
   * @param {ReturnType<import('./item-parser').parseItemText>['item']} item
   */
  lookup(item) {
    if (!item) return { found: false, reason: 'invalid', item };
    let englishName = item.name;
    const alias = this.resolveAlias(item.name, item.rarity);
    if (alias) englishName = alias.en;
    else {
      const uncut = normalizeUncutGemName(item.name);
      if (uncut) englishName = uncut;
    }
    const enKey = nameKey(englishName);
    const wantedRarity = item.rarity;

    // Неопознанный уникальный предмет: имя скрыто, известна только база.
    // Возвращаем возможные уникальные предметы на этой базе с диапазоном цен.
    if (wantedRarity === 'unique' && item.unidentified) {
      const candidates = this.unidentifiedByBase.get(nameKey(item.baseType || item.name)) || [];
      if (candidates.length) {
        const min = Math.min(...candidates.map((candidate) => candidate.minDivineValue));
        const max = Math.max(...candidates.map((candidate) => candidate.maxDivineValue));
        return {
          found: false,
          reason: 'unidentified_unique',
          item,
          baseType: item.baseType || item.name,
          candidates,
          range: { min, max },
        };
      }
    }

    // Обменные предметы (валюта, руны, эссенции, фрагменты и т.д.).
    const exchangeQuote =
      this.exchangeByName.get(enKey) ||
      (item.detailsId ? this.exchangeByName.get(nameKey(item.detailsId)) : null) ||
      (!containsCyrillic(englishName) ? this.exchangeByApiId.get(String(englishName).toLowerCase()) : null);
    if (exchangeQuote && wantedRarity !== 'unique') {
      return { found: true, quote: exchangeQuote, item, match: alias ? 'localized' : 'exact' };
    }
    if (exchangeQuote && wantedRarity === 'unique') {
      // Редкий случай: название валюты совпало с уникальным предметом.
      // Для уникального ищем ниже, а обменную котировку не подставляем.
    }

    // Уникальные предметы: имя + базовый тип (если есть несколько вариантов).
    if (wantedRarity === 'unique' || alias?.kind === 'unique') {
      const candidates = this.uniquesByName.get(enKey) || [];
      if (candidates.length > 0) {
        const baseKey = nameKey(item.baseType || '');
        const localizedBase = this.aliases.unique?.[slugKey(englishName)]?.baseType;
        let chosen = candidates.find((quote) => nameKey(quote.baseType) === baseKey);
        if (!chosen && localizedBase) {
          chosen = candidates.find((quote) => nameKey(quote.baseType) === nameKey(localizedBase));
        }
        // Если базовый тип не совпал (русский клиент без английских названий
        // или игра добавила префикс), используем наиболее ликвидный вариант
        // этого уникального имени и помечаем неопределённость варианта.
        const variantUncertain = !chosen && candidates.length > 1;
        if (!chosen) chosen = candidates[0];
        if (chosen) {
          let best = chosen;
          if (chosen.corrupted !== Boolean(item.corrupted)) {
            const sameCorruption = candidates.find((q) => q.corrupted === Boolean(item.corrupted));
            if (sameCorruption) best = sameCorruption;
          }
          return {
            found: true,
            quote: best,
            item,
            match: variantUncertain ? 'localized-name' : alias ? 'localized' : candidates.length > 1 ? 'name+base' : 'name',
            variantUncertain,
            alternatives: candidates.filter((q) => q.id !== best.id).slice(0, 4),
          };
        }
      }
    }

    let reason = 'not_found';
    if (['rare', 'magic', 'normal'].includes(wantedRarity)) reason = 'unsupported_rarity';
    else if (wantedRarity === 'unique') reason = 'unique_not_found';
    else if (containsCyrillic(item.name) && !alias) reason = 'untranslated';
    return { found: false, reason, item, englishName: alias ? englishName : undefined };
  }

  _haystack(quote) {
    return [quote.name, quote.displayNameRu, quote.baseType, quote.displayBaseRu]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
  }

  _score(quote, normalizedQuery, tokens) {
    const en = quote.name.toLowerCase();
    const ru = (quote.displayNameRu || '').toLowerCase();
    const baseEn = (quote.baseType || '').toLowerCase();
    const baseRu = (quote.displayBaseRu || '').toLowerCase();
    let best = 0;
    for (const label of [en, ru]) {
      if (!label) continue;
      if (label === normalizedQuery) best = Math.max(best, 120);
      else if (label.startsWith(normalizedQuery)) best = Math.max(best, 90);
      else if (label.includes(normalizedQuery)) best = Math.max(best, 65);
      else if (label.split(/\s+/).some((word) => word.startsWith(normalizedQuery))) best = Math.max(best, 75);
    }
    if (best === 0) {
      for (const label of [baseEn, baseRu]) {
        if (!label) continue;
        if (label === normalizedQuery) best = Math.max(best, 50);
        else if (label.startsWith(normalizedQuery)) best = Math.max(best, 38);
        else if (label.includes(normalizedQuery)) best = Math.max(best, 25);
      }
    }
    if (best === 0) return 0;
    // Все слова запроса должны встречаться в названии/базовом типе.
    const hay = this._haystack(quote);
    if (!tokens.every((token) => hay.includes(token))) return 0;
    return best;
  }

  search(query, limit = 30) {
    const normalizedQuery = nameKey(query);
    if (!normalizedQuery) return [];
    const tokens = normalizedQuery.split(' ').filter(Boolean);
    const scored = [];
    for (const quote of this.quotes) {
      const score = this._score(quote, normalizedQuery, tokens);
      if (score <= 0) continue;
      const popularity = Math.log10(1 + (quote.volume || 0) + (quote.listingCount || 0));
      scored.push({ quote, score, popularity });
    }
    scored.sort((a, b) => b.score - a.score || b.popularity - a.popularity || a.quote.name.localeCompare(b.quote.name));
    return scored.slice(0, limit).map((entry) => entry.quote);
  }

  findByExactName(name) {
    const key = nameKey(name);
    return this.exchangeByName.get(key) || (this.uniquesByName.get(key) || [])[0] || null;
  }

  getFeatured(limit = 10) {
    const names = [
      'Divine Orb',
      'Exalted Orb',
      'Chaos Orb',
      'Mirror of Kalandra',
      'Hinekora\'s Lock',
      'Perfect Jeweller\'s Orb',
      'Greater Exalted Orb',
      'Ingenuity',
      'Headhunter',
      'Mageblood',
      'Against the Darkness',
      'The Fall of the Axe',
    ];
    const out = [];
    const seen = new Set();
    for (const name of names) {
      const quote = this.findByExactName(name);
      if (quote && !seen.has(quote.id)) {
        seen.add(quote.id);
        out.push(quote);
      }
      if (out.length >= limit) break;
    }
    return out;
  }

  getCategoryCounts() {
    const counts = new Map();
    for (const q of this.quotes) {
      const key = q.categoryLabel || q.category;
      const entry = counts.get(key) || { label: key, kind: q.kind, count: 0 };
      entry.count++;
      counts.set(key, entry);
    }
    return [...counts.values()];
  }
}

module.exports = { PriceIndex, normalizeUncutGemName };
