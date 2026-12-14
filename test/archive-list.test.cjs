'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { test } = require('node:test');
const { gzipSync } = require('node:zlib');
const { detect } = require('../src/file-detect.cjs');
const { listArchive } = require('../src/archive-list.cjs');

async function sample(t, data) {
  const name = path.join(__dirname, 'fixture-' + randomUUID() + '.bin');
  await fs.writeFile(name, data, { flag: 'wx' });
  t.after(() => fs.unlink(name));
  return name;
}

function zip(names, comment = '') {
  const records = [], meta = [];
  let offset = 0;
  for (const value of names) {
    const name = Buffer.from(value), bytes = Buffer.from('NEVER_SHOW_THIS');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(0x800, 6);
    local.writeUInt32LE(bytes.length, 18);
    local.writeUInt32LE(bytes.length, 22);
    local.writeUInt16LE(name.length, 26);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50);
    dir.writeUInt16LE(0x800, 8);
    dir.writeUInt32LE(bytes.length, 20);
    dir.writeUInt32LE(bytes.length, 24);
    dir.writeUInt16LE(name.length, 28);
    dir.writeUInt32LE(offset, 42);
    meta.push(dir, name);
    records.push(local, name, bytes);
    offset += local.length + name.length + bytes.length;
  }
  const central = Buffer.concat(meta);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(names.length, 8);
  end.writeUInt16LE(names.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(comment.length, 20);
  return Buffer.concat([...records, central, end, Buffer.from(comment)]);
}

function entry(name, data = 'NEVER_SHOW_THIS', type = '0') {
  const body = Buffer.from(data);
  const h = Buffer.alloc(512);
  h.write(name);
  h.write(body.length.toString(8).padStart(11, '0'), 124, 11);
  h.fill(32, 148, 156);
  h.write(type, 156);
  if (type === '2') h.write('../../PRIVATE_LINK_TARGET', 157);
  h.write('ustar', 257);
  h.write('00', 263);
  const checksum = h.reduce((a, b) => a + b, 0);
  h.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148, 8);
  return Buffer.concat([h, body, Buffer.alloc((512 - body.length % 512) % 512)]);
}

function tar(...entries) {
  return Buffer.concat([...entries, Buffer.alloc(1024)]);
}

test('ZIP lists names and byte sizes without exposing comments or member contents', async t => {
  const data = zip(['foo.md', 'Images/猫.png', 'split\nline\u202eName'], 'NEVER_SHOW_THIS'.repeat(10));
  const out = await listArchive(await sample(t, data), 'zip');
  assert.equal(out.truncated, false);
  assert.match(out.detail, /3 entries/);
  assert.equal(out.text.split('\n').length, 3);
  assert.match(out.text, /15 bytes\tfoo\.md/);
  assert.match(out.text, /Images\/猫\.png/);
  assert.doesNotMatch(out.text, /NEVER_SHOW_THIS|\u202e/);
  assert.match((await listArchive(await sample(t, zip([])), 'zip')).text, /Empty/);
});

test('ZIP count and rendered character limits bound previews', async t => {
  const many = zip(Array.from({ length: 600 }, (_, i) => 'item-' + i));
  const out = await listArchive(await sample(t, many), 'zip');
  assert.equal(out.truncated, true);
  assert.equal(out.text.split('\n').length, 500);
  const long = zip(['a'.repeat(40000), 'b'.repeat(40000)]);
  const tiny = await listArchive(await sample(t, long), 'zip');
  assert.equal(tiny.truncated, true);
  assert.ok(tiny.text.length <= 65536);
});

test('ZIP rejects incomplete, encrypted, invalid offsets and ZIP64 metadata', async t => {
  const b = zip(['a']);
  const encrypted = Buffer.from(b), dir = b.indexOf('PK\x01\x02');
  encrypted.writeUInt16LE(1, dir + 8);
  const corrupt = Buffer.from(b);
  corrupt.writeUInt32LE(0x7fffffff, dir + 42);
  const unsupported = Buffer.from(b);
  unsupported.writeUInt32LE(0xffffffff, dir + 24);
  for (const data of [b.subarray(0, b.length - 8), encrypted, corrupt, unsupported]) {
    await assert.rejects(listArchive(await sample(t, data), 'zip'));
  }
});

test('TAR and TAR.GZ skip link targets, data and nested archives', async t => {
  const data = tar(entry('directory/', '', '5'), entry('directory/sample.bin'),
    entry('link', '', '2'), entry('nested.tar', tar(entry('HIDDEN'))));
  for (const [format, bytes] of [['tar', data], ['tgz', gzipSync(data)]]) {
    const info = detect(bytes, 'sample.tar.gz', bytes.length);
    assert.equal(info.kind, 'archive');
    assert.equal(info.format, format);
    const out = await listArchive(await sample(t, bytes), format);
    assert.equal(out.truncated, false);
    assert.match(out.detail, /4 entries/);
    assert.match(out.text, /directory\/sample.bin/);
    assert.match(out.text, /nested.tar/);
    assert.doesNotMatch(out.text, /NEVER_SHOW_THIS|HIDDEN|PRIVATE_LINK_TARGET/);
  }
});

test('malformed TAR, truncated TAR, plain gzip, unknown formats and corrupt gzip fail safely', async t => {
  const data = tar(entry('item'));
  data[0] ^= 1;
  const compressed = gzipSync(tar(entry('ok')));
  compressed[compressed.length - 5] ^= 1;
  for (const [format, bytes] of [['tar', data], ['tar', entry('no end')], ['gz', gzipSync('hello')],
    ['tgz', compressed], ['tar', tar(entry('metadata', 'x', 'x'))], ['rar', zip([])]]) {
    await assert.rejects(listArchive(await sample(t, bytes), format));
  }
});

test('compressed TAR stops at the output budget even with a very small compressed input', async t => {
  const b = gzipSync(tar(entry('large', Buffer.alloc(9 * 1024 * 1024)), entry('not-reached')));
  assert.ok(b.length < 20_000);
  const out = await listArchive(await sample(t, b), 'tgz');
  assert.equal(out.truncated, true);
  assert.match(out.text, /large/);
  assert.doesNotMatch(out.text, /not-reached/);
});

test('linked files are rejected before open, without creating a platform symlink', async t => {
  const stat = t.mock.method(fs, 'lstat', async () => ({ isSymbolicLink: () => true }));
  const open = t.mock.method(fs, 'open', assert.fail);
  await assert.rejects(listArchive('//server/share/test.zip', 'zip'), /local archive/);
  assert.equal(stat.mock.callCount(), 0);
  await assert.rejects(listArchive(__filename, 'zip'), /Linked archive/);
  assert.equal(open.mock.callCount(), 0);
});
