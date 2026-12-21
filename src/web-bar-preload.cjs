'use strict';
// The browser bar and console panel of a Maxwell viewer window (0.64.0). They
// are Maxwell's own local page; the web page itself never gets a preload.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('webBar', {
  call: (op, data) => ipcRenderer.invoke('maxwell:webbar', op, data),
  on: fn => { ipcRenderer.on('maxwell:webbar-event', (_, event) => fn(event)); }
});
