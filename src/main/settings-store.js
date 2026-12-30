'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_SETTINGS = Object.freeze({
  version: 1,
  league: 'auto',
  hotkey: 'CommandOrControl+D',
  quickHotkey: 'CommandOrControl+Shift+D',
  captureMode: 'auto',
  position: 'cursor',
  hideDelaySeconds: 15,
  opacity: 0.97,
  overlayScale: 1,
  showTrend: true,
  showSecondary: true,
  showLiquidity: true,
  stashCurrency: 'divine',
  onlyInGame: true,
  launchAtLogin: false,
});

class SettingsStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.data = { ...DEFAULT_SETTINGS };
    this.load();
  }

  load() {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        this.data = { ...DEFAULT_SETTINGS, ...parsed, version: DEFAULT_SETTINGS.version };
      }
    } catch {
      /* первый запуск или повреждённый файл — используются значения по умолчанию */
    }
  }

  getAll() {
    return { ...this.data };
  }

  get(key) {
    return this.data[key];
  }

  update(patch) {
    this.data = { ...this.data, ...patch, version: DEFAULT_SETTINGS.version };
    this.save();
    return this.getAll();
  }

  save() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
    fs.renameSync(tmp, this.filePath);
  }
}

module.exports = { SettingsStore, DEFAULT_SETTINGS };
