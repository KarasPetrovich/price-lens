'use strict';

/**
 * В Electron 45 бинарник не скачивается автоматическим postinstall пакета,
 * поэтому запускаем штатный install.js при установке зависимостей.
 * В упакованном приложении скрипт не нужен.
 */
const fs = require('node:fs');
const path = require('node:path');

const electronDir = path.join(__dirname, '..', 'node_modules', 'electron');
const pathFile = path.join(electronDir, 'path.txt');
const installer = path.join(electronDir, 'install.js');

if (fs.existsSync(installer)) {
  let needInstall = true;
  try {
    const relative = fs.readFileSync(pathFile, 'utf8').trim();
    if (relative && fs.existsSync(path.join(electronDir, 'dist', relative))) needInstall = false;
  } catch {
    needInstall = true;
  }
  if (needInstall) {
    console.log('[Price Lens] Загружаем среду выполнения Electron…');
    require(installer);
  }
}
