'use strict';
// Offscreen Electron regression for the built-in Colab connection. No real
// Google account, MCP process, agent, provider credentials or browser.
const {app,safeStorage,session}=require('electron');
const assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const {setTimeout:wait}=require('node:timers/promises');
const root=path.resolve(__dirname,'..');
const src=process.argv.includes('--archive')
  ? path.join(root,'dist',process.argv.includes('--stage')?'Maxwell-next':'Maxwell','resources/app.asar/src')
  : path.join(root,'src');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gambit-colab-'));
for(const key of ['userData','sessionData','documents','downloads'])app.setPath(key,dir);
app.commandLine.appendSwitch('force-device-scale-factor','1');
app.commandLine.appendSwitch('disable-background-networking');
const {Host}=require(path.join(src,'host.cjs'));
const {createWindow}=require(path.join(src,'window.cjs'));
const {agents,current}=require(path.join(src,'core.cjs'));
const {fallbackModels}=require(path.join(src,'cli.cjs'));
const {defaults}=require(path.join(src,'api.cjs'));
const opener='open_colab_browser_connection';
const gate=Promise.withResolvers();
const requests=[],reviews=[],blocked=[],errors=[];
const forbidden=what=>async()=>{blocked.push(what);throw Error('Unexpected '+what);};
const tool=(name,description)=>({name,description,inputSchema:{type:'object',properties:{}}});
let phase='initialize',starts=0,lists=0;

class FixtureColab {
  async connect(){
    starts++;this.connected=true;
    return {serverInfo:{name:'ColabMCP',version:'fixture'}};
  }
  async list(){
    lists++;this.toolsChanged=false;
    return {resources:[],templates:[],prompts:[],tools:this.linked?[
      tool('read_cell','Read the current cell.'),tool('insert_cell','Insert a new cell.'),tool('run_cell','Execute a cell.'),
      tool('get_cells','Read notebook cells.'),tool('add_code_cell','Insert a code cell.'),tool('run_code_cell','Execute Python.')
    ]:[tool(opener,'Connect a notebook.')]};
  }
  async callTool(name,args){
    requests.push({name,args});
    if(name===opener){
      await gate.promise;
      this.linked=true;this.toolsChanged=true;
      return {text:'https://localhost:1234/#mcpProxyToken=private-fixture'};
    }
    assert.equal(name,'read_cell');
    return {text:'Sample cell contents',isError:false};
  }
  async close(){this.connected=false;}
}

