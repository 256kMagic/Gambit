'use strict';
// The right panel (0.84) has two tabs. Chats lists every conversation with the
// mark of where it came from (made in Maxwell, or brought in from Claude Code,
// Codex, ChatGPT and the rest), sorted by recent, name, source or project, with
// a filter; a click switches to it. Assistants holds the assistant list and the
// chat's shared context, as before. The tab, sort and folded groups are remembered.
// Select (0.87) picks several chats, a whole group or everything the filter
// shows, and deletes them with one confirmation.
// Archive (0.89) moves chats into a folded Archived group at the end, out of the
// way but still searchable; Unarchive brings them back.
const chatPanel=(()=>{
  const key='maxwell.panel.v1';
  let saved={};
  try{saved=JSON.parse(localStorage.getItem(key))||{};}catch{}
  const SORTS=[['recent','clock','Recent'],['name','chat','Name'],['source','import','Source'],['project','folder','Project']];
  let tab=saved.tab==='assistants'?'assistants':'chats';
  let sort=SORTS.some(s=>s[0]===saved.sort)?saved.sort:'recent';
  const folded=new Set(Array.isArray(saved.folded)?saved.folded.filter(x=>typeof x==='string').slice(0,100):[]);
  let filter='', picking=false, openArchived=saved.openArchived===true;
  const ARCHIVED='archived';
  const shut=key=>key===ARCHIVED?!openArchived:folded.has(key);
  const picked=new Set();
  const store=()=>{try{localStorage.setItem(key,JSON.stringify({tab,sort,folded:[...folded],openArchived}));}catch{}};
  const HERE='Made in Maxwell';
  const day=86400000;
  const when=t=>{
    const d=new Date(t),now=new Date();
    return d.toDateString()===now.toDateString()?d.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}):
      d.toLocaleDateString([],{month:'short',day:'numeric',...(d.getFullYear()!==now.getFullYear()&&{year:'numeric'})});
  };
  const words=t=>(t.title+' '+(t.source||HERE)+' '+metalabel(t.id)+' '+(t.place||'')).toLowerCase();
  function row(t){
    const [status,label]=activity(t),active=t.uuid===state.chat.uuid,on=picked.has(t.uuid);
    const meta=[t.source?'From '+t.source+(t.mark!==t.id?' · on '+metalabel(t.id):''):metalabel(t.id),t.place,when(t.updated)].filter(Boolean).join(' · ');
    return '<button type="button" data-do="'+(picking?'panelPickOne':'open')+'" data-arg="'+esc(t.uuid)+'" data-find="'+esc(words(t))+'" title="'+esc(t.title+' · '+meta)+'" aria-label="'+esc(t.title+' · '+meta)+
      '"'+(picking?' aria-pressed="'+on+'"':' aria-current="'+active+'"')+' class="chat-entry panel-chat '+status+(active&&!picking?' selected':'')+(on?' picked':'')+'">'+
      (picking?'<span class="panelCheck" aria-hidden="true">'+(on?icon('check',12):'')+'</span>':'')+
      '<span class="panel-mark">'+logo(t.mark||t.id,20)+(t.source?'<i class="panel-from" title="Brought in">'+icon('import',9)+'</i>':'')+'</span>'+
      '<span class="tab-label"><b class="ell">'+(t.starred?icon('star',12)+' ':'')+esc(t.title)+'</b><small class="ell">'+esc(meta)+'</small></span>'+
      (status?'<span class="tab-state">'+esc(label)+'</span>':'')+'</button>';
  }
  // Groups for the chosen sort, each [name, mark, chats], newest first inside.
  function groups(list){
    const recent=(a,b)=>b.updated-a.updated;
    if(sort==='name')return [['All chats','',list.slice().sort((a,b)=>a.title.localeCompare(b.title,undefined,{sensitivity:'base',numeric:true}))]];
    const by=(name,mark)=>{const m=new Map();for(const t of list){const k=name(t);if(!m.has(k))m.set(k,[k,mark(t),[]]);m.get(k)[2].push(t);}return [...m.values()];};
    if(sort==='source'){
      const g=by(t=>t.source||HERE,t=>t.source?t.mark:'gambit');
      for(const x of g)x[2].sort(recent);
      return g.sort((a,b)=>(a[0]===HERE?-1:b[0]===HERE?1:b[2].length-a[2].length||a[0].localeCompare(b[0])));
    }
    if(sort==='project'){
      const g=by(t=>t.place||'No project folder',()=>'');
      for(const x of g)x[2].sort(recent);
      return g.sort((a,b)=>a[0]==='No project folder'?1:b[0]==='No project folder'?-1:b[2][0].updated-a[2][0].updated);
    }
    const now=Date.now(),start=new Date();start.setHours(0,0,0,0);
    const starred=list.filter(t=>t.starred).sort(recent),rest=list.filter(t=>!t.starred).sort(recent);
    return [['Starred','',starred],['Today','',rest.filter(t=>t.updated>=start.getTime())],
      ['Last 7 days','',rest.filter(t=>t.updated<start.getTime()&&t.updated>=now-7*day)],['Older','',rest.filter(t=>t.updated<now-7*day)]].filter(g=>g[2].length);
  }
  function head(){
    return '<div class="panelTabs" role="tablist">'+
      btn('panelTab','chat','Chats <small>'+state.list.filter(t=>!t.archived&&!t.temporary).length+'</small>',tab==='chats'?'selected':'','Chats','chats').replace('<button','<button role="tab" aria-selected="'+(tab==='chats')+'"')+
      btn('panelTab','hand','Assistants',tab==='assistants'?'selected':'','Assistants and shared context','assistants').replace('<button','<button role="tab" aria-selected="'+(tab==='assistants')+'"')+'</div>';
  }
  function chats(){
    const list=groups(state.list.filter(t=>!t.archived&&!t.temporary)).map(g=>[...g,sort+':'+g[0]]);
    const archived=state.list.filter(t=>t.archived).sort((a,b)=>b.updated-a.updated);
    if(archived.length)list.push(['Archived','',archived,ARCHIVED]);
    const sorts='<div class="panelSorts" role="group" aria-label="Sort chats">'+SORTS.map(([id,ico,label])=>btn('panelSort',ico,label,sort===id?'selected':'','Sort by '+label.toLowerCase(),id)).join('')+'</div>';
    const body=list.map(([name,mark,items,fold])=>{
      const closed=shut(fold);
      return '<div class="panelGroup'+(fold===ARCHIVED?' panelArchived':'')+'" data-group="'+esc(name)+'" data-fold="'+esc(fold)+'">'+(list.length>1||sort!=='name'?
        (picking?'<button type="button" class="panelGroupHead" data-do="panelPickGroup" data-arg="'+esc(name)+'" title="Select or clear every chat shown in this group">'+icon('check',12)+(mark?logo(mark,15):''):
        '<button type="button" class="panelGroupHead" data-do="panelFold" data-arg="'+esc(fold)+'" aria-expanded="'+!closed+'">'+icon(closed?'right':'down',12)+(mark?logo(mark,15):''))+
        '<span class="ell">'+esc(name)+'</span><small>'+items.length+'</small></button>':'')+
        '<div class="panelRows"'+(closed&&!picking?' hidden':'')+'>'+items.map(row).join('')+'</div></div>';
    }).join('');
    for(const u of [...picked])if(!state.list.some(t=>t.uuid===u))picked.delete(u);
    const bar=picking?'<div class="panelPickBar" role="toolbar" aria-label="Selected chats"><span id="panelPicked" role="status">'+picked.size+' selected</span>'+
      btn('panelPickAll','check','All shown','link','Select every chat the filter shows')+btn('panelPickNone','close','None','link','Clear the selection')+
      (picked.size&&[...picked].every(u=>state.list.find(t=>t.uuid===u)?.archived)?btn('panelArchive','box','Unarchive','link','Put the selected chats back in your chat list','off'):btn('panelArchive','box','Archive','link','Move the selected chats into Archived','on'))+
      btn('panelDelete','trash','Delete…','danger','Delete the selected chats from Maxwell')+'</div>':'';
    return '<section class="panelChats"><div class="panelFilterRow"><input id="chatFilter" type="search" placeholder="Filter chats" aria-label="Filter chats" value="'+esc(filter)+'" spellcheck="false">'+
      btn('panelPick',picking?'close':'check',picking?'Done':'Select',picking?'selected':'',picking?'Stop selecting':'Select several chats to archive or delete')+'</div>'+sorts+bar+
      '<div id="panelChats">'+(body||'<p class="panelEmpty">No chats yet.</p>')+'</div>'+
      btn('gather','import','Bring everything in','link','Bring your other assistants\' chats into Maxwell')+'</section>';
  }
  // Filtering hides rows in place, so typing never redraws the panel.
  function applyFilter(){
    const q=filter.trim().toLowerCase(),box=document.getElementById('panelChats');
    if(!box)return;
    for(const b of box.querySelectorAll('.panel-chat'))b.hidden=!!q&&!b.dataset.find.includes(q);
    for(const g of box.querySelectorAll('.panelGroup')){
      const rows=g.querySelector('.panelRows');
      if(q&&rows)rows.hidden=false;
      else if(rows)rows.hidden=!picking&&shut(g.dataset.fold);
      g.hidden=!!q&&!g.querySelector('.panel-chat:not([hidden])');
      const count=g.querySelector('.panelGroupHead small');
      if(count)count.textContent=g.querySelectorAll('.panel-chat:not([hidden])').length;
    }
  }
  document.addEventListener('input',e=>{if(e.target?.id==='chatFilter'){filter=e.target.value.slice(0,120);applyFilter();}});
  // Draws the tab row and, on Chats, the list; keeps the list's scroll and the filter's focus.
  function render(assistants){
    const panel=document.getElementById('inspector');
    const scroll=document.getElementById('panelChats')?.scrollTop||0;
    const typing=document.activeElement?.id==='chatFilter'?[document.activeElement.selectionStart,document.activeElement.selectionEnd]:null;
    panel.innerHTML=head()+(tab==='chats'?chats():assistants());
    panel.classList.toggle('chatsTab',tab==='chats');
    if(tab!=='chats')return;
    applyFilter();
    const box=document.getElementById('panelChats');
    box.scrollTop=scroll;
    if(typing){const i=document.getElementById('chatFilter');i.focus({preventScroll:true});i.setSelectionRange(...typing);}
  }
  // Rows the filter shows, optionally inside one group.
  const shown=group=>Array.from(document.querySelectorAll('#panelChats .panelGroup'+(group?'[data-group="'+CSS.escape(group)+'"]':'')+' .panel-chat:not([hidden])'),b=>b.dataset.arg);
  async function remove(){
    const uuids=[...picked],list=state.list.filter(t=>picked.has(t.uuid));
    const brought=list.filter(t=>t.source).length,running=list.filter(t=>t.running).length;
    const n=(c,w)=>c+' '+w+(c===1?'':'s');
    modal('Delete '+esc(n(uuids.length,'chat'))+' from Maxwell?','<p>Their transcripts, drafts, notes and snapshots are removed from Maxwell. Project files, the assistants\' own history and usage counts stay as they are.</p>'+
      (brought?'<p>'+esc(n(brought,'chat'))+' brought in from other assistants will not be brought in again.</p>':'')+
      (running?'<p><small>'+esc(n(running,'chat'))+' still running '+(running===1?'is':'are')+' kept.</small></p>':'')+
      '<ul class="panelDeleteList">'+list.slice(0,12).map(t=>'<li>'+esc(t.title)+'</li>').join('')+(list.length>12?'<li>and '+(list.length-12)+' more</li>':'')+'</ul>',
      btn('dismiss','','Cancel','outline')+btn('panelDeleteNow','trash','Delete '+esc(n(uuids.length,'chat')),'danger'));
  }
  async function removeNow(){
    const r=await call('deleteChats',{uuids:[...picked]});
    picked.clear();picking=false;
    closeDialog(false);
    const next=await call('view');
    if(next.chat.uuid!==state.chat.uuid)draw(next,false);else chatProgress(next,{});
    say(r.removed+' chat'+(r.removed===1?'':'s')+' deleted'+(r.kept.length?' · kept: '+r.kept.join(', '):''));
  }
  // Returns false when nothing needs drawing again.
  async function act(op,arg){
    if(op==='panelPick'){picking=!picking;picked.clear();if(picking)tab='chats';if(picking&&arg&&state.list.some(t=>t.uuid===arg))picked.add(arg);return;}
    if(op==='panelPickOne'){if(picked.has(arg))picked.delete(arg);else if(state.list.some(t=>t.uuid===arg))picked.add(arg);return;}
    if(op==='panelPickGroup'||op==='panelPickAll'){
      const rows=shown(op==='panelPickGroup'?arg:'');
      const all=rows.length&&rows.every(u=>picked.has(u));
      for(const u of rows){if(all)picked.delete(u);else picked.add(u);}
      return;
    }
    if(op==='panelPickNone'){picked.clear();return;}
    if(op==='panelDelete'){if(!picked.size)throw Error('Select the chats to delete first.');await remove();return false;}
    if(op==='panelArchive'){
      if(!picked.size)throw Error('Select the chats to archive first.');
      const archived=arg!=='off',n=picked.size;
      const next=await call('archive',{uuids:[...picked],archived});
      picked.clear();picking=false;
      if(archived){openArchived=false;store();}
      chatProgress(next,{});
      say(n+' chat'+(n===1?'':'s')+(archived?' archived':' back in your chat list'));
      return false;
    }
    if(op==='panelDeleteNow'){if(!picked.size)throw Error('Select the chats to delete first.');await removeNow();return false;}
    if(op==='panelTab'&&['chats','assistants'].includes(arg))tab=arg;
    else if(op==='panelSort'&&SORTS.some(s=>s[0]===arg))sort=arg;
    else if(op==='panelFold'&&arg===ARCHIVED)openArchived=!openArchived;
    else if(op==='panelFold'){if(folded.has(arg))folded.delete(arg);else folded.add(arg);}
    store();
  }
  return {render,act,tab:()=>tab,picking:()=>picking};
})();
