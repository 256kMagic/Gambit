'use strict';
// 0.43.0: per-project memory, kept for a folder and given to every assistant there.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');
const { Host } = require('../src/host.cjs');
const { restore } = require('../src/core.cjs');

function fixture(t) {
  const tmp = fs.mkdtempDisposableSync(path.join(__dirname, 'relay-memory-'));
  t.after(async () => { for (let i = 0; ; i++) { try { return tmp.remove(); } catch (e) { if (i > 40) throw e; await wait(250); } } });
  const a = path.join(tmp.path, 'shop'), b = path.join(tmp.path, 'blog'), profile = path.join(tmp.path, 'profile');
  for (const d of [a, b, profile]) fs.mkdirSync(d);
  fs.writeFileSync(path.join(a, 'index.js'), '1');
  fs.writeFileSync(path.join(b, 'index.js'), '1');
  let pick = a;
  const vault = { isEncryptionAvailable: () => true, encryptString: s => Buffer.from(s).reverse(), decryptString: b => Buffer.from(b).reverse().toString('utf8') };
  const prompts = [];
  const make = () => new Host({ dir: profile, vault, dialog: { directory: async () => pick }, readMeters: async () => ({}), push: () => {},
    cli: { discover: async () => ({ codex: { available: true }, claude: { available: true }, antigravity: { available: true } }),
      runCli: async o => { prompts.push(o.prompt); return { text: 'ok' }; } },
    api: { checkApi: async () => ({ models: [] }), runApi: async o => { prompts.push(JSON.stringify(o.messages || o.prompt)); return { text: 'ok' }; } } });
  const host = make();
  const cmd = host.command.bind(host);
  const send = async text => cmd('send', { uuid: host.db.active, text, signature: (await cmd('preview', { text })).signature });
  return { host, cmd, send, prompts, make, folders: { a, b }, choose: d => { pick = d; } };
}

test('memory needs a folder, is kept per folder, and is limited plain text', async t => {
  const { host, cmd, choose, folders } = fixture(t);
  await cmd('scan');
  await assert.rejects(cmd('projectMemory'), /Choose a project folder first/);
  await cmd('folder');
  assert.deepEqual(await cmd('projectMemory'), { text: '', name: 'shop', updated: 0, limit: 6000 });
  const view = await cmd('projectMemorySave', { uuid: host.db.active, text: '  Run npm test first.\r\nPrices are in cents.  ' });
  assert.equal(view.memory, 'Run npm test first.\nPrices are in cents.'.length);
  assert.equal((await cmd('projectMemory')).text, 'Run npm test first.\nPrices are in cents.');
  await assert.rejects(cmd('projectMemorySave', { uuid: host.db.active, text: 'x'.repeat(6001) }), /under 6,000 characters/);
  await assert.rejects(cmd('projectMemorySave', { uuid: 'other', text: 'x' }), /Chat changed/);
  // Another chat on the same folder shares it; a chat on another folder does not.
  await cmd('new', { id: 'claude' });
  await cmd('folder');
  assert.match((await cmd('projectMemory')).text, /cents/);
  choose(folders.b);
  await cmd('new', { id: 'claude' });
  await cmd('folder');
  assert.equal((await cmd('projectMemory')).text, '');
  assert.equal(host.view().memory, 0);
  // Saving empty text removes it.
  choose(folders.a);
  await cmd('new', { id: 'codex' });
  await cmd('folder');
  await cmd('projectMemorySave', { uuid: host.db.active, text: '   ' });
  assert.deepEqual(host.db.projectMemory, {});
});

test('every assistant in a chat on the folder gets the memory, ahead of pinned notes', async t => {
  const { host, cmd, send, prompts } = fixture(t);
  await cmd('scan');
  await cmd('folder');
  await cmd('projectMemorySave', { uuid: host.db.active, text: 'The API lives in server/.' });
  await cmd('notes', { text: 'Keep replies short.' });
  const preview = await cmd('preview', { text: 'Add a route' });
  assert.match(preview.prompt, /Pinned by the user\nProject memory for shop \(notes the user keeps for this folder\)\nThe API lives in server\/\.\nEnd of project memory\n\nKeep replies short\./);
  await send('Add a route');
  assert.match(prompts.at(-1), /The API lives in server/);
  await cmd('switch', { id: 'claude' });
  await send('And a test');
  assert.match(prompts.at(-1), /The API lives in server/);
  // A changed memory changes the request signature, so a stale preview cannot send.
  const before = (await cmd('preview', { text: 'Next' })).signature;
  await cmd('projectMemorySave', { uuid: host.db.active, text: 'The API lives in api/.' });
  assert.notEqual((await cmd('preview', { text: 'Next' })).signature, before);
});

test('memory is saved in the encrypted profile and damaged entries are dropped on load', async t => {
  const { host, cmd, make } = fixture(t);
  await cmd('scan');
  await cmd('folder');
  await cmd('projectMemorySave', { uuid: host.db.active, text: 'Remember me' });
  const again = make();
  await again.command('scan');
  assert.equal((await again.command('projectMemory')).text, 'Remember me');
  // Nothing in the profile folder holds the text in the clear.
  const profile = path.join(path.dirname(host.db.threads.find(x => x.folder).folder), 'profile');
  const files = fs.readdirSync(profile, { recursive: true }).map(n => path.join(profile, n)).filter(p => fs.statSync(p).isFile());
  assert.ok(files.length);
  assert.ok(files.every(p => !fs.readFileSync(p).includes('Remember me')));
  const db = structuredClone(host.db);
  db.projectMemory = { bad: { text: 'x' }, ['a'.repeat(64)]: { text: 42 }, ['b'.repeat(64)]: { text: 'ok' } };
  restore(db);
  assert.deepEqual(db.projectMemory, { ['b'.repeat(64)]: { text: 'ok' } });
});
