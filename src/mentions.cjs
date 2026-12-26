'use strict';
// @ in the message box (0.89): find a file in the chat's project folder by name and
// attach it as a snapshot. Only the project folder is listed, folders that hold
// generated or downloaded files are skipped, and the list is cached briefly so
// typing does not walk the folder on every key.
const fs = require('node:fs');
const path = require('node:path');

const SKIP = new Set(['.git', 'node_modules', 'dist', 'build', 'out', '.next', '.nuxt', 'target', 'bin', 'obj', '.venv', 'venv',
  '__pycache__', '.cache', '.idea', '.vs', '.vscode', 'coverage', '.gradle', '.terraform', 'vendor']);
// Files such as .env and keys are never listed or attached, as with project tools.
const { SECRET } = require('./project-tools.cjs');
const MAX_FILES = 20000, MAX_DEPTH = 8, TTL = 30_000;
const cache = new Map();

function walk(root) {
  const files = [];
  const visit = (dir, depth) => {
    if (files.length >= MAX_FILES || depth > MAX_DEPTH) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (files.length >= MAX_FILES) return;
      if (e.isSymbolicLink()) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (!SKIP.has(e.name.toLowerCase()) && !e.name.startsWith('.')) visit(full, depth + 1); }
      else if (e.isFile() && !SECRET.test(e.name)) files.push(path.relative(root, full).split(path.sep).join('/'));
    }
  };
  visit(root, 0);
  return files;
}

function filesIn(root, now = Date.now()) {
  const key = path.resolve(root).toLowerCase(), hit = cache.get(key);
  if (hit && now - hit.at < TTL) return hit.files;
  const files = walk(root);
  cache.set(key, { at: now, files });
  if (cache.size > 20) cache.delete(cache.keys().next().value);
  return files;
}

// Best matches first: the name starts with the query, then contains it, then the path does.
function find(root, query, { limit = 30, now } = {}) {
  if (!root || !fs.statSync(root, { throwIfNoEntry: false })?.isDirectory()) return [];
  const q = String(query || '').trim().toLowerCase().replace(/\\/g, '/').slice(0, 120);
  const scored = [];
  for (const rel of filesIn(root, now)) {
    const lower = rel.toLowerCase(), name = lower.slice(lower.lastIndexOf('/') + 1);
    const score = !q ? 3 : name.startsWith(q) ? 0 : name.includes(q) ? 1 : lower.includes(q) ? 2 : -1;
    if (score >= 0) scored.push([score, rel.length, rel]);
  }
  scored.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2].localeCompare(b[2]));
  return scored.slice(0, Math.min(Math.max(1, limit), 50)).map(s => s[2]);
}

// A path the user picked, checked again: relative, inside the project (links
// followed), an existing file and not a secret.
const inside = (root, full) => { const rel = path.relative(root, full); return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel); };
function resolve(root, relative) {
  if (typeof relative !== 'string' || !relative || relative.length > 1000 || relative.includes('\0') || path.isAbsolute(relative)) return '';
  const full = path.resolve(root, relative);
  if (!inside(root, full) || SECRET.test(full)) return '';
  try {
    if (!fs.statSync(full).isFile()) return '';
    return inside(fs.realpathSync(root), fs.realpathSync(full)) ? full : '';
  } catch { return ''; }
}

module.exports = { SKIP, find, resolve, filesIn, _cache: cache };
