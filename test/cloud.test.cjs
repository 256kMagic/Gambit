'use strict';
// Platform parity phase 4 (0.53): Codex Cloud chats and Claude cloud sessions.
// Nothing here reaches a cloud service: CLI launches and replies are simulated.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const childProcess = require('node:child_process');
const agentOptions = require('../src/agent-options.cjs');
const cloud = require('../src/cloud.cjs');
const { invocation, runCli } = require('../src/cli.cjs');

const ID = 'session_01AbCdEfGhJkLmNoPq';

test('Codex Cloud is a Codex option with an optional environment, and runs with no local access', () => {
  const chat = { id: 'codex' };
  assert.deepEqual(agentOptions.save(chat, { cloud: true, cloudEnv: 'env_6b28.prod-1' }), { cloud: true, cloudEnv: 'env_6b28.prod-1' });
  assert.throws(() => agentOptions.save(chat, { cloudEnv: '--config=x' }), /environment ID/);
  assert.throws(() => agentOptions.save(chat, { cloudEnv: 7 }), /environment ID/);
  assert.deepEqual(agentOptions.save(chat, { cloudEnv: '' }), { cloud: true });
  // An environment is kept only with Codex Cloud on.
  assert.deepEqual(agentOptions.normalize('codex', { cloudEnv: 'env_1' }), {});
  assert.deepEqual(agentOptions.normalize('claude', { cloud: true }), {});
  const run = agentOptions.effective('codex', { cloud: true, web: true, subagents: true, cloudEnv: 'env_1' }, { edits: true, full: true });
  assert.deepEqual(run, { plan: false, edits: false, full: false, web: false, subagents: false, memory: false, cloud: true, env: 'env_1' });
  assert.deepEqual(agentOptions.sessionKey('codex', { cloud: true, cloudEnv: 'env_1' }), ['cloud', 'env_1']);
  assert.equal(agentOptions.sessionKey('codex', { web: true }), null);
  assert.equal(agentOptions.sessionKey('claude', { cloud: true }), null);
});

test('Codex Cloud invocation: exec --cloud, environment on start, cloud resume, no local overrides', () => {
  const native = env => agentOptions.effective('codex', { cloud: true, ...(env && { cloudEnv: env }) }, { edits: true, full: true });
  const start = invocation('codex', 'Fix it', 'gpt-5.5', false, 'high', undefined, false, '', { mode: 'new' }, [], [], native('env_1'));
  assert.deepEqual(start.args, ['exec', '--cloud', '--env', 'env_1', '--json', '--ignore-user-config', '--skip-git-repo-check', '--color', 'never', '-']);
  assert.equal(start.input, 'Fix it');
  const plain = invocation('codex', 'Fix it', '', false, '', undefined, false, '', undefined, [], [], native());
  assert.deepEqual(plain.args, ['exec', '--cloud', '--json', '--ignore-user-config', '--skip-git-repo-check', '--color', 'never', '-']);
  const thread = '6b284bf4-a2e8-83ea-a02c-7d6a7b8440ea';
  const again = invocation('codex', 'And the docs', 'gpt-5.5', false, 'high', undefined, false, '', { mode: 'resume', id: thread }, [], [], native('env_1'));
  assert.deepEqual(again.args, ['exec', '--cloud', 'resume', '--json', '--ignore-user-config', '--skip-git-repo-check', thread, '-']);
  // Codex Cloud refuses local sandbox, approval, search, effort and model overrides.
  for (const flag of ['-a', '--sandbox', '--search', '-c', '-m', '--model', '--ephemeral', '--subagents']) {
    assert.ok(!start.args.includes(flag) && !again.args.includes(flag), flag);
  }
  assert.throws(() => invocation('codex', 'x', '', false, '', undefined, false, '', { mode: 'resume', id: thread, fork: true }, [], [], native()), /Invalid session/);
  assert.throws(() => invocation('codex', 'x', '', false, '', undefined, false, '', undefined, [{ mime: 'image/png', data: 'AA==' }], ['C:\\t\\a.png'], native()), /text only/);
});

test('a Codex Cloud run reports its thread and skips the reviewed-tools bridge', async t => {
  t.mock.method(childProcess, 'spawn', (exe, args) => {
    const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), pid: 1, kill() {} });
    child.args = args;
    spawned.push(child);
    child.stdin.on('finish', () => {
      for (const e of [{ type: 'thread.started', thread_id: '6b284c72-f87c-83ea-a838-900bab40c0fb' }, { type: 'turn.started' },
        { type: 'item.completed', item: { id: 'item_0', type: 'agent_message', text: 'OK', phase: 'final_answer' } },
        { type: 'turn.completed', usage: { input_tokens: 0, cached_input_tokens: 0, output_tokens: 0 } }]) child.stdout.write(JSON.stringify(e) + '\n');
      child.stdout.end();
      setImmediate(() => child.emit('close', 0));
    });
    return child;
  });
  const spawned = [];
  const old = process.env.RELAY_CODEX_PATH;
  process.env.RELAY_CODEX_PATH = process.execPath;
  t.after(() => { if (old == null) delete process.env.RELAY_CODEX_PATH; else process.env.RELAY_CODEX_PATH = old; });
  const bridge = { url: 'http://127.0.0.1:1/mcp', token: 'x'.repeat(32), timeout: 60 };
  const reply = await runCli({ id: 'codex', prompt: 'Say OK', cwd: process.cwd(), allowEdits: true, accessLevel: 'full', model: 'gpt-5.5', effort: 'high',
    session: { mode: 'new' }, agentOptions: { cloud: true }, bridge });
  assert.equal(reply.text, 'OK');
  assert.equal(reply.session, '6b284c72-f87c-83ea-a838-900bab40c0fb');
  const args = spawned.at(-1).args;
  assert.deepEqual(args.slice(0, 2), ['exec', '--cloud']);
  assert.ok(!args.some(a => /mcp_servers|gambit/.test(a)), 'no bridge config overrides');
});

