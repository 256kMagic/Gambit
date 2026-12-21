'use strict';
// Desktop exercise for pictures in the composer: paste, drop, shrink, remove and send. No provider requests.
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
const calls = [];
cli.listModels = async ({id}) => cli.fallbackModels(id).map((item,i)=>({...item,isDefault:id==='codex'&&i===0}));
cli.runCli = async options => {
  calls.push(options);
  options.onStatus('Responding');
  return {text:'Two pictures received.'};
};
async function smoke() {
  const host=new Host({dir:profile,vault:await require(path.join(src,'vault.cjs')).createVault({storage:safeStorage,dir:profile}),cli,api:{checkApi:async()=>({models:[]})},readMeters:async()=>({})});
  await host.scan();
  const win=await createWindow(host,false);
  const web=win.webContents;
  web.on('console-message',event=>{if(event.level==='error')console.log('UI',event.message?.slice(0,170));});
  web.setBackgroundThrottling(false);
  const run=code=>web.executeJavaScript(code);
  const click=(action,arg)=>run('document.querySelector('+JSON.stringify('[data-do="'+action+'"]'+(arg?'[data-arg="'+arg+'"]':''))+').click()');
  const chips=()=>run('[...document.querySelectorAll("[data-do=imageRemove]")].map(b=>b.textContent)');
  const until=async code=>{
    for(let i=0;i<160;i++){if(await run('!!('+code+')'))return;await wait(50);}
    throw Error('Timed out '+code+' '+await run('document.body.innerText.slice(-500)'));
  };
  await until('document.querySelector("[data-do=imagePick]")');
  // Make a picture in the page: a small one, and a detailed one far over the 3.75 MB limit.
  await run(`window.makePicture=async(name,w,h,noise)=>{
    const c=document.createElement('canvas');c.width=w;c.height=h;
    const g=c.getContext('2d');
    if(noise){const d=g.createImageData(w,h);for(let i=0;i<d.data.length;i++)d.data[i]=i%4===3?255:Math.random()*256;g.putImageData(d,0,0);}
    else{g.fillStyle='#2050ff';g.fillRect(0,0,w,h);}
    const blob=await new Promise(r=>c.toBlob(r,'image/png'));
    return new File([blob],name,{type:'image/png'});
  };true`);
  await run(`(async()=>{const dt=new DataTransfer();dt.items.add(await makePicture('screenshot.png',64,64,false));
    document.querySelector('#message').dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));})()`);
  await until('document.querySelectorAll("[data-do=imageRemove]").length===1');
  const big=await run(`(async()=>{const f=await makePicture('detailed.png',2600,2600,true);const dt=new DataTransfer();dt.items.add(f);
    document.querySelector('#message').dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));return f.size;})()`);
  assert.ok(big>3.75*1024*1024,'fixture must exceed the limit');
  await until('document.querySelectorAll("[data-do=imageRemove]").length===2');
  const pending=host.images.get(host.db.active);
  assert.equal(pending[1].name,'detailed.jpg');
  assert.equal(pending[1].mime,'image/jpeg');
  assert.ok(pending[1].size<=3.75*1024*1024);
  console.log('PASS · paste a picture and shrink a detailed one from '+(big/1048576).toFixed(1)+' MB to '+(pending[1].size/1048576).toFixed(1)+' MB');
  await run(`(async()=>{const dt=new DataTransfer();dt.items.add(await makePicture('dropped.png',32,32,false));
    document.querySelector('#stream').dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}));})()`);
  await until('document.querySelectorAll("[data-do=imageRemove]").length===3');
  assert.match((await chips())[2],/dropped\.png/);
  // A dropped document is not a picture and is not attached.
  await run(`(()=>{const dt=new DataTransfer();dt.items.add(new File(['notes'],'notes.txt',{type:'text/plain'}));
    document.dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}));})()`);
  await wait(200);
  assert.equal((await chips()).length,3);
  await click('imageRemove',pending[1].id);
  await until('document.querySelectorAll("[data-do=imageRemove]").length===2');
  console.log('PASS · drop pictures anywhere, ignore other dropped files, remove a picture');
  await run('(()=>{const el=document.querySelector("#message");el.value="What is in these?";el.dispatchEvent(new Event("input"))})()');
  await click('send');
  await until('document.querySelector(".answer")||document.querySelector("[data-do=confirm]")');
  if(await run('!!document.querySelector("[data-do=confirm]")')){
    assert.match(await run('document.querySelector("#popup").textContent'),/2 pictures/);
    await click('confirm');
  }
  await until('document.querySelector(".answer")');
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0].images.map(i=>[i.name,i.mime]),[['screenshot.png','image/png'],['dropped.png','image/png']]);
  await until('!document.querySelector("[data-do=imageRemove]")');
  assert.match(await run('document.querySelector("article").textContent'),/screenshot\.png · dropped\.png/);
  console.log('PASS · send pictures with the message, clear the composer and list them on the turn');
  win.close();
}
app.whenReady().then(smoke).then(()=>app.exit(0)).catch(e=>{console.error(e);app.exit(1);});
