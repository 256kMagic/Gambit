'use strict';
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {randomUUID}=require('node:crypto');
const files=require('./projects.cjs');
const {agents,thread,current}=require('./core.cjs');
const web=require('./project-pages.cjs');

const fold=s=>process.platform==='win32'?s.toLowerCase():s;
const same=(a,b)=>!!(a&&b&&fold(a)===fold(b));
const root=host=>host.db.prefs.projectRoot||host.projectRoot;
const within=(base,p)=>same(base,p)||fold(p).startsWith(fold(base)+path.sep);
const cap=3000;
function index(host,create=false){
  const dir=root(host);
  const existing=host.db.projectIndexes?.find(x=>same(x.root,dir));
  if(existing)return existing;
  const item={root:dir,refs:[],pins:[],recent:[]};
  if(create)(host.db.projectIndexes??=[]).push(item);
  return item;
}
function looksLikeProject(folder,host){
  if(typeof folder!=='string'||!path.isAbsolute(folder)||/^[\\/]{2}/.test(folder)||
    folder.length>2048||folder.split(/[\\/]/).some(x=>x==='..'||x==='.'))return false;
  const p=path.resolve(folder);
  if(same(p,path.parse(p).root)||same(p,os.homedir())||same(p,os.tmpdir())||
    within(host.dir,p)||within(root(host),p)||within(p,root(host))||
    /(?:^|[\\/])(?:node_modules|\.git|\.ssh|\.aws|\.gnupg|\.codex|\.claude|\.gemini|\.nyquest|\.venv|\.cache|\.trash|\$Recycle\.Bin|System Volume Information)(?:[\\/]|$)/i.test(p))return false;
  if(process.platform==='win32'&&/^[A-Z]:\\(?:Windows|Program Files(?: \(x86\))?|ProgramData|Users\\[^\\]+\\AppData)(?:\\|$)/i.test(p))return false;
  for(const part of ['Desktop','Documents','Downloads','OneDrive','Pictures','Music','Videos'])
    if(same(p,path.join(os.homedir(),part)))return false;
  return true;
}
function verified(folder){
  const actual=files.verifySource(folder);
  const stat=fs.statSync(actual,{bigint:true});
  return {source:fs.realpathSync.native(actual),identity:String(stat.dev)+':'+String(stat.ino)};
}
function validSource(ref){
  try{const v=verified(ref.source);return same(v.source,ref.source)&&(!ref.identity||v.identity===ref.identity);}
  catch{return false;}
}
function uniqueName(label,used){
  const base=label.trim().slice(0,65).toWellFormed().replace(/[ .]+$/,'')||'Project';
  let name=base;
  for(let n=2;used.has(fold(name));n++)name=base+' ('+n+')';
  used.add(fold(name));return name;
}
function chatFor(p,t){
  if(p.web)return false;
  return t.projectDir?same(p.dir,t.projectDir):same(t.folder,p.source);
}
function list(host){
  const record=index(host);
  const native=files.listProjects(files.ensureRoot(root(host)));
  const links=new Map((host.db.links||[]).map(x=>[fold(x.dir),x.source]));
  const slots=new Map(record.refs.filter(r=>!r.web).map(r=>[fold(r.source),r]));
  // Unmarked folders and ordinary files in this library also own their names.
  const used=new Set(fs.readdirSync(root(host)).map(fold));
  const rows=native.map(n=>{
    const linked=links.get(fold(n.dir));
    const source=linked||path.join(n.dir,'Source');
    const ref=slots.get(fold(source));
    if(ref)slots.delete(fold(source));
    return {...n,key:ref?.key||n.dir,linked:!!linked,source,web:false,imported:!!ref,ids:ref?.ids||['gambit'],
      updated:ref?.updated||0,unavailable:!!linked&&!validSource(ref||{source})};
  });
  for(const ref of slots.values()){
    if(ref.dir)continue; // A detached or deleted Nyquest Maxwell folder is never silently recreated.
    rows.push({key:ref.key,name:uniqueName(ref.name,used),ids:ref.ids,updated:ref.updated,web:false,linked:true,
      imported:true,source:ref.source,unavailable:!validSource(ref)});
  }
  const titles=new Set(rows.map(p=>fold(p.name)));
  for(const ref of record.refs.filter(r=>r.web)){
    const target=web.target(ref.ids[0],ref.url);
    let name=ref.name;
    for(let i=2;titles.has(fold(name));i++)name=ref.name+' ('+i+')';
    titles.add(fold(name));
    if(target)rows.push({key:ref.key,name,source:new URL(target.url).hostname,ids:ref.ids,
      web:true,linked:false,imported:true,updated:ref.updated,unavailable:false});
  }
  const recent=new Map(record.recent.map(r=>[r.key,r.at]));
  for(const p of rows){
    const alias=record.aliases?.[p.key];
    if(p.imported&&alias){p.originalName=p.name;p.name=alias;}
    const chats=host.db.threads.filter(t=>chatFor(p,t));
    p.chats=chats.length;
    p.pinned=record.pins.includes(p.key);
    p.updated=chats.reduce((n,t)=>Math.max(n,t.updated||0),Math.max(recent.get(p.key)||0,p.updated||0));
  }
  return rows;
}
function picked(host,key){
  const row=list(host).find(p=>p.key===key||p.dir===key);
  if(!row||typeof key!=='string'||!key)throw Error('Refresh the library and choose an existing project.');
  return row;
}
function materialize(host,p){
  if(p.web||p.unavailable)throw Error('The working folder is unavailable. Reconnect it and try again.');
  if(p.dir)return p.dir;
  const ref=index(host).refs.find(r=>r.key===p.key&&!r.web&&!r.dir);
  if(!ref||!validSource(ref))throw Error('The project folder changed. Import projects again.');
  const dir=files.createProject(root(host),p.originalName||p.name);
  (host.db.links??=[]).push({dir,source:ref.source});
  ref.dir=dir;
  return dir;
}
function remember(host,p){
  const record=index(host,true);
  record.recent=[{key:p.key,name:p.name,at:Date.now()},...record.recent.filter(x=>x.key!==p.key)].slice(0,50);
}
function open(host,key,activate,attach=false){
  const p=picked(host,key);
  const dir=materialize(host,p);
  if(!attach){
    const prior=host.db.threads.filter(t=>chatFor(p,t)).sort((a,b)=>b.updated-a.updated)[0];
    const next=prior||thread(current(host.db).id);
    if(!prior)host.db.threads.unshift(next);
    host.db.active=next.uuid;
    if(next.pending){
      // A live reply keeps its original folder, brief and tool scope.
      remember(host,p);
      return;
    }
  }
  activate(host,dir);
  remember(host,p);
}
function pin(host,key){
  const p=picked(host,key),record=index(host,true);
  if(record.pins.includes(p.key))record.pins=record.pins.filter(k=>k!==p.key);
  else record.pins.unshift(p.key);
  (record.labels??={})[p.key]=p.name;
}
function label(host,key,value){
  const p=picked(host,key);
  if(!p.imported||typeof value!=='string'||value.length>80||!value.isWellFormed()||
    /[\p{Cc}\p{Cf}]/u.test(value))throw Error('Choose a nickname of up to 80 characters.');
  const record=index(host,true),alias=value.trim(),original=p.originalName||p.name;
  if(alias&&alias!==original)(record.aliases??={})[key]=alias;
  else if(record.aliases)delete record.aliases[key];
  const name=alias||original;
  (record.labels??={})[key]=name;
  for(const entry of record.recent)if(entry.key===key)entry.name=name;
}
function quick(host){
  const record=index(host);
  const result=[];
  for(const key of new Set([...record.pins,...record.recent.map(r=>r.key),...(record.suggestions||[])])){
    const ref=record.refs.find(r=>r.key===key);
    const name=record.aliases?.[key]||record.labels?.[key]||record.recent.find(r=>r.key===key)?.name||ref?.name;
    if(name)result.push({key,name,pinned:record.pins.includes(key),web:!!ref?.web});
    if(result.length===4)break;
  }
  return result;
}
async function localSources(ids){
  const groups=[
    [agents.slice(0,2),()=>require('./project-sources.cjs').discoverLocal({ids})],
    [['antigravity','nyquest'],()=>require('./project-extras.cjs').discoverExtras({ids})]
  ];
  const out={rows:[],issues:[]};
  await Promise.all(groups.map(async ([names,run])=>{
    if(!names.some(n=>ids.includes(n)))return;
    try{const found=await run();out.rows.push(...found.rows);out.issues.push(...found.issues);}
    catch{out.issues.push(...names.filter(n=>ids.includes(n)));}
  }));
  return out;
}
async function collect(host){
  const status=new Map();
  const ids=[];
  // CLI status comes from the same connection checks as the assistant list.
  await Promise.all(agents.map(async id=>{
    if(host.clis[id]?.available&&host.cli.loginStatus){
      try{await host.status(id);}catch{host.sessions[id]=null;}
    }
  }));
  for(const id of [...agents,'nyquest']){
    const signed=id==='nyquest'?host.view().connections.nyquest.available:host.sessions[id]===true;
    if(signed)ids.push(id);
    status.set(id,{id,count:0,status:signed?'empty':host.sessions[id]===false||id==='nyquest'?'sign-in':'unavailable'});
  }
  const [local,pages]=await Promise.all([
    Promise.resolve().then(()=>host.projectSources?host.projectSources({ids}):localSources(ids))
      .catch(()=>({rows:[],issues:ids})),
    Promise.resolve().then(()=>host.projectPages?.()||[])
      .catch(()=>web.services.map(({id})=>({id,status:'unavailable',rows:[]})))
  ]);
  const record=index(host,true),mapped=new Map(),cloud=new Map(),seen=new Set();
  const report={at:Date.now(),added:0,matched:0,unavailable:0,skipped:0,sources:[]};
  const known=list(host).filter(p=>!p.web);
  const bySource=new Map(known.map(p=>[fold(p.source),p]));
  for(const ref of record.refs){
    if(ref.web)cloud.set(ref.url,ref);else mapped.set(fold(ref.source),ref);
  }
  for(const id of local.issues)if(ids.includes(id))status.get(id).status='partial';
  status.set('gambit',{id:'gambit',count:0,status:'empty'});
  function count(id,key){
    const tag=id+'|'+key;
    if(seen.has(tag))return;
    seen.add(tag);
    const s=status.get(id);s.count++;
    if(s.status==='empty')s.status='indexed';
  }
  const added=new Set(),matched=new Set(),invalid=new Set();
  function note(ref,isNew){
    if(isNew)added.add(ref.key);else if(!added.has(ref.key))matched.add(ref.key);
  }
  for(const p of known)if(p.dir)count('gambit',p.key);
  const rows=local.rows.filter(r=>ids.includes(r.id));
  for(const t of host.db.threads)if(t.folder){
    if(t.projectDir)continue;
    rows.push({id:'gambit',folder:t.folder,updated:t.updated});
  }
  const checked=new Map();
  for(const {id,folder,updated} of rows){
    if(!looksLikeProject(folder,host)){report.skipped++;continue;}
    const k=fold(path.resolve(folder));
    if(!checked.has(k)){
      try{checked.set(k,verified(folder));}catch{checked.set(k,null);}
    }
    const value=checked.get(k);
    if(!value){invalid.add(k);continue;}
    const {source,identity}=value;
    const key=fold(source);
    const existing=bySource.get(key);
    let ref=mapped.get(key);
    if(ref&&ref.identity!==identity){invalid.add(k);continue;}
    if(!ref){
      if(record.refs.length>=cap){report.skipped++;status.get(id).status='partial';continue;}
      ref={name:existing?.name||path.basename(source),key:existing?.key||randomUUID(),source,identity,
        ids:existing?.dir?['gambit']:[],updated:0,...(existing?.dir&&{dir:existing.dir})};
      mapped.set(key,ref);record.refs.push(ref);
    }
    if(!ref.ids.includes(id))ref.ids.push(id);
    if(Number.isFinite(updated)&&updated>0&&updated<=Date.now()+60000)ref.updated=Math.max(ref.updated,Math.floor(updated));
    count(id,ref.key);note(ref,!existing);
  }
  for(const group of pages){
    if(!web.services.some(s=>s.id===group.id))continue;
    status.set(group.id,{id:group.id,count:0,status:group.status||'empty'});
    for(const r of group.rows||[]){
      const url=web.target(group.id,r.url)?.url,name=web.title(r.name);
      if(!url||!name){report.skipped++;continue;}
      let ref=cloud.get(url);
      const isNew=!ref;
      if(!ref){
        if(record.refs.length>=cap){report.skipped++;status.get(group.id).status='partial';continue;}
        ref={web:true,name,key:randomUUID(),url,ids:[group.id],updated:0};
        cloud.set(url,ref);record.refs.push(ref);
      }else ref.name=name;
      count(group.id,ref.key);note(ref,isNew);
    }
  }
  report.added=added.size;report.matched=matched.size;report.unavailable=invalid.size;
  report.sources=[...status.values()];
  record.report=report;
  const projects=list(host);
  record.suggestions=projects.filter(p=>p.imported&&!p.unavailable&&p.updated)
    .sort((a,b)=>b.updated-a.updated).slice(0,4).map(p=>p.key);
  const visible=new Set([...record.pins,...record.suggestions,...record.recent.map(p=>p.key)]);
  record.labels=Object.fromEntries(projects.filter(p=>p.web||visible.has(p.key)).map(p=>[p.key,p.name]));
  return report;
}
function page(host,key){
  const ref=index(host).refs.find(r=>r.web&&r.key===key);
  const link=ref&&web.target(ref.ids[0],ref.url);
  if(!link)throw Error('Choose an imported project from this library.');
  return {...link,route:'project-'+ref.key};
}
module.exports={index,list,collect,localSources,pin,label,open,quick,page,remember,picked};
