'use strict';
const { validRequestImages } = require('./images.cjs');

// All transport stays in the main process. Conversations belong to Nyquest Maxwell.
const defaults = {
  nyquest: { model: 'nyquest/auto', baseUrl: 'https://api.nyquest.ai/v1', keyEnv: 'NYQUEST_PAT' },
  openai: { model: 'gpt-6.3-astra', baseUrl: 'https://api.openai.com/v1', keyEnv: 'OPENAI_API_KEY' },
  anthropic: { model: 'claude-sonnet-5-5', baseUrl: 'https://api.anthropic.com/v1', keyEnv: 'ANTHROPIC_API_KEY' },
  // xAI's OpenAI-compatible Chat Completions API. https://docs.x.ai/developers/api-reference
  xai: { model: 'grok-4', baseUrl: 'https://api.x.ai/v1', keyEnv: 'XAI_API_KEY' },
  // Gemini's OpenAI-compatible endpoint (0.57). https://aistudio.google.com/docs/openai
  googleai: { model: 'gemini-helium', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', keyEnv: 'GEMINI_API_KEY' },
  local: { model: 'llama3.2', baseUrl: 'http://127.0.0.1:11434/v1', keyEnv: 'LOCAL_API_KEY' }
};
Object.values(defaults).forEach(Object.freeze);
Object.freeze(defaults);

class ApiError extends Error {}

// Keep the hosted-tool allowlist independent of the model picker. Unknown
// custom models may still use normal text chat. See API-TOOLS.md.
// 0.55: Grok web search and image generation, and OpenAI image generation.
const PROVIDER_TOOLS = {
  openai: ['webSearch', 'codeInterpreter', 'imageGeneration'],
  // 0.59: Claude web fetch, Grok X Search and Grok code execution.
  anthropic: ['webSearch', 'codeInterpreter', 'webFetch'],
  nyquest: ['webSearch'],
  xai: ['webSearch', 'imageGeneration', 'xSearch', 'codeInterpreter'],
  // 0.58: Google Search and code execution through Gemini's Interactions API.
  // 0.59: URL context, Gemini's reader for links in the message.
  googleai: ['webSearch', 'codeInterpreter', 'webFetch']
};
function validateTool(id, key, model) {
  if (key === '') return;
  if (typeof id !== 'string' || !Object.hasOwn(defaults, id) || !Object.hasOwn(PROVIDER_TOOLS, id) || !PROVIDER_TOOLS[id].includes(key)) {
    throw new ApiError('This provider does not support the selected tool.');
  }
  const name = model == null || model === '' ? defaults[id].model : model;
  if (typeof name !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.:@/+\-]{0,199}$/.test(name)) {
    throw new ApiError('Check the model name before selecting a tool.');
  }
  // Nyquest grounds the prompt in its own router before model dispatch.
  if (id === 'nyquest') return;
  // Gemini's built-in tools need Gemini 3 or newer (https://aistudio.google.com/docs/google-search).
  if (id === 'googleai') {
    if (!/^(?:models\/)?gemini-(?:[3-9](?:\.\d+)?-[a-z][a-z0-9-]*|helium)$/.test(name) || /image|tts|live|embedding|audio/.test(name)) {
      throw new ApiError('This tool is unavailable for the selected model. Choose the provider default or turn off the tool.');
    }
    return;
  }
  // Grok images come from Grok Imagine whatever the chat model; search, X Search and code need a Grok 4 model.
  if (id === 'xai') {
    if (key === 'imageGeneration') return;
    if (!/^grok-4(?:[.-][a-z0-9.-]*)?$/i.test(name)) throw new ApiError('This tool is unavailable for the selected model. Choose the provider default or turn off the tool.');
    return;
  }
  const supported = id === 'openai'
    ? /^gpt-(?:(?:[6-9]|\d{2,})(?:\.\d+)?-(?:astra|sol|terra|luna)|5\.6(?:-sol|-terra|-luna)?|5\.5|5\.4(?:-mini|-nano)?)(?:-\d{4}-\d{2}-\d{2})?$/
    : /^claude-(?:(?:sonnet|opus|haiku)-(?:5-[5-9]|5-\d{2,}|[6-9](?:-\d+)?)|(?:fable|mythos)-[5-9](?:-\d+)?|(?:sonnet|opus)-5|opus-4-[5-8]|sonnet-4-[56]|haiku-4-5)(?:-\d{8})?$/;
  if (!supported.test(name)) {
    throw new ApiError('This tool is unavailable for the selected model. Choose the provider default or turn off the tool.');
  }
}

// These are suggestions before /models is queried. The server's catalog takes
// precedence, including unknown IDs which may be used at their own defaults.
const suggested = {
  openai: ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna', 'gpt-5.3-codex', 'gpt-5.4-mini'],
  anthropic: require('./claude-models.cjs').map(([id])=>id),
  nyquest: ['nyquest/auto', 'openai/gpt-5.6-terra', 'anthropic/claude-sonnet-5', 'google/gemini-2.5-pro'],
  local: ['llama3.2', 'gpt-oss:20b', 'gpt-oss:120b'],
  // Save & check replaces this with the models the key can use.
  xai: ['grok-4', 'grok-4.6', 'grok-4.5'],
  // https://aistudio.google.com/docs/models (2026-12-20). Save & check lists the key's own models.
  googleai: ['gemini-helium', 'gemini-4-neon', 'gemini-4-carbon', 'gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.5-flash-lite']
};

// https://developers.openai.com/api/docs/guides/reasoning
// https://platform.claude.com/docs/en/build-with-claude/effort
// https://ollama.com/library/gpt-oss
// Match specific model generations. Never infer future levels from a brand.
const basic = ['low', 'medium', 'high'];
const extended = [...basic, 'xhigh'];
const full = [...extended, 'max'];
const rules = {
  openai: [
    [/^gpt-6\.1-sol$/, full, 'medium'],
    [/^gpt-(?:6-sol|6\.1-terra|6-luna|5\.6(?:-sol|-terra|-luna)?)$/, ['none', ...full], 'medium'],
    [/^gpt-(?:(?:6(?:\.[2-9]|\.\d{2,})?|[7-9](?:\.\d+)?)-(?:astra|sol)|(?:6(?:\.[2-9]|\.\d{2,})|[7-9](?:\.\d+)?)-(?:terra|luna))$/, full],
    [/^gpt-5\.5$/, ['none', ...extended], 'medium'],
    [/^gpt-5\.(?:4(?:-mini|-nano)?|2)$/, ['none', ...extended], 'none'],
    [/^gpt-5\.1$/, ['none', ...basic], 'none'],
    [/^gpt-5(?:-mini|-nano)?$/, ['minimal', ...basic], 'medium'],
    [/^gpt-5\.[23]-codex$/, extended],
    [/^(?:o1|o3|o3-mini|o4-mini)$/, basic, 'medium']
  ],
  anthropic: [
    [/^claude-(?:opus|haiku)-5-5$/, full, 'medium'],
    [/^claude-(?:sonnet-5(?:-5)?|opus-5|opus-4-[78]|(?:fable|mythos)-[5-9](?:-\d+)?|(?:sonnet|opus|haiku)-(?:5-[6-9]|5-\d{2,}|[6-9](?:-\d+)?))$/, full, 'high'],
    [/^claude-(?:opus|sonnet)-4-6$/, [...basic, 'max'], 'high'],
    [/^claude-opus-4-5$/, basic, 'high']
  ],
  local: [[/^gpt-oss(?::20b|:120b|:latest)?$/, basic]],
  // Grok reasons on its own; Nyquest Maxwell sends no effort setting it isn't sure of.
  xai: [],
  // https://aistudio.google.com/docs/openai: reasoning_effort minimal to xhigh; xhigh only on
  // Neon, Helium and Hydrogen, minimal only on Helium. Other Gemini models get their default.
  // https://aistudio.google.com/docs/thinking: each model's levels and default (0.58).
  googleai: [
    [/^gemini-helium$/, ['minimal', ...extended], 'high'],
    [/^gemini-4-(?:neon|hydrogen)$/, extended, 'high'],
    [/^gemini-4-carbon$/, basic, 'medium'],
    [/^gemini-3\.8-flash$/, basic, 'medium'],
    [/^gemini-3\.6-flash$/, ['minimal', ...basic], 'medium'],
    [/^gemini-3\.(?:5|1)-flash-lite$/, ['minimal', ...basic], 'minimal'],
    [/^gemini-3\.1-pro-preview$/, basic, 'high'],
    [/^gemini-3-flash-preview$/, ['minimal', ...basic], 'high']
  ]
};

