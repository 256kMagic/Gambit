'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { providers } = require('./core.cjs');

const areas = ['Source', 'Docs', 'References', 'Assets', 'Deliverables', 'Swarm'];
const marker = '.gambit-project.json';
const manifest = '.gambit-run.json';
const maxBytes = 128 * 1024 * 1024;
const maxEntries = 1024;
const maxDepth = 16;
const briefLimit = 8000;
const reportLimit = 8 * 1024 * 1024;
const directoryMode = { mode: 0o700 };
const exclusive = { flag: 'wx', mode: 0o600, flush: true };
const changed = 'The project files changed. Review them and try again.';
const windows = process.platform === 'win32';

function check(ok, message) {
  if (!ok) throw Error(message);
}

// Check the original components before normalization can discard "..". Device
// aliases also apply before extensions, including COM¹ and the console devices.
function component(value) {
  check(typeof value === 'string' && value.length > 0 && value.length <= 255 &&
    value.isWellFormed() && !/[<>:"/\\|?*\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(value) &&
    !/[. ]$/.test(value) &&
    !/^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[0-9¹²³])$/i.test(value.split('.')[0].trimEnd()),
  'Choose a valid Windows name without paths, reserved names or trailing spaces.');
  return value;
}

function localPath(value) {
  check(typeof value === 'string' && path.isAbsolute(value) && !/^[\\/]{2}/.test(value) &&
    (!windows || /^[a-z]:[\\/]/i.test(value)), 'Choose an absolute local folder.');
  const root = path.parse(value).root;
  for (const part of value.slice(root.length).split(windows ? /[\\/]/ : '/')) {
    if (part) component(part);
  }
  return path.resolve(value);
}

const stat = name => fs.lstatSync(name, { bigint: true, throwIfNoEntry: false });
function sameFile(a, b) {
  return a && b && a.dev === b.dev && a.ino === b.ino;
}
function unchanged(a, b) {
  return sameFile(a, b) && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;
}
function checked(name, directory) {
  const info = stat(name);
  check(info && !info.isSymbolicLink() && (directory ? info.isDirectory() : info.isFile() && info.nlink === 1n),
    'Choose a regular local ' + (directory ? 'folder' : 'file') + ' without links or junctions.');
  check(path.relative(name, fs.realpathSync.native(name)) === '', 'A project path redirects to another location.');
  return info;
}
function folder(name, create = false) {
  if (create && !stat(name)) fs.mkdirSync(name, directoryMode);
  checked(name, true);
  return name;
}
function localFolder(value, create) {
  const name = localPath(value);
  let cursor = path.parse(name).root;
  if (cursor === name) return folder(name);
  for (const part of name.slice(cursor.length).split(path.sep)) {
    if (part) cursor = folder(path.join(cursor, part), create);
  }
  return cursor;
}
function ensureRoot(root) { return localFolder(root, true); }
function verifySource(dir) { return localFolder(dir, false); }

// Read only regular files, rechecking the opened descriptor before reading any
// bytes. A writer cannot enlarge a file past the size budget during the copy.
function readFile(name, before, consume) {
  const fd = fs.openSync(name, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
  try {
    check(unchanged(before, fs.fstatSync(fd, { bigint: true })), changed);
    const buffer = Buffer.allocUnsafe(Math.min(Number(before.size), 128 * 1024));
    for (let left = Number(before.size); left > 0;) {
      const n = fs.readSync(fd, buffer, 0, Math.min(left, buffer.length));
      check(n > 0, changed);
      consume(buffer.subarray(0, n));
      left -= n;
    }
    check(unchanged(before, fs.fstatSync(fd, { bigint: true })) && unchanged(before, stat(name)), changed);
  } finally { fs.closeSync(fd); }
}
function textFile(name, limit) {
  const info = checked(name, false);
  check(info.size <= BigInt(limit), 'The project file is too large.');
  const parts = [];
  readFile(name, info, bytes => parts.push(Buffer.from(bytes)));
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.concat(parts));
}

