'use strict';
// Running live checks (0.75). Each runner does the real thing on this PC with
// the user's own sign-ins and tools, after the user chose Run: OCR reads a page
// Maxwell draws, Grok Build names a word in a picture, OpenCode writes a file in
// a temporary folder, the Time starter MCP server answers a call, and Moonshine
// transcribes a sentence spoken by Windows' speech synthesizer. Easy Swarm and
// Colab stay guided, and Update now records itself when Maxwell reopens.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const childProcess = require('node:child_process');
const { randomInt } = require('node:crypto');

const TIME_MS = 5 * 60_000;
// Which checks have a runner, and what each one uses, for the page.
const AUTO = {
  ocr: 'Reads a page Maxwell draws, on this PC.',
  'grok-pictures': 'Sends Grok Build one small picture with your Grok sign-in.',
  opencode: 'Asks OpenCode to write one file in a temporary folder, with your OpenCode sign-in.',
  'mcp-starter': 'Starts the Time starter server (downloads mcp-server-time once with uv) and asks it the time in Tokyo.',
  moonshine: 'Has Windows say a sentence and transcribes it with Moonshine (downloads the 44 MB model once).'
};
const SELF = { update: 'Records itself when Update now reopens Maxwell on a new version.' };
const WORDS = ['ORANGE', 'PLANET', 'GUITAR', 'WINDOW', 'TURTLE', 'CASTLE', 'ROCKET', 'BRIDGE'];
const SENTENCE = 'The quick brown fox jumps over the lazy dog.';
const words = text => String(text || '').toLowerCase().replace(/[^a-z ]+/g, ' ').split(/\s+/).filter(Boolean);

// A PNG of text, drawn in a hidden window.
async function picture(electron, html, width = 900, height = 260) {
  const win = new electron.BrowserWindow({ show: false, width, height, webPreferences: { sandbox: true, javascript: false } });
  try {
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<body style="margin:0;background:#fff;color:#111;font:bold 64px Arial,sans-serif;padding:60px">' + html + '</body>'));
    for (let i = 0; i < 8; i++) {
      try { const image = await win.webContents.capturePage(); if (!image.isEmpty()) return image.toPNG(); } catch {}
      await new Promise(r => setTimeout(r, 300));
    }
    throw Error('Maxwell could not draw the test picture.');
  } finally { if (!win.isDestroyed()) win.destroy(); }
}

function temp(name) { return fs.mkdtempSync(path.join(os.tmpdir(), 'maxwell-live-' + name + '-')); }
function needCli(host, id, label) {
  if (!host.clis?.[id]?.available) throw Object.assign(Error(label + ' is not installed. Install it from Connections, then run this check again.'), { skip: true });
}
const quiet = { onDelta: () => {}, onStatus: () => {} };

