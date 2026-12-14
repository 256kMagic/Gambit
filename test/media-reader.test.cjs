'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { existsSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { probe, convert } = require('../src/media-reader.cjs');

const exe = path.join(__dirname, '../dist/tools/gambit-media/ffmpeg.exe');
const windows = { skip: process.platform !== 'win32' || !existsSync(exe) ? 'Optional Windows converter not staged' : false };
const empty = { duration: 0, chapters: [], detail: '' };

async function workspace(t) {
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'gambit-media-fixtures-'));
  t.after(async () => {
    for (const name of await fs.readdir(dir)) await fs.unlink(path.join(dir, name));
    await fs.rmdir(dir);
  });
  return dir;
}

function box(type, ...pieces) {
  const data = Buffer.concat([Buffer.alloc(8), ...pieces]);
  data.writeUInt32BE(data.length);
  data.write(type, 4);
  return data;
}
function chapter(seconds, title) {
  const data = Buffer.alloc(9 + Buffer.byteLength(title));
  data.writeBigUInt64BE(BigInt(seconds * 1e7));
  data.writeUInt8(data.length - 9, 8);
  data.write(title, 9);
  return data;
}
function timeline(seconds, version = 1) {
  const data = Buffer.alloc(32);
  data[0] = version;
  if (version) {
    data.writeUInt32BE(1e6, 20);
    data.writeBigUInt64BE(BigInt(seconds * 1e6), 24);
  } else {
    data.writeUInt32BE(1000, 12);
    data.writeUInt32BE(seconds * 1000, 16);
  }
  return box('mvhd', data);
}
function track(handler) {
  return box('trak', box('mdia', box('hdlr', Buffer.alloc(8), Buffer.from(handler))));
}

test('long M4B with a trailing movie, extended-size data, artwork and Nero chapters', async t => {
  const file = path.join(await workspace(t), 'Synthetic audiobook.M4B');
  const head = Buffer.alloc(16);
  head.writeUInt32BE(1);
  head.write('mdat', 4);
  head.writeBigUInt64BE(BigInt(head.length), 8);
  const chapters = box('chpl', Buffer.from([1, 0, 0, 0, 0, 0, 0, 0, 3]),
    chapter(0, 'First 🌙'), chapter(3600.125, 'Two\nparts'), chapter(36001, ''));
  await fs.writeFile(file, Buffer.concat([head, box('moov', timeline(37040.5),
    track('soun'), track('vide'), box('udta', chapters))]));
  const result = await probe(file);
  assert.equal(result.duration, 37040.5);
  assert.equal(result.kind, 'audio');
  assert.deepEqual(result.chapters, [
    { start: 0, title: 'First 🌙' }, { start: 3600.125, title: 'Two parts' },
    { start: 36001, title: 'Chapter 3' }
  ]);
  assert.match(result.detail, /3 chapters/);
});

test('video tracks and 32-bit timescales survive a malformed optional index', async t => {
  const file = path.join(await workspace(t), 'sample.mp4');
  const chpl = box('chpl', Buffer.from([0, 0, 0, 0, 1, 4]));
  await fs.writeFile(file, box('moov', timeline(45.5, 0), track('vide'), box('udta', chpl)));
  const result = await probe(file);
  assert.equal(result.duration, 45.5);
  assert.equal(result.kind, 'video');
  assert.deepEqual(result.chapters, []);
});

test('invalid box sizes, excessive headers, unsupported inputs and URLs return no metadata', async t => {
  const file = path.join(await workspace(t), 'invalid.m4b');
  for (const data of [Buffer.alloc(3), Buffer.from('000000046d6f6f76', 'hex'),
    Buffer.from('000000016d6f6f76ffffffffffffffff', 'hex'),
    Buffer.concat([...Array(4100).fill(box('free')), box('moov', timeline(1))])]) {
    await fs.writeFile(file, data);
    assert.deepEqual(await probe(file), empty);
  }
  for (const name of ['https://invalid.example/file.mp4', '//server/share/a.m4b', 'file.mp4', null]) {
    assert.deepEqual(await probe(name), empty);
  }
});

test('playlists, subtitles, URLs and invalid kinds fail before creating output', async t => {
  const dir = await workspace(t);
  for (const name of ['mix.m3u8', 'list.ffconcat', 'subtitle.srt', 'clip.mpd', 'mix.cue']) {
    await assert.rejects(convert(path.join(dir, name), 'video', dir), /Unsupported/);
  }
  await assert.rejects(convert('http://invalid.example/secret.mp3', 'audio', dir), error =>
    /local media/.test(error.message) && !error.message.includes('secret'));
  await assert.rejects(convert('clip.mp4', 'unknown', dir), /Unsupported/);
  await assert.rejects(convert('clip.mp4', 'audio', dir, AbortSignal.abort()), { name: 'AbortError' });
  assert.deepEqual(await fs.readdir(dir), []);
});

