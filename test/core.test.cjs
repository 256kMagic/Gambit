'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  initial, current, thread, packet, start, finish, restore, summarize, markdown,
} = require('../src/core.cjs');

function reply(db, id, question, text) {
  const chat = current(db);
  chat.id = id;
  const { p } = start(db, question);
  finish(db, chat, { text });
  return p;
}

test('Codex → Claude → Codex sends pinned context and all intervening work exactly once', () => {
  const db = initial();
  const chat = current(db);
  chat.notes = 'Deploy only after review.';
  chat.files.push({ name: 'plan.txt', text: 'Phase two is green.' });
  const first = reply(db, 'codex', 'Which release?', 'Release 12.');
  assert.equal(first.count, 0);
  assert.equal(first.switched, false);
  const second = reply(db, 'claude', 'Review the patch.', 'Hold for QA.');
  assert.equal(second.switched, true);
  assert.equal(second.from, 'codex');
  assert.equal(second.last, 0);
  assert.equal(second.since, 1);
  assert.match(second.prompt, /Which release\?[\s\S]*Release 12\.[\s\S]*Review the patch\.$/);

  chat.id = 'codex';
  const before = structuredClone(db);
  const preview = packet(chat, '  Résumé?  ');
  assert.deepEqual(db, before, 'preview is read-only');
  const back = reply(db, 'codex', '  Résumé?  ', 'Still on hold.');
  assert.deepEqual(back, preview);
  assert.equal(back.destination, 'Codex');
  assert.equal(back.from, 'claude');
  assert.equal(back.last, 1);
  assert.equal(back.since, 1);
  assert.equal(back.switched, true);
  assert.equal(back.bytes, Buffer.byteLength(back.prompt));
  assert(back.bytes > back.prompt.length);
  const parts = ['Deploy only after review.', 'plan.txt', 'Phase two is green.',
    'Which release?', 'Release 12.', 'Review the patch.', 'Hold for QA.', 'Résumé?'];
  let position = -1;
  for (const part of parts) {
    assert.equal(back.prompt.split(part).length, 2, part);
    assert(back.prompt.indexOf(part) > position, part);
    position = back.prompt.indexOf(part);
  }
  assert(back.prompt.endsWith('Résumé?'));
  assert.equal(back.prompt.includes('Still on hold.'), false);
  const same = packet(chat, 'Next?');
  assert.equal(same.switched, false);
  assert.equal(same.since, 0);
  assert.equal(same.last, 3);
});

test('repeated handoffs across four providers survive restart and stay within their conversation', () => {
  let db = initial();
  db.threads.push({ ...thread('nyquest'), notes: 'separate project' });
  const ids = ['nyquest', 'codex', 'antigravity', 'claude'];
  for (let n = 0; n < 20; n++) {
    if (n === 10) db = restore(JSON.parse(JSON.stringify(db)));
    const p = reply(db, ids[n % ids.length], `<question:${n}>`, `<answer:${n}>`);
    assert.equal(p.count, n);
    assert.equal(p.since, Math.min(n, 3));
    assert.equal(p.switched, n > 0);
    assert.equal(p.prompt.includes('separate project'), false);
    assert.deepEqual(p.prompt.match(/<answer:\d+>/g) || [],
      Array.from({ length: n }, (_, i) => `<answer:${i}>`));
    assert(p.prompt.endsWith(`<question:${n}>`));
  }
});

test('a long latest answer stays intact if the entire transcript fits', () => {
  const db = initial();
  reply(db, 'codex', 'Goal?', 'Publish.');
  const long = 'x'.repeat(27_500) + 'must keep this decision' + 'y'.repeat(27_500);
  reply(db, 'claude', 'Plan?', long);
  const p = reply(db, 'codex', 'Verify the decision.', 'OK');
  assert.equal(p.compacted, 0);
  assert.equal(p.skipped, 0);
  assert(p.prompt.includes(long));
  assert(p.prompt.length <= 64_000);
});

test('imported and manually pasted turns stay attributed without counting as Relay sends', () => {
  const db = initial();
  const chat = current(db);
  chat.turns.push(
    { id: 'imported', question: 'Prior transcript', answer: 'Version 1.' },
    { id: 'nyquest', question: 'What changed?', answer: 'Version 2.', manual: true }
  );
  const p = reply(db, 'antigravity', 'Continue.', 'Received.');
  assert.equal(p.since, 2);
  assert.equal(p.from, 'nyquest');
  assert.match(p.prompt, /Imported\nVersion 1\.[\s\S]*Nyquest \(pasted\)\nVersion 2\.[\s\S]*Continue\.$/);
  assert.deepEqual(db.usage.map(e => e.id), ['antigravity']);
});

