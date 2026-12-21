'use strict';
// Offline OCR (0.67). Text from scanned PDF pages and pictures, read on this PC
// with the vendored tesseract.js (English, plus one downloaded language since 0.73). Each job runs in a hidden,
// sandboxed window with its own in-memory session: it can load only the files
// listed in FILES through the maxwell-ocr scheme, every other request is
// cancelled, and it has no Node access. The file's bytes go in over IPC and only
// text comes back. A job has page, size and time limits and stops when the
// file viewer closes.
const path = require('node:path');
const fs = require('node:fs');

const SCHEME = 'maxwell-ocr';
const PARTITION = 'maxwell-ocr';
const MAX_BYTES = 64 * 1024 * 1024, MAX_PAGES = 40, MAX_CHARS = 200_000, TIME_MS = 5 * 60_000;
const vendor = path.join(__dirname, '..', 'vendor');
// The only paths the OCR window can load.
const FILES = {
  '/ocr.html': [path.join(__dirname, 'ocr.html'), 'text/html'],
  '/ocr.js': [path.join(__dirname, 'ocr.js'), 'text/javascript'],
  '/tesseract/tesseract.min.js': [path.join(vendor, 'tesseract', 'tesseract.min.js'), 'text/javascript'],
  '/tesseract/worker.min.js': [path.join(vendor, 'tesseract', 'worker.min.js'), 'text/javascript'],
  '/tesseract/tesseract-core-simd-lstm.wasm.js': [path.join(vendor, 'tesseract', 'tesseract-core-simd-lstm.wasm.js'), 'text/javascript'],
  '/tesseract/eng.traineddata.gz': [path.join(vendor, 'tesseract', 'eng.traineddata.gz'), 'application/gzip'],
  '/pdfjs/pdf.min.mjs': [path.join(vendor, 'pdfjs', 'pdf.min.mjs'), 'text/javascript'],
  '/pdfjs/pdf.worker.min.mjs': [path.join(vendor, 'pdfjs', 'pdf.worker.min.mjs'), 'text/javascript']
};
const CSP = "default-src 'none'; script-src " + SCHEME + ": 'wasm-unsafe-eval'; worker-src " + SCHEME + ": blob:; connect-src " + SCHEME + ": blob: data:; img-src blob: data:; style-src 'unsafe-inline'";

