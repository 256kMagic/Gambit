'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { initial, current, thread, packet } = require('../src/core.cjs');
const { createProject } = require('../src/projects.cjs');
const { prepare, commit, localAsset, formats, maxBytes } = require('../src/web-assets.cjs');
const studio = require('../src/studio.cjs');

const join = path.join;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const hex = value => Buffer.from(value, 'hex');
const logo = fs.readFileSync(join(__dirname, '..', 'src', 'marks', 'ink.png'));
const png = { bytes: logo, mime: 'image/png', ext: 'png' };

function fixture(t) {
  const temp = fs.mkdtempDisposableSync(join(__dirname, 'web-asset-test-'));
  t.after(() => {
    assert.equal(path.dirname(temp.path), __dirname);
    assert.match(path.basename(temp.path), /^web-asset-test-[a-z0-9]{6}$/i);
    temp.remove();
  });
  const root = join(temp.path, 'Projects');
  const mediaDir = join(temp.path, 'Downloads', 'Nyquest Maxwell');
  const host = { mediaDir, db: initial(), saves: 0, save() { this.saves++; } };
  const chat = current(host.db);
  chat.draft = 'Unrelated draft';
  const options = { uuid: chat.uuid, kind: 'image', prompt: '  Draw the harbor.  ' };
  const start = overrides => prepare(host, { ...options, ...overrides });
  const project = () => (chat.projectDir = createProject(root, 'Harbor'));
  return { host, chat, start, project, mediaDir, root };
}

test('preflight checks the active conversation, media type and prompt before making any folders', t => {
  const { host, chat, start, mediaDir } = fixture(t);
  for (const args of [
    { uuid: 'other' }, { uuid: [chat.uuid] }, { kind: 'audio' }, { kind: '__proto__' },
    { kind: ['image'] }, { prompt: ' \n ' }, { prompt: 'x'.repeat(8001) },
    { prompt: '\ud800' }, { prompt: 'x\0' }, { prompt: null }, { prompt: [] }
  ]) assert.throws(() => start(args));
  assert(!fs.existsSync(mediaDir));
  const ticket = start({ prompt: 'a'.repeat(8000) });
  assert.equal(ticket.folder, mediaDir);
  assert.equal(ticket.projectDir, '');
  assert.equal(ticket.prompt.length, 8000);
  assert.deepEqual(fs.readdirSync(mediaDir), []);
  assert.equal(host.saves, 0);
  assert.deepEqual(host.db.usage, []);
  assert.equal(chat.turns.length, 0);
});

test('preflight performs a real write and refuses missing project assets or a non-writable destination', t => {
  const { project, start, mediaDir } = fixture(t);
  const dir = project();
  const open = fs.openSync;
  let probed = false;
  t.mock.method(fs, 'openSync', (file, flags, mode) => {
    if (flags === 'wx') {
      probed = true;
      assert.equal(path.dirname(file), join(dir, 'Assets', 'Images'));
      throw Error('no permission');
    }
    return open(file, flags, mode);
  });
  assert.throws(() => start(), /cannot write/);
  assert(probed);
  fs.renameSync(join(dir, 'Assets'), join(dir, 'Other'));
  assert.throws(() => start(), /folder/);
  assert(!fs.existsSync(mediaDir));
});