async function smoke(){
  for(const item of Object.values(defaults))delete process.env[item.keyEnv];
  delete process.env.GEMINI_API_KEY;
  globalThis.fetch=forbidden('network request');
  session.defaultSession.webRequest.onBeforeRequest((request,done)=>{
    const cancel=!/^(file|data|blob):/.test(request.url);
    if(cancel)blocked.push('renderer network request');
    done({cancel});
  });
  const context={dir,vault:await require(path.join(src,'vault.cjs')).createVault({storage:safeStorage,dir:dir}),colabExe:path.join(dir,'colab-mcp.exe'),readMeters:async()=>({}),
    dialog:{reviewExtension:async({message})=>{reviews.push(message);return true;}},
    cli:{discover:async()=>Object.fromEntries(agents.map(id=>[id,{available:true}])),fallbackModels,
      loginStatus:async()=>true,listModels:async({id})=>fallbackModels(id),runCli:forbidden('model call'),readQuota:async()=>[]},
    api:{runApi:forbidden('API call'),checkApi:forbidden('API check')}};
  const host=new Host(context);
  host.extensions.Client=FixtureColab;
  current(host.db).id='antigravity';
  current(host.db).folder=dir;
  await host.scan();
  for(const id of agents)host.sessions[id]=true;
  const win=await createWindow(host,false),web=win.webContents;
  web.setBackgroundThrottling(false);
  web.on('console-message',event=>{if(event.level==='error')errors.push(event.message);});
  const js=code=>web.executeJavaScript(code);
  const q=selector=>'document.querySelector('+JSON.stringify(selector)+')';
  const idle='!document.querySelector(".exWindow[aria-busy=true]")';
  async function until(code){
    for(let i=0;i<200;i++){
      if(await js('!!('+code+')'))return;
      await wait(40);
    }
    throw Error('Timeout waiting for '+code+' · '+await js('document.querySelector("#error")?.textContent||document.querySelector("#toast")?.textContent'));
  }
  async function click(selector){
    const node=q(selector);
    await until(idle+' && '+node+' && !'+node+'.disabled && '+node+'.getClientRects().length');
    await js(node+'.scrollIntoView({block:"nearest"});'+node+'.click()');
  }
  async function input(selector,value){
    await until(q(selector));
    await js('(()=>{const el='+q(selector)+';el.value='+JSON.stringify(value)+';el.dispatchEvent(new Event("input",{bubbles:true}));})()');
  }
  async function slash(text){
    await input('#message',text);
    await click('#tools [data-do=send]');
    await until(q('#popup[open]')+' && '+q('#message')+'.value===""');
  }
  async function shot(name){
    if(!process.argv.includes('--shots'))return;
    web.invalidate();await wait(250);
    const out=path.join(root,'dist','preview');
    fs.mkdirSync(out,{recursive:true});
    fs.writeFileSync(path.join(out,'colab-'+name+'.png'),(await web.capturePage()).toPNG());
  }
  phase='open from the inspector without starting the server';
  const connect='#popup [data-do="ext:connect"]',open='#popup [data-do="ext:openColab"]';
  await js('chatPanel.act("panelTab","assistants");inspector()');
  await click('#inspector .colabOpen');
  await until(q(connect)+' && '+idle);
  await shot('setup');
  await click('#popup [data-do=dismiss]');
  await until('!'+q('#popup')+'.open');
  assert.equal(starts,0);
  phase='project notebook and protected Drive ID';
  await slash('/colab project');
  await input('#cloudName','Test analysis');
  await input('#cloudUrl','https://colab.research.google.com/drive/NotebookFixture_17?usp=sharing#scrollTo=example');
  await shot('project');
  await click('#popup [data-do=colabLink]');
  await until(q(connect)+' && '+idle+' && state.colab.project.linked');
  assert.equal(host.view().colab.project.url,'https://colab.research.google.com/drive/NotebookFixture_17');
  assert.ok((await js(q('#popup')+'.innerText')).includes('Test analysis'));
  assert.equal(starts,0);
  await click('#popup [data-do=dismiss]');
  await until('!'+q('#popup')+'.open');
  phase='open from /colab and start the reviewed server';
  await slash('/colab');
  await click(connect);
  await until(q(open)+' && '+idle);
  assert.equal(starts,1);
  assert.equal(lists,1);
  assert.equal(reviews.length,1);
  assert.deepEqual(requests,[]);
  assert.deepEqual(host.view().mcp.names,[]);
  phase='approve browser connection and refresh notebook tools in place';
  await click(open);
  await until(q('#exColabWaiting'));
  gate.resolve();
  await until(q('#exColabReady')+' && '+idle);
  assert.equal(starts,1);
  assert.equal(lists,2);
  assert.equal(reviews.length,2);
  assert.deepEqual(requests,[{name:opener,args:{}}]);
  assert.equal(host.view().colab.ready,true);
  assert.deepEqual(host.view().mcp.names,[]);
  const tools=await js(q('#exRows')+'.innerText');
  for(const name of ['read_cell','insert_cell','run_cell'])assert.ok(tools.includes(name));
  assert.ok(!tools.includes(opener));
  await click('#popup [data-do="ext:pickCloud"]');
  await until(q('#popup [data-do="ext:select"]')+'.innerText.includes("(3)")');
  assert.equal(await js('document.querySelectorAll("#exRows [data-ext-tool]:checked").length'),3);
  assert.equal(requests.length,1);
  assert.deepEqual(host.view().mcp.names,[]);
  await shot('tools');
  await click('#popup [data-do="ext:clear"]');
  assert.doesNotMatch(await js('document.body.innerText'),/private-fixture|mcpProxyToken/i);
  phase='review one notebook call and attach one tool to the composer';
  await click('#exRows [data-do="ext:detail"][data-arg="0"]');
  await click('#popup [data-do="ext:execute"]');
  await until(q('#exResult')+'?.innerText.includes("Sample cell contents")');
  await click('#popup [data-do="ext:items"]');
  await click('#exRows [data-ext-tool="0"]');
  await click('#popup [data-do="ext:useTools"]');
  await until('!'+q('#popup')+'.open && '+q('#chips')+'.innerText.includes("read_cell")');
  assert.deepEqual(host.view().mcp.names,['Google Colab / read_cell']);
  assert.deepEqual(host.view().mcp.sharedNames,[]);
  assert.equal(reviews.length,3);
  assert.deepEqual(requests,[{name:opener,args:{}},{name:'read_cell',args:{}}]);
  phase='save and reload usage limits without a model turn';
  await slash('/colab usage');
  await input('#colabLimit','12');
  await input('#colabAllowance','100');
  await input('#colabRemaining','15');
  await click('#popup [data-do=colabSave]');
  await until('!'+q('#popup')+'.open && state.colab.limit===12 && state.colab.remaining===15');
  const meter=host.view().colab;
  assert.equal(meter.allowance,100);
  assert.equal(meter.connections,1);
  assert.equal(meter.calls,1);
  assert.equal(meter.project.calls,1);
  assert.equal(meter.project.runs,0);
  assert.equal(meter.used,85);
  assert.equal(meter.warning,true);
  assert.equal(meter.capped,false);
  assert.ok(meter.observedAt);
  await click('#inspector [data-do=colabUsage]');
  await until(q('#colabLimit'));
  for(const [key,value] of [['Limit',12],['Allowance',100],['Remaining',15]])
    assert.equal(await js(q('#colab'+key)+'.valueAsNumber'),value);
  await shot('meter');
  await click('#popup [data-do=colabProject]');
  await until(q('#popup [data-do=colabDisconnect]'));
  assert.equal(await js(q('#cloudUrl')+'.readOnly'),true);
  await click('#popup [data-do=colabDisconnect]');
  await until(q('#popup [data-do=colabUnlink]')+' && !state.colab.connected');
  assert.equal(await js(q('#cloudUrl')+'.readOnly'),false);
  assert.equal(host.view().chat.draft,'');
  assert.equal(host.view().chat.turns.length,0);
  assert.equal(host.db.usage.length,0);
  assert.doesNotMatch(JSON.stringify(host.db),/private-fixture|mcpProxyToken/i);
  assert.deepEqual(blocked,[]);
  assert.deepEqual(errors,[]);
  await host.extensions.close();win.close();
  const restored=new Host(context).view().colab;
  assert.equal(restored.observedAt,meter.observedAt);
  assert.equal(restored.limit,12);
  assert.equal(restored.remaining,15);
  assert.equal(restored.connected,false);
  assert.equal(restored.project.label,'Test analysis');
  assert.equal(restored.project.notebookId,'NotebookFixture_17');
  assert.equal(restored.project.calls,1);
  console.log('PASS · Colab setup, slash commands, reviewed connection, refreshed tools, composer selection, usage and restart');
}
app.whenReady().then(smoke).then(()=>app.exit(0)).catch(error=>{
  console.error('FAIL · '+phase+' · '+error.stack);app.exit(1);
});