test('compaction preserves the goal, recent work, pinned context and request without modifying the transcript', () => {
  const chat = thread('codex');
  chat.notes = 'Pinned goal';
  chat.files.push({ name: 'settings.txt', text: 'config: green' });
  for (let i = 0; i < 90; i++) {
    chat.turns.push({ id: i % 2 ? 'claude' : 'codex',
      question: `<goal:${i}>` + 'q'.repeat(450),
      answer: 'a'.repeat(1700) + `<result:${i}>` });
  }
  const saved = structuredClone(chat);
  const p = packet(chat, 'What changed?');
  assert(p.compacted > 0 && p.skipped > 0);
  assert(p.prompt.length <= 64_000);
  assert.equal(p.count, 90);
  assert(p.prompt.includes('Pinned goal'));
  assert(p.prompt.includes('config: green'));
  assert(p.prompt.includes('<goal:0>'));
  assert(p.prompt.includes(chat.turns.at(-1).answer));
  assert(p.prompt.endsWith('What changed?'));
  const results = [...p.prompt.matchAll(/<result:(\d+)>/g)].map(m => +m[1]);
  assert.equal(results.length, p.count - p.skipped);
  assert.deepEqual(results, [...new Set(results)].sort((a, b) => a - b));
  assert.deepEqual(chat, saved);
});

test('a single oversized latest response is excerpted at both ends for handoff', () => {
  const db = initial();
  reply(db, 'codex', 'Begin project.', 'Original goal.');
  reply(db, 'claude', 'Run checks.', 'Start report.' + 'x'.repeat(100_000) + 'Final verdict.');
  const p = reply(db, 'nyquest', 'Next steps?', 'Continue');
  assert(p.prompt.length <= 64_000);
  assert(p.compacted > 0);
  assert.equal(p.skipped, 0);
  assert.match(p.prompt, /Original goal\.[\s\S]*Start report\.[\s\S]*Final verdict\.[\s\S]*Next steps\?$/);
});

test('clipping emoji at an excerpt boundary keeps the prompt valid UTF-8', () => {
  const chat = thread();
  chat.turns.push({ id: 'claude', question: 'Check?', answer: '😀'.repeat(40_000) });
  const p = packet(chat, 'Continue');
  assert.equal(p.compacted, 1);
  assert.equal(p.prompt, Buffer.from(p.prompt).toString('utf8'));
});

test('blank or overlarge sends do not consume usage or overwrite drafts', () => {
  const db = initial();
  const chat = current(db);
  chat.draft = 'Keep this message';
  const saved = structuredClone(db);
  assert.throws(() => start(db, '\n\t'), /message/);
  assert.throws(() => start(db, 'x'.repeat(64_001)), /Shorten/);
  assert.deepEqual(db, saved);
  reply(db, 'codex', 'First', 'Answer');
  chat.files.push({ name: 'large', text: 'x'.repeat(64_000) });
  assert.throws(() => start(db, 'Second'), /Shorten/);
  assert.equal(db.usage.length, 1);
  assert.equal(chat.pending, undefined);
});

test('an interrupted send restores a draft without replaying work, even in a background thread', () => {
  const db = initial();
  reply(db, 'codex', 'First', 'Done.');
  start(db, 'Check this again');
  assert.throws(() => start(db, 'Duplicate'), /progress/);
  const another = thread('nyquest');
  db.threads.push(another);
  db.active = another.uuid;
  start(db, 'Other job');

  const resumed = restore(JSON.parse(JSON.stringify(db)));
  assert.deepEqual(resumed.usage.map(e => e.state), ['ok', 'failed', 'failed']);
  assert.deepEqual(resumed.threads.map(t => t.draft), ['Check this again', 'Other job']);
  for (const c of resumed.threads) {
    assert.equal(c.pending, undefined);
    assert.match(c.failure, /before resending/);
  }
  assert.equal(resumed.threads[0].turns.length, 1);
  const chat = current(resumed);
  assert.equal(chat.turns.length, 0);
  assert.throws(() => finish(resumed, chat, { text: 'late reply' }), /pending/);
  const snapshot = structuredClone(resumed);
  assert.deepEqual(restore(resumed), snapshot);
  start(resumed, chat.draft);
  finish(resumed, chat, null, 'Timed out');
  assert.equal(chat.draft, 'Other job');
  assert.equal(chat.failure, 'Timed out');
  reply(resumed, 'claude', chat.draft, 'Recovered.');
  assert.equal(chat.failure, undefined);
  assert.equal(chat.draft, '');
  assert.equal(chat.turns.length, 1);
  assert.equal(chat.turns[0].id, 'claude');
  assert.throws(() => restore({ ...resumed, schema: 0 }), /profile/);
  assert.throws(() => restore({ ...resumed, schema: 3 }), /newer version/);
  assert.equal(restore({ ...structuredClone(resumed), schema: 1 }).schema, 2);
  assert.throws(() => restore({ ...resumed, active: 'missing' }), /unavailable/);
});

