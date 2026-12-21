'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const {
  ensureRoot, createProject, listProjects, verifyProject, verifySource, readBrief,
  saveBrief, createRun, writeReport, location, publish, selectInputs
} = require('../src/projects.cjs');

const join = path.join;
const read = file => fs.readFileSync(file, 'utf8');
function fixture(t) {
  const scratch = fs.mkdtempDisposableSync(join(__dirname, 'project-test-'));
  t.after(() => {
    assert.equal(path.dirname(scratch.path), __dirname);
    assert.match(path.basename(scratch.path), /^project-test-[a-z0-9]{6}$/i);
    scratch.remove();
  });
  const root = join(scratch.path, 'My work', 'Maxwell');
  const dir = createProject(root, 'Atlas 🗺');
  const other = join(scratch.path, 'Unrelated');
  fs.mkdirSync(other);
  return { root, dir, other, runId: randomUUID() };
}
function fixtureLink(t, source, target, hard = false) {
  try {
    if (hard) fs.linkSync(source, target);
    else fs.symlinkSync(source, target, process.platform === 'win32' ? 'junction' : 'dir');
    return () => fs.unlinkSync(target);
  } catch (error) {
    if (!['EPERM', 'ENOTSUP'].includes(error.code)) throw error;
    // Restricted Windows AppContainers cannot create NTFS junctions. Keep
    // exercising the file checks with the equivalent lstat result there.
    t.diagnostic('Link creation unavailable. Simulating ' + (hard ? 'hardlink' : 'junction') + ' metadata.');
    if (hard) fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL);
    else if (!fs.existsSync(target)) fs.mkdirSync(target);
    const stat = fs.lstatSync;
    t.mock.method(fs, 'lstatSync', (name, options) => {
      const info = stat(name, options);
      if (info && name === target) {
        if (hard) info.nlink = options?.bigint ? 2n : 2;
        else info.isSymbolicLink = () => true;
      }
      return info;
    });
    return () => hard ? fs.unlinkSync(target) : fs.rmdirSync(target);
  }
}

test('initialize only a new project and discover valid direct children without walking other folders', t => {
  const { root, dir, other } = fixture(t);
  assert.equal(ensureRoot(root), root);
  assert.equal(verifyProject(dir), dir);
  assert.equal(location(dir, 'project'), dir);
  for (const area of ['Source', 'Docs', 'References', 'Assets', 'Deliverables', 'Swarm']) {
    assert.equal(location(dir, area), join(dir, area));
    assert.deepEqual(fs.readdirSync(join(dir, area)), []);
  }
  assert.equal(readBrief(dir), '');
  assert.equal(verifySource(other), other);
  assert.deepEqual(fs.readdirSync(other), []);
  assert.throws(() => verifyProject(other));
  const absent = join(other, 'uncreated');
  assert.throws(() => verifySource(absent));
  assert(!fs.existsSync(absent));
  const extra = createProject(root, 'Atlas 2');
  fs.mkdirSync(join(root, 'existing'));
  fs.writeFileSync(join(root, 'existing', 'Brief.md'), 'leave me');
  assert.throws(() => createProject(root, 'existing'), /already exists/);
  assert.equal(read(join(root, 'existing', 'Brief.md')), 'leave me');
  fs.mkdirSync(join(root, 'invalid'));
  fs.writeFileSync(join(root, 'invalid', '.gambit-project.json'), '{"app":"Other","version":1}');
  const malformed = createProject(root, 'malformed');
  fs.writeFileSync(join(malformed, '.gambit-project.json'), 'bad');
  const nested = createProject(other, 'Not at this root');
  fixtureLink(t, nested, join(root, 'redirect'));
  const list = fs.readdirSync;
  t.mock.method(fs, 'readdirSync', (name, options) => {
    assert.equal(name, root);
    return list(name, options);
  });
  const expected = [dir, extra].map(dir => ({ name: path.basename(dir), dir }));
  assert.deepEqual(listProjects(root).sort((a,b) => a.name.localeCompare(b.name)),
    expected.sort((a,b) => a.name.localeCompare(b.name)));
});

