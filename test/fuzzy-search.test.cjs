'use strict';
// 0.49: Ctrl+K ranking and message search through vendored MiniSearch.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const fuzzy = require('../src/fuzzy.js');
const messages = require('../src/message-search.cjs');
const { folderKey } = require('../src/workspace.cjs');

const ITEMS = [
  { label: 'Settings', words: 'preferences options', group: 'Actions' },
  { label: 'Spending', words: 'cost money budget dollars', group: 'Actions' },
  { label: 'Settings · Usage warning', words: 'threshold percent', group: 'Settings' },
  { label: 'Usage', words: 'limits quota tokens', group: 'Actions' },
  { label: 'Vector store notes', words: 'claude', group: 'Chats' }];
const weight = (item, words) => (item.label.toLowerCase().startsWith(words[0]) ? 1.5 : 1) * (item.group === 'Actions' ? 1.2 : 1);
const labels = query => fuzzy.rank(ITEMS, query, { boost: { label: 3, group: 0.5 }, weight }).map(i => i.label);

test('Ctrl+K matches prefixes and typos and ranks the closest label first', () => {
  assert.deepEqual(labels('sett'), ['Settings', 'Settings · Usage warning']);
  assert.deepEqual(labels('spendng'), ['Spending']);
  assert.deepEqual(labels('budgt'), ['Spending']);
  assert.deepEqual(labels('usage'), ['Usage', 'Settings · Usage warning']);
  assert.deepEqual(labels('usag warn'), ['Settings · Usage warning']);
});

test('every word must match, and substrings inside words still match', () => {
  assert.deepEqual(labels('ctor'), ['Vector store notes']);
  assert.deepEqual(labels('settings xyzzy'), []);
  assert.deepEqual(labels('   '), []);
  // Words under four letters are not typo-matched, so "cat" does not find "cost".
  assert.deepEqual(labels('cat'), []);
  assert.equal(fuzzy.typo('abc'), false);
  assert.equal(fuzzy.typo('abcd'), 1);
  assert.equal(fuzzy.typo('abcdefgh'), 2);
});

test('a limit caps the results', () => {
  const many = Array.from({ length: 60 }, (_, i) => ({ label: 'Chat ' + i, words: 'chat', group: 'Chats' }));
  assert.equal(fuzzy.rank(many, 'chat').length, 40);
  assert.equal(fuzzy.rank(many, 'chat', { limit: 5 }).length, 5);
});

function database() {
  return { threads: [
    { uuid: 'a', title: 'Parser work', notes: 'Remember the vector layout', updated: 2, turns: [
      { question: 'How does the zebra parser handle bytes?', answer: 'It walks offsets.' },
      { question: 'next', answer: 'The descriptor loop stops at length.' }] },
    { uuid: 'b', title: 'Other', notes: '', updated: 1, turns: [{ question: 'hello', answer: 'world' }] }], projectMemory: {} };
}

test('message search finds messages, notes and titles with typos', () => {
  const db = database();
  assert.deepEqual(messages.search(db, 'zebr parsr'), [{ uuid: 'a', title: 'Parser work', index: 0, kind: 'message', snippet: 'How does the zebra parser handle bytes?' }]);
  assert.deepEqual(messages.search(db, 'descripter').map(r => [r.uuid, r.index]), [['a', 1]]);
  assert.deepEqual(messages.search(db, 'vectr').map(r => [r.kind, r.snippet]), [['notes', 'Remember the vector layout']]);
  assert.deepEqual(messages.search(db, 'othr').map(r => [r.uuid, r.kind]), [['b', 'title']]);
  assert.deepEqual(messages.search(db, 'ector').map(r => r.kind), ['notes']);
  assert.deepEqual(messages.search(db, 'nothing here at all'), []);
  assert.deepEqual(messages.search(db, '').map(r => r.uuid), ['a', 'b']);
});

test('the index follows changed and deleted chats without a restart', () => {
  const db = database();
  assert.deepEqual(messages.search(db, 'giraffe'), []);
  db.threads[1].turns.push({ question: 'a giraffe question', answer: '' });
  assert.deepEqual(messages.search(db, 'giraffe').map(r => r.uuid + '/' + r.index), ['b/1']);
  db.threads[1].title = 'Renamed';
  assert.deepEqual(messages.search(db, 'renamed').map(r => r.uuid), ['b']);
  db.threads.pop();
  assert.deepEqual(messages.search(db, 'giraffe'), []);
});

test('project memory is searched and opens the newest chat in its folder', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maxwell-memory-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const db = database();
  db.threads[0].folder = dir;
  db.threads[1].folder = dir;
  db.threads[1].updated = 5;
  db.projectMemory[folderKey(dir)] = { text: 'Use tabs. Deploy with kubernetes.', updated: 1 };
  const [hit] = messages.search(db, 'kubernets');
  assert.deepEqual(hit, { uuid: 'b', title: 'Project memory · ' + path.basename(dir), index: -1, kind: 'memory', snippet: 'Use tabs. Deploy with kubernetes.' });
  delete db.projectMemory[folderKey(dir)];
  assert.deepEqual(messages.search(db, 'kubernetes'), []);
});

test('the renderer loads MiniSearch before fuzzy.js and palette.js, and NOTICE lists it', () => {
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'src', 'index.html'), 'utf8');
  const order = ['../vendor/minisearch.js', 'fuzzy.js', 'palette.js'].map(s => html.indexOf('<script src="' + s + '">'));
  assert.ok(order.every(i => i > 0) && order[0] < order[1] && order[1] < order[2], String(order));
  assert.match(fs.readFileSync(path.join(root, 'NOTICE'), 'utf8'), /MiniSearch 7\.2\.0 \(vendor\/minisearch\.js\)/);
  assert.match(fs.readFileSync(path.join(root, 'src', 'palette.js'), 'utf8'), /fuzzy\.rank\(/);
});
