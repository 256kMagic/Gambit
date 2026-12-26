'use strict';
// Platform parity phase 5 (0.54): Antigravity over the Agent Client Protocol.
// A scripted in-process ACP agent stands in for `agy acp`; nothing reaches Antigravity.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const childProcess = require('node:child_process');
const path = require('node:path');
const acp = require('../src/acp.cjs');
const { runCli } = require('../src/cli.cjs');

const cwd = process.cwd();
const FORKED = '9be4129c-7ed8-4781-8624-c1b98862c951', MISSING = '0ae4129c-7ed8-4781-8624-c1b98862c951';
const outside = path.resolve(cwd, '..', 'elsewhere', 'x.txt');
const OPTIONS = [{ optionId: 'always', name: 'Always', kind: 'allow_always' }, { optionId: 'allow', name: 'Allow', kind: 'allow_once' }, { optionId: 'deny', name: 'Deny', kind: 'reject_once' }];

test('permission policy: commands go to the user, files stay in the project, the rest is refused', async () => {
  const asked = [];
  const approve = async c => { asked.push(c); return c.command === 'npm test'; };
  const ask = (toolCall, options = OPTIONS) => acp.decide({ sessionId: 's', toolCall, options }, cwd, approve);
  const command = await ask({ kind: 'execute', title: 'npm test', rawInput: { CommandLine: 'npm test', toolSummary: 'Run the tests' } });
  assert.deepEqual(command.outcome, { outcome: 'selected', optionId: 'allow' });
  assert.deepEqual(asked, [{ command: 'npm test', reason: 'Run the tests' }]);
  assert.deepEqual((await ask({ kind: 'execute', rawInput: { command: 'del x' } })).outcome, { outcome: 'selected', optionId: 'deny' });
  // A command set to run in another folder is refused without a card.
  asked.length = 0;
  assert.deepEqual((await ask({ kind: 'execute', rawInput: { CommandLine: 'npm test', Cwd: path.dirname(outside) } })).outcome.optionId, 'deny');
  assert.deepEqual(asked, []);
  const inProject = path.join(cwd, 'src', 'a.js');
  assert.equal((await ask({ kind: 'edit', locations: [{ path: inProject }] })).outcome.optionId, 'allow');
  assert.equal((await ask({ kind: 'edit', locations: [{ path: '/' + inProject.replace(/\\/g, '/') }] })).outcome.optionId, 'allow');
  assert.equal((await ask({ kind: 'edit', locations: [{ path: outside }] })).outcome.optionId, 'deny');
  assert.equal((await ask({ kind: 'delete', rawInput: { Path: inProject, Target: outside } })).outcome.optionId, 'deny');
  assert.equal((await ask({ kind: 'edit' })).outcome.optionId, 'deny', 'an edit must say where');
  assert.equal((await ask({ kind: 'read', locations: [{ path: outside }] })).outcome.optionId, 'deny');
  assert.equal((await ask({ kind: 'search' })).outcome.optionId, 'allow');
  assert.equal((await ask({ kind: 'fetch', name: 'read_url' })).outcome.optionId, 'allow');
  assert.equal((await ask({ kind: 'fetch', name: 'execute_url' })).outcome.optionId, 'deny');
  assert.equal((await ask({ kind: 'other', name: 'mcp_github_create_issue' })).outcome.optionId, 'deny');
  assert.equal((await ask({ kind: 'switch_mode' })).outcome.optionId, 'deny');
  // Never "always"; with no matching option the request is cancelled.
  assert.deepEqual((await ask({ kind: 'execute', rawInput: { CommandLine: 'npm test' } }, [OPTIONS[0]])).outcome, { outcome: 'cancelled' });
  assert.equal(acp.inside(cwd, 'file:///' + inProject.replace(/\\/g, '/')), true);
  assert.equal(acp.inside(cwd, '..\\x'), false);
  assert.equal(acp.inside(cwd, 7), false);
});

