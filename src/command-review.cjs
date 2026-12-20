'use strict';

const childProcess = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { childEnv } = require('./cli.cjs');
const { verifySource } = require('./projects.cjs');

const COMMAND_TOOL = 'gambit_run_command';
const MAX_COMMAND_CHARS = 2000;
const MAX_REASON_CHARS = 300;
const MAX_OUTPUT_BYTES = 64 * 1024;
const DEFAULT_TIMEOUT_MS = 60_000;
const UNSAFE_COMMAND_RE = /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/;
const UNSAFE_REASON_RE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/;

const commandToolSchema = {
  name: COMMAND_TOOL,
  description: 'Request user approval in Nyquest Maxwell chat to run one shell command inside the attached project folder. Nyquest Maxwell prompts the user before executing and returns bounded stdout/stderr.',
  inputSchema: {
    type: 'object',
    properties: {
      command: { type: 'string', description: 'Exact single-line command to run in the attached project folder.' },
      reason: { type: 'string', description: 'Brief reason why this command is needed.' }
    },
    required: ['command'],
    additionalProperties: false
  }
};

function terminateTree(child) {
  if (!child?.pid || child.exitCode != null || child.signalCode != null) return;
  if (process.platform === 'win32') {
    const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
    const fallback = () => { if (child.exitCode == null) child.kill(); };
    const killer = childProcess.spawn(exe, ['/pid', String(child.pid), '/t', '/f'],
      { shell: false, windowsHide: true, stdio: 'ignore', timeout: 4000 });
    killer.on('error', fallback).on('exit', code => { if (code !== 0) fallback(); });
  } else {
    child.kill('SIGKILL');
  }
}

function validateCommandArgs(args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    throw Error('Invalid command request arguments.');
  }
  const command = typeof args.command === 'string' ? args.command.trim() : '';
  if (!command || command.length > MAX_COMMAND_CHARS || !command.isWellFormed() || UNSAFE_COMMAND_RE.test(command)) {
    throw Error('Command must be a single-line string under 2,000 characters without control or formatting characters.');
  }
  const rawReason = typeof args.reason === 'string' ? args.reason : '';
  if (!rawReason.isWellFormed() || UNSAFE_REASON_RE.test(rawReason)) {
    throw Error('Invalid command reason.');
  }
  const reason = rawReason.replace(/[\r\n\t]+/g, ' ').trim().slice(0, MAX_REASON_CHARS);
  return { command, reason };
}

function verifyCommandDir(cwd) {
  if (!cwd || typeof cwd !== 'string' || !path.isAbsolute(cwd) || cwd.startsWith('\\\\')) {
    throw Error('Select a local project folder before running a command.');
  }
  let dir;
  try {
    dir = verifySource(cwd);
  } catch {
    throw Error('The attached project folder is unavailable or contains a linked path.');
  }
  const stat = fs.lstatSync(dir, { bigint: true, throwIfNoEntry: false });
  if (!stat?.isDirectory() || stat.isSymbolicLink()) {
    throw Error('The attached project folder is unavailable.');
  }
  return { dir, stat };
}

function trimIncompleteUtf8(buf) {
  if (!buf.length) return buf;
  let i = buf.length - 1;
  while (i >= 0 && (buf[i] & 0xC0) === 0x80) i--;
  if (i < 0) return buf.subarray(0, 0);
  const lead = buf[i];
  const expected = lead < 0x80 ? 1
    : (lead & 0xE0) === 0xC0 ? 2
    : (lead & 0xF0) === 0xE0 ? 3
    : (lead & 0xF8) === 0xF0 ? 4
    : 1;
  if (buf.length - i < expected) return buf.subarray(0, i);
  return buf;
}