test('path components reject traversal, devices, alternate streams and invalid Windows names before use', t => {
  const { root, dir } = fixture(t);
  for (const name of ['', '.', '..', '../sibling', '..\\sibling', 'a/b', 'a\\b', 'c:reserved', 'hidden:alternate',
    'Name.', 'Name ', ' Name', 'aux', 'Nul.txt', 'CON .txt', 'LPT².zip', 'COM¹', 'conin$', 'ConOut$.x',
    'a<b', 'Pipe|', '\0', 'a\nb', '\u202eexe', '\ud800', 12, null, ['name'], 'a'.repeat(256)]) {
    assert.throws(() => createProject(root, name), undefined, String(name));
  }
  for (const name of ['relative', '.', '..', 'C:relative', '\\\\server\\folder', '//server/share',
    '\\\\?\\C:\\x', '\\\\.\\NUL', dir + ':stream', dir + path.sep + '..' + path.sep + 'Maxwell']) {
    assert.throws(() => verifySource(name));
  }
  for (const area of ['Source/../Docs', '../', 'constructor', '__proto__', 'Brief.md', ['Docs'], null]) {
    assert.throws(() => location(dir, area));
  }
  assert.equal(listProjects(root).length, 1);
});

test('brief saves round-trip Unicode, protect pending files and reject stale or oversized edits', t => {
  const { dir } = fixture(t);
  const file = join(dir, 'Brief.md');
  const text = 'One\r\nTwo 🎵';
  assert.equal(saveBrief(dir, text, ''), text);
  assert.equal(readBrief(dir), text);
  fs.writeFileSync(file, 'outside edit');
  assert.throws(() => saveBrief(dir, 'draft', text), /changed/);
  assert.throws(() => saveBrief(dir, 'draft'), /changed/);
  assert.equal(read(file), 'outside edit');
  const pending = join(dir, '.gambit-brief.pending');
  fs.writeFileSync(pending, 'another writer');
  assert.throws(() => saveBrief(dir, 'draft', 'outside edit'), /pending/);
  assert.equal(read(pending), 'another writer');
  fs.unlinkSync(pending);
  const max = '茶'.repeat(8000);
  saveBrief(dir, max, 'outside edit');
  assert.equal(readBrief(dir), max);
  for (const value of [max + 'x', '\ud800', '\0', {}, null]) assert.throws(() => saveBrief(dir, value, max));
  assert.equal(read(file), max);
  for (const value of [max + 'x', '\0', Buffer.from([255, 253]), Buffer.alloc(32001)]) {
    fs.writeFileSync(file, value);
    assert.throws(() => readBrief(dir));
  }
});

test('recheck the brief after flushing and never overwrite an intervening edit', t => {
  const { dir } = fixture(t);
  const sync = fs.fsyncSync;
  t.mock.method(fs, 'fsyncSync', fd => {
    sync(fd);
    fs.writeFileSync(join(dir, 'Brief.md'), 'newer edit');
  });
  assert.throws(() => saveBrief(dir, 'old edit', ''), /changed/);
  assert.equal(readBrief(dir), 'newer edit');
  assert(!fs.existsSync(join(dir, '.gambit-brief.pending')));
});

test('runs allocate unique empty folders, exclude invalid workers and record plain reports once outside cwd', t => {
  const { dir, runId } = fixture(t);
  for (const id of ['../bad', '', [runId], null, runId + '.md', runId.replaceAll('-', '')]) {
    assert.throws(() => createRun(dir, id, ['codex']));
  }
  for (const ids of [undefined, [], Array(1), ['codex', 'codex'], ['gambit'], ['../home'], ['constructor'], ['unknown'], 'openai']) {
    assert.throws(() => createRun(dir, runId, ids));
  }
  assert.deepEqual(fs.readdirSync(join(dir, 'Swarm')), []);
  const ids = ['codex', 'nyquest', 'local'];
  const run = createRun(dir, runId, ids);
  assert.equal(run.dir, join(dir, 'Swarm', runId));
  assert.equal(location(dir, 'run', runId), run.dir);
  assert.throws(() => createRun(dir, runId, ids), /already exists/);
  assert.notEqual(createRun(dir, randomUUID(), ids).workers.codex, run.workers.codex);
  for (const id of ids) {
    assert.equal(location(dir, 'worker', runId, id), join(run.dir, id));
    assert.equal(run.workers[id], join(run.dir, id));
    assert.deepEqual(fs.readdirSync(run.workers[id]), []);
  }
  assert.throws(() => writeReport(dir, runId, 'codex', 'a\0b'));
  assert.throws(() => writeReport(dir, runId, 'codex', 'é'.repeat(4194305)));
  for (const id of [...ids, 'gambit']) {
    const report = writeReport(dir, runId, id, 'Output only\n');
    assert.equal(report, join(run.dir, (id === 'gambit' ? 'Maxwell' : id) + '.md'), 'the synthesis is Maxwell.md');
    assert.throws(() => writeReport(dir, runId, id, 'replace'), /already/);
    assert.equal(read(report), 'Output only\n');
  }
  fs.mkdirSync(join(run.dir, 'claude')); // Not in the run manifest.
  for (const id of ['claude', '../codex', 'constructor', null, ['local']]) {
    assert.throws(() => writeReport(dir, runId, id, 'x'));
    assert.throws(() => location(dir, 'worker', runId, id));
    assert.throws(() => publish(dir, runId, id));
  }
  assert.throws(() => publish(dir, runId, 'gambit'));
  assert.deepEqual(fs.readdirSync(run.workers.codex), []);
});

