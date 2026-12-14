'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { initial, current } = require('../src/core.cjs');
const { Extensions } = require('../src/extensions.cjs');
const { McpClient } = require('../src/mcp-client.cjs');

const key='gambit-colab', open='open_colab_browser_connection';
const tool=(name,description='Fixture')=>({name,description,inputSchema:{type:'object'}});
const hidden='https://localhost:54321/#McpPROXYToken=private-value';
function fixture(t){
  const db=initial(), chat=current(db);
  chat.id='antigravity';
  chat.pending={request:'first'};
  const run={calls:[],meter:[],tools:[tool(open)],approvals:[],starts:0,lists:0,allow:true};
  class Client {
    async connect(){
      run.starts++;
      run.client=this;
      this.connected=true;
      return {serverInfo:{name:run.serverName||'ColabMCP'}};
    }
    async list(){
      run.lists++;
      if(run.failList)throw Error(hidden);
      this.toolsChanged=false;
      return {tools:structuredClone(run.tools),templates:[],resources:[],prompts:[]};
    }
    async callTool(name,args,{timeoutMs}){
      run.calls.push({name,args,timeoutMs});
      run.afterCall?.();
      if(run.timeout)throw Error('Timed out '+hidden);
      return {text:run.output??hidden,isError:!!run.error,truncated:false};
    }
    async close(){this.connected=false;}
  }
  const host={db,colabExe:process.execPath,
    dialog:{reviewExtension:async()=>run.allow},
    beforeColabCall(name){run.meter.push(name);if(run.block)throw Error('Budget reached.');},
    push(event,data){
      if(event==='extensionReview'){
        run.approvals.push(data);
        if(!run.defer)ext.decide({...data,allow:run.allow});
      }
    }};
  const ext=new Extensions(host,Client);
  t.after(()=>ext.close());
  const cmd=(action,options={})=>ext.command({uuid:chat.uuid,id:chat.id,key,action,...options});
  const choose=(tools,shared=false)=>cmd('select',{tools,shared});
  const execute=(item=open)=>cmd('execute',{group:'tools',item,args:{}});
  const chatTools=()=>ext.toolbox(new AbortController().signal,[]);
  return {run,ext,host,cmd,choose,execute,chatTools};
}
test('Google draft-07 tools pass through chat unchanged, with no other links allowed',async t=>{
  const {run,cmd,choose,chatTools}=fixture(t);
  const schema={type:'object',properties:{cellIndexStart:{type:'integer',minimum:0},
    cellIndexEnd:{type:'integer',minimum:0},includeOutputs:{type:'boolean',default:false}},
    additionalProperties:false,$schema:'http://json-schema.org/draft-07/schema#'};
  run.tools=[{...tool('get_cells'),inputSchema:schema},
    {...tool('nested'),inputSchema:{...schema,properties:{field:{$ref:'https://example.org/other'}}}},
    {...tool('other'),inputSchema:{...schema,$schema:'http://json-schema.org/draft-07/schema#extra'}}];
  await cmd('connect');
  await assert.rejects(choose(['nested']),/contains a link/);
  await assert.rejects(choose(['other']),/contains a link/);
  await choose(['get_cells']);
  const box=chatTools();
  assert.deepEqual(box.tools[0].inputSchema,schema);
  const args={cellIndexStart:0,cellIndexEnd:0,includeOutputs:false};
  run.output='{"cells":[{"cell_type":"code"}]}';
  assert.equal(await box.call(box.tools[0].name,args),run.output);
  assert.deepEqual(run.calls[0].args,args);
});
test('hosted cell runs get a longer local wait and never retry automatically',async t=>{
  const {run,cmd,execute}=fixture(t);
  run.tools=[tool('run_code_cell')];
  run.timeout=true;
  await cmd('connect');
  await assert.rejects(execute('run_code_cell'),/Compute may still be running/);
  assert.deepEqual(run.meter,['run_code_cell']);
  assert.equal(run.calls.length,1);
  assert.equal(run.calls[0].timeoutMs,900000);
});
test('Colab is installed independently of saved definitions, requires review and validates its handshake',async t=>{
  const {run,host,cmd,ext}=fixture(t);
  for(const id of ['antigravity','local','claude','codex']){
    const [row]=await cmd('list',{id});
    assert.equal(row.key,key);
    assert.equal(row.builtin,true);
    assert.equal(row.connected,false);
  }
  assert.equal(run.starts,0);
  assert.equal(host.db.mcpServers,undefined);
  await assert.rejects(cmd('remove'),/built-in/);
  await assert.rejects(cmd('save',{name:'override'}),/built-in/);
  run.allow=false;
  await assert.rejects(cmd('connect'),/Cancelled/);
  assert.equal(run.starts,0);
  run.allow=true;
  run.serverName='different';
  await assert.rejects(cmd('connect'),/ColabMCP/);
  assert.equal(run.client.connected,false);
  assert.deepEqual(run.meter,[]);
  host.colabExe='relative.exe';
  assert.deepEqual(ext.list('codex'),[]);
});

