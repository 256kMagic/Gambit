'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { defaults, runApi, checkApi, apiModels, apiEfforts, validateTool } = require('../src/api.cjs');

const fixture = { id: 'nyquest', apiKey: 'fixture-key', prompt: 'A turn from Relay' };
const chunk = content => ({ choices: [{ delta: { content } }] });
const done = 'data: [DONE]\r\n\r\n';
const frame = data => 'data:' + JSON.stringify(data) + '\r\n\r\n';

function stream(data, headers = {}) {
  // Split every byte, including multi-byte text, CRLF delimiters and JSON.
  return new Response(new ReadableStream({
    start(controller) {
      for (const byte of Buffer.from(data)) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    }
  }), { headers: { 'Content-Type': 'text/event-stream', ...headers } });
}

function intercept(t, respond) {
  const requests = [];
  t.mock.method(global, 'fetch', async (url, opts) => {
    requests.push({ url, ...opts });
    return respond();
  });
  return requests;
}

test('model selector uses suggestions until an account supplies its own list', () => {
  for (const [id, d] of Object.entries(defaults)) {
    const choices = apiModels(id);
    assert.deepEqual(choices.filter(m => m.isDefault).map(m => m.id), [d.model]);
    assert.deepEqual(choices.find(m => m.isDefault).efforts, apiEfforts(id, ''));
    assert.ok(choices.every(m => m.label && (!m.defaultEffort || m.efforts.includes(m.defaultEffort))));
    const custom = apiModels(id, ['private-model', 'private-model', null, '<invalid>']);
    assert.deepEqual(custom.map(m => m.id), ['private-model']);
    assert.deepEqual(custom[0].efforts, []);
  }
  const choices = apiModels('anthropic', ['claude-sonnet-5-5', 'claude-haiku-5-5']);
  assert.equal(choices[0].label, 'Claude Sonnet 5.5');
  assert.equal(choices[0].defaultEffort, 'high');
  assert.equal(choices[1].defaultEffort, 'medium');
  choices[0].efforts.push('forged');
  assert.ok(!apiEfforts('anthropic').includes('forged'));
  assert.deepEqual(apiModels('__proto__'), []);
});

test('effort choices distinguish model generations, API routes and provider defaults', () => {
  const basic = ['low', 'medium', 'high'];
  assert.deepEqual(apiEfforts('openai'), [...basic, 'xhigh', 'max']);
  assert.deepEqual(apiEfforts('openai', 'gpt-6.1-terra'), ['none', ...basic, 'xhigh', 'max']);
  assert.deepEqual(apiEfforts('openai', 'gpt-5.3-codex'), [...basic, 'xhigh']);
  assert.deepEqual(apiEfforts('openai', 'gpt-5.4-2026-03-05'), ['none', ...basic, 'xhigh']);
  assert.deepEqual(apiEfforts('anthropic', 'claude-opus-4-6'), [...basic, 'max']);
  assert.deepEqual(apiEfforts('anthropic', 'claude-opus-4-5-20251101'), basic);
  assert.deepEqual(apiEfforts('nyquest', 'openai/gpt-5.6-terra'), ['none', ...basic, 'xhigh', 'max']);
  assert.deepEqual(apiEfforts('local', 'gpt-oss:20b'), basic);
  for (const [id, model] of [
    ['local', 'llama3.2'], ['local', 'gpt-oss:20b-cloud'], ['nyquest', 'nyquest/auto'],
    ['nyquest', 'anthropic/claude-sonnet-5'], ['nyquest', 'openai/gpt-5.3-codex'],
    ['anthropic', 'claude-haiku-4-5'], ['openai', 'gpt-4o'], ['openai', 'gpt-6.3-astra-private']
  ]) assert.deepEqual(apiEfforts(id, model), []);
});

test('effort is encoded only in the field supported by each API protocol', async t => {
  const responses = [
    { output_text: 'ok' },
    { content: [{ type: 'text', text: 'ok' }] },
    { choices: [{ message: { content: 'ok' } }] },
    { choices: [{ message: { content: 'ok' } }] }
  ];
  const calls = intercept(t, () => Response.json(responses.shift()));
  const cases = [
    ['openai', '', 'xhigh', { reasoning: { effort: 'xhigh' } }],
    ['anthropic', 'claude-sonnet-5-5', 'max', { output_config: { effort: 'max' } }],
    ['nyquest', 'openai/gpt-5.6-terra', 'none', { reasoning_effort: 'none' }],
    ['local', 'gpt-oss:120b', 'high', { reasoning_effort: 'high' }]
  ];
  for (const [id, model, effort, fields] of cases) {
    await runApi({ ...fixture, id, model, effort });
    const body = JSON.parse(calls.at(-1).body);
    assert.equal(body.model, model || defaults[id].model);
    assert.deepEqual(Object.fromEntries(Object.entries(body).filter(([k]) =>
      ['reasoning', 'reasoning_effort', 'output_config', 'effort', 'thinking', 'think'].includes(k))), fields);
  }
});

