'use strict';
// The per-reply tool bridge: the MCP server a CLI starts (tool-bridge.cjs) and
// Nyquest Maxwell's side of the named pipe (bridge-host.cjs).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const path = require('node:path');
const childProcess = require('node:child_process');
const { openBridge, cliArgs, MAX_CALLS } = require('../src/bridge-host.cjs');

const tools = [{ name: 'color', description: 'Secret color', inputSchema: { type: 'object', properties: { shade: { type: 'string' } } } }, { name: 'bare' }];
function box(call = async (name, args) => ({ name, args })) { const seen = []; return { seen, tools, call: async (n, a) => { seen.push([n, a]); return call(n, a); } }; }

// Speak to the pipe directly, one message per connection.
function raw(pipe, line) {
  return new Promise(resolve => {
    const socket = net.connect(pipe);
    let data = '';
    socket.setEncoding('utf8');
    socket.on('data', d => { data += d; if (data.includes('\n')) { socket.end(); resolve(JSON.parse(data)); } });
    socket.on('close', () => resolve(data ? JSON.parse(data) : null));
    socket.on('error', () => resolve(null));
    socket.write(line + '\n');
  });
}
const ask = (bridge, message) => raw(bridge.pipe, JSON.stringify({ key: bridge.server.env.GAMBIT_BRIDGE_KEY, id: 7, ...message }));

test('the pipe is new for each reply and answers only with its one-time key', async t => {
  const a = await openBridge({ toolbox: box() }), b = await openBridge({ toolbox: box() });
  t.after(() => { a.close(); b.close(); });
  assert.match(a.pipe, /^\\\\\.\\pipe\\gambit-[0-9a-f-]{36}$/);
  assert.notEqual(a.pipe, b.pipe);
  assert.notEqual(a.server.env.GAMBIT_BRIDGE_KEY, b.server.env.GAMBIT_BRIDGE_KEY);
  assert.match(a.server.env.GAMBIT_BRIDGE_KEY, /^[0-9a-f]{64}$/);
  assert.equal(a.server.env.ELECTRON_RUN_AS_NODE, '1');
  assert.equal(path.basename(a.server.args[0]), 'tool-bridge.cjs');
  for (const line of [JSON.stringify({ id: 1, method: 'list' }), JSON.stringify({ key: b.server.env.GAMBIT_BRIDGE_KEY, id: 1, method: 'list' }),
    JSON.stringify({ key: 'x', id: 1, method: 'list' }), 'not json']) assert.equal(await raw(a.pipe, line), null, line);
  const list = await ask(a, { method: 'list' });
  assert.deepEqual(list.tools.map(t => [t.name, t.inputSchema.type]), [['color', 'object'], ['bare', 'object']]);
});

test('calls run through the toolbox one at a time, up to the limit, and errors come back as tool errors', async t => {
  let active = 0, most = 0;
  const toolbox = box(async (name, args) => { active++; most = Math.max(most, active); await new Promise(r => setTimeout(r, 20)); active--; return name === 'bare' ? 'plain text' : { shade: args.shade }; });
  const bridge = await openBridge({ toolbox, maxCalls: 3 });
  t.after(() => bridge.close());
  const replies = await Promise.all([ask(bridge, { method: 'call', name: 'color', arguments: { shade: 'teal' } }), ask(bridge, { method: 'call', name: 'bare', arguments: {} })]);
  assert.equal(most, 1, 'one call at a time');
  assert.deepEqual(replies.map(r => r.text), [JSON.stringify({ shade: 'teal' }), 'plain text']);
  assert.match((await ask(bridge, { method: 'call', name: 'nope', arguments: {} })).error, /Unknown Nyquest Maxwell tool: nope/);
  assert.match((await ask(bridge, { method: 'call', name: 'color', arguments: [] })).error, /must be an object/);
  assert.equal((await ask(bridge, { method: 'call', name: 'color', arguments: {} })).text, '{}');
  assert.match((await ask(bridge, { method: 'call', name: 'color', arguments: {} })).error, /Reached 3 Nyquest Maxwell tool calls/);
  assert.equal(bridge.calls, 3);
  assert.equal(toolbox.seen.length, 3);
  assert.equal(MAX_CALLS, 50);
});

