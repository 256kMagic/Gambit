'use strict';
// Claude cloud sessions (0.53, platform parity phase 4). Claude Code starts a new
// cloud session only in its own terminal, but headless it can send a message to an
// existing one (-p --cloud <session>) or start one on a self-hosted environment
// (-p --environment ccpool_…, which needs a GitHub remote on the project). Either
// way it answers with one JSON object and the work goes on at claude.ai/code.
// Codex Cloud runs through the normal chat instead (Assistant options, cli.cjs).
function check(ok, message = 'Invalid request.') { if (!ok) throw Error(message); }

const SESSION = /^(?:session|cse)_[A-Za-z0-9]{8,100}$/;
const ENVIRONMENT = /^ccpool_[A-Za-z0-9_-]{1,100}$/;
const LINK = /^https:\/\/claude\.ai\/code\/((?:session|cse)_[A-Za-z0-9]{8,100})(?:[/?#][^\s]*)?$/;
const URL_OK = /^https:\/\/claude\.ai\/[^\s"'<>]*$/;
const MAX_MESSAGE = 8000;
const KEEP = 20;

function target(value) {
  check(typeof value === 'string', 'Enter a Claude cloud session.');
  let v = value.trim();
  const link = LINK.exec(v);
  if (link) v = link[1];
  if (SESSION.test(v)) return { kind: 'session', id: v };
  if (ENVIRONMENT.test(v)) return { kind: 'environment', id: v };
  throw Error('Enter a Claude cloud session ID or claude.ai/code link, or a self-hosted environment ID (ccpool_…).');
}
function message(value) {
  check(typeof value === 'string' && value.trim(), 'Write a message for the cloud session.');
  check(value.length <= MAX_MESSAGE && !value.includes('\0'), 'Keep the message under ' + MAX_MESSAGE.toLocaleString('en-US') + ' characters.');
  return value.trim();
}
// The message follows "--", so text starting with a dash stays a message.
function args(t, text) {
  return ['-p', '--output-format', 'json', t.kind === 'session' ? '--cloud' : '--environment', t.id, '--', text];
}
const sessionLink = id => SESSION.test(id) ? 'https://claude.ai/code/' + id : '';
function clean(text) {
  return String(text || '').replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').replace(/^Error:\s*/i, '').trim().slice(0, 400);
}
// stdout holds one JSON object; stderr repeats any error as text.
function result(t, stdout, stderr, code) {
  let reply = null;
  for (const line of String(stdout).split(/\r?\n/).reverse()) {
    try { const j = JSON.parse(line); if (j && typeof j === 'object' && 'ok' in j) { reply = j; break; } } catch {}
  }
  if (reply?.ok === true && code === 0) {
    const id = typeof reply.session_id === 'string' && SESSION.test(reply.session_id) ? reply.session_id : t.kind === 'session' ? t.id : '';
    const url = typeof reply.url === 'string' && URL_OK.test(reply.url) ? reply.url : sessionLink(id);
    return { sessionId: id, url };
  }
  throw Error('Claude cloud: ' + (clean(reply?.error) || clean(stderr) || 'the message was not sent. Check that you are signed in to Claude Code.'));
}
// Drops damaged entries from a loaded profile.
function valid(list) {
  return (Array.isArray(list) ? list : []).filter(s => s && typeof s.id === 'string' && SESSION.test(s.id) && typeof s.url === 'string' && URL_OK.test(s.url))
    .filter(s => Number.isFinite(s.at)).slice(0, KEEP).map(({ id, url, at }) => ({ id, url, at }));
}
// Recent cloud sessions on the chat, newest first, for the dialog to offer again.
function remember(chat, entry, now = Date.now()) {
  if (!entry.sessionId) return;
  const list = (Array.isArray(chat.cloudSessions) ? chat.cloudSessions : []).filter(s => s.id !== entry.sessionId);
  chat.cloudSessions = [{ id: entry.sessionId, url: entry.url, at: now }, ...list].slice(0, KEEP);
}

async function send({ cli, cwd, signal, value, text }) {
  const t = target(value);
  const body = message(text);
  let out = '';
  return cli.execute({
    id: 'claude', cwd, signal, timeout: 120_000, args: args(t, body), input: '',
    onChunk: chunk => { out = (out + chunk).slice(-65536); return false; },
    finish: (code, stderr) => result(t, out, stderr, code)
  });
}

module.exports = { SESSION, ENVIRONMENT, valid, target, message, args, result, remember, sessionLink, send };
