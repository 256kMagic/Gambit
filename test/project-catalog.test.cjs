'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Host } = require('../src/host.cjs');

const projectUrl = 'https://claude.ai/project/12345678-1234-1234-1234-1234567890ab';

async function fixture(t) {
  const temp = fs.mkdtempDisposableSync(path.join(__dirname,'project-host-'));
  t.after(() => temp.remove());
  const base = temp.path, projectRoot = path.join(base,'Gambit Projects');
  const rows = [], issues = [], pages = [], scans = [], requests = [];
  const vault = {
    isEncryptionAvailable:() => true,
    encryptString:s => Buffer.from(s).reverse(),
    decryptString:b => Buffer.from(b).reverse().toString('utf8')
  };
  const cli = {
    discover:async () => ({codex:{available:true},claude:{available:true},antigravity:{available:true}}),
    runCli:async request => { requests.push(request); return {text:'Synthetic reply'}; }
  };
  const dialog = {directory:async () => undefined};
  function open() {
    const host = new Host({dir:path.join(base,'profile'),projectRoot,vault,cli,api:{},dialog,
      push:() => {},readMeters:async () => ({})});
    Object.assign(host.sessions,{codex:true,claude:true,antigravity:true});
    host.projectSources = async ({ids}) => {
      scans.push([...ids]);
      return {rows:structuredClone(rows),issues:[...issues]};
    };
    host.projectPages = async () => structuredClone(pages);
    return host;
  }
  const host = open(), cmd = host.command.bind(host);
  await cmd('scan');
  function folder(name) {
    const dir = path.join(base,name);
    fs.mkdirSync(dir,{recursive:true});
    return fs.realpathSync.native(dir);
  }
  async function send(text) {
    const {signature} = await cmd('preview',{text});
    return cmd('send',{text,signature});
  }
  return {host,cmd,open,base,projectRoot,folder,rows,issues,pages,scans,requests,dialog,send};
}

test('import merges provider records by folder, preserves distinct names and never writes to source projects',async t => {
  const f = await fixture(t);
  const first = f.folder('one/Board'), second = f.folder('two/Board');
  const file = path.join(first,'README.md');
  fs.writeFileSync(file,'source-only contents');
  const previous = fs.statSync(file).mtimeMs;
  f.rows.push(
    {id:'codex',folder:first,updated:100},
    {id:'codex',folder:first,updated:120},
    {id:'claude',folder:first,updated:110},
    {id:'antigravity',folder:second,updated:105}
  );
  const original = f.host.view().chat.uuid;
  const imported = await f.cmd('projectImport');
  assert.equal(imported.chat.uuid,original);
  assert.equal(imported.project,null);
  const {items,report} = await f.cmd('projects');
  assert.equal(report.added,2);
  assert.equal(report.matched,0);
  assert.deepEqual(items.map(p=>p.name).sort(),['Board','Board (2)'].sort());
  const a = items.find(p=>p.source===first), b = items.find(p=>p.source===second);
  assert.notEqual(a.key,b.key);
  assert.deepEqual(a.ids.slice().sort(),['claude','codex']);
  assert.deepEqual(b.ids,['antigravity']);
  assert.equal(a.updated,120);
  assert.equal(report.sources.find(x=>x.id==='codex').count,1);
  assert.deepEqual(fs.readdirSync(f.projectRoot),[]);
  const pinned = await f.cmd('projectPin',{key:b.key});
  assert.equal(pinned.quickProjects.find(p=>p.key===b.key).name,b.name);
  await f.cmd('projectImport');
  const again = await f.cmd('projects');
  assert.equal(again.report.added,0);
  assert.equal(again.report.matched,2);
  assert.deepEqual(again.items.map(p=>p.key).sort(),[a.key,b.key].sort());
  const restored = await f.open().command('projects');
  assert.ok(restored.items.find(p=>p.key===b.key).pinned);
  assert.equal(restored.report.matched,2);
  assert.deepEqual(fs.readdirSync(f.projectRoot),[]);
  const opened = await f.cmd('projectOpen',{key:b.key});
  assert.equal(opened.project.source,second);
  assert.equal(opened.project.name,b.name);
  assert.equal(opened.edits,false);
  const used = await f.cmd('projectUse',{dir:a.key});
  assert.equal(used.chat.uuid,opened.chat.uuid);
  assert.equal(used.project.source,first);
  assert.equal(used.edits,false);
  assert.doesNotMatch(f.host.preview('Continue').prompt,/source-only contents/);
  assert.deepEqual(fs.readdirSync(first),['README.md']);
  assert.deepEqual(fs.readdirSync(second),[]);
  assert.equal(fs.statSync(file).mtimeMs,previous);
  assert.equal(fs.readFileSync(file,'utf8'),'source-only contents');
  await f.cmd('projectPin',{key:b.key});
  assert.equal((await f.cmd('projects')).items.find(p=>p.key===b.key).pinned,false);
  assert.equal(f.requests.length,0);
});