function capabilities(id, model) {
  if (!Object.hasOwn(defaults, id)) return [];
  let name = model?.trim() || defaults[id].model;
  if (id === 'nyquest') {
    // https://docs.nyquest.ai/developer-api/openai-compatibility
    // Only an explicit OpenAI route has a known Chat Completions effort field.
    // Auto may switch vendors, and Claude's native output_config isn't portable.
    if (!name.startsWith('openai/') || name.includes('codex')) return [];
    id = 'openai';
    name = name.slice('openai/'.length);
  }
  if (id === 'openai') name = name.replace(/-\d{4}-\d{2}-\d{2}$/, '');
  if (id === 'anthropic') name = name.replace(/-\d{8}$/, '');
  if (id === 'googleai') name = name.replace(/^models\//, '');
  return rules[id].find(([pattern]) => pattern.test(name)) ?? [];
}

// Reasoning summaries (0.55), shown collapsed under the reply when Settings allows.
// Claude models that accept thinking {type: 'adaptive', display: 'summarized'}.
const ADAPTIVE = /^claude-(?:(?:sonnet|opus|haiku)-(?:5|[6-9])(?:-\d+)?|(?:fable|mythos)-[5-9](?:-\d+)?|mythos-preview|opus-4-[678]|sonnet-4-6)(?:-\d{8})?$/;
function showsReasoning(id, model) {
  if (id === 'openai') return apiEfforts('openai', model).length > 0;
  if (id === 'anthropic') return ADAPTIVE.test(String(model).replace(/-\d{8}$/, ''));
  // Gemini thought summaries (0.58) for the models with documented thinking levels.
  if (id === 'googleai') return apiEfforts('googleai', model).length > 0;
  return id === 'xai';
}
const SETTLEMENT_NOTE = '*Nyquest is still settling the charge for this reply. Check Usage before sending it again.*';
function settled(result) {
  if (result.settlement) result.text += '\n\n' + SETTLEMENT_NOTE;
  delete result.settlement;
  return result;
}

function apiEfforts(id, model) {
  const [, efforts = []] = capabilities(id, model);
  return [...efforts];
}

function apiModels(id, ids = []) {
  if (!Object.hasOwn(defaults, id)) return [];
  const choices = ids.length ? ids : suggested[id];
  const list = [];
  for (const model of new Set(choices)) {
    if (!validModel(model) || !/^[a-zA-Z0-9][a-zA-Z0-9_.:@/+\-]{0,199}$/.test(model)) continue;
    const [, efforts = [], defaultEffort] = capabilities(id, model);
    const label = model === 'nyquest/auto' ? 'Nyquest Auto' : model
      .replace(/^gpt-([\d.]+)-(astra|terra|luna|sol)$/, (_, n, name) => 'GPT-' + n + ' ' + name[0].toUpperCase() + name.slice(1))
      .replace(/^claude-([a-z]+)-(\d)(?:-(\d))?(?:-\d{8})?$/, (_, name, major, minor) =>
        'Claude ' + name[0].toUpperCase() + name.slice(1) + ' ' + major + (minor ? '.' + minor : ''))
      .replace(/^gemini-([\d.]+-)?([a-z]+(?:-[a-z]+)*)$/, (_, n, rest) =>
        'Gemini ' + (n ? n.slice(0, -1) + ' ' : '') + rest.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' '));
    const item = { id: model, label, efforts: [...efforts], isDefault: model === defaults[id].model };
    if (defaultEffort) item.defaultEffort = defaultEffort;
    if (id === 'nyquest' && model === 'nyquest/auto') item.description = 'Nyquest chooses a model for each request.';
    if (id === 'local' && efforts.length) item.description = 'Requires a server that supports GPT-OSS reasoning effort.';
    list.push(item);
  }
  return list;
}

function endpoint(id, baseUrl) {
  if (!Object.hasOwn(defaults, id)) throw new ApiError('Choose an API provider.');
  const standard = defaults[id].baseUrl;
  const source = (baseUrl || standard).trim().replace(/\/+$/, '');
  if (id !== 'local') {
    if (source !== standard) throw new ApiError('Use the official endpoint for this provider.');
    return standard;
  }
  let url;
  try { url = new URL(source); } catch {}
  if (!url || !['http:', 'https:'].includes(url.protocol) ||
      !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
      url.username || url.password || /[?#]/.test(source)) {
    throw new ApiError('Use a loopback URL such as http://127.0.0.1:11434/v1 without credentials or query parameters.');
  }
  // Avoid system-specific DNS entries for localhost.
  if (url.hostname === 'localhost') url.hostname = '127.0.0.1';
  return url.origin + (url.pathname === '/' ? '/v1' : url.pathname);
}

function credentials(id, apiKey) {
  const key = (apiKey || process.env[defaults[id].keyEnv] || '').trim();
  if (!key && id !== 'local') throw new ApiError('Add a key in Connections or set ' + defaults[id].keyEnv + '.');
  if (/[^\x21-\x7e]/.test(key)) throw new ApiError('Check the API key for invalid characters.');
  if (id === 'anthropic') return { 'x-api-key': key, 'anthropic-version': '2023-06-01' };
  return key ? { Authorization: 'Bearer ' + key } : {};
}

function resetTime(value) {
  if (!value) return;
  if (/^\d{4}-/.test(value)) return Date.parse(value) || undefined;
  if (!/^(?:\d+(?:\.\d+)?(?:ms|[smhd]))+$/.test(value)) return;
  const units = { ms: 1, s: 1000, m: 60000, h: 3600000, d: 86400000 };
  let ms = 0;
  for (const [, number, unit] of value.matchAll(/([\d.]+)(ms|[smhd])/g)) ms += Number(number) * units[unit];
  return Number.isSafeInteger(Math.round(ms)) ? Date.now() + Math.round(ms) : undefined;
}

// Short-term rate limits are separate from subscription and account balances.
function rateLimits(headers, id) {
  const quota = {};
  for (const unit of ['requests', 'tokens']) {
    const get = field => headers.get(id === 'anthropic'
      ? 'anthropic-ratelimit-' + unit + '-' + field
      : 'x-ratelimit-' + field + '-' + unit);
    const limit = Number(get('limit'));
    const remaining = Number(get('remaining') ?? NaN);
    if (Number.isSafeInteger(limit) && limit > 0 && Number.isSafeInteger(remaining) && remaining >= 0) {
      const resetAt = resetTime(get('reset'));
      quota[unit] = { limit, remaining, ...(resetAt ? { resetAt } : {}) };
    }
  }
  return Object.keys(quota).length ? quota : undefined;
}

function httpError(status, headers, quota) {
  const details = {
    400: 'Check model selection and context size.',
    401: 'Check the API key.',
    402: 'Check provider funds or switch providers.',
    403: 'Check key permissions and model access.',
    404: 'Check the model name and endpoint.',
    413: 'Reduce context or attachment size.',
    429: 'Rate or usage limit reached. Switch providers or check your allowance.',
    503: 'Service unavailable. Check provider usage before trying again.',
    529: 'Service overloaded. Try again later.'
  };
  const seconds = Number(headers.get('retry-after'));
  const retryAfter = Number.isSafeInteger(seconds) && seconds > 0 ? seconds : undefined;
  const message = details[status] || 'Check your connection and provider status.';
  return Object.assign(new ApiError('HTTP ' + status + '. ' + message +
    (retryAfter ? ' Wait at least ' + retryAfter + ' seconds.' : '')), { status, quota, retryAfter });
}

async function request({ id, baseUrl, apiKey, signal, tool }, route, data, read) {
  const native = id === 'googleai' && route === GEMINI_INTERACTIONS;
  const url = native ? (endpoint(id, baseUrl), GEMINI_INTERACTIONS) : endpoint(id, baseUrl) + route;
  const headers = credentials(id, apiKey);
  // Gemini's native API takes the key in its own header and a pinned API revision.
  if (native) { headers['x-goog-api-key'] = headers.Authorization.slice('Bearer '.length); delete headers.Authorization; headers['Api-Revision'] = GEMINI_API_REVISION; }
  const timeout = AbortSignal.timeout(data ? 15 * 60_000 : 20_000);
  const abort = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    abort.throwIfAborted();
    if (data) headers['Content-Type'] = 'application/json';
    // Nyquest's default is automatic web grounding. Never let a normal
    // context packet become a search query without a one-message opt-in.
    if (data && id === 'nyquest') headers['x-nyquest-web'] = tool === 'webSearch' ? 'on' : 'off';
    const res = await fetch(url, {
      method: data ? 'POST' : 'GET', redirect: 'error', credentials: 'omit',
      signal: abort, headers, body: data ? JSON.stringify(data) : undefined
    });
    const quota = rateLimits(res.headers, id);
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw httpError(res.status, res.headers, quota);
    }
    const result = await read(res, abort);
    abort.throwIfAborted();
    if (quota) result.quota = quota;
    return result;
  } catch (error) {
    // Never propagate raw fetch errors, HTTP bodies or malformed JSON snippets.
    if (signal?.aborted) throw new DOMException('Stopped.', 'AbortError');
    if (timeout.aborted) throw new ApiError('Request timed out. Check usage before trying again.');
    if (error instanceof ApiError) throw error;
    throw new ApiError(id === 'local' ? 'Check the local server, port and model.' :
      'Connection interrupted. Check your network and provider usage before trying again.');
  }
}

