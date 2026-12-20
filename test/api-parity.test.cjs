'use strict';
// Platform parity phase 6 (0.55): API platform tools, on simulated provider responses.
// Nothing here reaches a provider; fetch is replaced in every test.
const test = require('node:test');
const assert = require('node:assert/strict');
const { runApi, validateTool, showsReasoning, imageType } = require('../src/api.cjs');

const frame = data => 'data:' + JSON.stringify(data) + '\r\n\r\n';
function stream(data, headers = {}) {
  return new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(data)); c.close(); } }),
    { headers: { 'Content-Type': 'text/event-stream', ...headers } });
}
function intercept(t, respond) {
  const requests = [];
  t.mock.method(global, 'fetch', async (url, opts) => {
    requests.push({ url: String(url), ...opts, body: opts?.body ? JSON.parse(opts.body) : undefined });
    return respond(requests.length, String(url));
  });
  return requests;
}
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(24, 1)]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(24, 2)]);
const PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');

test('tool allowlist: Grok search on Grok 4 models, images for OpenAI and Grok, nothing for local', () => {
  validateTool('xai', 'webSearch', 'grok-4.7');
  validateTool('xai', 'webSearch', '');
  assert.throws(() => validateTool('xai', 'webSearch', 'grok-3-mini'), /unavailable for the selected model/);
  validateTool('xai', 'imageGeneration', 'grok-3-mini');
  validateTool('openai', 'imageGeneration', 'gpt-6.3-astra');
  assert.throws(() => validateTool('openai', 'imageGeneration', 'gpt-4o'), /unavailable/);
  for (const [id, key] of [['anthropic', 'imageGeneration'], ['xai', 'codeInterpreter'], ['nyquest', 'imageGeneration'], ['local', 'webSearch'], ['__proto__', 'webSearch'], ['openai', 'toString']]) {
    assert.throws(() => validateTool(id, key, ''), /does not support/, id + ' ' + key);
  }
});

test('reasoning summaries are requested only where the model can return them', () => {
  assert.equal(showsReasoning('openai', 'gpt-6.3-astra'), true);
  assert.equal(showsReasoning('openai', 'gpt-4o'), false);
  for (const model of ['claude-sonnet-5-5', 'claude-opus-5', 'claude-haiku-5-5', 'claude-fable-5-2', 'claude-opus-4-7', 'claude-sonnet-4-6']) assert.equal(showsReasoning('anthropic', model), true, model);
  for (const model of ['claude-haiku-4-5', 'claude-opus-4-5-20251101', 'claude-sonnet-4-5']) assert.equal(showsReasoning('anthropic', model), false, model);
  assert.equal(showsReasoning('nyquest', 'nyquest/auto'), false);
});

test('OpenAI reasoning summary streams into the result, never into the reply text', async t => {
  const requests = intercept(t, () => stream(
    frame({ type: 'response.reasoning_summary_text.delta', delta: 'Compared the two ' }) +
    frame({ type: 'response.reasoning_summary_text.delta', delta: 'options.' }) +
    frame({ type: 'response.reasoning_summary_text.done' }) +
    frame({ type: 'response.output_text.delta', delta: 'Use B.' }) +
    frame({ type: 'response.completed', response: { status: 'completed', output: [], usage: { input_tokens: 9, output_tokens: 3 } } })));
  const deltas = [];
  const reply = await runApi({ id: 'openai', apiKey: 'k', prompt: 'A or B?', effort: 'high', reasoning: true, onDelta: d => deltas.push(d) });
  assert.equal(reply.text, 'Use B.');
  assert.equal(deltas.join(''), 'Use B.');
  assert.equal(reply.reasoning, 'Compared the two options.');
  assert.deepEqual(requests[0].body.reasoning, { effort: 'high', summary: 'auto' });
  // Off unless asked; never requested for a model without reasoning.
  await runApi({ id: 'openai', apiKey: 'k', prompt: 'A or B?' });
  assert.equal(requests[1].body.reasoning, undefined);
  await runApi({ id: 'openai', apiKey: 'k', prompt: 'x', model: 'gpt-4o', reasoning: true });
  assert.equal(requests[2].body.reasoning, undefined);
});

