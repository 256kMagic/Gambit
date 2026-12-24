'use strict';
// Extra folders (0.85): folders the user adds to a coding chat beside its project,
// such as a second repository or a deployment folder. Each one is picked in a
// Windows folder dialog, so adding it is the user's own decision. The assistant
// may then read (and, with Project edits or Full access, change) files there,
// exactly as in the project: Maxwell's own permission checks treat every folder
// as a root, the CLIs get --add-dir (Codex, Claude Code, Antigravity, Grok Build)
// or ACP additionalDirectories (Antigravity, OpenCode), and the access preamble
// names them. Folders that hold Windows, programs, every app's settings or the
// whole user profile are refused, and a folder must still exist when a reply starts.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const MAX = 8;

function check(ok, message) { if (!ok) throw Error(message); }
const key = dir => path.resolve(dir).replace(/[\\/]+$/, '').toLowerCase();
function under(parent, child) {
  const p = key(parent), c = key(child);
  return c === p || c.startsWith(p + path.sep);
}

// Folders that are never offered, whatever the user picks: whole drives, the
// user profile itself, and system, program and app-settings folders under it.
function protectedFolders(env = process.env, home = os.homedir()) {
  const exact = [home].filter(Boolean);
  const trees = [env.SystemRoot || env.windir || 'C:\\Windows', env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramData,
    home && path.join(home, 'AppData'), env.APPDATA, env.LOCALAPPDATA].filter(Boolean);
  return { exact, trees };
}

// Why a folder cannot be added, or '' when it can.
function refusal(dir, { env, home, exists = d => fs.statSync(d, { throwIfNoEntry: false })?.isDirectory() } = {}) {
  if (typeof dir !== 'string' || !dir || dir.length > 1024 || dir.includes('\0')) return 'Choose a folder on this PC.';
  if (!path.isAbsolute(dir) || /^[\\/]{2}/.test(dir)) return 'Choose a local folder, not a network share.';
  const full = path.resolve(dir);
  if (key(full) === key(path.parse(full).root)) return 'Choose a folder, not a whole drive.';
  const { exact, trees } = protectedFolders(env, home);
  if (exact.some(d => key(d) === key(full))) return 'Choose a folder inside your user folder, not the whole user folder.';
  if (trees.some(d => under(d, full))) return 'Maxwell does not share Windows, program or app-settings folders with assistants.';
  if (!exists(full)) return 'This folder no longer exists.';
  return '';
}

// The usable extra folders for a chat whose project is `project`: valid,
// existing, not inside the project (already covered), no repeats, at most MAX.
function usable(list, project, options) {
  if (!Array.isArray(list) || !project) return [];
  const out = [], seen = new Set([key(project)]);
  for (const dir of list) {
    if (out.length >= MAX || refusal(dir, options)) continue;
    const full = path.resolve(dir);
    if (seen.has(key(full)) || under(project, full)) continue;
    seen.add(key(full));
    out.push(full);
  }
  return out;
}

// Save a chat's folder list, or explain why a folder cannot be added.
function save(chat, list, options) {
  check(Array.isArray(list) && list.length <= MAX, 'Add up to ' + MAX + ' extra folders.');
  if (!list.length) { delete chat.folders; return []; }
  check(chat.folder, 'Choose a project folder for this chat first.');
  const seen = new Set();
  for (const dir of list) {
    const why = refusal(dir, options);
    check(!why, why);
    check(!under(chat.folder, dir), 'This folder is already part of the chat’s project.');
    check(!seen.has(key(dir)), 'This folder is already added.');
    seen.add(key(dir));
  }
  const next = usable(list, chat.folder, options);
  if (next.length) chat.folders = next;
  else delete chat.folders;
  return next;
}

// True when `file` (absolute, or relative to cwd) lies in the project or an extra folder.
function within(cwd, extras, file) {
  const full = path.resolve(cwd, file);
  return [cwd, ...(extras || [])].some(root => under(root, full));
}

// The preamble's description of where local files may be accessed.
function scope(extras) {
  return extras?.length
    ? 'Limit local file access to this project and these extra folders the user added: ' + extras.map(d => JSON.stringify(d)).join(', ') +
      '. Never inspect other parent directories, user profiles or global configuration.'
    : 'Limit local file access to this project. Never inspect parent directories, user profiles or global configuration.';
}

// Command-line flags for the CLIs that take extra folders.
const ADD_DIR = ['codex', 'claude', 'antigravity', 'grok'];
function args(id, extras) {
  return ADD_DIR.includes(id) && extras?.length ? extras.flatMap(d => ['--add-dir', d]) : [];
}

module.exports = { MAX, ADD_DIR, refusal, usable, save, within, scope, args, protectedFolders };
