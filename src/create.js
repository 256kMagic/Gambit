'use strict';
// Reserve /animate and /film before chat or API routing. Read the latest web image
// from this chat only. The host checks the index, hash and file before upload.
const animationCommand=/^\/(animate|film)\b/i;
function animationIntent(text,chat){
  const command=typeof text==='string'&&animationCommand.exec(text.trimStart())?.[1].toLowerCase();
  if(!command)return null;
  const film=command==='film';
  const prompt=/^\/(?:animate|film)\s+([\s\S]+)$/i.exec(text.trim())?.[1].trim();
  if(!prompt||prompt.includes('\0')||!prompt.isWellFormed())
    return {error:film?'Use /film followed by motion and an optional | music brief.':'Use /animate followed by a description of the motion.'};
  if(prompt.length>8000)return {error:'Shorten the animation prompt to 8,000 characters.'};
  if(film){
    if(!chat.projectDir)return {error:'Choose a shared project before using /film.'};
    const parts=prompt.split('|').map(s=>s.trim());
    if(parts.length>2||parts.some(s=>!s))return {error:'Use /film motion | music style, or leave off the separator for an automatic score.'};
    if(parts[1]?.length>7000)return {error:'Shorten the music brief to 7,000 characters.'};
  }
  const referenceIndex=chat.turns.findLastIndex(t=>t.asset?.web===true&&t.asset.kind==='image');
  if(referenceIndex<0)return {error:'Create a Gemini web image in this chat before using /'+command+'.'};
  // Never fall back to an older image if the latest entry is invalid.
  const {id,asset}=chat.turns[referenceIndex];
  if((asset.projectDir??'')!==(chat.projectDir??''))
    return {error:'Switch back to the last image’s project before using /'+command+'.'};
  if(id!=='google'||typeof asset.hash!=='string'||!/^[a-f0-9]{64}$/.test(asset.hash)||
    typeof asset.name!=='string'||!/^[^\\/:]+[.](?:png|jpe?g|webp)$/i.test(asset.name))
    return {error:'The last Gemini image is unavailable. Create a new one to animate.'};
  return {kind:'video',prompt,referenceIndex,referenceHash:asset.hash,...(film&&{film:true})};
}

