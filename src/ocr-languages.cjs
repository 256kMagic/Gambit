'use strict';
// More OCR languages (0.73). English is bundled; one more language can be
// chosen in Settings and is downloaded once, the first time OCR runs with it.
// Each model is the tessdata_best integer model as packaged by
// @tesseract.js-data/<code> 1.0.0 (the same source as the bundled English),
// fetched from jsDelivr's copy of that npm package with a known size and
// SHA-256, checked against the npm tarball when pinned. A file that does not
// match is deleted and never used; .part files are renamed only once they match.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const LANGS = {
  ara: { name: 'Arabic', size: 1661906, sha256: 'f4746c44b02342dd5b3d4f0198000f47d7c49f1a229e63e0f436c0592dcd9639' },
  chi_sim: { name: 'Chinese (Simplified)', size: 1718768, sha256: 'b8a23f10c7de500891eb458a8adc9cc58ab7f242f08b7d149f5e9aea4ad5db7c' },
  chi_tra: { name: 'Chinese (Traditional)', size: 1656239, sha256: '11fe2610dab05d8a880d02f193ce70203f4c4bbe061b987d5529a2c038a22743' },
  nld: { name: 'Dutch', size: 3005696, sha256: 'a2d904b6ddc4feb0d31ecfcd7361a554102e7aa2e278c54f4fc029e0d0815571' },
  fra: { name: 'French', size: 707406, sha256: 'd611139672b3752c7097e671e4a1d9209dfd37f2aeb081ef6487fba3351e9255' },
  deu: { name: 'German', size: 1333102, sha256: '306c4280d0cbed46fbff727486bd43b92730181bae80f56941a091f363bdf28b' },
  hin: { name: 'Hindi', size: 1389692, sha256: 'f3b6a0d320df38d886178cdd727b90dbf9df3db053adb32bd9cf73f0463cda07' },
  ita: { name: 'Italian', size: 1660998, sha256: 'f702fcfad297ce028ede3626d1467b67939f23ff23595f9badd54681cf25a4d3' },
  jpn: { name: 'Japanese', size: 2030256, sha256: '2b63ebfbf1484de4a08ce53b29ef98a1c17658a93cbd38acb665d7d316d0be88' },
  kor: { name: 'Korean', size: 1572336, sha256: '78c21276ab14c9bb734d83be1055d9fe5469a4e7e977c51ad385be5737e61126' },
  pol: { name: 'Polish', size: 2642356, sha256: 'a20fdec4ff99d8f8e84c708da3e42a4e935c26863055a0ed88aef5c66a59b91b' },
  por: { name: 'Portuguese', size: 1392239, sha256: 'dacebc1386ddaaf8389f81094236cca0d690897cde693d48cbdaa881c86e2b4c' },
  rus: { name: 'Russian', size: 2679598, sha256: 'f51f5edc992249ff9b70a227b22f242dfa47b2b1bbc7ae0ea74908640c101f6a' },
  spa: { name: 'Spanish', size: 2100190, sha256: '40be52f97b5d4eb7460073dc1f94cd546b27150333c0bf854ed7e7132db6bceb' },
  tur: { name: 'Turkish', size: 2141291, sha256: '384ba0dc28040451b7818d7d60e0a88df0d3003fa5a01d713a468779bc3d8c04' },
  ukr: { name: 'Ukrainian', size: 2114206, sha256: 'ea2789a0ad99ff84bfd252a7410a1e8661a7bc5acaa41573d23b54b71446aa4c' },
  vie: { name: 'Vietnamese', size: 1423003, sha256: '2284f610f262a1b19ec8df9f196b9ff6ce38ddb4a66329e998941df4b8961c8d' }
};
const url = code => 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/' + code + '@1.0.0/4.0.0_best_int/' + code + '.traineddata.gz';
const folder = profileDir => path.join(profileDir, 'ocr-languages');
const file = (profileDir, code) => path.join(folder(profileDir), code + '.traineddata.gz');
// The saved Settings choice, or '' for English only.
const chosen = prefs => (Object.hasOwn(LANGS, prefs?.ocrLanguage) ? prefs.ocrLanguage : '');

async function matches(target, want) {
  try {
    if (fs.statSync(target).size !== want.size) return false;
    const hash = createHash('sha256');
    for await (const chunk of fs.createReadStream(target)) hash.update(chunk);
    return hash.digest('hex') === want.sha256;
  } catch { return false; }
}

// The checked model file for code, downloading it first if needed. fetch is
// Electron's net.fetch in the app (system proxy), injectable for tests.
const running = new Map();
function ensure(profileDir, code, { fetch = globalThis.fetch, signal } = {}) {
  const want = LANGS[code];
  if (!want) return Promise.reject(Error('Maxwell has no OCR model for that language.'));
  if (running.has(code)) return running.get(code);
  const target = file(profileDir, code), part = target + '.part';
  const job = (async () => {
    if (await matches(target, want)) return target;
    fs.mkdirSync(folder(profileDir), { recursive: true });
    fs.rmSync(target, { force: true });
    fs.rmSync(part, { force: true });
    signal?.throwIfAborted();
    const response = await fetch(url(code), { signal, redirect: 'follow' });
    if (!response.ok || !response.body) throw Error('The ' + want.name + ' OCR model download failed (HTTP ' + response.status + '). Check your connection and try again.');
    if (response.url && !response.url.startsWith('https://')) throw Error('The OCR model download was redirected to an insecure address and was stopped.');
    const hash = createHash('sha256');
    const out = fs.openSync(part, 'w');
    let got = 0;
    try {
      for await (const chunk of response.body) {
        const bytes = Buffer.from(chunk);
        got += bytes.length;
        if (got > want.size) throw Error('The ' + want.name + ' OCR model is larger than expected, so it was deleted.');
        hash.update(bytes);
        fs.writeSync(out, bytes);
      }
    } finally { fs.closeSync(out); }
    if (got !== want.size || hash.digest('hex') !== want.sha256) throw Error('The ' + want.name + ' OCR model did not match its published checksum, so it was deleted. Try again.');
    fs.renameSync(part, target);
    return target;
  })().catch(error => { fs.rmSync(part, { force: true }); throw error; }).finally(() => running.delete(code));
  running.set(code, job);
  return job;
}

// Downloaded languages, for Settings.
function installed(profileDir) {
  return Object.keys(LANGS).filter(code => { try { return fs.statSync(file(profileDir, code)).size === LANGS[code].size; } catch { return false; } });
}

function removeAll(profileDir) {
  if (running.size) throw Error('Wait for the OCR model download to finish first.');
  fs.rmSync(folder(profileDir), { recursive: true, force: true });
}

module.exports = { LANGS, url, folder, file, chosen, ensure, installed, removeAll, matches };
