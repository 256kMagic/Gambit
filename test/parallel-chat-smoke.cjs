'use strict';

// Electron integration smoke. Add --archive [--stage] to exercise the packaged
// renderer and --shots for synthetic screenshots. No provider or user profile.
const { app, session, safeStorage } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const root = path.resolve(__dirname, '..');
const src = process.argv.includes('--archive')
  ? path.join(root,'dist',process.argv.includes('--stage') ? 'Maxwell-next' : 'Maxwell','resources/app.asar/src')
  : path.join(root,'src');
const profile = fs.mkdtempSync(path.join(os.tmpdir(),'gambit-parallel-'));
for (const name of ['userData','sessionData','documents','downloads']) app.setPath(name,profile);
app.commandLine.appendSwitch('force-device-scale-factor','1');
app.commandLine.appendSwitch('disable-background-networking');
const { Host } = require(path.join(src,'host.cjs'));
const { createWindow } = require(path.join(src,'window.cjs'));
const { fallbackModels } = require(path.join(src,'cli.cjs'));
const { providers, agents } = require(path.join(src,'core.cjs'));
const { defaults } = require(path.join(src,'api.cjs'));
const blocked = [], requests = [], errors = [];
const forbidden = what => async () => { blocked.push(what); throw Error('Unexpected ' + what); };
let phase = 'setup';

// Keep every provider promise open until an explicit resolution or abort.
function hold(options) {
  return new Promise((resolve,reject) => {
    const stop = () => reject(options.signal.reason);
    options.signal.addEventListener('abort',stop,{once:true});
    requests.push({ ...options, resolve, reject });
  });
}

