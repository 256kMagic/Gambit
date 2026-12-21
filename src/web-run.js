'use strict';
// Only the prompt and the single verified image requested by /animate or /film can
// cross into the page controller. Recovery never sends either to Gemini.
function filmTiming(sync){
  if(!Array.isArray(sync?.hits))return '';
  const {hits,matched,duration}=sync;
  if(!hits.every(t=>Number.isFinite(t)&&t>=0&&(!Number.isFinite(duration)||t<=duration)))return '';
  const count=hits.length;
  const match=Number.isInteger(matched)&&matched>=0&&matched<=count?
    matched+' of '+count+(count===1?' accent':' accents')+' matched · ':'';
  const times=new Intl.ListFormat('en').format(hits.map(t=>t.toFixed(2)+' s'));
  const text=count?match+(count===1?'Cue':'Cues')+' at '+times:'No distinct timing cues detected';
  return `<span class="film-timing">${icon('music',15)}<span>${esc(text)}</span></span>`;
}
function inlineGemini(asset,uuid,n){
  const src='gambit-file://asset/'+encodeURIComponent(uuid)+'/'+n+'/'+encodeURIComponent(asset.hash);
  const tag=asset.kind==='image'?'img':asset.kind==='music'?'audio':'video';
  const type=asset.synced?'Synced film':mediaTypes[asset.kind].title;
  const location=asset.projectDir?leaf(asset.projectDir)+(asset.synced?' / Deliverables':
    ' / Assets / '+({image:'Images',video:'Videos',music:'Music'})[asset.kind]):'Downloads / '+(state.mediaFolder||'Maxwell');
  const media=tag==='img'?`<img loading="lazy" src="${src}" alt="Generated image">`:
    `<${tag} controls preload="metadata" aria-label="${asset.synced?'Synced film':'Generated '+asset.kind}" src="${src}"></${tag}>`;
  return `<figure class="gem-asset${asset.synced?' synced':''}">${media}<figcaption>${icon('check',16)}<b>${type} saved</b>
    <span class="ell" title="${esc(asset.name)}">${esc(location)}</span>${asset.synced?filmTiming(asset.sync):''}</figcaption></figure>`;
}
document.addEventListener('error',event=>{
  const node=event.target;
  if(!node.closest?.('.gem-asset'))return;
  const note=document.createElement('p');
  note.textContent='Preview unavailable. Use Show file to check the saved result.';
  node.replaceWith(note);
},true);

