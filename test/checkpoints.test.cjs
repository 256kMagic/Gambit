'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const checkpoints = require('../src/checkpoints.cjs');
const { git } = checkpoints;

const CHAT = '0b6a3c9e-1f2d-4e5a-8b7c-9d0e1f2a3b4c';
const REQUEST = '11111111-2222-4333-8444-555555555555';

function temp(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gambit-cp-' + name + '-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return fs.realpathSync(dir);
}
const write = (dir, rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
const read = (dir, rel) => fs.readFileSync(path.join(dir, rel), 'utf8');
const lines = n => Array.from({ length: n }, (_, i) => 'line ' + (i + 1)).join('\n') + '\n';

async function repo(t) {
  const dir = temp(t, 'repo');
  const run = args => git(['-c', 'user.name=T', '-c', 'user.email=t@t', ...args], { cwd: dir });
  await run(['init', '--quiet', '-b', 'main']);
  await run(['config', 'core.autocrlf', 'false']);
  write(dir, 'src/a.txt', lines(40));
  write(dir, 'old.txt', 'remove me\n');
  write(dir, '.gitignore', 'ignored/\n');
  await run(['add', '-A']);
  await run(['commit', '--quiet', '-m', 'start']);
  // Work in progress the user already has: one staged and one untracked change.
  write(dir, 'staged.txt', 'staged\n');
  await run(['add', 'staged.txt']);
  write(dir, 'notes.txt', 'mine\n');
  return { dir, run };
}

test('a git project keeps its branch, index and HEAD; undo restores every kind of change', async t => {
  const { dir, run } = await repo(t);
  const profile = temp(t, 'profile');
  const head = (await run(['rev-parse', 'HEAD'])).trim();
  const status = await run(['status', '--porcelain']);
  const staged = await run(['diff', '--cached', '--name-only']);

  const cp = await checkpoints.before(dir, profile, CHAT, REQUEST);
  assert.equal(cp.kind, 'git');
  // The agent edits two parts of one file, adds, deletes and writes an ignored file.
  const edited = lines(40).replace('line 3\n', 'line three\n').replace('line 35\n', 'line thirty-five\n');
  write(dir, 'src/a.txt', edited);
  write(dir, 'src/new.txt', 'brand new\n');
  fs.rmSync(path.join(dir, 'old.txt'));
  write(dir, 'ignored/cache.bin', 'x');
  const saved = await checkpoints.after(cp);

  assert.deepEqual(saved.files.map(f => [f.path, f.status]).sort(),
    [['old.txt', 'deleted'], ['src/a.txt', 'modified'], ['src/new.txt', 'added']]);
  assert.equal(saved.added, 3);
  assert.equal(saved.removed, 3);
  assert.equal((await run(['rev-parse', 'HEAD'])).trim(), head);
  assert.equal(await run(['diff', '--cached', '--name-only']), staged);
  assert.match(await run(['for-each-ref', 'refs/gambit/']), new RegExp('refs/gambit/' + CHAT + '/' + REQUEST));
  assert.equal(await run(['branch', '--list']), '* main\n');

  const shown = await checkpoints.diff(saved);
  const a = shown.files.find(f => f.path === 'src/a.txt');
  assert.equal(a.hunks.length, 2);
  assert.equal(a.state, 'applied');

  // Revert one part, then the rest of that file is still the reply's.
  await checkpoints.revert(saved, { file: 'src/a.txt', hunk: 1 });
  assert.match(read(dir, 'src/a.txt'), /line three\n[\s\S]*line 35\n/);
  assert.equal((await checkpoints.diff(saved)).files.find(f => f.path === 'src/a.txt').state, 'changed');
  // A whole-file revert refuses once the file differs from the reply.
  await assert.rejects(checkpoints.revert(saved, { file: 'src/a.txt' }), /changed after this reply/);
  await checkpoints.revert(saved, { file: 'src/a.txt', hunk: 0 });
  assert.equal(read(dir, 'src/a.txt'), lines(40));

  const all = await checkpoints.revert(saved);
  assert.deepEqual(all.kept, []);
  assert.equal(read(dir, 'old.txt'), 'remove me\n');
  assert.ok(!fs.existsSync(path.join(dir, 'src/new.txt')));
  assert.ok(fs.existsSync(path.join(dir, 'ignored/cache.bin')), 'ignored files are never touched');
  assert.equal(await run(['status', '--porcelain']), status);
  assert.deepEqual(Object.values((await checkpoints.diff(saved)).files.map(f => f.state)), ['reverted', 'reverted', 'reverted']);
  await assert.rejects(checkpoints.revert(saved, { file: '../outside.txt' }), /not part of the reply/);
});

test('a project in a subfolder only snapshots and lists that subfolder', async t => {
  const { dir } = await repo(t);
  const project = path.join(dir, 'src');
  const cp = await checkpoints.before(project, temp(t, 'profile'), CHAT, REQUEST);
  assert.equal(cp.prefix, 'src');
  write(dir, 'src/a.txt', 'changed\n');
  write(dir, 'outside.txt', 'not in the project\n');
  const saved = await checkpoints.after(cp);
  assert.deepEqual(saved.files.map(f => f.path), ['a.txt']);
  await checkpoints.revert(saved);
  assert.equal(read(dir, 'src/a.txt'), lines(40));
  assert.equal(read(dir, 'outside.txt'), 'not in the project\n');
});

test('a folder without git uses a shadow repository in the profile and skips dependencies', async t => {
  const dir = temp(t, 'plain');
  const profile = temp(t, 'profile');
  write(dir, 'index.html', '<p>hi</p>\n');
  write(dir, 'node_modules/lib/x.js', 'dep\n');
  const cp = await checkpoints.before(dir, profile, CHAT, REQUEST);
  assert.equal(cp.kind, 'shadow');
  assert.ok(cp.gitDir.startsWith(profile));
  assert.ok(!fs.existsSync(path.join(dir, '.git')), 'the folder is not turned into a repository');
  write(dir, 'index.html', '<p>hello</p>\n');
  write(dir, 'node_modules/lib/x.js', 'changed dep\n');
  const saved = await checkpoints.after(cp);
  assert.deepEqual(saved.files.map(f => f.path), ['index.html']);
  await checkpoints.revert(saved, { file: 'index.html' });
  assert.equal(read(dir, 'index.html'), '<p>hi</p>\n');
  // A second reply reuses the same shadow repository.
  const next = await checkpoints.before(dir, profile, CHAT, '22222222-2222-4333-8444-555555555555');
  assert.equal(next.gitDir, cp.gitDir);
  assert.equal(await checkpoints.after(next), null, 'no changes means no checkpoint');
});

test('untracked files over the size limit are left out of snapshots', async t => {
  const dir = temp(t, 'big');
  const cp = await checkpoints.before(dir, temp(t, 'profile'), CHAT, REQUEST);
  fs.writeFileSync(path.join(dir, 'huge.bin'), Buffer.alloc(checkpoints.BIG_FILE + 1));
  write(dir, 'small.txt', 'ok\n');
  const saved = await checkpoints.after(cp);
  assert.deepEqual(saved.files.map(f => f.path), ['small.txt']);
  assert.equal(saved.skipped, 1);
});

const { Host } = require('../src/host.cjs');
function hostFor(t, folder, agent) {
  const profile = temp(t, 'host');
  const vault = {
    isEncryptionAvailable: () => true,
    encryptString: s => Buffer.from(s).reverse(),
    decryptString: bytes => Buffer.from(bytes).reverse().toString('utf8')
  };
  const host = new Host({ dir: profile, vault, dialog: { directory: async () => folder }, readMeters: async () => ({}), push: () => {},
    cli: { discover: async () => ({ codex: { available: true }, claude: { available: true }, antigravity: { available: true } }),
      runCli: options => agent(options) },
    api: { checkApi: async () => ({ models: [] }), runApi: async () => ({ text: 'api' }) } });
  const cmd = host.command.bind(host);
  const send = async text => cmd('send', { uuid: host.db.active, text, signature: (await cmd('preview', { text })).signature });
  return { host, cmd, send };
}

test('an editing reply saves a checkpoint that the chat can review and undo', async t => {
  const { dir } = await repo(t);
  let agent = async () => { write(dir, 'src/a.txt', 'rewritten\n'); write(dir, 'src/b.txt', 'added\n'); return { text: 'Done' }; };
  const { host, cmd, send } = hostFor(t, dir, options => agent(options));
  await cmd('scan');
  await cmd('folder');
  // Read only: no snapshot and nothing recorded.
  agent = async () => ({ text: 'Looked' });
  let view = await send('Look around');
  assert.equal(view.chat.turns.at(-1).checkpoint, undefined);
  await cmd('edits', { allow: true });
  agent = async () => { write(dir, 'src/a.txt', 'rewritten\n'); write(dir, 'src/b.txt', 'added\n'); return { text: 'Done' }; };
  view = await send('Change things');
  const turn = view.chat.turns.length - 1;
  const cp = view.chat.turns[turn].checkpoint;
  assert.deepEqual(cp.files.map(f => f.path).sort(), ['src/a.txt', 'src/b.txt']);
  const diff = await cmd('checkpointDiff', { uuid: host.db.active, turn });
  assert.equal(diff.files.length, 2);
  // Undo is refused while another reply edits the same folder.
  host.jobs.set('other', { folder: dir });
  await assert.rejects(cmd('checkpointRevert', { uuid: host.db.active, turn }), /Wait for the running reply/);
  host.jobs.delete('other');
  const result = await cmd('checkpointRevert', { uuid: host.db.active, turn, file: 'src/b.txt' });
  assert.deepEqual(result.reverted, ['src/b.txt']);
  assert.ok(!fs.existsSync(path.join(dir, 'src/b.txt')));
  await cmd('checkpointRevert', { uuid: host.db.active, turn });
  assert.equal(read(dir, 'src/a.txt'), lines(40));
  await assert.rejects(cmd('checkpointDiff', { uuid: host.db.active, turn: 0 }), /No undo snapshot/);

  // A failed reply that already edited files keeps its checkpoint for undo.
  agent = async () => { write(dir, 'src/a.txt', 'half done\n'); throw Error('Codex did not finish.'); };
  view = await send('Try again');
  assert.ok(view.chat.failure);
  assert.deepEqual(view.chat.failedCheckpoint.files.map(f => f.path), ['src/a.txt']);
  await cmd('checkpointRevert', { uuid: host.db.active, turn: 'failed' });
  assert.equal(read(dir, 'src/a.txt'), lines(40));

  // Turning the setting off skips snapshots.
  await cmd('prefs', { ...host.db.prefs, checkpoints: false });
  agent = async () => { write(dir, 'src/c.txt', 'more\n'); return { text: 'Done' }; };
  view = await send('Once more');
  assert.equal(view.chat.turns.at(-1).checkpoint, undefined);
});

test('commit records only the reply files still in place, runs hooks and keeps other staged work staged', async t => {
  const { dir, run } = await repo(t);
  await run(['config', 'user.name', 'Owner']);
  await run(['config', 'user.email', 'owner@example.com']);
  // A project hook that leaves a marker proves user hooks run for real commits.
  fs.mkdirSync(path.join(dir, '.git', 'hooks'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.git', 'hooks', 'pre-commit'), '#!/bin/sh\necho ran > "$(git rev-parse --git-dir)/hook-ran"\n');
  fs.chmodSync(path.join(dir, '.git', 'hooks', 'pre-commit'), 0o755);
  const cp = await checkpoints.before(dir, temp(t, 'profile'), CHAT, REQUEST);
  assert.ok(!fs.existsSync(path.join(dir, '.git', 'hook-ran')), 'snapshots never run hooks');
  write(dir, 'src/a.txt', 'rewritten\n');
  write(dir, 'src/new.txt', 'new\n');
  write(dir, 'src/drop.txt', 'reverted before commit\n');
  const saved = await checkpoints.after(cp);
  assert.ok(!fs.existsSync(path.join(dir, '.git', 'hook-ran')));
  await checkpoints.revert(saved, { file: 'src/drop.txt' });
  await assert.rejects(checkpoints.commit(saved, { message: '  ' }), /commit message/);
  await assert.rejects(checkpoints.commit(saved, { message: 'x', branch: 'bad..name' }), /valid branch/);

  const done = await checkpoints.commit(saved, { message: 'Rewrite a and add new', branch: 'gambit/rewrite' });
  assert.equal(done.branch, 'gambit/rewrite');
  assert.equal(done.files, 2);
  assert.ok(fs.existsSync(path.join(dir, '.git', 'hook-ran')), 'the project hook ran');
  assert.equal((await run(['log', '-1', '--format=%an|%s'])).trim(), 'Owner|Rewrite a and add new');
  assert.deepEqual((await run(['show', '--name-only', '--format=', 'HEAD'])).trim().split('\n').sort(), ['src/a.txt', 'src/new.txt']);
  // The user's own staged file is still staged and was not committed.
  assert.equal((await run(['diff', '--cached', '--name-only'])).trim(), 'staged.txt');
  assert.ok(!fs.existsSync(path.join(dir, 'src/drop.txt')));
  assert.equal((await checkpoints.diff({ ...saved, committed: done })).committed.hash, done.hash);
});

test('a folder without git cannot be committed', async t => {
  const dir = temp(t, 'plain');
  const cp = await checkpoints.before(dir, temp(t, 'profile'), CHAT, REQUEST);
  write(dir, 'a.txt', 'x\n');
  const saved = await checkpoints.after(cp);
  assert.equal((await checkpoints.diff(saved)).git, false);
  await assert.rejects(checkpoints.commit(saved, { message: 'x' }), /not a git repository/);
});
