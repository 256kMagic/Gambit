'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');

// The only executable accepted is the reviewed static Windows build next to
// this installation. No search of PATH, the media directory or user settings.
const packaged = path.basename(path.dirname(__dirname)) === 'app.asar';
const executable = path.join(__dirname, packaged ? '../../../..' : '../dist', 'tools/gambit-media/ffmpeg.exe');
const sha256 = '3256173f3f8bffd7df12227c68adf68025edb1832273a9530688a7bb1ed8edec';
const demuxers = new Map();
for (const [format, suffixes] of Object.entries({
  mov: 'm4b m4a mp4 m4v mov 3gp 3g2', matroska: 'mkv mka webm weba', avi: 'avi',
  asf: 'wma wmv asf', mpeg: 'mpg mpeg', mpegts: 'mts m2ts ts', ogg: 'ogg ogv oga opus',
  mp3: 'mp3', aac: 'aac', flac: 'flac', wav: 'wav', aiff: 'aiff aif aifc', ape: 'ape',
  flv: 'flv', au: 'au snd', amr: 'amr'
})) for (const suffix of suffixes.split(' ')) demuxers.set('.' + suffix, format);

function local(name) {
  if (typeof name !== 'string' || !path.isAbsolute(name) || /^[\\/]{2}|[\0-\x1f]/.test(name)) return false;
  if (process.platform !== 'win32') return true;
  if (!/^[A-Za-z]:[\\/]/.test(name) || name.slice(2).includes(':')) return false;
  return !name.slice(3).split(/[\\/]/).some(part =>
    /^(?:con|aux|nul|prn|com\d|lpt\d)(?:\.|$)|[ .]$/i.test(part));
}

async function checked(name, directory = false) {
  if (!local(name)) throw Error();
  const info = await fs.lstat(name);
  if (directory ? !info.isDirectory() : !info.isFile()) throw Error();
  const real = await fs.realpath(name);
  if (!local(real)) throw Error();
  return real;
}

// Scan ISO BMFF box headers by position. Never read mdat, artwork, an
// entire movie box, or allocate according to an unchecked file length.
function reader(file, size) {
  let reads = 4096, bytes = 2 * 1024 * 1024;
  async function read(offset, length) {
    if (--reads < 0 || !Number.isSafeInteger(offset) || offset < 0 || length < 0 ||
        length > bytes || offset + length > size) throw Error();
    bytes -= length;
    const data = Buffer.alloc(length);
    const result = await file.read(data, 0, length, offset);
    if (result.bytesRead !== length) throw Error();
    return data;
  }
  async function boxes(parent) {
    const result = [];
    let pos = parent.start;
    while (pos < parent.end) {
      const remaining = parent.end - pos;
      if (remaining < 8) throw Error();
      const head = await read(pos, 8);
      let length = head.readUInt32BE(0) || remaining;
      const header = length === 1 ? 16 : 8;
      if (header > remaining) throw Error();
      if (header === 16) length = Number((await read(pos + 8, 8)).readBigUInt64BE(0));
      if (!Number.isSafeInteger(length) || length < header || length > remaining) throw Error();
      result.push({ name: head.toString('latin1', 4, 8), start: pos + header, end: pos + length });
      pos += length;
    }
    return result;
  }
  function prefix(box, count) {
    return read(box.start, Math.min(count, box.end - box.start));
  }
  return { boxes, prefix };
}

function clock(data) {
  const version = data[0];
  if (version !== 0 && version !== 1) return 0;
  const scale = data.readUInt32BE(version ? 20 : 12);
  const ticks = version ? data.readBigUInt64BE(24) : BigInt(data.readUInt32BE(16));
  if (!scale || !ticks || ticks === (version ? 0xffffffffffffffffn : 0xffffffffn)) return 0;
  const seconds = Number(ticks) / scale;
  return seconds <= 366 * 86400 ? seconds : 0;
}

