'use strict';
// Platform parity phase 12 (0.61): Codex Cloud changes brought into the project with review
// and Undo. `codex cloud diff` is simulated; git runs for real in temporary repositories.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const changes = require('../src/cloud-changes.cjs');
const { git } = require('../src/checkpoints.cjs');

const DIFF = [
  'diff --git a/src/app.js b/src/app.js', 'index 1111111..2222222 100644', '--- a/src/app.js', '+++ b/src/app.js',
  '@@ -1,2 +1,2 @@', ' const a = 1;', '-const b = 2;', '+const b = 3;',
  'diff --git a/docs/new.md b/docs/new.md', 'new file mode 100644', 'index 0000000..3333333', '--- /dev/null', '+++ b/docs/new.md',
  '@@ -0,0 +1,2 @@', '+# New', '+Added in the cloud.',
  'diff --git a/old.txt b/old.txt', 'deleted file mode 100644', 'index 4444444..0000000', '--- a/old.txt', '+++ /dev/null',
  '@@ -1 +0,0 @@', '-gone', ''].join('\n');

function repo(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maxwell-cloud-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const run = (...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'core.autocrlf=false', ...args], { cwd: dir, stdio: 'pipe' });
  run('init', '-q');
  // Line endings follow the repository's own setting, as a checkout would; fix it for the test.
  run('config', 'core.autocrlf', 'false');
  for (const [name, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), text); }
  run('add', '-A');
  run('commit', '-q', '-m', 'start');
  return dir;
}
const START = { 'src/app.js': 'const a = 1;\nconst b = 2;\n', 'old.txt': 'gone\n' };

test('a task is an ID or its chatgpt.com link, nothing else', () => {
  assert.equal(changes.task('task_e_68a1b2c3d4'), 'task_e_68a1b2c3d4');
  assert.equal(changes.task(' https://chatgpt.com/codex/tasks/task_e_68a1b2c3d4?tab=diff '), 'task_e_68a1b2c3d4');
  for (const bad of ['', 'abc', '--help', 'task id', 'https://evil.example/codex/tasks/task_e_68a1b2c3d4', 'https://chatgpt.com/codex/tasks/../x', 7]) {
    assert.throws(() => changes.task(bad), /Codex Cloud task/, String(bad));
  }
});

test('the diff is listed per file, and unsafe or empty diffs are refused', () => {
  const found = changes.parse('\x1b[32m' + DIFF.replace(/\n/g, '\r\n') + '\x1b[0m');
  assert.deepEqual(found.files, [
    { path: 'src/app.js', added: 1, removed: 1, status: 'modified', binary: false },
    { path: 'docs/new.md', added: 2, removed: 0, status: 'added', binary: false },
    { path: 'old.txt', added: 0, removed: 1, status: 'deleted', binary: false }]);
  assert.equal(found.added, 3);
  assert.equal(found.removed, 2);
  assert.match(found.digest, /^[0-9a-f]{64}$/);
  assert.doesNotMatch(found.patch, /\r|\x1b/);
  const one = (a, b = a, extra = []) => ['diff --git a/' + a + ' b/' + b, ...extra, '--- a/' + a, '+++ b/' + b, '@@ -1 +1 @@', '-x', '+y', ''].join('\n');
  for (const [diff, why] of [
    [one('../outside.txt'), /outside the project/], [one('/etc/passwd'), /outside the project/], [one('C:/Windows/x'), /outside the project/],
    [one('.git/config'), /inside \.git/], [one('src/.GIT/hooks/pre-commit'), /inside \.git/], [one('a\\b.txt'), /outside the project/],
    [one('link', 'link', ['new file mode 120000']), /symbolic link or submodule/], [one('vendor/lib', 'vendor/lib', ['new mode 160000']), /symbolic link or submodule/],
    [one('a.txt', 'b.txt', ['rename from a.txt', 'rename to ../b.txt']), /outside the project/],
    ['diff --git a/x b/x\n--- a/x\n+++ b/../../x\n@@ -1 +1 @@\n-a\n+b\n', /outside the project/]
  ]) assert.throws(() => changes.parse(diff), why, diff.split('\n')[0]);
  assert.throws(() => changes.parse(''), /no code changes/);
  assert.throws(() => changes.parse('No changes for this task.\n'), /no code changes/);
  assert.throws(() => changes.parse('diff --git a/x b/x\n' + '+'.repeat(changes.MAX_PATCH)), /larger than 4 MB/);
});

test('codex cloud diff runs for the task, and its errors stay short', async () => {
  const runs = [];
  const cli = { execute: async o => { runs.push(o); o.onChunk(DIFF.slice(0, 40)); o.onChunk(DIFF.slice(40)); return o.finish(0, ''); } };
  const found = await changes.fetchDiff({ cli, cwd: os.tmpdir(), id: 'task_e_68a1b2c3d4' });
  assert.equal(found.files.length, 3);
  assert.deepEqual(runs[0].args, ['cloud', 'diff', 'task_e_68a1b2c3d4']);
  assert.equal(runs[0].id, 'codex');
  assert.equal(runs[0].input, '');
  const failing = { execute: async o => o.finish(1, '\x1b[31mError: task not found: task_e_68a1b2c3d4\x1b[0m\n') };
  await assert.rejects(changes.fetchDiff({ cli: failing, cwd: os.tmpdir(), id: 'task_e_68a1b2c3d4' }), /^Error: Codex Cloud: task not found: task_e_68a1b2c3d4$/);
});

