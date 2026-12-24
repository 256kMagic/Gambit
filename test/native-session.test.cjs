'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const childProcess = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { runCli, invocation } = require('../src/cli.cjs');
const { assistedCli } = require('../src/extension-turn.cjs');
const { Host } = require('../src/host.cjs');
const { initial, restore } = require('../src/core.cjs');

const ID = '0b6a3c9e-1f2d-4e5a-8b7c-9d0e1f2a3b4c';
const OTHER = '11111111-2222-4333-8444-555555555555';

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

test('without a session every CLI stays ephemeral as before', () => {
  assert.ok(invocation('codex', 'hi', '', false).args.includes('--ephemeral'));
  assert.ok(invocation('claude', 'hi', '', false).args.includes('--no-session-persistence'));
  assert.ok(!invocation('antigravity', 'hi', '', false).args.includes('--conversation'));
});

test('new and resumed sessions use each CLI\'s own flags', () => {
  const codexNew = invocation('codex', 'hi', '', true, '', undefined, false, '', { mode: 'new' }).args;
  assert.ok(!codexNew.includes('--ephemeral') && codexNew.includes('exec') && !codexNew.includes('resume'));
  const codexResume = invocation('codex', 'hi', '', true, '', undefined, false, '', { mode: 'resume', id: ID }).args;
  // exec resume has no --sandbox. The top-level one must precede the subcommand.
  assert.ok(codexResume.indexOf('--sandbox') < codexResume.indexOf('exec'));
  assert.equal(codexResume[codexResume.indexOf('--sandbox') + 1], 'workspace-write');
  assert.deepEqual(codexResume.slice(codexResume.indexOf('exec'), codexResume.indexOf('exec') + 2), ['exec', 'resume']);
  assert.deepEqual(codexResume.slice(-2), [ID, '-']);
  assert.ok(!codexResume.includes('--color') && !codexResume.includes('--ephemeral'));

  const claudeNew = invocation('claude', 'hi', '', false, '', undefined, false, '', { mode: 'new', id: ID }).args;
  assert.equal(claudeNew[claudeNew.indexOf('--session-id') + 1], ID);
  assert.ok(!claudeNew.includes('--no-session-persistence'));
  const claudeResume = invocation('claude', 'hi', '', false, '', undefined, false, '', { mode: 'resume', id: ID }).args;
  assert.equal(claudeResume[claudeResume.indexOf('--resume') + 1], ID);

  const agy = invocation('antigravity', 'hi', '', false, '', 'project', false, '', { mode: 'resume', id: ID }).args;
  assert.equal(agy[agy.indexOf('--conversation') + 1], ID);
  // Access restrictions still apply on every resumed run.
  assert.ok(agy.includes('--settings') && agy.includes('plan'));
});

test('session IDs that are not UUIDs are rejected before reaching a command line', () => {
  for (const id of ['--dangerously-skip-permissions', '', 'abc', ID + ' x']) {
    assert.throws(() => invocation('claude', 'hi', '', false, '', undefined, false, '', { mode: 'resume', id }), /Invalid session/);
  }
  assert.throws(() => invocation('codex', 'hi', '', false, '', undefined, false, '', { mode: 'other' }), /Invalid session/);
});

test('runCli reports the session ID from Codex, Claude and Antigravity streams', async t => {
  const events = {
    codex: [{ type: 'thread.started', thread_id: ID }, { type: 'item.completed', item: { id: 'm', type: 'agent_message', text: 'ok' } },
      { type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } }],
    claude: [{ type: 'system', subtype: 'init', session_id: ID, model: 'claude-x' },
      { type: 'result', subtype: 'success', is_error: false, result: 'ok', session_id: ID, usage: { input_tokens: 1, output_tokens: 1 } }],
    antigravity: [{ event: 'init', conversation_id: ID }, { event: 'result', result: { conversation_id: ID, status: 'SUCCESS', response: 'ok' } }]
  };
  let current;
  installMock(t, child => child.stdin.on('finish', () => {
    for (const e of events[current]) child.send(e);
    child.stdout.end(); child.finish(0);
  }));
  for (const id of ['codex', 'claude', 'antigravity']) {
    current = id;
    const reply = await runCli({ id, prompt: 'hi', cwd: process.cwd(), session: { mode: 'new' } });
    assert.equal(reply.session, ID, id);
    // Without a session request, no ID is returned or kept.
    assert.equal((await runCli({ id, prompt: 'hi', cwd: process.cwd() })).session, undefined);
  }
});