// A scripted ACP agent. scenario(prompt, api) drives one prompt turn.
function installAgent(t, scenario, { resumeFails = false, capabilities = {} } = {}) {
  // Both ACP agents point at a stand-in, so no test needs the real CLIs (CI has neither).
  for (const key of ['RELAY_AGY_PATH', 'RELAY_OPENCODE_PATH']) {
    const old = process.env[key];
    process.env[key] = process.execPath;
    t.after(() => { if (old == null) delete process.env[key]; else process.env[key] = old; });
  }
  const log = [];
  t.mock.method(childProcess, 'spawn', (exe, args, options) => {
    const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), pid: 4242, exitCode: null, kill() {} });
    if (path.basename(exe).toLowerCase() === 'taskkill.exe') { setImmediate(() => child.emit('exit', 0)); return child; }
    log.push({ spawn: args, cwd: options.cwd, shell: options.shell });
    const send = m => child.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
    const waiting = new Map();
    let next = 1000, cancelled = null, sid = 'sess-1';
    const api = {
      update: update => send({ method: 'session/update', params: { sessionId: sid, update } }),
      say: text => api.update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } }),
      permission: toolCall => new Promise(resolve => { const id = ++next; waiting.set(id, resolve); send({ id, method: 'session/request_permission', params: { sessionId: sid, toolCall, options: OPTIONS.slice(1) } }); }),
      cancelled: () => new Promise(resolve => { cancelled = resolve; })
    };
    let buffer = '';
    child.stdin.setEncoding('utf8').on('data', async chunk => {
      buffer += chunk;
      let n;
      while ((n = buffer.indexOf('\n')) >= 0) {
        const m = JSON.parse(buffer.slice(0, n));
        buffer = buffer.slice(n + 1);
        log.push({ method: m.method, params: m.params, result: m.result });
        if (m.method === undefined) { waiting.get(m.id)?.(m.result); continue; }
        if (m.method === 'session/cancel') { cancelled?.(); continue; }
        const reply = result => send({ id: m.id, result });
        if (m.method === 'initialize') reply({ protocolVersion: 1, agentCapabilities: { loadSession: true, ...capabilities } });
        else if (m.method === 'session/new') reply({ sessionId: 'sess-1' });
        else if (m.method === 'session/resume') resumeFails ? send({ id: m.id, error: { code: -32002, message: 'session not found' } }) : (sid = m.params.sessionId, reply({}));
        else if (m.method === 'session/fork') m.params.sessionId === MISSING ? send({ id: m.id, error: { code: -32002, message: 'Session not found' } }) : (sid = FORKED, reply({ sessionId: FORKED }));
        else if (m.method === 'session/set_mode' || m.method === 'session/set_model' || m.method === 'session/set_config_option') reply({});
        else if (m.method === 'session/prompt') scenario(m.params.prompt.find(p => p.type === 'text').text, api, m.params.prompt).then(reply);
      }
    });
    return child;
  });
  return log;
}

