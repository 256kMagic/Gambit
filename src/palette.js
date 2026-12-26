'use strict';
// Ctrl+K: one search box over actions, chats, assistants, models, settings
// and projects (0.37). Every result runs through the normal action handler,
// so the rules for a running reply apply here too. Since 0.49 matching is
// fuzzy (src/fuzzy.js): prefixes, one or two typos, ranked by relevance.
const paletteUI=(()=>{
  let items=[], index=0, ticket=0, found=[];
  const ACTIONS=[
    ['new','plus','New chat','start conversation'],['newTemporary','clock','New temporary chat','incognito private not saved throwaway ctrl shift n'],['shortcuts','info','Keyboard shortcuts','keys hotkeys help ctrl /'],['files','folder','Open files','viewer read document pdf word excel'],
    ['projects','folders','Projects','library brief'],['compareNew','compare','Compare assistants','branches side by side'],
    ['swarm','swarm','Swarm','team parallel workers'],['swarm','swarm','Swarm · Ask the room','team parallel compare answers','ask'],
    ['swarm','swarm','Swarm · Code on branches','team parallel git worktree coding','code'],['swarm','swarm','Swarm · Build + Review','team build reviewer','review'],
    ['swarm','swarm','Swarm · Deep research','team parallel research report','research'],['inbox','inbox','Inbox','approvals finished replies'],
    ['schedules','clock','Scheduled tasks','timer recurring'],['usage','usage','Usage','limits quota tokens'],
    ['spending','usage','Spending','cost money budget dollars'],['prefs','settings','Settings','preferences options'],
    ['themes','theme','Themes','appearance colours dark light'],['telegram','chat','Telegram','phone approvals tasks bot'],
    ['updates','sync','Updates','new version install'],['connect','plug','Connections','api keys sign in install'],
    ['extensions','box','Plugins & MCP','tools skills servers'],['sites','globe','Browser','websites chatgpt claude gemini'],['browserOpen','globe','Open web browser','web internet address url website search private tab'],['powershell','terminal','Open PowerShell','console shell command prompt cmd terminal'],
    ['library','grid','Tool library','native tools'],['studio','spark','Create','media image video music'],
    ['import','import','Import chat','export transcript'],['diagnostics','info','Diagnostics','logs errors'],['liveChecks','check','Live checks','1.0 verify test manual'],['gather','import','Bring everything into Maxwell','import all assistants history sessions claude code codex grok antigravity opencode chatgpt gemini migrate move shortcuts'],['maxwellShared','note','Edit shared context (MAXWELL.md)','all assistants instructions memory context'],['sharedReview','eye','Review shared context (MAXWELL.md)','approve shared instructions all assistants'],['maxwellFolder','folder','Open the Maxwell folder','root documents projects chats'],
    ['whatsNew','book',"What’s new",'release notes changes'],['guide','book','How handoffs work','help guide'],
    ['search','search','Search messages','find text in chats'],['voice','mic','Voice input','dictation speech microphone talk speak'],
    ['find','search','Find in this chat','ctrl f search text conversation highlight'],['prompts','note','Saved prompts','slash commands templates snippets reuse'],
    ['promptNew','plus','New saved prompt','slash command template snippet'],['zoomIn','plus','Zoom in','bigger larger text size ctrl plus'],
    ['zoomOut','search','Zoom out','smaller text size ctrl minus'],['zoomReset','search','Reset zoom','100% actual size ctrl 0'],
    ['quit','close','Quit Maxwell','exit close stop tray notification area ctrl q']];
  const CHAT_ACTIONS=c=>[
    ...(c.folder?[['worktree','branch','Work on a branch','git worktree merge'],['edits','shield','Change access','permissions read edit full check']]:[]),
    ...(c.folder?[['memory','book','Project memory','remember notes facts conventions folder']]:[]),
    ...(agents.includes(c.id)?[['agentOptions','spark','Assistant options','plan mode web search subagents memory']]:[]),
    // Each assistant option on its own (0.85), and what the assistant can do here.
    ...(AGENT_OPTIONS[c.id]||[]).map(k=>['optionToggle','spark',metalabel(c.id)+' · '+(c.agentOptions?.[k]?'Turn off ':'Turn on ')+OPTION_TEXT[k][0],'assistant option '+k+' '+OPTION_TEXT[k][1],k]),
    ['abilities','info','What '+metalabel(c.id)+' can do here','features abilities help native options where find',c.id],
    ...(agents.includes(c.id)&&c.folder?[['chatFolderAdd','folder','Add an extra folder','another repository folder add-dir second project']]:[]),
    ...(c.id==='codex'&&c.folder?[['codexReview','eye','Codex review','review changes diff commit branch findings']]:[]),
    ...(c.id==='codex'&&c.folder?[['cloudChanges','import','Bring Codex Cloud changes here','cloud task diff apply pull changes']]:[]),
    ...(c.id==='claude'?[['claudeCloud','up','Claude cloud session','cloud remote send environment teleport']]:[]),
    ...(c.temporary?[['keepChat','check','Keep this temporary chat','save temporary']]:[]),
    c.archived?['unarchiveChat','box','Unarchive this chat','restore chat list','{uuid}']:['archiveChat','box','Archive this chat','hide move out of list','{uuid}'],
    ['folder','folder','Choose project folder','link folder'],['preview','eye','Preview handoff','context tokens'],
    ...(c.turns.length>=4?[['compactChat','sync','Summarize earlier turns','compact summary','{uuid}']]:[]),
    ...(agents.includes(c.id)?[['terminal','terminal','Open terminal','cli interactive']]:[]),
    ...(state.previews?.length?[['previewShot','image','Attach preview screenshot','screenshot picture localhost dev server'],['previewReload','sync','Reload preview','refresh localhost dev server']]:[]),
    ...localLinks(c.turns.slice(-3).map(t=>(t.answer||'')+'\n'+(t.check?.output||'')).join('\n')).map(u=>['previewOpen','eye','Preview '+linkHost(u),'localhost dev server local site',u])];
  const SETTINGS=[['threshold','Usage warning','threshold percent'],['fallback0','Continue on another assistant','fallback limit switch'],
    ['apiProjectTools','API project tools','files api assistants'],['localContext','Local model context window','ollama tokens'],
    ['contextCap','Handoff context limit','characters'],['notifications','Notifications','windows toast'],
    ['checkpoints','Undo snapshots','review undo'],['nativeSessions','Continue assistant sessions','resume cache'],
    ['reviewCommands','Project command reviews','approve commands'],
    ['closeToTray','Keep running in the notification area','tray background close minimize system quit exit'],['startWithWindows','Start with Windows','startup login boot sign in'],
    ['quickKey','Global shortcut Ctrl + Alt + M','hotkey quick ask anywhere']];
  function all(){
    const c=state.chat,list=[];
    for(const [op,ico,label,words,arg] of [...ACTIONS,...CHAT_ACTIONS(c)])list.push({group:'Actions',ico,label,words,op,arg:arg==='{uuid}'?c.uuid:arg||''});
    for(const p of state.prompts||[])list.push({group:'Saved prompts',ico:'note',label:'/'+p.name,words:'prompt '+p.text.slice(0,200),op:'promptUse',arg:p.id,hint:'Insert in the message box'});
    for(const t of state.list.filter(t=>!t.temporary).sort((a,b)=>b.updated-a.updated))
      list.push({group:'Chats',ico:t.running?'sync':t.archived?'box':'chat',label:t.title,words:metalabel(t.id)+(t.archived?' archived':''),op:'open',arg:t.uuid,hint:metalabel(t.id)+(t.archived?' · archived':'')+(t.running?' · working':t.unread?' · new reply':'')});
    for(const id of assistantList())if(id!==c.id)
      list.push({group:'Assistants',ico:'hand',label:(state.running?'New chat with ':'Switch to ')+metalabel(id),words:'assistant provider '+id,op:'switch',arg:id});
    for(const m of state.connections[c.id]?.choices||[])
      list.push({group:'Models',ico:'spark',label:'Model · '+(m.label||m.id),words:'model '+m.id+' '+metalabel(c.id),model:m.id,hint:metalabel(c.id)+(activeChoice(c.id)?.id===m.id?' · current':'')});
    for(const [focus,label,words] of SETTINGS)list.push({group:'Settings',ico:'settings',label:'Settings · '+label,words,op:'prefs',focus});
    for(const p of state.quickProjects||[])list.push({group:'Projects',ico:p.pinned?'pin':'folder',label:p.name,words:'project',op:'openProjectQuick',arg:p.key});
    return list;
  }
  // Every word must match, allowing prefixes and typos. A label that starts
  // with the first word, and actions, rank a little higher.
  const weight=(item,words)=>(item.label.toLowerCase().startsWith(words[0])?1.5:1)*(item.group==='Actions'?1.2:1);
  function filter(query){
    if(!fuzzy.words(query).length){
      const recent=all().filter(i=>i.group==='Chats').slice(0,6);
      return [...recent,...all().filter(i=>i.group==='Actions').slice(0,10)];
    }
    return fuzzy.rank(all(),query,{fields:['label','words','group'],boost:{label:3,group:0.5},weight});
  }
  function row(i,n){
    return '<button type="button" role="option" id="pal'+n+'" class="palRow'+(n===index?' selected':'')+'" data-do="paletteGo" data-arg="'+n+'" aria-selected="'+(n===index)+'">'+
      icon(i.ico,16)+'<span class="ell">'+esc(i.label)+'</span>'+(i.hint?'<small class="ell">'+esc(i.hint)+'</small>':'')+'<small class="palGroup">'+esc(i.group)+'</small></button>';
  }
  function render(){
    const list=$('#paletteList');
    if(!list)return;
    const shown=[...items,...found];
    list.innerHTML=shown.length?shown.map(row).join(''):'<p class="hint">No matches. Press Enter to search message text.</p>';
    $('#palette').setAttribute('aria-activedescendant',shown.length?'pal'+index:'');
    $('#pal'+index)?.scrollIntoView({block:'nearest'});
  }
  // Message text, pinned notes and project memory live in the main process. Search them after a pause.
  const FOUND={memory:'Project memory',notes:'Pinned notes'};
  let timer=0;
  function update(){
    const query=$('#palette').value;
    items=filter(query);found=[];index=0;render();
    clearTimeout(timer);
    if(query.trim().length<3)return;
    const mine=++ticket;
    timer=setTimeout(async()=>{
      try{
        const list=await call('search',{text:query});
        if(mine!==ticket||!$('#palette'))return;
        const known=new Set(items.filter(i=>i.op==='open').map(i=>i.arg));
        found=list.filter(x=>x.kind==='memory'||!known.has(x.uuid)).slice(0,10).map(x=>({group:FOUND[x.kind]||'In messages',ico:x.kind==='memory'?'book':x.kind==='notes'?'pin':'search',
          label:x.title,hint:x.snippet,op:'match',arg:x.uuid+'/'+x.index,memory:x.kind==='memory'}));
        render();
      }catch{}
    },250);
  }
  function open(){
    modal('Search and commands','<input id="palette" autofocus maxlength="200" autocomplete="off" spellcheck="false" role="combobox" aria-controls="paletteList" aria-expanded="true" placeholder="Search chats, actions, assistants, models and settings"><div id="paletteList" class="palList" role="listbox"></div>',
      '<small class="hint">↑ ↓ to move · Enter to open · Esc to close</small>');
    dlg.classList.add('palette');
    const input=$('#palette');
    input.oninput=update;
    input.onkeydown=e=>{
      const total=items.length+found.length;
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(total){index=(index+(e.key==='ArrowDown'?1:-1)+total)%total;render();}}
      else if(e.key==='Enter'&&!e.isComposing){e.preventDefault();if(total)go(index);else if(input.value.trim())invoke('search').then(()=>{const s=$('#search');if(s){s.value=input.value;s.dispatchEvent(new Event('input'));}});}
    };
    update();
  }
  async function go(n){
    const i=[...items,...found][Number(n)];
    if(!i)return;
    closeDialog(false);
    if(i.model){
      const id=state.chat.id,choice=state.connections[id].choices.find(m=>m.id===i.model);
      const effort=choice?.efforts?.includes(state.configs[id].effort)?state.configs[id].effort:'';
      const next=await call('selection',{id,model:i.model,effort,uuid:state.chat.uuid});
      state=next;drawSelectors();box.focus();
      return say('Model set to '+(choice?.label||i.model)+' for '+metalabel(id));
    }
    await invoke(i.op,i.arg);
    if(i.memory)await invoke('memory');
    if(i.focus){const f=$('#'+i.focus);if(f){f.focus();f.scrollIntoView({block:'center'});}}
  }
  return {open,go,filter};
})();
