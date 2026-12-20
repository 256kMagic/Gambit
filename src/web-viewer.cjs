'use strict';
// The Nyquest Maxwell viewer: a separate window for web links, PDFs (Chromium's own
// viewer) and local HTML or SVG pages with scripts off. It has no preload and
// no Node access, uses its own in-memory session that is cleared when Nyquest Maxwell
// closes, denies every permission request, and only moves between web pages.
// A local file opens only when the user chose it in Nyquest Maxwell's file viewer.
// A preview window (mode 'preview') shows a local dev server: it runs scripts,
// uses its own session, and its page only moves between loopback addresses.
const { BrowserWindow, Menu, clipboard, session, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { loopbackUrl } = require('./preview.cjs');

const PARTITION = 'gambit-viewer';
const PREVIEW_PARTITION = 'gambit-preview';
const prepared = new Set();

function webUrl(value) {
  let url;
  try { url = new URL(String(value)); } catch { return ''; }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return '';
  return url.href;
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
  ses.on('will-download', (_event, item) => item.setSaveDialogOptions({ title: 'Save download from the Nyquest Maxwell viewer' }));
}

function title(win, mode, name) {
  const web = win.webContents;
  if (mode === 'preview') {
    let host = '';
    try { host = new URL(web.getURL()).host; } catch {}
    return (web.getTitle() && web.getTitle() !== web.getURL() ? web.getTitle() + ' · ' : '') + (host || 'Local page') + ' · Nyquest Maxwell preview';
  }
  if (mode !== 'web') return name + ' · Nyquest Maxwell viewer';
  let host = '';
  try { host = new URL(web.getURL()).host; } catch {}
  const page = web.getTitle();
  return (page && page !== web.getURL() ? page + ' · ' : '') + (host || 'Web page') + ' · Nyquest Maxwell viewer';
}

// mode: 'web' for a link, 'pdf' for a chosen PDF, 'page' for a chosen HTML or SVG file,
// 'preview' for a local dev server (chat names the chat and shot() attaches a screenshot).
function openViewer({ url, file, mode = 'web', name = '', parent, chat, shot }) {
  const preview = mode === 'preview';
  prepare(preview ? PREVIEW_PARTITION : PARTITION);
  let start = '';
  if (mode === 'web') start = webUrl(url);
  else if (preview) start = loopbackUrl(url);
  else if (file && path.isAbsolute(file) && ['pdf', 'page'].includes(mode)) start = pathToFileURL(file).href;
  if (!start) throw Error('Nyquest Maxwell can open web links and the files you choose.');
  const win = new BrowserWindow({
    width: 1100, height: 820, minWidth: 480, minHeight: 360, show: false, autoHideMenuBar: false,
    backgroundColor: '#ffffff', title: 'Nyquest Maxwell viewer', icon: parent?.getIcon?.(),
    webPreferences: {
      partition: preview ? PREVIEW_PARTITION : PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false, nodeIntegrationInSubFrames: false,
      webviewTag: false, spellcheck: false, safeDialogs: true, navigateOnDragDrop: false,
      // Chromium's PDF viewer needs plugins; local pages never run scripts.
      plugins: mode === 'pdf', javascript: mode !== 'page'
    }
  });
  const web = win.webContents;
  const allowed = target => {
    if (preview) return !!loopbackUrl(target);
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
    if (!((mode === 'web' || preview) && webUrl(frame)) && !(mode === 'pdf' && frame.startsWith('chrome-extension://')) && frame !== 'about:blank') event.preventDefault();
  });
  web.on('will-attach-webview', event => event.preventDefault());
  web.setWindowOpenHandler(({ url: target }) => {
    if (preview && loopbackUrl(target)) web.loadURL(loopbackUrl(target));
    else if (mode === 'web' && webUrl(target)) web.loadURL(webUrl(target));
    else elsewhere(target);
    return { action: 'deny' };
  });
  const refresh = () => { if (!win.isDestroyed()) win.setTitle(title(win, mode, name)); };
  web.on('page-title-updated', event => { event.preventDefault(); refresh(); });
  web.on('did-navigate', refresh);
  web.on('did-navigate-in-page', refresh);
  web.on('did-fail-load', (_e, code, description, failed, main) => {
    if (!main || code === -3 || win.isDestroyed()) return;
    if (preview) win.setTitle((webUrl(failed) ? new URL(failed).host : 'The local server') + ' is not responding. Start it, then press F5 · Nyquest Maxwell preview');
    else win.setTitle('Could not load ' + (webUrl(failed) ? new URL(failed).host : name) + ' · Nyquest Maxwell viewer');
  });

  const current = () => web.getURL();
  const external = () => {
    const link = webUrl(current());
    if (link) shell.openExternal(link);
    else if (file) shell.openPath(file);
  };
  // Attach screenshot reports back in the title for a moment.
  const capture = async () => {
    const result = await shot();
    if (win.isDestroyed()) return;
    win.setTitle(result instanceof Error ? result.message + ' · Nyquest Maxwell preview' : 'Screenshot attached to ' + (chat?.() || 'the chat') + ' · Nyquest Maxwell preview');
    setTimeout(refresh, 2500);
  };
  const attach = { label: 'Attach screenshot to chat', accelerator: 'Ctrl+Shift+S', click: () => { capture(); } };
  win.setMenu(Menu.buildFromTemplate([
    { label: 'Page', submenu: [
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
      { label: 'Actual size', accelerator: 'Ctrl+0', click: () => web.setZoomLevel(0) }
    ] },
    ...(preview ? [{ label: 'Attach screenshot', click: () => { capture(); } }] : [])
  ]));
  win.once('ready-to-show', () => win.show());
  refresh();
  web.loadURL(start).catch(() => {});
  return win;
}

module.exports = { openViewer, webUrl, PARTITION, PREVIEW_PARTITION };
