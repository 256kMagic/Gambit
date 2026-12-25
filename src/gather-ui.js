'use strict';
// Bring everything into Maxwell (0.83): one window that scans the other
// assistants' history on this PC, brings the chosen conversations in as chats
// in their project folders, and can put the other apps' shortcuts away.
// Clean up (0.86) lists chats brought in earlier whose original is gone from the
// assistant or archived there. Since 0.87 it follows the desktop apps: chats
// deleted or archived there, and Maxwell's own background runs, come ticked
// (continued ones never do), and one confirmation deletes them.
const gatherUI=(()=>{
  let plan=null, busy='', progress='', pending=[];
  const n=(count,word)=>count+' '+word+(count===1?'':'s');
  const SKIPPED={maxwell:'already Maxwell chats',temporary:'in temporary folders',subagent:'helper threads inside another session',unreadable:'unreadable',
    'too large':'too large',unchanged:'already brought in',continued:'continued in Maxwell',removed:'you deleted in Maxwell',archived:'archived in the assistant',deleted:'deleted in the assistant\'s app'};
  function cleanup(){
    const list=plan.cleanup||[], unread=plan.unread||[];
    const note=unread.length?'<p><small>'+esc(unread.join(' and '))+(unread.length===1?'\'s history':'\'s histories')+' could not be read on this PC, so '+(unread.length===1?'its':'their')+' chats are left alone.</small></p>':'';
    if(!list.length)return note;
    const group=(title,rows)=>rows.length?'<h4>'+esc(title)+' · '+rows.length+'</h4>'+rows.map(c=>'<label class="gatherSource"><input type="checkbox" data-cleanup="'+esc(c.uuid)+'"'+(c.continued?' data-continued="1"':' checked')+'> <b>'+esc(c.title||'Untitled chat')+'</b> · '+esc(c.source)+(c.updated?' <small>'+esc(stamp(c.updated))+'</small>':'')+'</label>').join(''):'';
    const of=reason=>list.filter(c=>!c.continued&&c.reason===reason),continued=list.filter(c=>c.continued);
    const ticked=list.length-continued.length;
    return '<h3>Clean up · keep Maxwell in step with your apps</h3><p>'+esc(n(list.length,'chat'))+' you brought in earlier '+(list.length===1?'has':'have')+' been deleted or archived in the assistant\'s own app, or '+(list.length===1?'was':'were')+' Maxwell\'s own background '+(list.length===1?'run':'runs')+'. '+
      (ticked?'The ticked ones are deleted from Maxwell when you choose Delete. ':'')+'Deleted chats are never brought back. Nothing is deleted from the assistants.</p>'+
      '<div class="gatherSources gatherCleanup">'+group('Deleted in the assistant',of('gone'))+group('Archived in the assistant',of('archived'))+group('Started by Maxwell itself',of('maxwell'))+group('Continued in Maxwell · you added turns here, so not ticked',continued)+'</div>'+
      '<p>'+btn('gatherCleanAll','check','Select all'+(continued.length?' except continued':''),'link')+' '+btn('gatherCleanNone','close','Select none','link')+' '+btn('gatherClean','trash','Delete ticked chats…','outline')+'</p>'+
      '<p><small>Claude Code also deletes its own sessions after 30 days unless you changed its cleanupPeriodDays setting.</small></p>'+note;
  }
  function sources(){
    if(!plan.sources.length)return '<p>Nothing new to bring in from the assistants on this PC.</p>';
    return '<div class="gatherSources">'+plan.sources.map(s=>'<label class="gatherSource"><input type="checkbox" data-source="'+esc(s.id)+'" checked> <b>'+esc(s.label)+'</b> · '+
      esc(n(s.chats,'chat'))+(s.updates?' · '+esc(n(s.updates,'update')):'')+(s.resumable?' <small>'+esc(s.resumable===1?'1 continues its own session':s.resumable+' continue their own session')+'</small>':'')+
      (s.newest?' <small>latest '+esc(stamp(s.newest))+'</small>':'')+'</label>').join('')+'</div>';
  }
  function skipped(){
    const parts=Object.entries(plan.skipped).filter(([,v])=>v).map(([k,v])=>v+' '+(SKIPPED[k]||k));
    return parts.length?'<p><small>Left out: '+esc(parts.join(', '))+'.</small></p>':'';
  }
  function shortcuts(){
    const s=plan.shortcuts, items=[...s.user.map(x=>x.name+' ('+({desktop:'desktop',start:'Start menu',startup:'starts with Windows'}[x.area]||x.area)+')'),...s.run.map(x=>x.name+' (starts with Windows)')];
    let html='<h3>Launch everything from Maxwell</h3>';
    html+=items.length?'<p>Put away the other assistants\' own app shortcuts: '+esc(items.join(', '))+'. They move to a backup in Maxwell\'s folder and <b>Restore shortcuts</b> puts them back. Nothing is uninstalled, and Maxwell keeps running Claude Code, Codex, Grok Build, OpenCode and Antigravity.</p>'
      :'<p>No other assistant shortcuts to put away on this PC.</p>';
    if(s.shared.length)html+='<p><small>'+esc(s.shared.map(x=>x.name).join(', '))+': shared by all users. Remove those in File Explorer with administrator rights.</small></p>';
    if(s.store.length)html+='<p><small>'+esc(s.store.join(' and '))+' '+(s.store.length===1?'is a Microsoft Store app':'are Microsoft Store apps')+'. Unpin them from Start or the taskbar, or uninstall them in Windows Settings → Apps.</small></p>';
    return html;
  }
  function show(){
    const total=plan.sources.reduce((t,s)=>t+s.chats+s.updates,0);
    const skills=plan.skills.length?'<p>Skills: '+esc(plan.skills.map(s=>s.count+' '+s.label).join(', '))+'. Each assistant keeps using its own skills when Maxwell runs it, and they are listed in Plugins & MCP. Nothing to copy.</p>':'';
    const rules=plan.instructions.length?'<p>Instruction files: '+esc(plan.instructions.join(', '))+'. Each assistant still reads its own; for instructions every assistant should get, use <b>MAXWELL.md</b> in Settings.</p>':'';
    modal('Bring everything into Maxwell',
      '<p>Maxwell reads each assistant\'s own history on this PC and adds each conversation its app still shows as a chat in its project folder: ones you deleted or archived in Claude, Codex or Antigravity stay out, and so do Maxwell\'s own background runs. Their files are only read, so assistants that are working right now are not disturbed, and the full history stays where it is.</p>'+
      '<p>Each chat keeps its recent turns. Claude Code, Codex, Grok Build and Antigravity chats continue the original session when you send, so the assistant still has everything. Antigravity\'s plans and walkthroughs come in as file snapshots.</p>'+
      sources()+(plan.folders?'<details><summary>'+esc(n(plan.folders,'project folder'))+'</summary><ul>'+plan.folderList.map(f=>'<li>'+esc(f)+'</li>').join('')+(plan.folders>plan.folderList.length?'<li>…</li>':'')+'</ul></details>':'')+
      '<label>How far back<select id="gatherDays"><option value="0">Everything</option><option value="365">The last year</option><option value="90">The last 90 days</option><option value="30">The last 30 days</option></select></label>'+
      skipped()+cleanup()+(plan.notes.length?'<p><small>'+plan.notes.map(esc).join('<br>')+'</small></p>':'')+
      '<h3>Web chats</h3><p>For ChatGPT, Claude, Grok and Gemini on the web, ask each site for an export of your data and put the ZIP (or its conversations file, or Gemini\'s MyActivity.json from Google Takeout) in the Imports folder, then scan again. '+btn('gatherImports','folder','Open Imports folder','link')+'</p>'+
      skills+rules+shortcuts()+(progress?'<p id="gatherProgress" class="liveNote">'+esc(progress)+'</p>':'<p id="gatherProgress" class="liveNote" hidden></p>'),
      (plan.shortcuts.user.length||plan.shortcuts.run.length?btn('gatherShortcuts','close','Put away shortcuts','outline'):'')+btn('gatherRestore','sync','Restore shortcuts','outline')+
      btn('gatherScan','search','Scan again','outline')+btn('gatherGo','import',busy==='import'?'Bringing in…':'Bring in '+n(total,'chat'),'primary'),true);
    for(const b of document.querySelectorAll('#popup .dlgfoot button[data-do^=gather]'))b.disabled=!!busy;
    const go=document.querySelector('#popup [data-do=gatherGo]');
    if(go&&!total)go.disabled=true;
  }
  function onProgress(value){
    progress='Reading '+value.done+' of '+value.total+'…';
    const el=document.getElementById('gatherProgress');
    if(el){el.hidden=false;el.textContent=progress;}
  }
  async function scan(){
    busy='scan';progress='';
    modal('Bring everything into Maxwell','<p class="liveNote">Looking through Claude Code, Codex, Grok Build, Antigravity, OpenCode and the Imports folder…</p>','',true);
    try{plan=await call('gatherScan');}finally{busy='';}
    show();
  }
  async function act(op){
    if(op==='gather'||op==='gatherScan')return scan();
    if(op==='gatherImports'){const r=await call('gatherImports');return say('Put exports in '+r.dir+', then choose Scan again');}
    if(busy)throw Error('Wait for Maxwell to finish.');
    if(op==='gatherGo'){
      const sources=Array.from(document.querySelectorAll('#popup [data-source]:checked'),b=>b.dataset.source);
      if(!sources.length)throw Error('Choose at least one assistant.');
      const days=Number(document.getElementById('gatherDays')?.value||0);
      busy='import';progress='Starting…';show();
      let r;
      try{r=await call('gatherImport',{sources,days});}
      finally{busy='';progress='';}
      plan=null;
      modal('Brought into Maxwell','<p><b>'+esc(n(r.added,'chat'))+'</b> added'+(r.refreshed?', '+esc(n(r.refreshed,'chat'))+' updated':'')+'. They are in the chat list under their assistant and project folder.</p>'+
        (r.empty?'<p><small>'+esc(n(r.empty,'session'))+' had no readable conversation text or were started by Maxwell, and were left out.</small></p>':'')+
        (r.failedCount?'<p><small>'+esc(n(r.failedCount,'session'))+' could not be read:<br>'+r.failed.map(esc).join('<br>')+'</small></p>':'')+
        '<p>Run it again any time: it adds only new conversations and updates ones you have not continued in Maxwell.</p>',btn('dismiss','','Done','primary'));
      return;
    }
    if(op==='gatherCleanAll'||op==='gatherCleanNone'){
      for(const b of document.querySelectorAll('#popup [data-cleanup]'))b.checked=op==='gatherCleanAll'&&!b.dataset.continued;
      return;
    }
    if(op==='gatherClean'){
      pending=Array.from(document.querySelectorAll('#popup [data-cleanup]:checked'),b=>b.dataset.cleanup);
      if(!pending.length)throw Error('Tick the chats to delete first.');
      const continued=document.querySelectorAll('#popup [data-cleanup][data-continued]:checked').length;
      modal('Delete '+esc(n(pending.length,'chat'))+' from Maxwell?','<p>Their transcripts, drafts, notes and snapshots are removed from Maxwell, and Bring everything in will not bring them back. The assistants\' own history, project files and usage counts stay as they are.</p>'+
        (continued?'<p><b>'+esc(n(continued,'chat'))+' you continued in Maxwell</b> '+(continued===1?'is':'are')+' included; '+(continued===1?'its':'their')+' added turns exist only here.</p>':''),
        btn('gatherCleanBack','','Cancel','outline')+btn('gatherCleanupNow','trash','Delete '+esc(n(pending.length,'chat')),'danger'));
      return;
    }
    if(op==='gatherCleanBack'){pending=[];return show();}
    if(op==='gatherCleanupNow'){
      const r=await call('gatherCleanup',{uuids:pending});
      pending=[];plan=r.view;
      // The open chat may have been one of them: show the chat Maxwell moved to, then this window again.
      const next=await call('view');
      if(next.chat.uuid!==state.chat.uuid)draw(next,false);else chatProgress(next,{});
      show();
      return say(n(r.removed,'chat')+' deleted'+(r.kept.length?' · kept: '+r.kept.join(', '):''));
    }
    if(op==='gatherShortcuts'){
      const s=plan.shortcuts, count=s.user.length+s.run.length;
      modal('Put away shortcuts','<p>Move '+esc(n(s.user.length,'shortcut'))+' to a backup in Maxwell\'s folder'+(s.run.length?' and stop '+esc(n(s.run.length,'app'))+' starting with Windows':'')+'? <b>Restore shortcuts</b> in this window puts '+(count===1?'it':'them')+' back. Nothing is uninstalled.</p>',
        btn('gatherScan','','Cancel','outline')+btn('gatherShortcutsNow','close','Put away','primary'));
      return;
    }
    if(op==='gatherShortcutsNow'){
      const r=await call('gatherShortcuts');
      await scan();
      return say(r.moved+' shortcut'+(r.moved===1?'':'s')+' put away'+(r.removed?', '+r.removed+' startup entr'+(r.removed===1?'y':'ies')+' removed':'')+(r.failed.length?' · not moved: '+r.failed.join(', '):''));
    }
    if(op==='gatherRestore'){
      const r=await call('gatherRestore');
      await scan();
      return say(r.back?r.back+' shortcut'+(r.back===1?'':'s')+' restored'+(r.failed.length?' · left in the backup: '+r.failed.join(', '):''):'Nothing to restore');
    }
  }
  // A brought-in chat says where it came from until it has been continued here.
  function notice(c){
    const g=c.gathered;
    if(!g||c.turns.some(t=>t.at>g.at))return '';
    const earlier=g.omitted?' '+n(g.omitted,'earlier turn')+(g.omitted===1?' is':' are')+' only in '+g.source+'\'s own history.':'';
    const how=c.native?.imported?' Sending continues that '+g.source+' session.':'';
    return '<div class="notice">'+icon('import')+'<span>'+esc('Brought in from '+g.source+'.'+earlier+how)+'</span></div>';
  }
  return {act,onProgress,notice};
})();