test('a missing session is reported separately so the caller can rebuild', async t => {
  const stderr = {
    codex: 'Error: thread/resume: thread/resume failed: no rollout found for thread id ' + ID,
    claude: 'No conversation found with session ID: ' + ID,
    antigravity: 'error: conversation "' + ID + '" not found'
  };
  let current;
  installMock(t, child => child.stdin.on('finish', () => {
    child.stderr.write(stderr[current]);
    if (current === 'antigravity') child.send({ event: 'result', result: { status: 'ERROR', response: '', error: stderr[current] } });
    if (current === 'claude') child.send({ type: 'result', subtype: 'error_during_execution', is_error: true });
    child.stdout.end(); child.stderr.end(); child.finish(1);
  }));
  for (const id of ['codex', 'claude', 'antigravity']) {
    current = id;
    await assert.rejects(runCli({ id, prompt: 'hi', cwd: process.cwd(), session: { mode: 'resume', id: ID } }), { code: 'SESSION_MISSING' });
    // The same text from a fresh run is an ordinary failure.
    await assert.rejects(runCli({ id, prompt: 'hi', cwd: process.cwd() }), e => e.code !== 'SESSION_MISSING');
  }
  // A conversation from the Antigravity desktop app is not in the CLI's store (0.84.1).
  current = 'antigravity';
  stderr.antigravity = 'Print mode: SendUserMessage failed: not_found: trajectory not found: ' + ID + ': not found';
  await assert.rejects(runCli({ id: 'antigravity', prompt: 'hi', cwd: process.cwd(), session: { mode: 'resume', id: ID } }), { code: 'SESSION_MISSING' });
});

test('reviewed tool rounds resume the session and send only the new result', async () => {
  const sent = [];
  let round = 0;
  const send = async opts => {
    sent.push({ prompt: opts.prompt, session: opts.session });
    const tag = /"(gambit_[a-f0-9]+)"/.exec(sent[0].prompt)[1];
    return round++ < 2 ? { text: JSON.stringify({ [tag]: { name: 't', arguments: {} } }), session: ID } : { text: 'done', session: ID };
  };
  const toolbox = { tools: [{ name: 't' }], singleUse: false, call: async () => ({ ok: true }) };
  const reply = await assistedCli(send, { prompt: 'Original request', signal: new AbortController().signal, session: { mode: 'new' } }, toolbox);
  assert.equal(reply.session, ID);
  assert.deepEqual(sent[0].session, { mode: 'new' });
  assert.match(sent[0].prompt, /Original request/);
  for (const later of sent.slice(1)) {
    assert.deepEqual(later.session, { mode: 'resume', id: ID });
    assert.doesNotMatch(later.prompt, /Original request|Available tools/);
    assert.match(later.prompt, /Maxwell already executed this reviewed tool/);
  }
});

function makeHost(t, runCli) {
  const tmp = fs.mkdtempDisposableSync(path.join(__dirname, 'gambit-native-'));
  t.after(() => tmp.remove());
  const vault = { isEncryptionAvailable: () => true,
    encryptString: s => Buffer.from(s).reverse(), decryptString: b => Buffer.from(b).reverse().toString('utf8') };
  return new Host({
    dir: tmp.path, vault, dialog: { directory: async () => tmp.path },
    cli: { discover: async () => ({ codex: { available: true }, claude: { available: true }, antigravity: { available: true } }), runCli },
    api: { checkApi: async () => ({ models: [] }), runApi: async () => ({ text: '' }) },
    readMeters: async () => ({}), push: () => {}
  });
}
async function send(host, text) {
  const p = await host.command('preview', { text });
  await host.command('send', { text, signature: p.signature });
  return p;
}