const RUNNERS = {
  async ocr({ electron }) {
    const ocr = require('./ocr.cjs');
    const bytes = await picture(electron, 'Maxwell live check<br>reads this page');
    const read = await ocr.recognize({ type: 'image', bytes, mime: 'image/png' });
    const got = words(read.text).join(' ');
    if (!/maxwell live check/.test(got)) return { result: 'fail', note: 'OCR read: ' + read.text.slice(0, 120) };
    return { result: 'pass', note: 'OCR read the test page correctly.' };
  },
  async 'grok-pictures'({ host, electron, signal }) {
    needCli(host, 'grok', 'Grok Build');
    const word = WORDS[randomInt(WORDS.length)];
    const bytes = await picture(electron, word);
    const cwd = temp('grok');
    try {
      const reply = await host.cli.runCli({ ...host.options('grok'), ...quiet, signal, cwd, allowEdits: false, accessLevel: 'read',
        prompt: 'This is an automatic check. Reply with only the single word written in the attached picture, nothing else.',
        images: [{ mime: 'image/png', data: bytes.toString('base64'), name: 'live-check.png' }] });
      const text = String(reply?.text || '').trim();
      if (!words(text).includes(word.toLowerCase())) return { result: 'fail', note: 'Grok Build replied "' + text.slice(0, 80) + '" for ' + word + '.' };
      return { result: 'pass', note: 'Grok Build read ' + word + ' from the picture.' };
    } finally { fs.rmSync(cwd, { recursive: true, force: true }); }
  },
  async opencode({ host, signal }) {
    needCli(host, 'opencode', 'OpenCode');
    const cwd = temp('opencode');
    const token = 'maxwell-' + randomInt(1e6, 1e7);
    try {
      await host.cli.runCli({ ...host.options('opencode'), ...quiet, signal, cwd, allowEdits: true, accessLevel: 'edit', chatAccess: 'project',
        prompt: 'This is an automatic check. Create a file named live-check.txt in the current folder containing exactly: ' + token + '\nDo nothing else.' });
      let content = '';
      try { content = fs.readFileSync(path.join(cwd, 'live-check.txt'), 'utf8').trim(); } catch {}
      if (content !== token) return { result: 'fail', note: content ? 'The file held "' + content.slice(0, 60) + '".' : 'OpenCode did not create the file.' };
      return { result: 'pass', note: 'OpenCode created the file with the right content at Project edits.' };
    } finally { fs.rmSync(cwd, { recursive: true, force: true }); }
  },
  async 'mcp-starter'({ host }) {
    const { resolvePreset } = require('./mcp-presets.cjs');
    const { McpClient } = require('./mcp-client.cjs');
    const work = temp('mcp');
    let client;
    try {
      let resolved;
      try { resolved = await resolvePreset('time', { profile: host.dir, work }); }
      catch (error) { throw Object.assign(error, { skip: true }); }
      client = new McpClient(resolved.config, { timeoutMs: 240_000 });
      await client.connect();
      const listed = await client.list();
      if (!listed.tools.some(t => t.name === 'get_current_time')) return { result: 'fail', note: 'The Time server did not offer get_current_time.' };
      const answer = await client.callTool('get_current_time', { timezone: 'Asia/Tokyo' });
      if (answer.isError || !/Asia\/Tokyo/.test(answer.text)) return { result: 'fail', note: 'The Time server answered: ' + answer.text.slice(0, 120) };
      return { result: 'pass', note: 'The Time starter server connected and answered a tool call.' };
    } finally {
      await client?.close().catch(() => {});
      fs.rmSync(work, { recursive: true, force: true });
    }
  },
  async moonshine({ host, electron, signal }) {
    const model = require('./voice-model.cjs');
    if (!model.status(host.dir).ready) await model.download(host.dir, { fetch: (...a) => electron.net.fetch(...a), signal });
    const dir = temp('voice');
    try {
      const wav = path.join(dir, 'speech.wav');
      speak(SENTENCE, wav);
      const samples = pcm16(fs.readFileSync(wav));
      const text = await transcribe(host, electron, samples, signal);
      const heard = words(text), want = words(SENTENCE);
      const hits = want.filter(w => heard.includes(w)).length;
      if (hits < want.length - 2) return { result: 'fail', note: 'Moonshine heard: ' + (text || 'nothing').slice(0, 120) };
      return { result: 'pass', note: 'Moonshine heard "' + text.slice(0, 80) + '".' };
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
};

// Windows' own speech synthesizer writes 16 kHz mono 16-bit PCM.
function speak(text, file) {
  const script = 'Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; ' +
    '$f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono); ' +
    '$s.SetOutputToWaveFile($env:MAXWELL_WAV, $f); $s.Speak($env:MAXWELL_SAY); $s.Dispose()';
  const result = childProcess.spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
    { env: { ...process.env, MAXWELL_WAV: file, MAXWELL_SAY: text }, windowsHide: true, timeout: 60_000 });
  if (result.status !== 0 || !fs.existsSync(file)) throw Object.assign(Error('Windows speech synthesis is not available on this PC, so Moonshine cannot be checked automatically.'), { skip: true });
}
// The samples of a PCM16 mono WAV file as floats.
function pcm16(buffer) {
  let at = 12;
  while (at + 8 <= buffer.length) {
    const id = buffer.toString('ascii', at, at + 4), size = buffer.readUInt32LE(at + 4);
    if (id === 'data') {
      const end = Math.min(buffer.length, at + 8 + size), out = new Float32Array((end - at - 8) >> 1);
      for (let i = 0; i < out.length; i++) out[i] = buffer.readInt16LE(at + 8 + i * 2) / 32768;
      return out;
    }
    at += 8 + size + (size & 1);
  }
  throw Error('The test speech could not be read.');
}
// Runs the same engine process as dictation and collects its text.
function transcribe(host, electron, samples, signal) {
  const model = require('./voice-model.cjs');
  const { vadCopy } = require('./voice-moonshine.cjs');
  const dir = model.status(host.dir).dir;
  const files = { encoder: path.join(dir, 'encoder_model.ort'), decoder: path.join(dir, 'decoder_model_merged.ort'), tokens: path.join(dir, 'tokens.txt'), vad: vadCopy(dir) };
  const child = electron.utilityProcess.fork(path.join(__dirname, 'voice-engine.cjs'), [], { serviceName: 'Maxwell voice check', stdio: 'ignore' });
  return new Promise((resolve, reject) => {
    const text = [];
    const stop = () => { try { child.kill(); } catch {} };
    signal?.addEventListener('abort', () => { stop(); reject(Error('Stopped.')); }, { once: true });
    child.on('exit', () => resolve(text.join(' ')));
    child.on('message', m => {
      if (m?.type === 'ready') {
        // A second of silence after the speech lets the voice detector close the phrase.
        const all = new Float32Array(samples.length + 16000);
        all.set(samples);
        for (let at = 0; at < all.length; at += 16000) child.postMessage({ type: 'audio', samples: all.slice(at, at + 16000) });
        child.postMessage({ type: 'stop' });
      } else if (m?.type === 'text') text.push(m.text);
      else if (m?.type === 'error') { stop(); reject(Error('Moonshine could not run: ' + (m.detail || m.code))); }
    });
    child.postMessage({ type: 'start', files });
  });
}

let running = null;
// Runs one check and records the result. A check that cannot run here (not
// installed, no uv, no speech synthesis) is returned as a note, not recorded.
async function run(id, { host, electron, version, record = require('./live-checks.cjs').record }) {
  if (!Object.hasOwn(RUNNERS, id)) throw Error('This check needs you; follow its steps.');
  if (running) throw Error('A live check is already running.');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIME_MS);
  running = controller;
  try {
    let outcome;
    try { outcome = await RUNNERS[id]({ host, electron, signal: controller.signal }); }
    catch (error) {
      if (error?.skip) return { ran: false, note: error.message };
      outcome = { result: 'fail', note: controller.signal.aborted ? 'Stopped after 5 minutes.' : String(error?.message || error).slice(0, 200) };
    }
    record(host.dir, id, outcome.result, 'Automatic: ' + outcome.note, version);
    return { ran: true, ...outcome };
  } finally { clearTimeout(timer); running = null; }
}

module.exports = { AUTO, SELF, RUNNERS, run, pcm16, words };
