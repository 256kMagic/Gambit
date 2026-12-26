'use strict';
// 0.85 · Right-click menus: what each target offers (src/menus.js) and the
// prompts the ask, explain, check and review items put in the message box.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const menus = require('../src/menus.js');

const env = { assistants: [{ id: 'claude', label: 'Claude Code' }, { id: 'codex', label: 'Codex' }, { id: 'grok', label: 'Grok Build' }], current: 'codex', busy: false };
const keys = spec => spec.flatMap(i => i.submenu ? keys(i.submenu) : i.key ? [i.key] : []);
const sub = (spec, label) => spec.find(i => i.label === label)?.submenu;

test('a finished reply offers copy, quote, ask, retry, compare, branch, pin, memory, save and read aloud', () => {
  const spec = menus.spec({ kind: 'turn', part: 'answer', index: 2 }, env);
  for (const key of ['copy:reply', 'copy:plain', 'quote:reply', 'compare', 'branch', 'pin', 'memory:reply', 'save:reply', 'speak'])
    assert.ok(keys(spec).includes(key), key);
  // Ask goes to the other assistants; Retry offers every one, the chat's own first.
  assert.deepEqual(keys(sub(spec, 'Ask another assistant about this')), ['ask:claude', 'ask:grok']);
  assert.deepEqual(keys(sub(spec, 'Retry with')), ['retry:codex', 'retry:claude', 'retry:grok']);
  assert.equal(sub(spec, 'Retry with')[0].label, 'Codex (this chat)');
  assert.equal(spec.find(i => i.key === 'compare').enabled, true);
  assert.equal(menus.spec({ kind: 'turn', part: 'answer', index: 0 }, { ...env, busy: true }).find(i => i.key === 'compare').enabled, false);
});

test('a reply still streaming can only be copied or read aloud', () => {
  assert.deepEqual(keys(menus.spec({ kind: 'turn', part: 'stream' }, env)), ['copy:reply', 'copy:plain', 'speak']);
});

test('selected text, code, links and Windows paths add their own items before the reply items', () => {
  const spec = menus.spec({ kind: 'turn', part: 'answer', index: 0, selected: 'water boils at 90 C', code: 'x = 1', link: 'https://example.org', path: 'C:\\repo\\a.js' }, env);
  const k = keys(spec);
  assert.equal(k[0], 'copy:selection');
  for (const key of ['quote:selection', 'explain:claude', 'verify:grok', 'search:selection', 'notes:selection', 'memory:selection',
    'copy:code', 'save:code', 'explain:code', 'review:claude', 'link:open', 'link:browser', 'copy:link', 'path:show', 'copy:path'])
    assert.ok(k.includes(key), key);
  assert.ok(k.indexOf('copy:code') < k.indexOf('copy:reply'));
  assert.match(spec.find(i => i.key === 'search:selection').label, /water boils/);
});

test('a question offers copy, edit, send again to another assistant, compare and save as a prompt', () => {
  const spec = menus.spec({ kind: 'turn', part: 'question', index: 1 }, env);
  assert.deepEqual(keys(spec), ['copy:message', 'edit', 'retry:codex', 'retry:claude', 'retry:grok', 'compare', 'prompt:save']);
});

test('chats, tabs, assistants and file chips have their own menus', () => {
  const chat = keys(menus.spec({ kind: 'chat', uuid: 'u', current: false, starred: true, tab: true }, env));
  assert.deepEqual(chat, ['chat:open', 'chat:attach', 'chat:rename', 'chat:star', 'continue:codex', 'continue:claude', 'continue:grok', 'chat:export', 'chat:close', 'chat:closeOthers', 'chat:archive', 'chat:select', 'chat:delete']);
  assert.equal(menus.spec({ kind: 'chat', uuid: 'u' }, env).find(i => i.key === 'chat:archive').label, 'Archive');
  assert.equal(menus.spec({ kind: 'chat', uuid: 'u', archived: true }, env).find(i => i.key === 'chat:archive').label, 'Unarchive');
  const spec = menus.spec({ kind: 'chat', uuid: 'u', current: true, starred: true, running: true, tab: true }, env);
  assert.equal(spec.find(i => i.key === 'chat:star').label, 'Unstar');
  assert.equal(spec.find(i => i.key === 'chat:delete').enabled, false, 'a running chat cannot be deleted');
  assert.ok(!keys(spec).includes('continue:codex'), 'the open chat is already on its assistant');
  assert.ok(!keys(spec).includes('chat:attach'), 'a chat cannot attach itself');
  assert.ok(!keys(menus.spec({ kind: 'chat', uuid: 'u', current: true }, env)).includes('chat:close'), 'Close tab only on a tab');
  assert.deepEqual(keys(menus.spec({ kind: 'assistant', id: 'claude', cli: true }, env)),
    ['agent:new', 'agent:switch', 'agent:terminal', 'agent:options', 'agent:abilities', 'agent:tools', 'agent:connection', 'agent:usage']);
  assert.ok(!keys(menus.spec({ kind: 'assistant', id: 'openai', cli: false }, env)).includes('agent:terminal'));
  assert.deepEqual(keys(menus.spec({ kind: 'file', uuid: 'f' }, env)), ['file:refresh', 'file:remove']);
  assert.deepEqual(menus.spec({ kind: 'nothing' }, env), []);
  assert.deepEqual(menus.spec(null, env), []);
});

test('keys split into an action and an assistant, and only real Windows paths count', () => {
  assert.deepEqual(menus.parse('ask:claude'), ['ask', 'claude']);
  assert.deepEqual(menus.parse('compare'), ['compare', '']);
  assert.equal(menus.windowsPath('`C:\\Users\\Mike\\repo`'), 'C:\\Users\\Mike\\repo');
  assert.equal(menus.windowsPath('\\\\server\\share\\file.txt'), '\\\\server\\share\\file.txt');
  for (const bad of ['src/app.js', 'C:', 'see C:\\x', 'C:\\a\nb', 'https://example.org']) assert.equal(menus.windowsPath(bad), '', bad);
});

test('prompts quote the text and stay short', () => {
  const long = 'line\n'.repeat(2000);
  const ask = menus.prompts.ask('Codex', long);
  assert.match(ask, /^About this reply from Codex:\n\n> line/);
  assert.ok(ask.length < 2400 && ask.includes('…'), 'the quote is cut: the other assistant gets the chat anyway');
  assert.match(menus.prompts.review('let x'), /```\nlet x\n```/);
  assert.match(menus.prompts.verify('2+2=5'), /> 2\+2=5/);
});
