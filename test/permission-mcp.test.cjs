'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const {initial,current,thread}=require('../src/core.cjs');
const {Extensions}=require('../src/extensions.cjs');

const secret='private-argument-or-description';
const tool=(name,version=1)=>({name,description:secret,inputSchema:{type:'object',
  properties:{topic:{type:'string',maxLength:version}}}});
const open='open_colab_browser_connection';
const key='server-fixture';

function fixture(t,{colab=false}={}){
  const db=initial(),serverKey=colab?'gambit-colab':key;
  current(db).folder='fixture-folder';
  if(!colab)db.mcpServers=[{key,name:'Desk',config:{transport:'http',url:'https://example.invalid',token:secret}}];
  const state={allow:true,calls:0,connections:0,reviews:[],tools:colab?[tool(open)]:[tool('read'),tool('write')]};
  class Client{
    async connect(){
      state.connections++;
      this.connected=true;
      return {serverInfo:{name:colab?'ColabMCP':'Desk',version:'1'}};
    }
    async list(){
      this.toolsChanged=false;
      return {tools:structuredClone(state.tools),resources:[],prompts:[],templates:[]};
    }
    async callTool(name){
      state.calls++;
      if(name===open){
        state.tools=[tool('read_cell'),tool('run_cell')];
        this.toolsChanged=true;
      }
      return {text:'ok'};
    }
    async close(){this.connected=false;}
  }
  let disk=JSON.stringify(db),ext;
  const host={
    db,colabExe:colab?process.execPath:undefined,dialog:{reviewExtension:async()=>state.allow},
    save(){if(state.fail)throw Error('disk unavailable');disk=JSON.stringify(host.db);},
    push(name,event){
      if(name==='extensionReview'){
        state.reviews.push(event);
        ext.decide({...event,allow:state.allow});
      }
    }
  };
  ext=new Extensions(host,Client);
  t.after(()=>ext.close());
  const chat=()=>current(host.db);
  const cmd=(action,params={})=>ext.command({id:chat().id,uuid:chat().uuid,key:serverKey,action,...params});
  const select=(tools,shared=false,extra={})=>cmd('select',{tools,shared,...extra});
  const attached=()=>ext.list(chat().id).find(x=>x.key===serverKey)?.attached;
  const restart=async()=>{
    await ext.close();
    host.db=JSON.parse(disk);
    ext=new Extensions(host,Client);
    assert.deepEqual(attached(),[]);
    assert.deepEqual(ext.summary().names,[]);
  };
  return {cmd,host,state,select,attached,restart,chat,extensions:()=>ext};
}

test('reviewed reconnect restores exact scopes, never a live connection, previous preview, secret or call approval',async t=>{
  const f=fixture(t);
  await f.cmd('connect');
  await f.select(['read']);
  const preview=f.extensions().summary();
  assert.doesNotMatch(JSON.stringify(f.host.db.mcpChoices),/private-argument|read|write|topic|fixture-folder/);
  await f.restart();
  assert.equal(f.state.connections,1);
  f.state.allow=false;
  await assert.rejects(f.cmd('connect'),/Cancelled/);
  assert.deepEqual(f.attached(),[]);
  f.state.allow=true;
  await f.cmd('connect');
  assert.deepEqual(f.attached(),['read']);
  assert.notEqual(f.extensions().summary().signature,preview.signature);
  const original=f.chat();
  const other=thread(original.id);
  other.folder=original.folder;
  f.host.db.threads.push(other);
  f.host.db.active=other.uuid;
  assert.deepEqual(f.attached(),[]);
  f.host.db.active=original.uuid;
  f.chat().folder='another';
  assert.deepEqual(f.attached(),[]);
  f.chat().folder=other.folder;
  f.chat().id='claude';
  assert.deepEqual(f.attached(),[]);
  f.chat().id=other.id;
  f.chat().pending={request:'read-once'};
  f.state.allow=false;
  const box=f.extensions().toolbox(new AbortController().signal,[]);
  await assert.rejects(box.call(box.tools[0].name,{topic:'value'}),/declined/);
  assert.equal(f.state.reviews.length,1);
  assert.equal(f.state.calls,0);
  f.host.db.configs[original.id].revision='another-account';
  assert.deepEqual(f.attached(),[]);
});

