'use strict';
// The 0.63.0 move of the profile from %APPDATA%\RelayWorkspace to %APPDATA%\Maxwell.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { profileDir, userFolder, MARK } = require('../src/profile-folder.cjs');

function appData(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maxwell-appdata-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function profile(dir, extra = {}) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, MARK), 'encrypted');
  for (const [name, text] of Object.entries(extra)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
}

test('a new PC starts in %APPDATA%\\Maxwell', t => {
  const root = appData(t);
  assert.equal(profileDir(root), path.join(root, 'Maxwell'));
  assert.equal(fs.existsSync(path.join(root, 'RelayWorkspace')), false, 'nothing is created for the old name');
});

test('the old profile moves to Maxwell, and its old path still reaches the same files', t => {
  const root = appData(t), old = path.join(root, 'RelayWorkspace'), now = path.join(root, 'Maxwell');
  profile(old, { 'work/branch/file.txt': 'branch folder' });
  assert.equal(profileDir(root), now);
  assert.equal(fs.readFileSync(path.join(now, MARK), 'utf8'), 'encrypted');
  assert.ok(fs.lstatSync(old).isSymbolicLink(), 'a junction is left at the old path');
  assert.equal(fs.readFileSync(path.join(old, 'work', 'branch', 'file.txt'), 'utf8'), 'branch folder', 'saved absolute paths keep working');
  // Later starts use Maxwell and change nothing.
  assert.equal(profileDir(root), now);
  assert.ok(fs.lstatSync(old).isSymbolicLink());
});

test('if the old folder cannot move, Maxwell keeps using it and tries again later', t => {
  const root = appData(t), old = path.join(root, 'RelayWorkspace');
  profile(old);
  const busy = { ...fs, lstatSync: fs.lstatSync, readdirSync: fs.readdirSync, renameSync() { throw Object.assign(Error('busy'), { code: 'EBUSY' }); } };
  assert.equal(profileDir(root, busy), old);
  assert.equal(profileDir(root), path.join(root, 'Maxwell'));
});

test('without the junction the move is undone, so saved paths never break', t => {
  const root = appData(t), old = path.join(root, 'RelayWorkspace');
  profile(old);
  const noLinks = { ...fs, lstatSync: fs.lstatSync, readdirSync: fs.readdirSync, renameSync: fs.renameSync, symlinkSync() { throw Error('not allowed'); } };
  assert.equal(profileDir(root, noLinks), old);
  assert.ok(fs.existsSync(path.join(old, MARK)));
  assert.equal(fs.existsSync(path.join(root, 'Maxwell')), false);
});

test('an empty Maxwell folder gives way, but a folder with other contents is never used for the profile', t => {
  const root = appData(t), old = path.join(root, 'RelayWorkspace'), now = path.join(root, 'Maxwell');
  profile(old);
  fs.mkdirSync(now);
  assert.equal(profileDir(root), now, 'an empty folder from an interrupted start');
  assert.ok(fs.existsSync(path.join(now, MARK)));

  const other = appData(t);
  profile(path.join(other, 'RelayWorkspace'));
  fs.mkdirSync(path.join(other, 'Maxwell'));
  fs.writeFileSync(path.join(other, 'Maxwell', 'settings.ini'), 'another program');
  assert.equal(profileDir(other), path.join(other, 'RelayWorkspace'));
  assert.equal(fs.readFileSync(path.join(other, 'Maxwell', 'settings.ini'), 'utf8'), 'another program', 'left untouched');
});

test('existing Gambit project and download folders stay; new installs use the Maxwell names', t => {
  const docs = appData(t);
  assert.equal(userFolder(docs, 'projects'), path.join(docs, 'Maxwell Projects'));
  assert.equal(userFolder(docs, 'downloads'), path.join(docs, 'Maxwell'));
  fs.mkdirSync(path.join(docs, 'Gambit Projects'));
  fs.mkdirSync(path.join(docs, 'Gambit'));
  assert.equal(userFolder(docs, 'projects'), path.join(docs, 'Gambit Projects'));
  assert.equal(userFolder(docs, 'downloads'), path.join(docs, 'Gambit'));
  fs.mkdirSync(path.join(docs, 'Maxwell Projects'));
  assert.equal(userFolder(docs, 'projects'), path.join(docs, 'Maxwell Projects'), 'a Maxwell folder wins once it exists');
  assert.throws(() => userFolder(docs, 'music'));
});

test('main uses these folders and the Maxwell app ID', () => {
  const main = fs.readFileSync(path.join(__dirname, '../src/main.cjs'), 'utf8');
  assert.match(main, /app\.setAppUserModelId\('Maxwell\.Desktop'\)/);
  assert.match(main, /app\.setPath\('userData', folders\.profileDir\(app\.getPath\('appData'\)\)\)/);
  assert.ok(main.indexOf("setPath('userData'") < main.indexOf('requestSingleInstanceLock'), 'the profile is settled before anything opens it');
  assert.match(main, /projectRoot:folders\.home\(app\.getPath\('documents'\)\)/, 'the project library is the Maxwell folder (0.79)');
  const nsi = fs.readFileSync(path.join(__dirname, '../tools/installer.nsi'), 'utf8');
  assert.match(nsi, /!define appid "Maxwell\.Desktop"/, 'Setup gives the shortcuts the same ID');
});

test('the Maxwell folder: an old project library moves there with a junction; an empty one is removed (0.79)', t => {
  const { home } = require('../src/profile-folder.cjs');
  const docs = appData(t), now = path.join(docs, 'Maxwell');
  assert.equal(home(docs), now, 'a new install');
  // An empty Gambit Projects folder is removed and the Maxwell folder used.
  fs.mkdirSync(path.join(docs, 'Gambit Projects'));
  assert.equal(home(docs), now);
  assert.ok(!fs.existsSync(path.join(docs, 'Gambit Projects')));
  // A library with projects moves, and the old path still leads to it.
  const other = appData(t), old = path.join(other, 'Gambit Projects');
  fs.mkdirSync(path.join(old, 'Plans'), { recursive: true });
  fs.writeFileSync(path.join(old, 'Plans', 'brief.md'), 'kept');
  assert.equal(home(other), path.join(other, 'Maxwell'));
  assert.equal(fs.readFileSync(path.join(other, 'Maxwell', 'Plans', 'brief.md'), 'utf8'), 'kept');
  assert.ok(fs.lstatSync(old).isSymbolicLink(), 'a junction at the old path');
  assert.equal(fs.readFileSync(path.join(old, 'Plans', 'brief.md'), 'utf8'), 'kept');
  assert.equal(home(other), path.join(other, 'Maxwell'), 'once moved, it stays');
  // An existing Maxwell folder is used as it is; if the move fails, the old library stays in use.
  const third = appData(t);
  fs.mkdirSync(path.join(third, 'Maxwell Projects', 'A'), { recursive: true });
  const failing = { ...fs, renameSync: () => { throw Object.assign(Error('busy'), { code: 'EBUSY' }); } };
  assert.equal(home(third, failing), path.join(third, 'Maxwell Projects'));
});
