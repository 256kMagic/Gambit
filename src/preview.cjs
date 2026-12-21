'use strict';
// Preview for local dev servers. A reply or project check that mentions
// http://localhost:<port> (or 127.0.0.1, [::1]) can open it in a Maxwell viewer
// window that only moves between loopback pages. Each chat has at most one
// preview window. Attach screenshot captures that page as a picture for the
// chat's next message, an editing reply reloads it, and the console panel's
// "Add to chat message" puts the page's errors and logs in the chat's message box.
const images = require('./images.cjs');

const LOOPBACK = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\]|0\.0\.0\.0)$/i;

// A loopback http(s) address, or ''. 0.0.0.0 (printed by some servers) becomes 127.0.0.1.
function loopbackUrl(value) {
  if (typeof value !== 'string' || value.length > 4096 || /[\\\x00-\x20]/.test(value)) return '';
  let url;
  try { url = new URL(value); } catch { return ''; }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return '';
  if (!LOOPBACK.test(url.hostname)) return '';
  if (url.hostname.startsWith('127.') && url.hostname.split('.').some(n => Number(n) > 255)) return '';
  if (url.hostname === '0.0.0.0') url.hostname = '127.0.0.1';
  return url.href;
}

// Local addresses mentioned in text, in order, at most three.
const MENTION = /(?:\bhttps?:\/\/|(?<![\w./@-]))(?:localhost|127(?:\.\d{1,3}){3}|\[::1\]|0\.0\.0\.0)(?![\w-]|\.\w)(?::\d{1,5})?(?:[/?#][^\s<>"'`()[\]{}|\\^]*)?/gi;
function mentions(text) {
  const found = [];
  for (const match of String(text || '').slice(0, 200000).matchAll(MENTION)) {
    let raw = match[0].replace(/[.,;:!?*_~]+$/, '');
    // A bare "localhost" without a port or scheme is just a word.
    if (!/^https?:/i.test(raw)) {
      if (!/:\d/.test(raw)) continue;
      raw = 'http://' + raw;
    }
    const url = loopbackUrl(raw);
    if (url && !found.includes(url)) found.push(url);
    if (found.length === 3) break;
  }
  return found;
}

const label = url => { try { return new URL(url).host; } catch { return ''; } };

// Fit a captured page under the picture limit: PNG, then JPEG, then smaller JPEG.
function encodeShot(image) {
  const png = image.toPNG();
  if (png.length && png.length <= images.MAX_BYTES) return { bytes: png, ext: 'png' };
  let jpeg = image.toJPEG(85);
  for (let width = 1600; jpeg.length > images.MAX_BYTES && width >= 800; width -= 400) {
    jpeg = image.resize({ width, quality: 'good' }).toJPEG(80);
  }
  if (!jpeg.length || jpeg.length > images.MAX_BYTES) throw Error('The page is too large to capture. Zoom out and try again.');
  return { bytes: jpeg, ext: 'jpg' };
}

function shotName(url, ext, now = new Date()) {
  const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map(n => String(n).padStart(2, '0')).join('-');
  return 'Preview ' + label(url).replace(/[[\]]/g, '').replace(/:/g, '-') + ' ' + time + '.' + ext;
}

// Wires preview windows to the host. open() needs the parent Maxwell window.
function createPreviews({ host, parent, openViewer }) {
  const windows = new Map();
  const list = uuid => {
    const item = windows.get(uuid);
    if (!item || item.win.isDestroyed()) return [];
    const url = loopbackUrl(item.win.webContents.getURL()) || item.url;
    return [{ url, host: label(url) }];
  };
  const changed = (uuid, extra = {}) => host.push?.('previews', { uuid, previews: list(uuid), ...extra });

  function open(uuid, value) {
    const url = loopbackUrl(value);
    if (!url) throw Error('Preview opens local addresses such as http://localhost:3000.');
    if (!host.db.threads.some(t => t.uuid === uuid)) throw Error('Chat not found.');
    const item = windows.get(uuid);
    if (item && !item.win.isDestroyed()) {
      item.url = url;
      item.win.webContents.loadURL(url).catch(() => {});
      if (item.win.isMinimized()) item.win.restore();
      item.win.focus();
      changed(uuid);
      return list(uuid);
    }
    const title = () => host.db.threads.find(t => t.uuid === uuid)?.title || 'this chat';
    const win = openViewer({ url, mode: 'preview', parent,
      chat: title, shot: () => shot(uuid).catch(error => error),
      toChat: text => {
        const result = host.appendDraft(uuid, text);
        changed(uuid, { draft: result.draft, added: String(text).trim(), message: 'Console added to the message in ' + (result.title || 'the chat') });
      } });
    windows.set(uuid, { win, url });
    win.webContents.on('did-navigate', () => changed(uuid));
    win.on('closed', () => { if (windows.get(uuid)?.win === win) windows.delete(uuid); changed(uuid); });
    changed(uuid);
    return list(uuid);
  }

  function reload(uuid) {
    const item = windows.get(uuid);
    if (!item || item.win.isDestroyed()) return false;
    clearTimeout(item.timer);
    // Give a dev server a moment to notice the edited files.
    item.timer = setTimeout(() => { if (!item.win.isDestroyed()) item.win.webContents.reload(); }, 700);
    return true;
  }

  // A preview opened a moment ago may not have drawn yet, and Chromium then
  // fails the capture (UnknownVizError) or returns an empty picture. Try a few times.
  async function capture(win) {
    for (let i = 0; i < 6; i++) {
      if (win.isDestroyed()) break;
      try { const image = await win.webContents.capturePage(); if (!image.isEmpty()) return image; } catch {}
      await new Promise(r => setTimeout(r, 300));
    }
    throw Error('The preview has not finished drawing. Try Screenshot again in a moment.');
  }

  async function shot(uuid) {
    const item = windows.get(uuid);
    if (!item || item.win.isDestroyed()) throw Error('Open a preview first.');
    const url = item.win.webContents.getURL();
    const { bytes, ext } = encodeShot(await capture(item.win));
    const picture = host.attachPicture(uuid, bytes, shotName(url, ext));
    changed(uuid, { images: picture.images, message: 'Screenshot attached to ' + (picture.title || 'the chat') });
    return picture;
  }

  function close(uuid) { windows.get(uuid)?.win.close(); }

  host.previewList = list;
  host.previewReload = reload;
  return { open, reload, shot, list, close };
}

module.exports = { loopbackUrl, mentions, label, encodeShot, shotName, createPreviews };
