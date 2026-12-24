'use strict';
// 0.22: a chat can work on its own branch in a separate git worktree.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const worktrees = require('../src/worktrees.cjs');
const { git } = require('../src/checkpoints.cjs');
const { Host } = require('../src/host.cjs');

// Commits in tests need an identity. Real use takes the user's git config.
for (const [k, v] of Object.entries({ GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@t' })) process.env[k] ??= v;

function temp(t, name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gambit-wt-' + name + '-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return fs.realpathSync(dir);
}
const write = (dir, rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
const read = (dir, rel) => fs.readFileSync(path.join(dir, rel), 'utf8');

async function repo(t) {
  const dir = temp(t, 'repo');
  const run = args => git(args, { cwd: dir });
  await run(['init', '--quiet', '-b', 'main']);
  await run(['config', 'core.autocrlf', 'false']);
  write(dir, 'app/a.txt', 'one\ntwo\nthree\n');
  write(dir, 'b.txt', 'bee\n');
  await run(['add', '-A']);
  await run(['commit', '--quiet', '-m', 'start']);
  return { dir, run };
}

test('inspect explains folders that cannot branch', async t => {
  const plain = temp(t, 'plain');
  await assert.rejects(worktrees.inspect(plain), /not in a git repository/);
  await assert.rejects(worktrees.inspect(''), /Choose a local project/);
  const empty = temp(t, 'empty');
  await git(['init', '--quiet'], { cwd: empty });
  await assert.rejects(worktrees.inspect(empty), /no commits yet/);
});

test('a branch folder is separate, merges cleanly into the checked-out branch and can be removed', async t => {
  const { dir, run } = await repo(t);
  const profile = temp(t, 'profile');
  write(dir, 'b.txt', 'bee edited but not committed\n');
  const wt = await worktrees.create({ folder: path.join(dir, 'app'), profileDir: profile, title: 'Fix the thing!', uuid: 'u1' });
  assert.match(wt.branch, /^maxwell\/fix-the-thing-[0-9a-f]{6}$/);
  assert.equal(wt.baseBranch, 'main');
  assert.equal(wt.dirtyAtStart, 1);
  assert.equal(wt.folder, path.join(wt.path, 'app'));
  assert(worktrees.valid(wt));
  // The user's uncommitted edit is not copied to the branch.
  assert.equal(read(wt.path, 'b.txt'), 'bee\n');
  write(wt.folder, 'a.txt', 'one\nTWO\nthree\n');
  write(wt.folder, 'new.txt', 'new\n');
  let s = await worktrees.status(wt);
  assert.equal(s.commits, 0);
  assert.equal(s.uncommitted, 2);
  assert.deepEqual(s.files.sort(), ['app/a.txt', 'app/new.txt']);
  assert.equal(s.into, 'main');
  assert.equal(s.intoDirty, 1);
  // A dirty checkout refuses to merge and nothing changes.
  await assert.rejects(worktrees.merge(wt), /uncommitted changes/);
  assert.equal(read(dir, 'app/a.txt'), 'one\ntwo\nthree\n');
  await run(['checkout', '--', 'b.txt']);
  const merged = await worktrees.merge(wt, { message: 'Agent work' });
  assert.equal(merged.merged, true);
  assert.equal(merged.committed, true);
  assert.equal(merged.into, 'main');
  assert.equal(read(dir, 'app/a.txt'), 'one\nTWO\nthree\n');
  assert.equal(read(dir, 'app/new.txt'), 'new\n');
  assert.match(await run(['log', '-1', '--format=%s']), /^Merge maxwell\/fix-the-thing-/);
  s = await worktrees.status(wt);
  assert.equal(s.uncommitted, 0);
  assert.equal((await worktrees.merge(wt)).reason, 'Nothing new to merge.');
  await worktrees.remove(wt);
  assert(!fs.existsSync(wt.path));
  assert.match(await run(['branch', '--list', wt.branch]), /maxwell\//);
});

test('conflicts are reported without touching the project, and discard deletes the branch', async t => {
  const { dir, run } = await repo(t);
  const profile = temp(t, 'profile');
  const wt = await worktrees.create({ folder: dir, profileDir: profile, title: 'clash', uuid: 'u2' });
  write(wt.folder, 'b.txt', 'branch version\n');
  write(dir, 'b.txt', 'main version\n');
  await run(['commit', '--quiet', '-am', 'main change']);
  const head = (await run(['rev-parse', 'HEAD'])).trim();
  const result = await worktrees.merge(wt);
  assert.equal(result.merged, false);
  assert.deepEqual(result.conflicts, ['b.txt']);
  assert.equal((await run(['rev-parse', 'HEAD'])).trim(), head);
  assert.equal(read(dir, 'b.txt'), 'main version\n');
  assert.equal((await run(['status', '--porcelain'])).trim(), '');
  write(wt.folder, 'c.txt', 'more\n');
  await assert.rejects(worktrees.remove(wt), /uncommitted changes/);
  await worktrees.remove(wt, { deleteBranch: true, force: true });
  assert(!fs.existsSync(wt.path));
  assert.equal((await run(['branch', '--list', wt.branch])).trim(), '');
});

test('a chat on a branch sends its agent to the branch folder and other chats can edit the project meanwhile', async t => {
  const { dir, run } = await repo(t);
  const profile = fs.mkdtempDisposableSync(path.join(__dirname, 'relay-host-test-'));
  t.after(async () => {
    await git(['worktree', 'prune'], { cwd: dir }).catch(() => {});
    profile.remove();
  });
  const calls = [];
  const gate = Promise.withResolvers();
  const host = new Host({ dir: profile.path, readMeters: async () => ({}), push: () => {},
    vault: { isEncryptionAvailable: () => true, encryptString: s => Buffer.from(s).reverse(), decryptString: b => Buffer.from(b).reverse().toString('utf8') },
    dialog: { directory: async () => dir },
    cli: { discover: async () => ({ codex: { available: true }, claude: { available: true }, antigravity: { available: false } }),
      runCli: args => { calls.push(args); return calls.length === 1 ? gate.promise : Promise.resolve({ text: 'B' }); } },
    api: { checkApi: async () => ({ models: [] }), runApi: async () => ({ text: 'x' }) } });
  host.db.prefs.checkpoints = false;
  const cmd = host.command.bind(host);
  const send = async (text, uuid) => cmd('send', { text, uuid, signature: (await cmd('preview', { text, uuid })).signature });
  await cmd('scan');
  await cmd('folder');
  await cmd('edits', { allow: true });
  const a = host.db.active;
  assert.equal((await cmd('branchStatus', { uuid: a })).repo.branch, 'main');
  const created = await cmd('branchCreate', { uuid: a });
  const wt = created.worktree;
  assert.equal(created.view.chat.worktree.branch, wt.branch);
  const preview = await cmd('preview', { text: 'Edit', uuid: a });
  assert.match(preview.prompt, /works on the git branch "maxwell\//);
  assert.equal(preview.branch, wt.branch);
  const first = send('Edit on branch', a);
  await new Promise(r => setImmediate(r));
  assert.equal(calls[0].cwd, wt.folder);
  // A second chat can edit the main checkout while the branch chat runs.
  await cmd('new', { id: 'claude' });
  await cmd('folder');
  await cmd('edits', { uuid: host.db.active, level: 'edit' });
  await send('Edit main');
  assert.equal(calls[1].cwd, dir);
  gate.resolve({ text: 'A' });
  await first;
  await cmd('open', { uuid: a });
  await assert.rejects(cmd('delete'), /Merge, keep or discard/);
  await assert.rejects(cmd('folder', { clear: true }), /Merge, keep or discard/);
  write(wt.folder, 'agent.txt', 'from agent\n');
  const merged = await cmd('branchMerge', { uuid: a, message: 'agent' });
  assert.equal(merged.result.merged, true);
  assert.equal(read(dir, 'agent.txt'), 'from agent\n');
  await assert.rejects(cmd('branchDiscard', { uuid: a }), /Confirm/);
  const kept = await cmd('branchKeep', { uuid: a });
  assert.equal(kept.view.chat.worktree, undefined);
  assert(!fs.existsSync(wt.path));
  assert.equal((await cmd('preview', { text: 'x', uuid: a })).branch, undefined);
  assert.match(await run(['branch', '--list', wt.branch]), /maxwell\//);
});

test('undo snapshots work inside a branch folder', async t => {
  const { dir } = await repo(t);
  const profile = temp(t, 'profile');
  const checkpoints = require('../src/checkpoints.cjs');
  const wt = await worktrees.create({ folder: dir, profileDir: profile, title: 'undo', uuid: 'u3' });
  const cp = await checkpoints.before(wt.folder, profile, '0b6a3c9e-1f2d-4e5a-8b7c-9d0e1f2a3b4c', '11111111-2222-4333-8444-555555555555');
  write(wt.folder, 'b.txt', 'changed on branch\n');
  const saved = await checkpoints.after(cp);
  assert.equal(saved.files.length, 1);
  const diff = await checkpoints.diff(saved);
  assert.equal(diff.files[0].path, 'b.txt');
  await checkpoints.revert(saved, {});
  assert.equal(read(wt.folder, 'b.txt'), 'bee\n');
  assert.equal(read(dir, 'b.txt'), 'bee\n');
  await worktrees.remove(wt, { deleteBranch: true, force: true });
});

// 0.82.3: the Easy Swarm live check failed with git's "Author identity unknown" on a PC
// without a global git identity. Hide every identity the way that PC had none.
function noIdentity(t) {
  const keys = ['GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL', 'EMAIL', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM'];
  const saved = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  const empty = path.join(temp(t, 'noglobal'), 'gitconfig');
  fs.writeFileSync(empty, '');
  for (const k of keys.slice(0, 5)) delete process.env[k];
  Object.assign(process.env, { GIT_CONFIG_GLOBAL: empty, GIT_CONFIG_NOSYSTEM: '1' });
  t.after(() => { for (const k of keys) if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; });
}

test('a branch commit without a git identity says how to set one', async t => {
  const { dir, profile } = await setupIdentityRepo(t);
  noIdentity(t);
  await git(['config', 'user.useConfigOnly', 'true'], { cwd: dir });
  const wt = await worktrees.create({ folder: dir, profileDir: profile, title: 'No identity', uuid: 'u-id' });
  write(wt.path, 'new.txt', 'hi\n');
  await assert.rejects(worktrees.merge(wt, { message: 'Work' }), error => {
    assert.equal(error.code, 'GIT_IDENTITY');
    assert.match(error.message, /git config --global user\.name "Your Name"/);
    return true;
  });
});

test('a repository identity is enough for branch commits and merges (the Easy Swarm live check)', async t => {
  const { dir, profile } = await setupIdentityRepo(t);
  noIdentity(t);
  await git(['config', 'user.useConfigOnly', 'true'], { cwd: dir });
  await git(['config', 'user.name', 'Maxwell live check'], { cwd: dir });
  await git(['config', 'user.email', 'live-check@maxwell.invalid'], { cwd: dir });
  const wt = await worktrees.create({ folder: dir, profileDir: profile, title: 'Repo identity', uuid: 'u-id2' });
  write(wt.path, 'new.txt', 'hi\n');
  const merged = await worktrees.merge(wt, { message: 'Work' });
  assert.equal(merged.merged, true);
  assert.equal(read(dir, 'new.txt'), 'hi\n');
});

async function setupIdentityRepo(t) {
  const dir = temp(t, 'identity');
  const run = args => git(args, { cwd: dir });
  await run(['init', '--quiet', '-b', 'main']);
  await run(['config', 'core.autocrlf', 'false']);
  write(dir, 'README.md', '# x\n');
  await run(['add', '-A']);
  await run(['commit', '--quiet', '-m', 'Start']);
  return { dir, profile: temp(t, 'identity-profile') };
}