test('an approved command runs and the reply, session, usage and activity come back', async t => {
  const log = installAgent(t, async (prompt, api) => {
    assert.match(prompt, /^Maxwell access for this reply/);
    assert.match(prompt, /Run the tests$/);
    api.update({ sessionUpdate: 'tool_call', toolCallId: 'c1', kind: 'execute', title: 'npm test', status: 'pending', rawInput: { CommandLine: 'npm test' } });
    const answer = await api.permission({ toolCallId: 'c1', kind: 'execute', title: 'npm test', rawInput: { CommandLine: 'npm test' } });
    assert.deepEqual(answer, { outcome: { outcome: 'selected', optionId: 'allow' } });
    api.update({ sessionUpdate: 'tool_call_update', toolCallId: 'c1', status: 'completed' });
    api.update({ sessionUpdate: 'tool_call', toolCallId: 'c2', kind: 'edit', title: 'Edit', status: 'completed', locations: [{ path: path.join(cwd, 'src', 'a.js') }] });
    api.say('All 3 tests ');
    api.say('pass.');
    return { stopReason: 'end_turn', usage: { inputTokens: 120, outputTokens: 7, cachedReadTokens: 100 } };
  });
  const asked = [], deltas = [];
  const reply = await runCli({ id: 'antigravity', prompt: 'Run the tests', cwd, model: 'gemini-x-high', accessLevel: 'edit', allowEdits: true, chatAccess: 'project',
    session: { mode: 'new' }, approveCommand: async c => { asked.push(c.command); return true; }, onDelta: d => deltas.push(d) });
  assert.equal(reply.text, 'All 3 tests pass.');
  assert.equal(deltas.join(''), 'All 3 tests pass.');
  assert.equal(reply.session, 'sess-1');
  assert.equal(reply.model, 'gemini-x-high');
  assert.deepEqual(reply.usage, { input: 120, output: 7, cached: 100 });
  assert.deepEqual(reply.activity, { edits: 1, commands: 1, reads: 0, searches: 0, files: ['src/a.js'] });
  assert.deepEqual(asked, ['npm test']);
  assert.deepEqual(log[0], { spawn: ['acp'], cwd, shell: false });
  const methods = log.map(l => l.method).filter(Boolean);
  assert.deepEqual(methods, ['initialize', 'session/new', 'session/set_mode', 'session/set_model', 'session/prompt']);
  assert.equal(log.find(l => l.method === 'initialize').params.clientCapabilities.terminal, false);
  assert.deepEqual(log.find(l => l.method === 'session/new').params, { cwd, mcpServers: [] });
  assert.equal(log.find(l => l.method === 'session/set_mode').params.modeId, 'default');
});

test('a declined command is noted, and a silent stop after it still gives a reply', async t => {
  installAgent(t, async (prompt, api) => {
    const answer = await api.permission({ toolCallId: 'c1', kind: 'execute', title: 'rm -rf build', rawInput: { CommandLine: 'rm -rf build' } });
    assert.deepEqual(answer, { outcome: { outcome: 'selected', optionId: 'deny' } });
    return { stopReason: 'end_turn' };
  });
  const reply = await runCli({ id: 'antigravity', prompt: 'Clean up', cwd, accessLevel: 'edit', allowEdits: true, approveCommand: async () => false });
  assert.equal(reply.text, 'Antigravity stopped after you declined `rm -rf build`.');
});

test('a resumed session continues; a missing one asks for the full transcript', async t => {
  const log = installAgent(t, async (prompt, api) => { api.say('PELICAN'); return { stopReason: 'end_turn' }; });
  const id = '7ae4129c-7ed8-4781-8624-c1b98862c951';
  const reply = await runCli({ id: 'antigravity', prompt: 'Which word?', cwd, accessLevel: 'edit', allowEdits: true, session: { mode: 'resume', id }, approveCommand: async () => true });
  assert.equal(reply.text, 'PELICAN');
  assert.deepEqual(log.find(l => l.method === 'session/resume').params, { sessionId: id, cwd, mcpServers: [] });
  // 0.88: without fork support a branch starts afresh from the transcript, as for a missing session.
  await assert.rejects(runCli({ id: 'antigravity', prompt: 'x', cwd, approveCommand: async () => true, session: { mode: 'resume', id, fork: true } }), e => e.code === 'SESSION_MISSING');
});

test('a missing session is reported for a rebuild', async t => {
  installAgent(t, async () => ({ stopReason: 'end_turn' }), { resumeFails: true });
  await assert.rejects(runCli({ id: 'antigravity', prompt: 'x', cwd, approveCommand: async () => true, session: { mode: 'resume', id: '7ae4129c-7ed8-4781-8624-c1b98862c951' } }),
    e => e.code === 'SESSION_MISSING');
});

