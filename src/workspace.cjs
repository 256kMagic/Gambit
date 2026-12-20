'use strict';
const path=require('node:path');
const fs=require('node:fs');
const {createHash,randomUUID}=require('node:crypto');
const {current,providers,agents}=require('./core.cjs');
const files=require('./projects.cjs');
const catalog=require('./project-catalog.cjs');

function check(ok,message='Unknown project action.') {if(!ok)throw Error(message);}
const same=(a,b)=>a && b && (process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b);
const root=host=>host.db.prefs.projectRoot||host.projectRoot;
const sourceFor=(host,dir)=>host.db.links?.find(p=>same(p.dir,dir))?.source;
// Swarm runs outside a library project (0.46) belong to the chat's folder, or to no folder.
const storeRun=(run,folder)=>!!run.store&&(folder?same(run.folder,folder):!run.folder);

// Bind stored decisions to both the selected path and its directory identity.
// A different folder later mounted or created at the same path starts read-only.
const levels=['read','edit','full'];
function folderKey(folder){
  if(!folder||!path.isAbsolute(folder)||/^[\\/]{2}/.test(folder))return;
  try{
    const stat=fs.statSync(folder,{bigint:true});
    if(!stat.isDirectory())return;
    const file=path.resolve(folder);
    const name=process.platform==='win32'?file.toLowerCase():file;
    return createHash('sha256').update(JSON.stringify([name,String(stat.dev),String(stat.ino),String(stat.birthtimeNs)])).digest('hex');
  }catch{return;}
}
// API assistants read and edit through Nyquest Maxwell's project tools. They have no
// shell of their own, so Full access means Project edits for them.
function levelFor(db,chat){
  const key=folderKey(chat.folder),value=key&&chat.accessByFolder?.[key];
  const level=levels.includes(value)?value:'read';
  return agents.includes(chat.id)?level:db.prefs.apiProjectTools===false?'read':level==='full'?'edit':level;
}
function access(host){
  const db=host.db,chat=current(db),key=folderKey(chat.folder);
  const defaultValue=key&&db.projectAccess?.[key];
  return {accessLevel:levelFor(db,chat),projectAccessDefault:levels.includes(defaultValue)?defaultValue:null};
}
function setAccess(host,data){
  const db=host.db,chat=current(db);
  check(chat.folder,'Choose a local project first.');
  const legacy=data.level===undefined&&typeof data.allow==='boolean';
  check((legacy&&data.uuid===undefined||data.uuid===chat.uuid)&&
    (data.folder===undefined||data.folder===chat.folder),'Chat or folder changed. Review access again.');
  const level=legacy?(data.allow?'edit':'read'):data.level;
  check(levels.includes(level)&&
    (legacy?data.rememberProject===undefined&&data.applyProject===undefined:data.allow===undefined)&&
    [data.rememberProject,data.applyProject].every(v=>v===undefined||typeof v==='boolean'),'Choose a valid access level.');
  const key=folderKey(chat.folder);
  check(key,'The project folder is unavailable. Choose it again before changing access.');
  const targets=data.applyProject?db.threads.filter(t=>same(t.folder,chat.folder)&&folderKey(t.folder)===key):[chat];
  check(targets.every(t=>!host.jobs.has(t.uuid)&&!t.pending),'Wait for replies in this project before changing access for all its chats.');
  for(const target of targets)(target.accessByFolder??={})[key]=level;
  if(data.rememberProject===true)(db.projectAccess??={})[key]=level;
  if(data.rememberProject===false&&db.projectAccess)delete db.projectAccess[key];
}
// Copy a default when a new chat joins a project. Later default changes do
// not change existing chats, including an explicit read-only selection.
function inheritAccess(db,chat){
  if(!db.projectAccess||chat.turns.length||chat.accessByFolder||chat.formatResearch||chat.formatBuild)return;
  const key=folderKey(chat.folder),level=key&&db.projectAccess[key];
  if(levels.includes(level))chat.accessByFolder={[key]:level};
}
function summary(host) {
  const chat=current(host.db),dir=chat.projectDir;
  return dir?{name:path.basename(dir),dir,source:chat.folder,linked:!!sourceFor(host,dir)}:null;
}
function context(host) {
  const p=summary(host);
  check(p,'Choose a shared project first.');
  files.verifyProject(p.dir);
  const source=sourceFor(host,p.dir)||files.location(p.dir,'Source');
  check(same(source,p.source),'The project folder changed. Select the project again.');
  files.verifySource(source);
  return {...p,source,brief:files.readBrief(p.dir)};
}
function projects(host){
  const base=root(host);
  let items=[],error='',project;
  try {
    items=catalog.list(host);
  }catch(e){error=e.message;}
  try {if(summary(host))project=context(host);}
  catch(e){project={...summary(host),error:e.message};}
  return {root:base,items,project,error,report:catalog.index(host).report};
}
// Per-project memory (0.43): notes the user keeps for a folder, in the encrypted
// profile (not in the folder), keyed by the folder's identity like access levels.
const MEMORY_LIMIT=6000;
function memory(db,chat){
  const key=folderKey(chat.folder),saved=key&&db.projectMemory?.[key];
  return {key:key||'',text:saved?.text||'',updated:saved?.updated||0,name:chat.folder?path.basename(chat.folder):''};
}
function saveMemory(db,chat,text){
  const key=folderKey(chat.folder);
  check(key,'Choose a project folder first.');
  check(typeof text==='string'&&text.isWellFormed()&&!text.includes('\0'),'Use plain text for project memory.');
  const value=text.replace(/\r\n?/g,'\n').trim();
  check(value.length<=MEMORY_LIMIT,'Keep project memory under '+MEMORY_LIMIT.toLocaleString('en-US')+' characters.');
  db.projectMemory||={};
  if(value)db.projectMemory[key]={text:value,updated:Date.now()};
  else delete db.projectMemory[key];
  return memory(db,chat);
}
const memoryNote=m=>m.text?'Project memory for '+m.name+' (notes the user keeps for this folder)\n'+m.text+'\nEnd of project memory':'';
function shared(host,chat) {
  const remembered=memoryNote(memory(host.db,chat));
  if(remembered)chat={...chat,notes:[remembered,chat.notes].filter(Boolean).join('\n\n')};
  if(!chat.projectDir)return {chat};
  const p=context(host);
  // Read on each request. A changed brief must be reviewed again, even if
  // someone edited it in a text editor while a preview was open.
  const header='Shared project · '+p.name+(p.brief.trim()?'\nProject brief (reference)\n'+p.brief.trim()+'\nEnd of brief':'');
  const version=createHash('sha256').update(JSON.stringify([p.dir,p.source,header,chat.id])).digest('hex');
  return {chat:{...chat,notes:[header,chat.notes].filter(Boolean).join('\n\n')},
    project:p.name,version,review:version!==chat.projectSeen};
}
function activate(host,dir){
  const chat=current(host.db);
  const fresh=!chat.folder;
  files.verifyProject(dir);
  const source=sourceFor(host,dir)||files.location(dir,'Source');
  files.verifySource(source);
  chat.folder=source;
  chat.projectDir=dir;
  delete chat.projectSeen;
  if(fresh)inheritAccess(host.db,chat);
}
function detach(host) {
  const chat=current(host.db);
  delete chat.projectDir;delete chat.projectSeen;
  chat.folder='';
}
function runFor(host,data){
  const project=summary(host);
  const run=(host.db.swarms||[]).find(s=>s.uuid===data.runId && same(s.project,project?.dir));
  check(run,'Choose a run in the active project.');
  if(data.worker!==undefined)check(providers.includes(data.worker)&&run.workers.some(w=>w.id===data.worker),'Choose a participant in this run.');
  return run;
}
function location(host,data) {
  if(data.area==='library')return files.ensureRoot(root(host));
  if(!summary(host)&&(data.area==='run'||data.area==='worker')){
    const run=(host.db.swarms||[]).find(s=>s.uuid===data.runId&&storeRun(s,current(host.db).folder));
    check(run,'Choose a run from this chat\'s folder.');
    if(data.worker!==undefined)check(providers.includes(data.worker)&&run.workers.some(w=>w.id===data.worker),'Choose a participant in this run.');
    return files.location(run.project,data.area,data.runId,data.worker);
  }
  const p=summary(host);
  check(p,'Choose a project first.');
  files.verifyProject(p.dir);
  if(data.area==='Source')return context(host).source;
  if(data.area==='run'||data.area==='worker')runFor(host,data);
  return files.location(p.dir,data.area,data.runId,data.worker);
}
async function prepare(host,op,data) {
  const db=host.db,chat=current(db);
  switch(op) {
    case 'projectRoot':
      return { dir: data.reset===true?host.projectRoot:await host.dialog.directory() };
    case 'projectCreate': {
      check(typeof data.name==='string','Give your project a name.');
      const source=data.link===true?await host.dialog.directory():data.current===true?chat.folder:'';
      return { source };
    }
    case 'projectFiles': {
      const p=context(host);
      const paths=await host.dialog.files(data.source?p.source:p.dir);
      const selected=files.selectInputs(p.dir,p.source,paths);
      return { selected, paths: paths||[] };
    }
    default: return null;
  }
}
async function command(host,op,data,staged) {
  const db=host.db,chat=current(db);
  switch(op) {
    case 'projectRoot': {
      const dir=staged ? staged.dir : (data.reset===true?host.projectRoot:await host.dialog.directory());
      if(dir)db.prefs.projectRoot=files.ensureRoot(dir);
      break;
    }
    case 'projectCreate': {
      check(typeof data.name==='string','Give your project a name.');
      const source=staged ? staged.source : (data.link===true?await host.dialog.directory():data.current===true?chat.folder:'');
      if(data.link===true&&!source)break;
      if(data.current===true)check(source&&!chat.projectDir,'Choose a working folder first.');
      if(source)files.verifySource(source);
      const dir=files.createProject(files.ensureRoot(root(host)),data.name.trim());
      if(source)(db.links??=[]).push({dir,source});
      activate(host,dir);
      break;
    }
    case 'projectUse': catalog.open(host,data.dir,activate,true);break;
    case 'projectOpen': catalog.open(host,data.key,activate);break;
    case 'projectPin': catalog.pin(host,data.key);break;
    case 'projectLabel': catalog.label(host,data.key,data.label);break;
    case 'projectVisited': {
      const p=catalog.picked(host,data.key);
      check(p.web,'Choose an imported browser project.');
      catalog.remember(host,p);
      break;
    }
    case 'projectImport': await catalog.collect(host);break;
    case 'projectDetach':detach(host);break;
    case 'projectFiles':{
      const p=context(host);
      const paths=staged ? staged.paths : await host.dialog.files(data.source?p.source:p.dir);
      const selected=staged ? staged.selected : files.selectInputs(p.dir,p.source,paths);
      if(!selected.length)break;
      const names=new Set(selected.map(f=>f.name.toLowerCase()));
      const updated=[...chat.files.filter(f=>!names.has(f.name.toLowerCase())),...selected.map((f,i)=>({...f,at:Date.now(),uuid:randomUUID(),...(paths[i]&&{sourcePath:path.resolve(paths[i])})}))];
      check(updated.length<=12&&updated.reduce((n,f)=>n+f.text.length,0)<=40000,'Attach up to 12 snapshots totaling 40,000 characters.');
      chat.files=updated;
      break;
    }
    case 'projectSave':{
      const p=context(host);
      check(data.dir===p.dir&&typeof data.previous==='string'&&typeof data.text==='string','Refresh the project brief.');
      files.saveBrief(p.dir,data.text,data.previous);
      break;
    }
    case 'swarmPublish': {
      const run=runFor(host,data),worker=run.workers.find(w=>w.id===data.worker);
      check(worker?.status==='done'&&!worker.reportError&&!!worker.reportHash&&!worker.published,'Choose a completed task that has not been published.');
      worker.published=files.publish(run.project,run.uuid,worker.id,worker.reportHash);
      break;
    }
    default: throw Error('Unknown project action.');
  }
}
// A displayed project name can differ from the directory the CLI receives.
// Check a single entry, including hidden files. An unreadable folder is unknown.
function folderEmpty(folder){
  if(!folder||!path.isAbsolute(folder)||/^[\\/]{2}/.test(folder))return;
  try{
    const dir=fs.opendirSync(folder,{bufferSize:1});
    try{return dir.readSync()===null;}finally{dir.closeSync();}
  }catch{return;}
}
function view(host){
  const project=summary(host);
  const {folder,id}=current(host.db);
  const swarms=(host.db.swarms||[]).filter(run=>project?same(run.project,project.dir):storeRun(run,folder));
  const projectChatCount=folder?host.db.threads.filter(t=>same(t.folder,folder)).length:0;
  return {project,projectRoot:root(host),swarms,quickProjects:catalog.quick(host),projectChatCount,
    folderEmpty:folderEmpty(folder)};
}
module.exports={root,projects,location,context,shared,view,prepare,command,detach,access,levelFor,setAccess,inheritAccess,folderKey,memory,saveMemory,MEMORY_LIMIT};
