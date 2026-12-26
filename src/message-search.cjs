'use strict';
// Search over saved chats (0.49): titles, every message, pinned notes and
// project memory, with prefixes and typos through src/fuzzy.js. The index is
// kept in memory only, built on the first search and updated per chat when a
// chat changes, so the encrypted profile stays the only copy of the text.
// Plain substring matches that the index misses still count, after it.
const path = require('node:path');
const fuzzy = require('./fuzzy.js');
const { folderKey } = require('./workspace.cjs');

const LIMIT = 100;
const FIELD_CAP = 50_000;        // characters of one message that are indexed
const cut = value => String(value || '').slice(0, FIELD_CAP);
const indexes = new WeakMap();   // db → its index, dropped with the db

function signature(t) {
  return [t.title, (t.notes || '').length, t.folder || '', t.turns.map(m => (m.question || '').length + ',' + (m.answer || '').length).join(';')].join('\0');
}
function sync(db) {
  let store = indexes.get(db);
  if (!store) indexes.set(db, store = fuzzy.store(['title', 'text'], { title: 2 }));
  const live = new Set();
  for (const t of db.threads) {
    // Temporary chats (0.90) are never searchable.
    if (t.temporary) continue;
    live.add(t.uuid);
    store.put(t.uuid, signature(t), () => [
      { id: t.uuid + '/title', uuid: t.uuid, index: -1, kind: 'title', title: t.title, text: '' },
      ...(t.notes ? [{ id: t.uuid + '/notes', uuid: t.uuid, index: -1, kind: 'notes', title: t.title, text: cut(t.notes) }] : []),
      ...t.turns.map((m, index) => ({ id: t.uuid + '/' + index, uuid: t.uuid, index, kind: 'message', title: t.title, text: cut(m.question) + '\n' + cut(m.answer) }))]);
  }
  for (const [key, saved] of Object.entries(db.projectMemory || {})) {
    const group = 'memory:' + key;
    live.add(group);
    store.put(group, String(saved.updated) + ':' + saved.text.length, () => [{ id: group, kind: 'memory', key, title: '', text: cut(saved.text) }]);
  }
  store.keep(live);
  return store;
}
// About 120 characters around the first matched word.
function snippet(value, terms) {
  const lower = value.toLowerCase();
  const at = Math.max(0, Math.min(...terms.map(term => lower.indexOf(term)).filter(i => i >= 0), lower.length));
  return value.slice(Math.max(0, at - 35), at + 85).replace(/\s+/g, ' ').trim();
}
// The newest chat in a folder opens project memory for it.
function memoryChat(db, key) {
  return db.threads.filter(t => t.folder && folderKey(t.folder) === key).sort((a, b) => (b.updated || 0) - (a.updated || 0))[0];
}

function search(db, text) {
  const query = String(text || '').trim().slice(0, 200).toLowerCase();
  // An empty box lists chats, as before 0.49.
  if (!query) return db.threads.filter(t => !t.temporary).slice(0, LIMIT).map(t => ({ uuid: t.uuid, title: t.title, index: -1, kind: 'title', snippet: '' }));
  const results = [], seen = new Set();
  const byUuid = new Map(db.threads.map(t => [t.uuid, t]));
  for (const hit of sync(db).search(query)) {
    if (hit.id.startsWith('memory:')) {
      const key = hit.id.slice(7), chat = memoryChat(db, key);
      if (!chat || seen.has(hit.id)) continue;
      seen.add(hit.id);
      results.push({ uuid: chat.uuid, title: 'Project memory · ' + path.basename(chat.folder), index: -1, kind: 'memory', snippet: snippet(db.projectMemory[key].text, hit.terms) });
    } else {
      const [uuid, part] = [hit.id.slice(0, hit.id.lastIndexOf('/')), hit.id.slice(hit.id.lastIndexOf('/') + 1)];
      const t = byUuid.get(uuid);
      if (!t || seen.has(uuid)) continue;
      seen.add(uuid);
      const index = /^\d+$/.test(part) ? Number(part) : -1, turn = t.turns[index];
      const value = part === 'notes' ? t.notes : turn ? (fuzzy.words(turn.question).some(w => hit.terms.some(term => w.startsWith(term))) ? turn.question : turn.answer) : '';
      results.push({ uuid, title: t.title, index, kind: part === 'notes' ? 'notes' : part === 'title' ? 'title' : 'message', snippet: value ? snippet(value, hit.terms) : '' });
    }
    if (results.length === LIMIT) return results;
  }
  // Substring matches the index misses, such as part of a word ("ctor" in "vector").
  for (const t of db.threads) {
    if (seen.has(t.uuid) || t.temporary) continue;
    const match = value => String(value || '').toLowerCase().indexOf(query);
    const index = t.turns.findLastIndex(m => match(m.question) >= 0 || match(m.answer) >= 0);
    let snip = '', kind = 'title';
    if (index >= 0 || match(t.notes) >= 0) {
      const item = t.turns[index];
      const value = item ? (match(item.question) >= 0 ? item.question : item.answer) : t.notes;
      const pos = match(value);
      snip = value.slice(Math.max(0, pos - 35), pos + query.length + 85);
      kind = item ? 'message' : 'notes';
    } else if (match(t.title) < 0) continue;
    results.push({ uuid: t.uuid, title: t.title, index, kind, snippet: snip });
    if (results.length === LIMIT) break;
  }
  return results;
}

module.exports = { search, signature };
