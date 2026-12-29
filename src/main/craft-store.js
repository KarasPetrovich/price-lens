'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MAX_HISTORY = 15;

function defaultCraftState() {
  return {
    version: 1,
    baseId: null,
    itemLevel: 80,
    quality: 0,
    item: null,
    targets: [],
    history: [],
  };
}

/** Атомарное хранение текущего предмета в «Конфигураторе крафта» (%APPDATA%\Price Lens\craft.json). */
class CraftStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.data = defaultCraftState();
    this.load();
  }

  load() {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      if (parsed && parsed.version === 1) {
        this.data = { ...defaultCraftState(), ...parsed };
        if (!Array.isArray(this.data.history)) this.data.history = [];
        if (!Array.isArray(this.data.targets)) this.data.targets = [];
        if (this.data.history.length > MAX_HISTORY) this.data.history.length = MAX_HISTORY;
      }
    } catch {
      this.data = defaultCraftState();
    }
  }

  save() {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const tmp = `${this.filePath}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data), 'utf8');
      fs.renameSync(tmp, this.filePath);
    } catch {
      /* сохранение не должно ронять приложение */
    }
  }

  pushHistory(previousItem) {
    if (!previousItem) return;
    this.data.history.push(previousItem);
    if (this.data.history.length > MAX_HISTORY) this.data.history.splice(0, this.data.history.length - MAX_HISTORY);
  }

  popHistory() {
    return this.data.history.pop() || null;
  }
}

module.exports = { CraftStore, defaultCraftState, MAX_HISTORY };
