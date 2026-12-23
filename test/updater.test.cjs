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
    if (url.endsWith('/releases/latest')) return new Response(JSON.stringify({ tag_name: 'v0.19.0', name: 'Maxwell 0.19.0', body, assets: list }), { status });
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
  await assert.rejects(updater.check({ prefs: {}, current: '0.18.0', fetchImpl: github(t, { assets: [] }).fetchImpl }), /no Maxwell Setup file/);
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
    if (url.endsWith('/releases/latest')) return new Response(JSON.stringify({ name: 'Maxwell 0.19.0', assets: [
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

test('a release with both Setup names uses the Maxwell one; the Gambit copy is for older versions', async t => {
  const fresh = 'Nyquest-Maxwell-Setup-0.48.0-x64.exe', old = 'Gambit-Setup-0.48.0-x64.exe';
  const assets = [
    { name: old, size: setup.length, url: 'https://api.github.com/assets/3' },
    { name: old + '.sha256', size: 90, url: 'https://api.github.com/assets/4' },
    { name: fresh, size: setup.length, url: 'https://api.github.com/assets/1' },
    { name: fresh + '.sha256', size: 90, url: 'https://api.github.com/assets/2' }
  ];
  const { fetchImpl } = github(t, { assets, sum: sumFile(setup, fresh) });
  const found = await updater.check({ prefs: {}, current: '0.47.0', fetchImpl });
  assert.equal(found.name, fresh);
  assert.equal(found.version, '0.48.0');
  const ready = await updater.download(found, { fetchImpl, tempDir: temp(t) });
  assert.equal(path.basename(ready.file), fresh);
  // What 0.47.0 sees: only the Gambit name matches its pattern, and the copy is the same file.
  const OLD = /^Gambit-Setup-(\d+)\.(\d+)\.(\d+)-x64\.exe$/;
  assert.deepEqual(assets.filter(a => OLD.test(a.name)).map(a => a.name), [old]);
  assert.equal(updater.versionOf(old), '0.48.0');
  assert.equal(updater.versionOf('Nyquest-Maxwell-Setup-1.2.3-x64.exe'), '1.2.3');
  assert.equal(updater.versionOf('NyquestMaxwell-Setup-1.2.3-x64.exe'), '');
  assert.equal(updater.versionOf('Maxwell-Setup-1.2.3-x64.exe'), '1.2.3');
  // The installer waiter accepts either name.
  const calls = [];
  const fake = (exe, args) => { calls.push(args); const c = new (require('node:events'))(); setImmediate(() => c.emit('exit', 0)); return c; };
  await updater.launchInstaller(path.join(os.tmpdir(), 'x', fresh), 1, fake, path.join(os.tmpdir(), 'Maxwell.exe'));
  assert.equal(calls.length, 1);
});

test('a folder with both names for one version prefers Nyquest-Maxwell-Setup', async t => {
  const dir = temp(t);
  for (const name of ['Gambit-Setup-0.48.0-x64.exe', 'Nyquest-Maxwell-Setup-0.48.0-x64.exe', 'Gambit-Setup-0.47.0-x64.exe']) {
    fs.writeFileSync(path.join(dir, name), setup);
    fs.writeFileSync(path.join(dir, name + '.sha256'), sumFile(setup, name));
  }
  const found = await updater.check({ prefs: { update: { source: 'folder', folder: dir } }, current: '0.47.0' });
  assert.equal(found.name, 'Nyquest-Maxwell-Setup-0.48.0-x64.exe');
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

test('the installer waiter is started through WMI and waits for every Maxwell process', async () => {
  const calls = [];
  const fake = code => (exe, args, opts) => {
    calls.push({ exe, args, opts });
    const child = new (require('node:events'))();
    setImmediate(() => child.emit('exit', code));
    return child;
  };
  const file = path.join(os.tmpdir(), 'gambit-update-x', 'Gambit-Setup-0.19.0-x64.exe');
  const exe = path.join(os.tmpdir(), 'Programs', 'Maxwell', 'app', 'Maxwell.exe');
  await updater.launchInstaller(file, 4321, fake(0), exe);
  assert.match(calls[0].exe, /powershell\.exe$/i);
  assert.ok(!calls[0].opts.detached, 'PowerShell started detached exits without running');
  const starter = calls[0].args.at(-1);
  assert.match(starter, /Invoke-CimMethod -ClassName Win32_Process -MethodName Create/);
  const waiter = Buffer.from(/-EncodedCommand ([A-Za-z0-9+/=]+)/.exec(starter)[1], 'base64').toString('utf16le');
  assert.match(waiter, /Wait-Process -Id 4321 .*Get-Process -Name 'Maxwell' .*\$_\.Path -eq \$exe .*Start-Process -FilePath '.*Gambit-Setup-0\.19\.0-x64\.exe'/);
  assert.ok(waiter.includes("$exe='" + exe + "'"));
  assert.ok(waiter.includes(path.join(path.dirname(file), 'launch.log')));
  assert.doesNotMatch(waiter, /\/UPDATE|--gambit-update/, 'without reopen Setup shows its pages and Maxwell stays closed');
  calls.length = 0;
  await updater.launchInstaller(file, 4321, fake(0), exe, { reopen: true });
  const quick = Buffer.from(/-EncodedCommand ([A-Za-z0-9+/=]+)/.exec(calls[0].args.at(-1))[1], 'base64').toString('utf16le');
  assert.match(quick, /Wait-Process -Id 4321 .*Start-Process -FilePath '.*Gambit-Setup-0\.19\.0-x64\.exe' -ArgumentList '\/UPDATE' -PassThru .*WaitForExit\(\); \$code = \$p\.ExitCode/);
  assert.match(quick, /Start-Process -FilePath \$exe -ArgumentList \('--gambit-update=' \+ \$code\)/);
  assert.ok(quick.indexOf('WaitForExit') < quick.indexOf("Start-Process -FilePath $exe"), 'Maxwell reopens only after Setup ends');
  await assert.rejects(updater.launchInstaller(file, 4321, fake(9), exe), /Setup could not be started \(code 9\)\. Run .*Gambit-Setup-0\.19\.0-x64\.exe/);
  await assert.rejects(updater.launchInstaller(path.join(os.tmpdir(), "it's", 'Gambit-Setup-0.19.0-x64.exe'), 1, fake(0), exe), /Invalid update file/);
  await assert.rejects(updater.launchInstaller(path.join(os.tmpdir(), 'other.exe'), 1, fake(0), exe), /Invalid update file/);
  await assert.rejects(updater.launchInstaller(file, 1, fake(0), path.join(os.tmpdir(), '$x', 'Maxwell.exe')), /Invalid update file/);
});

test('a reopened Maxwell reads the Setup result from its command line', () => {
  assert.deepEqual(updater.updateResult(['Maxwell.exe', '--gambit-update=0']), { code: 0 });
  assert.deepEqual(updater.updateResult(['Maxwell.exe', '--gambit-update=5']), { code: 5 });
  assert.deepEqual(updater.updateResult(['Maxwell.exe', '--gambit-update=-1']), { code: -1 });
  assert.equal(updater.updateResult(['Maxwell.exe']), null);
  assert.equal(updater.updateResult(['Maxwell.exe', '--gambit-update=abc', '--gambit-update=123456']), null);
});

test('the real waiter outlives the process that started it and logs each step', { skip: process.platform !== 'win32' }, async t => {
  const dir = temp(t);
  const file = path.join(dir, 'Gambit-Setup-0.19.0-x64.exe');
  fs.writeFileSync(file, 'not a real installer');
  // A stand-in for Maxwell starts the waiter and exits straight away, as Maxwell does.
  const parent = require('node:child_process').spawn(process.execPath, ['-e',
    'require(process.argv[1]).launchInstaller(process.argv[2], process.pid, undefined, process.argv[3]).then(() => process.exit(0), e => { console.error(e.message); process.exit(1); })',
    require.resolve('../src/updater.cjs'), file, path.join(dir, 'Maxwell.exe')], { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  parent.stderr.on('data', d => { stderr += d; });
  assert.equal(await new Promise(r => parent.on('exit', r)), 0, stderr);
  const log = path.join(dir, 'launch.log');
  for (let i = 0; i < 240 && !/Setup (started|did not start)/.test(fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : ''); i++) await new Promise(r => setTimeout(r, 250));
  const text = fs.readFileSync(log, 'utf8');
  assert.match(text, new RegExp('waiting for Maxwell ' + parent.pid));
  assert.match(text, /Maxwell closed/);
  assert.match(text, /Setup (started|did not start)/);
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

test('from 0.63.0 a release with all three Setup names uses the Maxwell one', async t => {
  const names = ['Gambit', 'Nyquest-Maxwell', 'Maxwell'].map(n => n + '-Setup-0.63.0-x64.exe');
  const assets = names.flatMap((name, i) => [
    { name, size: setup.length, url: 'https://api.github.com/assets/' + (i * 2 + 1) },
    { name: name + '.sha256', size: 90, url: 'https://api.github.com/assets/' + (i * 2 + 2) }]);
  const { fetchImpl } = github(t, { assets, sum: sumFile(setup, names[2]) });
  const found = await updater.check({ prefs: {}, current: '0.62.0', fetchImpl });
  assert.equal(found.name, 'Maxwell-Setup-0.63.0-x64.exe');
  assert.equal(found.version, '0.63.0');
});

test('a saved former repository moves to the current one once, with its unused folder (0.78)', () => {
  const { moveFormerRepo, settings, DEFAULT_REPO } = require('../src/updater.cjs');
  const prefs = { update: { source: 'github', repo: '256kMagic/Gambit', folder: 'C:/x/Gambit/dist/release', auto: true } };
  assert.equal(moveFormerRepo(prefs), true);
  assert.deepEqual(prefs.update, { source: 'github', repo: DEFAULT_REPO, auto: true });
  assert.equal(settings(prefs).repo, 'Nyquest-ai/maxwell');
  assert.equal(moveFormerRepo(prefs), false, 'only once');
  // A folder in use, another repository or no saved setting stay as they are.
  const folder = { update: { source: 'folder', repo: '256kmagic/gambit', folder: 'D:/share' } };
  moveFormerRepo(folder);
  assert.deepEqual(folder.update, { source: 'folder', repo: DEFAULT_REPO, folder: 'D:/share' });
  const fork = { update: { source: 'github', repo: 'someone/maxwell-fork' } };
  assert.equal(moveFormerRepo(fork), false);
  assert.equal(fork.update.repo, 'someone/maxwell-fork');
  assert.equal(moveFormerRepo({}), false);
});

test('the saved Nyquest-ai/nyquest-maxwell repository moves to Nyquest-ai/maxwell once (0.82)', () => {
  const { moveFormerRepo, settings, DEFAULT_REPO } = require('../src/updater.cjs');
  assert.equal(DEFAULT_REPO, 'Nyquest-ai/maxwell');
  const prefs = { update: { source: 'github', repo: 'Nyquest-ai/nyquest-maxwell', auto: false } };
  assert.equal(moveFormerRepo(prefs), true);
  assert.deepEqual(prefs.update, { source: 'github', repo: 'Nyquest-ai/maxwell', auto: false });
  assert.equal(settings(prefs).repo, 'Nyquest-ai/maxwell');
  assert.equal(moveFormerRepo(prefs), false, 'only once');
  assert.equal(settings({}).repo, 'Nyquest-ai/maxwell', 'the default is the new name');
});
