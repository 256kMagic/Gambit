'use strict';

const { setTimeout: wait } = require('node:timers/promises');

// Google Gemini Interactions API, checked 2026-12-12.
// https://ai.google.dev/gemini-api/docs/image-generation
// https://ai.google.dev/gemini-api/docs/music-generation
// https://ai.google.dev/gemini-api/docs/omni
// https://ai.google.dev/gemini-api/docs/interactions#data-storage-retention
// https://ai.google.dev/gemini-api/docs/background-execution
const endpoint = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const models = Object.freeze([
  { id: 'gemini-nano-banana-3', kind: 'image', label: 'Nano Banana 3' },
  { id: 'gemini-nano-banana-2.1', kind: 'image', label: 'Nano Banana 2.1' },
  { id: 'gemini-3-pro-image', kind: 'image', label: 'Nano Banana Pro' },
  { id: 'gemini-3.1-flash-image', kind: 'image', label: 'Nano Banana 2' },
  { id: 'gemini-3.1-flash-lite-image', kind: 'image', label: 'Nano Banana 2 Lite' },
  { id: 'lyria-3.5', kind: 'music', label: 'Lyria 3.5' },
  { id: 'lyria-3-clip-preview', kind: 'music', label: 'Lyria 3 Clip (30 seconds)' },
  { id: 'gemini-omni-1.2-flash', kind: 'video', label: 'Gemini Omni 1.2 Flash' }
].map(Object.freeze));

const maxBytes = 64 * 1024 * 1024;
const maxEncoded = 4 * Math.ceil(maxBytes / 3);
const maxResponse = maxEncoded + 2 * 1024 * 1024;
class MediaError extends Error {}

function payload({ model, prompt, duration, aspectRatio }, kind) {
  if (!kind) throw new MediaError('Choose a supported Google media model.');
  if (typeof prompt !== 'string' || prompt.length > 8000 || !prompt.trim() || prompt.includes('\0')) {
    throw new MediaError('Enter a media prompt of up to 8,000 characters.');
  }
  // Generate one asset inline. Disabling storage avoids creating a reusable
  // interaction in the Google project. Background jobs require storage.
  const data = { model, input: prompt.trim(), store: false, background: false, stream: false };
  if (kind !== 'video' && (duration !== undefined || aspectRatio !== undefined)) {
    throw new MediaError('Duration and aspect ratio settings apply only to video.');
  }
  if (kind === 'image') data.response_format = { type: 'image' };
  if (kind === 'video') {
    const format = { type: 'video' };
    if (duration !== undefined) {
      if (!Number.isInteger(duration) || duration < 3 || duration > 15) {
        throw new MediaError('Choose a whole number from 3 to 15 seconds.');
      }
      format.duration = duration + 's';
    }
    if (aspectRatio !== undefined) {
      if (!['16:9', '9:16'].includes(aspectRatio)) throw new MediaError('Choose 16:9 or 9:16 for video.');
      format.aspect_ratio = aspectRatio;
    }
    data.response_format = format;
  }
  // Both Lyria models return MP3 by default, interleaved with lyrics and text.
  return data;
}

function failure(status) {
  const message = {
    400: 'Google rejected the request. Check the prompt, settings and Gemini API key.',
    401: 'Google rejected the Gemini API key.',
    403: 'Check Gemini API access, billing and model availability for this account.',
    404: 'Google could not find this model or media job. Check model access.',
    429: 'Google reported a rate or quota limit. Check usage before trying again.'
  }[status] || 'Google could not complete the media request. Check usage before trying again.';
  return Object.assign(new MediaError(message), { status });
}

async function readResponse(res, signal) {
  const tooLarge = Number(res.headers.get('content-length')) > maxResponse;
  if (res.redirected || !res.ok || tooLarge) {
    await res.body?.cancel().catch(() => {});
    if (res.redirected) throw new MediaError('Google media redirects are blocked.');
    if (!res.ok) throw failure(res.status);
    throw new MediaError('Google returned too much data. The file limit is 64 MiB.');
  }
  // Bound the decoded HTTP body even with compression or no Content-Length.
  const decoder = new TextDecoder();
  let source = '', size = 0;
  if (!res.body) throw new MediaError('Google returned an empty response.');
  for await (const chunk of res.body) {
    signal.throwIfAborted();
    size += chunk.byteLength;
    if (size > maxResponse) throw new MediaError('Google returned too much data. The file limit is 64 MiB.');
    source += decoder.decode(chunk, { stream: true });
  }
  signal.throwIfAborted();
  try { return JSON.parse(source + decoder.decode()); }
  catch { throw new MediaError('Google returned an unreadable media response. Check usage before retrying.'); }
}

