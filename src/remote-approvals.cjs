'use strict';
// Approve or deny Gambit tool calls and commands from another device, such as
// a phone, through a relay you run, for example Merlin's Telegram bridge.
//
// Off by default. Gambit opens no port. It runs one command over SSH with your
// existing SSH configuration and keys:
//
//   ssh <host> <command> request   JSON request on stdin; prints {"decision":"approve"|"deny"|"expired"}
//   ssh <host> <command> cancel ID  the request was answered in Gambit or stopped
//   ssh <host> <command> notify     JSON {assistant,status} on stdin, for finished replies
//   ssh <host> <command> ping       prints {"ok":true}
//
// A request carries only the assistant, the kind of action, the MCP server and
// tool name, and the expiry. Command lines, tool arguments, file paths and
// message text never leave the PC. The chat title is included only if chosen.
// The first answer wins: a decision in Gambit cancels the remote card.
const childProcess = require('node:child_process');

const HOST = /^[A-Za-z0-9][A-Za-z0-9._@-]{0,99}$/;
const COMMAND = /^[A-Za-z0-9_./-]+(?: [A-Za-z0-9_./=-]+){0,5}$/;
const SAFE = /[^\p{L}\p{N} ._:/()&+,'-]/gu;

function clean(text, max) { return String(text ?? '').replace(SAFE, ' ').replace(/\s+/g, ' ').trim().slice(0, max); }

function checkSettings(data = {}) {
  const enabled = data.enabled === true;
  const host = typeof data.host === 'string' ? data.host.trim() : '';
  const command = typeof data.command === 'string' ? data.command.trim() : '';
  if (enabled || host) if (!HOST.test(host)) throw Error('Enter an SSH host name or alias from your SSH config, such as merlin-lab.');
  if (enabled || command) if (command.length > 200 || !COMMAND.test(command)) throw Error('Enter the relay command, such as /opt/merlin-telegram/gambit_approval.py.');
  return { enabled, host, command, title: data.title === true, finished: data.finished === true };
}
function settings(prefs = {}) {
  try { return checkSettings(prefs.remote || {}); } catch { return { enabled: false, host: '', command: '', title: false, finished: false }; }
}

function defaultRunner({ host, command, verb, arg, input, timeout, signal }) {
  return new Promise((resolve, reject) => {
    const args = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', '-o', 'ServerAliveInterval=15', '-T', '--', host,
      command + ' ' + verb + (arg ? ' ' + arg : '')];
    const child = childProcess.execFile('ssh', args, { windowsHide: true, timeout, maxBuffer: 64 * 1024, signal },
      (error, stdout) => error ? reject(error) : resolve(stdout));
    child.stdin.end(input === undefined ? '' : JSON.stringify(input));
  });
}

class RemoteApprovals {
  constructor({ getPrefs, runner = defaultRunner, log = () => {} }) {
    Object.assign(this, { getPrefs, runner, log });
    this.open = new Map();
  }
  get config() { return settings(this.getPrefs()); }
  get on() { const c = this.config; return c.enabled && !!c.host && !!c.command; }
  payload(review, chatTitle) {
    const c = this.config;
    return { id: review.ticket, kind: review.kind === 'command' ? 'command' : 'tool',
      assistant: clean(review.provider, 40), server: clean(review.server, 60), tool: clean(review.tool, 80),
      ...(c.title && chatTitle && { chat: clean(chatTitle, 80) }), expires: review.expiresAt };
  }
  // Offer a pending review remotely. `finish(ok)` is the same callback the
  // Gambit approval card uses, so whichever answer comes first wins.
  offer(review, finish, chatTitle) {
    if (!this.on || !/^[0-9a-f-]{36}$/.test(review.ticket || '')) return;
    const controller = new AbortController();
    this.open.set(review.ticket, controller);
    const c = this.config;
    const timeout = Math.max(5_000, Math.min(review.expiresAt - Date.now() + 5_000, 15 * 60_000));
    this.runner({ host: c.host, command: c.command, verb: 'request', input: this.payload(review, chatTitle), timeout, signal: controller.signal })
      .then(out => {
        if (!this.open.has(review.ticket)) return;
        this.open.delete(review.ticket);
        let reply;
        try { reply = JSON.parse(String(out).trim().split('\n').at(-1)); } catch { reply = null; }
        if (reply?.decision === 'approve') finish(true, 'remote');
        else if (reply?.decision === 'deny') finish(false, 'remote');
        // "expired" or anything else leaves the decision to Gambit's own timer.
      })
      .catch(error => {
        this.open.delete(review.ticket);
        if (!controller.signal.aborted) this.log('Remote approval unavailable: ' + (error?.code || error?.name || 'error'));
      });
  }
  // The review was answered in Gambit, stopped or expired.
  settle(ticket) {
    const controller = this.open.get(ticket);
    if (!controller) return;
    this.open.delete(ticket);
    controller.abort();
    const c = this.config;
    this.runner({ host: c.host, command: c.command, verb: 'cancel', arg: ticket, timeout: 20_000 }).catch(() => {});
  }
  finished(assistant, status) {
    const c = this.config;
    if (!this.on || !c.finished || !['finished', 'failed', 'needs-approval'].includes(status)) return;
    this.runner({ host: c.host, command: c.command, verb: 'notify', input: { assistant: clean(assistant, 40), status }, timeout: 20_000 }).catch(() => {});
  }
  async test(data) {
    const c = checkSettings({ ...data, enabled: true });
    const out = await this.runner({ host: c.host, command: c.command, verb: 'ping', timeout: 20_000 })
      .catch(error => { throw Error('The relay did not answer: ' + String(error?.message || error).split('\n')[0].slice(0, 160)); });
    let reply;
    try { reply = JSON.parse(String(out).trim().split('\n').at(-1)); } catch { reply = null; }
    if (reply?.ok !== true) throw Error('The relay answered, but not with {"ok":true}. Check the command.');
    return { ok: true, name: clean(reply.name || '', 60) };
  }
  stopAll() { for (const ticket of [...this.open.keys()]) this.settle(ticket); }
}

module.exports = { RemoteApprovals, checkSettings, settings, clean };
