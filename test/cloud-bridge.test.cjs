'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {initial,current,thread}=require('../src/core.cjs');
const {Extensions}=require('../src/extensions.cjs');
const {projectKey,setProject}=require('../src/colab-usage.cjs');

const key='gambit-colab',tool='get_cells';
const drive='https://colab.research.google.com/drive/';
const firstId='Drive_test-0123456789',secondId='Drive_second-0123456789';
const execute={group:'tools',item:tool,args:{}};

function fixture(t){
  const db=initial(),a=current(db),b=thread(a.id);
  a.folder=__dirname;
  b.folder=path.resolve(__dirname,'../src');
  db.threads.push(b);
  const events={launches:[],calls:[],usage:[],reviews:[],closed:0};
  class FakeClient {
    constructor(config){events.launches.push(config);}
    async connect(){
      this.connected=true;
      events.onConnect?.();
      return {serverInfo:{name:events.name||'ColabMCP',version:'fixture'}};
    }
    async list(){
      this.toolsChanged=false;
      return {tools:[{name:tool,description:'Read',inputSchema:{type:'object'}}],
        resources:[],templates:[],prompts:[]};
    }
    async callTool(name){events.calls.push(name);return {text:'result'};}
    async close(){events.closed++;this.connected=false;}
  }
  const host={db,jobs:new Map(),colabExe:path.join(__dirname,'Scripts','colab-mcp.exe'),
    dialog:{reviewExtension:async request=>{
      events.reviews.push(request);
      events.onReview?.();
      return true;
    }},
    push(name,data){if(name==='extensionReview')events.pending=data;},
    beforeColabCall(name,owner){events.usage.push([name,owner]);}
  };
  const ext=host.extensions=new Extensions(host,FakeClient);
  t.after(()=>ext.close());
  const activate=chat=>{db.active=chat.uuid;};
  const chat=()=>current(db);
  const link=id=>setProject(host,{uuid:chat().uuid,folder:chat().folder,
    url:id?drive+id+'?ignored=secret#cell=12':''});
  const cmd=(action,data={})=>ext.command({uuid:chat().uuid,id:chat().id,key,action,...data});
  const box=()=>ext.toolbox(new AbortController().signal,[]);
  return {a,b,host,ext,events,activate,link,cmd,box};
}

