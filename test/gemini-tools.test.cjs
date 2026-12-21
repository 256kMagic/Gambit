'use strict';
// Platform parity phase 9 (0.58): Gemini's Google Search, code execution and thought
// summaries through the Interactions API, on simulated responses. Nothing reaches Google.
const test = require('node:test');
const assert = require('node:assert/strict');
const { runApi, validateTool, showsReasoning } = require('../src/api.cjs');

const INTERACTIONS = 'https://generativelanguage.googleapis.com/v1beta/interactions';
function intercept(t, respond) {
  const requests = [];
  t.mock.method(global, 'fetch', async (url, opts) => {
    requests.push({ url: String(url), ...opts, body: opts?.body ? JSON.parse(opts.body) : undefined });
    return respond(requests.length, String(url));
  });
  return requests;
}
const done = (steps, extra = {}) => Response.json({ id: 'v1_abc', status: 'completed', model: 'gemini-helium', steps,
  usage: { total_input_tokens: 120, total_cached_tokens: 20, total_output_tokens: 30, total_thought_tokens: 15, total_tool_use_tokens: 40 }, ...extra });
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(24, 1)]).toString('base64');

test('Google Search goes to the Interactions API with Google\'s key header, and nothing is stored', async t => {
  const text = 'Rain is likely tomorrow. Winds stay light.';
  const requests = intercept(t, () => done([
    { type: 'google_search_call', arguments: { queries: ['weather tomorrow Boca Raton', 'wind [forecast]*'] } },
    { type: 'google_search_result', call_id: 'c1', result: [{ search_suggestions: '<div onclick="x()">chip</div>' }] },
    { type: 'model_output', content: [{ type: 'text', text, annotations: [
      { type: 'url_citation', url: 'https://weather.example/today', title: 'Forecast', start_index: 0, end_index: 24 },
      { type: 'url_citation', url: 'http://insecure.example/', start_index: 25, end_index: 42 },
      { type: 'url_citation', url: 'javascript:alert(1)', start_index: 25, end_index: 42 }
    ] }] }
  ]));
  const statuses = [], deltas = [];
  const png = PNG;
  const answer = await runApi({ id: 'googleai', apiKey: 'fixture-gemini', model: 'gemini-helium', effort: 'low', tool: 'webSearch',
    prompt: 'Will it rain?', images: [{ name: 'sky.png', mime: 'image/png', data: png }],
    onStatus: s => statuses.push(s), onDelta: d => deltas.push(d) });
  const { url, headers, body, method } = requests[0];
  assert.equal(url, INTERACTIONS);
  assert.equal(method, 'POST');
  assert.equal(headers['x-goog-api-key'], 'fixture-gemini');
  assert.equal(headers['Api-Revision'], '2026-05-20');
  assert.equal(headers.Authorization, undefined);
  assert.deepEqual(body, { model: 'gemini-helium', store: false, background: false, stream: false,
    input: [{ type: 'image', mime_type: 'image/png', data: png }, { type: 'text', text: 'Will it rain?' }],
    tools: [{ type: 'google_search' }], generation_config: { thinking_level: 'low' } });
  assert.ok(statuses.includes('Searching with Google…'));
  // The HTTPS source goes after the sentence it supports; other schemes are dropped.
  assert.ok(answer.text.startsWith('Rain is likely tomorrow. [weather.example](https://weather.example/today) Winds stay light.'), answer.text);
  assert.doesNotMatch(answer.text, /insecure|javascript|onclick|<div/);
  // The searches behind the answer, as plain Google links with Markdown characters removed.
  assert.match(answer.text, /\n\nGoogle Search: \[weather tomorrow Boca Raton\]\(https:\/\/www\.google\.com\/search\?q=weather%20tomorrow%20Boca%20Raton\) · \[wind forecast\]\(https:\/\/www\.google\.com\/search\?q=wind%20%5Bforecast%5D\*\)$/);
  assert.equal(deltas.join(''), answer.text);
  // Tool results count as input and thoughts as output.
  assert.deepEqual(answer.usage, { input: 160, output: 45, cached: 20 });
  assert.equal(answer.model, 'gemini-helium');
  assert.equal(answer.reasoning, undefined);
});

