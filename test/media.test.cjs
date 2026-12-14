'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { models, generate } = require('../src/media.cjs');

// Synthetic signatures for transport tests. Never send prompts to a service.
const key = 'synthetic-test-credential';
const prompt = 'Only for tests 🎵';
const endpoint = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const image = 'gemini-nano-banana-3', music = 'lyria-3.5', video = 'gemini-omni-1.2-flash';
const testFiles = {
  png: ['image', 'image/png', '89504e470d0a1a0a0000000d49484452'],
  jpg: ['image', 'image/jpeg', 'ffd8ffe000104a4649460001'],
  mp3: ['audio', 'audio/mpeg', '49443304000000000000'],
  mp4: ['video', 'video/mp4', '000000206674797069736f6d00000200']
};
const bytes = ext => Buffer.from(testFiles[ext][2], 'hex');
const part = ext => ({
  type: testFiles[ext][0], mime_type: testFiles[ext][1], data: bytes(ext).toString('base64')
});
const completed = (...content) => ({ status: 'completed', steps: [{ type: 'model_output', content }] });
function fake(...replies) {
  const calls = [];
  const fetchImpl = async (url, request) => {
    calls.push({ url, ...request });
    const reply = replies.shift();
    if (reply instanceof Response) return reply;
    if (reply instanceof Error) throw reply;
    return Response.json(reply);
  };
  return {
    calls,
    run: (changes = {}) => generate({ model: image, prompt, key, fetchImpl, ...changes })
  };
}

test('all current models use the pinned Interactions API with one prompt and no retained conversation', async () => {
  const outputs = {
    'gemini-nano-banana-3': 'jpg', 'gemini-nano-banana-2.1': 'png', 'gemini-3-pro-image': 'png',
    'gemini-3.1-flash-image': 'jpg', 'gemini-3.1-flash-lite-image': 'png',
    'lyria-3.5': 'mp3', 'lyria-3-clip-preview': 'mp3', 'gemini-omni-1.2-flash': 'mp4'
  };
  assert.deepEqual(models.map(m => m.id).sort(), Object.keys(outputs).sort());
  assert(Object.isFrozen(models) && models.every(m => Object.isFrozen(m) && m.label));
  for (const { id, kind } of models) {
    const ext = outputs[id];
    const { run, calls } = fake(completed({ type: 'text', text: 'lyrics' }, part(ext)));
    assert.deepEqual(await run({ model: id, prompt: ' ' + prompt + ' ' }), {
      bytes: bytes(ext), mime: testFiles[ext][1], ext
    });
    assert.equal(calls.length, 1);
    const [req] = calls;
    assert.equal(req.url, endpoint);
    assert.equal(req.method, 'POST');
    assert.equal(req.redirect, 'error');
    assert.equal(req.credentials, 'omit');
    assert.equal(req.headers['x-goog-api-key'], key);
    assert.equal(req.headers['Api-Revision'], '2026-05-20');
    assert(!req.body.includes(key));
    assert.deepEqual(JSON.parse(req.body), {
      model: id, input: prompt, store: false, background: false, stream: false,
      ...(kind !== 'music' && { response_format: { type: kind } })
    });
  }
});

test('Omni duration is a whole second string and aspect ratio is a documented response_format field', async () => {
  for (const [duration, aspectRatio] of [[3, '9:16'], [15, '16:9'], [6, undefined], [undefined, '9:16']]) {
    const { calls, run } = fake(completed(part('mp4')));
    await run({ model: video, duration, aspectRatio });
    assert.deepEqual(JSON.parse(calls[0].body).response_format, {
      type: 'video', ...(duration && { duration: duration + 's' }), ...(aspectRatio && { aspect_ratio: aspectRatio })
    });
  }
});

test('unknown models, invalid keys, empty or oversized prompts and invalid controls fail before fetch', async () => {
  const { calls, run } = fake();
  for (const params of [
    { model: 'veo-3' }, { model: '__proto__' }, { model: [image] }, { prompt: [] }, { prompt: ' '.repeat(10) },
    { prompt: 'x'.repeat(8001) }, { prompt: 'a\0b' }, { key: '' }, { key: 1 }, { key: 'foo\r\nbar' }, { key: 'x'.repeat(1025) },
    { model: music, duration: 10 }, { aspectRatio: '9:16' }, { model: video, aspectRatio: '1:1' },
    { model: video, duration: '8' }, { model: video, duration: 3.5 }, { model: video, duration: 2 },
    { model: video, duration: 16 }, { model: video, duration: null }, { model: video, duration: NaN }
  ]) await assert.rejects(run(params));
  assert.equal(calls.length, 0);
});

test('only the final requested model output is saved, even when Unicode and base64 cross network chunks', async () => {
  const doc = {
    status: 'completed',
    steps: [
      ...completed(part('png')).steps,
      { type: 'model_output', content: [part('jpg'), { type: 'text', text: prompt }, part('mp3')] },
      { type: 'user_input', content: [part('png')] },
      { type: 'thought', content: [part('png')] }
    ]
  };
  const stream = new ReadableStream({
    start(controller) {
      for (const byte of Buffer.from(JSON.stringify(doc))) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    }
  });
  const { run } = fake(new Response(stream));
  assert.deepEqual(await run(), { bytes: bytes('jpg'), ext: 'jpg', mime: 'image/jpeg' });
});

