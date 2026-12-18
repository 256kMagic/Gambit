'use strict';
// Compare: send one task to two or three assistants at once. Each gets its
// own chat on its own git branch of the project, so they never touch each
// other's files or yours. The folder's check after edits runs on every
// branch. The user reads the results side by side, merges the one they keep
// and the other branches are deleted.
const { randomUUID } = require('node:crypto');
const { agents, current, labels, providers, thread } = require('./core.cjs');
const worktrees = require('./worktrees.cjs');
const workspace = require('./workspace.cjs');
const { git } = require('./checkpoints.cjs');

const MIN = 2, MAX = 3;
const GROUP = /^[a-f0-9-]{36}$/;
const PATCH_LIMIT = 300_000;

function check(ok, message) { if (!ok) throw Error(message); }

function validMeta(c) {
  return !!c && typeof c === 'object' && GROUP.test(c.group) && typeof c.task === 'string' && typeof c.at === 'number' &&
    (c.from === undefined || typeof c.from === 'string') && (c.kept === undefined || typeof c.kept === 'string');
}
// Drop comparison data a damaged profile cannot use.
function restore(db) {
  for (const t of db.threads) if (t.compare !== undefined && !validMeta(t.compare)) delete t.compare;
}

function members(db, group) {
  return db.threads.filter(t => t.compare?.group === group);
}

// Which assistants can work on a branch of a project folder.
function capable(host, id) {
  return agents.includes(id) || host.db.prefs.apiProjectTools !== false;
}

function title(task, id) {
  const first = task.trim().split('\n')[0].replace(/\s+/g, ' ');
  return ((first.length > 60 ? first.slice(0, 59) + '…' : first) + ' · ' + labels[id]).slice(0, 120);
}

// Create one chat and branch for each assistant, then start every reply.
async function start(host, data) {
  const db = host.db, chat = current(db);
  check(data?.uuid === chat.uuid, 'Chat changed. Open Compare again.');
  check(!host.exclusive && !host.lock, 'Finish the current request first.');
  check(chat.folder, 'Choose a project folder first.');
  const task = typeof data.task === 'string' ? data.task.trim() : '';
  check(task && task.length <= 32000 && task.isWellFormed() && !task.includes('\0'), 'Enter a task of up to 32,000 characters.');
  const ids = data.ids;
  check(Array.isArray(ids) && ids.length >= MIN && ids.length <= MAX, 'Choose two or three assistants to compare.');
  check(new Set(ids).size === ids.length && ids.every(id => providers.includes(id)), 'Choose different assistants.');
  const { connections } = host.view();
  for (const id of ids) {
    check(capable(host, id), labels[id] + ' cannot work on project files. Turn on project tools for API assistants in Settings.');
    check(connections[id]?.available, 'Open Connections to set up ' + labels[id] + '.');
  }
  // Every assistant gets the access this chat has. Compare never raises it.
  const key = workspace.folderKey(chat.folder);
  check(key, 'The project folder is unavailable. Choose it again.');
  const level = chat.accessByFolder?.[key];
  check(level === 'edit' || level === 'full', 'Compare needs Edit or Full access so the assistants can change their branches. Change access for this chat first.');
  const repo = await worktrees.inspect(chat.folder);
  const group = randomUUID(), at = Date.now(), made = [];
  const meta = { group, task: task.slice(0, 32000), from: chat.uuid, at };
  try {
    await host.runForeground(async () => {
      for (const id of ids) {
        const fresh = thread(id);
        Object.assign(fresh, { title: title(task, id), folder: chat.folder, accessByFolder: { [key]: level }, compare: { ...meta } });
        if (chat.projectDir) fresh.projectDir = chat.projectDir;
        fresh.worktree = await worktrees.create({ folder: chat.folder, profileDir: host.dir, title: 'compare ' + labels[id], uuid: fresh.uuid });
        made.push(fresh);
      }
    });
    check(db === host.db && db.threads.some(t => t.uuid === chat.uuid), 'Chat changed. Try again.');
    db.threads.unshift(...made);
    host.save();
  } catch (error) {
    for (const t of made) await worktrees.remove(t.worktree, { deleteBranch: true, force: true }).catch(() => {});
    host.db.threads = host.db.threads.filter(t => !made.includes(t));
    throw error;
  }
  // Start each reply as if its chat were open, then return to this chat.
  const errors = {};
  host.quietStart = true;
  try {
    for (const t of made) {
      host.db.active = t.uuid;
      let job;
      try {
        const p = host.preview(task);
        job = host.run({ text: task, signature: p.signature, uuid: t.uuid });
      } catch (error) { errors[t.uuid] = error.message; continue; }
      if (!host.jobs.has(t.uuid)) await job.catch(error => { errors[t.uuid] = error.message; });
      else job.catch(() => {});
    }
  } finally { host.quietStart = false; host.db.active = chat.uuid; }
  try { host.save(); } catch {}
  return { group, base: repo.branch, errors };
}

// The branch's changes against where it started, including uncommitted work.
async function changes(wt) {
  const s = await worktrees.status(wt);
  const tip = s.uncommitted ? await worktrees.pendingCommit(wt) : wt.branch;
  const numstat = await git(['diff', '--numstat', '--no-renames', wt.base, tip], { cwd: wt.root });
  let added = 0, removed = 0;
  const files = [];
  for (const line of numstat.split('\n').filter(Boolean)) {
    const [a, d, ...name] = line.split('\t');
    const binary = a === '-';
    if (!binary) { added += Number(a) || 0; removed += Number(d) || 0; }
    files.push({ name: name.join('\t'), added: binary ? null : Number(a) || 0, removed: binary ? null : Number(d) || 0 });
  }
  const conflicts = s.commits || s.uncommitted ? await worktrees.conflicts(wt.root, tip).catch(() => []) : [];
  return { ...s, tip, added, removed, changed: files.slice(0, 200), changedCount: files.length, conflicts };
}

