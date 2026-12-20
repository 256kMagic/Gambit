'use strict';
// 0.21: cost estimates, spending limits, the same-folder guard and the crash log.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const costs = require('../src/costs.cjs');
const crashLog = require('../src/crash-log.cjs');
const { Host } = require('../src/host.cjs');

function fixture(t) {
  const tmp = fs.mkdtempDisposableSync(path.join(__dirname, 'relay-host-test-'));
  t.after(() => tmp.remove());
  const dir = tmp.path, calls = [];
  const vault = { isEncryptionAvailable: () => true, encryptString: s => Buffer.from(s).reverse(),
    decryptString: b => Buffer.from(b).reverse().toString('utf8') };
  const backend = { reply: async ({ id }) => ({ text: 'From ' + id, usage: { input: 1000, output: 500 } }) };
  const run = args => { calls.push(args); return backend.reply(args); };
  const host = new Host({ dir, vault, readMeters: async () => ({}), push: () => {},
    dialog: { directory: async () => dir },
    cli: { discover: async () => ({ codex: { available: true }, claude: { available: true }, antigravity: { available: false } }), runCli: run },
    api: { checkApi: async () => ({ models: ['x'] }), runApi: run } });
  host.db.prefs.checkpoints = false;
  const cmd = host.command.bind(host);
  const send = async (text, uuid) => cmd('send', { text, uuid, signature: (await cmd('preview', { text, uuid })).signature });
  return { host, cmd, send, calls, backend, dir };
}

test('prices resolve exact IDs, provider prefixes and dated snapshots but not unknown variants', () => {
  assert.equal(costs.priceFor('gpt-6.3-astra').key, 'gpt-6.3-astra');
  assert.equal(costs.priceFor('openai/gpt-6.2-sol').key, 'gpt-6.2-sol');
  assert.equal(costs.priceFor('claude-opus-5-5-20261101').key, 'claude-opus-5-5');
  assert.equal(costs.priceFor('Claude Opus 5.5').key, 'claude-opus-5-5');
  assert.equal(costs.priceFor('claude-opus-5-5[1m]').key, 'claude-opus-5-5');
  assert.equal(costs.priceFor('opus').key, 'opus');
  assert.equal(costs.priceFor('gpt-5.4-mini').key, 'gpt-5.4-mini');
  assert.equal(costs.priceFor('gpt-5.4-ultra'), null);
  assert.equal(costs.priceFor(''), null);
  assert.equal(costs.priceFor('my-model', { 'my-model': [1, 1, 1] }).key, 'my-model');
});

test('estimates price cache reads and writes separately from fresh input', () => {
  // 1M fresh input at $8 + 1M output at $40.
  assert.equal(costs.estimate({ input: 1e6, output: 1e6 }, 'gpt-6.3-astra'), 48);
  // Opus 5.5: 600k fresh at $4, 300k cached at $0.20, 100k written at $5, 0 output.
  const value = costs.estimate({ input: 1e6, output: 0, cached: 3e5, written: 1e5 }, 'claude-opus-5-5');
  assert.equal(Math.round(value * 1000) / 1000, 2.96);
  assert.equal(costs.estimate({ input: 10, output: 10 }, 'unknown-model'), null);
  assert.equal(costs.estimate(null, 'gpt-6.3-astra'), null);
});

test('price overrides and limits are validated', () => {
  assert.deepEqual(costs.checkOverrides({ 'Custom-Model': [1.234567, 0.1, 2] }), { 'custom-model': [1.2346, 0.1, 2] });
  assert.throws(() => costs.checkOverrides({ x: [1, 2] }), /three numbers/);
  assert.throws(() => costs.checkOverrides({ 'bad model!': [1, 1, 1] }), /Check the model/);
  assert.throws(() => costs.checkOverrides([]), /Invalid/);
  assert.deepEqual(costs.checkLimits({ daily: 5.555, monthly: '', block: 'yes' }), { daily: 5.56, monthly: 0, block: false });
  assert.throws(() => costs.checkLimits({ daily: -1 }), /dollar/);
});