async function* chunks(body, signal) {
  if (!body) throw new ApiError('Provider sent no response.');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  for await (const bytes of body) {
    signal.throwIfAborted();
    size += bytes.byteLength;
    if (size > 32 * 1024 * 1024) throw new ApiError('Provider response exceeded 32 MB.');
    yield decoder.decode(bytes, { stream: true });
  }
  yield decoder.decode();
}

function parse(value) {
  try { return JSON.parse(value); }
  catch { throw new ApiError('Provider returned malformed data. Check the endpoint.'); }
}

async function json(res, signal) {
  let body = '';
  for await (const chunk of chunks(res.body, signal)) body += chunk;
  return parse(body);
}

async function* events(res, signal) {
  let pending = '';
  for await (const chunk of chunks(res.body, signal)) {
    pending += chunk;
    const frames = pending.split(/\r?\n\r?\n/);
    pending = frames.pop();
    for (const frame of frames) {
      const data = frame.split(/\r?\n/).filter(line => line.startsWith('data:'))
        .map(line => line.slice(5).trimStart()).join('\n').trim();
      if (data) yield data === '[DONE]' ? data : parse(data);
    }
  }
  if (pending.trim()) throw new ApiError('Stream ended mid-event. Check usage before trying again.');
}

async function checkApi(options) {
  return request(options, '/models', null, async (res, signal) => {
    const list = await json(res, signal);
    if (!Array.isArray(list?.data)) throw new ApiError('This endpoint did not return a model list.');
    let models = list.data.map(m => m?.id).filter(validModel);
    // Gemini lists "models/…" names and non-chat models (embeddings, Imagen, Veo, speech).
    if (options.id === 'googleai') models = models.map(m => m.replace(/^models\//, ''))
      .filter(m => /^gem(?:ini|ma)-/.test(m) && !/embed|image|imagen|veo|tts|audio|live|aqa|lyria|robotics/.test(m));
    return { models: models.slice(0, 1000) };
  });
}

function validModel(value) {
  return typeof value === 'string' && /^[^\x00-\x1F\x7F<>]{1,256}$/.test(value);
}

function textContent(items) {
  return (items || []).map(item => {
    if (item.type === 'message') return textContent(item.content);
    if (item.type === 'text' || item.type === 'output_text') return item.text;
    return item.type === 'refusal' ? item.refusal : '';
  }).join('');
}

// Build link labels from the destination, never an untrusted title or HTML.
// Loading a source requires a separate, reviewed click in the desktop UI.
function sourceLink(value) {
  if (typeof value !== 'string' || value.length > 2048 || /[\x00-\x20\x7f]/.test(value)) return;
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.username || u.password || u.port || !/^[a-z0-9.-]+$/.test(u.hostname)) return;
    const href = u.href.replace(/[()[\]]/g, c => '%' + c.charCodeAt(0).toString(16));
    return '[' + u.hostname + '](' + href + ')';
  } catch {}
}

// The APIs stream text before all citations are known. Track only attribution
// and tool status, then add links to the final text used for display + handoff.
// Raw tool arguments, results, container logs and thinking never enter chat.
// Sources: web search and X Search cite HTTPS links; Claude's web fetch lists the pages it read.
const SOURCE_TOOLS = ['webSearch', 'xSearch', 'webFetch'];
const ACTIVITY = { webSearch: 'Searching the web…', xSearch: 'Searching X…', webFetch: 'Reading the page…', codeInterpreter: 'Running code with the provider…' };
const UNCONFIRMED = { webSearch: '*No web search was confirmed for this reply.*', xSearch: '*No X search was confirmed for this reply.*',
  webFetch: '*No page was read for this reply. Claude reads only links that appear in the conversation.*', codeInterpreter: '*No code execution was confirmed for this reply.*' };
