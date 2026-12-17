'use strict';
// 0.25: scheduled tasks run read-only on a schedule, in their own chat, within limits.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Host } = require('../src/host.cjs');
const { nextRun, restore } = require('../src/schedules.cjs');

function fixture(t) {
  const tmp = fs.mkdtempDisposableSync(path.join(__dirname, 'relay-host-test-'));
  t.after(() => tmp.remove());
  const calls = [], events = [];
  const backend = { reply: async () => ({ text: 'Summary ready', model: 'gpt-6.2-sol', usage: { input: 1000, output: 1000 } }) };
  const run = args => { calls.push(args); return backend.reply(args); };
  const options = { dir: tmp.path, readMeters: async () => ({}), push: (name, value) => events.push([name, value]),
    vault: { isEncryptionAvailable: () => true, encryptString: s => Buffer.from(s).reverse(), decryptString: b => Buffer.from(b).reverse().toString('utf8') },
    dialog: { directory: async () => tmp.path },
    cli: { discover: async () => ({ codex: { available: true }, claude: { available: true }, antigravity: { available: false } }), runCli: run },
    api: { checkApi: async () => ({ models: [] }), runApi: run } };
  const host = new Host(options);
  const cmd = host.command.bind(host);
  return { host, cmd, calls, events, backend, dir: tmp.path, reopen: () => new Host(options) };
}
const at = (y, m, d, h, min = 0) => new Date(y, m, d, h, min).getTime();

test('next run times follow days and times, or a fixed interval', () => {
  const daily = { at: '08:30', days: [1, 2, 3, 4, 5] };
  // Wednesday Dec 16 2026, 09:00 → Thursday 08:30.
  assert.equal(nextRun(daily, at(2026, 11, 16, 9)), at(2026, 11, 17, 8, 30));
  assert.equal(nextRun(daily, at(2026, 11, 16, 8)), at(2026, 11, 16, 8, 30));
  // Friday evening → Monday.
  assert.equal(nextRun(daily, at(2026, 11, 18, 20)), at(2026, 11, 21, 8, 30));
  const every = { every: 6, created: at(2026, 11, 16, 0), lastRun: at(2026, 11, 16, 6) };
  assert.equal(nextRun(every, at(2026, 11, 16, 7)), at(2026, 11, 16, 12));
  assert.equal(nextRun(every, at(2026, 11, 16, 13)), at(2026, 11, 16, 19));
});

test('tasks validate, run read-only in their own chat and record usage, cost and a notice', async t => {
  const { host, cmd, calls, events, dir } = fixture(t);
  await cmd('scan');
  for (const bad of [{ title: '' }, { provider: 'chatgpt' }, { at: '25:00' }, { days: [] }, { every: 30 }, { folder: 'relative' },
    { provider: 'openai', maxCost: 0 }, { provider: 'openai', folder: dir, maxCost: 1 }]) {
    await assert.rejects(cmd('scheduleSave', { title: 'Morning', prompt: 'Summarize TODOs', provider: 'codex', model: '', at: '08:00', days: [1], ...bad }));
  }
  const view = await cmd('scheduleSave', { title: 'Morning', prompt: 'Summarize TODOs', provider: 'codex', model: '', folder: dir, at: '08:00', days: [0, 1, 2, 3, 4, 5, 6] });
  const task = view.schedules[0];
  assert(task.next > Date.now());
  const active = host.db.active;
  await cmd('scheduleRun', { task: task.id });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].allowEdits, false);
  assert.equal(calls[0].accessLevel, 'read');
  assert.equal(calls[0].cwd, dir);
  assert.match(calls[0].prompt, /scheduled task named "Morning".*read-only.*Summarize TODOs$/s);
  assert.equal(host.db.active, active, 'a run never switches chats');
  const saved = host.db.schedules[0];
  const chat = host.db.threads.find(c => c.uuid === saved.chat);
  assert.equal(chat.title, 'Scheduled · Morning');
  assert.equal(chat.unread, true);
  assert.equal(chat.turns[0].answer, 'Summary ready');
  assert.equal(saved.last.status, 'done');
  assert.equal(Math.round(saved.last.cost * 1000), 12); // gpt-6.2-sol: 0.002 + 0.01
  const event = host.db.usage.at(-1);
  assert.equal(event.schedule, task.id);
  assert.equal(event.model, 'gpt-6.2-sol');
  assert(events.some(([name, v]) => name === 'chatFinished' && v.uuid === saved.chat));
  // A second run reuses the chat.
  await cmd('scheduleRun', { task: task.id });
  assert.equal(chat.turns.length, 2);
  assert.equal(host.db.threads.filter(c => c.scheduled === task.id).length, 1);
});

