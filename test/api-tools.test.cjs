'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { runApi } = require('../src/api.cjs');

const schema = { type: 'object', properties: { topic: { type: 'string' } }, required: ['topic'], additionalProperties: false };
const entry = { name: 'project_lookup', description: 'Lookup project', inputSchema: schema };
const args = { topic: 'board' };
const fixture = { id: 'nyquest', apiKey: 'fixture-pat', prompt: 'Find the measurements.' };
const definition = { name: entry.name, description: entry.description, parameters: schema };
const call = (id = 'call_1', name = entry.name, raw = JSON.stringify(args)) =>
  ({ type: 'function', id, function: { name, arguments: raw } });
const chat = (...calls) => ({ choices: [{ finish_reason: 'tool_calls', message: { content: null, tool_calls: calls } }] });
const final = { choices: [{ finish_reason: 'stop', message: { content: 'Eight.' } }] };
const sse = (...items) => new Response(items.map(item =>
  'data: ' + (item === '[DONE]' ? item : JSON.stringify(item)) + '\n\n').join(''),
  { headers: { 'content-type': 'text/event-stream' } });

function setup(t, ...replies) {
  const requests = [], invocations = [], deltas = [];
  t.mock.method(global, 'fetch', async (url, options) => {
    requests.push({ url, headers: options.headers, body: JSON.parse(options.body) });
    const value = replies.shift();
    assert(value, 'unexpected request');
    return value instanceof Response ? value : Response.json(value);
  });
  const toolbox = { tools: [entry], async call(name, args) {
    invocations.push({ name, args });
    return 'MCP result ' + invocations.length;
  } };
  const run = extra => runApi({ ...fixture, toolbox, onDelta: d => deltas.push(d), ...extra });
  return { requests, invocations, deltas, toolbox, run };
}

test('a text-only local server can request a reviewed MCP tool after rejecting native tools', async t => {
  const calls = [], requests = [];
  t.mock.method(global, 'fetch', async (url, options) => {
    const data = JSON.parse(options.body);
    requests.push(data);
    if (data.tools) return new Response('', { status: 400 });
    const prompt = data.messages.at(-1).content;
    if (prompt.includes('reviewed result')) return Response.json(final);
    const tag = prompt.match(/gambit_[a-f0-9]{32}/)[0];
    const content = JSON.stringify({ [tag]: { name: entry.name, arguments: args } });
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] });
  });
  const reply = await runApi({ id: 'local', prompt: 'Review the topic.', toolbox: {
    tools: [entry], call: async (name, data) => { calls.push({ name, data }); return 'reviewed result'; }
  } });
  assert.equal(reply.text, 'Eight.');
  assert.equal(requests.length, 3);
  assert.equal(requests[1].stream_options, undefined);
  assert.deepEqual(requests[2].messages.map(m=>m.role), ['user','assistant','user']);
  assert.deepEqual(calls, [{ name: entry.name, data: args }]);
});

test('local HTTP failures never replay an executed tool or bypass a rate limit', async t => {
  const { requests, invocations, run } = setup(t, chat(call()), new Response('', { status: 400 }),
    new Response('', { status: 429 }), new Response('', { status: 400 }));
  await assert.rejects(run({ id:'local' }), /HTTP 400/);
  await assert.rejects(run({ id:'local' }), /HTTP 429/);
  await assert.rejects(run(), /HTTP 400/);
  assert.equal(invocations.length, 1);
  assert.equal(requests.length, 4);
});

test('Nyquest Auto requests complete MCP messages and keeps normal chat streaming', async t => {
  const { requests, invocations, run } = setup(t, chat(call()), final, final);
  assert.equal((await run()).text, 'Eight.');
  assert.equal(invocations.length, 1);
  await run({ toolbox: undefined });
  assert.deepEqual(requests.map(r => r.body.stream), [false, false, true]);
  assert.equal(requests[0].body.stream_options, undefined);
  assert.deepEqual(requests[2].body.stream_options, { include_usage: true });
});

