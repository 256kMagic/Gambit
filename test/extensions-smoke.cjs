'use strict';
// Run in Electron with an isolated Windows profile. The native CLI check reads
// metadata only. No native configuration, real model calls or external servers.
const {app,safeStorage}=require('electron');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const assert=require('node:assert/strict');
const {setTimeout:wait}=require('node:timers/promises');
const root=path.resolve(__dirname,'..');
const dir=fs.mkdtempSync(path.join(app.getPath('temp'),'gambit-extensions-'));
app.setPath('userData',dir);
app.commandLine.appendSwitch('force-device-scale-factor','1');
const src=process.argv.includes('--archive') ? path.join(root,'dist',process.argv.includes('--stage')?'Maxwell-next':'Maxwell','resources/app.asar/src') : path.join(root,'src');
const {Host}=require(path.join(src,'host.cjs'));
const {createWindow}=require(path.join(src,'window.cjs'));
const cli=require(path.join(src,'cli.cjs'));
const calls=[];
const server=http.createServer(async(req,res)=>{
  let b='';for await(const chunk of req)b+=chunk;
  if(!b){res.writeHead(204).end();return;}
  const {id,method,params}=JSON.parse(b);
  calls.push(method);
  const result={
    'server/discover':{supportedVersions:['2026-07-28'],capabilities:{tools:{},resources:{},prompts:{}},_meta:{'io.modelcontextprotocol/serverInfo':{name:'Project library',version:'1.0'}}},
    'tools/list':{tools:[{name:'find_project',description:'Look up a project using a short name.',inputSchema:{type:'object',properties:{name:{type:'string'}}}}]},
    'resources/list':{resources:[{name:'Blue Knight',uri:'project://blue'}]},
    'resources/templates/list':{resourceTemplates:[{name:'Project',uriTemplate:'project://{name}'}]},
    'prompts/list':{prompts:[{name:'Review',arguments:[{name:'name',required:true}]}]},
    'tools/call':{content:[{type:'text',text:'Project found '+params.arguments?.name}]},
    'resources/read':{contents:[{text:'Blue Knight <img src=x onerror=alert(1)>'}]},
    'prompts/get':{messages:[{role:'user',content:{type:'text',text:'Review project'}}]}
  }[method];
  res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({jsonrpc:'2.0',id,result}));
});
async function smoke(){
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  cli.configureAgy(path.resolve(root,'dist/tools/agy.exe'));
  const host=new Host({dir,vault:await require(path.join(src,'vault.cjs')).createVault({storage:safeStorage,dir:dir}),cli,readMeters:async()=>({}),dialog:{reviewExtension:async()=>true},
    api:{runApi:async({toolbox,prompt})=>{
      if(toolbox.tools[0].name.endsWith('read_test_code')){
        assert.ok(prompt.includes('Maxwell verified')&&!prompt.includes('Blue Knight'));
        return {text:await toolbox.call(toolbox.tools[0].name,{})+'\nMaxwell verified'};
      }
      const result=await toolbox.call(toolbox.tools[0].name,{name:'Blue Knight'});
      return {text:result,usage:{input:100,output:2}};
    }}});
  await host.scan();
  // Fixed CLI answers and an empty home folder (0.76), so the plugin panels look
  // the same on every PC and on a GitHub runner without the CLIs. Parsing real
  // CLI output is covered by test/vendor-extensions.test.cjs. --live-catalog
  // keeps the real CLIs.
  if(!process.argv.includes('--live-catalog')){
    const vendor=require(path.join(src,'vendor-extensions.cjs'));
    const home=fs.mkdtempSync(path.join(app.getPath('temp'),'gambit-extensions-home-'));
    const answers={
      codex:{'plugin list --json':{installed:[{id:'github@openai-curated',version:'1.0',enabled:true}]},
        'plugin list --json --available':{installed:[{id:'github@openai-curated',version:'1.0',enabled:true}],
          available:Array.from({length:30},(_,i)=>({pluginId:'sample-'+i+'@openai-curated',description:'Sample plugin '+i}))},
        'plugin marketplace list --json':[{name:'openai-curated'}],'mcp list --json':[]},
      claude:{'plugin list --json':{installed:[]},
        'plugin list --json --available':{installed:[],available:Array.from({length:30},(_,i)=>({pluginId:'helper-'+i+'@sample',description:'Helper '+i}))},
        'plugin marketplace list --json':[{name:'sample'}]},
      antigravity:{'plugin list --json':{installed:[]},'mcp list':'No MCP servers configured.'}
    };
    host.extensions.adapter={...vendor,inventory:options=>vendor.inventory(options,{home,env:{},
      discover:async()=>({[options.id]:{available:true}}),
      run:async(ctx,args)=>{const data=answers[ctx.id]?.[args.join(' ')];if(data===undefined)throw Error('Provider command was declined.');return typeof data==='string'?data:JSON.stringify(data);}})};
  }
  host.db.secrets.nyquest='fixture';
  const win=await createWindow(host,false);
  const web=win.webContents;
  web.setBackgroundThrottling(false);
  const errors=[];
  web.on('console-message',event=>{if(event.level==='error')errors.push(event.message.slice(0,120));});
  const js=code=>web.executeJavaScript(code);
  const until=async code=>{
    for(let i=0;i<(process.argv.includes('--live-catalog')?3400:700);i++){
      if(await js('!!('+code+')'))return;
      await wait(60);
    }
    throw Error('Timed out '+code+' '+await js('document.querySelector("#error")?.textContent||document.querySelector("#toast")?.textContent'));
  };
  const get=selector=>'document.querySelector('+JSON.stringify(selector)+')';
  const click=async(op,arg)=>{
    const sel=op.startsWith('#')?op:'[data-do="'+op+'"]'+(arg!==undefined?'[data-arg="'+arg+'"]':'');
    await until(get(sel)+' && !document.querySelector(".exWindow[aria-busy=true]")');
    await js(get(sel)+'.click()');
    await wait(90);
  };
  const input=(selector,text)=>js('(()=>{const el='+get(selector)+'; el.value='+JSON.stringify(text)+';el.dispatchEvent(new Event("input",{bubbles:true}));})()');
  const shot=async name=>{
    web.invalidate();await wait(325);
    const folder=path.join(root,'dist','preview');fs.mkdirSync(folder,{recursive:true});
    fs.writeFileSync(path.join(folder,name+'.png'),(await web.capturePage()).toPNG());
  };
  await until(get('[data-do=extensions]'));
  await click('extensions');
  await until(get('#exRows'));
  await shot('extensions');
  for(const id of ['codex','claude','antigravity']){
    if(id!=='codex')await click('ext:provider',id);
    await until(get('#exRows'));
    console.log(id,await js('document.querySelector(".exHead").innerText.split("\\n")[0]'));
    if(id==='codex'||id==='claude'){
      await click('ext:tab','catalog');
      await until('document.querySelector("[data-do=\\\"ext:manage\\\"]")');
      console.log(id,await js('document.querySelector(".exHead").innerText.split("\\n")[0]'));
      await click('ext:page','1');
      if(id==='codex')await shot('extensions-catalog');
      if(id==='codex'&&process.argv.includes('--live-catalog')){
        await click('ext:online');
        await until('!document.querySelector(".exWindow[aria-busy=true]")');
        console.log('Online Codex',await js('document.querySelector(".exHead").innerText.split("\\n")[0]'));
        assert.equal(await js('document.querySelector(".exPane").textContent.includes("cached marketplace")'),false);
      }
    }
    await click('ext:tab','servers');await until(get('#exRows'));
    await click('ext:form','mcp.add');await until(get('#exTransport'));
    await input('#exTransport','stdio');
    await until('!document.querySelector("#exLocal").hidden');
  }
  for(const id of ['chatgpt','claudeWeb','google','nyquestWeb']){
    await click('ext:provider',id);
    await until(get('[data-do="ext:web"]'));
  }
  await click('ext:provider','nyquest');
  // 0.66.0: starter servers fill in the form; nothing is saved or run until the user does it.
  await until('document.querySelectorAll(".exStarters [data-do=\'ext:starter\']").length===7');
  assert.deepEqual(await js('[...document.querySelectorAll(".exStarters .exName b")].map(b=>b.textContent)'),['Files','Git','Fetch','GitHub','Memory','Sequential thinking','Time']);
  await shot('extensions-starters');
  await click('ext:starter','github');await until(get('#exURL'));
  assert.equal(await js(get('#exName')+'.value'),'GitHub');
  assert.equal(await js(get('#exURL')+'.value'),'https://api.githubcopilot.com/mcp/readonly');
  assert.equal(await js(get('#exTransport')+'.value'),'http');
  assert.match(await js('document.querySelector(".exPane .extHint").textContent'),/personal access token/);
  assert.equal((host.db.mcpServers||[]).length,0,'nothing saved yet');
  await click('ext:back');await until(get('.exStarters'));
  // Files needs the chat's project folder; this chat has none.
  await click('ext:starter','filesystem');
  await until('document.querySelector("#error")?.textContent.includes("Choose a folder for this chat first")||document.querySelector("#toast")?.textContent.includes("Choose a folder for this chat first")');
  assert.equal((host.db.mcpServers||[]).length,0);
  console.log('PASS · starter servers fill in the reviewed server form and explain what they need');
  await click('ext:add');await input('#exName','Project library');
  await input('#exURL','http://127.0.0.1:'+server.address().port+'/mcp');
  await click('ext:submit');await click('ext:connect');
  await click('ext:group','resources');await click('ext:detail','0');
  await click('ext:execute');
  await until('document.querySelector("#exResult")?.innerText.includes("Blue Knight")');
  assert.equal(await js('!!document.querySelector("#exResult img")'),false);
  await click('ext:items');await click('ext:group','tools');await click('#exRows input');
  await shot('extensions-tools');
  await click('ext:select');await until('document.querySelector(".exPane").innerText.includes("1 selected")');
  await click('dismiss');
  await js('invoke("switch","nyquest")');
  await until('state.chat.id==="nyquest"');
  await input('#message','Find my chess project');
  await click('send');await click('confirm');
  await until(get('#exReview'));
  await shot('extensions-approval');
  await click('#exReview .primary');
  await until('document.querySelector(".answer")?.innerText.includes("Project found Blue Knight")');
  assert.deepEqual(calls.filter(c=>c==='tools/call'),['tools/call']);
  assert.ok(await js('document.querySelector(".extTrace").innerText.includes("find_project")'));
  await input('#message','/skills');await click('send');
  await click('ext:useSkill','0');await click('ext:attachSkill');
  await until('document.querySelector("#chips").innerText.includes("Verify with tools")');
  await click('clearSkill');
  await input('#message','/mcp');await click('send');
  await click('ext:test');await click('ext:runTest');
  await until(get('#exReview'));await click('#exReview .primary');
  await until('document.querySelector(".messages").innerText.includes("MCP code matched")');
  assert.ok(await js('document.querySelector(".messages").innerText.includes("Skill followed")'));
  assert.equal(await js('document.querySelectorAll("dialog.native-terminal").length'),0);
  assert.equal(host.view().mcp.names.length,0);
  assert.equal(host.view().mcp.skill,undefined);
  await js('invoke("switch","claude")');
  await until('state.chat.id==="claude"');
  await input('#message','/mcp');await click('send');
  await click('ext:inspect','0');
  await until(get('#exShare'));
  assert.equal(await js('document.querySelector("#exShare").checked'),false);
  await click('#exShare');
  await click('#exRows input');
  await click('ext:useTools');
  await until(get('#chips .exShared'));
  for(const id of ['codex','antigravity','claude']){
    await js('invoke("switch",'+JSON.stringify(id)+')');
    await until('state.chat.id==='+JSON.stringify(id)+' && document.querySelector("#chips .exShared")');
    assert.deepEqual(host.view().mcp.sharedNames,['Project library / find_project']);
  }
  await click('clearTools');
  await until('!document.querySelector("#chips .exShared")');
  assert.equal(host.view().mcp.names.length,0);
  console.log('PASS · single opt-in, shared tool visible on three assistants and removable from the composer');
  console.log('PASS · /skills, /mcp, one-time check, code verification and skill applied entirely in chat');
  assert.deepEqual(errors,[]);
  console.log('PASS · live native read-only inventory, web routes, real local MCP discovery, safe resource rendering, tool selection, explicit approval and one mock model turn');
  await host.extensions.close();
  win.close();
}
app.whenReady().then(smoke).then(()=>app.exit(0)).catch(e=>{console.error(e);app.exit(1);});
