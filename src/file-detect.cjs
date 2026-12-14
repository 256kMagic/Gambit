'use strict';

// File inspection only. No filesystem access, archive inflation, rendering,
// protocol decoding, or lookups. A basename alone never enables media playback.
const PREFIX = 1024 * 1024;
const TEXT = new Set(('txt md markdown mdx rst csv tsv log json jsonl ndjson yaml yml toml ini cfg conf ' +
  'env xml html htm xhtml svg css scss less js cjs mjs jsx ts tsx vue svelte py rb php go rs c cpp cc h ' +
  'hpp java kt swift cs sh bash zsh ps1 bat cmd sql lua r dart scala pl tex diff patch gitignore ' +
  'dockerfile makefile vtt srt ipynb eml properties ndjson graphql proto gradle').split(' '));
const PCAP = new Map([
  ['d4c3b2a1', [true, false]], ['a1b2c3d4', [false, false]],
  ['4d3cb2a1', [true, true]], ['a1b23c4d', [false, true]]
]);
const NG = '0a0d0d0a';
const documentType = (format, mime) => ({ kind: 'document', format, mime });
const media = (kind, format, subtype = format) => ({ kind, format, mime: kind + '/' + subtype });
const archive = (format, subtype) => ({ kind: 'archive', format, mime: 'application/' + subtype });
const unknown = reason => ({ kind: 'unknown', format: 'binary', mime: 'application/octet-stream', reason });

function prefix(buffer, totalBytes) {
  if (!(buffer instanceof Uint8Array)) throw TypeError('Expected a byte buffer');
  const total = Number.isSafeInteger(totalBytes) && totalBytes >= 0 ? totalBytes : buffer.byteLength;
  return { bytes: Buffer.from(buffer.buffer, buffer.byteOffset, Math.min(PREFIX, total, buffer.byteLength)), total };
}

function decode(buffer, encoding, partial) {
  const charset = encoding.toLowerCase().replace(/^utf(8|16)/, 'utf-$1');
  if (!['utf-8', 'utf-16le', 'utf-16be'].includes(charset)) throw TypeError('Unsupported text encoding');
  // A prefix can end inside a code point. Ignore only the unfinished suffix.
  const text = new TextDecoder(charset, { fatal: true }).decode(buffer, { stream: partial });
  if (/[\x00-\x08\x0b\x0e-\x1f\x7f-\x9f]/u.test(text)) throw TypeError('Binary control characters');
  return text;
}

function decodeText(buffer, encoding = 'utf-8') {
  return decode(buffer, encoding, true);
}

const ARCHIVES = [
  ['377abcaf271c', '7z', 'x-7z-compressed'], ['526172211a07', 'rar', 'vnd.rar'],
  ['1f8b08', 'gz', 'gzip'], ['425a68', 'bz2', 'x-bzip2'], ['fd377a585a00', 'xz', 'x-xz'],
  ['28b52ffd', 'zst', 'zstd'], ['04224d18', 'lz4', 'x-lz4'], ['4c5a4950', 'lz', 'x-lzip'],
  ['4d534346', 'cab', 'vnd.ms-cab-compressed'], ['213c617263683e0a', 'ar', 'x-archive']
];
const OFFICE = [
  ['word/document.xml', 'docx', 'wordprocessingml.document'],
  ['xl/workbook.xml', 'xlsx', 'spreadsheetml.sheet'],
  ['ppt/presentation.xml', 'pptx', 'presentationml.presentation']
];
const ODF = { text: 'odt', spreadsheet: 'ods', presentation: 'odp', graphics: 'odg', formula: 'odf',
  'text-template': 'ott', 'spreadsheet-template': 'ots', 'presentation-template': 'otp' };

