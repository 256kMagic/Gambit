'use strict';
// 0.85 · Extra folders beside a chat's project, and Antigravity's "Ask before each command".
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const folders = require('../src/folders.cjs');
const options = require('../src/agent-options.cjs');
const { invocation } = require('../src/cli.cjs');

const env = { SystemRoot: 'C:\\Windows', ProgramFiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'C:\\Program Files (x86)', ProgramData: 'C:\\ProgramData',
  APPDATA: 'C:\\Users\\Ann\\AppData\\Roaming', LOCALAPPDATA: 'C:\\Users\\Ann\\AppData\\Local' };
const home = 'C:\\Users\\Ann';
const exists = () => true;
const opts = { env, home, exists };

// Real folders for the CLI paths, which check without injected options. The temporary
// folder sits under AppData, so for this test AppData and the profile point elsewhere.
function realFolders(t, n = 2) {
  const saved = Object.fromEntries(['APPDATA', 'LOCALAPPDATA'].map(k => [k, process.env[k]]));
  process.env.APPDATA = process.env.LOCALAPPDATA = 'Z:\\nowhere-appdata';
  t.mock.method(os, 'homedir', () => 'Z:\\nowhere-home');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maxwell-extra-'));
  t.after(() => {
    for (const [k, v] of Object.entries(saved)) if (v == null) delete process.env[k]; else process.env[k] = v;
    fs.rmSync(root, { recursive: true, force: true });
  });
  return Array.from({ length: n }, (_, i) => { const d = path.join(root, 'repo' + i); fs.mkdirSync(d); return d; });
}

test('protected and invalid folders are refused with a reason', { skip: process.platform !== 'win32' }, () => {
  for (const dir of ['C:\\', 'D:\\', home, 'C:\\Windows\\System32', 'C:\\Program Files\\Git', 'C:\\ProgramData\\x',
    'C:\\Users\\Ann\\AppData\\Roaming\\Maxwell', 'C:\\Users\\Ann\\AppData', '\\\\server\\share\\x', 'relative\\x', '', null, 7, 'C:\\a\0b'])
    assert.ok(folders.refusal(dir, opts), 'refused: ' + dir);
  assert.equal(folders.refusal('C:\\Users\\Ann\\Projects\\merlin', opts), '');
  assert.equal(folders.refusal('D:\\work\\repo', opts), '');
  assert.match(folders.refusal('C:\\Users\\Ann\\Gone', { ...opts, exists: () => false }), /no longer exists/);
  assert.match(folders.refusal(home, opts), /whole user folder/);
  assert.match(folders.refusal('C:\\', opts), /whole drive/);
});

test('usable folders: valid, existing, outside the project, no repeats, at most eight', { skip: process.platform !== 'win32' }, () => {
  const project = 'C:\\Users\\Ann\\Projects\\app';
  const list = ['C:\\Users\\Ann\\Projects\\lib', 'c:\\users\\ann\\projects\\LIB\\', project + '\\src', 'C:\\Windows', 'D:\\deploy'];
  assert.deepEqual(folders.usable(list, project, opts), ['C:\\Users\\Ann\\Projects\\lib', 'D:\\deploy']);
  const many = Array.from({ length: 12 }, (_, i) => 'D:\\r' + i);
  assert.equal(folders.usable(many, project, opts).length, folders.MAX);
  assert.deepEqual(folders.usable('D:\\x', project, opts), []);
  assert.deepEqual(folders.usable(['D:\\x'], '', opts), []);
});

test('saving a chat’s folders explains each refusal, and an empty list clears them', { skip: process.platform !== 'win32' }, () => {
  const chat = { folder: 'C:\\Users\\Ann\\Projects\\app' };
  assert.deepEqual(folders.save(chat, ['D:\\deploy'], opts), ['D:\\deploy']);
  assert.deepEqual(chat.folders, ['D:\\deploy']);
  assert.throws(() => folders.save(chat, ['D:\\deploy', 'd:\\Deploy'], opts), /already added/);
  assert.throws(() => folders.save(chat, ['C:\\Users\\Ann\\Projects\\app\\src'], opts), /already part of the chat’s project/);
  assert.throws(() => folders.save(chat, ['C:\\Windows'], opts), /Windows, program or app-settings/);
  assert.throws(() => folders.save(chat, Array.from({ length: 9 }, (_, i) => 'D:\\r' + i), opts), /up to 8/);
  assert.throws(() => folders.save({}, ['D:\\deploy'], opts), /project folder/);
  assert.deepEqual(chat.folders, ['D:\\deploy'], 'a refused save changes nothing');
  assert.deepEqual(folders.save(chat, [], opts), []);
  assert.equal(chat.folders, undefined);
  assert.deepEqual(folders.save({}, [], opts), [], 'removing the last folder works without a project');
});