test('a declined review stops further calls; Stop closes the pipe', async t => {
  const controller = new AbortController();
  const toolbox = box(async () => { throw Error('MCP request declined or expired. No further tools will run.'); });
  const bridge = await openBridge({ toolbox, signal: controller.signal });
  assert.match((await ask(bridge, { method: 'call', name: 'color', arguments: {} })).error, /declined/);
  assert.match((await ask(bridge, { method: 'call', name: 'bare', arguments: {} })).error, /declined/);
  assert.equal(toolbox.seen.length, 1, 'no second call after a decline');
  controller.abort();
  await new Promise(r => setTimeout(r, 50));
  assert.equal(await ask(bridge, { method: 'list' }), null);
});

test('the bundled MCP server speaks MCP on stdio and forwards to Nyquest Maxwell', async t => {
  const toolbox = box(async () => 'teal');
  const bridge = await openBridge({ toolbox, exe: process.execPath });
  t.after(() => bridge.close());
  const child = childProcess.spawn(bridge.server.command, bridge.server.args, { env: { ...process.env, ...bridge.server.env }, stdio: ['pipe', 'pipe', 'inherit'] });
  const replies = new Map();
  let buffer = '';
  child.stdout.setEncoding('utf8').on('data', d => {
    buffer += d;
    for (let i; (i = buffer.indexOf('\n')) >= 0;) { const m = JSON.parse(buffer.slice(0, i)); buffer = buffer.slice(i + 1); replies.set(m.id, m); }
  });
  const rpc = (id, method, params) => { child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); };
  const wait = async id => { for (let i = 0; i < 200 && !replies.has(id); i++) await new Promise(r => setTimeout(r, 25)); return replies.get(id); };
  rpc(1, 'initialize', { protocolVersion: '2025-06-18' });
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  assert.equal((await wait(1)).result.protocolVersion, '2025-06-18');
  assert.deepEqual((await wait(1)).result.capabilities, { tools: {} });
  rpc(2, 'tools/list', {});
  assert.deepEqual((await wait(2)).result.tools.map(t => t.name), ['color', 'bare']);
  rpc(3, 'tools/call', { name: 'color', arguments: {} });
  assert.deepEqual((await wait(3)).result, { content: [{ type: 'text', text: 'teal' }], isError: false });
  rpc(4, 'tools/call', { name: 'other', arguments: {} });
  assert.equal((await wait(4)).result.isError, true);
  rpc(5, 'resources/list', {});
  assert.equal((await wait(5)).error.code, -32601);
  rpc(6, 'initialize', { protocolVersion: '1999-01-01' });
  assert.equal((await wait(6)).result.protocolVersion, '2025-06-18');
  const exited = new Promise(r => child.on('exit', r));
  child.stdin.end();
  assert.equal(await exited, 0);
});

test('the bundled MCP server refuses to start without a Nyquest Maxwell pipe and key', async () => {
  const child = childProcess.spawn(process.execPath, [path.join(__dirname, '../src/tool-bridge.cjs')], { env: { ...process.env, GAMBIT_BRIDGE_PIPE: '\\\\.\\pipe\\other', GAMBIT_BRIDGE_KEY: 'x' }, stdio: ['pipe', 'pipe', 'inherit'] });
  let out = '';
  child.stdout.setEncoding('utf8').on('data', d => { out += d; });
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) + '\n');
  for (let i = 0; i < 100 && !out.includes('\n'); i++) await new Promise(r => setTimeout(r, 25));
  child.stdin.end();
  assert.match(JSON.parse(out).error.message, /not configured/);
});

test('per-CLI settings keep the key out of everything except the bridge process environment', () => {
  const bridge = { server: { command: 'C:\\G\\Gambit.exe', args: ['C:\\G\\tool-bridge.cjs'], env: { ELECTRON_RUN_AS_NODE: '1', GAMBIT_BRIDGE_PIPE: 'p', GAMBIT_BRIDGE_KEY: 'k' } }, timeout: 1200 };
  const codex = cliArgs('codex', bridge);
  assert.equal(codex.filter(a => a === '-c').length, codex.length / 2);
  assert.ok(codex.includes('mcp_servers.gambit.command="C:\\\\G\\\\Gambit.exe"'), 'a TOML basic string');
  assert.ok(codex.includes('mcp_servers.gambit.default_tools_approval_mode="approve"'));
  assert.deepEqual(cliArgs('claude', bridge).slice(2), ['--allowedTools', 'mcp__gambit']);
  assert.deepEqual(cliArgs('antigravity', bridge), []);
});
