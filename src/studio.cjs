'use strict';
// API generation is separate from the website account. Both produce verified
// on-disk references. Their media bytes are never included in chat handoffs.
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID,createHash}=require('node:crypto');
const {current}=require('./core.cjs');
const {models,generate}=require('./media.cjs');
const remaining = 31*86400000;
const formats={png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', webp:'image/webp', mp3:'audio/mpeg', wav:'audio/wav', mp4:'video/mp4'};
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
function check(ok, message='Invalid media request.') {if(!ok)throw Error(message);}
const keyFor = host=>host.db.secrets.google || process.env.GEMINI_API_KEY;
function mediaStatus(host) {
  const db=host.db, today=new Date().setHours(0,0,0,0);
  const used=db.usage.filter(x=>x.id==='google' && x.at>=today && x.at<=Date.now()).length;
  const budget=db.prefs.mediaBudget||10;
  return {models,used,budget,warning:used*100>=budget*db.prefs.threshold,
    saved:!!db.secrets.google,available:!!keyFor(host),folder:host.mediaDir};
}
function settings(host,{key='',remove,budget}) {
  check(typeof key==='string' && !/[^\x21-\x7e]/.test(key.trim()) && key.length<=512,'Check the API key.');
  check(Number.isInteger(budget)&&budget>=1&&budget<=1000000,'Enter a whole number between 1 and 1,000,000.');
  if(remove)delete host.db.secrets.google;
  else if(key.trim())host.db.secrets.google=key.trim();
  host.db.prefs.mediaBudget=budget;
}
function verifyFolder(dir) {
  const stat=fs.lstatSync(dir);
  check(stat.isDirectory()&&!stat.isSymbolicLink(),'Check your Maxwell downloads folder.');
}
function localAsset(host,index) {
  const asset=current(host.db).turns[index]?.asset;
  if(Number.isSafeInteger(index)&&index>=0&&asset?.web===true)
    return require('./web-assets.cjs').localAsset(host,asset);
  check(Number.isSafeInteger(index)&&index>=0&&asset&&/^Gambit-[a-z]+-[0-9a-f-]{36}\.(png|jpe?g|webp|mp3|wav|mp4)$/.test(asset.name),'This turn has no media.');
  verifyFolder(host.mediaDir);
  const file=path.join(host.mediaDir,asset.name);
  const stat=fs.lstatSync(file,{throwIfNoEntry:false});
  check(stat?.isFile()&&!stat.isSymbolicLink()&&stat.size<=64*1024*1024,'The file has moved or is unavailable.');
  const bytes=fs.readFileSync(file);
  check(hash(bytes)===asset.hash,'This file changed outside Maxwell. Check it in Downloads.');
  return {file,bytes,mime:formats[path.extname(file).slice(1)]};
}
async function make(host,{model,prompt,duration,aspectRatio,uuid}) {
  const chat=current(host.db);
  check(uuid===chat.uuid,'The selected conversation changed. Reopen Create.');
  const selected=models.find(entry=>entry.id===model);
  check(selected,'Choose a Google model.');
  const {kind}=selected;
  check(typeof prompt==='string'&&prompt.trim()&&prompt.length<=8000&&!prompt.includes('\0'),'Describe what to generate in up to 8,000 characters.');
  check(kind!=='video'||(Number.isInteger(duration)&&duration>=3&&duration<=15&&['16:9','9:16'].includes(aspectRatio)),'Choose video length and orientation.');
  const key=keyFor(host);
  check(key,'Set a Gemini API key in Create first.');
  fs.mkdirSync(host.mediaDir,{recursive:true});
  verifyFolder(host.mediaDir);
  const controller=new AbortController();
  const timeout=AbortSignal.timeout(6*60*1000);
  const signal=AbortSignal.any([controller.signal,timeout]);
  const at=Date.now(),entry={id:'google',request:randomUUID(),at,state:'pending',model};
  const previous=host.db.usage;
  host.db.usage=[...previous.filter(event=>event.at>=at-remaining),entry];
  try { host.save(); } catch(error) { host.db.usage=previous;throw error; }
  host.active=controller;
  let error;
  try {
    const {bytes,ext}=await (host.mediaGenerate||generate)({model,prompt:prompt.trim(),key,signal,...(kind==='video'?{duration,aspectRatio}:{})});
    signal.throwIfAborted();
    check(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=64*1024*1024&&Object.hasOwn(formats,ext)&&
      formats[ext].startsWith((kind==='music'?'audio':kind)+'/'),'Unexpected media type or size.');
    const name='Gambit-'+kind+'-'+entry.request+'.'+ext;
    fs.writeFileSync(path.join(host.mediaDir,name),bytes,{flag:'wx',flush:true});
    chat.turns.push({id:'google',model,at,question:prompt.trim(),
      answer:'Generated '+(kind==='music'?'music':kind==='video'?duration+'s video ('+aspectRatio+')':'an image')+' with '+selected.label+'. Saved locally as '+name+'.',
      asset:{name,kind,hash:hash(bytes)}});
    if(chat.title==='New chat')chat.title=prompt.trim().replace(/\s+/g,' ').slice(0,65);
    chat.updated=Date.now();
    entry.state='ok';
  } catch(e) {
    entry.state='failed';
    error=signal.aborted ? Error((timeout.aborted?'Timed out':'Stopped')+'. Check Google usage before retrying.') : e;
  } finally {
    // Usage → Diagnostics keeps the outcome and Google's HTTP status, never the prompt or key (0.80.1).
    host.diagnostics?.record({provider:'google',kind:'media',model,durationMs:Date.now()-at,
      outcome:entry.state==='ok'?'ok':signal.aborted&&!timeout.aborted?'aborted':'error',
      ...(Number.isInteger(error?.status)&&{httpStatus:error.status}),
      ...(error&&{code:signal.aborted?(timeout.aborted?'TIMEOUT':'ABORTED'):error.status===429?'RATE_LIMIT':error.status===401||error.status===403?'AUTH':'MEDIA_FAILED'})});
    host.active=null;
    host.save();
  }
  if(error)throw error;
  return host.view();
}
// A picture from an API assistant's image tool (0.55): saved in Downloads like Create's media.
function saveImage(host,{data,mime},request){
  const ext={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[mime];
  check(ext&&typeof data==='string'&&/^[A-Za-z0-9+/]+={0,2}$/.test(data),'The picture could not be saved.');
  const bytes=Buffer.from(data,'base64');
  check(bytes.length>0&&bytes.length<=64*1024*1024&&require('./api.cjs').imageType(bytes)===mime,'The picture could not be saved.');
  check(/^[0-9a-f-]{36}$/.test(request),'The picture could not be saved.');
  fs.mkdirSync(host.mediaDir,{recursive:true});
  verifyFolder(host.mediaDir);
  const name='Gambit-image-'+request+'.'+ext;
  fs.writeFileSync(path.join(host.mediaDir,name),bytes,{flag:'wx',flush:true});
  return {name,kind:'image',hash:hash(bytes)};
}
module.exports={mediaStatus,settings,localAsset,make,saveImage};