test('Stop during an approval cancels the turn and answers the request as cancelled', async t => {
  let answered;
  const log = installAgent(t, async (prompt, api) => {
    const permission = api.permission({ toolCallId: 'c1', kind: 'execute', title: 'npm test', rawInput: { CommandLine: 'npm test' } });
    await api.cancelled();
    answered = await permission;
    return { stopReason: 'cancelled' };
  });
  const controller = new AbortController();
  const run = runCli({ id: 'antigravity', prompt: 'Run the tests', cwd, approveCommand: (c) => new Promise((resolve, reject) => {
    setTimeout(() => controller.abort(), 10);
    controller.signal.addEventListener('abort', () => reject(new DOMException('Stopped.', 'AbortError')));
  }), signal: controller.signal });
  await assert.rejects(run, { name: 'AbortError' });
  assert.ok(log.some(l => l.method === 'session/cancel'));
  assert.deepEqual(answered, { outcome: { outcome: 'cancelled' } });
});

// Platform parity phase 11 (0.60): Antigravity pictures over ACP.
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(24, 3)]).toString('base64');
const picture = { name: 'screen.png', mime: 'image/png', data: PNG };
const WITH_IMAGES = { capabilities: { promptCapabilities: { image: true } } };

test('access policy without review: reads, and edits where allowed, inside the project; no commands', async () => {
  const inProject = path.join(cwd, 'src', 'a.js');
  const ask = (toolCall, policy) => acp.decide({ sessionId: 's', toolCall, options: OPTIONS }, cwd, null, policy);
  const edits = { reads: true, edits: true, web: true }, readOnly = { reads: true, edits: false, web: true }, context = { reads: false, edits: false, web: false };
  const command = await ask({ kind: 'execute', rawInput: { CommandLine: 'npm test' } }, edits);
  assert.deepEqual(command, { outcome: { outcome: 'selected', optionId: 'deny' }, command: 'npm test', refused: true });
  assert.equal((await ask({ kind: 'edit', locations: [{ path: inProject }] }, edits)).outcome.optionId, 'allow');
  assert.equal((await ask({ kind: 'edit', locations: [{ path: inProject }] }, readOnly)).outcome.optionId, 'deny');
  assert.equal((await ask({ kind: 'delete', locations: [{ path: inProject }] }, readOnly)).outcome.optionId, 'deny');
  assert.equal((await ask({ kind: 'read', locations: [{ path: inProject }] }, readOnly)).outcome.optionId, 'allow');
  assert.equal((await ask({ kind: 'read', locations: [{ path: inProject }] }, context)).outcome.optionId, 'deny');
  assert.equal((await ask({ kind: 'search' }, context)).outcome.optionId, 'deny');
  assert.equal((await ask({ kind: 'fetch', name: 'read_url' }, readOnly)).outcome.optionId, 'allow');
  assert.equal((await ask({ kind: 'fetch', name: 'read_url' }, context)).outcome.optionId, 'deny');
  assert.equal((await ask({ kind: 'edit', locations: [{ path: outside }] }, edits)).outcome.optionId, 'deny');
});

test('pictures go to Antigravity as ACP image blocks, with commands off when review is off', async t => {
  const log = installAgent(t, async (prompt, api, blocks) => {
    assert.deepEqual(blocks[0], { type: 'image', mimeType: 'image/png', data: PNG });
    assert.equal(blocks.length, 2);
    assert.match(prompt, /^Maxwell access for this reply: you can read, search and edit files in this project\. /);
    assert.match(prompt, /Terminal commands are not available in this reply/);
    assert.match(prompt, /What does this screen show\?$/);
    const edit = await api.permission({ toolCallId: 'e1', kind: 'edit', title: 'Edit', locations: [{ path: path.join(cwd, 'src', 'a.js') }] });
    assert.equal(edit.outcome.optionId, 'allow');
    const run = await api.permission({ toolCallId: 'c1', kind: 'execute', title: 'npm start', rawInput: { CommandLine: 'npm start' } });
    assert.equal(run.outcome.optionId, 'deny');
    api.say('A settings screen.');
    return { stopReason: 'end_turn' };
  }, WITH_IMAGES);
  const reply = await runCli({ id: 'antigravity', prompt: 'What does this screen show?', cwd, accessLevel: 'edit', allowEdits: true, chatAccess: 'project',
    images: [picture], session: { mode: 'new' } });
  assert.equal(reply.text, 'A settings screen.\n\n*Maxwell note: commands are off in a reply with pictures unless per-command review is on, so `npm start` did not run.*');
  assert.equal(reply.session, 'sess-1');
  assert.deepEqual(log[0], { spawn: ['acp'], cwd, shell: false });
});

