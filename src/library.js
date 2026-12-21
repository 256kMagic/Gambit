'use strict';
// This directory is display metadata only. All native routes, agent binaries,
// arguments and API tools have independent checks in the Windows main process.
const websiteTools=[...webTools,...studioTools];
const gambitActions=[
 ['New chat','Start a fresh conversation with this assistant.','new','plus'],
 ['Projects','Create a shared project or link existing source files. Edit the brief and open its folders.','projects','folders'],
 ['Swarm','Assign tasks to several assistants and run them in parallel on the current project.','swarm','swarm'],
 ['Swarm history','Review completed work, retry unfinished tasks and publish selected results.','swarmHistory','history'],
 ['Create','Make images, videos and music or open Claude Design and ChatGPT dots.','studio','spark'],
 ['Browser','Keep supported websites in tabs next to the project, prompt and handoff preview.','sites','globe'],
 ['Generate an image','Ask Gemini to make an image and save it to your project.','image','spark'],
 ['Generate a video','Create a video in Gemini and bring the clip back to chat, or open Flow.','video','spark'],
 ['Generate music','Save a Gemini track to your project or open Flow Music for more controls.','music','spark'],
 ['Open project','Browse shared projects or use a working folder for coding assistants.','projects','folder'],
 ['Import conversation','Review a local export before bringing it into Nyquest Maxwell.','import','import'],
 ['Pinned notes','Carry decisions, requirements and references to every assistant.','notes','pin'],
 ['Attach text files','Include local snapshots in subsequent messages.','attach','attach'],
 ['Preview handoff','Review exactly what will travel with the next message.','preview','hand'],
 ['Switch assistant','Keep the current thread and draft when changing assistants.','choose','hand'],
 ['Model','Browse the selected provider’s models or enter an ID.','pickModel','grid'],
 ['Reasoning effort','See the levels supported by your selected model.','pickEffort','bolt'],
 ['Paste external reply','Bring a reply from another session into the shared conversation.','manual','edit'],
 ['Search conversations','Look in chat titles, messages and notes on this PC.','search','search'],
 ['Usage and limits','Check account windows, daily sends and reported tokens.','usage','usage'],
 ['Export Markdown','Save the current chat, pinned notes and attached text.','export','export'],
 ['Chat actions','Rename, favorite, export or delete this chat.','menu','chat'],
 ['Connections','Set up CLI sign-ins, API keys and local budgets.','connect','plug'],
 ['Appearance','Choose a theme or follow Windows.','themes','theme'],
 ['Usage alerts','Set your warning threshold and refresh preferences.','prefs','settings'],
 ['Handoff guide','Learn what carries between assistants.','guide','book']
].map(([title,detail,action,glyph])=>({title,detail,action,glyph,id:['image','video','music'].includes(action)?'google':'gambit',group:['image','video','music'].includes(action)?'Google media':'Workspace'}));
const deskActions=[
 ['codex','Codex on Windows','Open the ChatGPT desktop app for Codex projects, worktrees, automations and desktop-specific features.','https://learn.chatgpt.com/docs/windows/windows-app'],
 ['chatgpt','ChatGPT on Windows','Open your installed ChatGPT application. Switch modes there for account-specific features.','https://help.openai.com/en/articles/9260256-chatgpt-capabilities-overview'],
 ['claude','Claude Desktop','Launch the Windows app for desktop chat, Claude Code and Cowork.','https://support.claude.com/en/articles/13345190-get-started-with-claude-cowork'],
 ['antigravity','Antigravity Desktop','Open the installed IDE and its agent, editor and browser tools.','https://antigravity.google/docs/getting-started/'],
 ['nyquest','Nyquest on Windows','Open the installed Nyquest web app in its own browser profile.','https://docs.nyquest.ai/']
].map(([id,title,detail,source])=>({id,title,detail,source,group:'Windows'}));
const channels={local:'Nyquest Maxwell',api:'Shared chat',cli:'Terminal',web:'Web app',desk:'Desktop app'};
const symbols={local:'grid',api:'chat',cli:'terminal',web:'globe',desk:'external'};
const catalogRecords=[];
for(const [channel,rows] of Object.entries({local:gambitActions,api:apiTools,web:websiteTools,cli:cliTools,desk:deskActions})){
  for(const item of rows) {
    const mode=item.standalone?'desk':channel;
    const index=catalogRecords.length;
    const key=[item.id,mode,item.title,item.command||item.key||''].join('|');
    catalogRecords.push({item,mode,channel,index,key});
  }
}
const sections=['gambit','codex','chatgpt','claude','antigravity','google','nyquest','openai','anthropic','xai','googleai'];
let catalogId='', catalogQuery='',catalogMode='',catalogGroup='', libraryScroll=0,activeApiTool=null;
function routeTitle(record){
  if(record.mode==='cli')return record.item.command?'Command draft':'Terminal guide';
  if(record.mode==='web')return record.item.route?'Web shortcut':'Web menu';
  return channels[record.mode];
}
const titleFor=id=>id==='gambit'?'Nyquest Maxwell':metalabel(id);
function libraryIcon(id,size=19){return id==='gambit'?'<img width="'+size+'" height="'+size+'" src="'+gambitMark()+'" data-gambit-mark alt="">':logo(id,size);}
function favs(){return state.prefs.favorites||[];}
function isFav(record){return favs().includes(record.key);}
function marks(){
  const saved=catalogRecords.filter(isFav);
  return saved.length?'<div class="eyebrow">Pinned tools</div>'+saved.map(r=>btn('toolDetails','',libraryIcon(r.item.id,16)+'<span class="ell">'+esc(r.item.title)+'</span>','pinned',titleFor(r.item.id)+' · '+r.item.title,r.index)).join(''):'';
}
function openLibrary(id='',resume=false){
  if(!resume){
    catalogId=id==='local'?'gambit':id;
    catalogMode='';catalogQuery='';catalogGroup='';libraryScroll=0;
  }
  modal('Tool library',`<div class="library">
      <div class="catalog-nav"></div>
      <div class="catalog-main">
        <div class="catalog-query"><span>${icon('search',17)}<input type="search" autofocus id="tool-query" aria-label="Search tools" value="${esc(catalogQuery)}" placeholder="Search tools or slash commands"></span>
        <select aria-label="Category" id="tool-group"><option value="">All categories</option></select>
        <select aria-label="Where it runs" id="location"><option value="">All locations</option>${Object.entries(channels).map(([k,t])=>'<option value="'+k+'" '+(k===catalogMode?'selected':'')+'>'+t+'</option>').join('')}</select></div>
        <div id="tool-count" role="status"></div><div id="tool-results"></div>
      </div>
    </div>`,'',true);
  dlg.classList.add('directory');
  $('.dlghead h2').insertAdjacentHTML('afterend',btn('extensions','box','Plugins &amp; MCP','link','',id));
  $('#tool-query').oninput=e=>{catalogQuery=e.target.value;listTools();};
  $('#location').onchange=e=>{catalogMode=e.target.value;listTools();};
  $('#tool-group').onchange=e=>{catalogGroup=e.target.value;listTools();};
  $('#tool-query').onkeydown=e=>{if(e.key==='Enter')$('#tool-results [data-do=toolDetails]')?.click();};
  listTools(libraryScroll);
}
function inSection(r,id){return !id|| (id==='saved'?isFav(r):id===r.item.id||(id==='codex'&&r.item.group==='ChatGPT dots'));}
function listTools(scroll=0){
  const terms=catalogQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const match=r=>{
    const it=r.item;
    const text=[it.group==='ChatGPT dots'?'Codex dot':'',titleFor(it.id),it.title,it.group,it.detail,it.hint,it.command,channels[r.mode],routeTitle(r)].join(' ').toLowerCase();
    return (!catalogMode||catalogMode===r.mode)&&(!catalogGroup||catalogGroup===it.group)&&terms.every(q=>text.includes(q));
  };
  const groups=Array.from(new Set(catalogRecords.filter(r=>inSection(r,catalogId)).map(r=>r.item.group))).sort();
  if(!groups.includes(catalogGroup))catalogGroup='';
  $('#tool-group').replaceChildren(new Option('All categories',''),...groups.map(g=>new Option(g,g)));
  $('#tool-group').value=catalogGroup;
  const rows=catalogRecords.filter(match);
  const subset=id=>rows.filter(r=>inSection(r,id));
  const filters=[['','All tools','grid'],['saved','Pinned','star'],...sections.map(id=>[id,titleFor(id),''])];
  $('.catalog-nav').innerHTML=filters.map(([id,title,glyph])=>btn('filterTools',glyph,
    (glyph?'':libraryIcon(id,18))+'<span>'+title+'</span><small>'+subset(id).length+'</small>',catalogId===id?'selected':'','',id)).join('');
  const list=subset(catalogId);
  $('#tool-count').textContent=list.length+' '+(list.length===1?'result':'results')+'  ·  '+(catalogId==='saved'?'Pinned tools':catalogId?titleFor(catalogId):'All providers');
  const results=$('#tool-results');
  results.innerHTML=list.map(r=>{
    const {item:t,mode:m,index:i}=r;
    const pinned=isFav(r);
    return '<div class="toolrow">'+btn('toolDetails','',
      libraryIcon(t.id,22)+'<span class="grow"><strong>'+esc(t.title)+'</strong>'+(t.command?'<code>'+esc(t.command)+'</code>':'')+
      '<small>'+esc(t.detail)+'</small></span><span class="route">'+icon(t.glyph||symbols[m],14)+routeTitle(r)+'</span>','catalog-entry',titleFor(t.id)+' · '+t.title,i)+
      btn('pinTool','star','','mini favorite'+(pinned?' saved':''),(pinned?'Unpin ':'Pin ')+t.title,i)+'</div>';
  }).join('')||'<p class="missing">'+(catalogId==='saved'&&!favs().length?'Select a star beside a tool to pin it to the sidebar.':'Try a different search or choose All tools.')+'</p>';
  results.scrollTop=scroll;
}
function toolInfo(i) {
  const r=catalogRecords[i];
  if(!r)throw Error('Choose a tool.');
  libraryScroll=$('#tool-results')?.scrollTop||0;
  const {item:t,mode:m}=r;
  const full=titleFor(t.id);
  const app=t.id==='codex'?'ChatGPT':full;
  const details={
    local:t.id==='google'?'Review the prompt and cost warning in Nyquest Maxwell. Generation takes place on Google’s servers.':'Uses the current conversation in Nyquest Maxwell.',
    cli:'Opens a separate '+full+' terminal for the current project. Its own permissions apply. Review the handoff there or select a reply to bring it back into this chat.',
    api:'Switches to '+full+' for your next message. Check the handoff before sending. This setting turns off after one request.',
    web:'Uses a separate website session. Sign-in and plan requirements apply. Use Copy handoff and Add reply to move text.',
    desk:'Opens '+app+' on this PC. Choose the feature in that app. Your chat and project are not transferred automatically.'
  };
  const label=({local:'Open',cli:'Open terminal',web:'Open in Nyquest Maxwell',api:'Use for next message',desk:'Open '+app})[m];
  const info=t.hint?'<p class="tool-tip">'+esc(t.hint)+'</p>':'';
  modal(esc(t.title),`<div class="tool-meta">${libraryIcon(t.id,24)}<b>${full}</b> · ${esc(t.group)} · ${channels[m]}</div>
    <p>${esc(t.detail)}</p>${t.command?'<pre class="paper short">'+esc(t.command)+'</pre>':''}${info}<p>${esc(details[m])}</p>
    <div class="tool-links">${t.source?btn('source','book','Provider guide','link','',i):''}
    ${m==='web'?btn('externalSite','external','Open in browser','link','',i):''}
    ${['cli','web','desk'].includes(m)?btn('contextCopy','copy','Copy handoff','link'):''}
    ${btn('pinDetail','star',isFav(r)?'Unpin':'Pin tool','link','',i)}</div>`,
    btn('backToLibrary','','All tools','outline')+btn('useTool',symbols[m],label,'primary','',i));
}
async function pinTool(i,details){
  const r=catalogRecords[i];
  const next=await call('favoriteTool',{text:r.key,enabled:!isFav(r)});
  state.prefs=next.prefs;
  sidebar();
  if(details)return toolInfo(i);
  listTools($('#tool-results').scrollTop);
}
async function externalSite(i){
  const {item:t}=catalogRecords[i];
  const result=await window.relay.site('external',t.id,t.route||'');
  if(result?.error)throw Error(result.error);
}
async function useTool(i){
  const {item:t,mode:m}=catalogRecords[i];
  if(m==='desk'){await call('desktopApp',t.id);return;}
  if(m==='web')return openSite(t.id,t.route||'',t);
  if(m==='local'){closeDialog();return t.id==='google'?mediaEditor(t.action):act(t.action);}
  if(state.chat.id!==t.id)await change('switch',{id:t.id});
  else closeDialog();
  if(!state.connections[t.id]?.available){setup(t.id);say('Connect '+titleFor(t.id)+' first, then select this tool.');return;}
  if(m==='cli')return window.openTerminal(t.id,t);
  await call('preview',{text:box.value,tool:t.key});
  activeApiTool=t;
  composer();
  box.focus();
}
function selectedTool(){
  return activeApiTool?.id===state.chat.id ? activeApiTool.key : '';
}
function apiInfo(id,key){return apiTools.find(t=>t.id===id&&t.key===key);}
function apiChip(){
  return selectedTool()?btn('clearTool','bolt',esc(activeApiTool.title)+' · next send '+icon('close',13),'chip api-tool','Remove '+activeApiTool.title):'';
}
