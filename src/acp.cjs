'use strict';
// Agent Client Protocol (0.54, platform parity phase 5). With per-command review on,
// an Antigravity reply runs through `agy acp` instead of print mode, so Antigravity's
// own permission requests reach Maxwell: each terminal command waits for the
// user's approval card, and everything else is decided here by the chat's access
// (Project edits): file reads and edits inside the project are allowed, anything
// outside it, native MCP tools and other actions are refused. Nothing is ever allowed
// "always", so every command is asked about.
// Pictures (0.60): print mode takes none, so an Antigravity reply with pictures also runs
// here, as image blocks, when agy says it accepts them (promptCapabilities.image). Without
// per-command review, its requests are decided by the chat's access as in print mode:
// reads, and edits where allowed, inside the project; commands are refused with a note.
// Grok Build's ACP server runs commands it considers safe (such as mkdir) without
// asking, so it keeps its print-mode rules; see docs/PLATFORM-PARITY.md.
// OpenCode (0.68) runs every reply here. Maxwell's inline config makes it ask before
// every tool, requests are decided as above (commands also run unasked at Full access),
// and an edit or command that completes without having asked stops the reply.
// Branch (0.88): a chat branched from the latest reply continues a copy of the
// agent's session (session/fork, when the agent advertises it); Antigravity in print
// mode gets its copy from forkSession first. Reasoning shown (0.88, Settings): the
// agent's thought chunks come back apart from the reply.
// Spec: https://agentclientprotocol.com (protocol version 1, JSON-RPC over stdio).
const childProcess = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const PROTOCOL = 1;
const IDLE_MS = 15 * 60_000;
const MAX_MS = 120 * 60_000;
const MAX_LINE = 8 * 1024 * 1024;
const PREAMBLE = 'Maxwell access for this reply: you can read, search and edit files in this project. ' +
  'Limit local file access to this project; never inspect parent directories, user profiles or global configuration. ' +
  'Each terminal command asks the user for approval in Maxwell, so run only the commands the request needs. ' +
  'If the user declines a command, do not retry it or work around it; report what could not be checked. ' +
  'Native MCP tools are not available. Never claim an action you did not perform.\n\n';
// Extra folders (0.85) the user added to the chat widen where files may be accessed.
const LIMIT = 'Limit local file access to this project; never inspect parent directories, user profiles or global configuration. ';
const limit = extras => extras?.length ? require('./folders.cjs').scope(extras) + ' ' : LIMIT;
// The access a reply has from its policy (0.60), with command review or Full-access commands (0.68).
function preamble(policy, review = false, extras = []) {
  if (!policy) return PREAMBLE.replace(LIMIT, limit(extras));
  const commands = review ? 'Each terminal command asks the user for approval in Maxwell, so run only the commands the request needs. ' +
      'If the user declines a command, do not retry it or work around it; report what could not be checked. '
    : policy.commands ? 'You can run terminal commands inside this project when the request needs them. '
    : 'Terminal commands are not available in this reply, so do not run any; say which commands would be needed instead. ';
  return 'Maxwell access for this reply: ' + (policy.edits ? 'you can read, search and edit files in this project. '
    : policy.reads ? 'you can read and search files in this project, but not edit them. ' : 'answer from the supplied chat context; do not read local files. ') +
    limit(extras) +
    commands + 'Native MCP tools are not available. Never claim an action you did not perform.\n\n';
}
const NO_IMAGES = 'This Antigravity version cannot read pictures. Update Antigravity, switch to Claude, Codex or an API assistant, or remove the pictures.';
const noImages = name => name === 'Antigravity' ? NO_IMAGES : 'This ' + name + ' version or model cannot read pictures. Switch models or assistants, or remove the pictures.';
// Kinds that change the project or run something; OpenCode must have asked first.
const GUARDED = ['edit', 'delete', 'move', 'execute'];

