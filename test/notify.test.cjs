'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createNotifier } = require('../src/notify.cjs');
const { Host } = require('../src/host.cjs');
const updater = require('../src/updater.cjs');
const { version } = require('../package.json');

function setup({ focused = true, active = 'a', prefs = {} } = {}) {
  const shown = [], sent = [];
  let flashed = false;
  class Notification {
    static isSupported() { return true; }
    constructor(options) { this.options = options; this.handlers = {}; }
    on(name, fn) { this.handlers[name] = fn; }
    show() { shown.push(this); }
  }
  const win = { isFocused: () => focused, isMinimized: () => false, isDestroyed: () => false, restore() {}, show() {}, focus() {},
    flashFrame: v => { flashed = v; } };
  const host = { db: { active, prefs, threads: [
    { uuid: 'a', title: 'Active chat', id: 'codex', turns: [{ id: 'codex', answer: 'secret answer A' }] },
    { uuid: 'b', title: 'Background chat', id: 'claude', turns: [{ id: 'claude', answer: 'secret answer B' }] }
  ] } };
  const notify = createNotifier({ win, host, Notification, send: (n, v) => sent.push([n, v]) });
  return { notify, shown, sent, host, flashed: () => flashed, setFocus: v => { focused = v; } };
}

test('a reply in the chat you are watching never notifies; one elsewhere does, without message text', () => {
  const s = setup();
  s.notify('chatFinished', { uuid: 'a', request: 'r1' });
  assert.equal(s.shown.length, 0);
  s.notify('chatFinished', { uuid: 'b', request: 'r2' });
  assert.equal(s.shown.length, 1);
  assert.equal(s.shown[0].options.title, 'Reply ready · Background chat');
  assert.equal(s.shown[0].options.body, 'Claude finished replying.');
  assert.ok(!JSON.stringify(s.shown[0].options).includes('secret'));
  // The same request is announced once.
  s.notify('chatFinished', { uuid: 'b', request: 'r2' });
  assert.equal(s.shown.length, 1);
  s.shown[0].handlers.click();
  assert.deepEqual(s.sent, [['openChat', { uuid: 'b' }]]);
});

test('Nyquest Maxwell in the background notifies for the active chat too, and flashes the taskbar', () => {
  const s = setup({ focused: false });
  s.notify('chatFinished', { uuid: 'a', request: 'r1' });
  assert.equal(s.shown.length, 1);
  assert.equal(s.flashed(), true);
});

test('failures and approvals notify; a reply you stopped and a disabled setting do not', () => {
  const s = setup();
  Object.assign(s.host.db.threads[1], { failure: 'Claude Code did not finish.', failedProvider: 'claude' });
  s.notify('chatFinished', { uuid: 'b', request: 'r3' });
  assert.equal(s.shown.at(-1).options.title, 'Reply failed · Background chat');
  s.host.db.threads[1].failure = 'Stopped. Check any project changes before trying again.';
  s.notify('chatFinished', { uuid: 'b', request: 'r4' });
  assert.equal(s.shown.length, 1);
  s.notify('extensionReview', { uuid: 'b', request: 'r5' });
  assert.equal(s.shown.at(-1).options.title, 'Approval needed · Background chat');
  const off = setup({ prefs: { notifications: false } });
  off.notify('chatFinished', { uuid: 'b', request: 'r6' });
  assert.equal(off.shown.length, 0);
});

function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gambit-notify-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const vault = { isEncryptionAvailable: () => true, encryptString: s => Buffer.from(s).reverse(), decryptString: b => Buffer.from(b).reverse().toString('utf8') };
const open = dir => new Host({ dir, vault, dialog: {}, readMeters: async () => ({}), push: () => {},
  cli: { discover: async () => ({ codex: { available: true } }), runCli: async () => ({ text: 'Hi' }) }, api: { checkApi: async () => ({ models: [] }), runApi: async () => ({ text: '' }) } });

test('Nyquest Maxwell says once that it was updated, and a new profile is not an update', async t => {
  const dir = temp(t);
  const first = open(dir);
  assert.equal(first.view().updated, null);
  await first.command('manual', { text: 'Question', reply: 'Answer' });
  first.db.prefs.lastVersion = '0.19.1';
  first.save();
  const next = open(dir);
  const updated = next.view().updated;
  assert.equal(updated.from, '0.19.1');
  assert.equal(updated.version, version);
  assert.ok(updated.items.length > 0, 'this release has notes in whats-new.cjs');
  await next.command('dismissUpdated');
  assert.equal(next.view().updated, null);
  assert.equal(open(dir).view().updated, null, 'only once per version');
});

test('the bundled notes belong to this version', () => {
  assert.equal(require('../src/whats-new.cjs').version, version);
});

test('a GitHub download reports progress as it arrives', async t => {
  const name = 'Gambit-Setup-9.0.0-x64.exe', bytes = Buffer.alloc(300000, 7);
  const sum = crypto.createHash('sha256').update(bytes).digest('hex') + '  ' + name;
  const fetchImpl = async url => {
    if (url.endsWith('/2')) return new Response(sum);
    const chunks = [bytes.subarray(0, 100000), bytes.subarray(100000, 200000), bytes.subarray(200000)];
    return new Response(new ReadableStream({ start(c) { for (const x of chunks) c.enqueue(x); c.close(); } }), { headers: { 'content-length': String(bytes.length) } });
  };
  const seen = [];
  const found = { name, version: '9.0.0', size: bytes.length, github: { setup: 'https://api.github.com/assets/1', sum: 'https://api.github.com/assets/2', auth: 'none' } };
  const ready = await updater.download(found, { fetchImpl, tempDir: temp(t), onProgress: (done, total) => seen.push([done, total]) });
  assert.deepEqual(fs.readFileSync(ready.file), bytes);
  assert.deepEqual(seen.at(-1), [bytes.length, bytes.length]);
  assert.ok(seen.length >= 3);
});

test('only a shown window creates a notifier', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'window.cjs'), 'utf8');
  assert.ok(src.includes("const notify = show ? require('./notify.cjs').createNotifier("), 'tests use show = false and must stay silent');
});
