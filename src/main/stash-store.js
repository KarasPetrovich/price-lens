'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {
  normalizeLedger,
  ensureDefaultTab,
  setCollecting,
  addTab,
  renameTab,
  setActiveTab,
  deleteTab,
  addItem,
  undoLast,
  removeRow,
  clearTab,
  clearAll,
} = require('../core/stash-ledger');

/**
 * Атомарное хранение сметы тайника в %APPDATA%\Price Lens\stash.json.
 * Вся логика — в чистом core/stash-ledger.js; здесь только файл и вызовы.
 */
class StashStore {
  constructor(filePath, options = {}) {
    this.filePath = filePath;
    this.options = {
      newId: options.newId,
      now: options.now,
    };
    this.data = null;
    this.load();
  }

  load() {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      this.data = normalizeLedger(parsed, this.options);
    } catch {
      this.data = normalizeLedger(null, this.options);
    }
    // normalizeLedger при пустом/битом файле создаёт вкладку по умолчанию.
    ensureDefaultTab(this.data, { now: new Date().toISOString() });
  }

  save() {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const tmp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data), 'utf8');
      fs.renameSync(tmp, this.filePath);
    } catch {
      /* смета не должна ронять приложение из-за ошибки записи */
    }
  }

  getLedger() {
    return this.data;
  }

  getCollecting() {
    return Boolean(this.data?.collecting);
  }

  setCollecting(enabled) {
    const result = setCollecting(this.data, enabled, this.options);
    this.save();
    return result;
  }

  addEntry(entry) {
    const result = addItem(this.data, entry, this.options);
    if (result.ok) this.save();
    return result;
  }

  addTab(name) {
    const result = addTab(this.data, name, this.options);
    if (result.ok) this.save();
    return result;
  }

  renameTab(tabId, name) {
    const result = renameTab(this.data, tabId, name, this.options);
    if (result.ok) this.save();
    return result;
  }

  setActiveTab(tabId) {
    const result = setActiveTab(this.data, tabId);
    if (result.ok) this.save();
    return result;
  }

  deleteTab(tabId) {
    const result = deleteTab(this.data, tabId, this.options);
    if (result.ok) this.save();
    return result;
  }

  removeRow(tabId, key) {
    const result = removeRow(this.data, tabId, key, this.options);
    if (result.ok) this.save();
    return result;
  }

  undoLast() {
    const result = undoLast(this.data, this.options);
    if (result.ok || result.reason === 'row-not-found') this.save();
    return result;
  }

  clearTab(tabId) {
    const result = clearTab(this.data, tabId, this.options);
    if (result.ok) this.save();
    return result;
  }

  clearAll() {
    const result = clearAll(this.data, this.options);
    if (result.ok) this.save();
    return result;
  }
}

module.exports = { StashStore };