test('recognizes MP3 frames without ID3 tags and both MP3 MIME spellings', async () => {
  const raw = Buffer.from('fffb90c400000000', 'hex');
  const { run } = fake(completed({ type: 'audio', mime_type: 'audio/mp3', data: raw.toString('base64') }));
  assert.deepEqual(await run({ model: music }), { bytes: raw, ext: 'mp3', mime: 'audio/mpeg' });
});

test('a pending interaction uses GET on the original operation and never posts twice', async () => {
  const id = 'v1_ABC-0123';
  const { calls, run } = fake({ status: 'in_progress', id }, { id, ...completed(part('mp4')) });
  assert.equal((await run({ model: video })).ext, 'mp4');
  assert.deepEqual(calls.map(c => [c.method, c.url]), [['POST', endpoint], ['GET', endpoint + '/' + id]]);
  assert.equal(calls[1].body, undefined);
  assert.equal(calls[1].headers['x-goog-api-key'], key);
  assert.equal(calls[1].redirect, 'error');
  const mismatch = fake({ status: 'in_progress', id }, { id: 'another', ...completed(part('mp4')) });
  await assert.rejects(mismatch.run({ model: video }), /identifier/);
  for (const bad of ['../another', '?url=other', 'https://invalid', '..', key, '', [id], 'a'.repeat(1025)]) {
    const unsafe = fake({ status: 'in_progress', id: bad });
    await assert.rejects(unsafe.run(), /identifier/);
    assert.equal(unsafe.calls.length, 1);
  }
});

test('no external downloads, partial results, unsupported formats, invalid base64 or executable payloads', async () => {
  for (const doc of [
    completed({ type: 'image', uri: 'https://other.invalid/file.png' }),
    completed({ ...part('png'), data: part('png').data + '****' }),
    completed({ ...part('png'), data: Buffer.from('MZ fake').toString('base64') }),
    completed({ ...part('png'), mime_type: 'application/octet-stream' }),
    completed({ ...part('jpg'), mime_type: 'image/png' }),
    completed(part('mp3')), completed({ type: 'text', text: key }),
    { ...completed(part('png')), status: 'requires_action' },
    { ...completed(part('png')), status: 'incomplete' },
    { ...completed(part('png')), status: 'cancelled' },
    { ...completed(part('png')), status: 'failed' },
    { ...completed(part('png')), errors: [{ message: key }] },
    { status: 'completed', steps: [{ type: 'user_input', content: [part('png')] }] },
    new Response('broken JSON ' + key), new Response(null)
  ]) {
    const { calls, run } = fake(doc);
    await assert.rejects(run(), e => !String(e).includes(key));
    assert.equal(calls.length, 1);
  }
});

test('rejects excessive Content-Length and oversized streams without reading through to the end', async () => {
  const declared = fake(new Response('not read', { headers: { 'Content-Length': '4000000000' } }));
  await assert.rejects(declared.run(), /64 MiB/);
  let cancelled = false;
  // A synthetic reader advertises an oversized decoded chunk before decoding.
  const streamed = new Response(new ReadableStream({
    start(controller) { controller.enqueue({ byteLength: 100 * 1024 * 1024 }); },
    cancel() { cancelled = true; }
  }));
  await assert.rejects(fake(streamed).run(), /64 MiB/);
  assert(cancelled);
});

test('HTTP, network, redirect and quota failures never expose credentials or retry a billable request', async () => {
  for (const result of [
    new Error('network ' + key + prompt), Response.redirect('https://other.invalid/'),
    ...[400, 401, 403, 404, 429, 500].map(status => new Response(key + prompt, { status })),
    { status: 'failed', errors: [{ status: 'RESOURCE_EXHAUSTED', message: key }] }
  ]) {
    const { calls, run } = fake(result);
    await assert.rejects(run(), e => {
      assert(!String(e).includes(key) && !String(e).includes(prompt));
      if (result.status === 429 || result.status === 'failed') assert.equal(e.status, 429);
      return true;
    });
    assert.equal(calls.length, 1);
  }
});

test('abort and timeout handling stop preflight, active requests and polling without leaking reasons', async () => {
  const first = fake();
  await assert.rejects(first.run({ signal: AbortSignal.abort(new Error(key)) }), { name: 'AbortError' });
  assert.equal(first.calls.length, 0);
  const timedOut = AbortSignal.abort(new DOMException(key, 'TimeoutError'));
  await assert.rejects(first.run({ signal: timedOut }), /timed out/);
  const controller = new AbortController();
  const active = generate({
    model: image, prompt, key, signal: controller.signal,
    fetchImpl: (_, { signal }) => new Promise((_resolve, reject) =>
      signal.addEventListener('abort', () => reject(new Error(key)), { once: true }))
  });
  controller.abort(key);
  await assert.rejects(active, e => e.name === 'AbortError' && !String(e).includes(key));
  const polling = new AbortController();
  const pending = { status: 'in_progress', id: 'v1_a' };
  const { run, calls } = fake(pending, pending);
  const job = run({ signal: polling.signal });
  await new Promise(resolve => setImmediate(resolve));
  polling.abort();
  await assert.rejects(job, { name: 'AbortError' });
  assert.equal(calls.length, 2);
});