test('a web generation saves one reference and preserves the draft, provider, API usage and private paths', t => {
  const { host, chat, start, mediaDir } = fixture(t);
  host.db.usage.push({ id: 'claude', state: 'ok', at: 42 });
  const before = structuredClone(host.db.usage);
  const ticket = start();
  const turn = commit(host, ticket, png);
  assert.equal(host.saves, 1);
  assert.deepEqual(host.db.usage, before);
  assert.deepEqual(chat.turns, [turn]);
  assert.equal(chat.draft, 'Unrelated draft');
  assert.equal(chat.id, 'codex');
  assert.equal(chat.title, 'Draw the harbor.');
  assert.equal(turn.model, 'Gemini web');
  assert.equal(turn.question, 'Draw the harbor.');
  assert.equal(turn.id, 'google');
  assert.equal(turn.asset.name, 'Gambit-image-' + ticket.request + '.png');
  assert.equal(turn.asset.kind, 'image');
  assert.equal(turn.asset.web, true);
  assert.equal(turn.asset.hash, digest(logo));
  assert(!JSON.stringify(turn).includes('base64'));
  assert.deepEqual(fs.readdirSync(mediaDir), [turn.asset.name]);
  const { file, bytes, mime } = localAsset(host, turn.asset);
  assert.equal(file, join(mediaDir, turn.asset.name));
  assert.deepEqual(bytes, logo);
  assert.equal(mime, 'image/png');
  const prompt = packet(chat, 'Continue').prompt;
  assert(prompt.includes(turn.asset.name));
  assert(!prompt.includes(mediaDir) && !prompt.includes(turn.asset.hash));
  assert.throws(() => commit(host, ticket, png), /already saved/);
  assert.equal(chat.turns.length, 1);
});

test('project type folders accept only corresponding detected signatures, including audio and video variants', t => {
  const { host, chat, project, start, mediaDir } = fixture(t);
  const dir = project();
  chat.title = 'A custom title';
  const samples = [
    ['image', 'Images', 'png', 'image/png', logo],
    ['image', 'Images', 'jpeg', 'image/jpeg', hex('ffd8ffe000104a464946')],
    ['image', 'Images', 'jpg', 'image/jpg', hex('ffd8ffdb0004')],
    ['image', 'Images', 'webp', 'image/webp', Buffer.from('RIFF1234WEBPVP8 ')],
    ['music', 'Music', 'mp3', 'audio/mpeg', hex('49443304000000000000')],
    ['music', 'Music', 'mp3', 'audio/mp3', hex('fffb9064')],
    ['music', 'Music', 'wav', 'audio/x-wav', Buffer.from('RIFF1234WAVEfmt ')],
    ['music', 'Music', 'ogg', 'audio/ogg; codecs=opus', Buffer.from('OggS\0\0OpusHead')],
    ['music', 'Music', 'm4a', 'audio/mp4', hex('00000010667479704d34412000000000')],
    ['video', 'Videos', 'mp4', 'video/mp4', hex('000000186674797069736f6d0000020069736f6d6d703432')],
    ['video', 'Videos', 'webm', 'video/webm', Buffer.concat([hex('1a45dfa3'), Buffer.from('webm V_VP9')])]
  ];
  for (const [kind, area, ext, mime, bytes] of samples) {
    const ticket = start({ kind });
    assert.equal(ticket.folder, join(dir, 'Assets', area));
    const { asset } = commit(host, ticket, { bytes, ext, mime });
    const result = localAsset(host, asset);
    assert.equal(path.dirname(result.file), ticket.folder);
    assert.equal(result.mime, formats[ext][0]);
    assert.deepEqual(result.bytes, bytes);
    assert.equal(asset.hash, digest(bytes));
  }
  assert.equal(chat.title, 'A custom title');
  assert.equal(chat.turns.length, samples.length);
  assert(!fs.existsSync(mediaDir));
  assert(!packet(chat, 'Continue').prompt.includes(dir));
});

test('original project and identity survive restart and project switches, including a duplicate file in the new project', t => {
  const { host, chat, project, start, root } = fixture(t);
  const dir = project();
  const { asset } = commit(host, start(), png);
  const source = join(dir, 'Assets', 'Images', asset.name);
  chat.projectDir = createProject(root, 'New project');
  const other = start();
  fs.copyFileSync(source, join(other.folder, asset.name));
  const reopened = JSON.parse(JSON.stringify(host.db));
  const reference = current(reopened).turns[0].asset;
  assert.equal(localAsset({ ...host, db: reopened }, reference).file, source);
  assert.equal(studio.localAsset({ ...host, db: reopened }, 0).file, source);
  assert.throws(() => localAsset(host, { ...asset, projectDir: chat.projectDir }), /folder/);
  fs.renameSync(path.dirname(source), join(dir, 'Assets', 'previous'));
  fs.mkdirSync(path.dirname(source));
  fs.writeFileSync(source, logo);
  assert.throws(() => localAsset(host, reference), /folder/);
});