function runApprovedCommand({ command, cwd, expectedDir, signal, timeoutMs = DEFAULT_TIMEOUT_MS, maxOutput = MAX_OUTPUT_BYTES }) {
  try {
    signal?.throwIfAborted();
  } catch (error) {
    return Promise.reject(error);
  }
  let verified;
  try {
    const validated = validateCommandArgs({ command });
    command = validated.command;
    verified = verifyCommandDir(cwd);
    if (expectedDir && (verified.stat.dev !== expectedDir.stat.dev || verified.stat.ino !== expectedDir.stat.ino)) {
      throw Error('The attached project folder changed during approval.');
    }
  } catch (error) {
    return Promise.reject(error);
  }
  return new Promise((resolve, reject) => {
    const isWin = process.platform === 'win32';
    const exe = isWin
      ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe')
      : '/bin/sh';
    // With /d /s /c and windowsVerbatimArguments, cmd.exe strips only the single
    // outer quote pair and preserves all inner quoted arguments verbatim.
    const args = isWin ? ['/d', '/s', '/c', '"' + command + '"'] : ['-c', command];
    const child = childProcess.spawn(exe, args, {
      cwd: verified.dir,
      shell: false,
      windowsHide: true,
      ...(isWin && { windowsVerbatimArguments: true }),
      env: childEnv('antigravity'),
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let settled = false;
    let totalBytes = 0;
    let truncated = false;
    let timedOut = false;
    const stdoutChunks = [];
    const stderrChunks = [];
    const append = (chunks, chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');
      if (totalBytes >= maxOutput) { truncated = true; return; }
      const left = maxOutput - totalBytes;
      if (buf.length > left) {
        totalBytes = maxOutput;
        truncated = true;
        chunks.push(buf.subarray(0, left));
        return;
      }
      totalBytes += buf.length;
      chunks.push(buf);
    };
    const clear = () => {
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      if (settled) return;
      clear();
      terminateTree(child);
      reject(new DOMException('Stopped.', 'AbortError'));
    };
    const timer = setTimeout(() => {
      if (settled) return;
      timedOut = true;
      terminateTree(child);
    }, timeoutMs);
    signal?.addEventListener('abort', onAbort, { once: true });
    child.on('error', () => {
      if (settled) return;
      clear();
      reject(Error('Could not launch the project shell command.'));
    });
    child.stdout.on('data', chunk => { append(stdoutChunks, chunk); });
    child.stderr.on('data', chunk => { append(stderrChunks, chunk); });
    child.on('close', code => {
      if (settled) return;
      clear();
      const rawOut = Buffer.concat(stdoutChunks);
      const rawErr = Buffer.concat(stderrChunks);
      const stdout = (truncated ? trimIncompleteUtf8(rawOut) : rawOut).toString('utf8');
      const stderr = (truncated ? trimIncompleteUtf8(rawErr) : rawErr).toString('utf8');
      resolve({ exitCode: code, timedOut, truncated, stdout, stderr });
    });
  });
}

function createCommandToolbox({ host, cwd, signal, history, onStatus, chat, request, runner = runApprovedCommand }) {
  return {
    tools: [commandToolSchema],
    singleUse: false,
    colabOpen: false,
    async call(name, args) {
      if (name !== COMMAND_TOOL) throw Error('Unknown reviewed command tool.');
      const { command, reason } = validateCommandArgs(args);
      const beforeDir = verifyCommandDir(cwd);
      onStatus?.('Waiting for command approval…');
      const allowed = await host.extensions.approveCommand({ cwd: beforeDir.dir, command, reason }, signal, {
        uuid: chat.uuid,
        id: chat.id,
        request
      });
      signal?.throwIfAborted();
      if (!allowed) {
        history.push({ title: 'Project command (declined)', status: 'declined' });
        return {
          declined: true,
          message: 'The user declined to run this command. Do not retry it; report what could not be checked and finish your answer.'
        };
      }
      const afterDir = verifyCommandDir(beforeDir.dir);
      if (afterDir.stat.dev !== beforeDir.stat.dev || afterDir.stat.ino !== beforeDir.stat.ino) {
        throw Error('The attached project folder changed during approval.');
      }
      onStatus?.('Running approved project command…');
      const result = await runner({ command, cwd: beforeDir.dir, expectedDir: beforeDir, signal });
      const status = result.timedOut ? 'timeout' : result.exitCode === 0 ? 'ok' : 'error';
      const label = result.timedOut ? 'Project command (timed out)' : 'Project command (exit ' + (result.exitCode ?? 'error') + ')';
      history.push({ title: label, status });
      return result;
    }
  };
}

// For an assistant that runs its own commands but asks first (Antigravity over ACP, 0.54):
// the same approval card, without Nyquest Maxwell running the command itself.
function createCommandApprover({ host, cwd, signal, history, onStatus, chat, request }) {
  return async ({ command, reason }) => {
    let checked;
    try { checked = validateCommandArgs({ command, reason }); }
    catch {
      history.push({ title: 'Project command (refused: not one line)', status: 'declined' });
      return false;
    }
    const dir = verifyCommandDir(cwd);
    onStatus?.('Waiting for command approval…');
    const allowed = await host.extensions.approveCommand({ cwd: dir.dir, command: checked.command, reason: checked.reason }, signal, {
      uuid: chat.uuid,
      id: chat.id,
      request
    });
    signal?.throwIfAborted();
    history.push(allowed ? { title: 'Project command (approved)', status: 'ok' } : { title: 'Project command (declined)', status: 'declined' });
    onStatus?.(allowed ? 'Running the approved command…' : 'Command declined');
    return !!allowed;
  };
}

function mergeToolboxes(primary, secondary) {
  if (!primary) return secondary || null;
  if (!secondary) return primary;
  const primaryNames = new Set(primary.tools.map(t => t.name));
  const secondaryNames = new Set(secondary.tools.map(t => t.name));
  for (const name of secondaryNames) {
    if (primaryNames.has(name)) {
      throw Error('Conflicting tool name in reviewed toolbox: ' + name);
    }
  }
  return {
    tools: [...primary.tools, ...secondary.tools],
    singleUse: Boolean(primary.singleUse || secondary.singleUse),
    colabOpen: Boolean(primary.colabOpen || secondary.colabOpen),
    call(name, args) {
      return secondaryNames.has(name) ? secondary.call(name, args) : primary.call(name, args);
    }
  };
}

module.exports = {
  COMMAND_TOOL,
  commandToolSchema,
  validateCommandArgs,
  verifyCommandDir,
  trimIncompleteUtf8,
  runApprovedCommand,
  createCommandToolbox,
  createCommandApprover,
  mergeToolboxes
};
