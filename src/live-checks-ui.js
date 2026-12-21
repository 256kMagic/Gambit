'use strict';
// Live checks (0.71): Settings → Live checks lists the 1.0 checks that need a
// real account, repository or voice, with steps, what counts as a pass and the
// last result on this PC. Pass, Fail and Skip record a result with an optional note.
const liveChecksUI=(()=>{
  const words={pass:'Passed',fail:'Failed',skip:'Skipped'};
  let open=new Set();
  function card(c){
    const last=c.last?'<small class="live-'+esc(c.last.result)+'">'+esc(words[c.last.result])+' on '+esc(c.last.version||'?')+' · '+esc(stamp(c.last.at))+'</small>':'<small>Not run on this PC</small>';
    return '<details class="liveCheck" data-id="'+esc(c.id)+'"'+(open.has(c.id)?' open':'')+'><summary><b class="ell">'+esc(c.title)+'</b>'+last+'</summary>'+
      '<ol>'+c.steps.map(s=>'<li>'+esc(s)+'</li>').join('')+'</ol><p><b>Pass:</b> '+esc(c.pass)+'</p>'+
      (c.last?.note?'<p class="liveNote">Last note: '+esc(c.last.note)+'</p>':'')+
      '<label>Note (optional)<input id="liveNote-'+esc(c.id)+'" maxlength="300" placeholder="What you saw"></label>'+
      '<div class="actions">'+btn('liveCheck','check','Pass','outline','',c.id+':pass')+btn('liveCheck','close','Fail','outline','',c.id+':fail')+btn('liveCheck','','Skip','outline','',c.id+':skip')+'</div></details>';
  }
  function show(list){
    const done=list.filter(c=>c.last?.result==='pass').length;
    modal('Live checks · '+done+' of '+list.length+' passed','<p>These checks need your real accounts, a real repository or your voice, so no automated test covers them. Each result is kept on this PC with the Maxwell version; notes have paths, emails and keys removed.</p>'+
      '<div class="liveChecks">'+list.map(card).join('')+'</div>',
      btn('liveChecksCopy','copy','Copy report','outline')+btn('dismiss','','Done','primary'),true);
  }
  async function act(op,arg){
    if(op==='liveChecks'){open=new Set();return show(await call('liveChecks'));}
    if(op==='liveChecksCopy'){await call('copy',await call('liveChecksReport'));return say('Live check report copied');}
    const [id,result]=String(arg).split(':');
    open=new Set(Array.from(document.querySelectorAll('details.liveCheck[open]'),d=>d.dataset.id));
    const note=document.getElementById('liveNote-'+id)?.value||'';
    show(await call('liveCheckRecord',{check:id,result,note}));
    say(words[result]+' recorded');
  }
  return {act};
})();
