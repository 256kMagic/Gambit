'use strict';
// Desktop exercise for Settings → Updates with a folder source. Stops before installing.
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
const src = process.argv.includes('--archive')?path.join(root,'dist','Gambit','resources/app.asar/src'):path.join(root,'src');
const { Host } = require(path.join(src,'host.cjs'));
const { createWindow } = require(path.join(src,'window.cjs'));
const cli = require(path.join(src,'cli.cjs'));
const name='Gambit-Setup-99.0.0-x64.exe', bytes=Buffer.from('fixture installer');
fs.writeFileSync(path.join(share,name),bytes);
fs.writeFileSync(path.join(share,name+'.sha256'),crypto.createHash('sha256').update(bytes).digest('hex')+'  '+name+'\r\n');
cli.listModels = async ({id}) => cli.fallbackModels(id);
async function smoke() {
  const host=new Host({dir:profile,vault:safeStorage,cli,api:{checkApi:async()=>({models:[]})},readMeters:async()=>({})});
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
  await click('updateCheck');
  await until('document.querySelector("[data-do=updateDownload]")');
  assert.match(await run('document.querySelector("#popup").innerText'),/Gambit 99\.0\.0 is available/);
  await until('document.querySelector("#notices").innerText.includes("Gambit 99.0.0 is available")');
  await click('updateDownload');
  await until('document.querySelector("[data-do=updateInstall]")');
  assert.match(await run('document.querySelector("#popup").innerText'),/downloaded and verified/);
  assert.deepEqual(fs.readFileSync(host.update.ready.file),bytes);
  assert.equal(host.db.prefs.update.source,'folder');
  console.log('PASS · Settings → Updates checks a folder, shows the notice, downloads and verifies the Setup file');
  fs.rmSync(path.dirname(host.update.ready.file),{recursive:true,force:true});
  win.close();
}
app.whenReady().then(smoke).then(()=>app.exit(0)).catch(e=>{console.error(e);app.exit(1);});
