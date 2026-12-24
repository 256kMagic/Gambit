'use strict';
// Read Word, Excel and PowerPoint (OOXML) files in plain JavaScript, with no
// Python or Office installed. Only the XML parts needed for text, tables and
// sheet cells are unpacked, each with a size limit, so a crafted file cannot
// expand without bound. Macros, formulas, links and embedded objects never run
// or load; a formula shows its last saved value.
const fs = require('node:fs/promises');
const zlib = require('node:zlib');

const MiB = 1024 * 1024;
const MAX_FILE = 96 * MiB, MAX_PART = 48 * MiB, MAX_TOTAL = 160 * MiB;
const MAX_SHEETS = 40, MAX_ROWS = 2000, MAX_COLS = 80, MAX_CELL = 2000;
const MAX_SLIDES = 400, MAX_TEXT = 900_000;
// Pictures in Word files (0.42): PNG, JPEG, GIF and WebP only, identified by their bytes.
const MAX_PICTURES = 30, MAX_PICTURE = 8 * MiB, MAX_PICTURES_TOTAL = 24 * MiB;
const FORMATS = {
  docx: 'word', docm: 'word', dotx: 'word', dotm: 'word',
  xlsx: 'sheet', xlsm: 'sheet', xltx: 'sheet', xltm: 'sheet',
  pptx: 'slides', pptm: 'slides', potx: 'slides', potm: 'slides', ppsx: 'slides', ppsm: 'slides'
};

function check(ok, message = 'This Office file is damaged or outside the preview limits.') {
  if (!ok) throw Error(message);
}