async function smoke() {
  for (const item of Object.values(defaults)) delete process.env[item.keyEnv];
  delete process.env.GEMINI_API_KEY;
  globalThis.fetch = forbidden('network request');
  session.defaultSession.webRequest.onBeforeRequest((req,done) => {
    const cancel = !/^(file|data|blob):/.test(req.url);
    if (cancel) blocked.push('renderer network request');
    done({cancel});
  });
  const context = {
    dir:profile,vault:await require(path.join(src,'vault.cjs')).createVault({storage:safeStorage,dir:profile}),readMeters:async () => ({}),
    dialog:{directory:forbidden('directory dialog'),files:forbidden('file dialog')},
    cli:{
      discover:async () => Object.fromEntries(agents.map(id => [id,{available:true}])),
      loginStatus:async () => true, listModels:async ({id}) => fallbackModels(id), fallbackModels,
      runCli:hold,readQuota:async () => []
    },
    api:{runApi:hold,checkApi:async () => ({models:[]})}
  };
  const host = new Host(context);
  await host.scan();
  for (const id of agents) host.sessions[id] = true;
  for (const id of Object.keys(defaults)) {
    await host.command('config',{id,key:'fixture-only',baseUrl:'',model:'',budget:50});
  }
  const win = await createWindow(host,false);
  const web = win.webContents;
  web.setBackgroundThrottling(false);
  web.on('console-message',event => { if (event.level === 'error') errors.push(event.message); });
  const js = code => web.executeJavaScript(code);
  const q = sel => 'document.querySelector(' + JSON.stringify(sel) + ')';
  const tab = uuid => '#chatTabs [data-do=open][data-arg="' + uuid + '"]';
  const active = uuid => 'state.chat.uuid===' + JSON.stringify(uuid);
  async function until(code) {
    for (let i=0;i<160;i++) {
      if (await js('!!(' + code + ')')) return;
      await wait(40);
    }
    throw Error('Timeout waiting for ' + code + ' · ' +
      await js('[document.querySelector("#toast")?.textContent,document.querySelector("#error")?.textContent].join(" ")'));
  }
  async function click(sel) {
    const button=q(sel);
    await until(button+' && !'+button+'.disabled && '+button+'.getClientRects().length && getComputedStyle('+button+').pointerEvents!=="none"');
    await js(button+'.scrollIntoView({block:"nearest",inline:"nearest"});'+button+'.click()');
  }
  async function input(text) {
    await until('!document.querySelector("#message").disabled');
    await js('(()=>{const box=document.querySelector("#message"); box.focus(); box.value='+JSON.stringify(text)+
      '; box.dispatchEvent(new Event("input",{bubbles:true}));})()');
  }
  async function select(action,value) {
    await click('#selectors [data-do='+action+']');
    await click('#picker[open] [data-value="'+value+'"]');
    await until('!document.querySelector("#picker").open');
  }
  async function open(uuid) {
    await click(tab(uuid));
    await until(active(uuid)+' && '+q(tab(uuid)+'.selected'));
    assert.equal(host.view().chat.uuid,uuid);
  }
  async function shot(name,width) {
    if (!process.argv.includes('--shots')) return;
    const out=path.join(root,'dist','preview');
    fs.mkdirSync(out,{recursive:true});
    fs.writeFileSync(path.join(out,'parallel-'+name+'-'+width+'.png'),(await web.capturePage()).toPNG());
  }
  async function overview(width) {
    phase='live overview at '+width;
    const row=job=>'#chatSwitcher [data-do=open][data-arg="'+job.uuid+'"]';
    const preview=job=>q(row(job)+' .tab-preview')+'?.textContent';
    await click('#chatTabs [data-do=chatList]');
    await until('document.querySelectorAll("#chatSwitcher .running .tab-preview").length==='+jobs.length);
    for (const job of jobs) {
      await until(preview(job)+'==='+JSON.stringify(job.partial));
      assert((await js(q(row(job)+' .tab-detail')+'.textContent')).includes(job.status));
    }
    const foreground=jobs.at(-1);
    const n=width===1440?0:3,updated=jobs[n];
    const change=n===0?' Found two matches.':' Checking the sidebar.';
    updated.partial+=change;
    requests[n].onDelta(change);
    updated.status+=' · In progress';
    requests[n].onStatus(updated.status);
    await until(preview(updated)+'==='+JSON.stringify(updated.partial));
    await until(q(row(updated)+' .tab-detail')+'.textContent.includes('+JSON.stringify(updated.status)+')');
    assert.equal(await js(preview(foreground)),foreground.partial);
    assert.equal(await js(q('#streaming')+'.textContent'),foreground.partial);
    assert.equal(host.view().chat.uuid,foreground.uuid);
    await wait(150);
    await shot('overview',width);
    assert(await js(`Array.from(document.querySelectorAll('#popup,.dlgbody,#chatSwitcher,#chatSwitcher [data-do=open]'))
      .every(el=>el.scrollWidth<=el.clientWidth+3)`),'Horizontal overview overflow at '+width);
    await click('#popup .dlghead [data-do=dismiss]');
    await until('!document.querySelector("#popup").open');
  }
  async function layout(width,height) {
    phase='responsive tab strip at '+width;
    win.setSize(width,height);
    await wait(180);
    const metrics = await js(`(()=>{
      const bar=document.querySelector('#tabRail'), selected=bar.querySelector('.selected');
      const row=bar.getBoundingClientRect(), item=selected.getBoundingClientRect();
      const selectors=['#layout','main','#bottom','#compose','#tools'];
      return {overflow:selectors.filter(s=>{const el=document.querySelector(s);return el.scrollWidth>el.clientWidth+3;}),
        rail:[row.left,row.right],tab:[item.left,item.right],stream:document.querySelector('#stream').clientHeight};
    })()`);
    await shot('chat',width);
    const {overflow,rail,tab,stream}=metrics;
    assert(!overflow.length && stream>85 && tab[1]>tab[0] && tab[1]<=rail[1]+2 && tab[0]>=rail[0]-2,
      'Layout overflow or current tab out of view at '+width+' '+JSON.stringify(metrics));
    await overview(width);
  }
  const models=fallbackModels('codex').slice(0,2);
  const jobs=[
    ['codex','Review the search index','Checking the index for duplicate paths.'],
    ['codex','Design a backup schedule','Comparing two retention windows.'],
    ['claude','Draft the release notes','Organizing the changes by feature.'],
    ['antigravity','Review the dashboard','Checking the navigation at laptop width.'],
    ['nyquest','Summarize the test plan','Grouping the checks by priority.'],
    ['openai','Review the project brief','Reading the project goals.'],
    ['anthropic','Outline the user guide','Building a table of contents.'],
    ['xai','Compare the two layouts','Listing what each layout shows.'],
    ['googleai','Explain the cache policy','Reading the cache settings.'],
    ['local','Check the naming rules','Looking for repeated labels.'],
    ['grok','Trace the build script','Following the build steps.'],
    ['opencode','Find the slow test','Timing each test file.']
  ].map(([id,text,partial],n)=>({id,text,partial,status:'Step '+(n+1),answer:'Result for '+text.toLowerCase()+'.'}));
  assert.deepEqual(new Set(jobs.map(j=>j.id)),new Set(providers));
  await until(q('#welcome'));
  await js('chatPanel.act("panelTab","assistants");inspector()');
  for (const [n,job] of jobs.entries()) {
    phase='launch chat '+(n+1)+' · '+job.id;
    if (n) {
      const previous=jobs[n-1].uuid;
      await click(n===1?'#chatTabs [data-do=newTab]':'#inspector [data-do=switch][data-arg="'+job.id+'"]');
      await until('!('+active(previous)+') && state.chat.id==='+JSON.stringify(job.id)+' && !state.running');
    }
    job.uuid=host.view().chat.uuid;
    assert.equal(await js(q('#message')+'.value'),'');
    if (n<2) {
      job.model=models[n].id;
      job.effort=n===0?'high':'low';
      await select('pickModel',job.model);
      await select('pickEffort',job.effort);
    }
    await input(job.text);
    await click('#tools [data-do=send]');
    await until(q('#streaming')+' && '+q(tab(job.uuid)+'.running'));
    assert.equal(requests.length,n+1);
    const req=requests[n];
    assert.equal(req.id,job.id);
    assert.equal(req.prompt,job.text);
    if (job.id==='antigravity') assert.equal(req.chatAccess,'empty');
    if (n<2) {
      assert.equal(req.model,job.model);
      assert.equal(req.effort,job.effort);
    }
    req.onStatus(job.status);
    req.onDelta(job.partial);
    await until(q('#streaming')+'.textContent==='+JSON.stringify(job.partial));
  }
  assert.equal(new Set(jobs.map(j=>j.uuid)).size,jobs.length);
  assert.equal(new Set(requests.map(r=>r.signal)).size,jobs.length);
  assert.equal(host.db.threads.filter(t=>t.pending).length,jobs.length);
  assert.equal(await js('document.querySelectorAll("#chatTabs [data-do=open].running").length'),jobs.length);
  await layout(1440,940);
  await layout(870,620);
  phase='Ctrl+Tab reaches the first tab and running tabs cannot be closed';
  await js('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Tab",ctrlKey:true,cancelable:true}))');
  await until(active(jobs[0].uuid));
  assert.equal(await js(q('#chatTabs [data-do=closeTab]')+'===null'),true);
  phase='interleaved streams and per-chat models';
  for (const [n,job] of jobs.entries()) {
    job.partial+=' More from chat '+(n+1)+'.';
    requests[n].onDelta(' More from chat '+(n+1)+'.');
    requests[n].onStatus(job.status);
  }
  for (const [n,job] of jobs.entries()) {
    if (n) await open(job.uuid);
    await until(q('#streaming')+'?.textContent==='+JSON.stringify(job.partial));
    assert.equal(await js(q('#working')+'.textContent'),job.status);
    assert.equal(await js(q('#stream .question')+'.textContent'),job.text);
    if (n<2) {
      assert.equal(await js('state.configs.codex.model'),job.model);
      assert.equal(await js('state.configs.codex.effort'),job.effort);
    }
  }
  phase='stop only the selected Codex request';
  const stopped=jobs[1];
  await click('#chatTabs [data-do=chatList]');
  await click('#chatSwitcher [data-do=open][data-arg="'+stopped.uuid+'"]');
  await until(active(stopped.uuid)+' && !document.querySelector("#popup").open');
  await click('#tools [data-do=stop]');
  await until('!state.running && '+q('#message')+'.value==='+JSON.stringify(stopped.text));
  assert.deepEqual(requests.map(r=>r.signal.aborted),jobs.map(j=>j===stopped));
  assert.equal(host.db.threads.filter(t=>t.pending).length,jobs.length-1);
  phase='completion in a different chat preserves an unsaved draft';
  await open(jobs[0].uuid);
  await click('#chatTabs [data-do=newTab]');
  await until('!state.running && '+q('#welcome'));
  const scratch=host.view().chat.uuid, draft='A private draft for later';
  await input(draft);
  // Finish a different request before the renderer's draft debounce fires.
  requests[2].resolve({text:jobs[2].answer});
  await until(q(tab(jobs[2].uuid)+'.unread'));
  assert.equal(await js(q('#message')+'.value'),draft);
  assert.equal(await js('state.chat.uuid'),scratch);
  phase='late deltas and failed background replies';
  await open(jobs[0].uuid);
  requests[1].onDelta('Late stopped answer');
  requests[1].onStatus('Late stopped status');
  requests[4].reject(Error('Synthetic provider failure'));
  await until(q(tab(jobs[4].uuid)+'.failed'));
  assert.equal(await js(q('#streaming')+'.textContent'),jobs[0].partial);
  assert.equal(await js(q('#working')+'.textContent'),jobs[0].status);
  assert.equal(host.view().chat.uuid,jobs[0].uuid);
  phase='reload the renderer with replies still pending';
  const reloaded=new Promise(resolve=>web.once('did-finish-load',resolve));
  web.reload();
  await reloaded;
  await until(q('#streaming')+'?.textContent==='+JSON.stringify(jobs[0].partial));
  // Every chat except the stopped, finished and failed ones is still running.
  assert.equal(await js('document.querySelectorAll("#chatTabs [data-do=open].running").length'),jobs.length-3);
  assert.equal(await js(q('#working')+'.textContent'),jobs[0].status);
  assert.equal(requests.length,jobs.length);
  phase='blocked Antigravity file read and reviewed chat-only retry';
  const agy=jobs[3], other=jobs[0];
  const ongoing=host.view().chat.pending.request;
  const denial='Antigravity needed approval for a file read. Your draft is here.';
  requests[3].reject(Object.assign(Error(denial),{code:'AGY_PERMISSION'}));
  await until(q(tab(agy.uuid)+'.failed'));
  assert.equal(await js(q('#streaming')+'.textContent'),other.partial);
  await open(agy.uuid);
  assert.equal(host.view().chat.draft,agy.text);
  assert.equal(await js(q('#message')+'.value'),agy.text);
  assert.ok((await js(q('#notices')+'.innerText')).includes(denial));
  await click('#notices [data-do=retryContext]');
  await until(q('#popup[open] [data-do=confirm]'));
  assert.ok((await js(q('#popup')+'.innerText')).includes(agy.text));
  assert.equal(host.view().chat.draft,agy.text);
  assert.equal(await js(q('#message')+'.value'),agy.text);
  assert.equal(requests.length,jobs.length);
  await click('#popup [data-do=confirm]');
  await until(q(tab(agy.uuid)+'.running')+' && !document.querySelector("#popup").open');
  const retry=requests.at(-1);
  assert.equal(requests.length,jobs.length+1);
  assert.equal(retry.id,agy.id);
  assert.equal(retry.chatAccess,'context');
  assert.equal(retry.allowEdits,false);
  assert.ok(retry.prompt.includes(agy.text));
  retry.resolve({text:agy.answer});
  await until('!state.running && '+q('#stream .answer'));
  assert.equal(await js(q('#stream .answer')+'.innerText.trim()'),agy.answer);
  assert.equal(host.view().chat.turns.length,1);
  assert.ok(!host.view().chat.failure);
  assert.equal(await js(q('#message')+'.value'),'');
  await open(other.uuid);
  assert.equal(host.view().chat.pending.request,ongoing);
  assert.equal(requests[0].signal.aborted,false);
  assert.equal(await js(q('#streaming')+'.textContent'),other.partial);
  phase='finish in reverse and mixed order after reload';
  for (const n of [11,10,9,8,7,5,6,0]) requests[n].resolve({text:jobs[n].answer});
  await until('!state.running && !'+q('#chatTabs .running')+' && '+q('#stream .answer'));
  assert.equal(await js(q('#stream .answer')+'.innerText.trim()'),jobs[0].answer);
  await open(jobs[2].uuid);
  assert.equal(await js(q('#stream .answer')+'.innerText.trim()'),jobs[2].answer);
  assert.equal(await js(q(tab(jobs[2].uuid)+'.unread')+'===null'),true);
  await open(jobs[4].uuid);
  assert.equal(await js(q('#message')+'.value'),jobs[4].text);
  assert.match(await js(q('#notices')+'.innerText'),/Synthetic provider failure/);
  phase='set project access across Codex and Claude chats';
  const folder=path.join(profile,'access-project');
  fs.mkdirSync(folder);
  context.dialog.directory=async()=>folder;
  for (const uuid of [jobs[2].uuid,scratch]) {
    await open(uuid);
    await js("change('folder')");
    await until('state.chat.folder==='+JSON.stringify(folder));
    assert.equal(await js('state.accessLevel'),'read');
  }
  await click('[data-do=edits]');
  await until(q('#popup[open] #accessProject'));
  await js(q('input[name=accessLevel][value=full]')+'.click()');
  await js(q('#accessProject')+'.click()');
  await js(q('#accessDefault')+'.value="set";'+q('#accessDefault')+'.dispatchEvent(new Event("change",{bubbles:true}))');
  await click('#popup [data-do=saveAccess]');
  await until('state.accessLevel==="full" && !document.querySelector("#popup").open');
  assert.equal(host.view().projectAccessDefault,'full');
  await open(jobs[0].uuid);
  assert.equal(await js('state.accessLevel'),'read');
  await open(jobs[2].uuid);
  assert.equal(await js('state.accessLevel'),'full');
  await open(scratch);
  assert.equal(await js('state.accessLevel'),'full');
  assert.equal(await js(q('#message')+'.value'),draft);
  phase='Antigravity project command recovery stays bound to this folder and never resends automatically';
  await open(agy.uuid);
  await js("change('folder')");
  await until('state.chat.folder==='+JSON.stringify(folder));
  assert.match(await js(q('#tools [data-do=folder]')+'.innerText'),/empty/);
  const failedChat=host.view().chat;
  failedChat.failureCode='AGY_COMMAND';
  failedChat.failedProvider='antigravity';
  failedChat.failure='Antigravity blocked a terminal command.';
  await js("change('view')");
  assert.equal(await js(q('#notices [data-do=retryContext]')+'===null'),true);
  await click('#notices [data-do=edits]');
  await click('#popup input[value=full]');
  await click('#popup [data-do=saveAccess]');
  await until('state.accessLevel==="full" && !document.querySelector("#popup").open');
  assert.equal(host.view().projectAccessDefault,'full');
  assert.equal(requests.length,jobs.length+1);
  delete failedChat.failureCode;
  delete failedChat.failedProvider;
  delete failedChat.failure;
  await open(scratch);
  assert.equal(await js('state.accessLevel'),'full');
  phase='restart and encrypted chat history';
  win.close();
  const restored=new Host(context);
  assert.equal(restored.view().accessLevel,'full');
  assert.equal(restored.view().projectAccessDefault,'full');
  assert.equal(restored.view().chat.uuid,scratch);
  assert.equal(restored.view().chat.draft,draft);
  assert.equal(restored.db.usage.length,jobs.length+1);
  assert.deepEqual(restored.db.usage.filter(x=>x.id===agy.id).map(x=>x.state),['failed','ok']);
  assert.equal(restored.db.usage.filter(x=>x.state==='ok').length,jobs.length-2);
  assert.equal(restored.db.threads.length,jobs.length+1);
  for (const [n,job] of jobs.entries()) {
    const thread=restored.db.threads.find(t=>t.uuid===job.uuid);
    assert.equal(thread.id,job.id);
    assert.ok(!thread.pending);
    if (n===1||n===4) {
      assert.equal(thread.draft,job.text);
      assert.equal(thread.turns.length,0);
      assert.ok(thread.failure);
    } else {
      assert.equal(thread.turns.length,1);
      assert.equal(thread.turns[0].question,job.text);
      assert.equal(thread.turns[0].answer,job.answer);
      assert.equal(thread.turns[0].id,job.id);
      if (n===0) {
        assert.equal(thread.turns[0].model,job.model);
        assert.equal(thread.turns[0].effort,job.effort);
      }
    }
  }
  assert.deepEqual(blocked,[]);
  assert.deepEqual(errors,[]);
  console.log('PASS · twelve simultaneous chats, eleven providers, live overview, distinct Codex models, isolated streams, targeted stop, background failure, reviewed Antigravity retry, unread replies, draft, persistent project access, reload and restart, two window sizes');
}

app.whenReady().then(smoke).then(()=>app.exit(0)).catch(error=>{
  console.error('FAIL · '+phase+' · '+error.stack);
  app.exit(1);
});
