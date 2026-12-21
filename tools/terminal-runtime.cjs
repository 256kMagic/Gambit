'use strict';
// The files of the pinned node-pty runtime that the x64 Windows terminal needs.
// Setup installs them under app\terminal\node_modules\node-pty, next to
// Maxwell.exe. Sources, build scripts, tests, maps and debug symbols stay out.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const VERSION = '1.1.0';
const PREFIX = path.join('terminal', 'node_modules', 'node-pty');
const REQUIRED = ['package.json', 'LICENSE', 'lib\\index.js', 'lib\\windowsTerminal.js', 'lib\\windowsPtyAgent.js',
  'lib\\windowsConoutConnection.js', 'lib\\worker\\conoutSocketWorker.js', 'lib\\shared\\conout.js',
  'prebuilds\\win32-x64\\conpty.node', 'prebuilds\\win32-x64\\conpty_console_list.node',
  'prebuilds\\win32-x64\\conpty\\conpty.dll', 'prebuilds\\win32-x64\\conpty\\OpenConsole.exe'];

function walk(dir, prefix = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    assert(/^[\w.-]+$/.test(entry.name) && (entry.isFile() || entry.isDirectory()), 'Unexpected runtime entry ' + entry.name);
    const rel = path.join(prefix, entry.name);
    return entry.isFile() ? [rel] : walk(path.join(dir, entry.name), rel);
  });
}

function wanted(rel) {
  if (rel === 'package.json' || rel === 'LICENSE') return true;
  if (rel.startsWith('lib' + path.sep)) return rel.endsWith('.js') && !/\.test\.js$|testUtils/.test(rel);
  if (rel.startsWith(path.join('prebuilds', 'win32-x64') + path.sep)) return !rel.endsWith('.pdb');
  return false;
}

// Returns [{ rel, src }] with rel relative to the app folder, sorted.
function runtimeFiles(dir) {
  const real = fs.realpathSync(dir);
  const meta = JSON.parse(fs.readFileSync(path.join(real, 'package.json'), 'utf8'));
  assert.equal(meta.name, 'node-pty', 'Not the node-pty runtime: ' + real);
  assert.equal(meta.version, VERSION, 'Install the pinned node-pty ' + VERSION + ' with the tools lockfile.');
  const files = walk(real).filter(wanted).sort();
  for (const need of REQUIRED) assert(files.includes(need.split('\\').join(path.sep)), 'The terminal runtime is missing ' + need);
  return files.map(rel => ({ rel: path.join(PREFIX, rel), src: path.join(real, rel) }));
}

// Every folder holding a file, and each parent up to the app folder, deepest
// first, so the uninstaller can remove them in order.
function folders(rels) {
  const dirs = new Set();
  for (const rel of rels) {
    for (let dir = path.dirname(rel); dir && dir !== '.'; dir = path.dirname(dir)) dirs.add(dir);
  }
  return [...dirs].sort((a, b) => b.split(path.sep).length - a.split(path.sep).length || (a < b ? 1 : -1));
}

module.exports = { VERSION, PREFIX, runtimeFiles, folders };
