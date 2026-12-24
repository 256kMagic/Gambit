'use strict';
// Undo snapshots for agent replies that can edit a project.
//
// Git projects: snapshots are commits under refs/gambit/ in the project's own
// repository, built from a temporary index. Branches, the real index, HEAD and
// working files are never changed. Other folders: the same commits go to a
// separate repository in Maxwell's profile that uses the folder as its work tree.
// Untracked files over 20 MB are skipped. Snapshots expire after 30 days.
const childProcess = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const BIG_FILE = 20 * 1024 * 1024;
const MAX_UNTRACKED = 50000;
const KEEP_DAYS = 30;
const MAX_FILES = 500;
const MAX_PATCH = 400 * 1024;
const SHADOW_EXCLUDE = ['node_modules/', '.venv/', 'venv/', '__pycache__/', '.next/', '.cache/', '*.log', 'Thumbs.db', 'desktop.ini'];
const IDENTITY = { GIT_AUTHOR_NAME: 'Maxwell', GIT_AUTHOR_EMAIL: 'maxwell@localhost', GIT_COMMITTER_NAME: 'Maxwell', GIT_COMMITTER_EMAIL: 'maxwell@localhost' };
const HASH = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;

function git(args, { cwd, gitDir, workTree, env = {}, input, encoding = 'utf8', maxBuffer = 64 * 1024 * 1024, hooks = false } = {}) {
  // Snapshots never run hooks. A commit the user asks for runs the project's hooks as usual.
  const pre = [...(gitDir ? ['--git-dir=' + gitDir] : []), ...(workTree ? ['--work-tree=' + workTree] : []),
    '-c', 'core.quotepath=false', ...(hooks ? [] : ['-c', 'core.hooksPath=' + os.devNull])];
  return new Promise((resolve, reject) => {
    const child = childProcess.execFile('git', [...pre, ...args], {
      cwd, encoding, maxBuffer, windowsHide: true, timeout: 120_000,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C', ...env }
    }, (error, stdout, stderr) => {
      if (error) reject(Object.assign(new Error(String(stderr || error.message).trim().split('\n')[0] || 'git failed'), { gitCode: error.code, stdout }));
      else resolve(stdout);
    });
    if (input !== undefined) child.stdin.end(input);
  });
}

// Commits use the user's git identity. Without one, git's own message names no fix (0.82.3).
function gitFailure(what, error) {
  const text = String(error?.message || error);
  if (/Author identity unknown|Committer identity unknown|unable to auto-detect email|empty ident name|no email was given/i.test(text)) {
    return Object.assign(Error('Git does not know your name and email yet, so it cannot make the ' + what + '. In a terminal, run git config --global user.name "Your Name" and git config --global user.email "you@example.com", then try again.'), { code: 'GIT_IDENTITY' });
  }
  return Error('git ' + what + ' failed: ' + text);
}

const sha = value => { const v = String(value).trim(); if (!HASH.test(v)) throw Error('Unexpected git output.'); return v; };
const toPosix = p => p.split(path.sep).join('/');

// Where snapshots for this folder live. Folders inside a git work tree use that
// repository. Bare or unreadable repositories fall back to a shadow repository.
async function locate(folder, profileDir) {
  folder = fs.realpathSync(folder);
  try {
    const out = await git(['rev-parse', '--is-inside-work-tree', '--show-toplevel', '--absolute-git-dir'], { cwd: folder });
    const [inside, top, dir] = out.trim().split('\n');
    if (inside === 'true' && top && dir) {
      const root = fs.realpathSync(top);
      const prefix = toPosix(path.relative(root, folder));
      if (!prefix.startsWith('..')) return { kind: 'git', gitDir: path.resolve(dir), root, prefix };
    }
  } catch {}
  const id = crypto.createHash('sha256').update(folder.toLowerCase()).digest('hex').slice(0, 24);
  const gitDir = path.join(profileDir, 'checkpoints', id + '.git');
  if (!fs.existsSync(path.join(gitDir, 'HEAD'))) {
    fs.mkdirSync(gitDir, { recursive: true });
    await git(['init', '--bare', '--quiet', gitDir]);
    // Keep exact bytes. Undo must not change line endings in a plain folder.
    for (const [key, value] of [['core.autocrlf', 'false'], ['core.safecrlf', 'false']])
      await git(['config', key, value], { gitDir });
    fs.writeFileSync(path.join(gitDir, 'info', 'exclude'), SHADOW_EXCLUDE.join('\n') + '\n');
  }
  return { kind: 'shadow', gitDir, root: folder, prefix: '' };
}

function scope(repo) { return repo.prefix ? ['--', repo.prefix] : ['--', '.']; }