test('an approved chat handshake discovers notebook tools in the same process without disclosing the link or granting tools',async t=>{
  const {run,ext,cmd,choose,chatTools}=fixture(t);
  const initial=await cmd('connect');
  assert.equal(initial.colabReady,false);
  await choose([open],true);
  const box=chatTools(), alias=box.tools[0].name;
  run.afterCall=()=>{run.tools=[tool('read_cell')];run.client.toolsChanged=true;};
  const reply=await box.call(alias,{});
  assert.match(reply,/connected.*\/colab/i);
  assert.doesNotMatch(reply,/private-value|localhost|token/i);
  assert.equal(run.calls[0].timeoutMs,90000);
  assert.equal(run.starts,1);
  assert.equal(run.lists,2);
  assert.equal(run.approvals.length,1);
  assert.deepEqual(run.meter,[open]);
  const row=await cmd('inspect');
  assert.equal(row.colabReady,true);
  assert.deepEqual(row.items.tools.map(t=>t.name),['read_cell']);
  assert.deepEqual(row.attached,[]);
  assert.equal(row.shared,false);
  assert.deepEqual(ext.summary().names,[]);
  await assert.rejects(box.call(alias,{}),/already requested/);
  assert.equal(run.calls.length,1);
  await choose(['read_cell']);
  const notebook=chatTools();
  run.output='7';
  assert.equal(await notebook.call(notebook.tools[0].name,{}),'7');
  run.output=hidden;
  await assert.rejects(notebook.call(notebook.tools[0].name,{}),/private browser/);
  run.output='Notebook at http://localhost:5500/private';
  assert.equal(await notebook.call(notebook.tools[0].name,{}),'Notebook at [link omitted]');
  assert.deepEqual(run.meter,[open,'read_cell','read_cell','read_cell']);
});

test('manual Colab tool execution meters after approval and reconciles timeout and error responses without a replay',async t=>{
  const {run,cmd,execute}=fixture(t);
  await cmd('connect');
  run.allow=false;
  await assert.rejects(execute(),/Cancelled/);
  assert.deepEqual(run.meter,[]);
  run.allow=true;
  run.block=true;
  await assert.rejects(execute(),/Budget/);
  assert.equal(run.calls.length,0);
  run.block=false;
  run.timeout=true;
  const late=await execute();
  assert.match(late.text,/\/colab/);
  assert.equal(late.colabReady,false);
  assert.equal(late.isError,true);
  assert.equal(run.lists,2);
  run.timeout=false;
  run.error=true;
  run.afterCall=()=>{run.tools=[tool('notebook')];};
  const ok=await execute();
  assert.equal(ok.colabReady,true);
  assert.equal(ok.isError,false);
  assert.doesNotMatch(JSON.stringify([late,ok]),/private-value|localhost|token/i);
  assert.equal(run.starts,1);
  assert.equal(run.lists,3);
  assert.equal(run.calls.length,2);
  assert.deepEqual(run.meter,[open,open,open]);
});

test('failed Colab discovery hides stale tools until the same session can refresh safely',async t=>{
  const {run,cmd,execute,choose,chatTools}=fixture(t);
  await cmd('connect');
  await choose([open]);
  run.failList=true;
  await assert.rejects(execute(),e=>/\/colab/.test(e.message)&&!e.message.includes('private-value'));
  assert.equal(chatTools(),undefined);
  run.failList=false;
  run.tools=[tool('lookup',hidden),{...tool('read'),inputSchema:{type:'object',description:hidden}}];
  assert.equal((await cmd('inspect')).colabReady,true);
  await assert.rejects(choose(['lookup']),/private browser/);
  await assert.rejects(choose(['read']),/private browser/);
  assert.equal(run.starts,1);
  assert.equal(run.calls.length,1);
  assert.equal(chatTools(),undefined);
});

test('late catalog notifications retire changed grants and stale approvals while preserving unaffected shared tools',async t=>{
  const {run,cmd,choose,ext,chatTools}=fixture(t);
  run.tools=[tool('stable'),tool('changed'),tool('gone')];
  await cmd('connect');
  await choose(['stable','changed','gone'],true);
  const box=chatTools();
  run.defer=true;
  const pending=box.call(box.tools[1].name,{});
  run.tools=[tool('stable'),tool('changed','New schema or behavior'),tool('added')];
  run.client.toolsChanged=true;
  assert.equal((await cmd('list'))[0].catalogDirty,true);
  assert.deepEqual(ext.summary().names,[]);
  const row=await cmd('inspect');
  assert.deepEqual(row.attached,['stable']);
  assert.deepEqual(ext.list('claude')[0].attached,['stable']);
  await choose(['stable','changed'],true);
  ext.decide({...run.approvals[0],allow:true});
  await assert.rejects(pending,/selection or session/);
  assert.equal(run.calls.length,0);
  assert.equal(run.meter.length,0);
  run.defer=false;
  run.output='Still available';
  assert.equal(await box.call(box.tools[0].name,{}),'Still available');
});

// Real local stdio transport with an asynchronous tools/list change. No
// Google account, browser, internet connection or notebook is required.
function fakeServer(){
  const send=msg=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...msg})+'\n');
  require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
    const {id,method}=JSON.parse(line);
    if(method==='server/discover')return send({id,error:{code:-32601,message:'legacy'}});
    if(method==='initialize')return send({id,result:{protocolVersion:'2025-11-25',capabilities:{tools:{listChanged:true}},serverInfo:{name:'ColabMCP'}}});
    if(method==='tools/list')return send({id,result:{tools:[{name:'open',inputSchema:{type:'object'}}]}});
    if(method==='tools/call'){
      send({method:'notifications/tools/list_changed'});
      send({id,result:{content:[{type:'text',text:'OK'}]}});
    }
  });
}
test('real stdio tracks tools/list_changed until the next completed list request',async t=>{
  const args=['-e','('+fakeServer.toString().replace(/\r?\n/g,' ')+')()'];
  const c=new McpClient({transport:'stdio',command:process.execPath,args});
  t.after(()=>c.close());
  await c.connect();
  await c.list();
  assert.equal(c.toolsChanged,false);
  await c.callTool('open');
  assert.equal(c.toolsChanged,true);
  await c.list();
  assert.equal(c.toolsChanged,false);
});
