'use strict';
// More OCR languages (0.73): one pinned model per language, downloaded once and
// used only when its size and SHA-256 match; the OCR window can load only it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const languages = require('../src/ocr-languages.cjs');
const ocr = require('../src/ocr.cjs');

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'maxwell-ocrlang-'));
// A fake model and a LANGS entry for it, swapped in for the test.
function fake(t, code = 'deu') {
  const bytes = crypto.randomBytes(2048), saved = languages.LANGS[code];
  languages.LANGS[code] = { name: saved.name, size: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex') };
  t.after(() => { languages.LANGS[code] = saved; });
  return bytes;
}
const reply = (bytes, { status = 200, url = 'https://cdn.jsdelivr.net/x' } = {}) => async (address, options) => {
  reply.calls.push([address, options.redirect]);
  return { ok: status === 200, status, url, body: (async function* () { yield bytes.subarray(0, 1000); yield bytes.subarray(1000); })() };
};
reply.calls = [];

test('every language is pinned to the tesseract.js 1.0.0 best_int model with a size and SHA-256', () => {
  assert.ok(Object.keys(languages.LANGS).length >= 17);
  assert.ok(!Object.hasOwn(languages.LANGS, 'eng'), 'English is bundled');
  for (const [code, l] of Object.entries(languages.LANGS)) {
    assert.match(code, /^[a-z]{3}(?:_[a-z]{3})?$/);
    assert.ok(l.name && l.size > 100_000 && l.size < 20_000_000, code);
    assert.match(l.sha256, /^[0-9a-f]{64}$/);
  }
  assert.equal(languages.url('deu'), 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/deu@1.0.0/4.0.0_best_int/deu.traineddata.gz');
  assert.equal(languages.chosen({ ocrLanguage: 'deu' }), 'deu');
  assert.equal(languages.chosen({ ocrLanguage: '../x' }), '');
  assert.equal(languages.chosen({ ocrLanguage: 'toString' }), '');
  assert.equal(languages.chosen(undefined), '');
});

test('a matching model is downloaded once, then reused without a request', async t => {
  const dir = temp(), bytes = fake(t);
  reply.calls = [];
  const file = await languages.ensure(dir, 'deu', { fetch: reply(bytes) });
  assert.deepEqual(fs.readFileSync(file), bytes);
  assert.deepEqual(reply.calls, [[languages.url('deu'), 'follow']]);
  await languages.ensure(dir, 'deu', { fetch: () => { throw Error('no second request'); } });
  assert.deepEqual(languages.installed(dir), ['deu']);
  languages.removeAll(dir);
  assert.deepEqual(languages.installed(dir), []);
});

test('a wrong, oversized, failed or insecurely redirected download leaves nothing behind', async t => {
  const dir = temp(), bytes = fake(t);
  const wrong = Buffer.from(bytes); wrong[5] ^= 1;
  await assert.rejects(languages.ensure(dir, 'deu', { fetch: reply(wrong) }), /did not match its published checksum/);
  await assert.rejects(languages.ensure(dir, 'deu', { fetch: reply(Buffer.concat([bytes, Buffer.alloc(9)])) }), /larger than expected/);
  await assert.rejects(languages.ensure(dir, 'deu', { fetch: reply(bytes, { status: 404 }) }), /HTTP 404/);
  await assert.rejects(languages.ensure(dir, 'deu', { fetch: reply(bytes, { url: 'http://cdn.example/x' }) }), /insecure address/);
  await assert.rejects(languages.ensure(dir, 'xxx', { fetch: reply(bytes) }), /no OCR model for that language/);
  const left = fs.existsSync(languages.folder(dir)) ? fs.readdirSync(languages.folder(dir)) : [];
  assert.deepEqual(left, []);
  // A damaged file on disk is replaced, not used.
  fs.mkdirSync(languages.folder(dir), { recursive: true });
  fs.writeFileSync(languages.file(dir, 'deu'), 'damaged');
  assert.deepEqual(fs.readFileSync(await languages.ensure(dir, 'deu', { fetch: reply(bytes) })), bytes);
});

test('the OCR window can load the chosen model only during its job', () => {
  const extra = { ...ocr.FILES, '/tesseract/deu.traineddata.gz': ['C:\profile\ocr-languages\deu.traineddata.gz', 'application/gzip'] };
  const read = file => Buffer.from(file);
  assert.equal(ocr.serve('maxwell-ocr://app/tesseract/deu.traineddata.gz', read, extra).status, 200);
  assert.equal(ocr.serve('maxwell-ocr://app/tesseract/deu.traineddata.gz', read).status, 404, 'not outside a job');
  assert.equal(ocr.serve('maxwell-ocr://app/tesseract/fra.traineddata.gz', read, extra).status, 404);
});

test('OCR refuses a malformed language before opening a window', async () => {
  const source = { type: 'image', bytes: Buffer.from('x') };
  const electron = { BrowserWindow: function () { throw Error('no window'); } };
  await assert.rejects(ocr.recognize(source, { electron, language: { code: '../x', file: 'f' } }), /Choose an OCR language/);
  await assert.rejects(ocr.recognize(source, { electron, language: { code: 'eng', file: 'f' } }), /Choose an OCR language/);
});