test('Claude cloud targets: session IDs, claude.ai/code links and self-hosted environments only', () => {
  assert.deepEqual(cloud.target(' ' + ID + ' '), { kind: 'session', id: ID });
  assert.deepEqual(cloud.target('https://claude.ai/code/' + ID + '?tab=1'), { kind: 'session', id: ID });
  assert.deepEqual(cloud.target('cse_0123456789abcdef'), { kind: 'session', id: 'cse_0123456789abcdef' });
  assert.deepEqual(cloud.target('ccpool_team-1'), { kind: 'environment', id: 'ccpool_team-1' });
  for (const bad of ['', '--dangerously-skip-permissions', 'session_x', 'https://evil.example/code/' + ID, 'http://claude.ai/code/' + ID, 'ccpool_', 7]) {
    assert.throws(() => cloud.target(bad), /session|environment/i, String(bad));
  }
  assert.throws(() => cloud.message('   '), /Write a message/);
  assert.throws(() => cloud.message('x'.repeat(8001)), /under 8,000/);
  // The message follows "--", so a leading dash cannot become a flag.
  assert.deepEqual(cloud.args(cloud.target(ID), '--settings evil'), ['-p', '--output-format', 'json', '--cloud', ID, '--', '--settings evil']);
  assert.deepEqual(cloud.args(cloud.target('ccpool_a'), 'Run tests').slice(3, 5), ['--environment', 'ccpool_a']);
});

test('Claude cloud results: a sent message gives the session link; failures give the reason', () => {
  const t = cloud.target(ID);
  assert.deepEqual(cloud.result(t, JSON.stringify({ ok: true, session_id: ID }) + '\n', '', 0), { sessionId: ID, url: 'https://claude.ai/code/' + ID });
  const started = cloud.result(cloud.target('ccpool_a'), JSON.stringify({ ok: true, session_id: 'cse_0123456789abcdef', url: 'https://claude.ai/code/cse_0123456789abcdef' }), '', 0);
  assert.deepEqual(started, { sessionId: 'cse_0123456789abcdef', url: 'https://claude.ai/code/cse_0123456789abcdef' });
  // Only claude.ai links are kept.
  assert.equal(cloud.result(t, JSON.stringify({ ok: true, session_id: ID, url: 'javascript:alert(1)' }), '', 0).url, 'https://claude.ai/code/' + ID);
  assert.throws(() => cloud.result(t, '{"ok":false,"session_id":"' + ID + '","error":"invalid session ID: must be a cse_… or session_… tagged ID"}', 'Error: failed', 1),
    /^Error: Claude cloud: invalid session ID/);
  assert.throws(() => cloud.result(cloud.target('ccpool_a'), '', 'Error: The selected environment "ccpool_a" requires a git source, but no GitHub remote was detected.\n', 1),
    /requires a git source/);
  assert.throws(() => cloud.result(t, '', '', 1), /not sent/);
});

test('Claude cloud sends through Claude Code and remembers recent sessions', async () => {
  const runs = [];
  const cli = { execute: async o => { runs.push(o); o.onChunk(JSON.stringify({ ok: true, session_id: ID }) + '\n'); return o.finish(0, ''); } };
  const sent = await cloud.send({ cli, cwd: process.cwd(), value: 'https://claude.ai/code/' + ID, text: ' Run the tests ' });
  assert.deepEqual(sent, { sessionId: ID, url: 'https://claude.ai/code/' + ID });
  assert.equal(runs[0].id, 'claude');
  assert.deepEqual(runs[0].args, ['-p', '--output-format', 'json', '--cloud', ID, '--', 'Run the tests']);
  const chat = {};
  for (let i = 0; i < 25; i++) cloud.remember(chat, { sessionId: 'session_' + String(i).padStart(10, '0'), url: cloud.sessionLink('session_' + String(i).padStart(10, '0')) }, i);
  cloud.remember(chat, sent, 99);
  cloud.remember(chat, { sessionId: '' }, 100);
  assert.equal(chat.cloudSessions.length, 20);
  assert.equal(chat.cloudSessions[0].id, ID);
  assert.deepEqual(cloud.valid([...chat.cloudSessions, { id: ID, url: 'file:///c:/x', at: 1 }, null, { id: 'nope', url: '', at: 1 }]).length, 20);
});
