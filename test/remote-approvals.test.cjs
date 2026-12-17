'use strict';
// 0.24: approve or deny from another device through an SSH relay.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { RemoteApprovals, checkSettings, settings } = require('../src/remote-approvals.cjs');
const { initial, thread, start } = require('../src/core.cjs');
const { Extensions } = require('../src/extensions.cjs');

const ON = { enabled: true, host: 'merlin-lab', command: '/opt/merlin-telegram/gambit_approval.py' };
const tick = () => new Promise(r => setImmediate(r));

function relay() {
  const calls = [];
  const runner = opts => {
    const call = { ...opts, done: Promise.withResolvers() };
    calls.push(call);
    opts.signal?.addEventListener('abort', () => call.done.reject(Object.assign(Error('aborted'), { name: 'AbortError' })), { once: true });
    if (opts.verb !== 'request') call.done.resolve(opts.verb === 'ping' ? '{"ok":true,"name":"Merlin"}\n' : '');
    return call.done.promise;
  };
  return { calls, runner };
}

test('settings are off by default and validate the host and command', () => {
  assert.deepEqual(settings({}), { enabled: false, host: '', command: '', title: false, finished: false });
  assert.deepEqual(checkSettings({ ...ON, title: 'yes' }), { ...ON, title: false, finished: false });
  for (const host of ['-oProxyCommand=x', 'a b', '', 'x;rm']) assert.throws(() => checkSettings({ ...ON, host }), /SSH host/);
  for (const command of ['cat /etc/x; rm -rf /', 'a && b', '$(id)', 'a|b', '`id`']) assert.throws(() => checkSettings({ ...ON, command }), /relay command/);
  // A damaged saved value falls back to off.
  assert.equal(settings({ remote: { enabled: true, host: '-x', command: 'y' } }).enabled, false);
});

test('a request carries no command lines, arguments, paths or message text, and the title only by choice', () => {
  const prefs = { remote: { ...ON } };
  const remote = new RemoteApprovals({ getPrefs: () => prefs, runner: async () => '' });
  const review = { ticket: '6f0e2a4b-1c3d-4e5f-8a9b-0c1d2e3f4a5b', expiresAt: 123, kind: 'command', provider: 'Claude',
    server: 'Project command', tool: 'Run shell command', cwd: 'C:\\Users\\me\\proj', details: 'Command: rm -rf C:\\secret\nReason: x' };
  const payload = remote.payload(review, 'My private chat');
  assert.deepEqual(payload, { id: review.ticket, kind: 'command', assistant: 'Claude', server: 'Project command', tool: 'Run shell command', expires: 123 });
  prefs.remote.title = true;
  assert.equal(remote.payload(review, 'Fix <b>bug</b> `now`').chat, 'Fix b bug /b now');
});

test('the first answer wins: a remote approval settles the review, a local one cancels the remote card', async () => {
  const prefs = { remote: { ...ON } };
  const { calls, runner } = relay();
  const remote = new RemoteApprovals({ getPrefs: () => prefs, runner });
  const decided = [];
  const review = id => ({ ticket: id, expiresAt: Date.now() + 180000, provider: 'Codex', server: 'Board', tool: 'read' });
  remote.offer(review('11111111-1111-4111-8111-111111111111'), (ok, via) => decided.push([ok, via]));
  assert.equal(calls[0].verb, 'request');
  assert.equal(calls[0].host, 'merlin-lab');
  calls[0].done.resolve('{"decision":"approve"}\n');
  await tick();
  assert.deepEqual(decided, [[true, 'remote']]);
  remote.settle('11111111-1111-4111-8111-111111111111'); // Already closed: no cancel call.
  assert.equal(calls.length, 1);

  remote.offer(review('22222222-2222-4222-8222-222222222222'), (ok, via) => decided.push([ok, via]));
  remote.settle('22222222-2222-4222-8222-222222222222');
  await tick();
  assert.deepEqual(calls.slice(1).map(c => [c.verb, c.arg || '']), [['request', ''], ['cancel', '22222222-2222-4222-8222-222222222222']]);
  assert.equal(decided.length, 1);

  // "expired" or garbage never approves.
  remote.offer(review('33333333-3333-4333-8333-333333333333'), ok => decided.push([ok]));
  calls.at(-1).done.resolve('{"decision":"expired"}');
  remote.offer(review('44444444-4444-4444-8444-444444444444'), ok => decided.push([ok]));
  calls.at(-1).done.resolve('approve');
  await tick();
  assert.equal(decided.length, 1);

  prefs.remote.enabled = false;
  remote.offer(review('55555555-5555-4555-8555-555555555555'), () => decided.push('x'));
  assert.equal(calls.length, 5);
});

test('ping checks the relay and finished notices are opt-in', async () => {
  const prefs = { remote: { ...ON } };
  const { calls, runner } = relay();
  const remote = new RemoteApprovals({ getPrefs: () => prefs, runner });
  assert.deepEqual(await remote.test(ON), { ok: true, name: 'Merlin' });
  remote.finished('Codex', 'finished');
  assert.equal(calls.length, 1);
  prefs.remote.finished = true;
  remote.finished('Codex <script>', 'finished');
  remote.finished('Codex', 'whatever');
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].input, { assistant: 'Codex script', status: 'finished' });
  const bad = new RemoteApprovals({ getPrefs: () => prefs, runner: async () => 'hello' });
  await assert.rejects(bad.test(ON), /not with/);
});

test('a reviewed project command can be approved from the relay and is declined when the relay denies', async t => {
  const db = initial();
  db.prefs.remote = { ...ON };
  const { calls, runner } = relay();
  const host = { db, jobs: new Map(), push: () => {} };
  host.remote = new RemoteApprovals({ getPrefs: () => db.prefs, runner });
  const ext = new Extensions(host);
  t.after(() => ext.close());
  const chat = thread('claude');
  db.threads.push(chat);
  db.active = chat.uuid;
  const { entry: { request } } = start(db, 'Run tests');
  const signal = new AbortController().signal;
  const approved = ext.approveCommand({ cwd: 'C:\\proj', command: 'npm test', reason: 'check' }, signal, { uuid: chat.uuid, id: 'claude', request });
  assert.equal(calls[0].input.kind, 'command');
  assert(!JSON.stringify(calls[0].input).includes('npm test'));
  calls[0].done.resolve('{"decision":"approve"}');
  assert.equal(await approved, true);
  const denied = ext.approveCommand({ cwd: 'C:\\proj', command: 'npm test' }, signal, { uuid: chat.uuid, id: 'claude', request });
  calls[1].done.resolve('{"decision":"deny"}');
  assert.equal(await denied, false);
  // Answering in Gambit cancels the remote card.
  const local = ext.approveCommand({ cwd: 'C:\\proj', command: 'npm test' }, signal, { uuid: chat.uuid, id: 'claude', request });
  ext.decide({ ticket: ext.reviewFor(chat.uuid).ticket, allow: true });
  assert.equal(await local, true);
  await tick();
  assert.deepEqual(calls.map(c => c.verb), ['request', 'request', 'request', 'cancel']);
});
