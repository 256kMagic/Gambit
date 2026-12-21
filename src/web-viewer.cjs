'use strict';
// The Maxwell viewer: a separate window for web links, PDFs (Chromium's own
// viewer) and local HTML or SVG pages with scripts off. The page has no preload
// and no Node access, uses its own in-memory session that is cleared when
// Maxwell closes, denies every permission request, and only moves between web
// pages. A local file opens only when the user chose it in Maxwell's file viewer.
// A preview window (mode 'preview') shows a local dev server: it runs scripts,
// uses its own session, and its page only moves between loopback addresses.
//
// From 0.64.0 web and preview windows are a small browser: Maxwell's own bar
// (address, back, forward, reload, developer tools) sits above the page in a
// separate view, and a preview can show a console panel of the page's errors
// and logs that the user can add to the chat's message. Only the bar and panel
// views, which load Maxwell's local web-bar.html, may use the bar's IPC.
const { BaseWindow, WebContentsView, Menu, clipboard, ipcMain, session, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { loopbackUrl } = require('./preview.cjs');

const PARTITION = 'gambit-viewer';
const PREVIEW_PARTITION = 'gambit-preview';
const BAR_PARTITION = 'maxwell-webbar';
const BAR = 44, CONSOLE = 230, MAX_ENTRIES = 500, SEARCH = 'https://duckduckgo.com/?q=';
const prepared = new Set();
const controllers = new Map();

function webUrl(value) {
  let url;
  try { url = new URL(String(value)); } catch { return ''; }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return '';
  return url.href;
}

// What the address field means: a web address, a host name (https unless it is
// this PC), or search words. A preview only takes addresses.
function resolveAddress(value, preview = false) {
  const text = String(value ?? '').trim().slice(0, 4096);
  if (!text) return '';
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text) || /^(?:about|javascript|data|file|blob|chrome|devtools|view-source|vbscript):/i.test(text)) return webUrl(text);
  if (!/\s/.test(text) && /^(?:localhost|\[[0-9a-f:]+\]|[\w-]+(?:\.[\w-]+)+)(?::\d{1,5})?(?:[/?#]\S*)?$/i.test(text)) {
    return loopbackUrl('http://' + text) || webUrl('https://' + text);
  }
  return preview ? '' : SEARCH + encodeURIComponent(text);
}

function security(url) {
  if (url.startsWith('https:')) return 'secure';
  if (loopbackUrl(url)) return 'local';
  return url.startsWith('http:') ? 'insecure' : '';
}

// A console entry from Chromium, in the shape the panel shows.
function consoleEntry(level, message, line, source) {
  const kind = { warning: 'warning', warn: 'warning', error: 'error', info: 'info', log: 'info', verbose: 'debug', debug: 'debug' }[level] || 'info';
  let where = '';
  try {
    const url = new URL(String(source || ''));
    if (['http:', 'https:'].includes(url.protocol)) where = (url.pathname.split('/').filter(Boolean).pop() || url.host) + (line ? ':' + line : '');
  } catch { /* no source */ }
  return { level: kind, text: String(message ?? '').slice(0, 4000), source: where };
}

// The console as text for the chat's message, the most recent entries last.
function consoleText(entries, url, problems = false) {
  const picked = entries.filter(e => e.level !== 'mark' && (!problems || e.level === 'error' || e.level === 'warning')).slice(-100);
  if (!picked.length) return '';
  const lines = picked.map(e => '[' + e.level + '] ' + e.text.replace(/```/g, 'ˋˋˋ') + (e.source ? ' (' + e.source + ')' : ''));
  let body = lines.join('\n');
  if (body.length > 12000) body = '…' + body.slice(-12000);
  return (problems ? 'Errors and warnings' : 'Console') + ' from ' + (url || 'the preview') + ' (Maxwell preview):\n```text\n' + body + '\n```';
}

function prepare(partition) {
  if (prepared.has(partition)) return;
  prepared.add(partition);
  const ses = session.fromPartition(partition);
  ses.setPermissionRequestHandler((_web, _permission, done) => done(false));
  ses.setPermissionCheckHandler(() => false);
  ses.setDevicePermissionHandler?.(() => false);
  ses.setDisplayMediaRequestHandler?.((_request, done) => done({}));
  // Downloads ask where to save, every time, like a browser.
  if (partition !== BAR_PARTITION) ses.on('will-download', (_event, item) => item.setSaveDialogOptions({ title: 'Save download from the Maxwell viewer' }));
  else ses.on('will-download', event => event.preventDefault());
}

let wired = false;
function wire() {
  if (wired) return;
  wired = true;
  ipcMain.handle('maxwell:webbar', (event, op, data) => {
    const ctl = controllers.get(event.sender.id);
    if (!ctl || event.senderFrame !== event.sender.mainFrame) throw Error('Invalid origin.');
    return ctl.handle(String(op), data && typeof data === 'object' ? data : {});
  });
}

function title(web, mode, name) {
  if (mode === 'preview') {
    let host = '';
    try { host = new URL(web.getURL()).host; } catch {}
    return (web.getTitle() && web.getTitle() !== web.getURL() ? web.getTitle() + ' · ' : '') + (host || 'Local page') + ' · Maxwell preview';
  }
  if (mode !== 'web') return name + ' · Maxwell viewer';
  let host = '';
  try { host = new URL(web.getURL()).host; } catch {}
  const page = web.getTitle();
  if (!host) return 'Maxwell browser';
  return (page && page !== web.getURL() ? page + ' · ' : '') + host + ' · Maxwell viewer';
}

// mode: 'web' for a link (blank: an empty browser window), 'pdf' for a chosen PDF,
// 'page' for a chosen HTML or SVG file, 'preview' for a local dev server (chat
// names the chat, shot() attaches a screenshot and toChat(text) adds text to its message).
function openViewer({ url, file, mode = 'web', name = '', parent, chat, shot, toChat, blank = false }) {
  const preview = mode === 'preview';
  const chrome = mode === 'web' || preview;
  prepare(preview ? PREVIEW_PARTITION : PARTITION);
  let start = '';
  if (mode === 'web') start = blank ? 'about:blank' : webUrl(url);
  else if (preview) start = loopbackUrl(url);
  else if (file && path.isAbsolute(file) && ['pdf', 'page'].includes(mode)) start = pathToFileURL(file).href;
  if (!start) throw Error('Maxwell can open web links and the files you choose.');
  const win = new BaseWindow({
    width: 1100, height: 820, minWidth: 480, minHeight: 360, show: false, autoHideMenuBar: false,
    backgroundColor: '#ffffff', title: 'Maxwell viewer', icon: parent?.getIcon?.()
  });
  const page = new WebContentsView({
    webPreferences: {
      partition: preview ? PREVIEW_PARTITION : PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false, nodeIntegrationInSubFrames: false,
      webviewTag: false, spellcheck: false, safeDialogs: true, navigateOnDragDrop: false,
      // Chromium's PDF viewer needs plugins; local pages never run scripts.
      plugins: mode === 'pdf', javascript: mode !== 'page'
    }
  });
  const web = page.webContents;
  // Callers and tests reach the page as win.webContents, as with a BrowserWindow.
  Object.defineProperty(win, 'webContents', { value: web });
  win.contentView.addChildView(page);

  const bars = [];
  function view(hash) {
    prepare(BAR_PARTITION);
    const v = new WebContentsView({ webPreferences: { partition: BAR_PARTITION, preload: path.join(__dirname, 'web-bar-preload.cjs'),
      sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, spellcheck: false, devTools: false } });
    v.webContents.on('will-navigate', event => event.preventDefault());
    v.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    controllers.set(v.webContents.id, controller);
    bars.push(v);
    win.contentView.addChildView(v);
    v.webContents.loadFile(path.join(__dirname, 'web-bar.html'), hash ? { hash } : undefined).catch(() => {});
    return v;
  }
  let bar = null, panel = null, consoleOpen = false;
  const entries = [];

  function layout() {
    if (win.isDestroyed()) return;
    const { width, height } = win.getContentBounds();
    const top = bar ? BAR : 0;
    const low = consoleOpen ? Math.min(CONSOLE, Math.max(120, Math.floor((height - top) / 2))) : 0;
    bar?.setBounds({ x: 0, y: 0, width, height: top });
    page.setBounds({ x: 0, y: top, width, height: Math.max(0, height - top - low) });
    panel?.setBounds({ x: 0, y: height - low, width, height: low });
  }

  const current = () => web.getURL();
  const state = () => {
    const address = current() === 'about:blank' ? '' : current();
    return { url: address, title: web.getTitle(), canBack: web.navigationHistory.canGoBack(), canForward: web.navigationHistory.canGoForward(),
      loading: web.isLoading(), security: security(address), preview, consoleOpen, blank: !address,
      errors: entries.filter(e => e.level === 'error').length };
  };
  const emit = (target, event) => { if (target && !target.webContents.isDestroyed()) target.webContents.send('maxwell:webbar-event', event); };
  let pending = false;
  const changed = () => {
    if (pending) return;
    pending = true;
    setImmediate(() => { pending = false; if (!win.isDestroyed()) emit(bar, { kind: 'state', state: state() }); });
  };
  let listing = null;
  const listed = () => {
    changed();
    if (!panel || listing) return;
    listing = setTimeout(() => { listing = null; emit(panel, { kind: 'entries', entries: entries.slice() }); }, 120);
  };
  const log = entry => {
    entries.push(entry);
    if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES);
    listed();
  };

  function toggleConsole(open) {
    if (!preview) return;
    consoleOpen = open;
    if (open && !panel) panel = view('console');
    panel?.setVisible(open);
    layout();
    changed();
  }

  const elsewhere = target => { const link = webUrl(target); if (link) openViewer({ url: link, parent }); };
  // Attach screenshot reports back in the title for a moment.
  const capture = async () => {
    if (!shot) return;
    const result = await shot();
    if (win.isDestroyed()) return;
    win.setTitle(result instanceof Error ? result.message + ' · Maxwell preview' : 'Screenshot attached to ' + (chat?.() || 'the chat') + ' · Maxwell preview');
    setTimeout(refresh, 2500);
  };
  const external = () => {
    const link = webUrl(current());
    if (link) shell.openExternal(link);
    else if (file) shell.openPath(file);
  };
  const devtools = () => { if (web.isDevToolsOpened()) web.closeDevTools(); else web.openDevTools({ mode: 'detach', activate: true }); };

  const controller = {
    handle(op, data) {
      switch (op) {
        case 'state': return { state: state() };
        case 'go': {
          const target = resolveAddress(data.text, preview);
          if (!target) return { error: preview ? 'Preview opens local addresses' : 'Type a web address or search words' };
          // A preview stays on this PC. Other addresses open in a web viewer.
          if (preview && !loopbackUrl(target)) { elsewhere(target); return {}; }
          web.loadURL(target).catch(() => {});
          web.focus();
          return {};
        }
        case 'back': if (web.navigationHistory.canGoBack()) web.navigationHistory.goBack(); return {};
        case 'forward': if (web.navigationHistory.canGoForward()) web.navigationHistory.goForward(); return {};
        case 'reload': web.reload(); return {};
        case 'stop': web.stop(); return {};
        case 'focusPage': web.focus(); return {};
        case 'external': external(); return {};
        case 'devtools': devtools(); return {};
        case 'shot': capture(); return {};
        case 'consoleToggle': toggleConsole(!!data.open); return {};
        case 'consoleList': return { entries: entries.slice() };
        case 'consoleClear': entries.length = 0; listed(); return {};
        case 'consoleSend': {
          if (!preview || !toChat) return { error: 'No chat for this preview' };
          const text = consoleText(entries, loopbackUrl(current()) || current(), !!data.problems);
          if (!text) return { error: 'Nothing to add' };
          try { toChat(text); } catch (error) { return { error: String(error.message || error).slice(0, 80) }; }
          return { ok: true };
        }
        default: throw Error('Unknown browser action.');
      }
    }
  };
  if (chrome) { wire(); bar = view(''); }

  const allowed = target => {
    if (preview) return !!loopbackUrl(target);
    if (target === start && mode !== 'web') return true;
    // A PDF viewer reloads itself with a fragment such as #page=2.
    if (mode === 'pdf' && target.split('#')[0] === start) return true;
    return mode === 'web' && !!webUrl(target);
  };
  const guard = (event, target) => {
    if (event.isMainFrame === false) return;
    if (allowed(target)) return;
    event.preventDefault();
    elsewhere(target);
  };
  web.on('will-navigate', guard);
  web.on('will-redirect', guard);
  web.on('will-frame-navigate', event => {
    if (event.isMainFrame) return;
    const frame = event.url;
    if (!((mode === 'web' || preview) && webUrl(frame)) && !(mode === 'pdf' && frame.startsWith('chrome-extension://')) && frame !== 'about:blank') event.preventDefault();
  });
  web.on('will-attach-webview', event => event.preventDefault());
  web.setWindowOpenHandler(({ url: target }) => {
    if (preview && loopbackUrl(target)) web.loadURL(loopbackUrl(target));
    else if (mode === 'web' && webUrl(target)) web.loadURL(webUrl(target));
    else elsewhere(target);
    return { action: 'deny' };
  });
  const refresh = () => { if (!win.isDestroyed()) win.setTitle(title(web, mode, name)); changed(); };
  web.on('page-title-updated', event => { event.preventDefault(); refresh(); });
  web.on('did-navigate', (_e, target) => { refresh(); if (preview && loopbackUrl(target)) log({ level: 'mark', text: 'Loaded ' + target, source: '' }); });
  web.on('did-navigate-in-page', refresh);
  web.on('did-start-loading', changed);
  web.on('did-stop-loading', changed);
  web.on('did-fail-load', (_e, code, description, failed, main) => {
    if (!main || code === -3 || win.isDestroyed()) return;
    if (preview) {
      win.setTitle((webUrl(failed) ? new URL(failed).host : 'The local server') + ' is not responding. Start it, then press F5 · Maxwell preview');
      log({ level: 'error', text: 'Could not load ' + failed + ' (' + description + ')', source: '' });
    } else win.setTitle('Could not load ' + (webUrl(failed) ? new URL(failed).host : name) + ' · Maxwell viewer');
    changed();
  });
  if (preview) {
    // Electron 35+ passes one event with the details.
    web.on('console-message', details => {
      if (typeof details?.message !== 'string') return;
      // Electron's own notice when Maxwell runs from source is not the page's.
      if (/^(?:%c)?Electron Security Warning/.test(details.message)) return;
      log(consoleEntry(details.level, details.message, details.lineNumber, details.sourceId));
    });
    web.on('render-process-gone', (_e, details) => log({ level: 'error', text: 'The page stopped (' + (details?.reason || 'crashed') + '). Press F5 to reload it.', source: '' }));
  }

  const focusBar = () => { if (bar) { bar.webContents.focus(); emit(bar, { kind: 'focus' }); } };
  const attach = { label: 'Attach screenshot to chat', accelerator: 'Ctrl+Shift+S', click: () => { capture(); } };
  win.setMenu(Menu.buildFromTemplate([
    { label: 'Page', submenu: [
      ...(chrome ? [{ label: 'Go to address', accelerator: 'Ctrl+L', click: focusBar }] : []),
      { label: 'Back', accelerator: 'Alt+Left', click: () => web.navigationHistory.canGoBack() && web.navigationHistory.goBack() },
      { label: 'Forward', accelerator: 'Alt+Right', click: () => web.navigationHistory.canGoForward() && web.navigationHistory.goForward() },
      { label: 'Reload', accelerator: 'F5', click: () => web.reload() },
      { type: 'separator' },
      ...(preview ? [attach, { type: 'separator' }] : []),
      { label: mode === 'web' || preview ? 'Open in your browser' : 'Open with its default app', accelerator: 'Ctrl+Shift+O', click: external },
      ...(mode === 'web' || preview ? [{ label: 'Copy address', accelerator: 'Ctrl+Shift+C', click: () => clipboard.writeText(webUrl(current())) }] : []),
      { label: 'Print…', accelerator: 'Ctrl+P', click: () => web.print() },
      { type: 'separator' },
      { label: 'Close', accelerator: 'Ctrl+W', click: () => win.close() }
    ] },
    { label: 'View', submenu: [
      { label: 'Zoom in', accelerator: 'Ctrl+=', click: () => web.setZoomLevel(web.getZoomLevel() + 0.5) },
      { label: 'Zoom out', accelerator: 'Ctrl+-', click: () => web.setZoomLevel(web.getZoomLevel() - 0.5) },
      { label: 'Actual size', accelerator: 'Ctrl+0', click: () => web.setZoomLevel(0) },
      { type: 'separator' },
      ...(preview ? [{ label: 'Console', accelerator: 'Ctrl+Shift+J', click: () => toggleConsole(!consoleOpen) }] : []),
      { label: 'Developer tools', accelerator: 'F12', click: devtools }
    ] },
    ...(preview ? [{ label: 'Attach screenshot', click: () => { capture(); } }] : [])
  ]));
  for (const name of ['resize', 'maximize', 'unmaximize', 'restore', 'enter-full-screen', 'leave-full-screen']) win.on(name, layout);
  // Desktop tests reach the bar and console views here.
  Object.defineProperty(win, 'maxwellViews', { value: { bar: () => bar?.webContents, panel: () => panel?.webContents } });
  win.once('closed', () => {
    for (const v of bars) { controllers.delete(v.webContents.id); if (!v.webContents.isDestroyed()) v.webContents.close(); }
    if (!web.isDestroyed()) web.close();
    clearTimeout(listing);
  });
  layout();
  refresh();
  win.show();
  if (blank) setTimeout(focusBar, 150);
  web.loadURL(start).catch(() => {});
  return win;
}

module.exports = { openViewer, webUrl, resolveAddress, consoleEntry, consoleText, security, PARTITION, PREVIEW_PARTITION };
