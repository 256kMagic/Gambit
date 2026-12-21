'use strict';
// Offline Moonshine voice (0.69): the model download and its checks, the
// microphone page's scheme and permissions, the controller's event flow with a
// stand-in engine and microphone, and the real vendored engine. With
// RELAY_MOONSHINE_DIR pointing at a downloaded model (and its test_wavs/0.wav
// or 0.wav), the real engine also transcribes speech.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { fork } = require('node:child_process');
const { createHash } = require('node:crypto');
const model = require('../src/voice-model.cjs');
const moon = require('../src/voice-moonshine.cjs');
const { createVoiceChoice } = require('../src/voice.cjs');

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'maxwell-moon-'));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const tick = (ms = 0) => new Promise(r => setTimeout(r, ms));
async function until(check, label) {
  for (let i = 0; i < 400; i++) { if (check()) return; await tick(10); }
  throw Error('Timed out: ' + label);
}

function fakeFiles() {
  const a = Buffer.from('encoder bytes '.repeat(500)), b = Buffer.from('tokens\n'.repeat(90));
  return { bytes: { 'a.ort': a, 'b.txt': b }, files: [{ name: 'a.ort', size: a.length, sha256: sha(a) }, { name: 'b.txt', size: b.length, sha256: sha(b) }] };
}
// A fetch that streams each file in three chunks.
function fakeFetch(bytes, { calls = [], override = {} } = {}) {
  return async (url, init) => {
    calls.push(url);
    const name = url.split('/').pop();
    if (override[name]) return override[name](url, init);
    const body = bytes[name];
    if (!body) return { ok: false, status: 404, body: null };
    const third = Math.ceil(body.length / 3);
    return { ok: true, status: 200, url, body: (async function* () { for (let i = 0; i < body.length; i += third) { init?.signal?.throwIfAborted(); yield body.subarray(i, i + third); } })() };
  };
}

test('the model comes from a fixed Hugging Face revision with known sizes and checksums', () => {
  assert.match(model.REVISION, /^[0-9a-f]{40}$/);
  assert.equal(model.url('tokens.txt'), 'https://huggingface.co/csukuangfj2/sherpa-onnx-moonshine-tiny-en-quantized-2026-02-27/resolve/' + model.REVISION + '/tokens.txt');
  assert.deepEqual(model.FILES.map(f => f.name), ['encoder_model.ort', 'decoder_model_merged.ort', 'tokens.txt', 'LICENSE']);
  for (const f of model.FILES) { assert.match(f.sha256, /^[0-9a-f]{64}$/); assert.ok(f.size > 0); }
  assert.equal(model.MB, 44);
});

test('a download writes verified files, reports progress and marks the model ready last', async () => {
  const dir = temp(), { bytes, files } = fakeFiles(), progress = [], calls = [];
  assert.equal(model.status(dir, files).ready, false);
  const done = await model.download(dir, { files, fetch: fakeFetch(bytes, { calls }), onProgress: (d, t) => progress.push([d, t]) });
  assert.equal(done.ready, true);
  assert.equal(model.status(dir, files).ready, true);
  const total = files[0].size + files[1].size;
  assert.deepEqual(progress.at(-1), [total, total]);
  assert.ok(progress.length >= 6);
  assert.ok(progress.every(([d], i) => i === 0 || d >= progress[i - 1][0]), 'progress only grows');
  assert.deepEqual(calls.map(u => u.split('/').pop()), ['a.ort', 'b.txt']);
  assert.ok(calls.every(u => u.includes('/resolve/' + model.REVISION + '/')));
  assert.deepEqual(fs.readFileSync(path.join(model.folder(dir), 'a.ort')), bytes['a.ort']);
  assert.equal(JSON.parse(fs.readFileSync(path.join(model.folder(dir), 'ready.json'), 'utf8')).revision, model.REVISION);
  assert.deepEqual(fs.readdirSync(model.folder(dir)).filter(n => n.endsWith('.part')), []);
  // A second download reuses the verified files and fetches nothing.
  const again = [];
  await model.download(dir, { files, fetch: fakeFetch(bytes, { calls: again }) });
  assert.deepEqual(again, []);
  // Remove deletes the folder.
  assert.equal(model.remove(dir).ready, false);
  assert.equal(fs.existsSync(model.folder(dir)), false);
});

