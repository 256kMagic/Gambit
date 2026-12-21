'use strict';
// Desktop exercise for Settings → Updates with a folder source, then the
// one-click "Update now" from the notice. The installer launch and the quit
// are replaced, so nothing is installed and this window stays open.
const { app, safeStorage } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const root = path.resolve(__dirname,'..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(),'relay-ui-'));
const share = fs.mkdtempSync(path.join(os.tmpdir(),'gambit-share-'));
app.setPath('userData',profile);
const src = process.argv.includes('--archive')?path.join(root,'dist','Maxwell','resources/app.asar/src'):path.join(root,'src');
const { Host } = require(path.join(src,'host.cjs'));
const { createWindow } = require(path.join(src,'window.cjs'));
const cli = require(path.join(src,'cli.cjs'));
const updater = require(path.join(src,'updater.cjs'));
const launched=[];let quit=0;
updater.launchInstaller=async(...args)=>{launched.push(args);};
updater.copyKind=()=>'installed';
app.quit=()=>{quit++;};
const name='Gambit-Setup-99.0.0-x64.exe', bytes=Buffer.from('fixture installer');
fs.writeFileSync(path.join(share,name),bytes);
fs.writeFileSync(path.join(share,name+'.sha256'),crypto.createHash('sha256').update(bytes).digest('hex')+'  '+name+'\r\n');
cli.listModels = async ({id}) => cli.fallbackModels(id);
async function smoke() {
  const host=new Host({dir:profile,vault:await require(path.join(src,'vault.cjs')).createVault({storage:safeStorage,dir:profile}),cli,api:{checkApi:async()=>({models:[]})},readMeters:async()=>({})});
  await host.scan();
  const win=await createWindow(host,false);
  const web=win.webContents;
  web.on('console-message',event=>{if(event.level==='error')console.log('UI',event.message?.slice(0,170));});
  const run=code=>web.executeJavaScript(code);
  const click=action=>run('document.querySelector('+JSON.stringify('[data-do="'+action+'"]')+').click()');
  const until=async code=>{
    for(let i=0;i<160;i++){if(await run('!!('+code+')'))return;await wait(50);}
    throw Error('Timed out '+code+' '+await run('document.body.innerText.slice(-500)'));
  };
  await until('document.querySelector("[data-do=send]")');
  await click('prefs');await until('document.querySelector("[data-do=updates]")');
  await click('updates');await until('document.querySelector("#updSource")');
  assert.match(await run('document.querySelector("#popup").innerText'),/Installed version: \d+\.\d+\.\d+/);
  await run(`(()=>{const s=document.querySelector('#updSource');s.value='folder';s.onchange({target:s});document.querySelector('#updPath').value=${JSON.stringify(share)};})()`);
  assert.equal(await run('document.querySelector("#updGithub").hidden'),true);
  assert.equal(await run('document.querySelector("details.upd-source").open'),false,'source settings start folded');
  await click('updateCheck');
  await until('document.querySelector("#popup [data-do=updateNow]")');
  assert.match(await run('document.querySelector("#popup").innerText'),/Maxwell 99\.0\.0 is available[\s\S]*No Setup pages to click through/);
  assert.equal(await run('document.querySelector("#popup [data-do=updateNow]").innerText.trim()'),'Update now');
  assert.equal(host.db.prefs.update.source,'folder');
  fs.mkdirSync(path.join(root,'dist','preview'),{recursive:true});
  await wait(500);
  fs.writeFileSync(path.join(root,'dist','preview','update-now.png'),(await web.capturePage()).toPNG());
  console.log('PASS · Settings → Updates checks a folder and offers one Update now button');
  await run('document.querySelector("#popup").close()');
  await until('document.querySelector("#notices [data-do=updateNow]")');
  assert.match(await run('document.querySelector("#notices").innerText'),/Maxwell 99\.0\.0 is available/);
  // One click from the notice: download, verify, then install with reopen and quit. No confirmation.
  await run('document.querySelector("#notices [data-do=updateNow]").click()');
  for(let i=0;i<200&&!launched.length;i++)await wait(50);
  assert.equal(launched.length,1,'Setup launched once');
  const [file,pid,,exe,opts]=launched[0];
  assert.deepEqual(fs.readFileSync(file),bytes);
  assert.equal(file,host.update.ready.file);
  assert.equal(pid,process.pid);assert.equal(exe,process.execPath);
  assert.deepEqual(opts,{reopen:true});
  assert.equal(quit,1,'Maxwell closes for Setup');
  console.log('PASS · Update now downloads, verifies, starts Setup in update mode and closes, with no extra clicks');
  fs.rmSync(path.dirname(host.update.ready.file),{recursive:true,force:true});
  // Reopened after a Setup that failed: the notice says so and offers Try again.
  host.updateFailed={code:5,version:'0.0.1'};
  web.reload();
  await until('document.querySelector("#notices [data-do=updateNow]")&&document.querySelector("#notices").innerText.includes("still closing")');
  await click('dismissUpdated');
  await until('!document.querySelector("#notices").innerText.includes("still closing")');
  assert.equal(host.updateFailed,null);
  console.log('PASS · A failed update says so after Maxwell reopens, and the notice can be dismissed');
  win.close();
}
app.whenReady().then(smoke).then(()=>app.exit(0)).catch(e=>{console.error(e);app.exit(1);});
