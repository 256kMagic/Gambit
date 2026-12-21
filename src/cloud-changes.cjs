'use strict';
// Codex Cloud changes (0.61, platform parity phase 12). A Codex Cloud task's code changes
// stay in the cloud. `codex cloud diff <task>` prints them as a unified diff; Nyquest Maxwell
// checks every path, shows the files, and applies the diff with `git apply` inside a
// checkpoint, so the result has the same review and Undo as a local reply.
// https://learn.chatgpt.com/docs/codex/cloud (codex cloud list | status | diff | apply)
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');

function check(ok, message = 'Invalid request.') { if (!ok) throw Error(message); }

const TASK = /^[A-Za-z0-9][A-Za-z0-9_-]{5,119}$/;
const LINK = /^https:\/\/chatgpt\.com\/codex\/tasks\/([A-Za-z0-9][A-Za-z0-9_-]{5,119})(?:[/?#]\S*)?$/;
const MAX_PATCH = 4 * 1024 * 1024;
const MAX_FILES = 500;

function task(value) {
  check(typeof value === 'string', 'Enter a Codex Cloud task.');
  const v = value.trim();
  const link = LINK.exec(v);
  if (link) return link[1];
  check(TASK.test(v), 'Enter a Codex Cloud task ID or its chatgpt.com/codex/tasks link.');
  return v;
}

// A path in the diff: relative, inside the project, never git's own folder.
function safe(p) {
  return typeof p === 'string' && p.length > 0 && p.length <= 1000 && !p.includes('\0') && !p.includes('\\') &&
    !p.startsWith('/') && !/^[A-Za-z]:/.test(p) && !p.split('/').some(s => s === '..' || s === '' || s.toLowerCase() === '.git');
}
// "a/src/x.js" or a quoted name; returns the path without its a/ or b/ side.
function side(token, prefix) {
  if (token === '/dev/null') return null;
  let t = token;
  if (t.startsWith('"')) { try { t = JSON.parse(t); } catch { return undefined; } }
  return t.startsWith(prefix) ? t.slice(prefix.length) : undefined;
}

// Check the diff and list its files. Refuses symlinks, submodules and unsafe paths.
function parse(text) {
  check(typeof text === 'string', 'Codex Cloud sent no changes.');
  const patch = text.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').replace(/\r\n/g, '\n');
  check(Buffer.byteLength(patch) <= MAX_PATCH, 'The changes are larger than 4 MB. Apply them with codex cloud apply in a terminal.');
  const files = [];
  let file = null;
  const bad = reason => { throw Error('Nyquest Maxwell will not apply these changes: ' + reason + '.'); };
  for (const line of patch.split('\n')) {
    if (line.startsWith('diff --git ')) {
      const m = /^diff --git ("(?:[^"\\]|\\.)*"|\S+) ("(?:[^"\\]|\\.)*"|\S+)$/.exec(line);
      if (!m) bad('a file name could not be read');
      const a = side(m[1], 'a/'), b = side(m[2], 'b/');
      if (!safe(a) || !safe(b)) bad('a file is outside the project or inside .git');
      file = { path: b, added: 0, removed: 0, status: 'modified', binary: false };
      files.push(file);
      if (files.length > MAX_FILES) bad('more than ' + MAX_FILES + ' files change');
      continue;
    }
    if (!file) continue;
    if (/^(?:new file mode|old mode|new mode|deleted file mode) 1[26]0000$/.test(line)) bad('a symbolic link or submodule changes');
    if (line.startsWith('new file mode')) file.status = 'added';
    else if (line.startsWith('deleted file mode')) file.status = 'deleted';
    else if (/^(?:rename|copy) (?:from|to) /.test(line)) {
      const p = line.replace(/^(?:rename|copy) (?:from|to) /, '');
      if (!safe(p.startsWith('"') ? side(p, '') : p)) bad('a file is renamed outside the project');
      if (line.startsWith('rename to ')) file.status = 'renamed';
    } else if (/^(?:---|\+\+\+) /.test(line)) {
      const name = line.slice(4).replace(/\t.*$/, '');
      const p = side(name, line.startsWith('---') ? 'a/' : 'b/');
      if (p !== null && !safe(p)) bad('a file is outside the project or inside .git');
    } else if (line.startsWith('GIT binary patch') || line.startsWith('Binary files ')) file.binary = true;
    else if (line.startsWith('+')) file.added++;
    else if (line.startsWith('-')) file.removed++;
  }
  check(files.length, 'This Codex Cloud task has no code changes.');
  return { patch: patch.endsWith('\n') ? patch : patch + '\n', files,
    added: files.reduce((n, f) => n + f.added, 0), removed: files.reduce((n, f) => n + f.removed, 0),
    digest: createHash('sha256').update(patch).digest('hex') };
}

function clean(text) {
  return String(text || '').replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').replace(/^Error:\s*/i, '').trim().slice(0, 300);
}

// codex cloud diff <task>: the diff on stdout.
async function fetchDiff({ cli, cwd, signal, id }) {
  let out = '';
  const text = await cli.execute({
    id: 'codex', cwd, signal, timeout: 120_000, args: ['cloud', 'diff', id], input: '',
    onChunk: chunk => { out += chunk; if (out.length > MAX_PATCH + 65536) throw Error('The changes are larger than 4 MB. Apply them with codex cloud apply in a terminal.'); return false; },
    finish: (code, stderr) => {
      if (code !== 0) throw Error('Codex Cloud: ' + (clean(stderr) || 'could not get the changes for this task. Check the task ID and your Codex sign-in.'));
      return out;
    }
  });
  return parse(text);
}

// The repository top and the project's place in it. Paths in the diff are relative to the
// repository Codex Cloud worked on, so in a subfolder project every path must start there.
async function place(folder, git) {
  let top = folder;
  try { top = (await git(['rev-parse', '--show-toplevel'], { cwd: folder })).trim() || folder; } catch {}
  const prefix = path.relative(fs.realpathSync(top), fs.realpathSync(folder)).split(path.sep).join('/');
  check(!prefix.startsWith('..'), 'Choose the project folder again.');
  return { top, prefix };
}

// git apply --check first, so a diff that does not fit leaves the folder untouched.
async function apply({ folder, patch, files, git }) {
  const { top, prefix } = await place(folder, git);
  if (prefix) check(files.every(f => f.path.startsWith(prefix + '/')), 'These changes touch files outside this project folder. Open the repository folder as the project.');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gambit-cloud-'));
  const file = path.join(dir, 'changes.patch');
  try {
    fs.writeFileSync(file, patch, { mode: 0o600, flag: 'wx' });
    try { await git(['apply', '--check', '--whitespace=nowarn', file], { cwd: top }); }
    catch { throw Error('These changes do not apply to the files in this project. Pull the latest code, or apply them with codex cloud apply in a terminal.'); }
    await git(['apply', '--whitespace=nowarn', file], { cwd: top });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

module.exports = { task, safe, parse, fetchDiff, place, apply, MAX_PATCH };