test('a file that fails its checksum, is too large, or comes over plain http is deleted and never marked ready', async () => {
  const { bytes, files } = fakeFiles();
  const wrong = Buffer.from(bytes['b.txt']); wrong[3] ^= 1;
  for (const [label, override, pattern] of [
    ['checksum', { 'b.txt': fakeFetch({ 'b.txt': wrong }) }, /did not match its published checksum/],
    ['too large', { 'b.txt': fakeFetch({ 'b.txt': Buffer.concat([bytes['b.txt'], Buffer.from('x')]) }) }, /larger than expected/],
    ['http', { 'b.txt': async () => ({ ok: true, status: 200, url: 'http://example.invalid/b.txt', body: (async function* () { yield bytes['b.txt']; })() }) }, /insecure address/],
    ['server error', { 'b.txt': async () => ({ ok: false, status: 503, body: null }) }, /HTTP 503/]
  ]) {
    const dir = temp();
    await assert.rejects(model.download(dir, { files, fetch: fakeFetch(bytes, { override }) }), pattern, label);
    const left = fs.readdirSync(model.folder(dir));
    assert.ok(!left.includes('b.txt') && !left.includes('b.txt.part') && !left.includes('ready.json'), label + ': ' + left);
    assert.equal(model.status(dir, files).ready, false, label);
    // The good file is kept for next time.
    assert.ok(await model.fileMatches(path.join(model.folder(dir), 'a.ort'), files[0]), label);
  }
});

test('a download can be stopped part way', async () => {
  const dir = temp(), { bytes, files } = fakeFiles(), stop = new AbortController();
  const fetch = fakeFetch(bytes);
  await assert.rejects(model.download(dir, { files, fetch, signal: stop.signal, onProgress: () => stop.abort() }), { name: 'AbortError' });
  assert.equal(model.status(dir, files).ready, false);
  assert.deepEqual(fs.readdirSync(model.folder(dir)).filter(n => n.endsWith('.part')), []);
});

test('the microphone page loads only its own three files, with a strict policy', () => {
  const read = file => Buffer.from(path.basename(file));
  for (const name of ['voice-capture.html', 'voice-capture.js', 'voice-worklet.js']) {
    const reply = moon.serve('maxwell-voice://app/' + name, read);
    assert.equal(reply.status, 200, name);
    assert.equal(reply.body.toString(), name);
    assert.match(reply.headers['Content-Security-Policy'], /^default-src 'none'; script-src maxwell-voice:;/);
    assert.doesNotMatch(reply.headers['Content-Security-Policy'], /unsafe|connect-src/);
  }
  for (const url of ['maxwell-voice://app/voice-moonshine.cjs', 'maxwell-voice://app/../package.json', 'maxwell-voice://other/voice-capture.js',
    'maxwell-voice://app/voice-capture.js?x=1', 'maxwell-ocr://app/ocr.html', 'https://example.com/voice-capture.js', 'not a url']) {
    assert.equal(moon.serve(url, read).status, 404, url);
  }
  assert.equal(moon.allowedRequest('maxwell-voice://app/voice-worklet.js'), true);
  for (const url of ['https://huggingface.co/', 'file:///C:/x', 'data:text/plain,x', 'maxwell-voice://evil/x']) assert.equal(moon.allowedRequest(url), false, url);
});

test('the voice page may use the microphone and nothing else', () => {
  const page = 'maxwell-voice://app/voice-capture.html';
  assert.equal(moon.allowMedia('media', { requestingUrl: page, mediaTypes: ['audio'] }), true);
  assert.equal(moon.allowMedia('media', { requestingOrigin: 'maxwell-voice://app', mediaType: 'audio' }), true);
  assert.equal(moon.allowMedia('media', { requestingUrl: page, mediaTypes: ['audio', 'video'] }), false);
  assert.equal(moon.allowMedia('media', { requestingUrl: page, mediaTypes: ['video'] }), false);
  assert.equal(moon.allowMedia('media', { requestingUrl: page, mediaTypes: [] }), false);
  assert.equal(moon.allowMedia('media', { requestingUrl: 'https://example.com/', mediaTypes: ['audio'] }), false);
  assert.equal(moon.allowMedia('media', { requestingUrl: 'maxwell-voice://apple/', mediaTypes: ['audio'] }), false);
  for (const permission of ['notifications', 'geolocation', 'display-capture', 'clipboard-read']) assert.equal(moon.allowMedia(permission, { requestingUrl: page, mediaTypes: ['audio'] }), false, permission);
});

