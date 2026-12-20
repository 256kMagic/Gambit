'use strict';

// Storage for Google website jobs and local film mixes. The remote page
// supplies neither a path nor a file name. No API usage is recorded here.
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { current } = require('./core.cjs');
const { detect } = require('./file-detect.cjs');
const projects = require('./projects.cjs');

const kinds = { image: 'Images', video: 'Videos', music: 'Music' };
const maxBytes = 64 * 1024 * 1024;
const issued = new WeakMap();
const hash = data => createHash('sha256').update(data).digest('hex');
const formats = {
  png: ['image/png'],
  jpg: ['image/jpeg', 'image/jpg'],
  jpeg: ['image/jpeg', 'image/jpg'],
  webp: ['image/webp'],
  wav: ['audio/wav', 'audio/x-wav', 'audio/wave', 'audio/vnd.wave'],
  mp3: ['audio/mpeg', 'audio/mp3'],
  ogg: ['audio/ogg'],
  m4a: ['audio/mp4', 'audio/m4a', 'audio/x-m4a'],
  mp4: ['video/mp4'],
  webm: ['video/webm']
};
for (const aliases of Object.values(formats)) Object.freeze(aliases);
Object.freeze(formats);
const changed = 'The original save folder changed or is unavailable.';
const unavailable = 'The media file moved or changed outside Nyquest Maxwell.';
const wrongChat = 'The selected conversation or project changed. Return to the original chat and project.';
function check(value, message) {
  if (!value) throw Error(message);
}

function inspect(bytes, kind, ext, mime) {
  check(Buffer.isBuffer(bytes) && bytes.length && bytes.length <= maxBytes,
    'Choose a nonempty media file up to 64 MiB.');
  const message = 'The downloaded file does not match the requested media type.';
  check(typeof ext === 'string' && Object.hasOwn(formats, ext) &&
    typeof mime === 'string' && formats[ext].includes(mime.toLowerCase().split(';', 1)[0].trim()), message);
  // Inspect the magic bytes independently. Passing the site's extension to
  // the detector could bias the result for ambiguous audio/video containers.
  const detected = detect(bytes);
  check(detected.kind === (kind === 'music' ? 'audio' : kind) && detected.mime === formats[ext][0] &&
    (ext !== 'm4a' || detected.format === 'm4a'), message);
  return detected.mime;
}

function destination(host, projectDir, kind, create, synced) {
  check(typeof projectDir === 'string' && typeof kind === 'string' && Object.hasOwn(kinds, kind), changed);
  if (synced) check(projectDir && kind === 'video', 'Choose a shared project for the synced film.');
  const selected = synced ? projects.location(projectDir, 'Deliverables') :
    projectDir ? path.join(projects.location(projectDir, 'Assets'), kinds[kind]) : host.mediaDir;
  const folder = create ? projects.ensureRoot(selected) : projects.verifySource(selected);
  const info = fs.lstatSync(folder, { bigint: true });
  check(info.isDirectory() && !info.isSymbolicLink(), changed);
  // Persist a JSON-safe identity. A replacement folder at the same path is a
  // different destination even if someone also copied the old files into it.
  return { folder, folderId: hash([folder, info.dev, info.ino, info.birthtimeNs].join('\0')) };
}

const stat = file => fs.lstatSync(file, { bigint: true, throwIfNoEntry: false });
const regular = info => info?.isFile() && !info.isSymbolicLink() && info.nlink === 1n;
const same = (a, b) => regular(a) && regular(b) && a.dev === b.dev && a.ino === b.ino &&
  a.birthtimeNs === b.birthtimeNs;
const unchanged = (a, b) => same(a, b) && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;