function excerpt(text, limit) {
  const t = String(text || '');
  return t.length > limit ? t.slice(0, limit - 1) + '…' : t;
}

async function view(host, data) {
  check(GROUP.test(data?.group || ''), 'Choose a comparison.');
  const list = members(host.db, data.group);
  check(list.length, 'This comparison is no longer available.');
  const meta = list[0].compare;
  const items = [];
  for (const t of list.slice().reverse()) {
    const last = t.turns.at(-1);
    const item = { uuid: t.uuid, id: t.id, label: labels[t.id], title: t.title, running: host.jobs.has(t.uuid) || !!t.pending,
      failure: t.failure || '', answer: excerpt(last?.answer, 2400), turns: t.turns.length, check: last?.check || null,
      branch: t.worktree?.branch || '', kept: meta.kept === t.uuid };
    if (t.worktree && !item.running) {
      try { const c = await changes(t.worktree); Object.assign(item, { files: c.changed, fileCount: c.changedCount, added: c.added, removed: c.removed,
        commits: c.commits, uncommitted: c.uncommitted, conflicts: c.conflicts, into: c.into, intoDirty: c.intoDirty }); }
      catch (error) { item.error = error.message; }
    }
    items.push(item);
  }
  return { group: data.group, task: meta.task, at: meta.at, from: meta.from, done: meta.kept !== undefined, kept: meta.kept || '', items };
}

async function diff(host, data) {
  check(GROUP.test(data?.group || ''), 'Choose a comparison.');
  const t = members(host.db, data.group).find(x => x.uuid === data.uuid);
  check(t?.worktree, 'This branch is no longer available.');
  check(!host.jobs.has(t.uuid), 'Wait for the reply to finish first.');
  const c = await changes(t.worktree);
  const patch = await git(['diff', '--no-color', '--no-ext-diff', '--no-renames', t.worktree.base, c.tip], { cwd: t.worktree.root });
  return { label: labels[t.id], branch: t.worktree.branch, patch: patch.length > PATCH_LIMIT ? patch.slice(0, PATCH_LIMIT) + '\n… [diff shortened]' : patch,
    truncated: patch.length > PATCH_LIMIT };
}

// Merge the chosen branch, then delete every branch in the comparison.
async function keep(host, data) {
  check(GROUP.test(data?.group || ''), 'Choose a comparison.');
  const list = members(host.db, data.group);
  const chosen = list.find(t => t.uuid === data.uuid);
  check(chosen?.worktree, 'Choose a result that still has its branch.');
  check(list.every(t => !host.jobs.has(t.uuid) && !t.pending), 'Wait for every assistant to finish first.');
  check(!host.exclusive && !host.lock, 'Finish the current request first.');
  const busy = [...host.jobs.values()].some(j => j.editing && j.editing.startsWith(chosen.worktree.root.toLowerCase()));
  check(!busy, 'Wait for replies editing this project to finish before merging.');
  return host.runForeground(async () => {
    const result = await worktrees.merge(chosen.worktree, { message: 'Gambit: ' + chosen.compare.task.split('\n')[0].slice(0, 200) + ' (' + labels[chosen.id] + ')' });
    if (!result.merged) return { result, view: host.view() };
    await drop(host, data.group, chosen.uuid);
    return { result, view: host.view() };
  });
}

async function discard(host, data) {
  check(GROUP.test(data?.group || ''), 'Choose a comparison.');
  check(data.confirm === true, 'Confirm that every branch in this comparison should be deleted.');
  const list = members(host.db, data.group);
  check(list.length, 'This comparison is no longer available.');
  check(list.every(t => !host.jobs.has(t.uuid) && !t.pending), 'Stop or wait for every assistant first.');
  return host.runForeground(async () => { await drop(host, data.group, ''); return { view: host.view() }; });
}

// Remove every branch in the comparison. Chats are looked up again after git
// runs, because a failed command elsewhere may have restored the profile.
async function drop(host, group, kept) {
  const failed = [], removed = new Set();
  for (const t of members(host.db, group)) {
    if (!t.worktree) continue;
    try { await worktrees.remove(t.worktree, { deleteBranch: true, force: true }); removed.add(t.worktree.path); }
    catch (error) { failed.push(labels[t.id] + ': ' + error.message); }
  }
  while (host.transaction) await host.transaction.promise;
  for (const t of members(host.db, group)) {
    if (t.worktree && removed.has(t.worktree.path)) { delete t.worktree; delete t.native; }
    t.compare.kept = kept;
  }
  host.save();
  check(!failed.length, 'Some branch folders could not be removed. ' + failed.join(' '));
}

// Open comparisons that involve this chat, for a notice above the composer.
function summary(db, chat) {
  const groups = new Set(db.threads.filter(t => t.compare && t.compare.kept === undefined && (t.compare.from === chat.uuid || t.uuid === chat.uuid)).map(t => t.compare.group));
  if (chat.compare) groups.add(chat.compare.group);
  return [...groups].slice(0, 5).map(group => {
    const list = members(db, group);
    return { group, task: excerpt(list[0]?.compare.task.split('\n')[0], 120), count: list.length, done: list[0]?.compare.kept !== undefined,
      running: list.filter(t => t.pending).length, ids: list.map(t => t.id).reverse() };
  });
}

module.exports = { start, view, diff, keep, discard, summary, restore, capable, title, MIN, MAX };
