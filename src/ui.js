'use strict';
const $ = s => document.querySelector(s);
const dlg = $('#popup'), box = $('#message');
const call = window.relay.call;
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const btn = (act, ico, label='', cls='', info='', arg='') => `<button type="button" data-do="${act}" data-arg="${esc(arg)}" class="${cls}" ${info?'title="'+esc(info)+'" aria-label="'+esc(info)+'"':''}>${ico?icon(ico):''}${label}</button>`;
const mini = (op,i,title,arg) => btn(op,i,'','mini',title,arg);
// Local dev server addresses in a reply or check (the host checks them again).
const LOCAL_LINK=/(?:\bhttps?:\/\/|(?<![\w./@-]))(?:localhost|127(?:\.\d{1,3}){3}|\[::1\]|0\.0\.0\.0)(?![\w-]|\.\w)(?::\d{1,5})?(?:[/?#][^\s<>"'`()[\]{}|\\^]*)?/gi;
function localLinks(text){
  const found=[];
  for(const m of String(text||'').slice(0,200000).matchAll(LOCAL_LINK)){
    let raw=m[0].replace(/[.,;:!?*_~]+$/,'');
    if(!/^https?:/i.test(raw)){if(!/:\d/.test(raw))continue;raw='http://'+raw;}
    let url;try{url=new URL(raw);}catch{continue;}
    if(url.hostname==='0.0.0.0')url.hostname='127.0.0.1';
    if(!found.includes(url.href))found.push(url.href);
    if(found.length===3)break;
  }
  return found;
}
// host:port, plus the path when it is not the site root.
const linkHost=u=>{try{const x=new URL(u),p=(x.pathname+x.search).replace(/^\/$/,'');return x.host+(p.length>40?p.slice(0,39)+'…':p);}catch{return u;}};
// Voice input (0.40): dictation state from the main process.
const voice={on:false,starting:false,partial:''};
function voiceInsert(text){
  const box=$('#message');
  if(!box||!text)return;
  if(box.disabled){say('Heard: '+text);return;}
  const s=box.selectionStart??box.value.length,e=box.selectionEnd??s,before=box.value.slice(0,s);
  // Mid-sentence, the recognizer's capital letter is dropped (but not for I or acronyms).
  if(before.trim()&&!/[.!?\n]\s*$/.test(before)&&/^[A-Z][a-z]/.test(text)&&!/^I\b/.test(text))text=text[0].toLowerCase()+text.slice(1);
  const gap=before&&!/\s$/.test(before)&&!/^[\s.,!?;:]/.test(text)?' ':'';
  const after=box.value.slice(e),tail=after&&!/^[\s.,!?;:]/.test(after)&&!/\s$/.test(text)?' ':'';
  box.setRangeText(gap+text+tail,s,e,'end');
  box.dispatchEvent(new Event('input',{bubbles:true}));
}
function voiceChip(){
  if(!voice.on)return '';
  return '<span class="chip voiceChip">'+icon('mic',14)+'<span class="ell" id="voiceHeard">'+esc(voice.partial||(voice.starting?'Starting the microphone…':'Listening… speak, then pause'))+'</span>'+
    btn('voice','close','','chip-refresh','Stop voice input')+'</span>';
}
const pictureSize=n=>n<1048576?Math.max(1,Math.round(n/1024))+' KB':(n/1048576).toFixed(1)+' MB';
const agents = ['codex','claude','antigravity','grok','opencode'];
const all = [...agents,'nyquest','openai','anthropic','xai','googleai','local'];
const shortTime = t => new Date(t).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'});
const stamp = t => new Date(t).toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const leaf = p => p.split(/[\\/]/).filter(Boolean).at(-1);
let state, timer, toastTimer, streamRenderTimer, pendingPreview, browseId, query='', sending=false, importList=[], writing=Promise.resolve();
let dispatching, navigating=false, preparing=false, pendingCloud=null;
const say = message => {
  const target = dlg.open ? $('#error') : $('#toast');
  target.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(()=>target.textContent='',5500);
};
const metalabel = id => state.labels[id];
const model = id => (id==='claude'&&activeChoice(id)?.label || (id==='antigravity'&&activeChoice(id)?.defaultEffort?activeChoice(id).label:'')) ||
  state.configs[id].model || state.connections[id].model || (activeChoice(id)?.label ? activeChoice(id).label+' (default)' : 'CLI default');
const possible = id => state.connections[id].available && state.connections[id].signedIn !== false;
function status(id) {
  const c=state.connections[id];
  return !c.available ? (agents.includes(id)?'Install CLI':'Add key') : agents.includes(id) ?
    (c.signedIn === true?'Signed in':c.signedIn === false?'Sign in':'CLI found') : c.detail;
}
function assistantList() {
  // OpenCode is optional: listed once installed, not as a setup prompt.
  // Nyquest and Local model stay listed after Grok and OpenCode shifted them past n < 4.
  return all.filter((id,n)=>n<4 || id==='nyquest' || id==='local' || id==='opencode'&&state.connections[id]?.available || state.chat.id===id || state.connections[id].saved || state.connections[id].env || state.usage[id].used);
}
function pickAlternative() {
  return assistantList().filter(id=>id!==state.chat.id && possible(id) && !state.usage[id].warning && (id!=='local'||state.usage[id].used))
    .sort((a,b)=>state.usage[a].score-state.usage[b].score)[0];
}
function modal(title,body,foot='',wide=false) {
  dlg.className=wide?'wide':'';
  dlg.innerHTML=`<div class="dlghead"><h2>${title}</h2>${mini('dismiss','close','Close')}</div><div class="dlgbody">${body}</div><div class="dlgfoot"><span id="error" role="status"></span>${foot}</div>`;
  if(!dlg.open) dlg.showModal();
  dlg.querySelector('[autofocus]')?.focus();
}
function closeDialog(revert=true) { dlg.close(); dlg.replaceChildren(); themeSample='';if(state&&revert)applyTheme(); }
dlg.addEventListener('cancel',event=>{
  if(projectPending()){event.preventDefault();say('Save your changes with Save brief or click Close to discard them.');return;}
  themeSample='';applyTheme();});
function resize() {
  box.style.height='auto';
  box.style.height=Math.min(180,Math.max(66,box.scrollHeight))+'px';
  const b=$('[data-do="send"]');
  if(b) b.disabled=!box.value.trim() || sending;
  for(const f of [$('[data-do="queueSend"]'),$('[data-do="interrupt"]')])if(f)f.disabled=!box.value.trim();
  if(!state)return;
  const caption=$('#caption');
  const animation=b&&!sending&&animationIntent(box.value,state.chat);
  if(animation){
    const automatic=state.prefs.autoWebMedia===true&&!state.chat.files.length;
    const target=animation.error||(animation.film?(automatic?'Generate film in Gemini':'Review film in Gemini'):
      automatic?'Send uploads the last image to Gemini':'Review before uploading the last image to Gemini');
    b.title=target;
    b.setAttribute('aria-label',target);
    if(animation.error)b.disabled=true;
    if(caption.dataset.target===target)return;
    caption.dataset.target=target;
    caption.innerHTML=logo('google',15)+'<strong>'+esc(target)+'</strong>'+
      (animation.film?'<span>· Upload last image · 2 requests · Save video, music and synced film</span>':
        automatic&&!animation.error?'<span>· Uses account quota</span>':'');
    return;
  }
  const intent=b&&!sending&&!selectedTool()&&!state.mcp?.skill&&!state.mcp?.names.length&&webMediaIntent(box.value);
  const automatic=intent&&state.prefs.autoWebMedia===true&&!state.chat.files.length;
  const target=intent?(automatic?'Generate':'Review')+' '+intent.kind+' in Gemini':'';
  if(b){
    b.title=target||'Send message';
    b.setAttribute('aria-label',b.title);
  }
  const meter=intent?'':contextMeter(state.chat);
  if(caption.dataset.target===target+meter)return;
  caption.dataset.target=target+meter;
  caption.innerHTML=intent?logo('google',15)+'<strong>'+target+'</strong>'+
    (automatic?'<span>· Uses account quota</span>':'')+'<span>·</span>'+btn('chatOnly','','Send as chat'):
    icon('hand',14)+btn('preview','','Preview context')+'<span>·</span>Shift + Enter for a new line'+meter;
}
// The context meter (0.90): how full the assistant's own context was after its last
// reply here, from the numbers it reports (Codex, Claude Code, ACP agents that send them).
const kTokens=n=>n>=1e6?(n/1e6).toFixed(n%1e6?1:0)+'M':Math.round(n/1000)+'k';
function contextMeter(c){
  const last=c.turns.at(-1),m=last?.context;
  if(!m||last.id!==c.id||c.pending)return '';
  const pct=Math.min(100,Math.round(100*m.used/m.size)),level=pct>=85?' full':pct>=60?' high':'';
  const info=metalabel(c.id)+'’s context after its last reply: '+m.used.toLocaleString()+' of '+m.size.toLocaleString()+' tokens ('+pct+'%). '+
    (pct>=85?'It is nearly full: the assistant may compact it on its own, or start a new chat or use Summarize earlier turns in Ctrl + K.':'It grows with each message and the files and tool results the assistant reads.');
  return '<span>·</span><span class="contextMeter'+level+'" role="img" title="'+esc(info)+'" aria-label="'+esc(info)+'"><i style="--pct:'+pct+'%"></i>Context '+pct+'% · '+kTokens(m.used)+' of '+kTokens(m.size)+'</span>';
}
function saveDraft() {
  clearTimeout(timer);
  if(!state || (state.running&&(state.exclusive||swarmHere())) || state.chat.draft===box.value) return writing;
  const data={uuid:state.chat.uuid, text:box.value};
  state.chat.draft=data.text;
  writing=writing.then(()=>call('draft',data)).catch(e=>{if(state.chat.uuid===data.uuid)state.chat.draft=null;say(e.message);});
  return writing;
}
async function change(op,data={},jump=false) {
  await saveDraft();
  const next=await call(op,data);
  if(dlg.open) closeDialog(false);
  draw(next,jump);
}

// The encrypted profile owns the chat text, draft, model and request state.
// The window remembers only the identities of the tabs the user left open.
let openTabs=[];
const tabKey='gambit.openTabs.v1';
try{
  const saved=JSON.parse(localStorage.getItem(tabKey));
  if(Array.isArray(saved))openTabs=[...new Set(saved.filter(x=>typeof x==='string'))];
}catch{}
const tabTools=new Map();
function tabRows(){
  const byId=new Map(state.list.map(t=>[t.uuid,t]));
  openTabs=openTabs.filter(uuid=>byId.has(uuid));
  for(const t of state.list){
    if((t.running||t.uuid===state.chat.uuid)&&!openTabs.includes(t.uuid))openTabs.push(t.uuid);
  }
  for(const uuid of tabTools.keys())if(!byId.has(uuid))tabTools.delete(uuid);
  const keep=new Set(openTabs.slice(-24));
  keep.add(state.chat.uuid);
  try{localStorage.setItem(tabKey,JSON.stringify(openTabs.filter(uuid=>keep.has(uuid)||byId.get(uuid).running)));}catch{}
  return openTabs.map(uuid=>byId.get(uuid));
}
function activity(t){
  if(t.needsReview)return ['review','Review'];
  if(t.running)return ['running','Running'];
  if(t.failed)return ['failed','Failed'];
  if(t.unread)return ['unread','Ready'];
  return ['',''];
}
function chatButton(t,kind){
  const [status,label]=activity(t),active=t.uuid===state.chat.uuid;
  const title=[t.title,metalabel(t.id),label].filter(Boolean).join(' · ');
  const badge=status?'<span class="tab-state">'+label+'</span>':'';
  const body=kind==='switcher'?'<span class="tab-head">'+logo(t.id,21)+'<span>'+esc(metalabel(t.id))+'</span>'+badge+'</span>'+
    '<b class="ell">'+esc(t.title)+'</b><span class="tab-preview"></span><small class="tab-detail ell"></small>':
    kind==='history'?icon(t.starred?'star':'chat',16)+'<span class="ell">'+esc(t.title)+'</span>'+badge:
    logo(t.id,19)+'<span class="tab-label"><b class="ell">'+esc(t.title)+'</b><small><span class="ell">'+esc(metalabel(t.id))+'</span>'+badge+'</small></span>';
  return '<button type="button" data-do="open" data-arg="'+esc(t.uuid)+'" title="'+esc(title)+'" aria-label="'+esc(title)+
    '" aria-current="'+active+'" class="chat-entry '+kind+' '+status+(active?' selected':'')+'">'+body+'</button>';
}
function replaceChoices(node,html){
  const previous=node.contains(document.activeElement)?document.activeElement.dataset:null;
  const {scrollTop,scrollLeft}=node;
  node.innerHTML=html;
  node.scrollTop=scrollTop;node.scrollLeft=scrollLeft;
  if(previous)Array.from(node.querySelectorAll('button')).find(b=>b.dataset.do===previous.do&&b.dataset.arg===previous.arg)?.focus({preventScroll:true});
}
function chatTabs(reveal=false){
  const tabs=tabRows(),rail=$('#tabRail');
  const running=tabs.filter(t=>t.running).length,review=tabs.filter(t=>t.needsReview).length,ready=tabs.filter(t=>t.unread).length;
  const message=[tabs.length+' open',running&&running+' running',review&&review+' to review',ready&&ready+' unread'].filter(Boolean).join(' · ');
  replaceChoices(rail,tabs.map(t=>'<div class="chat-tab'+(t.uuid===state.chat.uuid?' current':'')+'">'+chatButton(t,'tab')+
    (tabs.length>1&&!t.running?mini('closeTab','close','Close tab · Keep '+t.title+' in history',t.uuid):'')+'</div>').join(''));
  const count=review?review+' review':running?running+' live':ready?ready+' ready':String(tabs.length);
  replaceChoices($('#tabActions'),mini('newTab','plus','New chat · Ctrl N')+
    btn('chatList','',esc(count)+icon('down',14),review?'needs-review':running?'live':'','Open chats · '+message+' · Ctrl Tab'));
  if(reveal)rail.querySelector('.current')?.scrollIntoView({block:'nearest',inline:'nearest'});
  if(dlg.open&&$('#chatSwitcher')){
    replaceChoices($('#chatSwitcher'),tabs.map(t=>chatButton(t,'switcher')).join(''));
    fillOverview($('#chatSwitcher'));
  }
}
$('#tabRail')?.addEventListener('wheel',e=>{
  const rail=e.currentTarget;
  if(!e.ctrlKey&&Math.abs(e.deltaY)>Math.abs(e.deltaX)&&rail.scrollWidth>rail.clientWidth){
    e.preventDefault();rail.scrollLeft+=e.deltaY;
  }
},{passive:false});
if($('#tabRail')&&window.ResizeObserver){
  new ResizeObserver(([entry])=>{
    // Fit a whole number of tab cards so a short window never cuts one in half.
    const width=entry.contentRect.width+4;
    const slots=Math.max(1,Math.floor(width/174));
    const size=width/slots-4;
    entry.target.style.setProperty('--tab-width',size+'px');
    $('#tabRail .current')?.scrollIntoView({block:'nearest',inline:'nearest'});
  }).observe($('#tabRail'));
}
async function closeTab(uuid){
  const row=state.list.find(t=>t.uuid===uuid),i=openTabs.indexOf(uuid);
  if(!row||i<0)return;
  if(row.running)return say('This chat is running. Switch tabs to keep it working or stop its reply first.');
  if(openTabs.length===1)return;
  if(state.chat.uuid===uuid)await change('open',{uuid:openTabs[i+1]||openTabs[i-1]},true);
  openTabs=openTabs.filter(id=>id!==uuid);
  chatTabs(true);
}
// Ask for brief excerpts only while this grid is visible. New text from
// multiple providers is coalesced, and updates touch only the changed cards.
async function fillOverview(grid,ids){
  if(!grid.isConnected||!dlg.open)return;
  const cards=new Map(Array.from(grid.children,b=>[b.dataset.arg,b]));
  try{
    const excerpts=await call('chatOverview',{uuids:ids||[...cards.keys()]});
    if(!grid.isConnected||!dlg.open)return;
    for(const {uuid,text,status} of excerpts){
      const card=cards.get(uuid);
      if(!card?.isConnected)continue;
      const t=state.list.find(row=>row.uuid===uuid);
      if(!t)continue;
      const excerpt=card.querySelector('.tab-preview'),detail=card.querySelector('.tab-detail');
      excerpt.textContent=text||'No messages yet';
      detail.textContent=t.needsReview?'Waiting for your approval':status||(t.running?'Working…':t.unread?'New reply':'Updated '+shortTime(t.updated));
      card.title=[t.title,detail.textContent,text].filter(Boolean).join('\n');
    }
  }catch(e){if(grid.isConnected&&dlg.open)say(e.message);}
}
let overviewBatch;
function updateOverview(uuid){
  if(!dlg.open)return;
  const grid=$('#chatSwitcher');
  if(!grid)return;
  if(!overviewBatch){
    overviewBatch=new Set();
    setTimeout(()=>{
      const ids=[...overviewBatch];
      overviewBatch=null;
      fillOverview(grid,ids);
    },100);
  }
  overviewBatch.add(uuid);
}
function chatList(){
  const tabs=tabRows();
  modal('Open chats','<div id="chatSwitcher">'+tabs.map(t=>chatButton(t,'switcher')).join('')+'</div>',
    btn('search','search','Search history','outline')+btn('newTab','plus','New chat','primary'),true);
  dlg.classList.add('chat-overview');
  const grid=$('#chatSwitcher');
  fillOverview(grid).then(()=>grid.querySelector('.selected')?.scrollIntoView({block:'nearest'}));
}
// Chats live in the right panel's Chats tab (0.84); the sidebar keeps pins,
// quick projects and one button that opens that tab.
function chatHistory(){
  const fast=state.quickProjects||[];
  const shortcuts=fast.length?'<div class="eyebrow">Quick access</div>'+fast.map(p=>
    btn('openProjectQuick',p.pinned?'pin':p.web?'globe':'folder','<span class="ell">'+esc(p.name)+'</span>',
      'quickProject','Open project · '+p.name,p.key)).join(''):'';
  replaceChoices($('#chats'),marks()+shortcuts+'<div class="eyebrow">Conversations</div>'+
    btn('showChats','chat','All chats <small>'+state.list.filter(t=>!t.archived&&!t.temporary).length+'</small>','showChats','Show your chats in the right panel'));
}
// The sidebar shows the everyday places. The rest sit behind More, which
// stays open or closed as you left it, and Ctrl K finds every one of them.
const navKey='gambit.navMore.v1';
const navOpen=()=>{try{return localStorage.getItem(navKey)==='1';}catch{return false;}};
function sidebar() {
  const more=navOpen();
  $('#nav').innerHTML=btn('new','plus','New chat <kbd>Ctrl N</kbd>','primary')+
    btn('palette','search','Search <kbd>Ctrl K</kbd>')+
    btn('inbox','inbox','Inbox'+(state.inbox?'<small id="inboxBadge">'+state.inbox+'</small>':''),state.inbox?'selected':'')+
    btn('projects','folders','Projects'+(state.project?'<small class="ell">'+esc(state.project.name)+'</small>':'<kbd>Ctrl P</kbd>'))+
    btn('swarm','swarm','Swarm'+(swarmActive()?'<small id="swarmBadge">Live</small>':'<kbd>Ctrl G</kbd>'),swarmActive()?'selected':'')+
    btn('navMore','down',more?'Less':'More','navMore'+(more?' open':''),'Show or hide more places')+
    '<div id="navExtra"'+(more?'':' hidden')+'>'+
    btn('files','folder','Open files <kbd>Ctrl O</kbd>')+btn('studio','spark','Create')+btn('library','grid','Tool library <kbd>Ctrl J</kbd>')+
    btn('schedules','clock','Scheduled')+btn('usage','usage','Usage')+
    btn('extensions','box','Plugins &amp; MCP <kbd>Ctrl Shift M</kbd>')+
    btn('sites','globe','Browser <kbd>Ctrl Shift B</kbd>')+btn('connect','plug','Connections')+btn('import','import','Import chat')+'</div>';
  chatHistory();
  $('#foot').innerHTML=btn('themes','theme','Themes <small>'+gambitThemes[state.prefs.theme][0]+'</small>')+btn('prefs','settings','Settings')+
    '<div class="secure">'+icon('lock',14)+' Encrypted on this PC</div>';
}
function topbar() {
  $('#thread-title').innerHTML=mini('side','panel','Toggle history')+btn('menu','', '<b class="ell">'+esc(state.chat.title)+'</b>'+icon('down',14),'title','Chat actions');
  $('#win').innerHTML=mini('guide','info','How handoffs work')+mini('inspect','inspect','Toggle assistant panel')+'<span class="sep"></span>'+mini('minimize','small','Minimize')+mini('maximize','max','Maximize or restore')+mini('close','close',state.prefs?.closeToTray!==false?'Close · Maxwell keeps running in the notification area (Ctrl + Q quits)':'Close Maxwell');
}
function bar(value) {
  return '<span class="bar"><i style="width:'+Math.max(0,Math.min(100,value))+'%"></i></span>';
}
function providerRow(id) {
  const u=state.usage[id], active=state.chat.id===id;
  const useQuota=u.peak && (u.peak.usedPercent>=u.ratio || u.ratio<state.prefs.threshold);
  const parallel=state.running&&!state.exclusive;
  return '<div class="provider-block">'+btn('switch','',`<span class="logobg">${logo(id,25)}</span><span class="line"><strong>${metalabel(id)}</strong><small class="${possible(id)?'available':''}">${esc(status(id))}</small></span>
    ${parallel?icon('plus',16):active?icon('check',16):''}<span class="meter">${bar(useQuota?u.peak.usedPercent:u.ratio)}<small class="ell">${esc(useQuota? u.peak.usedPercent+'% · '+u.peak.label:u.used+' / '+u.budget+' today')}</small></span>`,
    'provider '+(active?'on ':'')+(parallel?'parallel ':'')+(u.warning?'hot':''),(parallel?'New chat with ':'Switch to ')+metalabel(id),id)+mini('library','grid','Browse '+metalabel(id)+' tools',id)+'</div>';
}
function inspector() {
  const {chat:c}=state;
  const rows=assistantList(),ready=rows.filter(id=>state.connections[id].available||c.id===id),setup=rows.length-ready.length;
  // Two tabs (0.84): Chats, and the assistants with this chat's shared context.
  chatPanel.render(()=>`<section><div class="sectionhead"><h3>${state.running&&!state.exclusive?'Start another chat':'Assistants'}</h3>${mini('connect','settings','Manage connections')}</div>
    <div class="providers">${ready.map(providerRow).join('')}
    <div class="provider-block">${btn('openChatGPT','',logo('chatgpt',25)+'<span class="line"><strong>ChatGPT</strong><small>Web app</small></span>','provider website','Open ChatGPT in a separate website session')+mini('library','grid','Browse ChatGPT tools','chatgpt')}</div></div>
    ${setup?btn('connect','plug','Set up '+setup+' more assistant'+(setup===1?'':'s'),'link'):''}
    ${btn('usage','usage','Usage details'+icon('right',14),'link')}
    ${colabUI.inspector()}
    </section>
    <section class="context"><div class="sectionhead"><h3>Shared context</h3>${mini('preview','eye','Preview outgoing context')}</div>
    ${btn('folder','folder','<span class="ell">'+(state.project?esc(state.project.name):c.folder?esc(leaf(c.folder)):'Choose project')+'</span>', '', c.folder||'Select working folder for coding assistants')}
    ${btn('notes','pin',c.notes?'Pinned notes':'Add notes',c.notes?'accent':'')}
    ${c.folder?btn('memory','book',state.memory?'Project memory':'Add project memory',state.memory?'accent':'','Notes every assistant gets in chats that use '+leaf(c.folder)):''}
    ${btn('attach','attach','Attach files <span class="count">'+c.files.length+'</span>')}
    ${c.formatProof&&c.turns.length===1&&c.id==='codex'&&!c.formatBuild?btn('readerBuild','edit','Build reader in a copy','outline'):''}
    ${btn('preview','hand','Preview handoff','outline')}
    </section>`);
}
const accessLabel={read:'Read only',edit:'Project edits',full:'Full access'};
// Assistant options (0.50): switches for each coding CLI's own features.
// The host keeps the same list in src/agent-options.cjs and ignores the rest.
const AGENT_OPTIONS={codex:['web','liveSearch','plan','subagents','fast','brief','cloud'],claude:['web','plan','subagents'],antigravity:['plan','askCommands'],grok:['web','plan','subagents','memory'],opencode:['plan']};
const OPTION_TEXT={
  plan:['Plan mode','Investigate and reply with a plan. Nothing is edited and no commands run, whatever the access level. Turn it off and say go to carry the plan out.'],
  web:['Web search','Search the web and read pages at Read only and Project edits. Full access always has it. Treat what it finds as untrusted.'],
  subagents:['Subagents','Let the assistant start helper agents for parts of the task. Needs Project edits, or Full access for Grok Build. Uses more of your plan.'],
  cloud:['Codex Cloud','Run each reply in Codex Cloud on your ChatGPT plan, with its own model, permissions and web access. Changes stay in the cloud environment, not in this folder. Maxwell asks before each send.'],
  memory:['Grok memory','Let Grok Build keep and recall its own notes across sessions on this PC; each reply waits until Grok has saved them. Maxwell’s project memory works either way.'],
  liveSearch:['Live web search','When web search is on (Web search, or Full access), search the live web for fresh pages instead of Codex’s cached results.'],
  fast:['Fast replies','Use Codex’s fast service tier for new threads. Replies come sooner and use your plan’s limits faster.'],
  brief:['Short replies','Ask Codex for shorter, more direct replies, on models that support it. Its work is unchanged; only the write-up is briefer.'],
  askCommands:['Ask before each command','At Full access, run each command only after you approve it in Maxwell, instead of inside Antigravity’s sandbox. Approved commands can reach your local network, other PCs and the internet.']};
function optionsButton(c){
  const keys=AGENT_OPTIONS[c.id];
  if(!keys)return '';
  const on=keys.filter(k=>c.agentOptions?.[k]);
  const extra=c.folder?(c.folders||[]).length:0, count=on.length+(extra?1:0);
  const label=on.includes('cloud')?'<span>Cloud</span>':on.includes('plan')?'<span>Plan</span>':count?'<span>Options</span><b>'+count+'</b>':'<span>Options</span>';
  const names=[...on.map(k=>OPTION_TEXT[k][0]),...(extra?[extra+' extra folder'+(extra>1?'s':'')]:[])];
  return btn('agentOptions','spark',label,'folder branchBtn'+(count?' selected':''),'Assistant options: '+keys.map(k=>OPTION_TEXT[k][0]).join(', ')+', extra folders'+(names.length?' · On: '+names.join(', '):''));
}
// What an assistant can do here (0.85): every native feature Maxwell uses for it,
// whether it is on in this chat, and where to find it. From docs/PLATFORM-PARITY.md.
const ABILITY_WHERE={
  web:'Assistant options',liveSearch:'Assistant options',plan:'Assistant options',subagents:'Assistant options',
  fast:'Assistant options',brief:'Assistant options',cloud:'Assistant options',memory:'Assistant options',askCommands:'Assistant options · Full access'};
const ABILITIES={
  codex:[['Codex review','Codex review in Assistant options, or Ctrl + K'],['Bring Codex Cloud changes here','Assistant options → Cloud changes'],
    ['Reasoning summaries','Settings → Show a summary of the reasoning'],['Continue its own session, and branch it','Right-click a reply → Branch from here']],
  claude:[['Claude cloud session','Assistant options → Cloud session'],['Thinking shown under the reply','Settings → Show a summary of the reasoning'],
    ['Continue its own session, and branch it','Right-click a reply → Branch from here']],
  antigravity:[['Pictures','Attach pictures; they go over ACP'],['Reads web pages','At every access level'],['Per-command approval at Project edits','Access → Review commands'],
    ['Continue its own session, and branch it','Right-click a reply → Branch from here'],['Thinking shown under the reply (over ACP: with pictures or command review)','Settings → Show a summary of the reasoning']],
  grok:[['Effort levels from its own model list','Effort picker above the message box'],['Continue its own session, and branch it','Right-click a reply → Branch from here'],
    ['Thinking shown under the reply','Settings → Show a summary of the reasoning']],
  opencode:[['Asks before every command','Approval cards at Project edits'],['Continue its own session, and branch it','Right-click a reply → Branch from here'],
    ['Thinking shown under the reply','Settings → Show a summary of the reasoning']]
};
const ABILITIES_COMMON=[['Project access: Read only, Project edits or Full access','The shield button under the message box'],
  ['Extra folders beside the project','Assistant options → Extra folders'],['Plugins, skills and MCP tools','Plugins & MCP · Ctrl + Shift + M'],
  ['Its own terminal, for anything interactive','Terminal button at the right of the message box'],['Work on a git branch','Branch button under the message box'],
  ['Undo a reply’s file changes','Undo under the reply']];
const ABILITIES_API=[['Web search, code execution and pictures where the provider offers them','Tool library · Ctrl + J'],
  ['Reads and edits a linked project through Maxwell’s project tools','Choose a project folder'],['Reasoning summaries','Settings → Show a summary of the reasoning']];
const ABILITIES_ALL=[['Ask, retry or compare with another assistant','Right-click a reply'],['Rewrite your message: grammar, shorter, clearer, formal, translate','Select text in the message box, right-click → Rewrite selection'],
  ['Spelling suggestions','Right-click an underlined word'],['Swarm: give one message to a team','Swarm button · Ctrl + G']];
function abilities(id){
  const c=state.chat,mine=c.id===id,keys=AGENT_OPTIONS[id]||[];
  const row=(name,status,where)=>'<tr><td>'+esc(name)+'</td><td>'+status+'</td><td>'+esc(where)+'</td></tr>';
  const status=k=>!mine?'<small>Per chat</small>':c.agentOptions?.[k]?'<b>On</b>':'Off';
  const rows=[...keys.map(k=>row(OPTION_TEXT[k][0],status(k),ABILITY_WHERE[k])),
    ...(ABILITIES[id]||[]).map(([n,w])=>row(n,'Ready',w)),
    ...(agents.includes(id)?ABILITIES_COMMON:ABILITIES_API).map(([n,w])=>row(n,'Ready',w)),
    ...ABILITIES_ALL.map(([n,w])=>row(n,'Ready',w))];
  modal('What '+esc(metalabel(id))+' can do here','<p>Features of '+esc(metalabel(id))+' that Maxwell uses, and Maxwell’s own features that work with it. '+
    (mine?'On and Off are for this chat.':'Open a chat with it to change its options.')+' Features waiting on the assistant itself are listed in the Guide.</p>'+
    '<table class="abilities"><thead><tr><th>Feature</th><th>Here</th><th>Where</th></tr></thead><tbody>'+rows.join('')+'</tbody></table>',
    (mine&&keys.length?btn('agentOptions','spark','Assistant options','outline'):'')+btn('dismiss','','Done','primary'),true);
}
function agentOptionsDialog(c){
  const keys=AGENT_OPTIONS[c.id]||[];
  modal(metalabel(c.id)+' options','<p>Features of '+esc(metalabel(c.id))+' itself, for this chat. None of them goes beyond the chat’s access level.</p>'+
    keys.map(k=>'<label class="toggle"><input type="checkbox" data-option="'+k+'" '+(c.agentOptions?.[k]?'checked':'')+'><span>'+esc(OPTION_TEXT[k][0])+'<small>'+esc(OPTION_TEXT[k][1])+'</small></span></label>').join('')+
    (keys.includes('cloud')?'<label>Codex Cloud environment · optional<input id="cloudEnv" maxlength="100" spellcheck="false" value="'+esc(c.agentOptions?.cloudEnv||'')+'" placeholder="Leave empty for your default" aria-label="Codex Cloud environment ID"></label>':'')+
    // Extra folders (0.85): other folders this assistant may use beside the project, at the chat's access level.
    (c.folder?'<h3>Extra folders</h3><p>Folders beside the project that '+esc(metalabel(c.id))+' may also use, at this chat’s access level, such as a second repository. Adding or removing one saves at once.</p>'+
      (c.folders||[]).map(d=>'<div class="fileRow"><span class="path">'+esc(d)+'</span>'+btn('chatFolderRemove','close','','link','Stop sharing '+d,d)+'</div>').join('')+
      btn('chatFolderAdd','folder','Add folder…','outline'):''),
    (c.id==='codex'&&c.folder?btn('codexReview','eye','Codex review…','outline')+btn('cloudChanges','import','Cloud changes…','outline'):'')+(c.id==='claude'?btn('claudeCloud','up','Cloud session…','outline'):'')+btn('dismiss','','Cancel','outline')+btn('saveAgentOptions','check','Save','primary','',c.uuid));
}
// Claude cloud sessions (0.53): Claude Code sends a message to a cloud session, or starts one on a
// self-hosted environment. The work and the reply stay at claude.ai/code; recent links stay on the chat.
function claudeCloudDialog(c){
  if(c.id!=='claude')throw Error('Open a Claude Code chat to use Claude cloud sessions.');
  const recent=(c.cloudSessions||[]).slice(0,5);
  modal('Claude cloud session','<p>Send a message to one of your Claude cloud sessions, or start one on a self-hosted environment. Claude works there on your Claude plan; follow and reply at claude.ai/code. To bring the work to this PC, run <code>claude --teleport</code> with the session ID in the project folder.</p>'+
    '<label>Session ID, claude.ai/code link or environment (ccpool_…)<input id="cloudTarget" maxlength="300" spellcheck="false" value="'+esc(recent[0]?.id||'')+'"></label>'+
    (recent.length?'<p>Recent: '+recent.map(s=>'<a href="'+esc(s.url)+'">'+esc(s.id.slice(0,20))+'…</a>').join(' · ')+'</p>':'')+
    '<label>Message<textarea id="cloudMessage" rows="4" maxlength="8000" placeholder="Such as: run the tests and fix any failures"></textarea></label>',
    btn('dismiss','','Cancel','outline')+btn('sendClaudeCloud','up','Send','primary','',c.uuid));
}
// Codex Cloud changes (0.61): look at a cloud task's changes, then apply them with Undo.
function cloudChangesDialog(c){
  if(c.id!=='codex'||!c.folder)throw Error('Open a Codex chat with a project folder to bring Codex Cloud changes here.');
  const cloud=c.native?.provider==='codex'&&/cloud/.test(String(c.native.key))?c.native.session:'';
  const last=[...c.turns].reverse().find(t=>t.cloudTask)?.cloudTask||'';
  modal('Bring Codex Cloud changes here','<p>Codex Cloud keeps a task’s code changes in the cloud. Maxwell gets them with <code>codex cloud diff</code>, shows you the files, and applies them to '+esc(leaf(c.folder))+' with a snapshot, so <b>Undo</b> works as for any reply.</p>'+
    '<label>Task ID or chatgpt.com/codex/tasks link<input id="cloudTask" maxlength="300" spellcheck="false" value="'+esc(cloud||last)+'"></label>',
    btn('dismiss','','Cancel','outline')+btn('showCloudChanges','eye','Show changes','primary','',c.uuid));
}
// Codex review (0.51): Codex's own review mode over changes collected from the folder.
function codexReviewDialog(c){
  if(c.id!=='codex'||!c.folder)throw Error('Open a Codex chat with a project folder to use Codex review.');
  const choice=(v,label,extra='')=>'<label class="accessChoice"><input type="radio" name="reviewTarget" value="'+v+'" '+(v==='uncommitted'?'checked':'')+'><span>'+label+extra+'</span></label>';
  modal('Codex review','<p>Codex reviews the changes in its own review mode and lists findings by priority. Maxwell collects the changes from '+esc(leaf(c.folder))+'; files that usually hold secrets are left out. Nothing is edited.</p>'+
    '<div role="radiogroup" aria-label="What to review">'+choice('uncommitted','Uncommitted changes<small>Staged, unstaged and new files</small>')+
    choice('base','Changes against a branch','<input id="reviewBase" maxlength="200" spellcheck="false" value="main" aria-label="Base branch">')+
    choice('commit','One commit','<input id="reviewCommit" maxlength="64" spellcheck="false" placeholder="Commit hash" aria-label="Commit hash">')+'</div>'+
    '<label>Focus · optional<textarea id="reviewFocus" rows="3" maxlength="4000" placeholder="Such as security, error handling or the new API"></textarea></label>',
    btn('dismiss','','Cancel','outline')+btn('runCodexReview','eye','Review','primary','',c.uuid));
}
// API assistants use Maxwell's project tools for a linked folder unless turned off in Settings.
const projectCapable=id=>agents.includes(id)||state.prefs.apiProjectTools!==false;
function accessDialog(c){
  if(!c.folder)return modal('Project access','<p>Choose a trusted local folder to set agent permissions. Changing reasoning effort keeps your access level.</p>',btn('setFolder','folder','Choose project','primary'));
  const choice=(key,detail)=>`<label class="accessChoice"><input type="radio" name="accessLevel" value="${key}" ${state.accessLevel===key?'checked':''}><span>${accessLabel[key]}<small>${detail}</small></span></label>`;
  const count=state.projectChatCount;
  modal('Agent access',`<p class="path">${esc(c.folder)}</p>
    <div role="radiogroup" aria-label="Access for this chat">
    ${choice('read','Inspect files and suggest changes.')}
    ${choice('edit','Let the agent change project files and run permitted checks.')}
    ${agents.includes(c.id)?choice('full','Allow project edits, commands and online work. Antigravity can run commands without asking, even outside the sandbox, with your Windows account’s access. Use only for trusted projects.'):''}
    </div>
    <p>Saved for this chat and folder across restarts and assistant switches. Provider limits apply. Review shared tool calls in chat.</p>
    ${!agents.includes(c.id)?'<p>'+esc(metalabel(c.id))+' uses Maxwell’s project tools: it can list, read and search files, and with Project edits also change them. Maxwell saves an undo snapshot first. Files such as .env and keys are never shared.</p>':''}
    ${c.id==='antigravity'||c.id==='claude'||!agents.includes(c.id)?`<label class="toggle"><input type="checkbox" id="accessReviewCommands" ${state.prefs.reviewCommands===true?'checked':''}>${c.id==='antigravity'?'Let Antigravity run its own commands, each one approved by you in chat (Project edits mode)':'Let '+metalabel(c.id)+' request commands, approved one at a time in chat (Project edits mode)'}</label>`:''}
    ${count>1?`<label class="toggle"><input type="checkbox" id="accessProject">Apply to all ${count} chats in this folder</label>`:''}
    <label>Check after edits<input id="checkCommand" maxlength="2000" spellcheck="false" placeholder="Optional, such as npm test" value="${esc(state.projectCheck?.command||'')}"></label>
    <label>When the check fails<select id="checkFix">${[0,1,2,3].map(n=>`<option value="${n}" ${(state.projectCheck?.fix||0)===n?'selected':''}>${n?'Send it back to fix, up to '+n+' time'+(n>1?'s':''):'Show the result and let me decide'}</option>`).join('')}</select></label>
    <p>When a reply changes files in this folder, Maxwell runs the check and shows the result under the reply. With Full access it runs by itself. Otherwise Maxwell asks first, because the check runs code the assistant may have just changed.</p>
    <label>New chats in this folder<select id="accessDefault">
    <option value="keep">Keep current default · ${accessLabel[state.projectAccessDefault]||'Read only'}</option>
    <option value="set">Use the selected level</option>
    ${state.projectAccessDefault?'<option value="clear">Remove saved default · Read only</option>':''}
    </select></label>`,btn('dismiss','','Cancel','outline')+btn('saveAccess','shield','Save access','primary', '',c.uuid));
  $('#accessDefault').dataset.folder=c.folder;
}
function composer() {
  const c=state.chat, id=c.id, running=state.running;
  const followUp=running&&!state.exclusive&&!swarmHere();
  box.placeholder=followUp?'Add to this, or change direction…':'Message '+metalabel(id)+'…';
  box.disabled=running&&!followUp;
  drawSelectors();
  const skill=state.mcp?.skill,tools=state.mcp?.names||[],shared=state.mcp?.sharedNames||[];
  const sharedChip=shared.length?'<small class="exShared">'+icon('branch',13)+shared.length+' shared</small>':'';
  const detach=shared.length?'Detach tools for '+metalabel(id)+' and stop sharing with Codex, Claude and Antigravity in this chat':'Detach tools';
  $('#chips').innerHTML=voiceChip()+apiChip()+
    (skill?btn('clearSkill','book','<span class="ell">'+esc(skill)+' · next reply</span>'+icon('close',13),'chip','Remove '+skill):'')+
    (tools.length?btn('clearTools','plug','<span class="ell">'+esc(tools.length===1?tools[0]:tools.length+' MCP tools')+'</span>'+sharedChip+icon('close',13),'chip',detach+' · '+tools.join(', ')):'')+
    c.files.map(f=>f.refreshable
      ?'<span class="chip-group">'+btn('refreshSnapshot','sync','','chip-refresh','Refresh '+f.name+' from disk',f.uuid)+btn('detach','note','<span class="ell">'+esc(f.name)+'</span>'+icon('close',13),'chip','Remove snapshot of '+f.name,f.uuid)+'</span>'
      :btn('detach','note','<span class="ell">'+esc(f.name)+'</span>'+icon('close',13),'chip','Remove snapshot of '+f.name,f.uuid)).join('')+
    (state.previews||[]).map(p=>'<span class="chip-group">'+btn('previewReload','sync','','chip-refresh','Reload the preview of '+p.host)+
      btn('previewShot','image','<span class="ell">Screenshot · '+esc(p.host)+'</span>','chip','Attach a screenshot of the preview to your next message')+'</span>').join('')+
    (c.images||[]).map(i=>btn('imageRemove','image','<span class="ell">'+esc(i.name)+'</span><small>'+pictureSize(i.size)+'</small>'+icon('close',13),'chip','Remove picture '+i.name,i.id)).join('');
  $('#tools').innerHTML=mini('attach','attach','Open files and attach reviewed excerpts · Ctrl + O')+
    btn('voice','mic','','mini'+(voice.on?' listening':''),voice.on?'Stop voice input · Ctrl + Shift + Space':'Voice input · Ctrl + Shift + Space. Speech is recognized on this PC and never saved. Windows voice typing (Win + H) also works.')+
    mini('imagePick','image','Attach pictures. You can also paste or drop them into the message.')+
    mini('composeSwarm','swarm',swarmActive()?'View the running swarm':'Swarm · give this message to a team of assistants · Ctrl + G')+btn('library','grid','<span>Tools</span>','toolOpen','Open '+metalabel(id)+' tools · Ctrl + J',id)+
    btn('extensions','box',state.mcp?.names.length?'<b>'+state.mcp.names.length+'</b>':'','extOpen'+(state.mcp?.names.length?' selected':''),'Plugins & MCP for '+metalabel(id)+' · Ctrl + Shift + M',id)+
    (projectCapable(id)?btn('folder','folder',(state.project?esc(state.project.name):c.folder?esc(leaf(c.folder)):'Project')+
      (state.folderEmpty?' (empty)':''),'folder',state.folderEmpty?'Empty folder. Choose the folder containing your code to edit it. '+c.folder:c.folder||'Choose a local project'):'')+
    (projectCapable(id)&&c.folder?btn('worktree','branch',c.worktree?'<span class="ell">'+esc(c.worktree.branch.replace(/^(?:maxwell|gambit)\//,''))+'</span>':'','folder branchBtn'+(c.worktree?' selected':''),c.worktree?'Working on branch '+c.worktree.branch+' · Merge, keep or discard':'Work on a branch · give this chat its own copy of the repository'):'')+
    (projectCapable(id)&&c.folder&&!c.worktree?btn('compareNew','compare','','folder branchBtn','Compare · send one task to two or three assistants, each on its own branch'):'')+
    (projectCapable(id)?btn('edits',state.edits?'edit':'shield',accessLabel[state.accessLevel]||'Read only','permission','Change agent access · '+(accessLabel[state.accessLevel]||'Read only')):'')+
    optionsButton(c)+
    '<span class="grow"></span>'+(agents.includes(id)?mini('terminal','terminal','Open '+metalabel(id)+' in a terminal, for anything interactive. Ctrl + ` opens PowerShell'):'')+
    (followUp?btn('queueSend','clock','<span>Send next</span>','followUp','Send after this reply finishes · Enter')+btn('interrupt','hand','<span>Stop &amp; send</span>','followUp','Stop this reply and send your update with what it has done so far'):'')+
    (running?btn('stop','stop','','send stop','Stop reply'):btn('send','up','','send primary','Send message'));
  notices();
  resize();
}
function notices() {
  const c=state.chat,u=state.usage[c.id],alt=pickAlternative(),last=c.turns.at(-1);
  const action=alt?btn('switch','hand','Switch to '+metalabel(alt),'','',alt):btn('choose','hand','Switch');
  let html='';
  // Temporary chat (0.90): say so while it is open, with a way to keep it.
  if(c.temporary)html+='<div class="notice temporary">'+icon('clock',14)+'<span>Temporary chat. It is not listed or searched, and it is deleted when you leave it or quit. The assistant\'s own app may still keep its session.</span>'+btn('keepChat','check','Keep this chat','','Turn it into an ordinary chat')+'</div>';
  if(!state.running) {
    if(c.failure && (!c.failedProvider || c.failedProvider===c.id)) {
      const legacy='Antigravity did not finish. Check agy in a terminal and verify usage before retrying.';
      const recover=c.id==='antigravity' && (c.failureCode==='AGY_PERMISSION'||c.failure.startsWith(legacy));
      if(c.id==='antigravity' && (c.failureCode==='AGY_COMMAND'||
          (c.folder && c.failureCode==='AGY_PERMISSION' && c.failure.startsWith('Antigravity needed tool approval.')))){
        const canEnableReview=c.failureCode==='AGY_COMMAND' && !!c.folder && state.accessLevel==='edit' && state.prefs.reviewCommands!==true;
        html+='<div class="notice warn"><span>'+esc(c.failure)+'</span>'+
          (canEnableReview?btn('enableCommandReview','shield','Review commands in chat'):'')+
          btn('terminal','terminal','Open terminal')+btn('edits','shield','Project access')+action+'</div>';
      }else if(recover){
        const message=c.failure.replace(legacy,'Antigravity returned no answer. Check any changes before retrying.');
        html+='<div class="notice warn"><span>'+esc(message)+'</span>'+
          btn('retryContext','eye','Use chat only')+btn('attach','attach','Attach excerpt')+'</div>';
      }else html+='<div class="notice warn">'+esc(c.failure)+action+'</div>';
      if(c.failedCheckpoint)html+='<div class="notice">'+esc('The reply changed '+changeCount(c.failedCheckpoint)+' before it ended.')+
        btn('diffOpen','code','Review and undo','','','failed')+'</div>';
    }
    else if(u.warning) html+=`<div class="notice warn">${metalabel(c.id)} · ${esc(u.reason)}${action}</div>`;
    else if(state.spend?.warning) html+=spendUI.notice();
    else if(!possible(c.id)) html+=`<div class="notice">${metalabel(c.id)} needs setup. Your draft stays here.${btn('connect','plug','Connect','','',c.id)}</div>`;
    else if(last && last.id!==c.id) {
      const n=c.turns.length-1-c.turns.findLastIndex(t=>t.id===c.id);
      html+=`<div class="notice">${icon('hand')} ${metalabel(c.id)} will catch up on ${n} turn${n===1?'':'s'} when you send.${btn('preview','eye','Review')}</div>`;
    }
  }
  if(swarmHere())html='<div class="notice">'+icon('swarm')+'<span class="swarm-progress">Swarm running</span>'+btn('swarm','','View tasks')+'</div>';
  else if(swarmActive())html+='<div class="notice">'+icon('swarm')+'<span class="swarm-progress">Swarm running in another chat</span>'+btn('swarm','','View tasks')+'</div>';
  if(c.interrupt)html+='<div class="notice">'+icon('hand')+'<span>Stopping '+esc(metalabel(c.id))+'. Your update sends next, with what it had done.</span></div>';
  else if(c.queued)html+='<div class="notice">'+icon('clock')+'<span class="ell">Sends after this reply: '+esc(c.queued.text.replace(/\s+/g,' ').slice(0,140))+'</span>'+btn('queueClear','edit','Edit')+'</div>';
  html+=compareUI.notice();
  if(!state.running)html+=gatherUI.notice(c);
  if(state.review)html='<div class="notice warn">'+icon('plug')+esc(metalabel(c.id))+' needs approval for a tool call.'+btn('reviewCall','eye','Review call')+'</div>';
  if(state.updated&&!state.running)html+='<div class="notice">'+icon('spark')+esc('Maxwell updated to '+state.updated.version+(state.updated.from?' from '+state.updated.from:'')+'.')+
    (state.updated.items.length?btn('whatsNew','book','What’s new'):'')+btn('dismissUpdated','close','','mini','Dismiss')+'</div>';
  if(state.updateFailed&&!state.running)html+='<div class="notice warn">'+esc(updateFailText(state.updateFailed.code))+btn('updateNow','sync','Try again')+btn('dismissUpdated','close','','mini','Dismiss')+'</div>';
  if(state.shared?.status==='pending')html+='<div class="notice warn">'+icon('note')+esc('MAXWELL.md changed since you last approved it, so assistants do not get it until you review it.')+btn('sharedReview','eye','Review')+'</div>';
  if(state.update&&!state.running)html+='<div class="notice">'+icon('spark')+esc('Maxwell '+state.update.version+' is available.')+btn('updateNow','up','Update now')+btn('updates','','Details')+'</div>';
  $('#notices').innerHTML=html;
}
function rich(text) {
  text=richExtras.clean(text);
  const langs=codeColors.fences(text);
  const html=DOMPurify.sanitize(marked.parse(text,{breaks:true}),{
    ALLOWED_TAGS:['p','strong','em','pre','code','ol','ul','li','br','h1','h2','h3','h4','h5','h6','blockquote','table','thead','tbody','tr','td','th','hr','del','s','b','i','a'],
    ALLOWED_ATTR:['href'],ALLOW_DATA_ATTR:false,ALLOW_ARIA_ATTR:false
  });
  const tmp=document.createElement('template');
  tmp.innerHTML=html;
  for(const link of tmp.content.querySelectorAll('a')) {
    try {
      const url=new URL(link.getAttribute('href'));
      // Local dev server links open in a preview window (0.38).
      const local=/^https?:$/.test(url.protocol)&&!url.username&&!url.password&&/^(localhost|127(\.\d{1,3}){3}|\[::1\])$/i.test(url.hostname);
      if(!local&&(url.protocol!=='https:'||url.port||url.username||url.password))throw Error();
      link.replaceChildren(document.createTextNode(link.textContent.trim()||url.hostname));
      link.title=(local?'Preview ':'')+url.href;
    } catch {link.replaceWith(document.createTextNode(link.textContent));}
  }
  // Maths (0.39) from the marked TeX, before code blocks are wrapped.
  richExtras.drawMath(tmp.content);
  let fence=0;
  for(const pre of tmp.content.querySelectorAll('pre')) {
    // Colour the block from its own text. The fence names the language.
    const raw=String(langs[fence]||'').trim().split(/\s+/)[0].toLowerCase();
    const code=pre.querySelector(':scope > code'), lang=codeColors.fenced(langs[fence++])||(raw==='mermaid'?'mermaid':'');
    if(code)codeColors.paint(code,lang);
    const wrap=document.createElement('div');
    wrap.className='code-block';
    const bar=document.createElement('div');
    bar.className='code-bar';
    const copy=document.createElement('button');
    copy.type='button';
    copy.className='code-copy';
    copy.dataset.do='copyCode';
    copy.setAttribute('aria-label','Copy code block');
    copy.textContent='Copy';
    if(lang){const name=document.createElement('span');name.className='code-lang';name.textContent=lang;bar.append(name);}
    bar.append(copy);
    pre.replaceWith(wrap);
    wrap.append(bar,pre);
    if(raw==='mermaid')richExtras.diagramBlock(wrap,bar,pre);
  }
  return tmp.innerHTML;
}
function renderStreamNow() {
  clearTimeout(streamRenderTimer);
  streamRenderTimer=null;
  const el=$('#streaming');
  if(!el)return;
  const text=state?.stream||'';
  if(!text){el.textContent='';return;}
  el.innerHTML=rich(text).trim();
}
function scheduleStreamRender() {
  if(streamRenderTimer)return;
  streamRenderTimer=setTimeout(()=>{
    const s=$('#stream'), follow=s&&s.scrollHeight-s.scrollTop-s.clientHeight<90;
    renderStreamNow();
    if(follow&&s)s.scrollTop=s.scrollHeight;
  },120);
}
function turnKey(c,t,n,prevId) {
  const hasSwarm=!!(t.swarm&&state.swarms?.some(r=>r.uuid===t.swarm));
  return [c.uuid,n,t.at||0,t.id,prevId||'',t.manual?1:0,(t.question||'').length,(t.answer||'').length,
    t.model||'',t.effort||'',t.tool||'',t.skill||'',t.mcp?.length||0,t.verification?1:0,
    hasSwarm?t.swarm:'',t.asset?.hash||t.asset?.kind||'',t.activity?1:0,t.images?.length||0,t.checkpoint?.after||'',c.folder?1:0].join('|');
}
// Counts and edited project files recorded from the agent's own event stream.
function activityTrace(a) {
  if(!a||typeof a!=='object')return '';
  const files=Array.isArray(a.files)?a.files:[];
  const n=(v,one,many)=>v?v+' '+(v===1?one:many):'';
  const parts=[files.length?n(files.length,'file changed','files changed'):n(a.edits,'edit','edits'),
    n(a.commands,'command','commands'),n(a.reads,'file read','file reads'),n(a.searches,'search','searches')].filter(Boolean);
  if(!parts.length)return '';
  const label=icon('code',15)+esc(parts.join(' · '));
  return files.length?'<details class="extTrace activity"><summary>'+label+'</summary><ul>'+files.map(f=>'<li><code>'+esc(f)+'</code></li>').join('')+'</ul></details>'
    :'<div class="extTrace activity">'+label+'</div>';
}
// Changes saved by an undo snapshot. Review a reply's diff and revert all, a file or one part.
const changeCount=cp=>cp.files.length+' file'+(cp.files.length===1?'':'s')+' (+'+cp.added+' −'+cp.removed+')';
// The check that ran after this reply's edits.
function checkChip(t,n){
  const c=t.check;
  if(!c)return '';
  const cmd='<code>'+esc(c.command)+'</code>';
  if(c.ok)return '<div class="extTrace checkOk">'+icon('check',14)+' Check passed · '+cmd+'</div>';
  if(c.declined)return '<div class="extTrace">Check not run · '+cmd+'</div>';
  if(c.error)return '<div class="extTrace checkBad">Check could not finish · '+cmd+' · '+esc(c.error)+'</div>';
  const last=n===state.chat.turns.length-1&&!state.running;
  return '<details class="extTrace checkBad"><summary>'+icon('close',14)+' Check failed'+(c.timedOut?' (timed out)':' (exit '+esc(String(c.exitCode))+')')+' · '+cmd+'</summary><pre class="paper">'+esc(c.output||'(no output)')+'</pre>'+
    (last?btn('checkFix','edit','Ask '+esc(metalabel(t.id))+' to fix','outline'):'')+'</details>';
}
function changesButton(cp,n){
  if(!cp?.files?.length)return '';
  return '<div class="extTrace">'+btn('diffOpen','code','<span class="add">+'+cp.added+'</span> <span class="del">−'+cp.removed+'</span> · '+
    cp.files.length+' file'+(cp.files.length===1?'':'s')+' · Review and undo','diffChip','Review the changes from this reply',n)+'</div>';
}
let diffView=null;
const stateLabel={applied:'',reverted:'Reverted',changed:'Changed since'};
// Lines are numbered in src/diff-view.js, so comments can name them.
const hunkLines=h=>diffRows.hunkLines(h);
// Side by side (0.65) on wide windows unless the user chose; the choice is remembered.
const diffLayoutKey='gambit.diffLayout';
function diffLayout(){
  let chosen='';
  try{chosen=localStorage.getItem(diffLayoutKey)||'';}catch{}
  return chosen==='split'||chosen==='unified'?chosen:innerWidth>=1100?'split':'unified';
}
// The changed part of each removed line and the added line it pairs with, by row index.
function diffMarks(rows){
  const marks=new Map();
  for(const r of diffRows.sideBySide(rows)){
    if(r.left?.row.kind!=='del'||r.right?.row.kind!=='add')continue;
    const span=diffRows.changedSpan(r.left.row.text.slice(1),r.right.row.text.slice(1));
    if(span){marks.set(r.left.k,span.a);marks.set(r.right.k,span.b);}
  }
  return marks;
}
const markSpan=(text,mark)=>mark?esc(text.slice(0,mark[0]))+'<mark>'+esc(text.slice(mark[0],mark[1]))+'</mark>'+esc(text.slice(mark[1])):esc(text);
function diffLine(row,key,mark,split=false){
  if(row.kind==='hunkhead')return '<span class="hunkhead">'+esc(row.text)+'</span>';
  const noted=diffView.comments.some(c=>c.key===key);
  // Side by side shows the colour instead of the + or − sign.
  const body=split?markSpan(row.text.slice(1),mark):esc(row.text[0]||'')+markSpan(row.text.slice(1),mark);
  return '<button type="button" data-do="diffComment" data-arg="'+key+'" class="diffline '+row.kind+(noted?' noted':'')+
    '" title="Comment on this line">'+(body||' ')+'</button>';
}
function hunkHtml(h,i,j,split){
  const rows=hunkLines(h),marks=diffMarks(rows),key=k=>i+':'+j+':'+k;
  if(!split)return '<pre class="diffcode">'+rows.map((row,k)=>diffLine(row,key(k),marks.get(k))).join('')+'</pre>';
  const cell=(c,left)=>{
    if(!c)return '<span class="ln"></span><span class="gap"></span>';
    const n=left&&c.row.kind===''?c.row.oldLine:c.row.line;
    return '<span class="ln">'+n+'</span>'+diffLine(c.row,key(c.k),marks.get(c.k),true);
  };
  return '<pre class="diffcode split">'+diffRows.sideBySide(rows).map(r=>r.head?diffLine(r.head.row,key(r.head.k)):
    '<div class="srow">'+cell(r.left,true)+cell(r.right,false)+'</div>').join('')+'</pre>';
}
function keepComments(){
  for(const c of diffView.comments){const el=document.getElementById('cmt-'+c.key.replaceAll(':','-'));if(el)c.text=el.value;}
}
function diffComment(key){
  keepComments();
  const [i,j,k]=key.split(':').map(Number),f=diffView.diff.files[i],row=hunkLines(f.hunks[j])[k];
  if(!row||row.kind==='hunkhead')return;
  if(!diffView.comments.some(c=>c.key===key))diffView.comments.push({key,file:f.path,line:row.line,old:!!row.old,code:row.text.slice(1).trim().slice(0,160),text:''});
  drawDiff();
  document.getElementById('cmt-'+key.replaceAll(':','-'))?.focus();
}
function commentsPanel(){
  if(!diffView.comments.length)return '<p class="hint">Click any changed or context line to add a comment for the assistant.</p>';
  return '<div class="diffcomments"><h3>Comments</h3>'+diffView.comments.map(c=>'<label><span><code>'+esc(c.file)+'</code> '+(c.old?'old line ':'line ')+c.line+
    ' · <code>'+esc(c.code)+'</code></span><textarea id="cmt-'+c.key.replaceAll(':','-')+'" rows="2" maxlength="2000">'+esc(c.text)+'</textarea></label>'+
    btn('diffUncomment','close','Remove','link','',c.key)).join('')+'</div>';
}
function reviewPanel(){
  const t=diffView.turn==='failed'?null:state.chat.turns[diffView.turn];
  const author=t?.id||state.chat.failedProvider||state.chat.id;
  const others=agents.concat(['openai','anthropic','xai','googleai','nyquest','local']).filter(id=>id!==author&&possible(id));
  const commit=diffView.diff.git?(diffView.diff.committed
    ?'<p>Committed as <code>'+esc(diffView.diff.committed.hash)+'</code> on <code>'+esc(diffView.diff.committed.branch||'detached HEAD')+'</code>.</p>'
    :'<div class="diffcommit"><label>Commit message<input id="commitMsg" maxlength="4000" value="'+esc(diffView.message)+'"></label>'+
      '<label>New branch (optional)<input id="commitBranch" maxlength="200" placeholder="Commit to the current branch"></label>'+
      btn('diffCommit','check','Commit these changes','outline')+'<small>Commits only this reply’s files that are still in place, with your git name and hooks. Nothing is pushed.</small></div>'):'';
  return '<div class="diffreview">'+(others.length?'<div><b>Ask another assistant to review</b> '+others.map(id=>btn('diffReview','eye',metalabel(id),'outline','',id)).join('')+'</div>':'')+commit+'</div>';
}
function drawDiff(){
  const {diff}=diffView,split=diffLayout()==='split';
  const files=diff.files.map((f,i)=>{
    const status=f.status==='added'?'New':f.status==='deleted'?'Deleted':'';
    const parts=f.hunks.map((h,j)=>'<div class="hunk"><div class="hunkbar">'+
      (f.state==='reverted'||f.hunks.length<2?'':btn('diffRevert','sync','Revert this part','link','',i+':'+j))+'</div>'+hunkHtml(h,i,j,split)+'</div>').join('');
    const note=f.binary?'<p>Binary file. Revert the whole file.</p>':f.truncated?'<p>Too large to show. Revert the whole file.</p>':'';
    return '<details class="difffile"'+(diff.files.length<=3?' open':'')+'><summary><code>'+esc(f.path)+'</code>'+
      (status?'<small>'+status+'</small>':'')+'<span class="add">+'+f.added+'</span><span class="del">−'+f.removed+'</span>'+
      (stateLabel[f.state]?'<small class="state">'+stateLabel[f.state]+'</small>':'')+'<span class="grow"></span>'+
      (f.state==='reverted'?'':btn('diffRevert','sync','Revert file','link','',String(i)))+'</summary>'+note+parts+'</details>';
  }).join('');
  const open=diff.files.filter(f=>f.state!=='reverted').length;
  modal('Changes from this reply','<p>'+esc(changeCount(diff))+'. Reverting restores the project as it was before this reply. '+
    'A file changed by a later reply or by you is left alone.'+(diff.skipped?' '+diff.skipped+' file(s) over 20 MB were not saved and cannot be reverted.':'')+'</p>'+
    '<div class="diffmode" role="group" aria-label="Diff layout">'+[['unified','Unified'],['split','Side by side']].map(([id,label])=>
      '<button type="button" data-do="diffLayout" data-arg="'+id+'" class="tab'+((split?'split':'unified')===id?' selected':'')+'" aria-pressed="'+((split?'split':'unified')===id)+'">'+label+'</button>').join('')+'</div>'+files+
    commentsPanel()+reviewPanel(),
    (open?btn('diffRevert','sync','Revert all changes','outline','','all'):'')+
    (diffView.comments.length?btn('diffSendComments','chat','Send '+diffView.comments.length+' comment'+(diffView.comments.length===1?'':'s')+' to '+metalabel(state.chat.id),'primary'):btn('dismiss','','Done','primary')),true);
  $('#commitMsg')?.addEventListener('input',e=>{diffView.message=e.target.value;});
}
async function openDiff(arg){
  const turn=arg==='failed'?'failed':Number(arg);
  const diff=await call('checkpointDiff',{uuid:state.chat.uuid,turn});
  const asked=(turn==='failed'?state.chat.draft:state.chat.turns[turn]?.question)||'';
  diffView={uuid:state.chat.uuid,turn,diff,comments:[],message:asked.trim().split('\n')[0].slice(0,72)||'Changes from Maxwell'};
  drawDiff();
}
// Put text in the message box for review before sending. Nothing is sent from here.
async function draftMessage(text){
  closeDialog();
  box.value=text;resize();await saveDraft();box.focus();
}
async function diffAction(op,arg){
  if(!diffView||diffView.uuid!==state.chat.uuid)return;
  if(op==='diffComment')return diffComment(arg);
  if(op==='diffLayout'){
    try{localStorage.setItem(diffLayoutKey,arg==='split'?'split':'unified');}catch{}
    // Keep open files open and comments typed so far.
    keepComments();
    const open=[...document.querySelectorAll('details.difffile')].map(d=>d.open);
    drawDiff();
    document.querySelectorAll('details.difffile').forEach((d,n)=>{if(n in open)d.open=open[n];});
    return;
  }
  keepComments();
  if(op==='diffUncomment'){diffView.comments=diffView.comments.filter(c=>c.key!==arg);return drawDiff();}
  if(op==='diffSendComments'){
    const notes=diffView.comments.filter(c=>c.text.trim());
    if(!notes.length)throw Error('Write at least one comment.');
    return draftMessage('Please address these review comments on your last changes:\n\n'+notes.map((c,n)=>(n+1)+'. '+c.file+' '+(c.old?'old line ':'line ')+c.line+
      ' (`'+c.code+'`): '+c.text.trim()).join('\n'));
  }
  if(op==='diffReview'){
    const t=diffView.turn==='failed'?null:state.chat.turns[diffView.turn];
    const author=metalabel(t?.id||state.chat.failedProvider||state.chat.id);
    let patch='',left=[];
    for(const f of diffView.diff.files){
      const part='--- a/'+f.path+'\n+++ b/'+f.path+'\n'+(f.hunks.join('')||'(binary or too large to show)\n');
      if(patch.length+part.length>26000)left.push(f.path);else patch+=part;
    }
    const intro='Review the changes '+author+' made in the previous reply. Look for bugs, missed requirements and risky edits. '+
      'Do not edit files. List each problem with its file and line, and say which ones matter most.';
    const text=intro+'\n\n```diff\n'+patch+'```'+(left.length?'\n\nNot shown to fit the message: '+left.join(', ')+'. Read them in the project if you can.':'');
    await change('switch',{id:arg});
    return draftMessage(text);
  }
  if(op==='diffCommit'){
    const result=await call('checkpointCommit',{uuid:diffView.uuid,turn:diffView.turn,message:$('#commitMsg').value,branch:$('#commitBranch').value.trim()});
    diffView.diff=result.diff;
    drawDiff();
    return say('Committed '+result.committed.files+' file(s) as '+result.committed.hash);
  }
}
async function revertDiff(arg){
  if(!diffView||diffView.uuid!==state.chat.uuid)return;
  const [file,hunk]=arg==='all'?[]:arg.split(':').map(Number);
  const data={uuid:diffView.uuid,turn:diffView.turn,
    ...(file!==undefined&&{file:diffView.diff.files[file].path}),...(hunk!==undefined&&!Number.isNaN(hunk)&&{hunk})};
  const result=await call('checkpointRevert',data);
  diffView.diff=result.diff;
  drawDiff();
  say(result.kept.length?'Reverted '+result.reverted.length+'. Left '+result.kept.length+' file(s) that changed after this reply.':'Changes reverted');
}
function renderTurnHtml(c,t,n,prevId) {
  return `${n&&prevId!==t.id?'<div class="bridge">'+icon('hand',15)+' Continued with '+metalabel(t.id)+'</div>':''}
    <article id="turn-${n}"><div class="question">${esc(t.question)}</div>
    ${t.images?.length?'<div class="extTrace">'+icon('image',15)+esc(t.images.map(i=>i.name).join(' · '))+'</div>':''}
    <div class="speaker">${logo(t.id,24)}<b>${metalabel(t.id)}</b>${t.manual?'Pasted reply':''} <span class="ell">${esc(t.model||'')}${t.effort?' · '+esc(levelName(t.effort))+' effort':''}${t.tool?' · '+esc(apiInfo(t.id,t.tool)?.title):''}</span><small>${t.at?shortTime(t.at):''}</small></div>
    ${t.switchedFrom?'<div class="extTrace">'+icon('hand',15)+esc('Continued on '+metalabel(t.id)+' because '+metalabel(t.switchedFrom.id)+' reached a limit')+'</div>':''}
    ${t.skill?'<div class="extTrace">'+icon('book',15)+esc(t.skill)+'</div>':''}
    ${t.verification?'<div class="extTrace">'+icon(t.verification.proof&&t.verification.skill?'check':'info',15)+
      (t.verification.proof?'MCP code matched':t.verification.called?'MCP ran · Code missing or incorrect':'MCP code missing')+' · '+(t.verification.skill?'Skill followed':'Skill marker missing')+'</div>':''}
    ${t.mcp?.length?'<div class="extTrace">'+icon('plug',15)+esc(t.mcp.map(x=>x.title).join(' · '))+'</div>':''}
    ${changesButton(t.checkpoint,n)}${checkChip(t,n)}${activityTrace(t.activity)}
    ${t.reasoning?'<details class="extHint reasoning"><summary>Reasoning summary</summary><div class="paper">'+rich(t.reasoning)+'</div></details>':''}
    <div class="answer">${t.asset?.web?inlineGemini(t.asset,c.uuid,n):rich(t.answer||'')}</div><div class="actions">${mini('copyReply','copy','Copy reply',n)+mini('pinReply','pin','Add reply to pinned notes',n)+(c.folder?mini('rememberReply','book','Remember for this project · select part of the reply first to keep just that',n):'')+mini('branch','branch','Branch chat from this reply',n)+mini('retry','edit','Edit request in a new branch',n)+
      (t.swarm&&state.swarms.some(r=>r.uuid===t.swarm)?btn('swarmView','swarm','View tasks','link','',t.swarm):'')+
      localLinks((t.answer||'')+'\n'+(t.check?.output||'')).map(u=>btn('previewOpen','eye','Preview '+esc(linkHost(u)),'link','Open '+u+' in a Maxwell preview window',u)).join('')+
      (t.asset?btn('mediaPreview','eye',t.asset.synced?'Preview synced film':'Preview '+t.asset.kind,'link','',n)+btn('mediaReveal','folder','Show file','link','',n):'')+
      (t.usage?'<small>'+Number(t.usage.input+t.usage.output).toLocaleString()+' tokens</small>':'')}</div>
    </article>`;
}
function transcript(jump) {
  const stream=$('#stream'), c=state.chat;
  const position=stream.scrollTop;
  if(!c.turns.length&&!c.pending) {
    clearTimeout(streamRenderTimer);streamRenderTimer=null;
    stream.dataset.chat='';
    stream.innerHTML=`<div id="welcome">${heroArt()}<h1>What are we working on?</h1>
      <p>Start with <b>${metalabel(c.id)}</b> or switch assistants as you go.</p>
      <div class="starts">${btn('projects','folders',state.project?esc(state.project.name):'Projects')+btn('swarm','swarm','Start a swarm')+btn('library','grid','Explore tools')+btn('gather','import','Bring everything in')}</div></div>`;
    return;
  }
  let wrap=stream.dataset.chat===c.uuid?stream.querySelector(':scope > .messages'):null;
  if(!wrap) {
    clearTimeout(streamRenderTimer);streamRenderTimer=null;
    stream.dataset.chat=c.uuid;
    wrap=document.createElement('div');
    wrap.className='messages';
    stream.replaceChildren(wrap);
  }
  const existingTurns=Array.from(wrap.querySelectorAll(':scope > .turn-slot'));
  for(let n=0;n<c.turns.length;n++) {
    const t=c.turns[n], prevId=n?c.turns[n-1].id:'';
    const key=turnKey(c,t,n,prevId);
    let slot=existingTurns[n];
    if(slot&&slot.dataset.key===key)continue;
    const fresh=document.createElement('div');
    fresh.className='turn-slot';
    fresh.dataset.key=key;
    fresh.innerHTML=renderTurnHtml(c,t,n,prevId);
    if(slot)slot.replaceWith(fresh);
    else {
      const pendingNode=wrap.querySelector(':scope > .pending-slot');
      if(pendingNode)wrap.insertBefore(fresh,pendingNode);
      else wrap.append(fresh);
    }
  }
  for(let n=c.turns.length;n<existingTurns.length;n++) existingTurns[n].remove();
  const pendingSlot=wrap.querySelector(':scope > .pending-slot');
  if(c.pending) {
    const n=c.turns.length, prevId=n?c.turns[n-1].id:'';
    if(!pendingSlot||pendingSlot.dataset.request!==c.pending.request) {
      if(pendingSlot)pendingSlot.remove();
      const slot=document.createElement('div');
      slot.className='pending-slot';
      slot.dataset.request=c.pending.request;
      const t=c.pending;
      slot.innerHTML=`${n&&prevId!==t.id?'<div class="bridge">'+icon('hand',15)+' Continued with '+metalabel(t.id)+'</div>':''}
        <article id="turn-${n}"><div class="question">${esc(t.question)}</div>
        <div class="speaker">${logo(t.id,24)}<b>${metalabel(t.id)}</b> <span class="ell">${esc(t.model||'')}${t.effort?' · '+esc(levelName(t.effort))+' effort':''}${t.tool?' · '+esc(apiInfo(t.id,t.tool)?.title):''}</span><small>${t.at?shortTime(t.at):''}</small></div>
        <div id="streaming"></div><div id="working" role="status">${esc(state.status||'Working…')}</div></article>`;
      wrap.append(slot);
    }
    renderStreamNow();
    const w=$('#working');
    if(w)w.textContent=state.status||'Working…';
  } else if(pendingSlot) {
    clearTimeout(streamRenderTimer);streamRenderTimer=null;
    pendingSlot.remove();
  }
  stream.scrollTop=jump?stream.scrollHeight:position;
}
function draw(next,jump=false) {
  const before=state?.chat.uuid, changed=before!==next.chat.uuid;
  if(changed){
    if(before&&activeApiTool)tabTools.set(before,activeApiTool);
    activeApiTool=tabTools.get(next.chat.uuid)||null;
    tabTools.delete(next.chat.uuid);
    pendingPreview=null;
  }
  if(activeApiTool?.id!==next.chat.id||next.running)activeApiTool=null;
  const wasRunning=!changed&&!!state?.running;
  state=next;
  applyTheme();
  // A stopped or failed reply returns its request to the draft; show it unless the user typed something meanwhile.
  const returned=wasRunning&&!next.running&&!box.value.trim();
  if(changed||(next.running&&!wasRunning)||returned||sending||document.activeElement!==box) box.value=next.chat.draft||'';
  document.body.classList.toggle('busy',state.running);
  sidebar(); chatTabs(changed); topbar(); inspector(); transcript(jump||changed); composer();
  if(state.review)extensionUI.review('extensionReview',state.review,changed);
  if(!state.running&&!dlg.open&&!webId&&jump) box.focus();
}

// A reply can finish while a different composer, browser or modal has focus.
// Only update the navigation and usage for that background job.
function chatProgress(next,job,final=false){
  if(!state||state.chat.uuid!==next.chat.uuid)return;
  const pending=state.chat.pending;
  if(state.chat.uuid===job.uuid&&((pending&&pending.request===job.request&&!next.chat.pending)||
      (final&&job.op==='checkChat'&&!pending&&!next.chat.pending))){
    draw(next,!dlg.open&&!webId);
    return;
  }
  state.list=next.list;
  state.inbox=next.inbox;
  state.compares=next.compares;
  state.usage=next.usage;
  state.colab=next.colab;
  state.connections=next.connections;
  chatTabs();chatHistory();
  if(!dlg.open&&!webId&&(!$('#inspector').contains(document.activeElement)||document.activeElement.id==='chatFilter')){inspector();notices();}
}
async function dispatchChat(op,data){
  const job={op,uuid:data.uuid};
  preparing=false;
  dispatching=job;
  sending=true;
  resize();
  try{
    const next=await call(op,data);
    chatProgress(next,job,true);
  }catch(e){
    const next=await call('view');
    if(job.request)chatProgress(next,job,true);
    throw e;
  }finally{
    if(dispatching===job){dispatching=null;sending=false;resize();}
  }
}

function setup(id=state.chat.id) {
  browseId=id;
  const c=state.connections[id], cfg=state.configs[id], agent=agents.includes(id);
  const options=all.map(i=>btn('setup','',logo(i,19)+metalabel(i),id===i?'selected':'','',i)).join('');
  const modelOptions=(agent ? (c.choices||[]).map(m=>m.id) : c.models||[]).map(m=>'<option value="'+esc(m)+'"></option>').join('');
  modal('Connections',`<div class="settings"><div class="tabs">${options}</div><div class="fields">
    <div class="pair"><h3>${logo(id,25)}${metalabel(id)}</h3><small>${status(id)}</small></div>
    ${id==='nyquest'?'<p>Use a personal access token for shared chat or open the Nyquest website with a separate sign-in.</p>'+btn('browser','globe','Open Nyquest web app','outline','','nyquest'):''}
    ${agent?`<p>${esc(c.available?(id==='codex'?'Uses your Codex CLI login, including ChatGPT sign-in.':id==='claude'?'Uses Claude Code authentication. Desktop sign-in may be separate.':id==='grok'?'Uses xAI Grok Build and its Grok account sign-in (SuperGrok or X Premium+), or XAI_API_KEY if set.':id==='opencode'?'Uses OpenCode and the providers you signed in to with opencode auth login. Maxwell asks before each change or command.':'Uses the Google Antigravity CLI.') : c.detail)}</p>
      <div class="path">${esc(c.path)}</div>
      ${c.available&&c.version?'<small>Version '+esc(c.version)+'</small>':''}
      ${c.available&&c.missing?.length?'<div class="notice warn">This '+esc(metalabel(id))+' CLI version no longer lists options Maxwell uses: '+esc(c.missing.join(', '))+'. Replies may fail. Update the CLI or Maxwell.</div>':''}
      ${!c.available&&id!=='codex'?'<p>Maxwell can install it for you with the publisher’s WinGet package in a window you can watch, then open sign-in. No administrator rights are needed for a per-user install.</p>':''}
      ${!c.available&&id==='codex'?'<p>Install the Codex app from the Microsoft Store and sign in there. Maxwell uses its Codex sign-in.</p>':''}
      <div class="row">${c.available?btn('login','plug','Sign in','outline')+btn('status','sync','Check sign-in','outline'):(id!=='codex'?btn('install','import','Install and sign in','primary'):'')+btn('scan','sync','Check again','outline')}</div>`:
      `<p>${id==='local'?'Use a running OpenAI-compatible server on this PC.':esc(c.baseUrl)+' · API usage may incur charges.'}</p>
       ${id==='local'?'<label>Server URL<input id="baseUrl" value="'+esc(cfg.baseUrl||c.baseUrl)+'"></label>':''}
       <label>${id==='nyquest'?'Personal access token':'API key'} ${id==='local'?'(optional)':''}<input type="password" id="key" autocomplete="off" placeholder="${c.saved?'Leave blank to keep saved key':c.keyEnv}"></label>
       ${c.saved?'<label class="toggle"><input type="checkbox" id="remove"> Forget saved key</label>':''}`}
    <label>Model override<input id="model" maxlength="200" list="models" value="${esc(cfg.model)}" placeholder="${esc(c.model||'Use CLI default')}"><datalist id="models">${modelOptions}</datalist></label>
    <label>Daily send budget in Maxwell<input id="budget" type="number" min="1" max="1000000" value="${cfg.budget}"></label>
    <p>${agent?'The CLI uses its own credentials and billing settings.': 'Keys stay encrypted in your Windows profile. Model checks send no conversation.'}</p>
    </div></div>`,btn('extensions','box','Plugins &amp; MCP','outline','',id)+(!agent?btn('check','sync','Save & check','outline'):'')+btn('config','check','Save','primary'),true);
}
async function saveConfig() {
  const next=await call('config',{id:browseId, model:$('#model').value, budget:Number($('#budget').value),
    baseUrl:$('#baseUrl')?.value,key:$('#key')?.value,remove:$('#remove')?.checked});
  state=next;
}
function usage() {
  const {threshold}=state.prefs;
  const rows=all.map(id=>{
    const u=state.usage[id], clickable=['codex','antigravity'].includes(id)&&state.connections[id].available;
    return `<div class="usageRow ${u.warning?'hot':''}"><div class="unit">${logo(id,25)}<strong>${metalabel(id)}</strong>${btn('setup','edit','','mini','Edit daily budget',id)}</div>
    <div><strong>${u.used} / ${u.budget}</strong>${bar(u.ratio)}<small>${u.tokens?u.tokens.toLocaleString()+' reported tokens':'No token count'}</small></div>
    <div>${u.windows.map(w=>`<div class="window"><strong>${esc(w.label)} · ${w.usedPercent}% used</strong>${bar(w.usedPercent)}<small>${w.resetsAt?'Resets '+stamp(w.resetsAt):'Reset unknown'}</small></div>`).join('')}
    ${!u.windows.length&&!u.detail?'<small>No quota reported</small>':''}
    ${u.detail?'<small>'+esc(u.detail)+'</small>':''}
    ${u.observedAt?'<small>'+esc(u.source)+' · '+stamp(u.observedAt)+'</small>':''}
    ${clickable?btn('quota','sync','Fetch limits','link','',id):''}</div></div>`;
  }).join('');
  modal('Usage',`<p>Warnings start at ${threshold}% of a daily budget or known provider limit. Maxwell counts send attempts since local midnight, including failures. Token counts may be incomplete.</p>
    ${colabUI.row()}
    <div class="usageRow headings"><span>Assistant</span><span>Maxwell today</span><span>Provider readings</span></div>${rows}${mediaUsageRow()}
    <p>Local readings can cover multiple accounts. Fetch limits contacts the selected service. API rate limits measure short periods, separate from subscriptions.</p>${spendUI.section()}`,btn('diagnostics','info','Diagnostics','outline')+btn('spending','usage','Spending','outline')+btn('prefs','settings','Alert settings','outline')+btn('dismiss','','Done','primary'),true);
}
function mcpPreview({mcp,destination}) {
  if(!mcp?.names.length)return '';
  const shared=mcp.sharedNames||[],own=[...mcp.names];
  for(const name of shared){
    const i=own.indexOf(name);
    if(i!==-1)own.splice(i,1);
  }
  return '<div class="extHint"><b>MCP tools</b>'+
    (shared.length?'<br><span class="exShared">'+icon('branch',13)+'Shared with Codex, Claude and Antigravity in this chat</span> '+esc(shared.join(', ')):'')+
    (own.length?'<br><b>'+esc(destination)+' only</b> · '+esc(own.join(', ')):'')+
    '<br>Tool descriptions and schemas go to '+esc(destination)+'. Each call needs your approval. Tool results can lead to further model requests.</div>';
}
async function preview(ready=false,contextOnly=false) {
  const animation=animationIntent(box.value,state.chat);
  if(animation?.error)throw Error(animation.error);
  if(animation)return reviewAnimation(animation);
  const uuid=state.chat.uuid,text=box.value;
  if(contextOnly&&!text.trim())return say('Write a message to review first.');
  const p=await call('preview',{uuid,text,tool:selectedTool(),contextOnly});
  if(state.chat.uuid!==uuid||box.value!==text||navigating||state.running)return;
  pendingPreview=p;
  const c=state.chat;
  const compact=p.skipped+p.compacted;
  const attached=c.files.length,pictures=p.images?.length||0;
  modal('Handoff to '+p.destination,`<div class="summary">${logo(c.id,32)}<div><b>${p.count} completed turn${p.count===1?'':'s'} · ${attached} file${attached===1?'':'s'} · ${pictures?pictures+' picture'+(pictures===1?'':'s')+' · ':''}${p.prompt.length.toLocaleString()} / ${(p.cap||64000).toLocaleString()} characters · about ${(p.tokens||0).toLocaleString()} tokens</b>
    <p>${p.native?.resume?'Continuing '+esc(p.destination)+'’s own session. Only your new message is sent.':p.last?'Last used on turn '+p.last+'. '+p.since+' newer turn(s).':'First handoff to this assistant.'}</p></div></div>
    ${compact?'<div class="notice warn">'+p.compacted+' turns excerpted and '+p.skipped+' omitted to fit. Choose <b>Summarize earlier turns</b> to send a summary instead, or pin essential details. '+(c.turns.length>=4?btn('compactChat','sync','Summarize earlier turns','outline','',c.uuid):'')+'</div>':''}
    ${p.summarized?'<details class="extHint"><summary>Turns 1 to '+p.summarized+' are sent as a summary by '+esc(metalabel(c.summary?.by||c.id))+'</summary><pre class="paper">'+esc(c.summary?.text||'')+'</pre>'+btn('compactClear','close','Remove summary','outline','',c.uuid)+'</details>':''}
    ${p.instructions?'<div class="notice">Includes project instructions from '+esc(p.instructions)+'.</div>':''}
    ${p.documents?.length?'<div class="notice">Sends '+p.documents.map(d=>esc(d.name)).join(', ')+' as PDF document'+(p.documents.length>1?'s':'')+', so '+esc(p.destination)+' sees pages, tables and pictures.</div>':''}
    ${p.agentOptions?.cloud?'<div class="notice warn"><b>Codex Cloud</b> runs this reply in '+(p.agentOptions.cloudEnv?'the cloud environment '+esc(p.agentOptions.cloudEnv):'your default cloud environment')+' and uses your ChatGPT plan’s cloud usage. It chooses its own model, permissions and web access. Changes stay in the cloud, not in '+esc(c.folder?leaf(c.folder):'this PC')+'. Turn it off in Assistant options to work locally.</div>':''}
    <p>${p.agentOptions?.cloud?'Codex Cloud':esc(model(c.id))+' · Effort '+esc(levelName(state.configs[c.id].effort))} · ${p.contextOnly?'Chat only':agents.includes(c.id)?(c.folder?'Project '+esc(c.folder):'Blank working folder')+' · '+accessLabel[p.accessLevel]:p.projectTools?'Project tools · '+esc(c.folder)+' · '+accessLabel[p.projectTools]:'Text only'}</p>
    ${p.accessLevel==='full'&&c.id==='antigravity'?'<div class="notice warn">Antigravity can run commands with your Windows permissions outside this folder.</div>':''}
    ${p.commandReview?'<div class="notice">Per-command review is enabled. Maxwell will pause and ask in chat before running any project command.</div>':''}
    ${p.contextOnly?'<div class="notice">This sends one new request using the text below. Antigravity can explain the steps. Project access, edits, skills and MCP calls are off for this reply. Your usual settings return for the next message.</div>':''}
    ${p.reviewBrief?'<div class="notice">Review the shared brief for '+esc(p.project)+' before sending.</div>':''}
    ${p.skill?'<details class="extHint"><summary>Skill for this reply · '+esc(p.skill.title)+'</summary><pre class="exCode">'+esc(p.skill.text)+'</pre></details>':''}
    ${mcpPreview(p)}
    ${p.tool?'<div class="notice warn"><b>'+esc(activeApiTool.title)+'</b> '+esc(activeApiTool.hint)+'</div>':''}
    <p>Maxwell sends the text below only when you press Send. ${agents.includes(c.id)&&!p.contextOnly?'The CLI may also read files or add its own context.':''}</p>
    <pre class="paper">${esc(p.prompt)||'Write a message or add notes first.'}</pre>`,
    btn('copyPrompt','copy','Copy text','outline')+btn('manual','edit','Paste reply','outline')+
    (box.value.trim()&&state.connections[c.id].available?btn('confirm','up','Send to '+p.destination,'primary'):btn('dismiss','','Close','primary')),true);
}
// Updates: a GitHub Release or a folder. The main process keeps download addresses and the token.
let updateInfo=null;
async function updates(refresh=true){
  if(refresh)updateInfo=await call('updateView');
  const u=updateInfo,f=u.found,github=u.source==='github';
  const result=f?(f.newer?'<div class="notice"><b>'+esc(f.title||'Maxwell '+f.version)+' is available.</b> You have '+esc(u.current)+'.</div>'+
      (f.notes?'<pre class="paper">'+esc(f.notes)+'</pre>':''):'<div class="notice">You have the latest version, '+esc(u.current)+'.</div>'):'';
  const copy=u.copy==='portable'?'<div class="notice"><b>This Maxwell runs from '+esc(u.copyFolder||'a folder')+', not from an installed copy.</b> Setup installs Maxwell in your Programs folder, and that copy is the one that updates. Chats and settings are shared between them. If Maxwell shortcuts already exist, Setup asks before replacing them. Open Maxwell from the new shortcut afterwards.</div>'
    :u.copy==='source'?'<div class="notice">This Maxwell runs from source. Setup installs a separate copy in your Programs folder.</div>':'';
  const newer=u.ready||f?.newer,installed=u.copy==='installed';
  modal('Updates',`<div class="fields"><p>Installed version: <b>${esc(u.current)}</b></p>${copy}${result}
    ${u.ready?'<div class="notice">Maxwell '+esc(u.ready.version)+' is downloaded and verified.</div>':''}
    ${newer&&installed?'<p>Update now closes Maxwell, installs the update and reopens Maxwell with your chats and tabs where they were. No Setup pages to click through.</p>':''}
    <div id="updProgress" role="status"></div>
    <details class="upd-source"><summary>Update settings · ${github?'GitHub Releases':'a folder'}</summary>
    <label>Get updates from<select id="updSource"><option value="github" ${github?'selected':''}>GitHub Releases</option><option value="folder" ${github?'':'selected'}>A folder, such as a network share or OneDrive</option></select></label>
    <div id="updGithub" ${github?'':'hidden'}><label>Repository<input id="updRepo" maxlength="140" value="${esc(u.repo)}"></label>
    <label>GitHub token (optional)<input id="updToken" type="password" autocomplete="off" placeholder="${u.token?'Leave blank to keep the saved token':'Not needed. Maxwell uses this PC’s git sign-in'}"></label>
    ${u.token?'<label class="toggle"><input id="updRemove" type="checkbox"> Forget the saved token</label>':''}
    <p>For a private repository, Maxwell uses the GitHub sign-in that git already has on this PC. It never asks for it and sends it only to GitHub. A public repository needs no sign-in. Save a token only to use a different account. It is stored with your encrypted profile.</p></div>
    <div id="updFolder" ${github?'hidden':''}><label>Folder<input id="updPath" value="${esc(u.folder)}" placeholder="Folder with Maxwell-Setup-x.y.z-x64.exe and its .sha256 file"></label>${btn('updateFolder','folder','Choose folder','outline')}</div>
    <label class="toggle"><input id="updAuto" type="checkbox" ${u.auto?'checked':''}> Check for updates when Maxwell starts</label>
    <p>Maxwell installs an update only after its download matches the release checksum. Setup backs up the current version first.</p>
    ${btn('updateSave','check','Save settings','outline')}</details></div>`,
    btn('updateCheck','sync','Check now','outline')+
    (newer?btn('updateNow','up',installed?'Update now':'Download and open Setup','primary'):btn('dismiss','','Done','primary')),true);
  $('#updSource').onchange=e=>{$('#updGithub').hidden=e.target.value!=='github';$('#updFolder').hidden=e.target.value==='github';};
}
// Summarize the earlier turns of a long chat with its own assistant.
async function compactChat(uuid){
  if(dlg.open)closeDialog(false);
  say('Summarizing earlier turns… Stop cancels it.');
  draw(await call('compactChat',{uuid}));
  say('Earlier turns summarized. The next handoff sends the summary and the last two turns.');
}
async function saveUpdates(){
  updateInfo=await call('updateSettings',{source:$('#updSource').value,repo:$('#updRepo').value.trim(),folder:$('#updPath').value.trim(),
    token:$('#updToken').value.trim(),removeToken:!!$('#updRemove')?.checked,auto:$('#updAuto').checked});
}
async function updateAction(op){
  if(op==='updateFolder'){const {folder}=await call('updateFolder');if(folder)$('#updPath').value=folder;return;}
  if(op==='updateSave'){await saveUpdates();await updates(false);return say('Update settings saved');}
  if(op==='updateCheck'){await saveUpdates();say('Checking for updates…');updateInfo=await call('updateCheck');
    state.update=updateInfo.found?.newer?{version:updateInfo.found.version}:null;notices();return updates(false);}
  if(op==='updateDownload'){document.querySelector('[data-do=updateDownload]')?.setAttribute('disabled','');say('Downloading the update…');updateInfo=await call('updateDownload');return updates(false);}
  if(op==='updateInstall'){await saveDraft();return call('updateInstall');}
  if(op==='updateNow')return updateNow();
}
// One step: check if needed, download and verify, then close, install and reopen.
let updateBusy=false;
async function updateNow(){
  if(updateBusy)return say('The update is already under way.');
  updateBusy=true;
  document.querySelectorAll('[data-do=updateNow]').forEach(b=>b.setAttribute('disabled',''));
  try{
    let info=await call('updateView');
    if(!info.ready){
      if(!info.found?.newer){say('Checking for updates…');info=await call('updateCheck');}
      if(!info.found?.newer){
        updateInfo=info;state.update=null;state.updateFailed=null;notices();
        if($('#updSource'))await updates(false);
        return say('You have the latest version, '+info.current+'.');
      }
      say('Downloading Maxwell '+info.found.version+'…');
      info=await call('updateDownload');
    }
    updateInfo=info;
    say(info.copy==='installed'?'Installing Maxwell '+info.ready.version+'. Maxwell reopens when it is done.':'Setup for Maxwell '+info.ready.version+' is ready.');
    await saveDraft();
    await call('updateInstall');
  }finally{
    updateBusy=false;
    document.querySelectorAll('[data-do=updateNow]').forEach(b=>b.removeAttribute('disabled'));
  }
}
function updateFailText(code){
  const tail=' Maxwell '+(state.updateFailed?.version||'')+' is still in place.';
  if(code===5)return 'The update did not install because Maxwell was still closing.'+tail;
  if(code===3)return 'Setup found a changed installation and left it alone.'+tail;
  if(code===2||code===4)return 'Windows could not write the update. Check free space.'+tail;
  if(code===-1)return 'Setup did not start.'+tail;
  return 'The update did not finish (Setup code '+code+').'+tail;
}
function preferences() {
  const p=state.prefs, capValue=p.contextCap||64000;
  // Other settings pages sit in a row at the top (0.75): five footer buttons did not fit.
  modal('Settings',`<p class="maxwellHome">Maxwell folder: <b>${esc(state.maxwellRoot||'Documents\\Maxwell')}</b>. Projects and chats without a project work here, and <b>MAXWELL.md</b> in it is shared context every assistant gets at the start of a conversation. ${btn('maxwellFolder','folder','Open folder','link')} ${btn('maxwellShared','note','Edit MAXWELL.md','link')} ${state.shared?.status==='pending'?btn('sharedReview','eye','Review the changed MAXWELL.md','link'):state.shared?.status==='approved'?'<small>In use.</small>':state.shared?.status==='declined'?btn('sharedReview','eye','Kept off · review','link'):''}</p><div class="settingsPages">${btn('updates','','Updates','outline')+btn('telegram','','Telegram','outline')+btn('liveChecks','','Live checks','outline')+btn('gather','','Bring in','outline','Bring everything into Maxwell')+btn('diagnostics','','Diagnostics','outline')}</div><div class="fields"><label>Appearance<select id="theme">${Object.keys(gambitThemes).map(t=>'<option '+(p.theme===t?'selected':'')+' value="'+t+'">'+gambitThemes[t][0]+'</option>').join('')}</select></label>
    <label>Handoff context limit<select id="contextCap">
      <option value="64000" ${capValue===64000?'selected':''}>Standard · 64,000 characters (~16k tokens)</option>
      <option value="128000" ${capValue===128000?'selected':''}>Extended · 128,000 characters (~32k tokens)</option>
      <option value="256000" ${capValue===256000?'selected':''}>Large · 256,000 characters (~64k tokens)</option>
    </select></label>
    <label>Local model context window (tokens)<input id="localContext" type="number" min="2048" max="262144" step="1024" value="${p.localContext||8192}"></label>
    <p>Local servers often run a small context window and silently drop the start of a longer prompt. Maxwell sizes handoffs to local models to fit, leaving room for the reply. Match the window your server uses, such as Ollama’s num_ctx.</p>
    <label>Warn when usage reaches (%)<input type="number" id="threshold" min="1" max="100" value="${p.threshold}"></label>
    <label class="toggle"><input id="logs" type="checkbox" ${p.readLogs?'checked':''}> Read recent Codex, Claude and OpenCode usage from this PC</label>
    <p>Maxwell scans portions of recent session files for usage numbers and discards message text. Set daily budgets in Connections.</p>
    <label class="toggle"><input id="autoQuota" type="checkbox" ${p.autoQuota?'checked':''}> Refresh signed-in Codex and Antigravity limits every 10 minutes</label>
    <label>When an assistant reaches a limit, continue with</label><div class="fallbackRow">${[0,1,2].map(i=>'<select id="fallback'+i+'" aria-label="Fallback '+(i+1)+'"><option value="">'+(i?'Then nothing':'Nothing · show the error')+'</option>'+all.map(id=>'<option value="'+id+'"'+((p.fallback||[])[i]===id?' selected':'')+'>'+esc(metalabel(id))+'</option>').join('')+'</select>').join('')}</div>
    <p>When a reply is refused for a usage, rate or credit limit before it changed anything or used a tool, Maxwell sends the same request in the same chat to the first assistant here that is set up, below your usage warning and within its spending limit. The reply says which assistant answered. Each assistant uses its own quota or credit. Comparisons never switch.</p>
    <p>Checks use each CLI’s account connection without sending a prompt.</p>
    <label class="toggle"><input id="autoWebMedia" type="checkbox" ${p.autoWebMedia===true?'checked':''}> Run media requests in Gemini without review</label>
    <p>Media requests use your Google account in Maxwell. Both /animate and /film upload this chat’s last Gemini image. A film uses two requests, one for video and one for music. Plan limits apply. Turn this off to review each request.</p>
    <label class="toggle"><input id="reviewCommands" type="checkbox" ${p.reviewCommands===true?'checked':''}> Let Claude, Antigravity and API assistants request project commands, approved one at a time in chat (Project edits mode)</label>
    <label class="toggle"><input id="apiProjectTools" type="checkbox" ${p.apiProjectTools!==false?'checked':''}> Give API assistants project tools for the chat’s linked folder</label>
    <label class="toggle"><input id="showReasoning" type="checkbox" ${p.showReasoning===true?'checked':''}> Show a summary of the reasoning under replies: OpenAI, Claude, Grok and Gemini API, Codex, Claude Code, Grok Build, OpenCode, and Antigravity when it runs over ACP</label>
    <label class="toggle"><input id="pdfDocuments" type="checkbox" ${p.pdfDocuments===true?'checked':''}> Send attached PDFs to OpenAI, Claude, Antigravity and OpenCode as documents, so they see pages, tables and pictures</label>
    <p>The reasoning summary stays collapsed under each reply and is never sent to other assistants. OpenAI may ask you to verify your organization first. PDFs as documents can cost more tokens than their text; up to 5 PDFs and 32 MB per message.</p>
    <p>OpenAI, Anthropic, Grok, Nyquest and local models can then list, read and search project files, and with Project edits change them, like the coding assistants. Files such as .env and keys are never shared. Turn this off to send only attached snapshots.</p>
    <p>Lets Claude Code and Antigravity run tests and checks through an inline Maxwell approval card instead of granting blanket Full access.</p>
    <label class="toggle"><input id="spellcheck" type="checkbox" ${p.spellcheck!==false?'checked':''}> Check spelling as you type · right-click an underlined word for suggestions</label>
    <label>Voice input<select id="voiceEngine"><option value="windows" ${p.voiceEngine!=='moonshine'?'selected':''}>Windows dictation · your Windows language</option><option value="moonshine" ${p.voiceEngine==='moonshine'?'selected':''}>Moonshine · offline, English only</option></select></label>
    <label>OCR also reads<select id="ocrLanguage"><option value="">English only</option></select></label>
    <p id="ocrLanguageNote">OCR always reads English. A second language downloads its model once, the first time OCR uses it.</p>
    <p id="voiceModelNote">Both recognize speech on this PC and never save audio. Moonshine downloads its model once, the first time you use voice with it.</p>
    <label class="toggle"><input id="notifications" type="checkbox" ${p.notifications!==false?'checked':''}> Show a Windows notification when a reply finishes or needs approval while you are elsewhere</label>
    <label class="toggle"><input id="closeToTray" type="checkbox" ${p.closeToTray!==false?'checked':''}> Keep Maxwell running in the notification area when you close the window</label>
    <label class="toggle"><input id="startWithWindows" type="checkbox" ${p.startWithWindows===true?'checked':''}> Start Maxwell in the notification area when you sign in to Windows</label>
    <label class="toggle"><input id="quickKey" type="checkbox" ${p.quickKey!==false?'checked':''}> Ctrl + Alt + M opens Maxwell on a new message from any app</label>
    <p id="desktopNote">Like the Claude and Codex apps, closing the window leaves Maxwell running in the notification area, so replies, schedules and Telegram carry on. Click the Maxwell icon there to open it again. To exit, right-click the icon → Quit Maxwell, or press Ctrl + Q. With this off, closing the window quits. Zoom is <span id="zoomNow">${Math.round((p.zoom||1)*100)}%</span>: Ctrl + plus, Ctrl + minus, Ctrl + 0 to reset, or Ctrl + mouse wheel.</p>
    <label class="toggle"><input id="checkpoints" type="checkbox" ${p.checkpoints!==false?'checked':''}> Save an undo snapshot before agents edit a project</label>
    <label class="toggle"><input id="toolBridge" type="checkbox" ${p.toolBridge!==false?'checked':''}> Give Codex and Claude Code reviewed tools directly (up to 50 calls per reply, no restarts)</label>
    <label>Open links in<select id="linkTarget"><option value="ask" ${(p.linkTarget||'ask')==='ask'?'selected':''}>Ask each time</option><option value="gambit" ${(p.linkTarget||'ask')==='gambit'?'selected':''}>The Maxwell viewer</option><option value="browser" ${(p.linkTarget||'ask')==='browser'?'selected':''}>My default browser</option></select></label>
    <label class="toggle"><input id="nativeSessions" type="checkbox" ${p.nativeSessions!==false?'checked':''}> Continue each assistant’s own session between messages</label>
    <p>When the same assistant answers again with the same project, access and model, Maxwell resumes its Codex, Claude or Antigravity session and sends only your new message. It keeps what the agent already read and learned, and reuses the provider’s prompt cache. Each CLI then keeps session files in its own folder on this PC, outside Maxwell’s encrypted profile. Switching assistants, branching or changing settings sends the full conversation again.</p>
    <p>Maxwell ${esc(state.version||'')} · Conversations and keys use Windows profile encryption. Exported Markdown and clipboard copies are plain text.</p></div>`,
    btn('savePrefs','check','Save settings','primary'));
  $('#theme').oninput=$('#theme').onchange=e=>sampleTheme(e.target.value);
  voiceModelNote();
  ocrLanguageOptions();
  desktopNote();
}
// Keyboard shortcuts (0.90): Ctrl + / or Ctrl + K → Keyboard shortcuts.
const SHORTCUTS=[
  ['Chats',[['Ctrl + N','New chat'],['Ctrl + Shift + N','New temporary chat'],['Ctrl + Tab · Ctrl + Shift + Tab','Next or previous tab'],['Ctrl + 1 … 9','Go to a tab'],['Ctrl + W','Close the tab'],['Ctrl + F','Find in this chat'],['Ctrl + K','Search chats and run commands']]],
  ['Message box',[['Enter · Shift + Enter','Send · new line'],['/','Saved prompts and commands'],['@','Attach a project file'],['Ctrl + Shift + Space','Voice input']]],
  ['Open',[['Ctrl + P','Projects'],['Ctrl + O','Files'],['Ctrl + G','Swarm'],['Ctrl + J','Tool library'],['Ctrl + Shift + M','Plugins & MCP'],['Ctrl + Shift + B','Browser'],['Ctrl + `','PowerShell'],['Ctrl + /','This list']]],
  ['Window',[['Ctrl + plus · Ctrl + minus · Ctrl + 0','Zoom in, out, reset'],['Ctrl + Alt + M','Open Maxwell on a new message, from any app'],['Ctrl + Q','Quit Maxwell']]]];
function shortcutsSheet(){
  modal('Keyboard shortcuts','<div class="shortcutSheet">'+SHORTCUTS.map(([group,rows])=>'<section><h3>'+esc(group)+'</h3><dl>'+rows.map(([k,v])=>'<dt>'+k.split(' · ').map(x=>'<kbd>'+esc(x)+'</kbd>').join(' ')+'</dt><dd>'+esc(v)+'</dd>').join('')+'</dl></section>').join('')+'</div>',btn('dismiss','','Done','primary'),true);
}
// Settings (0.89): say when another app already uses Ctrl + Alt + M.
async function desktopNote(){
  const d=await call('desktopStatus').catch(()=>null), note=$('#desktopNote');
  if(!d||!note)return;
  if(d.quickKeyTaken&&!$('#quickKeyTaken'))note.insertAdjacentHTML('beforeend',' <b id="quickKeyTaken">Another app is using Ctrl + Alt + M, so the shortcut is off until that app lets it go.</b>');
}
// OCR languages in Settings (0.73): fill the list, show what is downloaded.
async function ocrLanguageOptions(remove){
  const o=await call('ocrLanguages',remove?{remove:true}:undefined), select=$('#ocrLanguage'), note=$('#ocrLanguageNote');
  if(!select||!note)return;
  if(!select.dataset.loaded){
    select.insertAdjacentHTML('beforeend',o.languages.map(l=>'<option value="'+esc(l.code)+'"'+(l.code===o.chosen?' selected':'')+'>'+esc(l.name+' · '+l.mb+' MB')+'</option>').join(''));
    select.dataset.loaded='1';
  }
  const have=o.languages.filter(l=>l.installed);
  note.innerHTML=esc('OCR always reads English. A second language downloads its model once from the tesseract.js language data (Apache-2.0), the first time OCR uses it, and checks it against a fixed checksum. ')+
    (have.length?esc('Downloaded: '+have.map(l=>l.name).join(', ')+'. ')+btn('ocrLanguagesRemove','trash','Remove them','link'):'');
}
// Moonshine model status in Settings (0.69).
async function voiceModelNote(remove){
  const m=await call('voiceModel',remove?{remove:true}:undefined), note=$('#voiceModelNote');
  if(!note)return;
  note.innerHTML=esc('Both recognize speech on this PC and never save audio. ')+(m.ready
    ?esc('The Moonshine model is downloaded ('+m.mb+' MB). ')+btn('voiceModelRemove','trash','Remove it','link')
    :esc('Moonshine downloads its model ('+m.mb+' MB, MIT licensed) from Hugging Face once, the first time you use voice with it, and checks every file.'));
}
let lastDiagnostics=null;
async function showDiagnostics() {
  lastDiagnostics=await call('diagnostics');
  const rows=lastDiagnostics.entries||[];
  const table=rows.length
    ? '<table class="diagTable"><thead><tr><th>Time</th><th>Provider</th><th>Action</th><th>Result</th><th>Timing</th><th>Model</th></tr></thead><tbody>'+
      rows.map(r=>'<tr><td>'+esc(shortTime(r.at))+'</td><td>'+esc(metalabel(r.provider)||r.provider)+'</td><td>'+esc(r.kind)+'</td><td class="diag-'+esc(r.outcome)+'">'+
        esc([r.outcome,r.httpStatus?'HTTP '+r.httpStatus:'',r.code].filter(Boolean).join(' · '))+'</td><td>'+esc(r.durationMs+' ms')+'</td><td class="ell">'+esc(r.model||'—')+'</td></tr>').join('')+
      '</tbody></table>'
    : '<p>No activity recorded yet in this session.</p>';
  const crashes=lastDiagnostics.crashes||[];
  const crashTable=crashes.length?'<h3>Errors and crashes</h3><table class="diagTable"><thead><tr><th>When</th><th>Where</th><th>Error</th><th>Version</th></tr></thead><tbody>'+
    crashes.map(r=>'<tr><td>'+esc(stamp(r.at))+'</td><td>'+esc(({main:'App',promise:'App',renderer:'Window',child:'Helper',unresponsive:'Freeze'})[r.kind]||r.kind)+'</td><td class="ell" title="'+esc((r.where||[]).join(' ← '))+'">'+esc(r.name+(r.code?' '+r.code:'')+': '+r.message)+'</td><td>'+esc(r.version||'')+'</td></tr>').join('')+'</tbody></table>'+
    '<p>Saved beside your profile with paths, addresses and user names removed. Clear removes them.</p>':'';
  const old=lastDiagnostics.oldCopies;
  const oldNote=old?'<h3>Old profile copies</h3><p>When Maxwell 0.76 moved your profile to its new key it kept the earlier files, untouched, in <b>Profile before 0.76</b> ('+old.files+' files, '+pictureSize(old.bytes)+'). They still hold chats and keys you deleted since. Remove them once Maxwell has been working well for you.</p>'+btn('oldProfileRemove','trash','Remove old copies','outline'):'';
  modal('Local diagnostics','<p>Memory-only session telemetry for troubleshooting. Prompts, replies, API keys, file paths and tool arguments are never recorded.</p>'+table+crashTable+oldNote,
    (rows.length||crashes.length?btn('clearDiagnostics','trash','Clear','outline')+btn('copyDiagnostics','copy','Copy summary','outline'):'')+btn('dismiss','','Done','primary'),true);
}
function choose() {
  modal('Switch assistant','<p>Your draft and files stay with this conversation. Selecting an assistant sends nothing.</p><div class="choices">'+
    all.map(id=>btn('switch','',logo(id,25)+'<span><b>'+metalabel(id)+'</b><small>'+esc(model(id))+'</small></span><small>'+status(id)+'</small>'+(id===state.chat.id?icon('check'):''),id===state.chat.id?'selected':'','',id)).join('')+
    btn('openChatGPT','',logo('chatgpt',25)+'<span><b>ChatGPT</b><small>Web app · separate session and manual handoff</small></span>'+icon('globe'))+'</div>',btn('connect','plug','Connections','outline'));
}
// Per-project memory (0.43): notes for every chat that uses this folder.
async function projectMemory(extra=''){
  const m=await call('projectMemory');
  const value=[m.text,extra.trim()].filter(Boolean).join('\n\n');
  if(value.length>m.limit)throw Error('That is too long for project memory. Select a shorter part of the reply first.');
  modal('Project memory · '+esc(m.name),'<p>Maxwell adds these notes to every request in chats that use <b>'+esc(m.name)+'</b>, for any assistant. Keep facts, conventions and decisions here. They are stored encrypted in your Maxwell profile, not in the folder.</p>'+
    '<textarea autofocus rows="10" id="memoryText" maxlength="'+m.limit+'" placeholder="For example: Run npm test before committing. The API lives in server/. Use British spelling in the docs.">'+esc(value)+'</textarea>'+
    (m.updated?'<p class="hint">Last saved '+esc(new Date(m.updated).toLocaleString())+'</p>':''),btn('saveMemory','check','Save project memory','primary'));
  const box=$('#memoryText');if(box&&extra){box.focus();box.setSelectionRange(box.value.length,box.value.length);box.scrollTop=box.scrollHeight;}
}
// The text selected inside one reply, if any.
function replySelection(n){
  const sel=getSelection(),article=document.getElementById('turn-'+n);
  if(!sel||sel.isCollapsed||!article)return '';
  const range=sel.getRangeAt(0);
  return article.contains(range.commonAncestorContainer)?sel.toString().trim():'';
}
function notes(extra='') {
  const value=[state.chat.notes,extra].filter(Boolean).join('\n\n');
  if(value.length>8000) throw Error('That reply is too long. Copy a shorter excerpt into notes.');
  modal('Pinned notes','<p>Keep decisions, constraints and next steps in every handoff for this chat.</p><textarea autofocus rows="8" id="notes" maxlength="8000" placeholder="What should every assistant remember?">'+esc(value)+'</textarea>',btn('saveNotes','check','Save notes','primary'));
}
async function findChats() {
  const text=$('#search').value;
  const list=await call('search',{text});
  if($('#search')?.value!==text)return;
  $('#results').innerHTML=list.map(x=>btn('match','chat','<span><b>'+esc(x.title)+'</b><small>'+esc(x.snippet)+'</small></span>','','',x.uuid+'/'+x.index)).join('')||'<p>No matching chats.</p>';
}
function guide() {
  modal('How handoffs work',`<div class="guide"><h3>1. Start or import a chat</h3><p>Choose an assistant on the right. Import a ChatGPT, Claude or Grok export, Gemini activity from Google Takeout, an individual Codex, Claude Code or Grok Build session, or a text transcript. Check the imported conversation before sharing.</p>
  <h3>Run chats together</h3><p>Press Ctrl + N for another chat with the same assistant. While a reply is running, choose any assistant on the right to start a separate chat. Ctrl + Tab cycles through open conversations. Stop affects only the selected reply. Closing a finished tab keeps it in history.</p>
  <h3>2. Keep important details close</h3><p>Pin notes and attach text snapshots. Reattach changed files. A project folder lets coding assistants work with the current files. Only select trusted folders. Hosted assistants process messages remotely.</p>
  <h3>3. Change assistants</h3><p>Choose another assistant and send your next message. Review exactly what Maxwell passes along. Return to any assistant and it receives the intervening conversation. Long histories are excerpted with a warning.</p>
  <h3>Need a native feature?</h3><p>Open the terminal beside the send button for interactive CLI tools, or choose Browser for the provider’s site. Copy a handoff and paste the reply to bring separate work into Maxwell. External histories do not update automatically.</p></div>`,
  btn('import','import','Import chat','outline')+btn('dismiss','check','Got it','primary'));
}
async function transmit(confirmed,asChat=false) {
  if(preparing||navigating||sending||state.running||!box.value.trim())return;
  const ticket={};
  preparing=ticket;
  try{return await prepareMessage(confirmed,asChat);}
  finally{if(preparing===ticket)preparing=false;}
}
async function prepareMessage(confirmed,asChat){
  const uuid=state.chat.uuid,text=box.value;
  if(!confirmed&&/^\/colab(?:\s+(?:usage|project))?$/i.test(text.trim())){
    box.value='';resize();await saveDraft();
    if(uuid!==state.chat.uuid)return;
    if(/usage$/i.test(text.trim()))return colabUI.panel();
    if(/project$/i.test(text.trim()))return colabUI.project();
    return extensionUI.action('ext:colab');
  }
  // /swarm [ask|code|review|research] <goal> opens the Swarm launcher with the goal filled in.
  const swarming=/^\/swarm(?:\s+([\s\S]*))?$/i.exec(text.trim());
  if(!confirmed&&swarming){
    box.value='';resize();await saveDraft();
    if(uuid!==state.chat.uuid)return;
    const m=/^(ask|code|review|research)\b\s*([\s\S]*)$/i.exec((swarming[1]||'').trim());
    return swarmAction('swarm',{preset:m?.[1].toLowerCase(),goal:(m?m[2]:swarming[1]||'').trim()});
  }
  const comparing=/^\/compare(?:\s+([\s\S]*))?$/i.exec(text.trim());
  if(!confirmed&&comparing){
    box.value='';resize();await saveDraft();
    if(uuid!==state.chat.uuid)return;
    return compareUI.open(comparing[1]||'');
  }
  if(!confirmed&&/^\/compact$/i.test(text.trim())){
    box.value='';resize();await saveDraft();
    if(uuid!==state.chat.uuid)return;
    return compactChat(uuid);
  }
  const picker=/^\/(plugins?|mcp|skills?)$/i.exec(box.value.trim());
  if(picker&&!confirmed){
    const cmd=picker[1].toLowerCase(),agent=agents.includes(state.chat.id);
    box.value='';resize();await saveDraft();
    return extensionUI.action('ext:slash',cmd==='mcp'?'shared':!agent?'chat':cmd.startsWith('skill')?'skills':'plugins');
  }
  await saveDraft();
  // Explicit animation commands must never fall through to chat, an active
  // API tool or a previously opened handoff confirmation.
  const animation=animationIntent(box.value,state.chat);
  if(animation?.error)throw Error(animation.error);
  if(animation){
    if(!confirmed&&!asChat&&state.prefs.autoWebMedia===true&&!state.chat.files.length)
      return runGemini({...animation,fromChat:true,automatic:true});
    return reviewAnimation(animation);
  }
  if(!confirmed&&!asChat&&!selectedTool()&&!state.mcp?.skill&&!state.mcp?.names.length){
    const intent=webMediaIntent(box.value);
    if(intent){
      if(state.prefs.autoWebMedia===true&&!state.chat.files.length)
        return runGemini({...intent,fromChat:true,automatic:true});
      return reviewWebMedia(intent.kind,intent.prompt);
    }
    // A deliberate slash command should never be forwarded to another service
    // just because it requires review (for example a reference to a file).
    const explicit=/^\/(image|picture|img|draw|video|clip|music|song)(?:\s+([\s\S]*))?$/i.exec(box.value.trim());
    if(explicit){
      const kind=/^(video|clip)$/i.test(explicit[1])?'video':/^(music|song)$/i.test(explicit[1])?'music':'image';
      if(explicit[2]?.length>8000)throw Error('Shorten the media prompt to 8,000 characters.');
      reviewWebMedia(kind,explicit[2]||'');
      if(explicit[2])say('Check the prompt. Gemini receives only this text.');
      return;
    }
  }
  if(!state.connections[state.chat.id].available) return setup();
  const p=confirmed?pendingPreview:await call('preview',{uuid,text,tool:selectedTool()});
  if(!p||uuid!==state.chat.uuid||box.value!==text||state.running)return;
  // Stop only for something to approve. Usage warnings already show above the composer.
  // Codex Cloud uses the plan's cloud usage: confirm every send (0.53).
  if(!confirmed && (p.reviewBrief||p.tool||p.skill||p.mcp?.names.length||p.agentOptions?.cloud)) return preview(true);
  if(dlg.open) closeDialog();
  if(!confirmed&&(p.compacted||p.skipped))say((p.compacted+p.skipped)+' earlier turns shortened to fit. Pin essential details in notes.');
  await dispatchChat('send',{uuid,text,signature:p.signature,tool:p.tool,contextOnly:p.contextOnly});
}

// The browser renderer owns the tab controls. Keep the chat mounted behind it.
let webId='';
function openSite(id,route,feature,prompt) {
  return browserWorkspace.open(id,route,feature,prompt);
}
async function openBrowserProject(key){
  const {id,route}=await call('projectWeb',{key});
  await openSite(id,route);
  state.quickProjects=(await call('projectVisited',{key})).quickProjects;
  sidebar();
}
const planningBusy = () => typeof isPlanning === 'function' ? isPlanning() : false;
async function act(op,arg='') {
  if(['minimize','maximize','close','quit'].includes(op)) { if(op==='close'||op==='quit')await saveDraft(); return call(op); }
  if(webId==='generation')return geminiControl(op,arg);
  if(op.startsWith('site') || op==='allowSave' || op==='browser' || op==='openChatGPT')
    return browserWorkspace.action(op,arg);
  if(op==='side'||op==='inspect'||op==='showChats') {
    const l=$('#layout');
    if(op==='showChats'){l.classList.remove('hide');chatPanel.act('panelTab','chats');inspector();$('#chatFilter')?.focus();}
    else l.classList.toggle(op==='side'?'fold':'hide');
    try{localStorage.setItem(layoutKey,JSON.stringify({fold:l.classList.contains('fold'),hide:l.classList.contains('hide')}));}catch{}
    return;
  }
  if(op==='navMore') {
    try{localStorage.setItem(navKey,navOpen()?'0':'1');}catch{}
    const open=navOpen(),b=$('#nav [data-do=navMore]');
    $('#navExtra').hidden=!open;
    b.classList.toggle('open',open);b.innerHTML=icon('down')+(open?'Less':'More');
    return;
  }
  if(op==='dismiss'&&!generating&&!planningBusy()) {
    if(projectPending()&&!$('#discardBrief')){
      const discard=document.createElement('button');discard.type='button';discard.id='discardBrief';discard.dataset.do='discardBrief';discard.textContent='Discard edits';
      $('.dlgfoot').append(discard);say('The brief has unsaved changes.');return;
    }
    if(projectPending()){say('Save the brief or discard edits.');return;}
    return closeDialog();
  }
  if(op==='discardBrief')return closeDialog();
  if(op==='stop') return call('stop',{uuid:state.chat.uuid,request:state.chat.pending?.request});
  if(op==='reviewCall'){
    if(state.review)extensionUI.review('extensionReview',state.review,true);
    return;
  }
  if(op==='extStop') return call('extensionStop');
  if(planningBusy())return;
  if(swarmActive()&&op.startsWith('swarm'))return swarmAction(op,arg);
  if(op==='queueSend'||op==='interrupt'){
    const text=box.value.trim(),uuid=state.chat.uuid;
    if(!text)return;
    const r=await call(op==='queueSend'?'queue':'interrupt',{uuid,text});
    box.value='';resize();draw(r.view);
    return say(op==='queueSend'?'Sends after this reply finishes.':'Stopping. Your update sends next.');
  }
  if(op==='queueClear'){
    const r=await call('queueClear',{uuid:state.chat.uuid});
    draw(r.view);box.value=(box.value.trim()?box.value+'\n\n':'')+r.text;resize();box.focus();
    return saveDraft();
  }
  // A busy chat (a reply or, since 0.81, a swarm) keeps other chats working.
  const parallel=state.running&&!state.exclusive;
  // Only actions that change the running reply's chat, folder, access or undo
  // history wait. Settings and the rest also work during a swarm or plan.
  // Choosing another assistant while this chat replies opens a new chat on it (see 'switch').
  const waits=['optionToggle','folder','setFolder','clearFolder','chatFolderAdd','chatFolderRemove','edits','saveAccess','saveAgentOptions','runCodexReview','sendClaudeCloud','choose','remove','delete','compactChat','compactClear',
    'diffRevert','diffCommit','manual','readerBuild','retryContext','chatOnly','checkFix','pickModel','pickEffort'];
  const appWide=['palette','paletteGo','prefs','savePrefs','themes','saveTheme','sampleTheme','updates','updateCheck','updateSave','updateDownload','updateFolder','updateInstall','updateNow','whatsNew',
    'dismissUpdated','telegram','telegramFind','telegramPick','telegramTest','telegramSave','inbox','inboxRead','usage','spending','spendSave',
    'diagnostics','copyDiagnostics','clearDiagnostics','oldProfileRemove','oldProfileRemoveNow','liveChecks','liveCheck','liveChecksCopy','liveCheckRun','liveChecksAll','gather','gatherScan','gatherGo','gatherImports','gatherShortcuts','gatherShortcutsNow','gatherRestore','gatherCleanAll','gatherCleanNone','gatherClean','gatherCleanBack','gatherCleanupNow','panelTab','panelSort','panelFold','panelPick','panelPickOne','panelPickGroup','panelPickAll','panelPickNone','panelDelete','panelDeleteNow','panelArchive','showChats','maxwellFolder','maxwellShared','sharedReview','sharedUse','sharedOff','guide','schedules','scheduleNew','scheduleEdit','scheduleSave','scheduleOpen','scheduleDelete',
    'scheduleDeleteConfirm','copyReply','search','match','chatList','menu','export','connect','previewOpen','previewReload','previewShot','voice','voiceModelRemove','ocrLanguagesRemove','memory','rememberReply','saveMemory','prompts','promptNew','promptEdit','promptSave','promptDelete','promptFrom','promptUse','archiveChat','unarchiveChat','find','zoomIn','zoomOut','zoomReset','keepChat','shortcuts'];
  if(sending||preparing)throw Error('Wait a moment while the message is sent.');
  if(swarmHere()&&[...waits,'send','confirm','queueSend','interrupt','retry'].includes(op))throw Error('This chat is running a swarm. Open another chat to keep working, or stop the swarm.');
  if(state.running&&parallel&&waits.includes(op))throw Error('Finish or stop this reply first. Use Stop & send to change direction.');
  if(state.running&&!parallel&&!appWide.includes(op))throw Error('Finish or stop the current request first. Settings and themes still work.');
  const c=state.chat, id=c.id;
  if(op==='send'||op==='confirm') return transmit(op==='confirm');
  await saveDraft();
  if(op==='extensions'||op.startsWith('ext:'))return extensionUI.action(op,arg);
  if(op==='clearTools'||op==='clearSkill'){
    const shared=op==='clearTools'&&state.mcp?.sharedNames?.length;
    await call('extension',{uuid:c.uuid,id:c.id,action:op});
    state.mcp=(await call('view')).mcp;composer();
    if(shared)say('Detached tools for '+metalabel(id)+' and stopped sharing in this chat.');
    return;
  }
  if(op.startsWith('swarm'))return swarmAction(op,arg);
  if(op==='projects')return projects();
  if(op==='openProjectQuick'){
    const item=state.quickProjects?.find(p=>p.key===arg);
    if(!item)return projects();
    return item.web?openBrowserProject(arg):change('projectOpen',{key:arg},true);
  }
  if(op.startsWith('project'))return projectAction(op,arg);
  switch(op) {
    case 'webRecover':
    case 'webGenerate':{
      const form=$('#mediaForm');
      if(!form||form.dataset.mode!=='account'||form.dataset.kind!==arg)return;
      const prompt=$('#mediaPrompt').value.trim();
      if(!prompt)throw Error('Enter a prompt before generating.');
      if(form.dataset.animate)return submitAnimation(form,prompt,op==='webRecover');
      cachePrompt();
      const source={kind:arg,prompt,fromChat:form.dataset.review==='chat'};
      if(op==='webRecover')return runGemini({...source,recover:true});
      return runGemini({...source,auto:$('#webAuto').checked});
    }
      case 'chatOnly':
      case 'webSendChat':return transmit(false,true);
    case 'copyMediaPrompt':{
      const prompt=$('#mediaPrompt').value;
      if(!prompt.trim())throw Error('Describe what to generate.');
      await call('copy',prompt);
      return say('Prompt copied');
    }
    case 'openGoogleKey':return openSite('google','apikey');
    case 'studio': return studio();
    case 'ultraBenefits':return openSite('google','membership');
    case 'studioGroup': return studioGroup(arg);
    case 'studioWeb': return studioWeb(arg);
    case 'media': return mediaEditor(arg);
    case 'mediaSettings':return mediaSettings(arg);
    case 'saveMediaSettings':return saveMediaSettings(arg);
    case 'makeMedia':return makeMedia();
    case 'mediaPreview':return mediaPreview(Number(arg));
    case 'mediaReveal':return call('mediaReveal',{index:Number(arg)});
    case 'themes':return themes();
    case 'sampleTheme':return sampleTheme(arg);
    case 'saveTheme':return change('theme',{theme:themeSample});
    case 'branch':case 'retry':return change('branch',{index:Number(arg),retry:op==='retry'},true);
    case 'library':return openLibrary(arg);
    case 'filterTools':catalogId=arg;catalogGroup='';return listTools();
    case 'pinTool':case 'pinDetail':return pinTool(Number(arg),op==='pinDetail');
    case 'toolDetails':return toolInfo(Number(arg));
    case 'useTool':return useTool(Number(arg));
    case 'backToLibrary':return openLibrary('',true);
    case 'clearTool':activeApiTool=null;return composer();
    case 'source': {
      const r=catalogRecords[Number(arg)];
      if(r.channel!=='web')return call('openLink',r.item.source);
      const result=await window.relay.site('source',r.item.id,websiteTools.indexOf(r.item));
      if(result?.error)throw Error(result.error);
      return;
    }
    case 'externalSite':return externalSite(Number(arg));
    case 'contextCopy': {
      const p=await call('preview',{text:box.value});
      if(!p.prompt)throw Error('Add a draft, chat or notes first.');
      await call('copy',p.prompt);say('Copied to the clipboard'+(p.skipped||p.compacted?' with excerpts':''));break;
    }
    case 'new':case 'newTab': return change('new',{},true);
    case 'newTemporary': return change('new',{temporary:true},true);
    case 'shortcuts': return shortcutsSheet();
    case 'keepChat': await change('keepChat',{}); return say('Kept. It is in your chat list now.');
    // 0.89: saved prompts, archive, find and zoom.
    case 'prompts':case 'promptNew':case 'promptEdit':case 'promptSave':case 'promptDelete':case 'promptFrom':case 'promptUse': return composerMenu.act(op,arg);
    case 'archiveChat':case 'unarchiveChat':{
      const uuid=arg||c.uuid, row=state.list.find(t=>t.uuid===uuid), archived=op==='archiveChat';
      draw(await call('archive',{uuids:[uuid],archived}));
      if(archived&&openTabs.includes(uuid)&&uuid!==state.chat.uuid){openTabs=openTabs.filter(u=>u!==uuid);chatTabs(true);}
      return say((row?'“'+row.title+'”':'The chat')+(archived?' archived. Find it under Archived in All chats.':' is back in your chat list.'));
    }
    case 'find': return findBar.open();
    case 'zoomIn':case 'zoomOut':case 'zoomReset':{
      const v=await call('zoom',op==='zoomIn'?1:op==='zoomOut'?-1:0);
      return say('Zoom '+v+'%');
    }
    case 'closeTab':return closeTab(arg);
    case 'chatList':return chatList();
    case 'open':
      if(arg===state.chat.uuid){
        if(dlg.open)closeDialog();
        if(state.review)extensionUI.review('extensionReview',state.review,true);
        else if(!state.running)box.focus();
        return;
      }
      return change('open',{uuid:arg},true);
    case 'match': {
      const [uuid,index]=arg.split('/');
      await change('open',{uuid},true);
      $('#turn-'+index)?.scrollIntoView({block:'center'});
      break;
    }
    case 'choose': return choose();
    case 'pickModel':return openPicker('model');
    case 'pickEffort':return openPicker('effort');
    case 'switch':
      await change(parallel?'new':'switch',{id:arg},parallel);
      if(!possible(arg)) setup(arg);
      else box.focus();
      break;
    case 'menu':
      modal('Chat actions',`<div class="fields"><label>Chat title<input id="title" autofocus value="${esc(c.title)}" maxlength="120"></label><div class="row">
        ${btn('star','star',c.starred?'Unstar':'Star','outline')+btn('export','export','Export Markdown','outline')+btn('delete','trash','Delete','danger')}</div><p>Exports include chat text, notes and file snapshots in plain text.</p></div>`,btn('rename','check','Save title','primary'));
      break;
    case 'star': return change('star');
    case 'rename': return change('rename',{text:$('#title').value});
    case 'delete':
      return modal('Delete this chat?', '<p>Its transcript, draft, notes and snapshots will be removed from Maxwell. Project files, swarm history, provider records and usage counts remain.</p>',btn('dismiss','','Cancel','outline')+btn('remove','trash','Delete chat','danger'));
    case 'remove': return change('delete',{},true);
    case 'search':
      modal('Search chats','<input autofocus id="search" maxlength="200" placeholder="Search titles, messages and pinned notes"><div class="results" id="results"></div>');
      $('#search').oninput=()=>findChats().catch(e=>say(e.message));await findChats();break;
    case 'guide': return guide();
    case 'prefs': return preferences();
    case 'checkFix':{
      const {text}=await call('checkFixText');
      box.value=text;resize();box.focus();
      return say('The check output is in the message box. Review it, then send.');
    }
    case 'compactChat': return compactChat(arg);
    case 'compactClear': await change('compactClear',{uuid:arg}); return say('Summary removed. Handoffs send excerpts again.');
    case 'savePrefs': return change('prefs',{threshold:Number($('#threshold').value),theme:$('#theme').value,contextCap:Number($('#contextCap').value),readLogs:$('#logs').checked,autoQuota:$('#autoQuota').checked,autoWebMedia:$('#autoWebMedia').checked,reviewCommands:$('#reviewCommands').checked,nativeSessions:$('#nativeSessions').checked,checkpoints:$('#checkpoints').checked,toolBridge:$('#toolBridge').checked,linkTarget:$('#linkTarget').value,notifications:$('#notifications').checked,apiProjectTools:$('#apiProjectTools').checked,showReasoning:$('#showReasoning').checked,pdfDocuments:$('#pdfDocuments').checked,spellcheck:$('#spellcheck').checked,closeToTray:$('#closeToTray').checked,startWithWindows:$('#startWithWindows').checked,quickKey:$('#quickKey').checked,voiceEngine:$('#voiceEngine').value,...($('#ocrLanguage')?.dataset.loaded&&{ocrLanguage:$('#ocrLanguage').value}),localContext:Number($('#localContext').value),fallback:[...new Set([0,1,2].map(i=>$('#fallback'+i).value).filter(Boolean))]});
    case 'usage': return usage();
    case 'spending': return spendUI.panel();
    case 'worktree': return branchUI.open();
    case 'inbox': return inboxUI.open();
    case 'palette': return paletteUI.open();
    case 'paletteGo': return paletteUI.go(arg);
    case 'inboxRead': await change('inboxRead'); return inboxUI.open();
    case 'compareNew':case 'compareStart':case 'compare':case 'compareRefresh':case 'compareDiff':case 'compareKeep':case 'compareKeepConfirm':case 'compareDiscard':case 'compareDiscardConfirm': return compareUI.act(op,arg);
    case 'telegram': return telegramUI.panel();
    case 'schedules':case 'scheduleNew':case 'scheduleEdit':case 'scheduleSave':case 'scheduleOpen':case 'scheduleDelete':case 'scheduleDeleteConfirm':case 'scheduleRun': return scheduleUI.act(op,arg);
    case 'telegramFind': return telegramUI.find();
    case 'telegramPick': return telegramUI.pick(arg);
    case 'telegramTest': return telegramUI.test();
    case 'telegramSave': return telegramUI.save();
    case 'branchCreate':case 'branchMerge':case 'branchKeep':case 'branchDiscard':case 'branchDiscardConfirm': return branchUI.act(op);
    case 'spendSave': return spendUI.save();
    case 'diagnostics': return showDiagnostics();
    case 'oldProfileRemove':
      return modal('Remove old profile copies?','<p>This removes <b>Profile before 0.76</b>, the copies kept when Maxwell 0.76 converted your profile. Your current profile, chats and keys are not affected. This cannot be undone.</p>',
        btn('diagnostics','','Cancel','outline')+btn('oldProfileRemoveNow','trash','Remove for good','danger'));
    case 'oldProfileRemoveNow':
      await call('oldProfileRemove');say('Old profile copies removed');return showDiagnostics();
    case 'maxwellFolder': await call('maxwellFolder'); return say('Opened the Maxwell folder');
    case 'maxwellShared': await call('maxwellShared'); return say('Opened MAXWELL.md. Save it, then approve it when Maxwell asks, and the next conversations include it.');
    case 'sharedReview':{
      // Assistants with Full access can write MAXWELL.md; it is sent only as the user approved it.
      const sh=state.shared;
      if(!sh||!sh.hash)return say(sh?.status==='approved'?'MAXWELL.md is approved and in use.':'MAXWELL.md has no shared text yet.');
      return modal('Review MAXWELL.md','<p>This text goes to every assistant at the start of each conversation, as your own words. Approve it only if you wrote it or agree with it. An assistant with Full access can change this file.</p><pre class="sharedText">'+esc(sh.text)+(sh.clipped?' …':'')+'</pre>',
        btn('maxwellShared','note','Edit','outline')+btn('sharedOff','close','Keep it off','outline')+btn('sharedUse','check','Use it','primary','',sh.hash));
    }
    case 'sharedUse':case 'sharedOff':
      state=await call('sharedApprove',{hash:state.shared?.hash,use:op==='sharedUse'});closeDialog();notices();
      return say(op==='sharedUse'?'MAXWELL.md approved. The next conversations include it.':'MAXWELL.md kept off. Maxwell asks again when it changes.');
    // The composer's Swarm button (0.74): the message becomes the swarm's goal, as with /swarm <goal>.
    case 'composeSwarm': {
      const goal=swarmActive()?'':box.value.trim();
      if(goal){box.value='';resize();await saveDraft();}
      return swarmAction('swarm',goal?{goal}:undefined);
    }
    case 'liveChecks':case 'liveCheck':case 'liveChecksCopy':case 'liveCheckRun':case 'liveChecksAll': return liveChecksUI.act(op,arg);
    case 'panelTab':case 'panelSort':case 'panelFold':case 'panelPick':case 'panelPickOne':case 'panelPickGroup':case 'panelPickAll':case 'panelPickNone':case 'panelDelete':case 'panelDeleteNow':case 'panelArchive':
      if(await chatPanel.act(op,arg)===false)return;
      return inspector();
    case 'gather':case 'gatherScan':case 'gatherGo':case 'gatherImports':case 'gatherShortcuts':case 'gatherShortcutsNow':case 'gatherRestore':case 'gatherCleanAll':case 'gatherCleanNone':case 'gatherClean':case 'gatherCleanBack':case 'gatherCleanupNow': return gatherUI.act(op,arg);
    case 'clearDiagnostics': await call('clearDiagnostics'); return showDiagnostics();
    case 'voiceModelRemove': await voiceModelNote(true); return say('The Moonshine voice model was removed.');
    case 'ocrLanguagesRemove': await ocrLanguageOptions(true); return say('The downloaded OCR languages were removed.');
    case 'copyDiagnostics': {
      const text=JSON.stringify(lastDiagnostics||await call('diagnostics'),null,2);
      await call('copy',text);
      return say('Redacted diagnostics copied');
    }
    case 'colabUsage':return colabUI.panel();
    case 'colabProject':return colabUI.project();
    case 'colabLink':return colabUI.link(false);
    case 'colabUnlink':return colabUI.link(true);
    case 'colabDisconnect':return colabUI.disconnect();
    case 'colabSave':return colabUI.save();
    case 'colabConfirmLow':return colabUI.confirmLow();
    case 'colabReleased':return colabUI.released();
    case 'quota':
      say('Requesting limits…');
      state=await call('quota',{id:arg}); inspector();notices();usage();break;
    case 'setup':case 'connect':return setup(arg||id);
    case 'config':case 'check':
      await saveConfig();
      draw(state);
      if(op==='check'){
        say('Checking models…');
        state=await call('check',{id:browseId});
        setup(browseId);say('Connected · '+state.connections[browseId].models.length+' models listed');
      } else { closeDialog();say('Connection settings saved'); }
      break;
    case 'scan':case 'status':case 'login':case 'install':
      say(op==='login'?'Opening sign-in…':op==='install'?'Installing in the window that opened. Close it when it finishes…':'Checking…');
      state=await call(op,{id:browseId});inspector();notices();setup(browseId);
      if(op==='login'||op==='install')say(op==='install'&&state.sessions?.[browseId]===true?'Installed and signed in':'Complete sign-in in the window that opened, then use Check sign-in.');
      break;
    case 'folder':
      if(state.project||!c.folder)return projects();
      if(c.folder)return modal('Project folder','<p class="path">'+esc(c.folder)+'</p><p>Assistants can read project files: coding assistants directly, API assistants through Maxwell’s project tools. Choose only trusted folders.</p>',
        btn('clearFolder','close','Remove','outline')+btn('setFolder','folder','Change folder','primary'));
      return change('folder');
    case 'setFolder':return change('folder');
    case 'clearFolder':return change('folder',{clear:true});
    case 'edits':return accessDialog(c);
    case 'agentOptions':return agentOptionsDialog(c);
    case 'chatFolderAdd':
    case 'chatFolderRemove':
      await change(op,{uuid:c.uuid,...(op==='chatFolderRemove'&&{folder:arg})});
      return agentOptionsDialog(state.chat);
    case 'codexReview':return codexReviewDialog(c);
    case 'claudeCloud':return claudeCloudDialog(c);
    case 'cloudChanges':return cloudChangesDialog(c);
    case 'showCloudChanges':{
      const task=$('#cloudTask').value.trim();
      if(!task)return say('Enter a Codex Cloud task ID or link.');
      say('Getting the changes from Codex Cloud…');
      const r=await call('cloudChanges',{uuid:arg,task});
      closeDialog(false);
      pendingCloud={uuid:arg,task:r.task,digest:r.digest};
      return modal('Changes from Codex Cloud','<p>Task <code>'+esc(r.task)+'</code> changes '+r.files.length+(r.files.length===1?' file':' files')+', +'+r.added+' −'+r.removed+'. Nothing is applied until you choose <b>Apply</b>.</p>'+
        '<ul class="cloudFiles">'+r.files.slice(0,200).map(f=>'<li><code>'+esc(f.path)+'</code> <small>'+esc(f.status)+(f.binary?' · binary':' · +'+f.added+' −'+f.removed)+'</small></li>').join('')+'</ul>'+(r.files.length>200?'<p>…and '+(r.files.length-200)+' more.</p>':''),
        btn('dismiss','','Cancel','outline')+btn('applyCloudChanges','check','Apply','primary','',arg));
    }
    case 'applyCloudChanges':{
      const p=pendingCloud;
      if(!p||p.uuid!==arg)return say('Look at the changes again before applying them.');
      pendingCloud=null;
      closeDialog(false);
      say('Applying the changes…');
      draw(await call('applyCloudChanges',p));
      return say('Applied the Codex Cloud changes. Undo is on the new turn.');
    }
    case 'sendClaudeCloud':{
      const target=$('#cloudTarget').value,message=$('#cloudMessage').value;
      if(!message.trim())return say('Write a message for the cloud session.');
      say('Sending to Claude cloud…');
      const r=await call('claudeCloud',{uuid:arg,target,message});
      closeDialog(false);
      draw(r.view);
      return r.url?modal('Sent to Claude cloud','<p>Claude is working on it in the cloud session.</p><p><a href="'+esc(r.url)+'">Open it at claude.ai/code</a></p>',btn('dismiss','','Close','primary')):say('Sent to Claude cloud');
    }
    case 'runCodexReview':{
      const target=$('input[name=reviewTarget]:checked').value;
      const review={target,base:$('#reviewBase').value.trim(),commit:$('#reviewCommit').value.trim(),instructions:$('#reviewFocus').value};
      closeDialog(false);
      return dispatchChat('codexReview',{uuid:arg,review});
    }
    case 'saveAgentOptions':{
      const options=Object.fromEntries([...document.querySelectorAll('[data-option]')].map(b=>[b.dataset.option,b.checked]));
      if($('#cloudEnv'))options.cloudEnv=$('#cloudEnv').value.trim();
      await change('agentOptions',{uuid:arg,options});
      return say(options.cloud?'Codex Cloud on: each reply runs in the cloud after you confirm it':options.plan?'Plan mode on: replies propose a plan and change nothing':'Assistant options saved');
    }
    case 'saveAccess':{
      const defaults=$('#accessDefault');
      const checkCommand=$('#checkCommand').value.trim();
      if(checkCommand!==(state.projectCheck?.command||'')||Number($('#checkFix').value)!==(state.projectCheck?.fix||0))
        await call('projectCheck',{folder:defaults.dataset.folder,command:checkCommand,fix:Number($('#checkFix').value)});
      const reviewBox=$('#accessReviewCommands');
      return change('edits',{uuid:arg,folder:defaults.dataset.folder,level:$('input[name=accessLevel]:checked').value,
        applyProject:!!$('#accessProject')?.checked,...(reviewBox?{reviewCommands:reviewBox.checked}:{}),...(defaults.value==='keep'?{}:{rememberProject:defaults.value==='set'})});
    }
    case 'enableCommandReview': return change('reviewCommands',{enabled:true}).then(()=>say('Per-command review enabled for Project edits'));
    case 'attach':case 'files':return openFiles();
    case 'readerBuild':return proposeReaderBuild();
    case 'detach':return change('detach',{uuid:arg});
    case 'diffOpen':return openDiff(arg);
    case 'updates':return updates();
    case 'dismissUpdated':return change('dismissUpdated');
    case 'whatsNew':return modal('What’s new in Maxwell '+esc(state.updated.version),'<ul class="whatsnew">'+state.updated.items.map(i=>'<li>'+esc(i)+'</li>').join('')+'</ul>',
      btn('dismissUpdated','check','Got it','primary'));
    case 'updateFolder':case 'updateSave':case 'updateCheck':case 'updateDownload':case 'updateInstall':case 'updateNow':return updateAction(op);
    case 'diffRevert':keepComments();return revertDiff(arg);
    case 'diffComment':case 'diffLayout':case 'diffUncomment':case 'diffSendComments':case 'diffReview':case 'diffCommit':return diffAction(op,arg);
    case 'voice':{
      if(voice.on){voice.on=false;voice.partial='';composer();return call('voiceStop');}
      voice.on=voice.starting=true;voice.partial='';composer();$('#message')?.focus();
      try{await call('voiceStart');}catch(e){voice.on=voice.starting=false;composer();throw e;}
      return;
    }
    case 'imagePick':return change('imagePick',{uuid:c.uuid});
    case 'previewOpen':state.previews=await call('previewOpen',{uuid:c.uuid,url:arg});return composer();
    case 'previewReload':await call('previewReload',{uuid:c.uuid});return say('Reloading the preview');
    case 'previewShot':c.images=await call('previewShot',{uuid:c.uuid});return composer();
    case 'imageRemove':return change('imageRemove',{uuid:c.uuid,image:arg});
    case 'refreshSnapshot':return change('refreshSnapshot',{uuid:arg}).then(()=>say('Snapshot refreshed from disk'));
    case 'notes':return notes();
    case 'pinReply':return notes(c.turns[Number(arg)].answer);
    case 'memory':return projectMemory();
    case 'rememberReply':return projectMemory(replySelection(Number(arg))||c.turns[Number(arg)].answer.slice(0,1500));
    case 'saveMemory':{
      const next=await call('projectMemorySave',{uuid:c.uuid,text:$('#memoryText').value});
      dlg.close();state.memory=next.memory;inspector();
      return say(next.memory?'Project memory saved for '+leaf(c.folder):'Project memory cleared');
    }
    case 'saveNotes':return change('notes',{text:$('#notes').value});
    case 'preview':return preview();
    case 'retryContext':return preview(true,true);
    case 'copyPrompt':await call('copy',pendingPreview.prompt);say('Copied to clipboard');break;
    case 'abilities':return abilities(arg||c.id);
    case 'optionToggle':{
      if(!(AGENT_OPTIONS[c.id]||[]).includes(arg))return;
      const on=!c.agentOptions?.[arg];
      await change('agentOptions',{uuid:c.uuid,options:{[arg]:on}});
      return say(OPTION_TEXT[arg][0]+(on?' on':' off')+' for this chat');
    }
    case 'copyReply':await call('copy',c.turns[Number(arg)].answer);say('Reply copied');break;
    case 'rewriteStop':case 'rewriteCopy':case 'rewriteReplace':return rewriteFinish(op);
    case 'manual':
      modal('Paste a reply from '+metalabel(id),'<p>Record work done outside the shared chat. Both fields will be included in future handoffs.</p><label>Your request<textarea id="manualQ" rows="3" maxlength="32000">'+esc(box.value)+'</textarea></label><label>Assistant reply<textarea id="manualA" autofocus rows="8" maxlength="100000"></textarea></label>',
        btn('record','check','Add to conversation','primary'),true);
      break;
    case 'record':return change('manual',{text:$('#manualQ').value,reply:$('#manualA').value,site:$('#manualA').dataset.site},true);
    case 'import':
      modal('Import a chat','<p>Choose an unzipped ChatGPT or Claude conversations.json, an individual Codex or Claude Code JSONL session, or a plain text or Markdown transcript. Up to 32 MB.</p><p>Review imported content before sharing. Files stay on this PC until you send a message.</p>',btn('pick','folder','Choose file','primary'));
      break;
    case 'pick':
      importList=await call('pick');
      if(!importList.length)return;
      modal('Choose a conversation','<input id="findImport" autofocus placeholder="Filter chats"><div class="results" id="imports"></div>','',true);
      $('#findImport').oninput=()=>{
        query=$('#findImport').value.toLowerCase();
        $('#imports').innerHTML=importList.filter(r=>r.title.toLowerCase().includes(query)).slice(0,100).map(r=>
          btn('acceptImport','chat',`<span><b>${esc(r.title)}</b> · ${r.count} turns<small>${esc(r.first)}</small></span>`,'','',r.index)).join('')||'<p>No matching conversations.</p>';
      };
      $('#findImport').oninput();break;
    case 'acceptImport':return change('import',{index:Number(arg)},true);
    case 'export':if(await call('export')){closeDialog();say('Markdown saved');}break;
    case 'terminal':
      if(!state.connections[id].available)return setup(id);
      return window.openTerminal(id);
    case 'powershell':return window.openTerminal('powershell');
    case 'browserOpen':return call('browserOpen').catch(e=>say(e.message));
  }
}
async function invoke(op,arg) {
  const moves=['new','newTab','open','closeTab','switch','match','projectOpen','openProjectQuick','acceptImport','branch','retry','remove'].includes(op);
  if(navigating&&(moves||op==='send'||op==='confirm'))return;
  if(moves)navigating=true;
  try{return await act(op,arg);}
  catch(e){say(e.message);}
  finally{if(moves)navigating=false;}
}
function codeBlockText(target) {
  return target.closest('.code-block')?.querySelector('pre')?.textContent;
}

// Right-click menus (0.85): messages, replies, code, links, paths, chats,
// assistants and file chips. menus.js says what each offers; the main process
// shows it and returns the chosen key. Text fields keep the native menu, with
// spelling and Rewrite selection.
function menuTarget(target){
  if(target.isContentEditable||target.closest('input,textarea,select'))return null;
  const sel=window.getSelection(),selected=sel&&!sel.isCollapsed?sel.toString().trim():'';
  const chatButton=target.closest('button[data-do="open"][data-arg]');
  if(chatButton&&!selected){
    const uuid=chatButton.dataset.arg,row=state.list.find(t=>t.uuid===uuid);
    if(row)return {kind:'chat',uuid,tab:!!chatButton.closest('.chat-tab'),current:uuid===state.chat.uuid,starred:!!row.starred,archived:!!row.archived,running:!!row.running};
  }
  const agent=target.closest('.provider-block button[data-do="switch"][data-arg]');
  if(agent&&all.includes(agent.dataset.arg))return {kind:'assistant',id:agent.dataset.arg,cli:agents.includes(agent.dataset.arg)};
  const chip=target.closest('button[data-do="detach"][data-arg]');
  if(chip)return {kind:'file',uuid:chip.dataset.arg,live:!!chip.closest('.chip-group')?.querySelector('[data-do="refreshSnapshot"]')};
  if(target.closest('button')&&!target.closest('.code-block'))return null;
  const code=codeBlockText(target)||'';
  const link=target.closest('a'),href=link&&/^https?:$/.test(link.protocol)?link.href:'';
  const path=menus.windowsPath(target.closest('code,.path')?.textContent)||menus.windowsPath(selected);
  const block=target.closest('.question,.answer,#streaming,.notice');
  if(block?.matches('.notice')&&!selected){
    const clone=block.cloneNode(true);
    clone.querySelectorAll('button,svg').forEach(el=>el.remove());
    return {kind:'notice',text:clone.textContent.trim()};
  }
  if(block&&!block.matches('.notice')){
    const article=block.closest('article[id^="turn-"]'),index=article?Number(article.id.slice(5)):-1;
    const t=state.chat.turns[index];
    const part=block.id==='streaming'?'stream':block.matches('.question')?'question':'answer';
    const reply=part==='stream'?state.stream:t?.answer;
    if(part!=='stream'&&!t)return null;
    // A selection must be inside this message to count.
    const inside=selected&&sel.rangeCount&&block.contains(sel.getRangeAt(0).commonAncestorContainer)?selected:'';
    return {kind:'turn',index,part,code,link:href,path,selected:inside,
      reply:reply||block.innerText,plain:block.innerText,question:t?.question||''};
  }
  if(selected)return null;
  const text=target.closest('pre,.path,.paper,#toast')?.textContent;
  if(code)return {kind:'turn',part:'none',code,link:href,path};
  return text?{kind:'text',text,path:menus.windowsPath(text)}:null;
}
function menuEnv(){
  const ids=assistantList().filter(id=>possible(id)||id===state.chat.id);
  return {assistants:ids.map(id=>({id,label:metalabel(id)})),current:state.chat.id,
    busy:!!state.running,speaking:!!window.speechSynthesis?.speaking};
}
// Add text to the message box after anything already typed. Nothing is sent.
async function addToBox(text){
  if(box.disabled)throw Error('Wait for this chat to finish first.');
  box.value=(box.value.trim()?box.value.replace(/\s+$/,'')+'\n\n':'')+text;
  resize();await saveDraft();box.focus();box.setSelectionRange(box.value.length,box.value.length);
}
// Ask, explain, check or review with another assistant: switch this chat to it
// (or, while this chat replies, open a new chat with it) and put the request in the box.
async function askWith(id,text){
  if(id!==state.chat.id){
    if(!possible(id))return setup(id);
    await invoke('switch',id);
    if(state.chat.id!==id)return;
  }
  await addToBox(text);
  say('Check the message, then send it to '+metalabel(id)+'.');
}
async function retryWith(index,id){
  await invoke('retry',String(index));
  if(id&&id!==state.chat.id)await invoke('switch',id);
  say('The question is in a new branch of this chat. Check it, then send.');
}
function readAloud(text){
  const speech=window.speechSynthesis;
  if(!speech)throw Error('Read aloud is not available on this PC.');
  if(speech.speaking){speech.cancel();return say('Stopped reading');}
  const plain=String(text||'').replace(/```[\s\S]*?```/g,' (code) ').replace(/[#*_`>|]/g,' ').slice(0,30000);
  speech.speak(new SpeechSynthesisUtterance(plain));
  say('Reading aloud with the Windows voice. Right-click again to stop.');
}
async function menuDo(key,ctx){
  const [what,arg]=menus.parse(key),p=menus.prompts;
  const copy=async(text,done='Copied')=>{await call('copy',text);say(done);};
  const save=async(text,name)=>{const file=await call('saveText',{text,name});if(file)say('Saved '+file);};
  const openFirst=async()=>{if(ctx.uuid!==state.chat.uuid)await invoke('open',ctx.uuid);return state.chat.uuid===ctx.uuid;};
  const sel=ctx.selected;
  switch(what){
    case 'copy':{
      const text={selection:sel,code:ctx.code,link:ctx.link,path:ctx.path,reply:ctx.reply,plain:ctx.plain,message:ctx.question||ctx.plain,notice:ctx.text,text:ctx.text}[arg];
      return text&&copy(text,arg==='reply'?'Reply copied':'Copied');
    }
    case 'prompt':return composerMenu.act('promptFrom',ctx.question||ctx.plain);
    case 'quote':return addToBox(menus.quote(arg==='selection'?sel:ctx.reply,4000)+'\n\n');
    case 'ask':return askWith(arg,p.ask(metalabel(state.chat.id),sel||ctx.reply));
    case 'explain':return arg==='code'?askWith(state.chat.id,p.explainCode(ctx.code)):askWith(arg,p.explain(sel));
    case 'verify':return askWith(arg,p.verify(sel));
    case 'review':return askWith(arg,p.review(ctx.code));
    case 'search':return call('openLink','https://www.google.com/search?q='+encodeURIComponent(sel.slice(0,300)));
    case 'notes':return notes(sel);
    case 'memory':return projectMemory(arg==='selection'?sel:ctx.reply.slice(0,1500));
    case 'save':return arg==='code'?save(ctx.code,'snippet.txt'):save(ctx.reply,(state.chat.title||'reply').replace(/\s+/g,'-').slice(0,60)+'-reply-'+(ctx.index+1)+'.md');
    case 'link':return arg==='browser'?call('openExternal',ctx.link):call('openLink',ctx.link);
    case 'path':return call('showInFolder',ctx.path);
    case 'retry':return retryWith(ctx.index,arg);
    case 'edit':return addToBox(ctx.question);
    case 'compare':return compareUI.open(ctx.question);
    case 'branch':return invoke('branch',String(ctx.index));
    case 'pin':return notes(ctx.reply);
    case 'speak':return readAloud(ctx.reply);
    case 'continue':if(!await openFirst())return;return invoke('switch',arg);
    case 'chat':
      if(arg==='open')return invoke('open',ctx.uuid);
      if(arg==='attach'){await change('attachChat',{uuid:state.chat.uuid,from:ctx.uuid});return say('Attached. '+metalabel(state.chat.id)+' gets that chat with your next message.');}
      if(arg==='close')return closeTab(ctx.uuid);
      if(arg==='closeOthers'){
        if(ctx.uuid!==state.chat.uuid)await invoke('open',ctx.uuid);
        const keep=new Set(state.list.filter(t=>t.running).map(t=>t.uuid));
        openTabs=openTabs.filter(u=>u===ctx.uuid||keep.has(u));
        return chatTabs(true);
      }
      if(arg==='select'){await chatPanel.act('panelPick',ctx.uuid);return act('showChats');}
      if(arg==='archive')return act(ctx.archived?'unarchiveChat':'archiveChat',ctx.uuid);
      if(!await openFirst())return;
      return invoke({rename:'menu',star:'star',export:'export',delete:'delete'}[arg]);
    case 'agent':{
      const id=ctx.id;
      if(arg==='new')return change('new',{id},true);
      if(arg==='switch')return invoke('switch',id);
      if(arg==='terminal')return state.connections[id].available?window.openTerminal(id):setup(id);
      if(arg==='options')return invoke('agentOptions');
      if(arg==='abilities')return abilities(id);
      if(arg==='tools')return invoke('library',id);
      if(arg==='connection')return setup(id);
      if(arg==='usage')return usage();
      return;
    }
    case 'file':return invoke(arg==='refresh'?'refreshSnapshot':'detach',ctx.uuid);
  }
}
document.addEventListener('contextmenu',async e=>{
  if(e.defaultPrevented||!state)return;
  const ctx=menuTarget(e.target);
  if(!ctx)return;
  const spec=menus.spec(ctx,menuEnv());
  if(!spec.length)return;
  e.preventDefault();
  try{
    const key=await call('menu',spec);
    if(key)await menuDo(key,ctx);
  }catch(error){say(error.message);}
});

// Rewrite selection (0.85), from the message box's own right-click menu.
let rewriting=null;
async function rewriteSelection(style){
  if(!state)return;
  if(rewriting&&!rewriting.result)return say('A rewrite is already running.');
  const start=box.selectionStart,end=box.selectionEnd,text=box.value.slice(start,end);
  if(!text.trim())return say('Select some text in the message box first.');
  if(state.running)return say('Finish or stop this reply first, then rewrite.');
  const by=state.chat.id;
  if(!possible(by))return setup(by);
  const job=rewriting={start,end,text,uuid:state.chat.uuid,result:''};
  modal('Rewrite with '+esc(metalabel(by)),'<p>'+esc(metalabel(by))+' is rewriting the selected text. It counts as one send in Usage, and nothing goes into the chat.</p>',
    btn('rewriteStop','stop','Stop','outline'));
  try{
    await saveDraft();
    const r=await call('rewrite',{style,text});
    if(rewriting!==job)return;
    job.result=r.text;
    modal('Rewrite with '+esc(metalabel(by)),'<label class="field">Rewritten · edit it if you like<textarea id="rewriteText" rows="8" autofocus>'+esc(r.text)+'</textarea></label>'+
      '<details><summary>Your text</summary><p class="paper">'+esc(text)+'</p></details>',
      btn('rewriteCopy','copy','Copy','outline')+btn('rewriteReplace','check','Replace selection','primary'));
  }catch(error){
    if(rewriting===job){rewriting=null;closeDialog();}
    say(error.message);
  }
}
async function rewriteFinish(op){
  const job=rewriting;rewriting=null;
  if(op==='rewriteStop'){await call('stop',{uuid:state.chat.uuid}).catch(()=>{});closeDialog();return say('Rewrite stopped');}
  const text=$('#rewriteText')?.value??job?.result??'';
  closeDialog();
  if(!job||!text)return;
  if(op==='rewriteCopy'){await call('copy',text);return say('Copied');}
  // Replace the same text where it was, or where it moved to; otherwise copy it.
  let at=box.value.slice(job.start,job.end)===job.text?job.start:box.value.indexOf(job.text);
  if(state.chat.uuid!==job.uuid||at<0){await call('copy',text);return say('The message changed, so the rewrite was copied instead.');}
  box.setRangeText(text,at,at+job.text.length,'end');
  resize();await saveDraft();box.focus();say('Replaced');
}

document.addEventListener('click',e=>{
  const link=e.target.closest('.answer a');
  if(link){e.preventDefault();call('openLink',link.href).catch(e=>say(e.message));return;}
  const diagram=e.target.closest('button[data-do="diagramToggle"]');
  if(diagram){richExtras.toggle(diagram);return;}
  const copyCode=e.target.closest('button[data-do="copyCode"]');
  if(copyCode){
    const code=codeBlockText(copyCode)??'';
    call('copy',code).then(()=>{
      copyCode.textContent='Copied';
      setTimeout(()=>{if(copyCode.isConnected)copyCode.textContent='Copy';},1500);
    }).catch(err=>say(err.message));
    return;
  }
  const b=e.target.closest('button[data-do]');
  if(b&&!b.disabled)invoke(b.dataset.do,b.dataset.arg);
});
document.addEventListener('keydown',e=>{
  if(dlg.open) {if(e.key==='Enter'&&e.target.id==='title')invoke('rename');return;}
  if(document.querySelector('dialog[open]'))return;
  if(webId)return;
  if(e.ctrlKey&&!e.altKey&&!e.isComposing&&state){
    const key=e.key.toLowerCase();
    if(key==='tab'){
      e.preventDefault();
      const index=openTabs.indexOf(state.chat.uuid);
      if(openTabs.length>1)invoke('open',openTabs[(index+(e.shiftKey?-1:1)+openTabs.length)%openTabs.length]);
      return;
    }
    if(key==='w'){e.preventDefault();invoke('closeTab',state.chat.uuid);return;}
    if(!e.shiftKey&&/^[1-9]$/.test(key)){
      const target=openTabs[Number(key)-1];
      if(target){e.preventDefault();invoke('open',target);}
      return;
    }
  }
  if(e.ctrlKey&&!e.shiftKey&&!e.altKey&&e.key.toLowerCase()==='f'){e.preventDefault();findBar.open();return;}
  if(e.ctrlKey&&!e.shiftKey&&!e.altKey&&e.key.toLowerCase()==='q'){e.preventDefault();invoke('quit');return;}
  if(e.ctrlKey&&e.key.toLowerCase()==='p'){e.preventDefault();invoke('projects');return;}
  if(e.ctrlKey&&e.shiftKey&&e.key.toLowerCase()==='b'){e.preventDefault();invoke('sites');return;}
  if(e.ctrlKey&&e.shiftKey&&e.key.toLowerCase()==='m'){e.preventDefault();invoke('extensions');return;}
  if(e.ctrlKey&&e.shiftKey&&e.code==='Space'){e.preventDefault();invoke('voice');return;}
  if(e.ctrlKey&&e.key.toLowerCase()==='o'){e.preventDefault();invoke('files');return;}
  if(e.ctrlKey&&e.key.toLowerCase()==='g'){e.preventDefault();invoke('swarm');return;}
  if(e.ctrlKey&&e.key.toLowerCase()==='j'){e.preventDefault();invoke('library');return;}
  if(e.ctrlKey&&!e.shiftKey&&e.code==='Backquote'){e.preventDefault();invoke('powershell');return;}
  if(e.ctrlKey&&e.shiftKey&&!e.altKey&&e.key.toLowerCase()==='n'){e.preventDefault();invoke('newTemporary');return;}
  if(e.ctrlKey&&!e.shiftKey&&!e.altKey&&(e.key==='/'||e.code==='Slash')){e.preventDefault();invoke('shortcuts');return;}
  if(e.ctrlKey&&['k','n'].includes(e.key.toLowerCase())){e.preventDefault();invoke(e.key.toLowerCase()==='k'?'palette':'new');}
  if(e.target===box&&e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();invoke(state?.running&&!state.exclusive&&!swarmHere()?'queueSend':'send');}
});
box.addEventListener('input',()=>{clearTimeout(timer);resize();timer=setTimeout(saveDraft,600);});
box.addEventListener('blur',saveDraft);
// Pasted or dropped pictures go with the next message. Other files keep using Attach.
const pictureTypes=['image/png','image/jpeg','image/gif','image/webp'];
function readPicture(file){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve({name:file.name||'',data:String(reader.result).replace(/^data:[^,]*,/,'')});
    reader.onerror=()=>reject(Error('Could not read the picture.'));
    reader.readAsDataURL(file);
  });
}
// Shrink pictures over the provider limit. Keep the format when it is small enough.
const pictureLimit=5*1024*1024*3/4;
async function fitPicture(file){
  if(file.size<=pictureLimit)return readPicture(file);
  const bitmap=await createImageBitmap(file);
  try{
    // Providers scale large pictures down anyway. Try smaller sizes for detailed ones.
    for(const [edge,quality] of [[2048,0.88],[1600,0.8],[1280,0.7]]){
      const scale=Math.min(1,edge/Math.max(bitmap.width,bitmap.height));
      const canvas=document.createElement('canvas');
      canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
      canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
      if(blob&&blob.size<=pictureLimit)
        return readPicture(new File([blob],(file.name||'Pasted picture').replace(/\.[^.]*$/,'')+'.jpg',{type:'image/jpeg'}));
    }
  }finally{bitmap.close();}
  throw Error('Pictures must be 3.75 MB or smaller.');
}
async function addPictures(files){
  const uuid=state?.chat.uuid;
  if(!uuid)return;
  const usable=files.filter(f=>pictureTypes.includes(f.type));
  if(usable.length<files.length)say('Use PNG, JPEG, GIF or WebP pictures.');
  const items=await Promise.all(usable.map(fitPicture));
  if(!items.length||state.chat.uuid!==uuid)return;
  draw(await call('imageAdd',{uuid,items}));
}
box.addEventListener('paste',e=>{
  const files=[...(e.clipboardData?.files||[])].filter(f=>f.type.startsWith('image/'));
  if(!files.length)return;
  e.preventDefault();
  addPictures(files).catch(error=>say(error.message));
});
// Drop pictures anywhere in the window. This also keeps a dropped file from replacing the app page.
const dropTarget=()=>box.parentElement;
document.addEventListener('dragover',e=>{
  if(!e.dataTransfer?.types.includes('Files'))return;
  e.preventDefault();
  dropTarget()?.classList.add('dropping');
});
document.addEventListener('dragleave',e=>{if(!e.relatedTarget)dropTarget()?.classList.remove('dropping');});
document.addEventListener('drop',e=>{
  dropTarget()?.classList.remove('dropping');
  const files=[...(e.dataTransfer?.files||[])];
  if(!files.length)return;
  e.preventDefault();
  const pictures=files.filter(f=>f.type.startsWith('image/'));
  if(!pictures.length)return say('Drop pictures here. Use Attach for other files.');
  addPictures(pictures).catch(error=>say(error.message));
});
const layoutKey='gambit.layout.v1';
try{const l=JSON.parse(localStorage.getItem(layoutKey)||'{}');$('#layout').classList.toggle('fold',l.fold===true);$('#layout').classList.toggle('hide',l.hide===true);}catch{}
window.relay.onEvent((key,value)=>{
  if(key==='menuRewrite'){rewriteSelection(value).catch(err=>say(err.message));return;}
  if(key==='update'&&state){state.update=value;notices();return;}
  if(key==='schedules'){scheduleUI.update(value);return;}
  if(key==='gatherProgress'){gatherUI.onProgress(value);return;}
  if(key==='updateProgress'){
    const el=document.getElementById('updProgress'),text='Downloading the update… '+(value.total?Math.floor(100*value.done/value.total)+'% · ':'')+(value.done/1048576).toFixed(1)+' MB';
    if(el)el.textContent=text;else if(updateBusy)say(text);
    return;
  }
  // The global shortcut or the notification area's New chat (0.89).
  // A jump list task (0.90) can arrive before the first view: wait for it.
  if(key==='quickAsk'){
    const go=()=>{
      if(!state)return setTimeout(go,200);
      const c=state.chat;
      Promise.resolve(value?.temporary?invoke('newTemporary'):c.turns.length||c.pending?invoke('new'):null).then(()=>box.focus());
    };
    go();
    return;
  }
  // A setting changed from the tray icon's menu (0.90).
  if(key==='prefsChanged'&&state&&value&&typeof value==='object'){
    for(const [k,v] of Object.entries(value))if(['closeToTray','startWithWindows'].includes(k)&&typeof v==='boolean'){state.prefs[k]=v;const box=document.getElementById(k);if(box)box.checked=v;}
    return;
  }
  if(key==='zoom'){say('Zoom '+value+'%');const z=document.getElementById('zoomNow');if(z)z.textContent=value+'%';return;}
  if(key==='openChat'&&state){if(value?.uuid&&value.uuid!==state.chat.uuid)invoke('open',value.uuid);return;}
  if(key==='colabIdle'&&state){say('Colab: no cell has run for '+value.minutes+' minutes. Release the runtime in Colab if you are done.');return;}
  if(key==='colabIdleOpen'&&state){colabUI.panel();return;}
  if(key==='colabUsage'&&state){
    state.colab=value;
    if(!$('#inspector').contains(document.activeElement))inspector();
    return;
  }
  if(key==='extensionReview'||key==='extensionClosed'){
    if(state)call('view').then(n=>{if(state){state.inbox=n.inbox;inboxUI.badge();}}).catch(()=>{});
    const reviewing=key==='extensionReview';
    const row=state?.list.find(t=>t.uuid===value.uuid);
    if(row&&row.running){row.needsReview=reviewing;chatTabs();chatHistory();if(chatPanel.tab()==='chats'&&!$('#inspector').contains(document.activeElement))inspector();}
    if(!reviewing)extensionUI.review(key,value);
    if(!state||state.chat.uuid!==value.uuid||state.chat.pending?.request!==value.request)return;
    if(!reviewing){
      if(state.review?.ticket===value.ticket)state.review=null;
    }else if(value.ticket){
      state.review=value;
      extensionUI.review(key,value);
    }
    notices();
    return;
  }
  if(key==='webMedia'){geminiProgress(value);return;}
  if(key==='swarm'){incomingSwarm(value);return;}
  if(key==='started'){
    if(dispatching){
      dispatching.uuid=value.chat.uuid;
      dispatching.request=value.chat.pending?.request;
      dispatching=null;sending=false;
    }
    draw(value,true);
    return;
  }
  if(key==='voice'){
    if(value?.type==='state'){voice.on=!!value.listening;voice.starting=!!value.starting;if(!voice.on)voice.partial='';if(state)composer();}
    else if(value?.type==='text'){voice.partial='';voiceInsert(value.text);const h=$('#voiceHeard');if(h)h.textContent='Listening… speak, then pause';}
    else if(value?.type==='partial'){voice.partial=value.text;const h=$('#voiceHeard');if(h)h.textContent=value.text;}
    else if(value?.type==='level'){$('.voiceChip')?.style.setProperty('--level',value.level+'%');}
    else if(value?.type==='error')say(value.message);
    return;
  }
  if(key==='ocrProgress'){if(typeof fileOcrProgress==='function')fileOcrProgress(value);return;}
  if(key==='previews'){
    if(state&&value?.uuid===state.chat.uuid){
      state.previews=value.previews||[];
      if(value.images)state.chat.images=value.images;
      // The preview console added text to this chat's message on the host.
      // Words typed but not yet saved stay: the added text then goes after them.
      if(typeof value.draft==='string'){
        const saved=state.chat.draft||'';
        state.chat.draft=value.draft;
        if(box.value===saved)box.value=value.draft;
        else if(value.added)box.value=box.value.replace(/\s+$/,'')+(box.value.trim()?'\n\n':'')+value.added;
        resize();saveDraft();
      }
      composer();
    }
    if(value?.message)say(value.message);
    return;
  }
  if(key==='refresh'){
    if(state)call('view').then(next=>{chatProgress(next,{});compareUI.finished();inboxUI.finished();}).catch(()=>{});
    return;
  }
  if(key==='chatFinished'){
    call('view').then(next=>{chatProgress(next,value);compareUI.finished();inboxUI.finished();}).catch(e=>say(e.message));
    return;
  }
  if(key==='connections'){if(state){state.connections=value;inspector();notices();drawSelectors();}return;}
  if(key==='choices'){if(state)updateChoices(value.id,value.choices);return;}
  if(key==='usage'){if(state){state.usage=value;inspector();notices();}return;}
  if(key==='delta'||key==='status')updateOverview(value.uuid);
  if(!$('#working')||value?.uuid!==state.chat.uuid||value.request!==state.chat.pending?.request)return;
  const s=$('#stream'), follow=s.scrollHeight-s.scrollTop-s.clientHeight<90;
  if(key==='delta'){
    state.stream=(state.stream||'')+value.text;
    scheduleStreamRender();
  }
  if(key==='status')$('#working').textContent=state.status=value.text;
  if(follow)s.scrollTop=s.scrollHeight;
});

call('view').then(s=>draw(s,true)).catch(e=>say(e.message));
setInterval(async()=>{
  if(state&&!state.running&&!sending&&!dlg.open) {
    try{state.usage=(await call('refresh')).usage;inspector();notices();}catch{}
  }
},60000);