test('empty effort leaves API defaults in control and unsupported choices fail before any network call', async t => {
  const calls = intercept(t, () => Response.json({ output_text: 'ok' }));
  for (const [id, model, effort] of [
    ['openai', '', 'none'], ['openai', 'gpt-5.4', 'max'], ['openai', 'custom', 'high'],
    ['anthropic', 'claude-opus-4-6', 'xhigh'], ['anthropic', '', 'unlimited'],
    ['nyquest', '', 'low'], ['local', 'gpt-oss:20b', 'xhigh'], ['local', 'llama3.2', 'medium']
  ]) await assert.rejects(runApi({ ...fixture, id, model, effort }), /unsupported effort/i);
  assert.equal(calls.length, 0);
  await runApi({ ...fixture, id: 'openai', model: 'custom', effort: '' });
  assert.deepEqual(JSON.parse(calls[0].body), { model: 'custom', stream: true, input: fixture.prompt, store: false });
});

test('Nyquest uses a PAT, sends full context and handles split Unicode and completion metadata', async t => {
  const calls = intercept(t, () => stream(':ping\r\n\r\n' +
    frame({ ...chunk('hé'), model: 'example/model' }) + frame(chunk('llo 🚀')) +
    frame({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 5 } }) +
    'event: nyquest.completion\r\n' + frame({ status: 'complete' }) + done));
  const deltas = [];
  const answer = await runApi({ ...fixture, onDelta: delta => deltas.push(delta) });
  assert.deepEqual(answer, { text: 'héllo 🚀', usage: { input: 10, output: 5 }, model: 'example/model' });
  assert.deepEqual(deltas, ['hé', 'llo 🚀']);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.nyquest.ai/v1/chat/completions');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].headers.Authorization, 'Bearer fixture-key');
  assert.equal(calls[0].redirect, 'error');
  assert.equal(calls[0].credentials, 'omit');
  assert.deepEqual(JSON.parse(calls[0].body), {
    model: 'nyquest/auto', stream: true, stream_options: { include_usage: true },
    messages: [{ role: 'user', content: fixture.prompt }]
  });
});

test('OpenAI Responses reads final usage and rate headers without duplicating visible text', async t => {
  const before = Date.now();
  const calls = intercept(t, () => stream(
    frame({ type: 'response.output_text.delta', delta: 'reply' }) +
    frame({ type: 'response.completed', response: { output_text: 'reply', usage: { input_tokens: 4, output_tokens: 2 } } }),
    { 'x-ratelimit-limit-requests': '20', 'x-ratelimit-remaining-requests': '0', 'x-ratelimit-reset-requests': '1m2s5ms' }
  ));
  const answer = await runApi({ ...fixture, id: 'openai', model: 'model-x' });
  assert.equal(calls[0].url, 'https://api.openai.com/v1/responses');
  assert.deepEqual(JSON.parse(calls[0].body), { input: fixture.prompt, model: 'model-x', stream: true, store: false });
  assert.equal(answer.text, 'reply');
  assert.deepEqual(answer.usage, { input: 4, output: 2 });
  assert.equal(answer.quota.requests.remaining, 0);
  assert.equal(answer.quota.requests.limit, 20);
  assert.ok(answer.quota.requests.resetAt >= before + 62005 && answer.quota.requests.resetAt <= Date.now() + 62005);
});

