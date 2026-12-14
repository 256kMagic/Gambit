'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { detect, decodeText, previewCapture } = require('../src/file-detect.cjs');

const hex = s => Buffer.from(s.replace(/ /g, ''), 'hex');
const raw = s => Buffer.from(s, 'latin1');
function check(bytes, filename, kind, format) {
  const info = detect(bytes, filename, bytes.length);
  assert.deepEqual([info.kind, info.format], [kind, format]);
  assert.equal(typeof info.mime, 'string');
  return info;
}

test('media headers win over basename, active formats remain source text', () => {
  for (const [bytes, kind, format] of [
    [hex('89504e470d0a1a0a'), 'image', 'png'], [hex('ffd8ffe0'), 'image', 'jpeg'],
    [raw('GIF89a'), 'image', 'gif'], [raw('RIFF....WEBP'), 'image', 'webp'],
    [raw('RIFF....WAVE'), 'audio', 'wav'], [raw('FORM....AIFF'), 'audio', 'aiff'],
    [hex('49492a00'), 'image', 'tiff'], [raw('ID3\x04\0\0'), 'audio', 'mp3'],
    [hex('fffb9000'), 'audio', 'mp3'], [hex('fff1508000fffc'), 'audio', 'aac'],
    [raw('fLaC'), 'audio', 'flac'], [raw('OggS....OpusHead'), 'audio', 'opus'],
    [raw('OggS....\x80theora'), 'video', 'ogv'], [raw('RIFF....AVI '), 'video', 'avi'],
    [raw('\x1a\x45\xdf\xa3....webm'), 'video', 'webm'],
    [raw('\x1a\x45\xdf\xa3....matroska'), 'video', 'mkv']
  ]) check(bytes, 'wrong.txt', kind, format);
  for (const [text, format] of [['<!doctype html><html>', 'html'], ['<svg onload="x()">', 'svg']]) {
    assert.equal(check(raw(text), 'picture.png', 'text', format).mime, 'text/plain');
  }
});

function box(name, ...parts) {
  const bytes = Buffer.concat([Buffer.alloc(4), raw(name), ...parts]);
  bytes.writeUInt32BE(bytes.length, 0);
  return bytes;
}

test('ISO brands and track identity distinguish M4B audio from ordinary MP4', () => {
  const brand = s => box('ftyp', raw(s), Buffer.alloc(4));
  const track = s => box('moov', box('trak', box('mdia', box('hdlr', Buffer.alloc(8), raw(s)))));
  assert.equal(check(brand('M4B '), 'movie.mp4', 'audio', 'm4b').mime, 'audio/mp4');
  check(brand('M4A '), 'book.m4b', 'audio', 'm4b');
  check(brand('isom'), 'book.M4B', 'audio', 'm4b');
  check(Buffer.concat([brand('isom'), track('vide')]), 'fake.m4b', 'video', 'mp4');
  check(Buffer.concat([brand('mp42'), track('soun')]), 'fake.mp4', 'audio', 'm4a');
  check(brand('qt  '), 'movie.mp3', 'video', 'mov');
  check(brand('avif'), 'movie.mp4', 'image', 'avif');
  check(brand('heic'), 'photo.gif', 'image', 'heic');
});

test('binary and executable bytes never become media based on file extension', () => {
  for (const bytes of [hex('4d5a4141'), hex('7f454c46'), hex('0061736d'), hex('cefaedfe'),
    hex('00010203'), hex('c328'), hex('fffffffefdfc'), raw('text\0more'), Buffer.alloc(0)]) {
    for (const file of ['x.mp4', 'thing.jpg', 'x.mp3', 'x.pdf', 'x.pcap']) {
      check(bytes, file, 'unknown', 'binary');
    }
  }
  check(raw('An ordinary note'), 'x.docx', 'text', 'txt');
  assert.throws(() => decodeText(hex('0080ff'), 'utf-8'));
  assert.throws(() => decodeText(hex('00'), 'utf-8'));
});

