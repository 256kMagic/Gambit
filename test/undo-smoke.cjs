'use strict';
// Desktop exercise for review and undo: a mock agent edits a real git project, then the window reverts one part, one file and the rest.
const { app, safeStorage } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const { setTimeout: wait } = require('node:timers/promises');
const root = path.resolve(__dirname,'..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(),'relay-ui-'));
const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'gambit-undo-')));
app.setPath('userData',profile);
const src = process.argv.includes('--archive')?path.join(root,'dist','Maxwell','resources/app.asar/src'):path.join(root,'src');
const { Host } = require(path.join(src,'host.cjs'));
const { createWindow } = require(path.join(src,'window.cjs'));
const cli = require(path.join(src,'cli.cjs'));
const out = path.join(root,'dist','preview');
fs.mkdirSync(out,{recursive:true});
const lines = n => Array.from({length:n},(_,i)=>'line '+(i+1)).join('\n')+'\n';
const original = lines(40);
const git = args => childProcess.execFileSync('git',['-c','user.name=T','-c','user.email=t@t',...args],{cwd:project});
git(['init','--quiet','-b','main']);git(['config','core.autocrlf','false']);
fs.writeFileSync(path.join(project,'app.js'),original);
fs.writeFileSync(path.join(project,'old.txt'),'keep me\n');
git(['add','-A']);git(['commit','--quiet','-m','start']);
cli.listModels = async ({id}) => cli.fallbackModels(id).map((item,i)=>({...item,isDefault:id==='codex'&&i===0}));
cli.runCli = async options => {
  options.onStatus('Editing');
  fs.writeFileSync(path.join(project,'app.js'),original.replace('line 2\n','line two\n').replace('line 38\n','line thirty-eight\n'));
  fs.writeFileSync(path.join(project,'new.txt'),'new file\n');
  fs.rmSync(path.join(project,'old.txt'));
  return {text:'Edited three files.'};
};
async function smoke() {
  const host=new Host({dir:profile,vault:await require(path.join(src,'vault.cjs')).createVault({storage:safeStorage,dir:profile}),cli,api:{checkApi:async()=>({models:[]})},readMeters:async()=>({})});
  await host.scan();
  const win=await createWindow(host,false);
  win.setSize(1280,900);
  const web=win.webContents;
  web.on('console-message',event=>{if(event.level==='error')console.log('UI',event.message?.slice(0,170));});
  web.setBackgroundThrottling(false);
  const run=code=>web.executeJavaScript(code);
  const click=(action,arg)=>run('document.querySelector('+JSON.stringify('[data-do="'+action+'"]'+(arg!==undefined?'[data-arg="'+arg+'"]':''))+').click()');
  const until=async code=>{
    for(let i=0;i<160;i++){if(await run('!!('+code+')'))return;await wait(50);}
    throw Error('Timed out '+code+' '+await run('document.body.innerText.slice(-500)'));
  };
  const read=name=>fs.existsSync(path.join(project,name))?fs.readFileSync(path.join(project,name),'utf8'):null;
  host.dialog.directory=async()=>project;
  await host.command('folder');
  await host.command('edits',{allow:true});
  await run('location.reload()');
  await until('document.querySelector("[data-do=send]")');
  await run('(()=>{const el=document.querySelector("#message");el.value="Edit the project";el.dispatchEvent(new Event("input"))})()');
  await click('send');
  await until('document.querySelector("[data-do=diffOpen]")');
  assert.match(await run('document.querySelector("[data-do=diffOpen]").textContent'),/\+3 −3 · 3 files/);
  await click('diffOpen','0');
  await until('document.querySelectorAll("details.difffile").length===3');
  assert.equal(await run('document.querySelectorAll("details.difffile pre.diffcode").length'),4);
  web.invalidate();await wait(400);
  fs.writeFileSync(path.join(out,'undo-review.png'),(await web.capturePage()).toPNG());
  console.log('PASS · an editing reply shows +3 −3 in 3 files and opens a diff for each file');
  // 0.65.0: a wide window opens side by side, with old and new line numbers and the changed words marked.
  assert.equal(await run('document.querySelectorAll("pre.diffcode.split").length'),4);
  assert.equal(await run('document.querySelector(".diffmode .selected").dataset.arg'),'split');
  const pair=await run('(()=>{const r=[...document.querySelectorAll("pre.diffcode.split .srow")].find(r=>r.querySelector(".diffline.del"));return [...r.children].map(c=>c.className+"="+c.textContent);})()');
  assert.deepEqual(pair,['ln=2','diffline del=line 2','ln=2','diffline add=line two']);
  assert.deepEqual(await run('[...document.querySelectorAll("pre.diffcode.split mark")].slice(0,2).map(m=>m.textContent)'),['2','two']);
  // A deleted file has nothing on the new side.
  assert.ok(await run('document.querySelector("pre.diffcode.split .gap")'));
  assert.ok(await run('document.querySelector("#popup").getBoundingClientRect().width>1000'));
  await run('document.querySelectorAll("details.difffile").forEach(d=>d.open=d.querySelector("code").textContent==="app.js")');
  web.invalidate();await wait(400);
  fs.writeFileSync(path.join(out,'undo-split.png'),(await web.capturePage()).toPNG());
  // Unified keeps the signs, marks the same words, and is remembered.
  await click('diffLayout','unified');
  await until('!document.querySelector("pre.diffcode.split")&&document.querySelectorAll("pre.diffcode").length===4');
  assert.equal(await run('document.querySelector("pre.diffcode .diffline.add").textContent'),'+line two');
  assert.deepEqual(await run('[...document.querySelectorAll("pre.diffcode mark")].slice(0,2).map(m=>m.textContent)'),['2','two']);
  assert.equal(await run('localStorage.getItem("gambit.diffLayout")'),'unified');
  assert.equal(await run('document.querySelector("details.difffile:not([open])")?.querySelector("code").textContent'),'new.txt','open files stay as they were');
  await click('dismiss');
  await click('diffOpen','0');
  await until('document.querySelectorAll("pre.diffcode").length===4');
  assert.equal(await run('document.querySelectorAll("pre.diffcode.split").length'),0);
  await click('diffLayout','split');
  await until('document.querySelectorAll("pre.diffcode.split").length===4');
  console.log('PASS · side by side with line numbers and changed words marked; Unified is one click away and remembered');
  // Comment on a changed line; the text goes to the message box, not straight to the assistant.
  await run('document.querySelector("pre.diffcode .diffline.add").click()');
  await until('document.querySelector(".diffcomments textarea")');
  await run('(()=>{const t=document.querySelector(".diffcomments textarea");t.value="Use a constant here";})()');
  assert.match(await run('document.querySelector(".diffcomments").innerText'),/app\.js line 2/);
  await run('document.querySelector(".diffcomments").scrollIntoView()');
  web.invalidate();await wait(400);
  fs.writeFileSync(path.join(out,'undo-comments.png'),(await web.capturePage()).toPNG());
  await click('diffSendComments');
  await until('!document.querySelector("#popup").open');
  assert.match(await run('document.querySelector("#message").value'),/^Please address these review comments[\s\S]*1\. app\.js line 2 \(`line two`\): Use a constant here$/);
  // Review by another assistant switches the chat and drafts the diff for it.
  await click('diffOpen','0');
  await until('document.querySelector("[data-do=diffReview]")');
  const reviewer=await run('document.querySelector("[data-do=diffReview]").dataset.arg');
  await click('diffReview',reviewer);
  await until('document.querySelector("#message").value.startsWith("Review the changes Codex made")');
  assert.equal(host.db.threads.find(t=>t.uuid===host.db.active).id,reviewer);
  assert.match(await run('document.querySelector("#message").value'),/\+\+\+ b\/app\.js[\s\S]*\+line two/);
  await host.command('switch',{id:'codex'});await run('location.reload()');await until('document.querySelector("[data-do=diffOpen]")');
  await run('(()=>{const el=document.querySelector("#message");el.value="";el.dispatchEvent(new Event("input"))})()');
  console.log('PASS · comment on a line and draft it for the assistant, and draft a review of the diff for '+reviewer);
  await click('diffOpen','0');
  await until('document.querySelectorAll("details.difffile").length===3');

  const appIndex=await run('[...document.querySelectorAll("details.difffile code")].findIndex(c=>c.textContent==="app.js")');
  await click('diffRevert',appIndex+':1');
  await until('document.querySelector("details.difffile .state")');
  assert.equal(read('app.js'),original.replace('line 2\n','line two\n'));
  await click('diffRevert',String(await run('[...document.querySelectorAll("details.difffile code")].findIndex(c=>c.textContent==="new.txt")')));
  await until('document.querySelectorAll("details.difffile .state").length===2');
  assert.equal(read('new.txt'),null);
  console.log('PASS · revert one part of a file and one whole file');

  // The partly reverted file is left alone by Revert all; the rest is restored.
  await click('diffRevert','all');
  await until('document.querySelectorAll("details.difffile .state").length===3');
  assert.equal(read('old.txt'),'keep me\n');
  assert.equal(read('app.js'),original.replace('line 2\n','line two\n'));
  assert.match(await run('document.body.innerText'),/Left 1 file/);
  await click('diffRevert',appIndex+':0');
  await until('!document.querySelector("[data-do=diffRevert]")');
  assert.equal(read('app.js'),original);
  assert.equal(git(['status','--porcelain']).toString(),'');
  assert.equal(git(['log','--oneline']).toString().trim().split('\n').length,1);
  console.log('PASS · revert the rest, leave changed files alone, and finish with a clean git status and untouched history');
  // A second reply, committed to a new branch from the review window.
  await click('dismiss');
  await run('(()=>{const el=document.querySelector("#message");el.value="Edit again";el.dispatchEvent(new Event("input"))})()');
  await click('send');
  await until('document.querySelectorAll("[data-do=diffOpen]").length===2');
  await click('diffOpen','1');
  await until('document.querySelector("#commitMsg")');
  assert.equal(await run('document.querySelector("#commitMsg").value'),'Edit again');
  await run('document.querySelector("#commitBranch").value="gambit/edit-again"');
  await click('diffCommit');
  await until('document.querySelector("#popup").innerText.includes("Committed as")');
  assert.equal(git(['branch','--show-current']).toString().trim(),'gambit/edit-again');
  assert.equal(git(['log','-1','--format=%s']).toString().trim(),'Edit again');
  assert.equal(git(['status','--porcelain']).toString(),'');
  console.log('PASS · commit the changes from a reply to a new branch from the review window');
  win.close();
  // The window can still hold the folder open. Leave it for the temp cleaner if so.
  try{fs.rmSync(project,{recursive:true,force:true});}catch{}
}
app.whenReady().then(smoke).then(()=>app.exit(0)).catch(e=>{console.error(e);app.exit(1);});
