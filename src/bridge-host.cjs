'use strict';
// Nyquest Maxwell's side of the tool bridge (see tool-bridge.cjs). For one reply it
// listens on a new named pipe, checks the one-time key on every message, and
// runs each call through the reviewed toolbox, so approval cards, Telegram,
// audit history and Stop work as they do for the text protocol. Calls run one
// at a time. Opens no network port.
const net = require('node:net');
const path = require('node:path');
const { randomUUID, randomBytes, timingSafeEqual } = require('node:crypto');

const MAX_CALLS = 50;
const MAX_LINE = 4 * 1024 * 1024;
// How long a CLI waits for one call: approval (3 min) plus the slowest tool, a 15-minute Colab cell.
const CALL_TIMEOUT_S = 20 * 60;

function openBridge({ toolbox, signal, maxCalls = MAX_CALLS, exe = process.execPath, script = path.join(__dirname, 'tool-bridge.cjs') }) {
  const pipe = '\\\\.\\pipe\\gambit-' + randomUUID();
  const key = randomBytes(32).toString('hex');
  const expected = Buffer.from(key);
  const tools = toolbox.tools.map(({ name, description = '', inputSchema }) => ({ name, description,
    inputSchema: inputSchema && typeof inputSchema === 'object' ? inputSchema : { type: 'object', properties: {} } }));
  let calls = 0, stopped = '', queue = Promise.resolve();
  const sockets = new Set();

  async function call(name, args) {
    if (signal?.aborted) return { error: 'The reply was stopped.' };
    if (stopped) return { error: stopped };
    if (!tools.some(t => t.name === name)) return { error: 'Unknown Nyquest Maxwell tool: ' + name };
    if (!args || typeof args !== 'object' || Array.isArray(args)) return { error: 'Tool arguments must be an object.' };
    if (calls >= maxCalls) return { error: 'Reached ' + maxCalls + ' Nyquest Maxwell tool calls for this reply. Stop calling tools, report what is done and what is left; the user can ask you to continue.' };
    calls++;
    try {
      const result = await toolbox.call(name, args);
      return { text: typeof result === 'string' ? result : JSON.stringify(result) };
    } catch (error) {
      const message = error?.message || 'The tool failed.';
      // A declined or expired MCP review ends tool use for this reply, as with the text protocol.
      if (/declined or expired|selection or session has changed/i.test(message)) stopped = message;
      return { error: message };
    }
  }

  const server = net.createServer(socket => {
    sockets.add(socket);
    socket.setEncoding('utf8');
    let buffer = '';
    const reply = data => { if (!socket.destroyed) socket.write(JSON.stringify(data) + '\n'); };
    socket.on('data', chunk => {
      buffer += chunk;
      if (buffer.length > MAX_LINE) return socket.destroy();
      for (let i; (i = buffer.indexOf('\n')) >= 0;) {
        const line = buffer.slice(0, i); buffer = buffer.slice(i + 1);
        let message; try { message = JSON.parse(line); } catch { return socket.destroy(); }
        const given = Buffer.from(typeof message?.key === 'string' ? message.key : '');
        if (given.length !== expected.length || !timingSafeEqual(given, expected)) return socket.destroy();
        const { id, method } = message;
        if (method === 'list') reply({ id, tools });
        else if (method === 'call') queue = queue.then(() => call(String(message.name), message.arguments)).then(result => reply({ id, ...result }));
        else reply({ id, error: 'Unknown request.' });
      }
    });
    socket.on('error', () => {});
    socket.on('close', () => sockets.delete(socket));
  });

  const close = () => {
    for (const socket of sockets) socket.destroy();
    server.close();
  };
  signal?.addEventListener('abort', close, { once: true });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(pipe, () => resolve({
      pipe,
      // How a CLI starts the bridge. The key stays out of Nyquest Maxwell's window and logs.
      server: { command: exe, args: [script], env: { ELECTRON_RUN_AS_NODE: '1', GAMBIT_BRIDGE_PIPE: pipe, GAMBIT_BRIDGE_KEY: key } },
      timeout: CALL_TIMEOUT_S,
      get calls() { return calls; },
      close
    }));
  });
}

// Per-run MCP settings for each CLI. Nothing is written to the user's own CLI configuration.
function cliArgs(id, bridge) {
  const { command, args, env } = bridge.server;
  if (id === 'codex') {
    const table = '{' + Object.entries(env).map(([k, v]) => k + '=' + JSON.stringify(v)).join(',') + '}';
    return ['-c', 'mcp_servers.gambit.command=' + JSON.stringify(command), '-c', 'mcp_servers.gambit.args=' + JSON.stringify(args),
      '-c', 'mcp_servers.gambit.env=' + table, '-c', 'mcp_servers.gambit.tool_timeout_sec=' + bridge.timeout,
      // Nyquest Maxwell reviews every call itself, and Codex runs with approvals off, so Codex must not ask again.
      '-c', 'mcp_servers.gambit.default_tools_approval_mode="approve"',
      '-c', 'mcp_servers.gambit.startup_timeout_sec=30'];
  }
  if (id === 'claude') {
    return ['--mcp-config', JSON.stringify({ mcpServers: { gambit: { type: 'stdio', command, args, env } } }), '--allowedTools', 'mcp__gambit'];
  }
  return [];
}

module.exports = { openBridge, cliArgs, MAX_CALLS };
