'use strict';
// Desktop exercise for 0.83: Settings → Bring everything in scans a sandbox home
// (Claude Code and Codex history, an Antigravity desktop shortcut), brings both
// chats in with their project folder, the chat says where it came from, Ctrl+K
// finds the window, and Put away / Restore moves the shortcut and back.
const { app, safeStorage } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const root = path.resolve(__dirname,'..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(),'relay-ui-'));
app.setPath('userData',profile);
const src = process.argv.includes('--archive')?path.join(root,'dist','Maxwell','resources/app.asar/src'):path.join(root,'src');
const { Host } = require(path.join(src,'host.cjs'));
const { createWindow } = require(path.join(src,'window.cjs'));
const cli = require(path.join(src,'cli.cjs'));
cli.listModels = async ({id}) => cli.fallbackModels(id);
cli.runCli = async () => ({ text: 'Done.' });

// The sandbox lives outside the temporary folder, which Bring everything in skips.
const sandbox = path.join(root,'dist','smoke-gather');
fs.rmSync(sandbox,{recursive:true,force:true});
const home = path.join(sandbox,'home'), project = path.join(sandbox,'work','alpha');
const SESSION = '0b6a3c9e-1f2d-4e5a-8b7c-9d0e1f2a3b4c', CODEX = '01a006be-97d5-7fa2-b9e0-d55fbe63599d';
const put = (file,text) => { fs.mkdirSync(path.dirname(file),{recursive:true}); fs.writeFileSync(file,text); };
const jsonl = rows => rows.map(r=>JSON.stringify(r)).join('\n')+'\n';
fs.mkdirSync(project,{recursive:true});
put(path.join(home,'.claude','projects','C--work-alpha',SESSION+'.jsonl'),jsonl([
  {type:'user',message:{role:'user',content:'Plan the alpha release'},cwd:project,sessionId:SESSION,timestamp:'2026-12-01T10:00:00Z'},
  {type:'assistant',message:{role:'assistant',content:[{type:'text',text:'Here is the plan.'}]},cwd:project,sessionId:SESSION,timestamp:'2026-12-01T10:00:05Z'}]));
put(path.join(home,'.codex','sessions','2026','12','01','rollout-2026-12-01T10-00-00-'+CODEX+'.jsonl'),jsonl([
  {timestamp:'2026-12-01T11:00:00Z',type:'session_meta',payload:{id:CODEX,cwd:project,originator:'Codex Desktop'}},
  {timestamp:'2026-12-01T11:00:01Z',type:'event_msg',payload:{type:'user_message',message:'Fix the build'}},
  {timestamp:'2026-12-01T11:00:02Z',type:'event_msg',payload:{type:'agent_message',message:'Fixed.'}}]));
const shortcut = path.join(home,'Desktop','Antigravity.lnk');
put(shortcut,'lnk');

async function smoke() {
  const host=new Host({dir:profile,vault:await require(path.join(src,'vault.cjs')).createVault({storage:safeStorage,dir:profile}),cli,api:{checkApi:async()=>({models:[]})},readMeters:async()=>({}),projectRoot:path.join(sandbox,'Maxwell')});
  host.gatherHome=home;
  await host.scan();
  const win=await createWindow(host,false);
  const web=win.webContents, errors=[];
  web.on('console-message',event=>{if(event.level==='error'){errors.push(event.message);console.log('UI',event.message?.slice(0,170));}});
  web.setBackgroundThrottling(false);
  const run=code=>web.executeJavaScript(code);
  const until=async (code,label)=>{
    for(let i=0;i<200;i++){if(await run('!!('+code+')'))return;await wait(50);}
    throw Error('Timed out '+(label||code)+' '+await run('document.body.innerText.slice(-300)'));
  };
  await until('typeof state!=="undefined"&&state');

  // The start screen of a new chat has the button too.
  await until('document.querySelector("#welcome [data-do=gather]")?.textContent.includes("Bring everything in")','start screen button');
  await run('act("prefs")');
  await until('document.querySelector("#popup [data-do=gather]")','Bring in button in Settings');
  await run('document.querySelector("#popup [data-do=gather]").click()');
  await until('document.querySelector("#popup .gatherSources")','scan result');
  const text=await run('document.querySelector("#popup").innerText');
  assert.match(text,/Claude Code · 1 chat\s+1 continues its own session/);
  assert.match(text,/Codex · 1 chat/);
  assert.match(text,/1 project folder/);
  assert.match(text,/Antigravity \(desktop\)/);
  assert.equal(await run('document.querySelector("#popup [data-do=gatherGo]").textContent.trim()'),'Bring in 2 chats');
  await wait(200);
  fs.mkdirSync(path.join(root,'dist','preview'),{recursive:true});
  fs.writeFileSync(path.join(root,'dist','preview','gather.png'),(await web.capturePage()).toPNG());
  console.log('PASS · Settings → Bring everything in lists each assistant, folders and shortcuts');

  await run('document.querySelector("#popup [data-do=gatherGo]").click()');
  await until('document.querySelector("#popup")?.innerText.includes("Brought into Maxwell")','import result');
  assert.match(await run('document.querySelector("#popup").innerText'),/2 chats added/);
  const brought=host.db.threads.filter(t=>t.gathered);
  assert.deepEqual(brought.map(t=>[t.id,t.folder,t.native?.session]).sort(),[['claude',project,SESSION],['codex',project,CODEX]]);
  console.log('PASS · both chats came in with their project folder and session');

  await run('act("dismiss")');
  const uuid=brought.find(t=>t.id==='claude').uuid;
  await run('act("open",'+JSON.stringify(uuid)+')');
  await until('document.body.innerText.includes("Brought in from Claude Code.")&&document.body.innerText.includes("Sending continues that Claude Code session.")','brought-in notice');
  await until('document.body.innerText.includes("Here is the plan.")','imported turns shown');
  console.log('PASS · the chat shows its turns and says where it came from');

  // The right panel (0.84): Chats tab with source marks, sorting, filter and switching.
  await run('localStorage.removeItem("maxwell.panel.v1")');
  await until('document.querySelector("#inspector.chatsTab #panelChats")','Chats tab is the default');
  const row=id=>'document.querySelector("#panelChats [data-do=open][data-arg=\\""+'+JSON.stringify(id)+'+"\\"]")';
  const codexUuid=brought.find(t=>t.id==='codex').uuid;
  await until(row(uuid)+'&&'+row(codexUuid),'brought-in rows');
  assert.equal(await run(row(uuid)+'.querySelector(".panel-mark svg.logo.claude")!==null'),true,'Claude Code mark');
  assert.equal(await run(row(codexUuid)+'.querySelector(".panel-mark svg.logo.codex")!==null'),true,'Codex mark');
  assert.equal(await run(row(uuid)+'.querySelector(".panel-from")!==null'),true,'brought-in badge');
  assert.match(await run(row(uuid)+'.innerText'),/From Claude Code/);
  assert.equal(await run(row(uuid)+'.classList.contains("selected")'),true,'the open chat is marked');
  await run('act("panelSort","source")');
  await until('document.querySelector("#panelChats .panelGroup[data-group=\\"Claude Code\\"]")','source groups');
  const groups=await run('[...document.querySelectorAll("#panelChats .panelGroup")].map(g=>g.dataset.group)');
  assert.deepEqual(groups.slice().sort(),['Claude Code','Codex','Made in Maxwell']);
  assert.equal(groups[0],'Made in Maxwell');
  await run('act("panelFold","source:Codex")');
  await until('document.querySelector("#panelChats .panelGroup[data-group=Codex] .panelRows").hidden','fold');
  await run('act("panelFold","source:Codex")');
  await run('(()=>{const i=document.querySelector("#chatFilter");i.focus();i.value="codex";i.dispatchEvent(new Event("input",{bubbles:true}));})()');
  await until(row(uuid)+'.offsetParent===null&&'+row(codexUuid)+'.offsetParent!==null','filter');
  assert.equal(await run('document.querySelector("#panelChats .panelGroup[data-group=\\"Claude Code\\"]").hidden'),true);
  await run(row(codexUuid)+'.click()');
  await until('state.chat.uuid==='+JSON.stringify(codexUuid),'switch by click');
  await until(row(codexUuid)+'?.classList.contains("selected")','selected after switch');
  assert.equal(await run('document.querySelector("#chatFilter").value'),'codex','filter kept across redraws');
  await run('act("panelTab","assistants")');
  await until('!document.querySelector("#panelChats")&&document.querySelector("#inspector .providers")','Assistants tab');
  assert.equal(await run('JSON.parse(localStorage.getItem("maxwell.panel.v1")).tab'),'assistants');
  await run('document.querySelector("#chats [data-do=showChats]").click()');
  await until('document.querySelector("#inspector.chatsTab #panelChats")&&document.activeElement.id==="chatFilter"','sidebar All chats');
  await run('act("panelSort","recent")');
  await until(row(uuid)+'.offsetParent===null','filter kept after a redraw');
  await wait(200);
  web.invalidate();
  fs.writeFileSync(path.join(root,'dist','preview','chat-panel.png'),(await web.capturePage()).toPNG());
  console.log('PASS · right panel: Chats tab with source marks, sort by source, fold, filter, switch, Assistants tab');

  await web.sendInputEvent({type:'keyDown',keyCode:'K',modifiers:['control']});
  await until('document.querySelector("#palette")');
  await run('(()=>{const i=document.querySelector("#palette");i.value="bring everything";i.dispatchEvent(new Event("input"));})()');
  await until('document.querySelector(".palRow.selected")?.textContent.includes("Bring everything into Maxwell")');
  await web.sendInputEvent({type:'keyDown',keyCode:'Escape'});
  console.log('PASS · Ctrl+K finds Bring everything into Maxwell');

  // A second scan has nothing new; the shortcut is put away and restored.
  await run('act("gather")');
  await until('document.querySelector("#popup")?.innerText.includes("Nothing new to bring in")','second scan');
  assert.match(await run('document.querySelector("#popup").innerText'),/2 already brought in/);
  await run('document.querySelector("#popup [data-do=gatherShortcuts]").click()');
  await until('document.querySelector("#popup [data-do=gatherShortcutsNow]")','confirm');
  await run('document.querySelector("#popup [data-do=gatherShortcutsNow]").click()');
  for(let i=0;i<100&&fs.existsSync(shortcut);i++)await wait(50);
  assert.ok(!fs.existsSync(shortcut),'the shortcut was put away');
  assert.equal(fs.readdirSync(path.join(profile,'Shortcuts put away')).length,1);
  await until('document.querySelector("#popup")?.innerText.includes("No other assistant shortcuts to put away")','rescanned');
  await run('document.querySelector("#popup [data-do=gatherRestore]").click()');
  for(let i=0;i<100&&!fs.existsSync(shortcut);i++)await wait(50);
  assert.ok(fs.existsSync(shortcut),'Restore put it back');
  console.log('PASS · Put away shortcuts and Restore shortcuts');

  // Clean up (0.86, ticked since 0.87): the Codex session is deleted in Codex; its chat is offered ticked, and deleted only after confirming.
  fs.rmSync(path.join(home,'.codex','sessions','2026','12','01','rollout-2026-12-01T10-00-00-'+CODEX+'.jsonl'));
  await run('act("gather")');
  await until('document.querySelector("#popup [data-cleanup]")','Clean up list');
  assert.match(await run('document.querySelector("#popup").innerText'),/Clean up[\s\S]*Deleted in the assistant · 1[\s\S]*Fix the build/);
  assert.equal(await run('document.querySelector("#popup [data-cleanup]").checked'),true,'deleted in the assistant comes ticked');
  await run('act("gatherCleanNone")');
  await run('invoke("gatherClean")');
  await until('document.body.innerText.includes("Tick the chats to delete first.")','nothing ticked');
  await run('act("gatherCleanAll")');
  await run('act("gatherClean")');
  await until('document.querySelector("#popup [data-do=gatherCleanupNow]")','confirm delete');
  assert.ok(host.db.threads.some(t=>t.uuid===codexUuid),'nothing deleted before confirming');
  await run('act("gatherCleanupNow")');
  await until('!document.querySelector("#popup [data-cleanup]")&&document.querySelector("#popup")?.innerText.includes("Nothing new to bring in")','list updated');
  assert.ok(!host.db.threads.some(t=>t.uuid===codexUuid),'the chat is gone from Maxwell');
  assert.ok(host.db.threads.some(t=>t.uuid===uuid),'the Claude chat stays');
  await until('!state.list.some(t=>t.uuid==='+JSON.stringify(codexUuid)+')','chat list refreshed');
  console.log('PASS · Clean up offers a chat deleted in Codex, ticked, and deletes it after confirming');
  await run('act("dismiss")');

  // Select in the Chats panel (0.87): pick chats, delete them with one confirmation.
  const extra=(await host.command('new',{id:'codex'})).chat.uuid;
  await run('call("view").then(v=>draw(v,false))');
  await until('state.list.some(t=>t.uuid==='+JSON.stringify(extra)+')','new chat listed');
  await run('act("showChats")');
  await run('(()=>{const i=document.querySelector("#chatFilter");i.value="";i.dispatchEvent(new Event("input",{bubbles:true}));})()');
  await run('act("panelPick")');
  await until('document.querySelector(".panelPickBar")','Select mode');
  for(const u of [uuid,extra])await run('document.querySelector(\'#panelChats [data-do=panelPickOne][data-arg="'+u+'"]\').click()');
  await until('document.querySelector("#panelPicked")?.textContent==="2 selected"','two selected');
  web.invalidate();
  fs.writeFileSync(path.join(root,'dist','preview','chat-select.png'),(await web.capturePage()).toPNG());
  await run('act("panelDelete")');
  await until('document.querySelector("#popup [data-do=panelDeleteNow]")','confirm');
  assert.match(await run('document.querySelector("#popup").innerText'),/Delete 2 chats from Maxwell\?[\s\S]*will not be brought in again/);
  assert.ok(host.db.threads.some(t=>t.uuid===uuid),'nothing deleted before confirming');
  await run('document.querySelector("#popup [data-do=panelDeleteNow]").click()');
  await until('!state.list.some(t=>t.uuid==='+JSON.stringify(uuid)+'||t.uuid==='+JSON.stringify(extra)+')','list refreshed');
  assert.ok(!host.db.threads.some(t=>t.uuid===uuid||t.uuid===extra));
  await until('!document.querySelector(".panelPickBar")&&!document.querySelector("#popup[open]")','Select mode ends');
  console.log('PASS · Chats panel Select deletes two chats after one confirmation');

  assert.deepEqual(errors,[]);
  console.log('PASS · no renderer errors');
  win.close();
  fs.rmSync(sandbox,{recursive:true,force:true});
}
app.whenReady().then(smoke).then(()=>app.exit(0)).catch(e=>{console.error(e);app.exit(1);});