test('Nyquest assembles streaming tool arguments and keeps release of tool results scoped to one message', async t => {
  const fragment = part => ({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, ...part }] } }] });
  const { requests, invocations, deltas, run } = setup(t,
    sse({ choices: [{ delta: { content: 'Checking.' } }], model: 'first' },
      fragment({ type: 'function', id: 'call_1', function: { name: 'project_', arguments: '{"topic":' } }),
      fragment({ function: { name: 'lookup', arguments: '"board"}' } }),
      { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
      { choices: [], usage: { prompt_tokens: 17, completion_tokens: 4 } }, '[DONE]'),
    sse({ choices: [{ delta: { content: 'Eight.' } }], model: 'last' },
      { choices: [], usage: { prompt_tokens: 39, completion_tokens: 2 } }, '[DONE]'),
    final);
  const answer = await run({ model: 'openai/gpt-5.6-terra', effort: 'medium' });
  assert.deepEqual(answer, { text: 'Checking.\n\nEight.', model: 'last', usage: { input: 56, output: 6 } });
  assert.equal(answer.text, deltas.join(''));
  assert.deepEqual(invocations, [{ name: entry.name, args }]);
  for (const { body, url, headers } of requests) {
    assert.equal(url, 'https://api.nyquest.ai/v1/chat/completions');
    assert.deepEqual(body.tools, [{ type: 'function', function: definition }]);
    assert.equal(body.reasoning_effort, 'medium');
    assert.equal(headers['x-nyquest-web'], 'off');
    assert.equal(body.stream, true);
  }
  assert.deepEqual(requests[1].body.messages, [
    { role: 'user', content: fixture.prompt }, { role: 'assistant', content: 'Checking.', tool_calls: [call()] },
    { role: 'tool', tool_call_id: 'call_1', content: 'MCP result 1' }
  ]);
  await run({ toolbox: undefined });
  assert.equal(requests[2].body.tools, undefined);
  assert.deepEqual(requests[2].body.messages, [{ role: 'user', content: fixture.prompt }]);
});

test('Local handles parallel JSON calls sequentially and sends exactly one follow-up per batch', async t => {
  const { requests, invocations, run } = setup(t, chat(call('a'), call('b')), chat(call('c')), final);
  const answer = await run({ id: 'local' });
  assert.deepEqual(answer, { text: 'Eight.' });
  assert.equal(invocations.length, 3);
  assert.equal(requests.length, 3);
  assert.deepEqual(requests[2].body.messages.filter(m => m.role === 'tool'), ['a', 'b', 'c'].map((id, i) =>
    ({ role: 'tool', tool_call_id: id, content: 'MCP result ' + (i + 1) })));
});

test('OpenAI Responses replays the complete stateless turn on its original route and keeps reasoning private', async t => {
  const output = [{ type: 'reasoning', id: 'r', encrypted_content: 'opaque', summary: [] },
    { type: 'function_call', call_id: 'call_1', name: entry.name, arguments: JSON.stringify(args), status: 'completed' }];
  const { run, requests, invocations, deltas } = setup(t,
    sse({ type: 'response.function_call_arguments.delta', delta: 'incomplete' },
      { type: 'response.completed', response: { output, status: 'completed', usage: { input_tokens: 5, output_tokens: 4 } } }),
    Response.json({ status: 'completed', output_text: 'Eight.', usage: { input_tokens: 32, output_tokens: 2 } },
      { headers: { 'x-ratelimit-limit-requests': '100', 'x-ratelimit-remaining-requests': '92' } }));
  const answer = await run({ id: 'openai', effort: 'high' });
  assert.deepEqual(answer.usage, { input: 37, output: 6 });
  assert.equal(answer.quota.requests.remaining, 92);
  assert.deepEqual(deltas, ['Eight.']);
  assert.deepEqual(invocations, [{ name: entry.name, args }]);
  assert.equal(requests[1].url, 'https://api.openai.com/v1/responses');
  assert.deepEqual(requests[1].body.input, [{ role: 'user', content: fixture.prompt }, ...output,
    { type: 'function_call_output', call_id: 'call_1', output: 'MCP result 1' }]);
  assert.deepEqual(requests[1].body.tools, [{ type: 'function', ...definition, strict: false }]);
  assert.deepEqual(requests[1].body.reasoning, { effort: 'high' });
  assert.equal(requests[1].body.store, false);
});

test('Claude Messages reconstructs streaming tool inputs and returns a native tool result after the signed turn', async t => {
  const start = (index, content_block) => ({ type: 'content_block_start', index, content_block });
  const delta = (index, delta) => ({ type: 'content_block_delta', index, delta });
  const stop = index => ({ type: 'content_block_stop', index });
  const { run, requests, deltas, invocations } = setup(t, sse(
    { type: 'message_start', message: { usage: { input_tokens: 11, output_tokens: 1, cache_read_input_tokens: 5 } } },
    start(0, { type: 'thinking', thinking: '' }),
    delta(0, { type: 'thinking_delta', thinking: 'hidden' }), delta(0, { type: 'signature_delta', signature: 'signed' }), stop(0),
    start(1, { type: 'tool_use', id: 'use_1', name: entry.name, input: {} }),
    delta(1, { type: 'input_json_delta', partial_json: '{"topic":' }),
    delta(1, { type: 'input_json_delta', partial_json: '"board"}' }), stop(1),
    { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 6 } },
    { type: 'message_stop' }),
    { content: [{ type: 'text', text: 'Eight.' }], stop_reason: 'end_turn', usage: { input_tokens: 9, output_tokens: 2 } });
  assert.deepEqual(await run({ id: 'anthropic' }), { text: 'Eight.', usage: { input: 25, output: 8, cached: 5 } });
  assert.deepEqual(deltas, ['Eight.']);
  assert.deepEqual(invocations, [{ name: entry.name, args }]);
  assert.deepEqual(requests[1].body.tools, [{ name: entry.name, description: entry.description, input_schema: schema }]);
  assert.deepEqual(requests[1].body.messages.slice(1), [
    { role: 'assistant', content: [{ type: 'thinking', thinking: 'hidden', signature: 'signed' },
      { type: 'tool_use', id: 'use_1', name: entry.name, input: args }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'use_1', content: 'MCP result 1' }] }
  ]);
});

