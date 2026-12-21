'use strict';
// Desktop exercise for 0.69, offline Moonshine voice. Chromium's fake
// microphone feeds a WAV file to the real hidden microphone page (scheme,
// permission, audio worklet, 16 kHz blocks over IPC). A stand-in engine checks
// the audio and answers; then Settings shows the engine choice and model note.
// With RELAY_MOONSHINE_DIR set to a downloaded model, the real engine runs in
// its utility process from the archive and its text lands in the message box.
const { app, safeStorage, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const root = path.resolve(__dirname, '..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-ui-'));
app.setPath('userData', profile);
const src = process.argv.includes('--archive') ? path.join(root, 'dist', 'Maxwell', 'resources/app.asar/src') : path.join(root, 'src');
const modelDir = process.env.RELAY_MOONSHINE_DIR;
const speech = modelDir && [path.join(modelDir, 'test_wavs', '0.wav'), path.join(modelDir, '0.wav')].find(f => fs.existsSync(f));

// Without a model, a 1.5 s tone stands in for speech.
function toneWav(file) {
  const rate = 48000, n = rate * 1.5, data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) data.writeInt16LE(Math.round(Math.sin(i * 2 * Math.PI * 440 / rate) * 8000), i * 2);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
  fs.writeFileSync(file, Buffer.concat([head, data]));
  return file;
}
const audioFile = speech || toneWav(path.join(profile, 'tone.wav'));
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
app.commandLine.appendSwitch('use-file-for-fake-audio-capture', audioFile);
require(path.join(src, 'file-window.cjs')).registerScheme();

const { Host } = require(path.join(src, 'host.cjs'));
const { createWindow } = require(path.join(src, 'window.cjs'));
const { createVoiceChoice } = require(path.join(src, 'voice.cjs'));
const moon = require(path.join(src, 'voice-moonshine.cjs'));
const model = require(path.join(src, 'voice-model.cjs'));
const cli = require(path.join(src, 'cli.cjs'));
cli.listModels = async ({ id }) => cli.fallbackModels(id);
cli.runCli = async () => ({ text: 'Done.' });

// A model folder that looks downloaded, so the stand-in engine path skips the download.
function markReady() {
  const folder = model.folder(profile);
  fs.mkdirSync(folder, { recursive: true });
  for (const f of model.FILES) {
    const target = path.join(folder, f.name);
    if (modelDir) fs.copyFileSync(path.join(modelDir, f.name), target);
    else { const fd = fs.openSync(target, 'w'); fs.ftruncateSync(fd, f.size); fs.closeSync(fd); }
  }
  fs.writeFileSync(path.join(folder, 'ready.json'), JSON.stringify({ revision: model.REVISION }));
}