test('tickets cannot be copied, used with another host, or redirected after a chat or project switch', t => {
  const { host, chat, start, project, mediaDir } = fixture(t);
  const ticket = start();
  const next = thread('claude');
  host.db.threads.push(next);
  host.db.active = next.uuid;
  assert.throws(() => commit(host, ticket, png), /conversation/);
  assert.equal(host.db.active, next.uuid);
  assert.equal(next.turns.length, 0);
  host.db.active = chat.uuid;
  assert.throws(() => commit(host, { ...ticket, folder: 'other' }, png), /request/);
  assert.throws(() => commit({ ...host }, ticket, png), /request/);
  const dir = project();
  assert.throws(() => commit(host, ticket, png), /project/);
  assert.equal(chat.projectDir, dir);
  const inProject = start();
  fs.renameSync(inProject.folder, inProject.folder + '-old');
  fs.mkdirSync(inProject.folder);
  assert.throws(() => commit(host, inProject, png), /folder/);
  assert.deepEqual(fs.readdirSync(mediaDir), []);
  assert.equal(chat.turns.length, 0);
  assert.equal(host.saves, 0);
});

test('image, music and video declarations must match the actual type, extension and bounded byte length', t => {
  const { host, start, mediaDir } = fixture(t);
  assert.equal(maxBytes, 64 * 1024 * 1024);
  const image = start();
  for (const overrides of [
    { bytes: Buffer.alloc(0) }, { bytes: Buffer.alloc(maxBytes + 1) }, { bytes: new Uint8Array(8) },
    { bytes: Buffer.from('<svg/>') }, { bytes: Buffer.from('MZExecutable') }, { bytes: Buffer.from('GIF89a') },
    { ext: '../file.png' }, { ext: 'constructor' }, { ext: ['png'] }, { ext: 'jpg' },
    { mime: 'application/octet-stream' }, { mime: [] }, { mime: 'image/jpeg' },
    { mime: 'image/webp', ext: 'webp' }, { mime: 'text/html' }
  ]) assert.throws(() => commit(host, image, { ...png, ...overrides }));
  const music = start({ kind: 'music' });
  const video = start({ kind: 'video' });
  assert.throws(() => commit(host, music, png));
  assert.throws(() => commit(host, video, png));
  assert.throws(() => commit(host, music, {
    bytes: Buffer.from('OggS\0\0\x80theora', 'latin1'), ext: 'ogg', mime: 'audio/ogg'
  }));
  assert.throws(() => commit(host, video, {
    bytes: hex('00000010667479704d34412000000000'), ext: 'mp4', mime: 'video/mp4'
  }));
  assert.throws(() => commit(host, music, {
    bytes: hex('000000186674797069736f6d0000020069736f6d6d703432'), ext: 'm4a', mime: 'audio/mp4'
  }));
  assert.deepEqual(fs.readdirSync(mediaDir), []);
  assert.equal(host.saves, 0);
});

test('save failure rolls back the title, turn, timestamp and new file without touching unrelated files', t => {
  const { host, start, mediaDir } = fixture(t);
  const ticket = start();
  const name = 'Gambit-image-' + ticket.request + '.png';
  fs.writeFileSync(join(mediaDir, 'previous.png'), 'untouched');
  const before = structuredClone(host.db);
  host.save = () => { throw Error('profile unavailable'); };
  assert.throws(() => commit(host, ticket, png), /profile unavailable/);
  assert.deepEqual(host.db, before);
  assert.deepEqual(fs.readdirSync(mediaDir), ['previous.png']);
  fs.writeFileSync(join(mediaDir, name), 'conflict');
  assert.throws(() => commit(host, ticket, png), { code: 'EEXIST' });
  assert.equal(fs.readFileSync(join(mediaDir, name), 'utf8'), 'conflict');
  assert.equal(fs.readFileSync(join(mediaDir, 'previous.png'), 'utf8'), 'untouched');
  assert.deepEqual(host.db, before);
});