// Only recognize a direct, self-contained request. The website receives one
// prompt, with no chat history, workspace files, reference images or tools.
function webMediaIntent(text) {
  if(typeof text!=='string'||text.length>8000||text.includes('\0'))return null;
  const value=text.trim();
  const slash=/^\/(image|img|picture|draw|video|clip|music|song)\s+(.+)$/is.exec(value);
  const prompt=(slash?slash[2]:value).trim();
  if(!prompt||/[\x60<>]|(?:https?|file):\/\/|[a-z]:[\\/]|(?:^|\s)(?:\.{0,2}\/|--\w)/i.test(prompt))return null;
  if(/\.(?:png|jpe?g|gif|webp|mp[34]|wav|mov|pdf|docx?|tsx?|jsx?|py)\b/i.test(prompt))return null;
  // Keep explanations, code, edits and references to other material in chat.
  if(/\b(?:how (?:to|can|do|would|should)|explain|tutorial|instructions?|prompts?|examples?|lyrics only)\b/i.test(prompt))return null;
  if(/\b(?:scripts?|commands?|cod(?:e|ing)|api|docker(?:file)?|containers?|iso|disk|python|java(?:script)?|typescript|js|html|css|svg|mermaid|json|sql|powershell|ffmpeg|bash|markdown)\b/i.test(prompt))return null;
  if(/\b(?:edit(?:ing)?|modify|change|replace|remove|crop|resize|upscale|retouch|recreate|remix|redraw|revise|convert|variations?)\b/i.test(prompt))return null;
  if(/\b(?:another|again|same|earlier|previous|prior|history|conversation|chat|files?|attach(?:ed|ments?)?|upload(?:ed|s)?|references?|these|those|this|them|it)\b/i.test(prompt))return null;
  if(/\b(?:above|below|before)\s*[.!?]?$|\bthe (?:above|below)\b/i.test(prompt))return null;
  if(/\b(?:from|using|based on|like|of)\s+(?:that|what|our|your|my|the last)\b/i.test(prompt))return null;
  if(/\b(?:my|our|that|the|last)\s+(?:image|photo|picture|video|track|song|project|document|logo|brief|screenshot|message|answer|reply|one)s?\b/i.test(prompt))return null;
  if(/\b(?:we|you|i)\s+(?:just\s+)?(?:discussed|described|shared|sent|mentioned|made|generated|created|provided|talked|wrote)\b/i.test(prompt))return null;
  if(slash){
    const kind=/^(video|clip)$/i.test(slash[1])?'video':/^(music|song)$/i.test(slash[1])?'music':'image';
    return {kind,prompt};
  }
  const request=/^(?:(?:can|could|would|will)\s+you\s+)?(?:please,?\s+)?(make|create|generate|produce|render|compose|draw|paint|sketch)\s+(?:me\s+)?(.+)$/is.exec(prompt);
  if(!request)return null;
  const verb=request[1].toLowerCase(),subject=request[2].trim();
  if(/^(draw|paint|sketch)$/.test(verb)){
    if(!/[\p{L}\p{N}]/u.test(subject)||/^(?:me|up|attention|(?:a |some )?conclusions?|(?:a )?comparison|(?:a )?blank|(?:a )?card)\b/i.test(subject))return null;
    return {kind:'image',prompt};
  }
  // Accept a few common style modifiers. Match a media noun, not a compound
  // such as "video editor", "music player" or "image generator".
  const object=subject.replace(/^(?:an?|one|some)\s+/i,'')
    .replace(/^(?:(?:new|short|cinematic|animated|realistic|photo-?realistic|digital|watercolou?r|cartoon|portrait|landscape|high[- ]resolution|[48]k|3d|ambient|instrumental(?=\s+(?:music|song|track))|upbeat|pop|rock|jazz|piano|lo-?fi|\d{1,2}[- ]?(?:s|seconds?))\s+){1,3}/i,'');
  const noun=/^(music video|video(?: clip)?|image|picture|photo(?:graph)?|illustration|song|music|soundtrack|track|instrumental)\b/i.exec(object);
  if(!noun)return null;
  const rest=object.slice(noun[0].length).trim();
  if(!/^(?:(?:of|about|with|for|showing|depicting|featuring|in|where|that)\s+\S|[:,]\s*\S|[.!]?$)/i.test(rest))return null;
  const kind=/video/i.test(noun[1])?'video':/^(song|music|soundtrack|track|instrumental)$/i.test(noun[1])?'music':'image';
  if(verb==='compose'&&kind!=='music')return null;
  return {kind,prompt};
}

