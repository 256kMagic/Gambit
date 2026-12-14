'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { pathToFileURL } = require('node:url');
const { discoverExtras } = require('../src/project-extras.cjs');

function fixture(t) {
  const temp = fs.mkdtempDisposableSync(path.join(os.tmpdir(),'gambit-extras-'));
  t.after(() => temp.remove());
  const home = temp.path, env = { APPDATA:path.join(home,'roaming') };
  function location(relative) {
    const file = path.join(home,relative);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    return file;
  }
  function write(relative,value) {
    const file = location(relative);
    fs.writeFileSync(file,typeof value === 'string' ? value : JSON.stringify(value));
    return file;
  }
  function database(relative,init) {
    const file = location(relative);
    const db = new DatabaseSync(file);
    try { init(db); } finally { db.close(); }
    return file;
  }
  const uri = name => pathToFileURL(path.join(home,name)).href;
  return {home,env,uri,write,database,discover:ids => discoverExtras({home,env,ids})};
}

test('both Antigravity summary databases supply only folder URIs and modification dates',async t => {
  const f = fixture(t);
  const stamp = '2026-12-12 14:15:16.123456+00:00';
  const expected = [];
  for (const source of ['antigravity-cli','antigravity']) {
    const project = path.join(f.home,source+' #1');
    const second = path.join(f.home,'same folder');
    const file = f.database('.gemini/'+source+'/conversation_summaries.db',db => {
      db.exec('CREATE TABLE conversation_summaries(workspace_uris TEXT, last_modified_time TEXT, title TEXT, preview TEXT)');
      const put = db.prepare('INSERT INTO conversation_summaries VALUES (?,?,?,?)');
      put.run('',stamp,'private title','private preview');
      put.run(JSON.stringify([f.uri(source+' #1'),f.uri('same folder'),'file://remote/server','ssh://remote/folder']),
        stamp,'private title','private preview');
    });
    expected.push(...[project,second].map(folder=>({id:'antigravity',folder,updated:Date.parse(stamp)})));
    const before = fs.statSync(file);
    const {rows,issues} = await f.discover(['antigravity']);
    assert.deepEqual(rows,expected);
    assert.deepEqual(issues,[]);
    assert.equal(fs.statSync(file).mtimeMs,before.mtimeMs);
    assert.deepEqual(fs.readdirSync(path.dirname(file)),['conversation_summaries.db']);
  }
});

test('Windows IDE discovery ignores recent files, multi-root descriptors, remote locations and unrelated state',async t => {
  const f = fixture(t);
  const base = 'roaming/Antigravity/User/';
  f.write(base+'workspaceStorage/one/workspace.json',{folder:f.uri('A B')});
  f.write(base+'workspaceStorage/two/workspace.json',{workspace:f.uri('remote.code-workspace')});
  f.write(base+'globalStorage/storage.json',{
    backupWorkspaces:{folders:[{folderUri:f.uri('backup')}]},
    openedPathsList:{workspaces3:[{folderUri:'vscode-remote://host/folder'}]},
    windowsState:{lastActiveWindow:{folder:f.uri('active')}}
  });
  f.database(base+'globalStorage/state.vscdb',db => {
    db.exec('CREATE TABLE ItemTable(key TEXT PRIMARY KEY, value BLOB)');
    const put = db.prepare('INSERT INTO ItemTable VALUES (?,?)');
    put.run('unrelated',Buffer.from('malformed'));
    put.run('history.recentlyOpenedPathsList',Buffer.from(JSON.stringify({entries:[
      {folderUri:f.uri('recent')},{fileUri:f.uri('private.txt')},{folderUri:f.uri('x.code-workspace')},
      {folderUri:'file://host/share'},{folderUri:'\\\\host\\share'},{folderUri:'relative/path'}
    ]})));
  });
  const {rows,issues} = await f.discover();
  assert.deepEqual(issues,[]);
  assert.deepEqual(rows.map(r=>r.folder).sort(),['A B','active','backup','recent'].map(x=>path.join(f.home,x)).sort());
  assert.ok(rows.every(r=>r.id==='antigravity' && Number.isSafeInteger(r.updated) && r.updated > 0));
});

test('Gemini reads the project registry and root markers without traversing projects or chats',async t => {
  const f = fixture(t);
  f.env.GEMINI_CLI_HOME = path.join(f.home,'custom');
  f.write('custom/.gemini/projects.json',{projects:{[path.join(f.home,'one')]:'alias','invalid':'relative'}});
  f.write('custom/.gemini/tmp/alias/.project_root',path.join(f.home,'two')+'\n');
  f.write('custom/.gemini/tmp/alias/chats/session.json','malformed');
  f.write('.gemini/config/projects/id.json',{projectResources:{workspaces:[{workspaceUri:f.uri('three')}]},
    sidecar:{workspaceUri:f.uri('not-a-project')}});
  f.write('.gemini/projects.json','wrong home');
  const {rows,issues} = await f.discover();
  assert.deepEqual(issues,[]);
  assert.deepEqual(rows.map(r=>r.folder).sort(),['one','two','three'].map(x=>path.join(f.home,x)).sort());
});

test('only explicit Nyquest registries are eligible and filtering never touches other providers',async t => {
  const f = fixture(t);
  f.write('.nyquest/sessions/session.json',{cwd:path.join(f.home,'private')});
  f.write('.nyquest/ctx/hash/index.json','malformed');
  f.write('.nyquest/config.json','malformed');
  f.write('.gemini/projects.json','malformed');
  assert.deepEqual(await f.discover(['nyquest']),{rows:[],issues:[]});
  const folder = path.join(f.home,'example');
  f.write('.nyquest/projects.json',{projects:[{folder,updated:1700000000}]});
  assert.deepEqual(await f.discover(['nyquest']),{rows:[{id:'nyquest',folder,updated:1700000000000}],issues:[]});
  assert.deepEqual(await f.discover([]),{rows:[],issues:[]});
  assert.deepEqual(await f.discover(['antigravity']),{rows:[],issues:['antigravity']});
});

test('partial reads retain valid results and report only provider IDs',async t => {
  const f = fixture(t);
  f.write('.gemini/antigravity-cli/conversation_summaries.db','not a database');
  f.write('.gemini/projects.json','truncated metadata');
  f.write('.nyquest/workspaces.json','truncated metadata');
  f.database('.gemini/antigravity/conversation_summaries.db',db => {
    db.exec('CREATE TABLE conversation_summaries(workspace_uris TEXT, last_modified_time INTEGER)');
    const put = db.prepare('INSERT INTO conversation_summaries VALUES (?,?)');
    put.run(JSON.stringify([f.uri('usable')]),1700000000000);
    put.run('{bad entry',1700000000000);
  });
  const result = await f.discover();
  assert.deepEqual(result,{rows:[{id:'antigravity',folder:path.join(f.home,'usable'),updated:1700000000000}],
    issues:['antigravity','nyquest']});
});
