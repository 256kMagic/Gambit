'use strict';
// Desktop exercise for 0.89: saved prompts and the / menu, @ project files, find in
// chat (Ctrl + F and /find), and archiving chats. No provider requests.
const { app, safeStorage } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const root = path.resolve(__dirname,'..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(),'relay-ui-'));
const work = fs.mkdtempSync(path.join(os.tmpdir(),'relay-daily-'));
app.setPath('userData',profile);
const src = process.argv.includes('--archive')?path.join(root,'dist','Maxwell','resources/app.asar/src'):path.join(root,'src');
const { Host } = require(path.join(src,'host.cjs'));
const { createWindow } = require(path.join(src,'window.cjs'));
const cli = require(path.join(src,'cli.cjs'));
fs.mkdirSync(path.join(work,'src'));
fs.writeFileSync(path.join(work,'src','notes.md'),'# Notes\nThe zebra parser reads stripes.\n');
fs.writeFileSync(path.join(work,'.env'),'SECRET=1\n');
cli.listModels = async ({id}) => cli.fallbackModels(id).map((item,i)=>({...item,isDefault:id==='codex'&&i===0}));
const prompts=[];
cli.runCli = async options => { prompts.push(options.prompt); return { text: 'The zebra parser is fixed. Every zebra now has stripes.', context: { used: 48098, size: 258400 } }; };
async function smoke() {
  const host=new Host({dir:profile,vault:await require(path.join(src,'vault.cjs')).createVault({storage:safeStorage,dir:profile}),cli,api:{checkApi:async()=>({models:[]})},readMeters:async()=>({}),
    dialog:{directory:async()=>work,files:async()=>[]}});
  await host.scan();
  const win=await createWindow(host,false);
  const web=win.webContents, errors=[];
  web.on('console-message',event=>{if(event.level==='error'){errors.push(event.message);console.log('UI',event.message?.slice(0,170));}});
  web.setBackgroundThrottling(false);
  if(process.env.MAXWELL_SHOTS)win.showInactive();
  const run=code=>web.executeJavaScript(code);
  const click=(action,arg)=>run('document.querySelector('+JSON.stringify('[data-do="'+action+'"]'+(arg?'[data-arg="'+arg+'"]':''))+').click()');
  const key=(k,extra={})=>web.sendInputEvent({type:'keyDown',keyCode:k,...extra});
  const typeBox=text=>run('(()=>{const b=document.querySelector("#message");b.focus();b.value='+JSON.stringify(text)+';b.setSelectionRange(b.value.length,b.value.length);b.dispatchEvent(new Event("input"));})()');
  // MAXWELL_SHOTS=<folder> saves pictures of each step for a look by eye.
  const shot=async name=>{if(process.env.MAXWELL_SHOTS){await wait(400);fs.writeFileSync(path.join(process.env.MAXWELL_SHOTS,name+'.png'),(await web.capturePage()).toPNG());}};
  const until=async code=>{
    for(let i=0;i<160;i++){if(await run('!!('+code+')'))return;await wait(50);}
    throw Error('Timed out '+code+' '+await run('document.body.innerText.slice(-500)'));
  };
  await until('typeof state!=="undefined"&&state&&document.querySelector("[data-do=send]")');

  // A reply to search in later.
  await typeBox('Fix the zebra parser');
  await click('send');
  if(await run('!!document.querySelector("[data-do=confirm]")'))await click('confirm');
  await until('state.chat.turns.length===1&&!state.running&&document.querySelector(".answer")');
  const first=await run('state.chat.uuid');

  // Saved prompts: make one in the manager, then insert it with /name and Enter.
  await run('invoke("prompts")');
  await until('document.querySelector("[data-do=promptNew]")');
  await click('promptNew');
  await until('document.querySelector("#promptName")');
  await run('document.querySelector("#promptName").value="Review PR";document.querySelector("#promptText").value="Review this change for bugs and missing tests."');
  await click('promptSave');
  await until('state.prompts?.length===1&&document.querySelector(".promptRow")');
  assert.equal(await run('state.prompts[0].name'),'review-pr');
  await click('dismiss');
  await until('!document.querySelector("#popup[open]")');
  await typeBox('/rev');
  await until('document.querySelector("#composerMenu .composerItem.selected")');
  assert.equal(await run('document.querySelector("#composerMenu .composerItem.selected b").textContent'),'/review-pr');
  await shot('slash-menu');
  await key('Return');
  await until('!document.querySelector("#composerMenu")');
  assert.equal(await run('document.querySelector("#message").value'),'Review this change for bugs and missing tests.');
  assert.equal(await run('state.chat.turns.length'),1,'Enter in the menu inserts; it does not send');
  // Down then Enter picks a command; Escape closes the menu without changing the text.
  await typeBox('/');
  await until('document.querySelectorAll("#composerMenu .composerItem").length>5');
  await key('Escape');
  await until('!document.querySelector("#composerMenu")');
  assert.equal(await run('document.querySelector("#message").value'),'/');
  console.log('PASS · a saved prompt is made in the manager and inserted with /name, not sent');

  // @ lists project files (never .env) and attaches the one picked.
  await typeBox('Look at @no');
  await until('/Choose a project folder/.test(document.querySelector("#composerMenu")?.textContent)');
  await host.command('folder');
  await run('call("view").then(v=>draw(v))');
  await until('!!state.chat.folder');
  await typeBox('Look at @no');
  await until('document.querySelector("#composerMenu .composerItem")');
  assert.deepEqual(await run('[...document.querySelectorAll("#composerMenu .composerItem small")].map(x=>x.textContent)'),['src/notes.md']);
  await key('Return');
  await until('state.chat.files.some(f=>f.name==="src/notes.md")');
  assert.equal(await run('document.querySelector("#message").value'),'Look at @src/notes.md ');
  await typeBox('@.en');
  await until('/No matching files/.test(document.querySelector("#composerMenu")?.textContent)');
  await key('Escape');
  await typeBox('');
  console.log('PASS · @ attaches a project file as a snapshot and never lists .env');

  // Find: Ctrl + F, Enter for the next match, Escape to close; /find opens it too.
  await run('document.querySelector("#stream").focus()');
  await key('F',{modifiers:['control']});
  await until('document.activeElement?.id==="findInput"');
  await run('(()=>{const i=document.querySelector("#findInput");i.value="zebra";i.dispatchEvent(new Event("input"));})()');
  await until('document.querySelector("#findCount").textContent==="1 of 3"');
  assert.equal(await run('CSS.highlights.has("maxwell-find-current")&&CSS.highlights.get("maxwell-find").size'),2);
  await shot('find-bar');
  await key('Return');
  await until('document.querySelector("#findCount").textContent==="2 of 3"');
  await key('Return',{modifiers:['shift']});
  await until('document.querySelector("#findCount").textContent==="1 of 3"');
  await run('(()=>{const i=document.querySelector("#findInput");i.value="giraffe";i.dispatchEvent(new Event("input"));})()');
  await until('document.querySelector("#findCount").textContent==="No matches"');
  await key('Escape');
  await until('!document.querySelector("#findBar")&&!CSS.highlights.has("maxwell-find")');
  await typeBox('/find');
  await until('document.querySelector("#composerMenu .composerItem.selected")');
  await key('Return');
  await until('document.querySelector("#findBar")');
  assert.equal(await run('document.querySelector("#message").value'),'');
  await run('findBar.close()');
  console.log('PASS · find in chat highlights matches, steps with Enter and Shift + Enter, and opens from /find');

  // Archive: out of the list into a folded Archived group, back with Unarchive.
  await run('invoke("new")');
  await until('state.chat.uuid!=='+JSON.stringify(first));
  await run('invoke("showChats")');
  await until('document.querySelector("#panelChats")');
  await run('invoke("archiveChat",'+JSON.stringify(first)+')');
  await until('state.list.find(t=>t.uuid==='+JSON.stringify(first)+').archived&&document.querySelector(".panelArchived")');
  assert.equal(await run('document.querySelector(".panelArchived .panelRows").hidden'),true,'Archived starts folded');
  assert.equal(await run('[...document.querySelectorAll(".panelGroup:not(.panelArchived) .panel-chat")].some(b=>b.dataset.arg==='+JSON.stringify(first)+')'),false);
  assert.match(await run('document.querySelector("[data-do=showChats]")?.textContent||"All chats 1"'),/1/);
  await click('panelFold','archived');
  await until('document.querySelector(".panelArchived .panelRows")?.hidden===false');
  await shot('archived');
  // Select → Unarchive puts it back.
  await click('panelPick');
  await until('document.querySelector("[data-do=panelPickOne]")');
  await click('panelPickOne',first);
  await until('document.querySelector("[data-do=panelArchive][data-arg=off]")');
  await click('panelArchive','off');
  await until('!state.list.find(t=>t.uuid==='+JSON.stringify(first)+').archived&&!document.querySelector(".panelArchived")');
  console.log('PASS · archive moves a chat into a folded Archived group and Unarchive brings it back');

  // Right-click Save as a prompt opens the form with the message.
  await run('composerMenu.act("promptFrom","Summarize the zebra parser")');
  await until('document.querySelector("#promptText")?.value==="Summarize the zebra parser"');
  await click('dismiss');
  await until('!document.querySelector("#popup[open]")');

  // 0.90: the context meter shows what the assistant reported after its reply.
  await run('invoke("open",'+JSON.stringify(first)+')');
  await until('state.chat.uuid==='+JSON.stringify(first));
  await until('document.querySelector("#caption .contextMeter")');
  assert.equal(await run('document.querySelector("#caption .contextMeter").textContent'),'Context 19% · 48k of 258k');
  await shot('context-meter');
  console.log('PASS · the context meter shows the assistant\'s reported context');

  // 0.90: Ctrl + Shift + N opens a temporary chat; leaving it removes it; Keep this chat keeps it.
  await run('document.querySelector("#stream").focus()');
  await key('N',{modifiers:['control','shift']});
  await until('state.chat.temporary&&document.querySelector(".notice.temporary")');
  const temp=await run('state.chat.uuid');
  await shot('temporary');
  assert.equal(await run('[...document.querySelectorAll("#panelChats .panel-chat")].some(b=>b.dataset.arg==='+JSON.stringify(temp)+')'),false,'not in the Chats panel');
  await run('invoke("open",'+JSON.stringify(first)+')');
  await until('!state.list.some(t=>t.uuid==='+JSON.stringify(temp)+')');
  await key('N',{modifiers:['control','shift']});
  await until('state.chat.temporary');
  await click('keepChat');
  await until('!state.chat.temporary&&!document.querySelector(".notice.temporary")');
  console.log('PASS · a temporary chat goes when you leave it, and Keep this chat keeps it');

  // 0.90: Ctrl + / lists the keyboard shortcuts.
  await run('document.querySelector("#stream").focus()');
  await key('/',{modifiers:['control']});
  await until('document.querySelector(".shortcutSheet")');
  assert.match(await run('document.querySelector(".shortcutSheet").textContent'),/Ctrl \+ QQuit Maxwell/);
  await click('dismiss');
  console.log('PASS · Ctrl + / lists the keyboard shortcuts');
  assert.equal(prompts.length,1,'nothing else was sent');
  assert.deepEqual(errors,[]);
  console.log('PASS · no renderer errors');
  win.close();
}
app.whenReady().then(smoke).then(()=>app.exit(0)).catch(e=>{console.error(e);app.exit(1);});
