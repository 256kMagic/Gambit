'use strict';
// 0.64.0: the browser bar's address field, the lock label and the preview console text.
const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveAddress, consoleEntry, consoleText, security, webUrl } = require('../src/web-viewer.cjs');

test('the address field takes web addresses, host names and search words', () => {
  assert.equal(resolveAddress('https://example.com/a?b=1'), 'https://example.com/a?b=1');
  assert.equal(resolveAddress('  example.com  '), 'https://example.com/');
  assert.equal(resolveAddress('docs.example.org/guide#top'), 'https://docs.example.org/guide#top');
  assert.equal(resolveAddress('localhost:3000'), 'http://localhost:3000/');
  assert.equal(resolveAddress('127.0.0.1:8080/app'), 'http://127.0.0.1:8080/app');
  assert.equal(resolveAddress('[::1]:5173'), 'http://[::1]:5173/');
  assert.equal(resolveAddress('how to center a div'), 'https://duckduckgo.com/?q=how%20to%20center%20a%20div');
  assert.equal(resolveAddress('electron'), 'https://duckduckgo.com/?q=electron');
  assert.equal(resolveAddress(''), '');
  assert.equal(resolveAddress('   '), '');
});

test('the address field never opens other schemes', () => {
  for (const bad of ['javascript:alert(1)', 'file:///C:/Windows/win.ini', 'data:text/html,hi', 'about:config', 'chrome://settings',
    'devtools://devtools/bundled/inspector.html', 'view-source:https://example.com', 'ftp://example.com/', 'https://user:pw@example.com/']) {
    assert.equal(resolveAddress(bad), '', bad);
  }
});

test('a preview takes addresses only, not searches', () => {
  assert.equal(resolveAddress('localhost:3000/about', true), 'http://localhost:3000/about');
  assert.equal(resolveAddress('example.com', true), 'https://example.com/');
  assert.equal(resolveAddress('find my bug', true), '');
});

test('the lock label', () => {
  assert.equal(security('https://example.com/'), 'secure');
  assert.equal(security('http://example.com/'), 'insecure');
  assert.equal(security('http://localhost:3000/'), 'local');
  assert.equal(security(''), '');
  assert.equal(webUrl('about:blank'), '');
});

test('console entries keep the level, text and file name', () => {
  assert.deepEqual(consoleEntry('error', 'Boom', 12, 'http://127.0.0.1:5173/src/main.js?v=1'), { level: 'error', text: 'Boom', source: 'main.js:12' });
  assert.deepEqual(consoleEntry('warning', 'Careful', 0, 'http://127.0.0.1:5173/'), { level: 'warning', text: 'Careful', source: '127.0.0.1:5173' });
  assert.equal(consoleEntry('warn', 'x').level, 'warning');
  assert.equal(consoleEntry('verbose', 'x').level, 'debug');
  assert.equal(consoleEntry('strange', 'x').level, 'info');
  assert.equal(consoleEntry('info', 'x', 1, 'chrome-extension://abc/x.js').source, '');
  assert.equal(consoleEntry('info', 'y'.repeat(5000)).text.length, 4000);
  assert.equal(consoleEntry('info', undefined).text, '');
});

test('the console becomes a fenced block for the chat message', () => {
  const entries = [
    { level: 'mark', text: 'Loaded http://127.0.0.1:5173/', source: '' },
    consoleEntry('info', 'ready', 1, 'http://127.0.0.1:5173/app.js'),
    consoleEntry('error', 'TypeError: x is undefined ``` sneaky', 9, 'http://127.0.0.1:5173/app.js'),
    consoleEntry('warning', 'deprecated', 0, '')
  ];
  const all = consoleText(entries, 'http://127.0.0.1:5173/');
  assert.match(all, /^Console from http:\/\/127\.0\.0\.1:5173\/ \(Maxwell preview\):\n```text\n/);
  assert.match(all, /\[info\] ready \(app\.js:1\)/);
  assert.match(all, /\[error\] TypeError: x is undefined ˋˋˋ sneaky \(app\.js:9\)/);
  assert.equal(all.match(/```/g).length, 2);
  assert.doesNotMatch(all, /Loaded/);
  const problems = consoleText(entries, 'http://127.0.0.1:5173/', true);
  assert.match(problems, /^Errors and warnings from/);
  assert.doesNotMatch(problems, /ready/);
  assert.match(problems, /\[warning\] deprecated\n```$/);
  assert.equal(consoleText([entries[0]], 'x'), '');
  assert.equal(consoleText([entries[1]], 'x', true), '');
});

test('the console text keeps the latest 100 entries within 12000 characters', () => {
  const many = Array.from({ length: 150 }, (_, i) => ({ level: 'info', text: 'line ' + i, source: '' }));
  const text = consoleText(many, 'u');
  assert.doesNotMatch(text, /line 49\n/);
  assert.match(text, /line 50\n/);
  assert.match(text, /line 149\n```$/);
  const long = Array.from({ length: 100 }, () => ({ level: 'error', text: 'z'.repeat(400), source: '' }));
  const cut = consoleText(long, 'u');
  assert.ok(cut.length < 12200);
  assert.match(cut, /```text\n…/);
});