function toolReport({ id, tool, onStatus }, headers) {
  const search = SOURCE_TOOLS.includes(tool);
  const fetched = new Map();
  const positions = new Map();
  const starts = new Map();
  const pending = [];
  let used = false, failed = false, links = 0;
  function activity() {
    if (!used) onStatus?.(ACTIVITY[tool] || ACTIVITY.codeInterpreter);
    used = true;
  }
  function cite(citation, offset, type) {
    if (!search || citation?.type !== type || links >= 256) return;
    const link = sourceLink(citation.url);
    if (!link) return;
    if (!positions.has(offset)) positions.set(offset, new Map());
    const group = positions.get(offset);
    if (!group.has(link)) { group.set(link, citation.url); links++; }
    used = true;
  }
  function openaiCitation(citation, start, end) {
    const n = citation?.end_index;
    cite(citation, Number.isSafeInteger(n) && n > 0 && start + n <= end ? start + n : end, 'url_citation');
  }
  function flushClaude(offset) {
    for (const citation of pending) cite(citation, offset, 'web_search_result_location');
    pending.length = 0;
  }
  function claudeBlock(block) {
    if (block?.type === 'server_tool_use') activity();
    if (block?.type?.endsWith('_tool_result') && block.content?.type?.endsWith('_error')) failed = true;
    // Web fetch citations point into the fetched document, not a URL; keep the page itself.
    if (tool === 'webFetch' && block?.type === 'web_fetch_tool_result' && block.content?.type === 'web_fetch_result' && fetched.size < 20) {
      const link = sourceLink(block.content.url);
      if (link) fetched.set(link, block.content.url);
    }
  }
  function accept(event, item, before, after, streaming) {
    if (id === 'openai') {
      const key = event.output_index + '/' + event.content_index;
      if (event.type === 'response.output_text.delta' && !starts.has(key)) starts.set(key, before);
      if (event.type === 'response.output_text.annotation.added') {
        openaiCitation(event.annotation, starts.get(key) ?? 0, after);
      }
      if (/^response\.(web_search|code_interpreter)_call\./.test(event.type)) {
        activity();
        if (event.type.endsWith('.failed')) failed = true;
      }
      if (!streaming || event.type === 'response.completed') {
        let offset = 0;
        for (const output of item.output || []) {
          // Grok's X Search runs as custom tool calls named x_keyword_search and the like.
          if (output.type === (tool === 'xSearch' ? 'custom_tool_call' : search ? 'web_search_call' : 'code_interpreter_call') &&
              (tool !== 'xSearch' || /^x_[a-z_]+$/.test(output.name))) {
            activity();
            if (['failed', 'incomplete', 'cancelled'].includes(output.status)) failed = true;
          }
          if (output.type !== 'message') continue;
          for (const block of output.content || []) {
            const end = offset + textContent([block]).length;
            for (const annotation of block.annotations || []) openaiCitation(annotation, offset, end);
            offset = end;
          }
        }
      }
    } else if (id === 'anthropic') {
      if (!streaming) {
        let offset = 0;
        for (const block of item.content || []) {
          claudeBlock(block);
          offset += textContent([block]).length;
          for (const c of block.citations || []) cite(c, offset, 'web_search_result_location');
        }
      }
      if (event.type === 'content_block_start') {
        flushClaude(before);
        claudeBlock(event.content_block);
        if (event.content_block?.type === 'text') {
          for (const c of event.content_block.citations || []) pending.push(c);
        }
      }
      if (event.delta?.type === 'citations_delta') pending.push(event.delta.citation);
      if (event.type === 'content_block_stop') flushClaude(after);
    }
  }
  function finish(text) {
    let note = '';
    if (id === 'nyquest') {
      const grounded = headers.get('x-nyquest-web-status') === 'grounded' ||
        headers.get('x-nyquest-web-grounded') === 'true';
      if (grounded) {
        used = true;
        let sources;
        try { sources = JSON.parse(headers.get('x-nyquest-web-urls')); } catch {}
        if (Array.isArray(sources)) {
          const urls = [...new Set(sources.map(s => sourceLink(s?.url)).filter(Boolean))];
          if (urls.length) { links += urls.length; note = 'Nyquest retrieved ' + urls.join(' · '); }
        }
      }
    }
    flushClaude(text.length);
    if (fetched.size) { links += fetched.size; note = 'Claude read ' + [...fetched.keys()].join(' · '); }
    if (failed) note = (note ? note + '\n\n' : '') + '*The provider reported a tool error. Check the result before relying on it.*';
    else if (!used) note = UNCONFIRMED[tool] || UNCONFIRMED.codeInterpreter;
    else if (search && !links) note = '*The provider supplied no usable HTTPS citations.*';
    const parts = [];
    let last = 0;
    for (const [offset, references] of [...positions].sort(([a], [b]) => a - b)) {
      let end = Math.min(offset, text.length);
      if (end < text.length && /[\uDC00-\uDFFF]/.test(text[end])) end++;
      // Some models already wrote a Markdown link for the annotated source.
      const additions = [...references].filter(([, url]) =>
        !text.slice(Math.max(0, end - url.length - 12), end + 4).includes('](' + url + ')')).map(([link]) => link);
      parts.push(text.slice(last, end));
      if (additions.length) parts.push(' ', additions.join(' '));
      last = end;
    }
    return parts.join('') + text.slice(last) + (note ? '\n\n' + note : '');
  }
  return { accept, finish };
}

async function readAnswer(res, signal, options, turn) {
  const { id, onDelta, tool } = options;
  // Grok web search uses xAI's Responses API, read like OpenAI's.
  const responses = id === 'openai' || options.responses === true;
  const report = tool && tool !== 'imageGeneration' ? toolReport(responses ? { ...options, id: 'openai' } : options, res.headers) : null;
  const streaming = !/application\/(?:[\w.+-]+\+)?json/i.test(res.headers.get('content-type'));
  const source = streaming ? events(res, signal) : [await json(res, signal)];
  const chat = !responses && (id === 'nyquest' || id === 'local' || id === 'xai' || id === 'googleai');
  const result = { text: '' };
  if (id === 'nyquest' && res.headers.get('x-nyquest-settlement') === 'pending') result.settlement = true;
  let reasoning = '';
  const think = value => { if (options.reasoning === true && typeof value === 'string' && value && reasoning.length < 40000) reasoning += value; };
  let complete = false;
  let input, output, cached, written;
  for await (const event of source) {
    signal.throwIfAborted();
    if (event === '[DONE]' && chat) { complete = true; break; }
    const item = event?.response ?? event?.message ?? event;
    if (!item || event.error || event.type === 'error' || item.error ||
        ['failed', 'incomplete', 'cancelled'].includes(item.status) ||
        ['response.failed', 'response.incomplete'].includes(event.type)) {
      throw new ApiError('Provider did not finish the answer. Check usage before trying again.');
    }
    if (validModel(item.model)) result.model = item.model;
    const usage = item.usage;
    if (usage) {
      const count = usage.input_tokens ?? usage.prompt_tokens;
      if (Number.isSafeInteger(count)) {
        input = count + (usage.cache_creation_input_tokens || 0) + (usage.cache_read_input_tokens || 0);
        // OpenAI counts cached tokens inside input. Anthropic reports them apart.
        cached = usage.cache_read_input_tokens ?? usage.input_tokens_details?.cached_tokens ?? usage.prompt_tokens_details?.cached_tokens ?? cached;
        written = usage.cache_creation_input_tokens ?? written;
      }
      output = usage.output_tokens ?? usage.completion_tokens ?? output;
    }
    const choice = item.choices?.[0];
    const stop = choice?.finish_reason ?? event.delta?.stop_reason ?? item.stop_reason;
    if (stop === 'pause_turn') {
      throw new ApiError('The provider paused the tool before completion. No follow-up was sent. Check usage before trying again.');
    }
    if (['length', 'max_tokens', 'model_context_window_exceeded', 'content_filter', 'error'].includes(stop) ||
        (!turn && ['tool_calls', 'tool_use'].includes(stop))) {
      throw new ApiError('Provider stopped before finishing the answer. Check context size and model settings.');
    }
    turn?.accept(event, item, choice, stop, streaming);
    let delta;
    if (chat) {
      delta = choice?.delta?.content ?? choice?.message?.content;
      think(choice?.delta?.reasoning_content ?? choice?.message?.reasoning_content);
    } else if (responses) {
      if (event.type === 'response.output_text.delta' || event.type === 'response.refusal.delta') delta = event.delta;
      if (event.type === 'response.reasoning_summary_text.delta') think(event.delta);
      if (event.type === 'response.reasoning_summary_text.done') think('\n\n');
      complete = event.type === 'response.completed';
      if (complete || !streaming) {
        if (!result.text) delta = item.output_text ?? textContent(item.output);
        for (const output of Array.isArray(item.output) ? item.output : []) {
          if (output?.type === 'reasoning' && !reasoning) for (const s of output.summary || []) if (s?.type === 'summary_text') think(s.text + '\n\n');
          // OpenAI's image tool returns the finished picture as base64 in the final output.
          if (output?.type === 'image_generation_call' && typeof output.result === 'string' && output.result && tool === 'imageGeneration') {
            result.image = { data: output.result, mime: { jpeg: 'image/jpeg', webp: 'image/webp' }[output.output_format] || 'image/png',
              ...(typeof output.revised_prompt === 'string' && { prompt: output.revised_prompt.slice(0, 2000) }) };
          }
        }
      }
    } else {
      if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') delta = event.delta.text;
      if (event.type === 'content_block_start' && event.content_block?.type === 'text') delta = event.content_block.text;
      if (event.type === 'content_block_delta' && event.delta?.type === 'thinking_delta') think(event.delta.thinking);
      if (event.type === 'content_block_start' && event.content_block?.type === 'thinking' && reasoning) think('\n\n');
      if (!streaming) {
        delta = textContent(item.content);
        for (const block of item.content || []) if (block?.type === 'thinking') think(block.thinking + '\n\n');
      }
      complete = event.type === 'message_stop';
    }
    const before = result.text.length;
    if (typeof delta === 'string' && delta) {
      result.text += delta;
      onDelta?.(delta);
    }
    report?.accept(event, item, before, result.text.length, streaming);
    if (complete) break;
  }
  if (streaming && !complete) throw new ApiError('Stream interrupted. Check usage before trying again.');
  if (tool === 'imageGeneration' && !result.image) throw new ApiError('The provider returned no image. Check the model and your usage before trying again.');
  if (!result.text.trim() && result.image) result.text = 'Generated an image.' + (result.image.prompt ? '\n\nPrompt used: ' + result.image.prompt : '');
  if (!turn && !result.text.trim()) throw new ApiError('Provider returned no text. Try a text model.');
  if (reasoning.trim()) result.reasoning = reasoning.trim();
  if (report) result.text = report.finish(result.text);
  if ([input, output].every(n => Number.isSafeInteger(n) && n >= 0)) {
    result.usage = { input, output };
    if (Number.isSafeInteger(cached) && cached > 0 && cached <= input) result.usage.cached = cached;
    if (Number.isSafeInteger(written) && written > 0 && written + (result.usage.cached || 0) <= input) result.usage.written = written;
  }
  return result;
}

