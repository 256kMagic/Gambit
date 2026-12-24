'use strict';

// Isolated Electron smoke with a synthetic local provider and MCP server.
const {app,session,safeStorage}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {setTimeout:wait}=require('node:timers/promises');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const src=process.argv.includes('--archive')?
  path.join(root,'dist',process.argv.includes('--stage')?'Maxwell-next':'Maxwell','resources/app.asar/src'):
  path.join(root,'src');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'gambit-parallel-tools-'));
for(const key of ['userData','sessionData','documents','downloads'])app.setPath(key,profile);
app.commandLine.appendSwitch('disable-background-networking');
const {Host}=require(path.join(src,'host.cjs'));
const {createWindow}=require(path.join(src,'window.cjs'));

async function smoke(){
  const calls=[],failures=[],key='fixture',tool='lookup',id='local';
  const waits=[Promise.withResolvers(),Promise.withResolvers()];
  let index=0;
  globalThis.fetch=async()=>{throw Error('Network forbidden');};
  session.defaultSession.webRequest.onBeforeRequest((req,done)=>{
    const cancel=!/^(file|data|blob):/.test(req.url);
    if(cancel)failures.push('Unexpected network request');
    done({cancel});
  });
  const host=new Host({dir:profile,vault:await require(path.join(src,'vault.cjs')).createVault({storage:safeStorage,dir:profile}),cli:{},readMeters:async()=>({}),api:{
    async runApi({toolbox}){
      const code=await waits[index++].promise;
      const text=await toolbox.call(toolbox.tools[0].name,{code});
      return {text};
    }
  }});
  await host.command('switch',{id});
  host.db.mcpServers=[{key,name:'Board',config:{transport:'http',url:'https://fixture.invalid/'}}];
  const grants=new Map();
  host.extensions.sessions.set(key,{grants,instance:'session',items:{
    tools:[{name:tool,inputSchema:{type:'object'}}],prompts:[],resources:[],templates:[]
  },client:{connected:true,async close(){},async callTool(name,args){
    calls.push({name,args});
    return {text:'Result '+args.code};
  }}});
  const a=host.view().chat.uuid;
  grants.set(host.extensions.scope(),[tool]);
  const b=(await host.command('new')).chat.uuid;
  grants.set(host.extensions.scope(),[tool]);
  await host.command('open',{uuid:a});
  const win=await createWindow(host,false);
  const web=win.webContents;
  web.setBackgroundThrottling(false);
  web.on('console-message',e=>{if(e.level==='error')failures.push(e.message);});
  const js=code=>web.executeJavaScript(code);
  const q=sel=>'document.querySelector('+JSON.stringify(sel)+')';
  const tab=uuid=>'#chatTabs [data-do=open][data-arg="'+uuid+'"]';
  async function until(expr){
    for(let i=0;i<150;i++){
      if(await js('!!('+expr+')'))return;
      await wait(35);
    }
    throw Error('Timed out waiting for '+expr);
  }
  async function click(sel){
    await until(q(sel)+' && !'+q(sel)+'.disabled');
    await js(q(sel)+'.click()');
  }
  async function send(uuid,text){
    await until('state?.chat.uuid==="'+uuid+'" && !state.running');
    await js('box.value='+JSON.stringify(text)+';box.dispatchEvent(new Event("input",{bubbles:true}))');
    await click('[data-do=send]');
    await click('[data-do=confirm]');
    await until('state.running');
  }
  await send(a,'Search A');
  await click('#panelChats [data-do=open][data-arg="'+b+'"]');
  await send(b,'Search B');
  waits[0].resolve('private-A');
  await until(q(tab(a))+'?.textContent.includes("Review")');
  assert.equal(await js('!!'+q('#exReview')),false);
  assert.equal(await js('document.body.textContent.includes("private-A")'),false);
  waits[1].resolve('private-B');
  await until(q('#exReview[open]')+'?.textContent.includes("private-B")');
  await click('#exReview [data-review-defer]');
  assert.deepEqual(calls,[]);
  await click(tab(a));
  await until(q('#exReview[open]')+'?.textContent.includes("private-A")');
  assert.equal(await js('document.querySelectorAll("#exReview").length'),1);
  await click('#exReview .primary');
  await until('!state.running && state.chat.turns[0]?.answer==="Result private-A"');
  await click(tab(b));
  await until(q('#exReview[open]')+'?.textContent.includes("private-B")');
  await click('#exReview .outline');
  await until('!state.running && state.chat.failure && !'+q('#exReview'));
  assert.deepEqual(calls,[{name:tool,args:{code:'private-A'}}]);
  assert.equal(host.extensions.pendingByChat.size,0);
  assert.deepEqual(failures,[]);
  win.close();
  console.log('PASS · concurrent MCP reviews, private background badge, defer and return, owner-specific allow and decline');
}
app.whenReady().then(smoke).then(()=>app.exit(0)).catch(error=>{
  console.error(error.stack);
  app.exit(1);
});
