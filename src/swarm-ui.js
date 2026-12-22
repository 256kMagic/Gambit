'use strict';
// Easy Swarms (0.46): a preset, a goal and a team of chips start a run in one
// or two clicks. The per-worker prompts are still built and signed by the main
// process; the review screen opens when a worker is near its usage limit or
// the user asks for it. A plan remains a draft until a signed preview starts.
const { swarmActive, swarmHere, isPlanning, incomingSwarm, swarmAction } = (() => {
let teamDraft,teamPreview,teamInfo,liveRun,boardRun,launching=false,launchChat='',branchReturn='branches';
const branchRows=new Map();
const ongoing=run=>!!run&&['queued','running','synthesizing'].includes(run.status);
const swarmActive=()=>launching||ongoing(liveRun);
// A swarm belongs to the chat it started in (0.81); other chats keep working.
const swarmChat=()=>ongoing(liveRun)?liveRun.chatId:launching?launchChat:'';
const swarmHere=()=>swarmActive()&&!!state&&swarmChat()===state.chat.uuid;
const PRESETS={ask:'Ask the room',code:'Code on branches',review:'Build + Review',research:'Research'};
const teamRoles={
  split:[
    'Build the primary solution. Provide concrete work that meets the goal and explain how to use it.',
    'Develop a test plan and test cases. Check edge cases and identify the most important ways the solution could fail.',
    'Design the integration. Map dependencies and interfaces and supply the steps or files needed to put the work together.',
    'Check requirements and user experience. Recommend specific fixes for gaps and accessibility issues.',
    'Produce a second implementation focused on simplicity and maintainability.',
    'Review reliability and performance. Identify bottlenecks and give concrete mitigations.',
    'Write user documentation and a concise release checklist.'
  ],
  compare:['Solve the entire goal independently. Explain your assumptions, provide the result and describe a way to verify it.'],
  research:[
    'Map the central question and produce an evidence-based answer. Identify unsupported claims.',
    'Examine counterarguments, missing information and uncertainty. State what would change the conclusion.',
    'Compare practical alternatives using consistent criteria. Provide a recommendation.',
    'Build a validation plan. Explain which observations would support or refute the claims.',
    'Assess scope, timeline and resources. State all assumptions.',
    'Investigate implications for end users and accessibility.',
    'Summarize the decision points and propose next steps.'
  ],
  build:'Build the change on your branch. Keep it focused, add or update tests where the project has them, and list the files you changed.',
  check:'Study the code this goal touches, read only. List the risks, edge cases and tests the change needs, so the final review can check the build against them.'
};
const sameFolder=(a,b)=>!!a&&!!b&&a.toLowerCase()===b.toLowerCase();
function readyWorker(id){
  const c=state.connections[id];
  return possible(id)&&(id!=='local'||c.listed||c.saved||state.usage[id].used>0);
}
const teamKey=()=>state.chat.uuid+'|'+(state.chat.folder||'');
function defaultPlan(){
  return {key:teamKey(),uuid:state.chat.uuid,goal:box.value.slice(0,8000),preset:'ask',selected:[],tasks:{},customized:false,readOnly:[],
    lead:'',strategy:'compare',write:false,inspect:false,branches:false,includeChat:false,includeFiles:false,autoSplit:false,reviewBeforeStart:false,drawer:false};
}
// Fill the draft from a preset, the saved team and what this chat can offer.
function applyPreset(d,preset){
  const info=teamInfo||{},saved=state.prefs.swarm,ready=all.filter(readyWorker),coders=ready.filter(id=>agents.includes(id));
  if((preset==='code'||preset==='review')&&!info.source)preset='ask';
  const remembered=pool=>(saved?.workers||[]).filter(id=>pool.includes(id));
  const pick=(pool,n)=>{const r=remembered(pool);return r.length?r:pool.slice(0,n);};
  Object.assign(d,{preset,tasks:{},customized:false,readOnly:[],write:false,branches:false,inspect:!!info.source,
    includeChat:state.chat.turns.length>0,includeFiles:false,lead:''});
  if(preset==='ask'){d.strategy='compare';d.selected=pick(ready,3);}
  if(preset==='research'){
    d.strategy='research';d.selected=pick(ready,3);
    const own=state.chat.id;
    if(readyWorker(own)){if(!d.selected.includes(own))d.selected=[own,...d.selected].slice(0,3);d.lead=own;}
  }
  if(preset==='code'){d.strategy='split';d.selected=pick(coders,3);d.write=!!d.selected.length;d.branches=d.write&&!!info.git;}
  if(preset==='review'){
    const builder=remembered(coders)[0]||coders[0];
    const others=ready.filter(id=>id!==builder);
    const reviewers=[...others.filter(id=>agents.includes(id)),...others.filter(id=>!agents.includes(id))].slice(0,2);
    d.strategy='split';d.selected=builder?[builder,...reviewers]:reviewers;d.readOnly=builder?reviewers:[];
    d.write=!!builder;d.branches=d.write&&!!info.git;d.lead=reviewers[0]||'';
  }
  if(saved?.preset===preset&&(preset==='ask'||preset==='code')&&d.selected.includes(saved.lead))d.lead=saved.lead;
  d.autoSplit=!!saved?.autoSplit;d.reviewBeforeStart=!!saved?.reviewBeforeStart;
}
function roleFor(id){
  const d=teamDraft;
  if(d.preset==='review'&&d.write)return teamRoles[d.readOnly.includes(id)?'check':'build'];
  const roles=teamRoles[d.strategy];
  return roles[Math.max(0,d.selected.indexOf(id))%roles.length];
}
function swarmTitle(){
  if(state.project)return projectTitle();
  const name=teamInfo?.name||(state.chat.folder?state.chat.folder.split(/[\\/]/).pop():'');
  return '<span class="project-title">'+icon(name?'folder':'chat',18)+'<b class="ell">'+esc(name||'This chat')+'</b></span>';
}
function contextBadge(){
  const i=teamInfo||{};
  const [cls,text]=i.error?['warn',i.error]:i.kind==='scratch'?['','No folder · read only']:i.git?['ok','Git repo · branches ready']:
    i.kind==='project'?['','Project · task folders']:['','Folder · task folders'];
  return '<span class="ctx-badge '+cls+'" title="'+esc(i.source||text)+'">'+esc(text)+'</span>';
}
function summaryText(){
  const d=teamDraft,n=d.selected.length,name=teamInfo?.name||'this folder';
  if(!n)return 'Pick at least one assistant.';
  const coders=d.selected.filter(id=>agents.includes(id)&&!(d.write&&d.readOnly.includes(id)));
  let access='Read only: assistants answer in text.';
  if(d.write&&coders.length)access=d.branches?coders.map(metalabel).join(', ')+' edit their own git branches of '+name+'. Your checkout stays unchanged until you merge.':
    coders.map(metalabel).join(', ')+' write in their own task folders.';
  else if(d.inspect&&d.selected.some(id=>agents.includes(id)))access='Coding assistants can read '+name+'. Nothing is changed.';
  if(d.write&&d.readOnly.length)access+=' '+d.readOnly.map(metalabel).join(', ')+' review'+(d.readOnly.length===1?'s':'')+' it read only.';
  return n+' assistant'+(n===1?'':'s')+' in parallel'+(d.lead?' · '+metalabel(d.lead)+' writes the final report':'')+'. '+access+
    (d.includeChat?' This chat is included.':'')+' Each request counts toward that assistant’s usage.';
}
function chips(){
  const d=teamDraft,ids=all.filter(possible);
  if(!ids.length)return '<p class="hint">Connect an assistant first. '+btn('connect','plug','Connections','link')+'</p>';
  return ids.map(id=>{
    const on=d.selected.includes(id),choice=activeChoice(id);
    return `<button type="button" class="worker-chip${on?' on':''}" data-chip="${id}" aria-pressed="${on}" title="${esc(status(id))}">${logo(id,18)}<span>${metalabel(id)}${on&&d.write&&d.readOnly.includes(id)?'<small>reviews</small>':''}</span><small class="ell">${esc(choice?.label||model(id))}</small></button>`;
  }).join('');
}
function teamControls(){
  const d=teamDraft,ids=d.selected,info=teamInfo||{};
  if(!ids.includes(d.lead))d.lead='';
  d.readOnly=d.readOnly.filter(id=>ids.includes(id));
  const lead=$('#swarmLead');
  lead.replaceChildren(new Option('Maxwell · collect replies',''),...ids.map(id=>new Option(metalabel(id),id)));
  lead.value=d.lead;
  const n=ids.length;
  $('#workerCount').textContent=n+' selected';
  $('#swarmPreviewButton').disabled=!n;
  const go=$('#popup [data-do=swarmGo]');
  if(go)go.disabled=!n||planningNow;
  const anyAgent=ids.some(id=>agents.includes(id));
  if(!anyAgent||!info.source)d.write=false;
  if(!anyAgent||!info.source)d.inspect=false;
  $('#swarmWrite').disabled=!anyAgent||!info.source;
  $('#swarmInspect').disabled=!anyAgent||!info.source;
  $('#swarmWrite').checked=d.write;
  $('#swarmInspect').checked=d.inspect;
  const canBranch=anyAgent&&d.write&&!!info.git;
  if(!canBranch)d.branches=false;
  $('#swarmBranches').disabled=!canBranch;
  $('#swarmBranches').checked=!!d.branches;
  $('#swarmChat').checked=d.includeChat;
  $('#swarmAutoSplit').checked=d.autoSplit;
  $('#autoSplitWrap').hidden=n<2||d.strategy==='compare';
  $('#swarmReviewFirst').checked=d.reviewBeforeStart;
  $('#team .team-hint').textContent=n? n+' parallel task'+(n===1?'':'s')+(d.lead?' + 1 synthesis':''):'Pick assistants above';
  $('#swarmSummary').textContent=summaryText();
  for(const b of document.querySelectorAll('#team [data-preset]')){
    const on=b.dataset.preset===d.preset;
    b.classList.toggle('on',on);b.setAttribute('aria-checked',on);
  }
  $('#workerChips').innerHTML=chips();
  for(const c of document.querySelectorAll('#workerChips [data-chip]'))c.onclick=()=>{
    const id=c.dataset.chip;
    d.selected=d.selected.includes(id)?d.selected.filter(x=>x!==id):[...d.selected,id];
    teamControls();
  };
  for(const id of all){
    const active=ids.includes(id);
    const row=$('#member-'+id);
    row.classList.toggle('assigned',active);
    row.querySelector('input').checked=active;
    const task=row.querySelector('textarea');
    if(task){
      task.disabled=!active;
      task.value=d.tasks[id]??(active?roleFor(id):'');
      task.placeholder=active?'Describe this assignment…':'Select to assign a task';
    }
  }
}
function teamRow(id){
  const c=state.connections[id],u=state.usage[id],available=possible(id);
  const choice=activeChoice(id);
  const label=choice?.label||model(id);
  const task=available?`<textarea class="job-text" rows="2" data-task="${id}" aria-label="Task for ${metalabel(id)}" maxlength="2000"></textarea>`:
    `<div class="job-off">${esc(status(id))} ${btn('setup','plug','Connect','link','',id)}</div>`;
  const line=id==='local'&&!readyWorker(id)?'Unverified server':u.reason;
  return `<div class="member" id="member-${id}">
      <div class="member-id">
        <label><input data-worker="${id}" type="checkbox" ${available?'':'disabled'}>${logo(id,21)}<b>${metalabel(id)}</b></label>
        <small class="ell ${u.warning?'at-limit':''}" title="${esc(line)}">${available?esc(line):'Unavailable'}</small>
      </div>
      ${task}
      ${available?btn('swarmModel','',`<span class="ell">${esc(label)}<small>${esc(levelName(state.configs[id].effort))} effort</small></span>${icon('down',14)}`,'job-model','Model and effort for '+metalabel(id),id):''}
    </div>`;
}
// opts: true for a fresh draft, a preset name, or {preset, goal} from /swarm.
async function teamConfig(opts) {
  const o=opts&&typeof opts==='object'?opts:typeof opts==='string'?{preset:opts}:{};
  teamInfo=await call('swarmInfo');
  if(opts===true||o.preset||!teamDraft||teamDraft.key!==teamKey()){
    teamDraft=defaultPlan();
    applyPreset(teamDraft,o.preset||state.prefs.swarm?.preset||'ask');
  }
  if(o.goal)teamDraft.goal=o.goal.slice(0,8000);
  const d=teamDraft;
  d.selected=d.selected.filter(possible);
  teamPreview=null;
  const flag=(key,title,detail,value)=>`<label class="swarm-flag"><input type="checkbox" id="${key}" ${value?'checked':''}><span>${title}<small>${detail}</small></span></label>`;
  const noFolder=!teamInfo.source;
  const pills=Object.entries(PRESETS).map(([key,label])=>{
    const off=noFolder&&(key==='code'||key==='review');
    return `<button type="button" role="radio" class="preset-pill" data-preset="${key}" aria-checked="false" ${off?'disabled title="Choose a project folder to let assistants code"':''}>${key==='code'&&teamInfo.source&&!teamInfo.git?'Code in task folders':label}</button>`;
  }).join('');
  modal('Swarm',`<div id="team" class="workspace">
    <div class="team-top"><div class="preset-pills" role="radiogroup" aria-label="Swarm preset">${pills}</div><span class="grow"></span>
    ${btn('swarmHistory','history','History · '+state.swarms.length,'link')}</div>
    <div class="team-context">${swarmTitle()}${contextBadge()}${noFolder?btn('folder','folder','Choose folder','link','Choose a project folder to let assistants code'):''}</div>
    <label class="goal-field">Goal<textarea autofocus id="swarmGoal" maxlength="8000" rows="2" placeholder="What should the team do? Ctrl + Enter starts.">${esc(d.goal)}</textarea></label>
    <div class="worker-chips" id="workerChips" aria-label="Assistants"></div>
    <div class="quick-toggles">
      <label class="finish-line" for="swarmLead">Final report<select id="swarmLead"></select></label>
      <label class="toggle"><input type="checkbox" id="swarmChat">Include this chat</label>
      <label class="toggle" id="autoSplitWrap"><input type="checkbox" id="swarmAutoSplit">Auto-split tasks</label>
    </div>
    <p class="team-note" id="swarmSummary" aria-live="polite"></p>
    <details class="swarm-custom" id="swarmCustom" ${d.drawer?'open':''}><summary>${icon('down',14)}Customize tasks, files and access</summary>
    <div class="team-bar"><b>Assignments</b><small id="workerCount"></small><span class="grow"></span>
    ${btn('swarmPlan','spark','Draft tasks','outline','Ask a selected assistant to draft assignments')}
    <select id="taskStrategy" aria-label="Assignment template"><option value="split">Split work</option><option value="compare">Compare answers</option><option value="research">Research</option></select>
    ${btn('swarmAll','','All connected','outline')}${btn('swarmNone','','Clear','link')}</div>
    <div class="team-roster">${all.map(teamRow).join('')}</div>
    <div class="team-inputs">
      ${state.project?btn('swarmFiles','attach','Add project files','link'):''}
      ${state.project?.linked?btn('swarmFiles','folder','Linked source','link','','linked'):''}
      ${state.chat.files.length?'<label class="toggle"><input type="checkbox" id="swarmFiles" '+(d.includeFiles||d.includeChat?'checked':'')+' '+(d.includeChat?'disabled':'')+'>Include attached text ('+state.chat.files.length+')</label>':''}
      </div>
    ${state.chat.files.length?'<div class="swarm-files">'+state.chat.files.map(f=>btn('swarmDetach','note',esc(f.name)+icon('close',13),'chip','Remove from this chat',f.uuid)).join('')+'</div>':''}
    <div class="swarm-access">
    ${flag('swarmInspect','Read project files','Coding assistants can read the folder',d.inspect)}
    ${flag('swarmWrite','Create files','Coding assistants write in their own task folders',d.write)}
    ${flag('swarmBranches','Work on branches','Each coding assistant edits its own git branch of the folder',d.branches)}
    ${flag('swarmReviewFirst','Review prompts before starting','Always show each prompt first',d.reviewBeforeStart)}
    </div>
    <p class="team-note"><span class="team-hint"></span> · Each assistant gets the goal and the full list of tasks. API connections receive text.</p>
    </details>
    </div>`,btn('dismiss','','Close','outline')+btn('swarmPreview','eye','Review prompts','outline')+btn('swarmGo','swarm','Start swarm','primary'),true);
  dlg.classList.add('team-modal');
  $('#popup [data-do=swarmPreview]').id='swarmPreviewButton';
  $('#taskStrategy').value=d.strategy;
  $('#taskStrategy').onchange=e=>{d.strategy=e.target.value;teamControls();};
  $('#swarmCustom').ontoggle=e=>{d.drawer=e.target.open;};
  $('#swarmGoal').oninput=e=>d.goal=e.target.value;
  $('#swarmGoal').onkeydown=e=>{if(e.key==='Enter'&&e.ctrlKey){e.preventDefault();e.stopPropagation();invoke('swarmGo');}};
  $('#swarmLead').oninput=e=>{d.lead=e.target.value;teamControls();};
  $('#swarmChat').onchange=e=>{d.includeChat=e.target.checked;
    if($('#swarmFiles')){$('#swarmFiles').checked=d.includeChat||d.includeFiles;$('#swarmFiles').disabled=d.includeChat;}
    teamControls();
  };
  if($('#swarmFiles'))$('#swarmFiles').onchange=e=>d.includeFiles=e.target.checked;
  $('#swarmWrite').onchange=e=>{d.write=e.target.checked;teamControls();};
  $('#swarmBranches').onchange=e=>{d.branches=e.target.checked;teamControls();};
  $('#swarmInspect').onchange=e=>{d.inspect=e.target.checked;teamControls();};
  $('#swarmAutoSplit').onchange=e=>{d.autoSplit=e.target.checked;};
  $('#swarmReviewFirst').onchange=e=>{d.reviewBeforeStart=e.target.checked;};
  for(const b of document.querySelectorAll('#team [data-preset]'))b.onclick=()=>{
    if(b.disabled||b.dataset.preset===d.preset)return;
    const goal=d.goal;applyPreset(d,b.dataset.preset);d.goal=goal;teamControls();
  };
  for(const e of document.querySelectorAll('#team input[data-worker]'))e.onchange=()=>{
    d.selected=all.filter(id=>$('#team [data-worker="'+id+'"]').checked);
    teamControls();
  };
  for(const e of document.querySelectorAll('#team [data-task]'))e.oninput=()=>{d.tasks[e.dataset.task]=e.value;d.customized=true;};
  teamControls();
}
function memberSettings(id){
  const c=state.connections[id],cfg=state.configs[id];
  modal(metalabel(id)+' · Swarm settings',`<div class="fields">
    <p>These settings apply to this provider in Maxwell. Your swarm assignments will stay here.</p>
    <label>Model<select id="jobModel"><option value="">Use provider default</option>${c.choices.map(m=>'<option value="'+esc(m.id)+'">'+esc(m.label||m.id)+'</option>').join('')}</select></label>
    <label>Effort<select id="jobEffort"></select></label>
    <p>${id==='claude'?'Your account determines access. Fable can spend additional usage credits.':'Select a model to see its available effort levels.'}</p></div>`,
    btn('swarmBack','','Back','outline')+btn('swarmModelSave','check','Save and return','primary','',id));
  const select=$('#jobModel');
  select.value=cfg.model||'';
  select.onchange=()=>{
    const m=c.choices.find(x=>x.id===select.value);
    $('#jobEffort').replaceChildren(new Option('Auto',''),...(m?.efforts||[]).map(v=>new Option(levelName(v),v)));
    if(m?.id===cfg.model)$('#jobEffort').value=cfg.effort||'';
  };
  select.onchange();
}
function teamInput(){
  const d=teamDraft;
  return {goal:d.goal.trim(),lead:d.lead,write:d.write,includeChat:d.includeChat,includeFiles:d.includeFiles,inspect:d.inspect,branches:!!d.branches,
    assignments:d.selected.map(id=>({id,task:(d.tasks[id]??roleFor(id)).trim(),...(d.write&&d.readOnly.includes(id)&&{readOnly:true})}))};
}
// Remember the preset, team, lead and switches for next time.
async function rememberTeam(){
  const d=teamDraft;
  try{state.prefs.swarm=await call('swarmPrefs',{preset:d.preset,workers:d.selected.slice(),lead:d.lead,autoSplit:!!d.autoSplit,reviewBeforeStart:!!d.reviewBeforeStart});}
  catch{/* Remembering is a convenience; the run does not depend on it. */}
}
// One click: draft tasks if asked, sign the plan, and start unless a worker is
// near its usage limit or the user wants to review the prompts first.
async function quickStart(){
  if(launching||planningNow)return;
  const d=teamDraft;
  if(!d.goal.trim())throw Error('Enter a goal for the team.');
  if(!d.selected.length)throw Error('Choose at least one assistant.');
  await rememberTeam();
  if(d.autoSplit&&!d.customized&&d.selected.length>=2&&d.strategy!=='compare'&&!(await autoDraft()))return;
  if(teamDraft!==d||!$('#team'))return;
  const input=teamInput();
  const plan=await call('swarmPreview',input);
  if(teamDraft!==d)return;
  if(d.reviewBeforeStart||plan.workers.some(w=>w.warning)||plan.leadWarning)return reviewTeam(plan,input);
  teamPreview={...input,signature:plan.signature};
  return startTeam();
}
async function autoDraft(){
  const d=teamDraft,planner=d.selected.includes(d.lead)?d.lead:d.selected[0];
  const input={goal:d.goal.trim(),ids:d.selected.slice(),planner};
  const plan=await call('planPreview',input);
  // A planner near its limit gets the usual planning review instead.
  if(plan.warning){await plannerReview(planner);return false;}
  planningNow=true;
  const go=$('#popup [data-do=swarmGo]');
  if(go){go.disabled=true;go.lastChild.textContent='Drafting tasks…';}
  $('#swarmSummary').textContent='Drafting tasks with '+metalabel(planner)+'…';
  try{
    const result=await call('planTasks',{...input,signature:plan.signature});
    d.tasks=Object.fromEntries(result.assignments.map(w=>[w.id,w.task]));
    d.customized=true;
  }finally{
    planningNow=false;
    draw(await call('view'));
    if(teamDraft===d&&$('#team'))teamControls();
    if(go){go.lastChild.textContent='Start swarm';}
  }
  return true;
}
async function reviewTeam(given,givenInput){
  if(!teamDraft.goal.trim())throw Error('Enter a goal for the team.');
  const input=givenInput||teamInput();
  const plan=given||await call('swarmPreview',input);
  teamPreview={...input,signature:plan.signature};
  const warning=plan.workers.filter(w=>w.warning).map(w=>metalabel(w.id));
  const tasks=plan.workers.map(w=>`<details class="review-job">
    <summary>${logo(w.id,22)}<b>${metalabel(w.id)}${w.readOnly?' · read only':''}</b><span class="ell">${esc(w.model||'Default')} · ${esc(levelName(w.effort))}</span><small>${w.prompt.length.toLocaleString()} characters</small>${icon('down',16)}</summary>
    <p>${esc(w.task)}</p><pre class="paper">${esc(w.prompt)}</pre>
  </details>`).join('');
  const lead=input.lead?metalabel(input.lead):'';
  const where=esc(plan.context?.source||state.project?.source||'');
  modal('Review swarm',`<div id="swarmPreview" class="workspace">
    <div class="pair">${swarmTitle()}<b>${plan.workers.length} simultaneous requests${lead?' + 1 final request':''}</b></div>
    <h3>${esc(input.goal)}</h3>
    <p>Expand a task to see its prompt. Each assistant receives the full assignment list. ${input.includeChat?'Chat history, notes and attached text are included within context limits.':input.includeFiles?'Attached text is included. Chat history and notes are excluded.':'No chat history, notes or snapshots will be included.'}</p>
    ${warning.length||plan.leadWarning?'<p class="project-error">Check usage limits for '+esc([...new Set([...warning,...(plan.leadWarning?[lead]:[])])].join(', '))+' before starting.</p>':''}
    <div class="review-jobs">${tasks}</div>
    ${lead?'<details class="review-job"><summary>'+logo(input.lead,22)+'<b>'+lead+' · Synthesis</b><span>After the team finishes</span>'+icon('down')+'</summary><pre class="paper">'+esc(plan.leadPrompt)+'[Completed reports, task status'+(input.branches?' and branch changes':'')+']</pre></details>':''}
    <div class="review-notes">
    <p><b>${lead?'Final pass by '+lead:'Maxwell collects the results'}</b> · ${lead?'This sends successful replies, including work from other providers, to '+lead+' in an additional request.':'No extra model request.'}</p>
    <p>${input.inspect?'Coding assistants may read and send files from '+where+' to their providers. Only use trusted folders.':'Project source access is off. Coding assistants start in separate empty folders.'}
    ${input.branches?'Each coding assistant edits its own new git branch of '+where+' in a separate folder. Your checkout is not changed. Review and merge each branch from the Swarm window afterwards.':input.write?'Each coding assistant can write in its own task folder. Its permissions may block the source path. Review agent changes.':'The CLIs use their read-only or planning controls.'}</p>
    <p>Each request counts toward usage and may incur charges. ${state.project?'Reports and generated files are ordinary files in the project’s Swarm folder.':'Reports and task folders are kept in Maxwell’s profile; open them from the run.'} The result joins this conversation.</p>
    </div></div>`,btn('swarmBack','','Edit tasks','outline')+btn('swarmStart','swarm','Start swarm','primary'),true);
  dlg.classList.add('team-modal');
}

const jobLabels={queued:'Queued',running:'Working',synthesizing:'Synthesizing',done:'Complete',cancelled:'Stopped',failed:'Failed',partial:'Partial',interrupted:'Interrupted'};
function statusTag(job){
  return '<span class="job-tag '+esc(job.status)+'">'+(jobLabels[job.status]||'Pending')+'</span>';
}
// Branch state on a finished worker's card, with Run check, Merge and Discard.
function branchLine(w,run){
  const b=w.branch,row=branchRows.get(run.uuid)?.find(r=>r.id===w.id);
  if(!b||ongoing(run))return '';
  const n=row?.fileCount??b.fileCount??0;
  const files=n+' file'+(n===1?'':'s');
  const text=b.merged?'Merged into '+esc(b.merged.into)+' · '+esc(b.merged.hash):b.deleted?'Branch discarded':b.removed?'Branch folder removed':
    !row?'Checking '+esc(b.branch)+'…':row.error?esc(row.error):!(row.commits||row.uncommitted)?'No changes':
    row.conflicts.length?row.conflicts.length+' conflicting file'+(row.conflicts.length===1?'':'s')+' · '+files:'Clean · '+files+' changed';
  const badge=b.merged?'ok':row&&!row.error&&row.conflicts?.length?'warn':row&&!row.error&&(row.commits||row.uncommitted)?'ok':'';
  const check=b.check?'<details class="branch-check '+(b.check.ok?'ok':'warn')+'"><summary>'+(b.check.ok?icon('check',13)+'Check passed':icon('close',13)+'Check failed')+' · '+esc(b.check.command)+'</summary><pre class="paper">'+esc(b.check.output||'No output.')+'</pre></details>':'';
  const live=!b.merged&&!b.removed&&row&&!row.error;
  const changes=live&&(row.commits||row.uncommitted);
  const canCheck=live&&state.projectCheck&&sameFolder(run.source,state.chat.folder);
  const actions=(canCheck?btn('swarmCheck','check','Run check','link','Run '+state.projectCheck.command+' in this branch',w.id):'')+
    (changes&&!row.conflicts.length&&!row.intoDirty?btn('swarmCardMerge','branch','Merge','outline','Merge into '+row.into,w.id):'')+
    (live?btn('swarmCardDiscard','trash','Discard','link','Delete this branch and its work',w.id):'');
  return '<div class="branch-line"><span class="ctx-badge '+badge+'" title="'+esc(b.branch)+'">'+text+'</span>'+(row?.intoDirty&&changes?'<small>Commit or stash your changes to merge.</small>':'')+'<span class="grow"></span>'+actions+'</div>'+check;
}
function showJob(w,final,run){
  const output=final?run.summary:w.answer;
  const live=ongoing(w);
  const label=metalabel(w.id);
  const task=final?'Synthesize the successful replies and identify gaps.':w.task;
  const modelLine=esc(w.model||'Provider default')+' · '+esc(levelName(w.effort))+(w.readOnly?' · read only':'');
  const action=w.status==='running'?btn('swarmStop','stop','Stop','link','Stop '+label,w.id):'';
  const value=w.error||w.partial||w.detail;
  const publish=!run.store&&!final&&!ongoing(run)&&w.status==='done'&&!w.reportError&&w.reportHash?(w.published?btn('projectReveal','check','In Deliverables','link','','Deliverables'):
    btn('swarmPublish','export','Publish','outline','Copy report and files to Deliverables',w.id)):'';
  const folder=!final&&run.write&&agents.includes(w.id)&&!w.readOnly?mini('swarmFolder','folder','Open task folder',w.id):'';
  return `<section class="job-card ${live?'inflight':''} ${final?'synthesis':''}" data-job="${final?'synthesis':w.id}">
    <div class="job-top">${logo(w.id,23)}<b>${label}${final?' · Final report':''}</b><span class="grow"></span>${statusTag(w)}</div>
    <small class="ell">${modelLine}${w.usage?' · '+(w.usage.input+w.usage.output).toLocaleString()+' tokens':''}</small>
    <div class="job-task" title="${esc(task)}">${esc(task)}</div>
    ${output?`<details class="job-result" data-output="${final?'synthesis':w.id}"><summary>${icon('down',14)}View ${final?'report':'reply'}</summary><div class="answer">${rich(output)}</div></details>`:
    `<div class="job-fragment">${esc(value|| (w.status==='queued'?'Waiting for the team…':live?'Connecting…':'No result.'))}</div>`}
    ${w.reportError?'<p class="project-error">This report could not be saved. The answer is available here.</p>':''}
    ${final?'':branchLine(w,run)}
    <div class="job-actions">${output?mini('swarmCopy','copy','Copy '+label+' result',final?'synthesis':w.id):''}${folder}<span class="grow"></span>${action}${publish}</div>
    </section>`;
}
function board(run){
  if(!run)throw Error('Reopen the chat to see this run.');
  const previous=$('#swarmBoard')&&boardRun?.uuid===run.uuid;
  const scroll=previous?$('.dlgbody').scrollTop:0;
  const expanded=previous?Array.from(document.querySelectorAll('.job-result[open]'),e=>e.dataset.output):[];
  boardRun=run;
  const active=ongoing(run);
  const jobs=[...run.workers,...(run.synthesis?[run.synthesis]:[])];
  const done=jobs.filter(w=>!ongoing(w)).length;
  const info=`<div class="workspace" id="swarmBoard"><div class="pair">${swarmTitle()}${statusTag(run)}</div>
    <h3>${esc(run.goal)}</h3>
    <div class="orchestrator"><img data-gambit-mark src="${gambitMark()}" alt=""><div><b>Maxwell</b><small>Orchestrator</small></div>
    <span class="team-progress">${bar(done/jobs.length*100)}</span><div><b>${done} / ${jobs.length} finished</b><small>${stamp(run.started)}</small></div></div>
    ${run.error?'<p class="project-error">'+esc(run.error)+'</p>':''}
    <div class="job-grid">${run.workers.map(w=>showJob(w,false,run)).join('')}${run.synthesis?showJob(run.synthesis,true,run):''}</div>
    <p>${active?'Closing this panel keeps the swarm running. You can reopen it from the sidebar.':run.store?'Reports and task folders are kept in Maxwell’s profile. Merge or discard each branch here or under Branches.':'Publish copies one worker’s report and files into Deliverables. Your project source stays in place.'}</p></div>`;
  modal('Swarm',info,active?btn('dismiss','','Hide','outline')+btn('swarmCancel','stop','Stop all','danger'):
    btn('swarmFolder','folder','Run folder','outline')+(run.workers.some(w=>w.branch)?btn('swarmBranches','branch','Branches','outline'):'')+btn('swarmHistory','history','History','outline')+
    (run.workers.some(w=>w.status!=='done')?btn('swarmRetry','sync','Retry unfinished','outline'):'')+
    btn('swarmReuse','swarm','Reuse tasks','outline')+btn('dismiss','check','Done','primary'),true);
  dlg.classList.add('team-modal');
  for(const id of expanded){const el=$('[data-output="'+id+'"]');if(el)el.open=true;}
  $('.dlgbody').scrollTop=scroll;
  // Branch status needs git. Fetch it once per opening and draw again.
  if(!active&&run.workers.some(w=>w.branch&&!w.branch.removed)&&!branchRows.has(run.uuid)){
    branchRows.set(run.uuid,null);
    call('swarmBranches',{runId:run.uuid}).then(rows=>{
      branchRows.set(run.uuid,rows);
      if($('#swarmBoard')&&boardRun?.uuid===run.uuid)board(boardRun);
    }).catch(()=>branchRows.delete(run.uuid));
  }
}
// Runs whose swarmStart has returned. A progress snapshot sent during the run
// can arrive after that reply; it must not mark a finished run as running again.
const settledRuns=new Set();
function incomingSwarm(run){
  if(settledRuns.has(run.uuid))return;
  const first=!liveRun||liveRun.uuid!==run.uuid;
  liveRun=run;
  if(first&&run.chatId===state.chat.uuid){
    state.running=true;
    draw(state);
  }else if(first)draw(state);
  if(dlg.open&&((first&&($('#swarmPreview')||$('#team')))||($('#swarmBoard')&&boardRun?.uuid===run.uuid)))board(run);
  const count=run.workers.filter(w=>!ongoing(w)).length;
  const label=$('#swarmBadge');
  if(label)label.textContent=count+'/'+run.workers.length;
  if($('#notices .swarm-progress'))$('#notices .swarm-progress').textContent='Swarm · '+count+' of '+run.workers.length+' tasks finished';
}
async function startTeam(){
  if(!teamPreview||launching)return;
  const input=teamPreview;
  for(const go of document.querySelectorAll('#popup [data-do=swarmStart],#popup [data-do=swarmGo]'))go.disabled=true;
  launching=true;
  launchChat=state.chat.uuid;
  let next,err;
  try {next=await call('swarmStart',input);}
  catch(e){err=e;next=await call('view');}
  finally{launching=false;liveRun=null;}
  if(!err&&next.swarms?.[0])settledRuns.add(next.swarms[0].uuid);
  const open=dlg.open&&($('#swarmBoard')||$('#swarmPreview')||$('#team'));
  // In another chat, update without moving the composer or the scroll position.
  draw(next,next.chat.uuid===launchChat);
  if(err){if(open)await teamConfig();throw err;}
  teamDraft=teamPreview=null;
  const run=next.swarms[0];
  branchRows.delete(run.uuid);
  if(open)board(run);
  else say('Swarm · '+jobLabels[run.status]+'. Open Swarm history for details.');
}
function teamHistory(){
  const rows=state.swarms.map(run=>btn('swarmView','swarm',`<span><b class="ell">${esc(run.goal)}</b><small>${stamp(run.started)} · ${run.workers.map(w=>metalabel(w.id)).join(', ')}</small></span>${statusTag(run)}`,'run-link','',run.uuid)).join('');
  modal('Swarm history',swarmTitle()+`<div class="run-list">${rows||'<p>No runs yet '+(state.project?'for this project':state.chat.folder?'for this folder':'without a folder')+'.</p>'}</div>`,
    (state.project?btn('projects','folders','Projects','outline'):'')+btn('swarmBlank','plus','New swarm','primary'),true);
}
async function swarmAction(op,arg){
  if(swarmActive()){
    if(op==='swarmStop')return call('swarmStop',{worker:arg});
    if(op==='swarmCancel')return call('stop',{uuid:swarmChat()});
    if(op==='swarm')return liveRun&&board(liveRun);
    if(!['swarmFolder','swarmCopy'].includes(op))return;
  }
  if(op==='swarm'||op==='swarmHistory')await saveProject();
  switch(op){
    case 'swarmBlank':return teamConfig(true);
    case 'swarm':planSequence++;return teamConfig(arg||undefined);
    case 'swarmBack':planSequence++;return teamConfig();
    case 'swarmHistory':return teamHistory();
    case 'swarmView':return board(state.swarms.find(s=>s.uuid===arg));
    case 'swarmAll':teamDraft.selected=all.filter(readyWorker);return teamControls();
    case 'swarmNone':teamDraft.selected=[];return teamControls();
    case 'swarmPlan':return plannerReview();
    case 'swarmPlanGo':return askPlanner();
    case 'swarmFiles':{
      const before=state.chat.files.map(f=>f.uuid);
      draw(await call('projectFiles',{source:arg==='linked'}));
      if(state.chat.files.some(f=>!before.includes(f.uuid)))teamDraft.includeFiles=true;
      return teamConfig();
    }
    case 'swarmDetach':{
      draw(await call('detach',{uuid:arg}));
      if(!state.chat.files.length)teamDraft.includeFiles=false;
      return teamConfig();
    }
    case 'swarmPreview':await rememberTeam();return reviewTeam();
    case 'swarmGo':return quickStart();
    case 'swarmModel':return memberSettings(arg);
    case 'swarmModelSave':{
      const next=await call('selection',{id:arg,model:$('#jobModel').value,effort:$('#jobEffort').value});
      draw(next);return teamConfig();
    }
    case 'swarmStart':return startTeam();
    case 'swarmBranches':branchReturn='branches';return swarmBranchView();
    case 'swarmBranchMerge':case 'swarmBranchKeep':case 'swarmBranchDiscard':case 'swarmBranchDiscardConfirm':return swarmBranchAct(op,arg);
    case 'swarmCardMerge':branchReturn='board';return swarmBranchAct('swarmBranchMerge',arg);
    case 'swarmCardDiscard':branchReturn='board';return swarmBranchAct('swarmBranchDiscard',arg);
    case 'swarmCheck':{
      const run=boardRun,cmd=state.projectCheck?.command;
      if(!cmd)throw Error('Save a check for this folder first, in Change access.');
      return modal('Run the check on this branch?','<p>Maxwell runs <code>'+esc(cmd)+'</code> in '+esc(metalabel(arg))+'’s branch folder:</p><pre class="paper">'+
        esc(run.workers.find(w=>w.id===arg)?.branch?.folder||'')+'</pre><p>The check runs code the assistant may have changed, such as tests. Only run it if you trust this work. It stops after 10 minutes.</p>',
        btn('swarmView','','Cancel','outline','',run.uuid)+btn('swarmCheckGo','check','Run check','primary','',arg));
    }
    case 'swarmCheckGo':{
      const runId=boardRun.uuid,cmd=state.projectCheck?.command;
      modal('Running check','<div class="orchestrator">'+logo(arg,30)+'<div><b>'+esc(metalabel(arg))+'’s branch</b><small>Running '+esc(cmd)+'… This can take a few minutes.</small></div></div>','');
      let r;
      try{r=await call('swarmBranchCheck',{runId,worker:arg,command:cmd});}
      finally{draw(r?.view||await call('view'));board(state.swarms.find(s=>s.uuid===runId)||boardRun);}
      return say(r.check.ok?'Check passed on '+metalabel(arg)+'’s branch':'Check failed on '+metalabel(arg)+'’s branch. See the output on its card.');
    }
    case 'swarmFolder':return call('projectReveal',{area:arg?'worker':'run',runId:boardRun.uuid,worker:arg||undefined});
    case 'swarmCopy':await call('copy',arg==='synthesis'?boardRun.summary:boardRun.workers.find(w=>w.id===arg).answer);return say('Copied');
    case 'swarmPublish':{
      const runId=boardRun.uuid;
      draw(await call('swarmPublish',{runId,worker:arg}));
      board(state.swarms.find(r=>r.uuid===runId));
      say('Copied to Deliverables');return;
    }
    case 'swarmReuse':case 'swarmRetry':{
      const tasks=boardRun.workers.filter(w=>op==='swarmReuse'||w.status!=='done');
      teamInfo=await call('swarmInfo');
      teamDraft={...defaultPlan(),goal:boardRun.goal,preset:boardRun.branches?'code':'ask',selected:tasks.map(w=>w.id),customized:true,drawer:true,
        tasks:Object.fromEntries(tasks.map(w=>[w.id,w.task])),readOnly:tasks.filter(w=>w.readOnly).map(w=>w.id),lead:boardRun.lead||'',
        strategy:'split',write:!!boardRun.write&&!!teamInfo.source,inspect:!!boardRun.inspect&&!!teamInfo.source,branches:!!boardRun.branches&&!!teamInfo.git,includeChat:!!boardRun.includeChat};
      return teamConfig();
    }
  }
}

// Branches from a swarm run: suggested merge order, conflicts and overlaps.
async function swarmBranchView(rows){
  const run=boardRun;
  rows??=await call('swarmBranches',{runId:run.uuid});
  if(boardRun!==run)return;
  const files=(list,n)=>list.length?'<ul class="branchFiles">'+list.slice(0,8).map(f=>'<li class="ell">'+esc(f)+'</li>').join('')+(n>8?'<li>…and '+(n-8)+' more</li>':'')+'</ul>':'';
  const card=r=>{
    const name=metalabel(r.id);
    const state_=r.merged?'Merged into '+esc(r.merged.into)+' · '+esc(r.merged.hash):r.removed?'Branch folder removed':r.error?esc(r.error):
      !(r.commits||r.uncommitted)?'No changes':r.conflicts.length?r.conflicts.length+' conflicting file'+(r.conflicts.length===1?'':'s')+' with '+esc(r.into):'Merges cleanly into '+esc(r.into);
    const actions=r.removed||r.error?'':
      ((r.commits||r.uncommitted)&&!r.merged&&!r.conflicts.length&&!r.intoDirty?btn('swarmBranchMerge','check','Merge','primary','',r.id):'')+
      btn('swarmBranchKeep','folder','Keep branch','outline','',r.id)+btn('swarmBranchDiscard','trash','Discard','danger','',r.id);
    return '<section class="job-card"><div class="job-top">'+logo(r.id,23)+'<b>'+(r.order?r.order+'. ':'')+name+'</b><span class="grow"></span><small class="ell">'+esc(r.branch)+'</small></div>'+
      '<small>'+state_+(r.fileCount?' · '+r.fileCount+' file'+(r.fileCount===1?'':'s'):'')+'</small>'+
      (r.conflicts.length?files(r.conflicts,r.conflicts.length):files(r.files||[],r.fileCount||0))+
      (r.overlaps?.length?'<p class="project-error">Also changed by '+r.overlaps.map(o=>esc(metalabel(o.id))+' ('+o.files.length+')').join(', ')+'. Merge one, then check the other again.</p>':'')+
      '<div class="job-actions"><span class="grow"></span>'+actions+'</div></section>';
  };
  const order=rows.filter(r=>r.order).sort((a,b)=>a.order-b.order);
  const dirty=rows.find(r=>r.intoDirty);
  branchRows.set(run.uuid,rows);
  modal('Swarm branches','<div class="workspace"><h3>'+esc(run.goal)+'</h3>'+
    (order.length?'<p>Suggested order: '+order.map(r=>esc(metalabel(r.id))).join(' → ')+'. Clean merges and smaller changes go first. Maxwell checks for conflicts before each merge and changes nothing if it finds any.</p>':'<p>No branch has changes to merge.</p>')+
    (dirty?'<div class="notice warn">Your project folder has uncommitted changes. Commit or stash them before merging.</div>':'')+
    '<div class="job-grid">'+[...order,...rows.filter(r=>!r.order)].map(card).join('')+'</div>'+
    '<p>Merging commits any uncommitted work on the branch with your git name and hooks, then merges it into your checked-out branch. Nothing is pushed. For a conflict, ask a coding assistant to merge your branch into that worker’s branch and resolve it.</p></div>',
    btn('swarmView','swarm','Back to run','outline','',run.uuid)+btn('dismiss','','Done','primary'),true);
}
async function swarmBranchAct(op,id){
  const runId=boardRun.uuid;
  if(op==='swarmBranchDiscard')return modal('Discard this branch?','<p>'+esc(metalabel(id))+'’s branch folder and branch are deleted, including unmerged work.</p>',
    (branchReturn==='board'?btn('swarmView','','Cancel','outline','',runId):btn('swarmBranches','','Cancel','outline'))+btn('swarmBranchDiscardConfirm','trash','Discard branch','danger','',id));
  say(op==='swarmBranchMerge'?'Merging…':'Updating…');
  const r=await call(op==='swarmBranchMerge'?'swarmBranchMerge':'swarmBranchRemove',
    {runId,worker:id,...(op!=='swarmBranchMerge'&&{discard:op==='swarmBranchDiscardConfirm',confirm:op==='swarmBranchDiscardConfirm'})});
  draw(r.view);
  boardRun=state.swarms.find(s=>s.uuid===runId)||boardRun;
  branchRows.set(runId,r.rows);
  if(branchReturn==='board')board(boardRun);
  else await swarmBranchView(r.rows);
  if(r.result.conflicts?.length)say('Merge stopped: '+r.result.conflicts.length+' conflicting file(s). Nothing changed.');
  else if(r.result.merged)say('Merged into '+r.result.into+' · '+r.result.hash);
  else if(r.result.reason)say(r.result.reason);
  else say(r.result.deleted?'Branch discarded':'Branch kept');
}

let plannerInput,planningNow=false,planSequence=0;
async function plannerReview(planner){
  const {goal,selected}=teamDraft;
  if(!selected.length)throw Error('Choose at least one assistant.');
  if(!goal.trim())throw Error('Give your team a goal first.');
  const seq=++planSequence;
  const input={goal:goal.trim(),ids:selected.slice(),planner:planner||selected[0]};
  plannerInput=null;
  const plan=await call('planPreview',input);
  if(seq!==planSequence||!dlg.open)return;
  plannerInput={...input,signature:plan.signature};
  const options=selected.map(id=>`<option value="${id}" ${id===input.planner?'selected':''}>${metalabel(id)}</option>`).join('');
  modal('Draft task assignments',`<div class="workspace">
    ${swarmTitle()}
    <div class="planner-pair"><label>Planner<select id="plannerId">${options}</select></label><span>${esc(plan.model||'Provider default')} · ${esc(levelName(plan.effort))} effort</span></div>
    <p>One request sends the goal, ${state.project?'brief ':''}and roster to ${metalabel(input.planner)}. API charges may apply. Your project folder, conversation and attachments stay out of the request.</p>
    ${plan.warning?'<p class="project-error">This request may reach your usage warning threshold.</p>':''}
    <pre class="paper">${esc(plan.prompt)}</pre>
    <p>A successful draft replaces the current assignments. You can edit each one before launching. Drafting alone never starts the team.</p></div>`,
    btn('swarmBack','','Back','outline')+btn('swarmPlanGo','spark','Request draft','primary'),true);
  $('#plannerId').onchange=e=>{
    $('#popup [data-do=swarmPlanGo]').disabled=true;
    plannerReview(e.target.value).catch(err=>say(err.message));
  };
}
async function askPlanner(){
  if(!plannerInput||planningNow)return;
  const input=plannerInput;
  planningNow=true;
  const cancel=e=>e.preventDefault();
  dlg.addEventListener('cancel',cancel);
  modal('Drafting tasks',`<div class="orchestrator">${logo(input.planner,30)}<div><b>${metalabel(input.planner)}</b><small>Preparing ${input.ids.length} editable assignments…</small></div></div>`,btn('stop','stop','Stop','danger'));
  $('#popup .dlghead button').hidden=true;
  let error;
  try {
    const result=await call('planTasks',input);
    teamDraft.tasks=Object.fromEntries(result.assignments.map(w=>[w.id,w.task]));
  }catch(e){error=e;}
  finally {dlg.removeEventListener('cancel',cancel);planningNow=false;plannerInput=null;}
  draw(await call('view'));
  if(!error)teamDraft.customized=teamDraft.drawer=true;
  await teamConfig();
  if(error)throw error;
  say('Tasks drafted. Review each assignment before starting.');
}
return { swarmActive, swarmHere, isPlanning: () => planningNow, incomingSwarm, swarmAction };
})();