test('Claude thinking summaries: adaptive thinking with display summarized, read from thinking blocks', async t => {
  const requests = intercept(t, () => stream(
    frame({ type: 'message_start', message: { usage: { input_tokens: 5, output_tokens: 0 } } }) +
    frame({ type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } }) +
    frame({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'Checked the units.' } }) +
    frame({ type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig' } }) +
    frame({ type: 'content_block_stop', index: 0 }) +
    frame({ type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } }) +
    frame({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: '42 km' } }) +
    frame({ type: 'content_block_stop', index: 1 }) +
    frame({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 4 } }) +
    frame({ type: 'message_stop' })));
  const reply = await runApi({ id: 'anthropic', apiKey: 'k', prompt: 'How far?', reasoning: true });
  assert.equal(reply.text, '42 km');
  assert.equal(reply.reasoning, 'Checked the units.');
  assert.deepEqual(requests[0].body.thinking, { type: 'adaptive', display: 'summarized' });
  await runApi({ id: 'anthropic', apiKey: 'k', prompt: 'x', model: 'claude-haiku-4-5', reasoning: true });
  assert.equal(requests[1].body.thinking, undefined);
});

test('Grok web search goes through xAI Responses and cites its sources', async t => {
  const requests = intercept(t, () => stream(
    frame({ type: 'response.web_search_call.completed', output_index: 0 }) +
    frame({ type: 'response.output_text.delta', output_index: 1, content_index: 0, delta: 'It rained.' }) +
    frame({ type: 'response.output_text.annotation.added', output_index: 1, content_index: 0, annotation: { type: 'url_citation', url: 'https://weather.example/today', end_index: 10 } }) +
    frame({ type: 'response.completed', response: { status: 'completed', model: 'grok-4.7', output: [{ type: 'web_search_call', status: 'completed' }], usage: { input_tokens: 20, output_tokens: 3 } } })));
  const reply = await runApi({ id: 'xai', apiKey: 'k', prompt: 'Weather?', model: 'grok-4.7', tool: 'webSearch', question: 'Weather?' });
  assert.equal(requests[0].url, 'https://api.x.ai/v1/responses');
  assert.deepEqual(requests[0].body.tools, [{ type: 'web_search' }]);
  assert.equal(requests[0].body.store, false);
  assert.equal(requests[0].body.messages, undefined);
  assert.match(reply.text, /^It rained\. \[weather\.example\]\(https:\/\/weather\.example\/today\)$/);
  assert.deepEqual(reply.usage, { input: 20, output: 3 });
  // Plain Grok chat stays on Chat Completions; its reasoning_content becomes the summary.
  const plain = intercept(t, () => stream(frame({ choices: [{ delta: { reasoning_content: 'Thought.', content: 'Hi' } }] }) + 'data: [DONE]\r\n\r\n'));
  const chat = await runApi({ id: 'xai', apiKey: 'k', prompt: 'Hello', reasoning: true });
  assert.equal(plain[0].url, 'https://api.x.ai/v1/chat/completions');
  assert.equal(chat.text, 'Hi');
  assert.equal(chat.reasoning, 'Thought.');
});

test('OpenAI image generation returns the picture, forced through the image tool', async t => {
  const requests = intercept(t, () => stream(
    frame({ type: 'response.image_generation_call.partial_image', partial_image_b64: 'AAAA' }) +
    frame({ type: 'response.completed', response: { status: 'completed', output: [{ type: 'image_generation_call', status: 'completed', result: PNG.toString('base64'), revised_prompt: 'A red fox in snow' }], usage: { input_tokens: 10, output_tokens: 0 } } })));
  const reply = await runApi({ id: 'openai', apiKey: 'k', prompt: 'Draw a fox', tool: 'imageGeneration', question: 'Draw a fox' });
  assert.deepEqual(requests[0].body.tools, [{ type: 'image_generation' }]);
  assert.deepEqual(requests[0].body.tool_choice, { type: 'image_generation' });
  assert.equal(reply.image.mime, 'image/png');
  assert.equal(reply.image.data, PNG.toString('base64'));
  assert.equal(reply.text, 'Generated an image.\n\nPrompt used: A red fox in snow');
  intercept(t, () => stream(frame({ type: 'response.output_text.delta', delta: 'I cannot.' }) + frame({ type: 'response.completed', response: { status: 'completed', output: [] } })));
  await assert.rejects(runApi({ id: 'openai', apiKey: 'k', prompt: 'Draw', tool: 'imageGeneration' }), /returned no image/);
});

