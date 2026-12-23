'use strict';
// Updates come from the newest GitHub Release, or from a folder such as a
// network share or OneDrive. Each Setup file needs a matching .sha256 file.
// The download must match it before Maxwell starts the installer, and the
// installer still checks the installed build before changing anything.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const childProcess = require('node:child_process');

// From 0.63.0 Setup is Maxwell-Setup-x.y.z-x64.exe; 0.48.0 to 0.62.0 used
// Nyquest-Maxwell-Setup. Releases also carry copies under the earlier names
// (Gambit-Setup is all that 0.47.0 and earlier look for). Prefer the newest name.
const SETUP = /^(?:Maxwell|Nyquest-Maxwell|Gambit)-Setup-(\d+)\.(\d+)\.(\d+)-x64\.exe$/;
const rank = name => name.startsWith('Maxwell-') ? 2 : name.startsWith('Nyquest-Maxwell-') ? 1 : 0;
const preferNew = (a, b) => rank(b) - rank(a);
const REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;
const TOKEN = /^(?:gh[pousr]_[A-Za-z0-9]{20,255}|github_pat_[A-Za-z0-9_]{20,255})$/;
const MAX_SETUP = 512 * 1024 * 1024;
const DEFAULT_REPO = 'Nyquest-ai/maxwell';
// Where Maxwell's releases lived before: 256kMagic/Gambit (moved in 0.78) and
// Nyquest-ai/nyquest-maxwell (renamed in 0.82). GitHub redirects these today, but
// a redirect stops if someone creates a repository with the old name, so a saved
// old name moves to the current repository once, with the unused folder it kept.
const FORMER_REPOS = ['256kmagic/gambit', 'nyquest-ai/nyquest-maxwell'];
function moveFormerRepo(prefs) {
  const u = prefs?.update;
  if (!u || typeof u.repo !== 'string' || !FORMER_REPOS.includes(u.repo.toLowerCase())) return false;
  u.repo = DEFAULT_REPO;
  if (u.source !== 'folder') delete u.folder;
  return true;
}

function parse(version) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(version));
  return m ? m.slice(1).map(Number) : null;
}
function compare(a, b) {
  const x = parse(a), y = parse(b);
  if (!x || !y) throw Error('Invalid version.');
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}
const versionOf = name => { const m = SETUP.exec(name); return m ? m.slice(1).join('.') : ''; };

// The .sha256 file holds "<64 hex>  <file name>", as written for each release.
function checksum(text, name) {
  const m = /^([0-9a-f]{64})\s+\*?(\S+)\s*$/im.exec(String(text).trim());
  if (!m || m[2] !== name) throw Error('The update checksum file is invalid.');
  return m[1].toLowerCase();
}

function settings(prefs = {}) {
  const u = prefs.update || {};
  return { source: u.source === 'folder' ? 'folder' : 'github', repo: REPO.test(u.repo || '') ? u.repo : DEFAULT_REPO,
    folder: typeof u.folder === 'string' ? u.folder : '', auto: u.auto !== false };
}

function checkSettings(data) {
  if (!['github', 'folder'].includes(data.source)) throw Error('Choose GitHub or a folder.');
  if (data.source === 'github' && !REPO.test(data.repo || '')) throw Error('Enter the repository as owner/name.');
  if (data.source === 'folder' && (typeof data.folder !== 'string' || !path.isAbsolute(data.folder))) throw Error('Choose the folder that holds Maxwell Setup files.');
  if (data.token !== undefined && data.token !== '' && !TOKEN.test(data.token)) throw Error('Enter a GitHub token that starts with github_pat_ or ghp_.');
  return { source: data.source, repo: data.repo || DEFAULT_REPO, folder: data.folder || '', auto: data.auto !== false };
}

function api(repo, token, accept = 'application/vnd.github+json') {
  return { 'User-Agent': 'Gambit-Updater', Accept: accept, 'X-GitHub-Api-Version': '2022-11-28', ...(token && { Authorization: 'Bearer ' + token }) };
}

