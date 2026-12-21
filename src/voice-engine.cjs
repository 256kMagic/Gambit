'use strict';
// Offline Moonshine dictation engine (0.69). Runs in its own Electron utility
// process (or a Node child in tests), so the 250 MB it uses goes away when
// dictation stops and a crash cannot take Maxwell down. It loads the vendored
// sherpa-onnx WebAssembly build, finds phrases with Silero VAD and transcribes
// each with Moonshine. It gets 16 kHz mono samples and sends back only text;
// audio is never written anywhere. No network access is used or needed.
const path = require('node:path');

const RATE = 16000, WINDOW = 512;
const vendor = path.join(__dirname, '..', 'vendor', 'sherpa-onnx');

function loadSherpa() {
  // The Emscripten module attaches its exports to the object synchronously.
  const Module = {};
  require(path.join(vendor, 'sherpa-onnx-wasm-nodejs.js'))(Module);
  return { Module, asr: require(path.join(vendor, 'sherpa-onnx-asr.js')), vad: require(path.join(vendor, 'sherpa-onnx-vad.js')) };
}

// files: { encoder, decoder, tokens, vad } absolute paths on disk.
function createEngine(files, sherpa = loadSherpa()) {
  const { Module } = sherpa;
  const recognizer = new sherpa.asr.OfflineRecognizer({
    featConfig: { sampleRate: RATE, featureDim: 80 },
    modelConfig: { moonshine: { encoder: files.encoder, mergedDecoder: files.decoder }, tokens: files.tokens, numThreads: 1, provider: 'cpu', debug: 0 }
  }, Module);
  const vad = sherpa.vad.createVad(Module, {
    sileroVad: { model: files.vad, threshold: 0.5, minSilenceDuration: 0.6, minSpeechDuration: 0.25, maxSpeechDuration: 20, windowSize: WINDOW },
    tenVad: { model: '', threshold: 0.5, minSilenceDuration: 0.5, minSpeechDuration: 0.25, maxSpeechDuration: 20, windowSize: 256 },
    sampleRate: RATE, numThreads: 1, provider: 'cpu', debug: 0, bufferSizeInSeconds: 60
  });
  let pending = new Float32Array(0), speaking = false, closed = false;

  function decode(samples) {
    const stream = recognizer.createStream();
    try {
      stream.acceptWaveform(RATE, samples);
      recognizer.decode(stream);
      return String(recognizer.getResult(stream).text || '').trim();
    } finally { stream.free(); }
  }
  function drain(out) {
    while (!vad.isEmpty()) {
      const segment = vad.front();
      vad.pop();
      const text = decode(segment.samples);
      if (text) out.push({ type: 'text', text });
    }
  }
  // Returns the events this audio produced: speech on/off and finished phrases.
  function feed(samples) {
    if (closed) return [];
    const out = [];
    const joined = new Float32Array(pending.length + samples.length);
    joined.set(pending);
    joined.set(samples, pending.length);
    let at = 0;
    for (; at + WINDOW <= joined.length; at += WINDOW) vad.acceptWaveform(joined.subarray(at, at + WINDOW));
    pending = joined.slice(at);
    const now = vad.isDetected();
    if (now !== speaking) { speaking = now; out.push({ type: 'speech', on: now }); }
    drain(out);
    return out;
  }
  // The phrase in progress, if any, then nothing more.
  function finish() {
    if (closed) return [];
    const out = [];
    if (pending.length) vad.acceptWaveform(pending);
    pending = new Float32Array(0);
    vad.flush();
    drain(out);
    return out;
  }
  function free() {
    if (closed) return;
    closed = true;
    try { vad.free(); } catch {}
    try { recognizer.free(); } catch {}
  }
  return { feed, finish, free, decode };
}

// Process wiring: {type:'start', files} → ready | error; {type:'audio', samples}
// → speech/text; {type:'stop'} → the rest of the text, then end.
function serve() {
  const port = process.parentPort;
  const post = message => { try { port ? port.postMessage(message) : process.send(message); } catch {} };
  let engine = null;
  const handle = message => {
    try {
      if (message?.type === 'start' && !engine) {
        engine = createEngine(message.files);
        post({ type: 'ready' });
      } else if (message?.type === 'audio' && engine) {
        const samples = message.samples instanceof Float32Array ? message.samples : new Float32Array(message.samples || []);
        if (samples.length && samples.length <= RATE * 5) for (const event of engine.feed(samples)) post(event);
      } else if (message?.type === 'stop') {
        if (engine) for (const event of engine.finish()) post(event);
        engine?.free();
        engine = null;
        post({ type: 'end' });
        setTimeout(() => process.exit(0), 50);
      }
    } catch (error) {
      post({ type: 'error', code: engine ? 'FAILED' : 'MODEL', detail: String(error?.message || error).slice(0, 300) });
      setTimeout(() => process.exit(1), 50);
    }
  };
  if (port) port.on('message', event => handle(event.data));
  else process.on('message', handle);
}

if (require.main === module || process.parentPort) serve();

module.exports = { createEngine, loadSherpa, RATE, WINDOW };