test('Claude reads only text blocks, cumulative usage and ISO reset times', async t => {
  const time = '2030-01-01T00:00:00Z';
  const calls = intercept(t, () => stream(
    frame({ type: 'message_start', message: { usage: { input_tokens: 10, cache_read_input_tokens: 3, output_tokens: 1 } } }) +
    frame({ type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'internal' } }) +
    frame({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'reply' } }) +
    frame({ type: 'message_delta', usage: { output_tokens: 17 }, delta: { stop_reason: 'end_turn' } }) +
    frame({ type: 'message_stop' }),
    { 'anthropic-ratelimit-tokens-limit': '500', 'anthropic-ratelimit-tokens-remaining': '50', 'anthropic-ratelimit-tokens-reset': time }
  ));
  const answer = await runApi({ ...fixture, id: 'anthropic' });
  assert.equal(calls[0].url, 'https://api.anthropic.com/v1/messages');
  assert.equal(calls[0].headers['x-api-key'], fixture.apiKey);
  assert.equal(calls[0].headers['anthropic-version'], '2023-06-01');
  assert.equal(calls[0].headers.Authorization, undefined);
  assert.ok(JSON.parse(calls[0].body).max_tokens > 0);
  assert.deepEqual(answer, { text: 'reply', usage: { input: 13, output: 17, cached: 3 },
    quota: { tokens: { limit: 500, remaining: 50, resetAt: Date.parse(time) } } });
});

test('Local API accepts loopback and non-streaming JSON without inventing missing usage', async t => {
  const calls = intercept(t, () => Response.json({ choices: [{ message: { content: 'local' } }] }));
  const answer = await runApi({ id: 'local', prompt: fixture.prompt, baseUrl: 'http://localhost:1234/v1/' });
  assert.equal(calls[0].url, 'http://127.0.0.1:1234/v1/chat/completions');
  assert.deepEqual(answer, { text: 'local' });
});

test('Model checks make a single GET per provider and never send conversation data', async t => {
  const calls = intercept(t, () => Response.json({ data: [{ id: 'tiny:1' }, { id: null }, { id: '<invalid>' }] }));
  for (const id of Object.keys(defaults)) {
    const answer = await checkApi({ ...fixture, id });
    const last = calls.at(-1);
    assert.equal(last.url, defaults[id].baseUrl + '/models');
    assert.equal(last.method, 'GET');
    assert.equal(last.body, undefined);
    // The Gemini API keeps only Gemini and Gemma chat models (gemini-api.test.cjs).
    assert.deepEqual(answer, { models: id === 'googleai' ? [] : ['tiny:1'] });
  }
  assert.equal(calls.length, Object.keys(defaults).length);
});

test('Blocked destinations and malformed credentials never receive a request', async t => {
  const calls = intercept(t, () => Response.json({}));
  for (const id of ['nyquest', 'openai', 'anthropic']) {
    await assert.rejects(runApi({ ...fixture, id, baseUrl: 'https://wrong.example/v1' }), /official/);
  }
  for (const baseUrl of ['file:///v1', 'https://elsewhere.test/v1', 'http://localhost.example/v1',
    'http://127.0.0.1@outside.test', 'http://key@127.0.0.1/v1', 'http://localhost?private']) {
    await assert.rejects(runApi({ ...fixture, id: 'local', baseUrl }), /loopback/);
  }
  await assert.rejects(runApi({ ...fixture, apiKey: 'key\nbad' }), /invalid/);
  await assert.rejects(runApi({ ...fixture, id: '__proto__' }), /provider/);
  assert.equal(calls.length, 0);
});

test('429 shows retry guidance and hides the untrusted body without retrying', async t => {
  const calls = intercept(t, () => new Response(fixture.apiKey, { status: 429, headers: { 'retry-after': '35' } }));
  await assert.rejects(runApi(fixture), err => {
    assert.equal(err.status, 429);
    assert.equal(err.retryAfter, 35);
    assert.match(err.message, /35 seconds/);
    assert.doesNotMatch(err.message, /fixture-key/);
    return true;
  });
  assert.equal(calls.length, 1);
});

test('Partial, truncated, failed and malformed streams are never marked complete', async t => {
  const examples = [
    ['nyquest', frame(chunk('partial'))],
    ['nyquest', frame(chunk('partial')) + frame({ error: { message: fixture.apiKey } }) + done],
    ['nyquest', frame(chunk('partial')) + 'data: fixture-key\n\n' + done],
    ['local', frame(chunk('partial')) + frame({ choices: [{ finish_reason: 'length' }] }) + done],
    ['openai', frame({ type: 'response.incomplete' })],
    ['openai', frame({ type: 'response.output_text.delta', delta: 'answer' }) + done],
    ['anthropic', frame({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'answer' } })],
    ['anthropic', frame({ type: 'error', error: { message: fixture.apiKey } })],
    ['nyquest', done]
  ];
  let data;
  const calls = intercept(t, () => stream(data));
  for (const [id, example] of examples) {
    data = example;
    await assert.rejects(runApi({ ...fixture, id }), err => !err.message.includes(fixture.apiKey));
  }
  assert.equal(calls.length, examples.length);
});

