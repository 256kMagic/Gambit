'use strict';
const {createHash}=require('node:crypto');
const path=require('node:path');
const {current,labels}=require('./core.cjs');
const {folderKey}=require('./workspace.cjs');

// Only the user can supply a CCU reading. The browser bridge reports tool
// calls, not the user's tier or the cost of a running GPU.
const openTool='open_colab_browser_connection';
const drive='https://colab.research.google.com/drive/';
const validId=/^[A-Za-z0-9_-]{10,200}$/;
// Library projects can point at the same source. Bind both directories,
// including their filesystem identities. Scratch chats never share a key.
function scope(chat={}){
  const folder=folderKey(chat.folder);
  const library=chat.projectDir&&folderKey(chat.projectDir);
  const hasFolder=!!folder&&(!chat.projectDir||!!library);
  const identity=hasFolder?['folder',library||'',folder]:['chat',chat.uuid,chat.projectDir,chat.folder];
  return {key:createHash('sha256').update(JSON.stringify(identity)).digest('hex'),hasFolder};
}
function projectKey(chat){return scope(chat).key;}
function target(host,chat=host.db.threads?.length?current(host.db):undefined){
  const {key,hasFolder}=scope(chat);
  const saved=hasFolder&&host.db.colab?.projects?.[key];
  const notebookId=saved&&validId.test(saved.notebookId)?saved.notebookId:'';
  return {key,notebookId,linked:!!notebookId,hasFolder,label:notebookId?saved.label||'':'',
    url:notebookId?drive+notebookId:''};
}
function setProject(host,{uuid,folder,key,url,label=''}){
  const chat=current(host.db),project=target(host,chat);
  if(uuid!==chat.uuid||folder!==chat.folder||(key!==undefined&&key!==project.key))
    throw Error('Chat or project changed. Reopen Colab for this project.');
  if(!project.hasFolder)throw Error('Choose an available project folder before saving a Colab notebook.');
  const bridge=host.extensions.sessions.get('gambit-colab');
  if(bridge?.client.connected&&bridge.projectKey===project.key)
    throw Error('Disconnect this project’s Colab server before changing its notebook.');
  if(typeof url!=='string'||url.length>4096)throw Error('Enter a Colab notebook link or clear it.');
  if(typeof label!=='string'||label.length>100||/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(label))
    throw Error('Use a notebook label of at most 100 characters on one line.');
  // Accept a Drive sharing URL, never a bridge URL. Only the Drive ID and
  // display label enter the encrypted profile. Discard query and fragment.
  const raw=url.trim();
  let decoded;
  try{decoded=decodeURIComponent(raw);}catch{throw Error('Check the Colab notebook link.');}
  if(/mcpProxy(?:Token|Port)/i.test(decoded+label))
    throw Error('Use a saved Colab Drive link without private connection data.');
  const notebookId=raw.split(/[?#]/,1)[0].slice(drive.length).replace(/\/$/,'');
  if(raw&&(!raw.startsWith(drive)||!validId.test(notebookId)||/[\s\\]/.test(raw)))
    throw Error('Use a saved notebook link starting with '+drive);
  const previous=host.db.colab||{},projects={...previous.projects};
  if(raw)projects[project.key]={notebookId,label:label.trim()};
  else delete projects[project.key];
  host.db.colab={...previous,projects};
}
function localDay(now){
  const t=new Date(now);
  return [t.getFullYear(),t.getMonth()+1,t.getDate()].join('-');
}
// Phase B guardrails (0.49). Colab reports no runtime state or burn rate, so
// these use what Nyquest Maxwell sees: when cells were run, and a CU/hr rate
// the user copies from Colab's Resources panel. The estimate is shown beside
// the manual balance and never replaces it.
const TIERS=['CPU','T4','L4','A100','TPU'];
const IDLE_DEFAULT=15;
const idleMinutes=data=>data.idle===undefined?IDLE_DEFAULT:data.idle;
function owner(host,client){
  const o=client?.owner;
  if(!o)return null;
  const chat=host.db.threads?.find(t=>t.uuid===o.uuid);
  return {project:o.folder?path.basename(o.folder):'Scratchpad chat',assistant:labels[o.id]||o.id||'',
    chat:chat?String(chat.title||'').slice(0,80):'',connectedAt:o.connectedAt||null};
}
function status(host,now=Date.now()){
  const data=host.db.colab||{}, today=data.day===localDay(now);
  const calls=today?data.calls||0:0, connections=today?data.connections||0:0, runs=today?data.runs||0:0;
  const {limit=null,allowance=null,remaining=null,observedAt=null}=data;
  const ratio=limit?100*calls/limit:null;
  const used=allowance&&remaining!==null?Math.max(0,100*(1-remaining/allowance)):null;
  const stale=!!observedAt&&(now-observedAt>=86400000||observedAt>now);
  const threshold=host.db.prefs.threshold;
  const warning=(ratio!==null&&ratio>=threshold)||(used!==null&&used>=threshold)||remaining===0;
  const client=host.extensions.sessions.get('gambit-colab');
  const project=target(host),counts=today&&data.byProject?.[project.key];
  const running=!!client?.client.connected;
  const otherProject=running&&client.projectKey!==project.key;
  const connected=running&&!otherProject&&(client.notebookId||'')===project.notebookId;
  const idle=idleMinutes(data),lastRunAt=data.lastRunAt||null,runtimeSince=data.runtimeSince||null;
  const idleFor=lastRunAt?Math.max(0,now-lastRunAt):0;
  const {tier='',rate=null,runLimit=null}=data;
  // Low balance: at or past the warning threshold, at zero, or under one hour at the entered rate.
  const low=remaining!==null&&((used!==null&&used>=threshold)||remaining===0||(rate!==null&&remaining<rate));
  const paid=!!tier&&tier!=='CPU';
  const confirmed=!!data.lowConfirmed&&data.lowConfirmed.day===localDay(now)&&data.lowConfirmed.remaining===remaining;
  return {installed:!!host.colabExe,connected,otherProject,owner:running?owner(host,client):null,
    runs,runLimit,runCapped:runLimit!==null&&runs>=runLimit,
    idle,lastRunAt,runtimeSince,idleFor,idleDue:!!(idle&&lastRunAt&&idleFor>=idle*60000),
    tier,rate,estimate:rate!==null&&runtimeSince?Math.round(rate*Math.max(0,now-runtimeSince)/36e3)/100:null,
    low,needsConfirm:low&&paid&&!confirmed,
    project:{...project,calls:counts?.calls||0,runs:counts?.runs||0,connections:counts?.connections||0},
    ready:connected&&!client.dirty&&!client.client.toolsChanged&&client.items.tools.some(t=>t.name!==openTool),
    calls,connections,limit,allowance,remaining,observedAt,stale,ratio,used,warning,
    capped:limit!==null&&calls>=limit};
}
function settings(db,{limit,allowance,remaining,confirmReading=false,runLimit=null,idle=IDLE_DEFAULT,tier='',rate=null},now=Date.now()){
  if(runLimit!==null&&(!Number.isSafeInteger(runLimit)||runLimit<1||runLimit>100000))
    throw Error('Enter a whole number of daily cell runs or leave the cap blank.');
  if(idle!==0&&(!Number.isSafeInteger(idle)||idle<5||idle>120))
    throw Error('Choose an idle reminder from 5 to 120 minutes, or turn it off.');
  if(tier!==''&&!TIERS.includes(tier))throw Error('Choose a runtime type from the list.');
  if(rate!==null&&(!Number.isFinite(rate)||rate<=0||rate>1000))
    throw Error('Enter a positive CU/hr rate or leave it blank.');
  if(limit!==null&&(!Number.isSafeInteger(limit)||limit<1||limit>1000000))
    throw Error('Enter a whole number of daily tool calls or leave the cap blank.');
  if(allowance!==null&&(!Number.isFinite(allowance)||allowance<=0||allowance>10000000))
    throw Error('Enter a positive compute unit allowance or leave it blank.');
  if(remaining!==null&&(!Number.isFinite(remaining)||remaining<0||remaining>10000000))
    throw Error('Enter a non-negative balance or leave it blank.');
  const previous=db.colab||{};
  const observedAt=remaining===null?null:
    (confirmReading===true||remaining!==previous.remaining)?now:previous.observedAt;
  db.colab={...previous,limit,allowance,remaining,observedAt,runLimit,idle,tier,rate};
}
// The user ran a low-balance check in Colab and allows paid-runtime cells
// for the rest of the day at this reading. A new reading asks again.
function confirmLow(db,now=Date.now()){
  const data=db.colab||{};
  if(data.remaining===null||data.remaining===undefined)throw Error('Enter the balance shown in Colab first.');
  db.colab={...data,lowConfirmed:{day:localDay(now),remaining:data.remaining}};
}
// The user released the hosted runtime in Colab: stop the reminder and the estimate.
function released(db){
  const data=db.colab||{};
  db.colab={...data,lastRunAt:null,runtimeSince:null,remindedAt:null};
}
// Called once a minute. Returns a reminder to show when a runtime has had no
// cell for the idle window, once per idle stretch, or null.
function remind(host,now=Date.now()){
  const data=host.db.colab;
  const idle=data&&idleMinutes(data);
  if(!idle||!data.lastRunAt||data.remindedAt===data.lastRunAt||now-data.lastRunAt<idle*60000)return null;
  host.db.colab={...data,remindedAt:data.lastRunAt};
  try{host.save();}catch{host.db.colab=data;return null;}
  const minutes=Math.floor((now-data.lastRunAt)/60000);
  host.push?.('colabUsage',status(host,now));
  return {minutes,lastRunAt:data.lastRunAt};
}
// Reserve one call synchronously before dispatch, across all chats, to
// prevent simultaneous approvals spending the same last slot. Failed or
// timed-out operations may have run remotely and count as attempts.
function reserve(host,name,now=Date.now(),key){
  const snapshot=status(host,now);
  const opening=name===openTool;
  if(!opening&&snapshot.capped)throw Error('Colab daily tool cap reached. Review Colab usage or wait until local midnight.');
  const running=name==='run_code_cell';
  if(running&&snapshot.runCapped)throw Error('Colab daily cell-run cap reached. Review Colab usage or wait until local midnight.');
  if(running&&snapshot.needsConfirm)
    throw Error('Your Colab balance is low for a '+snapshot.tier+' runtime. Check it in Colab, then confirm in Colab usage and limits to keep running cells today.');
  if(host.lock&&!host.extensions.controller)throw Error('Nyquest Maxwell is saving another change. No Colab call was sent.');
  const previous=host.db.colab;
  // A background approval belongs to its originating project even after
  // switching tabs. Reserve both counters in one synchronous profile save.
  key??=snapshot.project.key;
  if(!/^[a-f0-9]{64}$/.test(key))throw Error('Invalid Colab project.');
  const day=localDay(now),byProject=previous?.day===day?previous.byProject:{};
  const counts=byProject?.[key];
  const next={calls:(counts?.calls||0)+Number(!opening),runs:(counts?.runs||0)+Number(name==='run_code_cell'),
    connections:(counts?.connections||0)+Number(opening)};
  host.db.colab={...previous,day,byProject:{...byProject,[key]:next},calls:snapshot.calls+Number(!opening),
    connections:snapshot.connections+Number(opening),runs:snapshot.runs+Number(running),
    ...(running&&{lastRunAt:now,runtimeSince:previous?.runtimeSince||now})};
  try {host.save();}
  catch(e){if(previous)host.db.colab=previous;else delete host.db.colab;throw e;}
  host.push?.('colabUsage',status(host,now));
}
module.exports={status,settings,reserve,projectKey,target,setProject,confirmLow,released,remind,TIERS,IDLE_DEFAULT};
