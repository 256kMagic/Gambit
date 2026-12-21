'use strict';
// The OCR window's only bridge (0.67): receive one job, report progress, return text.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('ocrBridge', {
  ready: () => ipcRenderer.send('maxwell:ocr-ready'),
  onJob: fn => ipcRenderer.once('maxwell:ocr-job', (_event, job) => fn(job)),
  progress: (page, pages) => ipcRenderer.send('maxwell:ocr-progress', { page, pages }),
  done: value => ipcRenderer.send('maxwell:ocr-done', value)
});