test('Cancellation works before dispatch and between events, including multiple events in one chunk', async t => {
  const calls = intercept(t, () => new Response(frame(chunk('A')) + frame(chunk('B')) + done));
  const controller = new AbortController();
  const deltas = [];
  const options = { ...fixture, signal: controller.signal, onDelta: text => {
    deltas.push(text);
    controller.abort();
  } };
  await assert.rejects(runApi(options), { name: 'AbortError' });
  assert.deepEqual(deltas, ['A']);
  assert.ok(calls[0].signal.aborted);
  await assert.rejects(runApi(options), { name: 'AbortError' });
  assert.equal(calls.length, 1);
});

test('the renderer only advertises tools supported by the default API models', () => {
  const source = require('node:fs').readFileSync(require.resolve('../src/api-tools.js'), 'utf8');
  const rows = require('node:vm').runInNewContext(source + '\napiTools');
  // 0.55 adds OpenAI image generation, Grok web search and Grok Imagine; 0.58 Gemini Google Search and code execution;
  // 0.59 Claude web fetch, Gemini URL context, Grok X Search and Grok code execution.
  assert.equal(rows.length, 14);
  for (const row of rows) {
    assert(row.title && row.detail && row.hint && row.group);
    assert.equal(new URL(row.source).protocol, 'https:');
    assert.doesNotThrow(() => validateTool(row.id, row.key, ''));
  }
  for (const id of Object.keys(defaults)) assert.doesNotThrow(() => validateTool(id, '', 'custom'));
  validateTool('openai', 'webSearch', 'gpt-5.4-2026-03-05');
  validateTool('anthropic', 'codeInterpreter', 'claude-opus-4-5-20251101');
});

test('invalid tool, model or missing Nyquest question is rejected before any request', async t => {
  const calls = intercept(t, () => Response.json({}));
  for (const [id, tool, model] of [
    ['local', 'webSearch', 'gpt-oss:20b'], ['nyquest', 'codeInterpreter', 'nyquest/auto'],
    ['openai', 'webSearch', 'gpt-5.3-codex'], ['anthropic', 'webSearch', 'other'],
    ['openai', 'codeInterpreter', 'gpt-6.3-astra-pretend'], ['openai', '__proto__', ''],
    ['anthropic', null, ''], ['openai', { type: 'web_search' }, ''],
  ]) {
    assert.throws(() => validateTool(id, tool, model), /tool|model/i);
    await assert.rejects(runApi({ ...fixture, id, tool, model }), /tool|model/i);
  }
  for (const question of [undefined, '', 'Mismatch']) {
    await assert.rejects(runApi({ ...fixture, tool: 'webSearch', question }), /current question/);
  }
  assert.equal(calls.length, 0);
});

test('OpenAI search streams only answer text and places unique, safe inline links on completion', async t => {
  const cite = { type: 'url_citation', start_index: 0, end_index: 4,
    title: 'Untrusted ](file:///etc)', url: 'https://news.example/report(1)' };
  const annotations = [cite, ...['javascript:alert(1)', 'http://news.example', 'https://user@news.example',
    'https://news.example:4040', 'https://source.example/\nmalicious'].map(url => ({ ...cite, url }))];
  const calls = intercept(t, () => stream(
    frame({ type: 'response.web_search_call.searching' }) +
    frame({ type: 'response.output_text.delta', output_index: 1, content_index: 0, delta: 'Fact' }) +
    frame({ type: 'response.output_text.annotation.added', output_index: 1, content_index: 0, annotation: cite }) +
    frame({ type: 'response.output_text.delta', output_index: 1, content_index: 0, delta: '. More.' }) +
    frame({ type: 'response.completed', response: {
      output: [
        { type: 'web_search_call', status: 'completed', action: { query: 'private metadata' } },
        { type: 'message', content: [{ type: 'output_text', text: 'Fact. More.', annotations }] },
      ],
      usage: { input_tokens: 12, output_tokens: 3 },
    } })
  ));
  const deltas = [], status = [];
  const result = await runApi({ ...fixture, id: 'openai', effort: 'high', tool: 'webSearch',
    onStatus: value => status.push(value), onDelta: value => deltas.push(value) });
  assert.equal(result.text, 'Fact [news.example](https://news.example/report%281%29). More.');
  assert.deepEqual(deltas, ['Fact', '. More.']);
  assert(status.some(value => /search/i.test(value)));
  assert.deepEqual(result.usage, { input: 12, output: 3 });
  const body = JSON.parse(calls[0].body);
  assert.deepEqual(body.tools, [{ type: 'web_search' }]);
  assert.deepEqual(body.reasoning, { effort: 'high' });
  assert.equal(body.max_tool_calls, 3);
  assert.equal(body.tool_choice, 'required');
  assert.equal(body.store, false);
  assert.equal(calls.length, 1);
});

