'use strict';
// The profile key (0.76): one key unlocked asynchronously, profile files sealed
// with AES-256-GCM, and files from earlier versions converted once after a copy.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createVault, isCurrent, profileFiles, KEY_FILE, BEFORE } = require('../src/vault.cjs');
const { ProfileStore } = require('../src/storage.cjs');

// A stand-in for Electron's safeStorage: "LEG:" is the old synchronous format.
function fakeStorage({ reEncrypt = false, sync = true } = {}) {
  const calls = [];
  const storage = {
    calls,
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async text => { calls.push('wrap'); return Buffer.from('ASY:' + text); },
    decryptStringAsync: async bytes => {
      const s = bytes.toString();
      if (!/^(ASY|LEG):/.test(s)) throw Error('not ours');
      return { result: s.slice(4), shouldReEncrypt: reEncrypt && s.startsWith('ASY:') };
    }
  };
  if (sync) Object.assign(storage, { isEncryptionAvailable: () => true, encryptString: t => Buffer.from('LEG:' + t),
    decryptString: b => { const s = b.toString(); if (!s.startsWith('LEG:')) throw Error('bad'); return s.slice(4); } });
  return storage;
}
// Every folder is removed when the file finishes, even if a test failed.
const made = [];
const temp = () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maxwell-vault-')); made.push(dir); return dir; };
after(() => { for (const dir of made) fs.rmSync(dir, { recursive: true, force: true }); });
// A profile as 0.75 wrote it: index, a backup and one chat in the old format.
function legacyProfile(dir, storage) {
  const uuid = '11111111-2222-3333-4444-555555555555';
  const store = new ProfileStore({ dir, vault: storage });
  const db = { schema: 2, prefs: { theme: 'midnight' }, secrets: { openai: 'sk-test' }, threads: [{ uuid, title: 'Plans', turns: [{ q: 'hello', a: 'hi' }], files: [], notes: 'n' }] };
  store.save(db);
  fs.copyFileSync(path.join(dir, 'relay-v1.bin'), path.join(dir, 'relay-v1.bin.bak1'));
  return uuid;
}
const reopen = (dir, vault) => new ProfileStore({ dir, vault }).load(raw => raw).db;

test('a new profile gets a key, and sealed text round-trips but cannot be altered', async () => {
  const dir = temp(), storage = fakeStorage();
  const vault = await createVault({ storage, dir });
  assert.deepEqual(vault.migrated, { converted: 0, failed: 0 });
  assert.ok(fs.existsSync(path.join(dir, KEY_FILE)) && fs.existsSync(path.join(dir, KEY_FILE + '.bak')));
  const sealed = vault.encryptString('secret ✓');
  assert.ok(isCurrent(sealed));
  assert.ok(!sealed.includes(Buffer.from('secret')));
  assert.equal(vault.decryptString(sealed), 'secret ✓');
  assert.notDeepEqual(vault.encryptString('same'), vault.encryptString('same'), 'a fresh IV each time');
  const tampered = Buffer.from(sealed); tampered[tampered.length - 1] ^= 1;
  assert.throws(() => vault.decryptString(tampered));
  // The same key comes back next time; nothing is rewrapped.
  storage.calls.length = 0;
  const again = await createVault({ storage, dir });
  assert.equal(again.decryptString(sealed), 'secret ✓');
  assert.deepEqual(storage.calls, []);
});

test('the first start converts every old file after copying it, and the chats read the same', async () => {
  const dir = temp(), storage = fakeStorage();
  const uuid = legacyProfile(dir, storage);
  const before = profileFiles(dir).map(f => [path.relative(dir, f), fs.readFileSync(f)]);
  assert.equal(before.length, 3);
  const vault = await createVault({ storage, dir });
  assert.deepEqual(vault.migrated, { converted: 3, failed: 0 });
  for (const [rel, bytes] of before) {
    assert.deepEqual(fs.readFileSync(path.join(dir, BEFORE, rel)), bytes, rel + ' kept untouched');
    assert.ok(isCurrent(fs.readFileSync(path.join(dir, rel))), rel + ' converted');
  }
  const db = reopen(dir, vault);
  assert.equal(db.secrets.openai, 'sk-test');
  assert.deepEqual(db.threads[0].turns, [{ q: 'hello', a: 'hi' }]);
  assert.equal(db.threads[0].uuid, uuid);
  // A second start changes nothing, and saving keeps the new format.
  assert.deepEqual((await createVault({ storage, dir })).migrated, { converted: 0, failed: 0 });
  new ProfileStore({ dir, vault }).save(db);
  assert.ok(profileFiles(dir).every(f => isCurrent(fs.readFileSync(f))));
});

