'use strict';
// 0.50 · platform parity phase 1: Assistant options for the coding CLIs.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const options = require('../src/agent-options.cjs');
const { invocation } = require('../src/cli.cjs');

const run = (id, opts, level = 'read', extra = {}) => {
  const edits = level !== 'read', full = level === 'full';
  const native = options.effective(id, opts, { edits, full });
  const r = invocation(id, 'Do it', '', native.edits, '', id === 'antigravity' ? 'project' : undefined, native.full, '', extra.session, [], [], native);
  return { ...r, native, flags: r.args.join(' ') };
};
const value = (args, flag) => args[args.indexOf(flag) + 1];

test('only known switches for each assistant are kept, and only as true', () => {
  assert.deepEqual(options.normalize('codex', { web: true, plan: false, memory: true, junk: true }), { web: true });
  assert.deepEqual(options.normalize('antigravity', { web: true, plan: true }), { plan: true });
  assert.deepEqual(options.normalize('grok', { memory: true, subagents: true }), { memory: true, subagents: true });
  assert.deepEqual(options.normalize('openai', { web: true }), {});
  assert.deepEqual(options.normalize('claude', null), {});
  const chat = { id: 'claude' };
  assert.deepEqual(options.save(chat, { plan: true }), { plan: true });
  assert.deepEqual(options.save(chat, { web: true }), { plan: true, web: true });
  options.save(chat, { plan: false, web: false });
  assert.equal(chat.agentOptions, undefined);
  for (const bad of [null, [], { plan: 'yes' }, { root: true }]) assert.throws(() => options.save(chat, bad));
});

test('no switch widens access, and Plan mode narrows it to read only', () => {
  assert.deepEqual(options.effective('claude', { plan: true, web: true }, { edits: true, full: true }),
    { plan: true, edits: false, full: false, web: true, subagents: false, memory: false });
  assert.equal(options.effective('codex', { subagents: true }, { edits: false, full: false }).subagents, false);
  assert.equal(options.effective('codex', { subagents: true }, { edits: true, full: false }).subagents, true);
  assert.equal(options.effective('grok', { subagents: true }, { edits: true, full: false }).subagents, false, 'Grok needs Full access');
  assert.equal(options.effective('grok', { subagents: true }, { edits: true, full: true }).subagents, true);
  assert.equal(options.effective('claude', { web: true }, { edits: true, full: true }).web, false, 'Full access already has the web');
});

test('Codex: web search, subagents and plan mode', () => {
  assert.ok(!run('codex', {}).args.includes('--search'));
  const web = run('codex', { web: true });
  assert.equal(web.args[0], '--search');
  assert.equal(value(web.args, '--sandbox'), 'read-only');
  assert.ok(!web.flags.includes('network_access'), 'web search does not open the sandbox network');
  const sub = run('codex', { subagents: true }, 'edit', { session: { mode: 'new' } });
  assert.ok(sub.args.includes('--subagents'));
  assert.equal(value(sub.args, '--sandbox'), 'workspace-write');
  assert.ok(!run('codex', { subagents: true }, 'read').args.includes('--subagents'));
  const plan = run('codex', { plan: true }, 'full');
  assert.equal(value(plan.args, '--sandbox'), 'read-only');
  assert.ok(!plan.args.includes('--search'));
});

test('Claude Code: web tools, the Agent tool and plan mode', () => {
  const tools = r => value(r.args, '--tools');
  assert.equal(tools(run('claude', {})), 'Read,Glob,Grep');
  assert.equal(tools(run('claude', { web: true })), 'Read,Glob,Grep,WebSearch,WebFetch');
  assert.equal(tools(run('claude', { subagents: true }, 'edit')), 'Read,Glob,Grep,Edit,Write,Agent');
  assert.equal(tools(run('claude', { subagents: true }, 'full')), 'Read,Glob,Grep,Edit,Write,Bash,PowerShell,WebSearch,WebFetch,Agent');
  const plan = run('claude', { plan: true, web: true }, 'full');
  assert.equal(tools(plan), 'Read,Glob,Grep,WebSearch,WebFetch');
  assert.equal(value(plan.args, '--permission-mode'), 'dontAsk');
  assert.ok(plan.args.includes('--restricted'));
});

