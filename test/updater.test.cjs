'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const updater = require('../src/updater.cjs');
const { Host } = require('../src/host.cjs');

const setup = Buffer.from('MZ fake installer bytes');
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const sumFile = (bytes, name) => digest(bytes) + '  ' + name + '\r\n';
const TOKEN = 'github_pat_' + 'A'.repeat(40);

function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gambit-upd-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function github(t, { status = 200, assets, body = 'Notes', setupBytes = setup, sum } = {}) {
  const requests = [];
  const name = 'Gambit-Setup-0.19.0-x64.exe';
  const list = assets ?? [
    { name, size: setupBytes.length, url: 'https://api.github.com/assets/1' },
    { name: name + '.sha256', size: 90, url: 'https://api.github.com/assets/2' }
  ];
  const fetchImpl = async (url, opts) => {
    requests.push({ url, headers: opts.headers });
    if (url.endsWith('/releases/latest')) return new Response(JSON.stringify({ tag_name: 'v0.19.0', name: 'Gambit 0.19.0', body, assets: list }), { status });
    if (url.endsWith('/assets/2')) return new Response(sum ?? sumFile(setupBytes, name));
    if (url.endsWith('/assets/1')) return new Response(setupBytes);
    return new Response('', { status: 404 });
  };
  return { fetchImpl, requests, name };
}

test('versions, checksum files and settings are validated', () => {
  assert.ok(updater.compare('0.18.10', '0.18.9') > 0);
  assert.equal(updater.compare('1.0.0', '1.0.0'), 0);
  assert.throws(() => updater.compare('1.0', '1.0.0'));
  const name = 'Gambit-Setup-0.19.0-x64.exe';
  assert.equal(updater.checksum(sumFile(setup, name), name), digest(setup));
  assert.throws(() => updater.checksum(sumFile(setup, 'Other.exe'), name), /checksum file is invalid/);
  assert.throws(() => updater.checkSettings({ source: 'github', repo: 'not a repo' }), /owner\/name/);
  assert.throws(() => updater.checkSettings({ source: 'github', repo: 'a/b', token: 'password123' }), /github_pat_/);
  assert.throws(() => updater.checkSettings({ source: 'folder', folder: 'relative\\path' }), /Choose the folder/);
  assert.deepEqual(updater.settings({}), { source: 'github', repo: updater.DEFAULT_REPO, folder: '', auto: true });
});

test('a GitHub release is found, downloaded with the token and checked against its checksum', async t => {
  const { fetchImpl, requests, name } = github(t);
  const found = await updater.check({ prefs: {}, token: TOKEN, current: '0.18.0', fetchImpl });
  assert.equal(found.version, '0.19.0');
  assert.equal(found.newer, true);
  assert.equal(found.notes, 'Notes');
  assert.equal(requests[0].headers.Authorization, 'Bearer ' + TOKEN);
  const ready = await updater.download(found, { token: TOKEN, fetchImpl, tempDir: temp(t) });
  assert.equal(path.basename(ready.file), name);
  assert.deepEqual(fs.readFileSync(ready.file), setup);
  assert.equal(requests.at(-1).headers.Accept, 'application/octet-stream');
  assert.equal((await updater.check({ prefs: {}, current: '0.19.0', fetchImpl })).newer, false);
});

