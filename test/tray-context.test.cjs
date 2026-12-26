'use strict';
// 0.90: the notification area like the Claude and Codex apps, the context meter,
// OpenCode's own usage, temporary chats and PDFs for the ACP agents.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const shell = require('../src/desktop-shell.cjs');
const meter = require('../src/context-meter.cjs');
const meters = require('../src/meters.cjs');
const { initial, restore, thread } = require('../src/core.cjs');

function tmpDir(t) {
  const tmp = fs.mkdtempDisposableSync(path.join(__dirname, 'relay-tray-test-'));
  t.after(() => tmp.remove());
  return tmp.path;
}

test('tray: the tooltip counts work, and the menu lists chats that need you, work, are unread or recent', () => {
  const chats = [
    { uuid: 'r', title: 'Review', updated: 9, review: true, running: true },
    { uuid: 'w', title: 'Build', updated: 8, running: true },
    { uuid: 'u', title: 'Answered', updated: 7, unread: true },
    ...Array.from({ length: 7 }, (_, i) => ({ uuid: 'o' + i, title: 'Old ' + i, updated: 6 - i }))];
  assert.equal(shell.trayTooltip(chats), 'Maxwell · 1 approval waiting · 2 replies running');
  assert.equal(shell.trayTooltip([]), 'Maxwell');
  const menu = shell.trayMenu(chats, { quickKey: true, packaged: false });
  const heads = menu.filter(i => i.enabled === false && !i.type).map(i => i.label);
  assert.deepEqual(heads, ['Needs you', 'Working', 'Unread', 'Recent']);
  assert.deepEqual(menu.filter(i => i.chat).map(i => i.chat), ['r', 'w', 'u', 'o0', 'o1', 'o2', 'o3', 'o4'], 'five recent chats');
  assert.equal(menu.find(i => i.action === 'new').accelerator, 'Ctrl+Alt+M');
  assert.equal(shell.trayMenu([], { quickKey: false }).find(i => i.action === 'new').accelerator, undefined);
  assert.equal(menu.find(i => i.action === 'startWithWindows').enabled, false, 'only the installed copy starts with Windows');
  assert.equal(menu.at(-1).action, 'quit');
  assert.deepEqual(shell.trayMenu([], {}).map(i => i.label || i.type), ['New chat', 'Open Maxwell', 'separator', 'Keep running when the window is closed', 'Start with Windows', 'separator', 'Quit Maxwell']);
});

test('tray: archived and temporary chats stay out, and the icon is the theme\'s .ico', t => {
  const host = { db: { active: 'a', threads: [{ uuid: 'a', title: 'A', unread: true }, { uuid: 'b', title: 'B', archived: true }, { uuid: 'c', title: 'C', temporary: true }, { uuid: 'd', title: 'D', unread: true }] },
    busy: () => false };
  assert.deepEqual(shell.trayChats(host).map(c => [c.uuid, c.unread]), [['a', false], ['d', true]]);
  const dir = tmpDir(t), exe = path.join(dir, 'Maxwell.exe');
  fs.mkdirSync(path.join(dir, 'marks'));
  fs.writeFileSync(path.join(dir, 'marks', 'ink.ico'), 'ico');
  assert.equal(shell.trayIconPath('ink', { packaged: true, exe }), path.join(dir, 'marks', 'ink.ico'));
  assert.match(shell.trayIconPath('plum', { packaged: false, exe }), /branding[\\/]maxwell[\\/]plum\.ico$/);
  assert.match(shell.trayIconPath('ink', { packaged: false, exe, src: dir }), /marks[\\/]ink\.png$/);
});

test('context meter: Codex\'s session file, Claude\'s per-message usage, and only sane numbers', t => {
  assert.deepEqual(meter.valid({ used: 48098, size: 258400 }), { used: 48098, size: 258400 });
  assert.deepEqual(meter.valid({ used: 300000, size: 258400 }), { used: 258400, size: 258400 });
  for (const bad of [null, {}, { used: 0, size: 1000 }, { used: 5, size: 10 }, { used: 1.5, size: 2000 }, { used: 1, size: 2e7 }]) assert.equal(meter.valid(bad), undefined);
  const home = tmpDir(t), id = '01a26879-c6c8-7640-828e-5de02a668662', now = new Date(2026, 11, 12, 9).getTime();
  const day = path.join(home, '.codex', 'sessions', '2026', '12', '11');
  fs.mkdirSync(day, { recursive: true });
  const count = (total, window) => JSON.stringify({ type: 'event_msg', payload: { type: 'token_count', info: { last_token_usage: { input_tokens: total - 100, output_tokens: 100, total_tokens: total }, model_context_window: window } } });
  fs.writeFileSync(path.join(day, 'rollout-2026-12-11T23-19-01-' + id + '.jsonl'), [count(40000, 258400), '{"type":"event_msg","payload":{"type":"agent_message","message":"\\"token_count\\""}}', count(48098, 258400), '{"type":"turn_context"}'].join('\n') + '\n');
  assert.deepEqual(meter.codexContext(id, { home, env: {}, now }), { used: 48098, size: 258400 });
  assert.equal(meter.codexContext('11111111-2222-4333-8444-555555555555', { home, env: {}, now }), undefined);
  assert.equal(meter.codexContext('../etc', { home, env: {}, now }), undefined);
  assert.equal(meter.codexContext(id, { home, env: {}, now: now + 20 * 86400000 }), undefined, 'two weeks back at most');
  assert.equal(meter.claudeUsed({ input_tokens: 2, cache_creation_input_tokens: 1706, cache_read_input_tokens: 234377, output_tokens: 1833 }), 237918);
  assert.equal(meter.claudeWindow('claude-opus-5-5', { 'claude-opus-5-5': { contextWindow: 1000000 } }), 1000000);
  assert.equal(meter.claudeWindow('claude-sonnet-5-5[1m]', {}), 1000000);
  assert.equal(meter.claudeWindow('claude-sonnet-5-5', undefined), 200000);
});