test('read only, Plan mode and context-only picture replies narrow the access', async t => {
  const prompts = [];
  installAgent(t, async (prompt, api) => {
    prompts.push(prompt);
    const edit = await api.permission({ toolCallId: 'e1', kind: 'edit', locations: [{ path: path.join(cwd, 'src', 'a.js') }] });
    const read = await api.permission({ toolCallId: 'r1', kind: 'read', locations: [{ path: path.join(cwd, 'README.md') }] });
    api.say(edit.outcome.optionId + '/' + read.outcome.optionId);
    return { stopReason: 'end_turn' };
  }, WITH_IMAGES);
  const ask = extra => runCli({ id: 'antigravity', prompt: 'Look', cwd, images: [picture], ...extra });
  assert.equal((await ask({ accessLevel: 'read', allowEdits: false, chatAccess: 'project' })).text, 'deny/allow');
  assert.match(prompts[0], /you can read and search files in this project, but not edit them/);
  assert.equal((await ask({ accessLevel: 'edit', allowEdits: true, chatAccess: 'project', agentOptions: { plan: true } })).text, 'deny/allow');
  assert.match(prompts[1], /Plan mode is on in Maxwell/);
  assert.equal((await ask({ accessLevel: 'edit', allowEdits: true, chatAccess: 'context' })).text, 'deny/deny');
  assert.match(prompts[2], /answer from the supplied chat context; do not read local files/);
});

test('an Antigravity without image prompts is told clearly, before any prompt is sent', async t => {
  const log = installAgent(t, async () => { throw Error('must not prompt'); });
  await assert.rejects(runCli({ id: 'antigravity', prompt: 'Look', cwd, accessLevel: 'edit', allowEdits: true, images: [picture] }),
    error => error.code === 'AGY_NO_IMAGES' && error.message === acp.NO_IMAGES);
  assert.ok(!log.some(l => l.method === 'session/prompt'));
});

test('with per-command review on, pictures ride along and commands still go to the user', async t => {
  installAgent(t, async (prompt, api, blocks) => {
    assert.equal(blocks[0].type, 'image');
    assert.match(prompt, /^Maxwell access for this reply: you can read, search and edit files in this project\. .*Each terminal command asks the user/s);
    const run = await api.permission({ toolCallId: 'c1', kind: 'execute', title: 'npm test', rawInput: { CommandLine: 'npm test' } });
    assert.equal(run.outcome.optionId, 'allow');
    api.say('Tests pass; the screenshot matches.');
    return { stopReason: 'end_turn' };
  }, WITH_IMAGES);
  const asked = [];
  const reply = await runCli({ id: 'antigravity', prompt: 'Check it', cwd, accessLevel: 'edit', allowEdits: true, images: [picture],
    approveCommand: async c => { asked.push(c.command); return true; } });
  assert.equal(reply.text, 'Tests pass; the screenshot matches.');
  assert.deepEqual(asked, ['npm test']);
});

test('a picture reply that stops after a refused command still explains itself', async t => {
  installAgent(t, async (prompt, api) => {
    await api.permission({ toolCallId: 'c1', kind: 'execute', title: 'npm run build', rawInput: { CommandLine: 'npm run build' } });
    return { stopReason: 'end_turn' };
  }, WITH_IMAGES);
  const reply = await runCli({ id: 'antigravity', prompt: 'Build it', cwd, accessLevel: 'full', allowEdits: true, chatAccess: 'project', images: [picture] });
  assert.equal(reply.text, 'Antigravity stopped after asking to run `npm run build`.\n\n*Maxwell note: commands are off in a reply with pictures unless per-command review is on, so `npm run build` did not run.*');
});