// The callback commits the chat entry only after a successful flushed write.
// On failure, remove only our own unchanged file, never a replacement.
function writeExclusive(file, bytes, finish) {
  const fd = fs.openSync(file, 'wx', 0o600);
  let owned, written, keep = false;
  try {
    try {
      owned = fs.fstatSync(fd, { bigint: true });
      check(regular(owned) && path.relative(file, fs.realpathSync.native(file)) === '', changed);
      fs.writeFileSync(fd, bytes);
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    written = stat(file);
    check(same(owned, written) && written.size === BigInt(bytes.length), changed);
    if (finish) {
      const result = finish();
      keep = true;
      return result;
    }
  } finally {
    if (!keep && owned) {
      projects.verifySource(path.dirname(file));
      const info = stat(file);
      if (same(owned, info) && (!written || unchanged(written, info))) fs.unlinkSync(file);
    }
  }
}

// Only the local mixer can request Deliverables. Neither ordinary request
// properties nor a page-supplied download descriptor can select that folder.
function prepare(host, options = {}) {
  return issue(host, options, false);
}
function prepareFilm(host, { uuid, prompt } = {}) {
  return issue(host, { uuid, prompt, kind: 'video' }, true);
}
function issue(host, { uuid, kind, prompt }, synced) {
  const chat = current(host.db);
  check(typeof uuid === 'string' && uuid === chat.uuid, wrongChat);
  check(typeof kind === 'string' && Object.hasOwn(kinds, kind), 'Choose image, video or music.');
  check(typeof prompt === 'string' && prompt.isWellFormed() && prompt.length <= 8000 &&
    prompt.trim() && !prompt.includes('\0'), 'Describe what to generate in up to 8,000 characters.');
  const projectDir = chat.projectDir ?? '';
  const target = destination(host, projectDir, kind, true, synced);
  try {
    writeExclusive(path.join(target.folder, '.gambit-check-' + randomUUID() + '.tmp'), Buffer.from([0]));
  } catch {
    throw Error('Nyquest Maxwell cannot write to the selected media folder. Check folder permissions and free space.');
  }
  const ticket = Object.freeze({ uuid, kind, prompt: prompt.trim(), projectDir, request: randomUUID(), ...target,
    ...(synced && { synced: true }) });
  issued.set(ticket, host);
  return ticket;
}

function commit(host, ticket, result = {}) {
  return store(host, ticket, result, null);
}
function commitFilm(host, ticket, { bytes, duration, hits, offset, rate, matched } = {}) {
  const seconds = n => Number(n.toFixed(3));
  const sync = {};
  if (Number.isFinite(duration) && duration > 0) sync.duration = seconds(duration);
  if (Number.isFinite(offset) && offset >= 0) sync.offset = seconds(offset);
  if (Array.isArray(hits)) sync.hits = hits.slice(0, 32)
    .filter(n => Number.isFinite(n) && n >= 0 && (sync.duration === undefined || n <= duration))
    .map(seconds);
  if (Number.isFinite(rate) && rate > 0) sync.rate = seconds(rate);
  if (Number.isInteger(matched) && matched >= 0 && matched <= sync.hits?.length) sync.matched = matched;
  return store(host, ticket, { bytes, ext: 'mp4', mime: 'video/mp4' }, sync);
}
function store(host, ticket, { bytes, ext, mime, imported=false }, sync) {
  const synced = sync !== null;
  check(issued.has(ticket) && issued.get(ticket) === host && (ticket.synced === true) === synced,
    'This media request is unavailable or already saved.');
  const chat = current(host.db);
  const { uuid, kind, prompt, projectDir, folder, folderId, request } = ticket;
  check(chat.uuid === uuid && (chat.projectDir ?? '') === projectDir, wrongChat);
  inspect(bytes, kind, ext, mime);
  check(destination(host, projectDir, kind, false, synced).folderId === folderId, changed);
  const name = 'Gambit-' + (synced ? 'film' : kind) + '-' + request + '.' + ext;
  const asset = { web: true, name, kind, hash: hash(bytes), projectDir, folderId,
    ...(synced && { synced: true, sync }) };
  const turn = {
    id: 'google', model: synced ? 'Nyquest Maxwell · Local mix' : imported ? 'Imported result' : 'Gemini web',
    at: Date.now(), question: prompt,
    answer: synced ? 'Nyquest Maxwell synced the music to the video locally. Saved ' + name + ' in Deliverables.' :
      imported ? 'Imported a local '+kind+' result as '+name+'.' :
      'Generated ' + (kind === 'image' ? 'an image' : kind === 'video' ? 'a video' : 'music') +
      ' with Gemini web. Saved locally as ' + name + '.',
    asset
  };
  return writeExclusive(path.join(folder, name), bytes, () => {
    check(destination(host, projectDir, kind, false, synced).folderId === folderId, changed);
    const { title, updated } = chat;
    chat.turns.push(turn);
    if (title === 'New chat') chat.title = prompt.replace(/\s+/g, ' ').slice(0, 65).toWellFormed();
    chat.updated = turn.at;
    try { host.save(); }
    catch (error) {
      chat.turns.pop();
      chat.title = title;
      chat.updated = updated;
      throw error;
    }
    issued.delete(ticket);
    return turn;
  });
}

function localAsset(host, asset) {
  check(asset?.web === true && typeof asset.name === 'string', unavailable);
  const parsed = /^Gambit-(image|video|music|film)-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.([a-z0-9]+)$/.exec(asset.name);
  const synced = asset.synced === true;
  check(parsed && parsed[1] === (synced ? 'film' : asset.kind) && Object.hasOwn(formats, parsed[2]) &&
    (!synced || (asset.kind === 'video' && parsed[2] === 'mp4')) &&
    typeof asset.hash === 'string' && /^[a-f0-9]{64}$/.test(asset.hash), unavailable);
  const { folder, folderId } = destination(host, asset.projectDir, asset.kind, false, synced);
  check(asset.folderId === folderId, changed);
  const file = path.join(folder, asset.name);
  const info = stat(file);
  check(regular(info) && info.size > 0n && info.size <= BigInt(maxBytes) &&
    path.relative(file, fs.realpathSync.native(file)) === '', unavailable);
  // Bound the read to the observed size, even if a writer later grows the file.
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
  let bytes;
  try {
    check(unchanged(info, fs.fstatSync(fd, { bigint: true })), unavailable);
    bytes = Buffer.allocUnsafe(Number(info.size));
    for (let offset = 0; offset < bytes.length;) {
      const n = fs.readSync(fd, bytes, offset, bytes.length - offset);
      check(n > 0, unavailable);
      offset += n;
    }
    check(unchanged(info, fs.fstatSync(fd, { bigint: true })) && unchanged(info, stat(file)), unavailable);
  } finally { fs.closeSync(fd); }
  check(hash(bytes) === asset.hash, unavailable);
  const mime = inspect(bytes, asset.kind, parsed[2], formats[parsed[2]][0]);
  return { file, bytes, mime };
}

module.exports = { prepare, commit, prepareFilm, commitFilm, localAsset, formats, maxBytes };
