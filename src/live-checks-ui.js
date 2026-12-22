'use strict';
// Live checks (0.71): Settings → Live checks lists the 1.0 checks that need a
// real account, repository or voice, with steps, what counts as a pass and the
// last result on this PC. Since 0.75, Run does the check for real where Maxwell
// can (Run all does each in turn) and records the result; the rest keep their
// steps and Pass, Fail and Skip.
const liveChecksUI=(()=>{
  const words={pass:'Passed',fail:'Failed',skip:'Skipped'};
  let open=new Set(), list=[], busy='', notes={};
  function card(c){
    const state=busy===c.id?'<small class="live-running">Running…</small>':c.last?'<small class="live-'+esc(c.last.result)+'">'+esc(words[c.last.result])+' on '+esc(c.last.version||'?')+' · '+esc(stamp(c.last.at))+'</small>':'<small>Not run on this PC</small>';
    const how=c.auto?'<p class="liveHow"><b>Automatic:</b> '+esc(c.auto)+'</p>':c.self?'<p class="liveHow"><b>Automatic:</b> '+esc(c.self)+'</p>':'<p class="liveHow"><b>Needs you:</b> follow the steps, then record the result.</p>';
    return '<details class="liveCheck" data-id="'+esc(c.id)+'"'+(open.has(c.id)?' open':'')+'><summary><b class="ell">'+esc(c.title)+'</b>'+state+'</summary>'+how+
      (notes[c.id]?'<p class="liveNote">'+esc(notes[c.id])+'</p>':'')+
      '<ol>'+c.steps.map(s=>'<li>'+esc(s)+'</li>').join('')+'</ol><p><b>Pass:</b> '+esc(c.pass)+'</p>'+
      (c.last?.note?'<p class="liveNote">Last note: '+esc(c.last.note)+'</p>':'')+
      '<label>Note (optional)<input id="liveNote-'+esc(c.id)+'" maxlength="300" placeholder="What you saw"></label>'+
      '<div class="actions">'+(c.auto?btn('liveCheckRun','sync','Run','primary','',c.id):'')+
      btn('liveCheck','check','Pass','outline','',c.id+':pass')+btn('liveCheck','close','Fail','outline','',c.id+':fail')+btn('liveCheck','','Skip','outline','',c.id+':skip')+'</div></details>';
  }
  // Redraws the page; after it was closed only when opened again (force).
  function show(next,force=false){
    if(next)list=next;
    if(!force&&!(dlg.open&&document.querySelector('#popup .liveChecks')))return;
    open=new Set([...open,...Array.from(document.querySelectorAll('details.liveCheck[open]'),d=>d.dataset.id)]);
    const done=list.filter(c=>c.last?.result==='pass').length, autos=list.filter(c=>c.auto).length;
    modal('Live checks · '+done+' of '+list.length+' passed','<p>Run does a check for real on this PC, using your own sign-ins and tools, and records the result. <b>Run all</b> does the '+autos+' automatic checks in turn; it sends one small picture to Grok Build and asks OpenCode to write one file in a temporary folder. Easy Swarm takes about a minute, and other chats wait until it finishes. The rest need you. Results are kept on this PC with the Maxwell version; notes have paths, emails and keys removed.</p>'+
      '<div class="liveChecks">'+list.map(card).join('')+'</div>',
      btn('liveChecksAll','sync',busy?'Running…':'Run all','outline')+btn('liveChecksCopy','copy','Copy report','outline')+btn('dismiss','','Done','primary'),true);
    for(const b of document.querySelectorAll('#popup [data-do=liveCheckRun],#popup [data-do=liveChecksAll],#popup [data-do=liveCheck]'))b.disabled=!!busy;
  }
  async function runOne(id){
    busy=id;open.add(id);show();
    try{
      const r=await call('liveCheckRun',{check:id});
      notes[id]=r.ran?'':r.note;
      return r;
    }finally{busy='';show(await call('liveChecks'));}
  }
  async function act(op,arg){
    if(op==='liveChecks'){open=new Set();notes={};return show(await call('liveChecks'),true);}
    if(op==='liveChecksCopy'){await call('copy',await call('liveChecksReport'));return say('Live check report copied');}
    if(busy)throw Error('Wait for the running check to finish.');
    if(op==='liveCheckRun'){const r=await runOne(arg);return say(r.ran?words[r.result]+' · '+r.note:r.note);}
    if(op==='liveChecksAll'){
      const ids=list.filter(c=>c.auto).map(c=>c.id), tally={pass:0,fail:0,skip:0};
      for(const id of ids){if(!(dlg.open&&document.querySelector('#popup .liveChecks')))break;const r=await runOne(id);if(r.ran)tally[r.result]++;else tally.skip++;}
      return say(tally.pass+' passed, '+tally.fail+' failed, '+tally.skip+' could not run here');
    }
    const [id,result]=String(arg).split(':');
    const note=document.getElementById('liveNote-'+id)?.value||'';
    show(await call('liveCheckRecord',{check:id,result,note}));
    say(words[result]+' recorded');
  }
  return {act};
})();
