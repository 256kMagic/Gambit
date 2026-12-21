'use strict';
// Desktop exercise for 0.40: the voice button, the listening chip, text placed
// at the cursor, the shortcut, errors, and voice while a reply runs. Uses a
// stand-in for Windows dictation; test/voice.test.cjs covers the real one.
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
let release = null;
cli.listModels = async ({id}) => cli.fallbackModels(id);
cli.runCli = async options => {
  if (/slow/.test(options.prompt)) await new Promise(r => { release = r; options.signal.addEventListener('abort', r); });
  return { text: 'Done.' };
};

async function smoke() {
  const host=new Host({dir:profile,vault:await require(path.join(src,'vault.cjs')).createVault({storage:safeStorage,dir:profile}),cli,api:{checkApi:async()=>({models:[]})},readMeters:async()=>({})});
  await host.scan();
  const calls=[];
  let listening=false;
  const emit=event=>host.push('voice',event);
  host.voice={active:()=>listening,close(){calls.push('close');listening=false;},
    start(){calls.push('start');listening=true;setTimeout(()=>emit({type:'state',listening:true,culture:'en-US'}),50);return {listening:true};},
    stop(){calls.push('stop');listening=false;setTimeout(()=>emit({type:'state',listening:false}),50);return {listening:false};}};
  const win=await createWindow(host,false);
  const web=win.webContents, errors=[];
  web.on('console-message',event=>{if(event.level==='error'){errors.push(event.message);console.log('UI',event.message?.slice(0,170));}});
  web.setBackgroundThrottling(false);
  const run=code=>web.executeJavaScript(code);
  const until=async (code,label)=>{
    for(let i=0;i<200;i++){if(await run('!!('+code+')'))return;await wait(50);}
    throw Error('Timed out '+(label||code)+' '+await run('document.body.innerText.slice(-300)'));
  };
  const box='document.querySelector("#message")';
  await until('typeof state!=="undefined"&&state&&document.querySelector("#tools [data-do=voice]")');

  // The button starts listening; the chip shows what is being heard.
  await run('document.querySelector("#tools [data-do=voice]").click()');
  await until('document.querySelector(".voiceChip")&&document.querySelector("#tools [data-do=voice]").classList.contains("listening")');
  assert.deepEqual(calls,['start']);
  await until('document.querySelector("#voiceHeard").textContent.startsWith("Listening")');
  emit({type:'partial',text:'fix the log'});
  await until('document.querySelector("#voiceHeard").textContent==="fix the log"');
  emit({type:'level',level:40});
  await until('document.querySelector(".voiceChip").style.getPropertyValue("--level")==="40%"');
  await wait(400);
  fs.mkdirSync(path.join(root,'dist','preview'),{recursive:true});
  fs.writeFileSync(path.join(root,'dist','preview','voice.png'),(await web.capturePage()).toPNG());
  console.log('PASS · the voice button listens and the chip shows partial text and the sound level');

  // Text goes in at the cursor, with spacing and capitals that fit.
  await run(box+'.value="Please";'+box+'.setSelectionRange(6,6)');
  emit({type:'text',text:'Fix the login page'});
  await until(box+'.value==="Please fix the login page"');
  emit({type:'text',text:', then run tests.'});
  await until(box+'.value==="Please fix the login page, then run tests."');
  emit({type:'text',text:'I think Maxwell is fine'});
  await until(box+'.value==="Please fix the login page, then run tests. I think Maxwell is fine"');
  await run(box+'.setSelectionRange(7,7)');
  emit({type:'text',text:'Quickly'});
  await until(box+'.value.startsWith("Please quickly fix")');
  assert.equal(await run('document.querySelector("#voiceHeard").textContent'),'Listening… speak, then pause');
  console.log('PASS · recognized text goes in at the cursor with sensible spaces and capitals');

  // The draft is saved like typed text.
  await until('true');
  await run('document.querySelector("[data-do=new]")?.click()');
  await wait(300);
  const first=host.db.threads.find(t=>(t.draft||'').startsWith('Please quickly fix'));
  assert.ok(first,'draft saved');
  await run('invoke("open",'+JSON.stringify(first.uuid)+')');
  await until(box+'.value.startsWith("Please quickly fix")');
  console.log('PASS · dictated text is kept as the chat draft');

  // Ctrl+Shift+Space stops; errors show as a message.
  await web.sendInputEvent({type:'keyDown',keyCode:'Space',modifiers:['control','shift']});
  await until('!document.querySelector(".voiceChip")&&!document.querySelector("#tools [data-do=voice]").classList.contains("listening")');
  assert.deepEqual(calls,['start','stop']);
  calls.length=0;
  emit({type:'error',message:'No microphone is available, or Windows blocked it.'});
  await until('document.querySelector("#toast")?.textContent.includes("No microphone")');
  console.log('PASS · Ctrl + Shift + Space stops listening and problems are shown');

  // Voice still works while a reply runs, and Ctrl+K lists it.
  await run(box+'.value="slow task";'+box+'.dispatchEvent(new Event("input"))');
  await run('document.querySelector("[data-do=send]").click()');
  if(await run('!!document.querySelector("[data-do=confirm]")'))await run('document.querySelector("[data-do=confirm]").click()');
  await until('state.running');
  await web.sendInputEvent({type:'keyDown',keyCode:'Space',modifiers:['control','shift']});
  await until('document.querySelector(".voiceChip")');
  emit({type:'text',text:'Also check the footer'});
  await until(box+'.value==="Also check the footer"');
  assert.ok(await run('!!document.querySelector("[data-do=queueSend]")'));
  release?.();
  await until('!state.running');
  await run('document.querySelector(".voiceChip [data-do=voice]").click()');
  await until('!document.querySelector(".voiceChip")');
  await web.sendInputEvent({type:'keyDown',keyCode:'K',modifiers:['control']});
  await until('document.querySelector("#palette")');
  await run('(()=>{const i=document.querySelector("#palette");i.value="voice";i.dispatchEvent(new Event("input"));})()');
  await until('document.querySelector(".palRow.selected")?.textContent.includes("Voice input")');
  await web.sendInputEvent({type:'keyDown',keyCode:'Escape'});
  console.log('PASS · voice works while a reply runs, and Ctrl+K lists it');

  assert.deepEqual(errors,[]);
  console.log('PASS · no renderer errors');
  win.close();
  await wait(100);
  assert.deepEqual(calls,['start','stop','close']);
}
app.whenReady().then(smoke).then(()=>app.exit(0)).catch(e=>{console.error(e);app.exit(1);});
