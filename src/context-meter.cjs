'use strict';
// How full an assistant's context is after a reply (0.90), shown under the message
// box as the Claude and Codex apps do. Only numbers the assistant reports count:
//   Codex        its session file's last token_count: last_token_usage and
//                model_context_window (the same numbers the Codex app shows)
//   Claude Code  the last top-level message's usage (input, cache reads and writes,
//                output) against the model's context window
//   ACP agents   a usage_update { used, size } when Antigravity or OpenCode sends one
// A turn's summed usage is not used: an agent's tool loop counts its context many times.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const MAX_WINDOW = 10_000_000;
const count = n => Number.isSafeInteger(n) && n >= 0;
// { used, size } in tokens, or undefined.
function valid(context) {
  if (!context || typeof context !== 'object') return undefined;
  const { used, size } = context;
  if (!count(used) || !count(size) || used < 1 || size < 1000 || size > MAX_WINDOW) return undefined;
  return { used: Math.min(used, size), size };
}

// Codex keeps a session in ~/.codex/sessions/YYYY/MM/DD/rollout-…-<thread id>.jsonl.
// Look in the last two weeks of folders, newest first, and read only the end of the file.
const THREAD = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function codexFile(threadId, { home = os.homedir(), env = process.env, now = Date.now() } = {}) {
  if (!THREAD.test(String(threadId || ''))) return '';
  const root = path.join(env.CODEX_HOME || path.join(home, '.codex'), 'sessions');
  const suffix = '-' + threadId.toLowerCase() + '.jsonl';
  for (let d = 0; d < 14; d++) {
    const day = new Date(now - d * 86400000);
    const dir = path.join(root, String(day.getFullYear()), String(day.getMonth() + 1).padStart(2, '0'), String(day.getDate()).padStart(2, '0'));
    let names;
    try { names = fs.readdirSync(dir); } catch { continue; }
    const hit = names.find(n => n.toLowerCase().endsWith(suffix) && n.startsWith('rollout-'));
    if (hit) return path.join(dir, hit);
  }
  return '';
}
function tail(file, bytes = 1 << 20) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size, start = Math.max(0, size - bytes), buffer = Buffer.alloc(size - start);
    fs.readSync(fd, buffer, 0, buffer.length, start);
    return buffer.toString('utf8');
  } catch { return ''; } finally { if (fd !== undefined) fs.closeSync(fd); }
}
function codexContext(threadId, options) {
  const file = codexFile(threadId, options);
  if (!file) return undefined;
  const lines = tail(file).split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes('"token_count"')) continue;
    let e;
    try { e = JSON.parse(lines[i]); } catch { continue; }
    const info = e?.payload?.type === 'token_count' ? e.payload.info : null;
    const last = info?.last_token_usage;
    if (!last) continue;
    return valid({ used: count(last.total_tokens) ? last.total_tokens : (last.input_tokens || 0) + (last.output_tokens || 0), size: info.model_context_window });
  }
  return undefined;
}

// Claude Code: one message's usage is what the model held for that call.
function claudeUsed(usage) {
  if (!usage || typeof usage !== 'object') return 0;
  const n = k => count(usage[k]) ? usage[k] : 0;
  return n('input_tokens') + n('cache_creation_input_tokens') + n('cache_read_input_tokens') + n('output_tokens');
}
// The window Claude Code reports for the model, else 1M for a [1m] model and 200k otherwise.
function claudeWindow(model, modelUsage) {
  const reported = modelUsage && typeof modelUsage === 'object' ? modelUsage[model]?.contextWindow : undefined;
  if (count(reported) && reported >= 1000) return reported;
  return /\[1m\]|-1m\b/i.test(String(model || '')) ? 1_000_000 : 200_000;
}

module.exports = { valid, codexFile, codexContext, claudeUsed, claudeWindow };
