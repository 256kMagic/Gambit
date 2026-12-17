'use strict';
// Approve or deny tool calls and project commands from Telegram.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Telegram, checkSettings, checkToken, settings } = require('../src/telegram.cjs');
const { initial, thread, start } = require('../src/core.cjs');
const { Extensions } = require('../src/extensions.cjs');

const TOKEN = '123456789:AAEabcdefghijklmnopqrstuvwxyz0123456';
const ON = { enabled: true, chatId: '424242', title: false, finished: false };
const tick = async (n = 5) => { for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r)); };

// A fake Bot API. getUpdates waits until the test pushes an update or the
// request is aborted, like a long poll.
function bot({ reply = {} } = {}) {
  const calls = [], queue = [];
  let waiting = null, message = 100, update = 1;
  const json = (status, body) => ({ ok: status === 200, status, json: async () => body });
  const fetch = async (url, init) => {
    const [, token, method] = /^https:\/\/api\.telegram\.org\/bot([^/]+)\/(\w+)$/.exec(url);
    const body = JSON.parse(init.body);
    calls.push({ token, method, body });
    if (reply[method]) return reply[method](body);
    switch (method) {
      case 'getMe': return json(200, { ok: true, result: { id: 1, is_bot: true, username: 'gambit_test_bot' } });
      case 'sendMessage': return json(200, { ok: true, result: { message_id: ++message, chat: { id: Number(body.chat_id) } } });
      case 'getUpdates':
        if (body.offset === -1 || body.timeout === 0 || queue.length) return json(200, { ok: true, result: queue.splice(0) });
        return new Promise((resolve, reject) => {
          waiting = () => resolve(json(200, { ok: true, result: queue.splice(0) }));
          init.signal.addEventListener('abort', () => reject(Object.assign(Error('aborted ' + url), { name: 'AbortError' })), { once: true });
        });
      default: return json(200, { ok: true, result: true });
    }
  };
  const press = (data, { from = 424242, chat = 424242, messageId = message } = {}) => {
    queue.push({ update_id: update++, callback_query: { id: 'q' + update, data, from: { id: from }, message: { message_id: messageId, chat: { id: chat } } } });
    const w = waiting; waiting = null; w?.();
  };
  return { calls, fetch, press, json, sent: () => calls.filter(c => c.method === 'sendMessage') };
}
const setup = (prefs = { telegram: { ...ON } }, options = {}) => {
  const b = bot(options);
  const tg = new Telegram({ getPrefs: () => prefs, getToken: () => TOKEN, fetch: b.fetch, delay: async () => {} });
  return { b, tg, prefs };
};
const review = (id, extra = {}) => ({ ticket: id, expiresAt: Date.now() + 180000, provider: 'Codex', server: 'Board', tool: 'read', ...extra });
const T1 = '11111111-1111-4111-8111-111111111111', T2 = '22222222-2222-4222-8222-222222222222';

test('settings are off by default and need a token and a private chat ID to turn on', () => {
  assert.deepEqual(settings({}), { enabled: false, chatId: '', title: false, finished: false });
  assert.deepEqual(checkSettings({ ...ON, title: 'yes' }, true), ON);
  assert.throws(() => checkSettings(ON, false), /bot token/);
  for (const chatId of ['-100123', 'abc', '1 2', '0']) assert.throws(() => checkSettings({ ...ON, chatId }, true), /chat ID/);
  assert.equal(checkSettings({ chatId: '' }).enabled, false);
  assert.equal(checkToken(' ' + TOKEN + ' '), TOKEN);
  for (const token of ['', 'abc', '123:short', TOKEN + '/x', TOKEN + '?a=1']) assert.throws(() => checkToken(token), /BotFather/);
  assert.equal(settings({ telegram: { enabled: true, chatId: 'x' } }).enabled, false);
});