// The host supplies an explicit one-send capability, never a renderer callback
// or a persistent tool list. A model can only request names from that list.
const maxCalls = 8, maxRounds = 4;
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
function requireCall(ok) {
  if (!ok) throw new ApiError('The model returned an invalid or incomplete MCP tool request. Check model support.');
}

function describeTools(id, toolbox) {
  const schemas = new Map();
  const invalid = () => { throw new ApiError('Check the selected MCP tools and their input schemas.'); };
  if (!Array.isArray(toolbox.tools) || !toolbox.tools.length || toolbox.tools.length > 64 ||
      typeof toolbox.call !== 'function') invalid();
  const tools = toolbox.tools.map(({ name, description = '', inputSchema }) => {
    if (typeof name !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(name) || schemas.has(name) ||
        typeof description !== 'string' || !record(inputSchema) || inputSchema.type !== 'object') invalid();
    schemas.set(name, inputSchema);
    if (id === 'anthropic') return { name, description, input_schema: inputSchema };
    const definition = { name, description, parameters: inputSchema };
    // MCP schemas may contain optional properties that strict mode would alter.
    return id === 'openai' ? { type: 'function', ...definition, strict: false } :
      { type: 'function', function: definition };
  });
  if (Buffer.byteLength(JSON.stringify(tools)) > 512 * 1024) invalid();
  return { tools, schemas };
}

// Check common schema constraints before approval. The MCP server remains
// responsible for its full JSON Schema, including references and combinators.
function checkArguments(value, schema, depth = 0) {
  requireCall(depth < 32 && schema !== false);
  if (schema?.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    const type = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
    requireCall(types.includes(type) || (Number.isInteger(value) && types.includes('integer')));
  }
  if (Array.isArray(value)) {
    for (const item of value) checkArguments(item, schema?.items, depth + 1);
  } else if (record(value)) {
    if (Array.isArray(schema?.required)) requireCall(schema.required.every(k => Object.hasOwn(value, k)));
    for (const [key, entry] of Object.entries(value)) {
      requireCall(!['__proto__', 'prototype', 'constructor'].includes(key));
      const child = Object.hasOwn(schema?.properties || {}, key) ? schema.properties[key] :
        schema?.patternProperties ? undefined : schema?.additionalProperties;
      checkArguments(entry, child, depth + 1);
    }
  } else if (typeof value === 'number') requireCall(Number.isFinite(value));
}

// Assemble complete native assistant turns in memory. Don't run a tool on a
// streaming fragment, an interrupted stream, or a partially valid batch.
function toolTurn(id) {
  let stop, blocks = [], active, fragment = '';
  const chat = [];
  function accept(event, item, choice, reason, streaming) {
    if (reason != null) {
      requireCall(stop === undefined);
      stop = reason;
    }
    if (id === 'openai') {
      // response.completed contains every output item, including encrypted
      // reasoning required by stateless Responses follow-ups.
      if (!streaming || event.type === 'response.completed') {
        requireCall(!item.status || item.status === 'completed');
        blocks = item.output || [];
      }
    } else if (id === 'anthropic') {
      if (!streaming) blocks = item.content || [];
      else if (event.type === 'content_block_start') {
        requireCall(!active && event.index === blocks.length && record(event.content_block));
        active = event.content_block;
        fragment = '';
      } else if (event.type === 'content_block_delta') {
        requireCall(active && event.index === blocks.length);
        const delta = event.delta;
        if (delta?.type === 'input_json_delta' && active.type === 'tool_use') {
          requireCall(typeof delta.partial_json === 'string');
          fragment += delta.partial_json;
          requireCall(fragment.length <= 65536);
        } else if (delta?.type === 'text_delta' && active.type === 'text') active.text += delta.text;
        else if (delta?.type === 'thinking_delta' && active.type === 'thinking') active.thinking += delta.thinking;
        else if (delta?.type === 'signature_delta' && active.type === 'thinking') active.signature = delta.signature;
        else requireCall(false);
      } else if (event.type === 'content_block_stop') {
        requireCall(active && event.index === blocks.length);
        if (fragment) {
          requireCall(record(active.input) && !Object.keys(active.input).length);
          active.input = parse(fragment);
        }
        blocks.push(active);
        active = undefined;
      }
    } else if (choice) {
      requireCall(item.choices.length === 1 && (choice.index == null || choice.index === 0));
      const message = choice.delta ?? choice.message;
      if (!message) return;
      requireCall(!message.function_call && (!message.role || message.role === 'assistant'));
      if (message.tool_calls == null) return;
      requireCall(Array.isArray(message.tool_calls) && message.tool_calls.length <= maxCalls);
      for (const [position, part] of message.tool_calls.entries()) {
        const index = streaming ? part?.index : position;
        requireCall(Number.isInteger(index) && index >= 0 && index <= chat.length && index < maxCalls &&
          record(part?.function) && (part.type == null || part.type === 'function'));
        const call = chat[index] ??= { name: '', raw: '' };
        if (part.id != null) {
          requireCall(call.id === undefined || call.id === part.id);
          call.id = part.id;
        }
        const { name, arguments: args } = part.function;
        requireCall((name == null || typeof name === 'string') && (args == null || typeof args === 'string'));
        call.name += name || '';
        call.raw += args || '';
        requireCall(call.name.length <= 64 && call.raw.length <= 65536);
      }
    }
  }
  function finish(text) {
    requireCall(!active && Array.isArray(blocks));
    if (id === 'openai') {
      const calls = blocks.filter(b => b?.type === 'function_call').map(b => {
        requireCall(!b.status || b.status === 'completed');
        return { id: b.call_id, name: b.name, raw: b.arguments };
      });
      requireCall(blocks.every(b => ['function_call', 'reasoning'].includes(b?.type) ||
        (b?.type === 'message' && b.role === 'assistant')));
      return { calls, append(data, outputs) {
        data.input.push(...blocks, ...calls.map((c, i) =>
          ({ type: 'function_call_output', call_id: c.id, output: outputs[i] })));
      } };
    }
    if (id === 'anthropic') {
      const calls = blocks.filter(b => b?.type === 'tool_use').map(b =>
        ({ id: b.id, name: b.name, raw: JSON.stringify(b.input) }));
      requireCall((stop === 'tool_use') === !!calls.length &&
        blocks.every(b => ['text', 'thinking', 'redacted_thinking', 'tool_use'].includes(b?.type)));
      return { calls, append(data, outputs) {
        data.messages.push({ role: 'assistant', content: blocks }, { role: 'user', content: calls.map((c, i) =>
          ({ type: 'tool_result', tool_use_id: c.id, content: outputs[i] })) });
      } };
    }
    requireCall((stop === 'tool_calls') === !!chat.length);
    return { calls: chat, append(data, outputs) {
      data.messages.push({ role: 'assistant', content: text || null, tool_calls: chat.map(c =>
        ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.raw } })) },
      ...chat.map((c, i) => ({ role: 'tool', tool_call_id: c.id, content: outputs[i] })));
    } };
  }
  return { accept, finish };
}

