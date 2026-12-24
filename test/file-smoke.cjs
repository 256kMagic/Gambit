'use strict';
// Run using Electron, an isolated empty profile, and synthetic fixtures.
const {app,safeStorage}=require('electron');
const {join,resolve}=require('node:path');
const fs=require('node:fs');
const os=require('node:os');
const assert=require('node:assert/strict');
const {setTimeout:wait}=require('node:timers/promises');
const root=resolve(__dirname,'..');
const src=process.argv.includes('--archive')?join(root,'dist',process.argv.includes('--stage')?'Maxwell-next':'Maxwell','resources/app.asar/src'):join(root,'src');
const {registerScheme}=require(join(src,'file-window.cjs'));
registerScheme();
const {Host}=require(join(src,'host.cjs'));
const {createWindow}=require(join(src,'window.cjs'));
const temp=fs.mkdtempSync(join(os.tmpdir(),'Gambit-file-test-'));
app.setPath('userData',temp);
app.commandLine.appendSwitch('mute-audio');
app.commandLine.appendSwitch('force-device-scale-factor','1');
async function run(){
  const input=resolve(process.env.GAMBIT_FIXTURES||join(root,'../gambit-fixtures'));
  let paths=[],calls=[];
  const cli={fallbackModels:()=>[],runCli:async o=>{
    calls.push(o);
    return {text:'Fixture response for reader research.'};
  }};
  const host=new Host({dir:temp,vault:await require(join(src,'vault.cjs')).createVault({storage:safeStorage,dir:temp}),readMeters:async()=>({}),dialog:{files:async()=>paths},cli,api:{}});
  host.clis=Object.fromEntries(['codex','claude','antigravity'].map(id=>[id,{available:true}]));
  host.sessions.codex=true;
  host.db.threads[0].notes='PRIVATE_NOTE';
  const win=await createWindow(host,false);
  const web=win.webContents;
  web.setAudioMuted(true);
  web.on('console-message',details=>{if(details.level==='error')console.log('Renderer error',details.message?.slice(0,140));});
  const js=expr=>web.executeJavaScript(expr);
  const until=async expr=>{
    for(let i=0;i<180;i++){if(await js('Boolean('+expr+')'))return;await wait(80);}
    throw Error('Timed out '+expr+' · '+await js('document.querySelector(".fileMessage")?.textContent||document.querySelector("#toast").textContent'));
  };
  const click=sel=>js('document.querySelector('+JSON.stringify(sel)+').click()');
  const press=op=>click('[data-file="'+op+'"]');
  const open=async (name,op='files')=>{
    paths=[resolve(input,name)];await click('[data-do="'+op+'"]');await until('document.querySelector(".readerMain")');
  };
  const shot=async name=>{
    await wait(200);
    fs.mkdirSync(join(root,'dist','preview'),{recursive:true});
    fs.writeFileSync(join(root,'dist','preview',name+'.png'),(await web.capturePage()).toPNG());
  };
  await until('document.querySelector("[data-do=files]")');
  await open('atlas.pdf');
  await until('document.querySelector(".readerImage")?.naturalWidth>0');
  await press('next');await until('document.querySelector("#readerPage")?.value==="2"');
  await press('plain');assert.match(await js('document.querySelector("#readerText").textContent'), /Page rendering fixture/);
  await press('close');
  for(const [name,needle] of [['sheet.xlsx','West'],['slides.pptx','Presentation example'],['archive.zip','readme.txt'],['sample.pcap','PCAP'],['log.txt','Hello']]){
    await open(name);
    const v=await js('document.querySelector("#readerText")?.textContent');
    assert.ok(v?.includes(needle),name+' text unavailable');
    assert(!v.includes('SECRETPCAP')&&!v.includes('private archive contents'));
    if(name==='log.txt'){await press('next');await until('document.querySelector("#readerPage")?.value==="2"');}
    await press('close');
  }
  assert.equal(host.db.threads[0].files.length,0);
  await open('letter.docx','attach');
  await shot('reader');
  await press('attach');await press('commit');
  await until('!document.querySelector("#filesView").open');
  assert.equal(host.db.threads[0].files.length,1);
  assert.ok(host.db.threads[0].files[0].text.includes('Local Word preview'));
  console.log('PASS document page navigation, text paging, capture, archive and reviewed snapshot');
  await open('photo.png');await until('document.querySelector(".readerImage")?.naturalWidth===188');await press('close');
  await open('clip.webm');
  await until('document.querySelector("#readerBody video")?.readyState>=1');
  assert(await js('document.querySelector("video").duration>1'));
  await press('close');
  if(process.env.GAMBIT_AUDIO_TEST){
    await open(process.env.GAMBIT_AUDIO_TEST);
    await until('document.querySelector("audio")?.readyState>=1');
    assert(await js('document.querySelector("audio").duration>37000'));
    assert.equal(await js('document.querySelectorAll("[data-file=chapter]").length'),28);
    await press('chapter');
    await click('[data-file=chapter][data-index="24"]');
    await until('document.querySelector("audio").currentTime>20000 && !document.querySelector("audio").seeking');
    await press('close');
    console.log('PASS real M4B, 28 chapters, seek beyond 20,000 seconds, muted');
  }
  console.log('PASS native image and video via private media scheme');
  await open('private-name.qzx');
  await shot('reader-research');
  await press('research');
  assert.equal(calls.length,0);
  assert(!await js('document.querySelector(".readerPrompt").innerText.includes("private-name")'));
  await press('cancel');await press('research');await press('launch');
  await js('chatPanel.act("panelTab","assistants");inspector()');
  await until('document.querySelector("[data-do=readerBuild]")');
  assert.equal(calls.length,1);
  assert.equal(calls[0].formatSearch,true);
  assert.equal(calls[0].allowEdits,false);
  assert(!/private-name|PRIVATE_STRING|PRIVATE_NOTE|Local Word preview|letter.docx/.test(calls[0].prompt));
  assert.match(calls[0].prompt,/qzx/i);
  await click('[data-do=readerBuild]');await press('build');
  await until('document.querySelectorAll(".answer").length && !document.querySelector("#working")');
  for(let i=0;i<40&&calls.length<2;i++)await wait(50);
  assert.equal(calls.length,2);
  assert.equal(calls[1].allowEdits,true);
  assert(calls[1].cwd.startsWith(join(temp,'Reader builds')));
  assert(fs.existsSync(join(calls[1].cwd,'src','file-detect.cjs')));
  assert.equal(host.edits,false);
  console.log('PASS format-only approval, isolated read-only research, isolated source build with mock Codex');
  win.close();
}
app.whenReady().then(run).then(()=>app.exit(0)).catch(e=>{console.error(e);app.exit(1);});