test('a card carries no command lines, arguments, paths or message text, and the title only by choice', async () => {
  const { b, tg, prefs } = setup();
  const r = review(T1, { kind: 'command', provider: 'Claude', server: 'Project command', tool: 'Run shell command',
    cwd: 'C:\\Users\\me\\proj', details: 'Command: rm -rf C:\\secret\nReason: x' });
  tg.offer(r, () => {}, 'My private chat');
  await tick();
  const card = b.sent()[0].body;
  assert.equal(card.chat_id, '424242');
  assert.match(card.text, /Claude wants to run a project command/);
  for (const secret of ['rm -rf', 'secret', 'Users', 'private chat', 'Reason']) assert(!JSON.stringify(card).includes(secret), secret);
  assert.deepEqual(card.reply_markup.inline_keyboard[0].map(k => k.callback_data), ['g:a:' + T1, 'g:d:' + T1]);
  assert(card.reply_markup.inline_keyboard[0].every(k => Buffer.byteLength(k.callback_data) <= 64));
  prefs.telegram.title = true;
  assert.match(tg.card(review(T2), 'Fix <b>bug</b> `now`'), /Chat: Fix b bug \/b now/);
  tg.stopAll();
});

test('the first answer wins: a Telegram press settles the review, a Gambit answer closes the card', async () => {
  const { b, tg, prefs } = setup();
  const decided = [];
  tg.offer(review(T1), (ok, via) => decided.push([ok, via]));
  await tick();
  // Presses from someone else, another chat, an old message or an unknown ticket do nothing.
  b.press('g:a:' + T1, { from: 7 });
  await tick();
  b.press('g:a:' + T1, { chat: 7 });
  await tick();
  b.press('g:a:' + T1, { messageId: 5 });
  await tick();
  b.press('g:a:' + T2);
  await tick();
  b.press('g:x:' + T1);
  await tick();
  assert.deepEqual(decided, []);
  assert.equal(b.calls.filter(c => c.method === 'answerCallbackQuery' && /closed/.test(c.body.text)).length, 5);
  b.press('g:a:' + T1);
  await tick();
  assert.deepEqual(decided, [[true, 'telegram']]);
  const edit = b.calls.filter(c => c.method === 'editMessageText').at(-1).body;
  assert.match(edit.text, /Approved on Telegram$/);
  assert.equal(edit.reply_markup, undefined);
  assert.equal(tg.open.size, 0);
  tg.settle(T1, false); // Already closed: nothing more.
  assert.equal(b.calls.filter(c => c.method === 'editMessageText').length, 1);

  tg.offer(review(T2), (ok, via) => decided.push([ok, via]));
  await tick();
  tg.settle(T2, true);
  await tick();
  assert.match(b.calls.filter(c => c.method === 'editMessageText').at(-1).body.text, /Approved in Gambit$/);
  b.press('g:d:' + T2);
  await tick();
  assert.equal(decided.length, 1);
  assert.equal(tg.polling, null);

  // A deny from Telegram, and an expired card never approves.
  const T3 = '33333333-3333-4333-8333-333333333333', T4 = '44444444-4444-4444-8444-444444444444';
  tg.offer(review(T3), ok => decided.push([ok]));
  await tick();
  b.press('g:d:' + T3);
  await tick();
  assert.deepEqual(decided.at(-1), [false]);
  tg.offer(review(T4, { expiresAt: Date.now() + 50 }), ok => decided.push([ok]));
  await tick();
  await new Promise(r => setTimeout(r, 60));
  b.press('g:a:' + T4);
  await tick();
  assert.equal(decided.length, 2);
  tg.settle(T4, false);
  assert.match(b.calls.filter(c => c.method === 'editMessageText').at(-1).body.text, /Expired$/);

  prefs.telegram.enabled = false;
  const before = b.calls.length;
  tg.offer(review('55555555-5555-4555-8555-555555555555'), () => decided.push('x'));
  assert.equal(b.calls.length, before);
  tg.stopAll();
});

