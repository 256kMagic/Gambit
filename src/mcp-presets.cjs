'use strict';
// Starter MCP servers (0.66). A preset only fills in the Add shared server form:
// the user reviews and saves it there, and Connect asks again before the
// program runs, exactly as for a server they typed. Packages are pinned to a
// version, programs are found by full path (Node only in Program Files, as for
// plugin servers; uvx in uv's own install folders), and nothing is downloaded
// or run here.
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

const NODE_MIN = 24;
const PRESETS = [
  { id: 'filesystem', name: 'Files', kind: 'npm', pkg: '@modelcontextprotocol/server-filesystem', version: '2.5.0', folder: true,
    about: 'Read, search and edit files, limited to this chat\'s project folder.' },
  { id: 'git', name: 'Git', kind: 'uvx', pkg: 'mcp-server-git', version: '2026.12.18', folder: true, bin: 'mcp-server-git',
    about: 'Status, diffs, log and commits in this chat\'s project repository.' },
  { id: 'fetch', name: 'Fetch', kind: 'uvx', pkg: 'mcp-server-fetch', version: '2026.12.18', bin: 'mcp-server-fetch',
    about: 'Fetch a web page and return it as Markdown.' },
  { id: 'github', name: 'GitHub', kind: 'http', url: 'https://api.githubcopilot.com/mcp/readonly',
    about: 'Repositories, issues and pull requests, read only. Needs a GitHub personal access token.',
    help: 'Paste a GitHub personal access token. The /readonly address offers read tools only; remove /readonly to allow changes.' },
  { id: 'memory', name: 'Memory', kind: 'npm', pkg: '@modelcontextprotocol/server-memory', version: '2.2.4', memory: true,
    about: 'A small knowledge graph the assistants can add to and search, kept on this PC.' },
  { id: 'thinking', name: 'Sequential thinking', kind: 'npm', pkg: '@modelcontextprotocol/server-sequential-thinking', version: '2.2.2',
    about: 'A step-by-step thinking tool for long problems.' },
  { id: 'time', name: 'Time', kind: 'uvx', pkg: 'mcp-server-time', version: '2026.12.18', bin: 'mcp-server-time',
    about: 'The current time and time zone conversions.' }
];

const NODE_HELP = 'Install Node.js ' + NODE_MIN + ' or later from nodejs.org (the Windows installer puts it in Program Files), then try again.';
const UV_HELP = 'Install uv from docs.astral.sh/uv (it provides uvx), then try again. You can also choose uvx.exe yourself with Browse.';

function fail(message) { throw Error(message); }
const file = p => { try { return fs.statSync(p).isFile(); } catch { return false; } };

// Node.js from its standard install folder only.
function nodePaths(env) {
  const root = env.ProgramFiles || env.PROGRAMFILES;
  if (!root) return null;
  const dir = path.join(root, 'nodejs');
  return { node: path.join(dir, 'node.exe'), npx: path.join(dir, 'node_modules', 'npm', 'bin', 'npx-cli.js') };
}

// uvx from the uv installer, WinGet or Cargo, never from PATH.
function uvxCandidates(env) {
  const home = env.USERPROFILE, local = env.LOCALAPPDATA;
  return [
    env.UV_INSTALL_DIR && path.join(env.UV_INSTALL_DIR, 'uvx.exe'),
    home && path.join(home, '.local', 'bin', 'uvx.exe'),
    local && path.join(local, 'Microsoft', 'WinGet', 'Links', 'uvx.exe'),
    home && path.join(home, '.cargo', 'bin', 'uvx.exe')
  ].filter(p => p && path.isAbsolute(p));
}

function nodeVersion(node) {
  return new Promise(resolve => execFile(node, ['--version'], { windowsHide: true, timeout: 10000 }, (error, out) => {
    const m = !error && /^v(\d+)\./.exec(String(out).trim());
    resolve(m ? Number(m[1]) : 0);
  }));
}

// The form fields for a preset: { name, config, note }. config is checked again by validateConfig when saved.
async function resolvePreset(id, { env = process.env, folder = '', work, profile, exists = file, version = nodeVersion, mkdir = d => fs.mkdirSync(d, { recursive: true }) } = {}) {
  const preset = PRESETS.find(p => p.id === id);
  if (!preset) fail('Choose a starter server.');
  if (preset.kind === 'http') return { name: preset.name, config: { transport: 'http', url: preset.url, auth: 'bearer' }, note: preset.help };
  if (preset.folder && !folder) fail(preset.name + ' works in a project folder. Choose a folder for this chat first.');
  const args = [];
  let command;
  if (preset.kind === 'npm') {
    const paths = nodePaths(env);
    if (!paths || !exists(paths.node) || !exists(paths.npx)) fail('Node.js was not found. ' + NODE_HELP);
    const major = await version(paths.node);
    if (major < NODE_MIN) fail(preset.name + ' needs Node.js ' + NODE_MIN + ' or later' + (major ? ' (this PC has ' + major + ')' : '') + '. ' + NODE_HELP);
    command = paths.node;
    args.push(paths.npx, '--yes', preset.pkg + '@' + preset.version);
    if (preset.folder) args.push(folder);
  } else {
    command = uvxCandidates(env).find(exists);
    if (!command) fail('uvx was not found. ' + UV_HELP);
    args.push('--from', preset.pkg + '==' + preset.version, preset.bin);
    if (preset.folder) args.push('--repository', folder);
  }
  const config = { transport: 'stdio', command, args, env: {}, cwd: folder || work };
  let note = 'The first connection downloads ' + preset.pkg + ' ' + preset.version + (preset.kind === 'npm' ? ' from npm' : ' from PyPI') + '.';
  if (preset.memory) {
    const dir = path.join(profile, 'mcp-memory');
    mkdir(dir);
    config.env.MEMORY_FILE_PATH = path.join(dir, 'memory.jsonl');
    note += ' Memories are saved as plain text in ' + config.env.MEMORY_FILE_PATH + '.';
  }
  return { name: preset.name, config, note };
}

// What the renderer lists.
const catalog = () => PRESETS.map(({ id, name, kind, about, folder }) => ({ id, name, about, folder: !!folder,
  runtime: kind === 'npm' ? 'Needs Node.js ' + NODE_MIN + '+' : kind === 'uvx' ? 'Needs uv' : 'Remote server' }));

module.exports = { PRESETS, NODE_MIN, catalog, resolvePreset, nodePaths, uvxCandidates };