function createProject(root, name) {
  component(name);
  check(name === name.trim(), 'Remove spaces around the project name.');
  const dir = path.join(ensureRoot(root), name);
  check(!stat(dir), 'A project or folder with this name already exists.');
  fs.mkdirSync(dir, directoryMode);
  folder(dir);
  for (const area of areas) fs.mkdirSync(path.join(dir, area), directoryMode);
  fs.writeFileSync(path.join(dir, 'Brief.md'), '', exclusive);
  // Create the marker last. Incomplete setup never registers an existing folder.
  fs.writeFileSync(path.join(dir, marker), JSON.stringify({ app: 'Gambit', version: 1 }) + '\n', exclusive);
  return dir;
}
function verifyMarker(dir) {
  const data = JSON.parse(textFile(path.join(dir, marker), 1024));
  check(data?.app === 'Gambit' && data.version === 1, 'This folder is not a Maxwell project.');
  return dir;
}
function verifyProject(dir) {
  return verifyMarker(verifySource(dir));
}
function listProjects(root) {
  const base = verifySource(root);
  const result = [];
  for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    try {
      const dir = path.join(base, component(entry.name));
      if (!stat(path.join(dir, marker))) continue;
      result.push({ name: entry.name, dir: verifyMarker(folder(dir)) });
    } catch { /* Unrelated, unreadable or malformed projects stay out of the list. */ }
  }
  return result.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

// Call only with the native file picker's explicit selections. Keep relative
// labels distinct across directories without putting PC paths in the prompt.
function relativeParts(root, file) {
  const name = path.relative(root, file);
  if (!name || path.isAbsolute(name) || name === '..' || name.startsWith('..' + path.sep)) return [];
  return name.split(path.sep);
}
function selectInputs(projectDir, sourceDir, paths) {
  const limit = 'Attach up to 12 text snapshots totaling 40,000 characters.';
  check(Array.isArray(paths) && paths.length <= 12, limit);
  if (!paths.length) return [];
  const project = verifyProject(projectDir);
  const source = sourceDir ? verifySource(sourceDir) : path.join(project, 'Source');
  const snapshots = [], names = new Set();
  let total = 0;
  for (const selected of paths) {
    const file = localPath(selected);
    let parts = relativeParts(project, file);
    const invalid = 'Choose Brief.md or files in Source, Docs, References, Assets or Deliverables.';
    if (parts.length) {
      // The project boundary always takes precedence, even if the linked
      // source contains this project or points to its Swarm folder.
      const area = parts[0].toLowerCase();
      check(parts.length === 1 ? area === 'brief.md' :
        ['source', 'docs', 'references', 'assets', 'deliverables'].includes(area), invalid);
    } else {
      parts = relativeParts(source, file);
      check(parts.length, invalid);
      parts.unshift('Source');
    }
    for (const part of parts) {
      check(!/^(?:\.env(?:\.|$)|id_(?:rsa|ed25519|ecdsa|dsa)|\.(?:ssh|aws|gnupg|git|netrc|npmrc|pypirc)$)|\.(?:pem|pfx|key|p12|kdbx)$/i.test(part),
        'Private keys, environment files and credential folders cannot be attached.');
    }
    const name = parts.join('/');
    const key = name.toLowerCase();
    check(!names.has(key), 'Choose each project path only once.');
    names.add(key);
    verifySource(path.dirname(file));
    const text = textFile(file, 160000).replace(/^\uFEFF/, '');
    check(!text.includes('\0'), 'Choose a UTF-8 text file.');
    total += text.length;
    check(total <= 40000, limit);
    snapshots.push({ name, text });
  }
  return snapshots;
}

