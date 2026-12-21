'use strict';
// The Moonshine voice model (0.69). Downloaded once, only after Moonshine is
// chosen in Settings, from a fixed Hugging Face revision. Every file has a
// known size and SHA-256; a file that does not match is deleted and never used.
// Files are written as .part and renamed only after they check out, and
// ready.json is written last, so a half-finished download is never loaded.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const NAME = 'moonshine-tiny-en-2026-02-27';
const REPO = 'csukuangfj2/sherpa-onnx-moonshine-tiny-en-quantized-2026-02-27';
const REVISION = 'd1e6c30921780b8508d04b492dfb3ce8a51605d4';
// Moonshine v2 tiny English, int8, converted for sherpa-onnx. MIT (LICENSE).
const FILES = [
  { name: 'encoder_model.ort', size: 13281600, sha256: '94e90a4654fc45cdfedb77c4c08e1739f48862998e58fada384b25118134f221' },
  { name: 'decoder_model_merged.ort', size: 30412256, sha256: 'cf524c4862d36e9e5ab032eddc73637efd822d70e868ac575cf1a46e1e4708a0' },
  { name: 'tokens.txt', size: 549350, sha256: '2870d843e14c1e187bf1913a521562a63b53933814bd7f2145120468f494a049' },
  { name: 'LICENSE', size: 13344, sha256: '6148d7574a6554b7379b633cfd4c4fe5840c3f548d13bc83e00b52dc6fa00abd' }
];
const TOTAL = FILES.reduce((n, f) => n + f.size, 0);
const MB = Math.round(TOTAL / 1e6);
const url = name => 'https://huggingface.co/' + REPO + '/resolve/' + REVISION + '/' + name;

const folder = profileDir => path.join(profileDir, 'voice-models', NAME);

// Ready when ready.json names this revision and every file has its exact size.
function status(profileDir, files = FILES) {
  const dir = folder(profileDir);
  try {
    const mark = JSON.parse(fs.readFileSync(path.join(dir, 'ready.json'), 'utf8'));
    if (mark.revision !== REVISION) return { ready: false, dir, bytes: TOTAL };
    for (const f of files) if (fs.statSync(path.join(dir, f.name)).size !== f.size) return { ready: false, dir, bytes: TOTAL };
    return { ready: true, dir, bytes: TOTAL };
  } catch { return { ready: false, dir, bytes: TOTAL }; }
}

async function fileMatches(file, want) {
  try {
    if (fs.statSync(file).size !== want.size) return false;
    const hash = createHash('sha256');
    for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
    return hash.digest('hex') === want.sha256;
  } catch { return false; }
}

let running = null;
// Downloads what is missing. onProgress(done, total) in bytes. fetch is
// Electron's net.fetch in the app (system proxy), injectable for tests.
function download(profileDir, { fetch = globalThis.fetch, onProgress = () => {}, signal, files = FILES } = {}) {
  if (running) return running;
  running = (async () => {
    const dir = folder(profileDir);
    fs.mkdirSync(dir, { recursive: true });
    fs.rmSync(path.join(dir, 'ready.json'), { force: true });
    const total = files.reduce((n, f) => n + f.size, 0);
    let done = 0;
    for (const f of files) {
      const target = path.join(dir, f.name);
      if (await fileMatches(target, f)) { done += f.size; onProgress(done, total); continue; }
      fs.rmSync(target, { force: true });
      const part = target + '.part';
      fs.rmSync(part, { force: true });
      signal?.throwIfAborted();
      const response = await fetch(url(f.name), { signal, redirect: 'follow' });
      if (!response.ok || !response.body) throw Error('The voice model download failed (HTTP ' + response.status + '). Check your connection and try again.');
      if (response.url && !response.url.startsWith('https://')) throw Error('The voice model download was redirected to an insecure address and was stopped.');
      const hash = createHash('sha256');
      const out = fs.openSync(part, 'w');
      let got = 0;
      try {
        for await (const chunk of response.body) {
          const bytes = Buffer.from(chunk);
          got += bytes.length;
          if (got > f.size) throw Error('The voice model file ' + f.name + ' is larger than expected, so it was deleted.');
          hash.update(bytes);
          fs.writeSync(out, bytes);
          onProgress(done + got, total);
        }
      } finally { fs.closeSync(out); }
      if (got !== f.size || hash.digest('hex') !== f.sha256) {
        fs.rmSync(part, { force: true });
        throw Error('The voice model file ' + f.name + ' did not match its published checksum, so it was deleted. Try again.');
      }
      fs.renameSync(part, target);
      done += f.size;
    }
    fs.writeFileSync(path.join(dir, 'ready.json'), JSON.stringify({ revision: REVISION, repo: REPO, at: new Date().toISOString() }));
    return status(profileDir, files);
  })().catch(error => {
    // Leave no partial files behind; verified complete files can be reused next time.
    try { for (const f of files) fs.rmSync(path.join(folder(profileDir), f.name + '.part'), { force: true }); } catch {}
    throw error;
  }).finally(() => { running = null; });
  return running;
}

function remove(profileDir) {
  if (running) throw Error('Wait for the voice model download to finish first.');
  fs.rmSync(folder(profileDir), { recursive: true, force: true });
  return status(profileDir);
}

module.exports = { NAME, REPO, REVISION, FILES, TOTAL, MB, url, folder, status, download, remove, fileMatches };
