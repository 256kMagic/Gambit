'use strict';
// Pictures for the next message. They stay in memory until a reply succeeds
// and are never written to the encrypted profile. Only names and sizes are
// kept on the turn so later handoffs can mention them.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { detect } = require('./file-detect.cjs');

// Formats every supported provider accepts. Anthropic caps each image at
// 5 MB of base64 text, which is 3.75 MB of picture data.
const TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };
const MAX_BYTES = 5 * 1024 * 1024 * 3 / 4;
const MAX_COUNT = 6;
const LIMIT = 'Attach up to ' + MAX_COUNT + ' PNG, JPEG, GIF or WebP pictures, 3.75 MB each.';

function cleanName(name, mime) {
  const base = String(name || '').replace(/[\x00-\x1f\x7f<>:"/\\|?*\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 120);
  return base || 'Pasted picture.' + TYPES[mime];
}

// Identify the format from the bytes, never the file name or a renderer claim.
function checkImage(bytes, name) {
  if (!Buffer.isBuffer(bytes) || !bytes.length) throw Error('Choose a picture file.');
  if (bytes.length > MAX_BYTES) throw Error('Pictures must be 3.75 MB or smaller.');
  const { kind, mime } = detect(bytes, String(name || ''));
  if (kind !== 'image' || !Object.hasOwn(TYPES, mime)) throw Error('Use a PNG, JPEG, GIF or WebP picture.');
  return { id: randomUUID(), name: cleanName(name, mime), mime, size: bytes.length, data: bytes };
}

function fromBase64(value) {
  if (typeof value !== 'string' || value.length > Math.ceil(MAX_BYTES / 3) * 4 + 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) {
    throw Error('Pictures must be 3.75 MB or smaller.');
  }
  return Buffer.from(value, 'base64');
}

function readImageFile(file) {
  if (typeof file !== 'string' || !path.isAbsolute(file) || /^[\\/]{2}/.test(file)) throw Error('Choose a local picture.');
  const stat = fs.statSync(file);
  if (!stat.isFile()) throw Error('Choose a local picture.');
  if (stat.size > MAX_BYTES) throw Error('Pictures must be 3.75 MB or smaller.');
  return checkImage(fs.readFileSync(file), path.basename(file));
}

function addImages(list, items) {
  if (list.length + items.length > MAX_COUNT) throw Error(LIMIT);
  return [...list, ...items];
}

const summary = list => list.map(({ id, name, mime, size }) => ({ id, name, mime, size }));
const forRequest = list => list.map(({ name, mime, data }) => ({ name, mime, data: data.toString('base64') }));

function validRequestImages(images) {
  if (images === undefined) return [];
  if (!Array.isArray(images) || images.length > MAX_COUNT) throw Error(LIMIT);
  for (const image of images) {
    if (!image || !Object.hasOwn(TYPES, image.mime) || typeof image.data !== 'string' || !image.data) throw Error(LIMIT);
  }
  return images;
}

// Codex reads pictures from files. Use a private folder outside the project
// and remove it when the run ends.
function writeTemp(images) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gambit-images-'));
  try {
    const files = images.map((image, i) => {
      const file = path.join(dir, 'picture-' + (i + 1) + '.' + TYPES[image.mime]);
      fs.writeFileSync(file, Buffer.from(image.data, 'base64'), { flag: 'wx', mode: 0o600 });
      return file;
    });
    return { files, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
  } catch (error) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}

module.exports = { TYPES, MAX_BYTES, MAX_COUNT, LIMIT, checkImage, fromBase64, readImageFile, addImages, summary, forRequest,
  validRequestImages, writeTemp };