test('a closed request edits the card once the message is sent, and stale updates are skipped', async () => {
  const { b, tg } = setup();
  let send;
  const slow = new Telegram({ getPrefs: () => ({ telegram: ON }), getToken: () => TOKEN, delay: async () => {},
    fetch: (url, init) => /sendMessage$/.test(url) ? new Promise(r => { send = () => r(b.json(200, { ok: true, result: { message_id: 9 } })); }) : b.fetch(url, init) });
  slow.offer(review(T1), () => assert.fail('no decision'));
  slow.settle(T1, false);
  send();
  await tick();
  assert.deepEqual(b.calls.filter(c => c.method === 'editMessageText').map(c => c.body.message_id), [9]);
  // The first poll asks for the last update only, which forgets older ones.
  assert.equal(b.calls.find(c => c.method === 'getUpdates').body.offset, -1);
  tg.stopAll();
});

test('errors never include the token, and a shared bot is reported', async () => {
  const conflict = bot({ reply: { getMe: () => ({ ok: false, status: 409, json: async () => ({ ok: false, description: 'Conflict: terminated by other getUpdates request' }) }) } });
  const tg = new Telegram({ getPrefs: () => ({ telegram: ON }), getToken: () => TOKEN, fetch: conflict.fetch });
  await assert.rejects(tg.test({ token: TOKEN, chatId: '424242' }), /separate bot/);
  const down = new Telegram({ getPrefs: () => ({}), getToken: () => TOKEN, fetch: async url => { throw Error('connect failed ' + url); } });
  await assert.rejects(down.test({ token: TOKEN, chatId: '424242' }), error => !error.message.includes(TOKEN) && /reach Telegram/.test(error.message));
  const bad = bot({ reply: { getMe: () => ({ ok: false, status: 401, json: async () => ({ ok: false, description: 'Unauthorized' }) }) } });
  await assert.rejects(new Telegram({ getPrefs: () => ({}), getToken: () => '', fetch: bad.fetch }).test({ token: TOKEN, chatId: '1' }), /rejected the bot token/);
  const missing = bot({ reply: { sendMessage: () => ({ ok: false, status: 400, json: async () => ({ ok: false, description: 'Bad Request: chat not found' }) }) } });
  await assert.rejects(new Telegram({ getPrefs: () => ({}), getToken: () => '', fetch: missing.fetch }).test({ token: TOKEN, chatId: '1' }), /press Start/);
});

test('test sends a message, find lists private chats, and finished notices are opt-in', async () => {
  const { b, tg, prefs } = setup();
  assert.deepEqual(await tg.test({ token: TOKEN, chatId: '424242' }), { ok: true, name: '@gambit_test_bot' });
  assert.match(b.sent()[0].body.text, /Gambit is connected/);
  const finder = bot({ reply: { getUpdates: () => finder.json(200, { ok: true, result: [
    { update_id: 1, message: { chat: { id: 424242, type: 'private', first_name: 'Sam', username: 'sam' } } },
    { update_id: 2, message: { chat: { id: -100, type: 'group', title: 'Group' } } },
    { update_id: 3, message: { chat: { id: 424242, type: 'private', first_name: 'Sam', username: 'sam' } } }] }) } });
  const found = await new Telegram({ getPrefs: () => ({}), getToken: () => '', fetch: finder.fetch }).findChats({ token: TOKEN });
  assert.deepEqual(found, { bot: '@gambit_test_bot', chats: [{ id: '424242', name: 'Sam @sam' }] });
  const empty = new Telegram({ getPrefs: () => ({}), getToken: () => '', fetch: bot().fetch });
  await assert.rejects(empty.findChats({ token: TOKEN }), /press Start/);

  tg.finished('Codex', 'finished');
  assert.equal(b.sent().length, 1);
  prefs.telegram.finished = true;
  tg.finished('Codex <script>', 'finished');
  tg.finished('Codex', 'whatever');
  await tick();
  assert.deepEqual(b.sent().slice(1).map(c => c.body.text), ['Gambit: Codex script finished a reply.']);
});

