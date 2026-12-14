'use strict';

// Passive metadata preview. Never resolve member paths, open link targets,
// recurse into other archives or decompress individual ZIP members.
const { constants, promises: fs } = require('node:fs');
const path = require('node:path');
const { createGunzip } = require('node:zlib');

const MAX_ENTRIES = 500;
const MAX_TEXT = 64 * 1024;
const MAX_DIRECTORY = 2 * 1024 * 1024;
const MAX_GZIP = 4 * 1024 * 1024;
const MAX_INFLATED = 8 * 1024 * 1024;

function check(ok, message = 'Malformed or unsupported archive directory.') {
  if (!ok) throw new Error(message);
}

async function readAt(handle, start, size) {
  const b = Buffer.alloc(size);
  for (let n = 0; n < size;) {
    const { bytesRead } = await handle.read(b, n, size - n, start + n);
    check(bytesRead > 0, 'Incomplete archive header.');
    n += bytesRead;
  }
  return b;
}

function listing(type) {
  const lines = [];
  let chars = 0;
  return {
    add(name, size) {
      check(name && !name.includes('\0'), 'Invalid archive name.');
      // Preserve member spelling without allowing fake lines or bidi controls.
      const clean = name.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '\ufffd');
      const line = size + ' bytes\t' + clean;
      chars += line.length + 1;
      if (lines.length >= MAX_ENTRIES || chars > MAX_TEXT) return false;
      lines.push(line);
      return true;
    },
    finish(truncated = false) {
      return {
        text: lines.join('\n') || (truncated ? 'Directory exceeds the preview limit.' : 'Empty archive.'),
        detail: type + ' · ' + lines.length + (lines.length === 1 ? ' entry' : ' entries') +
          (truncated ? ' shown' : ''),
        truncated
      };
    }
  };
}

async function findZipEnd(handle, size) {
  check(size >= 22);
  // Search backward from the comment, at most one minimum-size directory
  // record per read. The usual no-comment case takes a single 22-byte read.
  let p = size - 22, b = await readAt(handle, p, 22);
  const limit = Math.max(0, p - 65535);
  for (;;) {
    const index = b.lastIndexOf('PK\x05\x06', 'latin1');
    if (index >= 0 && index + 22 <= b.length &&
        p + index + 22 + b.readUInt16LE(index + 20) === size) {
      return { offset: p + index, end: b.subarray(index) };
    }
    check(p > limit, 'ZIP end record missing.');
    const length = Math.min(46, p - limit);
    p -= length;
    b = Buffer.concat([await readAt(handle, p, length), b.subarray(0, 21)]);
  }
}

async function zip(handle, size) {
  const out = listing('ZIP');
  const { offset, end } = await findZipEnd(handle, size);
  const count = end.readUInt16LE(10), length = end.readUInt32LE(12), at = end.readUInt32LE(16);
  check(end.readUInt32LE(4) === 0 && count === end.readUInt16LE(8) &&
        count !== 0xffff && at !== 0xffffffff && length !== 0xffffffff,
        'Split and ZIP64 archives are outside the preview limits.');
  check(at + length === offset && count * 46 <= length && (count || !at));
  const dir = await readAt(handle, at, Math.min(length, MAX_DIRECTORY));
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (i >= MAX_ENTRIES || (p + 46 > dir.length && dir.length < length)) return out.finish(true);
    check(p + 46 <= dir.length && dir.readUInt32LE(p) === 0x02014b50);
    const flags = dir.readUInt16LE(p + 8);
    const packed = dir.readUInt32LE(p + 20), bytes = dir.readUInt32LE(p + 24);
    const n = dir.readUInt16LE(p + 28), extra = dir.readUInt16LE(p + 30), comment = dir.readUInt16LE(p + 32);
    const local = dir.readUInt32LE(p + 42);
    check(!(flags & 0x2041) && bytes !== 0xffffffff && dir.readUInt16LE(p + 34) === 0,
          'Encrypted, split and ZIP64 entries cannot be previewed.');
    check(n > 0 && local + 30 + packed <= at && p + 46 + n + extra + comment <= length);
    if (p + 46 + n > dir.length) return out.finish(true);
    const name = new TextDecoder('utf-8', { fatal: Boolean(flags & 0x800) })
      .decode(dir.subarray(p + 46, p + 46 + n));
    if (!out.add(name, bytes)) return out.finish(true);
    p += 46 + n + extra + comment;
  }
  check(p === length);
  return out.finish();
}

