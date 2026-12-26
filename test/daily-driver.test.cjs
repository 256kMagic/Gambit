'use strict';
// 0.89: saved prompts, @ project files, archive, the desktop shell helpers, and
// OpenCode sessions kept over a restart.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const prompts = require('../src/prompts.cjs');
const mentions = require('../src/mentions.cjs');
const shell = require('../src/desktop-shell.cjs');
const { Host } = require('../src/host.cjs');
const { initial, restore } = require('../src/core.cjs');

function tmpDir(t) {
  const tmp = fs.mkdtempDisposableSync(path.join(__dirname, 'relay-daily-test-'));
  t.after(() => tmp.remove());
  return tmp.path;
}

test('saved prompts: names are checked, unique and not Maxwell commands; edit and delete by id', () => {
  const db = {};
  let n = 0;
  const id = () => 'p' + ++n;
  const a = prompts.save(db, { name: ' /Review PR ', text: 'Review this change.' }, id);
  assert.equal(a.name, 'review-pr');
  prompts.save(db, { name: 'explain', text: 'Explain it.' }, id);
  assert.deepEqual(db.prompts.map(p => p.name), ['explain', 'review-pr'], 'sorted by name');
  assert.throws(() => prompts.save(db, { name: 'explain', text: 'again' }, id), /already exists/);
  assert.throws(() => prompts.save(db, { name: 'new', text: 'x' }, id), /Maxwell's own commands/);
  assert.throws(() => prompts.save(db, { name: 'bad!', text: 'x' }, id), /letters, numbers and dashes/);
  assert.throws(() => prompts.save(db, { name: 'empty', text: '   ' }, id), /prompt text/);
  assert.throws(() => prompts.save(db, { name: 'long', text: 'x'.repeat(8001) }, id), /8,000/);
  prompts.save(db, { id: a.id, name: 'review', text: 'Review it.' }, id);
  assert.deepEqual(db.prompts.map(p => [p.id, p.name]), [['p2', 'explain'], ['p1', 'review']]);
  assert.throws(() => prompts.save(db, { id: 'gone', name: 'x', text: 'y' }, id), /no longer exists/);
  prompts.remove(db, 'p2');
  assert.deepEqual(db.prompts.map(p => p.name), ['review']);
  assert.throws(() => prompts.remove(db, 'p2'), /no longer exists/);
  assert.deepEqual(prompts.normalize([{ id: 'x', name: 'ok', text: 't' }, { id: 'y', name: 'ok', text: 'dupe' }, { id: 'z', name: 'Bad Name', text: 't' }, null, 'junk']).map(p => p.id), ['x']);
});

test('@ files: ranked by name, skips generated folders, hidden folders and secrets, and resolves only inside the folder', t => {
  const root = tmpDir(t);
  const put = (rel, text = 'x') => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
  put('src/app.js'); put('src/lib/appendix.md'); put('docs/map-app.txt'); put('node_modules/app/index.js'); put('.git/app'); put('.env'); put('keys/server.pem');
  mentions._cache.clear();
  assert.deepEqual(mentions.find(root, 'app'), ['src/app.js', 'src/lib/appendix.md', 'docs/map-app.txt']);
  assert.ok(!mentions.find(root, '').some(f => /node_modules|\.git|\.env|\.pem/.test(f)));
  assert.equal(mentions.resolve(root, 'src/app.js'), path.join(root, 'src', 'app.js'));
  assert.equal(mentions.resolve(root, '../outside.txt'), '');
  assert.equal(mentions.resolve(root, path.join(root, 'src', 'app.js')), '', 'absolute paths are refused');
  assert.equal(mentions.resolve(root, '.env'), '');
  assert.equal(mentions.resolve(root, 'src'), '', 'folders are not files');
  assert.equal(mentions.resolve(root, 'missing.txt'), '');
});

test('desktop shell: zoom steps, when a tray is needed, and starting hidden', () => {
  assert.equal(shell.stepZoom(1, 1), 1.1);
  assert.equal(shell.stepZoom(1, -1), 0.9);
  assert.equal(shell.stepZoom(1.3, 1), 1.5);
  assert.equal(shell.stepZoom(2, 1), 2);
  assert.equal(shell.stepZoom(0.5, -1), 0.5);
  assert.equal(shell.stepZoom(1.75, 0), 1);
  assert.equal(shell.stepZoom(NaN, 1), 1.1);
  // 0.90: closing to the notification area is the default, as in the Claude and Codex apps.
  assert.equal(shell.needsTray({}), true);
  assert.equal(shell.needsTray({ closeToTray: false }), false);
  assert.equal(shell.needsTray({ closeToTray: false, startWithWindows: true }), true);
  assert.equal(shell.startHidden(['maxwell.exe', '--hidden'], { startWithWindows: true }), true);
  assert.equal(shell.startHidden(['maxwell.exe', '--hidden'], { closeToTray: false }), false, 'no tray, so never hidden');
  assert.equal(shell.startHidden(['maxwell.exe'], {}), false);
});

test('desktop shell: the tray keeps Maxwell open on close, the shortcut opens a new chat, and zoom is saved', async () => {
  const sent = [], registered = new Map(), login = [];
  let trays = 0, zoomFactor = 1, closed = null, shown = 0;
  let tray;
  class Tray { constructor(image, guid) { trays++; tray = this; this.image = image; this.guid = guid; this.events = {}; this.balloons = []; }
    setToolTip(t) { this.tip = t; } setImage(i) { this.image = i; } on(e, f) { this.events[e] = f; } popUpContextMenu(m) { this.popped = m; }
    displayBalloon(b) { this.balloons.push(b); } destroy() { trays--; } }
  const appEvents = {};
  const electron = {
    app: { isPackaged: true, setLoginItemSettings: o => login.push(o), on: (e, f) => { appEvents[e] = f; }, removeListener: e => { delete appEvents[e]; } },
    Tray, Menu: { buildFromTemplate: t => t },
    globalShortcut: { register: (k, f) => { registered.set(k, f); return true; }, unregister: k => registered.delete(k) }
  };
  const handlers = {};
  const win = {
    isDestroyed: () => false, isMinimized: () => false, show: () => shown++, focus() {}, close() {},
    on: (e, f) => { if (e === 'closed') closed = f; },
    webContents: { setZoomFactor: z => { zoomFactor = z; }, on: (e, f) => { handlers[e] = f; } }
  };
  const host = { db: { prefs: { zoom: 1.25 }, active: 'a', threads: [
      { uuid: 'a', title: 'Open one', updated: 3 }, { uuid: 'b', title: 'Fix & ship', updated: 2 }, { uuid: 'c', title: 'Old', updated: 1, archived: true }] },
    saved: 0, save() { this.saved++; }, busy: uuid => uuid === 'b' };
  const s = shell.createShell({ electron, win, host, icon: 'x.png', send: (k, v) => sent.push([k, v]) });
  assert.equal(trays, 1);
  assert.equal(tray.image, 'x.png');
  assert.equal(tray.guid, undefined, 'the fixed GUID only for the installed copy');
  assert.equal(tray.tip, 'Maxwell · 1 reply running');
  // Right-click: a fresh menu with the chats, New chat, settings and Quit.
  tray.events['right-click']();
  const labels = tray.popped.map(i => i.label || '—');
  assert.deepEqual(labels, ['Working', 'Fix && ship', '—', 'Recent', 'Open one', '—', 'New chat', 'Open Maxwell', '—', 'Keep running when the window is closed', 'Start with Windows', '—', 'Quit Maxwell']);
  tray.popped.find(i => i.label === 'Fix && ship').click();
  assert.deepEqual(sent.at(-1), ['openChat', { uuid: 'b' }]);
  assert.equal(shown, 1);
  tray.events.click();
  assert.equal(shown, 2);
  assert.equal(zoomFactor, 1.25);
  assert.equal(s.keepOpen(), true);
  appEvents['before-quit']();
  assert.equal(s.keepOpen(), false, 'the updater and Quit close for real');
  await new Promise(r => setTimeout(r, 1600));
  assert.equal(s.keepOpen(), true, 'a refused quit goes back to hiding on close');
  assert.deepEqual(login.at(-1), { openAtLogin: false, args: ['--hidden'] });
  assert.deepEqual(host.shell, { quickKey: 'Ctrl + Alt + M', quickKeyTaken: false, tray: true });
  registered.get('Control+Alt+M')();
  assert.equal(shown, 3);
  assert.deepEqual(sent.at(-1), ['quickAsk', undefined]);
  let prevented = false;
  handlers['before-input-event']({ preventDefault: () => { prevented = true; } }, { type: 'keyDown', control: true, key: '=' });
  assert.ok(prevented);
  assert.equal(host.db.prefs.zoom, 1.5);
  assert.equal(host.saved, 1);
  assert.deepEqual(sent.at(-1), ['zoom', 150]);
  handlers['before-input-event']({ preventDefault() {} }, { type: 'keyDown', control: true, key: '0' });
  assert.equal(zoomFactor, 1);
  // The first close hides and says where Maxwell went, once.
  let hidden = 0;
  win.hide = () => hidden++;
  s.hide(); s.hide();
  assert.equal(hidden, 2);
  assert.equal(tray.balloons.length, 1);
  assert.match(tray.balloons[0].content, /right-click it and choose Quit Maxwell/);
  assert.equal(host.db.prefs.trayTipShown, true);
  // Turning Keep running off from the tray's menu.
  tray.events['right-click']();
  tray.popped.find(i => i.label === 'Keep running when the window is closed').click();
  assert.equal(host.db.prefs.closeToTray, false);
  assert.deepEqual(sent.at(-1), ['prefsChanged', { closeToTray: false }]);
  assert.equal(trays, 0, 'no tray when closing quits');
  host.db.prefs.closeToTray = true;
  s.apply();
  assert.equal(trays, 1);
  host.db.prefs = { closeToTray: false, quickKey: false, startWithWindows: false };
  s.apply();
  assert.equal(trays, 0);
  assert.equal(registered.size, 0);
  assert.equal(s.keepOpen(), false);
  host.db.prefs = { closeToTray: false, startWithWindows: true };
  s.apply();
  assert.equal(trays, 1);
  assert.deepEqual(login.at(-1), { openAtLogin: true, args: ['--hidden'] });
  assert.equal(s.keepOpen(), false, 'only Keep running hides on close');
  // Quit Maxwell from the menu closes the window for real.
  let closes = 0;
  win.close = () => { closes++; assert.equal(s.keepOpen(), false); };
  host.db.prefs = {};
  s.apply();
  tray.events['right-click']();
  tray.popped.find(i => i.label === 'Quit Maxwell').click();
  assert.equal(closes, 1);
  closed();
  assert.equal(trays, 0);
  assert.equal(appEvents['before-quit'], undefined);
  assert.equal(registered.size, 0);
});

test('restore keeps OpenCode sessions, drops a damaged archive flag and cleans saved prompts', () => {
  const db = initial();
  const c = db.threads[0];
  c.native = { provider: 'opencode', session: 'ses_abcdefgh12345678', key: 'k', turns: 1, at: 1 };
  c.archived = 'yes';
  db.prompts = [{ id: 'a', name: 'ok', text: 'hi' }, { id: 'b', name: 'NOPE', text: 'x' }];
  const back = restore(JSON.parse(JSON.stringify(db)));
  assert.equal(back.threads[0].native.session, 'ses_abcdefgh12345678');
  assert.equal(back.threads[0].archived, undefined);
  assert.deepEqual(back.prompts.map(p => p.id), ['a']);
  c.native = { provider: 'opencode', session: '../etc', key: 'k', turns: 1, at: 1 };
  c.archived = true;
  db.prompts = [];
  const again = restore(JSON.parse(JSON.stringify(db)));
  assert.equal(again.threads[0].native, undefined);
  assert.equal(again.threads[0].archived, true);
  assert.equal(again.prompts, undefined);
});

function hostFixture(t) {
  const dir = tmpDir(t);
  const vault = { isEncryptionAvailable: () => true, encryptString: s => Buffer.from(s).reverse(), decryptString: b => Buffer.from(b).reverse().toString('utf8') };
  const run = async args => { args.onStatus?.('Thinking'); return { text: 'ok', usage: { input: 1, output: 1 } }; };
  const cli = { discover: async () => ({ codex: { available: true }, claude: { available: true } }), runCli: run };
  const api = { checkApi: async () => ({ models: ['example'] }), runApi: run };
  const project = path.join(dir, 'project');
  fs.mkdirSync(path.join(project, 'src'), { recursive: true });
  fs.writeFileSync(path.join(project, 'src', 'notes.md'), '# Notes\nhello');
  fs.writeFileSync(path.join(project, '.env'), 'KEY=1');
  fs.writeFileSync(path.join(dir, 'outside.txt'), 'no');
  const open = () => {
    const host = new Host({ dir, vault, cli, api, dialog: { directory: async () => project }, readMeters: async () => ({}), push() {} });
    host.db.prefs.checkpoints = false;
    return host;
  };
  return { dir, project, open };
}

test('host: saved prompts and archive are saved, @ attaches a project file once, and desktop prefs are checked', async t => {
  const f = hostFixture(t);
  let host = f.open();
  const cmd = host.command.bind(host);
  let v = await cmd('promptSave', { name: 'review', text: 'Review this.' });
  assert.deepEqual(v.prompts.map(p => p.name), ['review']);
  const id = v.prompts[0].id;
  v = await cmd('promptSave', { prompt: id, name: 'review', text: 'Review this, carefully.' });
  assert.equal(v.prompts[0].text, 'Review this, carefully.');
  await assert.rejects(cmd('promptSave', { name: 'swarm', text: 'x' }), /own commands/);

  const uuid = v.chat.uuid;
  assert.deepEqual(await cmd('mentionFiles', { uuid, query: 'notes' }), { files: [], folder: false });
  await assert.rejects(cmd('attach', { uuid, relative: 'src/notes.md' }), /project folder/);
  await cmd('folder');
  mentions._cache.clear();
  assert.deepEqual(await cmd('mentionFiles', { uuid, query: 'no' }), { files: ['src/notes.md'], folder: true });
  await assert.rejects(cmd('mentionFiles', { uuid: 'other', query: '' }), /Chat changed/);
  v = await cmd('attach', { uuid, relative: 'src/notes.md' });
  assert.deepEqual(v.chat.files.map(x => x.name), ['src/notes.md']);
  assert.match(v.chat.files[0].text, /hello/);
  v = await cmd('attach', { uuid, relative: 'src/notes.md' });
  assert.equal(v.chat.files.length, 1, 'the same file is attached once');
  await assert.rejects(cmd('attach', { uuid, relative: '../outside.txt' }), /not in this chat's project folder/);
  await assert.rejects(cmd('attach', { uuid, relative: '.env' }), /not in this chat's project folder/);

  v = await cmd('archive', { uuids: [uuid], archived: true });
  assert.equal(v.list.find(x => x.uuid === uuid).archived, true);
  assert.equal(v.chat.archived, true);
  await assert.rejects(cmd('archive', { uuids: [], archived: true }), /Choose the chats/);

  await cmd('prefs', { ...host.db.prefs, closeToTray: false, startWithWindows: true, quickKey: false, zoom: 1.256 });
  assert.equal(host.db.prefs.zoom, 1.26);
  assert.equal(host.db.prefs.closeToTray, false);
  assert.equal(host.db.prefs.quickKey, false);
  await assert.rejects(cmd('prefs', { ...host.db.prefs, zoom: 3 }), /50% to 200%/);
  await host.save?.();

  host = f.open();
  v = await host.command('view');
  assert.equal(v.list.find(x => x.uuid === uuid).archived, true, 'archive survives a restart');
  assert.deepEqual(v.prompts.map(p => p.name), ['review']);
  assert.equal(v.prefs.startWithWindows, true);
  v = await host.command('archive', { uuids: [uuid], archived: false });
  assert.equal(v.list.find(x => x.uuid === uuid).archived, undefined);
  v = await host.command('promptDelete', { prompt: id });
  assert.deepEqual(v.prompts, []);
});
