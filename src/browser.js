'use strict';

// Only the local workspace draws this chrome. Each web page is a separate,
// sandboxed native view. No page script, URL, cookie or title enters this UI.
const browserWorkspace=(()=>{
  const root=$('#webbar');
  const site=window.relay.site;
  const providers={google:'Gemini',chatgpt:'ChatGPT',claude:'Claude',antigravity:'Antigravity',nyquest:'Nyquest'};
  const names={
    'google/images':'Gemini Images','google/video':'Gemini Video','google/music':'Gemini Music',
    'google/flow':'Flow','google/flowmusic':'Flow Music','google/membership':'Google One',
    'google/apikey':'API keys','google/vids':'Google Vids','google/photos':'Google Photos',
    'google/studio':'AI Studio','google/speech':'AI Studio Speech','google/notebook':'Gemini Notebook',
    'google/cloudvideo':'Cloud Video','google/youtube':'YouTube Studio','google/merchant':'Merchant Center',
    'google/pomelli':'Pomelli','google/labs':'Google Labs','google/stitch':'Stitch',
    'claude/artifacts':'Claude Design','chatgpt/dots':'ChatGPT dot','chatgpt/images':'ChatGPT Images'
  };
  const key=t=>t.id+'/'+t.route;
  const name=t=>t.chatNumber?providers[t.id]+' · '+t.chatNumber:
    t.route?.startsWith('project-')?(t.projectLabel||providers[t.id]+' project'):
    names[key(t)] || (t.route && websiteTools.find(f=>key(f)===key(t))?.title) || providers[t.id];
  const split=path=>{const [id,route]=path.split('/');return {id,route};};
  const quickTools=['google/flow','google/flowmusic','claude/artifacts','chatgpt/dots','google/studio','google/membership'];
  const guide=websiteTools.filter(f=>!f.standalone);
  let tools;
  async function directory(){
    if(tools)return;
    const {pages}=await command('pages');
    tools=pages.map(t=>{
      const path=key(t), features=guide.filter(f=>key(f)===path);
      const title=name(t);
      const address=t.address.replace(/^https:\/\//,'').replace(/\/$/,'');
      return {path,t,title,address,features,words:[title,providers[t.id],path,address,...features.map(f=>f.title+' '+f.group)].join(' ').toLowerCase()};
    });
  }
  const scratchByChat=new Map();
  let scratch,tabs=[], page, last='', threadId, expanded=true, clearUntil=0, messageTimer;
  let serial=Promise.resolve();
  function enqueue(task){
    serial=serial.then(task).catch(e=>feedback(e.message||'Could not open this tool.'));
    return serial;
  }
  function feedback(text){
    const alert=$('#browserMessage');
    if(!alert)return say(text);
    clearTimeout(messageTimer);
    alert.hidden=!text;
    alert.textContent=text;
    if(text)messageTimer=setTimeout(()=>{alert.hidden=true;},7000);
  }
  function data(){
    const k=key(page);
    if(!scratch.has(k))scratch.set(k,{prompt:page.chatNumber?'':box.value,reply:'',mode:'prompt',
      source:box.value,edited:!!page.chatNumber});
    return scratch.get(k);
  }
  async function command(op,id,route){
    const result=await site(op,id,route);
    if(result?.error)throw Error(result.error);
    return result;
  }
  async function list(){
    const snapshot=await command('list');
    tabs=snapshot.tabs;
    const badge=$('#nav [data-do=sites] kbd');
    if(badge)badge.textContent=tabs.length?tabs.length+' tab'+(tabs.length===1?'':'s'):'Ctrl Shift B';
    return snapshot.active;
  }
  async function enter(){
    if(!state)throw Error('Nyquest Maxwell is still loading.');
    if(!webId) {
      await saveDraft();
      threadId=state.chat.uuid;
      for(const uuid of scratchByChat.keys())if(!state.list.some(t=>t.uuid===uuid))scratchByChat.delete(uuid);
      if(!scratchByChat.has(threadId))scratchByChat.set(threadId,new Map());
      scratch=scratchByChat.get(threadId);
      if(dlg.open)closeDialog();
      $('#layout').inert=true;
      root.hidden=false;
      webId='start';
    }
  }
  async function leave(){
    await command('close');
    root.hidden=true;
    root.replaceChildren();
    $('#layout').inert=false;
    webId='';page=null;
    box.focus();
  }
  function strip(){
    const items=tabs.map(t=>{
      const active=page&&key(t)===key(page), label=name(t);
      return `<div class="bt-item ${active?'current':''}">
        ${btn('siteTab','',logo(t.id,16)+'<span class="ell">'+esc(label)+'</span>','bt-select',label,key(t))}
        ${mini('siteDrop','close','Close '+label,key(t))}</div>`;
    }).join('');
    return `<div class="bt-strip drag">
      ${btn('siteClose','',icon('left',16)+libraryIcon('gambit',23)+'Chat','bt-exit','Back to chat · Ctrl Shift B')}
      <div id="btTabs" aria-label="Open tabs">${items}${page?'':'<div class="bt-item current bt-blank">'+icon('grid',15)+'New tab'+(tabs.length?mini('siteCancel','close','Close new tab'):'')+'</div>'}</div>
      ${page?mini('siteNew','plus','New tab · Ctrl T'):''}
      <div class="bt-drag"></div>
      ${page?btn('siteFresh','chat','New '+providers[page.id]+' tab','bt-fresh','Open another '+providers[page.id]+' tab · Ctrl N'):''}
      ${mini('minimize','small','Minimize')+mini('maximize','max','Maximize or restore')+mini('close','close','Close Nyquest Maxwell')}
    </div>`;
  }
  function bindStrip(){
    const holder=$('#btTabs');
    holder.querySelector('.current')?.scrollIntoView({block:'nearest',inline:'nearest'});
    holder.addEventListener('wheel',event=>{
      if(holder.scrollWidth<=holder.clientWidth||!event.deltaY)return;
      holder.scrollLeft+=event.deltaY;
      event.preventDefault();
    },{passive:false});
  }
  function homeBody(){
    const quick=Object.entries(providers).map(([id,title])=>
      btn('browser','',logo(id,24)+esc(title),'bt-provider','Open '+title,id)).join('');
    const art=Object.entries(mediaTypes).map(([kind,type])=>
      btn('siteTool','',cover(kind)+'<span><b>'+type.title+'</b><small>'+type.subtitle+'</small></span>'+icon('right',16),
        'bt-art','Open Gemini '+type.title,'google/'+type.route)).join('');
    const cards=quickTools.map(path=>{
      const t=split(path);
      return btn('siteTool','',logo(t.id,21)+'<span class="ell">'+name(t)+'</span>'+icon('right',14),'bt-tool','',path);
    }).join('');
    return `<div class="bt-home" id="browserHome"><div class="bt-start">
       <div class="bt-heading">${libraryIcon('gambit',46)}<h1>Nyquest Maxwell Browser</h1></div>
       <div class="bt-search">${icon('search',20)}<input id="browserSearch" aria-label="Search supported apps and tools"
         placeholder="Search tools or enter a supported site address" autocomplete="off" maxlength="150" spellcheck="false"><kbd>Ctrl L</kbd></div>
       <div id="browserMessage" role="status" hidden></div>
       <div id="btResults" hidden></div>
       <div id="btPicks">
         <div class="bt-quick">${quick}</div>
         <div class="bt-label"><h3>Create with Google</h3><span>Use your Google account</span></div>
         <div class="bt-grid">${art}</div>
         <div class="bt-label"><h3>More tools</h3>${btn('siteShowAll','','Browse all '+icon('right',14),'link')}</div>
         <div class="bt-grid">${cards}</div>
       </div>
       <p class="bt-caption">${icon('shield',15)}Only supported sites open here. You choose what to share from your chat.</p>
    </div></div>`;
  }
  function results(all=false){
    const q=$('#browserSearch').value.trim().toLowerCase().replace(/^https:\/\//,'').replace(/\/$/,''), output=$('#btResults');
    output.hidden=!all&&!q;
    $('#btPicks').hidden=!output.hidden;
    if(output.hidden)return;
    const matches=tools.filter(r=>q.split(/\s+/).every(w=>r.words.includes(w)));
    const score=r=>r.address===q||r.title.toLowerCase()===q?0:r.title.toLowerCase().startsWith(q)||(!r.t.route&&r.address.startsWith(q))?1:2;
    matches.sort((a,b)=>score(a)-score(b)||a.title.localeCompare(b.title));
    output.innerHTML=`<div class="bt-label"><h3>${matches.length} supported ${matches.length===1?'page':'pages'}</h3>${btn('siteReset','','Clear','link')}</div>`+
      (matches.map(r=>{
        const feature=q&&r.features.find(f=>f.title.toLowerCase().includes(q));
        return btn('siteTool','',logo(r.t.id,22)+'<span><b>'+esc(r.title)+'</b><small>'+
          esc(feature?feature.title:r.address)+'</small></span>'+icon('right'),'bt-result','',r.path);
      }).join('')||'<p>No matching tools. Try “music”, “Claude” or “images”.</p>');
  }
  async function newTab(){
    await enter();
    await command('close');
    await Promise.all([list(),directory()]);
    root.classList.remove('bt-loading');
    webId='start';page=null;clearUntil=0;
    root.innerHTML=strip()+homeBody();
    bindStrip();
    const input=$('#browserSearch');
    input.oninput=()=>results();
    input.onkeydown=e=>{
      if(e.key==='Enter'&&!e.isComposing){e.preventDefault();$('#btResults:not([hidden]) button.bt-result')?.click();}
      if(e.key==='ArrowDown')$('#btResults:not([hidden]) button.bt-result')?.focus();
    };
    input.focus();
  }
  function controls(){
    const google=page.id==='google'&&!['membership','apikey'].includes(page.route);
    return `<div class="bt-controls">
      ${mini('siteBack','left','Back · Alt Left')+mini('siteForward','right','Forward · Alt Right')+mini('siteReload','sync','Reload · Ctrl R')+mini('siteHome','home','Go to the tool’s start page')}
      ${btn('siteNew','',icon('globe',16)+'<small id="btHost" class="ell"></small><span id="btState" class="ell"></span>'+icon('search',15),'bt-address','Find another app or tool · Ctrl L')}
      ${google?btn('allowSave','export','<span>Allow one download</span>','bt-download','Allow one media download from Google for 60 seconds'):''}
      ${mini('siteExternal','external','Open the tool’s start page in your default browser')+mini('siteClear','trash','Clear sign-in and close all tabs for this provider')}
      <div class="bt-divider"></div>
      ${btn('sitePanel','panel','Project','bt-panel-button','Show or hide the chat and project panel')}
      ${btn('siteReply','plus','Add reply','primary')}
      <div id="browserMessage" role="status" hidden></div>
    </div>`;
  }
  function statusLine(){
    if(!page)return;
    const host=$('#btHost');
    if(!host)return;
    host.textContent=page.host||'Connecting…';
    host.title=page.host;
    const message=$('#btState');
    message.textContent=page.error|| (page.loading?'Loading…':'');
    message.title=page.error||'';
    message.classList.toggle('warn',!!page.error);
    for(const [op,allowed] of [['siteBack',page.canBack],['siteForward',page.canForward]])root.querySelector('[data-do='+op+']').disabled=!allowed;
    const reload=root.querySelector('[data-do=siteReload]');
    reload.innerHTML=page.loading?icon('close'):icon('sync');
    reload.title=page.loading?'Stop loading':'Reload · Ctrl R';
    reload.setAttribute('aria-label',reload.title);
    const download=root.querySelector('[data-do=allowSave]');
    if(download)download.disabled=!!page.loading||!page.host||['accounts.google.com','one.google.com'].includes(page.host);
    root.classList.toggle('bt-loading',!!page.loading);
  }
  function showPanel(){
    const panel=$('#browserDesk'), s=data();
    panel.hidden=!expanded;
    root.querySelector('[data-do=sitePanel]').setAttribute('aria-pressed',String(expanded));
    if(!expanded)return;
    const c=state.chat;
    const section=(mode,title)=>btn('siteMode','',title,s.mode===mode?'selected':'','',mode);
    const heading=`<div class="bt-project">
      <div class="bt-project-icon">${icon(state.project||c.folder?'folder':'chat',19)}</div>
      <div><b class="ell">${esc(state.project?.name||leaf(c.folder||'')||'Current chat')}</b><small class="ell">${esc(c.title)}</small></div>
      ${mini('sitePanel','left','Hide project panel')}</div>
      <div class="bt-switch">${section('prompt','Prompt')+section('handoff','Handoff')+section('reply','Reply')}</div>`;
    let body;
    if(s.mode==='reply'){
      body=`<label>Your request<textarea id="manualQ" maxlength="32000" rows="4"></textarea></label>
        <label>Reply or result<textarea id="manualA" rows="7" maxlength="100000" placeholder="Paste the reply or note the file you saved."></textarea></label>
        ${btn('siteRecord','check','Add to chat','primary')}
        <p>Saved as a reply from ${esc(page.id==='google'?'Google':providers[page.id])}. Future handoffs can include this text.</p>`;
    }else if(s.mode==='handoff'){
      body=`<label>Handoff preview<textarea id="btPacket" readonly rows="13"></textarea></label>
        ${btn('siteCopy','copy','Copy handoff','primary')}
        <p id="btNotice">Review the prompt, history, project brief and file excerpts before pasting.</p>`;
    }else{
      body=`<div class="bt-label"><label for="btDraft">Prompt</label>${btn('siteRefreshDraft','sync','Use chat draft','link')}</div>
        <textarea id="btDraft" rows="7" maxlength="32000" placeholder="Describe what you want to make or ask…"></textarea>
        ${btn('siteCopyPrompt','copy','Copy prompt','primary')}
        <p>Paste into the page with <kbd>Ctrl V</kbd> and submit there. Your chat stays private until you share it.</p>
        ${s.feature?.hint?'<div class="bt-guide"><b>'+esc(s.feature.title)+'</b><p>'+esc(s.feature.hint)+'</p></div>':''}`;
    }
    panel.innerHTML=heading+'<div class="bt-edit">'+body+'</div>'+
      `<div class="bt-account"><div>${logo(page.id,18)} ${esc(page.id==='google'?'Google account':providers[page.id])}</div>
       <p>Sign in on the page. If sign-in is blocked, open this tool in your default browser.</p>
       ${btn('siteExternal','external','Open in browser','link')}</div>`;
    const prompt=$('#btDraft')||$('#manualQ');
    if(prompt){
      prompt.value=s.prompt;
      prompt.oninput=()=>{s.prompt=prompt.value;s.edited=true;};
    }
    if(s.mode==='reply'){
      const reply=$('#manualA');
      reply.value=s.reply;
      reply.oninput=()=>{s.reply=reply.value;};
      reply.focus();
    }
    if(s.mode==='handoff'){
      const preview=$('#btPacket'), copy=panel.querySelector('[data-do=siteCopy]');
      copy.disabled=true;
      call('preview',{text:s.prompt}).then(p=>{
        if(!preview.isConnected)return;
        preview.value=p.prompt;
        copy.disabled=!p.prompt;
        if(p.compacted||p.skipped)$('#btNotice').textContent='Some older turns were shortened or skipped. Review the preview before pasting.';
        if(!p.prompt)preview.placeholder='Add a prompt, notes or chat history first.';
      }).catch(e=>{preview.placeholder=e.message;});
    }
  }

  function layout(){
    if(!page)return;
    const desk=$('#browserDesk');
    const top=Math.round($('.bt-controls').getBoundingClientRect().bottom);
    const left=expanded?desk.offsetWidth:0;
    return command('layout',page.id,{top,left});
  }
  async function open(id,route,feature,prompt,fresh=false){
    if(!Object.hasOwn(providers,id))throw Error('Unknown provider.');
    await enter();
    // Select an existing destination without navigating away from its work.
    try{
      await command(fresh?'fresh':'open',id,route);
      const active=await list();
      const tab=active && tabs.find(t=>key(t)===key(active));
      if(!tab)throw Error('Tab is no longer available.');
      page=tab;last=key(page);webId=id;clearUntil=0;
      const s=data();
      if(feature)s.feature=feature;
      if(typeof prompt==='string'){
        s.prompt=prompt;s.edited=true;s.mode='prompt';expanded=true;
      }else if(!s.edited&&s.source!==box.value){
        s.prompt=box.value;s.source=box.value;
      }
      root.innerHTML=strip()+controls()+'<div id="browserDesk" aria-label="Project and chat"></div>';
      bindStrip();
      statusLine();
      showPanel();
      await layout();
    }catch(error){
      if(!page)await newTab();
      throw error;
    }
  }
  function select(path){
    const t=split(path);
    return open(t.id,t.route);
  }
  function resume(){
    const t=tabs.find(p=>key(p)===last)||tabs.at(-1);
    return t?open(t.id,t.route):newTab();
  }
  async function drop(path){
    const i=tabs.findIndex(t=>key(t)===path);
    if(i<0)return;
    const closing=tabs[i], current=page&&key(page)===path;
    await command('drop',closing.id,closing.route);
    for(const drafts of scratchByChat.values())drafts.delete(path);
    await list();
    if(!page||current){
      const next=tabs[Math.min(i,tabs.length-1)];
      if(current&&next)return open(next.id,next.route);
      return newTab();
    }
    $('.bt-strip').outerHTML=strip();
    bindStrip();
  }
  async function clear(){
    const {id}=page;
    const label=id==='google'?'Google':providers[id];
    if(Date.now()>clearUntil){
      clearUntil=Date.now()+6500;
      feedback('Click trash again to close all '+label+' tabs and clear their sign-in and local site data.');
      return;
    }
    try{await command('clear',id);}
    finally{
      for(const drafts of scratchByChat.values()){
        for(const path of drafts.keys())if(path.startsWith(id+'/'))drafts.delete(path);
      }
      await newTab();
    }
    feedback(label+' site data cleared.');
  }
  async function record(){
    if(threadId!==state.chat.uuid)throw Error('Return to the original chat first.');
    const s=data();
    const next=await call('manual',{text:s.prompt,reply:s.reply,site:page.id});
    scratch.delete(key(page));
    await leave();
    draw(next,true);
    say('Reply added to this chat.');
  }
  async function toggle(mode){
    expanded=mode?true:!expanded;
    if(mode)data().mode=mode;
    showPanel();
    await layout();
  }
  async function dispatch(op,arg){
    switch(op){
      case 'sites':return resume();
      case 'browser':return open(arg,'');
      case 'openChatGPT':return open('chatgpt');
      case 'siteNew':return newTab();
      case 'siteCancel':return tabs.length?resume():leave();
      case 'siteClose':return leave();
      case 'siteReset':$('#browserSearch').value='';results();$('#browserSearch').focus();return;
      case 'siteShowAll':results(true);$('#browserSearch').focus();return;
      case 'siteTab':return select(arg);
      case 'siteDrop':return drop(arg);
      case 'siteTool':{
        const entry=tools.find(t=>t.path===arg);
        if(!entry)throw Error('Page unavailable.');
        const q=$('#browserSearch').value.trim().toLowerCase();
        const f=q?entry.features.find(f=>f.title.toLowerCase().includes(q)):undefined;
        return open(entry.t.id,entry.t.route,f);
      }
      case 'siteNext':case 'sitePrev':{
        if(!tabs.length)return;
        const i=page?tabs.findIndex(t=>key(t)===key(page)):(op==='siteNext'?-1:0);
        return select(key(tabs[(i+(op==='siteNext'?1:-1)+tabs.length)%tabs.length]));
      }
    }
    if(!page)return;
    const {id,route}=page;
    if(op!=='siteClear')clearUntil=0;
    switch(op){
      case 'siteFresh':return open(id,undefined,undefined,undefined,true);
      case 'siteBack':return command('back',id,route);
      case 'siteForward':return command('forward',id,route);
      case 'siteReload':return command(page.loading?'stop':'reload',id,route);
      case 'siteForceReload':return command('reload',id,route);
      case 'siteHome':return command('home',id,route);
      case 'siteExternal':return command('external',id,page.chatNumber||route.startsWith('project-')?'':route);
      case 'siteClear':return clear();
      case 'sitePanel':return toggle();
      case 'siteMode':return toggle(arg);
      case 'siteReply':return toggle('reply');
      case 'siteRecord':return record();
      case 'siteRefreshDraft':{
        if(!box.value.trim())throw Error('The chat draft is empty.');
        const s=data();
        s.prompt=s.source=box.value;
        s.edited=false;
        showPanel();
        return;
      }
      case 'siteCopyPrompt':case 'siteCopy':{
        const value=op==='siteCopyPrompt'?data().prompt:$('#btPacket').value;
        if(!value.trim())throw Error('Add a prompt first.');
        await call('copy',value);
        feedback('Copied. Paste into the page with Ctrl V.');
        return;
      }
      case 'allowSave':
        await command('allowSave',id);
        feedback('Choose Download on the Google page within 60 seconds, then confirm Save As.');
        return;
    }
  }
  window.relay.onSite(event=>{
    if(!page||key(page)!==key(event))return;
    Object.assign(page,event);
    statusLine();
  });
  const shortcuts={new:'siteNew',fresh:'siteFresh',location:'siteNew',next:'siteNext',prev:'sitePrev',back:'siteBack',forward:'siteForward',
    reload:'siteForceReload',exit:'siteClose',drop:'siteDrop'};
  function shortcut(action){
    if(!webId||webId==='generation'||!Object.hasOwn(shortcuts,action))return;
    if(action==='drop'&&!page)return invoke('siteCancel');
    invoke(shortcuts[action],page?key(page):'');
  }
  window.relay.onBrowserShortcut(shortcut);
  document.addEventListener('keydown',event=>{
    // The chat shortcut can finish opening Browser between listeners on the
    // same native keydown. Do not consume its already-handled event twice.
    if(event.defaultPrevented||!webId||webId==='generation'||event.isComposing)return;
    const k=event.key.toLowerCase();
    const action=event.ctrlKey&&event.shiftKey&&k==='b'?'exit'
      :event.ctrlKey&&k==='tab'?(event.shiftKey?'prev':'next')
      :event.ctrlKey&&!event.altKey&&!event.shiftKey?({l:'location',t:'new',n:'fresh',w:'drop',r:'reload'})[k]
      :event.altKey?({arrowleft:'back',arrowright:'forward'})[k]:null;
    if(action){event.preventDefault();shortcut(action);}
    else if(k==='escape'&&!page){event.preventDefault();invoke($('#browserSearch')?.value?'siteReset':'siteCancel');}
  });
  window.addEventListener('resize',()=>{if(page)layout().catch(()=>{});});
  return {open:(...args)=>enqueue(()=>open(...args)),action:(op,arg)=>enqueue(()=>dispatch(op,arg))};
})();