test('a damaged old file is left for recovery, and the rest are converted', async () => {
  const dir = temp(), storage = fakeStorage();
  legacyProfile(dir, storage);
  fs.writeFileSync(path.join(dir, 'relay-v1.bin.bak1'), 'garbage');
  const vault = await createVault({ storage, dir });
  assert.deepEqual(vault.migrated, { converted: 2, failed: 1 });
  assert.equal(fs.readFileSync(path.join(dir, 'relay-v1.bin.bak1'), 'utf8'), 'garbage');
  assert.equal(reopen(dir, vault).secrets.openai, 'sk-test');
});

test('a key that cannot be unlocked stops Maxwell instead of replacing it; a damaged key file uses its copy', async () => {
  const dir = temp(), storage = fakeStorage();
  const sealed = (await createVault({ storage, dir })).encryptString('kept');
  fs.writeFileSync(path.join(dir, KEY_FILE), 'damaged');
  const recovered = await createVault({ storage, dir });
  assert.equal(recovered.decryptString(sealed), 'kept');
  assert.match(fs.readFileSync(path.join(dir, KEY_FILE), 'utf8'), /^ASY:/, 'the key file is restored from its copy');
  fs.writeFileSync(path.join(dir, KEY_FILE), 'damaged');
  fs.writeFileSync(path.join(dir, KEY_FILE + '.bak'), 'damaged');
  await assert.rejects(createVault({ storage, dir }), /could not unlock its profile key/);
  assert.equal(fs.readFileSync(path.join(dir, KEY_FILE), 'utf8'), 'damaged', 'not replaced');
});

test('a rotated Windows key rewraps the profile key; no encryption stops Maxwell', async () => {
  const dir = temp();
  await createVault({ storage: fakeStorage(), dir });
  const storage = fakeStorage({ reEncrypt: true });
  await createVault({ storage, dir });
  assert.deepEqual(storage.calls, ['wrap']);
  await assert.rejects(createVault({ storage: { ...fakeStorage(), isAsyncEncryptionAvailable: async () => false }, dir: temp() }), /Windows encryption is unavailable/);
});

test('without the old synchronous API, an unconverted old file is refused plainly', async () => {
  const dir = temp();
  const vault = await createVault({ storage: fakeStorage({ sync: false }), dir });
  assert.throws(() => vault.decryptString(Buffer.from('LEG:{}')), /older format/);
});

test('the copies kept by the 0.76 conversion are measured and can be removed, never through a link (0.80)', async t => {
  const { oldCopies, removeOldCopies } = require('../src/vault.cjs');
  const dir = temp();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.equal(oldCopies(dir), null);
  assert.equal(removeOldCopies(dir), false);
  fs.mkdirSync(path.join(dir, BEFORE, 'threads'), { recursive: true });
  fs.writeFileSync(path.join(dir, BEFORE, 'relay-v1.bin'), Buffer.alloc(10));
  fs.writeFileSync(path.join(dir, BEFORE, 'threads', 'a.bin'), Buffer.alloc(5));
  fs.writeFileSync(path.join(dir, 'relay-v1.bin'), 'current');
  assert.deepEqual(oldCopies(dir), { files: 2, bytes: 15 });
  assert.equal(removeOldCopies(dir), true);
  assert.equal(fs.existsSync(path.join(dir, BEFORE)), false);
  assert.equal(fs.readFileSync(path.join(dir, 'relay-v1.bin'), 'utf8'), 'current', 'the current profile stays');
  // A link in its place is refused and its target left alone.
  const elsewhere = temp();
  t.after(() => fs.rmSync(elsewhere, { recursive: true, force: true }));
  fs.writeFileSync(path.join(elsewhere, 'keep.txt'), 'x');
  fs.symlinkSync(elsewhere, path.join(dir, BEFORE), 'junction');
  assert.equal(oldCopies(dir), null);
  assert.throws(() => removeOldCopies(dir), /not a plain folder/);
  assert.equal(fs.existsSync(path.join(elsewhere, 'keep.txt')), true);
});
