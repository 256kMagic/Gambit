'use strict';

const colabUI=(()=>{
  const fmt=n=>Number(n).toLocaleString(undefined,{maximumFractionDigits:3});
  const calls=s=>fmt(s.calls)+(s.limit!==null?' / '+fmt(s.limit):'')+' calls today';
  const balance=s=>s.remaining===null?'Balance unknown':fmt(s.remaining)+' CCUs left';
  const reading=s=>s.observedAt?(s.stale?'Outdated · ':'Recorded · ')+stamp(s.observedAt):'Enter the balance shown by Google';
  const pct=n=>n===null?'':bar(n);
  const connected=s=>s.otherProject?'In use by another project':s.ready?'Notebook connected':s.connected?'Server running':s.project?.linked?'Connect saved notebook':'Connect notebook';
  const name=p=>p.linked?(p.label||'Drive notebook'):'Scratchpad';
  const totals=p=>fmt(p.calls)+' calls · '+fmt(p.runs)+' run attempts today';
  const banner=s=>s.capped?'Daily call cap reached':s.runCapped?'Daily cell-run cap reached':s.remaining===0?'Reported balance is zero':s.idleDue?'Runtime may be idle':s.warning?'Near your limit':'';
  // Phase B (0.49): bridge owner, idle time and the local CU/hr estimate.
  const mins=ms=>{const m=Math.floor(ms/60000);return m<60?m+' min':Math.floor(m/60)+' h '+(m%60)+' min';};
  const owner=s=>s.owner?'Connected for '+s.owner.project+' · '+s.owner.assistant+(s.owner.connectedAt?' · '+mins(Date.now()-s.owner.connectedAt):''):'';
  const idleText=s=>s.lastRunAt?'Last cell '+mins(s.idleFor)+' ago'+(s.idle?' · reminder after '+s.idle+' min':' · reminder off'):'';
  const estimate=s=>s.estimate===null?'':'≈ '+fmt(s.estimate)+' CU since first cell · local estimate at '+fmt(s.rate)+' CU/hr'+(s.tier?' ('+s.tier+')':'');
  const hot=s=>s.warning||s.idleDue||s.runCapped;
  function inspector(){
    const s=state.colab;
    if(!s?.installed)return '';
    const meta=s.capped||hot(s)?banner(s):connected(s);
    return '<div class="colabCard'+(hot(s)?' hot':'')+'">'+
      btn('ext:colab','code','<span>Google Colab<small>'+esc(meta)+'</small></span>'+icon('right',15),'colabOpen','Google Colab · '+meta)+
      (s.project?.hasFolder?btn('colabProject','book','<span>'+esc(s.project.linked?name(s.project):'Link project notebook')+'</span>','colabTarget','Project notebook · '+name(s.project)):'')+
      btn('colabUsage','','<span>'+esc(calls(s))+'</span>'+pct(s.ratio)+
        '<span>'+esc(balance(s))+(s.observedAt?' · '+(s.stale?'outdated':'manual'):'')+'</span>'+pct(s.used)+
        (s.estimate!==null?'<small>'+esc(estimate(s))+'</small>':'')+(s.owner?'<small>'+esc(owner(s))+'</small>':'')+
        (s.lastRunAt?'<small>'+esc(idleText(s))+'</small>':''),'colabMeter','Colab usage and limits')+'</div>';
  }
  function row(){
    const s=state.colab;
    if(!s?.installed&&!s?.observedAt&&!s?.calls)return '';
    return '<div class="usageRow'+(s.warning?' hot':'')+'"><div><strong>Google Colab</strong>'+
      btn('colabUsage','usage','Usage and limits','link')+'</div><div><strong>'+esc(calls(s))+'</strong>'+
      pct(s.ratio)+'<small>'+esc(s.limit?'Resets at local midnight':'No local cap')+'</small></div><div><strong>'+
      esc(balance(s))+'</strong>'+pct(s.used)+'<small>'+esc(reading(s))+'</small></div></div>';
  }
  function summary(){
    const s=state.colab,p=s.project;
    return '<div class="cloudSummary">'+icon('book',19)+'<div><b>'+esc(name(p))+'</b><small>'+
      esc((p.hasFolder?leaf(state.chat.folder):'This chat')+' · '+totals(p))+'</small></div>'+
      btn('colabProject','','Project notebook','outline')+'</div>';
  }
  function project(){
    const s=state.colab,p=s.project;
    const status=s.connected?'Disconnect the local server before changing this link. This leaves any hosted runtime running.':
      s.otherProject?'Another project has the active connection. Disconnect it before starting this one.':'';
    const path=p.hasFolder?'<p class="path">'+esc(state.chat.folder)+'</p>':'<p>Choose a project folder first to keep one notebook across its chats. You can still use a scratchpad in this chat.</p>';
    const form=p.hasFolder?'<label>Colab notebook URL<input id="cloudUrl" autocomplete="off" spellcheck="false" placeholder="https://colab.research.google.com/drive/…" value="'+esc(p.url)+'" '+(s.connected?'readonly':'')+'></label>'+
      '<label>Notebook label · optional<input id="cloudName" maxlength="100" autocomplete="off" placeholder="Project analysis" value="'+esc(p.label)+'" '+(s.connected?'readonly':'')+'></label>'+
      '<p>Use an existing Drive notebook. Nyquest Maxwell stores the link on this PC. Linking never uploads your project files or starts a runtime.</p>':'';
    modal('Project notebook','<div class="colabPanel cloudGrid"><section><div class="eyebrow">Project folder</div>'+path+form+
      (status?'<p class="notice warn">'+esc(status)+'</p>':'')+
      (s.connected||s.otherProject?btn('colabDisconnect','plug',s.otherProject?'Disconnect other project':'Disconnect local server','outline'):'')+
      '</section><section class="cloudGuide"><div class="eyebrow">Colab hosted compute</div><strong>'+esc(balance(s))+'</strong><small>'+esc(reading(s))+'</small>'+
      '<p>'+esc(totals(p))+'</p><ol><li>Connect the server in Nyquest Maxwell and open Colab. Check the notebook and your Ultra account.</li>'+
      '<li>In Colab, choose <b>Connect to a hosted runtime</b>. Use <b>Change runtime type</b> to pick CPU or GPU.</li>'+
      '<li>Choose tools in Nyquest Maxwell and review each call. Release compute in Colab with <b>Disconnect and delete runtime</b> when done.</li></ol>'+
      '<small>Google Cloud runtimes use separate billing. The local server only connects Nyquest Maxwell to your notebook.</small></section></div>',
      btn('ext:colab','plug','Colab tools','outline')+
      (!p.hasFolder?btn('setFolder','folder','Choose folder','primary'):s.connected?'':(p.linked?btn('colabUnlink','','Unlink','outline'):'')+btn('colabLink','check','Save notebook','primary')),true);
    const root=$('.cloudGrid');
    Object.assign(root.dataset,{uuid:state.chat.uuid,folder:state.chat.folder||'',key:p.key});
  }
  async function link(clear){
    const {uuid,folder,key}=$('.cloudGrid').dataset;
    const url=clear?'':$('#cloudUrl').value.trim(),label=clear?'':$('#cloudName').value.trim();
    if(!clear&&!url)throw Error('Paste the Colab URL of a notebook in Drive.');
    await change('colabProject',{uuid,folder,key,url,label});
    if(state.chat.uuid===uuid)await extensionUI.action('ext:colab');
  }
  async function disconnect(){
    const {uuid}=$('.cloudGrid').dataset;
    if(uuid!==state.chat.uuid)throw Error('Reopen the project notebook.');
    await call('extension',{uuid,id:state.chat.id,action:'disconnect',key:'gambit-colab'});
    const view=await call('view');
    if(view.chat.uuid!==uuid||!$('.cloudGrid'))return;
    state.colab=view.colab;state.mcp=view.mcp;composer();inspector();project();
  }
  function panel(){
    const s=state.colab;
    const field=(name,id,num,hint)=>'<label>'+name+'<input autocomplete="off" inputmode="decimal" type="number" min="0" step="any" id="'+id+'" value="'+esc(num)+'" placeholder="'+hint+'"></label>';
    const select=(label,id,options,value)=>'<label>'+label+'<select id="'+id+'">'+options.map(([v,t])=>'<option value="'+esc(v)+'"'+(String(v)===String(value)?' selected':'')+'>'+esc(t)+'</option>').join('')+'</select></label>';
    const idle=[[0,'Off'],...[5,10,15,20,30,45,60,90,120].map(m=>[m,m+' minutes'+(m===15?' (default)':'')])];
    modal('Colab usage and limits','<div class="colabPanel'+(hot(s)?' hot':'')+'">'+
      (hot(s)?'<div class="notice warn">'+esc(banner(s))+'. Check Colab before starting more work.</div>':'')+
      (s.needsConfirm?'<div class="notice warn">Your balance is low for a '+esc(s.tier)+' runtime. Cells wait until you check Colab and confirm. '+btn('colabConfirmLow','check','I checked Colab · keep running today','outline')+'</div>':'')+
      (s.owner?'<p class="colabOwner">'+esc(owner(s))+(s.owner.chat?' · '+esc(s.owner.chat):'')+'</p>':'')+
      '<div class="colabStats"><div><small>Nyquest Maxwell · today</small><strong>'+esc(calls(s))+'</strong>'+pct(s.ratio)+
      '<small>'+fmt(s.connections)+' browser connection attempts</small></div>'+
      '<div><small>Colab · manual reading</small><strong>'+esc(balance(s))+'</strong>'+pct(s.used)+
      '<small>'+esc(reading(s))+'</small>'+(s.estimate!==null?'<small>'+esc(estimate(s))+'</small>':'')+'</div></div>'+
      (s.lastRunAt?'<p>'+esc(idleText(s))+'. '+btn('colabReleased','check','I released the runtime in Colab','outline')+'</p>':'')+
      summary()+'<h3>Daily guard</h3>'+field('Maximum notebook tool calls across all chats','colabLimit',s.limit,'No local cap')+
      '<p>Counts approved attempts, including failures, until local midnight. Connection attempts are separate. Leave blank to remove the cap.</p>'+
      field('Maximum cell runs per day ('+fmt(s.runs)+' today)','colabRunLimit',s.runLimit,'No cell cap')+
      select('Remind me when no cell has run for','colabIdle',idle,s.idle)+
      '<p>Hosted runtimes keep using compute units while connected, even with nothing running.</p>'+
      '<h3>Compute units</h3><p>Copy your balance from Colab’s Resources panel. The server does not report a live balance. Google Cloud credits are separate.</p>'+
      '<div class="colabFields">'+field('Plan allowance (CCUs)','colabAllowance',s.allowance,'Unknown')+
      field('Remaining (CCUs)','colabRemaining',s.remaining,'Unknown')+'</div>'+
      '<h3>Local estimate · optional</h3><p>Copy the usage rate from Colab’s Resources panel. Nyquest Maxwell multiplies it by the time since your first cell. The estimate sits beside your balance and never changes it.</p>'+
      '<div class="colabFields">'+select('Runtime type','colabTier',[['','Not set'],...['CPU','T4','L4','A100','TPU'].map(t=>[t,t])],s.tier)+
      field('Rate (CU/hr)','colabRate',s.rate,'Unknown')+'</div>'+
      '<p>With a GPU or TPU type and a low balance, cells wait for your confirmation.</p>'+
      (s.observedAt?'<label class="toggle"><input type="checkbox" id="colabConfirm">I checked this balance again just now</label>':'')+
      '<p>Warnings start at '+esc(state.prefs.threshold)+'% used. A tool call can use any number of units. The call cap cannot stop a running notebook. Disconnect and delete the runtime in Colab when finished.</p></div>',
      (s.installed?btn('ext:colab','code','Colab tools','outline'):'')+btn('colabSave','check','Save limits','primary'));
  }
  async function save(){
    function value(id){
      const field=$('#'+id);
      if(field.validity.badInput)throw Error('Check the entered numbers.');
      return field.value===''?null:field.valueAsNumber;
    }
    await change('colabSettings',{limit:value('colabLimit'),allowance:value('colabAllowance'),
      remaining:value('colabRemaining'),confirmReading:!!$('#colabConfirm')?.checked,
      runLimit:value('colabRunLimit'),idle:Number($('#colabIdle').value),tier:$('#colabTier').value,rate:value('colabRate')});
    say('Colab limits saved');
  }
  async function confirmLow(){await change('colabConfirmLow',{});panel();say('Cells can run today at this balance');}
  async function released(){await change('colabReleased',{});panel();say('Reminder and estimate reset');}
  return {inspector,row,panel,save,summary,project,link,disconnect,confirmLow,released};
})();