test('Grok Build: web search, subagents, memory and plan mode', () => {
  const base = run('grok', {});
  for (const flag of ['--no-subagents', '--no-memory', '--disable-web-search']) assert.ok(base.args.includes(flag), flag);
  const web = run('grok', { web: true });
  assert.equal(value(web.args, '--tools'), 'read_file,grep,list_dir,web_search,web_fetch');
  assert.ok(!web.args.includes('--disable-web-search'));
  const denied = web.args.flatMap((a, i) => a === '--deny' ? [web.args[i + 1]] : []);
  const allowed = web.args.flatMap((a, i) => a === '--allow' ? [web.args[i + 1]] : []);
  assert.deepEqual(denied, ['MCPTool', 'Task', 'Bash', 'Edit', 'Write']);
  assert.deepEqual(allowed, ['WebSearch', 'WebFetch']);
  assert.match(web.input, /You can search the web and read web pages/);
  const full = run('grok', { subagents: true, memory: true }, 'full');
  assert.ok(!full.args.includes('--no-subagents') && !full.args.includes('--no-memory'));
  assert.ok(full.args.includes('--memory-flush'), 'Grok memory waits for capture (0.88)');
  assert.ok(!base.args.includes('--memory-flush'));
  assert.ok(!full.args.flatMap((a, i) => a === '--deny' ? [full.args[i + 1]] : []).includes('Task'));
  assert.ok(run('grok', { subagents: true }, 'edit').args.includes('--no-subagents'));
  const plan = run('grok', { plan: true }, 'full');
  assert.equal(value(plan.args, '--tools'), 'read_file,grep,list_dir');
});

test('Antigravity: plan mode uses its own plan mode', () => {
  assert.equal(value(run('antigravity', {}, 'edit').args, '--mode'), 'accept-edits');
  assert.equal(value(run('antigravity', { plan: true }, 'edit').args, '--mode'), 'plan');
});

test('Codex (0.85): live web search when search is on, and the fast tier for new threads and forks', () => {
  assert.deepEqual(options.normalize('codex', { liveSearch: true, fast: true }), { liveSearch: true, fast: true });
  assert.deepEqual(options.normalize('claude', { liveSearch: true, fast: true }), {}, 'Codex only');
  assert.equal(options.effective('codex', { liveSearch: true }, { edits: false, full: false }).liveSearch, false, 'needs web search on');
  const live = run('codex', { web: true, liveSearch: true });
  assert.ok(!live.args.includes('--search'));
  assert.equal(value(live.args, '--web-search'), 'live');
  assert.ok(live.args.indexOf('--web-search') > live.args.indexOf('exec'), 'an exec flag');
  assert.equal(value(run('codex', { liveSearch: true }, 'full').args, '--web-search'), 'live');
  assert.ok(run('codex', { web: true }).args.includes('--search'), 'cached search stays the default');
  assert.equal(value(run('codex', { fast: true }).args, '--service-tier'), 'fast');
  assert.ok(!run('codex', { fast: true }, 'read', { session: { mode: 'resume', id: '019a0000-0000-7000-8000-000000000000' } }).args.includes('--service-tier'), 'resume keeps the thread tier');
  assert.equal(value(run('codex', { fast: true }, 'read', { session: { mode: 'resume', id: '019a0000-0000-7000-8000-000000000000', fork: true } }).args, '--service-tier'), 'fast');
  assert.ok(!run('codex', { fast: true, liveSearch: true, web: true, cloud: true }).args.includes('--service-tier'), 'never in Codex Cloud');
  assert.ok(!run('codex', { fast: true, liveSearch: true, web: true, cloud: true }).args.includes('--web-search'));
});

test('Codex (0.88): Short replies ask for low verbosity on new, resumed and forked threads, never in the cloud', () => {
  assert.deepEqual(options.normalize('codex', { brief: true }), { brief: true });
  assert.deepEqual(options.normalize('claude', { brief: true }), {}, 'Codex only');
  const fresh = run('codex', { brief: true });
  assert.equal(value(fresh.args, '--verbosity'), 'low');
  assert.ok(fresh.args.indexOf('--verbosity') > fresh.args.indexOf('exec'), 'an exec flag');
  const id = '019a0000-0000-7000-8000-000000000000';
  assert.equal(value(run('codex', { brief: true }, 'read', { session: { mode: 'resume', id } }).args, '--verbosity'), 'low');
  assert.equal(value(run('codex', { brief: true }, 'read', { session: { mode: 'resume', id, fork: true } }).args, '--verbosity'), 'low');
  assert.ok(!run('codex', { brief: true, cloud: true }).args.includes('--verbosity'));
  assert.ok(!run('codex', {}).args.includes('--verbosity'));
});