test('a search reply without a confirmed search or usable sources says so', async t => {
  intercept(t, n => n === 1
    ? done([{ type: 'model_output', content: [{ type: 'text', text: 'From memory: probably.' }] }])
    : done([{ type: 'google_search_call', arguments: { queries: [] } }, { type: 'model_output', content: [{ type: 'text', text: 'Searched.' }] }]));
  const unconfirmed = await runApi({ id: 'googleai', apiKey: 'k', tool: 'webSearch', prompt: 'Q' });
  assert.equal(unconfirmed.text, 'From memory: probably.\n\n*No web search was confirmed for this reply.*');
  const unsourced = await runApi({ id: 'googleai', apiKey: 'k', tool: 'webSearch', prompt: 'Q' });
  assert.equal(unsourced.text, 'Searched.\n\n*The provider supplied no usable HTTPS citations.*');
});

test('code execution keeps the answer, saves the first chart and reports tool errors', async t => {
  const requests = intercept(t, n => done([
    { type: 'code_execution_call', arguments: { language: 'python', code: 'print(sum(range(10)))' } },
    { type: 'code_execution_result', result: n === 1 ? '45' : 'Traceback', ...(n === 2 && { is_error: true }) },
    { type: 'model_output', content: [{ type: 'text', text: 'The sum is 45.' }, { type: 'image', data: PNG }, { type: 'image', data: 'bm90IGFuIGltYWdl' }] }
  ]));
  const answer = await runApi({ id: 'googleai', apiKey: 'k', model: 'gemini-4-neon', tool: 'codeInterpreter', prompt: 'Sum 0..9 and plot it' });
  assert.deepEqual(requests[0].body.tools, [{ type: 'code_execution' }]);
  assert.equal(requests[0].body.generation_config, undefined);
  assert.deepEqual(answer.image, { data: PNG, mime: 'image/png' });
  assert.equal(answer.text, 'The sum is 45.\n\n*Gemini made 2 pictures; the first is saved with this reply.*');
  const failed = await runApi({ id: 'googleai', apiKey: 'k', tool: 'codeInterpreter', prompt: 'Again' });
  assert.match(failed.text, /\*The provider reported a tool error\. Check the result before relying on it\.\*/);
  // The generated code and its raw output never enter the chat.
  assert.doesNotMatch(answer.text + failed.text, /print\(|Traceback/);
});

test('thought summaries use the Interactions API only when asked and the model thinks', async t => {
  const requests = intercept(t, n => n === 1
    ? done([{ type: 'thought', signature: 's', summary: [{ type: 'text', text: 'Compared both options.' }] },
      { type: 'model_output', content: [{ type: 'text', text: 'Choose B.' }] }])
    : new Response('data: ' + JSON.stringify({ choices: [{ delta: { content: 'Plain.' }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n',
      { headers: { 'Content-Type': 'text/event-stream' } }));
  assert.equal(showsReasoning('googleai', 'gemini-helium'), true);
  assert.equal(showsReasoning('googleai', 'gemma-4-27b-it'), false);
  const thought = await runApi({ id: 'googleai', apiKey: 'k', model: 'gemini-helium', reasoning: true, prompt: 'A or B?' });
  assert.equal(requests[0].url, INTERACTIONS);
  assert.deepEqual(requests[0].body.generation_config, { thinking_summaries: 'auto' });
  assert.equal(requests[0].body.tools, undefined);
  assert.equal(thought.text, 'Choose B.');
  assert.equal(thought.reasoning, 'Compared both options.');
  // Without the setting, for a model with no thinking levels, or with project tools: the streamed compatible route.
  await runApi({ id: 'googleai', apiKey: 'k', model: 'gemini-helium', prompt: 'Hi' });
  await runApi({ id: 'googleai', apiKey: 'k', model: 'gemma-4-27b-it', reasoning: true, prompt: 'Hi' });
  for (const r of requests.slice(1)) assert.match(r.url, /\/v1beta\/openai\/chat\/completions$/);
  assert.equal(requests.length, 3);
});

test('Gemini tools refuse unsuitable models, project tools and documents before sending', async t => {
  const requests = intercept(t, () => done([]));
  for (const model of ['gemma-4-27b-it', 'gemini-2.5-flash', 'gemini-3-pro-image-preview', 'gemini-4-live']) {
    assert.throws(() => validateTool('googleai', 'webSearch', model), /unavailable for the selected model/, model);
    await assert.rejects(runApi({ id: 'googleai', apiKey: 'k', model, tool: 'webSearch', prompt: 'Q' }), /unavailable/);
  }
  const toolbox = { tools: [{ name: 'read_file', inputSchema: { type: 'object' } }], call: async () => '' };
  await assert.rejects(runApi({ id: 'googleai', apiKey: 'k', tool: 'webSearch', prompt: 'Q', toolbox }), /without project tools or MCP/);
  await assert.rejects(runApi({ id: 'googleai', apiKey: 'k', tool: 'codeInterpreter', prompt: 'Q', documents: [] }), /only to OpenAI or Claude/);
  assert.equal(requests.length, 0);
});

test('an unfinished, failed or empty interaction is an error, and HTTP errors stay generic', async t => {
  const bodies = [
    { status: 'failed', steps: [] },
    { status: 'incomplete', steps: [{ type: 'model_output', content: [{ type: 'text', text: 'Half' }] }] },
    { status: 'completed' },
    { status: 'completed', steps: [{ type: 'thought', summary: [] }] },
    { error: { code: 'internal', message: 'secret detail' } }
  ];
  intercept(t, n => n <= bodies.length ? Response.json(bodies[n - 1]) : new Response('{"error":{"message":"key AIza-leak"}}', { status: 403 }));
  for (const body of bodies) {
    await assert.rejects(runApi({ id: 'googleai', apiKey: 'k', tool: 'webSearch', prompt: 'Q' }), error => {
      assert.doesNotMatch(error.message, /secret detail/);
      return /did not finish|no text/.test(error.message);
    }, JSON.stringify(body));
  }
  await assert.rejects(runApi({ id: 'googleai', apiKey: 'k', tool: 'webSearch', prompt: 'Q' }), error => error.message.startsWith('HTTP 403.') && !/AIza/.test(error.message));
});

test('through the host, a Gemini code execution chart is saved with the turn and PDFs stay text', async t => {
  const fs = require('node:fs'), path = require('node:path');
  const tmp = fs.mkdtempDisposableSync(path.join(__dirname, 'relay-host-test-'));
  t.after(() => tmp.remove());
  const { Host } = require('../src/host.cjs');
  const calls = [];
  const png = Buffer.from(PNG, 'base64');
  const run = async args => { calls.push(args); return { text: 'The sum is 45.', image: { data: PNG, mime: 'image/png' }, usage: { input: 3, output: 1 } }; };
  const vault = { isEncryptionAvailable: () => true, encryptString: s => Buffer.from(s).reverse(), decryptString: b => Buffer.from(b).reverse().toString('utf8') };
  const host = new Host({ dir: tmp.path, vault, dialog: {}, readMeters: async () => ({}), push: () => {},
    cli: { discover: async () => ({}), runCli: run }, api: { checkApi: async () => ({ models: [] }), runApi: run } });
  host.db.prefs.checkpoints = false;
  host.mediaDir = path.join(tmp.path, 'media');
  const cmd = host.command.bind(host);
  await cmd('mediaSettings', { key: 'fixture-create-key', budget: 50 });
  await cmd('switch', { id: 'googleai' });
  await cmd('prefs', { ...host.db.prefs, pdfDocuments: true, showReasoning: true });
  const chat = host.db.threads.find(x => x.uuid === host.db.active);
  const pdf = path.join(tmp.path, 'report.pdf');
  fs.writeFileSync(pdf, '%PDF-1.7\nfixture\n%%EOF\n');
  chat.files.push({ name: 'report.pdf', text: 'EXTRACTED TEXT', sourcePath: pdf, uuid: 'f1', at: Date.now() });
  const packet = await cmd('preview', { text: 'Sum 0..9 and plot it', tool: 'codeInterpreter' });
  assert.equal(packet.documents, undefined);
  assert.match(packet.prompt, /EXTRACTED TEXT/);
  const view = await cmd('send', { text: 'Sum 0..9 and plot it', signature: packet.signature, tool: 'codeInterpreter' });
  assert.equal(calls.at(-1).id, 'googleai');
  assert.equal(calls.at(-1).tool, 'codeInterpreter');
  assert.equal(calls.at(-1).reasoning, true);
  assert.equal(calls.at(-1).documents, undefined);
  const turn = view.chat.turns.at(-1);
  assert.equal(turn.tool, 'codeInterpreter');
  assert.equal(turn.asset.kind, 'image');
  assert.deepEqual(fs.readFileSync(path.join(host.mediaDir, turn.asset.name)), png);
  assert.doesNotMatch(JSON.stringify(view), /fixture-create-key/);
});