test('no tool runs until the entire response ends and every call passes scope and input validation', async t => {
  const flawed = [
    chat(call('a'), call('b', 'unknown')), chat(call(), call()), chat(call('bad id')),
    ...['[]', 'null', 'bad', '{}', '{"topic": 12}', '{"topic":"ok","__proto__":{}}',
      '{"topic":"ok","hidden":1}', '{"topic":"' + 'a'.repeat(65536) + '"}'].map(raw => chat(call('id', entry.name, raw))),
    ...['stop', 'length', 'content_filter'].map(finish_reason => ({ choices: [
      { message: { tool_calls: [call()] }, finish_reason }] })),
    sse({ choices: [{ delta: { tool_calls: [{ index: 0, ...call() }] }, finish_reason: 'tool_calls' }] }),
    sse({ choices: [{ delta: { tool_calls: [{ index: 0, ...call() }] } }] }, '[DONE]'),
    sse({ choices: [{ delta: { tool_calls: [{ index: 1, ...call() }] }, finish_reason: 'tool_calls' }] }, '[DONE]')
  ];
  const { run, invocations, requests } = setup(t, ...flawed);
  for (const _ of flawed) await assert.rejects(run(), /invalid|malformed|interrupted|stopped/i);
  assert.equal(invocations.length, 0);
  assert.equal(requests.length, flawed.length);
});

test('unknown or invalid tool selections and mixed hosted requests never send a prompt', async t => {
  const { run, toolbox, requests } = setup(t);
  for (const tools of [[], [entry, entry], [{ ...entry, name: 'a.b' }], [{ ...entry, inputSchema: null }], Array(65).fill(entry)])
    await assert.rejects(run({ toolbox: { ...toolbox, tools } }), /MCP/);
  await assert.rejects(run({ toolbox: { tools: [entry] } }), /MCP/);
  await assert.rejects(run({ tool: 'webSearch', question: fixture.prompt }), /MCP/);
  assert.equal(requests.length, 0);
});

test('cancellation during approval prevents both later tools and provider follow-up', async t => {
  const { run, requests, toolbox } = setup(t, chat(call('one'), call('two')));
  const controller = new AbortController();
  let count = 0;
  toolbox.call = async () => { count++; controller.abort(); return 'private'; };
  await assert.rejects(run({ signal: controller.signal }), { name: 'AbortError' });
  assert.equal(count, 1);
  assert.equal(requests.length, 1);
});

test('declined and oversized results stop without leaking errors or losing known usage', async t => {
  const failed = { ...chat(call()), usage: { prompt_tokens: 25, completion_tokens: 10 } };
  const { run, requests, toolbox } = setup(t, failed, failed, failed);
  for (const result of [null, 'x'.repeat(128 * 1024 + 1), { not: 'text' }]) {
    toolbox.call = async () => {
      if (!result) throw Error('private-error');
      return result;
    };
    await assert.rejects(run(), error => {
      assert.deepEqual(error.usage, { input: 25, output: 10 });
      assert.doesNotMatch(error.message, /private-error/);
      return true;
    });
  }
  assert.equal(requests.length, 3);
});

test('call IDs may not replay across rounds and no-tool messages never grant execution', async t => {
  const { run, invocations, requests } = setup(t, chat(call()), chat(call()), chat(call()));
  await assert.rejects(run(), /invalid/);
  await assert.rejects(run({ toolbox: undefined }), /stopped/);
  assert.equal(invocations.length, 1);
  assert.equal(requests.length, 3);
});

test('a looping provider is stopped after four rounds and eight tool calls', async t => {
  const { run, invocations, requests } = setup(t, ...Array.from({ length: 5 }, (_, i) =>
    chat(call('a' + i), call('b' + i))));
  await assert.rejects(run(), /limit/);
  assert.equal(invocations.length, 8);
  assert.equal(requests.length, 5);
});