test('the voice activity model is copied beside the downloaded model, once', () => {
  const dir = temp();
  let reads = 0;
  const read = () => { reads++; return Buffer.from('vad'); };
  const file = moon.vadCopy(dir, read);
  assert.equal(file, path.join(dir, 'silero_vad.onnx'));
  assert.equal(fs.readFileSync(file, 'utf8'), 'vad');
  fs.writeFileSync(file, 'changed');
  moon.vadCopy(dir, read);
  assert.equal(fs.readFileSync(file, 'utf8'), 'vad');
  assert.equal(reads, 2);
});

// A profile whose model looks downloaded (right sizes, sparse files).
function readyProfile() {
  const dir = temp(), folder = model.folder(dir);
  fs.mkdirSync(folder, { recursive: true });
  for (const f of model.FILES) { const fd = fs.openSync(path.join(folder, f.name), 'w'); fs.ftruncateSync(fd, f.size); fs.closeSync(fd); }
  fs.writeFileSync(path.join(folder, 'ready.json'), JSON.stringify({ revision: model.REVISION }));
  return dir;
}
function stand(dir, options = {}) {
  const events = [], posted = [], log = [];
  let engine = null, capture = null;
  const voice = moon.createMoonshine({ profileDir: dir, emit: e => events.push(e), electron: {}, ...options,
    fork: () => {
      const handlers = { message: [], exit: [] };
      engine = { posted, killed: false, say: m => handlers.message.forEach(f => f(m)), exit: c => handlers.exit.forEach(f => f(c)) };
      return { post: m => { posted.push(m); options.onPost?.(m, engine); }, onMessage: f => handlers.message.push(f), onExit: f => handlers.exit.push(f), kill: () => { engine.killed = true; log.push('kill'); } };
    },
    capture: (_el, onStatus) => { capture = { onStatus, closed: false }; log.push('capture'); return () => { capture.closed = true; log.push('close capture'); }; } });
  return { voice, events, posted, log, engine: () => engine, capture: () => capture };
}

test('Moonshine dictation: engine, microphone, text and stop, in order', async () => {
  const dir = readyProfile();
  const s = stand(dir);
  assert.deepEqual(s.voice.start(), { listening: true });
  assert.equal(s.voice.active(), true);
  assert.deepEqual(s.events[0], { type: 'state', listening: true, starting: true });
  await until(() => s.posted.length, 'engine start');
  const start = s.posted[0];
  assert.equal(start.type, 'start');
  const folder = model.folder(dir);
  assert.deepEqual(start.files, { encoder: path.join(folder, 'encoder_model.ort'), decoder: path.join(folder, 'decoder_model_merged.ort'), tokens: path.join(folder, 'tokens.txt'), vad: path.join(folder, 'silero_vad.onnx') });
  assert.deepEqual(fs.readFileSync(start.files.vad), fs.readFileSync(path.join(__dirname, '..', 'vendor', 'sherpa-onnx', 'silero_vad.onnx')));
  assert.equal(s.capture(), null, 'the microphone waits for the engine');
  s.engine().say({ type: 'ready' });
  await until(() => s.capture(), 'capture');
  assert.equal(s.events.some(e => e.type === 'state' && e.listening && !e.starting), false, 'not listening until the microphone is ready');
  s.capture().onStatus({ type: 'ready' });
  await until(() => s.events.some(e => e.type === 'state' && e.listening && !e.starting), 'listening');
  // Audio goes to the engine; bad blocks are dropped.
  const block = new Float32Array(1600).fill(0.1);
  s.capture().onStatus({ type: 'audio', samples: block, level: 250 });
  s.capture().onStatus({ type: 'audio', samples: [1, 2, 3], level: 5 });
  s.capture().onStatus({ type: 'audio', samples: new Float32Array(16001), level: 5 });
  assert.deepEqual(s.posted.slice(1), [{ type: 'audio', samples: block }]);
  assert.deepEqual(s.events.filter(e => e.type === 'level'), [{ type: 'level', level: 100 }]);
  s.engine().say({ type: 'speech', on: true });
  s.engine().say({ type: 'speech', on: false });
  s.engine().say({ type: 'text', text: 'Fix the log new line then run the tests period' });
  assert.deepEqual(s.events.filter(e => e.type === 'partial').map(e => e.text).slice(-2), ['Hearing you…', 'Writing it down…']);
  assert.deepEqual(s.events.filter(e => e.type === 'text'), [{ type: 'text', text: 'Fix the log\nthen run the tests.' }]);
  // Stop: the microphone goes off at once, the engine finishes the phrase, then ends.
  assert.deepEqual(s.voice.stop(), { listening: false });
  assert.equal(s.capture().closed, true);
  assert.deepEqual(s.posted.at(-1), { type: 'stop' });
  s.capture().onStatus({ type: 'audio', samples: block, level: 1 });
  assert.equal(s.posted.filter(m => m.type === 'audio').length, 1, 'no audio after stop');
  s.engine().say({ type: 'text', text: 'last words' });
  s.engine().say({ type: 'end' });
  assert.deepEqual(s.events.filter(e => e.type === 'text').at(-1), { type: 'text', text: 'last words' });
  assert.deepEqual(s.events.at(-1), { type: 'state', listening: false });
  assert.equal(s.voice.active(), false);
  assert.equal(s.events.some(e => e.type === 'error'), false);
});

