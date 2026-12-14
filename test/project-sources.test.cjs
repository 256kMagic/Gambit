'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { DatabaseSync } = require('node:sqlite');
const { discoverLocal } = require('../src/project-sources.cjs');

function fixture(t) {
  const tmp = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'gambit metadata #'));
  t.after(() => tmp.remove());
  const at = (...names) => path.join(tmp.path, ...names);
  function write(name, data) {
    const file = at(name);
    fs.mkdirSync(path.dirname(file), {recursive:true});
    fs.writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data));
    return file;
  }
  function database(name, build) {
    const file = at(name);
    fs.mkdirSync(path.dirname(file), {recursive:true});
    const db = new DatabaseSync(file);
    try { build(db); } finally { db.close(); }
    return file;
  }
  return {at, write, database, discover:options => discoverLocal({home:tmp.path, ...options})};
}

test('empty profiles are normal, sources are selected explicitly and paths need not exist yet', async t => {
  const {at, write, discover} = fixture(t);
  assert.deepEqual(await discover(), {rows:[], issues:[]});
  write('.codex/.codex-global-state.json', {
    'local-projects':{id:{name:'private title',rootPaths:[at('A'), at('B'), 'relative'], updatedAt:1720000000000}},
    'electron-saved-workspace-roots':[at('C'), '\\\\server\\share\\file'],
    'active-workspace-roots':[at('A')],
    'project-order':['project-id'],
    'prompt-history':[at('hidden')]
  });
  write('.claude.json', 'malformed private data');
  assert.deepEqual(await discover({ids:['codex']}), {issues:[], rows:[
    {id:'codex',folder:at('A'),updated:1720000000000},
    {id:'codex',folder:at('B'),updated:1720000000000},
    {id:'codex',folder:at('C'),updated:0},
    {id:'codex',folder:at('A'),updated:0}
  ]});
  assert.deepEqual(await discover({ids:['claude']}), {rows:[], issues:['claude']});
  assert.deepEqual(await discover({ids:[]}), {rows:[], issues:[]});
});

test('Codex current SQLite metadata uses project roots and recent non-archived threads only', async t => {
  const {at, write, database, discover} = fixture(t);
  const env = {CODEX_HOME:at('custom'), CODEX_SQLITE_HOME:at('metadata')};
  write('metadata/state_9.sqlite', 'ignored old version');
  write('.codex/.codex-global-state.json','ignored default home');
  const file = database('metadata/state_10.sqlite', db => {
    db.exec("CREATE TABLE projects(id TEXT, updated_at_ms INTEGER, name TEXT);" +
      "CREATE TABLE project_roots(project_id TEXT, path TEXT);" +
      "CREATE TABLE threads(cwd TEXT, archived INTEGER, updated_at INTEGER, updated_at_ms INTEGER, title TEXT);" +
      "INSERT INTO projects VALUES('a', 1720000000123, 'private name')");
    db.prepare("INSERT INTO project_roots VALUES('a', ?)").run(at('A'));
    const add = db.prepare("INSERT INTO threads VALUES(?,?,?,?,'private title')");
    const b = process.platform === 'win32' ? path.toNamespacedPath(at('B')) : at('B');
    add.run(b,0,1710000000,null);
    add.run(b,0,1720000000,1720000000124);
    add.run(at('C'),0,1700000000,null);
    add.run(at('archived'),1,1740000000,null);
  });
  const before = fs.statSync(file);
  assert.deepEqual(await discover({env}), {issues:[], rows:[
    {id:'codex',folder:at('A'),updated:1720000000123},
    {id:'codex',folder:at('B'),updated:1720000000124},
    {id:'codex',folder:at('C'),updated:1700000000000}
  ]});
  assert.equal(fs.statSync(file).mtimeMs, before.mtimeMs);
  assert.deepEqual(fs.readdirSync(at('metadata')).sort(), ['state_10.sqlite','state_9.sqlite']);
});

test('older thread schemas work and unreadable SQLite keeps usable workspace metadata', async t => {
  const {at, write, database, discover} = fixture(t);
  database('.codex/state_2.sqlite', db => {
    db.exec('CREATE TABLE threads(cwd TEXT, updated_at INTEGER)');
    db.prepare('INSERT INTO threads VALUES(?,?)').run(at('old'), 1700000000);
  });
  assert.deepEqual(await discover(), {issues:[],rows:[{id:'codex',folder:at('old'),updated:1700000000000}]});
  write('.codex/state_3.sqlite', 'private invalid database');
  write('.codex/.codex-global-state.json', {'active-workspace-roots':[at('fallback')]});
  assert.deepEqual(await discover(), {issues:['codex'],rows:[{id:'codex',folder:at('fallback'),updated:0}]});
});

