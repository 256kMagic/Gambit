'use strict';

// Main-process-only resolver. Selecting a row never invokes a provider,
// loads plugin code, expands templates or reads arbitrary manifest paths.
const os=require('node:os');
const path=require('node:path');
const fs=require('node:fs/promises');
const {localFiles:{skillDirs,plainPath,readPlain,metadata,localCodexPlugins}}=require('./vendor-extensions.cjs');
const {validateConfig}=require('./mcp-client.cjs');

const atom=/^[a-z0-9_][a-z0-9._-]{0,127}$/i;
const own=(obj,k)=>obj&&Object.hasOwn(obj,k)?obj[k]:undefined;
const samePath=(left,right)=>typeof left==='string'&&path.relative(left,right)==='';
const keyPath=s=>s.replaceAll('\\','/').toLowerCase();
const skillLimit=96*1024;
class SelectionError extends Error {}
function check(value,message='Refresh Plugins & MCP and select an available item.'){
  if(!value)throw new SelectionError(message);
}
function one(list){
  check(list.length===1,'The selected item is missing, disabled or ambiguous. Refresh Plugins & MCP.');
  return list[0];
}
function resolver(kind,read){
  return async (options={},deps={})=>{
    const {signal}=options;
    signal?.throwIfAborted();
    try{
      const {id,cwd,name,scope,plugin}=options;
      check(['codex','claude','antigravity'].includes(id)&&typeof cwd==='string'&&path.isAbsolute(cwd)&&
        typeof name==='string'&&atom.test(name)&&!name.endsWith('.'));
      check(!scope||['system','user','local','project','plugin'].includes(scope));
      if(plugin){
        check(typeof plugin==='string'&&plugin.split('@').length<=2&&plugin.split('@').every(p=>atom.test(p)&&!p.endsWith('.')));
        check(!scope||scope==='plugin');
      }else check(scope!=='plugin');
      const ctx={id,cwd,name,scope,plugin,home:deps.home||os.homedir(),env:deps.env||process.env};
      if(plugin)ctx.root=await pluginRoot(ctx);
      const result=await read(ctx);
      signal?.throwIfAborted();
      return {name,...(plugin&&{plugin}),...result};
    }catch(error){
      signal?.throwIfAborted();
      if(error instanceof SelectionError)throw error;
      // Parsing, path and filesystem diagnostics can reveal private content.
      throw new SelectionError('Cannot verify this local '+kind+'. Check its installation and refresh the list.');
    }
  };
}

async function pluginRoot({id,plugin,home,cwd,env}){
  const [name,market]=plugin.split('@');
  if(id==='antigravity'){
    const roots=[];
    const settings=await metadata(home,'.gemini','config','config.json');
    check(own(settings.plugins,name)?.enabled!==false);
    const user=await plainPath(home,['.gemini','config','plugins',name],false);
    if(user&&(await metadata(user,'.antigravity-plugin','plugin.json')).name===plugin)roots.push(user);
    const projects=await plainPath(cwd,['.agents','plugins'],false);
    if(projects){
      const folders=await fs.readdir(projects,{withFileTypes:true});
      for(const d of folders.slice(0,512)){
        if(!d.isDirectory()||!atom.test(d.name))continue;
        const manifest=await metadata(projects,d.name,'.antigravity-plugin','plugin.json');
        if(manifest.name===plugin)roots.push(path.join(projects,d.name));
      }
    }
    return one(roots);
  }
  check(market);
  const base=id==='codex'?env.CODEX_HOME||path.join(home,'.codex'):env.CLAUDE_CONFIG_DIR||path.join(home,'.claude');
  let version,installedPath;
  if(id==='codex'){
    const items=await localCodexPlugins(home,env);
    version=one((items||[]).filter(r=>r.name===plugin&&r.enabled===true)).version;
  }else{
    const profile=await metadata(base,'plugins','installed_plugins.json');
    const entries=own(profile.plugins,plugin);
    check(Array.isArray(entries));
    const entry=one(entries.filter(row=>row.scope==='user'||(['project','local'].includes(row.scope)&&samePath(row.projectPath,cwd))));
    version=entry.version;
    installedPath=entry.installPath;
    check(typeof installedPath==='string'&&path.isAbsolute(installedPath));
    for(const file of [[base,'settings.json'],[cwd,'.claude','settings.json'],[cwd,'.claude','settings.local.json']]){
      const settings=await metadata(...file);
      check(own(settings.enabledPlugins,plugin)!==false,'This plugin is disabled.');
    }
  }
  check(typeof version==='string'&&/^[a-z0-9][a-z0-9._+-]{0,63}$/i.test(version));
  const dir=await plainPath(base,['plugins','cache',market,name,version],false);
  check(dir&&(!installedPath||samePath(installedPath,dir)));
  return dir;
}

const resolveSkill=resolver('skill',async({root,id,home,cwd,env,name,scope})=>{
  const candidates=root?[{base:root,parts:['skills'],scope:'plugin'}]:skillDirs(id,cwd,home,env);
  const hits=[];
  for(const row of candidates){
    if(scope&&scope!==row.scope)continue;
    const text=await readPlain(row.base,[...row.parts,name,'SKILL.md'],skillLimit);
    if(text===undefined)continue;
    check(text.trim()&&!/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(text.replace(/[\r\n\t]/g,'')),
      'Choose a readable UTF-8 skill without hidden control characters.');
    hits.push({scope:row.scope,text});
  }
  return one(hits);
});