// The github.com sign-in git already uses on this PC. Never shows a prompt:
// without a stored credential the check simply has no token.
// Git for Windows may be missing from PATH when Maxwell starts from the Start
// menu or an installer. Try PATH first, then the standard install locations.
function gitPrograms() {
  const roots = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs')];
  return ['git', ...roots.filter(Boolean).map(root => path.join(root, 'Git', 'cmd', 'git.exe')).filter(file => fs.existsSync(file))];
}
// Why the last lookup found nothing. Never includes credential output.
let credentialProblem = '';
function lookup(program) {
  return new Promise(resolve => {
    // Git Credential Manager can take several seconds to start the first time.
    const child = childProcess.execFile(program, ['-c', 'credential.interactive=never', 'credential', 'fill'], {
      windowsHide: true, timeout: 30_000, encoding: 'utf8',
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_ASKPASS: '', SSH_ASKPASS: '' }
    }, (error, stdout, stderr) => {
      const token = error ? '' : (/^password=(.+)$/m.exec(stdout)?.[1] || '').trim();
      if (token) return resolve(token);
      const first = String(stderr || '').split(/\r?\n/).find(line => line.trim() && !/password|token/i.test(line)) || '';
      resolve({ problem: error?.code === 'ENOENT' ? 'git was not found' : error?.killed ? 'git did not answer within 30 seconds'
        : error ? 'git exited with ' + (error.code ?? error.signal) + (first ? ': ' + first.trim().slice(0, 160) : '')
        : 'git has no stored GitHub credential' });
    });
    child.stdin.on('error', () => {});
    child.stdin.end('protocol=https\nhost=github.com\n\n');
  });
}
async function gitCredential() {
  const problems = [];
  for (const program of gitPrograms()) {
    const result = await lookup(program);
    if (typeof result === 'string') { credentialProblem = ''; return result; }
    problems.push(result.problem);
    if (result.problem !== 'git was not found') break;
  }
  credentialProblem = [...new Set(problems)].join('; ');
  return '';
}

// A saved token first. Otherwise try without one, which works once the
// repository is public, then with this PC's git sign-in for a private one.
async function fromGithub({ repo, token, fetchImpl, credential }) {
  const url = 'https://api.github.com/repos/' + repo + '/releases/latest';
  const ask = value => fetchImpl(url, { headers: api(repo, value), signal: AbortSignal.timeout(20_000) });
  let auth = token ? 'saved' : 'none';
  let res = await ask(token);
  if (res.status === 404 && !token) {
    const signed = await credential();
    if (signed) { auth = 'git'; res = await ask(signed); }
  }
  if (res.status === 404) throw Error(auth === 'none' ? 'No release found. Maxwell could not use the GitHub sign-in on this PC to read ' + repo +
    (credential === gitCredential && credentialProblem ? ' (' + credentialProblem + ')' : '') + '. Sign in with git, or save a token in Settings → Updates.'
    : 'No release found. Check the repository name and that the ' + (auth === 'git' ? 'git sign-in' : 'token') + ' can read it.');
  if (res.status === 401 || res.status === 403) throw Error('GitHub refused the ' + (auth === 'git' ? 'git sign-in' : 'token') + '. Check that it can read ' + repo + '.');
  if (!res.ok) throw Error('GitHub did not answer the update check (' + res.status + ').');
  const release = await res.json();
  const setup = (release.assets || []).filter(a => SETUP.test(a.name)).sort((a, b) => preferNew(a.name, b.name))[0];
  if (!setup) throw Error('The latest release has no Maxwell Setup file.');
  const sum = release.assets.find(a => a.name === setup.name + '.sha256');
  if (!sum) throw Error('The latest release has no checksum file for ' + setup.name + '.');
  return { version: versionOf(setup.name), name: setup.name, size: setup.size, notes: String(release.body || '').slice(0, 4000),
    title: String(release.name || release.tag_name || '').slice(0, 200), github: { repo, setup: setup.url, sum: sum.url, auth } };
}

function fromFolder(folder) {
  if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) throw Error('The update folder is not available.');
  const names = fs.readdirSync(folder).filter(name => SETUP.test(name) && fs.existsSync(path.join(folder, name + '.sha256')));
  if (!names.length) throw Error('The update folder has no Maxwell Setup file with a .sha256 file.');
  const name = names.sort((a, b) => compare(versionOf(b), versionOf(a)) || preferNew(a, b))[0];
  return { version: versionOf(name), name, size: fs.statSync(path.join(folder, name)).size, notes: '', title: 'Maxwell ' + versionOf(name),
    folder: { setup: path.join(folder, name), sum: path.join(folder, name + '.sha256') } };
}

