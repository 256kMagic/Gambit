'use strict';
// A plan remains a draft until the signed, per-worker prompt preview is accepted.
const { swarmActive, isPlanning, incomingSwarm, swarmAction } = (() => {
let teamDraft,teamPreview,liveRun,boardRun,launching=false;
const ongoing=run=>!!run&&['queued','running','synthesizing'].includes(run.status);
const swarmActive=()=>launching||ongoing(liveRun);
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
  ]
};
function readyWorker(id){
  const c=state.connections[id];
  return possible(id)&&(id!=='local'||c.listed||c.saved||state.usage[id].used>0);
}
function defaultPlan(){
  const selected=all.filter(readyWorker);
  return {uuid:state.chat.uuid,dir:state.project.dir,goal:box.value.slice(0,8000),
    selected,tasks:{},lead:'',strategy:'split',write:false,inspect:false,includeChat:false,includeFiles:false};
}
function roleFor(id){
  const d=teamDraft,roles=teamRoles[d.strategy];
  return roles[Math.max(0,d.selected.indexOf(id))%roles.length];
}
function teamControls(){
  const d=teamDraft,ids=d.selected;
  if(!ids.includes(d.lead))d.lead='';
  const lead=$('#swarmLead');
  lead.replaceChildren(new Option('Gambit · collect replies',''),...ids.map(id=>new Option(metalabel(id)+' · synthesize',id)));
  lead.value=d.lead;
  const n=ids.length;
  $('#workerCount').textContent=n+' selected';
  $('#swarmPreviewButton').disabled=!n;
  const allAgents=ids.some(id=>agents.includes(id));
  if(!allAgents)d.write=d.inspect=false;
  for(const [field,key] of [['#swarmWrite','write'],['#swarmInspect','inspect']]){
    $(field).disabled=!allAgents;
    $(field).checked=d[key];
  }
  const canBranch=allAgents&&d.write&&!!state.project?.source;
  if(!canBranch)d.branches=false;
  $('#swarmBranches').disabled=!canBranch;
  $('#swarmBranches').checked=!!d.branches;
  $('#team .team-hint').textContent=n? n+' parallel task'+(n===1?'':'s')+(d.lead?' + 1 synthesis':''):'Pick assistants below';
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
  const d=teamDraft,c=state.connections[id],u=state.usage[id],available=possible(id);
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
function teamConfig(fresh=false) {
  if(!state.project)return projects(true);
  if(fresh||!teamDraft||teamDraft.uuid!==state.chat.uuid||teamDraft.dir!==state.project.dir)teamDraft=defaultPlan();
  const d=teamDraft;
  d.selected=d.selected.filter(possible);
  teamPreview=null;
  const flag=(key,title,detail,value)=>`<label class="swarm-flag"><input type="checkbox" id="${key}" ${value?'checked':''}><span>${title}<small>${detail}</small></span></label>`;
  modal('New swarm',`<div id="team" class="workspace">
    <div class="team-top">${projectTitle()}${btn('projects','folder','Projects','link')}<span class="grow"></span>
    ${btn('swarmHistory','history','History · '+state.swarms.length,'link')}${btn('swarmBlank','plus','Reset','link')}</div>
    <label class="goal-field">Project goal<textarea autofocus id="swarmGoal" maxlength="8000" rows="2" placeholder="What should this team produce together?">${esc(d.goal)}</textarea></label>
    <div class="team-bar"><b>Assignments</b><small id="workerCount"></small><span class="grow"></span>
    ${btn('swarmPlan','spark','Draft tasks','outline','Ask a selected assistant to draft assignments')}
    <select id="taskStrategy" aria-label="Assignment template"><option value="split">Split work</option><option value="compare">Compare answers</option><option value="research">Research</option></select>
    ${btn('swarmAll','','All connected','outline')}${btn('swarmNone','','Clear','link')}</div>
    <div class="team-roster">${all.map(teamRow).join('')}</div>
    <div class="team-inputs">
      ${btn('swarmFiles','attach','Add project files','link')}
      ${state.project.linked?btn('swarmFiles','folder','Linked source','link','','linked'):''}
      ${state.chat.files.length?'<label class="toggle"><input type="checkbox" id="swarmFiles" '+(d.includeFiles||d.includeChat?'checked':'')+' '+(d.includeChat?'disabled':'')+'>Include attached text ('+state.chat.files.length+')</label>':''}
      </div>
    ${state.chat.files.length?'<div class="swarm-files">'+state.chat.files.map(f=>btn('swarmDetach','note',esc(f.name)+icon('close',13),'chip','Remove from this chat',f.uuid)).join('')+'</div>':''}
    ${state.chat.files.length?'<p class="team-note">Project files are attached to this chat as text snapshots. Removing one here also detaches it from the chat.</p>':''}
    <div class="swarm-access">
    ${flag('swarmChat','Include this chat','History, notes and attached text',d.includeChat)}
    ${flag('swarmInspect','Inspect project files','Share the source path with coding agents',d.inspect)}
    ${flag('swarmWrite','Create files','Separate working folder per agent',d.write)}
    ${flag('swarmBranches','Work on branches','Each coding agent edits its own git branch of the linked source',d.branches)}
    </div>
    <div class="finish-line"><label for="swarmLead">Final report</label><select id="swarmLead"></select><span class="team-hint"></span></div>
    <p class="team-note">Each assistant gets the brief. API connections receive text. Websites require a manual handoff.</p>
    </div>`,btn('dismiss','','Close','outline')+btn('swarmPreview','eye','Review tasks','primary'),true);
  dlg.classList.add('team-modal');
  $('#popup [data-do=swarmPreview]').id='swarmPreviewButton';
  $('#taskStrategy').value=d.strategy;
  $('#taskStrategy').onchange=e=>{d.strategy=e.target.value;teamControls();};
  $('#swarmGoal').oninput=e=>d.goal=e.target.value;
  $('#swarmLead').oninput=e=>{d.lead=e.target.value;teamControls();};
  $('#swarmChat').onchange=e=>{d.includeChat=e.target.checked;
    if($('#swarmFiles')){$('#swarmFiles').checked=d.includeChat||d.includeFiles;$('#swarmFiles').disabled=d.includeChat;}
  };
  if($('#swarmFiles'))$('#swarmFiles').onchange=e=>d.includeFiles=e.target.checked;
  $('#swarmWrite').onchange=e=>{d.write=e.target.checked;teamControls();};
  $('#swarmBranches').onchange=e=>d.branches=e.target.checked;
  $('#swarmInspect').onchange=e=>d.inspect=e.target.checked;
  for(const e of document.querySelectorAll('#team input[data-worker]'))e.onchange=()=>{
    d.selected=all.filter(id=>$('#team [data-worker="'+id+'"]').checked);
    teamControls();
  };
  for(const e of document.querySelectorAll('#team [data-task]'))e.oninput=()=>{d.tasks[e.dataset.task]=e.value;};
  teamControls();
}
function memberSettings(id){
  const c=state.connections[id],cfg=state.configs[id];
  modal(metalabel(id)+' · Swarm settings',`<div class="fields">
    <p>These settings apply to this provider in Gambit. Your swarm assignments will stay here.</p>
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
    assignments:d.selected.map(id=>({id,task:(d.tasks[id]??roleFor(id)).trim()}))};
}
async function reviewTeam(){
  if(!$('#swarmGoal').value.trim())throw Error('Enter a goal for the team.');
  const input=teamInput();
  const plan=await call('swarmPreview',input);
  teamPreview={...input,signature:plan.signature};
  const warning=plan.workers.filter(w=>w.warning).map(w=>metalabel(w.id));
  const tasks=plan.workers.map(w=>`<details class="review-job">
    <summary>${logo(w.id,22)}<b>${metalabel(w.id)}</b><span class="ell">${esc(w.model||'Default')} · ${esc(levelName(w.effort))}</span><small>${w.prompt.length.toLocaleString()} characters</small>${icon('down',16)}</summary>
    <p>${esc(w.task)}</p><pre class="paper">${esc(w.prompt)}</pre>
  </details>`).join('');
  const lead=input.lead?metalabel(input.lead):'';
  modal('Review swarm',`<div id="swarmPreview" class="workspace">
    <div class="pair">${projectTitle()}<b>${plan.workers.length} simultaneous requests${lead?' + 1 final request':''}</b></div>
    <h3>${esc(input.goal)}</h3>
    <p>Expand a task to see its prompt. Each assistant receives the full assignment list. ${input.includeChat?'Chat history, notes and attached text are included within context limits.':input.includeFiles?'Attached text is included. Chat history and notes are excluded.':'No chat history, notes or snapshots will be included.'}</p>
    ${warning.length||plan.leadWarning?'<p class="project-error">Check usage limits for '+esc([...new Set([...warning,...(plan.leadWarning?[lead]:[])])].join(', '))+'.</p>':''}
    <div class="review-jobs">${tasks}</div>
    ${lead?'<details class="review-job"><summary>'+logo(input.lead,22)+'<b>'+lead+' · Synthesis</b><span>After the team finishes</span>'+icon('down')+'</summary><pre class="paper">'+esc(plan.leadPrompt)+'[Completed reports and task status]</pre></details>':''}
    <div class="review-notes">
    <p><b>${lead?'Final pass by '+lead:'Gambit collects the results'}</b> · ${lead?'This sends successful replies, including work from other providers, to '+lead+' in an additional request.':'No extra model request.'}</p>
    <p>${input.inspect?'Coding assistants may read and send files from '+esc(state.project.source)+' to their providers. Only use trusted folders.':'Project source access is off. Coding assistants start in separate empty folders.'}
    ${input.branches?'Each coding assistant edits its own new git branch of '+esc(state.project.source)+' in a separate folder. Your checkout is not changed. Review and merge each branch from the Swarm window afterwards.':input.write?'Each coding assistant can write in its own task folder. Its permissions may block the source path. Use attached snapshots to share specific files. Review agent changes.':'The CLIs use their read-only or planning controls.'}</p>
    <p>Each request counts toward usage and may incur charges. Reports and generated files are ordinary files in the project’s Swarm folder. The result joins this conversation.</p>
    </div></div>`,btn('swarmBack','','Edit tasks','outline')+btn('swarmStart','swarm','Start swarm','primary'),true);
  dlg.classList.add('team-modal');
}

const jobLabels={queued:'Queued',running:'Working',synthesizing:'Synthesizing',done:'Complete',cancelled:'Stopped',failed:'Failed',partial:'Partial',interrupted:'Interrupted'};
function statusTag(job){
  return '<span class="job-tag '+esc(job.status)+'">'+(jobLabels[job.status]||'Pending')+'</span>';
}
function showJob(w,final,run){
  const output=final?run.summary:w.answer;
  const live=ongoing(w);
  const label=metalabel(w.id);
  const task=final?'Synthesize the successful replies and identify gaps.':w.task;
  const modelLine=esc(w.model||'Provider default')+' · '+esc(levelName(w.effort));
  const action=w.status==='running'?btn('swarmStop','stop','Stop','link','Stop '+label,w.id):'';
  const value=w.error||w.partial||w.detail;
  const publish=!final&&!ongoing(run)&&w.status==='done'&&!w.reportError&&w.reportHash?(w.published?btn('projectReveal','check','In Deliverables','link','','Deliverables'):
    btn('swarmPublish','export','Publish','outline','Copy report and files to Deliverables',w.id)):'';
  const folder=!final&&run.write&&agents.includes(w.id)?mini('swarmFolder','folder','Open task folder',w.id):'';
  return `<section class="job-card ${live?'inflight':''} ${final?'synthesis':''}" data-job="${final?'synthesis':w.id}">
    <div class="job-top">${logo(w.id,23)}<b>${label}${final?' · Final report':''}</b><span class="grow"></span>${statusTag(w)}</div>
    <small class="ell">${modelLine}${w.usage?' · '+(w.usage.input+w.usage.output).toLocaleString()+' tokens':''}</small>
    <div class="job-task" title="${esc(task)}">${esc(task)}</div>
    ${output?`<details class="job-result" data-output="${final?'synthesis':w.id}"><summary>${icon('down',14)}View ${final?'report':'reply'}</summary><div class="answer">${rich(output)}</div></details>`:
    `<div class="job-fragment">${esc(value|| (w.status==='queued'?'Waiting for the team…':live?'Connecting…':'No result.'))}</div>`}
    ${w.reportError?'<p class="project-error">This report could not be saved. The answer is available here.</p>':''}
    <div class="job-actions">${output?mini('swarmCopy','copy','Copy '+label+' result',final?'synthesis':w.id):''}${folder}<span class="grow"></span>${action}${publish}</div>
    </section>`;
}
function board(run){
  if(!run)throw Error('Reopen the project to see this run.');
  const previous=$('#swarmBoard')&&boardRun?.uuid===run.uuid;
  const scroll=previous?$('.dlgbody').scrollTop:0;
  const expanded=previous?Array.from(document.querySelectorAll('.job-result[open]'),e=>e.dataset.output):[];
  boardRun=run;
  const active=ongoing(run);
  const jobs=[...run.workers,...(run.synthesis?[run.synthesis]:[])];
  const done=jobs.filter(w=>!ongoing(w)).length;
  const info=`<div class="workspace" id="swarmBoard"><div class="pair">${projectTitle()}${statusTag(run)}</div>
    <h3>${esc(run.goal)}</h3>
    <div class="orchestrator"><img data-gambit-mark src="${gambitMark()}" alt=""><div><b>Gambit</b><small>Orchestrator</small></div>
    <span class="team-progress">${bar(done/jobs.length*100)}</span><div><b>${done} / ${jobs.length} finished</b><small>${stamp(run.started)}</small></div></div>
    ${run.error?'<p class="project-error">'+esc(run.error)+'</p>':''}
    <div class="job-grid">${run.workers.map(w=>showJob(w,false,run)).join('')}${run.synthesis?showJob(run.synthesis,true,run):''}</div>
    <p>${active?'Closing this panel keeps the swarm running. You can reopen it from the sidebar.':'Publish copies one worker’s report and files into Deliverables. Your project source stays in place.'}</p></div>`;
  modal('Swarm',info,active?btn('dismiss','','Hide','outline')+btn('swarmCancel','stop','Stop all','danger'):
    btn('swarmFolder','folder','Run folder','outline')+(run.workers.some(w=>w.branch)?btn('swarmBranches','branch','Branches','outline'):'')+btn('swarmHistory','history','History','outline')+
    (run.workers.some(w=>w.status!=='done')?btn('swarmRetry','sync','Retry unfinished','outline'):'')+
    btn('swarmReuse','swarm','Reuse tasks','outline')+btn('dismiss','check','Done','primary'),true);
  dlg.classList.add('team-modal');
  for(const id of expanded){const el=$('[data-output="'+id+'"]');if(el)el.open=true;}
  $('.dlgbody').scrollTop=scroll;
}
function incomingSwarm(run){
  const first=!liveRun||liveRun.uuid!==run.uuid;
  liveRun=run;
  if(first){
    state.running=true;
    draw(state);
  }
  if(dlg.open&&((first&&$('#swarmPreview'))||($('#swarmBoard')&&boardRun?.uuid===run.uuid)))board(run);
  const count=run.workers.filter(w=>!ongoing(w)).length;
  const label=$('#swarmBadge');
  if(label)label.textContent=count+'/'+run.workers.length;
  if($('#notices .swarm-progress'))$('#notices .swarm-progress').textContent='Swarm · '+count+' of '+run.workers.length+' tasks finished';
}
async function startTeam(){
  if(!teamPreview||launching)return;
  const input=teamPreview;
  const go=$('#popup [data-do=swarmStart]');
  if(go)go.disabled=true;
  launching=true;
  let next,err;
  try {next=await call('swarmStart',input);}
  catch(e){err=e;next=await call('view');}
  finally{launching=false;liveRun=null;}
  const open=dlg.open&&($('#swarmBoard')||$('#swarmPreview'));
  draw(next,true);
  if(err){if(open)teamConfig();throw err;}
  teamDraft=teamPreview=null;
  const run=next.swarms[0];
  if(open)board(run);
  else say('Swarm · '+jobLabels[run.status]+'. Open Swarm history for details.');
}
function teamHistory(){
  if(!state.project)return projects(true);
  const rows=state.swarms.map(run=>btn('swarmView','swarm',`<span><b class="ell">${esc(run.goal)}</b><small>${stamp(run.started)} · ${run.workers.map(w=>metalabel(w.id)).join(', ')}</small></span>${statusTag(run)}`,'run-link','',run.uuid)).join('');
  modal('Swarm history',projectTitle()+`<div class="run-list">${rows||'<p>No runs yet for this project.</p>'}</div>`,
    btn('projects','folders','Projects','outline')+btn('swarmBlank','plus','New swarm','primary'),true);
}
async function swarmAction(op,arg){
  if(swarmActive()){
    if(op==='swarmStop')return call('swarmStop',{worker:arg});
    if(op==='swarmCancel')return call('stop');
    if(op==='swarm')return liveRun&&board(liveRun);
    if(!['swarmFolder','swarmCopy'].includes(op))return;
  }
  if(op==='swarm'||op==='swarmHistory'){
    await saveProject();
    if(!state.project)return projects(true);
  }
  switch(op){
    case 'swarmBlank':return teamConfig(true);
    case 'swarm':case 'swarmBack':planSequence++;return teamConfig();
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
    case 'swarmPreview':return reviewTeam();
    case 'swarmModel':return memberSettings(arg);
    case 'swarmModelSave':{
      const next=await call('selection',{id:arg,model:$('#jobModel').value,effort:$('#jobEffort').value});
      draw(next);return teamConfig();
    }
    case 'swarmStart':return startTeam();
    case 'swarmBranches':return swarmBranchView();
    case 'swarmBranchMerge':case 'swarmBranchKeep':case 'swarmBranchDiscard':case 'swarmBranchDiscardConfirm':return swarmBranchAct(op,arg);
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
      teamDraft={...defaultPlan(),goal:boardRun.goal,selected:tasks.map(w=>w.id),
        tasks:Object.fromEntries(tasks.map(w=>[w.id,w.task])),lead:boardRun.lead||''};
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
  modal('Swarm branches','<div class="workspace"><h3>'+esc(run.goal)+'</h3>'+
    (order.length?'<p>Suggested order: '+order.map(r=>esc(metalabel(r.id))).join(' → ')+'. Clean merges and smaller changes go first. Gambit checks for conflicts before each merge and changes nothing if it finds any.</p>':'<p>No branch has changes to merge.</p>')+
    (dirty?'<div class="notice warn">Your project folder has uncommitted changes. Commit or stash them before merging.</div>':'')+
    '<div class="job-grid">'+[...order,...rows.filter(r=>!r.order)].map(card).join('')+'</div>'+
    '<p>Merging commits any uncommitted work on the branch with your git name and hooks, then merges it into your checked-out branch. Nothing is pushed. For a conflict, ask a coding assistant to merge your branch into that worker’s branch and resolve it.</p></div>',
    btn('swarmView','swarm','Back to run','outline','',run.uuid)+btn('dismiss','','Done','primary'),true);
}
async function swarmBranchAct(op,id){
  const runId=boardRun.uuid;
  if(op==='swarmBranchDiscard')return modal('Discard this branch?','<p>'+esc(metalabel(id))+'’s branch folder and branch are deleted, including unmerged work.</p>',
    btn('swarmBranches','','Cancel','outline')+btn('swarmBranchDiscardConfirm','trash','Discard branch','danger','',id));
  say(op==='swarmBranchMerge'?'Merging…':'Updating…');
  const r=await call(op==='swarmBranchMerge'?'swarmBranchMerge':'swarmBranchRemove',
    {runId,worker:id,...(op!=='swarmBranchMerge'&&{discard:op==='swarmBranchDiscardConfirm',confirm:op==='swarmBranchDiscardConfirm'})});
  draw(r.view);
  boardRun=state.swarms.find(s=>s.uuid===runId)||boardRun;
  if(r.result.conflicts?.length)say('Merge stopped: '+r.result.conflicts.length+' conflicting file(s). Nothing changed.');
  else if(r.result.merged)say('Merged into '+r.result.into+' · '+r.result.hash);
  else if(r.result.reason)say(r.result.reason);
  else say(r.result.deleted?'Branch discarded':'Branch kept');
  return swarmBranchView(r.rows);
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
    ${projectTitle()}
    <div class="planner-pair"><label>Planner<select id="plannerId">${options}</select></label><span>${esc(plan.model||'Provider default')} · ${esc(levelName(plan.effort))} effort</span></div>
    <p>One request sends the goal, brief and roster to ${metalabel(input.planner)}. API charges may apply. Your project folder, conversation and attachments stay out of the request.</p>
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
  teamConfig();
  if(error)throw error;
  say('Tasks drafted. Review each assignment before starting.');
}
return { swarmActive, isPlanning: () => planningNow, incomingSwarm, swarmAction };
})();
