'use strict';

// Optional public-page diagnostic. From the workspace root use
// node relay/test/browser-live.cjs --live [--archive [--stage]]
// The Node launcher waits for Chromium to release its Windows profile locks.
// No normal startup, account queries, page inspection or actions on the sites.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { setTimeout: wait } = require('node:timers/promises');
const routes = ['images', 'video', 'music', 'flow', 'flowmusic', 'membership'];
const live = process.argv.includes('--live');
const staged = process.argv.includes('--stage');
const archive = process.argv.includes('--archive');

function launch() {
  const temp = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'gambit-live-'));
  try {
    const flags = ['--live'];
    if (archive) flags.push('--archive');
    if (staged) flags.push('--stage');
    const env = { ...process.env, TEMP: temp.path, TMP: temp.path, TMPDIR: temp.path };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = require('node:child_process').spawnSync(require('electron'), [__filename, ...flags], {
      windowsHide: true, timeout: 120000, stdio: ['ignore', 'inherit', 'ignore'], env
    });
    process.exitCode = child.status ?? 2;
  } finally { temp.remove(); }
}

function hostname(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.hostname;
  } catch {}
  return '';
}

async function probe({ BrowserWindow, WebContentsView }, attachSites, route, probePage) {
  const win = new BrowserWindow({
    show: false, width: 1280, height: 800,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, devTools: false }
  });
  const blocked = new Set();
  const result = { route, host: '', status: null, error: '', blocked: [] };
  let handle, session, guest, settleAt = Infinity;
  function recordBlock(url) {
    const host = hostname(url);
    if (host && blocked.size < 30) blocked.add(host);
  }
  function failed(reason) {
    result.error = reason;
    settleAt = Date.now() + 500;
  }
  function ObservedView(options) {
    // Use the real provider web preferences, routing and navigation guard.
    const view = new WebContentsView(options);
    const web = view.webContents;
    guest = web;
    session = web.session;
    session.webRequest.onErrorOccurred(details => {
      if (!['mainFrame', 'subFrame'].includes(details.resourceType)) return;
      if (/ERR_BLOCKED_BY_(CLIENT|ADMINISTRATOR|RESPONSE)$/.test(details.error)) recordBlock(details.url);
      if (details.resourceType === 'mainFrame' && /^net::ERR_[A-Z_0-9]+$/.test(details.error) &&
          details.error !== 'net::ERR_ABORTED') failed(details.error);
    });
    for (const event of ['will-frame-navigate', 'will-navigate', 'will-redirect']) {
      web.on(event, (e, url) => {
        // The actual site's guard is registered after this observer.
        queueMicrotask(() => { if (e.defaultPrevented) recordBlock(e.url || url); });
      });
    }
    web.on('did-start-navigation', e => {
      if (e.isMainFrame && !e.isSameDocument && !e.isInPlace) settleAt = Infinity;
    });
    web.on('did-navigate', (_e, url, status) => {
      const host = hostname(url);
      if (!host) return;
      result.host = host;
      result.status = Number.isInteger(status) && status >= 100 && status <= 599 ? status : null;
      result.error = '';
      settleAt = Date.now() + 1600;
    });
    web.on('did-fail-load', (_e, code, description, url, main) => {
      if (code === -20 || code === -22 || code === -27) recordBlock(url);
      if (!main || code === -3) return; // A redirect can cancel the first load.
      failed(/^(?:net::)?ERR_[A-Z_0-9]+$/.test(description) ? description :
        Number.isInteger(code) ? 'NET_ERROR_' + code : 'LOAD_FAILED');
    });
    web.on('render-process-gone', () => failed('RENDERER_EXIT'));
    return view;
  }
  try {
    await win.loadURL('about:blank');
    attachSites(win, {}, {
      ipcMain: {
        handle(name, callback) { if (name === 'relay:site') handle = callback; },
        removeHandler() {}
      },
      WebContentsView: ObservedView,
      shell: { openExternal: async () => { throw Error('External launch blocked'); } },
      dialog: { showSaveDialogSync() {}, async showMessageBox() { return { response: 0 }; } }
    });
    const sender = win.webContents;
    const response = await handle({ sender, senderFrame: sender.mainFrame }, 'open', 'google', route);
    if (response?.error || !session) result.error = 'ROUTE_UNAVAILABLE';
    else {
      const deadline = Date.now() + 15000;
      while (Date.now() < Math.min(deadline, settleAt)) await wait(100);
      if (settleAt === Infinity) result.error = 'TIMEOUT';
    }
    result.blocked = [...blocked].sort();
    const kind={images:'image',video:'video',music:'music'}[route];
    if(kind&&guest&&!result.error){
      result.gate=await probePage(guest,kind);
      // Show only short, alphabetic public route segments, never query data,
      // conversation IDs or account-specific paths from a real browser.
      const address=new URL(guest.getURL());
      if(address.hostname==='gemini.google.com'&&/^([/][a-z-]{1,18}){1,3}[/]?$/.test(address.pathname))
        result.landing=address.pathname;
      if(result.gate==='blank')result.error='UNEXPECTED_ACTIVE_SESSION';
    }
  } catch { result.error = 'DIAGNOSTIC_FAILED'; }
  finally {
    if (session) session.webRequest.onErrorOccurred(null);
    if (!win.isDestroyed()) win.destroy();
  }
  console.log(JSON.stringify(result));
  return !!result.host && !result.error && result.status >= 200 && result.status < 400;
}

function runElectron(electron) {
  const { app } = electron;
  const profile = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'gambit-public-'));
  app.setPath('userData', profile.path);
  app.setPath('sessionData', profile.path);
  app.commandLine.appendSwitch('mute-audio');
  app.commandLine.appendSwitch('disable-background-networking');
  app.commandLine.appendSwitch('disable-logging');
  app.on('window-all-closed', () => {});
  app.on('login', (event, _wc, _details, _auth, cancel) => { event.preventDefault(); cancel(); });
  app.on('select-client-certificate', (event, _wc, _url, _certs, cancel) => { event.preventDefault(); cancel(); });
  app.once('quit', () => {
    try { profile.remove(); } catch { /* The Node launcher cleans up after Chromium exits. */ }
  });
  app.whenReady().then(async () => {
    const root = path.join(__dirname, '..');
    const src = archive ? path.join(root, 'dist', staged ? 'Maxwell-next' : 'Maxwell', 'resources', 'app.asar', 'src')
      : path.join(root, 'src');
    const { attachSites } = require(path.join(src, 'sites.cjs'));
    let ok = true;
    const {probePage}=require(path.join(src,'gemini-page.cjs'));
    for (const route of routes) if (!await probe(electron, attachSites, route,probePage)) ok = false;
    app.exit(ok ? 0 : 1);
  }).catch(() => { console.error('Browser diagnostic failed to initialize.'); app.exit(2); });
}

if (!live || (staged && !archive)) {
  console.error('Use --live to check public landing pages. --stage requires --archive.');
  if (process.versions.electron) require('electron').app.exit(2);
  else process.exitCode = 2;
} else if (process.versions.electron) runElectron(require('electron'));
else {
  try { launch(); }
  catch { console.error('Browser diagnostic could not launch or dispose of its temporary profile.'); process.exitCode = 2; }
}
