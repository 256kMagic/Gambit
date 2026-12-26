'use strict';
// The desktop (0.89): Maxwell in the notification area, starting with Windows,
// a global shortcut that opens a new chat from anywhere, and zoom.
//   trayMode          closing the window keeps Maxwell running in the notification
//                     area, so scheduled tasks and Telegram keep working
//   startWithWindows  Maxwell starts, hidden in the notification area, when you sign in
//   quickKey          Ctrl + Alt + M opens Maxwell on a new chat (on unless turned off)
//   zoom              50% to 200%, with Ctrl + plus, Ctrl + minus, Ctrl + 0 and Ctrl + wheel
const QUICK_KEY = 'Control+Alt+M';
const ZOOMS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
const HIDDEN_ARG = '--hidden';

// The next zoom step from the current one: +1 larger, -1 smaller, 0 back to 100%.
function stepZoom(current, direction) {
  if (direction === 0) return 1;
  const z = Number.isFinite(current) ? current : 1;
  if (direction > 0) return ZOOMS.find(v => v > z + 0.001) ?? ZOOMS.at(-1);
  return [...ZOOMS].reverse().find(v => v < z - 0.001) ?? ZOOMS[0];
}
// A tray icon is needed whenever Maxwell can be out of sight.
const needsTray = prefs => prefs?.trayMode === true || prefs?.startWithWindows === true;
// Started by Windows at sign-in: stay in the notification area.
const startHidden = (argv, prefs) => argv.includes(HIDDEN_ARG) && needsTray(prefs);

function createShell({ electron, win, host, icon, send }) {
  const { app, Tray, Menu, globalShortcut } = electron;
  let tray = null, quitting = false, shortcut = '';
  const prefs = () => host.db?.prefs || {};
  const show = () => {
    if (win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  };
  // Quitting for real: from the tray, the updater's app.quit() or Windows signing out.
  // If the close is then refused (Keep working), Maxwell goes back to hiding on close.
  const markQuitting = () => { quitting = true; setTimeout(() => { if (!win.isDestroyed()) quitting = false; }, 1500); };
  const quit = () => { markQuitting(); if (!win.isDestroyed()) win.close(); };
  app.on?.('before-quit', markQuitting);
  win.on('session-end', () => { quitting = true; });
  function setTray(on) {
    if (on && !tray) {
      tray = new Tray(icon);
      tray.setToolTip('Maxwell');
      tray.setContextMenu(Menu.buildFromTemplate([
        { label: 'Open Maxwell', click: show },
        { label: 'New chat', click: () => { show(); send('quickAsk'); } },
        { type: 'separator' },
        { label: 'Quit Maxwell', click: quit }
      ]));
      tray.on('click', show);
    } else if (!on && tray) { tray.destroy(); tray = null; }
  }
  function setShortcut(on) {
    if (on && !shortcut) {
      try { if (globalShortcut.register(QUICK_KEY, () => { show(); send('quickAsk'); })) shortcut = QUICK_KEY; } catch {}
    } else if (!on && shortcut) { globalShortcut.unregister(shortcut); shortcut = ''; }
  }
  function apply(p = prefs()) {
    setTray(needsTray(p));
    setShortcut(p.quickKey !== false);
    // Only the installed app registers itself; a development run would register electron.exe.
    if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: p.startWithWindows === true, args: [HIDDEN_ARG] });
    win.webContents.setZoomFactor(Number.isFinite(p.zoom) ? p.zoom : 1);
    host.shell = { quickKey: shortcut ? 'Ctrl + Alt + M' : '', quickKeyTaken: p.quickKey !== false && !shortcut, tray: !!tray };
  }
  function zoom(direction) {
    const next = stepZoom(prefs().zoom ?? 1, direction);
    if (host.db) { host.db.prefs.zoom = next; host.save?.(); }
    win.webContents.setZoomFactor(next);
    send('zoom', Math.round(next * 100));
    return next;
  }
  // Ctrl + plus, minus or 0 anywhere in the window, and Ctrl + wheel.
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !input.control || input.alt || input.meta) return;
    const direction = ['=', '+', 'Add'].includes(input.key) ? 1 : ['-', '_', 'Subtract'].includes(input.key) ? -1 : input.key === '0' ? 0 : null;
    if (direction === null) return;
    event.preventDefault();
    zoom(direction);
  });
  win.webContents.on('zoom-changed', (_event, way) => zoom(way === 'in' ? 1 : -1));
  // Loading the page can reset the zoom; put the saved one back.
  win.webContents.on('did-finish-load', () => { const z = prefs().zoom; win.webContents.setZoomFactor(Number.isFinite(z) ? z : 1); });
  // In the notification area, closing hides the window; replies, schedules and Telegram keep running.
  const keepOpen = () => prefs().trayMode === true && !quitting && !!tray;
  win.on('closed', () => { setTray(false); setShortcut(false); app.removeListener?.('before-quit', markQuitting); });
  apply();
  return { apply, show, quit, zoom, keepOpen, get quitting() { return quitting; } };
}

module.exports = { QUICK_KEY, ZOOMS, HIDDEN_ARG, stepZoom, needsTray, startHidden, createShell };