// 0.85 · Extra folders. The temporary folder sits under AppData, which Maxwell never
// shares, so for these tests AppData and the profile point elsewhere.
function extraFolder(t) {
  const fs = require('node:fs'), os = require('node:os');
  const saved = Object.fromEntries(['APPDATA', 'LOCALAPPDATA'].map(k => [k, process.env[k]]));
  process.env.APPDATA = process.env.LOCALAPPDATA = 'Z:\\nowhere-appdata';
  t.mock.method(os, 'homedir', () => 'Z:\\nowhere-home');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maxwell-acp-extra-'));
  t.after(() => { for (const [k, v] of Object.entries(saved)) if (v == null) delete process.env[k]; else process.env[k] = v; fs.rmSync(dir, { recursive: true, force: true }); });
  return dir;
}

test('extra folders count as the project for reads, edits and command folders; elsewhere is still refused', async () => {
  const extra = path.resolve(cwd, '..', 'extra-repo');
  const asked = [];
  const approve = async c => { asked.push(c.command); return true; };
  const ask = (toolCall, extras = [extra]) => acp.decide({ sessionId: 's', toolCall, options: OPTIONS }, cwd, approve, undefined, extras);
  const allowed = { outcome: { outcome: 'selected', optionId: 'allow' } }, denied = { outcome: { outcome: 'selected', optionId: 'deny' } };
  assert.deepEqual(await ask({ kind: 'read', locations: [{ path: path.join(extra, 'local', 'merlin.json') }] }), allowed);
  assert.deepEqual(await ask({ kind: 'edit', locations: [{ path: path.join(extra, 'manifest') }] }), allowed);
  assert.deepEqual(await ask({ kind: 'read', locations: [{ path: path.join(extra, 'a') }] }, []), denied, 'without the folder it is outside');
  assert.deepEqual(await ask({ kind: 'read', locations: [{ path: outside }] }), denied);
  assert.deepEqual(await ask({ kind: 'read', locations: [{ path: extra + '-sibling\\a' }] }), denied, 'a sibling with the same prefix is outside');
  const deploy = await ask({ kind: 'execute', title: 'deploy', rawInput: { CommandLine: 'npm run deploy', cwd: extra } });
  assert.equal(deploy.approved, true);
  assert.deepEqual(asked, ['npm run deploy']);
  const away = await ask({ kind: 'execute', title: 'x', rawInput: { CommandLine: 'dir', cwd: outside } });
  assert.equal(away.note, 'outside');
  assert.deepEqual(asked, ['npm run deploy'], 'a command elsewhere is refused unseen');
  assert.equal(acp.inside(cwd, path.join(extra, 'x'), [extra]), true);
  assert.equal(acp.inside(cwd, path.join(extra, 'x')), false);
});

test('extra folders reach agents that advertise them, on new and resumed sessions, and the preamble names them', async t => {
  const extra = extraFolder(t);
  let prompts = [];
  const scenario = async prompt => { prompts.push(prompt); return { stopReason: 'end_turn' }; };
  const send = (log, session) => runCli({ id: 'antigravity', prompt: 'Deploy v0.7.0', cwd, accessLevel: 'full', allowEdits: true, chatAccess: 'project',
    session, folders: [extra, 'C:\\Windows'], approveCommand: async () => true }).catch(e => e);
  const log = installAgent(t, async (p, api) => { api.say('ok'); return scenario(p); }, { capabilities: { sessionCapabilities: { additionalDirectories: {} } } });
  await send(log, { mode: 'new' });
  assert.deepEqual(log.find(l => l.method === 'session/new').params, { cwd, mcpServers: [], additionalDirectories: [extra] }, 'protected folders never go along');
  assert.match(prompts[0], /this project and these extra folders the user added/);
  assert.ok(prompts[0].includes(JSON.stringify(extra)));
  await send(log, { mode: 'resume', id: '11111111-2222-4333-8444-555555555555' });
  assert.deepEqual(log.find(l => l.method === 'session/resume').params.additionalDirectories, [extra], 'the full list is resent on resume');
});

