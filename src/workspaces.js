'use strict';
// Only identifiers from the current library go back to the host. Native folder
// pickers supply all new roots and linked working directories.
const { projectPending, projectTitle, saveProject, projects, projectAction } = (() => {
let libraryState,projectIntent=false;
const storageLabels=['Source','Docs','References','Assets','Deliverables','Swarm'];
const projectSources={gambit:'Nyquest Maxwell',codex:'Codex',claude:'Claude',antigravity:'Antigravity',nyquest:'Nyquest',
  chatgpt:'ChatGPT',claudeWeb:'Claude web',google:'Gemini',nyquestWeb:'Nyquest web',flow:'Flow',notebook:'NotebookLM'};
const projectSites={chatgpt:['chatgpt',''],claudeWeb:['claude','projects'],nyquestWeb:['nyquest','chat'],
  google:['google',''],flow:['google','flow'],notebook:['google','notebook']};
const projectKey=p=>p.key||p.dir;
const projectIds=p=>p.ids?.length?p.ids:['gambit'];
const projectOrigin=id=>projectSources[id]||id;
const projectOrder=new Intl.Collator(undefined,{numeric:true});
function projectTitle(p=state.project){
  return p?`<span class="project-title" title="${esc(p.dir)}">${icon('folder',18)}<b class="ell">${esc(p.name)}</b></span>`:'';
}
function projectPending(){
  const edit=$('#projectBrief');
  return !!(edit&&libraryState?.project&&edit.value!==libraryState.project.brief.replace(/\r\n?/g,'\n'));
}
function projectEditStatus(saved=false){
  const pending=projectPending();
  if(!pending)$('#discardBrief')?.remove();
  $('#projectSaved').textContent=pending?'Unsaved changes':saved?'Saved':'';
}
async function saveProject(){
  if(!projectPending())return;
  const p=libraryState.project,edit=$('#projectBrief'),text=edit.value;
  const next=await call('projectSave',{dir:p.dir,previous:p.brief,text});
  p.brief=text;
  draw(next);
  if(edit.isConnected)projectEditStatus(true);
}
function projectActivity(at){
  if(!at)return '';
  const date=new Date(at),minutes=Math.floor((Date.now()-at)/60000);
  const label=minutes<1?'Just now':minutes<60?minutes+'m ago':minutes<1440?Math.floor(minutes/60)+'h ago':
    date.toLocaleDateString([],{month:'short',day:'numeric',...(date.getFullYear()!==new Date().getFullYear()?{year:'numeric'}:{})});
  return '<time title="'+esc(date.toLocaleString())+'" datetime="'+date.toISOString()+'">'+esc(label)+'</time>';
}
function projectRow(p){
  const key=projectKey(p),active=p.dir&&p.dir===libraryState.project?.dir;
  const origin=projectIds(p).map(projectOrigin).join(' · '),location=p.source||p.dir;
  const info=[origin,p.originalName?'Original · '+p.originalName:'',p.chats?p.chats+' chat'+(p.chats===1?'':'s'):'',p.linked&&!p.imported?'Linked':''].filter(Boolean).join(' · ');
  const action=p.web?'Open in Nyquest Maxwell’s browser':p.chats?'Resume the latest project chat':'Start a new chat in this project';
  const pin=(p.pinned?'Unpin ':'Pin ')+p.name;
  return `<div class="project-row${active?' is-active':''}">
    <div class="project-marks">
      <button type="button" data-do="projectPin" data-arg="${esc(key)}" class="mini project-pin" aria-pressed="${!!p.pinned}" title="${esc(pin)}" aria-label="${esc(pin)}">${icon('pin',16)}</button>
      ${p.imported?mini('projectEditLabel','edit','Edit library nickname for '+p.name,key):''}
    </div>
    <button type="button" class="project-open" data-do="projectOpen" data-arg="${esc(key)}" ${p.unavailable?'disabled':''} title="${esc((p.unavailable?'Unavailable':action)+' · '+location)}">
      <span class="project-info">
        <b class="ell">${esc(p.name)}</b>
        <small class="ell" title="${esc(info)}">${esc(info)}</small>
        <small class="ell project-path" title="${esc(location)}"><bdi>${esc(location)}</bdi></small>
      </span>
      <span class="project-go">${p.unavailable?'Unavailable':'Open '+icon(p.web?'globe':'arrow',15)}</span>
    </button>
    <div class="project-extra">
      ${projectActivity(p.updated)}
      ${p.web?'<small>Browser</small>':active?'<small>Current</small>':p.unavailable?'':btn('projectUse','attach','Attach','link','Attach '+p.name+' to this chat and edit its brief. Keep this chat’s history, notes and files.',key)}
    </div>
  </div>`;
}
function projectLabelControl(key){
  return Array.from($('#projectItems').querySelectorAll('[data-do=projectEditLabel]')).find(b=>b.dataset.arg===key);
}
function projectLabelEditor(key){
  const p=libraryState.items.find(item=>projectKey(item)===key),button=projectLabelControl(key);
  if(!p?.imported||!button)return;
  $('#projectLabelEditor')?.remove();
  const editor=document.createElement('div');
  editor.id='projectLabelEditor';
  editor.dataset.scroll=$('#projectItems').scrollTop;
  editor.innerHTML=`<label for="projectNickname">Library nickname</label>
    <small id="projectOriginal">Original · ${esc(p.originalName||p.name)}<br>Only Nyquest Maxwell uses this nickname. Your project and folder names stay unchanged.</small>
    <input id="projectNickname" maxlength="80" aria-describedby="projectOriginal" placeholder="${esc(p.originalName||p.name)}" value="${esc(p.originalName?p.name:'')}">
    <div>${p.originalName?btn('projectResetLabel','sync','Reset','link','Use the original name in Nyquest Maxwell',key):''}
      ${btn('projectCancelLabel','','Cancel','','',key)}
      ${btn('projectLabel','check','Save nickname','primary','',key)}
    </div>`;
  button.closest('.project-row').after(editor);
  editor.onkeydown=e=>{
    if(e.isComposing)return;
    if(e.key==='Escape'||(e.key==='Enter'&&e.target.id==='projectNickname')){
      e.preventDefault();e.stopPropagation();
      invoke(e.key==='Escape'?'projectCancelLabel':'projectLabel',key);
    }
  };
  $('#projectNickname').select();
  editor.scrollIntoView({block:'nearest'});
}
function projectItems(){
  const source=$('#projectSource').value,query=$('#projectFilter').value.trim().toLowerCase();
  const matches=libraryState.items.filter(p=>
    (!source||projectIds(p).includes(source))&&(!query||[p.name,p.originalName,p.source,p.dir,...projectIds(p).map(projectOrigin)].join(' ').toLowerCase().includes(query)));
  const byName=(a,b)=>projectOrder.compare(a.name,b.name);
  matches.sort((a,b)=>Number(!!a.unavailable)-Number(!!b.unavailable)||(b.updated||0)-(a.updated||0)||byName(a,b));
  const isUntitled=p=>p.web&&!p.originalName&&!p.pinned&&!p.updated&&/^untitled (?:notebook|project)(?: \(\d+\))?$/i.test(p.name);
  const untitled=matches.filter(isUntitled),pinned=matches.filter(p=>p.pinned),others=matches.filter(p=>!p.pinned&&!isUntitled(p));
  const recent=others.filter(p=>p.updated&&!p.unavailable).slice(0,5);
  const rest=others.slice(recent.length).sort((a,b)=>Number(!!a.unavailable)-Number(!!b.unavailable)||byName(a,b));
  const group=(name,list)=>list.length?'<section><h3>'+name+' <small>'+list.length+'</small></h3>'+list.map(projectRow).join('')+'</section>':'';
  const n=matches.length-untitled.length;
  $('#projectMatches').textContent=n+' project'+(n===1?'':'s')+(untitled.length?' · '+untitled.length+' untitled':'');
  const list=$('#projectItems');
  const pending=untitled.length?'<details class="project-untitled" '+(query||source||!n?'open':'')+'><summary>Untitled web links · '+untitled.length+'</summary><p>Pin a link, give it a nickname or open it to include it in your main list.</p>'+untitled.map(projectRow).join('')+'</details>':'';
  list.innerHTML=group('Pinned',pinned)+group('Recent',recent)+group(pinned.length||recent.length?'Other projects':'Projects',rest)+pending||
    (libraryState.items.length?'<div class="empty-project">'+icon('search',27)+'<b>No matching projects</b>'+btn('projectClear','','Clear filters','link')+'</div>':
      '<div class="empty-project">'+icon('folders',32)+'<b>Your library is ready</b><p>Import existing projects, create one or link a folder.</p></div>');
  list.scrollTop=0;
}
function projectReport(report){
  if(!report)return '';
  const statuses={indexed:'Indexed','sign-in':'Sign in needed','open-tab':'Open home tab',unavailable:'Unavailable',partial:'Partial',empty:'No projects'};
  const counts=[report.added+' added',report.matched+' matched',report.unavailable?report.unavailable+' unavailable':'',
    report.skipped?report.skipped+' skipped':''].filter(Boolean).join(' · ');
  return `<details><summary>Last import · ${esc(counts)} <small>${projectActivity(report.at)}</small></summary>
    <div class="project-results">${report.sources.map(s=>{
      const title=esc(projectOrigin(s.id));
      const name=Object.hasOwn(projectSites,s.id)?btn('projectSite','globe',title,'link','Open '+title+' in Nyquest Maxwell’s browser',s.id):'<span>'+title+'</span>';
      return '<div>'+name+'<small>'+esc(statuses[s.status]||s.status)+' · '+esc(s.count)+'</small></div>';
    }).join('')}</div>
  </details>`;
}
function projectIndex(source=''){
  const {items,report}=libraryState;
  const sources=new Set(items.flatMap(projectIds));
  const chooser=$('#projectSource');
  chooser.innerHTML='<option value="">All sources</option>'+Array.from(sources).sort((a,b)=>projectOrigin(a).localeCompare(projectOrigin(b)))
    .map(id=>'<option value="'+esc(id)+'">'+esc(projectOrigin(id))+'</option>').join('');
  if(sources.has(source))chooser.value=source;
  $('#projectReport').innerHTML=projectReport(report);
  projectItems();
}
function projectDetails(p){
  if(!p)return '';
  return `<div id="projectDetails">
    <div class="pair">${projectTitle(p)}${btn('projectReveal','external','Open folder','link','','project')}</div>
    ${p.error?'<p class="project-error">'+esc(p.error)+'</p>':`
      <p class="project-source">${esc(p.linked?'Linked source · '+p.source:p.dir)}</p>
      <div class="folder-grid">${storageLabels.map(x=>btn('projectReveal','folder',x,'outline',x==='Source'?p.source:'Open '+x,x)).join('')}</div>
      <div class="pair brief-title"><label for="projectBrief">Shared project brief</label><small id="projectSaved" role="status"></small></div>
      <textarea id="projectBrief" rows="4" maxlength="8000" placeholder="Goals, constraints and decisions…">${esc(p.brief)}</textarea>
      <p>Nyquest Maxwell reads Brief.md for each chat and swarm in this project. Attach files to include them in text handoffs.</p>
      <div class="pair">${btn('projectSave','check','Save brief','outline')}${btn('swarmHistory','history','Run history · '+state.swarms.length,'link')}</div>`}
  </div>`;
}
async function projects(intent=false,filters={}){
  projectIntent=intent;
  libraryState=await call('projects');
  const {project:p,root,error}=libraryState;
  const linkCurrent=state.chat.folder&&!p;
  modal('Projects',`<div class="workspace" id="projectLibrary">
    <div class="project-import">
      <div><b>One library for every assistant</b><p>Links local folders and visible project pages from Nyquest Maxwell’s signed-in browsers. Your files stay in place.</p></div>
      ${btn('projectImport','import','Import all projects','primary')}
    </div>
    <div id="projectReport" aria-live="polite"></div>
    ${error?'<p class="project-error">'+esc(error)+'</p>':''}
    <div class="project-columns">
      <section class="project-list" aria-label="Project library">
        <div class="project-find">
          <div>${icon('search',17)}<input id="projectFilter" type="search" autofocus aria-label="Find a project" aria-controls="projectItems" placeholder="Find by project, source or path" value="${esc(filters.query||'')}"></div>
          <select id="projectSource" aria-label="Filter by source" aria-controls="projectItems"></select>
        </div>
        <div class="pair project-count"><small id="projectMatches" role="status"></small><small>Enter to open · Attach keeps this chat</small></div>
        <div id="projectItems" tabindex="0" aria-label="Matching projects"></div>
      </section>
      <aside class="project-sidebar" aria-label="Current chat and library settings">
        <h3>Current chat${p?btn('projectNew','plus','New project','link'):''}</h3>
        ${projectDetails(p)}
        <p class="project-notice">Open resumes a project’s last chat or starts a new one. Attach keeps this chat’s history, notes and files.</p>
        <div class="create-project">
          <label for="projectName">Create and attach to this chat</label>
          <input id="projectName" maxlength="72" placeholder="New project name">
          <div>${btn('projectCreate','plus','Create project','outline')}${btn('projectLink','folder','Link folder','outline','Choose an existing folder without moving it')}</div>
          ${linkCurrent?btn('projectFromChat','folder','Link current folder · <span class="ell">'+esc(leaf(state.chat.folder))+'</span>','link',state.chat.folder):''}
        </div>
        <div class="project-root">
          <div class="pair"><b>Shared library folder</b>${mini('projectCopy','copy','Copy library path')}</div>
          <small title="${esc(root)}">${esc(root)}</small>
          <div>${btn('projectReveal','external','Open','link','Open the library folder','library')}${btn('projectRoot','settings','Change location','link')}${state.prefs.projectRoot?mini('projectReset','sync','Restore Documents location'):''}</div>
        </div>
      </aside>
    </div></div>`,
    (p?btn('projectDetach','','Detach chat','link','Keep all project files and remove this chat’s connection'):'')+
    btn('projectLoose','folder','Use folder only','outline','Select a working folder without a project')+
    (p&&!p.error?btn('swarm','swarm',projectIntent?'Continue to swarm':'Start a swarm','primary')+btn('projectDone','check','Done','outline'):btn('dismiss','','Close','outline')),true);
  dlg.classList.add('work-modal');
  projectIndex(filters.source);
  $('#projectFilter').oninput=$('#projectSource').onchange=projectItems;
  $('#projectFilter').onkeydown=e=>{
    if(e.key==='Enter'&&!e.isComposing){
      e.preventDefault();
      const first=$('#projectItems section .project-open:not(:disabled),#projectItems details[open] .project-open:not(:disabled)');
      if(!first)say('No available match. Try another name or source.');
      else first?.click();
    }
  };
  $('#projectName').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();invoke('projectCreate');}};
  if($('#projectBrief'))$('#projectBrief').oninput=()=>projectEditStatus();
}
async function updateProjectIndex(op,key,library,filters){
  const importing=op==='projectImport',button=$('[data-do=projectImport]');
  const labeling=op==='projectLabel'||op==='projectResetLabel';
  const nickname=labeling&&(op==='projectResetLabel'?'':$('#projectNickname').value.trim());
  const scroll=labeling&&Number($('#projectLabelEditor').dataset.scroll);
  const label=button.innerHTML;
  if(importing){
    button.setAttribute('aria-busy','true');
    button.innerHTML=icon('sync')+'Importing…';
    $('#projectReport').textContent='Checking local folders and browser projects…';
  }
  try{
    const next=labeling?await call('projectLabel',{key,label:nickname}):await call(op,importing?{}:{key});
    if(!library.isConnected||!dlg.open)return;
    draw(next);
    const fresh=await call('projects');
    if(!library.isConnected||!dlg.open)return;
    // Library changes must preserve the original brief revision and unsaved edits.
    libraryState={...fresh,project:libraryState.project};
    if(labeling){
      projectItems();
      $('#projectItems').scrollTop=scroll;
      projectLabelControl(key)?.focus({preventScroll:true});
      say(nickname?'Library nickname saved.':'Original name restored in Nyquest Maxwell.');
      return;
    }
    projectIndex(filters.source);
    if(!importing){
      const pinned=Array.from($('#projectItems').querySelectorAll('[data-do=projectPin]')).find(b=>b.dataset.arg===key);
      pinned?.focus();
    }
  }catch(error){
    if(importing&&library.isConnected)$('#projectReport').innerHTML=projectReport(libraryState.report);
    throw error;
  }finally{
    if(importing){button.removeAttribute('aria-busy');button.innerHTML=label;}
  }
}
async function projectAction(op,arg){
  const library=$('#projectLibrary');
  if(!library||library.hasAttribute('aria-busy'))return;
  if(op==='projectEditLabel')return projectLabelEditor(arg);
  if(op==='projectCancelLabel'){
    const editor=$('#projectLabelEditor');
    $('#projectItems').scrollTop=Number(editor.dataset.scroll);
    editor.remove();projectLabelControl(arg)?.focus({preventScroll:true});return;
  }
  if(op==='projectNew'){$('#projectName').focus();return;}
  if(op==='projectCopy'){await call('copy',libraryState.root);say('Library path copied');return;}
  if(op==='projectReveal')return call('projectReveal',{area:arg});
  if(op==='projectClear'){
    $('#projectFilter').value='';$('#projectSource').value='';projectItems();$('#projectFilter').focus();return;
  }
  const filters={source:$('#projectSource').value,query:$('#projectFilter').value};
  const controls=dlg.querySelectorAll('button:not(:disabled):not([data-do=dismiss]),input,textarea,select');
  library.setAttribute('aria-busy','true');
  for(const control of controls)control.disabled=true;
  try{
    if(['projectImport','projectPin','projectLabel','projectResetLabel'].includes(op))return await updateProjectIndex(op,arg,library,filters);
    await saveProject();
    if(!library.isConnected||!dlg.open)return;
    if(op==='projectSave')return projectEditStatus(true);
    if(op==='projectLoose')return await change('folder');
    if(op==='projectDone'){closeDialog();return;}
    if(op==='projectSite'&&Object.hasOwn(projectSites,arg)){
      closeDialog();
      return await openSite(...projectSites[arg]);
    }
    if(op==='projectDetach')return await change('projectDetach');
    if(op==='projectOpen'){
      const p=libraryState.items.find(item=>projectKey(item)===arg);
      if(!p||p.unavailable)throw Error('Refresh the library and choose an available project.');
      if(p.web){closeDialog();return await openBrowserProject(arg);}
      await change('projectOpen',{key:arg},true);
      if(projectIntent)await invoke('swarm');
      return;
    }
    if(op==='projectUse')draw(await call(op,{dir:arg}));
    else if(op==='projectRoot'||op==='projectReset')draw(await call('projectRoot',{reset:op==='projectReset'}));
    else if(['projectCreate','projectLink','projectFromChat'].includes(op)){
      const name=$('#projectName').value.trim()||(op==='projectFromChat'?leaf(state.chat.folder):'');
      if(!name)throw Error('Name the project first.');
      draw(await call('projectCreate',{name,link:op==='projectLink',current:op==='projectFromChat'}));
    }else throw Error('Unknown project action.');
    if(library.isConnected&&dlg.open)await projects(projectIntent,op==='projectUse'?filters:{});
  }finally{
    library.removeAttribute('aria-busy');
    for(const control of controls)control.disabled=false;
    if(library.isConnected&&dlg.open){
      if(op==='projectImport')$('#projectFilter').focus();
      if(['projectCreate','projectLink'].includes(op)&&!$('#projectName').value.trim())$('#projectName').focus();
    }
  }
}
return { projectPending, projectTitle, saveProject, projects, projectAction };
})();