function briefText(text) {
  check(typeof text === 'string' && text.isWellFormed() && !text.includes('\0') && text.length <= briefLimit,
    'Use up to 8,000 characters of UTF-8 text for the brief.');
  return text;
}
function readBrief(dir) {
  return briefText(textFile(path.join(verifyProject(dir), 'Brief.md'), briefLimit * 4));
}
function saveBrief(dir, text, previousText) {
  briefText(text);
  const project = verifyProject(dir);
  const file = path.join(project, 'Brief.md');
  const temp = path.join(project, '.gambit-brief.pending');
  const conflict = 'Brief.md changed outside this edit. Reload the brief before saving.';
  check(readBrief(project) === previousText, conflict);
  // A fixed exclusive pending file serializes Maxwell writers. A pending file
  // left by a crash stays intact so its contents can be recovered.
  check(!stat(temp), 'Another brief save is pending. Check .gambit-brief.pending before retrying.');
  const fd = fs.openSync(temp, 'wx', 0o600);
  const owned = fs.fstatSync(fd, { bigint: true });
  try {
    try {
      fs.writeFileSync(fd, text);
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    check(sameFile(owned, checked(temp, false)) && textFile(temp, briefLimit * 4) === text &&
      readBrief(project) === previousText, conflict);
    fs.renameSync(temp, file);
  } finally {
    if (sameFile(owned, stat(temp))) fs.unlinkSync(temp);
  }
  return text;
}

function runName(id) {
  check(typeof id === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id),
    'Choose a valid Swarm run.');
  return id.toLowerCase();
}
function workerIds(ids) {
  check(Array.isArray(ids) && ids.length > 0 && ids.length <= providers.length &&
    new Set(ids).size === ids.length && [...ids].every(id => providers.includes(id)),
  'Choose distinct, supported workers.');
  return ids;
}
function createRun(dir, runId, ids) {
  const name = runName(runId);
  workerIds(ids);
  const run = path.join(location(dir, 'Swarm'), name);
  check(!stat(run), 'This Swarm run already exists.');
  fs.mkdirSync(run, directoryMode);
  folder(run);
  const workers = {};
  for (const id of ids) {
    const target = path.join(run, id);
    fs.mkdirSync(target, directoryMode);
    workers[id] = folder(target);
  }
  fs.writeFileSync(path.join(run, manifest), JSON.stringify({ runId: name, ids }) + '\n', exclusive);
  return { dir: run, workers };
}
function location(dir, area, runId, id) {
  const project = verifyProject(dir);
  if (area === 'project') return project;
  if (areas.includes(area)) return folder(path.join(project, area));
  check(area === 'run' || area === 'worker', 'Unknown project area.');
  const name = runName(runId);
  const run = folder(path.join(folder(path.join(project, 'Swarm')), name));
  const data = JSON.parse(textFile(path.join(run, manifest), 2048));
  check(data?.runId === name && workerIds(data.ids), 'Invalid Swarm run record.');
  if (area === 'run') return run;
  check(data.ids.includes(id), 'Unknown worker for this Swarm run.');
  return folder(path.join(run, id));
}
function writeReport(dir, runId, id, text) {
  check(typeof text === 'string' && text.isWellFormed() && !text.includes('\0') &&
    Buffer.byteLength(text) <= reportLimit, 'Use a UTF-8 report up to 8 MiB.');
  const run = id === 'gambit' ? location(dir, 'run', runId) : path.dirname(location(dir, 'worker', runId, id));
  // The final synthesis is Maxwell.md (gambit.md before 0.63.0).
  const file = path.join(run, (id === 'gambit' ? 'Maxwell' : id) + '.md');
  check(!stat(file), 'This worker already has a report.');
  fs.writeFileSync(file, text, exclusive);
  return file;
}