test('source text gets strict Unicode validation and bounded prefix decoding', () => {
  const text = 'Hello🌊\r\nline 2\t☃';
  const le = Buffer.from('\ufeff' + text, 'utf16le');
  for (const [bytes, charset] of [[Buffer.from('\ufeff' + text), 'utf-8'],
    [le, 'utf-16le'], [Buffer.from(le).swap16(), 'utf-16be']]) {
    const info = check(bytes, 'example.js', 'text', 'js');
    assert.equal(info.encoding, charset);
    assert.equal(decodeText(bytes, charset), text);
  }
  check(new Uint8Array(Buffer.from('x = "猫"')), 'script.py', 'text', 'py');
  const incomplete = Buffer.from('A🌊').subarray(0, 3);
  check(incomplete, 'x.txt', 'unknown', 'binary');
  assert.equal(detect(incomplete, 'x.txt', 5).kind, 'text');
  assert.equal(decodeText(incomplete), 'A');
  const large = Buffer.concat([Buffer.alloc(1024 * 1024, 65), hex('00ff')]);
  check(large, 'x.md', 'text', 'md');
});

function local(name, data = '') {
  const head = Buffer.alloc(30);
  head.writeUInt32LE(0x04034b50);
  head.writeUInt32LE(data.length, 18);
  head.writeUInt32LE(data.length, 22);
  head.writeUInt16LE(name.length, 26);
  return Buffer.concat([head, raw(name), raw(data)]);
}

test('distinguishes office families, EPUB and a ZIP file with misleading payload', () => {
  check(raw('%PDF-1.7'), 'note.txt', 'document', 'pdf');
  check(raw('{\\rtf1\\ansi'), 'note.doc', 'document', 'rtf');
  const ole = hex('d0cf11e0a1b11ae1');
  check(ole, 'x.png', 'document', 'ole');
  check(Buffer.concat([ole, Buffer.from('WordDocument\0', 'utf16le')]), 'x.xls', 'document', 'doc');
  for (const [part, suffix] of [['word/document.xml', 'docx'], ['xl/workbook.xml', 'xlsx'],
    ['ppt/presentation.xml', 'pptx']]) {
    check(Buffer.concat([local('[Content_Types].xml', 'hello'), local(part)]), 'x.zip', 'document', suffix);
  }
  check(local('mimetype', 'application/vnd.oasis.opendocument.text'), 'x.bin', 'document', 'odt');
  check(local('mimetype', 'application/vnd.oasis.opendocument.text-template'), 'x.bin', 'document', 'ott');
  check(local('mimetype', 'application/epub+zip'), 'book.zip', 'document', 'epub');
  check(local('random.txt', 'word/document.xml'), 'n.docx', 'archive', 'zip');
  check(hex('504b0304'), 'x.pptx', 'archive', 'zip');
});

test('common archive headers require no extraction', () => {
  for (const [sig, format] of [['526172211a0701', 'rar'], ['1f8b08', 'gz'], ['377abcaf271c', '7z'],
    ['425a68', 'bz2'], ['fd377a585a00', 'xz'], ['28b52ffd', 'zst']]) {
    check(hex(sig), 'wrong.jpg', 'archive', format);
  }
  const tar = Buffer.alloc(512);
  tar.write('ustar', 257);
  check(tar, 'wrong.txt', 'archive', 'tar');
});

function writers(le) {
  return {
    u16: (b, v, p) => le ? b.writeUInt16LE(v, p) : b.writeUInt16BE(v, p),
    u32: (b, v, p) => le ? b.writeUInt32LE(v, p) : b.writeUInt32BE(v, p)
  };
}
const secret = raw('PRIVATE-OMIT');

function classic(le, nano) {
  const { u16, u32 } = writers(le);
  const head = Buffer.alloc(24);
  u32(head, nano ? 0xa1b23c4d : 0xa1b2c3d4, 0);
  u16(head, 2, 4);
  u16(head, 4, 6);
  u32(head, 65535, 16);
  u32(head, 1, 20);
  const packet = seconds => {
    const header = Buffer.alloc(16);
    u32(header, seconds, 0);
    u32(header, nano ? 123456789 : 123456, 4);
    u32(header, secret.length, 8);
    u32(header, 100, 12);
    return Buffer.concat([header, secret]);
  };
  return Buffer.concat([head, packet(2), packet(1)]);
}

