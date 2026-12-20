'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const childProcess = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { runCli, mergeActivity, missingFlags } = require('../src/cli.cjs');
const { assistedCli } = require('../src/extension-turn.cjs');
const { Host } = require('../src/host.cjs');
const { thread, packet } = require('../src/core.cjs');

const cwd = process.cwd();
const outside = path.resolve(cwd, '..', 'elsewhere.txt');

function installMock(t, onStart) {
  for (const key of ['RELAY_CODEX_PATH', 'RELAY_CLAUDE_PATH', 'RELAY_AGY_PATH']) {
    const old = process.env[key];
    t.after(() => { if (old == null) delete process.env[key]; else process.env[key] = old; });
    process.env[key] = process.execPath;
  }
  t.mock.method(childProcess, 'spawn', (exe, args) => {
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(),
      pid: 123456, exitCode: null, kill() {},
      send(event) { this.stdout.write(JSON.stringify(event) + '\n'); },
      finish(code = 0) { this.exitCode = code; this.emit('close', code); }
    });
    if (path.basename(exe).toLowerCase() !== 'taskkill.exe') onStart(child, args);
    return child;
  });
}

test('Codex activity keeps project-relative edited files and counts, never commands', async t => {
  installMock(t, child => child.stdin.on('finish', () => {
    child.send({ type: 'item.completed', item: { id: 'c1', type: 'command_execution', command: 'secret-cmd', exit_code: 0 } });
    child.send({ type: 'item.completed', item: { id: 'c1', type: 'command_execution', command: 'secret-cmd', exit_code: 0 } });
    child.send({ type: 'item.completed', item: { id: 'f1', type: 'file_change', changes: [
      { path: path.join(cwd, 'src', 'a.js'), kind: 'update' }, { path: 'b.md', kind: 'add' }, { path: outside, kind: 'update' }] } });
    child.send({ type: 'item.completed', item: { type: 'agent_message', text: 'Done' } });
    child.send({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } });
    child.finish();
  }));
  const result = await runCli({ id: 'codex', prompt: 'x', cwd, allowEdits: true, accessLevel: 'edit' });
  assert.deepEqual(result.activity, { edits: 3, commands: 1, reads: 0, searches: 0, files: ['b.md', 'src/a.js'] });
  assert.equal(JSON.stringify(result).includes('secret-cmd'), false);
});

test('Claude activity includes subagent edits once per tool call and survives a failure', async t => {
  installMock(t, child => child.stdin.on('finish', () => {
    const edit = { type: 'tool_use', id: 't1', name: 'Edit', input: { file_path: path.join(cwd, 'x.js'), old_string: 's', new_string: 'n' } };
    child.send({ type: 'assistant', message: { content: [edit, { type: 'tool_use', id: 't2', name: 'Read', input: { file_path: 'y.js' } }] } });
    child.send({ type: 'assistant', message: { content: [edit] } });
    child.send({ type: 'assistant', parent_tool_use_id: 'p', message: { content: [{ type: 'tool_use', id: 't3', name: 'Write', input: { file_path: 'sub/z.js' } }] } });
    child.send({ type: 'result', subtype: 'error_during_execution', is_error: true, result: 'boom' });
    child.finish(1);
  }));
  const error = await runCli({ id: 'claude', prompt: 'x', cwd, allowEdits: true, accessLevel: 'edit' }).catch(e => e);
  assert.ok(error instanceof Error);
  assert.deepEqual(error.activity, { edits: 2, commands: 0, reads: 1, searches: 0, files: ['sub/z.js', 'x.js'] });
});

test('handoffs name the files and commands from earlier turns', () => {
  const chat = thread('claude');
  chat.turns.push({ id: 'codex', at: 1, question: 'Fix it', answer: 'Fixed',
    activity: { edits: 2, commands: 3, reads: 0, searches: 0, files: ['src/a.js', 'b.md'] } });
  const p = packet(chat, 'Continue');
  assert.match(p.prompt, /\[Work done in the project\] Files changed: src\/a\.js, b\.md\. Commands run: 3/);
  assert.match(p.messages[1].content, /Files changed: src\/a\.js, b\.md/);
});

test('reviewed tool loops allow more than four calls and merge activity across rounds', async () => {
  let round = 0, calls = 0;
  const send = async opts => {
    round++;
    const tag = opts.prompt.match(/gambit_[a-f0-9]{32}/)[0];
    const activity = { edits: 1, commands: 0, reads: 0, searches: 0, files: ['f' + round + '.js'] };
    if (round <= 6) return { text: JSON.stringify({ [tag]: { name: 'tool', arguments: {} } }), activity };
    return { text: 'All done', activity };
  };
  const toolbox = { tools: [{ name: 'tool' }], singleUse: false, call: async () => { calls++; return { ok: true }; } };
  const reply = await assistedCli(send, { prompt: 'p', signal: new AbortController().signal }, toolbox);
  assert.equal(reply.text, 'All done');
  assert.equal(calls, 6);
  assert.equal(reply.activity.edits, 7);
  assert.equal(reply.activity.files.length, 7);
  assert.equal(mergeActivity(undefined, reply.activity), reply.activity);
});

test('compatibility check finds flags missing from help text without partial matches', () => {
  const help = '  --json           JSON lines\n  -s, --sandbox <mode>\n  --json-schema <s>';
  assert.deepEqual(missingFlags(help, ['--json', '--sandbox', '--color', '--json-schema', '--js']), ['--color', '--js']);
});

test('Claude Project edits can request reviewed commands and replies keep their activity', async t => {
  const tmp = fs.mkdtempDisposableSync(path.join(__dirname, 'gambit-act-'));
  t.after(() => tmp.remove());
  const vault = { isEncryptionAvailable: () => true,
    encryptString: s => Buffer.from(s).reverse(), decryptString: b => Buffer.from(b).reverse().toString('utf8') };
  const activity = { edits: 1, commands: 0, reads: 2, searches: 0, files: ['a.js'] };
  const host = new Host({
    dir: tmp.path, vault, dialog: { directory: async () => tmp.path },
    cli: { discover: async () => ({ codex: { available: true }, claude: { available: true }, antigravity: { available: true } }),
      runCli: async () => ({ text: 'Edited', activity }) },
    api: { checkApi: async () => ({ models: [] }), runApi: async () => ({ text: '' }) },
    readMeters: async () => ({}), push: () => {}
  });
  // The fixture folder is inside Nyquest Maxwell's own repository. Undo snapshots have their own tests.
  host.db.prefs.checkpoints = false;
  await host.command('scan');
  await host.command('switch', { id: 'claude' });
  await host.command('folder');
  await host.command('edits', { allow: true });
  assert.equal((await host.command('preview', { text: 'Run tests' })).commandReview, false);
  await host.command('reviewCommands', { enabled: true });
  const p = await host.command('preview', { text: 'Run tests' });
  assert.equal(p.commandReview, true);
  const done = await host.command('send', { text: 'Run tests', signature: p.signature });
  assert.deepEqual(done.chat.turns[0].activity, activity);
});