test('within, scope and flags', { skip: process.platform !== 'win32' }, () => {
  const cwd = 'C:\\p\\app', extras = ['D:\\deploy'];
  assert.equal(folders.within(cwd, extras, 'src\\a.js'), true);
  assert.equal(folders.within(cwd, extras, 'D:\\deploy\\x\\y.json'), true);
  assert.equal(folders.within(cwd, extras, 'D:\\deployment\\y.json'), false, 'a sibling with the same prefix is outside');
  assert.equal(folders.within(cwd, extras, 'C:\\p\\other\\a.js'), false);
  assert.match(folders.scope(extras), /this project and these extra folders the user added: "D:\\\\deploy"/);
  assert.equal(folders.scope([]), 'Limit local file access to this project. Never inspect parent directories, user profiles or global configuration.');
  for (const id of ['codex', 'claude', 'antigravity', 'grok']) assert.deepEqual(folders.args(id, extras), ['--add-dir', 'D:\\deploy']);
  assert.deepEqual(folders.args('opencode', extras), [], 'OpenCode gets its folders over ACP');
  assert.deepEqual(folders.args('claude', []), []);
});

const run = (id, level, native = {}) => {
  const edits = level !== 'read', full = level === 'full';
  const n = { ...options.effective(id, {}, { edits, full }), ...native };
  return invocation(id, 'Do it', '', n.edits, '', id === 'antigravity' ? 'project' : undefined, n.full, '', undefined, [], [], n).args;
};

test('each CLI gets --add-dir for the extra folders; Codex only when it may write', () => {
  const extras = ['D:\\deploy', 'E:\\lib'];
  const pairs = args => args.flatMap((a, i) => a === '--add-dir' ? [args[i + 1]] : []);
  for (const id of ['claude', 'antigravity', 'grok']) {
    assert.deepEqual(pairs(run(id, 'edit', { folders: extras })), extras, id);
    assert.deepEqual(pairs(run(id, 'read', { folders: extras })), extras, id + ' read only still reads there');
    assert.deepEqual(pairs(run(id, 'edit')), [], id + ' without folders');
  }
  const codex = run('codex', 'edit', { folders: extras });
  assert.deepEqual(pairs(codex), extras);
  assert.ok(codex.indexOf('--add-dir') < codex.indexOf('exec'), 'Codex takes --add-dir as a top-level option');
  assert.deepEqual(pairs(run('codex', 'read', { folders: extras })), [], 'read-only Codex needs no writable folders');
  const claude = run('claude', 'full', { folders: extras });
  assert.equal(claude[claude.indexOf('--restricted') + 1], '--add-dir', 'Claude stays restricted, to the project and the added folders');
});

test('Antigravity print mode names the extra folders instead of forbidding them', () => {
  const edits = options.effective('antigravity', {}, { edits: true, full: true });
  const r = invocation('antigravity', 'Deploy', '', edits.edits, '', 'project', edits.full, 'Deploy', undefined, [], [], { ...edits, folders: ['D:\\deploy'] });
  const sent = JSON.parse(r.input).message.content;
  assert.match(sent, /this project and these extra folders the user added: "D:\\\\deploy"/);
  assert.doesNotMatch(sent, /Limit local file access to this project\. Never/);
  const plain = invocation('antigravity', 'Deploy', '', edits.edits, '', 'project', edits.full, 'Deploy', undefined, [], [], edits);
  assert.match(JSON.parse(plain.input).message.content, /Limit local file access to this project\. Never inspect parent directories/);
});

test('runCli checks the folders again: missing, protected and project folders are dropped', async t => {
  const [good] = realFolders(t, 1);
  let seen;
  const childProcess = require('node:child_process');
  t.mock.method(childProcess, 'spawn', (exe, args) => { seen = args; throw Object.assign(Error('stop here'), { code: 'TEST_STOP' }); });
  const old = process.env.RELAY_CLAUDE_PATH;
  process.env.RELAY_CLAUDE_PATH = process.execPath;
  t.after(() => { if (old == null) delete process.env.RELAY_CLAUDE_PATH; else process.env.RELAY_CLAUDE_PATH = old; });
  const { runCli } = require('../src/cli.cjs');
  await runCli({ id: 'claude', prompt: 'Hi', cwd: process.cwd(), allowEdits: true, accessLevel: 'edit',
    folders: [good, path.join(good, 'missing'), 'C:\\Windows', path.join(process.cwd(), 'src')] }).catch(() => {});
  assert.ok(seen, 'Claude was started');
  assert.deepEqual(seen.flatMap((a, i) => a === '--add-dir' ? [seen[i + 1]] : []), [good]);
});

test('Ask before each command is Antigravity’s, and only at Full access', () => {
  assert.deepEqual(options.normalize('antigravity', { askCommands: true }), { askCommands: true });
  assert.deepEqual(options.normalize('claude', { askCommands: true }), {});
  assert.equal(options.effective('antigravity', { askCommands: true }, { edits: true, full: true }).askCommands, true);
  assert.equal(options.effective('antigravity', { askCommands: true }, { edits: true, full: false }).askCommands, false);
  assert.equal(options.effective('antigravity', { askCommands: true, plan: true }, { edits: true, full: true }).askCommands, false, 'Plan mode still runs read only');
  assert.equal('askCommands' in options.effective('codex', {}, { edits: true, full: true }), false);
});
