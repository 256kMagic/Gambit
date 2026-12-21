'use strict';
// The profile key (0.76) with Electron's real safeStorage: a profile written the
// old synchronous way is copied, converted and opened by Maxwell with the same
// chats; a second start converts nothing; the kept copies still read the old
// way. Synthetic profile in a temporary folder only.
const { app, safeStorage } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-vault-'));
app.setPath('userData', profile);
const src = process.argv.includes('--archive') ? path.join(root, 'dist', 'Maxwell', 'resources/app.asar/src') : path.join(root, 'src');
const { ProfileStore } = require(path.join(src, 'storage.cjs'));
const { createVault, profileFiles, isCurrent, BEFORE } = require(path.join(src, 'vault.cjs'));
const { Host } = require(path.join(src, 'host.cjs'));

async function smoke() {
  // As 0.75 saved it, with the synchronous API: Maxwell's own profile with a chat and a key.
  const hostDeps = { cli: { discover: async () => ({}) }, api: {}, readMeters: async () => ({}) };
  const before = new Host({ dir: profile, vault: safeStorage, ...hostDeps });
  const first = before.db.threads[0], uuid = first.uuid;
  Object.assign(first, { title: 'Launch', turns: [{ id: 'codex', q: 'Plan the launch', a: 'Here is the plan.', at: 1 }] });
  before.db.secrets.openai = 'sk-smoke';
  before.save();
  fs.copyFileSync(path.join(profile, 'relay-v1.bin'), path.join(profile, 'relay-v1.bin.bak1'));
  const originals = profileFiles(profile).map(f => [path.relative(profile, f), fs.readFileSync(f)]);
  assert.equal(originals.length, 3);

  const vault = await createVault({ storage: safeStorage, dir: profile });
  assert.deepEqual(vault.migrated, { converted: 3, failed: 0 });
  assert.ok(profileFiles(profile).every(f => isCurrent(fs.readFileSync(f))));
  for (const [rel, bytes] of originals) assert.deepEqual(fs.readFileSync(path.join(profile, BEFORE, rel)), bytes, rel);
  console.log('PASS · the old profile is copied, then converted to the profile key');

  const host = new Host({ dir: profile, vault, ...hostDeps });
  const chat = host.db.threads.find(t => t.uuid === uuid);
  assert.equal(chat.title, 'Launch');
  assert.equal(chat.turns[0].a, 'Here is the plan.');
  assert.equal(host.db.secrets.openai, 'sk-smoke');
  host.save();
  assert.ok(profileFiles(profile).every(f => isCurrent(fs.readFileSync(f))));
  console.log('PASS · Maxwell opens the converted profile with its chats and keys, and saves in the new format');

  const again = await createVault({ storage: safeStorage, dir: profile });
  assert.deepEqual(again.migrated, { converted: 0, failed: 0 });
  assert.equal(new ProfileStore({ dir: profile, vault: again }).load(raw => raw).db.secrets.openai, 'sk-smoke');
  // Going back to an older Maxwell: the kept copies read the old way.
  const kept = new ProfileStore({ dir: path.join(profile, BEFORE), vault: safeStorage }).load(raw => raw).db;
  assert.equal(kept.threads[0].turns[0].a, 'Here is the plan.');
  console.log('PASS · a second start converts nothing, and the kept copies still open the old way');
}
app.whenReady().then(smoke).then(() => app.exit(0)).catch(e => { console.error(e); app.exit(1); });
