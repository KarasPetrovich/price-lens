'use strict';

const fs = require('node:fs');
const path = require('node:path');

/** Атомарное хранение состояния «Конфигуратора билда» в %APPDATA%\Price Lens\build-lab.json. */
class LabStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.data = null;
    this.load();
  }

  load() {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      if (parsed && parsed.version === 1 && typeof parsed === 'object') this.data = parsed;
      else this.data = null;
    } catch {
      this.data = null;
    }
  }

  get() {
    return this.data;
  }

  set(state) {
    this.data = state;
    this.save();
    return this.data;
  }

  clear() {
    this.data = null;
    try {
      if (fs.existsSync(this.filePath)) fs.unlinkSync(this.filePath);
    } catch {
      /* файл мог быть уже удалён */
    }
  }

  save() {
    if (!this.data) return;
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const tmp = `${this.filePath}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data), 'utf8');
      fs.renameSync(tmp, this.filePath);
    } catch {
      /* сохранение не должно ронять приложение */
    }
  }
}

module.exports = { LabStore };