// Only the plain JSON-compatible scalar/array subset of TOML needed for
// public server definitions. Never treat unknown or nested fields as safe.
async function codexServer(base,name){
  const text=await readPlain(base,['config.toml']);
  if(!text)return;
  const keys=Object.create(null);
  let active=false,found=false;
  for(const raw of text.split(/\r?\n/)){
    const line=raw.trim();
    if(!line||line.startsWith('#'))continue;
    check(!/"""|'''/.test(line));
    if(line.startsWith('[')){
      const match=/^\[\s*mcp_servers\s*\.\s*(["']?)([a-zA-Z0-9._-]+)\1\s*(.*)$/.exec(line);
      active=match?.[2]===name;
      check(!(match?.[2]?.startsWith(name+'.')||active&&(!/^\]\s*(?:#.*)?$/.test(match[3])||found)));
      if(active)found=true;
    }else if(active){
      const m=/^([a-z0-9_]+)\s*=\s*(.+)$/i.exec(line);
      check(m&&!Object.hasOwn(keys,m[1]));
      keys[m[1]]=JSON.parse(m[2]);
    }
  }
  return found?keys:undefined;
}

async function serverEntry({root,id,home,cwd,env,name,scope}){
  const hits=[];
  const add=(category,entry)=>{
    if(entry!=null&&(!scope||scope===category))hits.push({scope:category,entry});
  };
  if(root){
    const files=id==='codex'?['mcp.json','.mcp.json']:id==='claude'?['.mcp.json']:['mcp_config.json'];
    for(const file of files){
      const data=await metadata(root,file);
      add('plugin',own(data.mcpServers||data,name));
    }
  }else if(id==='codex'){
    add('user',await codexServer(env.CODEX_HOME||path.join(home,'.codex'),name));
  }else if(id==='claude'){
    const data=await metadata(env.CLAUDE_CONFIG_DIR||home,'.claude.json');
    const project=Object.entries(data.projects||{}).find(([k])=>keyPath(k)===keyPath(path.resolve(cwd)))?.[1];
    check(!project?.disabledMcpServers?.includes(name),'This server is disabled for this project.');
    add('user',own(data.mcpServers,name));
    add('local',own(project?.mcpServers,name));
    add('project',own((await metadata(cwd,'.mcp.json')).mcpServers,name));
  }else{
    add('user',own((await metadata(home,'.gemini','config','mcp_config.json')).mcpServers,name));
    add('project',own((await metadata(cwd,'.agents','mcp_config.json')).mcpServers,name));
  }
  return one(hits);
}

const manual='This server needs a custom configuration or provider credentials. Add a trusted server under Shared MCP.';
async function executable(file){
  check(typeof file==='string'&&path.isAbsolute(file)&&!/^[/\\]{2}/.test(file)&&path.normalize(file)===file,manual);
  const verified=await plainPath(path.dirname(file),[path.basename(file)],true,512*1024*1024);
  check(verified,manual);
  return verified;
}
async function nodeRecipe({id,root,env},command,args){
  const key=env.ProgramFiles||env.PROGRAMFILES;
  const standard=key&&path.join(key,'nodejs','node.exe');
  if(/^node(?:\.exe)?$/i.test(command)){
    check(standard,manual);
    command=standard;
  }
  check(standard&&samePath(command,standard)||
    /^node(?:\.exe)?$/i.test(path.basename(process.execPath))&&samePath(command,process.execPath),manual);
  const node=await executable(command);
  check(args.length===1||args.length===2&&args[1]==='mcp',manual);
  let script=args[0];
  check(typeof script==='string'&&/\.[cm]?js$/i.test(script)&&!/[?\0]/.test(script),manual);
  const marker='$'+'{'+({claude:'CLAUDE_PLUGIN_ROOT',codex:'PLUGIN_ROOT',antigravity:'PLUGIN_ROOT'})[id]+'}';
  if(root&&script.startsWith(marker+'/')){
    const parts=script.slice(marker.length+1).split(/[\\/]/);
    check(parts.every(p=>atom.test(p)),manual);
    script=path.join(root,...parts);
  }
  if(root){
    const rel=path.relative(root,script);
    check(!rel.startsWith('..')&&!path.isAbsolute(rel),manual);
  }
  return {transport:'stdio',command:node,args:[await executable(script),...args.slice(1)]};
}

const resolveServer=resolver('server',async ctx=>{
  const {scope,entry}=await serverEntry(ctx);
  check(entry&&typeof entry==='object'&&!Array.isArray(entry));
  check(entry.disabled!==true&&entry.enabled!==false,'This server is disabled.');
  const allowed=['enabled','disabled','type','url','serverUrl','command','args','startup_timeout_sec','tool_timeout_sec','timeout'];
  check(Object.keys(entry).every(k=>allowed.includes(k)),manual);
  let config;
  if(entry.url||entry.serverUrl){
    check(!entry.command&&!entry.args&&!(entry.url&&entry.serverUrl)&&
      [undefined,'http','streamable_http','streamable-http'].includes(entry.type),manual);
    const url=entry.url||entry.serverUrl;
    check(typeof url==='string'&&!/[%{}$\\?#@]/.test(url)&&
      /^(?:\/[a-zA-Z0-9._-]{1,36})*\/?$/.test(new URL(url).pathname),manual);
    config=validateConfig({transport:'http',url});
  }else{
    const {command,args=[]}=entry;
    check(typeof command==='string'&&Array.isArray(args)&&[undefined,'stdio'].includes(entry.type),manual);
    const file=path.basename(command);
    if(/^node(?:\.exe)?$/i.test(file)){
      config=await nodeRecipe(ctx,command,args);
    }else{
      check(!args.length&&/(?:^|[-_])mcp(?:[-_].*)?\.exe$/i.test(file),manual);
      config={transport:'stdio',command:await executable(command),args:[]};
    }
    validateConfig(config);
  }
  return {scope,config};
});

module.exports={resolveSkill,resolveServer};
