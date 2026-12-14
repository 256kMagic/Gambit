'use strict';

// Synthetic local fixtures only. Requests are constructed in memory and handed
// directly to the custom protocol handler. No Electron, network, codecs or CLI.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { byteRange, local, reader, topicFor, researchPrompt } = require('../src/file-reader.cjs');

const pageSize = 128 * 1024;
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');

async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(__dirname, 'synthetic-reader-'));
  const instance = reader();
  const created = [];
  t.after(async () => {
    await instance.release();
    for (const name of created) await fs.unlink(name);
    await fs.rmdir(dir);
  });
  return {
    dir,
    ...instance,
    async write(name, body) {
      const file = path.join(dir, name);
      await fs.writeFile(file, body, { flag: 'wx' });
      created.push(file);
      return file;
    }
  };
}

function request(url, range, method = 'GET') {
  return new Request(url, { method, headers: range ? { range } : {} });
}

test('single byte ranges support suffixes, open ends and clamped boundaries', () => {
  assert.deepEqual(byteRange(null, 12), { start: 0, end: 11, status: 200 });
  assert.deepEqual(byteRange('bytes=0-0', 12), { start: 0, end: 0, status: 206 });
  assert.deepEqual(byteRange('bytes=8-', 12), { start: 8, end: 11, status: 206 });
  assert.deepEqual(byteRange('bytes=9-20', 12), { start: 9, end: 11, status: 206 });
  assert.deepEqual(byteRange('bytes=-5', 12), { start: 7, end: 11, status: 206 });
  assert.deepEqual(byteRange('bytes=-20', 12), { start: 0, end: 11, status: 206 });
  for (const value of ['bytes=-', 'bytes=12-', 'bytes=10-2', 'bytes=-0', 'bytes=-1-2',
    'bytes=1-3,5-8', 'items=0-1', 'bytes=0-5junk', 'bytes=1.1-3', 'bytes=999999999999999999-']) {
    assert.equal(byteRange(value, 12), null, value);
  }
  for (const n of [0, -1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(byteRange(null, n), null);
  }
});

test('nonlocal paths, alternate streams and device names are refused before filesystem reads', async t => {
  const stat = t.mock.method(fs, 'lstat', assert.fail);
  for (const file of ['relative.txt', '//invalid.example/share/note', '\\\\invalid.example\\share\\note',
    path.join(__dirname, 'note.txt:stream'), path.join(__dirname, 'NUL.txt'),
    path.join(__dirname, 'COM1'), path.join(__dirname, 'bad\0name')]) {
    await assert.rejects(local(file));
  }
  assert.equal(stat.mock.callCount(), 0);
});

test('directories and credential names are blocked without disclosing their content or full paths', async t => {
  const r = await fixture(t);
  await assert.rejects(local(r.dir));
  const inputs = ['.env.dev', 'credentials.json', 'id_ed25519', 'sample.PEM', 'storage.kdbx',
    '.netrc', '.npmrc', 'example.ppk'];
  const files = await Promise.all(inputs.map(name => r.write(name, 'SYNTHETIC_PRIVATE_VALUE')));
  const entries = await r.open([...files, path.join(r.dir, 'absent.txt')]);
  for (const item of entries) {
    assert.equal(item.blocked, true);
    assert.ok(item.error);
    assert.ok(!item.url && !item.text && !item.prompt);
    assert.ok(!JSON.stringify(item).includes('SYNTHETIC_PRIVATE_VALUE'));
    assert.ok(!JSON.stringify(item).includes(path.basename(r.dir)));
    await assert.rejects(r.page(item.token, 1));
  }
  await assert.rejects(r.open(Array(13).fill(files[0])), /12/);
});

test('source markup remains inert text, never a playable or executable URL', async t => {
  const r = await fixture(t);
  const samples = [
    ['private-label.html', '<!doctype html><script>PRIVATE_PAYLOAD()</script>'],
    ['private-label.svg', '<svg onload="PRIVATE_PAYLOAD()"></svg>'],
    ['private-label.jpg', '<html><img src="PRIVATE_PAYLOAD"></html>'],
    ['private-label.mjs', 'const PRIVATE_PAYLOAD = 1;']
  ];
  const paths = await Promise.all(samples.map(([name, text]) => r.write(name, text)));
  const files = await r.open(paths);
  for (const [i, item] of files.entries()) {
    assert.equal(item.kind, 'text');
    assert.equal(item.mime, 'text/plain');
    assert.equal(item.text, samples[i][1]);
    assert.equal(item.name, samples[i][0]);
    assert.ok(!item.image && !item.url && !item.error);
    assert.doesNotMatch(item.prompt, /PRIVATE_PAYLOAD|private-label|synthetic-reader-/);
    assert.doesNotMatch(JSON.stringify(item), /synthetic-reader-/);
    assert.equal((await r.handle(request('gambit-file://preview/' + item.token))).status, 404);
    await assert.rejects(r.convert(item.token));
  }
});

for (const encoding of ['utf-8', 'utf-16le', 'utf-16be']) {
  test(encoding + ' pages preserve a character split on the byte boundary exactly once', async t => {
    const r = await fixture(t);
    const unicode = encoding !== 'utf-8';
    const content = 'a'.repeat(unicode ? pageSize / 2 - 2 : pageSize - 1) + '🌊tail';
    const bytes = unicode ? Buffer.from('\ufeff' + content, 'utf16le') : Buffer.from(content);
    if (encoding === 'utf-16be') bytes.swap16();
    const [item] = await r.open([await r.write('pages.txt', bytes)]);
    assert.equal(item.encoding, encoding);
    assert.equal(item.pages, 2);
    assert.equal(item.page, 1);
    assert.equal(item.truncated, true);
    const second = await r.page(item.token, 2);
    assert.equal(second.page, 2);
    assert.equal(item.text + second.text, content);
    assert.equal((await r.page(item.token, 1)).text, item.text);
    for (const invalid of [0, -1, 1.5, 3, NaN]) await assert.rejects(r.page(item.token, invalid));
    await assert.rejects(r.page(randomUUID(), 1));
    await r.release();
    await assert.rejects(r.page(item.token, 1));
  });
}

test('image capability supports media ranges, omits the local path and rejects probes for other files', async t => {
  const r = await fixture(t);
  const image = await r.write('private-photo.txt', png);
  const sibling = await r.write('sibling.txt', 'NOT_IN_IMAGE_RESPONSE');
  const [item, note] = await r.open([image, sibling]);
  assert.equal(item.kind, 'image');
  assert.match(item.url, /^gambit-file:\/\/preview\/[a-f0-9-]{36}$/);
  assert.ok(!item.url.includes(item.token));
  assert.ok(!JSON.stringify(item).includes(path.basename(r.dir)));
  assert.ok(!note.url);
  const head = await r.handle(request(item.url, null, 'HEAD'));
  assert.equal(head.status, 200);
  assert.equal(head.body, null);
  assert.equal(head.headers.get('content-length'), String(png.length));
  assert.equal(head.headers.get('content-type'), 'image/png');
  assert.equal(head.headers.get('cache-control'), 'no-store');
  assert.equal(head.headers.get('x-content-type-options'), 'nosniff');
  assert.match(head.headers.get('content-security-policy'), /default-src 'none'/);
  const partial = await r.handle(request(item.url, 'bytes=1-6'));
  assert.equal(partial.status, 206);
  assert.equal(partial.headers.get('content-range'), 'bytes 1-6/' + png.length);
  assert.deepEqual(Buffer.from(await partial.arrayBuffer()), png.subarray(1, 7));
  const suffix = await r.handle(request(item.url, 'bytes=-5'));
  assert.deepEqual(Buffer.from(await suffix.arrayBuffer()), png.subarray(-5));
  const invalid = await r.handle(request(item.url, 'bytes=' + png.length + '-'));
  assert.equal(invalid.status, 416);
  assert.equal(invalid.headers.get('content-range'), 'bytes */' + png.length);
  for (const url of ['gambit-file://preview/' + note.token, 'gambit-file://preview/' + randomUUID(),
    'gambit-file://preview/' + encodeURIComponent(sibling), item.url + '?file=sibling.txt',
    item.url.replace('://preview/', '://other/'), item.url + '/sibling.txt']) {
    assert.equal((await r.handle(request(url))).status, 404);
  }
  assert.equal((await r.handle(request(item.url, null, 'POST'))).status, 404);
  const full = await r.handle(request(item.url));
  assert.deepEqual(Buffer.from(await full.arrayBuffer()), png);
  await r.release();
  await r.release();
  assert.equal((await r.handle(request(item.url))).status, 404);
  assert.throws(() => r.info(item.token));
});

test('replacement, reopening and closing invalidate stale stream and text references', async t => {
  const r = await fixture(t);
  const a = await r.write('tiny.png', png);
  const b = await r.write('notes.md', 'first');
  const [photo, note] = await r.open([a, b]);
  await fs.writeFile(a, 'unrelated data');
  await fs.writeFile(b, 'unrelated text');
  const gone = await r.handle(request(photo.url));
  assert.equal(gone.status, 410);
  assert.equal(gone.body, null);
  await assert.rejects(r.page(note.token, 1));
  const [fresh] = await r.open([b]);
  assert.notEqual(fresh.token, note.token);
  assert.equal(fresh.text, 'unrelated text');
  assert.equal((await r.handle(request(photo.url))).status, 404);
  assert.throws(() => r.info(note.token));
  await r.release();
  assert.throws(() => r.info(fresh.token));
});

test('unsupported bytes, captures and archive directories do not expose raw content streams', async t => {
  const r = await fixture(t);
  const secret = Buffer.from('SYNTHETIC_PACKET_CONTENT');
  const capture = Buffer.alloc(40 + secret.length);
  capture.writeUInt32LE(0xa1b2c3d4);
  capture.writeUInt16LE(2, 4);
  capture.writeUInt16LE(4, 6);
  capture.writeUInt32LE(65535, 16);
  capture.writeUInt32LE(1, 20);
  capture.writeUInt32LE(secret.length, 32);
  capture.writeUInt32LE(secret.length, 36);
  secret.copy(capture, 40);
  const emptyZip = Buffer.alloc(22);
  emptyZip.writeUInt32LE(0x06054b50);
  const [unknown, summary, directory] = await r.open([
    await r.write('masked.mp4', Buffer.from('MZ\0FAKE_EXECUTABLE_CONTENT')),
    await r.write('packets.jpg', capture),
    await r.write('directory.dat', emptyZip)
  ]);
  assert.equal(unknown.kind, 'unknown');
  assert.ok(unknown.error && unknown.prompt);
  assert.equal(summary.kind, 'capture');
  assert.match(summary.text, /1 packet/);
  assert.equal(directory.kind, 'archive');
  assert.match(directory.detail, /ZIP/);
  assert.doesNotMatch(JSON.stringify([unknown, summary, directory]), /SYNTHETIC_PACKET_CONTENT|FAKE_EXECUTABLE_CONTENT/);
  for (const item of [unknown, summary, directory]) assert.equal(item.url, undefined);
});

test('research prompts only use bounded format hints, never paths, names or file text', () => {
  for (const [name, format] of [['PrivateName.board', 'binary'], ['PrivateName.pdf', 'pdf'],
    ['PrivateName.copy this', 'x\nPRIVATE_INSTRUCTION'], ['PrivateName', 'txt'],
    ['PrivateName.<script>', 'binary'], ['PrivateName.reallylongsecretvalue', 'weird "label"']]) {
    const label = topicFor({ name, format, text: 'SENSITIVE_BODY', file: '/PRIVATE_PATH/' + name });
    const prompt = researchPrompt(label);
    assert.ok(prompt.includes(label) && label.length < 45);
    assert.match(prompt, /web search/i);
    assert.match(prompt, /do not read local files/i);
    assert.doesNotMatch(prompt, /PrivateName|SENSITIVE_BODY|PRIVATE_PATH|PRIVATE_INSTRUCTION|copy this|script>|reallylongsecretvalue|weird "label"/);
  }
  assert.match(topicFor({ name: 'PrivateName.xyz', format: 'binary' }), /\.xyz/i);
});
