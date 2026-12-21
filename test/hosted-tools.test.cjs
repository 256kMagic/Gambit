'use strict';
// Platform parity phase 10 (0.59): Claude web fetch, Grok X Search and Grok code execution,
// on simulated provider responses. Nothing here reaches a provider.
const test = require('node:test');
const assert = require('node:assert/strict');
const { runApi, validateTool, PROVIDER_TOOLS } = require('../src/api.cjs');

const frame = data => 'data:' + JSON.stringify(data) + '\r\n\r\n';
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
const completed = (output, usage = { input_tokens: 10, output_tokens: 4 }) => stream(
  output.filter(o => o.type === 'message').flatMap(o => o.content).map(c => frame({ type: 'response.output_text.delta', output_index: 0, content_index: 0, delta: c.text })).join('') +
  frame({ type: 'response.completed', response: { status: 'completed', output, usage } }));

test('the new tools are offered only where each provider supports them', () => {
  assert.deepEqual(PROVIDER_TOOLS.anthropic, ['webSearch', 'codeInterpreter', 'webFetch']);
  assert.deepEqual(PROVIDER_TOOLS.xai, ['webSearch', 'imageGeneration', 'xSearch', 'codeInterpreter']);
  assert.deepEqual(PROVIDER_TOOLS.googleai, ['webSearch', 'codeInterpreter', 'webFetch']);
  for (const model of ['claude-sonnet-5-5', 'claude-opus-4-7', 'claude-haiku-4-5', '']) validateTool('anthropic', 'webFetch', model);
  assert.throws(() => validateTool('anthropic', 'webFetch', 'claude-3-haiku'), /unavailable/);
  for (const key of ['xSearch', 'codeInterpreter']) {
    validateTool('xai', key, 'grok-4.7');
    validateTool('xai', key, '');
    assert.throws(() => validateTool('xai', key, 'grok-3-mini'), /unavailable for the selected model/);
  }
  for (const [id, key] of [['openai', 'webFetch'], ['openai', 'xSearch'], ['anthropic', 'xSearch'], ['googleai', 'xSearch'], ['nyquest', 'webFetch']]) {
    assert.throws(() => validateTool(id, key, ''), /does not support/, id + ' ' + key);
  }
});

test('Claude web fetch reads linked pages only, never links from tool results, and lists what it read', async t => {
  const page = { type: 'web_fetch_result', url: 'https://docs.example/guide', retrieved_at: '2026-12-20T10:00:00Z',
    content: { type: 'document', source: { type: 'text', media_type: 'text/plain', data: 'RAW PAGE TEXT' }, title: 'Guide' } };
  const requests = intercept(t, () => stream(
    frame({ type: 'content_block_start', index: 0, content_block: { type: 'server_tool_use', id: 'srvtoolu_1', name: 'web_fetch' } }) +
    frame({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"url":"https://docs.example/guide"}' } }) +
    frame({ type: 'content_block_stop', index: 0 }) +
    frame({ type: 'content_block_start', index: 1, content_block: { type: 'web_fetch_tool_result', tool_use_id: 'srvtoolu_1', content: page } }) +
    frame({ type: 'content_block_stop', index: 1 }) +
    frame({ type: 'content_block_start', index: 2, content_block: { type: 'text', text: '' } }) +
    frame({ type: 'content_block_delta', index: 2, delta: { type: 'text_delta', text: 'The guide covers setup.' } }) +
    frame({ type: 'content_block_stop', index: 2 }) +
    frame({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 7 } }) +
    frame({ type: 'message_stop' })));
  const statuses = [];
  const reply = await runApi({ id: 'anthropic', apiKey: 'k', tool: 'webFetch', prompt: 'Summarize https://docs.example/guide', onStatus: s => statuses.push(s) });
  assert.deepEqual(requests[0].body.tools, [{ type: 'web_fetch_20250910', name: 'web_fetch', max_uses: 5, max_content_tokens: 50000,
    url_sources: { client_tool_results: { type: 'none' } } }]);
  assert.match(requests[0].url, /api\.anthropic\.com\/v1\/messages$/);
  assert.equal(reply.text, 'The guide covers setup.\n\nClaude read [docs.example](https://docs.example/guide)');
  assert.doesNotMatch(reply.text, /RAW PAGE TEXT/);
  assert.ok(statuses.includes('Reading the page…'));
});

