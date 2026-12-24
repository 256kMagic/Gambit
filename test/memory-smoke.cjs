'use strict';
// Desktop exercise for 0.43: project memory from the sidebar, from part of a
// reply, and in Ctrl+K, and that it goes into the next request. No provider requests.
const { app, safeStorage } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const root = path.resolve(__dirname,'..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(),'relay-ui-'));
const work = fs.mkdtempSync(path.join(os.tmpdir(),'relay-memory-'));
fs.writeFileSync(path.join(work,'index.js'),'console.log(1)\n');
app.setPath('userData',profile);
const src = process.argv.includes('--archive')?path.join(root,'dist','Maxwell','resources/app.asar/src'):path.join(root,'src');
const { Host } = require(path.join(src,'host.cjs'));
const { createWindow } = require(path.join(src,'window.cjs'));
const cli = require(path.join(src,'cli.cjs'));
const prompts = [];
cli.listModels = async ({id}) => cli.fallbackModels(id);
cli.runCli = async options => { prompts.push(options.prompt); return { text: 'Use port 4100 for the dev server. Tests live in spec/ and run with npm test.' }; };

async function smoke() {
  const host=new Host({dir:profile,vault:await require(path.join(src,'vault.cjs')).createVault({storage:safeStorage,dir:profile}),cli,api:{checkApi:async()=>({models:[]})},readMeters:async()=>({}),dialog:{directory:async()=>work}});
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
  const click=sel=>run('document.querySelector('+JSON.stringify(sel)+').click()');
  const send=async text=>{
    const turns=await run('state.chat.turns.length');
    await run('document.querySelector("#message").value='+JSON.stringify(text)+';document.querySelector("#message").dispatchEvent(new Event("input"))');
    await click('[data-do=send]');
    if(await run('!!document.querySelector("[data-do=confirm]")'))await click('[data-do=confirm]');
    await until('!state.running&&state.chat.turns.length>'+turns);
  };
  await until('typeof state!=="undefined"&&state&&document.querySelector("[data-do=send]")');
  await run('chatPanel.act("panelTab","assistants");inspector()');
  assert.equal(await run('!!document.querySelector("#inspector [data-do=memory]")'),false,'no memory without a folder');
  await run('invoke("setFolder")');
  await until('state.chat.folder&&document.querySelector("#inspector [data-do=memory]")');
  assert.equal(await run('document.querySelector("#inspector [data-do=memory]").textContent.trim()'),'Add project memory');

  // The sidebar button opens memory for this folder; saving marks the button.
  await click('#inspector [data-do=memory]');
  await until('document.querySelector("#popup").open&&document.querySelector("#memoryText")');
  assert.match(await run('document.querySelector("#popup h2").textContent'),new RegExp('Project memory · '+path.basename(work)));
  await run('document.querySelector("#memoryText").value="Use British spelling in docs."');
  await click('[data-do=saveMemory]');
  await until('document.querySelector("#inspector [data-do=memory]").textContent.trim()==="Project memory"&&document.querySelector("#inspector [data-do=memory]").classList.contains("accent")');
  await until('document.querySelector("#toast")?.textContent.includes("Project memory saved")');
  console.log('PASS · the sidebar opens project memory for the folder and saves it');

  // Remember keeps just the selected part of a reply.
  await send('How do I run it?');
  await run(`(()=>{const a=document.querySelector("#turn-0 .answer p");const t=a.firstChild;const r=document.createRange();
    const i=t.textContent.indexOf("Tests live");r.setStart(t,i);r.setEnd(t,t.textContent.length);const s=getSelection();s.removeAllRanges();s.addRange(r);})()`);
  await click('#turn-0 [data-do=rememberReply]');
  await until('document.querySelector("#popup").open&&document.querySelector("#memoryText")');
  assert.equal(await run('document.querySelector("#memoryText").value'),'Use British spelling in docs.\n\nTests live in spec/ and run with npm test.');
  await click('[data-do=saveMemory]');
  await until('!document.querySelector("#popup").open');
  console.log('PASS · Remember adds the selected part of a reply to project memory');

  // The next request carries it, for any assistant.
  await send('Add a test');
  assert.match(prompts.at(-1),/Project memory for .*\nUse British spelling in docs\.\n\nTests live in spec\/ and run with npm test\.\nEnd of project memory/);
  console.log('PASS · the next request includes the project memory');

  // Ctrl+K opens it too.
  await web.sendInputEvent({type:'keyDown',keyCode:'K',modifiers:['control']});
  await until('document.querySelector("#palette")');
  await run('(()=>{const i=document.querySelector("#palette");i.value="project memory";i.dispatchEvent(new Event("input"));})()');
  await until('document.querySelector(".palRow.selected")?.textContent.includes("Project memory")');
  await web.sendInputEvent({type:'keyDown',keyCode:'Return'});
  await until('document.querySelector("#popup").open&&document.querySelector("#memoryText")');
  await run('document.querySelector("#memoryText").value=""');
  await click('[data-do=saveMemory]');
  await until('document.querySelector("#inspector [data-do=memory]").textContent.trim()==="Add project memory"');
  await until('document.querySelector("#toast")?.textContent.includes("Project memory cleared")');
  console.log('PASS · Ctrl+K opens project memory, and clearing it works');

  assert.deepEqual(errors,[]);
  console.log('PASS · no renderer errors');
  win.close();
}
app.whenReady().then(smoke).then(()=>app.exit(0)).catch(e=>{console.error(e);app.exit(1);});
