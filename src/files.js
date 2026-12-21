'use strict';
// Everything in this dialog stays outside the transcript until a reviewed
// excerpt is attached, or the user requests a separate format-only chat.
const { openFiles, proposeReaderBuild } = (() => {
const viewer=document.createElement('dialog');
viewer.id='filesView';
viewer.setAttribute('aria-label','Local file viewer');
document.body.append(viewer);
const within=selector=>viewer.querySelector(selector);
// Pictures from a Word file (0.42) go where their [Picture n] line is.
const PICTURE_TYPES=['image/png','image/jpeg','image/gif','image/webp'], ATTACH_MAX=3932160;
const shownPictures=f=>(f.pictures||[]).filter(p=>p.data&&PICTURE_TYPES.includes(p.mime));
function placePictures(page,f){
  for(const para of page.querySelectorAll('p')){
    const m=/^\[Picture (\d+)(?:: [^\]]*)?\]$/.exec(para.textContent.trim());
    const p=m&&shownPictures(f).find(x=>x.n===Number(m[1]));
    if(!p)continue;
    const figure=document.createElement('figure');
    figure.className='docPicture';
    const img=document.createElement('img');
    img.src='data:'+p.mime+';base64,'+p.data;
    img.alt=p.alt||'Picture '+p.n;
    img.onclick=()=>img.classList.toggle('zoomed');
    const caption=document.createElement('figcaption');
    caption.textContent='Picture '+p.n+(p.alt?' · '+p.alt:'')+' · '+sizeText(p.size)+' ';
    if(p.size<=ATTACH_MAX)caption.insertAdjacentHTML('beforeend',fileAction('attachPicture','Attach','link','data-index="'+p.n+'"'));
    figure.append(img,caption);
    para.replaceWith(figure);
  }
}
const fileAction=(action,title,cls='',attrs='')=>'<button type="button" data-file="'+action+'" class="'+cls+'" '+attrs+'>'+title+'</button>';
const sizeText=n=>n>=1073741824?(n/1073741824).toFixed(2)+' GB':n>=1048576?(n/1048576).toFixed(1)+' MB':n>=1024?Math.ceil(n/1024)+' KB':n+' bytes';
const timeLabel=n=>[Math.floor(n/3600),Math.floor(n/60)%60,Math.floor(n)%60].map((v,i)=>i?String(v).padStart(2,'0'):v).join(':');
let fileItems=[],fileIndex=0,scopeId='',fileCycle=0,fileLoading=false;
const filesCall=window.relay.files;
const mediaItem=f=>['audio','video'].includes(f.kind);
// OCR (0.67) for a PDF without selectable text, or a picture shown in the viewer.
const ocrable=f=>!f.error&&!f.blocked&&!f.text&&(f.format==='pdf'||f.kind==='image'&&!!f.url);
function fileOcrProgress(value){
  const f=fileItems[fileIndex];
  if(viewer.open&&f?.token===value?.token&&value.pages)fileError('Reading '+(value.pages>1?'page '+value.page+' of '+value.pages:'the picture')+' on this PC…');
}
function pauseFile(){
  const p=within('video,audio');
  if(p){
    const f=fileItems[fileIndex];
    if(f&&p.currentTime>0)f.position=p.currentTime;
    p.onerror=null;p.pause();p.removeAttribute('src');p.load();
  }
}
function closeFiles(){
  ++fileCycle;
  pauseFile();fileItems=[];fileIndex=0;
  viewer.close();viewer.replaceChildren();
  filesCall('release').catch(()=>{});
}
viewer.addEventListener('cancel',e=>{e.preventDefault();closeFiles();});
const closeFilesBtn=()=>fileAction('close',icon('close'),'mini','aria-label="Close file viewer"');
function fileError(text,ok=false){const message=within('.fileMessage');if(message){message.textContent=text;message.classList.toggle('ok',ok);}else say(text);}
async function openFiles(dropped) {
  if(!state||state.running||sending||fileLoading||webId||dlg.open)return;
  if(viewer.open)closeFiles();
  const generation=++fileCycle;
  fileLoading=true;
  try{
    await saveDraft();
    scopeId=state.chat.uuid;
    viewer.innerHTML='<section class="readerPrompt"><h2>Open files</h2><p>Preparing a private preview on this PC…</p>'+fileAction('close','Cancel','outline')+'</section>';
    viewer.showModal();
    const items=await (dropped?window.relay.dropFiles(dropped):filesCall('open'));
    if(generation!==fileCycle){await filesCall('release');return;}
    if(!items.length){closeFiles();return;}
    fileItems=items;
    drawFiles(0);
  }catch(e){closeFiles();say(e.message);}
  finally{fileLoading=false;}
}
function drawFiles(index=fileIndex){
  pauseFile();
  fileIndex=index;
  const f=fileItems[index];
  viewer.innerHTML='<div class="readerTop">'+icon('folders',21)+'<h2>Open files</h2><span class="readerTag">'+icon('lock',13)+' Local preview</span><span class="grow"></span>'+
    fileAction('other','Choose files','outline')+closeFilesBtn()+'</div>'+
    '<div class="readerGrid"><aside><div class="eyebrow">Selected · '+fileItems.length+'</div>'+
    fileItems.map((v,i)=>fileAction('choose','<span class="formatTile">'+esc(v.format.toUpperCase().slice(0,5))+'</span><span class="ell"><b class="ell">'+esc(v.name)+'</b><small>'+esc(v.kind)+' · '+sizeText(v.size)+'</small></span>',i===index?'selected':'','data-index="'+i+'" title="'+esc(v.name)+'"')).join('')+
    '<p>Opening a file shares nothing. Only the text or pictures you attach join future messages.</p></aside>'+
    '<section class="readerMain"><div class="readerInfo"><h3 title="'+esc(f.name)+'">'+esc(f.name)+'</h3>'+
    '<div>'+esc([f.format.toUpperCase(),sizeText(f.size),f.detail,f.truncated?'Partial preview':''].filter(Boolean).join(' · '))+'</div></div>'+
    '<div id="readerBody"></div><div class="readerActions"><span class="fileMessage" role="status"></span>'+
    (!f.blocked&&!f.error?fileAction('research','Research format','link'):'')+
    (ocrable(f)?fileAction('ocr','Read text (OCR)','outline'):'')+
    (f.viewer&&!f.error?fileAction('view',f.viewer==='pdf'?'Open in PDF viewer':'Open page (scripts off)','outline'):'')+
    (shownPictures(f).length>1&&shownPictures(f).length<=6&&shownPictures(f).every(p=>p.size<=ATTACH_MAX)&&!f.error?fileAction('attachPictures','Attach all '+shownPictures(f).length+' pictures','outline'):'')+
    (f.text&&!f.error?fileAction('attach','Attach excerpt…','primary'):'')+'</div></section></div>';
  const body=within('#readerBody');
  if(f.error){
    body.innerHTML='<div class="readerEmpty"><span class="formatTile">'+esc(f.topic)+'</span><h3>'+(f.blocked?'Preview blocked':'Research a reader for this format?')+'</h3><p>'+esc(f.error)+'</p>'+
      (!f.blocked?'<p>Codex can look up the format and plan a Maxwell reader using only the type label. Review the request before starting.</p><div>'+fileAction('close','Not now','outline')+fileAction('research','Review research request','primary')+'</div>':'')+'</div>';
    return;
  }
  if(mediaItem(f))return showPlayer(f,body);
  // A PDF without the optional page tools still opens in the PDF viewer window.
  if(f.viewer==='pdf'&&!f.image&&!f.text){
    body.innerHTML='<div class="readerEmpty"><span class="formatTile">PDF</span><h3>Read this PDF in the viewer</h3><p>The PDF viewer shows every page, with zoom, search and print. Nothing is shared.</p><p>Scanned pages have no text to attach. <b>Read text (OCR)</b> reads up to 40 pages on this PC.</p><div>'+fileAction('ocr','Read text (OCR)','outline')+fileAction('view','Open in PDF viewer','primary')+'</div></div>';
    return;
  }
  // Rendered views: sheets and CSV as a grid, Markdown and Word as formatted text.
  const sheets=f.sheets||(f.table?[{name:f.format.toUpperCase(),rows:f.table.rows,truncated:f.table.truncated}]:null);
  if(!f.source&&(sheets||f.markdown)&&f.text!==undefined){
    let bar='<div class="pageBar">';
    if(sheets&&sheets.length>1)bar+='<span class="sheetTabs">'+sheets.map((s,i)=>fileAction('sheet',esc(s.name),i===(f.sheet||0)?'selected':'','data-index="'+i+'"')).join('')+'</span>';
    bar+='<span class="grow"></span>'+fileAction('source',f.sheets||f.format==='docx'||f.format==='pptx'?'Plain text':'Source','outline')+'</div>';
    body.insertAdjacentHTML('beforebegin',bar);
    if(sheets){
      const s=sheets[f.sheet||0];
      body.append(sheetGrid(s));
    }else{
      const page=document.createElement('div');
      page.className='readerRich answer';
      page.tabIndex=0;page.id='readerText';
      page.innerHTML=rich(f.text);
      if(f.pictures)placePictures(page,f);
      body.append(page);
    }
    return;
  }
  if(f.image||f.url){
    const image=document.createElement('img');
    image.alt=f.name;image.className='readerImage';
    image.onclick=()=>image.classList.toggle('zoomed');
    image.onerror=()=>{if(fileItems[fileIndex]===f&&viewer.open){f.error='This image has no compatible decoder.';drawFiles();}};
    image.src=f.image?'data:image/jpeg;base64,'+f.image:f.url;
    body.classList.add('showPicture');
    body.append(image);
  }
  if(f.text){
    const pre=document.createElement('pre');
    // Code files are coloured by their extension. Partial previews stay plain.
    const lang=!f.truncated&&!f.image&&codeColors.language(f.name);
    if(lang){const code=document.createElement('code');code.textContent=f.text;codeColors.paint(code,lang);pre.append(code);pre.classList.add('codeFile');}
    else pre.textContent=f.text;
    pre.tabIndex=0;pre.id='readerText';
    if(f.image&&!f.plain)pre.hidden=true;
    if(f.image&&f.plain){within('.readerImage').hidden=true;body.classList.remove('showPicture');}
    body.append(pre);
  }
  if((f.image&&f.text)||f.pages>1||f.source){
    let controls='<div class="pageBar">';
    if(f.source)controls+=fileAction('source',f.sheets||f.table?'Show grid':'Show formatted','outline');
    if(f.image&&f.text)controls+=fileAction('plain',f.plain?'Show page':'Extracted text','outline');
    if(f.pages>1&&!f.plain)controls+=fileAction('prev',icon('left')||'‹','outline','aria-label="Previous page" '+(f.page<=1?'disabled':''))+
      '<label>Page <input id="readerPage" type="number" min="1" max="'+f.pages+'" value="'+f.page+'"> of '+f.pages+'</label>'+
      fileAction('next',icon('right'),'outline','aria-label="Next page" '+(f.page===f.pages?'disabled':''));
    body.insertAdjacentHTML('beforebegin',controls+'</div>');
  }
}
// A read-only grid with column letters and row numbers. Cells are text only.
function sheetGrid(s){
  const wrap=document.createElement('div');
  wrap.className='sheetGrid';wrap.tabIndex=0;wrap.id='readerText';
  if(!s.rows.length){wrap.innerHTML='<p class="sheetNote">'+esc(s.note||'This sheet is empty.')+'</p>';return wrap;}
  const width=Math.max(...s.rows.map(r=>r.length));
  const letter=n=>{let t='';for(n++;n>0;n=Math.floor((n-1)/26))t=String.fromCharCode(65+(n-1)%26)+t;return t;};
  const table=document.createElement('table');
  const head=table.createTHead().insertRow();
  head.appendChild(document.createElement('th'));
  for(let j=0;j<width;j++){const th=document.createElement('th');th.textContent=letter(j);head.appendChild(th);}
  const body=table.createTBody();
  s.rows.forEach((r,i)=>{
    const tr=body.insertRow();
    const th=document.createElement('th');th.textContent=i+1;tr.appendChild(th);
    for(let j=0;j<width;j++){const td=tr.insertCell();td.textContent=r[j]??'';if(/^-?\d[\d,.]*%?$/.test(td.textContent))td.className='num';}
  });
  wrap.append(table);
  if(s.truncated)wrap.insertAdjacentHTML('beforeend','<p class="sheetNote">Showing the first 2,000 rows and 80 columns.</p>');
  return wrap;
}
function showPlayer(f,body){
  const audio=f.kind==='audio';
  body.classList.add('readerPlayer');
  if(audio)body.innerHTML='<div class="soundCover">'+icon('music',48)+'<div><b>'+esc(f.name)+'</b><span>'+[f.duration?timeLabel(f.duration):'',f.chapters?.length?f.chapters.length+' chapters':''].filter(Boolean).join(' · ')+'</span></div></div>';
  const player=document.createElement(audio?'audio':'video');
  player.controls=true;player.preload='metadata';
  player.setAttribute('controlslist','nodownload noremoteplayback');
  player.onloadedmetadata=()=>{if(f.position&&f.position<player.duration)player.currentTime=f.position;};
  player.onerror=()=>{
    if(fileItems[fileIndex]!==f||!viewer.contains(player))return;
    const msg=within('.playIssue');
    msg.hidden=false;
    msg.textContent=(f.converted?'This converted preview could not play.':'This codec could not play directly. Try a local conversion.')+' Research a reader for this format?';
  };
  body.append(player);
  const chapters=f.chapters||[];
  body.insertAdjacentHTML('beforeend','<div class="playControls">'+fileAction('back','− 15 s','outline')+fileAction('forward','+ 15 s','outline')+
    '<select id="playSpeed" aria-label="Playback speed">'+[0.5,0.75,1,1.25,1.5,1.75,2].map(rate=>'<option '+(rate===1?'selected':'')+' value="'+rate+'">'+rate+'×</option>').join('')+'</select>'+
    (f.converted?'<span>Converted preview</span>':fileAction('convert','Convert for playback…','link'))+'</div><p class="playIssue" role="status" hidden></p>');
  within('#playSpeed').onchange=e=>player.playbackRate=Number(e.target.value);
  if(chapters.length){
    body.insertAdjacentHTML('beforeend','<section class="readerChapters"><div class="eyebrow">Chapters</div>'+chapters.map((c,i)=>fileAction('chapter','<span>'+esc(c.title||'Chapter '+(i+1))+'</span><time>'+timeLabel(c.start)+'</time>','','data-index="'+i+'"')).join('')+'</section>');
    let current=-1;
    player.ontimeupdate=()=>{
      const index=chapters.findLastIndex(c=>c.start<=player.currentTime);
      if(index!==current){
        within('.readerChapters .selected')?.classList.remove('selected');
        within('[data-file="chapter"][data-index="'+index+'"]')?.classList.add('selected');
        current=index;
      }
    };
  }
  player.src=f.url;
}
function filePrompt(title,body,actions) {
  pauseFile();
  viewer.innerHTML='<section class="readerPrompt"><h2>'+esc(title)+'</h2>'+body+'<p role="status" class="fileMessage"></p><footer>'+actions+'</footer></section>';
  within('footer button')?.focus();
}
function chooseExcerpt(f){
  const range=getSelection();
  const selection=range?.anchorNode&&within('#readerText')?.contains(range.anchorNode)&&within('#readerText').contains(range.focusNode)?range.toString():'';
  const remaining=40000-state.chat.files.reduce((sum,file)=>sum+file.text.length,0);
  if(remaining<1||state.chat.files.length>=12)return fileError('Remove a previous attachment first.');
  const source=selection.trim()?selection:f.text;
  filePrompt('Review attachment','<p>'+esc(f.name)+' · Saved as text in this chat. Future assistants can receive this filename and excerpt.</p>'+
    '<textarea aria-label="Reviewed excerpt" id="readerExcerpt" spellcheck="false" maxlength="'+remaining+'"></textarea><p id="readerCount"></p>'+
    (source.length>remaining?'<p>Only the first '+remaining.toLocaleString()+' characters fit. Select a shorter passage in the preview to use a different section.</p>':''),
    fileAction('cancel','Back','outline')+fileAction('commit','Attach to chat','primary'));
  const area=within('#readerExcerpt');
  area.value=source.slice(0,remaining).toWellFormed();
  area.oninput=()=>within('#readerCount').textContent=area.value.length.toLocaleString()+' of '+remaining.toLocaleString()+' available characters';
  area.oninput();
}
function proposeReaderBuild(){
  viewer.showModal();
  filePrompt('Build a reader in a separate copy?','<p>Codex will receive the research reply and work on a new copy of the Maxwell source. It can edit that copy and run tests. The original file stays private and the running app stays unchanged. Review the changes before installing them.</p>',
    fileAction('close','Cancel','outline')+fileAction('build','Build in copy','primary'));
}
async function runFileAction(button){
  const action=button.dataset.file;
  const f=fileItems[fileIndex];
  const player=within('audio,video');
  switch(action){
    case 'close':return closeFiles();
    case 'other':return openFiles();
    case 'cancel':return drawFiles();
    case 'choose':return drawFiles(Number(button.dataset.index));
    case 'plain':f.plain=!f.plain;return drawFiles();
    case 'source':f.source=!f.source;return drawFiles();
    case 'sheet':f.sheet=Number(button.dataset.index);return drawFiles();
    case 'ocr':{
      button.disabled=true;
      fileError('Reading text on this PC…');
      try{
        const data=await filesCall('ocr',{token:f.token});
        if(fileItems.includes(f)){Object.assign(f,data);if(fileItems[fileIndex]===f){drawFiles();fileError('Text read with OCR. Check it before attaching; OCR can misread words.',true);}}
      }catch(e){if(viewer.contains(button))button.disabled=false;throw e;}
      return;
    }
    case 'view':{
      button.disabled=true;
      try{await filesCall('view',{token:f.token});fileError('Opened in the Maxwell viewer.');}
      finally{button.disabled=false;}
      return;
    }
    case 'next':case 'prev':case 'page':{
      const n=action==='page'?Number(button.value):f.page+(action==='next'?1:-1);
      if(!Number.isInteger(n)||n<1||n>f.pages)return fileError('Choose a valid page.');
      if(n===f.page)return;
      button.disabled=true;
      try{
        const data=await filesCall('page',{token:f.token,page:n});
        if(fileItems[fileIndex]===f&&viewer.contains(button)){Object.assign(f,data);drawFiles();}
      }finally{button.disabled=false;}
      return;
    }
    case 'back':case 'forward':
      player.currentTime=Math.max(0,Math.min(player.duration||0,player.currentTime+(action==='back'?-15:15)));return;
    case 'chapter':player.currentTime=f.chapters[Number(button.dataset.index)].start;return;
    case 'convert':
      return filePrompt('Make a temporary playback copy?','<p>FFmpeg will convert this file on this PC. Large files can take up to an hour. The viewer removes the temporary copy when you close it. The original stays unchanged.</p>',
        fileAction('cancel','Back','outline')+fileAction('convertNow','Convert locally','primary'));
    case 'convertNow':{
      filePrompt('Converting locally','<p>Keep this window open until playback is ready.</p>',fileAction('close','Cancel conversion','outline'));
      try{f.url=await filesCall('convert',{token:f.token});f.converted=true;}
      catch{f.error='The local decoder could not convert this file within its playback limits.';}
      if(fileItems[fileIndex]===f)drawFiles();
      return;
    }
    case 'attach':return chooseExcerpt(f);
    case 'attachPicture':case 'attachPictures':{
      // Pictures join the chat's next message, checked again by Maxwell like pasted ones.
      const list=action==='attachPicture'?shownPictures(f).filter(p=>p.n===Number(button.dataset.index)):shownPictures(f);
      if(!list.length)return;
      button.disabled=true;
      try{
        const next=await call('imageAdd',{uuid:scopeId,items:list.map(p=>({data:p.data,name:f.name.replace(/\.[^.]+$/,'')+' · '+p.name}))});
        draw(next);
        fileError(list.length===1?'Picture '+list[0].n+' attached. Nothing has been sent.':list.length+' pictures attached. Nothing has been sent.',true);
      }finally{button.disabled=false;}
      return;
    }
    case 'commit':{
      button.disabled=true;
      try{
        const next=await call('readerSnapshot',{uuid:scopeId,token:f.token,text:within('#readerExcerpt').value});
        closeFiles();draw(next);say('Excerpt attached. Nothing has been sent.');
      }finally{button.disabled=false;}
      return;
    }
    case 'research':
      return filePrompt('Launch research for '+f.topic+'?','<p>Start a new Codex chat with web search. Only this request goes to Codex. The file, its name, local path and current conversation stay out of the request. This uses your Codex allowance.</p><pre>'+esc(f.prompt)+'</pre><p>After research you can request a build in a separate source copy.</p>',
        fileAction('cancel','Not now','outline')+fileAction('launch','Launch research','primary'));
    case 'launch':case 'build':{
      button.disabled=true;
      const request=filesCall(action==='build'?'build':'research',{token:f?.token,proof:state.chat.formatProof});
      closeFiles();
      // The reader starts a normal Codex chat. Its started/chatFinished
      // events already own the transcript, even if a different tab has focus.
      try{await request;}
      catch(e){say(e.message);}
      return;
    }
  }
}
viewer.addEventListener('click',e=>{
  const b=e.target.closest('[data-file]');
  if(b&&!b.disabled)runFileAction(b).catch(err=>fileError(err.message));
});
viewer.addEventListener('change',e=>{
  if(e.target.id==='readerPage'){e.target.dataset.file='page';runFileAction(e.target).catch(err=>fileError(err.message));delete e.target.dataset.file;}
});
document.addEventListener('dragover',e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault();});
document.addEventListener('drop',e=>{
  if(!e.dataTransfer.files.length)return;
  e.preventDefault();
  if(!viewer.open&&!document.querySelector('dialog[open]'))openFiles([...e.dataTransfer.files]);
});
return { openFiles, proposeReaderBuild };
})();