// One JSON-RPC peer over a child's stdio. Requests from the agent go to onRequest,
// notifications to onNotify; replies to our requests settle their promises.
function peer(child, { onRequest, onNotify, onActivity }) {
  let next = 0, buffer = '', closed = null;
  const pending = new Map();
  const write = message => { if (!closed) child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n'); };
  function fail(error) {
    if (closed) return;
    closed = error;
    for (const p of pending.values()) p.reject(error);
    pending.clear();
  }
  function handle(message) {
    onActivity?.();
    if (message.id !== undefined && message.method === undefined) {
      const p = pending.get(message.id);
      if (!p) return;
      pending.delete(message.id);
      if (message.error) p.reject(Object.assign(Error(String(message.error.message || 'ACP error').slice(0, 400)), { rpc: message.error }));
      else p.resolve(message.result ?? {});
    } else if (typeof message.method === 'string' && message.id !== undefined) {
      Promise.resolve().then(() => onRequest(message.method, message.params || {}))
        .then(result => write({ id: message.id, result }),
          error => write({ id: message.id, error: { code: error?.code === -32601 ? -32601 : -32603, message: String(error?.message || 'Failed').slice(0, 200) } }));
    } else if (typeof message.method === 'string') onNotify(message.method, message.params || {});
  }
  child.stdout.setEncoding('utf8').on('data', chunk => {
    buffer += chunk;
    if (buffer.length > MAX_LINE) return fail(Error('Antigravity sent a message larger than 8 MB.'));
    let n;
    while ((n = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, n).trim();
      buffer = buffer.slice(n + 1);
      if (!line) continue;
      let message;
      try { message = JSON.parse(line); } catch { continue; }
      if (message && typeof message === 'object') handle(message);
    }
  });
  return {
    request(method, params) {
      if (closed) return Promise.reject(closed);
      const id = ++next;
      return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); write({ id, method, params }); });
    },
    notify(method, params) { write({ method, params }); },
    fail,
    get closed() { return closed; }
  };
}

