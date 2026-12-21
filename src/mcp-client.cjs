'use strict';

// Main process only. This client makes one explicit request at a time. It
// never forwards server requests to a model, follows resource links, runs
// returned code, or retries a tool call, even after a dropped connection.
const path = require('node:path');
const { spawn } = require('node:child_process');
const { version } = require('../package.json');
const clientInfo = { name: 'Maxwell', version };
const MODERN = '2026-07-28';
const LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const MAX_WIRE = 2 * 1024 * 1024;
const MAX_TEXT = 65536;
// Some large registries include output schemas that Maxwell does not keep.
// Allow a larger tools/list page, while retaining at most MAX_WIRE in total.
const wireLimit = method => method === 'tools/list' ? 4 * 1024 * 1024 : MAX_WIRE;
const invalid = 'Invalid response from the MCP server.';
const disconnected = 'The MCP connection closed. Connect again to continue.';
const unsupported = 'The MCP server uses an unsupported protocol version.';
const record = v => !!v && typeof v === 'object' && !Array.isArray(v);
const plain = (v, n) => typeof v === 'string' && v.length <= n && v.isWellFormed() &&
  !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(v);
const visible = s => s.replace(/[\p{Cc}\p{Cf}]/gu, v => /[\n\t\r]/.test(v) ? v : '\ufffd').toWellFormed();

