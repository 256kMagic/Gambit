'use strict';
// One interactive Gemini generation. The page never chooses the chat, folder,
// filename, billing mode or script. Downloads belong to one short-lived view.
const path=require('node:path');
const fs=require('node:fs');
const os=require('node:os');
const {current}=require('./core.cjs');
const assets=require('./web-assets.cjs');
const {formats,maxBytes}=assets;

function extensions(kind) {
  const prefix=(kind==='music'?'audio':kind)+'/';
  return Object.keys(formats).filter(ext=>formats[ext][0].startsWith(prefix));
}
function downloadInfo(item,kind) {
  const mime=item.getMimeType().toLowerCase().split(';')[0].trim();
  const suffix=path.extname(item.getFilename()).slice(1).toLowerCase();
  const ext=extensions(kind).find(id=>(!suffix||id===suffix)&&formats[id].includes(mime));
  if(!ext || item.getTotalBytes()>maxBytes)return null;
  return {ext,mime};
}
function readResult(file){
  if(!path.isAbsolute(file)||/^[\\/]{2}/.test(file))throw Error('Choose a local media file.');
  const stat=fs.lstatSync(file);
  if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1||!stat.size||stat.size>maxBytes)
    throw Error('Choose a regular media file up to 64 MiB.');
  const fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
  try{
    const actual=fs.fstatSync(fd);
    if(stat.ino!==actual.ino||stat.dev!==actual.dev||stat.size!==actual.size||!actual.isFile())throw Error('The selected file changed.');
    const data=Buffer.allocUnsafe(stat.size);
    for(let i=0;i<data.length;){
      const n=fs.readSync(fd,data,i,data.length-i,i);
      if(!n)throw Error('The download is incomplete.');
      i+=n;
    }
    return data;
  } finally{fs.closeSync(fd);}
}
function removeStage(folder){
  // Never recursively remove a path or follow a link left in the staging area.
  if(!folder||path.dirname(folder)!==path.resolve(os.tmpdir())||!/^gambit-export-[\w-]{6}$/.test(path.basename(folder)))return;
  try{
    if(!fs.lstatSync(folder).isDirectory())return;
    for(const name of ['output.part','output.part.crdownload']){
      const file=path.join(folder,name);
      if(fs.lstatSync(file,{throwIfNoEntry:false})?.isFile())fs.unlinkSync(file);
    }
    fs.rmdirSync(folder);
  }catch{/* Chromium may still hold a cancelled file. Leave unfamiliar files alone. */}
}
// Only explicit /animate and /film commands can send a previously saved image.
// The renderer supplies a turn index and checksum, never a path or file data.
function animationSource(host,chat,options){
  const hasRef='referenceIndex' in options||'referenceHash' in options;
  const film=options.film===true;
  const pattern=film ? /^\/film\s+([\s\S]+)$/i : /^\/animate(?:\s+([\s\S]+))?$/i;
  const command=options.fromChat===true && pattern.exec(chat.draft?.trim()||'');
  if(!film && !hasRef && (!command || options.recover===true))return;
  if(film && (options.recover || !command || !chat.projectDir || command[1].trim()!==options.prompt ||
      (options.automatic!==true && typeof options.auto!=='boolean')))
    throw Error('Review the original /film request in its project chat.');
  if(options.recover===true||!command?.[1]?.trim()||options.kind!=='video'||chat.uuid!==options.uuid||
    (options.automatic===true&&(command[1].trim()!==options.prompt?.trim()||chat.files?.length)))
    throw Error('Review the original '+(film?'/film':'/animate')+' request before sending an image.');
  const index=chat.turns.findLastIndex(turn=>turn.asset?.web===true && turn.asset.kind==='image');
  const asset=chat.turns[index]?.asset;
  if(index<0||chat.turns[index].id!=='google'||index!==options.referenceIndex||options.referenceHash!==asset.hash||
     (chat.projectDir??'')!==asset.projectDir)throw Error('The reference image changed. Select its original project and review the prompt.');
  const {bytes,mime}=assets.localAsset(host,asset);
  if(bytes.length>20*1024*1024)throw Error('The image is larger than 20 MiB.');
  return {bytes,mime};
}
function setPreference(host,options){
  if(options.recover!==true && options.automatic!==true && typeof options.auto==='boolean' && host.db.prefs.autoWebMedia!==options.auto){
    const previous=host.db.prefs.autoWebMedia;
    host.db.prefs.autoWebMedia=options.auto;
    try{host.save();}catch(e){host.db.prefs.autoWebMedia=previous;throw e;}
  }
}
async function generate(host,options){
  if(host.active||host.lock||host.webJob)throw Error('Finish the current task first.');
  if(!host.mountGemini)throw Error('The embedded browser is unavailable.');
  const chat=current(host.db);
  const recover=options.recover===true;
  if(recover && options.automatic===true)throw Error('Select the existing Gemini result to retrieve it.');
  if(options.automatic===true && host.db.prefs.autoWebMedia!==true)throw Error('Review the Gemini request first.');
  if(options.fromChat===true && (!chat.draft || options.draft!==chat.draft))throw Error('The chat draft changed. Review it again.');
  if(options.fromChat===true && /^\/film\b/i.test(chat.draft.trim()) && options.film!==true)
    throw Error('Review the complete /film request before continuing.');
  const reference=animationSource(host,chat,options);
  const controller=new AbortController();
  // One lock and stop control cover both web pages and all local work.
  host.active=controller;
  try{
    if(options.film===true){
      const job={abort:()=>controller.abort(),async action(){throw Error('Wait for the browser step.');}};
      host.webJob=job;
      await require('./film-job.cjs').runFilm(host,options,{
        signal:controller.signal,
        start:()=>setPreference(host,options),
        request:ticket=>requestMedia(host,options,controller,ticket,ticket.kind==='video'?reference:undefined)
      });
    }else{
      const ticket=assets.prepare(host,options);
      setPreference(host,options);
      await requestMedia(host,options,controller,ticket,reference);
    }
  }finally{
    host.active=null;
    delete host.webJob;
  }
  return host.view();
}
async function requestMedia(host,options,controller,ticket,reference){
  const {kind,prompt}=ticket;
  const chat=current(host.db),recover=options.recover===true;
  const parentJob=host.webJob;
  const automation=new AbortController();
  const finished=Promise.withResolvers();
  const signal=AbortSignal.any([controller.signal,automation.signal]);
  let view, armed=recover, settled=false, manual=false, picking=false, download, temp, timer;
  const state={step:'open',message:'Opening Gemini…',host:'',submitted:false,manual:false,folder:ticket.folder};
  if(options.film===true)Object.assign(state,{filmStep:kind,prompt});
  function update(change){
    if(settled)return;
    Object.assign(state,change);
    host.push?.('webMedia',{...state});
  }
  function end(error,turn){
    if(settled)return;
    settled=true;
    if(error)finished.reject(error);else finished.resolve(turn);
  }
  function assist(message){
    if(settled||download)return;
    automation.abort();
    manual=true;
    armed=true;
    update({step:'help',manual:true,message});
  }
  function save(result){
    if(settled)return;
    const before=chat.draft;
    try{
      if(options.fromChat===true && chat.draft===options.draft)chat.draft='';
      const turn=assets.commit(host,ticket,result);
      end(null,turn);
    }catch(e){
      chat.draft=before;
      assist(e.code?'Nyquest Maxwell could not save this file. Check the folder and available space.':e.message);
    }
  }
  function failedDownload(){
    assist('The download did not finish. Choose Download on the result again or import the saved file.');
  }
  function receive(item){
    if(!armed||settled||download||picking)return false;
    const info=downloadInfo(item,kind);
    if(!info){
      assist('Choose a matching '+(kind==='music'?'audio':kind)+' download up to 64 MiB.');
      return false;
    }
    let dir;
    try{
      dir=temp=fs.mkdtempSync(path.join(os.tmpdir(),'gambit-export-'));
      const target=path.join(dir,'output.part');
      item.setSavePath(target);
      download=item;
      automation.abort();
      item.on('updated',()=>{
        if(settled||item.getReceivedBytes()>maxBytes||item.getTotalBytes()>maxBytes)item.cancel();
      });
      item.once('done',(_event,status)=>{
        download=null;temp=null;
        try{
          if(settled)return;
          if(status!=='completed'||item.getReceivedBytes()>maxBytes)return failedDownload();
          save({...info,bytes:readResult(target)});
        }catch{failedDownload();}
        finally{removeStage(dir);}
      });
      update({step:'save',message:'Checking the download and saving it to your chat…'});
      return true;
    }catch{
      download=null;
      removeStage(dir);
      assist('Nyquest Maxwell could not start the download. Check your temporary folder or import the result.');
      return false;
    }
  }
  async function action(op){
    if(settled||!view||download||picking)throw Error('Wait for the current step to finish.');
    if(op==='takeover'){
      assist(recover?'Open the original Gemini conversation and click Download on the result. No new prompt is needed.':
        state.submitted?'Use Download on the result. Check Gemini before sending anything again.':
        'You have control. Submit the prompt in Gemini, then click Download on its result.');
    }else if(op==='external' && manual){
      await view.external();
    }else if(op==='import' && manual){
      picking=true;
      try{
        const file=await view.pick(extensions(kind));
        if(!file||settled)return;
        const ext=path.extname(file).slice(1).toLowerCase();
        if(!extensions(kind).includes(ext))throw Error('Choose the requested type of media.');
        save({bytes:readResult(file),ext,mime:formats[ext][0],imported:true});
      }catch(e){assist(e.code?'Unable to open the selected result.':e.message);}
      finally{picking=false;}
    }else throw Error('This browser action is unavailable.');
  }
  function abort(){if(!settled)controller.abort();}
  function page(hostname,error){
    if(settled)return;
    if(hostname!==state.host)update({host:hostname});
    if(error&&!manual&&!download)assist(error+' You can take over or import an existing result.');
  }
  const job={abort,action,page,recover,download:receive,armed:()=>armed&&!settled&&!picking&&!download,
    blocked:reason=>assist('This export came from an unsupported location'+(reason?' ('+reason+')':'')+'. Use Import file to select a saved result.')};
  controller.signal.throwIfAborted();
  const stopped=()=>end(Error('Nyquest Maxwell stopped. If the request was submitted, check Gemini before trying again.'));
  controller.signal.addEventListener('abort',stopped,{once:true});
  host.webJob=job;
  try{
    view=host.mountGemini(kind,job);
    update({});
    timer=setTimeout(()=>end(Error('Nyquest Maxwell timed out. Check your Gemini history before trying again.')),12*60*1000);
    const run=async()=>{
      await view.load();
      signal.throwIfAborted();
      const {runPage,recoverPage}=require('./gemini-page.cjs');
      const match=kind==='image'&&view.imageReady?{imageReady:view.imageReady}:
        kind!=='image'&&view.mediaReady?{mediaReady:view.mediaReady}:{};
      if(recover){
        update({step:'create',message:'Open the Gemini chat with the original result. Nyquest Maxwell will check the prompt and download the match.'});
        await recoverPage(view.web,{kind,prompt,signal,...match,
          status(message){if(!signal.aborted&&!download)update({message,step:'create'});}
        });
      }else await runPage(view.web,{kind,prompt,signal,...match,...(reference&&{reference}),
        status(message){if(!signal.aborted&&!download)update({message,step:state.submitted?'create':'open'});},
        ready(){
          signal.throwIfAborted();
          if(armed||settled)throw Error('The request is already running.');
          armed=true;
          update({submitted:true,step:'create',message:'Waiting for Gemini to create your '+kind+'…'});
        }});
      // The download can start asynchronously, after the page click returns.
      if(!signal.aborted&&!download&&!settled)update({step:'download'});
    };
    run().catch(e=>{
      if(signal.aborted||settled||download)return;
      // Do not expose raw Chromium errors, URLs, query strings or site text.
      const detail=e?.name==='GeminiPageError'?e.message:'Automatic control paused. Check the Gemini page or import a saved result.';
      assist(detail);
    });
    return await finished.promise;
  }finally{
    settled=true;
    controller.signal.removeEventListener('abort',stopped);
    clearTimeout(timer);
    automation.abort();
    if(download){try{download.cancel();}catch{}}
    if(temp)removeStage(temp);
    // A committed file and turn remain a success even if Chromium already
    // disposed the window. Never invite a repeat generation for a cleanup error.
    try{view?.close();}catch{/* The native view may already be gone. */}
    if(parentJob)host.webJob=parentJob;
    else delete host.webJob;
  }
}
module.exports={generate,downloadInfo};