// Generate only tiny synthetic fixtures with the reviewed program. Never
// invoke whatever happens to be on PATH or load an existing user file.
async function verifiedProgram() {
  const hash = createHash('sha256');
  const binary = await fs.open(exe, 'r');
  try {
    for await (const data of binary.createReadStream()) hash.update(data);
  } finally { await binary.close(); }
  assert.equal(hash.digest('hex'), '3256173f3f8bffd7df12227c68adf68025edb1832273a9530688a7bb1ed8edec');
  return args => {
    const result = spawnSync(exe, ['-nostdin', '-hide_banner', '-v', 'error', ...args], {
      stdio: 'ignore', timeout: 10000, windowsHide: true, cwd: path.dirname(exe),
      env: { SystemRoot: process.env.SystemRoot }
    });
    assert.equal(result.status, 0);
  };
}

test('explicit audio and video conversions produce decodable MP3 and WebM copies', windows, async t => {
  const dir = await workspace(t);
  const ffmpeg = await verifiedProgram();
  const source = path.join(dir, 'tiny synthetic sample.mp4');
  ffmpeg(['-f', 'lavfi', '-i', 'color=c=blue:s=64x48:r=10:d=0.4', '-f', 'lavfi',
    '-i', 'sine=frequency=220:duration=0.4', '-c:v', 'mpeg4', '-c:a', 'aac', source]);
  const original = await fs.readFile(source);
  assert.equal((await probe(source)).kind, 'video');
  const audio = await convert(source, 'audio', dir);
  const video = await convert(source, 'video', dir, new AbortController().signal);
  assert.equal(audio.mime, 'audio/mpeg');
  assert.equal(video.mime, 'video/webm');
  assert.notEqual(audio.path, video.path);
  for (const copy of [audio, video]) {
    assert.equal(path.dirname(copy.path), dir);
    assert.ok((await fs.stat(copy.path)).size > 0);
    ffmpeg(['-protocol_whitelist', 'file', '-i', copy.path, '-map', '0:a:0',
      ...(copy === video ? ['-map', '0:v:0'] : []), '-f', 'null', '-']);
  }
  assert.ok(original.equals(await fs.readFile(source)));
});

test('a real FFmpeg chaptered M4B is indexed without conversion', windows, async t => {
  const dir = await workspace(t);
  const ffmpeg = await verifiedProgram();
  const source = path.join(dir, 'chapters.m4b');
  const index = path.join(dir, 'chapters.txt');
  await fs.writeFile(index, [
    ';FFMETADATA1', '[CHAPTER]', 'TIMEBASE=1/1000', 'START=0', 'END=250', 'title=One',
    '[CHAPTER]', 'TIMEBASE=1/1000', 'START=250', 'END=500', 'title=Two', ''
  ].join('\n'));
  ffmpeg(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.5', '-f', 'ffmetadata', '-i', index,
    '-map', '0:a', '-map_chapters', '1', '-c:a', 'aac', '-f', 'ipod', source]);
  const result = await probe(source);
  assert.equal(result.kind, 'audio');
  assert.ok(Math.abs(result.duration - 0.5) < 0.02);
  assert.deepEqual(result.chapters, [{ title: 'One', start: 0 }, { title: 'Two', start: 0.25 }]);
  assert.equal((await fs.readdir(dir)).length, 2);
});

test('a playlist wearing a media extension fails closed and removes partial output', windows, async t => {
  const dir = await workspace(t);
  const source = path.join(dir, 'secret-title.mp4');
  await fs.writeFile(source, '#EXTM3U\n#EXTINF:1\nhttps://invalid.example/hidden.mp4\n');
  await assert.rejects(convert(source, 'video', dir), error =>
    /Could not convert/.test(error.message) && !error.message.includes('secret-title'));
  assert.deepEqual(await fs.readdir(dir), ['secret-title.mp4']);
});

test('abort immediately after launch removes the private preview', windows, async t => {
  const dir = await workspace(t);
  const source = path.join(dir, 'test.wav');
  await fs.writeFile(source, Buffer.alloc(40));
  const controller = new AbortController();
  const listen = controller.signal.addEventListener.bind(controller.signal);
  t.mock.method(controller.signal, 'addEventListener', (...args) => {
    listen(...args);
    queueMicrotask(() => controller.abort());
  });
  await assert.rejects(convert(source, 'audio', dir, controller.signal), { name: 'AbortError' });
  assert.deepEqual(await fs.readdir(dir), ['test.wav']);
});
