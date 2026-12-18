'use strict';
// The Gambit viewer: a separate window for web links, PDFs (Chromium's own
// viewer) and local HTML or SVG pages with scripts off. It has no preload and
// no Node access, uses its own in-memory session that is cleared when Gambit
// closes, denies every permission request, and only moves between web pages.
// A local file opens only when the user chose it in Gambit's file viewer.
const { BrowserWindow, Menu, clipboard, session, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const PARTITION = 'gambit-viewer';
let prepared = false;

function webUrl(value) {
  let url;
  try { url = new URL(String(value)); } catch { return ''; }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return '';
  return url.href;
}

function prepare() {
  if (prepared) return;
  prepared = true;
  const ses = session.fromPartition(PARTITION);
  ses.setPermissionRequestHandler((_web, _permission, done) => done(false));
  ses.setPermissionCheckHandler(() => false);
  ses.setDevicePermissionHandler?.(() => false);
  ses.setDisplayMediaRequestHandler?.((_request, done) => done({}));
  // Downloads ask where to save, every time, like a browser.
  ses.on('will-download', (_event, item) => item.setSaveDialogOptions({ title: 'Save download from the Gambit viewer' }));
}

function title(win, mode, name) {
  const web = win.webContents;
  if (mode !== 'web') return name + ' · Gambit viewer';
  let host = '';
  try { host = new URL(web.getURL()).host; } catch {}
  const page = web.getTitle();
  return (page && page !== web.getURL() ? page + ' · ' : '') + (host || 'Web page') + ' · Gambit viewer';
}

// mode: 'web' for a link, 'pdf' for a chosen PDF, 'page' for a chosen HTML or SVG file.
function openViewer({ url, file, mode = 'web', name = '', parent }) {
  prepare();
  let start = '';
  if (mode === 'web') start = webUrl(url);
  else if (file && path.isAbsolute(file) && ['pdf', 'page'].includes(mode)) start = pathToFileURL(file).href;
  if (!start) throw Error('Gambit can open web links and the files you choose.');
  const win = new BrowserWindow({
    width: 1100, height: 820, minWidth: 480, minHeight: 360, show: false, autoHideMenuBar: false,
    backgroundColor: '#ffffff', title: 'Gambit viewer', icon: parent?.getIcon?.(),
    webPreferences: {
      partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false, nodeIntegrationInSubFrames: false,
      webviewTag: false, spellcheck: false, safeDialogs: true, navigateOnDragDrop: false,
      // Chromium's PDF viewer needs plugins; local pages never run scripts.
      plugins: mode === 'pdf', javascript: mode !== 'page'
    }
  });
  const web = win.webContents;
  const allowed = target => {
    if (target === start && mode !== 'web') return true;
    // A PDF viewer reloads itself with a fragment such as #page=2.
    if (mode === 'pdf' && target.split('#')[0] === start) return true;
    return mode === 'web' && !!webUrl(target);
  };
  // A web link from a local file or PDF opens in its own web viewer window.
  const elsewhere = target => { const link = webUrl(target); if (link) openViewer({ url: link, parent }); };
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
    if (!(mode === 'web' && webUrl(frame)) && !(mode === 'pdf' && frame.startsWith('chrome-extension://')) && frame !== 'about:blank') event.preventDefault();
  });
  web.on('will-attach-webview', event => event.preventDefault());
  web.setWindowOpenHandler(({ url: target }) => {
    if (mode === 'web' && webUrl(target)) web.loadURL(webUrl(target));
    else elsewhere(target);
    return { action: 'deny' };
  });
  const refresh = () => { if (!win.isDestroyed()) win.setTitle(title(win, mode, name)); };
  web.on('page-title-updated', event => { event.preventDefault(); refresh(); });
  web.on('did-navigate', refresh);
  web.on('did-navigate-in-page', refresh);
  web.on('did-fail-load', (_e, code, description, failed, main) => {
    if (main && code !== -3 && !win.isDestroyed()) win.setTitle('Could not load ' + (webUrl(failed) ? new URL(failed).host : name) + ' · Gambit viewer');
  });

  const current = () => web.getURL();
  const external = () => {
    const link = webUrl(current());
    if (link) shell.openExternal(link);
    else if (file) shell.openPath(file);
  };
  win.setMenu(Menu.buildFromTemplate([
    { label: 'Page', submenu: [
      { label: 'Back', accelerator: 'Alt+Left', click: () => web.navigationHistory.canGoBack() && web.navigationHistory.goBack() },
      { label: 'Forward', accelerator: 'Alt+Right', click: () => web.navigationHistory.canGoForward() && web.navigationHistory.goForward() },
      { label: 'Reload', accelerator: 'F5', click: () => web.reload() },
      { type: 'separator' },
      { label: mode === 'web' ? 'Open in your browser' : 'Open with its default app', accelerator: 'Ctrl+Shift+O', click: external },
      ...(mode === 'web' ? [{ label: 'Copy address', accelerator: 'Ctrl+Shift+C', click: () => clipboard.writeText(webUrl(current())) }] : []),
      { label: 'Print…', accelerator: 'Ctrl+P', click: () => web.print() },
      { type: 'separator' },
      { label: 'Close', accelerator: 'Ctrl+W', click: () => win.close() }
    ] },
    { label: 'View', submenu: [
      { label: 'Zoom in', accelerator: 'Ctrl+=', click: () => web.setZoomLevel(web.getZoomLevel() + 0.5) },
      { label: 'Zoom out', accelerator: 'Ctrl+-', click: () => web.setZoomLevel(web.getZoomLevel() - 0.5) },
      { label: 'Actual size', accelerator: 'Ctrl+0', click: () => web.setZoomLevel(0) }
    ] }
  ]));
  win.once('ready-to-show', () => win.show());
  refresh();
  web.loadURL(start).catch(() => {});
  return win;
}

module.exports = { openViewer, webUrl, PARTITION };