// Collect names and metadata first. Never follow links, skip over a conflict
// or publish only a subset of a worker's output.
function snapshot(worker, report) {
  const entries = [];
  let bytes = 0n;
  function visit(source, target, directory, depth) {
    check(!directory || depth <= maxDepth, 'Worker output exceeds 16 folder levels.');
    check(entries.length < maxEntries + 2, 'Worker output exceeds 1,024 files and folders.');
    const info = checked(source, directory);
    entries.push({ source, target, directory, info });
    if (!directory) {
      bytes += info.size;
      check(bytes <= BigInt(maxBytes), 'Worker output exceeds 128 MiB including the report.');
      return;
    }
    const listing = fs.opendirSync(source);
    try {
      let entry;
      while ((entry = listing.readSync())) {
        const name = component(entry.name);
        check(!entry.isSymbolicLink() && (entry.isDirectory() || entry.isFile()),
          'Remove links, junctions and special files before publishing.');
        visit(path.join(source, name), path.join(target, name), entry.isDirectory(), depth + 1);
      }
    } finally { listing.closeSync(); }
  }
  visit(report, 'Report.md', false, 0);
  visit(worker, 'Files', true, 0);
  return entries;
}

function verifyStage(created) {
  const expected = new Set(created.map(entry => entry.name));
  for (const { name, info, directory } of created) {
    const current = checked(name, directory);
    if (!directory) {
      check(unchanged(info, current), changed);
      continue;
    }
    check(sameFile(info, current), changed);
    // An unexpected file placed into staging must never be published or deleted.
    const listing = fs.opendirSync(name);
    try {
      let entry;
      while ((entry = listing.readSync())) check(expected.has(path.join(name, entry.name)), changed);
    } finally { listing.closeSync(); }
  }
}
function publish(dir, runId, id, expectedHash) {
  if (expectedHash !== undefined) {
    check(typeof expectedHash === 'string' && /^[0-9a-f]{64}$/i.test(expectedHash), 'Invalid saved report hash.');
  }
  const worker = location(dir, 'worker', runId, id);
  const report = path.join(path.dirname(worker), id + '.md');
  const base = location(dir, 'Deliverables');
  const targetRoot = path.join(base, runName(runId));
  const target = path.join(targetRoot, id);
  const conflict = 'This worker has already been published. Existing deliverables are unchanged.';
  if (stat(targetRoot)) check(!stat(path.join(folder(targetRoot), id)), conflict);
  const entries = snapshot(worker, report);
  folder(targetRoot, true);
  const stage = fs.mkdtempSync(path.join(targetRoot, '.staging-' + id + '-'));
  const created = [];
  try {
    const stageInfo = checked(stage, true);
    created.push({ name: stage, info: stageInfo, directory: true });
    for (const { source, target: relative, directory, info } of entries) {
      const name = path.join(stage, relative);
      folder(path.dirname(name));
      if (directory) {
        fs.mkdirSync(name, directoryMode);
        created.push({ name, info: checked(name, true), directory: true });
      } else {
        const fd = fs.openSync(name, 'wx', 0o600);
        try {
          created.push({ name, info: fs.fstatSync(fd, { bigint: true }), directory: false });
          readFile(source, info, bytes => fs.writeFileSync(fd, bytes));
        } finally { fs.closeSync(fd); }
        const written = checked(name, false);
        check(sameFile(created.at(-1).info, written) && written.size === info.size, changed);
        created.at(-1).info = written;
        if (source === report && expectedHash !== undefined) {
          // Verify the bytes that would be published, including line endings.
          const hash = createHash('sha256');
          readFile(name, written, bytes => hash.update(bytes));
          check(hash.digest('hex') === expectedHash.toLowerCase(),
            'The saved worker report changed after the run. Publication stopped.');
        }
      }
    }
    verifyStage(created);
    for (const entry of entries) check(unchanged(entry.info, checked(entry.source, entry.directory)), changed);
    check(!stat(target), conflict);
    fs.renameSync(stage, target);
    return target;
  } catch (error) {
    // Never recursively remove a directory whose contents may have changed.
    for (const { name, info, directory } of created.reverse()) {
      try {
        if (sameFile(info, checked(name, directory))) {
          if (directory) fs.rmdirSync(name);
          else fs.unlinkSync(name);
        }
      } catch { /* Leave unfamiliar or locked files in staging. */ }
    }
    throw error;
  }
}

module.exports = {
  ensureRoot, createProject, listProjects, verifyProject, verifySource, selectInputs, readBrief, saveBrief,
  createRun, writeReport, publish, location
};
