'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Host } = require('../src/host.cjs');
const { initial, thread, packet, contextCaps } = require('../src/core.cjs');
const { runApi, apiEfforts, validateTool } = require('../src/api.cjs');
const { assistedCli, parseToolRequest } = require('../src/extension-turn.cjs');
const { Diagnostics, classifyFailure } = require('../src/diagnostics.cjs');
const { COMMAND_TOOL, validateCommandArgs, trimIncompleteUtf8, runApprovedCommand, mergeToolboxes } = require('../src/command-review.cjs');

function makeHost(t) {
  const tmp = fs.mkdtempDisposableSync(path.join(__dirname, 'gambit-imp-'));
  t.after(() => {
    assert.equal(path.dirname(tmp.path), __dirname);
    tmp.remove();
  });
  let saves = 0;
  const vault = {
    isEncryptionAvailable: () => true,
    encryptString: s => { saves++; return Buffer.from(s).reverse(); },
    decryptString: b => Buffer.from(b).reverse().toString('utf8')
  };
  const calls = [];
  const dialog = { directory: async () => tmp.path, files: async () => [], exportFile: async s => s };
  const backend = { reply: async ({ id }) => ({ text: 'Reply from ' + id, usage: { input: 5, output: 3 } }) };
  const run = args => { calls.push(args); return backend.reply(args); };
  const events = [];
  const host = new Host({
    dir: tmp.path, vault, dialog,
    cli: { discover: async () => ({ codex: { available: true }, claude: { available: true }, antigravity: { available: true } }), runCli: run },
    api: { checkApi: async () => ({ models: ['gpt-6.4-astra'] }), runApi: run },
    readMeters: async () => ({}),
    push: (name, data) => events.push([name, structuredClone(data)])
  });
  // The fixture folder is inside Nyquest Maxwell's own repository. Undo snapshots have their own tests.
  host.db.prefs.checkpoints = false;
  return { host, tmp, calls, dialog, backend, events, vault, getSaves: () => saves };
}

test('background chats finish immediately while an interactive OS dialog is open', async t => {
  const { host, dialog, backend } = makeHost(t);
  await host.command('scan');
  const gate = Promise.withResolvers();
  const replyGate = Promise.withResolvers();
  backend.reply = () => replyGate.promise;

  const first = host.view().chat.uuid;
  const p = await host.command('preview', { text: 'Background task' });
  const running = host.command('send', { text: 'Background task', signature: p.signature });
  await host.command('new', { id: 'claude' });

  // Open an interactive directory picker on the foreground tab.
  dialog.directory = () => gate.promise;
  const picking = host.command('folder');
  assert.equal(host.lock, true);
  assert.equal(host.transaction, null);

  // Background reply finishes while the OS dialog is STILL open!
  replyGate.resolve({ text: 'Finished without waiting for dialog', usage: { input: 10, output: 4 } });
  const finishedView = await running;
  assert.equal(finishedView.list.find(x => x.uuid === first).unread, true);
  assert.equal(host.db.threads.find(x => x.uuid === first).turns[0].answer, 'Finished without waiting for dialog');

  // Close the dialog cleanly.
  gate.resolve(null);
  await picking;
  assert.equal(host.lock, false);
});

test('draft skips redundant saves and returns lightweight ack without view()', async t => {
  const { host, getSaves } = makeHost(t);
  const { uuid } = host.view().chat;
  const before = getSaves();
  const r1 = await host.command('draft', { uuid, text: 'Hello' });
  assert.deepEqual(r1, { ok: true });
  assert.equal(getSaves(), before + 1);
  const r2 = await host.command('draft', { uuid, text: 'Hello' });
  assert.deepEqual(r2, { ok: true });
  assert.equal(getSaves(), before + 1);
});