// Large untracked files are excluded through a per-snapshot exclude file.
async function bigFiles(repo, opts) {
  const out = await git(['ls-files', '-z', '--others', '--exclude-standard', ...scope(repo)], opts);
  const names = out.split('\0').filter(Boolean);
  if (names.length > MAX_UNTRACKED) throw Error('This folder has too many new files for undo snapshots.');
  return names.filter(name => {
    try { return fs.statSync(path.join(repo.root, name)).size > BIG_FILE; } catch { return false; }
  });
}

async function snapshot(repo, parent, message) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gambit-snap-'));
  try {
    const index = path.join(tmp, 'index');
    const env = { GIT_INDEX_FILE: index, ...IDENTITY };
    const opts = { cwd: repo.root, gitDir: repo.gitDir, workTree: repo.root, env };
    // Start from the real index so unchanged files reuse its stat cache.
    let head = '';
    if (repo.kind === 'git') {
      head = (await git(['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], opts).catch(() => '')).trim();
      const real = path.join(repo.gitDir, 'index');
      if (fs.existsSync(real)) fs.copyFileSync(real, index);
      else if (head) await git(['read-tree', head], opts);
    } else {
      const real = path.join(repo.gitDir, 'index');
      if (fs.existsSync(real)) fs.copyFileSync(real, index);
    }
    const big = await bigFiles(repo, opts);
    const exclude = path.join(tmp, 'exclude');
    fs.writeFileSync(exclude, big.map(name => '/' + name.replace(/([*?[\\!#])/g, '\\$1')).join('\n') + '\n');
    await git(['-c', 'core.excludesFile=' + exclude, 'add', '--all', '--ignore-errors', ...scope(repo)], opts)
      .catch(error => { if (!/unable to index|could not open|Permission denied/i.test(error.message)) throw error; });
    const tree = sha(await git(['write-tree'], opts));
    const parents = parent ? ['-p', parent] : head ? ['-p', head] : [];
    const commit = sha(await git(['commit-tree', tree, ...parents, '-m', message], opts));
    // The shadow repository keeps its own index for speed next time.
    if (repo.kind === 'shadow') fs.copyFileSync(index, path.join(repo.gitDir, 'index'));
    return { commit, tree, skipped: big.length };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

const pruned = new Set();
async function prune(repo) {
  if (pruned.has(repo.gitDir)) return;
  pruned.add(repo.gitDir);
  const out = await git(['for-each-ref', '--format=%(refname) %(committerdate:unix)', 'refs/gambit/'], { gitDir: repo.gitDir });
  const cutoff = Date.now() / 1000 - KEEP_DAYS * 86400;
  const old = out.split('\n').map(line => line.split(' ')).filter(([ref, at]) => ref && Number(at) < cutoff).map(([ref]) => ref);
  if (!old.length) return;
  await git(['update-ref', '--stdin'], { gitDir: repo.gitDir, input: old.map(ref => 'delete ' + ref + '\n').join('') });
  // Free space in Maxwell's own repositories. A project's repository keeps its owner's settings.
  if (repo.kind === 'shadow') await git(['gc', '--auto', '--quiet'], { gitDir: repo.gitDir });
}

function refName(chat, request) {
  if (!/^[0-9a-f-]{36}$/i.test(chat) || !/^[0-9a-f-]{36}$/i.test(request)) throw Error('Invalid snapshot name.');
  return 'refs/gambit/' + chat + '/' + request;
}

// Before a reply: record the folder's current state.
async function before(folder, profileDir, chat, request) {
  const repo = await locate(folder, profileDir);
  await prune(repo).catch(() => {});
  const ref = refName(chat, request);
  const snap = await snapshot(repo, '', 'Maxwell snapshot before reply ' + request);
  await git(['update-ref', ref, snap.commit], { gitDir: repo.gitDir });
  return { ...repo, ref, folder: fs.realpathSync(folder), before: snap.commit, beforeTree: snap.tree, skipped: snap.skipped };
}

function parseNumstat(out, prefix) {
  const files = [];
  for (const line of out.split('\n')) {
    const m = /^(-|\d+)\t(-|\d+)\t(.+)$/.exec(line);
    if (!m) continue;
    const full = m[3];
    const rel = prefix ? (full.startsWith(prefix + '/') ? full.slice(prefix.length + 1) : null) : full;
    if (rel === null) continue;
    files.push({ path: rel, added: m[1] === '-' ? 0 : Number(m[1]), removed: m[2] === '-' ? 0 : Number(m[2]), binary: m[1] === '-' });
  }
  return files;
}

// After a reply: record the new state and summarize what changed.
async function after(cp) {
  const snap = await snapshot(cp, cp.before, 'Maxwell snapshot after reply');
  await git(['update-ref', cp.ref, snap.commit], { gitDir: cp.gitDir });
  if (snap.tree === cp.beforeTree) return null;
  const opts = { gitDir: cp.gitDir };
  const [numstat, status] = await Promise.all([
    git(['diff', '--numstat', '--no-renames', cp.before, snap.commit, ...scope(cp)], opts),
    git(['diff', '--name-status', '--no-renames', cp.before, snap.commit, ...scope(cp)], opts)
  ]);
  const kinds = new Map(status.split('\n').map(line => line.split('\t')).filter(p => p.length === 2).map(([k, p]) => [p, k]));
  const files = parseNumstat(numstat, cp.prefix).slice(0, MAX_FILES)
    .map(f => ({ ...f, status: ({ A: 'added', D: 'deleted' })[kinds.get(cp.prefix ? cp.prefix + '/' + f.path : f.path)] || 'modified' }));
  if (!files.length) return null;
  return { kind: cp.kind, gitDir: cp.gitDir, root: cp.root, prefix: cp.prefix, folder: cp.folder, ref: cp.ref,
    before: cp.before, after: snap.commit, files, skipped: cp.skipped + snap.skipped,
    added: files.reduce((n, f) => n + f.added, 0), removed: files.reduce((n, f) => n + f.removed, 0) };
}

// --- Reading and reverting a saved checkpoint ------------------------------

function checkStored(cp) {
  if (!cp || !HASH.test(cp.before) || !HASH.test(cp.after) || !Array.isArray(cp.files) ||
      typeof cp.gitDir !== 'string' || typeof cp.root !== 'string' || typeof cp.folder !== 'string') throw Error('No snapshot for this reply.');
  if (!fs.existsSync(cp.folder)) throw Error('The project folder is no longer available.');
}
const full = (cp, rel) => cp.prefix ? cp.prefix + '/' + rel : rel;

// A path from the saved list only, resolved inside the project with no linked folders on the way.
function target(cp, rel) {
  if (!cp.files.some(f => f.path === rel)) throw Error('This file is not part of the reply.');
  const root = fs.realpathSync(cp.folder);
  const file = path.resolve(root, ...rel.split('/'));
  if (!file.startsWith(root + path.sep)) throw Error('Invalid path.');
  let dir = path.dirname(file);
  while (dir.length > root.length) {
    try { if (fs.lstatSync(dir).isSymbolicLink()) throw Error('Linked folders cannot be reverted.'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    dir = path.dirname(dir);
  }
  try { if (fs.lstatSync(file).isSymbolicLink()) throw Error('Linked files cannot be reverted.'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  return file;
}

async function blobAt(cp, commit, rel) {
  const out = await git(['ls-tree', '-z', commit, '--', full(cp, rel)], { gitDir: cp.gitDir });
  const m = /^\d+ blob ([0-9a-f]+)\t/.exec(out);
  return m ? m[1] : '';
}

async function currentBlob(cp, rel, file) {
  if (!fs.existsSync(file)) return '';
  return sha(await git(['hash-object', '--path=' + full(cp, rel), file], { cwd: cp.root, gitDir: cp.gitDir, workTree: cp.root }));
}

// Compare each file on disk with the reply's before and after states.
async function states(cp) {
  const result = {};
  for (const f of cp.files) {
    try {
      const file = target(cp, f.path);
      const [b, a, now] = await Promise.all([blobAt(cp, cp.before, f.path), blobAt(cp, cp.after, f.path), currentBlob(cp, f.path, file)]);
      result[f.path] = now === a ? 'applied' : now === b ? 'reverted' : 'changed';
    } catch { result[f.path] = 'changed'; }
  }
  return result;
}

function splitHunks(patch) {
  const start = patch.indexOf('\n@@');
  if (start < 0) return { header: patch, hunks: [] };
  const header = patch.slice(0, start + 1);
  const hunks = patch.slice(start + 1).split(/\n(?=@@ )/).map(h => h.endsWith('\n') ? h : h + '\n');
  return { header, hunks };
}

async function filePatch(cp, rel, from, to) {
  return git(['diff', '--no-color', '--no-ext-diff', '--no-renames', '-U3', from, to, '--', full(cp, rel)], { gitDir: cp.gitDir });
}

// The reply's diff for display, with each file's current state.
async function diff(cp) {
  checkStored(cp);
  const now = await states(cp);
  let budget = MAX_PATCH;
  const files = [];
  for (const f of cp.files) {
    let hunks = [];
    if (!f.binary && budget > 0) {
      const patch = await filePatch(cp, f.path, cp.before, cp.after);
      hunks = splitHunks(patch).hunks;
      const size = hunks.reduce((n, h) => n + h.length, 0);
      if (size > budget) hunks = [];
      budget -= size;
    }
    files.push({ ...f, state: now[f.path], hunks, truncated: !f.binary && !hunks.length && (f.added || f.removed) > 0 });
  }
  return { files, added: cp.added, removed: cp.removed, skipped: cp.skipped || 0, git: cp.kind === 'git',
    ...(cp.committed && { committed: cp.committed }) };
}

// Commit the reply's files that are still in place, with the user's own
// identity and hooks. Other staged work stays staged and is not committed.
async function commit(cp, { message, branch } = {}) {
  checkStored(cp);
  if (cp.kind !== 'git') throw Error('This project is not a git repository.');
  const text = typeof message === 'string' ? message.trim() : '';
  if (!text || text.length > 4000 || text.includes('\0')) throw Error('Enter a commit message.');
  const now = await states(cp);
  const paths = cp.files.filter(f => now[f.path] !== 'reverted').map(f => full(cp, f.path));
  if (!paths.length) throw Error('Every change from this reply was reverted. Nothing to commit.');
  const opts = { cwd: cp.root, hooks: true };
  if (branch) {
    if (typeof branch !== 'string' || branch.length > 200 || branch.startsWith('-')) throw Error('Enter a valid branch name.');
    await git(['check-ref-format', '--branch', branch], opts).catch(() => { throw Error('Enter a valid branch name.'); });
    await git(['switch', '--create', branch], opts);
  }
  const list = { ...opts, input: paths.join('\0') + '\0' };
  await git(['add', '--pathspec-from-file=-', '--pathspec-file-nul'], list);
  await git(['commit', '--quiet', '-m', text, '--pathspec-from-file=-', '--pathspec-file-nul'], list)
    .catch(error => { throw gitFailure('commit', error); });
  const [hash, current] = await Promise.all([git(['rev-parse', '--short', 'HEAD'], opts), git(['branch', '--show-current'], opts)]);
  return { hash: hash.trim(), branch: current.trim(), files: paths.length, at: Date.now() };
}

async function restoreFile(cp, rel) {
  const file = target(cp, rel);
  const [b, a, now] = await Promise.all([blobAt(cp, cp.before, rel), blobAt(cp, cp.after, rel), currentBlob(cp, rel, file)]);
  if (now === b) return 'reverted';
  if (now !== a) throw Error(rel + ' changed after this reply. Undo later replies first or revert its parts one at a time.');
  if (!b) { fs.rmSync(file, { force: true }); return 'reverted'; }
  // Apply the repository's line-ending and text filters on the way out.
  const smudged = await git(['cat-file', '--filters', '--path=' + full(cp, rel), b],
    { gitDir: cp.gitDir, workTree: cp.root, cwd: cp.root, encoding: 'buffer' });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.gambit-' + process.pid + '.tmp';
  fs.writeFileSync(tmp, smudged);
  fs.renameSync(tmp, file);
  return 'reverted';
}

async function revertHunk(cp, rel, index) {
  target(cp, rel);
  const { header, hunks } = splitHunks(await filePatch(cp, rel, cp.after, cp.before));
  if (!Number.isInteger(index) || index < 0 || index >= hunks.length) throw Error('This part is no longer available.');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gambit-patch-'));
  try {
    const patch = path.join(tmp, 'part.patch');
    fs.writeFileSync(patch, header + hunks[index]);
    await git(['apply', '--whitespace=nowarn', '--recount', patch], { cwd: cp.root, gitDir: cp.gitDir, workTree: cp.root })
      .catch(() => { throw Error('This part of ' + rel + ' changed after the reply and cannot be reverted automatically.'); });
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

// Revert the whole reply, one file or one part of a file.
async function revert(cp, { file, hunk } = {}) {
  checkStored(cp);
  if (file !== undefined && hunk !== undefined) { await revertHunk(cp, file, hunk); return { reverted: [file], kept: [] }; }
  if (file !== undefined) { await restoreFile(cp, file); return { reverted: [file], kept: [] }; }
  const reverted = [], kept = [];
  for (const f of cp.files) {
    try { await restoreFile(cp, f.path); reverted.push(f.path); } catch { kept.push(f.path); }
  }
  return { reverted, kept };
}

// Only what the transcript needs. The rest stays with the snapshot.
function summary(cp) {
  return cp && { files: cp.files.length, added: cp.added, removed: cp.removed };
}

module.exports = { before, after, diff, revert, commit, summary, locate, git, gitFailure, KEEP_DAYS, BIG_FILE };
