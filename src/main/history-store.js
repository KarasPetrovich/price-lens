'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MAX_ENTRIES = 100;

class HistoryStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.entries = [];
    this.load();
  }

  load() {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      if (Array.isArray(parsed)) this.entries = parsed.slice(0, MAX_ENTRIES);
    } catch {
      this.entries = [];
    }
  }

  save() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.entries, null, 2), 'utf8');
    fs.renameSync(tmp, this.filePath);
  }

  add(entry) {
    this.entries.unshift(entry);
    if (this.entries.length > MAX_ENTRIES) this.entries.length = MAX_ENTRIES;
    this.save();
    return this.entries;
  }

  clear() {
    this.entries = [];
    this.save();
    return [];
  }

  getAll() {
    return this.entries;
  }
}

module.exports = { HistoryStore, MAX_ENTRIES };