test('assistedCli parses fenced JSON tool calls, blocks prose smuggling, and streams prose live', async t => {
  const tag = 'gambit_0123456789abcdef0123456789abcdef';
  assert.deepEqual(parseToolRequest('```json\n{"' + tag + '":{"name":"lookup","arguments":{"q":"x"}}}\n```'),
    { [tag]: { name: 'lookup', arguments: { q: 'x' } } });
  assert.equal(parseToolRequest('Sure! Here is JSON: {"' + tag + '":{"name":"lookup","arguments":{}}}'), null);

  // Prose response streams live deltas without waiting for completion.
  const deltas = [];
  const prose = await assistedCli(async opts => {
    opts.onDelta?.('Hello ');
    opts.onDelta?.('world!');
    return { text: 'Hello world!' };
  }, { prompt: 'Say hi', signal: new AbortController().signal, onDelta: d => deltas.push(d) },
  { tools: [{ name: 't1', description: 'd', inputSchema: { type: 'object' } }], call: async () => 'nope' });
  assert.equal(prose.text, 'Hello world!');
  assert.deepEqual(deltas, ['Hello ', 'world!']);

  // Fenced tool request never leaks tag to onDelta, runs tool, then streams final prose.
  const toolDeltas = [];
  let round = 0;
  const called = [];
  const result = await assistedCli(async opts => {
    round++;
    if (round === 1) {
      const m = opts.prompt.match(/gambit_[a-f0-9]{32}/)[0];
      const fenced = '```json\n' + JSON.stringify({ [m]: { name: 't1', arguments: { a: 1 } } }) + '\n```';
      opts.onDelta?.(fenced);
      return { text: fenced };
    }
    opts.onDelta?.('Final answer.');
    return { text: 'Final answer.' };
  }, { prompt: 'Use tool', signal: new AbortController().signal, onDelta: d => toolDeltas.push(d) },
  { tools: [{ name: 't1', description: 'd', inputSchema: { type: 'object' } }], call: async (n, a) => { called.push([n, a]); return 'ok'; } });
  assert.equal(result.text, 'Final answer.');
  assert.deepEqual(called, [['t1', { a: 1 }]]);
  assert.deepEqual(toolDeltas, ['Final answer.']);
  assert.doesNotMatch(toolDeltas.join(''), /gambit_/);
});

test('configurable contextCap expands packet limit and produces structured multi-turn messages', async t => {
  const chat = thread('anthropic');
  for (let i = 0; i < 20; i++) {
    chat.turns.push({ id: i % 2 ? 'codex' : 'anthropic', question: 'Q' + i + ' ' + 'a'.repeat(2000), answer: 'A' + i + ' ' + 'b'.repeat(2500) });
  }
  const small = packet(chat, 'Summary?', 64000);
  const large = packet(chat, 'Summary?', 256000);
  assert.equal(small.cap, 64000);
  assert.equal(large.cap, 256000);
  assert.ok(small.compacted > 0 || small.skipped > 0);
  assert.equal(large.compacted, 0);
  assert.equal(large.skipped, 0);
  assert.equal(large.messages.length, 41);
  assert.equal(large.messages[0].role, 'user');
  assert.equal(large.messages[1].role, 'assistant');
  assert.equal(large.messages.at(-1).content, 'Summary?');
  assert.deepEqual(contextCaps, [64000, 128000, 256000]);
});

test('runApi sends structured multi-turn messages and adds Anthropic prompt cache_control breakpoint', async t => {
  const bodies = [];
  t.mock.method(global, 'fetch', async (_url, opts) => {
    bodies.push(JSON.parse(opts.body));
    return Response.json(bodies.length === 1
      ? { output_text: 'OpenAI ok' }
      : { content: [{ type: 'text', text: 'Claude ok' }] });
  });
  const messages = [
    { role: 'user', content: 'Context + Q1' },
    { role: 'assistant', content: 'A1' },
    { role: 'user', content: 'Q2' }
  ];
  await runApi({ id: 'openai', apiKey: 'k', prompt: 'fallback', messages });
  assert.deepEqual(bodies[0].input, messages);

  await runApi({ id: 'anthropic', apiKey: 'k', prompt: 'fallback', messages });
  assert.equal(bodies[1].messages.length, 3);
  assert.deepEqual(bodies[1].messages[1], {
    role: 'assistant',
    content: [{ type: 'text', text: 'A1', cache_control: { type: 'ephemeral' } }]
  });
  assert.deepEqual(bodies[1].messages[2], { role: 'user', content: 'Q2' });
});

test('refreshSnapshot updates modified local files safely without leaking sourcePath', async t => {
  const { host, tmp, dialog } = makeHost(t);
  const target = path.join(tmp.path, 'notes.txt');
  fs.writeFileSync(target, 'Version 1');
  dialog.files = async () => [target];
  const attached = await host.command('attach');
  const file = attached.chat.files[0];
  assert.equal(file.text, 'Version 1');
  assert.equal(file.refreshable, true);
  assert.equal(file.sourcePath, undefined);
  assert.ok(!JSON.stringify(attached).includes(target));

  fs.writeFileSync(target, 'Version 2 updated');
  const refreshed = await host.command('refreshSnapshot', { uuid: file.uuid });
  assert.equal(refreshed.chat.files[0].text, 'Version 2 updated');
  assert.equal(refreshed.chat.files[0].sourcePath, undefined);
});

