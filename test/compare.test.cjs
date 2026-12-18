'use strict';
// 0.32: Compare one task across assistants on separate branches.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { setTimeout: wait } = require('node:timers/promises');
const { Host } = require('../src/host.cjs');

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });

function fixture(t, agent) {
  const tmp = fs.mkdtempDisposableSync(path.join(__dirname, 'relay-compare-'));
  t.after(async () => { for (let i = 0; ; i++) { try { return tmp.remove(); } catch (e) { if (i > 40) throw e; await wait(250); } } });
  const dir = path.join(tmp.path, 'proj'), profile = path.join(tmp.path, 'profile');
  fs.mkdirSync(dir); fs.mkdirSync(profile);
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.name', 'Test');
  git(dir, 'config', 'user.email', 'test@example.invalid');
  git(dir, 'config', 'core.autocrlf', 'false');
  // Passes once fixed.txt exists.
  fs.writeFileSync(path.join(dir, 'check.js'), "const fs=require('fs');if(!fs.existsSync('fixed.txt')){console.log('missing fixed.txt');process.exit(3)}console.log('all good')\n");
  fs.writeFileSync(path.join(dir, 'app.txt'), 'one\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'start');
  const vault = { isEncryptionAvailable: () => true, encryptString: s => Buffer.from(s).reverse(), decryptString: b => Buffer.from(b).reverse().toString('utf8') };
  const calls = [];
  const host = new Host({ dir: profile, vault, dialog: { directory: async () => dir }, readMeters: async () => ({}), push: () => {},
    cli: { discover: async () => ({ codex: { available: true }, claude: { available: true }, antigravity: { available: true } }),
      runCli: async options => { calls.push(options); return agent(options, calls); } },
    api: { checkApi: async () => ({ models: [] }), runApi: async () => ({ text: 'api' }) } });
  return { host, cmd: host.command.bind(host), dir, calls };
}
async function settle(host, uuid, turns) {
  for (let i = 0; i < 400; i++) {
    const chat = host.db.threads.find(c => c.uuid === uuid);
    if (chat.turns.length >= turns && !chat.pending && !host.jobs.has(uuid)) return chat;
    await wait(25);
  }
  throw Error('timed out waiting for ' + turns + ' turns');
}
async function ready(t, agent, level = 'full') {
  const f = fixture(t, agent);
  await f.cmd('scan');
  await f.cmd('switch', { id: 'claude' });
  await f.cmd('folder');
  await f.cmd('edits', { uuid: f.host.db.active, folder: f.host.db.threads[0].folder, level });
  return f;
}

test('Compare checks its inputs and never raises access', async t => {
  const { host, cmd } = await ready(t, async () => ({ text: 'x' }), 'read');
  const uuid = host.db.active;
  await assert.rejects(cmd('compareStart', { uuid, task: 'Fix it', ids: ['claude', 'codex'] }), /Edit or Full access/);
  await cmd('edits', { uuid, folder: host.db.threads[0].folder, level: 'edit' });
  await assert.rejects(cmd('compareStart', { uuid, task: 'Fix it', ids: ['claude'] }), /two or three/);
  await assert.rejects(cmd('compareStart', { uuid, task: 'Fix it', ids: ['claude', 'claude'] }), /different/);
  await assert.rejects(cmd('compareStart', { uuid, task: 'Fix it', ids: ['claude', 'codex', 'antigravity', 'openai'] }), /two or three/);
  await assert.rejects(cmd('compareStart', { uuid, task: '  ', ids: ['claude', 'codex'] }), /Enter a task/);
  await assert.rejects(cmd('compareStart', { uuid, task: 'Fix it', ids: ['claude', 'openai'] }), /Connections to set up OpenAI/);
  host.db.prefs.apiProjectTools = false;
  await assert.rejects(cmd('compareStart', { uuid, task: 'Fix it', ids: ['claude', 'local'] }), /cannot work on project files/);
  assert.equal(host.db.threads.length, 1);
});

test('each assistant works on its own branch, checks run on each, and keeping one merges it and deletes the rest', async t => {
  const { host, cmd, dir, calls } = await ready(t, async options => {
    const fixing = /failed with exit code/.test(options.prompt);
    // Claude passes the check. Codex fails it, then fixes it in the background.
    const who = options.id;
    if (who === 'claude') { fs.writeFileSync(path.join(options.cwd, 'fixed.txt'), 'ok\n'); fs.writeFileSync(path.join(options.cwd, 'app.txt'), 'one\nclaude\n'); }
    else if (fixing) fs.writeFileSync(path.join(options.cwd, 'fixed.txt'), 'ok\n');
    else fs.writeFileSync(path.join(options.cwd, 'b.txt'), 'codex\n');
    await wait(50);
    return { text: who + (fixing ? ' fixed' : ' done') };
  });
  await cmd('projectCheck', { command: 'node check.js', fix: 1 });
  const origin = host.db.active;
  const r = await cmd('compareStart', { uuid: origin, task: 'Add fixed.txt\nso the check passes', ids: ['claude', 'codex'] });
  assert.deepEqual(r.errors, {});
  assert.equal(r.base, 'main');
  // The open chat stays open while both reply at once.
  assert.equal(host.db.active, origin);
  assert.equal(r.view.chat.uuid, origin);
  assert.equal(r.view.compares.length, 1);
  const group = r.group;
  const members = host.db.threads.filter(c => c.compare?.group === group);
  assert.equal(members.length, 2);
  assert.ok(members.every(c => host.jobs.has(c.uuid)));
  assert.match(members.find(c => c.id === 'claude').title, /^Add fixed\.txt · Claude$/);
  const [claude, codex] = ['claude', 'codex'].map(id => members.find(c => c.id === id));
  await settle(host, claude.uuid, 1);
  const fixedCodex = await settle(host, codex.uuid, 2);
  assert.equal(host.db.active, origin);
  assert.equal(fixedCodex.turns[1].autoFix, 1);
  assert.equal(fixedCodex.turns[0].check.ok, false);
  assert.equal(fixedCodex.turns[1].check.ok, true);
  // Every reply ran in its own branch folder, never the project folder.
  const folders = new Set(calls.map(c => path.resolve(c.cwd).toLowerCase()));
  assert.equal(folders.size, 2);
  assert.ok(![...folders].includes(path.resolve(dir).toLowerCase()));
  assert.ok(calls.every(c => /works on the git branch/.test(c.prompt)));

  const v = await cmd('compareView', { group });
  assert.equal(v.done, false);
  const a = v.items.find(i => i.id === 'claude'), b = v.items.find(i => i.id === 'codex');
  assert.equal(a.check.ok, true);
  assert.deepEqual(a.files.map(f => f.name).sort(), ['app.txt', 'fixed.txt']);
  assert.deepEqual([a.added, a.removed], [2, 0]);
  assert.deepEqual(b.files.map(f => f.name).sort(), ['b.txt', 'fixed.txt']);
  assert.equal(a.into, 'main');
  const d = await cmd('compareDiff', { group, uuid: claude.uuid });
  assert.match(d.patch, /\+claude/);
  assert.match(d.patch, /fixed\.txt/);

  const kept = await cmd('compareKeep', { group, uuid: claude.uuid });
  assert.equal(kept.result.merged, true);
  assert.equal(fs.readFileSync(path.join(dir, 'app.txt'), 'utf8'), 'one\nclaude\n');
  assert.ok(fs.existsSync(path.join(dir, 'fixed.txt')));
  assert.ok(!fs.existsSync(path.join(dir, 'b.txt')));
  assert.equal(git(dir, 'branch', '--list', 'gambit/*').trim(), '');
  assert.ok(host.db.threads.filter(c => c.compare?.group === group).every(c => !c.worktree && c.compare.kept === claude.uuid));
  const after = await cmd('compareView', { group });
  assert.equal(after.done, true);
  assert.equal(after.kept, claude.uuid);
  assert.equal((await cmd('view')).compares.length, 0);
  await assert.rejects(cmd('compareKeep', { group, uuid: codex.uuid }), /still has its branch/);
});

test('Discard all needs confirmation and removes every branch', async t => {
  const { host, cmd, dir } = await ready(t, async options => { fs.writeFileSync(path.join(options.cwd, 'x.txt'), options.cwd); return { text: 'ok' }; });
  const origin = host.db.active;
  const { group } = await cmd('compareStart', { uuid: origin, task: 'Try', ids: ['claude', 'codex', 'antigravity'] });
  const members = host.db.threads.filter(c => c.compare?.group === group);
  assert.equal(members.length, 3);
  await assert.rejects(cmd('compareKeep', { group, uuid: members[0].uuid }), /Wait for every assistant/);
  for (const c of members) await settle(host, c.uuid, 1);
  // Chats on a branch cannot be deleted until the comparison ends.
  await cmd('open', { uuid: members[0].uuid });
  await assert.rejects(cmd('delete'), /own branch/);
  await cmd('open', { uuid: origin });
  await assert.rejects(cmd('compareDiscard', { group }), /Confirm/);
  await cmd('compareDiscard', { group, confirm: true });
  assert.equal(git(dir, 'branch', '--list', 'gambit/*').trim(), '');
  assert.ok(host.db.threads.filter(c => c.compare?.group === group).every(c => !c.worktree && c.compare.kept === ''));
  assert.ok(!fs.existsSync(path.join(dir, 'x.txt')));
});

test('a damaged comparison record is dropped on load', async t => {
  const { host } = await ready(t, async () => ({ text: 'x' }));
  const compare = require('../src/compare.cjs');
  host.db.threads[0].compare = { group: 'nope', task: 1 };
  compare.restore(host.db);
  assert.equal(host.db.threads[0].compare, undefined);
  assert.equal(compare.title('  Fix the login bug in the settings page and add tests for the new behaviour too\nmore', 'codex'),
    'Fix the login bug in the settings page and add tests for th… · Codex');
});
