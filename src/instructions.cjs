'use strict';
// Project instruction files, such as AGENTS.md and CLAUDE.md, for assistants
// that would not read them on their own. Codex reads AGENTS.md and Claude Code
// reads CLAUDE.md themselves, so each gets only the file it would miss. API
// assistants with project tools get the first file found. Antigravity keeps
// its own rules. Only regular files in the project root are read.
const fs = require('node:fs');
const path = require('node:path');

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

module.exports = { forChat, FILES };