test('the same assistant resumes its session with only the new message, and any divergence rebuilds', async t => {
  const calls = [];
  const host = makeHost(t, async req => {
    calls.push(req);
    return { text: 'Answer ' + calls.length, session: req.session?.mode === 'resume' ? req.session.id : req.session?.id || OTHER };
  });
  await host.command('scan');
  await host.command('switch', { id: 'claude' });
  await host.command('folder');

  // Turned off: nothing is resumed or kept on disk by the CLI.
  host.db.prefs.nativeSessions = false;
  await send(host, 'First');
  assert.equal(calls[0].session, undefined);
  assert.equal(host.db.threads[0].native, undefined);

  // On by default when the setting has never been saved.
  delete host.db.prefs.nativeSessions;
  await send(host, 'Second');
  assert.equal(calls[1].session.mode, 'new');
  assert.match(calls[1].prompt, /Conversation so far[\s\S]*First/);
  const sid = calls[1].session.id;
  assert.equal(host.db.threads[0].native.session, sid);

  const p = await send(host, 'Third');
  assert.equal(p.native.resume, sid);
  assert.deepEqual(calls[2].session, { mode: 'resume', id: sid });
  assert.equal(calls[2].prompt, 'Third');

  // A turn from another provider means the CLI session is out of date.
  await host.command('switch', { id: 'codex' });
  await send(host, 'Codex turn');
  await host.command('switch', { id: 'claude' });
  await send(host, 'Back to Claude');
  assert.equal(calls[4].session.mode, 'new');
  assert.match(calls[4].prompt, /Codex turn/);

  // Changing pinned notes also rebuilds.
  await send(host, 'Resumed again');
  assert.equal(calls[5].session.mode, 'resume');
  host.db.threads[0].notes = 'New pinned note';
  await send(host, 'After notes');
  assert.equal(calls[6].session.mode, 'new');
});

test('a failed reply drops the session, and a missing one falls back to the full conversation', async t => {
  const calls = [];
  let fail = '';
  const host = makeHost(t, async req => {
    calls.push(req);
    if (fail === 'missing' && req.session?.mode === 'resume') throw Object.assign(new Error('gone'), { code: 'SESSION_MISSING' });
    if (fail === 'error') { fail = ''; throw new Error('boom'); }
    return { text: 'ok', session: req.session.id || ID };
  });
  await host.command('scan');
  await host.command('switch', { id: 'claude' });
  await host.command('folder');
  host.db.prefs.nativeSessions = true;
  await send(host, 'One');
  assert.ok(host.db.threads[0].native);
  fail = 'error';
  await send(host, 'Two');
  assert.equal(host.db.threads[0].native, undefined);

  await send(host, 'Three');
  fail = 'missing';
  const before = calls.length;
  await send(host, 'Four');
  assert.equal(calls.length, before + 2);
  assert.equal(calls[before].prompt, 'Four');
  assert.equal(calls[before + 1].session.mode, 'new');
  assert.match(calls[before + 1].prompt, /Conversation so far[\s\S]*Three[\s\S]*Current request from the user\nFour/);
  assert.equal(host.db.threads[0].turns.at(-1).question, 'Four');
  assert.ok(host.db.threads[0].native);
});

test('profile restore drops malformed session records and settings', () => {
  const db = initial();
  db.prefs.nativeSessions = 'yes';
  db.threads[0].native = { provider: 'claude', session: '--resume', key: 'k', turns: 0, at: 1 };
  restore(db);
  assert.equal(db.prefs.nativeSessions, undefined);
  assert.equal(db.threads[0].native, undefined);
  const ok = initial();
  ok.threads[0].native = { provider: 'codex', session: ID, key: 'k', turns: 0, at: 1 };
  assert.ok(restore(ok).threads[0].native);
});
