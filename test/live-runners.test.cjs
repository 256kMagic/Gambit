'use strict';
// Running live checks (0.75): results are recorded as automatic, a check that
// cannot run here is reported without a record, and errors become a failure.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const runners = require('../src/live-runners.cjs');
const live = require('../src/live-checks.cjs');

const host = () => ({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'maxwell-runner-')), clis: {} });
function swap(t, id, fn) {
  const saved = runners.RUNNERS[id];
  runners.RUNNERS[id] = fn;
  t.after(() => { runners.RUNNERS[id] = saved; });
}

test('every automatic check is a live check, and the guided ones have no runner', () => {
  assert.equal(typeof runners.RUNNERS['easy-swarm'], 'function', 'Easy Swarm runs since 0.77');
  const ids = live.CHECKS.map(c => c.id);
  for (const id of Object.keys(runners.AUTO)) { assert.ok(ids.includes(id), id); assert.equal(typeof runners.RUNNERS[id], 'function', id); }
  assert.deepEqual(Object.keys(runners.SELF), ['update']);
  for (const id of ['colab-a', 'update']) assert.ok(!runners.RUNNERS[id], id);
  const listed = live.list(host().dir);
  assert.equal(listed.find(c => c.id === 'ocr').auto, runners.AUTO.ocr);
  assert.equal(listed.find(c => c.id === 'update').self, runners.SELF.update);
  assert.equal(listed.find(c => c.id === 'colab-a').auto, '');
});

test('a run records its result as automatic, with the version', async t => {
  const h = host();
  swap(t, 'ocr', async () => ({ result: 'pass', note: 'read it' }));
  assert.deepEqual(await runners.run('ocr', { host: h, version: '0.75.0' }), { ran: true, result: 'pass', note: 'read it' });
  const last = live.list(h.dir).find(c => c.id === 'ocr').last;
  assert.equal(last.result, 'pass');
  assert.equal(last.note, 'Automatic: read it');
  assert.equal(last.version, '0.75.0');
});

test('a check that cannot run here is not recorded; an error is a recorded failure', async t => {
  const h = host();
  await assert.rejects(runners.run('grok-pictures', { host: h, version: '0.75.0' }).then(r => { if (!r.ran) throw Error(r.note); }), /Grok Build is not installed/);
  assert.equal(live.list(h.dir).find(c => c.id === 'grok-pictures').last, null);
  swap(t, 'ocr', async () => { throw Error('Boom at C:\\Users\\x\\file.png'); });
  const r = await runners.run('ocr', { host: h, version: '0.75.0' });
  assert.equal(r.result, 'fail');
  assert.equal(live.list(h.dir).find(c => c.id === 'ocr').last.note, 'Automatic: Boom at <path>');
  await assert.rejects(runners.run('colab-a', { host: h, version: '0.75.0' }), /needs you/);
});

test('one check runs at a time', async t => {
  const h = host();
  let release;
  swap(t, 'ocr', () => new Promise(r => { release = () => r({ result: 'pass', note: '' }); }));
  const first = runners.run('ocr', { host: h, version: '0.75.0' });
  await assert.rejects(runners.run('ocr', { host: h, version: '0.75.0' }), /already running/);
  release();
  await first;
});

test('PCM16 WAV samples become floats and words compare loosely', () => {
  const data = Buffer.alloc(8); data.writeInt16LE(16384, 0); data.writeInt16LE(-32768, 2);
  const head = Buffer.alloc(36); head.write('RIFF', 0); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16);
  const chunk = Buffer.alloc(8); chunk.write('data', 0); chunk.writeUInt32LE(4, 4);
  const samples = runners.pcm16(Buffer.concat([head, chunk, data.subarray(0, 4)]));
  assert.deepEqual([...samples], [0.5, -1]);
  assert.throws(() => runners.pcm16(Buffer.alloc(44)), /could not be read/);
  assert.deepEqual(runners.words('The QUICK, brown fox.'), ['the', 'quick', 'brown', 'fox']);
});

test('Easy Swarm needs two signed-in coding assistants, and says so without recording', async () => {
  const h = { ...host(), view: () => ({ connections: { claude: { available: true, signedIn: true }, codex: { available: false } } }) };
  const r = await runners.run('easy-swarm', { host: h, version: '0.77.0' });
  assert.deepEqual(r, { ran: false, note: 'Easy Swarm needs two signed-in coding assistants; this PC has only Claude.' });
  assert.equal(live.list(h.dir).find(c => c.id === 'easy-swarm').last, null);
});

test('OpenCode passes even when Windows still holds its folder at cleanup (0.82.2)', async () => {
  let held = '';
  const h = { dir: host().dir, clis: { opencode: { available: true } }, options: id => ({ id, model: '' }),
    cli: { async runCli({ cwd, prompt }) {
      fs.writeFileSync(path.join(cwd, 'live-check.txt'), /exactly: (\S+)/.exec(prompt)[1]);
      // Like OpenCode shutting down: a process still running in the folder after the reply ends
      // makes Windows refuse to delete it for a moment.
      held = cwd;
      const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 800)'], { cwd, stdio: 'ignore' });
      await new Promise(r => child.once('spawn', r));
      return { text: 'done' };
    } } };
  const out = await runners.RUNNERS.opencode({ host: h });
  assert.equal(out.result, 'pass', out.note);
  assert.ok(!fs.existsSync(held), 'the folder is removed once released');
});

test('discard never throws', async () => {
  await assert.doesNotReject(runners.discard(path.join(os.tmpdir(), 'maxwell-missing-' + Date.now())));
});
