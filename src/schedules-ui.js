'use strict';
// Scheduled tasks: saved prompts that an assistant answers on a schedule,
// read-only, each in its own chat.
const scheduleUI=(()=>{
  const dayNames=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  let editing=null;
  const when=t=>t.every?'Every '+t.every+' hour'+(t.every===1?'':'s'):
    (t.days.length===7?'Daily':t.days.length===5&&!t.days.includes(0)&&!t.days.includes(6)?'Weekdays':t.days.map(d=>dayNames[d]).join(', '))+' at '+t.at;
  const lastText=l=>!l?'Not run yet':l.status==='running'?'Running now':
    ({done:'Finished',failed:'Failed',skipped:'Skipped',interrupted:'Interrupted'})[l.status]+' '+stamp(l.at)+(l.cost!==undefined?' · '+spendUI.money(l.cost):'')+(l.note?' · '+l.note:'');
  function list(){
    const tasks=state.schedules||[];
    const rows=tasks.map(t=>`<div class="usageRow scheduleRow ${t.last?.status==='failed'?'hot':''}"><div class="unit">${logo(t.provider,25)}<span><strong class="ell">${esc(t.title)}</strong><small>${esc(when(t))}${t.folder?' · '+esc(leaf(t.folder)):''}</small></span></div>
      <div><small>${t.enabled&&t.next?'Next '+esc(stamp(t.next)):'Paused'}</small><small>${esc(lastText(t.running?{status:'running'}:t.last))}</small></div>
      <div class="row">${btn('scheduleRun','sync','','mini','Run now',t.id)}${btn('scheduleEdit','edit','','mini','Edit',t.id)}${t.chat?btn('scheduleOpen','chat','','mini','Open its chat',t.chat):''}${btn('scheduleDelete','trash','','mini','Delete',t.id)}</div></div>`).join('');
    modal('Scheduled tasks','<p>An assistant answers a saved prompt on a schedule, read-only, in the task’s own chat. Each run is a fresh request without earlier history, MCP tools or file edits. A run is skipped when Nyquest Maxwell is closed for more than six hours past the time, the assistant is not connected, or a budget or cost cap is reached.</p>'+
      (rows||'<p><b>No scheduled tasks yet.</b> Examples: a weekday morning summary of a project’s open TODOs, or a nightly dependency check.</p>'),
      btn('scheduleNew','plus','New task','primary'),true);
  }
  function form(t){
    editing=t?.id||null;
    const d=t||{title:'',prompt:'',provider:state.chat.id,model:'',folder:'',at:'08:00',days:[1,2,3,4,5],every:0,maxCost:0,enabled:true};
    const folder=d.folder||(!t&&agents.includes(state.chat.id)?state.chat.folder:'');
    modal(t?'Edit scheduled task':'New scheduled task',`<div class="fields">
      <label>Name<input id="schTitle" maxlength="80" value="${esc(d.title)}" placeholder="Morning project summary" autofocus></label>
      <label>Prompt<textarea id="schPrompt" rows="5" maxlength="8000" placeholder="Summarize open TODOs and failing tests in this project.">${esc(d.prompt)}</textarea></label>
      <div class="colabFields"><label>Assistant<select id="schProvider">${all.map(id=>'<option value="'+id+'" '+(d.provider===id?'selected':'')+'>'+esc(metalabel(id))+'</option>').join('')}</select></label>
      <label>Model (optional)<input id="schModel" maxlength="200" spellcheck="false" value="${esc(d.model)}" placeholder="Use the assistant’s default"></label></div>
      ${folder?'<label class="toggle"><input id="schFolder" type="checkbox" data-folder="'+esc(folder)+'" '+(d.folder||!t?'checked':'')+'> Let the assistant read '+esc(folder)+' (read-only)</label>':''}
      <div class="colabFields"><label>Repeat<select id="schRepeat"><option value="days" ${d.every?'':'selected'}>On these days</option><option value="every" ${d.every?'selected':''}>Every few hours</option></select></label>
      <label id="schAtBox">Time<input id="schAt" type="time" value="${esc(d.at||'08:00')}"></label>
      <label id="schEveryBox">Hours between runs<input id="schEvery" type="number" min="1" max="24" value="${d.every||6}"></label></div>
      <div class="row" id="schDays">${dayNames.map((n,i)=>'<label class="toggle"><input type="checkbox" data-day="'+i+'" '+((d.days||[]).includes(i)?'checked':'')+'>'+n+'</label>').join('')}</div>
      <label>Daily cost cap for this task (USD, optional for CLI sign-ins)<input id="schCost" type="number" min="0" max="1000" step="0.01" value="${d.maxCost||''}" placeholder="No cap"></label>
      <label class="toggle"><input id="schEnabled" type="checkbox" ${d.enabled!==false?'checked':''}> Enabled</label>
      <p>Runs count toward the assistant’s daily send budget and your spending limits. A billed API assistant needs a cost cap.</p></div>`,
      btn('schedules','','Back','outline')+btn('scheduleSave','check','Save','primary'),true);
    const sync=()=>{const every=$('#schRepeat').value==='every';$('#schAtBox').hidden=every;$('#schDays').hidden=every;$('#schEveryBox').hidden=!every;};
    $('#schRepeat').onchange=sync;sync();
  }
  async function save(){
    const every=$('#schRepeat').value==='every';
    const cost=$('#schCost');
    if(cost.validity.badInput)throw Error('Check the cost cap.');
    const data={task:editing||undefined,title:$('#schTitle').value,prompt:$('#schPrompt').value,provider:$('#schProvider').value,model:$('#schModel').value.trim(),
      folder:$('#schFolder')?.checked?$('#schFolder').dataset.folder:'',every:every?Number($('#schEvery').value):0,at:$('#schAt').value,
      days:[...document.querySelectorAll('#schDays [data-day]')].filter(e=>e.checked).map(e=>Number(e.dataset.day)),
      maxCost:cost.value===''?0:cost.valueAsNumber,enabled:$('#schEnabled').checked};
    state=await call('scheduleSave',data);
    list();
    say('Scheduled task saved');
  }
  async function act(op,arg){
    if(op==='schedules')return list();
    if(op==='scheduleNew')return form(null);
    if(op==='scheduleEdit')return form((state.schedules||[]).find(t=>t.id===arg));
    if(op==='scheduleSave')return save();
    if(op==='scheduleOpen'){closeDialog();return change('open',{uuid:arg});}
    if(op==='scheduleDelete'){
      if(!$('#popup [data-do=scheduleDeleteConfirm]'))return modal('Delete this scheduled task?','<p>Its chat and earlier answers stay in your chat list.</p>',btn('schedules','','Cancel','outline')+btn('scheduleDeleteConfirm','trash','Delete','danger','',arg));
    }
    if(op==='scheduleDeleteConfirm'){state=await call('scheduleDelete',{task:arg});list();return say('Scheduled task deleted');}
    if(op==='scheduleRun'){
      say('Running now…');
      state.schedules=(state.schedules||[]).map(t=>t.id===arg?{...t,running:true}:t);list();
      let message='Run finished';
      try{draw(await call('scheduleRun',{task:arg}));}
      catch(error){message=error.message;}
      state.schedules=await call('schedules');
      if($('.scheduleRow')||dlg.open)list();
      say(message);
    }
  }
  function update(tasks){
    if(!state)return;
    state.schedules=tasks;
    if(dlg.open&&$('.dlghead h2')?.textContent==='Scheduled tasks')list();
  }
  return {list,act,update};
})();