test('opening a project resumes only its own conversation and leaves the previous draft and permissions behind',async t => {
  const f = await fixture(t);
  const source = f.folder('Existing');
  f.rows.push({id:'codex',folder:source});
  await f.cmd('projectImport');
  const {key} = (await f.cmd('projects')).items[0];
  const other = await f.cmd('projectCreate',{name:'Unrelated'});
  const uuid = other.chat.uuid;
  await f.send('Unrelated history');
  await f.cmd('draft',{uuid,text:'Unrelated draft'});
  await f.cmd('edits',{allow:true});
  const opened = await f.cmd('projectOpen',{key});
  assert.notEqual(opened.chat.uuid,uuid);
  assert.equal(opened.chat.folder,source);
  assert.equal(opened.chat.draft,'');
  assert.equal(opened.chat.turns.length,0);
  assert.equal(opened.edits,false);
  await f.send('Project-specific decision');
  assert.equal(f.requests.at(-1).cwd,source);
  assert.equal(f.requests.at(-1).allowEdits,false);
  assert.doesNotMatch(f.requests.at(-1).prompt,/Unrelated/);
  const latest = await f.cmd('new');
  await f.send('Most recent discussion');
  const back = await f.cmd('open',{uuid});
  assert.equal(back.chat.draft,'Unrelated draft');
  assert.equal(back.project.dir,other.project.dir);
  const reloaded = f.open();
  const resumed = await reloaded.command('projectOpen',{key});
  assert.equal(resumed.chat.uuid,latest.chat.uuid);
  assert.equal(resumed.chat.turns.length,1);
  assert.equal(resumed.project.dir,opened.project.dir);
  assert.equal(resumed.project.source,source);
  const next = reloaded.preview('What next?');
  assert.match(next.prompt,/Most recent discussion/);
  assert.doesNotMatch(next.prompt,/Unrelated|Project-specific decision/);
  assert.equal((await reloaded.command('projects')).items.find(p=>p.key===key).chats,2);
});

test('an existing Nyquest Maxwell chat for a working folder is retained on import and resumes under the same key',async t => {
  const f = await fixture(t);
  const source = f.folder('Original');
  f.dialog.directory = async () => source;
  const {chat} = await f.cmd('folder');
  await f.send('Keep this conversation');
  await f.cmd('new');
  f.rows.push({id:'claude',folder:source});
  await f.cmd('projectImport');
  const {items} = await f.cmd('projects');
  assert.equal(items.length,1);
  assert.deepEqual(items[0].ids.slice().sort(),['claude','gambit']);
  const {key} = items[0];
  const resumed = await f.cmd('projectOpen',{key});
  assert.equal(resumed.chat.uuid,chat.uuid);
  assert.match(f.host.preview('Continue').prompt,/Keep this conversation/);
  await f.cmd('projectImport');
  const again = await f.cmd('projects');
  assert.equal(again.report.added,0);
  assert.equal(again.items.length,1);
  assert.equal(again.items[0].key,key);
  assert.equal(again.items[0].chats,1);
});