// Drive-letter paths can arrive as /C:/Users/…; locations may be file URIs.
function localFile(value) {
  if (typeof value !== 'string' || !value || value.length > 4096 || value.includes('\0')) return null;
  let v = value;
  if (/^file:\/\//i.test(v)) { try { v = require('node:url').fileURLToPath(v); } catch { return null; } }
  if (/^\/[A-Za-z]:[\\/]/.test(v)) v = v.slice(1);
  return v;
}
function insideRoot(root, full) {
  const rel = path.relative(root, full);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return false;
  return process.platform !== 'win32' || full.toLowerCase().startsWith(path.resolve(root).toLowerCase());
}
// In the project, or in one of the chat's extra folders (0.85). Relative paths are from the project.
function inside(cwd, value, extras = []) {
  const file = localFile(value);
  if (!file) return false;
  const full = path.resolve(cwd, file);
  return [cwd, ...extras].some(root => insideRoot(root, full));
}
// Every path a tool call names: its locations, and path-like input fields.
function paths(call) {
  const out = [];
  for (const l of Array.isArray(call?.locations) ? call.locations : []) if (typeof l?.path === 'string') out.push(l.path);
  for (const input of [call?.rawInput, call?.args]) {
    if (!input || typeof input !== 'object') continue;
    for (const [key, value] of Object.entries(input)) if (/path|file|dir|target|cwd/i.test(key) && typeof value === 'string') out.push(value);
  }
  return out;
}
function commandOf(call) {
  const input = call?.rawInput && typeof call.rawInput === 'object' ? call.rawInput : call?.args || {};
  for (const key of ['CommandLine', 'commandLine', 'command', 'cmd']) if (typeof input[key] === 'string') return { command: input[key], reason: String(input.toolSummary || input.description || '') };
  return { command: typeof call?.title === 'string' ? call.title : '', reason: '' };
}
// Decide one permission request. approve(command) shows the user's review card; without
// it (a picture reply without per-command review, 0.60) commands are refused unseen.
async function decide(params, cwd, approve, policy = { reads: true, edits: true, web: true }, extras = []) {
  const call = params?.toolCall || {};
  const options = Array.isArray(params?.options) ? params.options : [];
  const pick = kinds => options.find(o => kinds.includes(o?.kind) && typeof o.optionId === 'string')?.optionId;
  const allow = pick(['allow_once']), reject = pick(['reject_once', 'reject_always']);
  const answer = ok => ok && allow ? { outcome: { outcome: 'selected', optionId: allow } }
    : reject ? { outcome: { outcome: 'selected', optionId: reject } } : { outcome: { outcome: 'cancelled' } };
  const kind = typeof call.kind === 'string' ? call.kind : 'other';
  const named = paths(call);
  const contained = named.every(p => inside(cwd, p, extras));
  if (kind === 'execute') {
    // A command whose working folder lies outside the project and its extra folders is refused unseen.
    if (!contained) return { ...answer(false), note: 'outside' };
    const { command, reason } = commandOf(call);
    if (typeof approve !== 'function') return policy.commands ? { ...answer(true), command, approved: true, unreviewed: true } : { ...answer(false), command, refused: true };
    const approved = !!(await approve({ command, reason })) && !!allow;
    return { ...answer(approved), command, approved };
  }
  if (['edit', 'delete', 'move'].includes(kind)) return answer(policy.edits && contained && named.length > 0);
  if (['read', 'search'].includes(kind)) return answer(policy.reads && contained);
  if (kind === 'think') return answer(true);
  if (kind === 'fetch') return answer(policy.web && /read_url|search_web|web_search|fetch_url/i.test(String(call.name || call.title || '')) && !/execute_url/i.test(String(call.name || '')));
  return answer(false);
}

const id2 = update => String(update?.toolCallId ?? '');
// PDFs sent as documents (0.90): up to 5 and 32 MB, checked as for the API assistants.
function validDocuments(list) {
  if (list === undefined) return [];
  if (!Array.isArray(list) || list.length > 5) throw Error('Send up to 5 PDFs as documents at a time.');
  let total = 0;
  return list.map(d => {
    if (!d || typeof d.name !== 'string' || !/\.pdf$/i.test(d.name) || d.name.length > 255 || /[\x00-\x1f]/.test(d.name) ||
        d.mime !== 'application/pdf' || typeof d.data !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(d.data) || !d.data.startsWith('JVBERi')) throw Error('A PDF could not be prepared. Attach it again.');
    total += d.data.length * 3 / 4;
    if (total > 32 * 1024 * 1024) throw Error('PDFs over 32 MB in total cannot be sent as documents. Turn the option off to send their text.');
    const uri = typeof d.path === 'string' && path.isAbsolute(d.path) ? require('node:url').pathToFileURL(d.path).href : 'file:///' + encodeURIComponent(d.name);
    return { data: d.data, uri };
  });
}
async function runAcp(options) {
  const cli = require('./cli.cjs');
  const { findCli, tokens, activityLog, failure, terminate, checkSession } = cli._internal;
  const { prompt, model = '', effort = '', cwd, signal, onDelta, onStatus, session, approveCommand, policy, reasoning } = options;
  // Extra folders (0.85), checked again now: existing, not protected, not inside the project.
  const extras = require('./folders.cjs').usable(options.folders, cwd);
  const id = options.id === 'opencode' ? 'opencode' : 'antigravity', guarded = id === 'opencode';
  const name = id === 'opencode' ? 'OpenCode' : 'Antigravity';
  signal?.throwIfAborted();
  if (typeof prompt !== 'string' || !prompt.trim()) throw Error('Enter a prompt.');
  // Per-command review passes approveCommand; a picture reply without it passes the access policy.
  if (typeof approveCommand !== 'function' && !policy) throw Error('Command review is not ready.');
  const images = require('./images.cjs').validRequestImages(options.images);
  const documents = validDocuments(options.documents);
  checkSession(session, id);
  const choice = cli.cliModelArgs(id, model, effort);
  const modelId = choice[0] === '--model' ? choice[1] : '';
  const found = await findCli(id);
  if (!found.available) throw Error(found.detail);
  const env = cli.childEnv(id, effort);
  if (id === 'opencode') env.OPENCODE_CONFIG_CONTENT = cli.opencodeConfig((await cli._internal.compat(id, found.path).catch(() => ({}))).version);
  if (!fs.statSync(cwd, { throwIfNoEntry: false })?.isDirectory()) throw Error('Select an existing local project folder.');
  signal?.throwIfAborted();
  const child = childProcess.spawn(found.path, ['acp'], { cwd, shell: false, windowsHide: true, env, stdio: ['pipe', 'pipe', 'pipe'] });
  const log = activityLog(cwd);
  let context, text = '', stderr = '', waiting = 0, sessionId = '', usage, idleTimer, ceiling, settled = false, thought = '', block = '';
  const seen = new Map(), asked = new Set();
  // Thought chunks of one message share a messageId; a new one starts a new paragraph.
  const think = (chunk, messageId) => {
    if (reasoning !== true || typeof chunk !== 'string' || thought.length >= 40000) return;
    if (messageId !== undefined && messageId !== block && thought) thought += '\n\n';
    if (messageId !== undefined) block = messageId;
    thought += chunk;
  };
  const declined = [], refused = [];
  return new Promise((resolve, reject) => {
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(idleTimer); clearTimeout(ceiling);
      signal?.removeEventListener('abort', cancel);
      rpc.fail(Error('Closed.'));
      try { child.stdin.end(); } catch {}
      terminate(child);
      const activity = log.result();
      if (error) { if (activity && typeof error === 'object' && !error.activity) error.activity = activity; reject(error); }
      else resolve({ ...value, ...(activity && { activity }) });
    };
    const idle = () => {
      clearTimeout(idleTimer);
      // Late messages after the reply settled must not start a new idle timer.
      if (!waiting && !settled) idleTimer = setTimeout(() => finish(Object.assign(Error(name + ' reported no progress for 15 minutes. Changes may be saved. Check your project before continuing.'), { code: 'CLI_IDLE_TIMEOUT' })), IDLE_MS);
    };
    ceiling = setTimeout(() => finish(Object.assign(Error(name + ' exceeded the 120-minute total runtime limit. Changes may be saved. Check your project before continuing.'), { code: 'CLI_MAX_DURATION' })), MAX_MS);
    const pendingPermissions = new Set();
    const rpc = peer(child, {
      onActivity: idle,
      onNotify(method, params) {
        if (method !== 'session/update' || (sessionId && params.sessionId !== sessionId)) return;
        const u = params.update || {};
        if (u.sessionUpdate === 'agent_message_chunk' && u.content?.type === 'text' && typeof u.content.text === 'string') {
          text += u.content.text;
          onDelta?.(u.content.text);
        } else if (u.sessionUpdate === 'usage_update') { context = require('./context-meter.cjs').valid({ used: u.used, size: u.size }) || context; }
        else if (u.sessionUpdate === 'agent_thought_chunk') { onStatus?.('Thinking'); if (u.content?.type === 'text') think(u.content.text, u.messageId); }
        else if (u.sessionUpdate === 'tool_call' || u.sessionUpdate === 'tool_call_update') {
          const id = String(u.toolCallId || '');
          const call = { ...seen.get(id), ...Object.fromEntries(Object.entries(u).filter(([, v]) => v != null)) };
          seen.set(id, call);
          if (typeof call.title === 'string' && call.status !== 'completed' && call.status !== 'failed') onStatus?.(call.title.slice(0, 120));
          // OpenCode was told to ask first; a change or command that never asked means its own rules overrode Maxwell's.
          if (guarded && call.status === 'completed' && GUARDED.includes(call.kind) && !asked.has(id2(u))) {
            if (sessionId) rpc.notify('session/cancel', { sessionId });
            finish(Object.assign(Error('OpenCode ran ' + JSON.stringify(String(call.title || call.kind).slice(0, 120)) + ' without asking Maxwell, so Maxwell stopped the reply. ' +
              'Check managed or global OpenCode permission settings, and review the changes with Review and undo.'), { code: 'ACP_UNASKED' }));
            return;
          }
          if (call.status === 'completed') {
            const kind = { edit: 'edits', delete: 'edits', move: 'edits', execute: 'commands', read: 'reads', search: 'searches' }[call.kind];
            if (kind) log.add(kind, kind === 'edits' ? localFile(paths(call)[0]) || '' : undefined, id);
          }
        }
      },
      async onRequest(method, params) {
        if (method !== 'session/request_permission') throw Object.assign(Error('Method not found'), { code: -32601 });
        if (signal?.aborted || params.sessionId !== sessionId) return { outcome: { outcome: 'cancelled' } };
        if (params.toolCall?.toolCallId != null) asked.add(String(params.toolCall.toolCallId));
        waiting++;
        clearTimeout(idleTimer);
        const token = {};
        pendingPermissions.add(token);
        try {
          let decision;
          // ACP: a request pending when the user stops is answered "cancelled".
          try { decision = await decide(params, cwd, typeof approveCommand === 'function' ? approveCommand : null, policy || undefined, extras); }
          catch (error) { if (signal?.aborted) return { outcome: { outcome: 'cancelled' } }; throw error; }
          if (decision.refused) refused.push(decision.command);
          else if (decision.command !== undefined && !decision.approved) declined.push(decision.command);
          return signal?.aborted ? { outcome: { outcome: 'cancelled' } } : { outcome: decision.outcome };
        } finally { pendingPermissions.delete(token); waiting--; idle(); }
      }
    });
    const cancel = () => {
      if (sessionId) rpc.notify('session/cancel', { sessionId });
      setTimeout(() => finish(new DOMException('Stopped.', 'AbortError')), 3000).unref?.();
    };
    signal?.addEventListener('abort', cancel, { once: true });
    child.on('error', () => finish(Error(id === 'opencode' ? 'Could not launch opencode. Check your OpenCode installation.' : 'Could not launch agy. Check your Antigravity installation.')));
    child.stdin.on('error', () => {});
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr = (stderr + chunk).slice(-8192); });
    child.on('close', code => finish(failure(id, stderr || name + ' stopped (exit ' + code + ').')));
    idle();
    (async () => {
      const init = await rpc.request('initialize', { protocolVersion: PROTOCOL,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: { name: 'maxwell', title: 'Maxwell', version: require('../package.json').version } });
      if (init.protocolVersion !== PROTOCOL) throw Error('This ' + name + ' version speaks a different ACP version. Update ' + name + '.');
      if (images.length && init.agentCapabilities?.promptCapabilities?.image !== true) throw Object.assign(Error(noImages(name)), { code: 'AGY_NO_IMAGES' });
      let opened;
      // Extra folders go to agents that advertise them; the full list is resent on resume, as ACP requires.
      const roots = extras.length && init.agentCapabilities?.sessionCapabilities?.additionalDirectories ? { additionalDirectories: extras } : {};
      if (session?.mode === 'resume' && session.fork) {
        // An agent that cannot fork starts afresh from the transcript, as for a missing session.
        if (!init.agentCapabilities?.sessionCapabilities?.fork) throw Object.assign(Error(name + ' cannot branch its session.'), { code: 'SESSION_MISSING' });
        try { opened = await rpc.request('session/fork', { sessionId: session.id, cwd, mcpServers: [], ...roots }); }
        catch (e) { throw Object.assign(Error(name + ' could not branch its earlier session.'), { code: 'SESSION_MISSING', cause: e }); }
        if (typeof opened?.sessionId !== 'string' || !opened.sessionId) throw Error(name + ' did not start a session.');
        sessionId = opened.sessionId;
      } else if (session?.mode === 'resume') {
        try { opened = await rpc.request('session/resume', { sessionId: session.id, cwd, mcpServers: [], ...roots }); }
        catch (e) { throw Object.assign(Error(name + ' could not find its earlier session.'), { code: 'SESSION_MISSING', cause: e }); }
        sessionId = session.id;
      } else {
        const created = await rpc.request('session/new', { cwd, mcpServers: [], ...roots });
        if (typeof created.sessionId !== 'string' || !created.sessionId) throw Error(name + ' did not start a session.');
        sessionId = created.sessionId;
        opened = created;
      }
      if (id === 'opencode') {
        // OpenCode's modes are its agents: plan when this reply may not edit, build otherwise, if it offers them.
        const modes = (opened?.modes?.availableModes || []).map(m => m?.id);
        const mode = policy?.edits ? 'build' : 'plan';
        if (modes.includes(mode)) await rpc.request('session/set_mode', { sessionId, modeId: mode });
        // Its model is a config option with provider/model values.
        if (modelId) await rpc.request('session/set_config_option', { sessionId, configId: 'model', value: modelId });
      } else {
        // Default mode asks before commands. A chosen model applies to this session.
        await rpc.request('session/set_mode', { sessionId, modeId: 'default' });
        if (modelId) await rpc.request('session/set_model', { sessionId, modelId });
      }
      signal?.throwIfAborted();
      const result = await rpc.request('session/prompt', { sessionId, prompt: [
        ...images.map(({ mime, data }) => ({ type: 'image', mimeType: mime, data })),
        // PDFs (0.90): the file itself, which Antigravity and OpenCode both read (checked live).
        ...documents.map(d => ({ type: 'resource', resource: { uri: d.uri, mimeType: 'application/pdf', blob: d.data } })),
        { type: 'text', text: preamble(policy, typeof approveCommand === 'function', extras) + prompt }] });
      const u = result.usage || {};
      usage = tokens(id, { input_tokens: u.inputTokens, output_tokens: u.outputTokens, cached_input_tokens: u.cachedReadTokens });
      if (signal?.aborted || result.stopReason === 'cancelled') throw new DOMException('Stopped.', 'AbortError');
      if (result.stopReason === 'refusal') throw Error(name + ' declined this request.');
      // After a declined command Antigravity may end the turn without a word. Say what happened.
      if (!text.trim() && !declined.length && !refused.length) throw failure(id, stderr || 'empty reply');
      const quote = c => '`' + String(c).slice(0, 200).replace(/`/g, "'") + '`';
      let reply = text.trim() ? text : declined.length ? name + ' stopped after you declined ' + quote(declined.at(-1)) + '.'
        : name + ' stopped after asking to run ' + quote(refused.at(-1)) + '.';
      if (refused.length) reply += '\n\n*Maxwell note: commands are off in a reply with pictures unless per-command review is on, so ' +
        (refused.length === 1 ? quote(refused[0]) + ' did' : refused.length + ' commands did') + ' not run.*';
      if (declined.length && text.trim()) reply += '\n\n*Maxwell note: you declined ' + (declined.length === 1 ? 'one command' : declined.length + ' commands') + ', so anything that depended on ' + (declined.length === 1 ? 'it' : 'them') + ' was not checked.*';
      if (reply !== text) onDelta?.(reply.slice(text.length));
      const shown = thought.trim().slice(0, 40000);
      finish(null, { text: reply, ...(usage && { usage }), ...(modelId && { model: modelId }), ...(session && { session: sessionId }), ...(shown && { reasoning: shown }), ...(context && { context }) });
    })().catch(error => finish(signal?.aborted ? new DOMException('Stopped.', 'AbortError') : error));
  });
}