test('Claude Code reads selected project keys and sidecars without exposing chat or account fields', async t => {
  const {at, write, discover} = fixture(t);
  write('.claude.json', {projects:{[at('configured')]:{apiKey:'hidden',lastSessionId:'private'},ignored:{}},
    oauthAccount:{cwd:at('hidden')}});
  write('.claude/sessions/1234.json',{cwd:at('active'),startedAt:1700000000000,updatedAt:1700000000012});
  write('.claude/projects/C--ambiguous-folder/abc.jsonl','invalid transcript');
  write('.claude/projects/C--ambiguous-folder/sessions-index.json',{
    originalPath:at('original'),entries:[
      {projectPath:at('original'),modified:'2025-01-01T00:00:00Z',firstPrompt:at('hidden')},
      {projectPath:at('original'),modified:'2024-01-01T00:00:00Z'},
      {projectPath:at('additional'),fileMtime:1700000000000,summary:at('hidden')}
    ]
  });
  assert.deepEqual(await discover(), {issues:[],rows:[
    {id:'claude',folder:at('configured'),updated:0},
    {id:'claude',folder:at('active'),updated:1700000000012},
    {id:'claude',folder:at('original'),updated:Date.parse('2025-01-01T00:00:00Z')},
    {id:'claude',folder:at('additional'),updated:1700000000000}
  ]});
});

test('Claude Desktop and Cowork sessions include selected folders and skip scratch spaces and unrelated files', async t => {
  const {at, write, discover} = fixture(t);
  const env = {CLAUDE_CONFIG_DIR:at('cli'), LOCALAPPDATA:at('local'), APPDATA:at('roaming')};
  write('.claude.json', 'ignored default home');
  write('cli/.claude.json', {projects:{[at('cli-root')]:{}}});
  const base = 'local/Claude-Data/profile_1/claude-code-sessions/account/org/';
  write(base + 'local_test.json', {cwd:at('desktop'),originCwd:at('desktop'),lastActivityAt:1700000000001,
    shellFolders:[at('not-a-project')],lastPrompt:'private'});
  write(base + 'local_scratch.json',{cwd:at('scratch-workspaces','throwaway')});
  write(base + 'scheduled-tasks.json','ignored');
  write(base + 'local_test/local_nested.json','ignored');
  write('roaming/Claude/local-agent-mode-sessions/account/org/local_test.json', {
    userSelectedFolders:[at('cowork')],workspaceFolders:[{path:at('second')}],createdAt:1700000000002
  });
  const result = await discover({env});
  assert.deepEqual(result.issues,[]);
  assert.deepEqual(result.rows.sort((a,b)=>a.updated-b.updated), [
    {id:'claude',folder:at('cli-root'),updated:0},
    {id:'claude',folder:at('desktop'),updated:1700000000001},
    {id:'claude',folder:at('cowork'),updated:1700000000002},
    {id:'claude',folder:at('second'),updated:1700000000002}
  ]);
});

test('faults are isolated per source and linked metadata directories are skipped', async t => {
  const {at, write, discover} = fixture(t);
  write('outside/.codex-global-state.json',{'active-workspace-roots':[at('unexpected')]});
  try { fs.symlinkSync(at('outside'),at('.codex'),process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) {
    if (!['EPERM','ENOTSUP'].includes(error.code)) throw error;
    t.diagnostic('Junction creation unavailable. Simulating a redirected metadata path.');
    write('.codex/.codex-global-state.json',{'active-workspace-roots':[at('unexpected')]});
    const fsp = require('node:fs/promises'), realpath = fsp.realpath;
    t.mock.method(fsp, 'realpath', file => file === at('.codex/.codex-global-state.json') ?
      realpath(at('outside/.codex-global-state.json')) : realpath(file));
  }
  write('.claude.json', 'private invalid profile');
  write('.claude/sessions/1.json','private invalid session');
  write('.claude/sessions/2.json',{cwd:at('valid')});
  assert.deepEqual(await discover(), {issues:['codex','claude'],rows:[{id:'claude',folder:at('valid'),updated:0}]});
});