test('OpenCode usage comes from its own stats, today and 7 days, with a private server', async () => {
  const runs = [];
  const run = (exe, args, options, done) => {
    runs.push(args);
    const days = args[args.indexOf('--days') + 1];
    done(null, JSON.stringify(days === '0' ? { sessions: 1, tokens: { input: 1000, output: 200, reasoning: 0, cache: { read: 0, write: 0 } }, cost: 0.0412 }
      : { sessions: 4, tokens: { input: 63069, output: 259, reasoning: 673, cache: { read: 44780, write: 0 } }, cost: 0 }));
  };
  const m = await meters.opencodeMeter(path.resolve('opencode.exe'), { now: 5, run });
  assert.deepEqual(runs.map(a => a.slice(0, 4)), [['stats', '--standalone', '--days', '0'], ['stats', '--standalone', '--days', '7']]);
  assert.equal(m.source, 'OpenCode stats');
  assert.equal(m.detail, 'Today 1,200 tokens in 1 session, $0.04 · last 7 days 108,781 tokens in 4 sessions, as OpenCode counts it on this PC (including use outside Maxwell).');
  assert.equal(await meters.opencodeMeter('opencode', { run }), null, 'only a found CLI path');
  assert.equal(await meters.opencodeMeter(path.resolve('x.exe'), { run: (e, a, o, done) => done(Error('no')) }), null);
});

test('restore: temporary chats end with Maxwell, 0.89 trayMode goes, and context numbers are checked', () => {
  const db = initial();
  const keep = db.threads[0];
  keep.turns = [{ id: 'codex', at: 1, question: 'q', answer: 'a', context: { used: 10, size: 258400 } }, { id: 'codex', at: 2, question: 'q', answer: 'a', context: { used: 'x' } }];
  const temp = { ...thread(), temporary: true };
  db.threads.unshift(temp);
  db.active = temp.uuid;
  Object.assign(db.prefs, { trayMode: true, closeToTray: 'yes', trayTipShown: true, zoom: 9 });
  const back = restore(JSON.parse(JSON.stringify(db)));
  assert.deepEqual(back.threads.map(t => t.uuid), [keep.uuid]);
  assert.equal(back.active, keep.uuid);
  assert.equal(back.prefs.trayMode, undefined);
  assert.equal(back.prefs.closeToTray, undefined, 'not a boolean, so the default: close to the tray');
  assert.equal(back.prefs.trayTipShown, true);
  assert.equal(back.prefs.zoom, undefined);
  assert.deepEqual(back.threads[0].turns.map(t => t.context), [{ used: 10, size: 258400 }, undefined]);
  // Only temporary chats: a fresh one takes their place.
  const solo = initial();
  solo.threads[0].temporary = true;
  const fresh = restore(JSON.parse(JSON.stringify(solo)));
  assert.equal(fresh.threads.length, 1);
  assert.notEqual(fresh.threads[0].uuid, solo.threads[0].uuid);
  assert.equal(fresh.active, fresh.threads[0].uuid);
});

test('the taskbar jump list opens a new or temporary chat', () => {
  assert.deepEqual(shell.jumpAction(['Maxwell.exe', '--new-chat']), {});
  assert.deepEqual(shell.jumpAction(['Maxwell.exe', '--temporary-chat']), { temporary: true });
  assert.equal(shell.jumpAction(['Maxwell.exe', '--hidden']), null);
  assert.equal(shell.jumpAction(undefined), null);
  const tasks = shell.jumpTasks('C:\\Programs\\Maxwell\\Maxwell.exe');
  assert.deepEqual(tasks.map(t => [t.title, t.arguments]), [['New chat', '--new-chat'], ['New temporary chat', '--temporary-chat']]);
});