test('a download that does not match its checksum is never saved', async t => {
  const { fetchImpl } = github(t, { sum: sumFile(Buffer.from('different'), 'Gambit-Setup-0.19.0-x64.exe') });
  const found = await updater.check({ prefs: {}, current: '0.18.0', fetchImpl });
  const dir = temp(t);
  await assert.rejects(updater.download(found, { fetchImpl, tempDir: dir }), /does not match its checksum/);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('GitHub errors explain a private repository, a refused token and a release without files', async t => {
  await assert.rejects(updater.check({ prefs: {}, current: '0.18.0', fetchImpl: github(t, { status: 404 }).fetchImpl, credential: async () => '' }), /could not use the GitHub sign-in on this PC/);
  await assert.rejects(updater.check({ prefs: {}, token: TOKEN, current: '0.18.0', fetchImpl: github(t, { status: 401 }).fetchImpl }), /refused the token/);
  await assert.rejects(updater.check({ prefs: {}, current: '0.18.0', fetchImpl: github(t, { assets: [] }).fetchImpl }), /no Gambit Setup file/);
  await assert.rejects(updater.check({ prefs: {}, current: '0.18.0',
    fetchImpl: github(t, { assets: [{ name: 'Gambit-Setup-0.19.0-x64.exe', url: 'x' }] }).fetchImpl }), /no checksum file/);
});

test('a private repository uses the git sign-in on this PC without asking, and a public one needs none', async t => {
  const name = 'Gambit-Setup-0.19.0-x64.exe';
  const seen = [];
  let lookups = 0;
  const fetchImpl = async (url, opts) => {
    seen.push(opts.headers.Authorization || '');
    if (opts.headers.Authorization !== 'Bearer git-secret') return new Response('', { status: 404 });
    if (url.endsWith('/releases/latest')) return new Response(JSON.stringify({ name: 'Gambit 0.19.0', assets: [
      { name, size: setup.length, url: 'https://api.github.com/assets/1' }, { name: name + '.sha256', url: 'https://api.github.com/assets/2' }] }));
    return new Response(url.endsWith('/2') ? sumFile(setup, name) : setup);
  };
  const credential = async () => { lookups++; return 'git-secret'; };
  const found = await updater.check({ prefs: {}, current: '0.18.1', fetchImpl, credential });
  assert.equal(found.newer, true);
  assert.deepEqual(seen, ['', 'Bearer git-secret'], 'tries without a sign-in first');
  assert.ok(!JSON.stringify(found).includes('git-secret'), 'the check result never holds the token');
  const ready = await updater.download(found, { fetchImpl, credential, tempDir: temp(t) });
  assert.deepEqual(fs.readFileSync(ready.file), setup);
  assert.equal(lookups, 2);
  // Public: the first request succeeds and the sign-in is never read.
  const open = github(t);
  let read = false;
  await updater.check({ prefs: {}, current: '0.18.1', fetchImpl: open.fetchImpl, credential: async () => { read = true; return 'x'; } });
  assert.equal(read, false);
  assert.equal(open.requests[0].headers.Authorization, undefined);
});

test('a folder source picks the newest Setup that has a checksum file', async t => {
  const dir = temp(t);
  const write = (name, bytes, sum = true) => {
    fs.writeFileSync(path.join(dir, name), bytes);
    if (sum) fs.writeFileSync(path.join(dir, name + '.sha256'), sumFile(bytes, name));
  };
  write('Gambit-Setup-0.18.0-x64.exe', Buffer.from('old'));
  write('Gambit-Setup-0.18.10-x64.exe', setup);
  write('Gambit-Setup-0.20.0-x64.exe', Buffer.from('no checksum'), false);
  const prefs = { update: { source: 'folder', folder: dir } };
  const found = await updater.check({ prefs, current: '0.18.0' });
  assert.equal(found.version, '0.18.10');
  const ready = await updater.download(found, { tempDir: temp(t) });
  assert.deepEqual(fs.readFileSync(ready.file), setup);
});

test('the installer starts from a waiter after every Gambit process exits', () => {
  const calls = [];
  const spawn = (exe, args, opts) => { calls.push({ exe, args, opts }); return { unref() {} }; };
  const file = path.join(os.tmpdir(), 'gambit-update-x', 'Gambit-Setup-0.19.0-x64.exe');
  const exe = path.join(os.tmpdir(), 'Programs', 'Gambit', 'app', 'Gambit.exe');
  updater.launchInstaller(file, 4321, spawn, exe);
  assert.match(calls[0].exe, /powershell\.exe$/i);
  assert.equal(calls[0].opts.detached, true);
  const script = calls[0].args.at(-1);
  assert.match(script, /Wait-Process -Id 4321 .*Get-Process -Name 'Gambit' .*\$_\.Path -eq \$exe .*Start-Process -FilePath '.*Gambit-Setup-0\.19\.0-x64\.exe'/);
  assert.ok(script.includes("$exe='" + exe + "'"));
  assert.ok(script.includes(path.join(path.dirname(file), 'launch.log')));
  assert.throws(() => updater.launchInstaller(path.join(os.tmpdir(), "it's", 'Gambit-Setup-0.19.0-x64.exe'), 1, spawn, exe), /Invalid update file/);
  assert.throws(() => updater.launchInstaller(path.join(os.tmpdir(), 'other.exe'), 1, spawn, exe), /Invalid update file/);
  assert.throws(() => updater.launchInstaller(file, 1, spawn, path.join(os.tmpdir(), '$x', 'Gambit.exe')), /Invalid update file/);
});

test('the real waiter runs, waits for Gambit and logs each step', { skip: process.platform !== 'win32' }, async t => {
  const dir = temp(t);
  const file = path.join(dir, 'Gambit-Setup-0.19.0-x64.exe');
  fs.writeFileSync(file, 'not a real installer');
  const gone = require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 1500)']);
  const exited = new Promise(r => gone.on('exit', r));
  let waiter;
  updater.launchInstaller(file, gone.pid, (exe, args, opts) => (waiter = require('node:child_process').spawn(exe, args, { ...opts, detached: false })), path.join(dir, 'Gambit.exe'));
  await Promise.all([exited, new Promise(r => waiter.on('exit', r))]);
  const log = fs.readFileSync(path.join(dir, 'launch.log'), 'utf8');
  assert.match(log, new RegExp('waiting for Gambit ' + gone.pid));
  assert.match(log, /Gambit closed/);
  assert.match(log, /Setup (started|did not start)/);
});

test('the host keeps the token out of the view and refuses to download before a check', async t => {
  const dir = temp(t);
  const vault = { isEncryptionAvailable: () => true, encryptString: s => Buffer.from(s).reverse(), decryptString: b => Buffer.from(b).reverse().toString('utf8') };
  const host = new Host({ dir, vault, dialog: {}, readMeters: async () => ({}), push: () => {},
    cli: { discover: async () => ({}), runCli: async () => ({ text: '' }) }, api: { checkApi: async () => ({ models: [] }), runApi: async () => ({ text: '' }) } });
  const view = await host.command('updateSettings', { source: 'github', repo: 'owner/repo', token: TOKEN, auto: false });
  assert.equal(view.token, true);
  assert.equal(host.db.secrets.github, TOKEN);
  assert.ok(!JSON.stringify(host.view()).includes(TOKEN));
  assert.ok(!JSON.stringify(view).includes(TOKEN));
  assert.equal(host.view().prefs.update.repo, 'owner/repo');
  await assert.rejects(host.command('updateDownload'), /Check for updates first/);
  await host.command('updateSettings', { source: 'github', repo: 'owner/repo', removeToken: true });
  assert.equal(host.db.secrets.github, undefined);
});
