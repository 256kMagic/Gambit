'use strict';
// "Work on a branch": a chat can give its agent a separate git worktree on a
// new branch, so several chats can change one repository at once without
// touching each other's files or yours. The worktree lives in Maxwell's
// profile folder. Merging runs in your own checkout only when it has no
// uncommitted changes to tracked files and git reports no conflicts first.
// Commits made here use your git identity and run your hooks.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { git, gitFailure } = require('./checkpoints.cjs');

const SHA = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
// From 0.63.0 new branches start with maxwell/. Branches made by Gambit and
// Nyquest Maxwell (gambit/) stay valid.
const PREFIX = 'maxwell/';
const OWN = /^(?:maxwell|gambit)\//;

function slug(text) {
  const s = String(text || '').normalize('NFKD').replace(/[^\w\s-]/g, '').trim().toLowerCase()
    .replace(/[\s_]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 40).replace(/-$/, '');
  return s || 'work';
}
const lines = out => String(out).split('\n').map(x => x.trim()).filter(Boolean);
const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

// The repository that contains a chat's folder, or a clear reason it cannot branch.
async function inspect(folder) {
  if (!folder || !path.isAbsolute(folder) || folder.startsWith('\\\\')) throw Error('Choose a local project folder first.');
  if (!fs.statSync(folder, { throwIfNoEntry: false })?.isDirectory()) throw Error('The project folder is unavailable.');
  let out;
  try { out = await git(['rev-parse', '--is-inside-work-tree', '--show-toplevel', '--git-common-dir'], { cwd: folder }); }
  catch { throw Error('This folder is not in a git repository. Branches need git. Initialise one with git init, or keep working in the folder.'); }
  const [inside, top, common] = lines(out);
  if (inside !== 'true' || !top) throw Error('This folder is not inside a git work tree.');
  const root = fs.realpathSync(top);
  const prefix = path.relative(root, fs.realpathSync(folder));
  if (prefix.startsWith('..')) throw Error('The project folder is outside its repository.');
  const head = (await git(['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], { cwd: root }).catch(() => '')).trim();
  if (!SHA.test(head)) throw Error('This repository has no commits yet. Make a first commit, then start a branch.');
  const branch = (await git(['branch', '--show-current'], { cwd: root })).trim();
  const dirty = lines(await git(['status', '--porcelain', '--untracked-files=no'], { cwd: root })).length;
  return { root, prefix, head, branch, dirty, common: path.resolve(root, common || '.git') };
}

async function create({ folder, profileDir, title, uuid }) {
  const repo = await inspect(folder);
  const short = crypto.createHash('sha256').update(String(uuid) + Date.now()).digest('hex').slice(0, 6);
  const branch = PREFIX + slug(title) + '-' + short;
  await git(['check-ref-format', '--branch', branch], { cwd: repo.root }).catch(() => { throw Error('Could not name the branch.'); });
  const base = path.join(profileDir, 'worktrees');
  fs.mkdirSync(base, { recursive: true });
  const dir = path.join(base, slug(path.basename(repo.root)).slice(0, 24) + '-' + short);
  if (fs.existsSync(dir)) throw Error('A branch folder with this name already exists. Try again.');
  await git(['worktree', 'add', '--quiet', '-b', branch, dir, repo.head], { cwd: repo.root });
  const work = repo.prefix ? path.join(dir, repo.prefix) : dir;
  fs.mkdirSync(work, { recursive: true });
  return { root: repo.root, path: dir, folder: work, branch, base: repo.head, baseBranch: repo.branch, at: Date.now(), dirtyAtStart: repo.dirty };
}

function valid(wt) {
  return !!wt && typeof wt === 'object' && ['root', 'path', 'folder', 'branch', 'base'].every(k => typeof wt[k] === 'string' && wt[k]) &&
    SHA.test(wt.base) && OWN.test(wt.branch) && path.isAbsolute(wt.path) && path.isAbsolute(wt.root) &&
    path.isAbsolute(wt.folder) && !path.relative(wt.path, wt.folder).startsWith('..');
}
function check(wt) {
  if (!valid(wt)) throw Error('This chat has no branch.');
  if (!fs.statSync(wt.path, { throwIfNoEntry: false })?.isDirectory()) throw Error('The branch folder is missing. Discard the branch or start a new one.');
}

async function status(wt) {
  check(wt);
  const opts = { cwd: wt.path };
  const [ahead, changed, untracked, rootBranch, rootDirty, head] = await Promise.all([
    git(['rev-list', '--count', wt.base + '..HEAD'], opts),
    git(['diff', '--name-only', wt.base], opts),
    git(['ls-files', '--others', '--exclude-standard'], opts),
    git(['branch', '--show-current'], { cwd: wt.root }),
    git(['status', '--porcelain', '--untracked-files=no'], { cwd: wt.root }),
    git(['rev-parse', 'HEAD'], opts)
  ]);
  const uncommitted = lines(await git(['status', '--porcelain'], opts)).length;
  const files = [...new Set([...lines(changed), ...lines(untracked)])];
  return { branch: wt.branch, baseBranch: wt.baseBranch || '', commits: Number(ahead.trim()) || 0, files: files.slice(0, 200), fileCount: files.length,
    uncommitted, into: rootBranch.trim(), intoDirty: lines(rootDirty).length, head: head.trim().slice(0, 9) };
}

// Commit anything the agent left uncommitted in the branch folder.
async function commitAll(wt, message) {
  const opts = { cwd: wt.path, hooks: true };
  if (!lines(await git(['status', '--porcelain'], opts)).length) return false;
  await git(['add', '--all'], opts);
  await git(['commit', '--quiet', '-m', message], opts).catch(error => { throw gitFailure('commit', error); });
  return true;
}

// Files that would conflict, using git's in-memory merge. Nothing is written
// to either working tree.
async function conflicts(root, branch) {
  try {
    await git(['merge-tree', '--write-tree', '--name-only', '--no-messages', 'HEAD', branch], { cwd: root });
    return [];
  } catch (error) {
    // Exit code 1 means conflicts. The first line is the tree, then one file per line.
    if (error.gitCode !== 1) throw error;
    const names = lines(error.stdout || '').slice(1);
    return names.length ? [...new Set(names)].slice(0, 200) : ['(unknown files)'];
  }
}
// The branch as it would be after committing, as a dangling commit. Uses a
// temporary index, so the branch, its index and its files are unchanged.
async function pending(wt) {
  const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'gambit-wt-'));
  try {
    const env = { GIT_INDEX_FILE: path.join(tmp, 'index'), GIT_AUTHOR_NAME: 'Maxwell', GIT_AUTHOR_EMAIL: 'maxwell@localhost',
      GIT_COMMITTER_NAME: 'Maxwell', GIT_COMMITTER_EMAIL: 'maxwell@localhost' };
    const opts = { cwd: wt.path, env };
    await git(['read-tree', 'HEAD'], opts);
    await git(['add', '--all'], opts);
    const tree = (await git(['write-tree'], opts)).trim();
    return (await git(['commit-tree', tree, '-p', 'HEAD', '-m', 'Maxwell conflict check'], opts)).trim();
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
// Conflicts for a branch including any work its agent has not committed yet.
async function branchConflicts(wt, uncommitted) {
  return conflicts(wt.root, uncommitted ? await pending(wt) : wt.branch);
}

// The branch's changes as text: committed and uncommitted edits against the
// starting commit, plus the names of new untracked files.
async function diffText(wt, limit = 200000) {
  check(wt);
  const opts = { cwd: wt.path };
  const [stat, diff, untracked] = await Promise.all([git(['diff', '--stat', wt.base], opts), git(['diff', wt.base], opts),
    git(['ls-files', '--others', '--exclude-standard'], opts)]);
  const added = lines(untracked).slice(0, 100);
  const text = [stat.trim(), added.length ? 'New files not yet added to git:\n' + added.join('\n') : '', diff.trim()].filter(Boolean).join('\n\n');
  return text.length > limit ? text.slice(0, limit) + '\n… [diff truncated]' : text;
}

async function merge(wt, { message } = {}) {
  check(wt);
  const text = typeof message === 'string' && message.trim() ? message.trim() : 'Maxwell: work on ' + wt.branch;
  if (text.length > 4000 || text.includes('\0')) throw Error('Enter a shorter commit message.');
  const into = (await git(['branch', '--show-current'], { cwd: wt.root })).trim();
  if (!into) throw Error('Your project checkout is not on a branch. Switch to a branch, then merge.');
  if (lines(await git(['status', '--porcelain', '--untracked-files=no'], { cwd: wt.root })).length) {
    throw Error('Your project folder has uncommitted changes. Commit or stash them, then merge.');
  }
  const committed = await commitAll(wt, text);
  const ahead = Number((await git(['rev-list', '--count', 'HEAD..' + wt.branch], { cwd: wt.root })).trim()) || 0;
  if (!ahead) return { merged: false, committed, into, reason: 'Nothing new to merge.' };
  const clash = await conflicts(wt.root, wt.branch);
  if (clash.length) return { merged: false, committed, into, conflicts: clash };
  await git(['merge', '--no-ff', '--no-edit', '-m', 'Merge ' + wt.branch + ' into ' + into, wt.branch], { cwd: wt.root, hooks: true })
    .catch(async error => {
      await git(['merge', '--abort'], { cwd: wt.root }).catch(() => {});
      const failure = gitFailure('merge', error);
      throw failure.code === 'GIT_IDENTITY' ? failure : Error('git merge failed and was undone: ' + error.message);
    });
  const hash = (await git(['rev-parse', '--short', 'HEAD'], { cwd: wt.root })).trim();
  return { merged: true, committed, into, hash, commits: ahead };
}

// Remove the branch folder. Keep the branch unless asked to delete it.
async function remove(wt, { deleteBranch = false, force = false } = {}) {
  if (!valid(wt)) throw Error('This chat has no branch.');
  const present = fs.statSync(wt.path, { throwIfNoEntry: false })?.isDirectory();
  if (present && !force && lines(await git(['status', '--porcelain'], { cwd: wt.path })).length) {
    throw Error('The branch folder has uncommitted changes. Merge or keep them first, or choose Discard.');
  }
  if (present) await git(['worktree', 'remove', ...(force ? ['--force'] : []), wt.path], { cwd: wt.root });
  else await git(['worktree', 'prune'], { cwd: wt.root }).catch(() => {});
  if (deleteBranch) await git(['branch', '-D', wt.branch], { cwd: wt.root }).catch(error => {
    if (!/not found/i.test(error.message)) throw error;
  });
  return { removed: true, branch: wt.branch, deleted: deleteBranch };
}

// A fast yes/no for previews: is this folder in a git repository with a commit?
function hasCommits(folder) {
  try {
    require('node:child_process').execFileSync('git', ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'],
      { cwd: folder, stdio: 'ignore', windowsHide: true, timeout: 15_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' } });
    return true;
  } catch { return false; }
}

// Merge order for several branches of one repository: clean merges first,
// smaller first, and a note where two branches changed the same file.
async function plan(items) {
  const rows = [];
  for (const item of items) {
    try {
      const s = await status(item.wt);
      const clash = s.commits || s.uncommitted ? await branchConflicts(item.wt, s.uncommitted) : [];
      rows.push({ id: item.id, branch: item.wt.branch, files: s.files, fileCount: s.fileCount, commits: s.commits, uncommitted: s.uncommitted,
        conflicts: clash, into: s.into, intoDirty: s.intoDirty });
    } catch (error) { rows.push({ id: item.id, branch: item.wt?.branch || '', error: error.message, files: [], fileCount: 0, conflicts: [] }); }
  }
  for (const row of rows) {
    row.overlaps = rows.filter(o => o !== row && !o.error).map(o => ({ id: o.id, files: row.files.filter(f => o.files.includes(f)) }))
      .filter(o => o.files.length).map(o => ({ id: o.id, files: o.files.slice(0, 20) }));
  }
  const ready = rows.filter(r => !r.error && (r.commits || r.uncommitted));
  ready.sort((a, b) => (a.conflicts.length > 0) - (b.conflicts.length > 0) || a.overlaps.length - b.overlaps.length || a.fileCount - b.fileCount);
  ready.forEach((r, i) => { r.order = i + 1; });
  return rows;
}

module.exports = { hasCommits, plan, branchConflicts, pendingCommit: pending, inspect, create, status, merge, remove, valid, diffText, conflicts, commitAll, slug, same, PREFIX };
