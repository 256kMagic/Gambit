'use strict';
// Assistant options (0.50, platform parity phase 1): per-chat switches for
// features the coding CLIs offer natively. Each switch exists only for the
// assistants that support it, and none widens the chat's access level:
//   web        web search and page reads below Full access (Full access always has them)
//   plan       investigate and propose a plan; the reply runs read only
//   subagents  let the assistant start helper agents; needs Project edits, and Full access for Grok Build
//   memory     the assistant's own cross-session memory (Grok Build)
// See docs/PLATFORM-PARITY.md for the flags behind each switch.
function check(ok, message = 'Invalid request.') { if (!ok) throw Error(message); }

const SWITCHES = ['web', 'plan', 'subagents', 'memory'];
const SUPPORT = {
  codex: ['web', 'plan', 'subagents'],
  claude: ['web', 'plan', 'subagents'],
  antigravity: ['plan'],
  grok: ['web', 'plan', 'subagents', 'memory']
};
const PLAN_NOTE = 'Plan mode is on in Nyquest Maxwell: investigate as needed, then reply with a clear, numbered plan for the request, ' +
  'with the files you would change and how you would check the result. Do not edit files or run commands. ' +
  'The user will turn Plan mode off to carry the plan out.';

// Only known switches, only for this assistant, only true or absent.
function normalize(id, options) {
  const allowed = SUPPORT[id] || [];
  const out = {};
  if (options && typeof options === 'object') for (const key of allowed) if (options[key] === true) out[key] = true;
  return out;
}
function save(chat, data) {
  check(data && typeof data === 'object' && !Array.isArray(data), 'Choose assistant options.');
  for (const key of Object.keys(data)) check(SWITCHES.includes(key) && typeof data[key] === 'boolean', 'Unknown assistant option.');
  const next = normalize(chat.id, { ...chat.agentOptions, ...data });
  if (Object.keys(next).length) chat.agentOptions = next;
  else delete chat.agentOptions;
  return next;
}
// What the switches do at this access level, after the level's own limits.
// edits and full are the run's effective access; plan turns both off.
function effective(id, options, { edits, full }) {
  const o = normalize(id, options);
  const plan = !!o.plan;
  edits = edits && !plan;
  full = full && !plan;
  return {
    plan, edits, full,
    web: !!o.web && !full,
    subagents: !!o.subagents && (id === 'grok' ? full : edits),
    memory: !!o.memory
  };
}

module.exports = { SWITCHES, SUPPORT, PLAN_NOTE, normalize, save, effective };
