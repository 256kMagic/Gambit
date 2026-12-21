'use strict';
// Offline Moonshine dictation (0.69), the alternative to Windows dictation.
// The microphone is opened by a hidden sandboxed page in its own in-memory
// session (maxwell-voice scheme, nothing else can load, only audio permission),
// which passes 16 kHz samples here. The voice engine process turns phrases
// into text. Audio is never saved. Same events and limits as voice.cjs.
const fs = require('node:fs');
const path = require('node:path');
const model = require('./voice-model.cjs');
const { tidy } = require('./voice.cjs');

const SCHEME = 'maxwell-voice', PARTITION = 'maxwell-voice';
const SILENCE_MS = 90_000, LIMIT_MS = 10 * 60_000, READY_MS = 30_000, END_MS = 8_000;
const VAD = path.join(__dirname, '..', 'vendor', 'sherpa-onnx', 'silero_vad.onnx');
const ENGINE = path.join(__dirname, 'voice-engine.cjs');
const FILES = {
  '/voice-capture.html': [path.join(__dirname, 'voice-capture.html'), 'text/html'],
  '/voice-capture.js': [path.join(__dirname, 'voice-capture.js'), 'text/javascript'],
  '/voice-worklet.js': [path.join(__dirname, 'voice-worklet.js'), 'text/javascript']
};
const CSP = "default-src 'none'; script-src " + SCHEME + ":; worker-src " + SCHEME + ":";
const ORIGIN = SCHEME + '://app';

const MESSAGES = {
  NO_MIC: 'No microphone is available, or Windows blocked it. Check Windows Settings → Privacy & security → Microphone, and allow desktop apps.',
  MODEL: 'The Moonshine voice model could not be loaded. Remove it in Settings and turn voice on again to download it once more.',
  FAILED: 'Moonshine voice input stopped unexpectedly. Windows dictation is still available in Settings.'
};