test('git apply changes the files, and a diff that does not fit leaves the folder untouched', async t => {
  const dir = repo(t, START);
  const found = changes.parse(DIFF);
  await changes.apply({ folder: dir, patch: found.patch, files: found.files, git });
  assert.equal(fs.readFileSync(path.join(dir, 'src/app.js'), 'utf8'), 'const a = 1;\nconst b = 3;\n');
  assert.equal(fs.readFileSync(path.join(dir, 'docs/new.md'), 'utf8'), '# New\nAdded in the cloud.\n');
  assert.equal(fs.existsSync(path.join(dir, 'old.txt')), false);
  // Applying again no longer fits: nothing changes and the message says what to do.
  await assert.rejects(changes.apply({ folder: dir, patch: found.patch, files: found.files, git }), /do not apply to the files in this project/);
  assert.equal(fs.readFileSync(path.join(dir, 'src/app.js'), 'utf8'), 'const a = 1;\nconst b = 3;\n');
});

test('in a subfolder project, every changed file must be inside that folder', async t => {
  const dir = repo(t, { 'web/src/app.js': 'const a = 1;\nconst b = 2;\n', 'server/main.py': 'x = 1\n' });
  const inside = changes.parse(DIFF.split('diff --git a/docs')[0].replace(/src\/app\.js/g, 'web/src/app.js'));
  await changes.apply({ folder: path.join(dir, 'web'), patch: inside.patch, files: inside.files, git });
  assert.match(fs.readFileSync(path.join(dir, 'web/src/app.js'), 'utf8'), /b = 3/);
  const outside = changes.parse('diff --git a/server/main.py b/server/main.py\n--- a/server/main.py\n+++ b/server/main.py\n@@ -1 +1 @@\n-x = 1\n+x = 2\n');
  await assert.rejects(changes.apply({ folder: path.join(dir, 'web'), patch: outside.patch, files: outside.files, git }), /outside this project folder/);
  assert.equal(fs.readFileSync(path.join(dir, 'server/main.py'), 'utf8'), 'x = 1\n');
});

test('through the host: look, apply only what was shown, record a turn and undo it', async t => {
  const dir = repo(t, START);
  const profile = fs.mkdtempDisposableSync(path.join(__dirname, 'relay-host-test-'));
  t.after(() => profile.remove());
  const { Host } = require('../src/host.cjs');
  const vault = { isEncryptionAvailable: () => true, encryptString: s => Buffer.from(s).reverse(), decryptString: b => Buffer.from(b).reverse().toString('utf8') };
  const host = new Host({ dir: profile.path, vault, dialog: { directory: async () => dir }, readMeters: async () => ({}), push: () => {},
    cli: { discover: async () => ({ codex: { available: true } }), runCli: async () => ({ text: 'ok' }) }, api: { checkApi: async () => ({ models: [] }), runApi: async () => ({ text: 'ok' }) } });
  const runs = [];
  let diff = DIFF;
  host.cli.execute = async o => { runs.push(o); o.onChunk(diff); return o.finish(0, ''); };
  const cmd = host.command.bind(host);
  await cmd('scan');
  await cmd('switch', { id: 'codex' });
  await cmd('folder');
  const uuid = host.db.active;
  // Only in a Codex chat with a folder.
  await assert.rejects(cmd('applyCloudChanges', { uuid, task: 'task_e_68a1b2c3d4', digest: 'x' }), /Look at the changes again/);
  const shown = await cmd('cloudChanges', { uuid, task: 'https://chatgpt.com/codex/tasks/task_e_68a1b2c3d4' });
  assert.equal(shown.task, 'task_e_68a1b2c3d4');
  assert.deepEqual(shown.files.map(f => f.path), ['src/app.js', 'docs/new.md', 'old.txt']);
  assert.equal(runs[0].cwd, dir);
  assert.equal(fs.readFileSync(path.join(dir, 'src/app.js'), 'utf8'), START['src/app.js'], 'looking changes nothing');
  await assert.rejects(cmd('applyCloudChanges', { uuid, task: 'task_e_68a1b2c3d4', digest: '0'.repeat(64) }), /Look at the changes again/);
  // A different diff than the one shown cannot be applied with the old digest.
  const again = await cmd('cloudChanges', { uuid, task: 'task_e_68a1b2c3d4' });
  const view = await cmd('applyCloudChanges', { uuid, task: 'task_e_68a1b2c3d4', digest: again.digest });
  assert.equal(fs.readFileSync(path.join(dir, 'src/app.js'), 'utf8'), 'const a = 1;\nconst b = 3;\n');
  const turn = view.chat.turns.at(-1);
  assert.equal(turn.id, 'codex');
  assert.equal(turn.cloudTask, 'task_e_68a1b2c3d4');
  assert.match(turn.answer, /^Applied the changes from Codex Cloud task `task_e_68a1b2c3d4` to this project: 3 files, \+3 −2\./);
  assert.ok(turn.checkpoint?.files?.length >= 3);
  // The digest is single-use.
  await assert.rejects(cmd('applyCloudChanges', { uuid, task: 'task_e_68a1b2c3d4', digest: again.digest }), /Look at the changes again/);
  // Undo restores the folder as for any reply.
  await cmd('checkpointRevert', { uuid, turn: view.chat.turns.length - 1 });
  assert.equal(fs.readFileSync(path.join(dir, 'src/app.js'), 'utf8'), START['src/app.js']);
  assert.equal(fs.readFileSync(path.join(dir, 'old.txt'), 'utf8'), 'gone\n');
  assert.equal(fs.existsSync(path.join(dir, 'docs/new.md')), false);
  // Other assistants cannot use it.
  await cmd('switch', { id: 'claude' });
  await assert.rejects(cmd('cloudChanges', { uuid, task: 'task_e_68a1b2c3d4' }), /Open a Codex chat/);
  diff = '';
});