test('daily send budget uses local midnight, includes failed attempts and ignores future events', () => {
  const db = initial();
  const now = new Date(2026, 11, 12, 12).getTime();
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  db.configs.codex.budget = 5;
  db.prefs.threshold = 80;
  db.usage = [
    { id: 'codex', at: midnight - 1, state: 'ok', usage: { input: 900, output: 80 } },
    { id: 'codex', at: midnight, state: 'ok', usage: { input: 10, output: 3 } },
    { id: 'codex', at: now - 2, state: 'failed' },
    { id: 'codex', at: now - 1, state: 'ok', usage: { input: 12, output: 6 } },
    { id: 'codex', at: now + 86_400_000, state: 'ok' },
    { id: 'nyquest', at: now, state: 'ok' },
  ];
  const first = summarize(db, {}, now);
  assert.equal(first.codex.used, 3);
  assert.equal(first.codex.tokens, 31);
  assert.equal(first.codex.warning, false);
  assert.equal(first.nyquest.used, 1);
  db.usage.push({ id: 'codex', at: now, state: 'pending' });
  const second = summarize(db, {}, now).codex;
  assert.equal(second.ratio, 80);
  assert.equal(second.warning, true);
  assert.match(second.reason, /4 of 5/);
});

test('highest active provider limit triggers alerts independently from the daily budget', () => {
  const db = initial();
  const now = Date.now();
  const meter = { observedAt: now - 1000, source: 'sample',
    windows: [
      { label: 'expired', usedPercent: 100, resetsAt: now },
      { label: 'invalid', usedPercent: NaN, resetsAt: now + 1000 },
      { label: '5h', usedPercent: 63, resetsAt: now + 1000 },
      { label: '7d', usedPercent: 90, resetsAt: now + 2000 },
    ] };
  const meters = { codex: meter, claude: { windows: [], detail: 'local sample' } };
  const info = summarize(db, meters, now);
  assert.equal(info.codex.windows.length, 2);
  assert.equal(info.codex.score, 90);
  assert.equal(info.codex.peak.label, '7d');
  assert.match(info.codex.reason, /90%.*7d/);
  assert.equal(info.codex.warning, true);
  assert.equal(info.claude.detail, 'local sample');
  assert.equal(info.claude.warning, false);
  assert.equal(summarize(db, meters, now + 2000).codex.warning, false);
  db.prefs.threshold = 95;
  assert.equal(summarize(db, meters, now).codex.warning, false);
  db.configs.codex.budget = 1;
  db.usage.push({ id: 'codex', at: now });
  const budget = summarize(db, meters, now).codex;
  assert.equal(budget.warning, true);
  assert.match(budget.reason, /daily sends/);
});

test('Markdown includes completed work, notes and snapshots without private app state', () => {
  const db = initial();
  const chat = current(db);
  chat.title = 'Migration';
  chat.notes = 'Review first.';
  chat.files = [{ name: 'plan.md', text: '* Sample' }];
  chat.folder = 'Private folder';
  reply(db, 'codex', 'Step one?', 'Draft.');
  reply(db, 'antigravity', 'Step two?', 'Test.');
  start(db, 'Unfinished');
  const output = markdown(chat);
  assert.equal(output, [
    '# Migration', '## Pinned notes', 'Review first.',
    '## You', 'Step one?', '## Codex', 'Draft.',
    '## You', 'Step two?', '## Antigravity', 'Test.',
    '## File snapshot · plan.md', '* Sample',
  ].join('\n\n') + '\n');
});

test('a profile saved before a provider existed gets its default settings', () => {
  const { initial, restore, providers } = require('../src/core.cjs');
  const db = initial();
  delete db.configs.xai;
  restore(db);
  assert.deepEqual(db.configs.xai, { model: '', effort: '', budget: 200 });
  assert.ok(providers.includes('xai'));
});
