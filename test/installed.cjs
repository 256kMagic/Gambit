'use strict';
// Optional. Checks already signed-in CLI accounts, never sends an agent task.
const { app, safeStorage } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');
const root = path.resolve(__dirname,'..');
const src = path.join(root,'dist',process.argv.includes('--stage')?'Maxwell-next':'Maxwell','resources/app.asar/src');
const { Host } = require(path.join(src,'host.cjs'));
const { createWindow } = require(path.join(src,'window.cjs'));
const cli = require(path.join(src,'cli.cjs'));
const { readMeters } = require(path.join(src,'meters.cjs'));
const dir = fs.mkdtempSync(path.join(os.tmpdir(),'relay-installed-'));
app.setPath('userData',dir);
app.commandLine.appendSwitch('force-device-scale-factor','1');
app.whenReady().then(async()=>{
  if(!process.argv.includes('--read-usage')) throw Error('Pass --read-usage to query installed CLI accounts.');
  cli.configureAgy(path.join(root,'dist/tools/agy.exe'));
  const host = new Host({dir,vault:await require(path.join(src,'vault.cjs')).createVault({storage:safeStorage,dir:dir}),cli,readMeters});
  await host.scan();
  await Promise.all(Object.keys(host.clis).filter(id=>host.clis[id].available).map(id=>host.status(id)));
  for(const id of ['codex','antigravity','claude']){
    const rows=await host.catalog(id);
    console.log(id,'models',rows.length,'default',rows.find(row=>row.isDefault)?.id);
  }
  const win = await createWindow(host,false);
  await host.poll();
  const state=host.view();
  for(const id of Object.keys(host.clis))console.log(id,'installed',host.clis[id].available,'signed in',host.sessions[id],'limits',state.usage[id].windows.length);
  const web = win.webContents;
  const capture=async name=>{
    web.invalidate();await wait(480);
    const out = path.join(root,'dist/preview');
    fs.mkdirSync(out,{recursive:true});
    fs.writeFileSync(path.join(out,name+'.png'),(await web.capturePage()).toPNG());
  };
  await capture('installed');
  for(const [action,name] of [['pickModel','models'],['pickEffort','effort']]){
    await web.executeJavaScript('invoke("'+action+'")');
    await capture(name);
    await web.executeJavaScript('document.querySelector("#picker").close()');
  }
  await web.executeJavaScript('document.querySelector("[data-do=usage]").click()');
  await capture('meters');
  win.close();app.exit(0);
}).catch(e=>{console.error(e.message);app.exit(1);});