// What is available, compared with this build.
async function check({ prefs, token, current, fetchImpl = fetch, credential = gitCredential }) {
  const s = settings(prefs);
  const found = s.source === 'folder' ? fromFolder(s.folder) : await fromGithub({ repo: s.repo, token, fetchImpl, credential });
  return { ...found, current, newer: compare(found.version, current) > 0, source: s.source };
}

async function readAsset(url, token, fetchImpl, limit, onProgress) {
  // GitHub redirects asset downloads to storage. fetch drops the token on that cross-site redirect.
  const res = await fetchImpl(url, { headers: api('', token, 'application/octet-stream'), redirect: 'follow', signal: AbortSignal.timeout(15 * 60_000) });
  if (!res.ok) throw Error('The update download failed (' + res.status + ').');
  const size = Number(res.headers.get('content-length') || 0);
  if (size > limit) throw Error('The update file is too large.');
  if (!res.body) return Buffer.from(await res.arrayBuffer());
  const parts = [];
  let received = 0;
  for await (const chunk of res.body) {
    received += chunk.length;
    if (received > limit) throw Error('The update file is too large.');
    parts.push(chunk);
    onProgress?.(received, size);
  }
  return Buffer.concat(parts);
}

// Download or copy the Setup file into a fresh temporary folder and check it.
async function download(found, { token, fetchImpl = fetch, tempDir = os.tmpdir(), credential = gitCredential, onProgress } = {}) {
  if (!SETUP.test(found?.name || '')) throw Error('Check for updates again.');
  let setup, sumText;
  if (found.github) {
    // Download the way the check succeeded. The token itself is never kept.
    if (found.github.auth === 'git') token = await credential();
    else if (found.github.auth === 'none') token = '';
    sumText = (await readAsset(found.github.sum, token, fetchImpl, 4096)).toString('utf8');
    setup = await readAsset(found.github.setup, token, fetchImpl, MAX_SETUP, (done, total) => onProgress?.(done, total || found.size || 0));
  } else if (found.folder) {
    if (fs.statSync(found.folder.setup).size > MAX_SETUP) throw Error('The update file is too large.');
    sumText = fs.readFileSync(found.folder.sum, 'utf8');
    setup = fs.readFileSync(found.folder.setup);
  } else throw Error('Check for updates again.');
  const expected = checksum(sumText, found.name);
  const actual = crypto.createHash('sha256').update(setup).digest('hex');
  if (actual !== expected) throw Error('The downloaded update does not match its checksum. Nothing was installed.');
  const dir = fs.mkdtempSync(path.join(tempDir, 'gambit-update-'));
  const file = path.join(dir, found.name);
  fs.writeFileSync(file, setup, { flag: 'wx' });
  return { file, version: found.version, sha256: actual };
}

