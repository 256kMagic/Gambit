'use strict';
// The desktop (0.89, reworked in 0.90 after the Claude and Codex desktop apps):
//   closeToTray       on unless turned off. Closing the window hides it and Maxwell
//                     keeps running in the notification area, so replies, scheduled
//                     tasks and Telegram carry on. It exits only from Quit Maxwell
//                     (the tray icon's menu, Ctrl + Q or Ctrl + K), an update, or
//                     Windows signing out. Off: closing the window quits, as before 0.90.
//   startWithWindows  Maxwell starts, hidden in the notification area, when you sign in
//   quickKey          Ctrl + Alt + M opens Maxwell on a new chat (on unless turned off)
//   zoom              50% to 200%, with Ctrl + plus, Ctrl + minus, Ctrl + 0 and Ctrl + wheel
// Like those apps, the tray icon is a small native .ico in Maxwell's colours; a click
// opens the window, a right-click lists chats that are working, need you or are recent,
// then New chat, settings and Quit. The first close says where Maxwell went, once.
const path = require('node:path');
const fs = require('node:fs');

const QUICK_KEY = 'Control+Alt+M';
const ZOOMS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
const HIDDEN_ARG = '--hidden';
// The taskbar jump list (0.90, as the Claude app has): right-click Maxwell on the taskbar.
const JUMP = { '--new-chat': {}, '--temporary-chat': { temporary: true } };
const jumpAction = argv => { const hit = (Array.isArray(argv) ? argv : []).find(a => Object.hasOwn(JUMP, a)); return hit ? JUMP[hit] : null; };
function jumpTasks(exe) {
  return [{ program: exe, arguments: '--new-chat', iconPath: exe, iconIndex: 0, title: 'New chat', description: 'Open Maxwell on a new chat' },
    { program: exe, arguments: '--temporary-chat', iconPath: exe, iconIndex: 0, title: 'New temporary chat', description: 'A chat that is deleted when you leave it' }];
}
// Fixed, so Windows remembers whether the icon is shown on the taskbar or in the overflow.
const TRAY_GUID = '6b0f8e52-3c1d-4f7a-9a64-0d2e5c7b9f31';

// The next zoom step from the current one: +1 larger, -1 smaller, 0 back to 100%.
function stepZoom(current, direction) {
  if (direction === 0) return 1;
  const z = Number.isFinite(current) ? current : 1;
  if (direction > 0) return ZOOMS.find(v => v > z + 0.001) ?? ZOOMS.at(-1);
  return [...ZOOMS].reverse().find(v => v < z - 0.001) ?? ZOOMS[0];
}
const closesToTray = prefs => prefs?.closeToTray !== false;
// A tray icon whenever Maxwell can be out of sight.
const needsTray = prefs => closesToTray(prefs) || prefs?.startWithWindows === true;
// Started by Windows at sign-in: stay in the notification area.
const startHidden = (argv, prefs) => argv.includes(HIDDEN_ARG) && needsTray(prefs);

// What the tray knows about chats: working, waiting for an approval, unread, recent.
// Archived and temporary chats stay out of it.
function trayChats(host) {
  const threads = (host.db?.threads || []).filter(t => !t.archived && !t.temporary);
  const row = t => ({ uuid: t.uuid, title: String(t.title || 'Chat').replace(/\s+/g, ' ').slice(0, 60), updated: t.updated || 0,
    running: !!host.busy?.(t.uuid), review: !!host.extensions?.reviewFor?.(t.uuid), unread: !!t.unread && t.uuid !== host.db.active });
  return threads.map(row);
}
// One line for the icon's tooltip (Windows keeps it under 128 characters).
function trayTooltip(chats) {
  const running = chats.filter(c => c.running).length, review = chats.filter(c => c.review).length;
  const parts = [review && review + (review === 1 ? ' approval waiting' : ' approvals waiting'), running && running + (running === 1 ? ' reply running' : ' replies running')].filter(Boolean);
  return ('Maxwell' + (parts.length ? ' · ' + parts.join(' · ') : '')).slice(0, 120);
}
// The right-click menu as plain data: { label, chat | action, … }. Menu labels treat
// & as a mnemonic, so it is doubled in chat titles.
function trayMenu(chats, { quickKey = true, startWithWindows = false, closeToTray = true, packaged = false } = {}) {
  const label = t => t.title.replace(/&/g, '&&');
  const recent = chats.slice().sort((a, b) => b.updated - a.updated);
  const sections = [
    ['Needs you', recent.filter(c => c.review)],
    ['Working', recent.filter(c => c.running && !c.review)],
    ['Unread', recent.filter(c => c.unread && !c.running && !c.review)]
  ];
  const listed = new Set(sections.flatMap(([, list]) => list.map(c => c.uuid)));
  sections.push(['Recent', recent.filter(c => !listed.has(c.uuid)).slice(0, 5)]);
  const items = [];
  for (const [heading, list] of sections) {
    if (!list.length) continue;
    items.push({ label: heading, enabled: false });
    for (const c of list.slice(0, 8)) items.push({ label: label(c), chat: c.uuid });
    items.push({ type: 'separator' });
  }
  items.push({ label: 'New chat', action: 'new', ...(quickKey && { accelerator: 'Ctrl+Alt+M' }) },
    { label: 'Open Maxwell', action: 'open' },
    { type: 'separator' },
    { label: 'Keep running when the window is closed', type: 'checkbox', checked: closeToTray, action: 'closeToTray' },
    { label: 'Start with Windows', type: 'checkbox', checked: startWithWindows, enabled: packaged, action: 'startWithWindows' },
    { type: 'separator' },
    { label: 'Quit Maxwell', action: 'quit' });
  return items;
}
// Maxwell's mark as a multi-size .ico: next to Maxwell.exe when installed, in
// branding/ when run from source; the window's PNG otherwise.
function trayIconPath(mode, { packaged, exe, src = __dirname } = {}) {
  const candidates = [packaged && path.join(path.dirname(exe), 'marks', mode + '.ico'), path.join(src, '..', 'branding', 'maxwell', mode + '.ico'), path.join(src, 'marks', mode + '.png')].filter(Boolean);
  return candidates.find(file => fs.existsSync(file)) || candidates.at(-1);
}

