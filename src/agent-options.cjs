'use strict';
// Assistant options (0.50, platform parity phase 1): per-chat switches for
// features the coding CLIs offer natively. Each switch exists only for the
// assistants that support it, and none widens the chat's access level:
//   web        web search and page reads below Full access (Full access always has them)
//   plan       investigate and propose a plan; the reply runs read only
//   subagents  let the assistant start helper agents; needs Project edits, and Full access for Grok Build
//   memory     the assistant's own cross-session memory (Grok Build)
//   cloud      run each reply in Codex Cloud (0.53), optionally in a saved cloud environment
//              (cloudEnv). Codex Cloud manages its own permissions, web access and model, and
//              its changes stay in the cloud, so the run has no local access at all.
//   askCommands  Antigravity at Full access (0.85): instead of its terminal sandbox, which has
//              no network, each command waits for the user's approval card in Maxwell (over
//              ACP), so an approved command can reach the local network and the internet.
//              It changes how commands are allowed, not what the access level allows.
//   liveSearch Codex (0.85): when web search is on (Web search, or Full access), search the live
//              web with --web-search live instead of Codex's cached results.
//   fast       Codex (0.85): the fast service tier (--service-tier fast) for new and forked
//              threads; it uses the plan's limits faster.
//   brief      Codex (0.88): shorter replies (--verbosity low), on models that support it.
// See docs/PLATFORM-PARITY.md for the flags behind each switch.
function check(ok, message = 'Invalid request.') { if (!ok) throw Error(message); }

const SWITCHES = ['web', 'plan', 'subagents', 'memory', 'cloud', 'askCommands', 'liveSearch', 'fast', 'brief'];
const SUPPORT = {
  codex: ['web', 'liveSearch', 'plan', 'subagents', 'fast', 'brief', 'cloud'],
  claude: ['web', 'plan', 'subagents'],
  antigravity: ['plan', 'askCommands'],
  grok: ['web', 'plan', 'subagents', 'memory'],
  opencode: ['plan']
};
// A saved Codex Cloud environment ID, as shown in Codex Cloud's environment settings.
const CLOUD_ENV = /^[A-Za-z0-9][\w.:-]{0,99}$/;
const PLAN_NOTE = 'Plan mode is on in Maxwell: investigate as needed, then reply with a clear, numbered plan for the request, ' +
  'with the files you would change and how you would check the result. Do not edit files or run commands. ' +
  'The user will turn Plan mode off to carry the plan out.';

// Only known switches, only for this assistant, only true or absent.
function normalize(id, options) {
  const allowed = SUPPORT[id] || [];
  const out = {};
  if (options && typeof options === 'object') for (const key of allowed) if (options[key] === true) out[key] = true;
  if (out.cloud && typeof options.cloudEnv === 'string' && CLOUD_ENV.test(options.cloudEnv)) out.cloudEnv = options.cloudEnv;
  return out;
}
function save(chat, data) {
  check(data && typeof data === 'object' && !Array.isArray(data), 'Choose assistant options.');
  for (const key of Object.keys(data)) {
    if (key === 'cloudEnv') check(typeof data.cloudEnv === 'string' && (data.cloudEnv === '' || CLOUD_ENV.test(data.cloudEnv)), 'Enter a Codex Cloud environment ID, or leave it empty.');
    else check(SWITCHES.includes(key) && typeof data[key] === 'boolean', 'Unknown assistant option.');
  }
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
  // Codex Cloud: nothing runs on this PC, so no local access, flags or tools apply.
  if (o.cloud) return { plan, edits: false, full: false, web: false, subagents: false, memory: false, cloud: true, env: o.cloudEnv || '' };
  edits = edits && !plan;
  full = full && !plan;
  return {
    plan, edits, full,
    web: !!o.web && !full,
    subagents: !!o.subagents && (id === 'grok' ? full : edits),
    memory: !!o.memory,
    ...(id === 'antigravity' && { askCommands: !!o.askCommands && full }),
    ...(id === 'codex' && { liveSearch: !!o.liveSearch && (full || !!o.web), fast: !!o.fast, brief: !!o.brief })
  };
}

// Part of the native session key: a Codex Cloud thread cannot continue on this PC, or the reverse.
const sessionKey = (id, options) => { const o = normalize(id, options); return o.cloud ? ['cloud', o.cloudEnv || ''] : null; };

module.exports = { CLOUD_ENV, sessionKey, SWITCHES, SUPPORT, PLAN_NOTE, normalize, save, effective };