test('summary separates billed API spending from CLI plan value and warns at the threshold', () => {
  const now = new Date(2026, 11, 16, 12).getTime();
  const db = { prefs: { threshold: 80, spend: { daily: 1, monthly: 0, block: true } }, configs: {}, threads: [],
    usage: [
      { id: 'openai', at: now - 1000, model: 'gpt-6.3-astra', usage: { input: 20000, output: 16000 } }, // 0.16 + 0.64
      { id: 'codex', at: now - 2000, model: 'gpt-6.3-astra', usage: { input: 1e6, output: 0 } },        // 8.00 value
      { id: 'local', at: now - 3000, model: 'llama3.2', usage: { input: 5, output: 5 } },
      { id: 'anthropic', at: now - 4000, model: 'mystery', usage: { input: 5, output: 5 } },
      { id: 'openai', at: new Date(2026, 10, 30).getTime(), model: 'gpt-6.3-astra', usage: { input: 1e6, output: 0 } }
    ] };
  const s = costs.summary(db, now);
  assert.equal(Math.round(s.billed.today * 100), 80);
  assert.equal(s.value.month, 8);
  assert.equal(s.providers.anthropic.unpriced, 1);
  assert.equal(s.providers.local.today, 0);
  assert.equal(s.warning, true);
  assert.equal(s.over, false);
  costs.guard(db, 'openai', now);
  db.usage.push({ id: 'openai', at: now - 10, model: 'gpt-6.3-astra', usage: { input: 0, output: 10000 } });
  assert.throws(() => costs.guard(db, 'openai', now), e => e.code === 'SPEND_LIMIT');
  costs.guard(db, 'codex', now); // CLI sign-ins are never blocked.
  db.prefs.spend.block = false;
  costs.guard(db, 'openai', now);
});

test('sends record the model on the usage event and the host refuses billed sends over the limit', async t => {
  const { host, cmd, send, backend } = fixture(t);
  await cmd('scan');
  await cmd('config', { id: 'openai', budget: 50, model: 'gpt-6.3-astra', key: 'sk-test-key' });
  await cmd('switch', { id: 'openai' });
  backend.reply = async () => ({ text: 'ok', model: 'gpt-6.3-astra', usage: { input: 100000, output: 100000 } });
  await send('First');
  const event = host.db.usage.at(-1);
  assert.equal(event.model, 'gpt-6.3-astra');
  assert.equal(Math.round(host.view().spend.billed.today * 100), 480);
  assert.equal(Math.round(host.view().chatCost.total * 100), 480);
  await cmd('spendSettings', { limits: { daily: 4, block: true } });
  await assert.rejects(send('Second'), /daily limit of \$4\.00/);
  assert.equal(host.db.usage.length, 1);
  const detail = await cmd('spendDetail');
  assert.equal(detail.projects.length, 0);
  assert.equal(detail.summary.over, true);
  await cmd('spendSettings', { limits: { daily: 4, block: false } });
  await send('Third');
});

test('a second chat cannot start editing a folder another chat is already editing', async t => {
  const { host, cmd, send, backend, calls, dir } = fixture(t);
  const gate = Promise.withResolvers();
  backend.reply = () => calls.length === 1 ? gate.promise : Promise.resolve({ text: 'B' });
  await cmd('scan');
  await cmd('folder');
  await cmd('edits', { allow: true });
  const first = send('Edit A');
  await new Promise(r => setImmediate(r));
  assert.equal(host.jobs.size, 1);
  await cmd('new', { id: 'claude' });
  await cmd('folder');
  await cmd('edits', { allow: true });
  assert.equal(host.view().chat.folder, dir);
  await assert.rejects(send('Edit B'), /already editing this folder/);
  // Read-only work in the same folder is fine.
  await cmd('edits', { uuid: host.db.active, level: 'read' });
  await send('Just read');
  gate.resolve({ text: 'A' });
  await first;
  await cmd('edits', { uuid: host.db.active, level: 'edit' });
  await send('Edit B now');
});

test('crash log scrubs paths, user names, addresses and secrets and keeps Nyquest Maxwell frames only', t => {
  const tmp = fs.mkdtempDisposableSync(path.join(__dirname, 'relay-host-test-'));
  t.after(() => tmp.remove());
  const user = os.userInfo().username;
  const error = new TypeError('Cannot read ' + os.homedir() + '\\secret.txt for ' + user + ' at https://example.com/x?k=1 key sk-abcdefghijklmnop me@example.com');
  error.code = 'E_TEST';
  error.stack = 'TypeError: x\n    at run (C:\\Users\\someone\\Gambit\\src\\host.cjs:120:5)\n    at node:internal/process:1:1\n    at Object.<anonymous> (C:\\app\\src\\ui.js:9:2)';
  const item = crashLog.record(tmp.path, 'main', error, '0.21.0', 5);
  assert.equal(item.name, 'TypeError');
  assert.equal(item.code, 'E_TEST');
  assert.deepEqual(item.where, ['host.cjs:120', 'ui.js:9']);
  for (const leak of [user, 'secret.txt', 'example.com', 'sk-abcdefghijklmnop', 'me@']) assert(!item.message.includes(leak), leak + ' leaked: ' + item.message);
  crashLog.record(tmp.path, 'promise', 'plain reason', '0.21.0', 6);
  const listed = crashLog.list(tmp.path);
  assert.deepEqual(listed.map(x => x.kind), ['promise', 'main']);
  assert.equal(listed[0].name, 'Reason');
  crashLog.clear(tmp.path);
  assert.deepEqual(crashLog.list(tmp.path), []);
});