test('Claude basic search handles citations arriving before the text and filters raw tool events', async t => {
  const citation = { type: 'web_search_result_location', url: 'https://weather.example/forecast',
    encrypted_index: 'private index', cited_text: 'private extract' };
  const calls = intercept(t, () => stream(
    frame({ type: 'content_block_start', content_block: { type: 'server_tool_use', name: 'web_search' } }) +
    frame({ type: 'content_block_delta', delta: { type: 'input_json_delta', partial_json: 'query' } }) +
    frame({ type: 'content_block_start', content_block: { type: 'web_search_tool_result', content: [{ text: 'raw result' }] } }) +
    frame({ type: 'content_block_start', content_block: { type: 'text', text: '' } }) +
    frame({ type: 'content_block_delta', delta: { type: 'citations_delta', citation } }) +
    frame({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'Sunny.' } }) +
    frame({ type: 'content_block_stop' }) +
    frame({ type: 'content_block_start', content_block: { type: 'text', text: ' Tomorrow too.' } }) +
    frame({ type: 'message_stop' })
  ));
  const deltas = [];
  const result = await runApi({ ...fixture, id: 'anthropic', tool: 'webSearch', onDelta: value => deltas.push(value) });
  assert.equal(result.text, 'Sunny. [weather.example](https://weather.example/forecast) Tomorrow too.');
  assert.deepEqual(deltas, ['Sunny.', ' Tomorrow too.']);
  assert.deepEqual(JSON.parse(calls[0].body).tools, [{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 }]);
});

test('non-streaming search handles each provider’s citation format across multiple blocks', async t => {
  const url = 'https://info.example/';
  const replies = [
    { output: [{ type: 'message', content: [
      { type: 'output_text', text: 'First. ' },
      { type: 'output_text', text: 'Second.', annotations: [{ type: 'url_citation', end_index: 7, url }] },
    ] }] },
    { content: [
      { type: 'text', text: 'First. ' },
      { type: 'text', text: 'Second.', citations: [{ type: 'web_search_result_location', url }] },
    ] },
  ];
  intercept(t, () => Response.json(replies.shift()));
  for (const id of ['openai', 'anthropic']) {
    const result = await runApi({ ...fixture, id, tool: 'webSearch' });
    assert.equal(result.text, 'First. Second. [info.example](https://info.example/)');
  }
});

test('an existing inline source link does not get repeated when annotated', async t => {
  const url = 'https://info.example/';
  const text = 'Read [the report](' + url + ').';
  intercept(t, () => Response.json({ output: [{ type: 'message', content: [
    { type: 'output_text', text, annotations: [{ type: 'url_citation', end_index: text.length, url }] },
  ] }] }));
  assert.equal((await runApi({ ...fixture, id: 'openai', tool: 'webSearch' })).text, text);
});

test('Nyquest search keeps pinned material separate from search text and resets to off on the next turn', async t => {
  const question = 'Current public forecast?';
  const context = 'Pinned material with private notes.\n\nCurrent request from the user\n';
  const calls = intercept(t, () => stream(frame(chunk('Dry.')) + done, {
    'x-nyquest-web-grounded': 'true',
    'x-nyquest-web-urls': JSON.stringify([{ url: 'https://weather.example/', title: 'ignored' },
      { url: 'file:///secret' }, { url: 'https://weather.example/' }]),
  }));
  const result = await runApi({ ...fixture, prompt: context + question, question, tool: 'webSearch' });
  assert.equal(result.text, 'Dry.\n\nNyquest retrieved [weather.example](https://weather.example/)');
  assert.equal(calls[0].headers['x-nyquest-web'], 'on');
  assert.deepEqual(JSON.parse(calls[0].body).messages, [
    { role: 'user', content: context }, { role: 'user', content: question },
  ]);
  assert.equal((await runApi(fixture)).text, 'Dry.');
  assert.equal(calls[1].headers['x-nyquest-web'], 'off');
  assert.equal(calls.length, 2);
});

