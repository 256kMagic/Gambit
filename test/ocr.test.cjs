'use strict';
// 0.67.0: offline OCR serves only its own files, never reaches the network and returns capped text.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ocr = require('../src/ocr.cjs');

test('the OCR window can load only the listed files', () => {
  for (const [, [file]] of Object.entries(ocr.FILES)) assert.ok(fs.existsSync(file), file);
  const page = ocr.serve('maxwell-ocr://app/ocr.html', () => Buffer.from('<p>'));
  assert.equal(page.status, 200);
  assert.equal(page.headers['Content-Type'], 'text/html');
  assert.equal(page.headers['Content-Security-Policy'], ocr.CSP);
  assert.equal(ocr.serve('maxwell-ocr://app/tesseract/eng.traineddata.gz', () => Buffer.alloc(1)).headers['Content-Type'], 'application/gzip');
  for (const bad of ['maxwell-ocr://app/../main.cjs', 'maxwell-ocr://app/%2e%2e/host.cjs', 'maxwell-ocr://app/main.cjs', 'maxwell-ocr://app/ocr.html?x=1',
    'maxwell-ocr://other/ocr.html', 'gambit-file://app/ocr.html', 'https://app/ocr.html', 'maxwell-ocr://user@app/ocr.html', 'not a url']) {
    assert.equal(ocr.serve(bad, () => { throw Error('read ' + bad); }).status, 404, bad);
  }
});

test('the OCR window may run WebAssembly but not eval, and every other request is cancelled', () => {
  assert.match(ocr.CSP, /'wasm-unsafe-eval'/);
  assert.doesNotMatch(ocr.CSP, /'unsafe-eval'/);
  assert.match(ocr.CSP, /default-src 'none'/);
  for (const ok of ['maxwell-ocr://app/ocr.js', 'blob:maxwell-ocr://app/5f2c', 'data:image/png;base64,AA']) assert.ok(ocr.allowedRequest(ok), ok);
  for (const bad of ['https://cdn.jsdelivr.net/npm/tesseract.js', 'http://127.0.0.1/', 'file:///C:/Windows/win.ini', 'maxwell-ocr://evil/x', 'blob:https://example.com/1', 'ws://localhost']) {
    assert.equal(ocr.allowedRequest(bad), false, bad);
  }
});

test('pages join in order, skip empty pages and stop at the character cap', () => {
  assert.deepEqual(ocr.joinPages([{ n: 1, text: 'Hello  \n\n\n\nworld ' }]), { text: 'Hello\n\nworld', truncated: false });
  assert.deepEqual(ocr.joinPages([{ n: 1, text: 'One' }, { n: 2, text: '  ' }, { n: 3, text: 'Three' }]),
    { text: '--- Page 1 ---\nOne\n\n--- Page 3 ---\nThree', truncated: false });
  const big = ocr.joinPages([{ n: 1, text: 'a'.repeat(150000) }, { n: 2, text: 'b'.repeat(150000) }]);
  assert.equal(big.truncated, true);
  assert.ok(big.text.length <= 200000);
  assert.deepEqual(ocr.joinPages([]), { text: '', truncated: false });
});

test('OCR refuses unsupported input before opening a window', async () => {
  const electron = { get BrowserWindow() { throw Error('no window expected'); } };
  await assert.rejects(ocr.recognize(null, { electron }), /Choose a PDF or a picture/);
  await assert.rejects(ocr.recognize({ type: 'docx', bytes: Buffer.alloc(1) }, { electron }), /Choose a PDF or a picture/);
  await assert.rejects(ocr.recognize({ type: 'image', bytes: 'text' }, { electron }), /Choose a PDF or a picture/);
  await assert.rejects(ocr.recognize({ type: 'pdf', bytes: Buffer.alloc(ocr.MAX_BYTES + 1) }, { electron }), /up to 64 MB/);
  const stopped = new AbortController();
  stopped.abort();
  await assert.rejects(ocr.recognize({ type: 'image', bytes: Buffer.alloc(1) }, { electron, signal: stopped.signal }), /abort/i);
});
