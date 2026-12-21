'use strict';
// Real Electron guest, isolated DOM controller, Chromium download and chat UI.
// All HTTPS in the provider session is handled in memory by this test.
const {app,safeStorage,session}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const {setTimeout:wait}=require('node:timers/promises');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'gambit-web-generate-test-'));
for(const id of ['userData','sessionData','documents','downloads'])app.setPath(id,temp);
app.commandLine.appendSwitch('force-device-scale-factor','1');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('mute-audio');
const src=process.argv.includes('--archive')?path.join(root,'dist',process.argv.includes('--stage')?'Maxwell-next':'Maxwell','resources/app.asar/src'):path.join(root,'src');
const {Host}=require(path.join(src,'host.cjs'));
const {createWindow}=require(path.join(src,'window.cjs'));
const {localAsset}=require(path.join(src,'studio.cjs'));
require(path.join(src,'file-window.cjs')).registerScheme();
const out=path.join(root,'dist','preview');
fs.mkdirSync(out,{recursive:true});
function sample(input,args){
  return execFileSync(path.join(root,'dist/tools/gambit-media/ffmpeg.exe'),[
    '-hide_banner','-nostdin','-loglevel','error','-f','lavfi','-i',input,'-t','1.5',...args,'pipe:1'
  ],{windowsHide:true});
}
function markup(file,mode){
  const {kind,ext,mime,bytes}=file;
  return `<!doctype html><html><head><style>
    input-area-v2,rich-textarea,generated-image,generated-music,generated-video,user-query,model-response{display:block}
    .ql-editor{min-height:48px}button{padding:8px}body{font:16px sans-serif}
    generated-video{width:360px;position:relative}
    generated-video > button{position:absolute;top:4px;right:4px}
    generated-video:not(:hover) > button{opacity:0;pointer-events:none}
    </style></head><body><main>
    ${mode==='signedOut'?'<button aria-label="Sign in">Sign in</button>':'<button aria-label="Google Account">Account</button>'}
    <input-area-v2><rich-textarea><div class="ql-editor" contenteditable="true" role="textbox" aria-label="Enter a prompt for Gemini">${mode==='draft'?'Other draft':''}</div></rich-textarea>
    <button id="send" aria-label="Send message">Send</button></input-area-v2></main><script>
      const kind='${kind}',mime='${mime}',encoded='${bytes.toString('base64')}';
      const animate=${mode==='animate'};
      history.replaceState(null,'',kind==='image'?'/image':'/app');
      if(kind!=='image'){
        const button=document.createElement('button');
        button.textContent=kind==='video'?'Create video':'Upload & tools';
        const activate=()=>{
          button.textContent='Create '+kind;
          button.setAttribute('aria-pressed','true');
        };
        if(kind==='video')button.onclick=activate;
        else if(${mode==='score'}){
          button.setAttribute('aria-haspopup','menu');
          button.onclick=()=>{throw Error('Music was already activating');};
          setTimeout(()=>{
            button.setAttribute('aria-label','Deselect Music');
            button.textContent='Music';
          },1100);
        }else{
          button.setAttribute('aria-haspopup','menu');
          button.setAttribute('aria-controls','toolbox');
          button.onclick=()=>{
            const menu=document.createElement('div');
            menu.id='toolbox';menu.setAttribute('role','menu');
            menu.innerHTML='<button role="menuitem">Create music</button><button role="menuitem">Upload files</button>';
            menu.firstChild.onclick=()=>{menu.remove();activate();};
            document.body.append(menu);
          };
        }
        document.querySelector('input-area-v2').append(button);
        if(animate){
          history.replaceState(null,'','/videos');
          button.setAttribute('aria-label','Deselect Videos');
          // On a cold start the editor can be visible before uploads work.
          setTimeout(()=>document.querySelector('.ql-editor').addEventListener('paste',async event=>{
            event.preventDefault();
            const files=event.clipboardData.files;
            if(files.length!==1||files[0].name!=='reference.png'||files[0].type!=='image/png')throw Error('Incorrect attachment');
            const bytes=await files[0].arrayBuffer();
            localStorage.sentImage=new Uint8Array(bytes).toBase64();
            const chip=document.createElement('file-preview');
            chip.innerHTML='<button aria-label="Remove file">reference.png</button>';
            document.querySelector('input-area-v2').append(chip);
          }),1300);
        }
      }
      function download(){
        const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
        const a=document.createElement('a');
        a.href=URL.createObjectURL(new Blob([bytes],{type:mime}));
        a.download='Gemini file.${ext}';document.body.append(a);a.click();
      }
      document.getElementById('send').onclick=()=>{
        if(animate&&!localStorage.sentImage)throw Error('Image missing before send');
        const text=document.querySelector('.ql-editor').innerText;
        const saved=JSON.parse(localStorage.getItem('requests')||'[]');
        saved.push(text);
        localStorage.setItem('requests',JSON.stringify(saved));
        history.pushState(null,'',kind==='image'?'/app':'/app/fixture');
        const query=document.createElement('user-query');
        if(kind==='image'){
          query.innerHTML='<h2>You said Create an image…</h2><div dir="auto"><p></p></div><button>Copy prompt</button><button>Edit</button>';
          query.querySelector('p').textContent=text;
        }else query.textContent=text;
        if(animate){
          const chip=document.createElement('file-preview');chip.textContent='reference.png';
          const p=document.createElement('p');p.className='query-text';p.textContent=text;query.replaceChildren(chip,p);
        }
        const reply=document.createElement('model-response');
        const card=document.createElement('generated-'+kind);
        const media=document.createElement(kind==='image'?'img':kind==='music'?'audio':'video');
        media.width=232;media.height=232;media.controls=true;
        if(kind==='image')media.src='data:image/png;base64,'+encoded;
        const button=document.createElement('button');
        button.textContent=kind==='video'?'Download video':kind==='image'?'Download full size':'Download';
        card.append(media,button);reply.append(card);
        if(kind==='video'&&animate){
          button.onclick=download;
        }else if(kind==='video'){
          button.textContent='Share';
          button.setAttribute('aria-controls','share-menu');
          button.setAttribute('aria-haspopup','menu');
          button.onclick=()=>{
            const menu=document.createElement('div');
            menu.id='share-menu';menu.setAttribute('role','menu');
            menu.innerHTML='<button role="menuitem">Share on YouTube</button><button role="menuitem">Download video</button>';
            menu.firstChild.onclick=()=>{throw Error('unexpected share');};
            menu.lastChild.onclick=download;
            document.body.append(menu);
          };
        }else if(kind==='music'){
          button.setAttribute('aria-label','Download track');
          const owner=document.createElement('span');
          button.replaceWith(owner);owner.append(button);
          owner.setAttribute('aria-controls','formats');
          owner.setAttribute('aria-haspopup','menu');
          button.onclick=()=>{
            const menu=document.createElement('div');
            menu.id='formats';menu.setAttribute('role','menu');
            menu.innerHTML='<button role="menuitem">Video<br>Audio with cover art</button><button role="menuitem"><mat-icon aria-hidden="true">music_note</mat-icon><span>Audio only</span><span>MP3 track</span></button>';
            menu.firstChild.onclick=()=>{throw Error('unexpected cover');};
            menu.lastChild.onclick=download;
            document.body.append(menu);
          };
        }else button.onclick=download;
        if(kind==='image'){
          card.remove();
          reply.innerHTML='<h2>Gemini said</h2><response-actions hidden></response-actions>';
          setTimeout(()=>history.replaceState(null,'','/app/fixture'),1500);
          setTimeout(()=>reply.append(card),2650);
        }
        document.querySelector('main').append(query,reply);
      };
    </script></body></html>`;
}
function recoveryPage(file){
  const uri='data:image/png;base64,'+file.bytes.toString('base64');
  // A sandboxed document creates the opaque blob download, like an export
  // frame. The parent can never navigate to it or inspect its contents.
  const exportFrame=`<script>
    const bytes=Uint8Array.from(atob('${file.bytes.toString('base64')}'),c=>c.charCodeAt(0));
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([bytes],{type:'image/png'}));
    a.download='Gemini image.png';document.body.append(a);a.click();
  </script>`;
  return `<!doctype html><style>model-response,user-query,generated-image{display:block}</style>
    <button aria-label="Google Account">Account</button>
    <button id="recent" onclick="openChat()">Recent chat</button><main></main>
    <script>
      function openChat(){
        history.pushState(null,'','/app/retrieved');
        const main=document.querySelector('main');
        main.innerHTML='<user-query><h2>You said Create an image…</h2><p class="query-text"></p><button>Copy prompt</button></user-query>'+
          '<model-response><h2>Gemini said</h2><generated-image><img width="220" height="220" src="${uri}"><button id="save">Download full size image</button></generated-image></model-response>';
        main.querySelector('p').textContent=JSON.parse(localStorage.getItem('requests'))[0];
        document.getElementById('save').onclick=()=>{
          const f=document.createElement('iframe');
          f.sandbox='allow-scripts allow-downloads';
          f.srcdoc='<body>'+atob('${Buffer.from(exportFrame).toString('base64')}');
          document.body.append(f);
        };
      }
    </script>`;
}
async function smoke(){
  const fixtures={
    '/images':{kind:'image',ext:'png',mime:'image/png',bytes:fs.readFileSync(path.join(src,'marks','ink.png'))},
    '/videos':{kind:'video',ext:'webm',mime:'video/webm',bytes:sample('color=c=blue:s=120x90:r=10',['-codec:v','libvpx-vp9','-f','webm'])},
    '/music':{kind:'music',ext:'mp3',mime:'audio/mpeg',bytes:sample('sine=frequency=440',['-codec:a','libmp3lame','-f','mp3'])}
  };
  // Optional local replay of a finished MP4 + MP3 pair against the installed
  // application. The ephemeral project and HTTPS handler are the same as in
  // the synthetic test. No browser profile, cookies or service are needed.
  const replay=process.argv.indexOf('--replay-pair');
  if(replay!==-1){
    for(const [index,route,ext,mime] of [[1,'/videos','mp4','video/mp4'],[2,'/music','mp3','audio/mpeg']]){
      const file=process.argv[replay+index];
      assert(file && /^[a-z]:[\\/]/i.test(file) && path.extname(file).toLowerCase()==='.'+ext);
      const stat=fs.lstatSync(file);
      assert(stat.isFile() && stat.size>0 && stat.size<=8*1024*1024);
      Object.assign(fixtures[route],{ext,mime,bytes:fs.readFileSync(file)});
    }
  }
  const partition=session.fromPartition('persist:relay-site-google');
  let mode='',sites=[],downloads=0,usedOpaque=false;
  partition.protocol.handle('https',req=>{
    sites.push(req.url);
    if(mode==='recover'&&new URL(req.url).pathname==='/app')
      return new Response(recoveryPage(fixtures['/images']),{headers:{'Content-Type':'text/html'}});
    const data=fixtures[new URL(req.url).pathname];
    return data?new Response(markup(data,mode),{headers:{'Content-Type':'text/html'}}):new Response('',{status:404});
  });
  partition.on('will-download',(_event,item)=>{
    downloads++;
    if(mode==='recover')usedOpaque=item.getURL().startsWith('blob:null/');
  });
  const ctx={dir:temp,vault:await require(path.join(src,'vault.cjs')).createVault({storage:safeStorage,dir:temp}),cli:{fallbackModels:()=>[]},api:{},readMeters:async()=>({}),mediaDir:path.join(temp,'Downloads')};
  const host=new Host(ctx);
  await host.command('projectCreate',{name:'Coastal film'});
  host.db.threads[0].notes='DO NOT INCLUDE PRIVATE NOTES';
  host.save();
  const win=await createWindow(host,false);
  const web=win.webContents;
  web.setBackgroundThrottling(false);
  const js=code=>web.executeJavaScript(code);
  const click=op=>js('document.querySelector('+JSON.stringify('[data-do="'+op+'"]')+').click()');
  const input=value=>js('document.querySelector("#message").value='+JSON.stringify(value)+';document.querySelector("#message").dispatchEvent(new Event("input"))');
  const until=async(code,max=220)=>{
    for(let i=0;i<max;i++){if(await js('!!('+code+')'))return;await wait(50);}
    const guest=win.contentView.children.at(-1)?.webContents;
    if(guest)console.log('Fixture state',await guest.executeJavaScript('[location.pathname,localStorage.requests,document.body.innerText.slice(0,200)]'));
    throw Error('Timeout '+code+' '+await js('document.body.innerText.slice(-600)'));
  };
  const shot=async name=>{
    web.invalidate();await wait(220);
    fs.writeFileSync(path.join(out,name+'.png'),(await web.capturePage()).toPNG());
  };
  await until('document.querySelector("#welcome")');
  const prompts=['Create an image of a blue knight on a chessboard.','/video A slow flight above a beach at dawn.','/music Soft piano and cello.'];
  for(const [i,route] of Object.keys(fixtures).entries()){
    const {kind,bytes}=fixtures[route];
    await input(prompts[i]);
    assert.equal(await js('document.querySelector("#caption strong").textContent'),(i?'Generate ':'Review ')+kind+' in Gemini');
    assert.equal(await js('!!document.querySelector("#caption [data-do=chatOnly]")'),true);
    if(i===1)await shot('gemini-chat-route');
    await click('send');
    if(i===0){
      await until('document.querySelector("#mediaForm")?.dataset.review==="chat"');
      assert.equal(sites.length,0);
      await js('document.querySelector("#webAuto").click()');
      await shot('gemini-review');
      await click('webGenerate');
    }
    await until('!document.querySelector("#webRun").hidden');
    await until('document.querySelector("#gmStatus")?.textContent.includes("Waiting for the new")');
    const guest=win.contentView.children.at(-1);
    assert.equal(guest.getBounds().x,294);
    assert.equal(guest.getBounds().y,84);
    assert.equal(await guest.webContents.executeJavaScript('typeof window.relay'),'undefined');
    assert.deepEqual(await guest.webContents.executeJavaScript('JSON.parse(localStorage.requests)'),prompts.slice(0,i+1).map(t=>t.replace(/^\/\w+ /,'')));
    await until('document.querySelector("#webRun").hidden && document.querySelectorAll(".gem-asset").length==='+String(i+1));
    const turn=host.view().chat.turns[i];
    assert.equal(turn.asset.kind,kind);
    const asset=localAsset(host,i);
    assert(asset.bytes.equals(bytes));
    assert.equal(path.dirname(asset.file),path.join(host.view().project.dir,'Assets',['Images','Videos','Music'][i]));
    assert.equal(downloads,i+1);
    assert.equal(host.view().media.used,0);
    assert.equal(host.view().chat.draft,'');
    assert.equal(host.view().chat.id,'codex');
    assert.equal(host.active,null);
    assert.equal(win.contentView.children.length,0);
    if(!i){
      await until('document.querySelector(".gem-asset img")?.naturalWidth>0');
      await shot('gemini-result-test');
    }else await until('document.querySelector(".gem-asset '+(i===1?'video':'audio')+'")?.readyState>=1');
    console.log('PASS '+kind+' · one website request, native download, project file and inline chat result');
  }
  assert.deepEqual(sites,['https://gemini.google.com/images','https://gemini.google.com/videos','https://gemini.google.com/music']);
  const restored=new Host(ctx);
  for(let i=0;i<3;i++)assert(localAsset(restored,i).bytes.equals(Object.values(fixtures)[i].bytes));
  assert.equal(restored.db.prefs.autoWebMedia,true);
  mode='signedOut';
  await input(prompts[0]);await click('send');
  await until('document.querySelector("#gmStatus")?.textContent.includes("Sign in")');
  await click('gmStop');
  await until('document.querySelector("#webRun").hidden && document.querySelector("#popup").open');
  assert.equal(host.view().chat.draft,prompts[0]);await click('dismiss');
  mode='draft';
  await click('send');
  await until('document.querySelector("#gmStatus")?.classList.contains("assist")');
  assert.equal(await win.contentView.children.at(-1).webContents.executeJavaScript('document.querySelector(".ql-editor").innerText'),'Other draft');
  await click('gmStop');await until('document.querySelector("#webRun").hidden');
  assert.equal(host.view().chat.turns.length,3);
  assert.equal(downloads,3);
  console.log('PASS sign-in wait, draft protection, cancel, no duplicate submissions or API usage, verified restart');
  mode='recover';
  await click('webRecover');
  await until('document.querySelector("#gmHost")?.textContent==="gemini.google.com"');
  const existing=win.contentView.children.at(-1).webContents;
  await existing.executeJavaScript('document.querySelector("#recent").click()');
  await until('document.querySelector("#webRun").hidden && document.querySelectorAll(".gem-asset").length===4');
  assert.equal(downloads,4);
  assert(usedOpaque);
  assert.equal(sites.at(-1),'https://gemini.google.com/app');
  assert.equal(sites.length,6);
  assert(localAsset(host,3).bytes.equals(fixtures['/images'].bytes));
  assert.equal(host.view().chat.draft,'');
  assert.equal(host.view().media.used,0);
  console.log('PASS retrieve existing result from Gemini history, one opaque PNG blob, no new prompt');
  mode='animate';
  const motion='Keep the blue knight upright as it moves across the board.';
  await input('/animate '+motion);
  await click('send');
  await until('document.querySelector("#gmStatus")?.textContent.includes("Waiting for the new")');
  const videoGuest=win.contentView.children.at(-1).webContents;
  assert.equal(await videoGuest.executeJavaScript('localStorage.sentImage'),fixtures['/images'].bytes.toString('base64'));
  assert.deepEqual(await videoGuest.executeJavaScript('JSON.parse(localStorage.requests)'),[...prompts.map(t=>t.replace(/^\/\w+ /,'')),motion]);
  await until('document.querySelector("#webRun").hidden && document.querySelectorAll(".gem-asset").length===5');
  assert.equal(downloads,5);
  assert(localAsset(host,4).bytes.equals(fixtures['/videos'].bytes));
  assert.equal(host.view().chat.draft,'');
  console.log('PASS /animate with only the exact last image, one prompt, automatic video download and inline result');
  mode='score';
  const cue='Compose a chamber score for two chess knight jumps, landing at 2.65 and 6.75 seconds.';
  await input('/music '+cue);
  await click('send');
  await until('document.querySelector("#gmStatus")?.textContent.includes("Waiting for the new")');
  const musicGuest=win.contentView.children.at(-1).webContents;
  assert.deepEqual(await musicGuest.executeJavaScript('JSON.parse(localStorage.requests)'),[...prompts.map(t=>t.replace(/^\/\w+ /,'')),motion,cue]);
  await until('document.querySelector("#webRun").hidden && document.querySelectorAll(".gem-asset").length===6');
  await until('[...document.querySelectorAll(".gem-asset video,.gem-asset audio")].length===4 && [...document.querySelectorAll(".gem-asset video,.gem-asset audio")].every(n=>!n.error && n.readyState>=1 && n.duration>0)');
  assert.equal(downloads,6);
  assert.equal(host.view().media.used,0);
  assert.equal(host.view().chat.draft,'');
  assert.deepEqual(sites.slice(6),['https://gemini.google.com/videos','https://gemini.google.com/music']);
  const reopened=new Host(ctx);
  for(const [turn,route,folder] of [[4,'/videos','Videos'],[5,'/music','Music']]){
    const asset=localAsset(reopened,turn);
    assert(asset.bytes.equals(fixtures[route].bytes));
    assert.equal(path.dirname(asset.file),path.join(reopened.view().project.dir,'Assets',folder));
  }
  console.log('PASS sequential animation and music, automatic saves, both players loaded and both files identical after restart'+(replay!==-1?' (local MP4 + MP3 replay)':''));
  const start=sites.length;
  const filmMotion='Animate a single knight hopping twice on a chessboard.';
  const filmScore='Write a short light instrumental waltz.';
  const filmDraft='/film '+filmMotion+' | '+filmScore;
  mode='animate';
  await input(filmDraft);
  assert.match(await js('document.querySelector("#caption").textContent'),/film/i);
  await click('send');
  await until('document.querySelector("#gmStatus")?.textContent.includes("Waiting for the new")');
  const clipPage=win.contentView.children.at(-1).webContents;
  assert.equal(await clipPage.executeJavaScript('JSON.parse(localStorage.requests).at(-1)'),filmMotion);
  mode='score';
  // No further input. The installed host must change pages on its own.
  await until('document.querySelector("#gmStatus")?.textContent.includes("Waiting for the new Gemini music")',640);
  const trackPage=win.contentView.children.at(-1).webContents;
  assert.notEqual(trackPage,clipPage);
  const requests=await trackPage.executeJavaScript('JSON.parse(localStorage.requests)');
  assert.equal(requests.length,7);
  assert.equal(requests.at(-2),filmMotion);
  assert(requests.at(-1).includes(filmScore));
  assert(!requests.at(-1).includes(filmMotion));
  assert(!requests.at(-1).includes('DO NOT INCLUDE PRIVATE NOTES'));
  assert.match(requests.at(-1),/second film/);
  await until('document.querySelector("#webRun").hidden && document.querySelectorAll(".gem-asset").length===9',780);
  await until('[...document.querySelectorAll(".gem-asset video,.gem-asset audio")].length===7 && [...document.querySelectorAll(".gem-asset video,.gem-asset audio")].every(n=>!n.error && n.readyState>=1 && n.duration>0)');
  assert.equal(downloads,8);
  assert.deepEqual(sites.slice(start),['https://gemini.google.com/videos','https://gemini.google.com/music']);
  const done=new Host(ctx),complete=done.view().chat;
  assert.equal(complete.draft,'');
  assert.equal(complete.turns.length,9);
  assert.equal(complete.turns[8].asset.synced,true);
  assert(localAsset(done,6).bytes.equals(fixtures['/videos'].bytes));
  assert(localAsset(done,7).bytes.equals(fixtures['/music'].bytes));
  const cut=localAsset(done,8);
  assert.equal(path.dirname(cut.file),path.join(done.view().project.dir,'Deliverables'));
  assert.equal(cut.mime,'video/mp4');
  assert(!cut.bytes.equals(fixtures['/videos'].bytes));
  assert.equal(host.view().media.used,0);
  assert.equal(host.active,null);
  assert.equal(win.contentView.children.length,0);
  console.log('PASS /film · one Send, two website submissions, automatic timing, three saved files and inline players, persisted after restart');
  win.close();
}
app.whenReady().then(smoke).then(()=>app.exit(0)).catch(e=>{console.error(e);app.exit(1);});