test('missing, replaced and excluded folders cannot be opened or silently recreated',async t => {
  const f = await fixture(t);
  const source = f.folder('Live'), missing = path.join(f.base,'Missing');
  f.rows.push({id:'claude',folder:source},{id:'codex',folder:missing},
    {id:'antigravity',folder:missing},{id:'codex',folder:f.host.dir},
    {id:'codex',folder:f.folder('repo/.git')},{id:'claude',folder:'relative'});
  await f.cmd('projectImport');
  const {items,report} = await f.cmd('projects');
  assert.equal(items.length,1);
  assert.equal(report.unavailable,1);
  assert.ok(report.skipped>=3);
  assert.equal(fs.existsSync(missing),false);
  const {key} = items[0], uuid = f.host.view().chat.uuid;
  fs.renameSync(source,source+'-moved');
  assert.equal((await f.cmd('projects')).items[0].unavailable,true);
  await assert.rejects(f.cmd('projectOpen',{key}));
  assert.equal(fs.existsSync(source),false);
  fs.mkdirSync(source);
  await f.cmd('projectImport');
  assert.equal((await f.cmd('projects')).items[0].unavailable,true);
  await assert.rejects(f.cmd('projectUse',{dir:key}));
  await assert.rejects(f.cmd('projectOpen',{key:source}));
  assert.equal(f.host.view().chat.uuid,uuid);
  assert.deepEqual(fs.readdirSync(f.projectRoot),[]);
});

test('signed-out providers are excluded even if discovery returns their rows and partial sources keep valid entries',async t => {
  const f = await fixture(t);
  f.host.sessions.claude = false;
  f.host.sessions.antigravity = false;
  await f.cmd('config',{id:'nyquest',key:'synthetic',model:'',budget:10});
  f.rows.push({id:'codex',folder:f.folder('One')},{id:'nyquest',folder:f.folder('Two')},
    {id:'claude',folder:f.folder('Hidden')},{id:'antigravity',folder:f.folder('Offline')});
  f.issues.push('codex','claude');
  await f.cmd('projectImport');
  assert.deepEqual(f.scans,[['codex','nyquest']]);
  const {items,report} = await f.cmd('projects');
  assert.deepEqual(items.map(r=>r.name).sort(),['One','Two']);
  const status = id => report.sources.find(r=>r.id===id).status;
  assert.equal(status('claude'),'sign-in');
  assert.equal(status('antigravity'),'sign-in');
  assert.equal(status('codex'),'partial');
  assert.equal(status('nyquest'),'indexed');
  assert.equal(f.requests.length,0);
});

test('a web project opens only its saved provider route and cannot become the local working folder',async t => {
  const f = await fixture(t);
  f.pages.push({id:'claudeWeb',status:'indexed',rows:[
    {url:projectUrl,name:'Team'},{url:projectUrl,name:'Team'},
    {url:projectUrl.replace('claude.ai','claude.ai.example.invalid'),name:'Wrong site'}
  ]});
  const uuid = f.host.view().chat.uuid;
  await f.cmd('projectImport');
  const {items,report} = await f.cmd('projects');
  assert.equal(items.length,1);
  assert.equal(report.added,1);
  const [item] = items;
  assert.equal(item.web,true);
  assert.equal(item.name,'Team');
  assert.equal(item.source,'claude.ai');
  assert.deepEqual(item.ids,['claudeWeb']);
  const {key} = item;
  await f.cmd('projectPin',{key});
  await f.cmd('projectImport');
  const again = await f.cmd('projects');
  assert.equal(again.report.added,0);
  assert.equal(again.report.matched,1);
  assert.equal(again.items[0].key,key);
  assert.equal(again.items[0].pinned,true);
  await assert.rejects(f.cmd('projectOpen',{key}));
  await assert.rejects(f.cmd('projectUse',{dir:key}));
  await assert.rejects(f.cmd('projectWeb',{key:projectUrl}));
  const route = await f.open().command('projectWeb',{key});
  assert.deepEqual(route,{id:'claude',route:'project-'+key});
  assert.equal(f.open().view().chat.uuid,uuid);
  assert.deepEqual(fs.readdirSync(f.projectRoot),[]);
  assert.equal(f.requests.length,0);
});

