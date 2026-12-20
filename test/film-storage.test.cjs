'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { join } = require('node:path');
const { Host } = require('../src/host.cjs');
const { current, packet, thread } = require('../src/core.cjs');
const { createProject } = require('../src/projects.cjs');
const { prepare, commit, prepareFilm, commitFilm, localAsset } = require('../src/web-assets.cjs');
const studio = require('../src/studio.cjs');

// Container signatures only. The mixing tests cover media decoding.
const mp4 = Buffer.from('000000186674797069736f6d0000020069736f6d6d703432', 'hex');
const mp3 = Buffer.from('49443304000000000000', 'hex');
const mix = Buffer.concat([mp4, Buffer.from('local test mix')]);

function setup(t) {
  const temp = fs.mkdtempDisposableSync(join(__dirname, 'film-save-'));
  t.after(() => temp.remove());
  const config = { dir: temp.path, mediaDir: join(temp.path, 'Downloads'), cli: {}, api: {},
    vault: { isEncryptionAvailable: () => true, encryptString: s => Buffer.from(s).reverse(),
      decryptString: b => Buffer.from(b).reverse().toString('utf8') } };
  const host = new Host(config);
  const chat = current(host.db);
  const dir = chat.projectDir = createProject(host.projectRoot, 'Cinema');
  const dest = join(dir, 'Deliverables');
  const args = { uuid: chat.uuid, prompt: 'Two jumps | Pizzicato' };
  return { host, chat, dir, dest, args, restart: () => new Host(config) };
}

test('film preflight precedes both originals, then the local MP4 reopens from Deliverables in the same chat', t => {
  const { host, chat, dir, dest, args, restart } = setup(t);
  const ticket = prepareFilm(host, args);
  assert.equal(ticket.folder, dest);
  assert.deepEqual(fs.readdirSync(dest), []);
  commit(host, prepare(host, { ...args, kind: 'video' }), { bytes: mp4, mime: 'video/mp4', ext: 'mp4' });
  commit(host, prepare(host, { ...args, kind: 'music' }), { bytes: mp3, mime: 'audio/mpeg', ext: 'mp3' });
  const result = { bytes: mix, duration: 10, hits: [2.6, 6.475], offset: 4.5 };
  const turn = commitFilm(host, ticket, result);
  assert.equal(chat.turns.length, 3);
  assert.equal(chat.turns[2], turn);
  assert.equal(turn.model, 'Nyquest Maxwell · Local mix');
  assert.equal(turn.question, args.prompt);
  const name = 'Gambit-film-' + ticket.request + '.mp4';
  assert.equal(turn.asset.name, name);
  assert.equal(turn.asset.web, true);
  assert.equal(turn.asset.synced, true);
  assert.equal(turn.asset.kind, 'video');
  assert.deepEqual(turn.asset.sync, { duration: 10, hits: [2.6, 6.475], offset: 4.5 });
  assert.deepEqual(fs.readdirSync(dest), [name]);
  assert.equal(fs.existsSync(host.mediaDir), false);
  assert.throws(() => commitFilm(host, ticket, result), /already saved/);
  const reopened = restart();
  assert.deepEqual(reopened.db.usage, []);
  assert.deepEqual(current(reopened.db).turns, chat.turns);
  const handoff = packet(current(reopened.db), 'What was saved?').prompt;
  assert(handoff.includes(name) && !handoff.includes(dir) && !handoff.includes(turn.asset.hash));
  assert.deepEqual(studio.localAsset(reopened, 0).bytes, mp4);
  assert.deepEqual(studio.localAsset(reopened, 1).bytes, mp3);
  assert.deepEqual(studio.localAsset(reopened, 2), { bytes: mix, file: join(dest, name), mime: 'video/mp4' });
});

test('only the internal mixer can save into Deliverables, and it needs a matching host, chat, project and MP4', t => {
  const { host, chat, dir, dest, args } = setup(t);
  delete chat.projectDir;
  assert.throws(() => prepareFilm(host, args), /shared project/);
  assert(!fs.existsSync(host.mediaDir));
  chat.projectDir = dir;
  const ticket = prepareFilm(host, args);
  const ordinary = prepare(host, { ...args, kind: 'video', synced: true, folder: dest });
  assert.equal(ordinary.folder, join(dir, 'Assets', 'Videos'));
  assert.throws(() => commitFilm(host, ordinary, { bytes: mix }), /request/);
  assert.throws(() => commit(host, ticket, { bytes: mix, mime: 'video/mp4', ext: 'mp4' }), /request/);
  assert.throws(() => commitFilm({ ...host }, ticket, { bytes: mix }), /request/);
  assert.throws(() => commitFilm(host, { ...ticket }, { bytes: mix }), /request/);
  assert.throws(() => commitFilm(host, ticket, { bytes: mp3 }), /media type/);
  const other = thread();
  host.db.threads.push(other);
  host.db.active = other.uuid;
  assert.throws(() => commitFilm(host, ticket, { bytes: mix }), /conversation/);
  host.db.active = chat.uuid;
  chat.projectDir = createProject(host.projectRoot, 'Second');
  assert.throws(() => commitFilm(host, ticket, { bytes: mix }), /project/);
  assert.deepEqual(fs.readdirSync(dest), []);
  assert.deepEqual(fs.readdirSync(join(chat.projectDir, 'Deliverables')), []);
  assert.equal(chat.turns.length, 0);
});

test('film writes and previews reject replacement directories and modified file references', t => {
  const { host, dest, args } = setup(t);
  const ticket = prepareFilm(host, args);
  fs.renameSync(dest, dest + '-original');
  fs.mkdirSync(dest);
  assert.throws(() => commitFilm(host, ticket, { bytes: mix }), /folder/);
  const { asset } = commitFilm(host, prepareFilm(host, args), { bytes: mix });
  for (const patch of [{ synced: false }, { name: asset.name.replace('film', 'video') },
    { name: asset.name.replace('mp4', 'webm') }, { kind: 'music' }, { projectDir: '' }]) {
    assert.throws(() => localAsset(host, { ...asset, ...patch }));
  }
  fs.writeFileSync(join(dest, asset.name), mp4);
  assert.throws(() => localAsset(host, asset), /changed/);
  fs.renameSync(dest, dest + '-moved');
  fs.mkdirSync(dest);
  fs.writeFileSync(join(dest, asset.name), mix);
  assert.throws(() => localAsset(host, asset), /folder/);
});

test('a failed film commit rolls back only the new MP4 and never overwrites an existing deliverable', t => {
  const { host, dest, args } = setup(t);
  const ticket = prepareFilm(host, args);
  const before = structuredClone(host.db);
  const file = join(dest, 'Gambit-film-' + ticket.request + '.mp4');
  fs.writeFileSync(join(dest, 'prior.mp4'), mp4);
  host.save = () => { throw Error('simulated profile failure'); };
  assert.throws(() => commitFilm(host, ticket, { bytes: mix }), /simulated profile failure/);
  assert.deepEqual(host.db, before);
  assert.deepEqual(fs.readdirSync(dest), ['prior.mp4']);
  fs.writeFileSync(file, 'conflict');
  assert.throws(() => commitFilm(host, ticket, { bytes: mix }), { code: 'EEXIST' });
  assert.equal(fs.readFileSync(file, 'utf8'), 'conflict');
  assert.deepEqual(fs.readFileSync(join(dest, 'prior.mp4')), mp4);
});