function createShell({ electron, win, host, icon, send }) {
  const { app, Tray, Menu, globalShortcut, nativeImage } = electron;
  let tray = null, quitting = false, shortcut = '', iconFile = '', tip = '', poll = null;
  const prefs = () => host.db?.prefs || {};
  const show = () => {
    if (win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  };
  // Quitting for real: Quit Maxwell, the updater's app.quit() or Windows signing out.
  // If the close is then refused (Keep working), Maxwell goes back to hiding on close.
  const markQuitting = () => { quitting = true; setTimeout(() => { if (!win.isDestroyed()) quitting = false; }, 1500); };
  const quit = () => { markQuitting(); if (!win.isDestroyed()) win.close(); };
  app.on?.('before-quit', markQuitting);
  win.on('session-end', () => { quitting = true; });
  const image = file => { const img = nativeImage?.createFromPath?.(file); return img && !img.isEmpty() ? img : file; };
  function setPref(key, value) { if (!host.db) return; host.db.prefs[key] = value; host.save?.(); apply(); send('prefsChanged', { [key]: value }); }
  function run(item) {
    if (item.chat) { show(); send('openChat', { uuid: item.chat }); return; }
    if (item.action === 'open') show();
    else if (item.action === 'new') { show(); send('quickAsk'); }
    else if (item.action === 'quit') quit();
    else if (item.action === 'closeToTray') setPref('closeToTray', !closesToTray(prefs()));
    else if (item.action === 'startWithWindows') setPref('startWithWindows', prefs().startWithWindows !== true);
  }
  function menu() {
    const items = trayMenu(trayChats(host), { quickKey: !!shortcut, startWithWindows: prefs().startWithWindows === true, closeToTray: closesToTray(prefs()), packaged: !!app.isPackaged });
    return Menu.buildFromTemplate(items.map(({ chat, action, ...item }) => ({ ...item, ...((chat || action) && { click: () => run({ chat, action }) }), ...(item.accelerator && { registerAccelerator: false }) })));
  }
  function refreshTip() {
    if (!tray) return;
    const next = trayTooltip(trayChats(host));
    if (next !== tip) { tip = next; tray.setToolTip(next); }
  }
  function setTray(on, file) {
    if (on && !tray) {
      // The fixed GUID needs the installed copy: Windows ties it to one Maxwell.exe.
      const installed = app.isPackaged && /[\\/]Programs[\\/]Maxwell[\\/]Maxwell\.exe$/i.test(process.execPath || '');
      try { tray = installed ? new Tray(image(file), TRAY_GUID) : new Tray(image(file)); }
      catch { tray = new Tray(image(file)); }
      iconFile = file; tip = '';
      refreshTip();
      tray.on('click', show);
      tray.on('double-click', show);
      // Built fresh on each right-click, so the chat lists are current.
      tray.on('right-click', () => tray?.popUpContextMenu(menu()));
      poll = setInterval(refreshTip, 2000);
      poll.unref?.();
    } else if (on && tray && file !== iconFile) { tray.setImage(image(file)); iconFile = file; }
    else if (!on && tray) { clearInterval(poll); poll = null; tray.destroy(); tray = null; iconFile = ''; }
  }
  function setShortcut(on) {
    if (on && !shortcut) {
      try { if (globalShortcut.register(QUICK_KEY, () => { show(); send('quickAsk'); })) shortcut = QUICK_KEY; } catch {}
    } else if (!on && shortcut) { globalShortcut.unregister(shortcut); shortcut = ''; }
  }
  function apply(p = prefs()) {
    setTray(needsTray(p), typeof icon === 'function' ? icon() : icon);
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
  const keepOpen = () => closesToTray(prefs()) && !quitting && !!tray;
  // Closing hides the window. The first time, say where Maxwell went (as Claude does).
  function hide() {
    win.hide();
    if (tray && host.db && host.db.prefs.trayTipShown !== true) {
      host.db.prefs.trayTipShown = true;
      host.save?.();
      try {
        tray.displayBalloon({ iconType: 'info', title: 'Maxwell is still running',
          content: 'Replies, scheduled tasks and Telegram keep working. Click the Maxwell icon in the notification area to open it, or right-click it and choose Quit Maxwell.' });
      } catch {}
    }
  }
  // A jump list task or a second launch with one: open the window on a new chat.
  function launch(argv) {
    const action = jumpAction(argv);
    if (!action) return false;
    show();
    send('quickAsk', action);
    return true;
  }
  if (app.isPackaged && process.platform === 'win32') { try { app.setUserTasks?.(jumpTasks(process.execPath)); } catch {} }
  win.on('closed', () => { setTray(false); setShortcut(false); app.removeListener?.('before-quit', markQuitting); });
  apply();
  return { apply, show, hide, quit, zoom, keepOpen, menu, launch, get quitting() { return quitting; } };
}

module.exports = { QUICK_KEY, ZOOMS, HIDDEN_ARG, TRAY_GUID, JUMP, jumpAction, jumpTasks, stepZoom, closesToTray, needsTray, startHidden, trayChats, trayTooltip, trayMenu, trayIconPath, createShell };
