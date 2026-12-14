'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const webTools = require('../src/web-tools.js');
const studioTools = require('../src/studio-tools.js');

test('studio tools preserve the same guide order in the browser and main process', () => {
  const context = vm.createContext({});
  for (const script of ['web-tools.js', 'studio-tools.js']) {
    vm.runInContext(fs.readFileSync(require.resolve('../src/' + script), 'utf8'), context);
  }
  const browser = vm.runInContext('JSON.stringify([...webTools, ...studioTools])', context);
  const tools = [...webTools, ...studioTools];
  assert.equal(browser, JSON.stringify(tools));
  const keys = tools.map(item => [item.id, item.standalone ? 'desk' : 'web', item.title].join('|'));
  assert.equal(new Set(keys).size, keys.length);
});

test('ChatGPT dots and Claude Design use existing accounts with fixed routes and official guides', () => {
  const titles = new Map(studioTools.map(t => [t.title, t]));
  assert.equal(titles.get('ChatGPT dot').route, 'dots');
  assert.match(titles.get('ChatGPT dot').detail, /Codex/);
  assert.equal(titles.get('Dot access to this PC').standalone, true);
  assert.equal(titles.get('Claude Design').route, 'artifacts');
  assert.equal(titles.get('Claude Design usage').route, 'usage');
  for (const item of studioTools) {
    const { id, group, route, standalone, detail, hint, source } = item;
    assert(detail && hint);
    assert.equal(!!standalone, route === 'desktop');
    const link = new URL(source);
    assert.equal(link.protocol, 'https:');
    assert.equal(link.username + link.password + link.port + link.search + link.hash, '');
    if (id === 'chatgpt') {
      assert.equal(group, 'ChatGPT dots');
      assert(['dots', 'desktop'].includes(route));
      assert(['help.openai.com', 'learn.chatgpt.com'].includes(link.hostname));
    } else {
      assert.equal(id, 'claude');
      assert.equal(group, 'Claude Design');
      assert(['artifacts', '', 'usage'].includes(route));
      assert.equal(link.hostname, 'support.claude.com');
    }
  }
});
