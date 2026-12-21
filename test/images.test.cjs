'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const images = require('../src/images.cjs');
const { invocation } = require('../src/cli.cjs');
const { runApi } = require('../src/api.cjs');
const { Host } = require('../src/host.cjs');
const { packet, thread } = require('../src/core.cjs');

const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(32)]);
const JPEG = Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.alloc(32)]);
const picture = { name: 'shot.png', mime: 'image/png', data: PNG.toString('base64') };
const ID = '0b6a3c9e-1f2d-4e5a-8b7c-9d0e1f2a3b4c';

test('pictures are identified from their bytes and limited in size and count', () => {
  const png = images.checkImage(PNG, 'shot.png');
  assert.equal(png.mime, 'image/png');
  assert.equal(images.checkImage(JPEG, 'not-really.png').mime, 'image/jpeg');
  assert.throws(() => images.checkImage(Buffer.from('hello world, not a picture'), 'fake.png'), /PNG, JPEG, GIF or WebP/);
  assert.throws(() => images.checkImage(Buffer.concat([PNG, Buffer.alloc(images.MAX_BYTES)]), 'big.png'), /3.75 MB/);
  assert.throws(() => images.fromBase64('not base64!'), /3.75 MB/);
  // Names are display text only. Strip path and control characters.
  assert.equal(images.checkImage(PNG, 'a\\b/c\u202e.png').name, 'abc.png');
  assert.equal(images.checkImage(PNG, '').name, 'Pasted picture.png');
  const six = Array.from({ length: images.MAX_COUNT }, () => png);
  assert.throws(() => images.addImages(six, [png]), /up to 6/);
  assert.deepEqual(Object.keys(images.summary([png])[0]).sort(), ['id', 'mime', 'name', 'size']);
});

test('Codex gets picture files, Claude a structured message, Antigravity print mode none', () => {
  const file = path.join('C:\\', 'Temp', 'gambit-images-x', 'picture-1.png');
  const codex = invocation('codex', 'hi', '', false, '', undefined, false, '', undefined, [picture], [file]).args;
  assert.deepEqual(codex.slice(-3), ['--image', file, '-']);
  const resume = invocation('codex', 'hi', '', false, '', undefined, false, '', { mode: 'resume', id: ID }, [picture], [file]).args;
  assert.deepEqual(resume.slice(-4), ['--image', file, ID, '-']);
  assert.throws(() => invocation('codex', 'hi', '', false, '', undefined, false, '', undefined, [picture], ['C:\\a,b.png']));

  const claude = invocation('claude', 'hi', '', false, '', undefined, false, '', undefined, [picture]);
  assert.equal(claude.args[claude.args.indexOf('--input-format') + 1], 'stream-json');
  const message = JSON.parse(claude.input);
  assert.equal(message.type, 'user');
  assert.deepEqual(message.message.content[0], { type: 'text', text: 'hi' });
  assert.deepEqual(message.message.content[1].source, { type: 'base64', media_type: 'image/png', data: picture.data });
  // Without pictures Claude keeps the plain text prompt.
  const plain = invocation('claude', 'hi', '', false);
  assert.equal(plain.input, 'hi');
  assert.ok(!plain.args.includes('--input-format'));

  // Print mode takes no pictures; runCli sends Antigravity pictures over ACP instead (0.60, acp.test.cjs).
  assert.throws(() => invocation('antigravity', 'hi', '', false, '', 'empty', false, '', undefined, [picture]), /only through its ACP mode/);
});

test('API requests carry pictures in each provider\'s format on the current message', async t => {
  const bodies = [];
  t.mock.method(global, 'fetch', async (url, opts) => {
    bodies.push(JSON.parse(opts.body));
    return new Response('{}', { status: 500 });
  });
  const base = { apiKey: 'fixture-key', prompt: 'What is this?', images: [picture] };
  for (const id of ['openai', 'anthropic', 'nyquest', 'local']) await runApi({ ...base, id }).catch(() => {});
  const [openai, anthropic, nyquest, local] = bodies;
  assert.deepEqual(openai.input, [{ role: 'user', content: [
    { type: 'input_image', image_url: 'data:image/png;base64,' + picture.data }, { type: 'input_text', text: 'What is this?' }] }]);
  assert.deepEqual(anthropic.messages.at(-1).content, [
    { type: 'image', source: { type: 'base64', media_type: 'image/png', data: picture.data } }, { type: 'text', text: 'What is this?' }]);
  for (const body of [nyquest, local]) {
    assert.deepEqual(body.messages.at(-1).content, [
      { type: 'image_url', image_url: { url: 'data:image/png;base64,' + picture.data } }, { type: 'text', text: 'What is this?' }]);
  }
  // Earlier turns stay plain text. Only the current request gets pictures.
  bodies.length = 0;
  await runApi({ ...base, id: 'anthropic', messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' },
    { role: 'user', content: 'What is this?' }] }).catch(() => {});
  assert.equal(bodies[0].messages[0].content, 'a');
  assert.equal(bodies[0].messages.at(-1).content[0].type, 'image');
});

