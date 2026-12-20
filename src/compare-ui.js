'use strict';
// Compare: one task, two or three assistants, each on its own branch. The
// results sit side by side with their checks and changes. Keep one to merge it.
const compareUI=(()=>{
  let showing='';
  const plural=(n,word)=>n+' '+word+(n===1?'':'s');
  function choices(){
    return assistantList().filter(id=>projectCapable(id)&&possible(id));
  }
  function open(task=''){
    const c=state.chat;
    if(!c.folder)return modal('Compare','<p>Choose a project folder first. Compare gives each assistant its own branch of that folder’s git repository.</p>',btn('dismiss','','Close','primary'));
    if(!state.edits)return modal('Compare','<p>Compare needs <b>Edit</b> or <b>Full</b> access so the assistants can change their branches. Each assistant gets the same access as this chat.</p>',
      btn('dismiss','','Cancel','outline')+btn('edits','shield','Change access','primary'));
    const list=choices(),other=list.find(id=>id!==c.id);
    const picked=new Set([list.includes(c.id)?c.id:list[0],other].filter(Boolean));
    const rule=state.projectCheck;
    modal('Compare assistants',
      '<label>Task<textarea id="compareTask" rows="5" maxlength="32000" autofocus placeholder="Describe the change you want">'+esc(task)+'</textarea></label>'+
      '<fieldset class="compareChoices"><legend>Assistants · choose two or three</legend>'+
      (list.length?list.map(id=>'<label class="check"><input type="checkbox" value="'+esc(id)+'"'+(picked.has(id)?' checked':'')+'> '+esc(metalabel(id))+'</label>').join(''):'<p>Connect at least two assistants first.</p>')+
      '</fieldset>'+
      '<p>Each assistant gets a new chat on its own branch, starting from your current commit. They work at the same time and never touch your folder or each other’s files. '+
      (rule?'After each one edits, Nyquest Maxwell runs your check <code>'+esc(rule.command)+'</code> on its branch.':'Add a check under Access to test every result automatically.')+
      ' Then compare the results, keep one to merge it, and the other branches are deleted.</p>'+
      '<p class="hint">Every assistant uses its own quota or API credit. Uncommitted changes in your folder are not included.</p>',
      btn('dismiss','','Cancel','outline')+btn('compareStart','compare','Start comparison','primary'),true);
  }
  async function start(){
    const task=$('#compareTask').value.trim();
    const ids=[...dlg.querySelectorAll('.compareChoices input:checked')].map(i=>i.value);
    if(!task)throw Error('Enter a task.');
    if(ids.length<2||ids.length>3)throw Error('Choose two or three assistants.');
    say('Starting '+ids.length+' branches…');
    const r=await call('compareStart',{uuid:state.chat.uuid,task,ids});
    draw(r.view);
    const failed=Object.keys(r.errors||{}).length;
    say(failed?failed+' of '+ids.length+' could not start. See the comparison.':'Comparing '+ids.map(metalabel).join(', '));
    return panel(r.group,r.errors);
  }
  function chip(check){
    if(!check)return '<small class="hint">No check ran</small>';
    if(check.declined)return '<small class="hint">Check not run</small>';
    if(check.error)return '<small class="checkBad">Check could not finish</small>';
    return check.ok?'<small class="checkOk">'+icon('check',13)+' Check passed</small>':'<small class="checkBad">'+icon('close',13)+' Check failed'+(check.exitCode!==undefined?' · exit '+esc(String(check.exitCode)):'')+'</small>';
  }
  function column(v,item,errors){
    const arg=v.group+'|'+item.uuid;
    const head='<h3>'+esc(item.label)+(item.kept?' <small class="checkOk">Kept</small>':'')+'</h3>';
    if(item.running)return '<div class="compareCol">'+head+'<p class="hint">Working…</p>'+btn('open','chat','Open chat','outline','',item.uuid)+'</div>';
    const error=errors?.[item.uuid]||item.failure;
    const stats=item.fileCount!==undefined?'<p><b>'+plural(item.fileCount,'file')+'</b> · <span class="checkOk">+'+item.added+'</span> <span class="checkBad">−'+item.removed+'</span></p>'+
      (item.files?.length?'<ul class="branchFiles">'+item.files.slice(0,8).map(f=>'<li class="ell" title="'+esc(f.name)+'">'+esc(f.name)+'</li>').join('')+'</ul>'+(item.fileCount>8?'<p class="hint">…and '+(item.fileCount-8)+' more</p>':''):''):'';
    const ready=!v.done&&item.branch&&item.fileCount>0&&!item.conflicts?.length&&item.into&&!item.intoDirty&&!item.error;
    return '<div class="compareCol">'+head+
      (error?'<div class="notice warn">'+esc(error)+'</div>':'')+
      (item.error?'<div class="notice warn">'+esc(item.error)+'</div>':'')+
      chip(item.check)+stats+
      (item.conflicts?.length?'<div class="notice warn">Would conflict in '+esc(item.conflicts.slice(0,3).join(', '))+'</div>':'')+
      (item.answer?'<details><summary>Reply</summary><div class="compareReply">'+rich(item.answer)+'</div></details>':'')+
      '<div class="compareActs">'+(item.branch&&item.fileCount?btn('compareDiff','eye','Changes','outline','',arg):'')+btn('open','chat','Open chat','outline','',item.uuid)+
      (ready?btn('compareKeep','check','Keep this one','primary','',arg):'')+'</div></div>';
  }
  async function panel(group,errors){
    const v=await call('compareView',{group});
    showing=group;
    const running=v.items.filter(i=>i.running).length;
    const blocked=v.items.find(i=>i.intoDirty);
    const status=v.done?(v.kept?'Kept '+esc(v.items.find(i=>i.uuid===v.kept)?.label||'one result')+'. The other branches were deleted.':'All branches were discarded.'):
      running?plural(running,'assistant')+' still working. This updates when each finishes.':'All assistants finished. Read the changes, then keep the best one.';
    modal('Compare · '+esc(v.task.split('\n')[0].slice(0,80)),
      '<p>'+status+'</p>'+(blocked&&!v.done?'<div class="notice warn">Commit or stash the changes in your project folder before keeping a result.</div>':'')+
      '<div class="compareGrid" data-group="'+esc(group)+'" style="--cols:'+v.items.length+'">'+v.items.map(i=>column(v,i,errors)).join('')+'</div>'+
      (!v.done?'<p class="hint"><b>Keep this one</b> commits that assistant’s work on its branch, merges it into <b>'+esc(v.items.find(i=>i.into)?.into||'your branch')+'</b> and deletes the other branches. Nothing is pushed. The chats stay in your history.</p>':''),
      (v.done?'':btn('compareDiscard','trash','Discard all','danger','',group))+btn('compareRefresh','sync','Refresh','outline','',group)+btn('dismiss','','Close','primary'),true);
  }
  async function diff(arg){
    const [group,uuid]=arg.split('|');
    const d=await call('compareDiff',{group,uuid});
    const lines=d.patch.split('\n').map(l=>{
      const kind=l.startsWith('+++')||l.startsWith('---')||l.startsWith('diff ')?'meta':l.startsWith('+')?'add':l.startsWith('-')?'del':l.startsWith('@@')?'meta':'';
      return '<span class="pl '+kind+'">'+esc(l)+'</span>';
    }).join('\n');
    modal('Changes · '+esc(d.label),'<p>Branch <code>'+esc(d.branch)+'</code>, including work not committed yet.</p><pre class="comparePatch">'+lines+'</pre>',
      btn('compareRefresh','left','Back to comparison','outline','',group)+btn('dismiss','','Close','primary'),true);
  }
  async function act(op,arg){
    if(op==='compareNew')return open(arg||'');
    if(op==='compareStart')return start();
    if(op==='compare'||op==='compareRefresh')return panel(arg);
    if(op==='compareDiff')return diff(arg);
    if(op==='compareKeep'){
      const [group,uuid]=arg.split('|');
      const v=await call('compareView',{group});
      const item=v.items.find(i=>i.uuid===uuid);
      return modal('Keep '+esc(item?.label||'this result')+'?','<p>Nyquest Maxwell commits '+esc(item?.label||'its')+'’s work on its branch, merges it into <b>'+esc(item?.into||'your branch')+'</b>, then deletes all '+v.items.length+' comparison branches. The other results are lost unless you copy them first.</p>',
        btn('compareRefresh','left','Back','outline','',group)+btn('compareKeepConfirm','check','Merge and delete the others','primary','',arg));
    }
    if(op==='compareKeepConfirm'){
      const [group,uuid]=arg.split('|');
      say('Merging…');
      const r=await call('compareKeep',{group,uuid});
      draw(r.view);
      const m=r.result;
      if(m.conflicts?.length)say('Merge stopped. Git found conflicts in '+plural(m.conflicts.length,'file')+'. Nothing in your folder changed.');
      else if(!m.merged)say(m.reason||'Nothing to merge.');
      else say('Merged into '+m.into+' · '+m.hash+'. The other branches were deleted.');
      return panel(group);
    }
    if(op==='compareDiscard')return modal('Discard this comparison?','<p>Every comparison branch and its folder are deleted, including work that was not merged. The chats stay in your history.</p>',
      btn('compareRefresh','left','Back','outline','',arg)+btn('compareDiscardConfirm','trash','Discard all branches','danger','',arg));
    if(op==='compareDiscardConfirm'){
      const r=await call('compareDiscard',{group:arg,confirm:true});
      draw(r.view);
      say('Comparison discarded.');
      return panel(arg);
    }
  }
  // Redraw an open comparison when one of its assistants finishes.
  function finished(){
    const grid=dlg.open&&dlg.querySelector('.compareGrid');
    if(grid&&grid.dataset.group===showing)panel(showing).catch(()=>{});
  }
  function notice(){
    return (state.compares||[]).filter(g=>!g.done).slice(0,2).map(g=>'<div class="notice">'+icon('compare')+'<span>Comparing '+esc(g.ids.map(metalabel).join(', '))+
      (g.running?' · '+g.running+' working':' · ready to review')+'</span>'+btn('compare','eye','View','','',g.group)+'</div>').join('');
  }
  return {open,act,finished,notice};
})();
