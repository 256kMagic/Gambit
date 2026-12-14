'use strict';

const childProcess = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { childEnv } = require('./cli.cjs');

const COMMAND_TOOL = 'gambit_run_command';
const MAX_COMMAND_CHARS = 2000;
const MAX_REASON_CHARS = 300;
const MAX_OUTPUT_BYTES = 64 * 1024;
const DEFAULT_TIMEOUT_MS = 60_000;

const commandToolSchema = {
  name: COMMAND_TOOL,
  description: 'Request user approval in Gambit chat to run one shell command inside the attached project folder. Gambit prompts the user before executing and returns bounded stdout/stderr.',
  inputSchema: {
    type: 'object',
    properties: {
      command: { type: 'string', description: 'Exact command to run in the attached project folder.' },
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
  if (!command || command.length > MAX_COMMAND_CHARS || command.includes('\0')) {
    throw Error('Command must be a non-empty string under 2,000 characters.');
  }
  const reason = typeof args.reason === 'string' ? args.reason.trim().slice(0, MAX_REASON_CHARS) : '';
  if (reason.includes('\0')) throw Error('Invalid command reason.');
  return { command, reason };
}

function runApprovedCommand({ command, cwd, signal, timeoutMs = DEFAULT_TIMEOUT_MS, maxOutput = MAX_OUTPUT_BYTES }) {
  signal?.throwIfAborted();
  if (!cwd || typeof cwd !== 'string' || !path.isAbsolute(cwd) || cwd.startsWith('\\\\')) {
    return Promise.reject(Error('Select a local project folder before running a command.'));
  }
  const info = fs.lstatSync(cwd, { throwIfNoEntry: false });
  if (!info?.isDirectory()) {
    return Promise.reject(Error('The attached project folder is unavailable.'));
  }
  return new Promise((resolve, reject) => {
    const isWin = process.platform === 'win32';
    const exe = isWin
      ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe')
      : '/bin/sh';
    const args = isWin ? ['/d', '/s', '/c', command] : ['-c', command];
    const child = childProcess.spawn(exe, args, {
      cwd,
      shell: false,
      windowsHide: true,
      env: childEnv('antigravity'),
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let settled = false;
    let totalBytes = 0;
    let truncated = false;
    let timedOut = false;
    let stdout = '';
    let stderr = '';
    const append = (target, chunk) => {
      if (totalBytes >= maxOutput) { truncated = true; return target; }
      const buf = Buffer.from(chunk, 'utf8');
      const left = maxOutput - totalBytes;
      if (buf.length > left) {
        totalBytes = maxOutput;
        truncated = true;
        return target + buf.subarray(0, left).toString('utf8');
      }
      totalBytes += buf.length;
      return target + chunk;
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
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout = append(stdout, chunk); });
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr = append(stderr, chunk); });
    child.on('close', code => {
      if (settled) return;
      clear();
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
      onStatus?.('Waiting for command approval…');
      const allowed = await host.extensions.approveCommand({ cwd, command, reason }, signal, {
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
      onStatus?.('Running approved project command…');
      const result = await runner({ command, cwd, signal });
      const status = result.timedOut ? 'timeout' : result.exitCode === 0 ? 'ok' : 'error';
      const label = result.timedOut ? 'Project command (timed out)' : 'Project command (exit ' + (result.exitCode ?? 'error') + ')';
      history.push({ title: label, status });
      return result;
    }
  };
}

function mergeToolboxes(primary, secondary) {
  if (!primary) return secondary || null;
  if (!secondary) return primary;
  const secondaryNames = new Set(secondary.tools.map(t => t.name));
  return {
    tools: [...primary.tools, ...secondary.tools],
    singleUse: primary.singleUse && secondary.singleUse,
    colabOpen: primary.colabOpen,
    call(name, args) {
      return secondaryNames.has(name) ? secondary.call(name, args) : primary.call(name, args);
    }
  };
}

module.exports = {
  COMMAND_TOOL,
  commandToolSchema,
  validateCommandArgs,
  runApprovedCommand,
  createCommandToolbox,
  mergeToolboxes
};