// Only our own fixed diagnostics may escape the transport. Errors from
// fetch, JSON parsing, subprocesses and servers can all contain secrets.
class McpError extends Error {}
function check(ok, message = invalid) {
  if (!ok) throw new McpError(message);
}
function local(p) {
  return plain(p, 2048) && path.isAbsolute(p) && !/^[\\/]{2}/.test(p) &&
    (process.platform !== 'win32' || /^[a-z]:[\\/][^:*?"<>|]*$/i.test(p));
}
function validateConfig(config) {
  check(record(config), 'Choose an MCP connection.');
  const { transport, command, cwd, args = [], env = {}, url, token = '' } = config;
  if (transport === 'http') {
    const hint = 'Use an HTTPS or loopback MCP URL without credentials, query parameters or a fragment.';
    check(plain(url, 2048) && /^https?:\/\//i.test(url) && !/[\\?#\s]/.test(url), hint);
    let endpoint;
    try { endpoint = new URL(url); } catch { throw new McpError(hint); }
    check(!endpoint.username && !endpoint.password &&
      (endpoint.protocol === 'https:' || ['127.0.0.1', 'localhost', '[::1]'].includes(endpoint.hostname)), hint);
    if (endpoint.protocol === 'http:' && endpoint.hostname === 'localhost') endpoint.hostname = '127.0.0.1';
    check(typeof token === 'string' && /^[\x21-\x7e]{0,8192}$/.test(token), 'Check the MCP bearer token.');
    const auth=config.auth??'bearer';
    check(['bearer','x-api-key','x-goog-api-key'].includes(auth),'Choose a supported MCP authentication method.');
    return { transport, url: endpoint.href, ...(token && { token }), ...(auth!=='bearer'&&{auth}) };
  }
  check(transport === 'stdio', 'Choose stdio or Streamable HTTP.');
  check(local(command) && (process.platform !== 'win32' || /\.exe$/i.test(command)),
    'Select a trusted executable using its full local path.');
  if (cwd !== undefined) check(local(cwd), 'Select a local working folder.');
  check(Array.isArray(args) && args.length <= 100 && args.every(a => plain(a, 8192)) &&
    args.join(' ').length <= 24000, 'Use a short JSON array of command arguments.');
  check(record(env) && Object.keys(env).length <= 64 && Object.entries(env).every(([k, v]) =>
    /^[a-z_][a-z0-9_]{0,100}$/i.test(k) && !/^(?:__proto__|constructor|prototype|NODE_OPTIONS|ELECTRON_.*)$/i.test(k) &&
    typeof v === 'string' && !v.includes('\0') && v.length <= 8192) &&
    JSON.stringify(env).length <= 24000, 'Check the MCP environment variables.');
  return { transport, command, args: [...args], env: { ...env }, ...(cwd && { cwd }) };
}

function parse(raw) {
  let packet;
  try { packet = JSON.parse(raw); } catch { throw new McpError(invalid); }
  check(record(packet) && packet.jsonrpc === '2.0');
  return packet;
}

function response(packet, id) {
  check(!Object.hasOwn(packet, 'method') && (packet.id === id || (packet.id == null && record(packet.error))));
  if (record(packet.error)) {
    const code = packet.error.code;
    check(Number.isSafeInteger(code) && !Object.hasOwn(packet, 'result'));
    const message = code === -32601 ? 'This MCP method is unavailable.' :
      code === -32602 ? 'The MCP server rejected these arguments.' :
      code === -32022 ? unsupported : 'The MCP server rejected this request.';
    throw Object.assign(new McpError(message), { code });
  }
  check(!Object.hasOwn(packet, 'error') && record(packet.result));
  check(!packet.result.inputRequests, 'This MCP operation requires interactive input from the server’s native client.');
  return packet.result;
}

// Keep provider keys and the host’s environment private. Extra variables
// must be specified individually for this particular trusted program.
function childEnvironment(extra) {
  const env = Object.create(null);
  for (const [key, value] of Object.entries(process.env)) {
    if (/^(PATH|PATHEXT|HOMEDRIVE|HOMEPATH|HOME|USERNAME|USERPROFILE|APPDATA|LOCALAPPDATA|SystemRoot|WINDIR|TEMP|TMP|LANG|ProgramFiles|ProgramData)$/i.test(key) &&
        !Object.keys(extra).some(k => k.toLowerCase() === key.toLowerCase())) env[key] = value;
  }
  return Object.assign(env, extra);
}

class Stdio {
  toolRevision = 0;
  #child;
  #pending;
  #line = '';
  #dead = false;
  #legacy = false;
  get closed() { return this.#dead; }
  constructor({command, args, cwd, env}) {
    const child = this.#child = spawn(command, args, {
      cwd: cwd || path.dirname(command), env: childEnvironment(env), windowsHide: true,
      shell: false, stdio: ['pipe', 'pipe', 'ignore']
    });
    const stop = () => this.close();
    child.once('error', stop);
    child.once('exit', stop);
    child.stdin.on('error', stop);
    child.stdout.on('error', stop);
    child.stdout.once('end', stop);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      if (this.#dead) return;
      const limit = wireLimit(this.#pending?.method);
      const lines = chunk.split('\n');
      lines[0] = this.#line + lines[0];
      this.#line = lines.pop();
      try {
        check(this.#line.length <= limit, 'The MCP message is too large.');
        for (const line of lines) {
          check(Buffer.byteLength(line) <= limit, 'The MCP message is too large.');
          if (!line.trim()) continue;
          const packet = parse(line);
          if (typeof packet.method === 'string') {
            // No sampling, roots, elicitation or other server-initiated
            // actions advertised. Reply only to a legacy ping or decline.
            if (packet.id === undefined) {
              if (packet.method === 'notifications/tools/list_changed') this.toolRevision++;
              continue;
            }
            check((plain(packet.id, 128) || Number.isSafeInteger(packet.id)) && this.#legacy);
            const reply = packet.method === 'ping' ? { result: {} } :
              { error: { code: -32601, message: 'Method not found' } };
            check(child.stdin.writableLength < MAX_WIRE);
            this.#write({ jsonrpc: '2.0', id: packet.id, ...reply });
          } else if (this.#pending && packet.id === this.#pending.id) {
            this.#pending.resolve(packet);
          }
        }
      } catch (error) {
        this.#pending?.reject(error);
        this.close();
      }
    });
  }
  #write(message) {
    check(!this.closed, disconnected);
    this.#child.stdin.write(JSON.stringify(message) + '\n');
  }
  async send(message, protocol, signal) {
    signal.throwIfAborted();
    this.#legacy = protocol !== MODERN;
    const {id} = message;
    if (id === undefined) return this.#write(message);
    const {resolve, reject, promise} = Promise.withResolvers();
    this.#pending = {id, method:message.method, resolve, reject};
    const cancel = () => {
      reject(new McpError('MCP request stopped.'));
      if (!this.closed && !['initialize', 'server/discover'].includes(message.method)) {
        this.#write({jsonrpc:'2.0', method:'notifications/cancelled', params:{requestId:id}});
      }
    };
    signal.addEventListener('abort', cancel, {once:true});
    try {
      this.#write(message);
      return await promise;
    } finally {
      signal.removeEventListener('abort', cancel);
      this.#pending = undefined;
    }
  }
  async close() {
    if (this.closed) return;
    this.#dead = true;
    this.#pending?.reject(new McpError(disconnected));
    const child = this.#child;
    child.stdin.end();
    if (!child.pid || child.exitCode != null || child.signalCode != null) return;
    await new Promise(resolve => {
      const timer = setTimeout(() => {
        if (child.exitCode == null && child.signalCode == null) child.kill('SIGKILL');
        child.stdout.destroy();
        resolve();
      }, 700);
      child.once('exit', () => { clearTimeout(timer); resolve(); });
    });
  }
}

function headerValue(value) {
  const s = String(value);
  return /^[\x20-\x7e]*$/.test(s) && s.trim() === s && !/^=\?base64\?.*\?=$/.test(s)
    ? s : '=?base64?' + Buffer.from(s).toString('base64') + '?=';
}

// Only statically reachable primitive arguments may be reflected as
// Mcp-Param-* headers in the modern Streamable HTTP binding.
function parameterHeaders(schema) {
  const fields = new Map();
  function walk(node, path) {
    if (!node || typeof node !== 'object') return;
    if (Object.hasOwn(node, 'x-mcp-header')) {
      const name = node['x-mcp-header'];
      if (!path?.length || typeof name !== 'string' || !/^[!#$%&'*+.^_`|~\w-]{1,128}$/.test(name) ||
          !['string', 'boolean', 'integer'].includes(node.type) || fields.has(name.toLowerCase()) ||
          fields.size >= 32) throw new McpError(invalid);
      fields.set(name.toLowerCase(), { path, type: node.type });
    }
    for (const [key, child] of Object.entries(node)) {
      if (key === 'properties' && record(child) && path) {
        for (const [name, sub] of Object.entries(child)) walk(sub, [...path, name]);
      } else walk(child, null);
    }
  }
  walk(schema, []);
  return fields;
}

function modernHeaders({method, params}, fields) {
  const headers = {'Mcp-Method':method};
  if (params.name || params.uri) headers['Mcp-Name'] = headerValue(params.name || params.uri);
  for (const [name, {path, type}] of fields || []) {
    let value = params.arguments;
    for (const key of path) value = record(value) && Object.hasOwn(value, key) ? value[key] : undefined;
    if (value == null) continue;
    check(type === 'integer' ? Number.isSafeInteger(value) : typeof value === type,
      'Check the type of the MCP tool arguments.');
    headers['Mcp-Param-' + name] = headerValue(value);
  }
  check(JSON.stringify(headers).length <= 16384, 'MCP routing headers are too large.');
  return headers;
}

async function readBody(res, sse, id, limit = MAX_WIRE) {
  check(res.body);
  const decoder = new TextDecoder('utf-8', {fatal:true});
  let bytes = 0, text = '', data = [], lastCR = false;
  for await (const part of res.body) {
    bytes += part.byteLength;
    check(bytes <= limit, 'The MCP response is too large.');
    let chunk = decoder.decode(part, {stream:true});
    if (!sse) { text += chunk; continue; }
    if (!chunk) continue;
    // Scan each byte only once, even for a long, fragmented data line.
    if (lastCR && chunk.startsWith('\n')) chunk = chunk.slice(1);
    lastCR = chunk.endsWith('\r');
    const lines = chunk.split(/\r\n|\n|\r/);
    lines[0] = text + lines[0];
    text = lines.pop();
    for (const line of lines) {
      if (line === '' && data.length) {
        const payload = data.join('\n');
        data = [];
        if (!payload) continue;
        const packet = parse(payload);
        if (packet.method && packet.id === undefined) continue;
        check(!packet.method && packet.id === id);
        return packet; // Breaking for-await cancels the response stream.
      }
      if (line === 'data' || line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
    }
  }
  check(!sse, 'The MCP stream closed before returning a result.');
  return parse(text + decoder.decode());
}

class Http {
  #url;
  #headers;
  #session;
  #version;
  #dead = false;
  get closed() { return this.#dead; }
  get session() { return this.#session; }
  constructor({url, token, auth='bearer'}) {
    this.#url = url;
    this.#headers = {Accept:'application/json, text/event-stream'};
    if(token) {
      if(auth==='bearer')this.#headers.Authorization='Bearer '+token;
      else this.#headers[auth]=token;
    }
  }
  async send(message, protocol, signal, fields) {
    const headers = { ...this.#headers, 'Content-Type':'application/json' };
    if (this.#session) headers['Mcp-Session-Id'] = this.#session;
    if (message.method !== 'initialize') headers['MCP-Protocol-Version'] = this.#version = protocol;
    if (protocol === MODERN) Object.assign(headers, modernHeaders(message, fields));
    const res = await fetch(this.#url, {
      method:'POST', redirect:'error', credentials:'omit', signal, headers, body:JSON.stringify(message)
    });
    try {
      const type = res.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
      if (!res.ok) {
        if ([400, 404, 405].includes(res.status) && (message.method === 'server/discover' ||
            (res.status === 400 && message.id !== undefined))) {
          // Legacy servers can reject a probe before they know it's MCP.
          // A modern protocol or header error must never cause a downgrade.
          let packet;
          if (type === 'application/json') {
            try { packet = await readBody(res, false); } catch { signal.throwIfAborted(); }
          }
          if (record(packet?.error)) return packet;
          if (message.method === 'server/discover') return null;
        }
        if (res.status === 404 && this.#session) {
          this.#session = undefined;
          this.#dead = true;
          throw new McpError(disconnected);
        }
        if (res.status === 401 || res.status === 403) throw new McpError('Check MCP server access and bearer token or API key.');
        throw new McpError('The MCP server returned HTTP ' + res.status + '.');
      }
      if (message.id === undefined) return;
      check(type === 'application/json' || type === 'text/event-stream',
        'The endpoint did not return an MCP JSON or event stream response.');
      const packet = await readBody(res, type === 'text/event-stream', message.id, wireLimit(message.method));
      const session = res.headers.get('mcp-session-id');
      if (session && message.method === 'initialize' && packet.result) {
        check(/^[\x21-\x7e]{1,1024}$/.test(session));
        this.#session = session;
      }
      return packet;
    } finally {
      if (res.body && !res.body.locked) void res.body.cancel().catch(() => {});
    }
  }
  async close() {
    if (this.closed) return;
    this.#dead = true;
    if (!this.#session) return;
    // Session termination is optional on legacy servers. Never follow a
    // redirect with a bearer token or a session identifier.
    try {
      const res = await fetch(this.#url, {
        method:'DELETE', redirect:'error', credentials:'omit', signal:AbortSignal.timeout(2000),
        headers:{...this.#headers, 'MCP-Protocol-Version':this.#version, 'Mcp-Session-Id':this.#session}
      });
      await res.body?.cancel();
    } catch {}
  }
}

// All returned content is data. Keep identifiers intact or discard them.
// Renderer code must use textContent or HTML escaping for every string.
function boundedJSON(value, {schema = false} = {}) {
  let budget = schema ? 12000 : 8000;
  const maxDepth = schema ? 32 : 24;
  function visit(item, depth) {
    check(--budget >= 0 && depth <= maxDepth, 'MCP data is too complex.');
    if (item == null || typeof item === 'string' || typeof item === 'boolean' || Number.isFinite(item)) return;
    check(typeof item === 'object');
    for (const [key, v] of Object.entries(item)) {
      check(!['__proto__', 'constructor', 'prototype'].includes(key) && plain(key, 512), 'Unsupported MCP field name.');
      visit(v, depth+1);
    }
  }
  visit(value, 0);
  const text = JSON.stringify(value);
  check(schema ? Buffer.byteLength(text) <= 192 * 1024 : text.length <= MAX_TEXT, 'MCP data is too large.');
  return text;
}

function content(block) {
  check(record(block));
  if (typeof block.text === 'string') return block.text;
  if (block.type === 'resource') return content(block.resource);
  if (block.type === 'resource_link' && typeof block.uri === 'string') return block.uri;
  return '[Non-text content omitted]';
}

function resultText(result, field) {
  const entries = result[field] ?? [];
  check(Array.isArray(entries) && entries.length <= 2048 &&
    (Array.isArray(result[field]) || record(result.structuredContent)));
  const lines = entries.map(item => {
    if (field !== 'messages') return content(item);
    check(['assistant', 'user'].includes(item?.role));
    return (item.role === 'user' ? 'User' : 'Assistant') + '\n' + content(item.content);
  });
  if (record(result.structuredContent)) {
    const extra = boundedJSON(result.structuredContent);
    if (!lines.includes(extra)) lines.push(extra);
  }
  return lines.join('\n\n');
}

const groups = [
  ['tools','tools/list','tools'],
  ['resources','resources/list','resources'],
  ['templates','resources/templates/list','resourceTemplates'],
  ['prompts','prompts/list','prompts']
];
class McpClient {
  #config;
  #timeout;
  #transport;
  #protocol = MODERN;
  #next = 0;
  #controller = new AbortController();
  #active = false;
  #ready = false;
  #capabilities;
  #headers = new Map();
  #catalog;
  #listedRevision;
  constructor(config, {timeoutMs = 30000} = {}) {
    this.#config = validateConfig(config);
    check(Number.isInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= 900000, 'Check the MCP timeout.');
    this.#timeout = timeoutMs;
  }
  get connected() {
    return this.#ready && !this.#transport.closed && !this.#controller.signal.aborted;
  }
  // Observe changes without initiating unsolicited requests. A notification
  // arriving during pagination must still invalidate the completed list.
  get toolsChanged() {
    return !!this.#catalog && this.#transport.toolRevision !== this.#listedRevision;
  }
  #clean(s) {
    if (typeof s !== 'string') return '';
    // Some servers echo headers in diagnostics or example results.
    const hidden = [this.#config.token, this.#transport.session,
      ...Object.entries(this.#config.env || {}).filter(([key,value]) =>
        /token|key|secret|bearer|password|passphrase|auth|credential/i.test(key) || value.length >= 8
      ).map(([,value]) => value)];
    // A fixed one-character sentinel avoids amplifying server content
    // when several credentials overlap or contain the replacement text.
    for (const secret of hidden) if (secret) s = s.replaceAll(secret, '\0');
    return visible(s.replaceAll('\0', '[redacted]'));
  }
  #identifier(value, max = 256) {
    check(plain(value, max) && value.trim() && this.#clean(value) === value, 'Invalid MCP identifier.');
    return value;
  }
  async #run(options, fn) {
    check(!this.#active, 'Wait for the current MCP request to finish.');
    const ms = options?.timeoutMs ?? this.#timeout;
    check(Number.isInteger(ms) && ms > 0 && ms <= 900000, 'Check the MCP timeout.');
    const timeout = AbortSignal.timeout(ms);
    const signal = AbortSignal.any([this.#controller.signal, timeout, ...(options?.signal ? [options.signal] : [])]);
    this.#active = true;
    try {
      signal.throwIfAborted();
      const value = await fn(signal);
      signal.throwIfAborted();
      return value;
    } catch (error) {
      if (timeout.aborted) throw new McpError('The MCP request timed out. Check the server before retrying.');
      if (signal.aborted) throw new DOMException('MCP request stopped.', 'AbortError');
      if (error instanceof McpError) throw error;
      throw new McpError('Could not communicate with the MCP server. Check its settings and availability.');
    } finally { this.#active = false; }
  }
  async #rpc(method, params, signal) {
    signal.throwIfAborted();
    check(!this.#transport.closed, disconnected);
    const notice = method === 'notifications/initialized';
    const id = notice ? undefined : ++this.#next;
    if (this.#protocol === MODERN) {
      params = {...params, _meta:{
        'io.modelcontextprotocol/protocolVersion':MODERN,
        'io.modelcontextprotocol/clientInfo':clientInfo,
        'io.modelcontextprotocol/clientCapabilities':{}
      }};
    }
    const packet = await this.#transport.send({jsonrpc:'2.0', id, method, params}, this.#protocol, signal,
      method === 'tools/call' ? this.#headers.get(params.name) : undefined);
    signal.throwIfAborted();
    if (notice || (method === 'server/discover' && packet === null)) return null;
    return response(packet, id);
  }
  async connect(options) {
    check(!this.#transport && !this.#active && !this.#controller.signal.aborted, 'Create a new MCP connection.');
    try {
      return await this.#run(options, async signal => {
        const local = this.#config.transport === 'stdio';
        this.#transport = local ? new Stdio(this.#config) : new Http(this.#config);
        // The stateless revision uses server/discover. Older stdio
        // servers can silently ignore a request before initialize.
        const probe = local ? AbortSignal.any([signal, AbortSignal.timeout(Math.min(2500, Math.ceil(this.#timeout/3)))]) : signal;
        let info;
        try {
          info = await this.#rpc('server/discover', {}, probe);
        } catch (error) {
          signal.throwIfAborted();
          if (!probe.aborted && (!Number.isInteger(error.code) || [-32020,-32021,-32022].includes(error.code))) throw error;
        }
        let server;
        if (info?.supportedVersions) {
          check(Array.isArray(info.supportedVersions) && info.supportedVersions.includes(MODERN), unsupported);
          server = info._meta?.['io.modelcontextprotocol/serverInfo'];
        } else {
          this.#protocol = LEGACY[0];
          try {
            info = await this.#rpc('initialize', {protocolVersion:this.#protocol, capabilities:{}, clientInfo}, signal);
          } catch (error) {
            // A local server slow to start (uvx or npx fetching it the first
            // time) answered the probe after it timed out, now serves the newer
            // protocol and refuses initialize with -32022 (0.75).
            if (!local || error.code !== -32022) throw error;
            info = { protocolVersion: MODERN };
          }
          if (local && info?.protocolVersion === MODERN) {
            // Ask it again, with the full timeout.
            this.#protocol = MODERN;
            info = await this.#rpc('server/discover', {}, signal);
            check(Array.isArray(info?.supportedVersions) && info.supportedVersions.includes(MODERN), unsupported);
            server = info._meta?.['io.modelcontextprotocol/serverInfo'];
          } else {
            check(LEGACY.includes(info.protocolVersion) && (local || info.protocolVersion !== '2024-11-05'), unsupported);
            this.#protocol = info.protocolVersion;
            server = info.serverInfo;
            await this.#rpc('notifications/initialized', {}, signal);
          }
        }
        check(record(info.capabilities));
        this.#capabilities = Object.fromEntries(['tools','resources','prompts'].map(key =>
          [key, record(info.capabilities[key])]));
        this.#ready = true;
        return {serverInfo:{name:this.#clean(server?.name).slice(0, 160), version:this.#clean(server?.version).slice(0, 80)},
          protocolVersion:this.#protocol, capabilities:{...this.#capabilities}};
      });
    } catch (error) {
      await this.close();
      throw error;
    }
  }
  #item(group, entry, headers) {
    check(record(entry));
    const name = this.#identifier(entry.name);
    const item = {name, description:this.#clean(entry.description).slice(0,2048)};
    if (group === 'tools') {
      check(record(entry.inputSchema));
      const raw = boundedJSON(entry.inputSchema, {schema:true});
      check(this.#clean(raw) === raw);
      item.inputSchema = entry.inputSchema;
      if (this.#protocol === MODERN && this.#config.transport === 'http') headers.set(name, parameterHeaders(entry.inputSchema));
    } else if (group === 'prompts') {
      const args = entry.arguments ?? [];
      check(Array.isArray(args) && args.length <= 128);
      item.arguments = args.map(arg => ({
        name:this.#identifier(arg?.name), description:this.#clean(arg.description).slice(0,1024), required:arg.required === true
      }));
    } else {
      const key = group === 'resources' ? 'uri' : 'uriTemplate';
      item[key] = this.#identifier(entry[key], 4096);
      item.mimeType = this.#clean(entry.mimeType).slice(0,128);
    }
    return item;
  }
  async list(options) {
    check(this.connected, disconnected);
    return this.#run(options, async signal => {
      const revision = this.#transport.toolRevision;
      const result = {tools:[], resources:[], templates:[], prompts:[], truncated:false};
      const headers = new Map();
      const catalog = {};
      let remaining = MAX_WIRE;
      for (const [group, method, key] of groups) {
        const seen = catalog[group] = new Set();
        if (!this.#capabilities[method.split('/')[0]]) continue;
        let cursor;
        const cursors = new Set();
        for (let page = 0; page < 8; page++) {
          let data;
          try { data = await this.#rpc(method, cursor ? {cursor} : {}, signal); }
          catch (error) {
            if (error.code === -32601 && ['resources','templates'].includes(group)) break;
            throw error;
          }
          check(Array.isArray(data[key]));
          if (data[key].length > 250) result.truncated = true;
          for (const row of data[key].slice(0, 250)) {
            if (seen.size >= 250) { result.truncated = true; break; }
            const id = group === 'resources' ? row?.uri : group === 'templates' ? row?.uriTemplate : row?.name;
            if (seen.has(id)) { result.truncated = true; continue; }
            let item;
            try { item = this.#item(group, row, headers); }
            catch { result.truncated = true; continue; }
            const size = Buffer.byteLength(JSON.stringify(item));
            if (size > remaining) { result.truncated = true; break; }
            remaining -= size;
            seen.add(item.uri ?? item.uriTemplate ?? item.name);
            result[group].push(item);
          }
          cursor = data.nextCursor;
          if (!cursor) break;
          check(plain(cursor, 8192) && !cursors.has(cursor), 'Invalid MCP pagination cursor.');
          if (seen.size >= 250 || page === 7) { result.truncated = true; break; }
          cursors.add(cursor);
        }
      }
      this.#headers = headers;
      this.#catalog = catalog;
      this.#listedRevision = revision;
      return result;
    });
  }
  async #action(group, id, args, options) {
    check(this.connected, disconnected);
    return this.#run(options, async signal => {
      const read = group === 'resources';
      this.#identifier(id, read ? 4096 : 256);
      check(this.#catalog?.[group].has(id) ||
        (read && this.#catalog?.templates.size && /^[a-z][a-z0-9.+-]*:[^\s{}]+$/i.test(id)),
        'Refresh the MCP catalog and select an available item.');
      const params = read ? {uri:id} : {name:id, arguments:args};
      if (!read) {
        check(record(args) && (group !== 'prompts' || Object.values(args).every(v => typeof v === 'string')),
          'Pass a JSON object. Prompt arguments must be strings.');
        boundedJSON(args);
      }
      const [method, field] = read ? ['resources/read','contents'] :
        group === 'tools' ? ['tools/call','content'] : ['prompts/get','messages'];
      const result = await this.#rpc(method, params, signal);
      const text = this.#clean(resultText(result, field));
      return {text:text.slice(0, MAX_TEXT).toWellFormed(), isError:result.isError === true, truncated:text.length > MAX_TEXT};
    });
  }
  callTool(name, args = {}, options) { return this.#action('tools', name, args, options); }
  readResource(uri, options) { return this.#action('resources', uri, undefined, options); }
  getPrompt(name, args = {}, options) { return this.#action('prompts', name, args, options); }
  async close() {
    this.#controller.abort();
    this.#ready = false;
    await this.#transport?.close();
  }
}

module.exports = {McpClient, validateConfig};
