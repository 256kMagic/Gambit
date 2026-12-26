'use strict';
// The message box menus (0.89). Typing / at the start of the box lists Maxwell's
// own commands and your saved prompts; typing @ lists files in the chat's project
// folder and attaches the one you pick as a snapshot. Arrow keys move, Enter or
// Tab picks, Escape closes. Nothing is sent until you press Send.
// Saved prompts are managed here too (Ctrl + K → Saved prompts, or /prompts).
const composerMenu=(()=>{
  const COMMANDS=[
    ['new','New chat','Start a new chat'],['temp','Temporary chat','A chat that is deleted when you leave it'],['prompts','Saved prompts','Add, edit or delete your saved prompts'],
    ['compare','Compare assistants','Ask several assistants the same question'],['swarm','Swarm','Give one message to a team'],
    ['plan','Plan mode','Turn Plan mode on or off for this chat'],['find','Find in chat','Search this conversation · Ctrl + F'],
    ['archive','Archive this chat','Move it out of the chat list'],['help','What this assistant can do here','Features and where to find them']];
  let menu=null, items=[], index=0, token=null, ticket=0, timer=0;
  const el=()=>document.getElementById('composerMenu');
  // The / or @ word the caret is in, or null.
  function current(){
    const text=box.value, end=box.selectionStart;
    if(end!==box.selectionEnd)return null;
    const before=text.slice(0,end);
    const slash=/^\/([a-z0-9-]{0,40})$/i.exec(before);
    if(slash)return {kind:'/',query:slash[1].toLowerCase(),start:0,end};
    const at=/(?:^|\s)@([^\s@]{0,120})$/.exec(before);
    if(at)return {kind:'@',query:at[1],start:end-at[1].length-1,end};
    return null;
  }
  function close(){menu=null;items=[];token=null;const m=el();if(m)m.remove();box.removeAttribute('aria-activedescendant');box.setAttribute('aria-expanded','false');}
  function render(){
    let m=el();
    if(!items.length){
      if(token?.kind==='@'){
        if(!m){m=document.createElement('div');m.id='composerMenu';m.setAttribute('role','listbox');$('#compose').prepend(m);}
        m.innerHTML='<p class="composerEmpty">'+esc(menu==='nofolder'?'Choose a project folder for this chat to pick its files with @.':menu==='loading'?'Looking…':'No matching files in the project folder.')+'</p>';
        return;
      }
      return close();
    }
    if(!m){m=document.createElement('div');m.id='composerMenu';m.setAttribute('role','listbox');$('#compose').prepend(m);}
    m.setAttribute('aria-label',token.kind==='/'?'Commands and saved prompts':'Project files');
    m.innerHTML=items.map((it,i)=>'<div role="option" id="composerItem'+i+'" class="composerItem'+(i===index?' selected':'')+'" aria-selected="'+(i===index)+'" data-index="'+i+'">'+
      '<b>'+esc(it.label)+'</b>'+(it.hint?'<small>'+esc(it.hint)+'</small>':'')+'</div>').join('');
    box.setAttribute('aria-expanded','true');
    box.setAttribute('aria-activedescendant','composerItem'+index);
    m.querySelector('.selected')?.scrollIntoView({block:'nearest'});
  }
  function slashItems(q){
    const saved=(state.prompts||[]).map(p=>({kind:'prompt',name:p.name,label:'/'+p.name,hint:p.text.replace(/\s+/g,' ').slice(0,90),text:p.text}));
    const own=COMMANDS.filter(([k])=>k!=='plan'||(AGENT_OPTIONS[state.chat.id]||[]).includes('plan')).map(([k,label,hint])=>({kind:'command',name:k,label:'/'+k,hint:label+' · '+hint}));
    const all=[...saved,...own];
    return (q?all.filter(i=>i.name.startsWith(q)).concat(all.filter(i=>!i.name.startsWith(q)&&i.name.includes(q))):all).slice(0,30);
  }
  async function fileItems(q){
    const mine=++ticket;
    const r=await call('mentionFiles',{uuid:state.chat.uuid,query:q});
    if(mine!==ticket||!token||token.kind!=='@')return;
    menu=r.folder?'files':'nofolder';
    items=r.files.map(f=>({kind:'file',path:f,label:f.split('/').pop(),hint:f}));
    index=0;render();
  }
  function update(){
    if(!state||document.activeElement!==box){close();return;}
    const t=current();
    if(!t){close();return;}
    token=t;
    if(t.kind==='/'){menu='slash';items=slashItems(t.query);index=Math.min(index,Math.max(0,items.length-1));render();return;}
    clearTimeout(timer);
    if(menu!=='files'&&menu!=='nofolder'){menu='loading';items=[];render();}
    timer=setTimeout(()=>fileItems(t.query).catch(e=>{close();say(e.message);}),120);
  }
  // Replace the typed /word or @word with text, keeping the rest of the message.
  function replace(t,text){
    const before=box.value.slice(0,t.start), after=box.value.slice(t.end);
    box.value=before+text+after;
    const caret=(before+text).length;
    box.setSelectionRange(caret,caret);
    resize();
  }
  async function pick(i){
    const it=items[i], t=token;
    if(!it||!t)return;
    close();
    if(it.kind==='prompt'){replace(t,it.text);box.focus();return saveDraft();}
    if(it.kind==='file'){
      replace(t,'@'+it.path+' ');
      await change('attach',{uuid:state.chat.uuid,relative:it.path});
      box.focus();box.setSelectionRange(box.value.length,box.value.length);
      return say(it.path+' attached as a snapshot');
    }
    replace(t,'');await saveDraft();
    const c=state.chat;
    switch(it.name){
      case 'new':return invoke('new');
      case 'temp':return invoke('newTemporary');
      case 'prompts':return manage();
      case 'compare':return invoke('compareNew');
      case 'swarm':return invoke('swarm');
      case 'plan':return invoke('optionToggle','plan');
      case 'find':return findBar.open();
      case 'archive':return invoke('archiveChat',c.uuid);
      case 'help':return invoke('abilities',c.id);
    }
  }
  // Runs before the composer's own Enter-to-send.
  box.addEventListener('keydown',e=>{
    if(!el()||!items.length){if(e.key==='Escape'&&el()){e.preventDefault();close();}return;}
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();e.stopImmediatePropagation();index=(index+(e.key==='ArrowDown'?1:-1)+items.length)%items.length;render();}
    else if((e.key==='Enter'&&!e.shiftKey)||e.key==='Tab'){e.preventDefault();e.stopImmediatePropagation();pick(index).catch(err=>say(err.message));}
    else if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();close();}
  },true);
  box.addEventListener('input',update);
  box.addEventListener('click',update);
  box.addEventListener('blur',()=>setTimeout(()=>{if(document.activeElement!==box)close();},150));
  document.addEventListener('mousedown',e=>{
    const row=e.target.closest?.('#composerMenu [data-index]');
    if(!row)return;
    e.preventDefault();
    pick(Number(row.dataset.index)).catch(err=>say(err.message));
  });

  // Saved prompts: a list with Edit and Delete, and a form to add or change one.
  function manage(){
    const list=state.prompts||[];
    modal('Saved prompts','<p>Type <b>/</b> and the name at the start of the message box to insert a prompt. Nothing is sent until you press Send.</p>'+
      (list.length?'<div class="promptList">'+list.map(p=>'<div class="promptRow"><div><b>/'+esc(p.name)+'</b><small>'+esc(p.text.replace(/\s+/g,' ').slice(0,140))+'</small></div>'+
        btn('promptEdit','edit','Edit','link','Edit /'+p.name,p.id)+btn('promptDelete','trash','Delete','link','Delete /'+p.name,p.id)+'</div>').join('')+'</div>':'<p class="panelEmpty">No saved prompts yet.</p>'),
      btn('dismiss','','Done','outline')+btn('promptNew','plus','New prompt','primary'));
  }
  function form(p={}){
    modal(p.id?'Edit /'+esc(p.name):'New saved prompt',
      '<label>Name<input id="promptName" maxlength="41" autofocus placeholder="review-pr" value="'+esc(p.name||'')+'" spellcheck="false"></label>'+
      '<label>Prompt<textarea id="promptText" rows="8" maxlength="8000" placeholder="What to send, such as: Review this change for bugs, security issues and missing tests.">'+esc(p.text||'')+'</textarea></label>'+
      '<p><small>Letters, numbers and dashes. Insert it by typing /name in the message box.</small></p>',
      btn('prompts','','Back','outline')+btn('promptSave','check','Save','primary','',p.id||''));
  }
  async function act(op,arg){
    if(op==='prompts')return manage();
    if(op==='promptNew')return form({});
    if(op==='promptEdit')return form((state.prompts||[]).find(p=>p.id===arg)||{});
    if(op==='promptSave'){
      const name=$('#promptName').value.trim().toLowerCase().replace(/^\//,'').replace(/\s+/g,'-');
      const next=await call('promptSave',{...(arg&&{prompt:arg}),name,text:$('#promptText').value});
      state.prompts=next.prompts;manage();
      return say('Saved. Type /'+name+' in the message box to use it');
    }
    if(op==='promptDelete'){
      const p=(state.prompts||[]).find(x=>x.id===arg);
      if(!p)return;
      const next=await call('promptDelete',{prompt:arg});
      state.prompts=next.prompts;manage();
      return say('/'+p.name+' deleted');
    }
    if(op==='promptFrom'){
      // Right-click your message → Save as a prompt.
      return form({text:String(arg||'').slice(0,8000)});
    }
    if(op==='promptUse'){
      const p=(state.prompts||[]).find(x=>x.id===arg);
      if(!p)return;
      box.value=box.value.trim()?box.value.replace(/\s*$/,'\n\n')+p.text:p.text;resize();box.focus();
      return saveDraft();
    }
  }
  return {act,manage,close,update,COMMANDS};
})();