test('handoffs name earlier pictures without their contents', () => {
  const chat = thread('claude');
  chat.turns.push({ id: 'codex', at: 1, question: 'Fix this layout', answer: 'Done', images: [{ name: 'shot.png', mime: 'image/png', size: 40 }] });
  const p = packet(chat, 'Next?');
  assert.match(p.prompt, /Fix this layout\n\[Pictures attached: shot\.png\]/);
  assert.ok(!p.prompt.includes(PNG.toString('base64')));
});

function fixture(t) {
  const tmp = fs.mkdtempDisposableSync(path.join(__dirname, 'relay-images-test-'));
  t.after(() => tmp.remove());
  const calls = [];
  const vault = {
    isEncryptionAvailable: () => true,
    encryptString: s => Buffer.from(s).reverse(),
    decryptString: bytes => Buffer.from(bytes).reverse().toString('utf8')
  };
  const shot = path.join(tmp.path, 'shot.png');
  fs.writeFileSync(shot, PNG);
  const dialog = { images: async () => [shot] };
  const answer = async () => ({ text: 'A blue square' });
  let reply = answer;
  const run = async args => { calls.push(args); return reply(args); };
  const host = new Host({ dir: tmp.path, vault, dialog, readMeters: async () => ({}), push: () => {},
    cli: { discover: async () => ({ codex: { available: true }, claude: { available: true }, antigravity: { available: true } }), runCli: run },
    api: { checkApi: async () => ({ models: [] }), runApi: run } });
  const cmd = host.command.bind(host);
  return { cmd, calls, host, fail: () => { reply = async () => { throw Error('Down'); }; }, succeed: () => { reply = answer; } };
}

test('host sends pending pictures once, keeps only their names and retries keep them', async t => {
  const { cmd, calls, host, fail, succeed } = fixture(t);
  await cmd('scan');
  const uuid = host.db.active;
  await assert.rejects(cmd('imageAdd', { uuid, items: [{ name: 'x.png', data: Buffer.from('text').toString('base64') }] }), /PNG, JPEG/);
  let view = await cmd('imageAdd', { uuid, items: [{ name: 'paste.png', data: PNG.toString('base64') }] });
  view = await cmd('imagePick', { uuid });
  assert.deepEqual(view.chat.images.map(i => i.name), ['paste.png', 'shot.png']);
  assert.ok(!('data' in view.chat.images[0]));
  view = await cmd('imageRemove', { uuid, image: view.chat.images[0].id });
  assert.deepEqual(view.chat.images.map(i => i.name), ['shot.png']);

  const send = async text => cmd('send', { uuid, text, signature: (await cmd('preview', { text })).signature });
  fail();
  await send('What is this?');
  assert.equal(calls.at(-1).images.length, 1);
  assert.equal(host.view().chat.images.length, 1, 'a failed reply keeps the picture for a retry');

  calls.length = 0;
  succeed();
  view = await send('What is this?');
  assert.deepEqual(calls[0].images, [{ name: 'shot.png', mime: 'image/png', data: PNG.toString('base64') }]);
  assert.deepEqual(view.chat.turns.at(-1).images, [{ name: 'shot.png', mime: 'image/png', size: PNG.length }]);
  assert.equal(view.chat.images, undefined);
  // Picture bytes never reach the saved profile.
  assert.ok(!JSON.stringify(host.db).includes(PNG.toString('base64')));
  await send('And now?');
  assert.equal(calls.at(-1).images, undefined);
});

test('a picture changes the preview signature and goes to Antigravity too (0.60)', async t => {
  const { cmd, host } = fixture(t);
  await cmd('scan');
  const uuid = host.db.active;
  const before = (await cmd('preview', { text: 'Hi' })).signature;
  await cmd('imageAdd', { uuid, items: [{ name: 'a.png', data: PNG.toString('base64') }] });
  const p = await cmd('preview', { text: 'Hi' });
  assert.notEqual(p.signature, before);
  assert.equal(p.images.length, 1);
  await assert.rejects(cmd('send', { uuid, text: 'Hi', signature: before }), /Preview again/);
  await cmd('switch', { id: 'antigravity' });
  const agy = await cmd('preview', { text: 'Hi' });
  assert.equal(agy.images.length, 1);
});