function geminiPanel(kind,prompt,recover=false,animate=false,film=false){
  const title=mediaTypes[kind].title;
  const steps=film?['Animate image','Compose soundtrack','Sync and save film']:
    ['Open Gemini',recover?'Match original prompt':animate?'Upload image and generate':'Generate '+kind,'Download result','Save to chat'];
  return `<div class="gm-bar drag">
     ${libraryIcon('gambit',35)}
     <div class="gm-title"><h2>${film?'Create film':recover?'Retrieve '+kind:title+' generation'}</h2><small>${logo('google',15)}<span id="gmHost">Opening Gemini</span></small></div>
     <div class="gm-plan">${icon('shield',16)} ${film?'Gemini · 2 requests':'Google account · Web'}</div>
     ${btn('gmStop','stop','Stop','outline')}
     ${mini('minimize','small','Minimize')+mini('maximize','max','Maximize or restore')+mini('close','close','Close Maxwell')}
   </div>
   <div class="gm-body">
    <div class="gm-side">
      <div class="gm-progress">${steps.map((text,i)=>`<div data-step="${i}"><i>${i+1}</i>${text}</div>`).join('')}</div>
      <div class="gm-notice" role="status" id="gmStatus">Preparing your request…</div>
      <div class="gm-help" hidden>
        ${btn('gmAction','import','Import file','outline','','import')}
        ${btn('gmAction','external','Open in browser','link','','external')}
      </div>
      <div class="gm-label"><b id="gmPromptLabel">${film?'Film brief':'Prompt'}</b>${btn('gmCopy','copy','Copy','link')}</div>
      <div id="gmPrompt">${esc(prompt)}</div>
      <div class="gm-location">${icon('folder')}<span id="gmFolder">Checking save folder…</span></div>
      <div class="gm-foot">
       ${btn('gmAction','hand','Take over','outline','Stop automatic clicks and finish on this page','takeover')}
       <small>${recover?'Retrieval sends no prompt or image.':'Stopping Maxwell does not cancel requests already sent to Gemini.'}</small>
      </div>
    </div>
    <div class="gm-loading">${cover(kind)}<p>Opening Gemini…</p></div>
    ${film?`<div id="gmLocal" class="gm-loading" hidden>
      <div class="gm-wave" aria-hidden="true">${Array.from({length:45},(_,i)=>'<i style="height:'+Math.round(10+58*Math.abs(Math.sin(i*.8)*Math.sin(i*.19)))+'px"></i>').join('')}</div>
      <h2>Matching music to motion</h2><p>Working on this PC</p>
    </div>`:''}
   </div>`;
}
function geminiProgress(update){
  if(webId!=='generation'||!$('#gmStatus'))return;
  const {step,host,message,folder,manual,submitted}=update;
  const local=step==='mix'||step==='analyze';
  const film=update.filmStep;
  const active=film?({video:0,music:1,mix:2})[film]:step==='help'?(submitted?2:1):({open:0,create:1,download:2,save:3})[step];
  if(film){
    $('#gmPromptLabel').textContent=local?'Film brief':film==='music'?'Music prompt':'Motion prompt';
    if(typeof update.prompt==='string')$('#gmPrompt').textContent=update.prompt;
    const panel=$('#gmLocal');
    panel.hidden=!local;
    panel.querySelector('h2').textContent=step==='analyze'?'Finding timing cues':'Matching music to motion';
    $('.gm-loading').hidden=local;
    $('.gm-title small svg')?.toggleAttribute('hidden',local);
  }
  for(const el of document.querySelectorAll('#webRun [data-step]')){
    const i=Number(el.dataset.step);
    el.className=i===active?'current':i<active?'done':'';
    if(i===active)el.setAttribute('aria-current','step');else el.removeAttribute('aria-current');
    el.querySelector('i').innerHTML=i<active?icon('check',14):String(i+1);
  }
  $('#gmStatus').textContent=message;
  $('#gmStatus').classList.toggle('assist',step==='help');
  $('#gmHost').textContent=local?'Local processing':host||'Connecting…';
  $('#gmFolder').textContent=folder||'Checking save folder…';
  $('.gm-help').hidden=local||!manual||step==='save';
  $('#webRun [data-arg=takeover]').hidden=local||manual||step==='save';
}
async function geminiControl(op,arg){
  try{
    if(op==='gmStop')return await call('stop');
    if(op==='gmCopy'){
      await call('copy',$('#gmPrompt').textContent);
      const b=$('#webRun [data-do=gmCopy]');
      if(!b)return;
      b.innerHTML=icon('check')+'Copied';
      setTimeout(()=>b.innerHTML=icon('copy')+'Copy',1800);
    }
    if(op==='gmAction')await call('webMediaAction',{action:arg});
  }catch(e){if($('#gmStatus'))$('#gmStatus').textContent=e.message;}
}
async function runGemini(request,recoveryReference=null){
  if(sending||generating||webId||state.running)return;
  const uuid=state.chat.uuid, draft=box.value;
  const options={...request,uuid,...(request.fromChat&&{draft})};
  const animation=recoveryReference??(request.referenceIndex!==undefined?request:null);
  generating=true;
  sending=true;
  try{
    await saveDraft();
    if(state.chat.uuid!==uuid||box.value!==draft)throw Error('The draft changed. Review your request again.');
    if(dlg.open)closeDialog();
    webId='generation';
    $('#layout').inert=true;
    $('#webRun').innerHTML=geminiPanel(request.kind,request.prompt,request.recover,!!animation,request.film);
    $('#webRun').hidden=false;
    const result=await call('webGenerate',options);
    mediaDraft=null;
    draw(result,true);
  }catch(error){
    const next=await call('view');
    draw(next,!!request.film);
    // The host may already have saved one or both original tracks. Never
    // return to an upload or generation dialog after a partial film job.
    if(!request.film&&next.chat.uuid===uuid){
      if(animation)reviewAnimation({...animation,prompt:request.prompt});
      else if(request.fromChat)reviewWebMedia(request.kind,request.prompt);
      else{
        mediaEditor(request.kind);
        $('#mediaPrompt').value=request.prompt;
        $('#mediaPrompt').dispatchEvent(new Event('input',{bubbles:true}));
      }
    }
    say(error.message);
  }finally{
    sending=false;generating=false;webId='';
    $('#webRun').hidden=true;
    $('#webRun').replaceChildren();
    $('#layout').inert=false;
    resize();
    if(!dlg.open)box.focus();
  }
}