test('shared choices follow only the three original agent revisions and explicit clearing survives reconnect',async t=>{
  const f=fixture(t);
  await f.cmd('connect');
  await f.select(['read'],true);
  await f.restart();
  await f.cmd('connect');
  for(const id of ['claude','antigravity','codex','local']){
    f.chat().id=id;
    assert.deepEqual(f.attached(),id==='local'?[]:['read']);
  }
  f.chat().id='antigravity';
  f.host.db.configs.claude.revision='changed-account';
  assert.deepEqual(f.attached(),[]);
  await f.select(['write'],true);
  await f.cmd('disconnect');
  await f.cmd('connect');
  assert.deepEqual(f.attached(),['write']);
  await f.cmd('clearTools');
  await f.restart();
  await f.cmd('connect');
  assert.deepEqual(f.attached(),[]);
});

test('changed tools and server identities retire stale preferences without expanding grants',async t=>{
  const f=fixture(t);
  await f.cmd('connect');
  await f.select(['read','write']);
  await f.restart();
  f.state.tools=[tool('read',2),tool('write'),tool('added')];
  await f.cmd('connect');
  assert.deepEqual(f.attached(),['write']);
  await f.restart();
  f.state.tools=[tool('read'),tool('write')];
  await f.cmd('connect');
  assert.deepEqual(f.attached(),['write']);
  await f.cmd('disconnect');
  f.host.db.mcpServers[0].config.token='changed';
  await f.cmd('connect');
  assert.deepEqual(f.attached(),[]);
  await f.select(['read']);
  await f.cmd('save',{name:'Desk',config:f.host.db.mcpServers[0].config});
  await f.cmd('connect');
  assert.deepEqual(f.attached(),[]);
  await f.select(['read'],false,{remember:false});
  assert.deepEqual(f.attached(),['read']);
  await f.restart();
  await f.cmd('connect');
  assert.deepEqual(f.attached(),[]);
});

test('Colab restores a matching notebook selection only after the browser catalog returns',async t=>{
  const f=fixture(t,{colab:true});
  const connectNotebook=async()=>{
    await f.cmd('connect');
    assert.ok(!f.attached().includes('read_cell'));
    await f.select([open]);
    await f.cmd('execute',{group:'tools',item:open,args:{}});
  };
  await connectNotebook();
  assert.deepEqual(f.attached(),[]);
  await f.select(['read_cell'],true);
  await f.restart();
  f.state.tools=[tool(open)];
  await connectNotebook();
  assert.deepEqual(f.attached(),['read_cell']);
  f.chat().id='claude';
  assert.deepEqual(f.attached(),['read_cell']);
  await f.cmd('clearTools');
  await f.restart();
  f.state.tools=[tool(open)];
  await connectNotebook();
  assert.deepEqual(f.attached(),[]);
  assert.equal(f.state.calls,3);
});

test('failed persistence cannot silently apply or clear a choice',async t=>{
  const f=fixture(t);
  await f.cmd('connect');
  await f.select(['read']);
  f.state.fail=true;
  await assert.rejects(f.select(['write']),/disk unavailable/);
  await assert.rejects(f.cmd('clearTools'),/disk unavailable/);
  assert.deepEqual(f.attached(),['read']);
  f.state.fail=false;
  await f.restart();
  await f.cmd('connect');
  assert.deepEqual(f.attached(),['read']);
});

test('a background catalog change waits for a foreground profile save and cannot revive removed tools',async t=>{
  const f=fixture(t,{colab:true});
  f.state.tools=[tool('read_cell')];
  await f.cmd('connect');
  await f.select(['read_cell']);
  const ext=f.extensions(),session=ext.sessions.get('gambit-colab');
  f.state.tools=[tool('read_cell',2)];
  f.host.transaction=Promise.withResolvers();
  const refresh=ext.refreshColab(session,new AbortController().signal);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(f.attached(),[]);
  assert.equal(f.host.db.mcpChoices.length,1);
  f.host.transaction.resolve();
  f.host.transaction=null;
  await refresh;
  assert.equal(f.host.db.mcpChoices,undefined);
  await f.restart();
  f.state.tools=[tool('read_cell')];
  await f.cmd('connect');
  assert.deepEqual(f.attached(),[]);
});
