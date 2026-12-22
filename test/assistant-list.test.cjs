'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function loadAssistantList(fixture) {
  const ui = fs.readFileSync(require.resolve('../src/ui.js'), 'utf8');
  const box = { value: '', style: {}, scrollHeight: 70, focus() {}, addEventListener() {} };
  const popup = { open: false, addEventListener() {}, close() { this.open = false; }, replaceChildren() {} };
  const nodes = { '#popup': popup, '#message': box, '#error': {}, '#toast': {}, '#caption': { dataset: {} }, '[data-do="send"]': { setAttribute() {} } };
  return vm.runInNewContext(ui + '\nstate=fixture; ({ assistantList, pickAlternative })', {
    fixture,
    document: { querySelector: s => nodes[s], addEventListener() {} },
    window: { relay: { onEvent() {}, call: () => new Promise(() => {}) } },
    setInterval() {}, setTimeout() {}, clearTimeout() {},
    themeSample: '', applyTheme() {}
  });
}

function makeState(overrides = {}) {
  const ids = ['codex', 'claude', 'antigravity', 'grok', 'opencode', 'nyquest', 'openai', 'anthropic', 'xai', 'googleai', 'local'];
  const connections = Object.fromEntries(ids.map(id => [id, { available: false, saved: false, env: false, listed: false, signedIn: null }]));
  connections.local.available = true;
  const usage = Object.fromEntries(ids.map(id => [id, { used: 0, warning: false, score: 0 }]));
  const state = { chat: { id: 'codex' }, connections, usage };
  for (const [id, patch] of Object.entries(overrides.connections || {})) Object.assign(state.connections[id], patch);
  for (const [id, patch] of Object.entries(overrides.usage || {})) Object.assign(state.usage[id], patch);
  if (overrides.chatId) state.chat.id = overrides.chatId;
  return state;
}

test('assistantList always includes Nyquest and Local model', () => {
  const base = loadAssistantList(makeState());
  assert.deepEqual([...base.assistantList()], ['codex', 'claude', 'antigravity', 'grok', 'nyquest', 'local']);
  assert.equal(base.pickAlternative(), undefined);

  const withUsedLocal = loadAssistantList(makeState({ usage: { local: { used: 1 } } }));
  assert.deepEqual([...withUsedLocal.assistantList()], ['codex', 'claude', 'antigravity', 'grok', 'nyquest', 'local']);
  assert.equal(withUsedLocal.pickAlternative(), 'local');

  const withOpenCode = loadAssistantList(makeState({ connections: { opencode: { available: true }, nyquest: { saved: true, available: true } } }));
  assert.deepEqual([...withOpenCode.assistantList()], ['codex', 'claude', 'antigravity', 'grok', 'opencode', 'nyquest', 'local']);
});
