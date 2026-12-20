'use strict';
// 0.40.0: voice input through Windows dictation on this PC.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { EventEmitter } = require('node:events');
const { setTimeout: wait } = require('node:timers/promises');
const voice = require('../src/voice.cjs');

function fakeRun() {
  const runs = [];
  const run = (exe, args, options) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.written = '';
    child.stdin = { end: text => { child.written += text; }, write: text => { child.written += text; } };
    child.kill = () => { child.killed = true; };
    runs.push({ exe, args, options, child });
    return child;
  };
  return { run, runs };
}
const say = (child, ...events) => child.stdout.emit('data', events.map(e => JSON.stringify(e)).join('\n') + '\n');

test('the helper is Windows PowerShell with a fixed script, a checked language and no secrets in its environment', () => {
  const { run, runs } = fakeRun();
  const events = [];
  const v = voice.createVoice({ emit: e => events.push(e), run, env: { SystemRoot: 'C:\\Windows', TEMP: 'C:\\T', OPENAI_API_KEY: 'sk-secret', GAMBIT_VOICE_WAV: 'x.wav' }, culture: () => 'en-GB' });
  v.start({ culture: 'fr-FR; rm -rf' });
  const { exe, args, options } = runs[0];
  assert.equal(exe, path.join('C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'));
  assert.deepEqual(args.slice(0, 4), ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command']);
  assert.equal(args[4], voice.SCRIPT);
  assert.ok(!voice.SCRIPT.includes('"'));
  assert.equal(options.shell, false);
  assert.equal(options.env.GAMBIT_CULTURE, 'en-GB');
  assert.equal(options.env.OPENAI_API_KEY, undefined);
  assert.equal(options.env.GAMBIT_VOICE_WAV, undefined);
  assert.deepEqual(events, [{ type: 'state', listening: true, starting: true }]);
  // A second start while listening does not start another helper.
  v.start();
  assert.equal(runs.length, 1);
  v.close();
});

test('recognized text, partial text and levels come back as events, even when lines arrive in pieces', () => {
  const { run, runs } = fakeRun();
  const events = [];
  const v = voice.createVoice({ emit: e => events.push(e), run, culture: () => 'en-US' });
  v.start();
  const child = runs[0].child;
  child.stdout.emit('data', 'WARNING: noise\n{"type":"ready","culture":"en-US"}\n{"type":"partial","te');
  child.stdout.emit('data', 'xt":"add a"}\n{"type":"level","level":250}\n{"type":"text","text":"Add a test comma then run it period"}\n');
  child.stdout.emit('data', '{"type":"text","text":"new paragraph"}\nnot json\n');
  assert.deepEqual(events.slice(1), [
    { type: 'state', listening: true, culture: 'en-US' },
    { type: 'partial', text: 'add a' },
    { type: 'level', level: 100 },
    { type: 'text', text: 'Add a test, then run it.' },
    { type: 'text', text: '\n\n' }]);
  assert.ok(v.active());
  say(child, { type: 'end' });
  assert.deepEqual(events.at(-1), { type: 'state', listening: false });
  assert.ok(!v.active());
});

test('spoken punctuation becomes punctuation; ordinary words stay', () => {
  assert.equal(voice.tidy('is this right question mark'), 'is this right?');
  assert.equal(voice.tidy('great exclamation point new line next'), 'great!\nnext');
  assert.equal(voice.tidy('the period of time was long'), 'the period of time was long');
  assert.equal(voice.tidy('done full stop'), 'done.');
  assert.equal(voice.tidy('  '), '');
});

test('Windows problems become clear messages and end the session', () => {
  for (const [code, pattern] of [['NO_RECOGNIZER', /no speech recognizer/], ['NO_MIC', /microphone/i], ['NO_SPEECH', /not available/], ['WHAT', /stopped unexpectedly/]]) {
    const { run, runs } = fakeRun();
    const events = [];
    const v = voice.createVoice({ emit: e => events.push(e), run, culture: () => 'en-US' });
    v.start();
    say(runs[0].child, { type: 'error', code });
    runs[0].child.emit('exit', 3);
    assert.match(events.find(e => e.type === 'error').message, pattern, code);
    assert.deepEqual(events.at(-1), { type: 'state', listening: false });
    assert.ok(!v.active());
  }
  const { run, runs } = fakeRun();
  const events = [];
  voice.createVoice({ emit: e => events.push(e), run, culture: () => 'en-US' }).start();
  runs[0].child.emit('error', Error('spawn failed'));
  assert.match(events.find(e => e.type === 'error').message, /stopped unexpectedly/);
});

test('Stop asks the helper to finish its phrase and ends it if it does not', async () => {
  const { run, runs } = fakeRun();
  const events = [];
  const v = voice.createVoice({ emit: e => events.push(e), run, culture: () => 'en-US' });
  v.start();
  v.stop();
  assert.equal(runs[0].child.written, 'stop\n');
  assert.ok(v.active());
  await wait(2700);
  assert.ok(runs[0].child.killed);
  assert.ok(!v.active());
  assert.deepEqual(events.at(-1), { type: 'state', listening: false });
});

// Real Windows dictation, fed a sentence spoken by Windows' own voice. Skipped
// where Windows has no recognizer or voice (such as Windows Server).
test('Windows dictation recognizes a spoken sentence on this PC', { skip: process.platform !== 'win32' }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-voice-'));
  // The speech helper can hold the WAV a moment after it exits; retry, and never fail the test on cleanup.
  t.after(() => { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {} });
  const wav = path.join(dir, 'speech.wav');
  try {
    execFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-Command', "Add-Type -AssemblyName System.Speech; $s=New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SetOutputToWaveFile($env:WAV); $s.Speak('Please add a test for the settings page.'); $s.Dispose()"],
      { env: { ...process.env, WAV: wav }, windowsHide: true, timeout: 30000 });
  } catch { return t.skip('Windows has no speech voice here'); }
  const events = [];
  const v = voice.createVoice({ emit: e => events.push(e) });
  v.start({ wav });
  for (let i = 0; i < 300 && v.active(); i++) await wait(100);
  v.close();
  const error = events.find(e => e.type === 'error');
  if (error && /no speech recognizer|not available/.test(error.message)) return t.skip('Windows has no recognizer here');
  assert.equal(error, undefined);
  const heard = events.filter(e => e.type === 'text').map(e => e.text).join(' ').toLowerCase();
  assert.match(heard, /test/);
  assert.match(heard, /settings|page/);
});
