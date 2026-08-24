'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('overlayApi', {
  onApply: (callback) => {
    ipcRenderer.on('overlay:apply', (_event, layers) => callback(layers));
  },
});
