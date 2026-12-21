'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  if (typeof callback !== 'function') return () => {};
  const listener = (_event, payload) => {
    try {
      callback(payload);
    } catch (error) {
      console.error(`[price-lens] listener error on ${channel}`, error);
    }
  };
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('priceLens', {
  // Оверлей
  onOverlayState: (callback) => subscribe('overlay:state', callback),

  // Панель управления
  getBootstrap: () => ipcRenderer.invoke('app:get-bootstrap'),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  refreshPrices: () => ipcRenderer.invoke('prices:refresh'),
  searchCatalog: (query, limit = 30) => ipcRenderer.invoke('catalog:search', { query, limit }),
  getFeatured: () => ipcRenderer.invoke('catalog:featured'),
  getHistory: () => ipcRenderer.invoke('history:get'),
  clearHistory: () => ipcRenderer.invoke('history:clear'),
  checkClipboard: () => ipcRenderer.invoke('check:clipboard'),
  openTrade: (arg) => ipcRenderer.invoke('app:open-trade', arg),
  openSource: () => ipcRenderer.invoke('app:open-source'),
  quit: () => ipcRenderer.invoke('app:quit'),
  onStatus: (callback) => subscribe('prices:status', callback),
  onSettings: (callback) => subscribe('settings:changed', callback),
  onHistory: (callback) => subscribe('history:changed', callback),
  onGameStatus: (callback) => subscribe('game:status', callback),
  onHotkeyStatus: (callback) => subscribe('app:hotkey', callback),

  // Советник билда
  getAdvisor: () => ipcRenderer.invoke('advisor:get'),
  updateAdvisor: (patch) => ipcRenderer.invoke('advisor:update', patch),
  resetAdvisorProgress: () => ipcRenderer.invoke('advisor:reset-progress'),
  refreshBuildMeta: () => ipcRenderer.invoke('advisor:refresh-meta'),
  openGuide: (url) => ipcRenderer.invoke('advisor:open-guide', url),
  onAdvisorPrices: (callback) => subscribe('advisor:prices', callback),
  onAdvisorMeta: (callback) => subscribe('advisor:meta', callback),

  // Оптимизатор персонажа (импорт Path of Building 2)
  getOptimizer: () => ipcRenderer.invoke('optimizer:get'),
  importOptimizerText: (text) => ipcRenderer.invoke('optimizer:import-text', text),
  importOptimizerFile: () => ipcRenderer.invoke('optimizer:import-file'),
  clearOptimizer: () => ipcRenderer.invoke('optimizer:clear'),
  setOptimizerProfile: (profileId) => ipcRenderer.invoke('optimizer:set-profile', profileId),
  onOptimizerUpdated: (callback) => subscribe('optimizer:updated', callback),
});