async function smoke() {
  const host = new Host({ dir: profile, vault:await require(path.join(src,'vault.cjs')).createVault({storage:safeStorage,dir:profile}), cli, api: { checkApi: async () => ({ models: [] }) }, readMeters: async () => ({}) });
  await host.scan();
  host.db.prefs.voiceEngine = 'moonshine';
  markReady();
  const emit = event => { if (process.env.MOON_DEBUG && event.type !== 'level') console.log('VOICE', JSON.stringify(event)); host.push('voice', event); };
  // Stand-in engine: counts audio blocks, answers after one second of sound.
  const blocks = [];
  let engineLog = [], realEngine = false;
  const fakeFork = () => {
    const handlers = { message: [], exit: [] };
    const say = m => setImmediate(() => handlers.message.forEach(f => f(m)));
    return {
      post(m) {
        engineLog.push(m.type);
        if (m.type === 'start') say({ type: 'ready' });
        if (m.type === 'audio') { blocks.push(m.samples); if (blocks.length === 10) say({ type: 'text', text: 'hello from the microphone' }); }
        if (m.type === 'stop') { say({ type: 'end' }); }
      },
      onMessage: f => handlers.message.push(f), onExit: f => handlers.exit.push(f), kill: () => engineLog.push('kill')
    };
  };
  const moonshine = moon.createMoonshine({ emit, profileDir: profile, fork: fakeFork });
  let real = null;
  host.voice = createVoiceChoice({ windows: { start() { throw Error('Windows dictation should not start'); }, stop() {}, active: () => false, close() {} },
    moonshine: () => (realEngine ? real : moonshine), choice: () => host.db.prefs.voiceEngine });
  const win = await createWindow(host, false);
  const web = win.webContents, errors = [];
  web.on('console-message', event => { if (event.level === 'error') { errors.push(event.message); console.log('UI', event.message?.slice(0, 170)); } });
  web.setBackgroundThrottling(false);
  const run = code => web.executeJavaScript(code);
  const until = async (code, label, tries = 300) => {
    for (let i = 0; i < tries; i++) { if (await run('!!(' + code + ')')) return; await wait(50); }
    throw Error('Timed out ' + (label || code) + ' ' + await run('document.body.innerText.slice(-300)'));
  };
  const box = 'document.querySelector("#message")';
  await until('typeof state!=="undefined"&&state&&document.querySelector("#tools [data-do=voice]")');
  const windowsBefore = BrowserWindow.getAllWindows().length;

  // The real microphone page captures the fake device and sends 16 kHz blocks.
  await run('document.querySelector("#tools [data-do=voice]").click()');
  await until('document.querySelector(".voiceChip")', 'chip');
  await until(box + ".value.includes(\"hello from the microphone\")", "stand-in text", 400);
  assert.equal(BrowserWindow.getAllWindows().length, windowsBefore + 1, 'one hidden microphone window');
  const hidden = BrowserWindow.getAllWindows().find(w => w !== win);
  assert.equal(hidden.isVisible(), false);
  assert.equal(hidden.webContents.getURL(), 'maxwell-voice://app/voice-capture.html');
  assert.equal(await hidden.webContents.executeJavaScript('typeof require + typeof process + Object.keys(window.maxwellVoice).join()'), 'undefinedundefinedaudio,status');
  assert.ok(blocks.length >= 10);
  assert.ok(blocks.every(b => b instanceof Float32Array && b.length === 1600), 'blocks of 100 ms at 16 kHz');
  const peak = Math.max(...blocks.slice(2, 10).map(b => b.reduce((m, v) => Math.max(m, Math.abs(v)), 0)));
  assert.ok(peak > 0.01, 'the blocks carry sound, peak ' + peak);
  await until('document.querySelector(".voiceChip")?.style.getPropertyValue("--level")', 'sound level');
  console.log('PASS · the hidden microphone page sends 16 kHz audio blocks and the text reaches the message box (peak ' + peak.toFixed(3) + ')');

  // Stopping closes the microphone window and lets the engine finish.
  await run('document.querySelector(".voiceChip [data-do=voice]").click()');
  await until('!document.querySelector(".voiceChip")', 'stopped');
  for (let i = 0; i < 40 && BrowserWindow.getAllWindows().length > windowsBefore; i++) await wait(50);
  assert.equal(BrowserWindow.getAllWindows().length, windowsBefore, 'the microphone window is gone');
  for (let i = 0; i < 100 && moonshine.active(); i++) await wait(20);
  assert.deepEqual(engineLog.filter(t => t !== 'audio'), ['start', 'stop', 'kill']);
  console.log('PASS · stopping closes the microphone at once and the engine finishes');

  // Settings: the engine choice and the model note; saving keeps the choice.
  await run('invoke("prefs")');
  await until('document.querySelector("#voiceEngine")?.value==="moonshine"', 'voice setting');
  await until('document.querySelector("#voiceModelNote [data-do=voiceModelRemove]")', 'model note');
  assert.match(await run('document.querySelector("#voiceModelNote").textContent'), /The Moonshine model is downloaded \(44 MB\)/);
  await run('document.querySelector("#voiceEngine").scrollIntoView({block:"center"})');
  await wait(500);
  fs.mkdirSync(path.join(root, 'dist', 'preview'), { recursive: true });
  fs.writeFileSync(path.join(root, 'dist', 'preview', 'moonshine-settings.png'), (await web.capturePage()).toPNG());
  await run('document.querySelector("#voiceEngine").value="windows";invoke("savePrefs")');
  for (let i = 0; i < 60 && host.db.prefs.voiceEngine !== 'windows'; i++) await wait(50);
  assert.equal(host.db.prefs.voiceEngine, 'windows');
  await run('invoke("prefs")');
  await until('document.querySelector("#voiceEngine")?.value==="windows"', 'saved choice');
  await run('document.querySelector("#voiceEngine").value="moonshine";invoke("savePrefs")');
  for (let i = 0; i < 60 && host.db.prefs.voiceEngine !== 'moonshine'; i++) await wait(50);
  assert.equal(host.db.prefs.voiceEngine, 'moonshine');
  console.log('PASS · Settings shows the voice engine and model, and saves the choice');

  if (speech) {
    // The real engine in its utility process, loaded from the archive.
    realEngine = true;
    real = moon.createMoonshine({ emit, profileDir: profile });
    await run(box + '.value="";' + box + '.dispatchEvent(new Event("input"))');
    await run('document.querySelector("#tools [data-do=voice]").click()');
    await until(box + '.value.toLowerCase().includes("what your country can do for you")', 'real transcription', 1200);
    await run('document.querySelector(".voiceChip [data-do=voice]").click()');
    await until('!document.querySelector(".voiceChip")', 'real stop', 400);
    // The engine writes the phrase in progress before the session ends.
    for (let i = 0; i < 300 && host.voice.active(); i++) await wait(50);
    assert.equal(host.voice.active(), false);
    console.log('PASS · the real Moonshine engine transcribed the microphone: ' + JSON.stringify((await run(box + '.value')).slice(0, 90)));
  } else {
    console.log('SKIP · real Moonshine transcription (set RELAY_MOONSHINE_DIR to a downloaded model)');
  }

  // Removing the model from Settings.
  await run('invoke("prefs")');
  await until('document.querySelector("#voiceModelNote [data-do=voiceModelRemove]")', 'remove button');
  await run('document.querySelector("#voiceModelNote [data-do=voiceModelRemove]").click()');
  await until('document.querySelector("#voiceModelNote")?.textContent.includes("downloads its model (44 MB")', 'removed');
  assert.equal(fs.existsSync(model.folder(profile)), false);
  console.log('PASS · Remove deletes the downloaded model');

  assert.deepEqual(errors, []);
  console.log('PASS · no renderer errors');
  win.close();
  await wait(100);
}
app.whenReady().then(smoke).then(() => app.exit(0)).catch(e => { console.error(e); app.exit(1); });
