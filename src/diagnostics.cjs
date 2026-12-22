'use strict';

// Memory-only, redacted operational diagnostics ring buffer.
// Never store prompts, replies, API keys, raw stderr, HTTP bodies, file paths or tool arguments.
const MAX_ENTRIES = 100;
const VALID_KINDS = new Set(['send', 'check', 'quota', 'catalog', 'scan', 'mcp', 'media']);
const VALID_OUTCOMES = new Set(['ok', 'error', 'aborted']);
const MODEL_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_.:@/+\-]{0,199}$/;

function classifyFailure(error) {
  if (!error) return 'UNKNOWN';
  if (error.name === 'AbortError') return 'ABORTED';
  if (typeof error.code === 'string' && /^[A-Z0-9_]{2,32}$/.test(error.code)) return error.code;
  if (error.status === 429) return 'RATE_LIMIT';
  if (error.status === 401 || error.status === 403) return 'AUTH';
  if (error.status === 402) return 'BILLING';
  if (error.status === 404) return 'NOT_FOUND';
  if (error.status === 413) return 'PAYLOAD_TOO_LARGE';
  if (error.status >= 500 && error.status < 600) return 'SERVER_ERROR';
  if (error.status >= 400 && error.status < 500) return 'CLIENT_ERROR';
  const msg = String(error.message || '');
  if (/timed? ?out/i.test(msg)) return 'TIMEOUT';
  if (/rate|quota|limit|capacity/i.test(msg)) return 'RATE_LIMIT';
  if (/sign.?in|login|api key|auth/i.test(msg)) return 'AUTH';
  if (/mcp|tool/i.test(msg)) return 'TOOL';
  if (/network|connection|stream|interrupted/i.test(msg)) return 'NETWORK';
  if (/model|effort/i.test(msg)) return 'MODEL';
  return 'ERROR';
}

class Diagnostics {
  constructor(limit = MAX_ENTRIES) {
    this.limit = limit;
    this.entries = [];
    this.seq = 0;
  }
  record({ provider = 'system', kind = 'send', outcome = 'ok', durationMs = 0, httpStatus, code = '', model = '', tokens, mcpCount = 0 }) {
    const entry = {
      id: ++this.seq,
      at: Date.now(),
      provider: typeof provider === 'string' && /^[a-z]{1,24}$/.test(provider) ? provider : 'system',
      kind: VALID_KINDS.has(kind) ? kind : 'send',
      outcome: VALID_OUTCOMES.has(outcome) ? outcome : 'error',
      durationMs: Number.isFinite(durationMs) && durationMs >= 0 ? Math.round(durationMs) : 0,
      ...(Number.isInteger(httpStatus) && httpStatus >= 100 && httpStatus <= 599 ? { httpStatus } : {}),
      ...(typeof code === 'string' && /^[A-Z0-9_]{2,32}$/.test(code) ? { code } : {}),
      ...(typeof model === 'string' && MODEL_PATTERN.test(model) ? { model } : {}),
      ...(tokens && Number.isSafeInteger(tokens.input) && Number.isSafeInteger(tokens.output) ? { tokens: tokens.input + tokens.output } : {}),
      ...(Number.isInteger(mcpCount) && mcpCount > 0 ? { mcpCount } : {})
    };
    this.entries.unshift(entry);
    if (this.entries.length > this.limit) this.entries.length = this.limit;
    return entry;
  }
  list() {
    return this.entries.map(e => ({ ...e }));
  }
  clear() {
    this.entries.length = 0;
  }
}

module.exports = { Diagnostics, classifyFailure };
