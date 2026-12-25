'use strict';
// Desktop exercise for 0.37: the Ctrl+K palette, code highlighting in replies and in code files. No provider requests.
const { app, safeStorage } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const root = path.resolve(__dirname,'..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(),'relay-ui-'));
const work = fs.mkdtempSync(path.join(os.tmpdir(),'relay-palette-'));
app.setPath('userData',profile);
const src = process.argv.includes('--archive')?path.join(root,'dist','Maxwell','resources/app.asar/src'):path.join(root,'src');
const { Host } = require(path.join(src,'host.cjs'));
const { createWindow } = require(path.join(src,'window.cjs'));
const cli = require(path.join(src,'cli.cjs'));
const codeFile = path.join(work,'tool.ps1');
fs.writeFileSync(codeFile,'# Lists big files\nGet-ChildItem -Recurse | Where-Object { $_.Length -gt 1MB }\n');
let release = null;
cli.listModels = async ({id}) => cli.fallbackModels(id).map((item,i)=>({...item,isDefault:id==='codex'&&i===0}));
cli.runCli = async options => {
  if (/slow/.test(options.prompt)) await new Promise(r => { release = r; options.signal.addEventListener('abort', r); });
  return { text: 'Here is the fix for the zebra parser:\n\n```js\nconst greet = name => `hi ${name}`; // <img src=x onerror=alert(1)>\n```\n\n```\n<script>alert(2)</script>\n```' };
};
async function smoke() {
  const host=new Host({dir:profile,vault:await require(path.join(src,'vault.cjs')).createVault({storage:safeStorage,dir:profile}),cli,api:{checkApi:async()=>({models:[]})},readMeters:async()=>({}),
    dialog:{directory:async()=>work,files:async()=>[codeFile]}});
  await host.scan();
  const win=await createWindow(host,false);
  const web=win.webContents, errors=[];
  web.on('console-message',event=>{if(event.level==='error'){errors.push(event.message);console.log('UI',event.message?.slice(0,170));}});
  web.setBackgroundThrottling(false);
  const run=code=>web.executeJavaScript(code);
  const click=(action,arg)=>run('document.querySelector('+JSON.stringify('[data-do="'+action+'"]'+(arg?'[data-arg="'+arg+'"]':''))+').click()');
  const key=(k,extra={})=>web.sendInputEvent({type:'keyDown',keyCode:k,...extra});
  const type=async text=>{await run('(()=>{const i=document.querySelector("#palette");i.value='+JSON.stringify(text)+';i.dispatchEvent(new Event("input"));})()');};
  const until=async code=>{
    for(let i=0;i<160;i++){if(await run('!!('+code+')'))return;await wait(50);}
    throw Error('Timed out '+code+' '+await run('document.body.innerText.slice(-500)'));
  };
  await until('typeof state!=="undefined"&&state&&document.querySelector("[data-do=send]")');

  // A reply with code: coloured spans only inside pre code, and nothing from the text becomes markup.
  await run('document.querySelector("#message").value="Fix the parser";document.querySelector("#message").dispatchEvent(new Event("input"))');
  await click('send');
  if(await run('!!document.querySelector("[data-do=confirm]")'))await click('confirm');
  await until('document.querySelector(".answer pre code.hljs")');
  const blocks=await run(`[...document.querySelectorAll('.answer .code-block')].map(b=>({lang:b.querySelector('.code-lang')?.textContent||'',hl:b.querySelector('code').classList.contains('hljs'),
    spans:b.querySelectorAll('code span').length,text:b.querySelector('code').textContent}))`);
  assert.equal(blocks.length,2);
  assert.equal(blocks[0].lang,'js');
  assert.ok(blocks[0].hl&&blocks[0].spans>=3);
  assert.match(blocks[0].text,/<img src=x onerror=alert\(1\)>/);
  assert.equal(blocks[1].text.trim(),'<script>alert(2)</script>');
  assert.equal(await run('document.querySelectorAll(".answer img,.answer script,.answer [onerror],.answer code [style]").length'),0);
  assert.equal(await run('[...document.querySelectorAll(".answer code *")].every(n=>n.tagName==="SPAN"&&[...n.attributes].every(a=>a.name==="class"))'),true);
  assert.equal(await run('codeColors.html("x".repeat(200000),"js")'),'');
  console.log('PASS · reply code is highlighted from its text only; markup in code stays text');

  // Ctrl+K opens the palette. Typing filters; Enter runs the first result.
  await key('K',{modifiers:['control']});
  await until('document.querySelector("#palette")');
  assert.equal(await run('document.activeElement.id'),'palette');
  assert.ok(await run('document.querySelectorAll(".palRow").length>5'));
  await type('them');
  await until('document.querySelector(".palRow.selected")?.textContent.includes("Themes")');
  await key('Return');
  await until('!document.querySelector("#palette")&&document.querySelector("#popup[open]")');
  assert.match(await run('document.querySelector("#popup h2").textContent'),/Theme/i);
  await click('dismiss');
  console.log('PASS · Ctrl+K filters actions and Enter opens the first');

  // Arrow keys move; a settings entry opens Settings at that field.
  await key('K',{modifiers:['control']});
  await until('document.querySelector("#palette")');
  await type('usage warning');
  await until('[...document.querySelectorAll(".palRow")].some(r=>r.textContent.includes("Settings · Usage warning"))');
  const rows=await run('[...document.querySelectorAll(".palRow")].map(r=>r.textContent)');
  const target=rows.findIndex(r=>r.includes('Settings · Usage warning'));
  for(let i=0;i<target;i++)await key('Down');
  await until('document.querySelector(".palRow.selected")?.textContent.includes("Settings · Usage warning")');
  await key('Return');
  await until('document.activeElement?.id==="threshold"');
  await click('dismiss');
  console.log('PASS · arrow keys select and a setting opens Settings at its field');

  // Message text is searched too; the result opens that chat.
  const first=await run('state.chat.uuid');
  await host.command('new',{id:'claude'});
  await run('call("view").then(v=>draw(v,true))');
  await until('state.chat.uuid!=='+JSON.stringify(first));
  await key('K',{modifiers:['control']});
  await until('document.querySelector("#palette")');
  await type('zebra parser');
  await until('[...document.querySelectorAll(".palRow")].some(r=>r.textContent.includes("In messages"))');
  const hit=await run('[...document.querySelectorAll(".palRow")].find(r=>r.textContent.includes("In messages")).dataset.arg');
  await click('paletteGo',hit);
  await until('state.chat.uuid==='+JSON.stringify(first));
  console.log('PASS · message text is searched and the result opens its chat');

  // A model chosen from the palette is saved for this chat.
  await key('K',{modifiers:['control']});
  await until('document.querySelector("#palette")');
  await type('model');
  await until('document.querySelectorAll(".palRow").length>1');
  const models=await run('[...document.querySelectorAll(".palRow")].filter(r=>r.textContent.includes("Model ·")&&!r.textContent.includes("current")).map(r=>r.dataset.arg)');
  assert.ok(models.length);
  await click('paletteGo',models[0]);
  await until('!document.querySelector("#palette")');
  const chosen=host.db.threads.find(t=>t.uuid===first).selections.codex.model;
  assert.ok(chosen);
  assert.equal(await run('activeChoice("codex")?.id'),chosen);
  console.log('PASS · a model from the palette is saved for the chat');

  // While a reply runs, Settings still open from the palette and folder changes still wait.
  await run('document.querySelector("#message").value="slow task";document.querySelector("#message").dispatchEvent(new Event("input"))');
  await click('send');
  if(await run('!!document.querySelector("[data-do=confirm]")'))await click('confirm');
  await until('state.running');
  await key('K',{modifiers:['control']});
  await until('document.querySelector("#palette")');
  await type('choose project folder');
  await until('document.querySelector(".palRow.selected")?.textContent.includes("Choose project folder")');
  await key('Return');
  await until('document.querySelector("#toast")?.textContent.includes("Finish or stop this reply first")');
  await key('K',{modifiers:['control']});
  await until('document.querySelector("#palette")');
  await type('settings');
  await until('document.querySelector(".palRow.selected")?.textContent.includes("Settings")');
  await key('Return');
  await until('document.querySelector("#threshold")');
  await click('dismiss');
  release?.();
  await until('!state.running');
  console.log('PASS · during a reply the palette opens Settings and still blocks folder changes');

  // 0.50: Assistant options from the palette. Plan mode shows on the composer and reaches the run.
  await key('K',{modifiers:['control']});
  await until('document.querySelector("#palette")');
  await type('assistant options');
  await until('document.querySelector(".palRow.selected")?.textContent.includes("Assistant options")');
  await key('Return');
  await until('document.querySelector("[data-option=plan]")');
  assert.deepEqual(await run('[...document.querySelectorAll("[data-option]")].map(b=>b.dataset.option)'),['web','liveSearch','plan','subagents','fast','brief','cloud']);
  assert.ok(await run('!!document.querySelector("#cloudEnv")'));
  await run('document.querySelector("[data-option=plan]").click()');
  await click('saveAgentOptions');
  await until('document.querySelector("[data-do=agentOptions]")?.textContent.includes("Plan")');
  const optionsChat=await run("state.chat.uuid");
  assert.deepEqual(host.db.threads.find(t=>t.uuid===optionsChat).agentOptions,{plan:true});
  let seen=null;const before=cli.runCli;cli.runCli=async o=>{seen=o;return {text:'1. Read the parser.'};};
  await run('document.querySelector("#message").value="plan it";document.querySelector("#message").dispatchEvent(new Event("input"))');
  await click('send');
  if(await run('!!document.querySelector("[data-do=confirm]")'))await click('confirm');
  await until('!state.running&&state.chat.turns.at(-1)?.answer?.includes("Read the parser")');
  assert.deepEqual(seen.agentOptions,{plan:true});
  cli.runCli=before;
  await click('agentOptions');
  await until('document.querySelector("[data-option=plan]")?.checked');
  await run('document.querySelector("[data-option=plan]").click()');
  await click('saveAgentOptions');
  await until('!document.querySelector("[data-do=agentOptions]")?.textContent.includes("Plan")');
  console.log('PASS · Assistant options open from Ctrl+K, Plan mode shows on the composer and reaches the run');

  // 0.53: Codex Cloud shows on the composer and every send waits for confirmation.
  await click('agentOptions');
  await until('document.querySelector("[data-option=cloud]")');
  await run('document.querySelector("[data-option=cloud]").click();document.querySelector("#cloudEnv").value="env_smoke"');
  await click('saveAgentOptions');
  await until('document.querySelector("[data-do=agentOptions]")?.textContent.includes("Cloud")');
  assert.deepEqual(host.db.threads.find(t=>t.uuid===optionsChat).agentOptions,{cloud:true,cloudEnv:'env_smoke'});
  seen=null;cli.runCli=async o=>{seen=o;return {text:'Cloud OK'};};
  await run('document.querySelector("#message").value="in the cloud";document.querySelector("#message").dispatchEvent(new Event("input"))');
  await click('send');
  await until('document.querySelector("[data-do=confirm]")&&document.querySelector("dialog")?.textContent.includes("Codex Cloud runs this reply in the cloud environment env_smoke")');
  assert.equal(seen,null);
  await click('confirm');
  await until('!state.running&&state.chat.turns.at(-1)?.answer?.includes("Cloud OK")');
  assert.deepEqual(seen.agentOptions,{cloud:true,cloudEnv:'env_smoke'});
  assert.equal(seen.accessLevel,'read');
  cli.runCli=before;
  await click('agentOptions');
  await until('document.querySelector("[data-option=cloud]")?.checked');
  await run('document.querySelector("[data-option=cloud]").click()');
  await click('saveAgentOptions');
  await until('!document.querySelector("[data-do=agentOptions]")?.textContent.includes("Cloud")');
  console.log('PASS · Codex Cloud shows on the composer and each cloud send is confirmed first');

  // 0.85: each option on its own in Ctrl+K, and What Codex can do here.
  await key('K',{modifiers:['control']});
  await until('document.querySelector("#palette")');
  await type('turn on live web search');
  await until('document.querySelector(".palRow.selected")?.textContent.includes("Turn on Live web search")');
  await key('Return');
  await until('state.chat.agentOptions?.liveSearch===true');
  assert.deepEqual(host.db.threads.find(t=>t.uuid===optionsChat).agentOptions,{liveSearch:true});
  assert.match(await run('document.querySelector("[data-do=agentOptions]").title'),/On: Live web search/);
  await run('invoke("abilities","codex")');
  await until('document.querySelector("table.abilities")');
  assert.match(await run('document.querySelector("table.abilities").textContent'),/Live web search\s*On/);
  assert.match(await run('document.querySelector("table.abilities").textContent'),/Rewrite your message/);
  await click('dismiss');
  await run('invoke("optionToggle","liveSearch")');
  await until('!state.chat.agentOptions?.liveSearch');
  console.log('PASS · Ctrl+K turns one assistant option on and off, and What Codex can do here shows it');

  // 0.85: right-click menus. What a reply offers, and Quote and Ask carried out (no native menu in this test).
  const answer='document.querySelector("article[id^=turn-] .answer")';
  const spec=await run('JSON.stringify(menus.spec(menuTarget('+answer+'),menuEnv()))');
  for(const label of ['Copy reply','Quote in message','Retry with','Compare assistants on this question','Branch from here','Save reply as file…','Read aloud'])
    assert.ok(spec.includes(label),label);
  await run('document.querySelector("#message").value="";document.querySelector("#message").dispatchEvent(new Event("input"))');
  await run('menuDo("quote:reply",menuTarget('+answer+'))');
  assert.match(await run('document.querySelector("#message").value'),/^> /);
  const chatSpec=await run('JSON.stringify(menus.spec(menuTarget(document.querySelector("button[data-do=open][data-arg]")),menuEnv()))');
  assert.ok(chatSpec.includes('Rename…')&&chatSpec.includes('Continue with'));
  // Attach to this chat: in a new chat, attach this one; its transcript becomes a snapshot.
  await run('invoke("new")');
  await until('state.chat.uuid!=='+JSON.stringify(optionsChat));
  const fresh=await run('state.chat.uuid');
  const other='document.querySelector("button[data-do=open][data-arg=\'"+'+JSON.stringify(optionsChat)+'+"\']")';
  await until('!!'+other);
  assert.ok((await run('JSON.stringify(menus.spec(menuTarget('+other+'),menuEnv()))')).includes('Attach to this chat'));
  await run('menuDo("chat:attach",menuTarget('+other+'))');
  await until('state.chat.files.some(f=>f.name.startsWith("Chat · "))');
  assert.match(host.db.threads.find(t=>t.uuid===fresh).files.find(f=>f.chat===optionsChat).text,/attached by the user[\s\S]*plan it/);
  await run('invoke("open",'+JSON.stringify(optionsChat)+')');
  await until('state.chat.uuid==='+JSON.stringify(optionsChat));
  console.log('PASS · Attach to this chat adds another chat as a snapshot');
  console.log('PASS · right-click menus offer reply and chat actions, and Quote fills the message box');

  // 0.85: Rewrite selection asks the chat's assistant once, read only, and replaces only after Replace.
  seen=null;cli.runCli=async o=>{seen=o;return {text:'The text is fine.'};};
  await run('const b=document.querySelector("#message");b.value="Keep this. teh txt is fien";b.setSelectionRange(11,b.value.length);b.dispatchEvent(new Event("input"))');
  await run('rewriteSelection("grammar")');
  await until('document.querySelector("#rewriteText")?.value==="The text is fine."');
  assert.equal(seen.accessLevel,'read');
  assert.match(seen.prompt,/teh txt is fien/);
  assert.equal(await run('document.querySelector("#message").value'),'Keep this. teh txt is fien','nothing replaced yet');
  await click('rewriteReplace');
  await until('document.querySelector("#message").value==="Keep this. The text is fine."');
  cli.runCli=before;
  await run('document.querySelector("#message").value="";document.querySelector("#message").dispatchEvent(new Event("input"))');
  console.log('PASS · Rewrite selection shows the rewrite and replaces only the selected text');

  // 0.61: Codex Cloud changes are listed first, then applied as a turn with a snapshot.
  if(!await run('!!state.chat.folder')){
    await key('K',{modifiers:['control']});
    await until('document.querySelector("#palette")');
    await type('choose project folder');
    await until('document.querySelector(".palRow.selected")?.textContent.includes("Choose project folder")');
    await key('Return');
    // The Projects dialog opens; link the folder without making a project.
    await until('document.querySelector("[data-do=projectLoose]")');
    await click('projectLoose');
    await until('!!state.chat.folder');
  }
  const runsBefore=[];
  host.cli.execute=async o=>{runsBefore.push(o.args);o.onChunk('diff --git a/notes.txt b/notes.txt\nnew file mode 100644\n--- /dev/null\n+++ b/notes.txt\n@@ -0,0 +1 @@\n+From the cloud\n');return o.finish(0,'');};
  await click('agentOptions');
  await until('document.querySelector("[data-do=cloudChanges]")');
  await click('cloudChanges');
  await until('document.querySelector("#cloudTask")');
  await run('document.querySelector("#cloudTask").value="https://chatgpt.com/codex/tasks/task_e_smoke12345"');
  await click('showCloudChanges');
  await until('document.querySelector(".cloudFiles")?.textContent.includes("notes.txt")');
  assert.deepEqual(runsBefore,[['cloud','diff','task_e_smoke12345']]);
  assert.equal(fs.existsSync(path.join(work,'notes.txt')),false,'showing the changes applies nothing');
  await click('applyCloudChanges');
  await until('state.chat.turns.at(-1)?.cloudTask==="task_e_smoke12345"');
  assert.equal(fs.readFileSync(path.join(work,'notes.txt'),'utf8').replace(/\r\n/g,'\n'),'From the cloud\n');
  assert.match(await run('state.chat.turns.at(-1).answer'),/^Applied the changes from Codex Cloud task `task_e_smoke12345`/);
  console.log('PASS · Codex Cloud changes are listed first, then applied as a turn');

  // Code files in the file viewer are highlighted by extension.
  await click('files');
  await until('document.querySelector("#readerText code.hljs")');
  assert.equal(await run('document.querySelector("#readerText").textContent'),fs.readFileSync(codeFile,'utf8'));
  assert.ok(await run('document.querySelectorAll("#readerText code span").length>=3'));
  console.log('PASS · a PowerShell file opens highlighted in the file viewer');
  assert.deepEqual(errors,[]);
  console.log('PASS · no renderer errors');
  win.close();
}
app.whenReady().then(smoke).then(()=>app.exit(0)).catch(e=>{console.error(e);app.exit(1);});
