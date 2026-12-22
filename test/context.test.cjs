'use strict';
// 0.30: summaries, local sizing, token estimates and project instructions.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { thread, packet, capFor, estimateTokens, turnsKey, validSummary } = require('../src/core.cjs');
const instructions = require('../src/instructions.cjs');
const os = require('node:os');
const { transcript } = require('../src/compact.cjs');
const { Host } = require('../src/host.cjs');

const turn = (i, id = 'openai') => ({ id, at: 1000 + i, question: 'Question ' + i + ' ' + 'q'.repeat(50), answer: 'Answer ' + i + ' ' + 'a'.repeat(50) });
function chatWith(n, id = 'openai') {
  const chat = thread(id);
  chat.turns = Array.from({ length: n }, (_, i) => turn(i + 1, id));
  return chat;
}

test('a valid summary replaces the turns it covers, and a changed turn invalidates it', () => {
  const chat = chatWith(5);
  chat.summary = { text: 'They chose PostgreSQL.', through: 3, key: turnsKey(chat.turns.slice(0, 3)), by: 'claude' };
  const p = packet(chat, 'Next step?');
  assert.equal(p.summarized, 3);
  assert.match(p.prompt, /Summary of turns 1 to 3, written by Claude[\s\S]*They chose PostgreSQL\.\nEnd of summary/);
  for (const gone of ['Question 1 ', 'Answer 2 ', 'Question 3 ']) assert(!p.prompt.includes(gone), gone);
  for (const kept of ['Turn 4 • You', 'Question 4 ', 'Turn 5 • You', 'Answer 5 ']) assert(p.prompt.includes(kept), kept);
  assert.match(p.messages[0].content, /They chose PostgreSQL/);
  assert.equal(p.messages.length, 5);
  chat.turns[1].answer += ' edited';
  assert.equal(validSummary(chat), null);
  assert.equal(packet(chat, 'Next step?').summarized, 0);
  for (const bad of [{ ...chat.summary, through: 9 }, { ...chat.summary, text: '' }, 'x', null])
    assert.equal(validSummary({ ...chat, summary: bad }), null);
});

test('local models get a handoff sized to their context window, and tokens are estimated', () => {
  assert.equal(capFor({}, 'openai'), 64000);
  assert.equal(capFor({ contextCap: 256000 }, 'anthropic'), 256000);
  assert.equal(capFor({}, 'local'), 8192 * 3);
  assert.equal(capFor({ localContext: 4096 }, 'local'), 12288);
  assert.equal(capFor({ localContext: 131072, contextCap: 128000 }, 'local'), 128000);
  assert.equal(capFor({ localContext: 12 }, 'local'), 8192 * 3, 'an invalid size falls back to the default');
  const chat = chatWith(40, 'local');
  for (const t of chat.turns) t.answer = 'x'.repeat(2000);
  const p = packet(chat, 'Go on', capFor({ localContext: 4096 }, 'local'));
  assert(p.prompt.length <= 12288 && p.skipped + p.compacted > 0);
  assert.equal(estimateTokens('abcd'.repeat(100)), 100);
  assert.equal(estimateTokens('日本語'), 2);
});

test('each assistant gets only the project instructions it would not read itself', t => {
  const tmp = fs.mkdtempDisposableSync(path.join(__dirname, 'relay-rules-'));
  t.after(() => tmp.remove());
  const dir = tmp.path;
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), '# Rules\nRun npm test before finishing.\n');
  assert.equal(instructions.forChat(dir, 'codex'), '', 'Codex reads AGENTS.md itself');
  assert.match(instructions.forChat(dir, 'claude'), /^Project instructions from AGENTS\.md[\s\S]*Run npm test[\s\S]*End of project instructions$/);
  assert.match(instructions.forChat(dir, 'openai', true), /from AGENTS\.md/);
  assert.equal(instructions.forChat(dir, 'openai', false), '', 'API chats without project tools get no files');
  assert.equal(instructions.forChat(dir, 'antigravity'), '');
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), 'Claude rules');
  assert.equal(instructions.forChat(dir, 'claude'), '', 'Claude Code reads CLAUDE.md itself');
  fs.rmSync(path.join(dir, 'AGENTS.md'));
  assert.match(instructions.forChat(dir, 'codex'), /from CLAUDE\.md[\s\S]*Claude rules/);
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), 'y'.repeat(40 * 1024));
  assert.match(instructions.forChat(dir, 'openai', true), /\[Shortened to 32 KB\.\]/);
  assert.equal(instructions.forChat('', 'openai', true), '');
});