test('publishing isolates worker files and report, including nested binary output, without overwriting a previous copy', t => {
  const { dir, runId } = fixture(t);
  const run = createRun(dir, runId, ['codex', 'claude']);
  const cwd = run.workers.codex;
  const data = Buffer.alloc(128 * 1024 + 11, 77);
  data[data.length - 1] = 19;
  fs.mkdirSync(join(cwd, 'images'));
  fs.mkdirSync(join(cwd, 'empty'));
  fs.writeFileSync(join(cwd, 'images', 'design.png'), data);
  fs.writeFileSync(join(cwd, 'Report.md'), 'untrusted local filename');
  fs.writeFileSync(join(run.workers.claude, 'private'), 'other worker');
  assert.throws(() => publish(dir, runId, 'codex'));
  const report = writeReport(dir, runId, 'codex', '# Result');
  const destination = publish(dir, runId, 'codex');
  assert.equal(destination, join(dir, 'Deliverables', runId, 'codex'));
  fs.writeFileSync(join(cwd, 'images', 'design.png'), 'changed after publishing');
  fs.writeFileSync(report, 'changed after publishing');
  assert.throws(() => publish(dir, runId, 'codex'), /already/);
  assert.equal(read(join(destination, 'Report.md')), '# Result');
  assert.equal(read(join(destination, 'Files', 'Report.md')), 'untrusted local filename');
  assert.deepEqual(fs.readFileSync(join(destination, 'Files', 'images', 'design.png')), data);
  assert.deepEqual(fs.readdirSync(join(destination, 'Files', 'empty')), []);
  assert(!fs.existsSync(join(destination, 'Files', 'private')));
  writeReport(dir, runId, 'claude', 'second worker');
  assert.equal(publish(dir, runId, 'claude'), join(dir, 'Deliverables', runId, 'claude'));
  assert.deepEqual(fs.readdirSync(path.dirname(destination)).sort(), ['claude', 'codex']);
});

test('links cannot redirect a project, source, worker output, report or publishing target', t => {
  const { dir, other, root, runId } = fixture(t);
  const alias = join(root, 'link');
  fixtureLink(t, other, alias);
  assert.throws(() => ensureRoot(join(alias, 'escape')));
  assert.throws(() => verifySource(alias));
  assert.throws(() => createProject(alias, 'escape'));
  assert.deepEqual(fs.readdirSync(other), []);
  const run = createRun(dir, runId, ['codex', 'local']);
  writeReport(dir, runId, 'codex', 'result');
  const redirect = join(run.workers.codex, 'redirect');
  const removeRedirect = fixtureLink(t, other, redirect);
  assert.throws(() => publish(dir, runId, 'codex'), /junction/);
  removeRedirect();
  const privateFile = join(other, 'private');
  fs.writeFileSync(privateFile, 'secret');
  const link = join(run.workers.codex, 'leak.txt');
  const removeLink = fixtureLink(t, privateFile, link, true);
  assert.throws(() => publish(dir, runId, 'codex'), /links/);
  removeLink();
  fixtureLink(t, privateFile, join(run.dir, 'local.md'), true);
  assert.throws(() => writeReport(dir, runId, 'local', 'overwrite'));
  assert.throws(() => publish(dir, runId, 'local'), /links/);
  fixtureLink(t, other, join(dir, 'Deliverables', runId));
  assert.throws(() => publish(dir, runId, 'codex'), /junction/);
  fs.rmdirSync(join(dir, 'Docs'));
  fixtureLink(t, other, join(dir, 'Docs'));
  assert.throws(() => location(dir, 'Docs'), /junction/);
  fs.unlinkSync(join(dir, 'Brief.md'));
  fixtureLink(t, privateFile, join(dir, 'Brief.md'), true);
  assert.throws(() => saveBrief(dir, 'replace', 'secret'), /links/);
  assert.equal(read(privateFile), 'secret');
  assert.deepEqual(fs.readdirSync(other), ['private']);
});