function octal(header, start, n) {
  const input = header.toString('latin1', start, start + n);
  check(/^[ ]*[0-7]+[\0 ]*$/.test(input), 'Invalid TAR numeric field.');
  return parseInt(input.trim(), 8);
}

function tarIndex(type) {
  const out = listing(type);
  let next = 0, zeros = 0;
  return {
    get next() { return next; },
    get done() { return zeros === 2; },
    finish: out.finish,
    header(block) {
      if (block.every(c => c === 0)) {
        zeros++;
        next += 512;
        return true;
      }
      check(!zeros && block.toString('latin1', 257, 262) === 'ustar',
            'This is not a supported TAR archive.');
      let checksum = 0;
      for (let i = 0; i < 512; i++) checksum += i >= 148 && i < 156 ? 32 : block[i];
      check(checksum === octal(block, 148, 8), 'Invalid TAR header checksum.');
      const kind = block[156];
      // Decline PAX overrides, GNU long names and sparse maps. They would
      // require reading special member bodies to interpret the following item.
      check([0, 48, 49, 50, 53].includes(kind), 'Extended TAR headers are unsupported.');
      const length = octal(block, 124, 12);
      check(![49, 50, 53].includes(kind) || !length);
      const field = (start, size) => block.toString('utf8', start, start + size).split('\0', 1)[0];
      const prefix = block[262] === 0 ? field(345, 155) : '';
      const name = (prefix ? prefix + '/' : '') + field(0, 100);
      next += 512 + Math.ceil(length / 512) * 512;
      return out.add(name, length);
    }
  };
}

async function tar(handle, size) {
  const index = tarIndex('TAR');
  while (!index.done) {
    check(index.next + 512 <= size, 'Incomplete TAR archive.');
    if (!index.header(await readAt(handle, index.next, 512))) return index.finish(true);
  }
  return index.finish();
}

async function tgz(handle, size) {
  check(size <= MAX_GZIP, 'Compressed TAR preview accepts up to 4 MiB.');
  const index = tarIndex('TAR.GZ');
  const header = Buffer.alloc(512);
  let offset = 0;
  // Gzip is sequential. Inflate only a bounded prefix and copy only the TAR
  // headers. Skip member bytes, including data that resembles further headers.
  const decoder = createGunzip({ chunkSize: 16384 });
  decoder.end(await readAt(handle, 0, size));
  for await (const chunk of decoder) {
    const end = offset + chunk.length;
    if (end > MAX_INFLATED) return index.finish(true);
    while (!index.done && index.next < end) {
      const from = Math.max(index.next, offset);
      const to = Math.min(index.next + 512, end);
      chunk.copy(header, from - index.next, from - offset, to - offset);
      if (to < index.next + 512) break;
      if (!index.header(header)) return index.finish(true);
    }
    offset = end;
  }
  check(index.done, 'Incomplete compressed TAR archive.');
  return index.finish();
}

async function listArchive(file, format) {
  const reader = format === 'zip' ? zip : format === 'tar' ? tar :
    ['tgz', 'gz', 'tar.gz'].includes(format) ? tgz : null;
  check(reader, 'Archive format has no directory preview.');
  check(typeof file === 'string' && !/^[\\/]{2}/.test(file), 'Expected a local archive path.');
  const absolute = path.resolve(file);
  const root = path.parse(absolute).root;
  let name = root, before;
  for (const component of absolute.slice(root.length).split(path.sep)) {
    name = path.join(name, component);
    before = await fs.lstat(name);
    check(!before.isSymbolicLink(), 'Linked archive paths are not allowed.');
  }
  check(before.isFile() && Number.isSafeInteger(before.size), 'Expected a regular archive file.');
  const handle = await fs.open(absolute, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) |
    (constants.O_NONBLOCK || 0));
  const verify = async () => {
    const current = await handle.stat();
    check(current.isFile() && ['dev', 'ino', 'size', 'mtimeMs', 'ctimeMs'].every(k => current[k] === before[k]),
          'Archive changed during inspection.');
  };
  try {
    await verify();
    const result = await reader(handle, before.size);
    await verify();
    return result;
  } finally {
    await handle.close();
  }
}

module.exports = { listArchive };