test('the compact transcript keeps the first and latest turns when it must shorten', () => {
  const chat = chatWith(30);
  for (const t of chat.turns) t.answer = 'z'.repeat(3000);
  const text = transcript(chat, 28, 20000);
  assert(text.length <= 20000 + 200);
  assert.match(text, /^Turn 1 • You/);
  assert.match(text, /turns left out to fit/);
  assert.match(text, /Turn 28 • You/);
  chat.summary = { text: 'Old summary', through: 10, key: turnsKey(chat.turns.slice(0, 10)), by: 'openai' };
  assert.match(transcript(chat, 28, 200000), /^Earlier summary of turns 1 to 10\nOld summary\n\nTurn 11 • You/);
});

test('Compact summarizes all but the last two turns with the chat’s assistant, and can be removed', async t => {
  const tmp = fs.mkdtempDisposableSync(path.join(__dirname, 'relay-host-test-'));
  t.after(() => tmp.remove());
  const vault = { isEncryptionAvailable: () => true, encryptString: s => Buffer.from(s).reverse(), decryptString: b => Buffer.from(b).reverse().toString('utf8') };
  const calls = [];
  const host = new Host({ dir: tmp.path, vault, readMeters: async () => ({}), push: () => {}, dialog: {},
    cli: { discover: async () => ({}), runCli: async () => ({ text: '' }) },
    api: { checkApi: async () => ({ models: ['gpt-6.2-sol'] }), runApi: async o => {
      calls.push(o);
      return /^Summarize the conversation/.test(o.prompt) ? { text: '- Goal: ship 1.0\n- Decided: SQLite', usage: { input: 900, output: 40 } }
        : { text: 'Reply ' + calls.length, usage: { input: 10, output: 5 } };
    } } });
  const cmd = host.command.bind(host);
  await cmd('scan');
  await cmd('config', { id: 'openai', budget: 50, key: 'sk-test-key', model: 'gpt-6.2-sol' });
  await cmd('switch', { id: 'openai' });
  const send = async text => cmd('send', { uuid: host.db.active, text, signature: (await cmd('preview', { text })).signature });
  await send('One');
  await assert.rejects(cmd('compactChat', { uuid: host.db.active }), /at least four turns/);
  for (const text of ['Two', 'Three', 'Four', 'Five']) await send(text);
  const uuid = host.db.active;
  await cmd('compactChat', { uuid });
  const chat = host.db.threads.find(c => c.uuid === uuid);
  assert.equal(chat.summary.through, 3);
  assert.equal(chat.summary.by, 'openai');
  assert.match(calls.at(-1).prompt, /Turn 1 • You\nOne[\s\S]*Turn 3 • You\nThree/);
  assert(!calls.at(-1).prompt.includes('Turn 4 • You'));
  assert.equal(calls.at(-1).toolbox, undefined, 'no tools while summarizing');
  const event = host.db.usage.find(e => e.compact);
  assert.equal(event.state, 'ok');
  assert.deepEqual(event.usage, { input: 900, output: 40 });
  const preview = await cmd('preview', { text: 'Six' });
  assert.equal(preview.summarized, 3);
  assert.match(preview.prompt, /Decided: SQLite/);
  assert(!preview.prompt.includes('Turn 1 • You'));
  assert(preview.tokens > 0);
  await cmd('compactClear', { uuid });
  assert.equal(host.db.threads.find(c => c.uuid === uuid).summary, undefined);
  assert.equal((await cmd('preview', { text: 'Six' })).summarized, 0);
});

test('MAXWELL.md is created once with a comment, and only the text the user adds is shared (0.79)', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maxwell-shared-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = instructions.ensureShared(dir);
  assert.equal(fs.readFileSync(file, 'utf8'), instructions.TEMPLATE);
  assert.equal(instructions.shared(dir), '', 'the comment alone sends nothing');
  fs.appendFileSync(file, '\nI am Mike. Prefer small commits.\n<!-- private note -->\n');
  instructions.ensureShared(dir);
  assert.match(fs.readFileSync(file, 'utf8'), /Prefer small commits/, 'never overwritten');
  const text = instructions.shared(dir);
  assert.match(text, /^Shared context from MAXWELL\.md in the Maxwell folder[\s\S]*I am Mike\. Prefer small commits\.\nEnd of shared context$/);
  assert.doesNotMatch(text, /private note|Text inside these comment marks/);
  assert.equal(instructions.shared(''), '');
});