test('redacted diagnostics records timing and safe categories without exposing secrets or prompts', async t => {
  const { host, backend } = makeHost(t);
  await host.command('scan');
  await host.command('config', { id: 'openai', key: 'sk-super-secret-key', model: 'gpt-6.4-astra', budget: 50 });
  await host.command('switch', { id: 'openai' });

  const p1 = await host.command('preview', { text: 'Confidential prompt text' });
  await host.command('send', { text: 'Confidential prompt text', signature: p1.signature });

  backend.reply = async () => { throw Object.assign(Error('HTTP 429. Rate limit'), { status: 429 }); };
  const p2 = await host.command('preview', { text: 'Second secret prompt' });
  await host.command('send', { text: 'Second secret prompt', signature: p2.signature });

  const diag = await host.command('diagnostics');
  assert.equal(diag.entries.length, 3); // scan + 2 sends
  assert.equal(diag.entries[0].outcome, 'error');
  assert.equal(diag.entries[0].httpStatus, 429);
  assert.equal(diag.entries[0].code, 'RATE_LIMIT');
  assert.equal(diag.entries[1].outcome, 'ok');
  assert.equal(diag.entries[1].tokens, 8);
  assert.doesNotMatch(JSON.stringify(diag), /sk-super-secret-key|Confidential prompt|Second secret/);

  const cleared = await host.command('clearDiagnostics');
  assert.deepEqual(cleared.entries, []);

  // Verify ring buffer limit and failure classifier directly.
  const ring = new Diagnostics(3);
  for (let i = 0; i < 5; i++) ring.record({ provider: 'codex', kind: 'send', outcome: 'ok', durationMs: i });
  assert.equal(ring.list().length, 3);
  assert.equal(classifyFailure({ code: 'AGY_COMMAND' }), 'AGY_COMMAND');
  assert.equal(classifyFailure({ status: 401 }), 'AUTH');
});

test('future official OpenAI and Anthropic model generations work with tools and effort while unverified custom models stay blocked', () => {
  assert.doesNotThrow(() => validateTool('openai', 'webSearch', 'gpt-6.4-astra'));
  assert.doesNotThrow(() => validateTool('openai', 'codeInterpreter', 'gpt-7-sol-2027-01-15'));
  assert.doesNotThrow(() => validateTool('anthropic', 'webSearch', 'claude-sonnet-5-6'));
  assert.doesNotThrow(() => validateTool('anthropic', 'codeInterpreter', 'claude-opus-6-20270301'));
  assert.ok(apiEfforts('openai', 'gpt-6.4-astra').includes('max'));
  assert.ok(apiEfforts('anthropic', 'claude-sonnet-5-6').includes('max'));
  assert.throws(() => validateTool('openai', 'webSearch', 'gpt-6.4-astra-custom'), /tool|model/i);
  assert.deepEqual(apiEfforts('openai', 'custom-private'), []);
});

test('per-thread encrypted storage isolates thread bodies from index, skips thread I/O on draft, recovers from .bak, and cleans up deleted threads', async t => {
  const { host, tmp, vault, getSaves } = makeHost(t);
  await host.command('scan');
  await host.command('notes', { text: 'Sensitive thread note alpha' });
  const p = await host.command('preview', { text: 'Question one' });
  await host.command('send', { text: 'Question one', signature: p.signature });

  const uuid = host.view().chat.uuid;
  const threadFile = path.join(tmp.path, 'threads', uuid + '.bin');
  assert.ok(fs.existsSync(threadFile), 'Expected per-thread encrypted file');
  // Thread content must NOT be stored plaintext in threadFile OR inline inside relay-v1.bin.
  assert.ok(!fs.readFileSync(threadFile).includes('Sensitive thread note alpha'));
  const indexDoc = JSON.parse(vault.decryptString(fs.readFileSync(host.profile)));
  assert.equal(indexDoc.schema, 2);
  assert.equal(indexDoc.threads[0].external, true);
  assert.deepEqual(indexDoc.threads[0].turns, []);
  assert.equal(indexDoc.threads[0].notes, '');

  // Draft edits only encrypt/write the index, never re-encrypting thread files.
  const savesBefore = getSaves();
  await host.command('draft', { uuid, text: 'Typing draft...' });
  assert.equal(getSaves(), savesBefore + 1, 'Draft should perform exactly one encrypt (index only)');

  // A second mutation creates a .bak backup for the thread file; corrupting primary recovers from .bak.
  await host.command('notes', { text: 'Updated thread note beta' });
  assert.ok(fs.existsSync(threadFile + '.bak'));
  fs.writeFileSync(threadFile, 'corrupted-thread-bytes');
  const reopened = new Host({
    dir: tmp.path, vault, dialog: { directory: async () => tmp.path },
    cli: { discover: async () => ({}), runCli: async () => ({ text: '' }) },
    api: { checkApi: async () => ({ models: [] }), runApi: async () => ({ text: '' }) },
    readMeters: async () => ({}), push: () => {}
  });
  assert.equal(reopened.view().chat.notes, 'Sensitive thread note alpha');
  assert.equal(reopened.view().chat.turns.length, 1);

  // Deleting the chat removes its external thread file.
  await reopened.command('delete');
  assert.equal(fs.existsSync(threadFile), false);
  assert.equal(fs.existsSync(threadFile + '.bak'), false);
});