// Branch for Antigravity in print mode (0.88): copy a session over ACP without a prompt
// and return the copy's ID. A missing session, or an agent without fork, is SESSION_MISSING,
// so the branch starts afresh from the transcript.
async function forkSession({ id = 'antigravity', sessionId, cwd, folders, signal }) {
  const cli = require('./cli.cjs');
  const { findCli, terminate, checkSession } = cli._internal;
  checkSession({ mode: 'resume', id: sessionId }, id);
  signal?.throwIfAborted();
  if (!fs.statSync(cwd, { throwIfNoEntry: false })?.isDirectory()) throw Error('Select an existing local project folder.');
  const extras = require('./folders.cjs').usable(folders, cwd);
  const name = id === 'opencode' ? 'OpenCode' : 'Antigravity';
  const found = await findCli(id);
  if (!found.available) throw Error(found.detail);
  const child = childProcess.spawn(found.path, ['acp'], { cwd, shell: false, windowsHide: true, env: cli.childEnv(id), stdio: ['pipe', 'pipe', 'pipe'] });
  const rpc = peer(child, { onRequest: async () => ({ outcome: { outcome: 'cancelled' } }), onNotify() {} });
  child.stdin.on('error', () => {});
  child.stderr.on('data', () => {});
  let timer;
  const stop = () => { clearTimeout(timer); signal?.removeEventListener('abort', abort); rpc.fail(Error('Closed.')); try { child.stdin.end(); } catch {} terminate(child); };
  const abort = () => rpc.fail(new DOMException('Stopped.', 'AbortError'));
  signal?.addEventListener('abort', abort, { once: true });
  child.on('error', () => rpc.fail(Error('Could not launch ' + (id === 'opencode' ? 'opencode' : 'agy') + '.')));
  child.on('close', () => rpc.fail(Error(name + ' stopped before branching its session.')));
  timer = setTimeout(() => rpc.fail(Error(name + ' took too long to branch its session.')), 60_000);
  try {
    const init = await rpc.request('initialize', { protocolVersion: PROTOCOL, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      clientInfo: { name: 'maxwell', title: 'Maxwell', version: require('../package.json').version } });
    if (init.protocolVersion !== PROTOCOL || !init.agentCapabilities?.sessionCapabilities?.fork) throw Object.assign(Error(name + ' cannot branch its session.'), { code: 'SESSION_MISSING' });
    const roots = extras.length && init.agentCapabilities.sessionCapabilities.additionalDirectories ? { additionalDirectories: extras } : {};
    let forked;
    try { forked = await rpc.request('session/fork', { sessionId, cwd, mcpServers: [], ...roots }); }
    catch (e) { if (signal?.aborted) throw e; throw Object.assign(Error(name + ' could not branch its earlier session.'), { code: 'SESSION_MISSING', cause: e }); }
    checkSession({ mode: 'resume', id: forked?.sessionId }, id);
    return forked.sessionId;
  } catch (e) {
    if (signal?.aborted) throw new DOMException('Stopped.', 'AbortError');
    throw e;
  } finally { stop(); }
}

module.exports = { forkSession, PROTOCOL, PREAMBLE, NO_IMAGES, GUARDED, preamble, peer, localFile, inside, paths, commandOf, decide, runAcp };