test('a reviewed project command can be approved from Telegram, and a Gambit answer closes the card', async t => {
  const db = initial();
  db.prefs.telegram = { ...ON };
  const b = bot();
  const host = { db, jobs: new Map(), push: () => {} };
  host.remote = new Telegram({ getPrefs: () => db.prefs, getToken: () => TOKEN, fetch: b.fetch, delay: async () => {} });
  const ext = new Extensions(host);
  t.after(() => { ext.close(); host.remote.stopAll(); });
  const chat = thread('claude');
  db.threads.push(chat);
  db.active = chat.uuid;
  const { entry: { request } } = start(db, 'Run tests');
  const signal = new AbortController().signal;
  const approved = ext.approveCommand({ cwd: 'C:\\proj', command: 'npm test', reason: 'check' }, signal, { uuid: chat.uuid, id: 'claude', request });
  await tick();
  assert(!JSON.stringify(b.sent()[0].body).includes('npm test'));
  b.press('g:a:' + ext.reviewFor(chat.uuid).ticket);
  assert.equal(await approved, true);
  const denied = ext.approveCommand({ cwd: 'C:\\proj', command: 'npm test' }, signal, { uuid: chat.uuid, id: 'claude', request });
  await tick();
  b.press('g:d:' + ext.reviewFor(chat.uuid).ticket);
  assert.equal(await denied, false);
  const local = ext.approveCommand({ cwd: 'C:\\proj', command: 'npm test' }, signal, { uuid: chat.uuid, id: 'claude', request });
  await tick();
  ext.decide({ ticket: ext.reviewFor(chat.uuid).ticket, allow: true });
  assert.equal(await local, true);
  await tick();
  assert.match(b.calls.filter(c => c.method === 'editMessageText').at(-1).body.text, /Approved in Gambit$/);
});

test('the host keeps the bot token in the encrypted profile and out of the window', async t => {
  const fs = require('node:fs'), path = require('node:path');
  const { Host } = require('../src/host.cjs');
  const tmp = fs.mkdtempDisposableSync(path.join(__dirname, 'relay-host-test-'));
  t.after(() => tmp.remove());
  const vault = { isEncryptionAvailable: () => true, encryptString: s => Buffer.from(s).reverse(),
    decryptString: b => Buffer.from(b).reverse().toString('utf8') };
  const host = new Host({ dir: tmp.path, vault, readMeters: async () => ({}), push: () => {}, dialog: {},
    cli: { discover: async () => ({}), runCli: async () => ({ text: '' }) }, api: { checkApi: async () => ({}), runApi: async () => ({ text: '' }) } });
  const cmd = host.command.bind(host);
  await assert.rejects(cmd('telegramSettings', { enabled: true, chatId: '424242' }), /bot token/);
  await assert.rejects(cmd('telegramSettings', { token: 'nope' }), /BotFather/);
  const view = await cmd('telegramSettings', { enabled: true, chatId: '424242', token: TOKEN, title: true });
  assert.equal(host.db.secrets.telegram, TOKEN);
  assert.deepEqual(view.prefs.telegram, { enabled: true, chatId: '424242', title: true, finished: false });
  assert.deepEqual(view.telegram, { token: true });
  assert(!JSON.stringify(view).includes(TOKEN));
  // Saving again without a token keeps the saved one; removing it turns approvals off.
  await cmd('telegramSettings', { enabled: true, chatId: '424242' });
  assert.equal(host.db.secrets.telegram, TOKEN);
  await assert.rejects(cmd('telegramSettings', { enabled: true, chatId: '424242', removeToken: true }), /bot token/);
  const off = await cmd('telegramSettings', { enabled: false, chatId: '424242', removeToken: true });
  assert.equal(host.db.secrets.telegram, undefined);
  assert.deepEqual(off.telegram, { token: false });
});
