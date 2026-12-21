'use strict';
// 0.38.0: preview local dev servers and attach a screenshot to the next message.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { setTimeout: wait } = require('node:timers/promises');
const preview = require('../src/preview.cjs');
const images = require('../src/images.cjs');
const { Host } = require('../src/host.cjs');

// The smallest valid PNG: 1 x 1 pixel.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test('only loopback http(s) addresses count as local', () => {
  const ok = ['http://localhost:3000/', 'https://localhost:8443/app', 'http://127.0.0.1:5173/', 'http://127.1.2.3/', 'http://[::1]:8080/'];
  for (const url of ok) assert.ok(preview.loopbackUrl(url), url);
  assert.equal(preview.loopbackUrl('http://0.0.0.0:8000/x'), 'http://127.0.0.1:8000/x');
  const bad = ['https://example.com', 'http://localhost.example.com:3000', 'http://user:pw@localhost:3000', 'file:///C:/x.html',
    'javascript:alert(1)', 'http://192.168.1.5:3000', 'http://10.0.0.1', 'ws://localhost:3000', 'http://127.0.0.1.evil.com/', 'http://localhost:3000/a b', 42, null];
  for (const url of bad) assert.equal(preview.loopbackUrl(url), '', String(url));
});

test('local addresses are found in replies and check output, at most three, without duplicates', () => {
  const text = 'Run `npm run dev` and open http://localhost:5173/. The API is on 127.0.0.1:8000, see http://localhost:5173/.\n' +
    '  ➜  Local:   http://localhost:5173/\n  Network: http://192.168.1.4:5173/\nAlso [docs](http://localhost:3000/docs), and http://[::1]:9000.';
  assert.deepEqual(preview.mentions(text), ['http://localhost:5173/', 'http://127.0.0.1:8000/', 'http://localhost:3000/docs']);
  assert.deepEqual(preview.mentions('Serving on 0.0.0.0:8080'), ['http://127.0.0.1:8080/']);
  // Words and other hosts are not addresses.
  assert.deepEqual(preview.mentions('Use localhost for testing. See https://example.com/localhost:3000 and user@localhost:22'), []);
  assert.deepEqual(preview.mentions('See http://localhost.example.com:3000 and http://127.0.0.1.evil.com and http://localhost-dev:3000'), []);
  assert.deepEqual(preview.mentions('Open http://localhost:3000.'), ['http://localhost:3000/']);
  assert.deepEqual(preview.mentions(''), []);
});

test('screenshots fit the picture limit and get a readable name', () => {
  const fake = (png, jpeg, resized) => ({ toPNG: () => png, toJPEG: () => jpeg, resize: () => ({ toJPEG: () => resized }) });
  assert.equal(preview.encodeShot(fake(PNG, Buffer.alloc(1), Buffer.alloc(1))).ext, 'png');
  const big = Buffer.alloc(images.MAX_BYTES + 1);
  assert.deepEqual(preview.encodeShot(fake(big, Buffer.from('jpeg'), big)), { bytes: Buffer.from('jpeg'), ext: 'jpg' });
  assert.equal(preview.encodeShot(fake(big, big, Buffer.from('small'))).bytes.toString(), 'small');
  assert.throws(() => preview.encodeShot(fake(big, big, big)), /too large to capture/);
  assert.equal(preview.shotName('http://localhost:5173/x', 'png', new Date(2026, 0, 1, 9, 5, 7)), 'Preview localhost-5173 09-05-07.png');
  assert.equal(preview.shotName('http://[::1]:80/', 'jpg', new Date(2026, 0, 1, 23, 0, 0)), 'Preview --1 23-00-00.jpg');
});

function fixture(t, agent = async () => ({ text: 'ok' })) {
  const tmp = fs.mkdtempDisposableSync(path.join(__dirname, 'relay-preview-'));
  t.after(async () => { for (let i = 0; ; i++) { try { return tmp.remove(); } catch (e) { if (i > 40) throw e; await wait(250); } } });
  const vault = { isEncryptionAvailable: () => true, encryptString: s => Buffer.from(s).reverse(), decryptString: b => Buffer.from(b).reverse().toString('utf8') };
  const pushed = [];
  const host = new Host({ dir: tmp.path, vault, readMeters: async () => ({}), push: (name, value) => pushed.push([name, value]),
    cli: { discover: async () => ({ codex: { available: true }, claude: { available: true }, antigravity: { available: true } }), runCli: agent },
    api: { checkApi: async () => ({ models: [] }), runApi: async () => ({ text: 'api' }) } });
  return { host, pushed, cmd: host.command.bind(host) };
}

// A stand-in for the viewer window.
function fakeViewer(opened) {
  return options => {
    const win = new EventEmitter(), web = new EventEmitter();
    let url = options.url, destroyed = false;
    Object.assign(web, { getURL: () => url, loadURL: async next => { url = next; }, reload: () => { web.reloads = (web.reloads || 0) + 1; },
      // web.failures lets a test make the first captures fail as a preview that has not drawn yet does.
      capturePage: async () => {
        const next = web.failures?.shift();
        if (next === 'throw') throw Error('UnknownVizError');
        return { isEmpty: () => next === 'empty', toPNG: () => PNG, toJPEG: () => PNG, resize: () => ({ toJPEG: () => PNG }) };
      } });
    Object.assign(win, { webContents: web, isDestroyed: () => destroyed, isMinimized: () => false, restore() {}, focus() { win.focused = true; },
      close() { destroyed = true; win.emit('closed'); } });
    opened.push({ options, win });
    return win;
  };
}