test('Antigravity per-command review: its own command requests (ACP, 0.54) pause for inline approval, and a decline does not abort the turn', async t => {
  const { host, tmp, backend, events } = makeHost(t);
  await host.command('scan');
  await host.command('switch', { id: 'antigravity' });
  await host.command('folder');
  await host.command('edits', { allow: true });

  // Disabled by default.
  const pOff = await host.command('preview', { text: 'Check version' });
  assert.equal(pOff.commandReview, false);

  // Enable per-command review; preview signature changes and advertises commandReview.
  await host.command('reviewCommands', { enabled: true });
  const pOn = await host.command('preview', { text: 'Check version' });
  assert.equal(pOn.commandReview, true);
  assert.notEqual(pOn.signature, pOff.signature);

  const ran = [];
  host.commandRunner = async ({ command, cwd }) => {
    ran.push({ command, cwd });
    return { exitCode: 0, timedOut: false, truncated: false, stdout: 'v22.0.0\n', stderr: '' };
  };

  // Over ACP Antigravity asks before each of its own commands and runs the approved ones itself.
  const answers = [];
  backend.reply = async opts => {
    assert.equal(typeof opts.approveCommand, 'function');
    assert.doesNotMatch(opts.prompt, new RegExp(COMMAND_TOOL));
    assert.equal(opts.toolbox, undefined);
    answers.push(await opts.approveCommand({ command: 'node -v', reason: 'Verify Node version' }));
    answers.push(await opts.approveCommand({ command: 'rm -rf nope', reason: 'Should be declined' }));
    // A multi-line command is refused without a card.
    answers.push(await opts.approveCommand({ command: 'echo a\necho b', reason: '' }));
    return { text: 'Node is v22.0.0; skipped the declined command.' };
  };

  const turnPromise = host.command('send', { text: 'Check version', signature: pOn.signature });

  // Wait for first command review event and approve it.
  const waitReview = async expectedCmd => {
    for (let i = 0; i < 60; i++) {
      const rev = host.view().review;
      if (rev && rev.kind === 'command' && rev.details.includes(expectedCmd)) return rev;
      await new Promise(r => setTimeout(r, 15));
    }
    throw Error('Timed out waiting for review of ' + expectedCmd);
  };

  const firstReview = await waitReview('node -v');
  assert.equal(firstReview.kind, 'command');
  assert.equal(firstReview.cwd, tmp.path);
  assert.ok(Number.isFinite(firstReview.expiresAt));
  await host.command('extensionDecision', { ticket: firstReview.ticket, uuid: firstReview.uuid, request: firstReview.request, allow: true });

  // Second command review: decline it — turn should still finish cleanly!
  const secondReview = await waitReview('rm -rf nope');
  await host.command('extensionDecision', { ticket: secondReview.ticket, uuid: secondReview.uuid, request: secondReview.request, allow: false });

  const done = await turnPromise;
  assert.equal(done.chat.turns.length, 1);
  assert.equal(done.chat.turns[0].answer, 'Node is v22.0.0; skipped the declined command.');
  assert.deepEqual(answers, [true, false, false]);
  assert.deepEqual(ran, []);
  assert.deepEqual(done.chat.turns[0].mcp, [
    { title: 'Project command (approved)', status: 'ok' },
    { title: 'Project command (declined)', status: 'declined' },
    { title: 'Project command (refused: not one line)', status: 'declined' }
  ]);
  assert.ok(events.some(([name, data]) => name === 'extensionReview' && data.kind === 'command'));

  // Direct test of runApprovedCommand bounds and path validation.
  const out = await runApprovedCommand({ command: 'echo hello-gambit', cwd: tmp.path, maxOutput: 8 });
  assert.equal(out.exitCode, 0);
  assert.equal(out.truncated, true);
  assert.ok(out.stdout.startsWith('hello-ga'));
  await assert.rejects(runApprovedCommand({ command: 'echo hi', cwd: '\\\\server\\share' }), /local project folder/i);
});

