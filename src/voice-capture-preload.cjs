'use strict';
// Preload for the hidden Moonshine microphone page (0.69): audio and status out, nothing in.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('maxwellVoice', {
  audio: (samples, level) => ipcRenderer.send('maxwell:voice-capture', { type: 'audio', samples, level }),
  status: value => ipcRenderer.send('maxwell:voice-capture', value)
});
