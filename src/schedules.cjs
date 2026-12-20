'use strict';
// Scheduled tasks: a saved prompt that an assistant answers on a schedule.
// Runs are read-only by design: no file edits, commands through Nyquest Maxwell, MCP
// tools or conversation history. Each run is a fresh request with the saved
// prompt, so its cost stays predictable. Results go to the task's own chat.
// A run is skipped, never queued, when its limits or the provider's would be
// exceeded or another run of it is still going.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { labels, providers, agents, thread } = require('./core.cjs');
const costs = require('./costs.cjs');

const MAX = 20;
const HOUR = 3_600_000;
const CATCH_UP = 6 * HOUR;
const DAYS = [0, 1, 2, 3, 4, 5, 6];

function check(ok, message) { if (!ok) throw Error(message); }
function text(value, max, name) {
  check(typeof value === 'string' && value.trim() && value.length <= max && !value.includes('\0'), 'Enter ' + name + ' of up to ' + max + ' characters.');
  return value.trim();
}

// When a task should next run after `from`.
function nextRun(task, from) {
  if (task.every) {
    const base = Math.max(task.lastRun || 0, task.created || 0);
    const next = base + task.every * HOUR;
    return next > from ? next : from + task.every * HOUR;
  }
  const [h, m] = task.at.split(':').map(Number);
  for (let i = 0; i <= 7; i++) {
    const d = new Date(from);
    d.setDate(d.getDate() + i);
    d.setHours(h, m, 0, 0);
    if (d.getTime() > from && task.days.includes(d.getDay())) return d.getTime();
  }
  return null;
}

function validate(host, data, existing) {
  const title = text(data.title, 80, 'a name');
  const prompt = text(data.prompt, 8000, 'a prompt');
  check(providers.includes(data.provider), 'Choose an assistant.');
  check(typeof data.model === 'string' && data.model.length <= 200 && (!data.model || /^[a-zA-Z0-9][a-zA-Z0-9_.:@/+\-]*$/.test(data.model)), 'Check the model name.');
  let folder = '';
  if (data.folder) {
    check(agents.includes(data.provider), 'Only Codex, Claude and Antigravity can read a project folder.');
    check(typeof data.folder === 'string' && path.isAbsolute(data.folder) && !data.folder.startsWith('\\\\') &&
      fs.statSync(data.folder, { throwIfNoEntry: false })?.isDirectory(), 'Choose an existing local project folder.');
    folder = data.folder;
  }
  let at = '', days = [], every = 0;
  if (data.every) {
    check(Number.isInteger(data.every) && data.every >= 1 && data.every <= 24, 'Run every 1 to 24 hours.');
    every = data.every;
  } else {
    check(typeof data.at === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(data.at), 'Enter a time such as 07:30.');
    check(Array.isArray(data.days) && data.days.length && data.days.every(d => DAYS.includes(d)), 'Choose at least one day.');
    at = data.at;
    days = [...new Set(data.days)].sort();
  }
  const maxCost = data.maxCost === undefined || data.maxCost === null || data.maxCost === '' ? 0 : data.maxCost;
  check(Number.isFinite(maxCost) && maxCost >= 0 && maxCost <= 1000, 'Enter a daily cost cap from 0 to 1,000 dollars.');
  check(costs.BILLED.has(data.provider) ? maxCost > 0 : true, 'Set a daily cost cap for billed API assistants.');
  const now = Date.now();
  const task = { id: existing?.id || randomUUID(), title, prompt, provider: data.provider, model: data.model.trim(), folder,
    at, days, every, maxCost: Math.round(maxCost * 100) / 100, enabled: data.enabled !== false,
    created: existing?.created || now, lastRun: existing?.lastRun || 0, chat: existing?.chat || '', last: existing?.last || null };
  task.next = task.enabled ? nextRun(task, now) : null;
  return task;
}

