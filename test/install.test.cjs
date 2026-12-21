'use strict';
// Connections → Install and sign in, for Claude Code and Antigravity.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Host } = require('../src/host.cjs');

function setup(t, { found = false, signedIn = false, installs = true } = {}) {
  const tmp = fs.mkdtempDisposableSync(path.join(__dirname, 'relay-host-test-'));
  t.after(() => tmp.remove());
  const vault = { isEncryptionAvailable: () => true, encryptString: s => Buffer.from(s).reverse(), decryptString: b => Buffer.from(b).reverse().toString('utf8') };
  const steps = [];
  const state = { claude: found, antigravity: found };
  const cli = {
    discover: async () => Object.fromEntries(['codex', 'claude', 'antigravity'].map(id => [id,
      id === 'codex' || state[id] ? { available: true, path: 'C:\\x\\' + id + '.exe', detail: 'found' } : { available: false, path: '', detail: 'Install the CLI and sign in.' }])),
    runCli: async () => ({ text: '' }),
    loginStatus: async ({ id }) => { steps.push('status ' + id); return signedIn; },
    launchInstall: async ({ id }) => { steps.push('install ' + id); if (installs) state[id] = true; },
    launchLogin: async ({ id }) => { steps.push('login ' + id); }
  };
  const host = new Host({ dir: tmp.path, vault, readMeters: async () => ({}), push: () => {}, dialog: {}, cli,
    api: { checkApi: async () => ({}), runApi: async () => ({ text: '' }) } });
  return { host, steps, cmd: host.command.bind(host) };
}

test('Install runs the package window, looks again, then opens sign-in', async t => {
  const { cmd, steps } = setup(t);
  await cmd('scan');
  const view = await cmd('install', { id: 'claude' });
  assert.deepEqual(steps, ['install claude', 'status claude', 'login claude']);
  assert.equal(view.connections.claude.available, true);
});

test('an install that is already signed in skips the sign-in window', async t => {
  const { cmd, steps } = setup(t, { signedIn: true });
  await cmd('scan');
  await cmd('install', { id: 'antigravity' });
  assert.deepEqual(steps, ['install antigravity', 'status antigravity']);
});

test('Install refuses Codex, an installed CLI, and reports a CLI still missing afterwards', async t => {
  const missing = setup(t, { installs: false });
  await missing.cmd('scan');
  await assert.rejects(missing.cmd('install', { id: 'codex' }), /can install Claude Code, Antigravity, Grok Build and OpenCode/);
  await assert.rejects(missing.cmd('install', { id: 'claude' }), /was not found after installing/);
  assert.deepEqual(missing.steps, ['install claude']);
  const present = setup(t, { found: true });
  await present.cmd('scan');
  await assert.rejects(present.cmd('install', { id: 'claude' }), /already installed/);
  assert.deepEqual(present.steps, []);
});
