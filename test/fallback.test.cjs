'use strict';
// 0.34: continue on another assistant when one reaches a limit.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');
const { Host } = require('../src/host.cjs');
const { restore, initial } = require('../src/core.cjs');
const fallback = require('../src/fallback.cjs');

const limit = id => Object.assign(Error(id + ' reported a limit or capacity issue. Try switching providers.'), { status: 429 });

function fixture(t, agent) {
  const tmp = fs.mkdtempDisposableSync(path.join(__dirname, 'relay-fallback-'));
  t.after(async () => { for (let i = 0; ; i++) { try { return tmp.remove(); } catch (e) { if (i > 40) throw e; await wait(250); } } });
  const dir = path.join(tmp.path, 'proj'), profile = path.join(tmp.path, 'profile');
  fs.mkdirSync(dir); fs.mkdirSync(profile);
  const vault = { isEncryptionAvailable: () => true, encryptString: s => Buffer.from(s).reverse(), decryptString: b => Buffer.from(b).reverse().toString('utf8') };
  const calls = [];
  const host = new Host({ dir: profile, vault, dialog: { directory: async () => dir }, readMeters: async () => ({}), push: () => {},
    cli: { discover: async () => ({ codex: { available: true }, claude: { available: true }, antigravity: { available: true } }),
      runCli: async o => { calls.push(o); return agent(o); } },
    api: { checkApi: async () => ({ models: [] }), runApi: async () => ({ text: 'api' }) } });
  const cmd = host.command.bind(host);
  const send = async text => cmd('send', { uuid: host.db.active, text, signature: (await cmd('preview', { text })).signature });
  const prefs = async fallbackList => cmd('prefs', { threshold: 80, theme: 'ink', readLogs: false, autoQuota: false, fallback: fallbackList });
  return { host, cmd, send, prefs, calls, dir };
}
async function settle(host) {
  for (let i = 0; i < 200; i++) {
    const chat = host.db.threads.find(c => c.uuid === host.db.active);
    if (!chat.pending && !host.jobs.size && !host.followUps.size) return chat;
    await wait(20);
  }
  throw Error('timed out');
}

test('a limit refusal continues on the next assistant in the same chat, and the reply says so', async t => {
  const { host, cmd, send, prefs, calls } = fixture(t, async o => { if (o.id === 'codex') throw limit('Codex'); return { text: 'answer from ' + o.id }; });
  await cmd('scan');
  await prefs(['claude', 'antigravity']);
  assert.deepEqual(host.db.prefs.fallback, ['claude', 'antigravity']);
  await send('Explain the build');
  const chat = await settle(host);
  assert.deepEqual(calls.map(c => c.id), ['codex', 'claude']);
  assert.equal(chat.id, 'claude');
  assert.equal(chat.failure, undefined);
  assert.equal(chat.draft, '');
  assert.equal(chat.turns.length, 1);
  assert.equal(chat.turns[0].answer, 'answer from claude');
  assert.equal(chat.turns[0].question, 'Explain the build');
  assert.equal(chat.turns[0].switchedFrom.id, 'codex');
  assert.equal(chat.switching, undefined);
  assert.equal(fallback.note(chat.turns[0]), 'Continued on Claude because Codex reached a limit.');
  assert.deepEqual(host.db.usage.map(u => [u.id, u.state]), [['codex', 'failed'], ['claude', 'ok']]);
});

test('switching tries each assistant once, skips ones near their limit, and stops when none is left', async t => {
  const { host, cmd, send, prefs, calls } = fixture(t, async o => { if (o.id !== 'antigravity') throw limit(o.id); throw limit('Antigravity'); });
  await cmd('scan');
  await prefs(['claude', 'antigravity', 'openai']);
  await send('Do it');
  let chat = await settle(host);
  // OpenAI has no key, so it is skipped. Every other assistant was tried once.
  assert.deepEqual(calls.map(c => c.id), ['codex', 'claude', 'antigravity']);
  assert.equal(chat.id, 'antigravity');
  assert.match(chat.failure, /limit/);
  assert.equal(chat.switching, undefined);
  assert.equal(chat.draft, 'Do it');
  // A fallback near its own limit is skipped.
  calls.length = 0;
  await cmd('switch', { id: 'codex' });
  await prefs(['claude']);
  host.meters.claude = { windows: [{ label: 'Weekly', usedPercent: 97, resetsAt: Date.now() + 3_600_000 }], observedAt: Date.now() };
  await send('Again');
  chat = await settle(host);
  assert.deepEqual(calls.map(c => c.id), ['codex']);
  assert.equal(chat.id, 'codex');
});

test('no switch without fallbacks, after other failures, or once the assistant changed files', async t => {
  let mode = 'limit';
  const { host, cmd, send, prefs, calls, dir } = fixture(t, async o => {
    if (o.id !== 'codex') return { text: 'from ' + o.id };
    if (mode === 'edit') fs.writeFileSync(path.join(o.cwd, 'half.txt'), 'partial');
    throw mode === 'other' ? Error('Codex did not finish.') : limit('Codex');
  });
  await cmd('scan');
  await send('One');
  await settle(host);
  assert.deepEqual(calls.map(c => c.id), ['codex']);
  await prefs(['claude']);
  mode = 'other';
  await send('Two');
  await settle(host);
  assert.deepEqual(calls.map(c => c.id), ['codex', 'codex']);
  mode = 'edit';
  await cmd('folder');
  await cmd('edits', { uuid: host.db.active, folder: dir, level: 'edit' });
  await send('Three');
  const chat = await settle(host);
  assert.deepEqual(calls.map(c => c.id), ['codex', 'codex', 'codex']);
  assert.equal(chat.id, 'codex');
  assert.ok(chat.failedCheckpoint);
});

test('settings check the fallback list and a damaged profile value is dropped', async t => {
  const { prefs } = fixture(t, async () => ({ text: 'x' }));
  await assert.rejects(prefs(['claude', 'claude']), /up to three different/);
  await assert.rejects(prefs(['claude', 'codex', 'antigravity', 'openai']), /up to three different/);
  await assert.rejects(prefs(['nobody']), /up to three different/);
  const db = initial();
  db.prefs.fallback = ['claude', 'nobody'];
  restore(db);
  assert.equal(db.prefs.fallback, undefined);
  assert.equal(fallback.limitHit(Object.assign(Error('x'), { status: 402 })), true);
  assert.equal(fallback.limitHit(Error('Rate limit reached')), true);
  assert.equal(fallback.limitHit(Object.assign(Error('stopped'), { name: 'AbortError' })), false);
  assert.equal(fallback.limitHit(Error('Check sign-in')), false);
});