test('runs are skipped, not queued, at the cost cap, the daily send budget or a spending limit', async t => {
  const { host, cmd, calls, backend } = fixture(t);
  await cmd('scan');
  await cmd('config', { id: 'openai', budget: 50, model: 'gpt-6.3-astra', key: 'sk-test' });
  backend.reply = async () => ({ text: 'ok', model: 'gpt-6.3-astra', usage: { input: 0, output: 30000 } }); // $1.20
  const { schedules: [task] } = await cmd('scheduleSave', { title: 'API', prompt: 'Ping', provider: 'openai', model: '', every: 1, maxCost: 1 });
  await cmd('scheduleRun', { task: task.id });
  await assert.rejects(cmd('scheduleRun', { task: task.id }), /cost cap of \$1\.00/);
  assert.equal(calls.length, 1);
  assert.equal(host.db.schedules[0].last.status, 'skipped');
  // Codex has its own daily send budget.
  await cmd('config', { id: 'codex', budget: 1, model: '' });
  const { schedules } = await cmd('scheduleSave', { title: 'CLI', prompt: 'Ping', provider: 'codex', model: '', every: 2 });
  const cli = schedules.find(s => s.title === 'CLI');
  await cmd('scheduleRun', { task: cli.id });
  await assert.rejects(cmd('scheduleRun', { task: cli.id }), /daily send budget/);
  assert.equal(calls.length, 2);
});

test('the timer runs due tasks once, skips long-missed ones and survives a restart', async t => {
  const { host, cmd, calls, reopen } = fixture(t);
  await cmd('scan');
  const { schedules: [a] } = await cmd('scheduleSave', { title: 'A', prompt: 'One', provider: 'codex', model: '', every: 3 });
  const { schedules } = await cmd('scheduleSave', { title: 'B', prompt: 'Two', provider: 'claude', model: '', every: 3 });
  const b = schedules[1];
  const now = Date.now();
  host.db.schedules[0].next = now - 60_000;           // due
  host.db.schedules[1].next = now - 7 * 3_600_000;    // missed by 7 hours
  await host.scheduler.tick(now);
  assert.equal(calls.length, 1);
  assert.equal(host.db.schedules[0].last.status, 'done');
  assert.equal(host.db.schedules[1].last.status, 'skipped');
  assert(host.db.schedules[0].next > now && host.db.schedules[1].next > now);
  await host.scheduler.tick(now + 1000);
  assert.equal(calls.length, 1, 'nothing is due twice');
  const { id: first, ...rest } = host.db.schedules[0];
  await cmd('scheduleSave', { ...rest, task: first, enabled: false, maxCost: 0 });
  assert.equal(host.db.schedules[0].next, null);
  host.db.schedules[1].last = { at: now, status: 'running' };
  host.save();
  const again = reopen();
  assert.equal(again.db.schedules[1].last.status, 'interrupted');
  assert.equal(again.db.schedules.length, 2);
  await cmd('scheduleDelete', { task: a.id });
  assert.deepEqual(host.db.schedules.map(s => s.id), [b.id]);
  // Damaged entries are dropped on load.
  const db = { schedules: [{ id: 'x' }, null, { id: 'y', title: 't', prompt: 'p', provider: 'codex', every: 2, enabled: true }] };
  restore(db);
  assert.deepEqual(db.schedules.map(s => s.id), ['y']);
});