test('a chat has one preview window; it attaches screenshots to that chat and reports when it closes', async t => {
  const { host, pushed, cmd } = fixture(t);
  await cmd('scan');
  const uuid = host.db.active, opened = [];
  const previews = preview.createPreviews({ host, parent: {}, openViewer: fakeViewer(opened) });
  assert.throws(() => previews.open(uuid, 'https://example.com'), /local addresses/);
  assert.throws(() => previews.open('nope', 'http://localhost:3000'), /Chat not found/);
  assert.deepEqual(previews.open(uuid, 'http://localhost:3000'), [{ url: 'http://localhost:3000/', host: 'localhost:3000' }]);
  assert.equal(opened[0].options.mode, 'preview');
  // Opening another address reuses the same window.
  previews.open(uuid, 'http://localhost:3000/about');
  assert.equal(opened.length, 1);
  assert.ok(opened[0].win.focused);
  assert.deepEqual(host.view().previews, [{ url: 'http://localhost:3000/about', host: 'localhost:3000' }]);
  assert.deepEqual(pushed.at(-1), ['previews', { uuid, previews: host.view().previews }]);

  // A preview that has not drawn yet fails once and gives an empty picture once; Maxwell tries again.
  opened[0].win.webContents.failures = ['throw', 'empty'];
  const picture = await previews.shot(uuid);
  assert.equal(picture.images.length, 1);
  assert.deepEqual(opened[0].win.webContents.failures, []);
  assert.match(picture.images[0].name, /^Preview localhost-3000 \d\d-\d\d-\d\d\.png$/);
  assert.equal(host.view().chat.images[0].mime, 'image/png');
  assert.match(pushed.at(-1)[1].message, /^Screenshot attached to /);
  // The window's own menu reports a failure instead of throwing.
  for (let i = 0; i < 5; i++) await opened[0].options.shot();
  assert.match((await opened[0].options.shot()).message, /up to 6/);

  opened[0].win.close();
  assert.deepEqual(host.view().previews, []);
  assert.deepEqual(pushed.at(-1), ['previews', { uuid, previews: [] }]);
  await assert.rejects(previews.shot(uuid), /Open a preview first/);
  assert.equal(previews.reload(uuid), false);
});

test('a reply that changes files reloads the chat’s preview; other replies do not', async t => {
  let edit = false;
  const { host, cmd } = fixture(t, async () => edit ? { text: 'Changed it', activity: { files: ['src/App.jsx'], edits: 1 } } : { text: 'Just talk' });
  await cmd('scan');
  const uuid = host.db.active, opened = [];
  preview.createPreviews({ host, parent: {}, openViewer: fakeViewer(opened) }).open(uuid, 'http://localhost:5173');
  const send = async text => cmd('send', { uuid, text, signature: (await cmd('preview', { text })).signature });
  await send('Explain the app');
  await wait(900);
  assert.equal(opened[0].win.webContents.reloads, undefined);
  edit = true;
  await send('Make the button blue');
  await wait(900);
  assert.equal(opened[0].win.webContents.reloads, 1);
});

test('Maxwell pictures go through the same checks as pasted ones', async t => {
  const { host, cmd } = fixture(t);
  await cmd('scan');
  assert.throws(() => host.attachPicture(host.db.active, Buffer.from('not a picture'), 'x.png'), /PNG, JPEG, GIF or WebP/);
  assert.throws(() => host.attachPicture('missing', PNG, 'x.png'), /Chat not found/);
  assert.equal(host.attachPicture(host.db.active, PNG, 'a.png').images.length, 1);
});

test('the preview console adds its text to the end of the chat message and keeps what was written', async t => {
  const { host, pushed, cmd } = fixture(t);
  await cmd('scan');
  const uuid = host.db.active, opened = [];
  preview.createPreviews({ host, parent: {}, openViewer: fakeViewer(opened) }).open(uuid, 'http://localhost:5173');
  const toChat = opened[0].options.toChat;
  assert.equal(typeof toChat, 'function');
  await cmd('draft', { uuid, text: 'Fix this please:  ' });
  toChat('Console from http://localhost:5173/ (Maxwell preview):\n```text\n[error] Boom\n```');
  const chat = host.db.threads.find(c => c.uuid === uuid);
  assert.equal(chat.draft, 'Fix this please:\n\nConsole from http://localhost:5173/ (Maxwell preview):\n```text\n[error] Boom\n```');
  const last = pushed.filter(([name]) => name === 'previews').at(-1)[1];
  assert.equal(last.draft, chat.draft);
  assert.match(last.added, /^Console from/);
  assert.match(last.message, /^Console added to the message in /);
  // An empty message box just takes the text.
  await cmd('draft', { uuid, text: '' });
  host.appendDraft(uuid, '  [error] again  ');
  assert.equal(chat.draft, '[error] again');
  assert.throws(() => host.appendDraft(uuid, '   '), /Nothing to add/);
  assert.throws(() => host.appendDraft('missing', 'x'), /Chat not found/);
  assert.throws(() => host.appendDraft(uuid, 'x'.repeat(32000)), /message box is full/);
  assert.equal(chat.draft, '[error] again');
});