test('Moonshine reports a blocked microphone, a model that will not load and an engine crash', async () => {
  for (const [label, act, message] of [
    ['microphone', async s => { s.engine().say({ type: 'ready' }); await until(() => s.capture(), 'capture'); s.capture().onStatus({ type: 'error', code: 'NO_MIC' }); }, moon.MESSAGES.NO_MIC],
    ['model', async s => s.engine().say({ type: 'error', code: 'MODEL', detail: 'bad file' }), moon.MESSAGES.MODEL],
    ['crash', async s => { s.engine().say({ type: 'ready' }); await until(() => s.capture(), 'capture'); s.capture().onStatus({ type: 'ready' }); await tick(5); s.engine().exit(1); }, moon.MESSAGES.FAILED]
  ]) {
    const s = stand(readyProfile());
    s.voice.start();
    await until(() => s.posted.length, label + ' engine');
    await act(s);
    await until(() => !s.voice.active(), label + ' end');
    assert.deepEqual(s.events.filter(e => e.type === 'error'), [{ type: 'error', message }], label);
    assert.deepEqual(s.events.at(-1), { type: 'state', listening: false }, label);
    assert.equal(s.engine().killed, true, label);
    if (s.capture()) assert.equal(s.capture().closed, true, label);
    // It can start again afterwards.
    s.voice.start();
    assert.equal(s.voice.active(), true, label);
    s.voice.close();
  }
});

test('without the model, Moonshine downloads it first and shows progress; a failed download says why', async () => {
  const dir = temp();
  const progress = [];
  const s = stand(dir, { fetch: async () => ({ ok: false, status: 404, body: null }) });
  s.voice.start();
  await until(() => !s.voice.active(), 'download failure');
  progress.push(...s.events.filter(e => e.type === 'partial').map(e => e.text));
  assert.match(progress[0], /^Downloading the Moonshine voice model \(44 MB, once\)/);
  assert.match(s.events.find(e => e.type === 'error').message, /download failed \(HTTP 404\)/);
  assert.equal(s.engine(), null, 'no engine without a model');
  // Stopping during the download cancels it quietly.
  let seen = null;
  const t = stand(temp(), { fetch: (_url, init) => new Promise((_r, reject) => { seen = init.signal; init.signal.addEventListener('abort', () => reject(init.signal.reason)); }) });
  t.voice.start();
  await until(() => seen, 'download started');
  t.voice.stop();
  await until(() => !t.voice.active(), 'cancelled');
  assert.equal(seen.aborted, true);
  assert.equal(t.events.some(e => e.type === 'error'), false);
  assert.deepEqual(t.events.at(-1), { type: 'state', listening: false });
});

