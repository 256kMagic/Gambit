'use strict';
// Tasks from Telegram. Text sent to the bot from the configured private chat
// goes to one Nyquest Maxwell chat, the Telegram chat, as if typed there. It runs with
// that chat's assistant, folder and access, which start as a scratch chat with
// no project and are changed only in Nyquest Maxwell. Approvals still ask as usual, and
// High-risk commands still need Nyquest Maxwell. Only replies to these tasks are sent
// back to Telegram.
const { labels, providers, thread } = require('./core.cjs');
const inbox = require('./inbox.cjs');

const NAMES = { codex: 'codex', claude: 'claude', 'claude code': 'claude', antigravity: 'antigravity', agy: 'antigravity', gemini: 'antigravity',
  openai: 'openai', gpt: 'openai', chatgpt: 'openai', anthropic: 'anthropic', grok: 'xai', xai: 'xai', 'gemini api': 'googleai', googleai: 'googleai', nyquest: 'nyquest', local: 'local' };
const HELP = ['Nyquest Maxwell tasks from Telegram',
  'Send any message to give it to the assistant in your Telegram chat in Nyquest Maxwell.',
  '/new [task] start a fresh Telegram chat (same assistant and project)',
  '/use codex|claude|antigravity|openai|anthropic|grok|googleai|nyquest|local',
  '/status what is running and waiting',
  '/inbox what needs you in Nyquest Maxwell',
  '/last send the last reply again',
  '/stop stop the current task',
  'Project folder and access are set on the Telegram chat in Nyquest Maxwell.'].join('\n');

function plain(text, max) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}