function zipType(b) {
  // Trust only the names in complete ZIP headers. Never search file contents
  // for embedded Office names or use a renamed .docx as evidence.
  let p = 0;
  while (p + 30 <= b.length) {
    const tag = b.readUInt32LE(p);
    const central = tag === 0x02014b50;
    if ((!central && tag !== 0x04034b50) || (central && p + 46 > b.length)) break;
    const base = p + (central ? 2 : 0);
    const start = p + (central ? 46 : 30);
    const end = start + b.readUInt16LE(base + 26);
    const data = end + b.readUInt16LE(base + 28);
    if (data > b.length) break;
    const name = b.toString('latin1', start, end);
    for (const [entry, format, subtype] of OFFICE) {
      if (name === entry) return documentType(format, 'application/vnd.openxmlformats-officedocument.' + subtype);
    }
    const size = b.readUInt32LE(base + 18);
    if (central) {
      p = data + b.readUInt16LE(p + 32);
      continue;
    }
    if (name === 'mimetype' && b.readUInt16LE(p + 8) === 0 && size <= 128 && data + size <= b.length) {
      const mime = b.toString('latin1', data, data + size);
      if (mime === 'application/epub+zip') return documentType('epub', mime);
      const kind = /^application\/vnd\.oasis\.opendocument\.([a-z-]+)$/.exec(mime)?.[1];
      if (Object.hasOwn(ODF, kind)) return documentType(ODF[kind], mime);
    }
    if (b.readUInt16LE(p + 6) & 8) {
      // Data descriptor. Skip unknown content via the central directory when
      // its end record and directory are both in this prefix.
      const eocd = b.lastIndexOf('PK\x05\x06', 'latin1');
      if (eocd < data || eocd + 22 > b.length) break;
      const next = b.readUInt32LE(eocd + 16);
      if (next < data || next >= eocd || b.readUInt32LE(next) !== 0x02014b50) break;
      p = next;
    } else p = data + size;
  }
  return archive('zip', 'zip');
}

function isoMedia(b, ext) {
  const size = b.readUInt32BE(0);
  if (size < 16) return unknown('Incomplete media container header.');
  const brands = new Set([b.toString('latin1', 8, 12)]);
  for (let i = 16; i + 4 <= Math.min(size, b.length, 512); i += 4) brands.add(b.toString('latin1', i, i + 4));
  const has = (...items) => items.some(s => brands.has(s));
  if (has('avif', 'avis')) return media('image', 'avif');
  if (has('heic', 'heix', 'hevc', 'hevx')) return media('image', 'heic');
  if (has('mif1', 'msf1', 'heif')) return media('image', 'heif');
  if (has('jp2 ')) return media('image', 'jp2');
  if (has('qt  ')) return media('video', 'mov', 'quicktime');
  if (has('M4B ')) return media('audio', 'm4b', 'mp4');
  if (has('M4A ', 'M4P ', 'F4A ')) return media('audio', ext === 'm4b' ? 'm4b' : 'm4a', 'mp4');
  if (has('M4V ', 'F4V ', 'avc1')) return media('video', 'mp4');
  if ([...brands].some(s => s.startsWith('3g'))) return media('video', '3gp', '3gpp');
  // Generic ISO brands occur on both audio and video. Inspect track handlers
  // in the bounded movie header, skipping the media data.
  const tracks = new Set();
  function boxes(start, end, depth) {
    for (let p = start; p + 8 <= end;) {
      const n = b.readUInt32BE(p);
      const tag = b.toString('latin1', p + 4, p + 8);
      if (n < 8) break;
      const next = Math.min(end, p + n);
      if (tag === 'hdlr' && p + 20 <= next) tracks.add(b.toString('latin1', p + 16, p + 20));
      if (tag === ['moov', 'trak', 'mdia'][depth]) boxes(p + 8, next, depth + 1);
      p = next;
    }
  }
  boxes(size, b.length, 0);
  if (tracks.has('vide')) return media('video', 'mp4');
  if (tracks.has('soun') || ext === 'm4b' || ext === 'm4a') {
    return media('audio', ext === 'm4b' ? 'm4b' : 'm4a', 'mp4');
  }
  if ([...brands].some(s => /^(?:iso[m0-9]|mp4[12]|dash|MSNV)$/.test(s))) return media('video', 'mp4');
  return unknown('Unrecognized ISO media brand.');
}

