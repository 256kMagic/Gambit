'use strict';
// 0.66.0: starter MCP servers fill in the reviewed Add server form.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { PRESETS, catalog, resolvePreset, uvxCandidates } = require('../src/mcp-presets.cjs');
const { validateConfig } = require('../src/mcp-client.cjs');

const env = { ProgramFiles: 'C:\\Program Files', USERPROFILE: 'C:\\Users\\Pat', LOCALAPPDATA: 'C:\\Users\\Pat\\AppData\\Local' };
const NODE = 'C:\\Program Files\\nodejs\\node.exe';
const NPX = 'C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npx-cli.js';
const UVX = 'C:\\Users\\Pat\\.local\\bin\\uvx.exe';
const base = { env, folder: 'C:\\Code\\shop', work: 'C:\\Users\\Pat\\AppData\\Roaming\\Maxwell\\work', profile: 'C:\\Users\\Pat\\AppData\\Roaming\\Maxwell',
  exists: p => [NODE, NPX, UVX].includes(p), version: async () => 24, mkdir: () => {} };

test('every starter is pinned and listed with what it needs', () => {
  assert.deepEqual(catalog().map(p => p.id), ['filesystem', 'git', 'fetch', 'github', 'memory', 'thinking', 'time']);
  for (const p of PRESETS) {
    if (p.kind === 'npm') assert.match(p.version, /^\d+\.\d+\.\d+$/, p.id);
    if (p.kind === 'uvx') assert.match(p.version, /^\d{4}\.\d+\.\d+$/, p.id);
    if (p.kind === 'http') assert.match(p.url, /^https:\/\//);
  }
  assert.deepEqual(catalog().find(p => p.id === 'git'), { id: 'git', name: 'Git', about: PRESETS[1].about, folder: true, runtime: 'Needs uv' });
});

test('Node presets run the pinned package through npx with Node from Program Files', async () => {
  const files = await resolvePreset('filesystem', base);
  assert.deepEqual(files.config, { transport: 'stdio', command: NODE, args: [NPX, '--yes', '@modelcontextprotocol/server-filesystem@2.5.0', 'C:\\Code\\shop'], env: {}, cwd: 'C:\\Code\\shop' });
  assert.equal(files.name, 'Files');
  assert.match(files.note, /downloads @modelcontextprotocol\/server-filesystem 2\.5\.0 from npm/);
  const thinking = await resolvePreset('thinking', { ...base, folder: '' });
  assert.equal(thinking.config.cwd, base.work);
  assert.deepEqual(thinking.config.args.slice(1), ['--yes', '@modelcontextprotocol/server-sequential-thinking@2.2.2']);
});

test('uv presets run the pinned package through uvx', async () => {
  const git = await resolvePreset('git', base);
  assert.deepEqual(git.config, { transport: 'stdio', command: UVX, args: ['--from', 'mcp-server-git==2026.12.18', 'mcp-server-git', '--repository', 'C:\\Code\\shop'], env: {}, cwd: 'C:\\Code\\shop' });
  const fetch = await resolvePreset('fetch', { ...base, folder: '' });
  assert.deepEqual(fetch.config.args, ['--from', 'mcp-server-fetch==2026.12.18', 'mcp-server-fetch']);
  assert.match(fetch.note, /from PyPI/);
  // uvx is looked for in uv's own folders, never PATH.
  assert.deepEqual(uvxCandidates({ ...env, UV_INSTALL_DIR: 'D:\\uv' }), ['D:\\uv\\uvx.exe', UVX,
    'C:\\Users\\Pat\\AppData\\Local\\Microsoft\\WinGet\\Links\\uvx.exe', 'C:\\Users\\Pat\\.cargo\\bin\\uvx.exe']);
  assert.deepEqual(uvxCandidates({ UV_INSTALL_DIR: 'relative' }), []);
});

test('Memory keeps its file in the Maxwell profile and says so', async () => {
  const made = [];
  const memory = await resolvePreset('memory', { ...base, mkdir: d => made.push(d) });
  const file = path.join(base.profile, 'mcp-memory', 'memory.jsonl');
  assert.deepEqual(memory.config.env, { MEMORY_FILE_PATH: file });
  assert.deepEqual(made, [path.dirname(file)]);
  assert.ok(memory.note.includes('plain text in ' + file));
});

test('GitHub is the read-only remote server with a token to paste', async () => {
  const github = await resolvePreset('github', { ...base, exists: () => false });
  assert.deepEqual(github.config, { transport: 'http', url: 'https://api.githubcopilot.com/mcp/readonly', auth: 'bearer' });
  assert.match(github.note, /personal access token/);
});

test('missing programs, old Node and a missing folder explain what to do', async () => {
  await assert.rejects(resolvePreset('filesystem', { ...base, folder: '' }), /Files works in a project folder\. Choose a folder/);
  await assert.rejects(resolvePreset('git', { ...base, folder: '' }), /Git works in a project folder/);
  await assert.rejects(resolvePreset('memory', { ...base, exists: p => p === UVX }), /Node\.js was not found\. Install Node\.js 24 or later from nodejs\.org/);
  await assert.rejects(resolvePreset('memory', { ...base, version: async () => 20 }), /Memory needs Node\.js 24 or later \(this PC has 20\)/);
  await assert.rejects(resolvePreset('memory', { ...base, version: async () => 0 }), /needs Node\.js 24 or later\. Install/);
  await assert.rejects(resolvePreset('time', { ...base, exists: p => p === NODE }), /uvx was not found\. Install uv from docs\.astral\.sh\/uv/);
  await assert.rejects(resolvePreset('memory', { ...base, env: {} }), /Node\.js was not found/);
  await assert.rejects(resolvePreset('nope', base), /Choose a starter server/);
});

test('every filled-in form passes the same checks as a typed server', async () => {
  for (const p of PRESETS) {
    const { config } = await resolvePreset(p.id, base);
    assert.deepEqual(validateConfig(config).transport, config.transport, p.id);
  }
});