async function runTools(options, route, data) {
  const { id, signal, toolbox, onStatus, onDelta } = options;
  if (options.tool) throw new ApiError('Use either provider tools or MCP tools for this message.');
  const { tools, schemas } = describeTools(id, toolbox);
  data.tools = tools;
  if (id === 'openai' && !Array.isArray(data.input)) data.input = [{ role: 'user', content: data.input }];
  const seen = new Set(), result = { text: '' };
  // Project tools need more steps than MCP tools, which each wait for review.
  const callLimit = Math.min(toolbox.maxCalls || maxCalls, 100), roundLimit = Math.min(toolbox.maxRounds || maxRounds, 40);
  let round = 0;
  try {
    while (true) {
      signal?.throwIfAborted();
      const turn = toolTurn(id);
      let reply;
      try {
        reply = await request(options, route, data, (res, abort) => {
          onStatus?.('Receiving reply…');
          return readAnswer(res, abort, options, turn);
        });
      } catch (error) {
        // Some loopback chat servers reject the tools field. Only a definite
        // rejection of the first request is eligible. Never replay a tool.
        if (id !== 'local' || round || error.status !== 400 || error.retryAfter) throw error;
        signal?.throwIfAborted();
        onStatus?.('Local server rejected native tools. Using reviewed chat requests…');
        const { assistedCli } = require('./extension-turn.cjs');
        const chat = { ...options, signal: signal ?? new AbortController().signal, toolbox: undefined, textMcp: true };
        return await assistedCli(runApi, chat, {
          tools: toolbox.tools, singleUse: toolbox.singleUse,
          call(name, args) {
            requireCall(schemas.has(name));
            checkArguments(args, schemas.get(name));
            return toolbox.call(name, args);
          }
        });
      }
      if (reply.model) result.model = reply.model;
      if (reply.quota) result.quota = reply.quota;
      if (reply.reasoning) result.reasoning = (result.reasoning ? result.reasoning + '\n\n' : '') + reply.reasoning;
      if (reply.settlement) result.settlement = true;
      if (reply.usage) {
        result.usage ??= { input: 0, output: 0 };
        for (const k of ['input', 'output', 'cached', 'written']) {
          if (reply.usage[k] === undefined) continue;
          result.usage[k] = (result.usage[k] || 0) + reply.usage[k];
          requireCall(Number.isSafeInteger(result.usage[k]));
        }
      }
      result.text += reply.text;
      const { calls, append } = turn.finish(reply.text);
      if (!calls.length) {
        if (!reply.text.trim()) throw new ApiError('Provider returned no text. Try a tool-capable model.');
        return settled(result);
      }
      if (++round > roundLimit || seen.size + calls.length > callLimit)
        throw new ApiError('Tool limit reached for this message. Review completed actions before continuing.');
      for (const call of calls) {
        requireCall(typeof call.id === 'string' && /^[a-zA-Z0-9_.:-]{1,256}$/.test(call.id) &&
          !seen.has(call.id) && schemas.has(call.name) && typeof call.raw === 'string' && Buffer.byteLength(call.raw) <= 65536);
        seen.add(call.id);
        call.args = parse(call.raw);
        requireCall(record(call.args));
        checkArguments(call.args, schemas.get(call.name));
      }
      const outputs = [];
      for (const { name, args } of calls) {
        signal?.throwIfAborted();
        onStatus?.('Reviewing MCP tool ' + name + '…');
        signal?.throwIfAborted();
        const output = await toolbox.call(name, args);
        signal?.throwIfAborted();
        if (typeof output !== 'string' || Buffer.byteLength(output) > 128 * 1024)
          throw new ApiError('The MCP result was invalid or exceeded 128 KiB. No further message was sent.');
        outputs.push(output);
      }
      append(data, outputs);
      if (Buffer.byteLength(JSON.stringify(data)) > 8 * 1024 * 1024 + (options.pictureBytes || 0))
        throw new ApiError('The MCP conversation exceeded 8 MiB. No further message was sent.');
      if (reply.text) {
        result.text += '\n\n';
        onDelta?.('\n\n');
      }
      onStatus?.('Returning MCP results to the selected model…');
    }
  } catch (error) {
    const safe = signal?.aborted ? new DOMException('Stopped.', 'AbortError') :
      error instanceof ApiError ? error : new ApiError('The MCP request was declined or failed. Check completed actions before trying again.');
    if (result.usage) safe.usage = result.usage;
    if (result.quota && !safe.quota) safe.quota = result.quota;
    throw safe;
  }
}

function structuredMessages(options) {
  const list = options.messages;
  if (!Array.isArray(list) || list.length < 2) return null;
  if (!list.every(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())) return null;
  return list.map(({ role, content }) => ({ role, content }));
}

// Put this turn's pictures in the current user message, in each provider's format.
function withImages(id, data, images) {
  if (!images.length) return 0;
  if (id === 'openai' && !Array.isArray(data.input)) data.input = [{ role: 'user', content: data.input }];
  const list = id === 'openai' ? data.input : data.messages;
  const at = list.findLastIndex(m => m.role === 'user');
  const message = list[at];
  const text = typeof message.content === 'string'
    ? [{ type: id === 'openai' ? 'input_text' : 'text', text: message.content }] : message.content;
  const parts = images.map(({ mime, data: base64 }) => id === 'openai' ? { type: 'input_image', image_url: 'data:' + mime + ';base64,' + base64 }
    : id === 'anthropic' ? { type: 'image', source: { type: 'base64', media_type: mime, data: base64 } }
    : { type: 'image_url', image_url: { url: 'data:' + mime + ';base64,' + base64 } });
  list[at] = { ...message, content: [...parts, ...text] };
  return images.reduce((n, image) => n + image.data.length, 0);
}

// PDFs sent as documents (0.55, Settings): OpenAI input_file and Claude document blocks
// in the current user message, before its text. Other providers get the extracted text.
const MAX_DOCUMENT_BYTES = 32 * 1024 * 1024;
function validDocuments(id, list) {
  if (list === undefined) return [];
  if (!['openai', 'anthropic'].includes(id) || !Array.isArray(list) || list.length > 5) throw new ApiError('PDF documents can go only to OpenAI or Claude, up to 5 at a time.');
  let total = 0;
  for (const d of list) {
    if (!d || typeof d.name !== 'string' || !/\.pdf$/i.test(d.name) || d.name.length > 255 || /[\x00-\x1f]/.test(d.name) ||
        d.mime !== 'application/pdf' || typeof d.data !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(d.data) || !d.data.startsWith('JVBERi')) {
      throw new ApiError('A PDF could not be prepared. Attach it again.');
    }
    total += d.data.length * 3 / 4;
  }
  if (total > MAX_DOCUMENT_BYTES) throw new ApiError('PDFs over 32 MB in total cannot be sent as documents. Turn the option off to send their text.');
  return list;
}
function withDocuments(id, data, list) {
  const docs = validDocuments(id, list);
  if (!docs.length) return 0;
  if (id === 'openai' && !Array.isArray(data.input)) data.input = [{ role: 'user', content: data.input }];
  const messages = id === 'openai' ? data.input : data.messages;
  const at = messages.findLastIndex(m => m.role === 'user');
  const message = messages[at];
  const text = typeof message.content === 'string' ? [{ type: id === 'openai' ? 'input_text' : 'text', text: message.content }] : message.content;
  const parts = docs.map(d => id === 'openai'
    ? { type: 'input_file', filename: d.name, file_data: 'data:application/pdf;base64,' + d.data }
    : { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: d.data }, title: d.name });
  messages[at] = { ...message, content: [...parts, ...text] };
  return docs.reduce((n, d) => n + d.data.length, 0);
}