test('0.17.3 hardening: quoted Windows commands, control/bidi rejection, UTF-8 bounds, and mergeToolboxes', async t => {
  // Quoted commands execute verbatim without libuv quote-escaping corruption.
  const quoted = await runApprovedCommand({ command: 'node -e "console.log(123)"', cwd: process.cwd() });
  assert.equal(quoted.exitCode, 0);
  assert.equal(quoted.stdout.trim(), '123');
  if (process.platform === 'win32') {
    const dirQuoted = await runApprovedCommand({ command: 'dir "src"', cwd: process.cwd() });
    assert.equal(dirQuoted.exitCode, 0);
    const echoQuoted = await runApprovedCommand({ command: 'echo "hello world"', cwd: process.cwd() });
    assert.equal(echoQuoted.exitCode, 0);
    assert.equal(echoQuoted.stdout.trim(), '"hello world"');
  }

  // Control characters, newlines, ANSI escapes, and Unicode bidi overrides are rejected.
  for (const bad of ['echo hi\necho second', 'echo hi\recho second', 'echo \x1b[31mred', 'echo \u202efake']) {
    assert.throws(() => validateCommandArgs({ command: bad }), /single-line|control/i);
  }
  assert.throws(() => validateCommandArgs({ command: 'echo ok', reason: 'bad \u202e reason' }), /reason/i);
  assert.throws(() => validateCommandArgs({ command: 'echo ok', reason: 'bad \x1b[31m' }), /reason/i);

  // UTF-8 boundary trimming never splits multi-byte code points.
  const emojiBuf = Buffer.from('A😀B', 'utf8'); // 1 + 4 + 1 bytes
  assert.equal(trimIncompleteUtf8(emojiBuf.subarray(0, 3)).toString('utf8'), 'A');
  assert.equal(trimIncompleteUtf8(emojiBuf.subarray(0, 5)).toString('utf8'), 'A😀');
  assert.ok(!trimIncompleteUtf8(emojiBuf.subarray(0, 4)).toString('utf8').includes('\uFFFD'));

  // mergeToolboxes preserves singleUse and rejects colliding tool names.
  const singlePrimary = { tools: [{ name: 'mcp_one' }], singleUse: true, colabOpen: true, call: async () => 'p' };
  const cmdSecondary = { tools: [{ name: COMMAND_TOOL }], singleUse: false, colabOpen: false, call: async () => 's' };
  const merged = mergeToolboxes(singlePrimary, cmdSecondary);
  assert.equal(merged.singleUse, true);
  assert.equal(merged.colabOpen, true);
  assert.equal(await merged.call('mcp_one', {}), 'p');
  assert.equal(await merged.call(COMMAND_TOOL, {}), 's');
  assert.throws(() => mergeToolboxes(
    { tools: [{ name: COMMAND_TOOL }], singleUse: false, call: async () => 'p' },
    cmdSecondary
  ), /Conflicting tool name/);
});