class Scheduler {
  constructor(host) {
    this.host = host;
    this.running = new Map();
  }
  get db() { return this.host.db; }
  list() {
    return (this.db.schedules || []).map(t => ({ ...t, running: this.running.has(t.id) }));
  }
  save(data) {
    const list = this.db.schedules ??= [];
    const existing = data.task ? list.find(t => t.id === data.task) : null;
    check(!data.task || existing, 'This scheduled task was removed.');
    check(existing || list.length < MAX, 'Remove a scheduled task before adding another (limit ' + MAX + ').');
    const task = validate(this.host, data, existing);
    if (existing) Object.assign(existing, task); else list.push(task);
    return task;
  }
  remove(id) {
    check(!this.running.has(id), 'Wait for this task’s run to finish.');
    this.db.schedules = (this.db.schedules || []).filter(t => t.id !== id);
  }
  // Called every 30 seconds. Missed runs within six hours run once.
  async tick(now = Date.now()) {
    if (this.host.lock) return; // A dialog or profile change is open. Try again next tick.
    const due = (this.db.schedules || []).filter(t => t.enabled && t.next && t.next <= now && !this.running.has(t.id));
    for (const task of due) {
      if (now - task.next > CATCH_UP) {
        task.last = { at: now, status: 'skipped', note: 'Nyquest Maxwell was closed at the scheduled time.' };
        task.next = nextRun(task, now);
        this.host.save();
        continue;
      }
      await this.run(task.id, now).catch(() => {});
    }
  }
  spentToday(task, now) {
    const today = new Date(now).setHours(0, 0, 0, 0);
    const { prices } = costs.settings(this.db.prefs);
    return (this.db.usage || []).filter(e => e.schedule === task.id && e.at >= today && e.usage)
      .reduce((n, e) => n + (costs.estimate(e.usage, e.model, prices) || 0), 0);
  }
  // Reasons a run must not start. Skips are recorded, never retried.
  blocked(task, now) {
    const host = this.host;
    if (host.exclusive) return 'A swarm, plan or media job was running.';
    if (agents.includes(task.provider) ? !host.clis[task.provider]?.available || host.sessions[task.provider] === false
      : !host.view().connections[task.provider]?.available) return labels[task.provider] + ' was not connected.';
    if (task.maxCost && this.spentToday(task, now) >= task.maxCost) return 'Today’s cost cap of ' + costs.money(task.maxCost) + ' was reached.';
    try { costs.guard(this.db, task.provider, now); } catch (error) { return error.message; }
    const today = new Date(now).setHours(0, 0, 0, 0);
    const sends = (this.db.usage || []).filter(e => e.id === task.provider && e.at >= today).length;
    if (sends >= (this.db.configs[task.provider]?.budget || 50)) return labels[task.provider] + ' reached its daily send budget.';
    if (task.folder && !fs.statSync(task.folder, { throwIfNoEntry: false })?.isDirectory()) return 'The project folder is unavailable.';
    return '';
  }
  async run(id, now = Date.now(), manual = false) {
    const host = this.host, db = this.db;
    const task = (db.schedules || []).find(t => t.id === id);
    check(task, 'This scheduled task was removed.');
    check(!this.running.has(id), 'This task is already running.');
    if (!manual) task.next = nextRun(task, now);
    const reason = this.blocked(task, now);
    if (reason) {
      task.last = { at: now, status: 'skipped', note: reason };
      host.save();
      if (manual) throw Error(reason);
      return task.last;
    }
    // The task's own chat, created on the first run.
    let chat = db.threads.find(t => t.uuid === task.chat);
    if (!chat) {
      chat = thread(task.provider);
      chat.title = ('Scheduled · ' + task.title).slice(0, 120);
      chat.scheduled = task.id;
      db.threads.push(chat);
      task.chat = chat.uuid;
    }
    const controller = new AbortController();
    const request = randomUUID();
    const options = host.options(task.provider);
    const model = task.model || options.model || '';
    const entry = { id: task.provider, at: now, request, state: 'pending', schedule: task.id, ...(model && { model }) };
    db.usage = db.usage.filter(e => e.at >= now - 31 * 86_400_000);
    db.usage.push(entry);
    task.lastRun = now;
    task.last = { at: now, status: 'running' };
    host.save();
    this.running.set(id, controller);
    const question = task.prompt;
    const stamp = new Date(now).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
    const prompt = 'This is a scheduled task named ' + JSON.stringify(task.title) + ', run on ' + stamp +
      '. Work read-only: do not create, edit or delete files, and do not run commands that change anything. Answer the request below.\n\n' + question;
    const agent = agents.includes(task.provider);
    let cwd = task.folder;
    if (agent && !cwd) {
      cwd = path.join(host.blank, 'scheduled', task.id.slice(0, 8));
      fs.mkdirSync(cwd, { recursive: true });
    }
    const chatId = chat.uuid;
    let response, failure, failureUsage;
    try {
      const args = { ...options, model, prompt, signal: controller.signal, onDelta: () => {}, onStatus: () => {},
        ...(agent && { cwd, allowEdits: false, accessLevel: 'read', ...(task.provider === 'antigravity' && { chatAccess: task.folder ? 'project' : 'empty' }) }) };
      response = await (agent ? host.cli.runCli(args) : host.api.runApi(args));
      check(response?.text?.trim(), 'The assistant returned an empty reply.');
    } catch (error) {
      failure = controller.signal.aborted ? 'Stopped.' : String(error?.message || 'Request failed.').slice(0, 300);
      failureUsage = error?.usage;
    } finally {
      this.running.delete(id);
    }
    // Another command may have replaced the profile while the provider ran.
    while (host.transaction) await host.transaction.promise;
    const live = host.db;
    const current = (live.schedules || []).find(t => t.id === id);
    const record = live.usage.find(e => e.request === request);
    const target = live.threads.find(t => t.uuid === chatId);
    const usage = response?.usage || failureUsage || undefined;
    if (record) {
      record.state = failure ? 'failed' : 'ok';
      if (usage) record.usage = usage;
      if (typeof response?.model === 'string') record.model = response.model.slice(0, 200);
    }
    const used = record?.model || model;
    const cost = usage ? costs.estimate(usage, used, costs.settings(live.prefs).prices) : null;
    if (target) {
      if (failure) Object.assign(target, { failure: 'The scheduled run did not finish: ' + failure, failedProvider: task.provider });
      else {
        delete target.failure; delete target.failedProvider;
        target.turns.push({ id: task.provider, at: now, question, answer: response.text, model: used, effort: options.effort || '', ...(usage && { usage }), scheduled: true });
      }
      target.updated = Date.now();
      if (live.active !== target.uuid) target.unread = true;
    }
    if (current) current.last = { at: now, status: failure ? 'failed' : 'done', ...(failure && { note: failure }), ...(cost !== null && { cost }) };
    host.save();
    host.push?.('chatFinished', { uuid: chatId, request });
    host.push?.('schedules', this.list());
    host.remote?.finished(labels[task.provider], failure ? 'failed' : 'finished');
    return current?.last || null;
  }
  stopAll() { for (const c of this.running.values()) c.abort(); }
}

// Keep only well-formed tasks from a saved profile. A run that was going
// when Nyquest Maxwell closed is recorded as interrupted and is not repeated.
function restore(db, now = Date.now()) {
  if (!Array.isArray(db.schedules)) { delete db.schedules; return; }
  db.schedules = db.schedules.filter(t => t && typeof t.id === 'string' && typeof t.title === 'string' && typeof t.prompt === 'string' &&
    providers.includes(t.provider) && (t.every ? Number.isInteger(t.every) : Array.isArray(t.days) && typeof t.at === 'string')).slice(0, MAX);
  for (const t of db.schedules) {
    if (t.last?.status === 'running') t.last = { at: t.last.at, status: 'interrupted', note: 'Nyquest Maxwell closed during this run.' };
    if (t.enabled && !t.next) t.next = nextRun(t, now);
  }
}

module.exports = { Scheduler, nextRun, validate, restore, MAX };