test('oversized or deep trees never produce partial deliverables', t => {
  const { dir, runId } = fixture(t);
  const run = createRun(dir, runId, ['codex', 'local']);
  let cursor = run.workers.codex;
  for (let i = 0; i < 17; i++) fs.mkdirSync(cursor = join(cursor, 'd'));
  writeReport(dir, runId, 'codex', 'result');
  assert.throws(() => publish(dir, runId, 'codex'), /levels/);
  writeReport(dir, runId, 'local', 'other result');
  const huge = join(run.workers.local, 'huge');
  fs.writeFileSync(huge, 'stub');
  const lstat = fs.lstatSync;
  t.mock.method(fs, 'lstatSync', (name, options) => {
    const info = lstat(name, options);
    if (name === huge) info.size = 128n * 1024n * 1024n;
    return info;
  });
  assert.throws(() => publish(dir, runId, 'local'), /128 MiB/);
  assert.deepEqual(fs.readdirSync(join(dir, 'Deliverables')), []);
});

test('a worker change during staging aborts publication and removes only the incomplete copy', t => {
  const { dir, runId } = fixture(t);
  const run = createRun(dir, runId, ['local']);
  const file = join(run.workers.local, 'text');
  fs.writeFileSync(file, 'initial');
  writeReport(dir, runId, 'local', 'result');
  const write = fs.writeFileSync;
  t.mock.method(fs, 'writeFileSync', (fd, bytes, ...args) => {
    if (typeof fd === 'number' && bytes.toString() === 'initial') write(file, 'longer new output');
    return write(fd, bytes, ...args);
  });
  assert.throws(() => publish(dir, runId, 'local'), /changed/);
  assert.equal(read(file), 'longer new output');
  assert.deepEqual(fs.readdirSync(join(dir, 'Deliverables', runId)), []);
});

test('a new file in the staging directory is neither published nor removed', t => {
  const { dir, runId } = fixture(t);
  createRun(dir, runId, ['local']);
  writeReport(dir, runId, 'local', 'approved output');
  const makeTemp = fs.mkdtempSync;
  let extra;
  t.mock.method(fs, 'mkdtempSync', prefix => {
    const stage = makeTemp(prefix);
    extra = join(stage, 'other-work');
    fs.writeFileSync(extra, 'leave alone');
    return stage;
  });
  assert.throws(() => publish(dir, runId, 'local'), /changed/);
  assert.equal(read(extra), 'leave alone');
  assert(!fs.existsSync(join(dir, 'Deliverables', runId, 'local')));
  assert.deepEqual(fs.readdirSync(path.dirname(extra)), ['other-work']);
});

test('report verification rejects changed bytes and publishes a matching UTF-8 answer intact', t => {
  const { dir, runId } = fixture(t);
  const text = '# Result 🎶\r\n' + 'ø'.repeat(71000);
  const hash = createHash('sha256').update(text).digest('hex');
  const run = createRun(dir, runId, ['codex']);
  const report = writeReport(dir, runId, 'codex', text);
  for (const invalid of ['', 'x'.repeat(64), null, [hash], hash.slice(1)]) {
    assert.throws(() => publish(dir, runId, 'codex', invalid), /hash/);
  }
  fs.writeFileSync(report, text.replace('Result', 'Edited'));
  assert.throws(() => publish(dir, runId, 'codex', hash), /report changed/);
  assert.deepEqual(fs.readdirSync(join(dir, 'Deliverables', runId)), []);
  fs.writeFileSync(report, text);
  fs.writeFileSync(join(run.workers.codex, 'Report.md'), 'separate worker file');
  const destination = publish(dir, runId, 'codex', hash);
  assert.equal(read(join(destination, 'Report.md')), text);
  assert.equal(read(join(destination, 'Files', 'Report.md')), 'separate worker file');
});

test('a changed staging copy fails report verification even if the source is unchanged', t => {
  const { dir, runId } = fixture(t);
  createRun(dir, runId, ['claude']);
  const report = writeReport(dir, runId, 'claude', 'first');
  const hash = createHash('sha256').update('first').digest('hex');
  const write = fs.writeFileSync;
  t.mock.method(fs, 'writeFileSync', (fd, bytes, ...args) => {
    write(fd, typeof fd === 'number' ? Buffer.from('other') : bytes, ...args);
  });
  assert.throws(() => publish(dir, runId, 'claude', hash), /report changed/);
  assert.equal(read(report), 'first');
  assert.deepEqual(fs.readdirSync(join(dir, 'Deliverables', runId)), []);
});