test('an agent that does not advertise extra folders gets none in the session, but Maxwell still allows them', async t => {
  const extra = extraFolder(t);
  const log = installAgent(t, async (prompt, api) => {
    const answer = await api.permission({ toolCallId: 'r1', kind: 'read', title: 'Read', locations: [{ path: path.join(extra, 'a.json') }] });
    assert.deepEqual(answer, { outcome: { outcome: 'selected', optionId: 'allow' } });
    api.say('read it');
    return { stopReason: 'end_turn' };
  });
  const reply = await runCli({ id: 'antigravity', prompt: 'Read it', cwd, accessLevel: 'edit', allowEdits: true, chatAccess: 'project',
    session: { mode: 'new' }, folders: [extra], approveCommand: async () => true });
  assert.equal(reply.text, 'read it');
  assert.deepEqual(log.find(l => l.method === 'session/new').params, { cwd, mcpServers: [] });
});

// 0.88 · Branch over ACP, OpenCode's own session IDs, and thinking shown.
test('a branch continues a fork of the agent\'s session, and a missing one asks for the full transcript', async t => {
  const log = installAgent(t, async (prompt, api) => { api.say('Forked.'); return { stopReason: 'end_turn' }; }, { capabilities: { sessionCapabilities: { fork: {} } } });
  const id = '7ae4129c-7ed8-4781-8624-c1b98862c951';
  const reply = await runCli({ id: 'antigravity', prompt: 'Go on', cwd, accessLevel: 'edit', allowEdits: true, session: { mode: 'resume', id, fork: true }, approveCommand: async () => true });
  assert.equal(reply.session, FORKED, 'the branch keeps the copy');
  assert.deepEqual(log.find(l => l.method === 'session/fork').params, { sessionId: id, cwd, mcpServers: [] });
  assert.equal(log.some(l => l.method === 'session/resume'), false, 'the original is not continued');
  await assert.rejects(runCli({ id: 'antigravity', prompt: 'x', cwd, approveCommand: async () => true, session: { mode: 'resume', id: MISSING, fork: true } }), e => e.code === 'SESSION_MISSING');
});

test('Antigravity in print mode gets its branch from forkSession, without a prompt', async t => {
  const log = installAgent(t, async () => { throw Error('no prompt expected'); }, { capabilities: { sessionCapabilities: { fork: {} } } });
  const id = '7ae4129c-7ed8-4781-8624-c1b98862c951';
  assert.equal(await acp.forkSession({ id: 'antigravity', sessionId: id, cwd }), FORKED);
  assert.equal(log.some(l => l.method === 'session/prompt'), false);
  await assert.rejects(acp.forkSession({ id: 'antigravity', sessionId: MISSING, cwd }), e => e.code === 'SESSION_MISSING');
  await assert.rejects(acp.forkSession({ id: 'antigravity', sessionId: 'not-a-session', cwd }), /Invalid session/);
});

test('an agent without fork support is told apart from a missing session', async t => {
  installAgent(t, async () => ({ stopReason: 'end_turn' }));
  await assert.rejects(acp.forkSession({ id: 'antigravity', sessionId: '7ae4129c-7ed8-4781-8624-c1b98862c951', cwd }), e => e.code === 'SESSION_MISSING' && /cannot branch/.test(e.message));
});