function detect(buffer, filename = '', totalBytes) {
  const { bytes: b, total } = prefix(buffer, totalBytes);
  const ext = String(filename).toLowerCase().split(/[./\\]/).pop();
  const hex = b.toString('hex', 0, 16);
  const magic = hex.slice(0, 8);
  const tag = b.toString('latin1', 0, 4);
  const form = b.toString('latin1', 8, 12);
  if (PCAP.has(magic) || magic === NG) {
    return { kind: 'capture', format: magic === NG ? 'pcapng' : 'pcap',
      mime: magic === NG ? 'application/x-pcapng' : 'application/vnd.tcpdump.pcap' };
  }
  if (/^(?:4d5a|7f454c46|cafebabe|cefaedfe|cffaedfe|feedface|feedfacf|0061736d)/.test(hex)) {
    return unknown('Executable or bytecode content.');
  }
  if (hex.startsWith('89504e470d0a1a0a')) return media('image', 'png');
  if (hex.startsWith('ffd8ff')) return media('image', 'jpeg');
  if (/^GIF8[79]a/.test(b.toString('latin1', 0, 6))) return media('image', 'gif');
  if (tag === 'RIFF' && form === 'WEBP') return media('image', 'webp');
  if (tag.startsWith('BM') && b.length >= 18 && [12, 40, 52, 56, 64, 108, 124].includes(b.readUInt32LE(14))) return media('image', 'bmp');
  if (['49492a00', '4d4d002a', '49492b00', '4d4d002b'].includes(magic)) return media('image', 'tiff');
  if (magic === '00000100' && b.length >= 6 && b.readUInt16LE(4)) return media('image', 'ico', 'x-icon');
  if (hex.startsWith('0000000c4a584c200d0a870a') || hex.startsWith('ff0a')) return media('image', 'jxl');
  if (b.length >= 12 && b.toString('latin1', 4, 8) === 'ftyp') return isoMedia(b, ext);
  if (tag === 'RIFF' && form === 'AVI ') return media('video', 'avi', 'x-msvideo');
  if (['RIFF', 'RF64', 'BW64'].includes(tag) && form === 'WAVE') return media('audio', 'wav');
  if (tag === 'FORM' && ['AIFF', 'AIFC'].includes(form)) return media('audio', 'aiff', 'x-aiff');
  if (tag === 'fLaC') return media('audio', 'flac');
  if (tag === 'MThd') return media('audio', 'mid', 'midi');
  if (tag === '.snd') return media('audio', 'au', 'basic');
  if (b.toString('latin1', 0, 6) === '#!AMR\n') return media('audio', 'amr');
  if (tag === 'OggS') {
    const head = b.toString('latin1', 0, 4096);
    if (head.includes('\x80theora')) return media('video', 'ogv', 'ogg');
    return media('audio', head.includes('OpusHead') ? 'opus' : 'ogg', 'ogg');
  }
  if (magic === '1a45dfa3') {
    const header = b.toString('latin1', 0, 4096);
    const webm = header.includes('webm');
    const audio = !header.includes('V_') && (header.includes('A_') || ['mka', 'weba'].includes(ext));
    return media(audio ? 'audio' : 'video', webm ? 'webm' : audio ? 'mka' : 'mkv', webm ? 'webm' : 'x-matroska');
  }
  if (tag === 'FLV\x01') return media('video', 'flv', 'x-flv');
  if (magic === '000001ba') return media('video', 'mpeg');
  if (b[0] === 71 && b[188] === 71 && b[376] === 71 && b[564] === 71) return media('video', 'ts', 'mp2t');
  if (hex.startsWith('3026b2758e66cf11a6d900aa0062ce6c')) {
    return ext === 'wma' ? media('audio', 'wma', 'x-ms-wma') : media('video', 'wmv', 'x-ms-wmv');
  }
  if (tag.startsWith('ID3') && [2, 3, 4].includes(b[3])) return media('audio', 'mp3', 'mpeg');
  if (b.length >= 7 && b[0] === 255 && (b[1] & 246) === 240 && (b[2] & 60) < 52) return media('audio', 'aac');
  if (b.length >= 4 && b[0] === 255 && (b[1] & 224) === 224 && (b[1] & 24) !== 8 &&
      (b[1] & 6) === 2 && (b[2] & 12) !== 12 && (b[2] >> 4) > 0 && (b[2] >> 4) < 15) return media('audio', 'mp3', 'mpeg');
  if (tag === '%PDF' && b[4] === 45) return documentType('pdf', 'application/pdf');
  if (/^\{\\rtf\d/.test(b.toString('latin1', 0, 6))) return documentType('rtf', 'application/rtf');
  if (hex.startsWith('d0cf11e0a1b11ae1')) {
    for (const [name, format, mime] of [['WordDocument', 'doc', 'msword'], ['Workbook', 'xls', 'vnd.ms-excel'],
      ['PowerPoint Document', 'ppt', 'vnd.ms-powerpoint']]) {
      if (b.includes(Buffer.from(name + '\0', 'utf16le'))) return documentType(format, 'application/' + mime);
    }
    return documentType('ole', 'application/x-ole-storage');
  }
  if (['504b0304', '504b0506', '504b0708'].includes(magic)) return zipType(b);
  if (hex.startsWith('1f8b08') && /(?:\.tgz|\.tar\.gz)$/i.test(filename)) return archive('tgz', 'gzip');
  for (const [signature, format, subtype] of ARCHIVES) {
    if (hex.startsWith(signature)) return archive(format, subtype);
  }
  if (b.toString('latin1', 257, 262) === 'ustar') return archive('tar', 'x-tar');
  if (b.toString('latin1', 32769, 32774) === 'CD001') return archive('iso', 'x-iso9660-image');
  if (!b.length && (total || !TEXT.has(ext))) return unknown('No readable bytes.');
  if (/^(?:fffe0000|0000feff)/.test(hex)) return unknown('UTF-32 text requires conversion.');
  const encoding = hex.startsWith('fffe') ? 'utf-16le' : hex.startsWith('feff') ? 'utf-16be' : 'utf-8';
  try {
    const text = decode(b, encoding, total > b.length);
    if (!text && total > b.length) return unknown('No complete text characters.');
    let format = TEXT.has(ext) ? ext : 'txt';
    if (/^\s*(?:<\?xml[^>]*>\s*)?<svg\b/i.test(text)) format = 'svg';
    else if (/^\s*(?:<!doctype\s+html\b|<html\b)/i.test(text)) format = 'html';
    return { kind: 'text', format, mime: 'text/plain', encoding };
  } catch {
    return unknown('Unrecognized binary data or unsupported text encoding.');
  }
}

const LINKS = new Map([
  [0, 'Loopback'], [1, 'Ethernet'], [6, 'Token Ring'], [9, 'PPP'], [101, 'Raw IP'],
  [105, 'IEEE 802.11'], [108, 'Loopback'], [113, 'Linux cooked'], [127, 'Radiotap'],
  [228, 'IPv4'], [229, 'IPv6'], [276, 'Linux cooked v2']
]);
const BILLION = 1_000_000_000n;
const padded = n => Math.ceil(n / 4) * 4;

function utc(nanos) {
  const fraction = ((nanos % BILLION) + BILLION) % BILLION;
  const seconds = (nanos - fraction) / BILLION;
  const d = new Date(Number(seconds) * 1000);
  if (!Number.isFinite(d.valueOf())) return 'outside calendar range';
  return d.toISOString().slice(0, -5) + '.' + String(fraction).padStart(9, '0') + 'Z';
}

function previewCapture(buffer, totalBytes) {
  const { bytes: b, total } = prefix(buffer, totalBytes);
  const magic = b.toString('hex', 0, 4);
  const ng = magic === NG;
  if (!ng && !PCAP.has(magic)) {
    return { text: 'Missing or unsupported capture header.', detail: 'Unknown capture', truncated: true };
  }
  const [initialLE, nano] = PCAP.get(magic) || [];
  let le = initialLE;
  const u16 = p => le ? b.readUInt16LE(p) : b.readUInt16BE(p);
  const u32 = p => le ? b.readUInt32LE(p) : b.readUInt32BE(p);
  const links = new Set();
  let packets = 0, saved = 0, original = 0, shortest = Infinity, longest = 0;
  let first, last, timed = 0, pos = 0, blocks = 0, sections = 0, interfaces = 0;
  let issue = '';
  function packet(size, wire, timestamp) {
    packets++;
    saved += size;
    original += wire;
    shortest = Math.min(shortest, size);
    longest = Math.max(longest, size);
    if (timestamp !== undefined) {
      timed++;
      if (first === undefined || timestamp < first) first = timestamp;
      if (last === undefined || timestamp > last) last = timestamp;
    }
  }
  function classic() {
    if (b.length < 24) return 'Incomplete PCAP header.';
    if (u16(4) !== 2) return 'Unsupported PCAP version.';
    const snap = u32(16);
    links.add(u32(20) & 0xffff);
    pos = 24;
    while (pos < b.length) {
      if (pos + 16 > b.length) return 'Incomplete packet header.';
      const fraction = u32(pos + 4), size = u32(pos + 8), wire = u32(pos + 12);
      if (fraction >= (nano ? 1e9 : 1e6) || size > wire || (snap && size > snap)) {
        return 'Inconsistent packet header.';
      }
      if (pos + 16 + size > b.length) return 'Partial packet omitted.';
      packet(size, wire, BigInt(u32(pos)) * BILLION + BigInt(fraction) * (nano ? 1n : 1000n));
      pos += 16 + size;
    }
    return '';
  }

  function nextGeneration() {
    let devices = [];
    while (pos < b.length) {
      if (pos + 12 > b.length) return 'Incomplete block header.';
      if (b.readUInt32BE(pos) === 0x0a0d0d0a) {
        const bom = b.readUInt32BE(pos + 8);
        if (bom !== 0x1a2b3c4d && bom !== 0x4d3c2b1a) return 'Invalid section byte order.';
        le = bom === 0x4d3c2b1a;
      }
      const type = u32(pos), length = u32(pos + 4);
      const next = pos + length, end = next - 4;
      if (length < 12 || length % 4) return 'Invalid block length.';
      if (next > b.length) return 'Partial block omitted.';
      if (u32(end) !== length) return 'Inconsistent block trailer.';
      if (type === 0x0a0d0d0a) {
        if (length < 28 || u16(pos + 12) !== 1) return 'Invalid or unsupported section.';
        sections++;
        devices = [];
      } else if (type === 1) {
        if (length < 20) return 'Incomplete interface description.';
        const info = { snap: u32(pos + 12), units: 1_000_000n, offset: 0n };
        // Only time resolution and time offset. Ignore names, comments and
        // addresses, and skip all padding and packet data using header lengths.
        for (let p = pos + 16; p < end;) {
          if (p + 4 > end) return 'Incomplete interface option.';
          const code = u16(p), n = u16(p + 2);
          p += 4;
          if (p + padded(n) > end) return 'Invalid interface option length.';
          if (code === 0) break;
          if (code === 9) {
            if (n !== 1) return 'Invalid timestamp resolution.';
            info.units = (b[p] & 128 ? 2n : 10n) ** BigInt(b[p] & 127);
          }
          if (code === 14) {
            if (n !== 8) return 'Invalid timestamp offset.';
            info.offset = le ? b.readBigInt64LE(p) : b.readBigInt64BE(p);
          }
          p += padded(n);
        }
        devices.push(info);
        links.add(u16(pos + 8));
        interfaces++;
      } else if (type === 6 || type === 2) {
        if (length < 32) return 'Incomplete packet block.';
        const device = devices[type === 6 ? u32(pos + 8) : u16(pos + 8)];
        const size = u32(pos + 20), wire = u32(pos + 24);
        if (!device || size > wire || (device.snap && size > device.snap) ||
            pos + 28 + padded(size) > end) return 'Inconsistent packet block.';
        const ticks = BigInt(u32(pos + 12)) << 32n | BigInt(u32(pos + 16));
        packet(size, wire, device.offset * BILLION + ticks * BILLION / device.units);
      } else if (type === 3) {
        if (!devices.length || length < 16) return 'Incomplete simple packet block.';
        const wire = u32(pos + 8), size = Math.min(wire, devices[0].snap || wire);
        if (padded(size) + 16 !== length) return 'Inconsistent simple packet block.';
        packet(size, wire);
      }
      blocks++;
      pos = next;
    }
    return '';
  }

  issue = ng ? nextGeneration() : classic();
  const partial = total > b.length;
  const type = ng ? 'PCAPNG' : 'PCAP';
  const detail = type + ' · ' + packets + (packets === 1 ? ' packet' : ' packets') +
    (ng ? ' · ' + blocks + (blocks === 1 ? ' block' : ' blocks') : '');
  const names = [...links].slice(0, 12).map(id => (LINKS.get(id) || 'Other') + ' (' + id + ')');
  const lines = [
    detail,
    ng ? 'Sections  ' + sections + '  ·  Interfaces  ' + interfaces
       : (le ? 'Little-endian' : 'Big-endian') + '  ·  ' + (nano ? 'Nanosecond' : 'Microsecond') + ' timestamps',
    'Link type  ' + (names.join(', ') || 'unknown') + (links.size > 12 ? ' and others' : ''),
    'Complete records through byte ' + pos + ' of ' + total,
    'Captured bytes  ' + saved + '  ·  Original bytes  ' + original
  ];
  if (packets) lines.push('Captured packet size  ' + shortest + '–' + longest + ' bytes');
  if (timed) lines.push('Earliest  ' + utc(first), 'Latest    ' + utc(last), 'Timestamped packets  ' + timed);
  else lines.push('Time range unavailable.');
  if (partial) lines.push('Prefix only. Counts cover complete records in the first ' + b.length + ' bytes.');
  if (issue) lines.push(issue);
  lines.push('Header summary only. Packet contents and addresses are omitted.');
  return { text: lines.join('\n'), detail, truncated: partial || Boolean(issue) };
}

module.exports = { detect, decodeText, previewCapture };