test('Grok Imagine sends only the current message and accepts base64 or a trusted link', async t => {
  let requests = intercept(t, () => Response.json({ data: [{ b64_json: JPEG.toString('base64'), revised_prompt: 'A fox' }] }));
  const reply = await runApi({ id: 'xai', apiKey: 'k', prompt: 'Long transcript…\n\nDraw a fox', question: 'Draw a fox', tool: 'imageGeneration' });
  assert.equal(requests[0].url, 'https://api.x.ai/v1/images/generations');
  assert.deepEqual(requests[0].body, { model: 'grok-imagine-image-2.0', prompt: 'Draw a fox', n: 1, response_format: 'b64_json' });
  assert.equal(reply.image.mime, 'image/jpeg');
  assert.equal(reply.model, 'grok-imagine-image-2.0');
  requests = intercept(t, (n) => n === 1 ? Response.json({ data: [{ url: 'https://imgen.x.ai/abc.png' }] }) : new Response(PNG));
  const linked = await runApi({ id: 'xai', apiKey: 'k', prompt: 'p', question: 'Draw', tool: 'imageGeneration' });
  assert.equal(linked.image.mime, 'image/png');
  assert.equal(requests[1].url, 'https://imgen.x.ai/abc.png');
  assert.equal(requests[1].headers, undefined, 'no API key on the download');
  intercept(t, () => Response.json({ data: [{ url: 'https://evil.example/x.png' }] }));
  await assert.rejects(runApi({ id: 'xai', apiKey: 'k', prompt: 'p', question: 'Draw', tool: 'imageGeneration' }), /does not trust/);
  intercept(t, () => Response.json({ data: [{ b64_json: Buffer.from('<svg/>').toString('base64') }] }));
  await assert.rejects(runApi({ id: 'xai', apiKey: 'k', prompt: 'p', question: 'Draw', tool: 'imageGeneration' }), /returned no image/);
  assert.equal(imageType(Buffer.from('RIFF0000WEBPVP8 ')), 'image/webp');
});

test('PDF documents go to OpenAI and Claude in the current message; others are refused', async t => {
  const doc = { name: 'report.pdf', mime: 'application/pdf', data: PDF.toString('base64') };
  const openai = intercept(t, () => stream(frame({ type: 'response.output_text.delta', delta: 'Read.' }) + frame({ type: 'response.completed', response: { status: 'completed', output: [] } })));
  await runApi({ id: 'openai', apiKey: 'k', prompt: 'Summarize', documents: [doc] });
  assert.deepEqual(openai[0].body.input, [{ role: 'user', content: [
    { type: 'input_file', filename: 'report.pdf', file_data: 'data:application/pdf;base64,' + doc.data }, { type: 'input_text', text: 'Summarize' }] }]);
  const claude = intercept(t, () => stream(frame({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: 'Read.' } }) +
    frame({ type: 'message_delta', delta: { stop_reason: 'end_turn' } }) + frame({ type: 'message_stop' })));
  await runApi({ id: 'anthropic', apiKey: 'k', prompt: 'Summarize', documents: [doc] });
  assert.deepEqual(claude[0].body.messages.at(-1).content[0], { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: doc.data }, title: 'report.pdf' });
  await assert.rejects(runApi({ id: 'xai', apiKey: 'k', prompt: 'x', documents: [doc] }), /only to OpenAI or Claude/);
  await assert.rejects(runApi({ id: 'openai', apiKey: 'k', prompt: 'x', documents: [{ ...doc, data: Buffer.from('MZ').toString('base64') }] }), /could not be prepared/);
  await assert.rejects(runApi({ id: 'openai', apiKey: 'k', prompt: 'x', documents: [{ ...doc, name: 'a.exe' }] }), /could not be prepared/);
});

test('a pending Nyquest settlement adds a notice to the reply', async t => {
  intercept(t, () => stream(frame({ choices: [{ delta: { content: 'Done' } }] }) + 'data: [DONE]\r\n\r\n', { 'x-nyquest-settlement': 'pending' }));
  const reply = await runApi({ id: 'nyquest', apiKey: 'k', prompt: 'Hi' });
  assert.equal(reply.text, 'Done\n\n*Nyquest is still settling the charge for this reply. Check Usage before sending it again.*');
  intercept(t, () => stream(frame({ choices: [{ delta: { content: 'Done' } }] }) + 'data: [DONE]\r\n\r\n', { 'x-nyquest-settlement': 'settled' }));
  assert.equal((await runApi({ id: 'nyquest', apiKey: 'k', prompt: 'Hi' })).text, 'Done');
});