test('OpenCode continues its own ses_ session; other IDs are refused', async t => {
  const log = installAgent(t, async (prompt, api) => { api.say('Again.'); return { stopReason: 'end_turn' }; });
  const reply = await runCli({ id: 'opencode', prompt: 'More', cwd, accessLevel: 'edit', allowEdits: true, chatAccess: 'project', session: { mode: 'resume', id: 'ses_d5468a253ffeIOOWCF4gkVaGIT' }, approveCommand: async () => true });
  assert.equal(reply.text, 'Again.');
  assert.equal(log.find(l => l.method === 'session/resume').params.sessionId, 'ses_d5468a253ffeIOOWCF4gkVaGIT');
  await assert.rejects(runCli({ id: 'opencode', prompt: 'x', cwd, chatAccess: 'project', session: { mode: 'resume', id: '--help' }, approveCommand: async () => true }), /Invalid session/);
  await assert.rejects(runCli({ id: 'antigravity', prompt: 'x', cwd, session: { mode: 'resume', id: 'ses_d5468a253ffeIOOWCF4gkVaGIT' }, approveCommand: async () => true }), /Invalid session/);
});

test('thought chunks come back as reasoning only when asked, a paragraph per message', async t => {
  const script = async (prompt, api) => {
    api.update({ sessionUpdate: 'agent_thought_chunk', messageId: 'm1', content: { type: 'text', text: 'Check the ' } });
    api.update({ sessionUpdate: 'agent_thought_chunk', messageId: 'm1', content: { type: 'text', text: 'tests.' } });
    api.update({ sessionUpdate: 'agent_thought_chunk', messageId: 'm2', content: { type: 'text', text: 'All pass.' } });
    api.say('Done.');
    return { stopReason: 'end_turn' };
  };
  installAgent(t, script);
  const shown = await runCli({ id: 'antigravity', prompt: 'x', cwd, accessLevel: 'edit', allowEdits: true, approveCommand: async () => true, reasoning: true });
  assert.equal(shown.reasoning, 'Check the tests.\n\nAll pass.');
  assert.equal(shown.text, 'Done.', 'thinking never enters the reply');
  const hidden = await runCli({ id: 'antigravity', prompt: 'x', cwd, accessLevel: 'edit', allowEdits: true, approveCommand: async () => true });
  assert.equal(hidden.reasoning, undefined);
});

// 0.90 · PDFs as embedded resources, and the context meter from usage_update.
test('PDFs go as embedded resources, and usage_update gives the context meter', async t => {
  const pdf = Buffer.from('%PDF-1.4\nfixture\n%%EOF\n').toString('base64');
  const file = path.join(cwd, 'report.pdf');
  let blocks;
  installAgent(t, async (prompt, api, all) => {
    blocks = all;
    api.update({ sessionUpdate: 'usage_update', used: 0, size: 1048576 });
    api.update({ sessionUpdate: 'usage_update', used: 12453, size: 1048576, _meta: { antigravity: { turnUsage: { totalTokens: 12453 } } } });
    api.say('PELICAN 42');
    return { stopReason: 'end_turn' };
  });
  const reply = await runCli({ id: 'antigravity', prompt: 'Read it', cwd, accessLevel: 'read', chatAccess: 'project', documents: [{ name: 'report.pdf', mime: 'application/pdf', data: pdf, path: file }] });
  assert.equal(reply.text, 'PELICAN 42');
  assert.deepEqual(reply.context, { used: 12453, size: 1048576 });
  assert.deepEqual(blocks[0], { type: 'resource', resource: { uri: require('node:url').pathToFileURL(file).href, mimeType: 'application/pdf', blob: pdf } });
  assert.equal(blocks.at(-1).type, 'text');
  await assert.rejects(runCli({ id: 'opencode', prompt: 'x', cwd, chatAccess: 'project', approveCommand: async () => true, documents: [{ name: 'a.txt', mime: 'application/pdf', data: pdf }] }), /could not be prepared/);
  await assert.rejects(runCli({ id: 'opencode', prompt: 'x', cwd, chatAccess: 'project', approveCommand: async () => true, documents: Array(6).fill({ name: 'a.pdf', mime: 'application/pdf', data: pdf }) }), /up to 5/);
});
