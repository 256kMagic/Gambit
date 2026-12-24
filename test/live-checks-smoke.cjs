'use strict';
// Desktop exercise for 0.71: Settings → Live checks lists the checks, Pass with
// a note records it for this PC with the version, the card stays open, Ctrl+K
// finds the page and Copy report copies the Markdown table. Also 0.73's OCR
// language list in Settings.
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
// OCR (0.75 Run) needs its scheme registered before the app is ready, as in main.cjs.
require(path.join(src,'file-window.cjs')).registerScheme();
const { Host } = require(path.join(src,'host.cjs'));
const { createWindow } = require(path.join(src,'window.cjs'));
const cli = require(path.join(src,'cli.cjs'));
cli.listModels = async ({id}) => cli.fallbackModels(id);
cli.runCli = async () => ({ text: 'Done.' });

async function smoke() {
  const host=new Host({dir:profile,vault:await require(path.join(src,'vault.cjs')).createVault({storage:safeStorage,dir:profile}),cli,api:{checkApi:async()=>({models:[]})},readMeters:async()=>({})});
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
  const version=require(path.join(src,'..','package.json')).version;
  await until('typeof state!=="undefined"&&state');

  // Settings has the button; the page lists every check as not run.
  await run('act("prefs")');
  await until('document.querySelector("dialog [data-do=liveChecks]")','Live checks button in Settings');
  // 0.75: the other settings pages sit in one row at the top; the footer holds Save settings only.
  assert.deepEqual(await run('[...document.querySelectorAll("#popup .settingsPages button")].map(b=>b.textContent.trim())'),['Updates','Telegram','Live checks','Bring in','Diagnostics']);
  assert.equal(await run('new Set([...document.querySelectorAll("#popup .settingsPages button")].map(b=>Math.round(b.getBoundingClientRect().top))).size'),1,'one row');
  assert.deepEqual(await run('[...document.querySelectorAll("#popup .dlgfoot button")].map(b=>b.textContent.trim())'),['Save settings']);
  assert.equal(await run('(()=>{const f=document.querySelector("#popup .dlgfoot");return f.scrollWidth<=f.clientWidth})()'),true);
  console.log('PASS · Settings pages fit in one row and the footer holds only Save settings');
  // 0.79: Settings names the Maxwell folder and opens it and MAXWELL.md.
  assert.ok((await run('document.querySelector("#popup .maxwellHome b").textContent')).endsWith('Maxwell'));
  assert.equal(await run('!!document.querySelector("#popup [data-do=maxwellShared]")&&!!document.querySelector("#popup [data-do=maxwellFolder]")'),true);
  await wait(200);
  fs.writeFileSync(path.join(root,'dist','preview','settings-maxwell.png'),(await web.capturePage()).toPNG());
  console.log('PASS · Settings shows the Maxwell folder with Open folder and Edit MAXWELL.md');

  // 0.73: Settings lists the OCR languages and saves the choice.
  await until('document.querySelector("#ocrLanguage")?.dataset.loaded','OCR languages listed');
  assert.equal(await run('document.querySelector("#ocrLanguage").options.length'),18);
  assert.equal(await run('document.querySelector("#ocrLanguage").value'),'');
  await run('document.querySelector("#ocrLanguage").value="deu";act("savePrefs")');
  for(let i=0;i<100&&host.db.prefs.ocrLanguage!=='deu';i++)await wait(50);
  assert.equal(host.db.prefs.ocrLanguage,'deu');
  await run('act("prefs")');
  await until('document.querySelector("#ocrLanguage")?.dataset.loaded&&document.querySelector("#ocrLanguage").value==="deu"','choice shown again');
  console.log('PASS · Settings lists 17 OCR languages besides English and keeps the choice');
  await run('document.querySelector("dialog [data-do=liveChecks]").click()');
  await until('document.querySelectorAll("details.liveCheck").length===8','eight checks');
  assert.match(await run('document.querySelector("dialog").innerText'),/Live checks · 0 of 8 passed/);
  assert.equal(await run('[...document.querySelectorAll("details.liveCheck summary small")].every(s=>s.textContent==="Not run on this PC")'),true);
  console.log('PASS · Settings → Live checks lists the eight checks, none run');

  // Pass with a note: recorded with the version, scrubbed, and the card stays open.
  await run('(()=>{const d=document.querySelector("details.liveCheck[data-id=ocr]");d.open=true;d.querySelector("input").value="Read C:\\\\Users\\\\x\\\\scan.pdf fine";d.querySelector("[data-arg=\\"ocr:pass\\"]").click();})()');
  await until('document.querySelector("details.liveCheck[data-id=ocr] .live-pass")','recorded pass');
  assert.equal(await run('document.querySelector("details.liveCheck[data-id=ocr]").open'),true);
  assert.match(await run('document.querySelector("dialog").innerText'),/1 of 8 passed/);
  assert.match(await run('document.querySelector("details.liveCheck[data-id=ocr] .liveNote").textContent'),/Read <path> fine/);
  const saved=JSON.parse(fs.readFileSync(path.join(profile,'live-checks.json'),'utf8')).results.ocr[0];
  assert.equal(saved.result,'pass');
  assert.equal(saved.version,version);
  fs.mkdirSync(path.join(root,'dist','preview'),{recursive:true});
  await wait(200);
  fs.writeFileSync(path.join(root,'dist','preview','live-checks.png'),(await web.capturePage()).toPNG());
  console.log('PASS · Pass with a note is recorded for this PC with the version, scrubbed');

  // 0.75: Run does the OCR check for real (offline) and records it as automatic.
  assert.match(await run('document.querySelector("details.liveCheck[data-id=ocr] .liveHow").textContent'),/^Automatic:/);
  assert.match(await run('document.querySelector("details.liveCheck[data-id=colab-a] .liveHow").textContent'),/^Needs you:/);
  assert.equal(await run('!!document.querySelector("details.liveCheck[data-id=colab-a] [data-do=liveCheckRun]")'),false);
  await run('document.querySelector("details.liveCheck[data-id=ocr] [data-do=liveCheckRun]").click()');
  for(let i=0;i<600;i++){if(/Automatic: OCR read/.test(await run('document.querySelector("details.liveCheck[data-id=ocr]")?.textContent||""')))break;await wait(100);}
  assert.match(await run('document.querySelector("details.liveCheck[data-id=ocr] .liveNote:last-of-type").textContent'),/Automatic: OCR read the test page correctly/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(profile,'live-checks.json'),'utf8')).results.ocr.at(-1).note,'Automatic: OCR read the test page correctly.');
  console.log('PASS · Run reads a test page with OCR on this PC and records an automatic pass');

  await run('document.querySelector("[data-do=liveChecksCopy]").click()');
  await until('document.querySelector("#error").textContent==="Live check report copied"','copied message');
  assert.match(await run('call("liveChecksReport")'),new RegExp('\\| OCR on a scanned PDF \\| PASS on '+version.replace(/\./g,'\\.')));
  console.log('PASS · Copy report confirms, and the report is the Markdown table');

  await run('act("dismiss")');
  await web.sendInputEvent({type:'keyDown',keyCode:'K',modifiers:['control']});
  await until('document.querySelector("#palette")');
  await run('(()=>{const i=document.querySelector("#palette");i.value="live checks";i.dispatchEvent(new Event("input"));})()');
  await until('document.querySelector(".palRow.selected")?.textContent.includes("Live checks")');
  await web.sendInputEvent({type:'keyDown',keyCode:'Escape'});
  console.log('PASS · Ctrl+K finds Live checks');

  assert.deepEqual(errors,[]);
  console.log('PASS · no renderer errors');
  win.close();
}
app.whenReady().then(smoke).then(()=>app.exit(0)).catch(e=>{console.error(e);app.exit(1);});
