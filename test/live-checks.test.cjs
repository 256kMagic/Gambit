'use strict';
// Live checks (0.71) record a result per check for this PC, scrubbed, newest first.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const live = require('../src/live-checks.cjs');

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'maxwell-live-'));

test('every check has steps and a pass condition, with unique ids', () => {
  assert.equal(new Set(live.CHECKS.map(c => c.id)).size, live.CHECKS.length);
  for (const c of live.CHECKS) {
    assert.match(c.id, /^[a-z-]+$/);
    assert.ok(c.title && c.pass && c.steps.length, c.id);
    assert.match(c.since, /^\d+\.\d+\.\d+$/);
  }
});

test('an empty or damaged profile lists every check as not run', () => {
  const dir = temp();
  assert.ok(live.list(dir).every(c => c.last === null && c.runs.length === 0));
  fs.writeFileSync(path.join(dir, live.FILE), '{not json');
  assert.equal(live.list(dir).length, live.CHECKS.length);
  fs.writeFileSync(path.join(dir, live.FILE), JSON.stringify({ results: [] }));
  assert.ok(live.list(dir).every(c => c.last === null));
});

test('results are recorded newest first with the version, kept to ten, and notes are scrubbed', () => {
  const dir = temp();
  live.record(dir, 'ocr', 'fail', 'Read C:\\Users\\Mike\\scan.pdf for mike@example.com', '0.71.0', 1000);
  const after = live.record(dir, 'ocr', 'pass', '', '0.71.0', 2000).find(c => c.id === 'ocr');
  assert.equal(after.last.result, 'pass');
  assert.equal(after.runs[1].note, 'Read <path> for <email>');
  for (let i = 0; i < 12; i++) live.record(dir, 'ocr', 'skip', '', 'bad version', 3000 + i);
  const ocr = live.list(dir).find(c => c.id === 'ocr');
  assert.equal(ocr.runs.length, 10);
  assert.equal(ocr.last.version, '');
  assert.ok(!fs.existsSync(path.join(dir, live.FILE + '.tmp')));
});

test('unknown checks and results are refused', () => {
  const dir = temp();
  assert.throws(() => live.record(dir, 'nope', 'pass', '', '0.71.0'), /Unknown live check/);
  assert.throws(() => live.record(dir, 'ocr', 'maybe', '', '0.71.0'), /Pass, Fail or Skip/);
});

test('the report is a Markdown table with one row per check', () => {
  const dir = temp();
  live.record(dir, 'moonshine', 'pass', 'a | b', '0.71.0', Date.UTC(2026, 11, 21));
  const text = live.report(dir, '0.71.0');
  assert.match(text, /^## Maxwell live checks \(0\.71\.0\)/);
  assert.match(text, /\| Moonshine voice input \| PASS on 0\.71\.0, 2026-12-21 \| a \/ b \|/);
  assert.equal(text.trim().split('\n').length, 4 + live.CHECKS.length);
});
