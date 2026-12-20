'use strict';
// 0.52 · platform parity phase 3: Grok Build's effort menu and session import.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { grokModels, grokEffortMenu } = require('../src/cli.cjs');
const { parseChats } = require('../src/import.cjs');

test('Grok effort levels come from its model cache, with the common three as a fallback', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maxwell-grok-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'models_cache.json');
  fs.writeFileSync(file, JSON.stringify({ models: {
    'grok-4.7': { info: { supports_reasoning_effort: true, reasoning_effort: 'high',
      reasoning_efforts: [{ value: 'xhigh' }, { value: 'high', default: true }, { value: 'medium' }, { value: 'low' }, { value: 'deep' }] } },
    'grok-fast': { info: { supports_reasoning_effort: false } } } }));
  const menu = grokEffortMenu(file);
  assert.deepEqual(menu.get('grok-4.7'), { efforts: ['low', 'medium', 'high', 'xhigh'], defaultEffort: 'high' });
  assert.deepEqual(menu.get('grok-fast'), { efforts: [] });
  const body = 'Available models:\n  * grok-4.7 (default)\n  - grok-fast\n  - grok-new\n';
  assert.deepEqual(grokModels(body, menu).map(m => [m.id, m.efforts.join(','), m.defaultEffort || '']),
    [['grok-4.7', 'low,medium,high,xhigh', 'high'], ['grok-fast', '', ''], ['grok-new', 'low,medium,high', '']]);
  assert.equal(grokEffortMenu(path.join(dir, 'missing.json')).size, 0);
  fs.writeFileSync(file, '{broken');
  assert.equal(grokEffortMenu(file).size, 0);
});

const line = value => JSON.stringify(value);
const grokSession = [
  line({ type: 'system', content: 'You are Grok.' }),
  line({ type: 'user', content: [{ type: 'text', text: '<user_info>\nOS Version: windows\n</user_info>' }] }),
  line({ type: 'user', content: [{ type: 'text', text: '<system-reminder>skills</system-reminder>' }], synthetic_reason: 'skills' }),
  line({ type: 'user', content: [{ type: 'text', text: '<user_query>\nWhy does the parser fail?\n</user_query>' }], prompt_index: 0 }),
  line({ type: 'reasoning', id: 'rs_1', summary: [{ type: 'summary_text', text: 'thinking' }] }),
  line({ type: 'assistant', content: '', tool_calls: [{ id: 'c1' }] }),
  line({ type: 'tool', content: 'file contents' }),
  line({ type: 'assistant', content: 'The loop never advances on a zero length.', model_id: 'grok-4.7' }),
  line({ type: 'user', content: [{ type: 'text', text: 'Fix it please' }], prompt_index: 1 }),
  line({ type: 'assistant', content: 'Fixed: the loop now stops at a zero length.' })].join('\n');

test('a Grok Build session imports its prompts and replies, and nothing else', () => {
  const [chat] = parseChats(grokSession, 'chat_history.jsonl');
  assert.equal(chat.title, 'Why does the parser fail?');
  assert.deepEqual(chat.turns.map(t => [t.question, t.answer, t.id]), [
    ['Why does the parser fail?', 'The loop never advances on a zero length.', 'grok'],
    ['Fix it please', 'Fixed: the loop now stops at a zero length.', 'grok']]);
  const text = JSON.stringify(chat);
  for (const hidden of ['You are Grok', 'user_info', 'system-reminder', 'thinking', 'file contents']) assert.ok(!text.includes(hidden), hidden);
});

test('a Grok session cannot be mixed with another assistant’s session', () => {
  const claude = line({ type: 'user', message: { role: 'user', content: 'Hello' }, timestamp: '2026-12-20T00:00:00Z', sessionId: 's' });
  assert.throws(() => parseChats(grokSession + '\n' + claude, 'mixed.jsonl'), /Unrecognized chat format/);
  assert.throws(() => parseChats(line({ type: 'system', content: 'only system' }), 'chat_history.jsonl'), /No visible chat text/);
});