// The ZIP central directory, then each needed part on demand.
function openZip(buffer) {
  check(buffer.length >= 22);
  const min = Math.max(0, buffer.length - 22 - 65535);
  let end = -1;
  for (let p = buffer.length - 22; p >= min; p--) if (buffer.readUInt32LE(p) === 0x06054b50) { end = p; break; }
  check(end >= 0);
  const count = buffer.readUInt16LE(end + 10), size = buffer.readUInt32LE(end + 12), at = buffer.readUInt32LE(end + 16);
  check(count !== 0xffff && at !== 0xffffffff && at + size <= end, 'ZIP64 and split Office files are outside the preview limits.');
  const entries = new Map();
  for (let p = at, i = 0; i < count; i++) {
    check(p + 46 <= end && buffer.readUInt32LE(p) === 0x02014b50);
    const flags = buffer.readUInt16LE(p + 8), method = buffer.readUInt16LE(p + 10);
    const packed = buffer.readUInt32LE(p + 20), bytes = buffer.readUInt32LE(p + 24);
    const n = buffer.readUInt16LE(p + 28), extra = buffer.readUInt16LE(p + 30), comment = buffer.readUInt16LE(p + 32);
    const local = buffer.readUInt32LE(p + 42);
    check(!(flags & 1), 'Password-protected Office files cannot be previewed.');
    const name = buffer.toString(flags & 0x800 ? 'utf8' : 'latin1', p + 46, p + 46 + n).replace(/\\/g, '/');
    entries.set(name.toLowerCase(), { name, method, packed, bytes, local });
    p += 46 + n + extra + comment;
  }
  let total = 0;
  return {
    has: name => entries.has(name.toLowerCase()),
    names: () => [...entries.values()].map(e => e.name),
    text(name) {
      const data = this.bytes(name);
      return data && data.toString('utf8').replace(/^\uFEFF/, '');
    },
    // A part's bytes, or null. Parts over max are refused before inflating.
    bytes(name, max = MAX_PART) {
      const e = entries.get(name.toLowerCase());
      if (!e) return null;
      // Text parts over the limit are refused; an oversized picture is only skipped.
      if (e.bytes > max) { check(max !== MAX_PART); return null; }
      check(e.bytes <= MAX_PART && (total += e.bytes) <= MAX_TOTAL);
      check(e.local + 30 <= buffer.length && buffer.readUInt32LE(e.local) === 0x04034b50);
      const start = e.local + 30 + buffer.readUInt16LE(e.local + 26) + buffer.readUInt16LE(e.local + 28);
      check(start + e.packed <= buffer.length);
      const raw = buffer.subarray(start, start + e.packed);
      let data;
      if (e.method === 0) data = raw;
      else if (e.method === 8) data = zlib.inflateRawSync(raw, { maxOutputLength: MAX_PART });
      else check(false, 'This Office file uses an unsupported compression method.');
      check(data.length <= MAX_PART);
      return data;
    }
  };
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function decode(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '';
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}
const attr = (tag, name) => { const m = new RegExp('\\s' + name + '="([^"]*)"').exec(tag); return m ? decode(m[1]) : ''; };
// Every text run inside a fragment, such as <t> or <a:t>.
function runs(xml, tag) {
  let out = '';
  const re = new RegExp('<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + tag + '>|<' + tag + '(?:\\s[^>]*)?/>', 'g');
  for (let m; (m = re.exec(xml));) out += m[1] ? decode(m[1]) : '';
  return out;
}
function relations(zip, part) {
  const slash = part.lastIndexOf('/');
  const xml = zip.text(part.slice(0, slash) + '/_rels/' + part.slice(slash + 1) + '.rels') || '';
  const base = part.slice(0, slash + 1), map = new Map();
  for (const m of xml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attr(m[0], 'Id'), target = attr(m[0], 'Target');
    if (!id || !target || attr(m[0], 'TargetMode') === 'External') continue;
    const parts = (target.startsWith('/') ? target.slice(1) : base + target).split('/');
    const clean = [];
    for (const p of parts) p === '..' ? clean.pop() : p !== '.' && clean.push(p);
    map.set(id, clean.join('/'));
  }
  return map;
}
const cellText = v => String(v).replace(/\r\n?/g, '\n').slice(0, MAX_CELL);
const mdCell = v => cellText(v).replace(/\|/g, '\\|').replace(/\n/g, '<br>').replace(/[<>]/g, c => (c === '<' ? '&lt;' : '&gt;')).replace(/&lt;br&gt;/g, ' ');

// Excel: sheets as rows of cell text, in workbook order.
function column(ref) {
  let n = 0;
  for (const ch of /^[A-Z]+/i.exec(ref)?.[0].toUpperCase() || '') n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}
function workbook(zip) {
  const main = 'xl/workbook.xml';
  const rels = relations(zip, main);
  const shared = [];
  const sst = [...rels.values()].find(t => /sharedStrings\.xml$/i.test(t)) || 'xl/sharedStrings.xml';
  for (const m of (zip.text(sst) || '').matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(runs(m[1].replace(/<rPh\b[\s\S]*?<\/rPh>/g, ''), 't'));
  const sheets = [];
  let truncated = false;
  const list = [...(zip.text(main) || '').matchAll(/<sheet\b[^>]*>/g)];
  check(list.length, 'This workbook has no sheets.');
  for (const m of list) {
    if (sheets.length >= MAX_SHEETS) { truncated = true; break; }
    const name = attr(m[0], 'name') || 'Sheet ' + (sheets.length + 1);
    const target = rels.get(attr(m[0], 'r:id'));
    const xml = target && zip.text(target);
    if (!xml) { sheets.push({ name, rows: [], note: 'Chart or other non-cell sheet' }); continue; }
    const rows = [];
    let cut = false, width = 0;
    for (const r of xml.matchAll(/<row\b([^>]*)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const index = Number(attr(r[0], 'r')) - 1;
      const at = Number.isInteger(index) && index >= 0 ? index : rows.length;
      if (at >= MAX_ROWS) { cut = true; break; }
      const row = [];
      for (const c of (r[2] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = attr(c[0], 'r'), type = attr(c[0], 't');
        const col = ref ? column(ref) : row.length;
        if (col >= MAX_COLS) { cut = true; continue; }
        const body = c[2] || '';
        const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        let value = '';
        if (type === 's') value = shared[Number(v)] ?? '';
        else if (type === 'inlineStr') value = runs(body, 't');
        else if (type === 'b') value = v === '1' ? 'TRUE' : v === '0' ? 'FALSE' : '';
        else if (v !== undefined) value = decode(v);
        if (value !== '') { row[col] = cellText(value); width = Math.max(width, col + 1); }
      }
      if (row.length) rows[at] = row;
    }
    // Drop trailing empty rows; fill gaps so the grid keeps its row numbers.
    const filled = Array.from({ length: rows.length }, (_, i) => Array.from({ length: width }, (_, j) => rows[i]?.[j] ?? ''));
    sheets.push({ name, rows: filled, ...(cut && { truncated: true }) });
    truncated ||= cut;
  }
  let text = '';
  for (const s of sheets) {
    text += (sheets.length > 1 ? '## ' + s.name + '\n' : '') + s.rows.map(r => r.join('\t')).join('\n') + '\n\n';
    if (text.length > MAX_TEXT) { text = text.slice(0, MAX_TEXT); truncated = true; break; }
  }
  const cells = sheets.reduce((n, s) => n + s.rows.reduce((m, r) => m + r.filter(Boolean).length, 0), 0);
  return { sheets, text: text.trim(), detail: sheets.length + (sheets.length === 1 ? ' sheet' : ' sheets') + ' · ' + cells.toLocaleString('en-US') + ' cells · formulas show saved values', truncated };
}

// Word: headings, paragraphs, lists and tables as Markdown.
function paragraph(xml) {
  let out = '';
  for (const m of xml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:(tab|br|cr)\b[^>]*\/>/g)) out += m[1] !== undefined ? decode(m[1]) : m[2] === 'tab' ? '\t' : '\n';
  return out;
}
// The kind of picture from its first bytes; anything else is not shown.
function pictureType(b) {
  if (b.length > 8 && b.readUInt32BE(0) === 0x89504e47) return 'image/png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 6 && /^GIF8[79]a$/.test(b.toString('latin1', 0, 6))) return 'image/gif';
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return '';
}
const KIND_NAMES = { emf: 'a Windows metafile', wmf: 'a Windows metafile', svg: 'an SVG drawing', tif: 'a TIFF picture', tiff: 'a TIFF picture', bmp: 'a BMP picture' };
function document_(zip) {
  const xml = zip.text('word/document.xml');
  check(xml, 'This Word file has no document body.');
  const rels = relations(zip, 'word/document.xml');
  const pictures = [], seen = new Map();
  let pictureBytes = 0;
  // One entry per distinct picture part, numbered in order of first use.
  function picture(id, alt, relMap = rels) {
    const target = relMap.get(id);
    if (!target) return null;
    if (seen.has(target)) return seen.get(target);
    const n = pictures.length + 1, name = target.split('/').pop().slice(0, 120), ext = name.split('.').pop().toLowerCase();
    const item = { n, name, alt };
    if (n > MAX_PICTURES) item.skipped = 'over the limit of ' + MAX_PICTURES + ' pictures';
    else {
      const data = zip.bytes(target, MAX_PICTURE);
      const mime = data ? pictureType(data) : '';
      if (!data) item.skipped = zip.has(target) ? 'larger than 8 MB' : 'missing';
      else if (!mime) item.skipped = KIND_NAMES[ext] || 'an unsupported picture type';
      else if ((pictureBytes += data.length) > MAX_PICTURES_TOTAL) item.skipped = 'over the 24 MB preview limit';
      else Object.assign(item, { mime, size: data.length, data: data.toString('base64') });
    }
    pictures.push(item);
    seen.set(target, item);
    return item;
  }
  const pictureLine = p => '[Picture ' + p.n + (p.alt ? ': ' + p.alt : '') + (p.skipped ? ' (not shown: ' + p.skipped + ')' : '') + ']';
  // Every picture reference in a block, in order (0.73): drawings, VML pictures
  // and object previews, including those in tables and inside text boxes, where
  // one drawing holds others. The alt text is the docPr of the drawing that
  // holds the picture; a fallback copy of the same picture counts once.
  function picturesIn(block, relMap = rels) {
    const found = [];
    for (const m of block.matchAll(/<a:blip\b[^>]*\br:embed="([^"]*)"|<v:imagedata\b[^>]*\br:id="([^"]*)"/g)) {
      const before = block.slice(Math.max(0, m.index - 8000), m.index);
      const docs = [...before.matchAll(/<wp:docPr\b[^>]*>/g)];
      const last = docs[docs.length - 1];
      const doc = last && !before.slice(last.index).includes('</w:drawing>') ? last[0] : '';
      const alt = (attr(doc, 'descr') || attr(doc, 'title')).replace(/[\[\]\s]+/g, ' ').trim().slice(0, 120);
      const p = picture(decode(m[1] || m[2]), alt, relMap);
      if (p && !found.includes(p)) found.push(p);
    }
    return found;
  }
  const body = /<w:body\b[^>]*>([\s\S]*)<\/w:body>/.exec(xml)?.[1] || '';
  const lines = [];
  let tables = 0;
  // Walk top-level paragraphs and tables in order, tracking table nesting.
  // Nested tables are flattened into their cell.
  const blocks = [];
  let depth = 0, start = -1;
  for (const m of body.matchAll(/<(\/?)w:(tbl|p)\b[^>]*?(\/?)>/g)) {
    const [tag, close, name, empty] = m;
    if (name === 'tbl') {
      if (!close && !empty) { if (depth++ === 0) start = m.index; }
      else if (close && depth > 0 && --depth === 0) blocks.push(body.slice(start, m.index + tag.length));
    } else if (depth === 0) {
      if (empty) blocks.push(tag);
      else if (!close) start = m.index;
      else if (start >= 0) { blocks.push(body.slice(start, m.index + tag.length)); start = -1; }
    }
  }
  for (const block of blocks) {
    if (block.startsWith('<w:tbl')) {
      tables++;
      const rows = [...block.matchAll(/<w:tr\b[\s\S]*?<\/w:tr>/g)].map(r =>
        [...r[0].matchAll(/<w:tc\b[\s\S]*?<\/w:tc>/g)].map(c => [...c[0].matchAll(/<w:p\b[\s\S]*?<\/w:p>/g)].map(p => paragraph(p[0])).join(' ').trim()));
      const width = Math.max(1, ...rows.map(r => r.length));
      if (!rows.length) continue;
      const line = r => '| ' + Array.from({ length: width }, (_, i) => mdCell(r[i] ?? '')).join(' | ') + ' |';
      lines.push('', line(rows[0]), '|' + ' --- |'.repeat(width), ...rows.slice(1).map(line), '');
      // Pictures in cells follow the table, since a Markdown cell cannot hold one.
      for (const p of picturesIn(block)) lines.push('', pictureLine(p), '');
      continue;
    }
    const text = paragraph(block).trim();
    const style = /<w:pStyle\b[^>]*w:val="([^"]*)"/.exec(block)?.[1] || '';
    const level = /^(?:Heading|berschrift|Titre|Titolo)\s?([1-6])$/i.exec(style)?.[1] || (/^Title$/i.test(style) ? '1' : '');
    const drawn = picturesIn(block);
    for (const p of text ? [] : drawn) lines.push('', pictureLine(p), '');
    if (!text) { if (!drawn.length) lines.push(''); continue; }
    if (level) lines.push('', '#'.repeat(Number(level)) + ' ' + text, '');
    else if (/<w:numPr\b/.test(block)) lines.push('- ' + text);
    else lines.push(text, '');
    for (const p of drawn) lines.push('', pictureLine(p), '');
    if (lines.length > 200_000) break;
  }
  // Pictures in headers and footers (0.73), such as a logo, after the body.
  // Each part has its own relationships; a picture already shown is not repeated.
  const margins = [];
  for (const m of xml.matchAll(/<w:(?:header|footer)Reference\b[^>]*>/g)) {
    const part = rels.get(attr(m[0], 'r:id'));
    if (part && /^word\/(?:header|footer)\d*\.xml$/i.test(part) && !margins.includes(part)) margins.push(part);
  }
  const before = new Set(pictures), marginal = [];
  for (const part of margins) {
    const partXml = zip.text(part);
    if (partXml) for (const p of picturesIn(partXml, relations(zip, part))) if (!before.has(p) && !marginal.includes(p)) marginal.push(p);
  }
  if (marginal.length) lines.push('', '**Header and footer pictures**', '', ...marginal.flatMap(p => [pictureLine(p), '']));
  let text = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  const truncated = text.length > MAX_TEXT;
  if (truncated) text = text.slice(0, MAX_TEXT);
  const words = text.split(/\s+/).filter(Boolean).length;
  return { text, markdown: true, detail: words.toLocaleString('en-US') + ' words' + (tables ? ' · ' + tables + (tables === 1 ? ' table' : ' tables') : '') +
    (pictures.length ? ' · ' + pictures.length + (pictures.length === 1 ? ' picture' : ' pictures') : ''), truncated,
    ...(pictures.length && { pictures }) };
}

// PowerPoint: each slide's text in presentation order.
function slides(zip) {
  const main = 'ppt/presentation.xml';
  const rels = relations(zip, main);
  const order = [...(zip.text(main) || '').matchAll(/<p:sldId\b[^>]*>/g)].map(m => rels.get(attr(m[0], 'r:id'))).filter(Boolean);
  check(order.length, 'This presentation has no slides.');
  const parts = [];
  let truncated = false;
  for (const [i, part] of order.entries()) {
    if (i >= MAX_SLIDES) { truncated = true; break; }
    const xml = zip.text(part) || '';
    const paras = [...xml.matchAll(/<a:p\b[\s\S]*?<\/a:p>/g)].map(p => runs(p[0], 'a:t').trim()).filter(Boolean);
    const title = paras.shift() || '';
    parts.push('## Slide ' + (i + 1) + (title ? ': ' + title : '') + '\n\n' + paras.map(p => '- ' + p).join('\n'));
  }
  let text = parts.join('\n\n');
  if (text.length > MAX_TEXT) { text = text.slice(0, MAX_TEXT); truncated = true; }
  return { text, markdown: true, detail: order.length + (order.length === 1 ? ' slide' : ' slides'), truncated };
}

function supports(format) { return Object.hasOwn(FORMATS, format); }

async function readOffice(file, format) {
  check(supports(format), 'Maxwell reads Word, Excel and PowerPoint files saved in the current format.');
  const handle = await fs.open(file, 'r');
  try {
    const { size } = await handle.stat();
    check(size <= MAX_FILE, 'This Office file is larger than 96 MiB.');
    const buffer = Buffer.alloc(size);
    await handle.read(buffer, 0, size, 0);
    const zip = openZip(buffer);
    const kind = FORMATS[format];
    return kind === 'sheet' ? workbook(zip) : kind === 'word' ? document_(zip) : slides(zip);
  } finally { await handle.close(); }
}

// CSV and TSV text as rows, for the same grid view. Quoted fields may span lines.
function parseDelimited(text, delimiter = ',', maxRows = MAX_ROWS) {
  const rows = [];
  let row = [], field = '', quoted = false, truncated = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
      else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === delimiter) { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = ''; rows.push(row.slice(0, MAX_COLS).map(cellText)); row = [];
      if (rows.length >= maxRows) { truncated = i < text.length - 1; break; }
    } else field += ch;
  }
  if (!truncated && (field || row.length)) { row.push(field); rows.push(row.slice(0, MAX_COLS).map(cellText)); }
  return { rows, truncated };
}

module.exports = { readOffice, supports, parseDelimited, openZip, FORMATS };