// A response for one maxwell-ocr request, or 404.
// During a job, the one extra language model it uses (0.73), from the profile folder.
let extra = {};
function serve(url, read = file => fs.readFileSync(file), files = { ...FILES, ...extra }) {
  let parsed;
  try { parsed = new URL(url); } catch { return { status: 404 }; }
  const entry = parsed.protocol === SCHEME + ':' && parsed.host === 'app' && !parsed.search && !parsed.username && Object.hasOwn(files, parsed.pathname) ? files[parsed.pathname] : null;
  if (!entry) return { status: 404 };
  return { status: 200, body: read(entry[0]), headers: { 'Content-Type': entry[1], 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': CSP } };
}

// What the OCR window may request: its own scheme, and blob: or data: URLs it made itself.
const allowedRequest = url => /^(?:maxwell-ocr:\/\/app\/|blob:maxwell-ocr:\/\/app\/|data:)/.test(String(url));

// The text for the chat: pages in order, empty pages skipped, capped.
function joinPages(pages) {
  let text = '', truncated = false;
  for (const page of pages) {
    const body = String(page.text || '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    if (!body) continue;
    const part = (pages.length > 1 ? '--- Page ' + page.n + ' ---\n' : '') + body + '\n\n';
    if (text.length + part.length > MAX_CHARS) { text += part.slice(0, MAX_CHARS - text.length); truncated = true; break; }
    text += part;
  }
  return { text: text.trim(), truncated };
}

let busy = false, prepared = false;
function prepare(electron) {
  if (prepared) return;
  prepared = true;
  const ses = electron.session.fromPartition(PARTITION);
  ses.protocol.handle(SCHEME, request => {
    const reply = serve(request.url);
    return new Response(reply.body || null, { status: reply.status, headers: reply.headers });
  });
  ses.webRequest.onBeforeRequest((details, done) => done({ cancel: !allowedRequest(details.url) }));
  ses.setPermissionRequestHandler((_web, _permission, done) => done(false));
  ses.setPermissionCheckHandler(() => false);
  ses.on('will-download', event => event.preventDefault());
}

// source: { bytes, type: 'pdf' | 'image', mime }. Resolves { text, pages, read, truncated, empty }.
// language: { code, file } for a checked model from ocr-languages.cjs, read with English.
async function recognize(source, { signal, onProgress = () => {}, electron = require('electron'), language = null } = {}) {
  if (!source || !['pdf', 'image'].includes(source.type) || !Buffer.isBuffer(source.bytes)) throw Error('Choose a PDF or a picture.');
  if (source.bytes.length > MAX_BYTES) throw Error('OCR reads files up to 64 MB.');
  if (busy) throw Error('OCR is already reading a file. Try again when it finishes.');
  if (language && !(/^[a-z_]{3,7}$/.test(language.code) && language.code !== 'eng' && typeof language.file === 'string')) throw Error('Choose an OCR language from Settings.');
  signal?.throwIfAborted();
  busy = true;
  extra = language ? { ['/tesseract/' + language.code + '.traineddata.gz']: [language.file, 'application/gzip'] } : {};
  prepare(electron);
  const { BrowserWindow, ipcMain } = electron;
  const win = new BrowserWindow({ show: false, width: 800, height: 600, webPreferences: {
    partition: PARTITION, preload: path.join(__dirname, 'ocr-preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false,
    webviewTag: false, spellcheck: false, devTools: false, backgroundThrottling: false } });
  const web = win.webContents;
  web.setWindowOpenHandler(() => ({ action: 'deny' }));
  web.on('will-navigate', event => event.preventDefault());
  let finish;
  const done = new Promise((resolve, reject) => { finish = { resolve, reject }; });
  const fromWindow = event => event.sender === web && event.senderFrame === web.mainFrame;
  const onReady = event => { if (fromWindow(event)) web.send('maxwell:ocr-job', { type: source.type, bytes: new Uint8Array(source.bytes), maxPages: MAX_PAGES, languages: language ? 'eng+' + language.code : 'eng' }); };
  const onProgress2 = (event, value) => { if (fromWindow(event) && value && typeof value === 'object') onProgress({ page: Number(value.page) || 0, pages: Number(value.pages) || 0 }); };
  const onDone = (event, value) => { if (fromWindow(event)) finish.resolve(value); };
  ipcMain.on('maxwell:ocr-ready', onReady);
  ipcMain.on('maxwell:ocr-progress', onProgress2);
  ipcMain.on('maxwell:ocr-done', onDone);
  const timer = setTimeout(() => finish.reject(Error('OCR took longer than 5 minutes and was stopped. Try fewer pages.')), TIME_MS);
  const abort = () => finish.reject(Error('OCR stopped.'));
  signal?.addEventListener('abort', abort, { once: true });
  web.on('render-process-gone', () => finish.reject(Error('OCR stopped unexpectedly. The file may be too large.')));
  try {
    web.loadURL(SCHEME + '://app/ocr.html').catch(error => finish.reject(error));
    const value = await done;
    if (!value || typeof value !== 'object') throw Error('OCR returned nothing.');
    if (value.error) throw Error(String(value.error).slice(0, 200));
    const pages = Array.isArray(value.pages) ? value.pages.slice(0, MAX_PAGES).map(p => ({ n: Number(p.n) || 0, text: String(p.text || '').slice(0, MAX_CHARS) })) : [];
    const joined = joinPages(pages);
    const total = Number(value.total) || pages.length;
    return { ...joined, pages: total, read: pages.length, truncated: joined.truncated || total > pages.length, empty: !joined.text };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
    ipcMain.removeListener('maxwell:ocr-ready', onReady);
    ipcMain.removeListener('maxwell:ocr-progress', onProgress2);
    ipcMain.removeListener('maxwell:ocr-done', onDone);
    if (!win.isDestroyed()) win.destroy();
    extra = {};
    busy = false;
  }
}

module.exports = { SCHEME, PARTITION, MAX_PAGES, MAX_BYTES, FILES, CSP, serve, allowedRequest, joinPages, recognize };
