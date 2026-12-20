'use strict';
// Continue on another assistant (0.34). Off until the user lists fallbacks in
// Settings. When a reply is refused for a usage, rate or credit limit and
// nothing ran (no file changes, no tool calls), Nyquest Maxwell sends the same request
// in the same chat to the next assistant in the list that is set up, not near
// its own limit, and allowed to spend. Each assistant is tried at most once.
const { agents, labels, providers } = require('./core.cjs');
const { classifyFailure } = require('./diagnostics.cjs');
const costs = require('./costs.cjs');

const MAX = 3;

function check(ok, message) { if (!ok) throw Error(message); }

function order(prefs) {
  const list = prefs?.fallback;
  return Array.isArray(list) ? list.filter(id => providers.includes(id)).slice(0, MAX) : [];
}
function checkOrder(list) {
  check(Array.isArray(list) && list.length <= MAX && list.every(id => providers.includes(id)) && new Set(list).size === list.length,
    'Choose up to three different assistants to continue with.');
  return [...list];
}

// A refusal for limits, before the assistant did anything.
function limitHit(error) {
  if (!error || error.name === 'AbortError') return false;
  if (error.status === 429 || error.status === 402) return true;
  return ['RATE_LIMIT', 'BILLING', 'QUOTA'].includes(classifyFailure(error));
}

function pick(host, chat, tried) {
  const db = host.db, { connections, usage } = host.view();
  for (const id of order(db.prefs)) {
    if (tried.includes(id) || id === chat.id) continue;
    if (!connections[id]?.available || host.sessions[id] === false) continue;
    // A project chat keeps its project tools only where the assistant has them.
    if (chat.folder && !agents.includes(id) && db.prefs.apiProjectTools === false) continue;
    if (usage[id]?.warning) continue;
    try { costs.guard(db, id); } catch { continue; }
    return id;
  }
  return '';
}

function note(turn) {
  const s = turn?.switchedFrom;
  return s ? 'Continued on ' + labels[turn.id] + ' because ' + labels[s.id] + ' reached a limit.' : '';
}

module.exports = { order, checkOrder, limitHit, pick, note, MAX };