test('an interrupted file write is rolled back before the chat changes', t => {
  const { host, start, mediaDir } = fixture(t);
  const ticket = start();
  const before = structuredClone(host.db);
  t.mock.method(fs, 'fsyncSync', () => { throw Error('simulated disk failure'); });
  assert.throws(() => commit(host, ticket, png), /disk failure/);
  assert.deepEqual(fs.readdirSync(mediaDir), []);
  assert.deepEqual(host.db, before);
  assert.equal(host.saves, 0);
});

test('rollback does not delete a new file that took the place of the generated one', t => {
  const { host, start, mediaDir } = fixture(t);
  const ticket = start();
  const file = join(mediaDir, 'Gambit-image-' + ticket.request + '.png');
  host.save = () => {
    fs.renameSync(file, join(mediaDir, 'moved.png'));
    fs.writeFileSync(file, 'another writer');
    throw Error('profile unavailable');
  };
  assert.throws(() => commit(host, ticket, png), /profile unavailable/);
  assert.equal(fs.readFileSync(file, 'utf8'), 'another writer');
});

test('preview rejects altered names, paths, bytes, folders, hashes or a missing file', t => {
  const { host, start, mediaDir } = fixture(t);
  const { asset } = commit(host, start(), png);
  for (const overrides of [
    { name: '../' + asset.name }, { name: asset.name + ':stream' }, { name: join(mediaDir, asset.name) },
    { kind: 'video' }, { hash: 'a'.repeat(64) }, { web: false }, { folderId: 'wrong' },
    { projectDir: '..' }, { projectDir: mediaDir }, { name: '__proto__' }
  ]) assert.throws(() => localAsset(host, { ...asset, ...overrides }));
  const file = join(mediaDir, asset.name);
  const modified = Buffer.from(logo);
  modified[modified.length - 1] ^= 1;
  fs.writeFileSync(file, modified);
  assert.throws(() => localAsset(host, asset), /changed/);
  fs.unlinkSync(file);
  assert.throws(() => localAsset(host, asset), /moved/);
});

test('preflight blocks a project type directory redirected through a junction', t => {
  const { project, start, mediaDir } = fixture(t);
  const dir = project();
  fs.mkdirSync(mediaDir, { recursive: true });
  const target = join(dir, 'Assets', 'Images');
  try { fs.symlinkSync(mediaDir, target, process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) {
    if (!['EPERM', 'ENOTSUP'].includes(error.code)) throw error;
    t.diagnostic('Junction creation unavailable. Simulating the Windows lstat result.');
    if (!fs.existsSync(target)) fs.mkdirSync(target);
    const stat = fs.lstatSync;
    t.mock.method(fs, 'lstatSync', (file, options) => {
      const info = stat(file, options);
      if (file === target) info.isSymbolicLink = () => true;
      return info;
    });
  }
  assert.throws(() => start(), /junction/);
  assert.deepEqual(fs.readdirSync(mediaDir), []);
});

test('a hardlink added after generation blocks a preview even when its bytes still match', t => {
  const { host, start, mediaDir } = fixture(t);
  const { asset } = commit(host, start(), png);
  const file = join(mediaDir, asset.name);
  try { fs.linkSync(file, join(mediaDir, 'other-name.png')); }
  catch (error) {
    if (!['EPERM', 'ENOTSUP'].includes(error.code)) throw error;
    t.diagnostic('Hardlink creation unavailable. Simulating the Windows lstat result.');
    const stat = fs.lstatSync;
    t.mock.method(fs, 'lstatSync', (name, options) => {
      const info = stat(name, options);
      if (name === file) info.nlink = 2n;
      return info;
    });
  }
  assert.throws(() => localAsset(host, asset), /changed/);
});