test('Claude web fetch notes a reply that read nothing, and a fetch error', async t => {
  intercept(t, n => stream(n === 1
    ? frame({ type: 'content_block_start', content_block: { type: 'text', text: 'No link given.' } }) + frame({ type: 'message_stop' })
    : frame({ type: 'content_block_start', content_block: { type: 'server_tool_use', name: 'web_fetch' } }) +
      frame({ type: 'content_block_start', content_block: { type: 'web_fetch_tool_result', content: { type: 'web_fetch_tool_result_error', error_code: 'url_not_accessible' } } }) +
      frame({ type: 'content_block_start', content_block: { type: 'text', text: 'I could not open it.' } }) + frame({ type: 'message_stop' })));
  const none = await runApi({ id: 'anthropic', apiKey: 'k', tool: 'webFetch', prompt: 'Read the guide' });
  assert.equal(none.text, 'No link given.\n\n*No page was read for this reply. Claude reads only links that appear in the conversation.*');
  const failed = await runApi({ id: 'anthropic', apiKey: 'k', tool: 'webFetch', prompt: 'Read https://down.example' });
  assert.equal(failed.text, 'I could not open it.\n\n*The provider reported a tool error. Check the result before relying on it.*');
});

test('Grok X Search goes through xAI\'s Responses API and links the posts it cites', async t => {
  const text = 'SpaceX posted a launch update.';
  const requests = intercept(t, n => completed([
    ...(n === 1 ? [{ type: 'custom_tool_call', name: 'x_keyword_search', call_id: 'c1', input: '{"query":"SpaceX"}', status: 'completed' }] : []),
    { type: 'message', content: [{ type: 'output_text', text, annotations: n === 1 ? [{ type: 'url_citation', url: 'https://x.com/SpaceX/status/1', start_index: 0, end_index: text.length }] : [] }] }
  ]));
  const statuses = [];
  const reply = await runApi({ id: 'xai', apiKey: 'xai-key', model: 'grok-4.7', tool: 'xSearch', prompt: 'What did SpaceX post?', onStatus: s => statuses.push(s) });
  const { url, body } = requests[0];
  assert.equal(url, 'https://api.x.ai/v1/responses');
  assert.deepEqual(body.tools, [{ type: 'x_search' }]);
  assert.equal(body.store, false);
  assert.equal(reply.text, text + ' [x.com](https://x.com/SpaceX/status/1)');
  assert.ok(statuses.includes('Searching X…'));
  // A reply with no X search call says so; a different custom call does not count.
  const unconfirmed = await runApi({ id: 'xai', apiKey: 'xai-key', model: 'grok-4.7', tool: 'xSearch', prompt: 'Again' });
  assert.equal(unconfirmed.text, text + '\n\n*No X search was confirmed for this reply.*');
});

test('Grok code execution uses code_interpreter and reports when no code ran', async t => {
  const requests = intercept(t, n => completed([
    ...(n === 1 ? [{ type: 'code_interpreter_call', status: 'completed', code: 'print(45)' }] : []),
    { type: 'message', content: [{ type: 'output_text', text: 'The answer is 45.' }] }
  ]));
  const ran = await runApi({ id: 'xai', apiKey: 'xai-key', tool: 'codeInterpreter', prompt: 'Sum 0..9' });
  assert.deepEqual(requests[0].body.tools, [{ type: 'code_interpreter' }]);
  assert.equal(requests[0].url, 'https://api.x.ai/v1/responses');
  assert.equal(ran.text, 'The answer is 45.');
  assert.doesNotMatch(ran.text, /print\(/);
  const skipped = await runApi({ id: 'xai', apiKey: 'xai-key', tool: 'codeInterpreter', prompt: 'Sum 0..9' });
  assert.equal(skipped.text, 'The answer is 45.\n\n*No code execution was confirmed for this reply.*');
});

test('Gemini URL context reads the links in the message through the Interactions API and cites them', async t => {
  const text = 'Both recipes bake for 30 minutes.';
  const requests = intercept(t, n => Response.json({ status: 'completed', steps: n === 1 ? [
    { type: 'url_context_result', result: [{ url: 'https://recipes.example/a', status: 'success' }] },
    { type: 'model_output', content: [{ type: 'text', text, annotations: [{ type: 'url_citation', url: 'https://recipes.example/a', title: 'A', start_index: 0, end_index: text.length }] }] }
  ] : [{ type: 'model_output', content: [{ type: 'text', text: 'Which recipes?' }] }] }));
  const statuses = [];
  const reply = await runApi({ id: 'googleai', apiKey: 'k', tool: 'webFetch', prompt: 'Compare https://recipes.example/a and /b', onStatus: s => statuses.push(s) });
  assert.equal(requests[0].url, 'https://generativelanguage.googleapis.com/v1beta/interactions');
  assert.deepEqual(requests[0].body.tools, [{ type: 'url_context' }]);
  assert.equal(reply.text, text + ' [recipes.example](https://recipes.example/a)');
  assert.ok(statuses.includes('Reading the page…'));
  const none = await runApi({ id: 'googleai', apiKey: 'k', tool: 'webFetch', prompt: 'Compare them' });
  assert.equal(none.text, 'Which recipes?\n\n*No page was read for this reply. Gemini reads only public links that appear in the conversation.*');
});
