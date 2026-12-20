'use strict';
// The renderer shows provider catalogs, documented versions and custom IDs.
// Validation and provider-specific flags live in the main process and adapters.
const picker=document.getElementById('picker');
let pickerKind, pickerId, returnToEffort=false, savingChoice=false;
const loadingChoices=new Set();
const levelNames=new Map([
  ['none','None'],['minimal','Minimal'],['low','Low'],['medium','Medium'],['high','High'],
  ['xhigh','Extra high'],['max','Max'],['ultra','Ultra'],['persistent','Persistent'],['ultracode','Ultracode']
]);
function levelName(value){return value ? (levelNames.get(value)||value) : 'Auto';}
function activeChoice(id) {
  const chosen=state.configs[id].model||state.connections[id].model;
  const choices=state.connections[id].choices||[];
  return chosen?choices.find(m=>m.id===chosen):choices.find(m=>m.isDefault);
}
function drawSelectors() {
  const id=state.chat.id, cfg=state.configs[id], chosen=activeChoice(id);
  const label=chosen?.label||cfg.model||state.connections[id].model||'Default';
  const effort=levelName(cfg.effort);
  const help=cfg.effort?effort:chosen?.defaultEffort?'Auto · '+levelName(chosen.defaultEffort):'Auto';
  const part=(title,value)=>`<span class="toolLabel">${title}</span><b class="ell">${esc(value)}</b>${icon('down',13)}`;
  $('#selectors').innerHTML=btn('choose','',logo(id,20)+'<b class="ell">'+metalabel(id)+'</b>'+icon('down',13),'model','Switch assistant')+
    btn('pickModel','',part('Model',label),'pickModel','Select model · '+label+(cfg.model?'':' (default)'))+
    btn('pickEffort','',part('Effort',help),'pickEffort','Reasoning effort · '+help);
  for (const b of document.querySelectorAll('#selectors button')){
    b.setAttribute('aria-haspopup','dialog');
    b.disabled=state.running;
  }
}
function updateChoices(id,choices) {
  Object.assign(state.connections[id],{choices,listed:true});
  if(id===state.chat.id) drawSelectors();
  if(picker.open && pickerId===id) renderList();
}
function alignPicker() {
  if(!picker.open)return;
  const rect=$(pickerKind==='model'?'.pickModel':'.pickEffort').getBoundingClientRect();
  const left=Math.max(12,Math.min(rect.left,window.innerWidth-picker.offsetWidth-12));
  const above=rect.top,below=window.innerHeight-rect.bottom;
  picker.style.left=left+'px';
  picker.style.maxHeight=Math.min(pickerId==='claude'&&pickerKind==='model'?552:470,Math.max(above,below)-20)+'px';
  picker.style.bottom=above>=below?window.innerHeight-rect.top+7+'px':'auto';
  picker.style.top=above>=below?'auto':rect.bottom+7+'px';
}
function pickerInfo(text) {
  const target=$('#pick-info');
  if(target)target.textContent=text;
}
function claudeRows(entries,query,option) {
  const versions=entries.filter(m=>m.kind==='version');
  // Enter picks the first match. An exact search for "Opus 5" or its ID
  // must select 5, even though both strings are also prefixes of 5.5.
  const exact=versions.findIndex(m=>m.id===query||m.label.toLowerCase()===query||
    m.label.toLowerCase().replace(/^claude /,'')===query);
  if(exact>0)versions.unshift(...versions.splice(exact,1));
  const section=(title,rows)=>rows.length
    ? '<p role="heading" aria-level="3"><b>'+title+'</b></p>'+rows.map(option).join('') : '';
  return section('Exact versions',versions)+
    section('Family aliases · version can change',entries.filter(m=>m.kind==='alias'))+
    section('Custom model',entries.filter(m=>!m.kind));
}
function renderList() {
  const id=pickerId, c=state.connections[id], cfg=state.configs[id];
  const selected=activeChoice(id);
  const row=(value,label,detail,checked)=>`<button type="button" data-value="${esc(value)}" aria-pressed="${checked}" class="pick-option${checked?' selected':''}">
    <span><b>${esc(label)}</b>${detail?'<small>'+esc(detail)+'</small>':''}</span>${checked?icon('check',16):''}</button>`;
  const list=$('#pick-list');
  if(pickerKind==='model'){
    const q=$('#pick-search').value.trim().toLowerCase();
    const entries=c.choices.filter(m=>!q||m.label.toLowerCase().includes(q)||m.id.toLowerCase().includes(q)||
      (id==='claude'&&m.kind==='alias'&&['family','aliases','family aliases'].includes(q)));
    const suggested=c.model||c.choices.find(m=>m.isDefault)?.label;
    const option=m=>row(m.id,m.label,m.label!==m.id?m.id:m.description,cfg.model===m.id);
    list.innerHTML=id==='claude'
      ? (!q?row('','Use Claude Code default','',!cfg.model):'')+claudeRows(entries,q,option)
      : (!q?row('','Use default',suggested||'Let the provider choose',!cfg.model):'')+entries.map(option).join('');
    if(!list.children.length)list.innerHTML='<p>No match. Enter a model ID below.</p>';
    pickerInfo(loadingChoices.has(id)?'Loading available models…':id==='claude'?'Access depends on your account. Fable may spend paid usage credits without prompting.':
      c.listed?'Models from '+metalabel(id)+' and your current selection.':!c.available?'Suggested models · connect to see available models.':'Suggested models · refresh for the provider list.');
  }else {
    const levels=selected?.efforts||[];
    const help=selected?.defaultEffort?'Default for this model · '+levelName(selected.defaultEffort):'Use the provider setting';
    list.innerHTML=row('','Auto',help,!cfg.effort)+levels.map(v=>row(v,levelName(v),'',v===cfg.effort)).join('');
    if(!levels.length) {
      const hint=!selected&&!cfg.model?'Choose a model first to see its effort levels.':
        id==='claude'&&selected?.kind==='version'?esc(selected.label)+' uses automatic effort in Claude Code.':
        id==='claude'?'Effort support is unknown for this custom ID. Claude Code will use its settings.':
        selected?.id==='nyquest/auto'?'Nyquest Auto routes each message for you. Choose a supported OpenAI model to set effort.':
        'Nyquest Maxwell has no effort settings for this model. Try another model to adjust effort.';
      list.innerHTML+='<p>'+hint+'</p><button type="button" class="link" id="change-model">Choose model '+icon('right',14)+'</button>';
      $('#change-model').onclick=()=>openPicker('model',true);
    }
    pickerInfo(loadingChoices.has(id)?'Checking available levels…':
      id==='claude'&&selected?.kind==='alias'?'Claude Code chooses the version. Available effort levels can change with it.':
      levels.length?'Higher effort can take longer and use more of your allowance.':'The provider controls effort on Auto.');
  }
  alignPicker();
}
async function refreshModels() {
  const id=pickerId;
  if(loadingChoices.has(id))return;
  loadingChoices.add(id);
  pickerInfo('Loading available models…');
  try {
    const choices=await call('catalog',{id});
    loadingChoices.delete(id);
    updateChoices(id,choices);
  } catch(e) {
    loadingChoices.delete(id);
    if(picker.open&&pickerId===id)pickerInfo(e.message+' You can still enter a model ID.');
  }
}
async function saveChoice(value) {
  if(savingChoice||state.chat.id!==pickerId)return;
  const id=pickerId, cfg=state.configs[id], selected=activeChoice(id);
  let model=cfg.model,effort=cfg.effort;
  if(pickerKind==='model'){
    model=value;
    const next=state.connections[id].choices.find(m=>m.id===model);
    if(!next?.efforts.includes(effort))effort='';
  }else{
    effort=value;
    // Explicit levels follow a concrete model even if the service later
    // changes its default. Auto by itself leaves provider defaults untouched.
    if(effort&&!model)model=selected?.id;
  }
  savingChoice=true;
  try{
    const next=await call('selection',{id,model,effort,uuid:state.chat.uuid});
    const resume=picker.open && returnToEffort && pickerKind==='model';
    picker.close();
    state=next;
    drawSelectors();
    if(resume)return openPicker('effort');
    box.focus();
    if(cfg.effort&&!effort&&pickerKind==='model')say('Effort reset to Auto for this model.');
  }catch(e){pickerInfo(e.message);}
  finally{savingChoice=false;}
}
function openPicker(kind,resume=false) {
  const id=state.chat.id,c=state.connections[id], chosen=activeChoice(id);
  pickerId=id;
  pickerKind=kind;
  returnToEffort=resume;
  const models=kind==='model';
  const placeholder=id==='claude'?'Find a version, family or ID…':'Find a model…';
  picker.innerHTML=`<div class="pick-head"><b id="picker-title">${models?'Model · '+metalabel(id):'Reasoning effort'}</b>
    ${models&&c.available&&id!=='claude'?'<button type="button" id="pick-refresh" class="mini" title="Refresh models" aria-label="Refresh models">'+icon('sync')+'</button>':''}
    <button type="button" id="pick-close" class="mini" title="Close" aria-label="Close">${icon('close')}</button></div>
    ${models?'<input id="pick-search" type="search" autocomplete="off" aria-label="Filter models" placeholder="'+placeholder+'" maxlength="200">':'<div class="pick-sub ell">'+esc(chosen?.label||model(id))+'</div>'}
    <div id="pick-list"></div>
    ${models?'<form id="custom-model"><input name="custom" aria-label="Custom model ID" placeholder="Custom model ID" autocomplete="off" maxlength="200" required><button class="outline">Use ID</button></form>':''}
    <div id="pick-info" role="status"></div>`;
  if(!picker.open)picker.showModal();
  renderList();
  $('#pick-close').onclick=()=>picker.close();
  $('#pick-list').onclick=e=>{
    const button=e.target.closest('button[data-value]');
    if(button)saveChoice(button.dataset.value);
  };
  if(models){
    $('#pick-search').oninput=renderList;
    $('#pick-search').focus();
    $('#custom-model').onsubmit=e=>{
      e.preventDefault();
      const value=e.target.elements.custom.value.trim();
      if(value)saveChoice(value);
    };
    if($('#pick-refresh'))$('#pick-refresh').onclick=refreshModels;
  }else{
    $('#pick-list .selected')?.focus();
  }
  // Existing Claude users may have saved aliases. Keep exact versions visible
  // on open instead of scrolling straight past them to the old selection.
  if(!(models&&id==='claude'&&chosen?.kind==='alias'))$('#pick-list .selected')?.scrollIntoView({block:'nearest'});
  if(!c.listed && c.available && c.signedIn!==false && id!=='claude')refreshModels();
}
picker.addEventListener('keydown',e=>{
  const items=[...picker.querySelectorAll('button[data-value]')];
  const i=items.indexOf(document.activeElement);
  if((e.key==='ArrowDown'||e.key==='ArrowUp')&&items.length&&e.target.name!=='custom'){
    e.preventDefault();
    items[i===-1?0:(i+(e.key==='ArrowDown'?1:-1)+items.length)%items.length].focus();
  }else if(e.key==='Enter'&&e.target.id==='pick-search'&&items.length){
    e.preventDefault();items[0].click();
  }
});
picker.addEventListener('click',e=>{
  const rect=picker.getBoundingClientRect();
  if(e.target===picker&&(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom))picker.close();
});
window.addEventListener('resize',alignPicker);
