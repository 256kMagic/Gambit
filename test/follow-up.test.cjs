'use strict';
// 0.34.1: keep working while a reply runs, Send next, and Stop & send.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');
const { Host } = require('../src/host.cjs');

function fixture(t, agent) {
  const tmp = fs.mkdtempDisposableSync(path.join(__dirname, 'relay-followup-'));
  t.after(async () => { for (let i = 0; ; i++) { try { return tmp.remove(); } catch (e) { if (i > 40) throw e; await wait(250); } } });
  const dir = path.join(tmp.path, 'proj'), profile = path.join(tmp.path, 'profile');
  fs.mkdirSync(dir); fs.mkdirSync(profile);
  const vault = { isEncryptionAvailable: () => true, encryptString: s => Buffer.from(s).reverse(), decryptString: b => Buffer.from(b).reverse().toString('utf8') };
  const calls = [];
  const host = new Host({ dir: profile, vault, dialog: { directory: async () => dir }, readMeters: async () => ({}), push: () => {},
    cli: { discover: async () => ({ codex: { available: true }, claude: { available: true }, antigravity: { available: true } }),
      runCli: async o => { calls.push(o); return agent(o, calls.length); } },
    api: { checkApi: async () => ({ models: [] }), runApi: async () => ({ text: 'api' }) } });
  const cmd = host.command.bind(host);
  const send = async text => cmd('send', { uuid: host.db.active, text, signature: (await cmd('preview', { text })).signature });
  return { host, cmd, send, calls, dir };
}
// A reply that streams some text and waits until released or stopped.
function held() {
  let release;
  const gate = new Promise(r => { release = r; });
  const agent = async (o, n) => {
    if (n === 1) {
      o.onDelta('Working on step one');
      await Promise.race([gate, new Promise(r => o.signal.addEventListener('abort', r))]);
      if (o.signal.aborted) throw Object.assign(Error('aborted'), { name: 'AbortError' });
      return { text: 'First answer' };
    }
    return { text: 'Answer ' + n };
  };
  return { agent, release: () => release() };
}
async function settle(host, uuid, turns) {
  for (let i = 0; i < 300; i++) {
    const chat = host.db.threads.find(c => c.uuid === uuid);
    if (chat.turns.length >= turns && !chat.pending && !host.jobs.has(uuid)) return chat;
    await wait(20);
  }
  throw Error('timed out waiting for ' + turns + ' turns');
}
const running = async host => { for (let i = 0; i < 200 && !host.jobs.size; i++) await wait(10); };

test('settings, themes, notes, drafts and other chats keep working while a reply runs; only changes to that reply wait', async t => {
  const h = held();
  const { host, cmd, send } = fixture(t, h.agent);
  await cmd('scan');
  const uuid = host.db.active;
  const sent = send('Long task');
  await running(host);
  await cmd('prefs', { threshold: 70, theme: 'ink', readLogs: false, autoQuota: false });
  assert.equal(host.db.prefs.threshold, 70);
  await cmd('theme', { theme: 'plum' });
  assert.equal(host.db.prefs.theme, 'plum');
  await cmd('notes', { text: 'Remember the API change' });
  await cmd('draft', { uuid, text: 'typing while it works' });
  assert.equal(host.db.threads.find(c => c.uuid === uuid).draft, 'typing while it works');
  for (const op of ['switch', 'folder', 'delete']) {
    await assert.rejects(cmd(op, { id: 'claude' }), /Finish or stop this reply first/);
  }
  await cmd('new', { id: 'claude' });
  await cmd('open', { uuid });
  h.release();
  await sent;
  const chat = await settle(host, uuid, 1);
  assert.equal(chat.notes, 'Remember the API change');
});

test('Send next waits for the reply, then sends; two updates go together', async t => {
  const h = held();
  const { host, cmd, send, calls } = fixture(t, h.agent);
  await cmd('scan');
  const uuid = host.db.active;
  await assert.rejects(cmd('queue', { uuid, text: 'x' }), /Nothing is running/);
  const sent = send('Write the parser');
  await running(host);
  await cmd('queue', { uuid, text: 'Also add tests' });
  await cmd('queue', { uuid, text: 'And update the README' });
  assert.equal(host.db.threads.find(c => c.uuid === uuid).queued.text, 'Also add tests\n\nAnd update the README');
  assert.equal(calls.length, 1);
  h.release();
  await sent;
  const chat = await settle(host, uuid, 2);
  assert.deepEqual(chat.turns.map(x => x.question), ['Write the parser', 'Also add tests\n\nAnd update the README']);
  assert.equal(chat.queued, undefined);
  // Edit takes a queued update back into the message box.
  const again = held();
  const f = fixture(t, again.agent);
  await f.cmd('scan');
  const s2 = f.send('Task');
  await running(f.host);
  await f.cmd('queue', { uuid: f.host.db.active, text: 'Second thought' });
  assert.equal((await f.cmd('queueClear', { uuid: f.host.db.active })).text, 'Second thought');
  again.release();
  await s2;
  assert.equal((await settle(f.host, f.host.db.active, 1)).turns.length, 1);
});

test('Stop & send stops the reply and sends the update with the request and what was written so far', async t => {
  const h = held();
  const { host, cmd, send, calls } = fixture(t, h.agent);
  await cmd('scan');
  const uuid = host.db.active;
  const sent = send('Refactor the login page');
  await running(host);
  for (let i = 0; i < 100 && !host.jobs.get(uuid)?.stream; i++) await wait(10);
  await cmd('interrupt', { uuid, text: 'Use the new auth client instead' });
  await sent;
  const chat = await settle(host, uuid, 1);
  assert.equal(calls.length, 2);
  const prompt = calls[1].prompt;
  assert.match(prompt, /I stopped your reply to my previous request[\s\S]*My previous request:\nRefactor the login page[\s\S]*What you had written before I stopped you[\s\S]*Working on step one[\s\S]*My update:\nUse the new auth client instead/);
  assert.equal(chat.turns.length, 1);
  assert.match(chat.turns[0].question, /My update:\nUse the new auth client instead/);
  assert.equal(chat.failure, undefined);
  assert.equal(chat.interrupt, undefined);
  assert.equal(chat.draft, '');
});

test('a queued update returns to the draft when the reply fails', async t => {
  let fail;
  const { host, cmd, send } = fixture(t, async o => { await new Promise(r => { fail = r; }); throw Error('Codex did not finish.'); });
  await cmd('scan');
  const uuid = host.db.active;
  const sent = send('Do the thing');
  await running(host);
  await cmd('queue', { uuid, text: 'and the other thing' });
  for (let i = 0; i < 100 && !fail; i++) await wait(10);
  fail();
  await sent;
  const chat = await settle(host, uuid, 0);
  assert.equal(chat.draft, 'Do the thing\n\nand the other thing');
  assert.equal(chat.queued, undefined);
  assert.match(chat.failure, /did not finish/);
});