function nero(data, duration) {
  // Nero chpl timestamps are 100 ns units, unrelated to the movie timescale.
  if (data[0] !== 0 && data[0] !== 1) return [];
  let pos = data[0] === 1 ? 8 : 4;
  const count = data.readUInt8(pos++), chapters = [];
  for (let n = 0; n < count; n++) {
    const start = Number(data.readBigUInt64BE(pos)) / 1e7;
    pos += 8;
    const length = data.readUInt8(pos++);
    if (pos + length > data.length || start >= duration || start <= (chapters.at(-1)?.start ?? -1)) return [];
    const title = data.toString('utf8', pos, pos + length)
      .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ').trim();
    chapters.push({ title: title || 'Chapter ' + (n + 1), start });
    pos += length;
  }
  return chapters;
}

async function probe(name) {
  const empty = { duration: 0, chapters: [], detail: '' };
  let file;
  try {
    const suffix = path.extname(name).toLowerCase();
    if (demuxers.get(suffix) !== 'mov') return empty;
    file = await fs.open(await checked(name), 'r');
    const { size } = await file.stat();
    if (!Number.isSafeInteger(size)) return empty;
    const { boxes, prefix } = reader(file, size);
    const find = (list, type) => list.find(x => x.name === type);
    const movie = find(await boxes({ start: 0, end: size }), 'moov');
    if (!movie) return empty;
    const contents = await boxes(movie);
    const header = find(contents, 'mvhd');
    if (!header) return empty;
    const duration = clock(await prefix(header, 32));
    if (!duration) return empty;
    let chapters = [];
    const tags = find(contents, 'udta');
    if (tags) {
      try {
        const index = find(await boxes(tags), 'chpl');
        if (index) chapters = nero(await prefix(index, 68 * 1024), duration);
      } catch { /* Ignore a malformed optional index. */ }
    }
    let video = false, audio = false;
    for (const track of contents.filter(x => x.name === 'trak').slice(0, 32)) {
      const media = find(await boxes(track), 'mdia');
      if (!media) continue;
      const handler = find(await boxes(media), 'hdlr');
      if (!handler) continue;
      const type = (await prefix(handler, 12)).toString('latin1', 8, 12);
      video ||= type === 'vide';
      audio ||= type === 'soun';
    }
    // M4B/M4A album art is not a playable movie.
    const kind = ['.m4b', '.m4a'].includes(suffix) ? 'audio' : video ? 'video' : audio ? 'audio' : undefined;
    const detail = suffix.slice(1).toUpperCase() + (chapters.length ?
      ' · ' + chapters.length + (chapters.length === 1 ? ' chapter' : ' chapters') : '');
    return { duration, chapters, detail, ...(kind && { kind }) };
  } catch { return empty; }
  finally { await file?.close().catch(() => {}); }
}

class ConversionError extends Error {}
function canceled() {
  return Object.assign(new ConversionError('Conversion canceled.'), { name: 'AbortError' });
}

async function verify(signal) {
  let file;
  try {
    const binary = await checked(executable);
    if (path.relative(binary, executable)) throw Error();
    file = await fs.open(binary, 'r');
    const hash = createHash('sha256');
    for await (const chunk of file.createReadStream({ highWaterMark: 1024 * 1024, autoClose: false })) {
      if (signal?.aborted) throw canceled();
      hash.update(chunk);
    }
    if (hash.digest('hex') !== sha256) throw Error();
  } catch {
    if (signal?.aborted) throw canceled();
    throw new ConversionError('The verified offline media converter is unavailable.');
  } finally { await file?.close().catch(() => {}); }
}