// Gemini Interactions API (0.58): Google Search with sources, code execution and thought
// summaries in one request. Not streamed, and store: false keeps nothing at Google.
// https://aistudio.google.com/docs/google-search · /docs/code-execution · /docs/thinking · /docs/url-context
const GEMINI_TOOLS = { webSearch: 'google_search', codeInterpreter: 'code_execution', webFetch: 'url_context' };
const GEMINI_INTERACTIONS = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const GEMINI_API_REVISION = '2026-05-20';
const GEMINI_FAILED = 'Provider did not finish the answer. Check usage before trying again.';
async function geminiInteraction(options, model, effort, tool) {
  const { prompt, onStatus, onDelta } = options;
  let images;
  try { images = validRequestImages(options.images); } catch (error) { throw new ApiError(error.message); }
  validDocuments('googleai', options.documents);
  const reasoning = options.reasoning === true && showsReasoning('googleai', model);
  const data = { model: model.replace(/^models\//, ''), store: false, background: false, stream: false,
    input: [...images.map(({ mime, data: base64 }) => ({ type: 'image', mime_type: mime, data: base64 })), { type: 'text', text: prompt }] };
  if (tool) data.tools = [{ type: GEMINI_TOOLS[tool] }];
  const config = {};
  if (effort) config.thinking_level = effort;
  if (reasoning) config.thinking_summaries = 'auto';
  if (Object.keys(config).length) data.generation_config = config;
  onStatus?.({ webSearch: 'Searching with Google…', codeInterpreter: 'Running code with Gemini…', webFetch: 'Reading the page…' }[tool] || 'Gemini is thinking…');
  const result = await request(options, GEMINI_INTERACTIONS, data, async (res, signal) => geminiResult(await json(res, signal), tool, reasoning));
  onDelta?.(result.text);
  return result;
}
function geminiResult(item, tool, wanted) {
  if (!record(item) || item.error || item.status !== 'completed' || !Array.isArray(item.steps)) throw new ApiError(GEMINI_FAILED);
  let text = '', reasoning = '', searched = false, ran = false, read = false, failed = false, pictures = 0, image;
  const cites = [], queries = new Set();
  for (const step of item.steps) {
    if (!record(step)) continue;
    if (step.type === 'thought' && wanted && Array.isArray(step.summary)) {
      for (const part of step.summary) if (part?.type === 'text' && typeof part.text === 'string' && reasoning.length < 40000) reasoning += part.text + '\n\n';
    }
    if (step.type === 'google_search_call') {
      searched = true;
      for (const q of Array.isArray(step.arguments?.queries) ? step.arguments.queries : []) if (typeof q === 'string' && q.trim() && q.length <= 200 && queries.size < 8) queries.add(q.trim());
    }
    if (step.type === 'google_search_result') searched = true;
    if (step.type === 'url_context_call' || step.type === 'url_context_result') read = true;
    if (step.type === 'code_execution_call') ran = true;
    if (step.type === 'code_execution_result') { ran = true; if (step.is_error === true) failed = true; }
    if (step.type !== 'model_output' || !Array.isArray(step.content)) continue;
    for (const block of step.content) {
      if (block?.type === 'image' && typeof block.data === 'string') {
        pictures++;
        // A chart from code execution is saved like Create's pictures; the type comes from its bytes.
        const bytes = Buffer.from(block.data, 'base64');
        const mime = imageType(bytes);
        if (!image && mime && bytes.length <= 20 * 1024 * 1024) image = { data: bytes.toString('base64'), mime };
        continue;
      }
      if (block?.type !== 'text' || typeof block.text !== 'string') continue;
      const start = text.length;
      text += block.text;
      for (const a of Array.isArray(block.annotations) ? block.annotations : []) {
        if (a?.type !== 'url_citation' || cites.length >= 256) continue;
        const end = Number.isSafeInteger(a.end_index) && a.end_index > 0 && a.end_index <= block.text.length ? start + a.end_index : text.length;
        cites.push({ end, url: a.url });
      }
    }
  }
  if (!text.trim() && !image) throw new ApiError('Provider returned no text. Try a text model.');
  // Sources go after the sentence they support, as for OpenAI and Claude.
  const at = new Map();
  for (const { end, url } of cites) {
    const link = sourceLink(url);
    if (!link) continue;
    if (!at.has(end)) at.set(end, new Map());
    at.get(end).set(link, url);
  }
  let out = '', last = 0;
  for (const [end, links] of [...at].sort(([a], [b]) => a - b)) {
    const additions = [...links].filter(([, url]) => !text.slice(Math.max(0, end - url.length - 12), end + 4).includes('](' + url + ')')).map(([link]) => link);
    out += text.slice(last, end) + (additions.length ? ' ' + additions.join(' ') : '');
    last = end;
  }
  out += text.slice(last);
  const notes = [];
  if (failed) notes.push('*The provider reported a tool error. Check the result before relying on it.*');
  else if (tool === 'webSearch' && !searched) notes.push('*No web search was confirmed for this reply.*');
  else if (tool === 'codeInterpreter' && !ran) notes.push('*No code execution was confirmed for this reply.*');
  else if (tool === 'webFetch' && !read && !at.size) notes.push('*No page was read for this reply. Gemini reads only public links that appear in the conversation.*');
  else if ((tool === 'webSearch' || tool === 'webFetch') && !at.size) notes.push('*The provider supplied no usable HTTPS citations.*');
  // Google asks apps to show the searches behind a grounded answer. Plain links, never Google's HTML.
  if (tool === 'webSearch' && queries.size) notes.push('Google Search: ' + [...queries].map(q => '[' + q.replace(/[[\]\\`*_<>]/g, ' ').replace(/\s+/g, ' ').trim() + '](https://www.google.com/search?q=' + encodeURIComponent(q) + ')').join(' · '));
  if (pictures > (image ? 1 : 0)) notes.push('*Gemini made ' + pictures + (pictures === 1 ? ' picture' : ' pictures') + (image ? '; the first is saved with this reply.' : ' that could not be read.') + '*');
  const result = { text: (out.trim() ? out : 'Gemini made a picture.') + (notes.length ? '\n\n' + notes.join('\n\n') : '') };
  if (image) result.image = image;
  if (validModel(item.model)) result.model = item.model;
  if (reasoning.trim()) result.reasoning = reasoning.trim();
  const u = record(item.usage) ? item.usage : {};
  const n = v => Number.isSafeInteger(v) && v >= 0 ? v : 0;
  if (Number.isSafeInteger(u.total_input_tokens) && Number.isSafeInteger(u.total_output_tokens)) {
    // Thoughts and tool results are billed as output and input tokens.
    result.usage = { input: u.total_input_tokens + n(u.total_tool_use_tokens), output: u.total_output_tokens + n(u.total_thought_tokens) };
    if (n(u.total_cached_tokens) > 0 && u.total_cached_tokens <= result.usage.input) result.usage.cached = u.total_cached_tokens;
  }
  return result;
}

// Grok Imagine (0.55): one picture for the current message, never the whole transcript.
const GROK_IMAGE_MODEL = 'grok-imagine-image-2.0';
const IMAGE_HOSTS = /(^|\.)(x\.ai|grok\.com)$/i;
function imageType(bytes) {
  if (bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length > 12 && bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return '';
}
async function grokImage(options) {
  const { question, onStatus, signal } = options;
  if (typeof question !== 'string' || !question.trim() || question.length > 8000) throw new ApiError('Describe the picture in up to 8,000 characters.');
  onStatus?.('Creating the picture with Grok Imagine…');
  return request(options, '/images/generations', { model: GROK_IMAGE_MODEL, prompt: question.trim(), n: 1, response_format: 'b64_json' }, async (res, abort) => {
    const body = await json(res, abort);
    const item = Array.isArray(body?.data) ? body.data[0] : null;
    let bytes;
    if (typeof item?.b64_json === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(item.b64_json)) bytes = Buffer.from(item.b64_json, 'base64');
    else if (typeof item?.url === 'string') {
      let url;
      try { url = new URL(item.url); } catch {}
      if (!url || url.protocol !== 'https:' || url.username || url.password || !IMAGE_HOSTS.test(url.hostname)) throw new ApiError('Grok returned a picture link Nyquest Maxwell does not trust.');
      const picture = await fetch(url, { redirect: 'error', credentials: 'omit', signal: abort });
      if (!picture.ok) { await picture.body?.cancel().catch(() => {}); throw new ApiError('The picture could not be downloaded from Grok.'); }
      const parts = [];
      let size = 0;
      for await (const chunk of picture.body) { size += chunk.byteLength; if (size > 20 * 1024 * 1024) throw new ApiError('The picture from Grok was larger than 20 MB.'); parts.push(Buffer.from(chunk)); }
      bytes = Buffer.concat(parts);
    }
    const mime = bytes ? imageType(bytes) : '';
    if (!mime) throw new ApiError('The provider returned no image. Check the model and your usage before trying again.');
    const revised = typeof item.revised_prompt === 'string' ? item.revised_prompt.slice(0, 2000) : '';
    onDelta(options, 'Generated an image with Grok Imagine.');
    return { text: 'Generated an image with Grok Imagine.' + (revised ? '\n\nPrompt used: ' + revised : ''), model: GROK_IMAGE_MODEL,
      image: { data: bytes.toString('base64'), mime, ...(revised && { prompt: revised }) } };
  });
}
const onDelta = (options, text) => options.onDelta?.(text);

async function runApi(options) {
  const { id, prompt, onStatus, effort = '', tool = '' } = options;
  if (!Object.hasOwn(defaults, id)) throw new ApiError('Choose an API provider.');
  const model = options.model?.trim() || defaults[id].model;
  if (!validModel(model)) throw new ApiError('Check the selected model name.');
  validateTool(id, tool, model);
  if (effort !== '' && !apiEfforts(id, model).includes(effort)) {
    throw new ApiError('Unsupported effort for this model. Choose a listed level or use the provider default.');
  }
  if (typeof prompt !== 'string' || !prompt.trim()) throw new ApiError('Enter a message.');
  const data = { model, stream: true };
  let route = '/chat/completions';
  const multi = !options.textMcp && !(id === 'nyquest' && tool === 'webSearch') ? structuredMessages(options) : null;
  // Grok images come from xAI's image endpoint, not the chat model (0.55).
  if (id === 'xai' && tool === 'imageGeneration') return grokImage(options);
  // Gemini's built-in tools and thought summaries use its native Interactions API (0.58).
  // Project tools and MCP stay on the compatible endpoint, which supports function calls.
  if (id === 'googleai' && tool && options.toolbox) throw new ApiError('Gemini runs Google Search and code execution without project tools or MCP. Turn off one of them for this message.');
  if (id === 'googleai' && !options.toolbox && (tool || (options.reasoning === true && showsReasoning(id, model)))) return geminiInteraction(options, model, effort, tool);
  const responses = id === 'openai' || (id === 'xai' && ['webSearch', 'xSearch', 'codeInterpreter'].includes(tool));
  if (responses) {
    route = '/responses';
    data.input = multi || prompt;
    data.store = false;
    if (id === 'openai' && effort) data.reasoning = { effort };
    if (id === 'openai' && options.reasoning === true && showsReasoning(id, model)) data.reasoning = { ...data.reasoning, summary: 'auto' };
    if (id === 'xai') {
      // xAI chooses when to use the tool; the reply notes when no use was confirmed.
      // https://docs.grok.com/docs/guides/tools/overview (x_search and code_interpreter, 0.59)
      data.tools = [{ type: { webSearch: 'web_search', xSearch: 'x_search', codeInterpreter: 'code_interpreter' }[tool] }];
      options = { ...options, responses: true };
    } else if (tool === 'imageGeneration') {
      data.tools = [{ type: 'image_generation' }];
      data.tool_choice = { type: 'image_generation' };
    } else if (tool) {
      data.tools = [tool === 'webSearch' ? { type: 'web_search' } :
        { type: 'code_interpreter', container: { type: 'auto', memory_limit: '1g' } }];
      data.tool_choice = 'required';
      data.max_tool_calls = 3;
    }
  } else {
    data.messages = id === 'local' && options.textMcp && options.reviewedMessages ?
      options.reviewedMessages : multi || [{ role: 'user', content: prompt }];
    if (id === 'anthropic') {
      route = '/messages';
      data.max_tokens = 16384;
      // Place an ephemeral cache breakpoint at the end of the stable history
      // prefix so multi-turn chats reuse Anthropic prompt caching.
      if (multi && multi.length >= 3) {
        const bp = multi.length - 2;
        data.messages = multi.map((m, i) => i === bp
          ? { role: m.role, content: [{ type: 'text', text: m.content, cache_control: { type: 'ephemeral' } }] }
          : m);
      }
      if (effort) data.output_config = { effort };
      if (options.reasoning === true && showsReasoning(id, model)) data.thinking = { type: 'adaptive', display: 'summarized' };
      // Web fetch (0.59) reads only URLs from the conversation, never ones found in tool results.
      // https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-fetch-tool
      if (tool) data.tools = [tool === 'webSearch'
        ? { type: 'web_search_20250305', name: 'web_search', max_uses: 3 }
        : tool === 'webFetch'
          ? { type: 'web_fetch_20250910', name: 'web_fetch', max_uses: 5, max_content_tokens: 50000, url_sources: { client_tool_results: { type: 'none' } } }
          : { type: 'code_execution_20250825', name: 'code_execution' }];
    } else {
      if (id === 'nyquest' && tool === 'webSearch') {
        // Only the last user message should be eligible as a search query.
        // Never promote untrusted transcripts or file snapshots to system text.
        const question = options.question;
        if (typeof question !== 'string' || !question.trim() || !prompt.endsWith(question)) {
          throw new ApiError('Preview the current question again before requesting a Nyquest search.');
        }
        if (prompt !== question) data.messages = [
          { role: 'user', content: prompt.slice(0, -question.length) },
          { role: 'user', content: question }
        ];
      }
      // Nyquest Auto can omit call assembly metadata in streamed deltas.
      // Ask for a complete message for MCP turns. Never repair partial calls
      // or replay a turn after a tool may already have run.
      if (id === 'nyquest' && model === defaults.nyquest.model && options.toolbox) data.stream = false;
      else if (!options.textMcp) data.stream_options = { include_usage: true };
      if (effort) data.reasoning_effort = effort;
    }
  }
  let images;
  try { images = validRequestImages(options.images); } catch (error) { throw new ApiError(error.message); }
  // A Responses request (OpenAI, and Grok with web search) takes OpenAI's picture parts.
  const pictureBytes = withImages(responses ? 'openai' : id, data, images) + withDocuments(id, data, options.documents);
  onStatus?.('Connecting…');
  if (options.toolbox) return runTools({ ...options, pictureBytes }, route, data);
  return request(options, route, data, async (res, signal) => {
    onStatus?.('Receiving reply…');
    return settled(await readAnswer(res, signal, options));
  });
}

module.exports = { defaults, runApi, checkApi, apiEfforts, apiModels, validateTool, showsReasoning, imageType, PROVIDER_TOOLS, GROK_IMAGE_MODEL };
