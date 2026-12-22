'use strict';
// Desktop exercise for 0.38: Preview a local dev server from a reply, keep the
// preview on loopback, attach a screenshot and reload after an editing reply.
// Serves a page on 127.0.0.1 only. No provider requests.
const { app, safeStorage, BaseWindow, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const root = path.resolve(__dirname,'..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(),'relay-ui-'));
app.setPath('userData',profile);
const src = process.argv.includes('--archive')?path.join(root,'dist','Maxwell','resources/app.asar/src'):path.join(root,'src');
const { Host } = require(path.join(src,'host.cjs'));
const { createWindow } = require(path.join(src,'window.cjs'));
const cli = require(path.join(src,'cli.cjs'));

let hits = 0, base = '';
const server = http.createServer((req,res)=>{
  if(req.url==='/'){hits++;res.writeHead(200,{'content-type':'text/html'});
    return res.end('<!doctype html><meta charset=utf-8><title>loading</title><body style="background:#2b6;font:32px sans-serif"><h1>Demo app</h1>'+
      '<a id=about href="/about">About</a> <a id=away href="http://example.invalid/">Away</a><script>document.title="Demo app";'+
      'console.log("Demo ready");console.warn("Demo warning 7");console.error("Demo failure 42")</script>');}
  if(req.url==='/about'){res.writeHead(200,{'content-type':'text/html'});return res.end('<title>About demo</title><p>About');}
  res.writeHead(404);res.end();
});
cli.listModels = async ({id}) => cli.fallbackModels(id);
cli.runCli = async options => /blue/.test(options.prompt)
  ? { text: 'Made the button blue.', activity: { files: ['src/App.jsx'], edits: 1 } }
  : { text: 'Start it with `npm run dev`, then open '+base+' . The [about page]('+base+'about) shows the version.' };

// Screenshots are kept for review only; Windows can briefly refuse a capture
// ("display surface not available"), so try again before failing.
async function grab(contents){
  for(let i=0;;i++){
    try{return await contents.capturePage();}catch(error){if(i>=5)throw error;await new Promise(r=>setTimeout(r,300));}
  }
}
// A review picture Windows still refuses after the retries is skipped, not a failure:
// no check depends on it.
async function keep(name,contents){
  try{fs.writeFileSync(path.join(root,'dist','preview',name),(await grab(contents)).toPNG());}
  catch(error){console.log('NOTE · review screenshot '+name+' skipped: '+error.message);}
}
async function smoke() {
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  base='http://127.0.0.1:'+server.address().port+'/';
  const hostLabel='127.0.0.1:'+server.address().port;
  const host=new Host({dir:profile,vault:await require(path.join(src,'vault.cjs')).createVault({storage:safeStorage,dir:profile}),cli,api:{checkApi:async()=>({models:[]})},readMeters:async()=>({})});
  await host.scan();
  const win=await createWindow(host,false);
  const web=win.webContents, errors=[];
  web.on('console-message',event=>{if(event.level==='error'){errors.push(event.message);console.log('UI',event.message?.slice(0,170));}});
  web.setBackgroundThrottling(false);
  const run=code=>web.executeJavaScript(code);
  const click=(action,arg)=>run('document.querySelector('+JSON.stringify('[data-do="'+action+'"]'+(arg?'[data-arg="'+arg+'"]':''))+').click()');
  const until=async (check,label)=>{
    for(let i=0;i<200;i++){if(typeof check==='function'?await check():await run('!!('+check+')'))return;await wait(50);}
    throw Error('Timed out '+(label||check)+' '+await run('document.body.innerText.slice(-400)'));
  };
  const others=()=>BaseWindow.getAllWindows().filter(w=>w.id!==win.id&&!w.isDestroyed());
  const send=async text=>{
    await run('document.querySelector("#message").value='+JSON.stringify(text)+';document.querySelector("#message").dispatchEvent(new Event("input"))');
    await click('send');
    if(await run('!!document.querySelector("[data-do=confirm]")'))await click('confirm');
    await until('!state.running&&state.chat.turns.length&&!document.querySelector("#working:not([hidden])")?.textContent');
  };
  await until('typeof state!=="undefined"&&state&&document.querySelector("[data-do=send]")');

  // A reply that mentions a local address offers Preview under it.
  await send('How do I run it?');
  await until('document.querySelector(\'[data-do="previewOpen"]\')');
  assert.equal(await run('document.querySelector(\'.actions [data-do="previewOpen"]\').dataset.arg'),base);
  assert.deepEqual(await run('[...document.querySelectorAll(\'.actions [data-do="previewOpen"]\')].map(b=>b.textContent)'),['Preview '+hostLabel,'Preview '+hostLabel+'/about']);
  await click('previewOpen',base);
  await until(()=>others().length===1,'preview window');
  const preview=others()[0], pweb=preview.webContents;
  await until(()=>preview.getTitle()==='Demo app · '+hostLabel+' · Maxwell preview','preview title '+preview.getTitle());
  assert.ok(hits>=1);
  // Its own session, separate from Maxwell and from the web viewer.
  assert.notEqual(pweb.session,web.session);
  assert.notEqual(pweb.session,session.fromPartition('gambit-viewer'));
  assert.equal(pweb.session,session.fromPartition('gambit-preview'));
  console.log('PASS · a reply with a local address offers Preview, which opens the page with scripts in its own session');

  // The composer shows the open preview; a screenshot becomes a picture for the next message.
  await until('document.querySelector(\'#chips [data-do="previewShot"]\')');
  assert.match(await run('document.querySelector(\'#chips [data-do="previewShot"]\').textContent'),new RegExp('Screenshot · '+hostLabel.replace(/\./g,'\\.')));
  await click('previewShot');
  await until('state.chat.images?.length===1&&document.querySelector(\'#chips [data-do="imageRemove"]\')');
  const picture=await run('state.chat.images[0]');
  assert.match(picture.name,new RegExp('^Preview 127\\.0\\.0\\.1-'+server.address().port+' \\d\\d-\\d\\d-\\d\\d\\.(png|jpg)$'));
  assert.ok(picture.size>1000);
  await until('document.querySelector("#toast")?.textContent.includes("Screenshot attached to")');
  await wait(400);
  fs.mkdirSync(path.join(root,'dist','preview'),{recursive:true});
  await keep('preview-chat.png',web);
  console.log('PASS · Screenshot attaches the preview page to the next message');

  // 0.64.0: the preview console lists the page's logs and adds them to the chat message.
  const pbar=preview.maxwellViews.bar(), barRun=code=>pbar.executeJavaScript(code);
  await until(async()=>await barRun('!document.getElementById("count").hidden&&document.getElementById("count").textContent==="1"'),'console count');
  assert.equal(await barRun('document.getElementById("lock").textContent'),'Local');
  assert.equal(await barRun('document.getElementById("console").hidden'),false);
  await barRun('document.getElementById("console").click()');
  await until(()=>preview.maxwellViews.panel(),'console panel');
  const panel=preview.maxwellViews.panel(), panelRun=code=>panel.executeJavaScript(code).catch(()=>null);
  await until(async()=>(await panelRun('document.getElementById("entries").textContent'))?.includes('Demo failure 42'),'console entries');
  assert.deepEqual(await panelRun('[...document.querySelectorAll("#entries li")].filter(li=>li.className!=="mark").map(li=>li.className+" "+li.querySelector(".text").textContent)'),
    ['info Demo ready','warning Demo warning 7','error Demo failure 42']);
  assert.equal(await panelRun('document.getElementById("summary").textContent'),'1 error · 1 warning');
  await panelRun('document.getElementById("problems").click()');
  assert.equal(await panelRun('document.querySelectorAll("#entries li:not(.mark)").length'),2);
  await run('document.querySelector("#message").value="Please fix:";document.querySelector("#message").dispatchEvent(new Event("input"))');
  await panelRun('document.getElementById("send").click()');
  await until('document.querySelector("#message").value.includes("Demo failure 42")','console text in the message');
  const added=await run('document.querySelector("#message").value');
  assert.ok(added.startsWith('Please fix:\n\nErrors and warnings from '+base+' (Maxwell preview):\n```text\n'),added);
  assert.ok(added.includes('[warning] Demo warning 7')&&!added.includes('Demo ready'));
  await until('document.querySelector("#toast")?.textContent.includes("Console added to the message in")','toast');
  await until(()=>host.db.threads.find(t=>t.uuid===host.db.active)?.draft===added,'draft saved');
  await wait(300);
  await keep('preview-bar.png',pbar);
  await keep('preview-console.png',panel);
  // The page cannot reach the bar's calls; Ctrl+Shift+J and the close button hide the panel.
  assert.equal(await pweb.executeJavaScript('typeof window.webBar+typeof require'),'undefinedundefined');
  await panelRun('document.getElementById("hide").click()');
  await until(async()=>await barRun('!document.getElementById("console").classList.contains("open")'),'console hidden');
  await run('document.querySelector("#message").value="";document.querySelector("#message").dispatchEvent(new Event("input"))');
  console.log('PASS · the preview console lists errors and logs and adds them to the chat message');

  // The preview moves between loopback pages only; another site opens elsewhere.
  await pweb.executeJavaScript('document.querySelector("#about").click()');
  await until(()=>pweb.getURL()===base+'about','about page');
  await pweb.executeJavaScript('history.back()');
  await until(()=>pweb.getURL()===base,'back');
  await pweb.executeJavaScript('location.href="http://example.invalid/"');
  await until(()=>others().length===2,'away link opens a separate web viewer');
  await wait(300);
  assert.equal(pweb.getURL(),base);
  const away=others().find(w=>w!==preview);
  assert.equal(away.webContents.session,session.fromPartition('gambit-viewer'));
  away.close();
  console.log('PASS · the preview stays on loopback; other sites open in the normal viewer');

  // A reply that changes files reloads the preview.
  const before=hits;
  await send('Make the button blue');
  await until(()=>hits>before,'reload after edits');
  console.log('PASS · a reply that changes files reloads the preview');

  // A local link inside a reply opens in the same preview window, without the link dialog.
  await run('[...document.querySelectorAll(".answer a")].find(a=>a.href.endsWith("/about")).click()');
  await until(()=>pweb.getURL()===base+'about','link to about');
  assert.equal(others().length,1);
  console.log('PASS · a local link in a reply opens in the chat’s preview');

  // The palette offers screenshot and reload while a preview is open.
  await web.sendInputEvent({type:'keyDown',keyCode:'K',modifiers:['control']});
  await until('document.querySelector("#palette")');
  await run('(()=>{const i=document.querySelector("#palette");i.value="preview";i.dispatchEvent(new Event("input"));})()');
  await until('[...document.querySelectorAll(".palRow")].some(r=>r.textContent.includes("Attach preview screenshot"))');
  const rows=await run('[...document.querySelectorAll(".palRow")].map(r=>r.textContent)');
  assert.ok(rows.some(r=>r.includes('Reload preview')));
  assert.ok(rows.some(r=>r.includes('Preview '+hostLabel)));
  await web.sendInputEvent({type:'keyDown',keyCode:'Escape'});
  console.log('PASS · Ctrl+K lists Preview, Reload preview and Attach preview screenshot');

  // Closing the window removes the chip.
  preview.close();
  await until('!document.querySelector(\'#chips [data-do="previewShot"]\')');
  console.log('PASS · closing the preview removes its chip');
  assert.deepEqual(errors,[]);
  console.log('PASS · no renderer errors');
  server.close();
  win.close();
}
app.whenReady().then(smoke).then(()=>app.exit(0)).catch(e=>{console.error(e);app.exit(1);});
