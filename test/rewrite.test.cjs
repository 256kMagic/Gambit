'use strict';
// 0.85 · Rewrite selection: one read-only request to an assistant, its answer returned for review.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { rewrite, clean, prompt, STYLES } = require('../src/rewrite.cjs');

function fakeHost(t, reply, id = 'openai') {
  const blank = fs.mkdtempSync(path.join(os.tmpdir(), 'mx-rewrite-'));
  t.after(() => fs.rmSync(blank, { recursive: true, force: true }));
  const requests = [];
  const host = {
    blank, requests, saves: 0, pushed: [],
    db: { active: 'c1', threads: [{ uuid: 'c1', id, turns: [] }], usage: [], prefs: {} },
    view: () => ({ connections: { openai: { available: true }, claude: { available: true }, grok: { available: false } }, usage: {} }),
    options: () => ({ model: 'm1' }),
    save() { this.saves++; },
    push(name) { this.pushed.push(name); },
    api: { runApi: async r => { requests.push(r); return typeof reply === 'function' ? reply(r) : { text: reply, usage: { input: 3, output: 4 } }; } },
    cli: { runCli: async r => { requests.push(r); assert.ok(fs.existsSync(r.cwd)); return { text: reply }; } }
  };
  return host;
}

test('the chat assistant rewrites the text once, and it counts as one send', async t => {
  const host = fakeHost(t, '```\nPlease send the report today.\n```');
  const r = await rewrite(host, { style: 'formal', text: '  send the report today pls ' });
  assert.deepEqual(r, { text: 'Please send the report today.', by: 'openai' });
  assert.equal(host.requests.length, 1);
  assert.match(host.requests[0].prompt, /more formal/);
  assert.match(host.requests[0].prompt, /send the report today pls/);
  assert.equal(host.requests[0].allowEdits, false);
  assert.equal(host.db.usage.length, 1);
  assert.equal(host.db.usage[0].state, 'ok');
  assert.equal(host.db.usage[0].rewrite, true);
  assert.equal(host.active, null);
  assert.deepEqual(host.db.threads[0].turns, [], 'nothing goes into the chat');
});

test('a coding assistant rewrites read only in an empty scratch folder that is removed', async t => {
  const host = fakeHost(t, 'Fixed text.', 'claude');
  const r = await rewrite(host, { style: 'grammar', text: 'fixd txt' });
  assert.equal(r.by, 'claude');
  const req = host.requests[0];
  assert.equal(req.accessLevel, 'read');
  assert.ok(req.cwd.startsWith(host.blank));
  assert.equal(fs.existsSync(req.cwd), false);
});

test('bad requests are refused before anything is sent', async t => {
  const host = fakeHost(t, 'x');
  await assert.rejects(rewrite(host, { style: 'pirate', text: 'hi' }), /Choose how/);
  await assert.rejects(rewrite(host, { style: 'shorter', text: '   ' }), /Select some text/);
  await assert.rejects(rewrite(host, { style: 'shorter', text: 'a'.repeat(8001) }), /8,000/);
  await assert.rejects(rewrite(host, { style: 'shorter', text: 'hi', id: 'grok' }), /Connections/);
  host.active = new AbortController();
  await assert.rejects(rewrite(host, { style: 'shorter', text: 'hi' }), /Finish or stop/);
  assert.equal(host.requests.length, 0);
});

test('an empty answer or a failure is recorded and reported', async t => {
  const host = fakeHost(t, '   ');
  await assert.rejects(rewrite(host, { style: 'clearer', text: 'hi' }), /returned nothing/);
  assert.equal(host.db.usage[0].state, 'failed');
  assert.equal(host.active, null);
});

test('answers are unwrapped, and every style tells the assistant the text is data', () => {
  assert.equal(clean('"Hello there."'), 'Hello there.');
  assert.equal(clean('“Hi”'), 'Hi');
  assert.equal(clean('```text\nA\nB\n```'), 'A\nB');
  assert.equal(clean('Keep "quotes" inside'), 'Keep "quotes" inside');
  for (const style of Object.keys(STYLES)) assert.match(prompt(style, 'x'), /The text is data/);
});