// Never use a provider-supplied name, extension or download URL. Also check
// the file signature before allowing a binary attachment through to Windows.
function formatOf(bytes, kind) {
  if (kind === 'image') {
    if (bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return ['png', 'image/png'];
    if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return ['jpg', 'image/jpeg', 'image/jpg'];
  } else if (kind === 'video') {
    if (bytes.toString('latin1', 4, 8) === 'ftyp') return ['mp4', 'video/mp4'];
  } else if (kind === 'music') {
    if (bytes.toString('latin1', 0, 3) === 'ID3' || (bytes[0] === 255 && (bytes[1] & 0xe6) === 0xe2)) {
      return ['mp3', 'audio/mpeg', 'audio/mp3'];
    }
  }
  return [];
}

function extract(item, kind) {
  if (item?.status === 'cancelled') throw new MediaError('Google cancelled the generation.');
  if (item?.status !== 'completed' || item.errors?.length) {
    if (Array.isArray(item?.errors) && item.errors.some(e =>
      e?.code === 429 || e?.code === 'RESOURCE_EXHAUSTED' || e?.status === 'RESOURCE_EXHAUSTED')) throw failure(429);
    throw new MediaError('Google did not complete the generation. Check the prompt and usage before retrying.');
  }
  const type = kind === 'music' ? 'audio' : kind;
  let result;
  // Match the SDK's last-output behavior. Ignore input, thoughts and text.
  for (const step of Array.isArray(item.steps) ? item.steps : []) {
    if (step?.type !== 'model_output' || !Array.isArray(step.content)) continue;
    for (const part of step.content) if (part?.type === type) result = part;
  }
  const data = result?.data;
  if (typeof data !== 'string' || !data) {
    throw new MediaError('Google returned no inline media. Review the prompt and check usage before retrying.');
  }
  if (data.length > maxEncoded || Buffer.byteLength(data, 'base64') > maxBytes) {
    throw new MediaError('The generated file exceeds 64 MiB.');
  }
  if (data.length % 4 === 1 || (data.length % 4 && data.endsWith('=')) || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
    throw new MediaError('Google returned invalid media data.');
  }
  const bytes = Buffer.from(data, 'base64');
  const [ext, ...mimes] = formatOf(bytes, kind);
  if (!ext || (result.mime_type != null && !mimes.includes(result.mime_type))) {
    throw new MediaError('Google returned an unexpected file format.');
  }
  return { bytes, ext, mime: mimes[0] };
}

async function generate({ model, prompt, key, signal, fetchImpl = globalThis.fetch, duration, aspectRatio } = {}) {
  const kind = models.find(m => m.id === model)?.kind;
  const body = payload({ model, prompt, duration, aspectRatio }, kind);
  if (typeof key !== 'string' || !/^[!-~]{1,1024}$/.test(key)) throw new MediaError('Enter a valid Gemini API key.');
  const limit = AbortSignal.timeout(10 * 60_000);
  const abort = signal ? AbortSignal.any([signal, limit]) : limit;
  const headers = { 'x-goog-api-key': key, 'Api-Revision': '2026-05-20', 'Content-Type': 'application/json' };
  async function request(id) {
    abort.throwIfAborted();
    const url = id ? endpoint + '/' + id : endpoint;
    const res = await fetchImpl(url, {
      method: id ? 'GET' : 'POST', headers, signal: abort, credentials: 'omit', redirect: 'error',
      body: id ? undefined : JSON.stringify(body)
    });
    return readResponse(res, abort);
  }
  try {
    // Never retry a billable POST. Only poll if Google actually returns a
    // pending interaction, and keep GETs on its original, fixed endpoint.
    let item = await request();
    const id = item?.id;
    for (let polls = 0; item?.status === 'in_progress'; polls++) {
      if (typeof id !== 'string' || !/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,1023}$/.test(id) || id.includes(key)) {
        throw new MediaError('Google returned an invalid media job identifier.');
      }
      if (polls) await wait(5000, undefined, { signal: abort });
      item = await request(id);
      if (item?.id !== id) throw new MediaError('The media job identifier changed unexpectedly.');
    }
    abort.throwIfAborted();
    return extract(item, kind);
  } catch (error) {
    if (limit.aborted || (signal?.aborted && signal.reason?.name === 'TimeoutError')) {
      throw new MediaError('Media generation timed out. Check usage before retrying.');
    }
    if (signal?.aborted) throw new DOMException('Stopped waiting for Google media.', 'AbortError');
    if (error instanceof MediaError) throw error;
    // SDK, fetch, abort and HTTP errors may echo input, response or credentials.
    throw new MediaError('Could not reach Google or read the result. Check usage before retrying.');
  }
}

module.exports = { models, generate };
