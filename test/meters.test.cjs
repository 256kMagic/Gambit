'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { readMeters } = require('../src/meters.cjs');

const now = Date.UTC(2026, 11, 12, 12);
const hour = 3_600_000;
const stamp = offset => new Date(now + offset).toISOString();
const windowOf = (mins, pct, until = hour) => ({
  window_minutes: mins, used_percent: pct, resets_at: (now + until) / 1000,
});
const limits = (offset, primary, secondary = null, limit_id = 'codex') => ({
  type: 'event_msg', timestamp: stamp(offset),
  payload: { type: 'token_count', rate_limits: { limit_id, primary, secondary } },
});
const claude = (offset, id, output) => ({
  type: 'assistant', timestamp: stamp(offset),
  message: { id, usage: { output_tokens: output }, content: ['private text'] },
});

async function fixture(t) {
  const dir = path.resolve(os.tmpdir());
  const root = await fs.mkdtemp(path.join(dir, 'relay-meters-'));
  t.after(async () => {
    assert.equal(path.dirname(root), dir);
    assert.match(path.basename(root), /^relay-meters-[a-z0-9]{6}$/i);
    await fs.rm(root, { recursive: true, force: true });
  });
  const homes = { codexHome: path.join(root, 'codex'), claudeHome: path.join(root, 'claude'), now };
  async function write(file, rows, age = 0) {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, rows.map(row => typeof row === 'string' ? row : JSON.stringify(row)).join('\n'));
    await fs.utimes(file, new Date(now), new Date(now - age));
  }
  return {
    read: () => readMeters(homes),
    codex: (day, rows, age) => write(path.join(homes.codexHome, 'sessions', '2026', '12', day, 'rollout-example.jsonl'), rows, age),
    claude: (name, rows) => write(path.join(homes.claudeHome, 'projects', name, '12345678-aaaa-bbbb-cccc-0123456789ab.jsonl'), rows),
  };
}

test('missing provider folders and incomplete or unrelated logs give no readings', async t => {
  const f = await fixture(t);
  assert.deepEqual(await f.read(), {});
  await f.codex('12', ['{bad json', { type: 'user', text: JSON.stringify(limits(-1, windowOf(300, 60))) }]);
  await f.claude('a', [{ ...claude(-1, 'abc', 9), type: 'user' }]);
  assert.deepEqual(await f.read(), {});
});

test('latest Codex event wins across resumed sessions, independent of file time and bucket order', async t => {
  const f = await fixture(t);
  await f.codex('12', [limits(-30_000, windowOf(300, 85)), limits(-9000, windowOf(300, 89), null, 'other')]);
  await f.codex('02', ['x'.repeat(320_000), limits(-10_000, windowOf(300, 0), windowOf(10080, 79.5, 48 * hour)),
    limits(-20_000, windowOf(300, 77)), '{"type":"token_count"'], 6000);
  const { codex } = await f.read();
  assert.equal(codex.observedAt, now - 10_000);
  assert.deepEqual(codex.windows, [
    { label: '5h', usedPercent: 0, resetsAt: now + hour },
    { label: '7d', usedPercent: 79.5, resetsAt: now + 48 * hour },
  ]);
});

test('no stale, future or fabricated windows and no fallback to a superseded snapshot', async t => {
  const f = await fixture(t);
  await f.codex('12', [limits(-hour, windowOf(300, 2)), limits(1000, windowOf(300, 97))]);
  assert.deepEqual(await f.read(), {});
  await f.codex('12', [limits(-6000, windowOf(300, 99)), limits(-1000, windowOf(300, 100, 0), windowOf(10080, 102))]);
  assert.deepEqual(await f.read(), {});
  await f.codex('12', [limits(-1000, windowOf(300, '99'), windowOf(15, 22, 300_000))]);
  assert.deepEqual((await f.read()).codex.windows, [{ label: '15m', usedPercent: 22, resetsAt: now + 300_000 }]);
});

test('Claude output sample deduplicates streamed blocks, excludes old messages and exposes no prompts or identifiers', async t => {
  const f = await fixture(t);
  await f.claude('project-one', [claude(-10_000, 'private id', 50), claude(-8500, 'private id', 132),
    claude(-5 * hour, 'old', 500), claude(-20, 'invalid', -25)]);
  await f.claude('project-two', [claude(-9000, 'private id', 99), claude(-7000, 'private id 2', 1000)]);
  const result = await f.read();
  assert.deepEqual(result.claude.windows, []);
  assert.equal(result.claude.observedAt, now - 7000);
  assert.match(result.claude.detail, /1,132 output tokens sampled/);
  assert.doesNotMatch(JSON.stringify(result), /project-|private|identifier/);
  assert.equal(result.codex, undefined);
});
