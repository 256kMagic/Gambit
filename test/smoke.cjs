'use strict';
// Desktop exercise with synthetic messages. No provider requests. Saves local preview images.
const { app, safeStorage } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const root = path.resolve(__dirname,'..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(),'relay-ui-'));
app.setPath('userData',profile);
app.commandLine.appendSwitch('force-device-scale-factor','1');
const src = process.argv.includes('--archive')?path.join(root,'dist',process.argv.includes('--stage')?'Maxwell-next':'Maxwell','resources/app.asar/src'):path.join(root,'src');
const { Host } = require(path.join(src,'host.cjs'));
const { createWindow } = require(path.join(src,'window.cjs'));
const cli = require(path.join(src,'cli.cjs'));
const out = path.join(root,'dist','preview');
fs.mkdirSync(out,{recursive:true});
const calls = [];
const replies = [
  'A **three-step rollout** keeps the first release easy to verify.\n\n1. Back up the current settings.\n2. Run the pilot on one machine.\n3. Compare the results before expanding.',
  'Add a rollback check after the pilot. Save a fresh copy of the settings and confirm you can restore it before expanding.',
  'The pilot now includes a verified restore. **Next step** — choose the test machine.'
];
cli.configureAgy(path.resolve(root,'dist/tools/agy.exe'));
cli.listModels = async ({id}) => cli.fallbackModels(id).map((item,i)=>({...item,isDefault:id==='codex'&&i===0}));
cli.runCli=async options=>{
  calls.push(options);
  const text = replies[calls.length-1];
  options.onStatus('Responding');
  options.onDelta(text); await wait(50);
  return {text};
};
async function smoke() {
  const context={dir:profile, vault:await require(path.join(src,'vault.cjs')).createVault({storage:safeStorage,dir:profile}),cli,api:{checkApi:async()=>({models:['llama3.2','gpt-oss:20b']})},readMeters:async()=>({})};
  context.mediaDir=path.join(profile,'generated');
  context.mediaGenerate=async opts=>{
    assert.equal(opts.prompt,'An ink knight.');
    assert.equal(opts.key,'fixture-key');
    return {ext:'png',bytes:fs.readFileSync(path.join(src,'marks','ink.png'))};
  };
  const host=new Host(context);
  await host.scan();
  assert.ok(host.clis.codex.available && host.clis.antigravity.available);
  if(process.platform==='win32'&&process.argv.includes('--archive')){
    const {shell}=require('electron');
    const {syncShortcut}=require(path.join(src,'appearance.cjs'));
    const exe=path.resolve(src,'../../../Maxwell.exe');
    const link=path.join(profile,'Test shortcut.lnk');
    assert.ok(fs.existsSync(exe));
    assert.ok(shell.writeShortcutLink(link,'create',{target:exe,icon:exe,iconIndex:0,description:'Fixture'}));
    for(const mode of ['ink','sage','light','ink']){
      assert.ok(syncShortcut(shell,link,exe,mode));
      const value=shell.readShortcutLink(link);
      assert.equal(value.target,exe);
      assert.equal(value.description,'Fixture');
      assert.equal(value.icon,path.join(path.dirname(exe),'marks',mode+'.ico'));
    }
    console.log('PASS · Windows shortcut updates with the theme and retains its target');
  }
  const win=await createWindow(host,false);
  const web=win.webContents;
  web.on('console-message',event=>{if(event.level==='error')console.log('UI',event.message?.slice(0,170));});
  web.setBackgroundThrottling(false);
  const run=code=>web.executeJavaScript(code).catch(async error=>{
    console.error('Smoke step',code, await web.executeJavaScript('document.body.innerText.slice(-750)'));
    throw error;
  });
  const click=(action,arg)=>run('document.querySelector('+JSON.stringify('[data-do="'+action+'"]'+(arg?'[data-arg="'+arg+'"]':''))+').click()');
  const chooseValue=value=>run('document.querySelector('+JSON.stringify('#picker [data-value="'+value+'"]')+').click()');
  const input=(sel,t)=>run('(()=>{const el=document.querySelector('+JSON.stringify(sel)+');el.value='+JSON.stringify(t)+';el.dispatchEvent(new Event("input"))})()');
  const until=async code=>{
    for(let i=0;i<80;i++){if(await run('!!('+code+')'))return;await wait(50);}
    throw Error('Timed out '+code+' '+await run('document.body.innerText.slice(-500)'));
  };
  const shot=async name=>{
    web.invalidate();
    await wait(440);
    fs.writeFileSync(path.join(out,name+'.png'),(await web.capturePage()).toPNG());
  };
  const logoFor=async (theme,selector='.brand img')=>{
    const mode=theme==='system'?await run('matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"'):theme;
    const image='document.querySelector('+JSON.stringify(selector)+')';
    await until(`(()=>{
      const img=${image};
      return document.body.dataset.theme===${JSON.stringify(mode)} &&
        img?.src.endsWith(${JSON.stringify('marks/'+mode+'.png')}) &&
        img.currentSrc===img.src && img.complete && img.naturalWidth>0 && img.naturalHeight>0 &&
        img.clientWidth>0 && img.clientHeight>0 && img.checkVisibility({opacityProperty:true,visibilityProperty:true});
    })()`);
    return run(`(async()=>{const img=${image};await img.decode();return img.currentSrc;})()`);
  };
  const libraryMark='#popup .catalog-nav button[data-arg=gambit] img';
  const applyTheme=async theme=>{
    await click('themes');await until('document.querySelector(".swatch")');
    await click('sampleTheme',theme);
    await logoFor(theme);
    await click('saveTheme');await until('!document.querySelector("#popup").open');
    await logoFor(theme);
    assert.equal(new Host(context).view().prefs.theme,theme);
  };
  await until('document.querySelector("#welcome")');
  assert.equal(await run('document.title'),'Maxwell');
  assert.equal(await run('document.body.dataset.theme'),'ink');
  const midnightMark=await logoFor('ink');
  await shot('home');
  await click('studio');await until('document.querySelector(".covers")');await shot('create');
  for(const kind of ['image','music','video']) {
    await click('media',kind);await until('document.querySelector("#mediaForm")');
    assert.equal(await run('document.querySelector("#mediaForm").dataset.kind'),kind);
    assert.equal(await run('document.querySelectorAll("#mediaModel option").length'),{image:5,video:1,music:2}[kind]);
    assert.equal(await run('document.querySelector("#mediaForm").dataset.mode'),'account');
    assert(await run('document.querySelector("#mediaApiPanel").hidden && document.querySelector(".media-api-action").hidden'));
    if(kind==='video')await shot('video');
    await run('document.querySelector("#popup [data-do=studio]").click()');
    await until('document.querySelector(".covers")');
  }
  await click('studioGroup','Claude Design');await until('document.querySelectorAll(".toolrow").length===7');
  await click('dismiss');await click('studio');await until('document.querySelector(".covers")');
  await click('studioGroup','google');await until('document.querySelectorAll(".toolrow").length>=38');
  await shot('google-media');await click('dismiss');
  await run('invoke("switch","claude")');
  await click('pickModel');await until('document.querySelector("#picker[open] [data-value=claude-opus-5-5]")');
  assert.equal(await run('document.querySelectorAll("#pick-list [data-value^=claude-]").length'),13);
  await shot('claude-versions');
  await chooseValue('claude-opus-5-5');await until('!document.querySelector("#picker").open');
  assert.equal(host.view().configs.claude.model,'claude-opus-5-5');
  await run('invoke("switch","codex")');
  await host.command('selection',{id:'claude',model:'',effort:''});
  await run('call("view").then(s=>draw(s,true))');
  await click('themes');await until('document.querySelector(".swatch")');
  await shot('themes');
  const marks=new Set();
  for (const theme of ['light','dark','sage','ink','plum','sand','system']){
    await click('sampleTheme',theme);
    await until('document.querySelector(".swatches [aria-pressed=true], .matchOS[aria-pressed=true]")?.dataset.arg==='+JSON.stringify(theme));
    const mark=await logoFor(theme);
    if(theme==='system')assert.ok(marks.has(mark));
    else marks.add(mark);
  }
  assert.equal(marks.size,6);
  await click('dismiss');await until('!document.querySelector("#popup").open');
  assert.equal(await logoFor('ink'),midnightMark);
  assert.equal(new Host(context).view().prefs.theme,'ink');
  await applyTheme('sage');
  await applyTheme('ink');
  await shot('midnight');
  await click('library','codex');await until('document.querySelector(".toolrow")');
  assert.equal(await logoFor('ink',libraryMark),midnightMark);
  console.log('Library',await run('JSON.stringify(Object.fromEntries(Object.keys(channels).map(k=>[k,catalogRecords.filter(r=>r.mode===k).length])))'));
  await shot('library');
  await run('document.querySelector("#tool-group").value="Coding";document.querySelector("#tool-group").dispatchEvent(new Event("change"))');
  assert(await run('document.querySelectorAll(".toolrow").length>0&&Array.from(document.querySelectorAll(".catalog-entry")).every(b=>catalogRecords[Number(b.dataset.arg)].item.group==="Coding")'));
  await input('#tool-query','/review');
  await until('document.querySelector(".catalog-entry code")?.textContent==="/review"');
  await click('pinTool');await until('document.querySelector("#chats .pinned")');
  await click('toolDetails');await until('document.querySelector(".tool-meta")');
  assert.equal(await run('document.querySelector(".paper").innerText'),'/review');
  await click('backToLibrary');await until('document.querySelector("#tool-query")');
  await click('filterTools','saved');await until('document.querySelectorAll(".toolrow").length===1');
  assert.equal(new Host(context).view().prefs.favorites.length,1);
  await click('pinTool');await until('!document.querySelector("#chats .pinned")');
  await click('dismiss');
  console.log('PASS · six theme logos, Windows appearance, apply and cancel, library search, favorites, terminal command review');
  win.setSize(940,675);await shot('compact');win.setSize(1440,940);
  await input('#message','Draft to preserve');
  await click('pickModel');await until('document.querySelector("#picker[open] [data-value^=gpt-6]")');
  await chooseValue('gpt-6.3-astra');await until('!document.querySelector("#picker").open');
  await click('pickEffort');await until('document.querySelector("#picker[open] [data-value=high]")');
  await chooseValue('high');await until('!document.querySelector("#picker").open');
  assert.equal(await run('document.querySelector("#message").value'),'Draft to preserve');
  await until('document.querySelector(".pickEffort").textContent.includes("High")');
  assert.equal(calls.length,0);
  await run('chatPanel.act("panelTab","assistants");inspector()');
  await click('notes');await until('document.querySelector("#notes")');
  await input('#notes','Keep a recovery path.');await click('saveNotes');
  await until('!document.querySelector("#popup").open');
  await input('#message','Outline a rollout plan for our desktop update.');
  await click('send');await until('document.querySelector(".answer")');
  assert.equal(calls[0].model,'gpt-6.3-astra');
  assert.equal(calls[0].effort,'high');
  await input('#message','What would you add before expanding?');
  await click('switch','antigravity');await until('document.querySelector(".model").innerText.includes("Antigravity")');
  assert.equal(await run('document.querySelector("#message").value'),'What would you add before expanding?');
  await click('pickModel');await until('document.querySelector("#picker[open] [data-value=gemini-4-neon-medium]")');
  await chooseValue('gemini-4-neon-medium');await until('!document.querySelector("#picker").open');
  await click('pickEffort');await until('document.querySelector("#picker[open] [data-value=low]")');
  await chooseValue('low');await until('!document.querySelector("#picker").open');
  // Switching assistants sends directly. Nothing in this handoff needs approval.
  await click('send');await until('document.querySelectorAll(".answer").length===2');
  assert.ok(!(await run('document.querySelector("#popup").open')));
  assert.ok(calls[1].prompt.includes('three-step rollout'));
  assert.equal(calls[1].effort,'low');
  await shot('conversation');
  await click('switch','codex');await until('document.querySelector(".model").innerText.includes("Codex")');
  assert.ok(await run('document.querySelector(".pickEffort").textContent.includes("High")'));
  await input('#message','Recap the decision.');
  await click('send');await until('document.querySelectorAll(".answer").length===3');
  assert.equal(calls.length,3);
  assert.ok(calls[2].prompt.includes('rollback check') && calls[2].prompt.includes('Keep a recovery path.'));
  await click('usage');await until('document.querySelector(".usageRow")');await shot('usage');
  await click('dismiss');await click('connect');await until('document.querySelector(".tabs")');
  await click('setup','nyquest');await until('document.querySelector("#key")');await shot('settings');
  await click('dismiss');await click('prefs');await until('document.querySelector("#theme")');
  assert.equal(await logoFor('ink'),midnightMark);
  await run('document.querySelector("#theme").value="sage";document.querySelector("#theme").dispatchEvent(new Event("change"))');
  await logoFor('sage');
  await input('#theme','dark');
  const darkMark=await logoFor('dark');
  assert.notEqual(darkMark,midnightMark);
  assert.equal(host.view().prefs.theme,'ink','Settings previews must not save the theme');
  await input('#threshold','1');await click('savePrefs');
  await until('document.querySelector(".notice.warn")');await shot('limit');
  assert(!fs.readFileSync(host.profile).includes('Keep a recovery path.'));
  const verify=new Host(context);
  assert.equal(verify.view().chat.turns.length,3);
  assert.equal(verify.view().prefs.theme,'dark');
  assert.equal(verify.view().configs.codex.effort,'high');
  assert.equal(verify.view().configs.antigravity.effort,'low');
  const session=require('electron').session.fromPartition('persist:relay-site-chatgpt');
  session.protocol.handle('https',()=>new Response('<html><title>Offline test</title>Site fixture</html>',{headers:{'Content-Type':'text/html'}}));
  await click('openChatGPT');
  await until('document.querySelector("#webbar small")?.textContent==="chatgpt.com"');
  await click('siteClose');await until('document.querySelector("#webbar").hidden');
  await click('library','chatgpt');await until('document.querySelector("#tool-query")');
  assert.equal(await logoFor('dark',libraryMark),darkMark);
  await input('#tool-query','Images');
  await run('document.querySelector("#tool-results .catalog-entry").click()');
  await until('document.querySelector(".tool-meta")');
  await click('useTool');await until('document.querySelector("#webbar small")?.textContent.startsWith("chatgpt.com")');
  await wait(200);
  assert.equal(new URL(win.contentView.children.at(-1).webContents.getURL()).pathname,'/images');
  await click('siteClose');await until('document.querySelector("#webbar").hidden');
  await click('sites');await until('document.querySelector("#btHost")?.textContent==="chatgpt.com"');
  await click('siteNew');await until('document.querySelector("[data-do=browser]")');
  await click('browser','chatgpt');
  await until('document.querySelector("#webbar small")?.textContent === "chatgpt.com"');
  const panel=win.contentView.children.at(-1);
  assert.equal(panel.webContents.getTitle(),'Offline test');
  assert.equal(panel.getBounds().y,96);
  assert.equal(await panel.webContents.executeJavaScript('typeof window.relay'),'undefined');
  await click('siteReply');await until('document.querySelector("#manualA")');
  await input('#manualQ','Summarize this.');await input('#manualA','Example.');
  await click('siteRecord');await until('document.querySelectorAll(".answer").length===4');
  assert.equal(host.view().chat.turns.at(-1).id,'chatgpt');
  assert.equal(host.view().chat.id,'codex');
  // Search moved into the Ctrl+K palette in 0.37.0. Message text still matches.
  await click('palette');await until('document.querySelector("#palette")');
  await input('#palette','rollback check');
  await until('[...document.querySelectorAll(".palRow")].some(r=>r.textContent.includes("In messages")&&r.textContent.includes("rollback check"))');
  await run('[...document.querySelectorAll(".palRow")].find(r=>r.textContent.includes("In messages")).click()');await until('!document.querySelector("#popup").open');
  for(const id of ['claude','nyquest','anthropic','openai','local']) {
    await run('invoke("switch",'+JSON.stringify(id)+')');
    if(await run('document.querySelector("#popup").open'))await click('dismiss');
    const viaEffort=['claude','nyquest'].includes(id);
    if(viaEffort) {
      await click('pickEffort');await until('document.querySelector("#change-model")');
      assert.match(await run('document.querySelector("#pick-list p").textContent'),id==='claude'?/model first/:/Nyquest Auto/);
      await run('document.querySelector("#change-model").click()');
    } else await click('pickModel');
    await until('document.querySelector("#picker[open] #pick-search")');
    const choice=await run('state.connections[state.chat.id].choices.find(m=>m.efforts.length)?.id');
    assert.ok(choice,id+' missing supported model');
    await chooseValue(choice);
    if(!viaEffort) {
      await until('!document.querySelector("#picker").open');
      await click('pickEffort');
    }
    await until('document.querySelector("#picker[open] [data-value=high]")');
    await chooseValue('high');await until('!document.querySelector("#picker").open');
    assert.equal(host.view().configs[id].effort,'high');
  }
  assert.equal(calls.length,3);
  const apiCalls=[];
  context.api.runApi=async args=>{apiCalls.push(args);return {text:'[Example](https://example.org/)'};};
  await host.command('config',{id:'nyquest',model:'',budget:50,key:'fixture-only'});
  await run('call("view").then(s=>draw(s,true))');
  await input('#message','Find a public example.');
  await click('library','nyquest');await until('document.querySelector(".catalog-entry")');
  await input('#tool-query','Live web data');
  await run('document.querySelector("#tool-results .catalog-entry").click()');
  await until('document.querySelector("[data-do=useTool]")');
  await click('useTool');await until('document.querySelector(".api-tool")');
  await click('send');await until('document.querySelector(".paper")');
  assert.equal(apiCalls.length,0);
  await click('confirm');await until('document.querySelector(".answer a")');
  assert.equal(apiCalls[0].tool,'webSearch');
  assert.equal(apiCalls[0].question,'Find a public example.');
  assert.equal(await run('selectedTool()'),'');
  const total=host.view().chat.turns.length;
  await click('retry','0');await until('!document.querySelector(".answer")');
  assert.equal(host.view().chat.turns.length,0);
  assert.equal(host.view().chat.draft,calls[0].prompt.split('Current request from the user\n').at(-1));
  assert.equal(host.db.threads[1].turns.length,total);
  console.log('PASS · per-message API tool review, source link and retry branch');
  console.log('PASS · model and effort pickers for seven providers, saved choices and outgoing options');
  console.log('PASS · isolated website, offline fixture, manual reply exchange');
  console.log('PASS · Windows encryption, rendering, draft, handoff, preview, quota warning, persistence');
  await click('studio');await until('document.querySelector(".covers")');
  await click('media','image');await until('document.querySelector("#mediaForm")');
  await input('#mediaPrompt','An ink knight.');
  await run('document.querySelector("#mediaApiTab").click()');
  await click('mediaSettings','image');await until('document.querySelector("#mediaKey")');
  await input('#mediaKey','fixture-key');await click('saveMediaSettings','image');
  await until('document.querySelector("[data-do=makeMedia]")');
  await click('makeMedia');await until('document.querySelector(".asset-view img")?.naturalWidth===512');
  assert.equal(host.view().media.used,1);
  await click('dismiss');await until('!document.querySelector("#popup").open');
  for(const [service,route,domain,pathname] of [['google','flow','flow.google.com','/'],['claude','artifacts','claude.ai','/artifacts'],['chatgpt','dots','chatgpt.com','/dots']]){
    if(service!=='chatgpt'){
      const partition=require('electron').session.fromPartition('persist:relay-site-'+service);
      partition.protocol.handle('https',()=>new Response('<html><title>Fixture</title>Offline test</html>',{headers:{'Content-Type':'text/html'}}));
    }
    await click('studio');await until('document.querySelector(".covers")');await click('studioWeb',route);
    await until('document.querySelector("#webbar small")?.textContent.startsWith('+JSON.stringify(domain)+')');
    await wait(160);
    const remote=win.contentView.children.at(-1).webContents;
    assert.equal(new URL(remote.getURL()).pathname,pathname);
    assert.equal(await remote.executeJavaScript('typeof window.relay'),'undefined');
    if(service==='google'){
      await click('allowSave');await until('document.querySelector("#browserMessage").textContent.includes("60 seconds")');
    }
    await click('siteClose');await until('document.querySelector("#webbar").hidden');
  }
  console.log('PASS · image generation fixture, media choices, Claude Design, ChatGPT dot and gated Google panel');
  await win.loadFile(path.join(root,'Gambit-Tools.html'));
  await until('document.querySelectorAll("article").length>=402');
  await input('input','/review');
  assert.ok(await run('document.querySelectorAll("article:not([hidden])").length>0 && document.querySelectorAll("article:not([hidden])").length<80'));
  console.log('PASS · offline HTML reference search and provider website menu routes');
  win.close();
}
app.whenReady().then(smoke).then(()=>app.exit(0)).catch(e=>{console.error(e);app.exit(1);});