test('all four classic PCAP headers, counters and out-of-order times are metadata only', () => {
  for (const le of [false, true]) for (const nano of [false, true]) {
    const b = classic(le, nano);
    check(b, 'x.png', 'capture', 'pcap');
    const { detail, truncated, text } = previewCapture(b, b.length);
    assert.equal(truncated, false);
    assert.match(detail, /2 packets/);
    assert.match(text, /Ethernet \(1\)/);
    assert.match(text, /Captured bytes  24.*Original bytes  200/);
    assert.ok(text.includes('Earliest  1970-01-01T00:00:01.' + (nano ? '123456789' : '123456000') + 'Z'));
    assert.match(text, /Latest    1970-01-01T00:00:02/);
    assert.doesNotMatch(text, /PRIVATE-OMIT/);
  }
});

function ngSection(le) {
  const { u16, u32 } = writers(le);
  function block(type, length) {
    const b = Buffer.alloc(length);
    u32(b, type, 0);
    u32(b, length, 4);
    u32(b, length, length - 4);
    return b;
  }
  const section = block(0x0a0d0d0a, 28);
  u32(section, 0x1a2b3c4d, 8);
  u16(section, 1, 12);
  const iface = block(1, 44);
  u16(iface, le ? 1 : 127, 8);
  u32(iface, 65535, 12);
  u16(iface, 9, 16);
  u16(iface, 1, 18);
  iface[20] = le ? 9 : 0x8a;
  u16(iface, 14, 24);
  u16(iface, 8, 26);
  if (le) iface.writeBigInt64LE(1n, 28);
  const enhanced = block(6, 44);
  u32(enhanced, le ? 99 : 512, 16);
  u32(enhanced, secret.length, 20);
  u32(enhanced, 100, 24);
  secret.copy(enhanced, 28);
  const simple = block(3, 28);
  u32(simple, secret.length, 8);
  secret.copy(simple, 12);
  return Buffer.concat([section, iface, enhanced, simple, block(77, 12)]);
}

test('PCAPNG section order, IDB clock options, link types, unknown and simple blocks', () => {
  const b = Buffer.concat([ngSection(true), ngSection(false)]);
  check(b, 'x.pcap', 'capture', 'pcapng');
  const result = previewCapture(b, b.length);
  assert.equal(result.truncated, false);
  assert.match(result.detail, /4 packets.*10 blocks/);
  assert.match(result.text, /Sections  2.*Interfaces  2/);
  assert.match(result.text, /Ethernet.*Radiotap/);
  assert.match(result.text, /00:00:00\.500000000Z/);
  assert.match(result.text, /00:00:01\.000000099Z/);
  assert.match(result.text, /Timestamped packets  2/);
  assert.doesNotMatch(result.text, /PRIVATE-OMIT/);
});

test('truncated and malformed captures stop at complete records with no out-of-bounds reads', () => {
  for (const b of [classic(true, false), ngSection(true), ngSection(false)]) {
    for (let n = 0; n < b.length; n++) {
      const partial = previewCapture(b.subarray(0, n), b.length);
      assert.equal(partial.truncated, true);
      assert.doesNotMatch(partial.text, /PRIVATE-OMIT/);
    }
  }
  const pc = classic(true, false);
  pc.writeUInt32LE(0xffffffff, 32);
  assert.equal(previewCapture(pc).truncated, true);
  const ng = ngSection(false);
  ng.writeUInt32BE(0, ng.length - 4);
  assert.match(previewCapture(ng).text, /trailer/);
  const huge = Buffer.concat([classic(true, true).subarray(0, 24), Buffer.alloc(2 * 1024 * 1024)]);
  assert.match(previewCapture(huge).text, /first 1048576 bytes/);
});
