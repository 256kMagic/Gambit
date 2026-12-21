'use strict';
// 0.65.0: side-by-side diffs and the changed part of a line.
const test = require('node:test');
const assert = require('node:assert/strict');
const { hunkLines, sideBySide, changedSpan } = require('../src/diff-view.js');

const HUNK = '@@ -10,6 +10,7 @@ function total(items) {\n' +
  ' const a = 1;\n' +
  '-const tax = 0.07;\n' +
  '-const fee = 2;\n' +
  '+const tax = 0.08;\n' +
  '+const fee = 3;\n' +
  '+const tip = 0;\n' +
  ' return a;\n' +
  '-old();\n' +
  ' end();\n' +
  '\\ No newline at end of file\n';

test('lines are numbered in the old and new file', () => {
  const rows = hunkLines(HUNK);
  assert.deepEqual(rows.map(r => [r.kind, r.line ?? null, r.oldLine ?? null]), [
    ['hunkhead', null, null], ['', 10, 10], ['del', 11, null], ['del', 12, null],
    ['add', 11, null], ['add', 12, null], ['add', 13, null], ['', 14, 13], ['del', 14, null], ['', 15, 15], ['hunkhead', null, null]
  ]);
  assert.equal(rows[2].old, true);
  assert.deepEqual(hunkLines('').map(r => r.kind), ['hunkhead']);
});

test('side by side pairs removed lines with the added lines after them', () => {
  const pairs = sideBySide(hunkLines(HUNK));
  const show = c => c ? c.k : '-';
  assert.deepEqual(pairs.map(p => p.head ? 'head ' + p.head.k : show(p.left) + '|' + show(p.right)), [
    'head 0', '1|1', '2|4', '3|5', '-|6', '7|7', '8|-', '9|9', 'head 10'
  ]);
});

test('added lines before removed ones each keep their own row', () => {
  const rows = hunkLines('@@ -1,2 +1,2 @@\n+new\n-old\n');
  assert.deepEqual(sideBySide(rows).map(p => p.head ? 'head' : (p.left?.row.kind || '-') + '|' + (p.right?.row.kind || '-')), ['head', '-|add', 'del|-']);
  // A long run on one side only.
  const many = hunkLines('@@ -1,3 +1,0 @@\n-a\n-b\n-c\n');
  assert.deepEqual(sideBySide(many).slice(1).map(p => [p.left.row.text, p.right]), [['-a', null], ['-b', null], ['-c', null]]);
});

test('only the changed middle of a similar line is marked', () => {
  assert.deepEqual(changedSpan('const tax = 0.07;', 'const tax = 0.08;'), { a: [15, 16], b: [15, 16] });
  assert.deepEqual(changedSpan('total(items)', 'total(items, fee)'), { a: [11, 11], b: [11, 16] });
  assert.deepEqual(changedSpan('if (a) go();', 'if (b) go();'), { a: [4, 5], b: [4, 5] });
  // Lines with little in common are marked whole.
  assert.equal(changedSpan('alpha', 'omega'), null);
  assert.equal(changedSpan('return x;', 'throw Error("bad input from the user");'), null);
  assert.equal(changedSpan('same', 'same'), null);
  assert.equal(changedSpan('x'.repeat(2001), 'y'), null);
});

test('a mark never splits an emoji or other surrogate pair', () => {
  const a = 'label 😀 done', b = 'label 😃 done';
  const span = changedSpan(a, b);
  assert.ok(span);
  assert.equal(a.slice(span.a[0], span.a[1]), '😀');
  assert.equal(b.slice(span.b[0], span.b[1]), '😃');
});
