'use strict';
// 0.41.0: PDF text through the vendored PDF.js, without the optional Python tools.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const pdfText = require('../src/pdf-text.cjs');
const { reader } = require('../src/file-reader.cjs');
const { makePdf } = require('./pdf-fixture.cjs');

function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-pdf-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (name, bytes) => { const file = path.join(dir, name); fs.writeFileSync(file, bytes); return file; };
  return write;
}

test('text comes out page by page, in reading order', async t => {
  const file = folder(t)('report.pdf', makePdf(['Quarterly report\nRevenue rose 12 percent', 'Page two (draft)\nNext steps']));
  const result = await pdfText.extract(file);
  assert.deepEqual(result, { pages: 2, read: 2, empty: false, truncated: false,
    text: '[Page 1]\nQuarterly report\nRevenue rose 12 percent\n\n[Page 2]\nPage two (draft)\nNext steps' });
  const one = await pdfText.extract(folder(t)('one.pdf', makePdf(['Just one page'])));
  assert.equal(one.text, 'Just one page');
});

test('a PDF without a text layer is reported as empty, and blank pages are marked', async t => {
  const write = folder(t);
  assert.equal((await pdfText.extract(write('blank.pdf', makePdf([''])))).empty, true);
  const mixed = await pdfText.extract(write('mixed.pdf', makePdf(['Cover', '', 'Back'])));
  assert.match(mixed.text, /\[Page 2\]\n\[No text layer on this page\]/);
});

test('broken files, slow reads and stops end with a clear message', async t => {
  const write = folder(t);
  await assert.rejects(pdfText.extract(write('junk.pdf', '%PDF-1.4 not really a pdf')), /could not be read/);
  await assert.rejects(pdfText.extract('relative.pdf'), /could not read/);
  await assert.rejects(pdfText.extract(path.join(os.tmpdir(), 'missing-' + Date.now() + '.pdf')), /could not read/);
  const file = write('slow.pdf', makePdf(['Slow']));
  await assert.rejects(pdfText.extract(file, { timeout: 1 }), /took too long/);
  const controller = new AbortController();
  const pending = pdfText.extract(file, { signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
});

test('the helper gets only the file path and system root, never Nyquest Maxwell’s environment', async () => {
  let seen;
  const run = (exe, args, options) => {
    seen = { exe, args, options };
    throw Error('stop here');
  };
  await assert.rejects(pdfText.extract(__filename, { run, exe: 'C:\\Gambit\\Gambit.exe' }));
  assert.equal(seen.exe, 'C:\\Gambit\\Gambit.exe');
  assert.deepEqual(seen.args, ['--max-old-space-size=768', path.join(__dirname, '..', 'src', 'pdf-text.cjs')]);
  assert.deepEqual(Object.keys(seen.options.env).sort(), ['ELECTRON_RUN_AS_NODE', 'GAMBIT_PDF_FILE', 'SystemRoot']);
  assert.equal(seen.options.shell, false);
});

test('Open files shows PDF text and offers it to attach, with or without the Python tools', async t => {
  const file = folder(t)('notes.pdf', makePdf(['Meeting notes\nShip on Friday']));
  const saved = process.env.GAMBIT_READER_PYTHON;
  // Point the optional Python reader at nothing, as on a PC without it.
  process.env.GAMBIT_READER_PYTHON = path.join(os.tmpdir(), 'no-python-' + Date.now(), 'python.exe');
  t.after(() => { if (saved === undefined) delete process.env.GAMBIT_READER_PYTHON; else process.env.GAMBIT_READER_PYTHON = saved; });
  const files = reader();
  const [item] = await files.open([file]);
  await files.release();
  assert.equal(item.format, 'pdf');
  assert.equal(item.viewer, 'pdf');
  assert.equal(item.text, 'Meeting notes\nShip on Friday');
  assert.equal(item.detail, 'Text layer from 1 PDF page, without OCR');
  assert.equal(item.error, undefined);
});