class RemoteTasks {
  constructor(host) { this.host = host; }
  get remote() { return this.host.remote; }
  say(text) { return this.remote.send(text).catch(error => this.remote.log(error?.code || 'TELEGRAM_ERROR')); }
  chat() {
    const db = this.host.db;
    return typeof db.telegramChat === 'string' ? db.threads.find(t => t.uuid === db.telegramChat) : undefined;
  }
  where(chat) {
    if (!chat) return 'No Telegram chat yet. Send a task to start one.';
    const access = chat.folder ? this.host.accessFor(chat) : 'read';
    return 'Telegram chat: ' + labels[chat.id] + ' · ' + (chat.folder ? 'project ' + plain(require('node:path').basename(chat.folder), 60) + ' · ' +
      ({ read: 'read only', edit: 'project edits', full: 'full access' }[access] || access) : 'no project folder');
  }
  async message(text) {
    while (this.host.transaction) await this.host.transaction.promise;
    const t = text.trim();
    const m = /^\/([a-z]+)(?:@\w+)?(?:\s+([\s\S]*))?$/i.exec(t);
    if (!m) return this.task(t, false);
    const cmd = m[1].toLowerCase(), arg = (m[2] || '').trim();
    if (cmd === 'start' || cmd === 'help') return this.say(HELP + '\n\n' + this.where(this.chat()));
    if (cmd === 'status') return this.say(this.status());
    if (cmd === 'inbox') return this.say(inbox.text(this.host));
    if (cmd === 'new') {
      if (this.busy(this.chat())) return this.say('Still working on the last task. Send /stop first.');
      this.create(arg, this.chat());
      return arg ? this.task(arg, false) : this.say('Started a fresh Telegram chat. ' + this.where(this.chat()));
    }
    if (cmd === 'use') return this.use(arg);
    if (cmd === 'stop') {
      const chat = this.chat(), job = chat && this.host.jobs.get(chat.uuid);
      if (!job) return this.say('Nothing is running in the Telegram chat.');
      job.controller.abort();
      return this.say('Stopping ' + labels[chat.id] + '.');
    }
    if (cmd === 'last') {
      const last = this.chat()?.turns.at(-1);
      return this.say(last ? this.result(this.chat(), last) : 'No reply yet.');
    }
    return this.say('Unknown command. Send /help.');
  }
  busy(chat) { return !!chat && (this.host.jobs.has(chat.uuid) || !!chat.pending); }
  create(text, previous) {
    const db = this.host.db;
    const chat = thread(previous?.id || this.host.db.threads.find(t => t.uuid === db.active)?.id || 'codex');
    chat.title = ('Telegram · ' + (plain(text, 100) || 'tasks')).slice(0, 120);
    chat.remote = 'telegram';
    // A fresh chat keeps the project and access the user set on the last one.
    if (previous?.folder) {
      chat.folder = previous.folder;
      if (previous.projectDir) chat.projectDir = previous.projectDir;
      if (previous.accessByFolder) chat.accessByFolder = structuredClone(previous.accessByFolder);
    }
    db.threads.unshift(chat);
    db.telegramChat = chat.uuid;
    this.host.save();
    this.host.push('refresh', { uuid: chat.uuid });
    return chat;
  }
  use(name) {
    const id = NAMES[name.toLowerCase()] || (providers.includes(name.toLowerCase()) ? name.toLowerCase() : '');
    if (!id || !providers.includes(id)) return this.say('Choose one of: codex, claude, antigravity, openai, anthropic, grok, nyquest, local.');
    const chat = this.chat() || this.create('', null);
    if (this.busy(chat)) return this.say('Still working on the last task. Send /stop first.');
    if (!this.host.view().connections[id]?.available) return this.say(labels[id] + ' is not set up in Nyquest Maxwell. Open Connections there first.');
    chat.id = id;
    delete chat.native;
    this.host.save();
    this.host.push('refresh', { uuid: chat.uuid });
    return this.say('The Telegram chat now uses ' + labels[id] + '.');
  }
  status() {
    const host = this.host, lines = [];
    for (const job of host.jobs.values()) {
      const chat = host.db.threads.find(t => t.uuid === job.uuid);
      lines.push('• ' + labels[job.id] + ' · ' + plain(chat?.title, 60) + (host.extensions.reviewFor?.(job.uuid) ? ' · waiting for approval' : job.status ? ' · ' + plain(job.status, 60) : ''));
    }
    return [lines.length ? 'Running:\n' + lines.join('\n') : 'Nothing is running.', this.where(this.chat())].join('\n\n');
  }
  result(chat, turn) {
    const head = labels[turn.id] + ' · ' + plain(chat.title, 80) + (turn.switchedFrom ? '\n' + labels[turn.id] + ' answered because ' + labels[turn.switchedFrom.id] + ' reached a limit.' : '');
    const check = turn.check ? turn.check.ok ? '\n\nCheck passed: ' + turn.check.command
      : turn.check.declined ? '\n\nCheck not run.' : turn.check.error ? '\n\nCheck could not finish.' : '\n\nCheck failed: ' + turn.check.command + ' (exit ' + turn.check.exitCode + ')' : '';
    return head + '\n\n' + turn.answer + check;
  }
  async task(text, fresh) {
    const host = this.host;
    if (host.exclusive) return this.say('Nyquest Maxwell is running a Swarm, plan or media job. Try again when it finishes.');
    let chat = fresh ? null : this.chat();
    if (this.busy(chat)) return this.say('Still working on the last task. Send /stop to stop it, or wait for the reply.');
    if (!chat) chat = this.create(text, null);
    const uuid = chat.uuid, label = labels[chat.id];
    let reply;
    try {
      reply = host.startIn(uuid, text);
      const job = host.jobs.get(uuid);
      if (job) job.remote = true;
    } catch (error) { return this.say('Could not start: ' + plain(error.message, 300)); }
    this.say(label + ' is working on it.');
    try { await reply; }
    catch (error) { return this.say('Could not start: ' + plain(error.message, 300)); }
    // A limit refusal may continue on the next assistant first.
    while (host.followUps.has(uuid)) await host.followUps.get(uuid);
    const live = host.db.threads.find(t => t.uuid === uuid);
    if (!live) return;
    if (live.failure) return this.say(label + ' could not finish: ' + plain(live.failure, 600));
    const last = live.turns.at(-1);
    if (last) return this.say(this.result(live, last));
  }
}

module.exports = { RemoteTasks, NAMES, HELP };
