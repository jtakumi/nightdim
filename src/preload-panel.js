'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getState: () => ipcRenderer.invoke('state:get'),
  setState: (patch) => ipcRenderer.invoke('state:set', patch),
  applyPreset: (id) => ipcRenderer.invoke('preset:apply', id),
  setOpenAtLogin: (value) => ipcRenderer.invoke('login:set', value),
  reloadShortcuts: () => ipcRenderer.invoke('shortcuts:reload'),
  hidePanel: () => ipcRenderer.send('panel:hide'),
  minimizePanel: () => ipcRenderer.send('panel:minimize'),
  quit: () => ipcRenderer.send('app:quit'),
  revealSettings: () => ipcRenderer.send('settings:reveal'),
  onStateChanged: (callback) => {
    ipcRenderer.on('state:changed', (_event, state) => callback(state));
  },
});