test('Settings picks the engine; a session keeps the engine it started with', () => {
  const log = [];
  const make = name => { let on = false; return { start: () => { log.push(name + ' start'); on = true; return { listening: true }; }, stop: () => { log.push(name + ' stop'); on = false; return { listening: false }; }, active: () => on, close: () => { log.push(name + ' close'); on = false; } }; };
  let choice, made = 0;
  const windows = make('windows'), moonshine = make('moonshine');
  const voice = createVoiceChoice({ windows, moonshine: () => { made++; return moonshine; }, choice: () => choice });
  voice.start();
  assert.equal(made, 0, 'Moonshine is not loaded unless chosen');
  choice = 'moonshine';
  voice.start();
  voice.stop();
  voice.start();
  choice = undefined;
  voice.close();
  voice.start();
  assert.deepEqual(log, ['windows start', 'windows stop', 'moonshine start', 'moonshine close', 'windows start']);
});

test('the vendored sherpa-onnx engine loads, and its process reports a model it cannot load', async () => {
  const { loadSherpa, createEngine } = require('../src/voice-engine.cjs');
  const sherpa = loadSherpa();
  assert.equal(typeof sherpa.asr.OfflineRecognizer, 'function');
  assert.equal(typeof sherpa.vad.createVad, 'function');
  const missing = path.join(temp(), 'missing.ort');
  assert.throws(() => createEngine({ encoder: missing, decoder: missing, tokens: missing, vad: missing }, sherpa));
  const child = fork(path.join(__dirname, '..', 'src', 'voice-engine.cjs'), [], { serialization: 'advanced', stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  const reply = await new Promise((resolve, reject) => { child.once('message', resolve); child.once('error', reject); child.send({ type: 'start', files: { encoder: missing, decoder: missing, tokens: missing, vad: missing } }); });
  assert.equal(reply.type, 'error');
  assert.equal(reply.code, 'MODEL');
  const code = await new Promise(r => child.once('exit', r));
  assert.equal(code, 1);
});

// 16 kHz mono samples from a 16-bit PCM WAV file.
function wav16k(file) {
  const b = fs.readFileSync(file);
  let o = 12, rate, ch, data;
  while (o < b.length) { const id = b.toString('ascii', o, o + 4), n = b.readUInt32LE(o + 4); if (id === 'fmt ') { ch = b.readUInt16LE(o + 10); rate = b.readUInt32LE(o + 12); } if (id === 'data') data = b.subarray(o + 8, o + 8 + n); o += 8 + n + (n & 1); }
  const n = data.length / 2 / ch, x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = data.readInt16LE(i * ch * 2) / 32768;
  const m = Math.floor(n * 16000 / rate), y = new Float32Array(m);
  for (let i = 0; i < m; i++) { const t = i * rate / 16000, j = Math.floor(t), f = t - j; y[i] = x[j] * (1 - f) + (x[Math.min(j + 1, n - 1)] || 0) * f; }
  return y;
}
const modelDir = process.env.RELAY_MOONSHINE_DIR;
const sample = modelDir && [path.join(modelDir, 'test_wavs', '0.wav'), path.join(modelDir, '0.wav')].find(f => fs.existsSync(f));

test('the real engine process transcribes speech in 100 ms blocks', { skip: sample ? false : 'set RELAY_MOONSHINE_DIR to a downloaded Moonshine model' }, async () => {
  const child = fork(path.join(__dirname, '..', 'src', 'voice-engine.cjs'), [], { serialization: 'advanced', stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  const messages = [];
  child.on('message', m => messages.push(m));
  child.send({ type: 'start', files: { encoder: path.join(modelDir, 'encoder_model.ort'), decoder: path.join(modelDir, 'decoder_model_merged.ort'), tokens: path.join(modelDir, 'tokens.txt'), vad: path.join(__dirname, '..', 'vendor', 'sherpa-onnx', 'silero_vad.onnx') } });
  await until(() => messages.some(m => m.type === 'ready'), 'engine ready');
  const speech = wav16k(sample), audio = new Float32Array(8000 + speech.length + 16000);
  audio.set(speech, 8000);
  for (let i = 0; i < audio.length; i += 1600) child.send({ type: 'audio', samples: audio.slice(i, i + 1600) });
  child.send({ type: 'stop' });
  await new Promise(r => child.once('exit', r));
  assert.deepEqual(messages.filter(m => m.type === 'speech').map(m => m.on), [true, false]);
  assert.deepEqual(messages.filter(m => m.type === 'text').map(m => m.text), ['Ask not what your country can do for you. Ask what you can do for your country.']);
  assert.equal(messages.at(-1).type, 'end');
});
