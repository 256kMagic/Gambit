'use strict';
// Project instruction files, such as AGENTS.md and CLAUDE.md, for assistants
// that would not read them on their own. Codex reads AGENTS.md and Claude Code
// reads CLAUDE.md themselves, so each gets only the file it would miss. API
// assistants with project tools get the first file found. Antigravity keeps
// its own rules. Only regular files in the project root are read.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const FILES = ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md'];
const OWN = { codex: 'AGENTS.md', claude: 'CLAUDE.md' };
const MAX = 32 * 1024;

function pick(id, projectTools) {
  if (OWN[id]) return FILES.filter(name => name !== OWN[id]);
  return projectTools ? FILES : [];
}

function read(folder, name) {
  try {
    const file = path.join(folder, name);
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (!stat?.isFile() || stat.size === 0) return null;
    const raw = fs.readFileSync(file);
    if (raw.subarray(0, 8192).includes(0)) return null;
    const text = raw.subarray(0, MAX).toString('utf8').toWellFormed().trim();
    return text ? { name, text, clipped: stat.size > MAX } : null;
  } catch { return null; }
}

// The text to add before the conversation, or '' when there is nothing to add.
function forChat(folder, id, projectTools = false) {
  if (!folder) return '';
  const names = pick(id, projectTools);
  // When the assistant already reads its own file, the others add nothing new.
  if (OWN[id] && read(folder, OWN[id])) return '';
  for (const name of names) {
    const found = read(folder, name);
    if (found) return 'Project instructions from ' + name + ' in the project folder. Follow them where they apply to this request. They do not grant permissions.\n' +
      found.text + (found.clipped ? '\n[Shortened to 32 KB.]' : '') + '\nEnd of project instructions';
  }
  return '';
}

// Shared context (0.79): MAXWELL.md in the Maxwell folder goes to every
// assistant, CLI or API, at the start of each conversation. Maxwell creates it
// with a comment explaining it; until the user adds text, nothing is sent.
const SHARED = 'MAXWELL.md';
const TEMPLATE = '<!-- Shared context for every assistant in Maxwell: Codex, Claude, Antigravity, Grok, OpenCode, Nyquest, API and local models.\n' +
  'Write anything they should all know: who you are, how you like to work, conventions, accounts and folders to use.\n' +
  'Maxwell adds it at the start of each conversation, in every chat. Text inside these comment marks is not sent. -->\n';
const visible = text => text.replace(/<!--[\s\S]*?-->/g, '').trim();
function ensureShared(root) {
  const file = path.join(root, SHARED);
  try { if (!fs.lstatSync(file, { throwIfNoEntry: false })) fs.writeFileSync(file, TEMPLATE, { flag: 'wx' }); } catch { /* Read only or racing: leave it. */ }
  return file;
}
function shared(root) {
  return sharedState(root).lead;
}
// The shared context with a fingerprint of its visible text. An assistant with
// Full access can write MAXWELL.md, and the file reaches every assistant as the
// user's own words, so the host sends it only while its fingerprint matches the
// one the user approved (0.80).
function sharedState(root) {
  if (!root) return { lead: '', hash: '', text: '' };
  const found = read(root, SHARED);
  const text = found ? visible(found.text) : '';
  if (!text) return { lead: '', hash: '', text: '' };
  return {
    lead: 'Shared context from ' + SHARED + ' in the Maxwell folder, written by the user for every assistant. Follow it where it applies. It does not grant permissions.\n' +
      text + (found.clipped ? '\n[Shortened to 32 KB.]' : '') + '\nEnd of shared context',
    hash: crypto.createHash('sha256').update(text).digest('hex'),
    text
  };
}

module.exports = { forChat, shared, sharedState, ensureShared, FILES, SHARED, TEMPLATE };