// The installer refuses to run while any Maxwell.exe (or older Gambit.exe) is open, and Electron's
// helper processes can outlive the main one. A hidden PowerShell waiter waits
// for all of them, then starts Setup, noting each step in launch.log next to
// the download. Windows ends a plain child when Maxwell quits, and PowerShell
// started detached exits without running, so WMI starts the waiter outside
// Maxwell's process tree. Resolves once the waiter is running.
// With reopen (the installed copy's "Update now"), Setup runs with /UPDATE,
// which shows only its progress page, and the waiter opens Maxwell again when
// Setup ends. A failed Setup restores the previous version, so Maxwell opens
// either way, with --gambit-update=<exit code> so it can say what happened.
function launchInstaller(file, pid = process.pid, spawn = childProcess.spawn, exe = process.execPath, { reopen = false } = {}) {
  const unsafe = p => !path.isAbsolute(p) || /['"`$]/.test(p);
  if (!SETUP.test(path.basename(file)) || unsafe(file) || unsafe(exe)) return Promise.reject(Error('Invalid update file.'));
  const shell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const log = path.join(path.dirname(file), 'launch.log');
  const name = path.basename(exe, '.exe');
  const open = "(Get-Process -Name '" + name + "' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe })";
  const waiter = [
    "$log='" + log + "'; $exe='" + exe + "'",
    "function Note($m) { Add-Content -LiteralPath $log -Value ((Get-Date).ToString('s') + ' ' + $m) -ErrorAction SilentlyContinue }",
    "Note 'waiting for Maxwell " + Number(pid) + "'",
    "Wait-Process -Id " + Number(pid) + " -Timeout 120 -ErrorAction SilentlyContinue",
    "$end = (Get-Date).AddSeconds(60)",
    "while (" + open + " -and (Get-Date) -lt $end) { Start-Sleep -Milliseconds 250 }",
    "if (" + open + ") { Note 'Maxwell still open after 60 seconds' } else { Note 'Maxwell closed' }",
    reopen ? [
      "$code = -1",
      "try { $p = Start-Process -FilePath '" + file + "' -ArgumentList '/UPDATE' -PassThru -ErrorAction Stop; $null = $p.Handle; Note 'Setup started'; $p.WaitForExit(); $code = $p.ExitCode; Note ('Setup finished with code ' + $code) } catch { Note ('Setup did not start: ' + $_.Exception.Message) }",
      "try { Start-Process -FilePath $exe -ArgumentList ('--gambit-update=' + $code) -WorkingDirectory (Split-Path -Parent $exe) -ErrorAction Stop; Note 'Maxwell reopened' } catch { Note ('Maxwell did not reopen: ' + $_.Exception.Message) }"
    ].join('; ') :
    "try { Start-Process -FilePath '" + file + "' -ErrorAction Stop; Note 'Setup started' } catch { Note ('Setup did not start: ' + $_.Exception.Message) }"
  ].join('; ');
  const encoded = Buffer.from(waiter, 'utf16le').toString('base64');
  const command = '"' + shell + '" -NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand ' + encoded;
  const starter = "$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = '" + command + "' }; exit [int]$r.ReturnValue";
  return new Promise((resolve, reject) => {
    const child = spawn(shell, ['-NoProfile', '-NonInteractive', '-Command', starter], { stdio: 'ignore', windowsHide: true });
    const timer = setTimeout(() => { child.kill?.(); reject(Error('Setup could not be started. Run ' + file + ' after closing Maxwell.')); }, 30000);
    child.on('error', e => { clearTimeout(timer); reject(Error('Setup could not be started (' + e.message + '). Run ' + file + ' after closing Maxwell.')); });
    child.on('exit', code => { clearTimeout(timer); code === 0 ? resolve() : reject(Error('Setup could not be started (code ' + code + '). Run ' + file + ' after closing Maxwell.')); });
  });
}

// Maxwell reopened by the waiter gets --gambit-update=<Setup exit code>.
// 0 means installed; anything else means the previous version is still in place.
function updateResult(argv = process.argv) {
  for (const arg of argv) {
    const m = /^--gambit-update=(-?\d{1,4})$/.exec(String(arg));
    if (m) return { code: Number(m[1]) };
  }
  return null;
}

// Setup installs Maxwell in %LOCALAPPDATA%\Programs\Maxwell (before 0.63.0,
// Programs\Gambit with Gambit.exe, which Setup moves) and updates only that
// copy. A portable folder or a source checkout can still download Setup, but
// Setup installs a separate copy, so say so before it runs.
function copyKind(exe = process.execPath, env = process.env) {
  if (/^electron(\.exe)?$/i.test(path.basename(exe))) return 'source';
  if (!env.LOCALAPPDATA) return 'portable';
  const installed = [['Maxwell', 'Maxwell.exe'], ['Gambit', 'Gambit.exe']]
    .map(([dir, file]) => path.resolve(env.LOCALAPPDATA, 'Programs', dir, 'app', file).toLowerCase());
  return installed.includes(path.resolve(exe).toLowerCase()) ? 'installed' : 'portable';
}

module.exports = { moveFormerRepo, FORMER_REPOS, updateResult, copyKind, compare, checksum, settings, checkSettings, check, download, launchInstaller, versionOf, TOKEN, REPO, DEFAULT_REPO };