function args(format, video, limit) {
  // Force the demuxer, and provide *only* inherited, seekable input/output
  // descriptors. No file, HTTP, nested playlist, or subtitle protocols.
  return [
    '-nostdin', '-hide_banner', '-loglevel', 'error', '-xerror', '-max_alloc', '134217728',
    '-filter_threads', '2', '-threads', '2', '-max_streams', '32', '-max_pixels', '33554432',
    '-protocol_whitelist', 'fd', '-probesize', '8388608', '-analyzeduration', '15000000',
    '-f', format, ...(format === 'mov' ? ['-enable_drefs', '0', '-use_absolute_path', '0'] : []),
    '-i', 'fd:', '-map_metadata', '-1', '-map_metadata:s', '-1', '-map_chapters', '-1', '-sn', '-dn',
    ...(video ? [
      '-map', '0:V:0', '-map', '0:a:0?', '-c:v', 'libvpx-vp9', '-deadline', 'realtime',
      '-cpu-used', '6', '-threads:v', '2', '-pix_fmt', 'yuv420p', '-b:v', '1600k', '-fpsmax', '30',
      '-vf', "scale='min(1280,iw)':'min(720,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
      '-c:a', 'libopus', '-b:a', '112k', '-ar', '48000'
    ] : [
      '-map', '0:a:0', '-vn', '-c:a', 'libmp3lame', '-b:a', '128k', '-ar', '44100'
    ]),
    '-ac', '2', '-fs', String(limit), '-f', video ? 'webm' : 'mp3', 'fd:'
  ];
}

async function run(command, input, output, signal) {
  if (signal?.aborted) throw canceled();
  const child = spawn(executable, command, {
    shell: false, windowsHide: true, cwd: path.dirname(executable),
    stdio: [input.fd, output.fd, 'ignore'], env: { SystemRoot: process.env.SystemRoot }
  });
  const stop = () => child.kill('SIGKILL');
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; stop(); }, 60 * 60 * 1000);
  signal?.addEventListener('abort', stop, { once: true });
  try {
    const code = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    });
    if (signal?.aborted) throw canceled();
    if (timedOut) throw new ConversionError('Conversion exceeded the one-hour limit.');
    if (code !== 0) throw new ConversionError('Could not convert this media for playback.');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
}

// Called only after an explicit request. Ownership of a successful temporary
// file transfers to the caller, which removes it when the reader closes.
let active = false;
async function convert(name, kind, outputDir, signal) {
  if (signal?.aborted) throw canceled();
  if (active) throw new ConversionError('A media conversion is already running.');
  active = true;
  let input, output, filename, keep = false;
  try {
    const format = demuxers.get(path.extname(name).toLowerCase());
    const video = kind === 'video';
    if (!format || (!video && kind !== 'audio')) throw new ConversionError('Unsupported offline media format.');
    input = await fs.open(await checked(name), 'r');
    // Keep the spelling returned by mkdtemp. On Windows os.tmpdir() can
    // use different casing from realpath even for the same directory.
    const realDirectory = await checked(outputDir, true);
    if (path.relative(realDirectory, outputDir)) throw Error();
    const directory = path.resolve(outputDir);
    const { bavail, bsize } = await fs.statfs(directory);
    const limit = Math.min((video ? 4 : 1) * 1024 ** 3, bavail * bsize - 512 * 1024 ** 2);
    if (limit < 1024 ** 2) throw new ConversionError('Insufficient free space for conversion.');
    await verify(signal);
    filename = path.join(directory, 'playback-' + randomUUID() + (video ? '.webm' : '.mp3'));
    output = await fs.open(filename, 'wx', 0o600);
    await run(args(format, video, limit), input, output, signal);
    const { size } = await output.stat();
    if (!size || size >= limit) throw new ConversionError('Output is empty or exceeds the playback size limit.');
    if (signal?.aborted) throw canceled();
    keep = true;
    return { path: filename, mime: video ? 'video/webm' : 'audio/mpeg' };
  } catch (error) {
    if (signal?.aborted) throw canceled();
    if (error instanceof ConversionError) throw error;
    throw new ConversionError('Offline conversion needs a local media file and a writable private folder.');
  } finally {
    await input?.close().catch(() => {});
    await output?.close().catch(() => {});
    if (output && !keep) await fs.unlink(filename).catch(() => {});
    active = false;
  }
}

module.exports = { probe, convert };
