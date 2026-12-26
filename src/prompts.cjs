'use strict';
// Saved prompts (0.89): text the user reuses, kept in the profile and inserted
// by typing /name in the message box (or from Ctrl + K). Nothing is sent until
// the user presses Send. Names are short, lower case and unique; Maxwell's own
// slash commands keep their names.
const NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
const MAX = 100, MAX_TEXT = 8000;
const RESERVED = new Set(['new', 'temp', 'prompts', 'compare', 'swarm', 'plan', 'find', 'archive', 'help']);
function check(ok, message) { if (!ok) throw Error(message); }

// Keep only well-formed entries, as a damaged profile could hold anything.
function normalize(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set(), out = [];
  for (const p of list) {
    if (!p || typeof p !== 'object' || typeof p.id !== 'string' || !/^[\w-]{1,64}$/.test(p.id)) continue;
    if (typeof p.name !== 'string' || !NAME.test(p.name) || RESERVED.has(p.name) || seen.has(p.name)) continue;
    if (typeof p.text !== 'string' || !p.text.trim() || p.text.length > MAX_TEXT) continue;
    seen.add(p.name);
    out.push({ id: p.id, name: p.name, text: p.text, at: Number.isFinite(p.at) ? p.at : 0 });
    if (out.length >= MAX) break;
  }
  return out;
}

function save(db, data, id = () => require('node:crypto').randomUUID()) {
  check(data && typeof data === 'object', 'Enter a name and the prompt text.');
  const name = String(data.name ?? '').trim().toLowerCase().replace(/^\//, '').replace(/\s+/g, '-');
  const text = typeof data.text === 'string' ? data.text.replace(/\r\n/g, '\n') : '';
  check(NAME.test(name), 'Use a short name of letters, numbers and dashes, such as review-pr.');
  check(!RESERVED.has(name), '/' + name + ' is one of Maxwell\'s own commands. Choose another name.');
  check(text.trim() && text.length <= MAX_TEXT, 'Enter the prompt text, up to 8,000 characters.');
  const list = normalize(db.prompts);
  const editing = typeof data.id === 'string' ? list.find(p => p.id === data.id) : null;
  check(!data.id || editing, 'That prompt no longer exists.');
  check(!list.some(p => p.name === name && p !== editing), 'A prompt named /' + name + ' already exists.');
  if (editing) Object.assign(editing, { name, text, at: Date.now() });
  else {
    check(list.length < MAX, 'Keep up to 100 saved prompts. Delete one first.');
    list.push({ id: id(), name, text, at: Date.now() });
  }
  list.sort((a, b) => a.name.localeCompare(b.name));
  db.prompts = list;
  return editing || list.find(p => p.name === name);
}

function remove(db, id) {
  const list = normalize(db.prompts);
  check(list.some(p => p.id === id), 'That prompt no longer exists.');
  db.prompts = list.filter(p => p.id !== id);
}

module.exports = { NAME, MAX, MAX_TEXT, RESERVED, normalize, save, remove };