function serve(url, read = file => fs.readFileSync(file)) {
  let parsed;
  try { parsed = new URL(url); } catch { return { status: 404 }; }
  const entry = parsed.protocol === SCHEME + ':' && parsed.host === 'app' && !parsed.search && !parsed.username && Object.hasOwn(FILES, parsed.pathname) ? FILES[parsed.pathname] : null;
  if (!entry) return { status: 404 };
  return { status: 200, body: read(entry[0]), headers: { 'Content-Type': entry[1], 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': CSP } };
}
const allowedRequest = url => String(url).startsWith(ORIGIN + '/');
// Only audio, only for the voice page.
function allowMedia(permission, details = {}) {
  if (permission !== 'media') return false;
  const from = String(details.requestingUrl || details.securityOrigin || details.requestingOrigin || '');
  if (from !== ORIGIN && !from.startsWith(ORIGIN + '/')) return false;
  const types = details.mediaTypes || (details.mediaType ? [details.mediaType] : []);
  return types.length > 0 && types.every(type => type === 'audio');
}

let prepared = false;
function prepare(electron) {
  if (prepared) return;
  prepared = true;
  const ses = electron.session.fromPartition(PARTITION);
  ses.protocol.handle(SCHEME, request => {
    const reply = serve(request.url);
    return new Response(reply.body || null, { status: reply.status, headers: reply.headers });
  });
  ses.webRequest.onBeforeRequest((details, done) => done({ cancel: !allowedRequest(details.url) }));
  ses.setPermissionRequestHandler((_web, permission, done, details) => done(allowMedia(permission, details)));
  ses.setPermissionCheckHandler((_web, permission, requestingOrigin, details) => allowMedia(permission, { requestingOrigin, ...details }));
  ses.setDevicePermissionHandler(() => false);
  ses.on('will-download', event => event.preventDefault());
}

// The VAD model lives in the app archive; the engine reads files from disk, so a copy sits beside the model.
function vadCopy(dir, read = () => fs.readFileSync(VAD)) {
  const target = path.join(dir, 'silero_vad.onnx');
  const bytes = read();
  try { if (fs.readFileSync(target).equals(bytes)) return target; } catch {}
  fs.writeFileSync(target + '.part', bytes);
  fs.renameSync(target + '.part', target);
  return target;
}

// Starts the engine: an Electron utility process in the app, a Node child in tests.
function forkEngine(electron) {
  const child = electron.utilityProcess.fork(ENGINE, [], { serviceName: 'Maxwell voice', stdio: 'ignore' });
  return { post: m => child.postMessage(m), onMessage: fn => child.on('message', fn), onExit: fn => child.on('exit', fn), kill: () => child.kill() };
}

function openCapture(electron, onStatus) {
  prepare(electron);
  const { BrowserWindow, ipcMain } = electron;
  const win = new BrowserWindow({ show: false, width: 320, height: 200, webPreferences: {
    partition: PARTITION, preload: path.join(__dirname, 'voice-capture-preload.cjs'), sandbox: true, contextIsolation: true,
    nodeIntegration: false, webviewTag: false, spellcheck: false, devTools: false, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' } });
  const web = win.webContents;
  const listener = (event, value) => {
    if (event.sender !== web || event.senderFrame !== web.mainFrame) return;
    onStatus(value);
  };
  ipcMain.on('maxwell:voice-capture', listener);
  web.on('will-navigate', event => event.preventDefault());
  web.setWindowOpenHandler(() => ({ action: 'deny' }));
  web.on('render-process-gone', () => onStatus({ type: 'error', code: 'FAILED' }));
  win.on('closed', () => ipcMain.removeListener('maxwell:voice-capture', listener));
  win.loadURL(ORIGIN + '/voice-capture.html').catch(() => onStatus({ type: 'error', code: 'FAILED' }));
  return () => { ipcMain.removeListener('maxwell:voice-capture', listener); if (!win.isDestroyed()) win.destroy(); };
}

// emit(event) as in voice.cjs: state, text, partial, level, error.
function createMoonshine({ emit, profileDir, electron = null, fetch = null, fork = null, capture = null, now = () => Date.now() }) {
  const el = () => electron || (electron = require('electron'));
  let session = null;
  const send = event => { try { emit(event); } catch {} };

  function start() {
    if (session) return { listening: true };
    const s = session = { ended: false, abort: new AbortController(), engine: null, closeCapture: null, timer: null, started: 0, heard: 0, stopping: false };
    const mine = () => session === s && !s.ended;
    // Reachable from the outer stop and close.
    s.stop = stop; s.finish = finish;
    send({ type: 'state', listening: true, starting: true });
    (async () => {
      const state = model.status(profileDir);
      if (!state.ready) {
        let last = -1;
        send({ type: 'partial', text: 'Downloading the Moonshine voice model (' + model.MB + ' MB, once)…' });
        await model.download(profileDir, { fetch: fetch || ((...args) => el().net.fetch(...args)), signal: s.abort.signal, onProgress(done, total) {
          const pct = Math.floor(done * 100 / total);
          if (pct !== last && mine()) { last = pct; send({ type: 'partial', text: 'Downloading the Moonshine voice model… ' + pct + '%' }); }
        } });
      }
      if (!mine()) return;
      const dir = model.folder(profileDir);
      const files = { encoder: path.join(dir, 'encoder_model.ort'), decoder: path.join(dir, 'decoder_model_merged.ort'), tokens: path.join(dir, 'tokens.txt'), vad: vadCopy(dir) };
      send({ type: 'partial', text: 'Loading Moonshine…' });
      const engine = s.engine = (fork || forkEngine)(el());
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Object.assign(Error('timeout'), { code: 'MODEL' })), READY_MS);
        timer.unref?.();
        engine.onMessage(message => {
          if (session !== s) return;
          if (message?.type === 'ready') { clearTimeout(timer); resolve(); }
          else if (message?.type === 'error') { clearTimeout(timer); reject(Object.assign(Error(message.detail || 'engine'), { code: message.code === 'MODEL' ? 'MODEL' : 'FAILED' })); }
          else if (message?.type === 'speech') { s.heard = now(); send({ type: 'partial', text: message.on ? 'Hearing you…' : 'Writing it down…' }); }
          else if (message?.type === 'text') { s.heard = now(); const text = tidy(message.text); if (text) send({ type: 'text', text }); }
          else if (message?.type === 'end') finish();
        });
        engine.onExit(code => { clearTimeout(timer); if (session === s) { if (s.stopping) finish(); else finish(code ? 'FAILED' : ''); } reject(Object.assign(Error('exit'), { code: 'MODEL' })); });
        engine.post({ type: 'start', files });
      });
      if (!mine()) return;
      await new Promise((resolve, reject) => {
        s.closeCapture = (capture || openCapture)(el(), value => {
          if (session !== s || s.stopping) return;
          if (value?.type === 'audio') {
            const samples = value.samples;
            if (!(samples instanceof Float32Array) || !samples.length || samples.length > 16000) return;
            s.engine?.post({ type: 'audio', samples });
            send({ type: 'level', level: Math.max(0, Math.min(100, Number(value.level) || 0)) });
          } else if (value?.type === 'ready') resolve();
          else if (value?.type === 'error') { const e = Object.assign(Error(value.detail || 'capture'), { code: value.code === 'NO_MIC' ? 'NO_MIC' : 'FAILED' }); reject(e); finish(e.code); }
        });
      });
      if (!mine()) return;
      s.started = s.heard = now();
      s.timer = setInterval(() => { const t = now(); if (t - s.heard > SILENCE_MS || t - s.started > LIMIT_MS) stop(); }, 5000);
      s.timer.unref?.();
      send({ type: 'state', listening: true, culture: 'en' });
    })().catch(error => {
      if (session !== s) return;
      if (error?.name === 'AbortError' || s.abort.signal.aborted) return finish();
      finish(error?.code || 'DOWNLOAD', error?.code ? '' : String(error?.message || '') || MESSAGES.FAILED);
    });
    return { listening: true };

    function finish(code = '', message = '') {
      if (s.ended) return;
      s.ended = true;
      clearInterval(s.timer);
      try { s.closeCapture?.(); } catch {}
      try { s.engine?.kill(); } catch {}
      s.abort.abort();
      if (session === s) session = null;
      if (code) send({ type: 'error', message: message || MESSAGES[code] || MESSAGES.FAILED });
      send({ type: 'state', listening: false });
    }
    function stop() {
      if (s.ended || s.stopping) return;
      s.stopping = true;
      // The microphone goes off at once; the phrase already heard is still written.
      try { s.closeCapture?.(); } catch {}
      s.closeCapture = null;
      if (!s.engine) return finish();
      try { s.engine.post({ type: 'stop' }); } catch { return finish(); }
      setTimeout(finish, END_MS).unref?.();
    }
  }
  function stop() { session?.stop?.(); return { listening: false }; }
  function close() { session?.finish?.(); }
  return { start, stop, close, active: () => !!session };
}

module.exports = { createMoonshine, serve, allowedRequest, allowMedia, vadCopy, SCHEME, PARTITION, MESSAGES, FILES, CSP };
