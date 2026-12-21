'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { normalizeAdvisorState, applyAdvisorPatch, defaultAdvisorState } = require('../core/build-advisor');

class AdvisorStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.data = defaultAdvisorState();
    this.load();
  }

  load() {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      this.data = normalizeAdvisorState(parsed);
    } catch {
      this.data = defaultAdvisorState();
    }
  }

  save() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
    fs.renameSync(tmp, this.filePath);
  }

  getAll() {
    return this.data;
  }

  update(patch) {
    this.data = applyAdvisorPatch(this.data, patch);
    this.save();
    return this.data;
  }

  resetChecks() {
    this.data = normalizeAdvisorState({ ...this.data, checks: {} });
    this.save();
    return this.data;
  }
}

module.exports = { AdvisorStore };
