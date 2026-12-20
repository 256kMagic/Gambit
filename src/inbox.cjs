'use strict';
// One Inbox for everything that needs the user: approvals waiting, replies
// that finished in the background, failed checks, comparisons ready to
// review and an available update.
const { labels } = require('./core.cjs');

const MAX = 50;

function items(host) {
  const db = host.db, approvals = [], compares = [], replies = [], other = [];
  for (const job of host.jobs.values()) {
    if (!host.extensions.reviewFor?.(job.uuid)) continue;
    const chat = db.threads.find(t => t.uuid === job.uuid);
    if (chat) approvals.push({ kind: 'approval', uuid: chat.uuid, id: job.id, title: chat.title });
  }
  const groups = new Map();
  for (const t of db.threads) {
    if (t.compare && t.compare.kept === undefined) {
      const g = groups.get(t.compare.group) || { kind: 'compare', group: t.compare.group, title: t.compare.task.split('\n')[0].slice(0, 120), ids: [], running: 0, at: t.compare.at };
      g.ids.unshift(t.id);
      if (host.jobs.has(t.uuid) || t.pending) g.running++;
      groups.set(t.compare.group, g);
      continue;
    }
    if (!t.unread || t.uuid === db.active || host.jobs.has(t.uuid)) continue;
    const last = t.turns.at(-1);
    const kind = t.failure ? 'failed' : last?.check && !last.check.ok && !last.check.declined ? 'check' : 'reply';
    replies.push({ kind, uuid: t.uuid, id: t.failedProvider || last?.id || t.id, title: t.title, at: t.updated });
  }
  for (const g of groups.values()) if (!g.running) compares.push(g);
  replies.sort((a, b) => b.at - a.at);
  if (host.update?.found?.newer) other.push({ kind: 'update', title: 'Nyquest Maxwell ' + host.update.found.version + ' is available' });
  return [...approvals, ...compares, ...replies, ...other].slice(0, MAX);
}

const WORDS = { approval: 'needs approval', compare: 'comparison ready', failed: 'did not finish', check: 'check failed', reply: 'new reply', update: '' };

function text(host) {
  const list = items(host);
  if (!list.length) return 'Inbox is empty.';
  return 'Inbox\n' + list.slice(0, 20).map(i => '• ' + (i.kind === 'update' ? i.title
    : i.kind === 'compare' ? 'Compare ' + i.ids.map(id => labels[id]).join(', ') + ' · ' + i.title + ' · ' + WORDS[i.kind]
    : (labels[i.id] || 'Chat') + ' · ' + String(i.title).slice(0, 80) + ' · ' + WORDS[i.kind])).join('\n') +
    (list.length > 20 ? '\n…and ' + (list.length - 20) + ' more' : '');
}

module.exports = { items, text };