test('only the linked built-in launcher receives the validated Drive ID as a separate argument',async t=>{
  const {a,host,ext,events,link,cmd}=fixture(t);
  await cmd('connect');
  assert.deepEqual(events.launches[0],{transport:'stdio',command:host.colabExe,args:[],env:{}});
  await cmd('disconnect');
  assert.throws(()=>link('bad;argument'),/saved notebook link/);
  link(firstId);
  const row=await cmd('connect');
  const {command,args,env}=events.launches[1];
  assert.equal(command,path.join(path.dirname(host.colabExe),'python.exe'));
  assert.deepEqual(env,{});
  assert.deepEqual(args.slice(0,3),['-I','-B','-c']);
  assert.equal(args.length,5);
  assert.equal(args[4],firstId);
  assert.match(args[3],/importlib\.metadata\.version\('colab-mcp'\)=='1\.0\.1'/);
  assert.match(args[3],/colab_mcp\.session\.SCRATCH_PATH='\/drive\/'\+sys\.argv\[1\]/);
  assert.match(args[3],/sys\.argv=\['colab-mcp'\]; colab_mcp\.main\(\)$/);
  assert.ok(!args[3].includes(firstId));
  assert.doesNotMatch(JSON.stringify([events.launches,events.reviews]),/https?:|ignored|secret|mcpProxy|#cell/);
  assert.ok(!JSON.stringify(row).includes(firstId));
  assert.equal(ext.sessions.get(key).notebookId,firstId);
  assert.equal(ext.sessions.get(key).projectKey,projectKey(a));
  await cmd('disconnect');
  link(secondId);
  await cmd('connect');
  assert.equal(events.launches[2].args[3],args[3]);
  assert.equal(events.launches[2].args[4],secondId);
  events.name='Ordinary server';
  const custom={transport:'stdio',command:host.colabExe,args:['--custom'],env:{}};
  const other=await cmd('save',{key:undefined,name:'Fixture',config:custom});
  await cmd('connect',{key:other});
  assert.deepEqual(events.launches[3],custom);
});

test('a foreign notebook hides its catalog and rejects all reuse, including replacement while leased',async t=>{
  const {a,b,host,ext,events,activate,link,cmd,box}=fixture(t);
  link(firstId);
  await cmd('connect');
  await cmd('select',{tools:[tool],shared:true});
  a.pending={request:'running'};
  host.jobs.set(a.uuid,{});
  assert.ok(box());
  activate(b);
  const [row]=await cmd('list');
  assert.equal(row.connected,false);
  assert.equal(row.otherProject,true);
  assert.equal(row.colabReady,false);
  assert.equal(row.shared,false);
  assert.deepEqual(row.attached,[]);
  assert.ok(!row.items&&!row.info&&!row.counts);
  assert.deepEqual(ext.summary().names,[]);
  assert.equal(box(),undefined);
  for(const action of ['connect','inspect','refresh','select','execute']){
    await assert.rejects(cmd(action,{...execute,tools:[tool]}),/another project/);
  }
  await assert.rejects(cmd('disconnect'),/Finish or stop/);
  assert.equal(events.closed,0);
  assert.equal(events.reviews.length,1);
  assert.deepEqual(events.usage,[]);
  host.jobs.delete(a.uuid);
  await cmd('disconnect');
  assert.equal(events.closed,1);
  await cmd('connect');
  assert.equal(ext.sessions.get(key).notebookId,'');
  await cmd('select',{tools:[tool]});
  await cmd('disconnect');
  activate(a);
  assert.deepEqual((await cmd('connect')).attached,[tool]);
  await cmd('disconnect');
  link(secondId);
  assert.deepEqual((await cmd('connect')).attached,[]);
});

test('same-project chats share the live bridge but select tools separately, scratch chats stay isolated',async t=>{
  const {a,b,activate,cmd}=fixture(t);
  b.folder=a.folder;
  await cmd('connect');
  await cmd('select',{tools:[tool]});
  activate(b);
  const same=await cmd('inspect');
  assert.equal(same.connected,true);
  assert.deepEqual(same.attached,[]);
  await cmd('disconnect');
  a.folder=b.folder='';
  await cmd('connect');
  activate(a);
  assert.equal((await cmd('list'))[0].otherProject,true);
  await assert.rejects(cmd('execute',execute),/another project/);
});

test('switching chats during a manual approval or startup cannot launch or use the wrong notebook',async t=>{
  const {a,b,events,ext,activate,cmd}=fixture(t);
  events.onReview=()=>activate(b);
  await assert.rejects(cmd('connect'),/chat, project or notebook changed/);
  assert.deepEqual(events.launches,[]);
  activate(a);
  events.onReview=undefined;
  events.onConnect=()=>activate(b);
  await assert.rejects(cmd('connect'),/chat, project or notebook changed/);
  assert.equal(events.closed,1);
  assert.equal(ext.sessions.size,0);
  activate(a);
  events.onConnect=undefined;
  await cmd('connect');
  events.onReview=()=>activate(b);
  await assert.rejects(cmd('execute',execute),/chat, project or notebook changed/);
  assert.deepEqual(events.usage,[]);
  assert.deepEqual(events.calls,[]);
});

test('an approved background call meters the originating project and rechecks its notebook before dispatch',async t=>{
  const {a,b,host,ext,events,activate,link,cmd,box}=fixture(t);
  link(firstId);
  await cmd('connect');
  await cmd('select',{tools:[tool]});
  a.pending={request:'approved'};
  const tools=box();
  const call=()=>tools.call(tools.tools[0].name,{});
  const pending=call();
  activate(b);
  assert.throws(()=>ext.decide({...events.pending,allow:true}),/another chat/);
  activate(a);
  ext.decide({...events.pending,allow:true});
  activate(b);
  assert.equal(await pending,'result');
  assert.deepEqual(events.usage,[[tool,projectKey(a)]]);
  activate(a);
  const stale=call();
  ext.decide({...events.pending,allow:true});
  host.db.colab.projects[projectKey(a)].notebookId=secondId;
  await assert.rejects(stale,/selection or session/);
  assert.equal((await cmd('list'))[0].otherProject,true);
  assert.deepEqual(events.calls,[tool]);
  assert.equal(events.usage.length,1);
});
