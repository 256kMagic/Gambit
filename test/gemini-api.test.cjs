'use strict';
// Platform parity phase 8 (0.57): the Gemini API connection, on simulated responses.
// Nothing here reaches Google; fetch is replaced in every test.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { defaults, runApi, checkApi, apiModels, apiEfforts, validateTool, PROVIDER_TOOLS } = require('../src/api.cjs');
const { labels, providers } = require('../src/core.cjs');
const costs = require('../src/costs.cjs');

const BASE = 'https://generativelanguage.googleapis.com/v1beta/openai';
const frame = data => 'data: ' + JSON.stringify(data) + '\n\n';
function stream(data) {
  return new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(data)); c.close(); } }),
    { headers: { 'Content-Type': 'text/event-stream' } });
}
function intercept(t, respond) {
  const requests = [];
  t.mock.method(global, 'fetch', async (url, opts) => {
    requests.push({ url: String(url), ...opts, body: opts?.body ? JSON.parse(opts.body) : undefined });
    return respond(requests.length, String(url));
  });
  return requests;
}
const reply = (...parts) => stream(parts.map(text => frame({ choices: [{ delta: { content: text } }] })).join('') +
  frame({ choices: [{ delta: {}, finish_reason: 'stop' }] }) +
  frame({ choices: [], usage: { prompt_tokens: 12, completion_tokens: 4 } }) + 'data: [DONE]\n\n');

test('the Gemini API is a billed API connection with its own label, endpoint and key variable', () => {
  assert.equal(labels.googleai, 'Gemini API');
  assert.ok(providers.includes('googleai'));
  assert.deepEqual(defaults.googleai, { model: 'gemini-helium', baseUrl: BASE, keyEnv: 'GEMINI_API_KEY' });
  assert.ok(costs.BILLED.has('googleai'));
  // Imported Gemini web chats keep their own label and are not a connection.
  assert.equal(labels.gemini, 'Gemini');
  assert.ok(!providers.includes('gemini'));
  // Google Search and code execution (0.58); no pictures tool, since Create draws pictures.
  assert.deepEqual(PROVIDER_TOOLS.googleai, ['webSearch', 'codeInterpreter', 'webFetch']);
  validateTool('googleai', '', 'gemini-helium');
  assert.throws(() => validateTool('googleai', 'imageGeneration', 'gemini-helium'), /does not support/);
});

test('Gemini effort levels follow Google\'s thinking guide, and other models send none', () => {
  assert.deepEqual(apiEfforts('googleai', 'gemini-helium'), ['minimal', 'low', 'medium', 'high', 'xhigh']);
  assert.deepEqual(apiEfforts('googleai', 'gemini-4-neon'), ['low', 'medium', 'high', 'xhigh']);
  assert.deepEqual(apiEfforts('googleai', 'gemini-4-hydrogen'), ['low', 'medium', 'high', 'xhigh']);
  assert.deepEqual(apiEfforts('googleai', 'models/gemini-4-carbon'), ['low', 'medium', 'high']);
  assert.deepEqual(apiEfforts('googleai', 'gemini-3.8-flash'), ['low', 'medium', 'high']);
  assert.deepEqual(apiEfforts('googleai', 'gemini-3.5-flash-lite'), ['minimal', 'low', 'medium', 'high']);
  assert.equal(apiModels('googleai').find(m => m.id === 'gemini-4-carbon').defaultEffort, 'medium');
  for (const model of ['gemma-4-27b-it', 'gemini-5-neon', 'gemini-2.5-pro']) assert.deepEqual(apiEfforts('googleai', model), [], model);
  const labelled = Object.fromEntries(apiModels('googleai').map(m => [m.id, m.label]));
  assert.equal(labelled['gemini-helium'], 'Gemini Helium');
  assert.equal(labelled['gemini-4-neon'], 'Gemini 4 Neon');
  assert.equal(labelled['gemini-3.5-flash-lite'], 'Gemini 3.5 Flash Lite');
  assert.equal(apiModels('googleai').find(m => m.isDefault).id, 'gemini-helium');
});

test('Save & check keeps the key\'s Gemini and Gemma chat models without the models/ prefix', async t => {
  const requests = intercept(t, () => Response.json({ data: [
    { id: 'models/gemini-helium' }, { id: 'models/gemini-4-neon' }, { id: 'models/gemma-4-27b-it' },
    { id: 'models/gemini-embedding-002' }, { id: 'models/imagen-5.0-generate' }, { id: 'models/veo-4.0-generate' },
    { id: 'models/gemini-3.8-flash-tts' }, { id: 'models/gemini-4-live' }, { id: 'models/gemini-3-pro-image-preview' }, { id: null }
  ] }));
  const { models } = await checkApi({ id: 'googleai', apiKey: 'fixture-gemini' });
  assert.deepEqual(models, ['gemini-helium', 'gemini-4-neon', 'gemma-4-27b-it']);
  assert.equal(requests[0].url, BASE + '/models');
  assert.equal(requests[0].method, 'GET');
  assert.equal(requests[0].headers.Authorization, 'Bearer fixture-gemini');
});

