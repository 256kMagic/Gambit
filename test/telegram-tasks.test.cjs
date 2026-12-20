'use strict';
// 0.33: tasks from Telegram and one Inbox.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');
const { Host } = require('../src/host.cjs');
const inbox = require('../src/inbox.cjs');

const TOKEN = '123456789:AAEabcdefghijklmnopqrstuvwxyz0123456';
const ME = 424242;

// A fake Bot API whose getUpdates waits for messages the test sends.
function bot() {
  const calls = [], queue = [];
  let waiting = null, update = 1, message = 100;
  const json = body => ({ ok: true, status: 200, json: async () => body });
  const fetch = async (url, init) => {
    const method = /\/(\w+)$/.exec(url)[1], body = JSON.parse(init.body);
    calls.push({ method, body });
    if (method === 'sendMessage') return json({ ok: true, result: { message_id: ++message } });
    if (method === 'getUpdates') {
      if (body.offset === -1 || body.timeout === 0 || queue.length) return json({ ok: true, result: queue.splice(0) });
      return new Promise((resolve, reject) => {
        waiting = () => resolve(json({ ok: true, result: queue.splice(0) }));
        init.signal.addEventListener('abort', () => reject(Object.assign(Error('aborted'), { name: 'AbortError' })), { once: true });
      });
    }
    return json({ ok: true, result: true });
  };
  const send = (text, { from = ME, chat = ME, type = 'private', age = 0 } = {}) => {
    queue.push({ update_id: update++, message: { message_id: update, date: Math.floor((Date.now() - age) / 1000), chat: { id: chat, type }, from: { id: from }, text } });
    const w = waiting; waiting = null; w?.();
  };
  const sent = () => calls.filter(c => c.method === 'sendMessage').map(c => c.body.text);
  return { calls, fetch, send, sent };
}

function fixture(t, agent = async o => ({ text: 'Done: ' + o.prompt.split('\n').at(-1) })) {
  const tmp = fs.mkdtempDisposableSync(path.join(__dirname, 'relay-tgtasks-'));
  t.after(async () => { host.remote.stopAll(); for (let i = 0; ; i++) { try { return tmp.remove(); } catch (e) { if (i > 40) throw e; await wait(250); } } });
  const dir = path.join(tmp.path, 'proj'), profile = path.join(tmp.path, 'profile');
  fs.mkdirSync(dir); fs.mkdirSync(profile);
  const vault = { isEncryptionAvailable: () => true, encryptString: s => Buffer.from(s).reverse(), decryptString: b => Buffer.from(b).reverse().toString('utf8') };
  const calls = [];
  const host = new Host({ dir: profile, vault, dialog: { directory: async () => dir }, readMeters: async () => ({}), push: () => {},
    cli: { discover: async () => ({ codex: { available: true }, claude: { available: true }, antigravity: { available: true } }),
      runCli: async o => { calls.push(o); return agent(o, calls); } },
    api: { checkApi: async () => ({ models: [] }), runApi: async () => ({ text: 'api' }) } });
  const b = bot();
  host.remote.fetch = b.fetch;
  host.remote.delay = async () => {};
  return { host, cmd: host.command.bind(host), b, calls, dir };
}
async function on(f, tasks = true) {
  await f.cmd('scan');
  await f.cmd('telegramSettings', { enabled: true, chatId: String(ME), token: TOKEN, tasks });
  for (let i = 0; i < 100 && tasks && !f.host.remote.polling; i++) await wait(10);
}
async function until(fn, what) {
  for (let i = 0; i < 300; i++) { if (await fn()) return; await wait(20); }
  throw Error('timed out: ' + what);
}

test('a message from your chat runs in the Telegram chat, which stays in the background, and the reply comes back', async t => {
  const f = fixture(t);
  await on(f);
  const open = f.host.db.active;
  f.b.send('Summarize the plan');
  await until(() => f.b.sent().some(x => x.includes('Done: Summarize the plan')), 'reply');
  const chat = f.host.db.threads.find(c => c.uuid === f.host.db.telegramChat);
  assert.equal(chat.remote, 'telegram');
  assert.match(chat.title, /^Telegram · Summarize the plan/);
  assert.equal(chat.turns.length, 1);
  assert.equal(chat.unread, true);
  assert.equal(f.host.db.active, open);
  // The Telegram chat starts as a read-only scratch chat with no project.
  assert.equal(f.calls[0].accessLevel, 'read');
  assert.ok(!f.calls[0].cwd.startsWith(f.dir));
  const sent = f.b.sent();
  assert.match(sent.find(x => /working on it/.test(x)), /^Codex is working on it\.$/);
  assert.match(sent.at(-1), /^Codex · Telegram · Summarize the plan\n\nDone: Summarize the plan$/);
  // A second message continues the same chat.
  f.b.send('And the risks?');
  await until(() => f.b.sent().some(x => x.includes('Done: And the risks?')), 'second reply');
  assert.equal(f.host.db.threads.filter(c => c.remote).length, 1);
  assert.equal(chat.turns.length, 2);
});

test('messages from anyone else, from groups, from before Nyquest Maxwell listened, or with tasks off are ignored', async t => {
  const f = fixture(t);
  await on(f);
  f.b.send('from someone else', { from: 777, chat: 777 });
  f.b.send('in a group', { chat: ME, type: 'group' });
  f.b.send('spoofed sender', { from: 777 });
  f.b.send('old message', { age: 120_000 });
  await wait(200);
  assert.equal(f.calls.length, 0);
  assert.equal(f.host.db.telegramChat, undefined);
  await f.cmd('telegramSettings', { enabled: true, chatId: String(ME), tasks: false });
  await until(() => !f.host.remote.polling, 'polling stops');
  assert.equal(f.host.remote.listening, false);
});