test('explicit project inputs preserve relative labels, order, same-named files and linked source text', t => {
  const { dir, other } = fixture(t);
  const files = ['Docs/guide.md', 'References/guide.md', 'Source/tool.js', 'Assets/style.css', 'Deliverables/result.txt'];
  const paths = files.map(name => join(dir, name));
  paths.forEach((file, i) => fs.writeFileSync(file, '\uFEFFexample ' + i));
  const linked = join(other, 'lib', 'extra.js');
  fs.mkdirSync(path.dirname(linked));
  fs.writeFileSync(linked, 'π');
  saveBrief(dir, 'Title', '');
  const result = selectInputs(dir, other, [...paths, linked, join(dir, 'Brief.md')]);
  assert.deepEqual(result, [
    ...files.map((name, i) => ({ name, text: 'example ' + i })),
    { name: 'Source/lib/extra.js', text: 'π' }, { name: 'Brief.md', text: 'Title' }
  ]);
  assert(!JSON.stringify(result).includes(other));
  fs.writeFileSync(linked, 'edited later');
  assert.equal(result.at(-2).text, 'π');
  assert.deepEqual(selectInputs(dir, other, []), []);
  assert.throws(() => selectInputs(dir, other, [linked, linked]), /once/);
  const alias = join(other, 'tool.js');
  fs.writeFileSync(alias, 'different path sharing the same logical label');
  assert.throws(() => selectInputs(dir, other, [alias, paths[2]]), /once/);
});

test('project inputs reject out-of-scope selections, sensitive names, links and binary data', t => {
  const { dir, root, other } = fixture(t);
  const source = join(dir, 'Source');
  const get = (file, base = source) => selectInputs(dir, base, [file]);
  const outside = join(other, 'outside.md');
  fs.writeFileSync(outside, 'outside');
  const sibling = join(root, path.basename(dir) + '-other');
  fs.mkdirSync(sibling);
  fs.writeFileSync(join(sibling, 'file.txt'), 'outside');
  for (const invalid of [outside, join(sibling, 'file.txt'), source, join(dir, '.gambit-project.json'),
    join(dir, 'Swarm', 'worker.md'), source + path.sep + '..' + path.sep + 'Brief.md', 'relative.txt']) {
    assert.throws(() => get(invalid));
  }
  assert.throws(() => get(join(dir, '.gambit-project.json'), root), /Choose Brief/);
  assert.throws(() => get(join(dir, 'Swarm', 'run.md'), join(dir, 'Swarm')), /Choose Brief/);
  for (const name of ['.env', '.ENV.local', 'id_rsa', 'id_ed25519.pub', 'private.pem',
    'credentials.pfx', 'test.KEY', 'archive.p12', 'secret.kdbx', '.npmrc', '.ssh/config']) {
    assert.throws(() => get(join(source, name)), /cannot be attached/);
  }
  fixtureLink(t, other, join(source, 'redirect'));
  assert.throws(() => get(join(source, 'redirect', 'outside.md')), /junction/);
  const hidden = join(source, 'same.txt');
  fixtureLink(t, outside, hidden, true);
  assert.throws(() => get(hidden), /links/);
  const binary = join(source, 'test.txt');
  for (const data of [Buffer.from([0xff, 0xfe]), 'a\0b', Buffer.alloc(160001, 97)]) {
    fs.writeFileSync(binary, data);
    assert.throws(() => get(binary));
  }
});

test('project input limits count all selected snapshots and their combined characters', t => {
  const { dir } = fixture(t);
  const source = join(dir, 'Source');
  const paths = Array.from({ length: 13 }, (_, i) => join(source, i + '.txt'));
  paths.forEach(file => fs.writeFileSync(file, ''));
  assert.throws(() => selectInputs(dir, source, paths), /12 text/);
  fs.writeFileSync(paths[0], 'ø'.repeat(40000));
  assert.equal(selectInputs(dir, source, paths.slice(0, 12)).length, 12);
  fs.writeFileSync(paths[1], 'x');
  assert.throws(() => selectInputs(dir, source, paths.slice(0, 2)), /40,000/);
});