const mediaTypes={
  image:{title:'Image',subtitle:'Nano Banana',route:'images',group:'Images',placeholder:'Describe the subject, composition, lighting and style…',
    gemini:'Create a still or retouch a photo', flow:'Build a series or extract layers'},
  video:{title:'Video',subtitle:'Gemini Omni',route:'video',group:'Video',placeholder:'Describe the scene, motion, camera and sound…',
    gemini:'Animate a photo or generate a clip', flow:'Arrange shots and extend scenes'},
  music:{title:'Music',subtitle:'Lyria',route:'music',group:'Music',placeholder:'Describe the genre, instruments, mood and lyrics…',
    gemini:'Make a song or instrumental', flow:'Compose a track or remix a take'}
};
function cover(kind) {
  // Small, original vector covers for the three studio tools.
  const colors={image:['#85d7eb','#2859ba'],video:['#ca9dff','#492591'],music:['#ffa476','#cb4757']}[kind];
  const film=Array.from({length:17},(_,i)=>`<path d="M-10 ${88-i*3} Q55 ${122-i*4} 102 ${55-i*1.8} T260 ${65-i*5}" fill="none" stroke="#f4dfff" stroke-width="1" opacity="${(0.25+i/25).toFixed(2)}"/>`).join('');
  const track=Array.from({length:49},(_,i)=>{const l=6+Math.abs(Math.sin(i*.55)*Math.sin(i*.23)*62)+Math.abs(Math.cos(i*1.5))*10;return `<rect x="${i*5}" y="${55-l/2}" width="2.9" height="${l}" rx="1.5" fill="#fff4d5" opacity="${Math.min(1,l/38)}"/>`;}).join('');
  const art={
    image:'<circle cx="164" cy="36" r="22" fill="#ffead0"/><path d="M0 67 58 29 104 61 140 44 240 90V110H0Z" fill="#c0ebf8" opacity=".72"/><path d="M0 47 28 61 76 48 141 86 198 48 240 66V110H0Z" fill="#336cbb"/><path d="M0 80 49 66 108 88 150 75 204 86 240 71V110H0Z" fill="#143a83"/><path d="M0 101Q68 77 135 94T240 82V115H0Z" fill="#0c2858"/>',
    video:film+'<circle cx="120" cy="55" r="29" fill="#291e57" fill-opacity=".74" stroke="#f2ceff" stroke-width="1.6"/><path d="M114 43 133 55 114 67Z" fill="#fff" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>',
    music:'<circle cx="120" cy="55" r="67" fill="#802640" opacity=".48"/><circle cx="120" cy="55" r="46" fill="#6f2434" opacity=".68"/>'+track
  }[kind];
  return `<svg class="cover" viewBox="0 0 240 110" aria-hidden="true" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="h-${kind}" x2="1" y2="1"><stop stop-color="${colors[0]}"/><stop offset="1" stop-color="${colors[1]}"/></linearGradient></defs><rect width="240" height="110" fill="url(#h-${kind})"/>${art}</svg>`;
}
const studioEntry=(id,route,group)=>catalogRecords.find(r=>r.item.id===id&&r.item.route===route&&r.mode==='web'&&(!group||r.item.group===group));
const mediaSeed=()=>animationCommand.test(box.value.trimStart())?'':box.value.slice(0,8000);
function studioWeb(route){
  const kind=$('#mediaForm')?.dataset.kind;
  const id=route==='dots'?'chatgpt':route==='artifacts'?'claude':'google';
  const record=studioEntry(id,route,kind&&mediaTypes[kind].group);
  if(!record)throw Error('This tool is unavailable.');
  const {item}=record;
  if(route==='artifacts')return openSite('claude',route,studioTools.find(t=>t.title==='Claude Design'));
  if(id==='google'){
    cachePrompt();
    // Keep the draft on the Maxwell side of the browser boundary. Never build
    // a URL from this text or submit it to a site on behalf of the user.
    const prompt=$('#mediaPrompt')?.value??mediaSeed();
    return openSite(item.id,item.route,item,prompt);
  }
  return openSite(item.id,item.route,item);
}
function studioGroup(group){
  const id=group==='ChatGPT dots'?'chatgpt':group==='Claude Design'?'claude':'google';
  openLibrary(id);
  if(group!=='google'){catalogGroup=group;listTools();}
}
function studio(){
  const covers=Object.entries(mediaTypes).map(([k,t])=>btn('media','',cover(k)+'<span><b>'+t.title+'</b><small>'+t.subtitle+'</small></span>'+icon('right',16),'cover-btn','',k)).join('');
  const link=(id,route,title,sub,group)=>`<div class="studio-row">${btn('studioWeb','',logo(id,27)+'<span><b>'+title+'</b><small>'+sub+'</small></span>','studio-launch','',route)}${btn('studioGroup','grid','Tools','link','Browse '+title+' tools',group)}${mini('studioWeb','right','Open '+title,route)}</div>`;
  modal('Create',`<div class="studio"><div class="pair"><span class="with-logo">${logo('google',22)} Google media</span>${btn('studioGroup','','All Google tools '+icon('right',13),'link','','google')}</div>
    <div class="studio-account"><span>For Google AI Ultra, sign in to Gemini and Flow with your member account.</span>${btn('ultraBenefits','globe','Check Google One membership','link')}</div>
    <div class="covers">${covers}</div>
    <div class="film-tip">${icon('music',19)}<span><b>Animate and score a project image</b>
      In a chat with a Gemini image, type <code>/film motion | music style</code>. Maxwell saves the video, soundtrack and synced film.</span></div>
    <div class="studio-sites">${btn('studioWeb','globe','Flow','outline','','flow')}${btn('studioWeb','globe','Flow Music','outline','','flowmusic')}${btn('studioWeb','globe','AI Studio','outline','','studio')}</div>
    <div class="googleAccess"><span>${logo('antigravity',16)}<b>Antigravity chat</b> · ${esc(status('antigravity'))}</span>
      <span>${icon('plug',15)}<b>Gemini API</b> · ${state.media.available?'Key configured':'No key configured'} · Billed separately</span></div>
    <div class="studio-bottom">${link('claude','artifacts','Claude Design','Prototypes, mockups and design systems','Claude Design')}
    ${link('chatgpt','dots','ChatGPT dot','Personal agent with Codex delegation','ChatGPT dots')}</div></div>`,
    btn('mediaSettings','settings','Google API settings','outline')+btn('library','grid','Tool library','outline'),true);
}
function mediaUsageRow(){
  const u=state.media;
  return `<div class="usageRow ${u.warning?'hot':''}"><div class="unit">${logo('google',25)}<strong>Google media</strong>${mini('mediaSettings','edit','Edit Google media budget')}</div>
    <div><strong>${u.used} / ${u.budget}</strong>${bar(100*u.used/u.budget)}<small>API attempts today</small></div><div><small>Website usage is separate.</small></div></div>`;
}
let mediaDraft;
function mediaSettings(kind=''){
  if(kind)cachePrompt();
  const m=state.media;
  modal('Google media settings',`<div class="fields"><p>Use a Gemini API key for image, music and video generation. Google bills API usage separately. You can also open the web tools with your Google sign-in.</p>
  <label>Gemini API key<input id="mediaKey" type="password" autocomplete="off" maxlength="512" placeholder="${m.saved?'Leave blank to keep the saved key':m.available?'Using GEMINI_API_KEY':'Paste a key or use GEMINI_API_KEY'}"></label>
  ${m.saved?'<label class="toggle"><input id="forgetMedia" type="checkbox"> Forget saved key</label>':''}
  <label>Daily API request budget<input id="mediaBudget" type="number" min="1" max="1000000" value="${m.budget}"></label>
  <p>The saved key is encrypted in your Windows profile. A budget triggers warnings only. Set billing limits with Google.</p>
  <p>Generated files are saved as ordinary files in <b>${esc(m.folder)}</b>. They remain there if you delete a chat.</p></div>`,
  btn('openGoogleKey','globe','Get a key','link')+btn(kind?'media':'studio','','Back','outline','',kind)+btn('saveMediaSettings','check','Save','primary','',kind));
}
async function saveMediaSettings(kind){
  const next=await call('mediaSettings',{key:$('#mediaKey').value,remove:$('#forgetMedia')?.checked,budget:Number($('#mediaBudget').value)});
  state=next;
  if(kind)mediaEditor(kind,'api');else studio();
}
function cachePrompt(){
  if(!$('#mediaPrompt')||$('#mediaForm').dataset.animate)return;
  mediaDraft={uuid:state.chat.uuid,seed:mediaSeed(),model:$('#mediaModel').value,prompt:$('#mediaPrompt').value,
    duration:Number($('#duration')?.value),ratio:$('#ratio')?.value,review:$('#mediaForm').dataset.review==='chat',auto:$('#webAuto').checked};
}
function mediaMode(mode){
  const api=mode==='api';
  $('#mediaForm').dataset.mode=mode;
  $('#mediaAccountTab').setAttribute('aria-pressed',String(!api));
  $('#mediaApiTab').setAttribute('aria-pressed',String(api));
  $('#mediaAccountPanel').hidden=api;
  $('#mediaApiPanel').hidden=!api;
  $('#mediaOptional').hidden=api;
  $('#mediaPrompt').required=api;
  $('#popup .media-api-action').hidden=!api;
  $('#popup .media-web-action').hidden=api;
  $('#error').textContent='';
}
function reviewWebMedia(kind,prompt){
  // Leave the composer intact for dismissal or Send as chat.
  mediaEditor(kind,'account',prompt);
}
// Keep the preview bound to the reviewed chat and image. Only the website
// action has access to this reference. API and manual tools have no route here.
const animationReviews=new WeakMap();
function reviewAnimation({prompt,referenceIndex,referenceHash,film=false}){
  const {uuid,turns}=state.chat;
  const asset=turns[referenceIndex]?.asset;
  const latest=animationIntent(box.value,state.chat);
  const matches=latest?.referenceIndex===referenceIndex&&latest?.referenceHash===referenceHash&&
    !!latest.film===film&&(!film||latest.prompt===prompt);
  const destination=state.project?'Project / Assets / Videos':'Downloads / '+(state.mediaFolder||'Maxwell');
  const description=film
    ?'Gemini receives this image and your motion prompt, then a music request with timing cues. Both requests use account quota. Maxwell syncs them on this PC.'
    :'Generate uploads this image and your prompt to the signed-in Gemini website. Plan limits apply. Other files stay in Maxwell.';
  modal(film?'Review film · 2 Gemini requests':'Animate the last image',`<div id="mediaForm" class="fields" data-kind="video" data-mode="account" data-review="chat" data-animate="true">
    <section id="mediaAccountPanel">
      <div class="animation-source">
        <img id="animationImage" alt="Last Gemini image in this chat">
        <div><b>${logo('google',18)} Upload to Gemini</b>
          <span id="animationFile">${matches?esc(asset.name):'The original image has changed.'}</span>
          <small>${description}</small>
        </div>
      </div>
      <div class="media-prompt-label"><label for="mediaPrompt">${film?(prompt.includes('|')?'Motion | Music style':'Motion · Automatic score'):'Motion prompt'}</label><small id="mediaCount"></small></div>
      <textarea id="mediaPrompt" rows="4" autofocus ${film?'readonly':'required'} maxlength="8000" placeholder="Describe movement, framing and sound…"></textarea>
      <div class="media-return">${icon('folder',16)}<span>${film?
        'All three files return to chat. The video and soundtrack go to <b>Assets</b> and the synced film to <b>Deliverables</b>.':
        'Maxwell adds the video to this chat and saves it in <b>'+destination+'</b>.'}</span></div>
      <label class="toggle" for="webAuto"><input type="checkbox" id="webAuto" ${state.prefs.autoWebMedia===true?'checked':''}> Run future media requests without review, including /animate and /film uploads</label>
      ${film?'':'<div class="media-resume">'+btn('webRecover','import','Retrieve existing result','outline','','video')+
        '<small>Open the original Gemini conversation to retrieve the video without uploading the image or sending the prompt again.</small></div>'}
    </section>
  </div>`,btn('dismiss','',film?'Back to edit':'Cancel','outline')+btn('copyMediaPrompt','copy','Copy prompt','outline')+
    btn('webGenerate','spark',film?'Generate film':'Generate in Gemini','primary media-web-action','','video'),true);
  const form=$('#mediaForm'), field=$('#mediaPrompt'), image=$('#animationImage');
  animationReviews.set(form,{uuid,draft:box.value,referenceIndex,referenceHash,film});
  field.value=prompt;
  let available=matches;
  const count=()=>{
    const invalid=!field.value.trim()||field.value.length>8000;
    $('#mediaCount').textContent=field.value.length.toLocaleString()+' / 8,000';
    $('#popup .media-web-action').disabled=invalid||!available;
    if(!film)$('#mediaAccountPanel [data-do=webRecover]').disabled=invalid;
  };
  form.oninput=count;
  image.onerror=()=>{
    if(form!==$('#mediaForm'))return;
    available=false;
    image.hidden=true;
    $('#animationFile').textContent='Image unavailable. Check the original file before generating.';
    count();
  };
  if(matches)image.src='gambit-file://asset/'+encodeURIComponent(uuid)+'/'+referenceIndex+'/'+referenceHash;
  else image.hidden=true;
  count();
}
function submitAnimation(form,prompt,recover){
  const reviewed=animationReviews.get(form);
  if(!reviewed||reviewed.uuid!==state.chat.uuid||reviewed.draft!==box.value)
    throw Error('The draft changed. Review your request again.');
  const {referenceIndex,referenceHash,film}=reviewed;
  if(film&&recover)throw Error('Film requests cannot be retrieved as one Gemini result.');
  const source={kind:'video',prompt,fromChat:true};
  // Keep the reference local for restoring this dialog if retrieval is stopped.
  if(recover)return runGemini({...source,recover:true},{referenceIndex,referenceHash});
  const latest=animationIntent(box.value,state.chat);
  if(latest?.referenceIndex!==referenceIndex||latest?.referenceHash!==referenceHash||!!latest.film!==film)
    throw Error('The last image changed. Review your request again.');
  if(film&&latest.prompt!==prompt)throw Error('Edit the film request in chat and review it again.');
  return runGemini({...source,...(film&&{film:true}),referenceIndex,referenceHash,auto:$('#webAuto').checked});
}
function mediaEditor(kind,mode='account',captured){
  const t=mediaTypes[kind],m=state.media;
  const models=m.models.filter(row=>row.kind===kind);
  const seed=mediaSeed();
  const prior=mediaDraft?.uuid===state.chat.uuid && mediaDraft.seed===seed && models.some(x=>x.id===mediaDraft.model)?mediaDraft:null;
  // Resume the same editor after settings or a failed API request. A new
  // review starts from the intercepted text even if there is an older draft.
  const resume=captured===undefined&&(mode==='api'||$('#mediaKey'))?prior:null;
  if(resume)mode='api';
  const review=captured!==undefined||resume?.review;
  const initial=captured??resume?.prompt??(prior?.review?seed:prior?.prompt??seed);
  const auto=resume?.auto??(state.prefs?.autoWebMedia===true);
  const destination=state.project?'Project / Assets / '+(kind==='music'?'Music':t.title+'s'):'Downloads / '+(state.mediaFolder||'Maxwell');
  const choices=models.map(x=>`<option value="${esc(x.id)}" ${x.id===prior?.model?'selected':''}>${esc(x.label)}</option>`).join('');
  const video=kind!=='video'?'':`<div class="media-pair"><label>Length<select id="duration">${Array.from({length:13},(_,i)=>'<option value="'+(i+3)+'" '+(i+3===(prior?.duration||10)?'selected':'')+'>'+(i+3)+' seconds</option>').join('')}</select></label>
    <label>Frame<select id="ratio"><option value="16:9">Landscape · 16:9</option><option value="9:16" ${prior?.ratio==='9:16'?'selected':''}>Portrait · 9:16</option></select></label></div>`;
  const launch=(route,name,symbol,caption)=>btn('studioWeb','',symbol+'<span><b>Open '+name+'</b><small>'+caption+'</small></span>'+icon('arrow',18),'media-launch','',route);
  const flow=kind==='music'?'Flow Music':'Flow';
  const action=m.available?btn('makeMedia','spark','Generate '+kind,'primary media-api-action'):
    btn('mediaSettings','plug','Connect Google API','primary media-api-action','',kind);
  const back=review?btn('webSendChat','chat','Send as chat','outline','Send as chat using the original message'):btn('studio','','Back','outline');
  const generate=btn('webGenerate','spark','Generate in Gemini','primary media-web-action','',kind);
  modal('Create · '+t.title,`<div id="mediaForm" class="fields" data-kind="${kind}" data-review="${review?'chat':'create'}">
    <div class="media-mode" role="group" aria-label="How to create">
      <button type="button" id="mediaAccountTab" aria-controls="mediaAccountPanel">${icon('globe')}Google account</button>
      <button type="button" id="mediaApiTab" aria-controls="mediaApiPanel">${icon('plug')}Gemini API</button>
    </div>
    <div class="media-prompt-label"><label for="mediaPrompt">Prompt <small id="mediaOptional">${state.chat.files?.length?'Chat attachments stay in Maxwell':'Optional for manual tools'}</small></label><small id="mediaCount"></small></div>
    <textarea id="mediaPrompt" rows="4" autofocus maxlength="8000" placeholder="${t.placeholder}"></textarea>
    <section id="mediaAccountPanel" aria-labelledby="mediaAccountTab">
      <div class="media-account">${cover(kind)}<span><b>Maxwell submits only this prompt on the Gemini website.</b>
        <small>This may use your signed-in Google account’s plan quota. No API calls.</small></span>
        ${btn('ultraBenefits','globe','Check membership','link','Check membership in Google One. Maxwell cannot verify your Google AI Ultra plan.')}</div>
      <div class="media-return">${icon('folder',16)}<span>Maxwell adds one result to this chat and saves it in <b>${destination}</b>.</span></div>
      <label class="toggle" for="webAuto"><input type="checkbox" id="webAuto" ${auto?'checked':''}> Run future media requests without review, including /animate and /film uploads</label>
      <div class="media-resume">${btn('webRecover','import','Retrieve existing result','outline','',kind)}
        <small>Open the original Gemini chat to save a result without sending the prompt again.</small></div>
      <div class="media-heading pair"><span>Open manually <small>Paste and submit on the site</small></span>${btn('studioGroup','grid','More '+kind+' tools','link','',t.group)}</div>
      <div class="media-sites">
        ${launch(t.route,'Gemini',logo('google',30),t.gemini)}
        ${launch(kind==='music'?'flowmusic':'flow',flow,icon(kind==='music'?'music':'spark',25),t.flow)}
      </div>
    </section>
    <section id="mediaApiPanel" aria-labelledby="mediaApiTab">
      <div class="pair media-heading"><span>API generation · Billed separately</span>${btn('mediaSettings','settings','API settings','link','',kind)}</div>
      <div class="media-models"><label>Model<select id="mediaModel">${choices}</select></label>${video}</div>
      <p class="media-info">Only this prompt and the selected settings go to Google. The prompt and filename join the chat. The file stays in <b>Downloads / ${esc(state.mediaFolder||'Maxwell')}</b>.</p>
      <div class="media-meter ${m.warning?'high':''}">${icon('usage')}${m.used} of ${m.budget} daily API requests${m.warning?' · Near or over budget. Consider another provider.':''}</div>
    </section>
    </div>`,back+btn('copyMediaPrompt','copy','Copy prompt','outline')+generate+action,true);
  $('#mediaPrompt').value=initial;
  $('#mediaAccountTab').onclick=()=>mediaMode('account');
  $('#mediaApiTab').onclick=()=>mediaMode('api');
  const count=()=>{
    const prompt=$('#mediaPrompt').value;
    $('#mediaCount').textContent=prompt.length.toLocaleString()+' / 8,000';
    $('#popup .media-web-action').disabled=!prompt.trim()||prompt.length>8000;
    $('#mediaAccountPanel [data-do=webRecover]').disabled=!prompt.trim()||prompt.length>8000;
  };
  $('#mediaForm').oninput=()=>{cachePrompt();count();};
  count();
  mediaMode(mode);
}
let generating=false;
async function makeMedia(){
  if(generating||$('#mediaForm')?.dataset.mode!=='api')return;
  cachePrompt();
  if(!mediaDraft.prompt.trim())throw Error('Describe what to generate.');
  const kind=$('#mediaForm').dataset.kind;
  const {model,prompt,uuid,duration,ratio}=mediaDraft;
  generating=true;
  modal('Generating '+kind,`<div class="generating">${cover(kind)}<p>Waiting for Google. This can take a few minutes. Stopping a request may still count toward usage.</p></div>`,btn('stop','stop','Stop','outline'));
  $('#popup .dlghead button').hidden=true;
  const guard=event=>event.preventDefault();
  dlg.addEventListener('cancel',guard);
  try{
    const next=await call('mediaMake',{uuid,model,prompt,...(kind==='video'?{duration,aspectRatio:ratio}:{})});
    mediaDraft=null;
    closeDialog();
    draw(next,true);
    await mediaPreview(next.chat.turns.length-1);
  }catch(error){
    state=await call('view');
    if(mediaDraft)mediaEditor(kind,'api');
    throw error;
  }finally{
    generating=false;
    dlg.removeEventListener('cancel',guard);
  }
}
async function mediaPreview(index){
  const t=state.chat.turns[index], kind=t.asset.kind;
  const uuid=state.chat.uuid;
  const url=await call('mediaAsset',{index});
  if(state.chat.uuid!==uuid)return;
  const tag=kind==='image'?'img':kind==='music'?'audio':'video';
  modal(t.asset.synced?'Synced film':'Generated '+kind,`<div class="asset-view"><${tag} controls alt="Generated image">${tag==='img'?'':'</'+tag+'>'}</div><p>${esc(t.model)} · ${esc(t.asset.name)}</p>`,
    btn('mediaReveal','folder','Show in folder','outline','',index)+btn('dismiss','check','Done','primary'),true);
  $('.asset-view '+tag).src=url;
}