test('commands switch the assistant, start fresh chats, report status, stop and refuse a second task while busy', async t => {
  let release;
  const f = fixture(t, async o => { if (/slow/.test(o.prompt)) await new Promise(r => { release = r; o.signal.addEventListener('abort', r); }); return { text: 'ok ' + o.id }; });
  await on(f);
  f.b.send('/help');
  await until(() => f.b.sent().some(x => x.startsWith('Nyquest Maxwell tasks from Telegram')), 'help');
  f.b.send('/use grok');
  await until(() => f.b.sent().some(x => /Grok API is not set up/.test(x)), 'grok refused');
  f.b.send('/use claude');
  await until(() => f.b.sent().some(x => x === 'The Telegram chat now uses Claude.'), 'use claude');
  const first = f.host.db.telegramChat;
  // Give the Telegram chat a project and access in Nyquest Maxwell. /new keeps them.
  await f.cmd('open', { uuid: first });
  await f.cmd('folder');
  await f.cmd('edits', { uuid: first, folder: f.dir, level: 'edit' });
  f.b.send('slow task');
  await until(() => f.calls.length === 1, 'slow started');
  assert.equal(f.calls[0].id, 'claude');
  assert.equal(f.calls[0].accessLevel, 'edit');
  f.b.send('another');
  await until(() => f.b.sent().some(x => /Still working on the last task/.test(x)), 'busy');
  f.b.send('/status');
  await until(() => f.b.sent().some(x => /^Running:\n• Claude · Telegram · tasks/.test(x) && /project proj · project edits/.test(x)), 'status');
  f.b.send('/stop');
  await until(() => f.b.sent().some(x => /could not finish: Stopped/.test(x)), 'stopped');
  f.b.send('/new fresh start');
  await until(() => f.b.sent().some(x => x.includes('ok claude') && x.includes('fresh start')), 'fresh reply');
  const fresh = f.host.db.threads.find(c => c.uuid === f.host.db.telegramChat);
  assert.notEqual(fresh.uuid, first);
  assert.equal(fresh.folder, f.dir);
  assert.equal(f.calls.at(-1).accessLevel, 'edit');
  f.b.send('/last');
  await until(() => f.b.sent().filter(x => x.includes('ok claude') && x.includes('fresh start')).length === 2, 'last');
  f.b.send('/nope');
  await until(() => f.b.sent().includes('Unknown command. Send /help.'), 'unknown');
  release?.();
});

test('long replies are split for Telegram, and the generic finished notice is not repeated', async t => {
  const f = fixture(t, async () => ({ text: 'x'.repeat(20_000) }));
  await on(f);
  await f.cmd('telegramSettings', { enabled: true, chatId: String(ME), tasks: true, finished: true });
  f.b.send('write a lot');
  await until(() => f.b.sent().some(x => x.endsWith('The rest is in Nyquest Maxwell.')), 'split');
  const parts = f.b.sent().filter(x => /^[Cx]/.test(x) && x.length > 1000);
  assert.equal(parts.length, 4);
  assert.ok(parts.every(x => x.length <= 3900));
  assert.ok(!f.b.sent().some(x => /finished a reply/.test(x)));
});

test('the Inbox lists approvals, background replies, failed checks and ready comparisons, and Mark all read clears replies', async t => {
  const f = fixture(t);
  await f.cmd('scan');
  const open = f.host.db.active;
  const a = f.host.db.threads[0];
  await f.cmd('new', { id: 'claude' });
  const b = f.host.db.active;
  await f.cmd('open', { uuid: open });
  const chatB = f.host.db.threads.find(c => c.uuid === b);
  Object.assign(chatB, { unread: true, title: 'B', turns: [{ id: 'claude', at: 1, question: 'q', answer: 'a', check: { ok: false, command: 'npm test', exitCode: 1 } }] });
  f.host.db.threads.push({ ...structuredClone(chatB), uuid: '33333333-3333-4333-8333-333333333333', title: 'C', failure: 'Boom', turns: [] });
  f.host.db.threads.push({ ...structuredClone(chatB), uuid: '44444444-4444-4444-8444-444444444444', title: 'D', unread: false,
    compare: { group: '55555555-5555-4555-8555-555555555555', task: 'Compare me', at: 1 } });
  f.host.jobs.set(a.uuid, { uuid: a.uuid, id: 'codex', controller: new AbortController() });
  f.host.extensions.reviewFor = uuid => uuid === a.uuid ? { ticket: 'x' } : null;
  const { items } = await f.cmd('inbox');
  assert.deepEqual(items.map(i => [i.kind, i.title]), [['approval', a.title], ['compare', 'Compare me'], ['check', 'B'], ['failed', 'C']]);
  assert.equal((await f.cmd('view')).inbox, 4);
  assert.match(inbox.text(f.host), /^Inbox\n• Codex · New chat · needs approval\n• Compare Claude · Compare me · comparison ready\n• Claude · B · check failed/);
  f.host.jobs.delete(a.uuid);
  await f.cmd('inboxRead');
  assert.deepEqual((await f.cmd('inbox')).items.map(i => i.kind), ['compare']);
});