test('a Gemini reply streams through chat completions with effort, history, pictures and usage', async t => {
  const requests = intercept(t, () => reply('Gemini ', 'here.'));
  const deltas = [];
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(24, 1)]).toString('base64');
  const answer = await runApi({ id: 'googleai', apiKey: 'fixture-gemini', model: 'gemini-4-neon', effort: 'xhigh',
    prompt: 'Earlier\n\nWhat is this?', messages: [{ role: 'user', content: 'Earlier' }, { role: 'assistant', content: 'Noted.' }, { role: 'user', content: 'What is this?' }],
    images: [{ name: 'a.png', mime: 'image/png', data: png }], onDelta: d => deltas.push(d) });
  assert.equal(answer.text, 'Gemini here.');
  assert.equal(deltas.join(''), 'Gemini here.');
  assert.deepEqual(answer.usage, { input: 12, output: 4 });
  const { url, body } = requests[0];
  assert.equal(url, BASE + '/chat/completions');
  assert.equal(body.model, 'gemini-4-neon');
  assert.equal(body.reasoning_effort, 'xhigh');
  assert.equal(body.stream, true);
  assert.deepEqual(body.stream_options, { include_usage: true });
  assert.equal(body.messages.length, 3);
  assert.deepEqual(body.messages[2].content[0], { type: 'image_url', image_url: { url: 'data:image/png;base64,' + png } });
  assert.deepEqual(body.messages[2].content[1], { type: 'text', text: 'What is this?' });
  // No effort field for a model without documented levels; unsupported levels are refused before sending.
  await runApi({ id: 'googleai', apiKey: 'k', model: 'gemma-4-27b-it', prompt: 'Hi' });
  assert.equal(requests[1].body.reasoning_effort, undefined);
  await assert.rejects(runApi({ id: 'googleai', apiKey: 'k', model: 'gemini-4-carbon', effort: 'xhigh', prompt: 'Hi' }), /Unsupported effort/);
  assert.equal(requests.length, 2);
});

test('the Gemini API refuses other endpoints and asks for a key, without sending anything', async t => {
  const requests = intercept(t, () => reply('x'));
  await assert.rejects(runApi({ id: 'googleai', apiKey: 'k', baseUrl: 'https://example.test/v1beta/openai', prompt: 'Hi' }), /official endpoint/);
  const saved = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try { await assert.rejects(runApi({ id: 'googleai', prompt: 'Hi' }), /GEMINI_API_KEY/); }
  finally { if (saved !== undefined) process.env.GEMINI_API_KEY = saved; }
  await assert.rejects(runApi({ id: 'googleai', apiKey: 'k', prompt: 'Hi', documents: [] }), /only to OpenAI or Claude/);
  assert.equal(requests.length, 0);
});

test('the Gemini API connection uses Create\'s key until it has its own, and never shows it', async t => {
  const tmp = fs.mkdtempDisposableSync(path.join(__dirname, 'relay-host-test-'));
  t.after(() => tmp.remove());
  const { Host } = require('../src/host.cjs');
  const calls = [], checks = [];
  const vault = { isEncryptionAvailable: () => true, encryptString: s => Buffer.from(s).reverse(), decryptString: b => Buffer.from(b).reverse().toString('utf8') };
  const run = async args => { calls.push(args); args.onStatus?.('Thinking'); return { text: 'From ' + args.id, usage: { input: 3, output: 1 } }; };
  const host = new Host({ dir: tmp.path, vault, dialog: {}, readMeters: async () => ({}), push: () => {},
    cli: { discover: async () => ({}), runCli: run },
    api: { checkApi: async opts => { checks.push(opts); return { models: ['gemini-helium'] }; }, runApi: run } });
  host.db.prefs.checkpoints = false;
  const cmd = host.command.bind(host);
  const saved = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    let view = await cmd('view');
    assert.equal(view.connections.googleai.available, false);
    assert.equal(view.connections.googleai.detail, 'Add API key');
    view = await cmd('mediaSettings', { key: 'fixture-create-key', budget: 50 });
    assert.equal(view.connections.googleai.available, true);
    assert.equal(view.connections.googleai.saved, false);
    assert.equal(view.connections.googleai.detail, 'Key from Create');
    await cmd('check', { id: 'googleai' });
    assert.equal(checks.at(-1).apiKey, 'fixture-create-key');
    await cmd('switch', { id: 'googleai' });
    const send = async text => cmd('send', { text, signature: (await cmd('preview', { text })).signature });
    await send('Hello Gemini');
    assert.equal(calls.at(-1).id, 'googleai');
    assert.equal(calls.at(-1).apiKey, 'fixture-create-key');
    // Its own key wins, and removing it falls back to Create's again.
    view = await cmd('config', { id: 'googleai', key: 'fixture-own-key', model: '', budget: 15 });
    assert.equal(view.connections.googleai.detail, 'Key saved');
    await send('Again');
    assert.equal(calls.at(-1).apiKey, 'fixture-own-key');
    view = await cmd('config', { id: 'googleai', remove: true, model: '', budget: 15 });
    assert.equal(view.connections.googleai.detail, 'Key from Create');
    assert.equal(view.chat.turns.at(-1).id, 'googleai');
    assert.doesNotMatch(JSON.stringify(view), /fixture-(?:create|own)-key/);
  } finally { if (saved !== undefined) process.env.GEMINI_API_KEY = saved; }
});