test('hosted code tools expose text only without client-side execution or automatic file downloads', async t => {
  const answers = [
    { output: [
      { type: 'code_interpreter_call', status: 'completed', code: 'untrusted', outputs: [{ type: 'logs', logs: 'internal' }] },
      { type: 'message', content: [{ type: 'output_text', text: '42' }] },
    ] },
    { content: [
      { type: 'server_tool_use', name: 'bash_code_execution', input: { command: 'untrusted' } },
      { type: 'bash_code_execution_tool_result', content: { type: 'bash_code_execution_result', stdout: 'internal' } },
      { type: 'text', text: '42' },
    ] },
  ];
  const calls = intercept(t, () => Response.json(answers.shift()));
  for (const id of ['openai', 'anthropic']) {
    const result = await runApi({ ...fixture, id, tool: 'codeInterpreter' });
    assert.equal(result.text, '42');
  }
  assert.deepEqual(JSON.parse(calls[0].body).tools, [
    { type: 'code_interpreter', container: { type: 'auto', memory_limit: '1g' } },
  ]);
  assert.deepEqual(JSON.parse(calls[1].body).tools, [{ type: 'code_execution_20250825', name: 'code_execution' }]);
  assert.equal(calls.length, 2);
});

test('paused, failed or unused server tools never trigger hidden follow-up calls', async t => {
  const replies = [
    { stop_reason: 'pause_turn', content: [{ type: 'text', text: 'unfinished' }] },
    { content: [{ type: 'web_search_tool_result', content: { type: 'web_search_tool_result_error', error_code: 'private' } },
      { type: 'text', text: 'No results.' }] },
    { content: [{ type: 'text', text: 'No results.' }] },
    { content: [{ type: 'text', text: 'No output.' }] },
  ];
  const calls = intercept(t, () => Response.json(replies.shift()));
  const args = { ...fixture, id: 'anthropic', tool: 'webSearch' };
  await assert.rejects(runApi(args), /paused/);
  const failed = await runApi(args);
  assert.match(failed.text, /tool error/);
  assert.doesNotMatch(failed.text, /private/);
  assert.match((await runApi(args)).text, /No web search was confirmed/);
  assert.match((await runApi({ ...args, tool: 'codeInterpreter' })).text, /No code execution was confirmed/);
  assert.equal(calls.length, 4);
});

test('Grok API uses the official xAI endpoint with a bearer key, streams Chat Completions and sends no effort', async t => {
  assert.deepEqual(defaults.xai, { model: 'grok-4', baseUrl: 'https://api.x.ai/v1', keyEnv: 'XAI_API_KEY' });
  const requests = intercept(t, () => stream(frame({ model: 'grok-4', ...chunk('Hel') }) + frame(chunk('lo')) +
    frame({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 12, completion_tokens: 3 } }) + done));
  const deltas = [];
  await assert.rejects(runApi({ id: 'xai', apiKey: 'xai-fixture', prompt: 'Say hello', effort: 'high' }), /Unsupported effort/);
  const answer = await runApi({ id: 'xai', apiKey: 'xai-fixture', prompt: 'Say hello', onDelta: d => deltas.push(d) });
  assert.equal(answer.text, 'Hello');
  assert.equal(deltas.join(''), 'Hello');
  assert.deepEqual(answer.usage, { input: 12, output: 3 });
  const [request] = requests;
  assert.equal(request.url, 'https://api.x.ai/v1/chat/completions');
  assert.equal(request.headers.Authorization, 'Bearer xai-fixture');
  const body = JSON.parse(request.body);
  assert.equal(body.model, 'grok-4');
  assert.equal(body.stream, true);
  assert.deepEqual(body.messages, [{ role: 'user', content: 'Say hello' }]);
  assert.equal(body.reasoning_effort, undefined, 'no effort Nyquest Maxwell is unsure of');
  assert.deepEqual(apiEfforts('xai', 'grok-4'), []);
  // 0.55: Grok web search (Grok 4 models) and Grok Imagine; 0.59: X Search and code execution (hosted-tools.test.cjs).
  validateTool('xai', 'webSearch', 'grok-4');
  validateTool('xai', 'codeInterpreter', 'grok-4');
  assert.throws(() => validateTool('xai', 'webFetch', 'grok-4'), /does not support/);
  await assert.rejects(runApi({ id: 'xai', apiKey: 'xai-fixture', prompt: 'x', baseUrl: 'https://api.x.ai.evil.test/v1' }), /official endpoint/);
  assert.equal(requests.length, 1);
});