test('0.17.3 storage recovery: schema v1 upgrades to v2, single corrupted thread salvages cleanly, and failed index write rolls back', async t => {
  const { host, tmp, vault } = makeHost(t);
  await host.command('scan');

  // Thread 1 and Thread 2 both have external bodies.
  const t1 = host.view().chat.uuid;
  await host.command('notes', { text: 'Thread 1 doomed note' });
  const p1 = await host.command('preview', { text: 'T1 question' });
  await host.command('send', { text: 'T1 question', signature: p1.signature });

  const t2View = await host.command('new', { id: 'claude' });
  const t2 = t2View.chat.uuid;
  await host.command('notes', { text: 'Thread 2 intact note' });
  const p2 = await host.command('preview', { text: 'T2 question' });
  await host.command('send', { text: 'T2 question', signature: p2.signature });

  // Corrupt BOTH primary and .bak of Thread 1; leave Thread 2 intact.
  const t1File = path.join(tmp.path, 'threads', t1 + '.bin');
  fs.writeFileSync(t1File, 'corrupt-primary');
  fs.writeFileSync(t1File + '.bak', 'corrupt-backup');

  const salvaged = new Host({
    dir: tmp.path, vault, dialog: { directory: async () => tmp.path },
    cli: { discover: async () => ({}), runCli: async () => ({ text: '' }) },
    api: { checkApi: async () => ({ models: [] }), runApi: async () => ({ text: '' }) },
    readMeters: async () => ({}), push: () => {}
  });
  assert.equal(salvaged.recovered.backup, 'partial thread recovery');
  assert.match(salvaged.recovered.damaged, new RegExp('^' + t1 + '\\.bin\\.damaged-\\d+$'));
  const kept = salvaged.db.threads.find(x => x.uuid === t2);
  const broken = salvaged.db.threads.find(x => x.uuid === t1);
  assert.equal(kept.notes, 'Thread 2 intact note');
  assert.equal(kept.turns.length, 1);
  assert.match(broken.failure, /damaged/i);

  // Legacy schema 1 inline profile loads and migrates to schema 2.
  const legacyDir = fs.mkdtempDisposableSync(path.join(__dirname, 'gambit-v1-'));
  t.after(() => legacyDir.remove());
  const legacyDb = { ...initial(), schema: 1 };
  legacyDb.threads[0].notes = 'Legacy v1 note';
  legacyDb.threads[0].turns.push({ id: 'codex', at: Date.now(), question: 'Old Q', answer: 'Old A' });
  fs.writeFileSync(path.join(legacyDir.path, 'relay-v1.bin'), vault.encryptString(JSON.stringify(legacyDb)));
  const migrated = new Host({
    dir: legacyDir.path, vault, dialog: { directory: async () => legacyDir.path },
    cli: { discover: async () => ({}), runCli: async () => ({ text: '' }) },
    api: { checkApi: async () => ({ models: [] }), runApi: async () => ({ text: '' }) },
    readMeters: async () => ({}), push: () => {}
  });
  assert.equal(migrated.db.schema, 2);
  assert.equal(migrated.view().chat.notes, 'Legacy v1 note');
  assert.equal(migrated.view().chat.turns[0].answer, 'Old A');
  const savedIndex = JSON.parse(vault.decryptString(fs.readFileSync(migrated.profile)));
  assert.equal(savedIndex.schema, 2);

  // Failed index write rolls back staged thread file.
  const t2File = path.join(tmp.path, 'threads', t2 + '.bin');
  const originalT2Bytes = fs.readFileSync(t2File);
  const origWriteAtomic = salvaged.store.writeAtomic.bind(salvaged.store);
  salvaged.store.writeAtomic = (file, bytes, keepBackup) => {
    if (file === salvaged.profile) throw Error('Simulated index write failure');
    return origWriteAtomic(file, bytes, keepBackup);
  };
  await assert.rejects(salvaged.command('notes', { text: 'Should roll back' }), /Simulated index write failure/);
  assert.deepEqual(fs.readFileSync(t2File), originalT2Bytes);
});

test('0.17.3 UX: code-first replies stream live in assistedCli and Plugins & MCP stays open while active tab runs', async t => {
  const toolbox = { tools: [{ name: 't1', description: 'd', inputSchema: { type: 'object' } }], call: async () => 'nope' };
  for (const sample of ['`package.json` holds metadata.', '```js\nconst x = 1;\n```', '{"status":"ok"}']) {
    const deltas = [];
    const reply = await assistedCli(async opts => {
      for (let i = 0; i < sample.length; i += 4) opts.onDelta?.(sample.slice(i, i + 4));
      return { text: sample };
    }, { prompt: 'Answer', signal: new AbortController().signal, onDelta: d => deltas.push(d) }, toolbox);
    assert.equal(reply.text, sample);
    assert.equal(deltas.join(''), sample);
  }

  // Opening Plugins & MCP list succeeds while the active chat tab has a running reply.
  const { host, backend } = makeHost(t);
  await host.command('scan');
  const gate = Promise.withResolvers();
  backend.reply = () => gate.promise;
  const activeUuid = host.view().chat.uuid;
  const preview = await host.command('preview', { text: 'Long running task' });
  const running = host.command('send', { text: 'Long running task', signature: preview.signature });
  assert.ok(host.jobs.has(activeUuid));
  const list = await host.command('extension', { id: 'codex', uuid: activeUuid, action: 'list' });
  assert.ok(Array.isArray(list));
  gate.resolve({ text: 'Done', usage: { input: 2, output: 2 } });
  await running;
});