test('duplicate notebook titles stay distinguishable and a pinned nickname survives reimport and restart',async t => {
  const f = await fixture(t);
  const name = 'Untitled notebook', label = 'Board research';
  f.pages.push({id:'google',status:'indexed',rows:['first123','second456'].map(id=>({
    name,url:'https://gemini.google.com/app/notebook/'+id
  }))});
  await f.cmd('projectImport');
  const {items} = await f.cmd('projects');
  assert.deepEqual(items.map(p=>p.name).sort(),[name,name+' (2)']);
  const {key} = items.find(p=>p.name===name);
  const quickName = view => view.quickProjects.find(p=>p.key===key && p.pinned).name;
  await f.cmd('projectPin',{key});
  assert.equal(quickName(await f.cmd('projectLabel',{key,label})),label);
  assert.equal(quickName(await f.cmd('projectImport')),label);
  const restored = f.open();
  assert.equal(quickName(restored.view()),label);
  const renamed = (await restored.command('projects')).items.find(p=>p.key===key);
  assert.equal(renamed.name,label);
  assert.equal(renamed.originalName,name);
  assert.equal(quickName(await restored.command('projectLabel',{key,label:''})),name);
  assert.deepEqual((await f.open().command('projects')).items.map(p=>p.name).sort(),[name,name+' (2)']);
});

test('a local nickname is limited to 80 UTF-16 units and never changes the source or library folder',async t => {
  const f = await fixture(t);
  const source = f.folder('Original'), label = '🌍'.repeat(40);
  f.rows.push({id:'codex',folder:source});
  await f.cmd('projectImport');
  const {key} = (await f.cmd('projects')).items[0];
  await f.cmd('projectLabel',{key,label});
  for (const invalid of [null,42,{},label+'x']) {
    await assert.rejects(f.cmd('projectLabel',{key,label:invalid}));
  }
  const opened = await f.cmd('projectOpen',{key});
  assert.equal(opened.chat.folder,source);
  assert.equal(opened.project.dir,path.join(f.projectRoot,'Original'));
  const [item] = (await f.cmd('projects')).items;
  assert.equal(item.name,label);
  assert.equal(item.originalName,'Original');
  assert.deepEqual(fs.readdirSync(source),[]);
});

test('recording a web visit updates recent projects without changing the local chat',async t => {
  const f = await fixture(t);
  f.pages.push({id:'claudeWeb',status:'indexed',rows:[{url:projectUrl,name:'Team'}]});
  await f.cmd('projectImport');
  const {key} = (await f.cmd('projects')).items[0];
  const local = await f.cmd('projectCreate',{name:'Current'});
  const uuid = local.chat.uuid;
  await f.cmd('draft',{uuid,text:'Keep working here'});
  const before = structuredClone(f.host.view().chat);
  await assert.rejects(f.cmd('projectVisited',{key:local.project.dir}));
  await assert.rejects(f.cmd('projectVisited',{key:projectUrl}));
  const visited = await f.cmd('projectVisited',{key});
  assert.deepEqual(visited.chat,before);
  assert.equal(visited.quickProjects[0].key,key);
  assert.equal(visited.quickProjects[0].web,true);
  const restored = f.open();
  assert.deepEqual(restored.view().chat,before);
  assert.equal(restored.view().quickProjects[0].key,key);
  assert.ok((await restored.command('projects')).items.find(p=>p.key===key).updated>0);
});
