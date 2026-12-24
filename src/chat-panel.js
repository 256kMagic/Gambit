'use strict';
// The right panel (0.84) has two tabs. Chats lists every conversation with the
// mark of where it came from (made in Maxwell, or brought in from Claude Code,
// Codex, ChatGPT and the rest), sorted by recent, name, source or project, with
// a filter; a click switches to it. Assistants holds the assistant list and the
// chat's shared context, as before. The tab, sort and folded groups are remembered.
const chatPanel=(()=>{
  const key='maxwell.panel.v1';
  let saved={};
  try{saved=JSON.parse(localStorage.getItem(key))||{};}catch{}
  const SORTS=[['recent','clock','Recent'],['name','chat','Name'],['source','import','Source'],['project','folder','Project']];
  let tab=saved.tab==='assistants'?'assistants':'chats';
  let sort=SORTS.some(s=>s[0]===saved.sort)?saved.sort:'recent';
  const folded=new Set(Array.isArray(saved.folded)?saved.folded.filter(x=>typeof x==='string').slice(0,100):[]);
  let filter='';
  const store=()=>{try{localStorage.setItem(key,JSON.stringify({tab,sort,folded:[...folded]}));}catch{}};
  const HERE='Made in Maxwell';
  const day=86400000;
  const when=t=>{
    const d=new Date(t),now=new Date();
    return d.toDateString()===now.toDateString()?d.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}):
      d.toLocaleDateString([],{month:'short',day:'numeric',...(d.getFullYear()!==now.getFullYear()&&{year:'numeric'})});
  };
  const words=t=>(t.title+' '+(t.source||HERE)+' '+metalabel(t.id)+' '+(t.place||'')).toLowerCase();
  function row(t){
    const [status,label]=activity(t),active=t.uuid===state.chat.uuid;
    const meta=[t.source?'From '+t.source+(t.mark!==t.id?' · on '+metalabel(t.id):''):metalabel(t.id),t.place,when(t.updated)].filter(Boolean).join(' · ');
    return '<button type="button" data-do="open" data-arg="'+esc(t.uuid)+'" data-find="'+esc(words(t))+'" title="'+esc(t.title+' · '+meta)+'" aria-label="'+esc(t.title+' · '+meta)+
      '" aria-current="'+active+'" class="chat-entry panel-chat '+status+(active?' selected':'')+'">'+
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
      btn('panelTab','chat','Chats <small>'+state.list.length+'</small>',tab==='chats'?'selected':'','Chats','chats').replace('<button','<button role="tab" aria-selected="'+(tab==='chats')+'"')+
      btn('panelTab','hand','Assistants',tab==='assistants'?'selected':'','Assistants and shared context','assistants').replace('<button','<button role="tab" aria-selected="'+(tab==='assistants')+'"')+'</div>';
  }
  function chats(){
    const list=groups(state.list);
    const sorts='<div class="panelSorts" role="group" aria-label="Sort chats">'+SORTS.map(([id,ico,label])=>btn('panelSort',ico,label,sort===id?'selected':'','Sort by '+label.toLowerCase(),id)).join('')+'</div>';
    const body=list.map(([name,mark,items])=>{
      const shut=folded.has(sort+':'+name);
      return '<div class="panelGroup" data-group="'+esc(name)+'">'+(list.length>1||sort!=='name'?
        '<button type="button" class="panelGroupHead" data-do="panelFold" data-arg="'+esc(sort+':'+name)+'" aria-expanded="'+!shut+'">'+icon(shut?'right':'down',12)+(mark?logo(mark,15):'')+
        '<span class="ell">'+esc(name)+'</span><small>'+items.length+'</small></button>':'')+
        '<div class="panelRows"'+(shut?' hidden':'')+'>'+items.map(row).join('')+'</div></div>';
    }).join('');
    return '<section class="panelChats"><input id="chatFilter" type="search" placeholder="Filter chats" aria-label="Filter chats" value="'+esc(filter)+'" spellcheck="false">'+sorts+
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
      else if(rows)rows.hidden=folded.has(sort+':'+g.dataset.group);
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
  function act(op,arg){
    if(op==='panelTab'&&['chats','assistants'].includes(arg))tab=arg;
    else if(op==='panelSort'&&SORTS.some(s=>s[0]===arg))sort=arg;
    else if(op==='panelFold'){if(folded.has(arg))folded.delete(arg);else folded.add(arg);}
    store();
  }
  return {render,act,tab:()=>tab};
})();
