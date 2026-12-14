'use strict';

// Provider-owned configuration stays in the provider. The renderer receives
// an allowlist of metadata, never a config object, a URL, a command or stderr.
const fs = require('node:fs/promises');
const {constants} = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cli = require('./cli.cjs');

const base = ['plugin.install','plugin.remove','mcp.add','mcp.remove'];
const market = ['market.add','market.remove','market.update'];
const oauth = ['mcp.login','mcp.logout'];
const switches = ['plugin.enable','plugin.disable'];
const actions = {
  codex: [...base, ...market, ...oauth],
  claude: [...base, ...market, ...oauth, ...switches, 'plugin.update'],
  antigravity: [...base, ...switches, 'mcp.enable','mcp.disable']
};
const scopes = ['user','project','local'];
const atom = /^[a-z0-9_][a-z0-9._-]{0,127}$/i;
const pluginId = /^[a-z0-9_][a-z0-9._-]{0,127}(?:@[a-z0-9_][a-z0-9._-]{0,127})?$/i;
const simple = (s, re=atom) => typeof s === 'string' && re.test(s);
const line = (s,n=2048) => typeof s === 'string' && s.length <= n && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(s);
const local = s => line(s) && path.isAbsolute(s) && !/^[\\/]{2}/.test(s);
const scopeOf = value => [...scopes,'managed'].includes(value) ? value : undefined;
const protectedMarket = (id,name) => id === 'codex' &&
  /^(?:openai-(?:primary-runtime|bundled|curated(?:-remote)?)|claude-cowork)$/i.test(name);
const managedPlugin = (id,name) => id === 'codex' ? /@openai-(?:primary-runtime|bundled)$/i.test(name) :
  id === 'claude' && /@builtin$/i.test(name);
function check(ok, text='Choose a supported extension action.') {
  if (!ok) throw new Error(text);
}

function urlOK(value, allowHttp) {
  if (!line(value) || /[\s\\?#]/.test(value) || !/^https?:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return !url.username && !url.password && !!url.hostname &&
      (url.protocol === 'https:' || (allowHttp && ['localhost','127.0.0.1','[::1]'].includes(url.hostname)));
  } catch { return false; }
}

// No raw CLI argument list crosses IPC. Free arguments for a stdio server
// must follow --, so provider options cannot be injected by a server recipe.
function commandFor({id,action,name,source,scope,transport,url,command,args=[]}) {
  check(typeof id === 'string' && Object.hasOwn(actions,id) && actions[id].includes(action));
  const [kind,verb] = action.split('.');
  const scoped = id === 'claude' && !oauth.includes(action) && action !== 'market.update';
  check(!scope || scope === 'user' || (scoped && scopes.includes(scope)), 'Choose a supported configuration scope.');
  const flags = scoped ? ['--scope',scope || 'user'] : [];
  if (kind === 'plugin') {
    const folder = id === 'antigravity' && verb === 'install' && local(name);
    check(folder || simple(name,pluginId), 'Enter a plugin name or a plugin@marketplace identifier.');
    check(id !== 'codex' || name.includes('@'), 'Use plugin@marketplace for Codex.');
    check(verb === 'install' || !managedPlugin(id,name), 'Manage built-in plugins through the provider.');
    const op = verb === 'remove' ? (id === 'codex' ? 'remove' : 'uninstall') :
      id === 'codex' ? 'add' : verb;
    return ['plugin',op,...flags,...(id === 'claude' && verb === 'remove' ? ['--keep-data'] : []),name];
  }
  if (kind === 'market') {
    if (verb === 'add') {
      check(simple(source,/^[a-z0-9_][a-z0-9._-]{0,99}\/[a-z0-9_][a-z0-9._-]{0,127}$/i) ||
        urlOK(source,false) || local(source), 'Use owner/repository, an HTTPS Git URL or an absolute local directory.');
      return ['plugin','marketplace','add',...flags,source];
    }
    check(simple(name), 'Choose a marketplace by name.');
    check(!protectedMarket(id,name), 'Manage bundled marketplaces through the provider.');
    return ['plugin','marketplace',id === 'codex' && verb === 'update' ? 'upgrade' : verb,...flags,name];
  }
  check(simple(name), 'Use a server name with letters, numbers, underscores, dots or hyphens.');
  if (verb !== 'add') return ['mcp',verb,...flags,name];
  const prefix = ['mcp','add',...flags];
  if (transport === 'stdio') {
    check((simple(command,/^[a-z0-9_][a-z0-9._+-]{0,127}$/i) || local(command)) && !/["<>|*?]/.test(command),
      'Enter an executable name or an absolute local path. Put arguments in the arguments field.');
    check(Array.isArray(args) && args.length <= 80 && args.every(a=>line(a,4096)) &&
      args.join(' ').length < 16000, 'Use a short list of single-line server arguments.');
    return [...prefix,name,'--',command,...args];
  }
  check(transport === 'http' || (transport === 'sse' && id === 'claude'), 'Choose a supported MCP transport.');
  check(urlOK(url,true), 'Use HTTPS or local loopback HTTP without credentials, query strings or fragments.');
  if (id === 'codex') return [...prefix,name,'--url',url];
  return [...prefix,id === 'claude' ? '--transport' : '--type',transport,name,url];
}

async function run({id,cwd,signal},args,read) {
  let output = '';
  // Reuse the agent runner's fixed executable resolution, filtered environment,
  // shell:false, hidden window, stream bounds and process tree cancellation.
  // A full Codex directory can contain tens of thousands of records.
  const remote=id==='codex'&&args.includes('--available');
  return cli.execute({ id, cwd, args, signal, input:'', timeout:read&&!remote ? 30000 : 180000,
    onChunk(chunk) { if (read) output += chunk; },
    finish(code) {
      if (code !== 0) throw Error('Provider command was declined.');
      return output;
    }
  });
}

async function manage(options, invoke=run) {
  options.signal?.throwIfAborted();
  const args = commandFor(options);
  try {
    await invoke(options,args,false);
    return {ok:true,message:'The provider accepted the change. Start a new session for changes to take effect.'};
  } catch {
    options.signal?.throwIfAborted();
    throw Error('The provider did not confirm this change. Refresh before retrying. Use its native manager for prompts, permissions or sign-in.');
  }
}

function plugin(row,id) {
  const name = row?.pluginId || row?.id || row?.name;
  if (!simple(name,pluginId) || (id === 'codex' && !name.includes('@'))) return;
  const out = {name};
  if (simple(row.version,/^[a-z0-9][a-z0-9._+-]{0,63}$/i)) out.version = row.version;
  if (typeof row.enabled === 'boolean') out.enabled = row.enabled;
  if (scopeOf(row.scope)) out.scope = row.scope;
  if (out.scope === 'managed' || row.installPolicy === 'NOT_AVAILABLE' ||
      (row.installed !== false && managedPlugin(id,name))) out.readOnly = true;
  return out;
}

function pluginLists(result,value,catalog) {
  const installed = Array.isArray(value) ? value : value.installed;
  check(Array.isArray(installed));
  result.plugins = installed.map(r=>plugin(r,result.id)).filter(Boolean);
  if (catalog && result.id !== 'antigravity') {
    check(Array.isArray(value.available));
    const seen = new Set(result.plugins.map(p=>p.name));
    for (const row of value.available) {
      const p = plugin(row,result.id);
      if (p && !seen.has(p.name) && !p.readOnly) {
        result.catalog.push(p);
        seen.add(p.name);
      }
    }
  }
}

function transportOf(type) {
  const value = type === 'streamable_http' || type === 'streamable-http' ? 'http' : type;
  return ['http','sse','stdio','ws'].includes(value) ? value : undefined;
}

function codexServers(result,rows) {
  check(Array.isArray(rows));
  for (const s of rows) {
    if (!simple(s?.name)) continue;
    const server = {name:s.name,transport:transportOf(s.transport?.type),scope:'user'};
    if (typeof s.enabled === 'boolean') server.enabled = s.enabled;
    result.servers.push(server);
  }
}

function agyServers(result,output) {
  if (/^No MCP servers configured\.?$/i.test(output.trim())) return;
  const lines = output.trim().split(/\r?\n/);
  check(/^NAME\s+TYPE\s+STATUS\s+COMMAND\/URL/i.test(lines.shift()));
  for (const line of lines) {
    const m = line.match(/^(\S+)\s+(stdio|http|sse)\s+(enabled|disabled)(?:\s|$)/i);
    if (!m || !simple(m[1])) continue;
    result.servers.push({name:m[1],transport:m[2].toLowerCase(),enabled:m[3].toLowerCase()==='enabled',scope:'user'});
  }
  check(result.servers.length);
}

// Local discovery ignores links and reads only fixed metadata paths. Do not
// call 'claude mcp list' here. It actively connects to configured servers.
async function plainPath(root,relative,isFile,maxBytes=8*1024*1024) {
  if (!local(root)) throw Error('Expected a local directory.');
  const base=path.parse(root).root;
  const parts=[...root.slice(base.length).split(/[\\/]/).filter(Boolean),...relative];
  let file = base;
  for (const [index,part] of parts.entries()) {
    check(typeof part==='string' && part && !/[\\/:*?"<>|\0]|[. ]$/.test(part) &&
      !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part));
    file = path.join(file,part);
    const stat = await fs.lstat(file).catch(error=>{
      if (error.code !== 'ENOENT') throw error;
    });
    if (!stat) return;
    check(!stat.isSymbolicLink());
    if (isFile && index === parts.length-1) check(stat.isFile() && stat.nlink===1 && stat.size <= maxBytes);
    else check(stat.isDirectory());
  }
  return file;
}

async function readPlain(root,parts,max=8*1024*1024) {
  const file=await plainPath(root,parts,true);
  if(!file)return;
  const before=await fs.lstat(file);
  check(before.isFile() && before.nlink===1 && before.size<=max);
  const handle=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0));
  try{
    const verify=async()=>{
      const now=await handle.stat();
      check(now.isFile() && ['dev','ino','size','mtimeMs','ctimeMs','nlink'].every(k=>before[k]===now[k]));
    };
    await verify();
    const bytes=Buffer.alloc(before.size);
    for(let i=0;i<bytes.length;){
      const {bytesRead}=await handle.read(bytes,i,bytes.length-i,i);
      check(bytesRead>0);
      i+=bytesRead;
    }
    await verify();
    return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  }finally{await handle.close();}
}

async function metadata(root,...parts) {
  const source = await readPlain(root,parts);
  if (source===undefined) return {};
  const obj = JSON.parse(source);
  check(obj && typeof obj === 'object' && !Array.isArray(obj));
  return obj;
}

function configured(result,config,scope,disabled=[]) {
  for (const [name,value] of Object.entries(config?.mcpServers || {})) {
    if (!simple(name) || !value || typeof value !== 'object') continue;
    const transport = transportOf(value.type || (value.command ? 'stdio' : value.serverUrl ? 'http' : undefined));
    const server = {name,scope,transport};
    if (disabled.includes(name) || value.disabled === true) server.enabled = false;
    if (result.id === 'antigravity' && scope === 'project') server.readOnly = true;
    result.servers.push(server);
  }
}

async function claudeServers(result,cwd,home,config) {
  let disabled = [];
  try {
    const profile = await metadata(config || home,'.claude.json');
    const key = path.resolve(cwd).replaceAll('\\','/').toLowerCase();
    const project = Object.entries(profile.projects || {}).find(([name]) =>
      name.replaceAll('\\','/').toLowerCase() === key)?.[1];
    if (Array.isArray(project?.disabledMcpServers)) disabled = project.disabledMcpServers;
    configured(result,profile,'user',disabled);
    configured(result,project,'local',disabled);
  } catch { result.warnings.push('Claude user and local MCP settings could not be read.'); }
  configured(result,await metadata(cwd,'.mcp.json'),'project',disabled);
}

async function scanSkills(result,dir,scope,plugin) {
  if (!dir) return;
  const seen = new Set(result.skills.filter(s=>s.scope===scope && s.plugin===plugin?.name).map(s=>s.name));
  for (const entry of (await fs.readdir(dir,{withFileTypes:true})).slice(0,1000)) {
    const {name} = entry;
    if (!entry.isDirectory() || !simple(name) || seen.has(name)) continue;
    const file = await fs.lstat(path.join(dir,name,'SKILL.md')).catch(()=>null);
    if (!file?.isFile()) continue;
    const row = {name,scope};
    if (plugin) {
      row.plugin = plugin.name;
      row.readOnly = true;
      if (plugin.enabled === false) row.enabled = false;
    }
    result.skills.push(row);
    seen.add(name);
  }
}

function skillDirs(id,cwd,home,env) {
  const dirs = [];
  function add(scope,base,...parts) { dirs.push({scope,base,parts}); }
  if (id === 'claude') {
    add('user',env.CLAUDE_CONFIG_DIR || path.join(home,'.claude'),'skills');
    add('project',cwd,'.claude','skills');
  } else {
    add('project',cwd,'.agents','skills');
    if (id === 'codex') {
      add('user',home,'.agents','skills');
      const root = env.CODEX_HOME || path.join(home,'.codex');
      add('user',root,'skills');
      add('system',root,'skills','.system');
    } else {
      for (const folder of ['config','antigravity-cli']) add('user',home,'.gemini',folder,'skills');
      add('user',home,'.gemini','skills');
    }
  }
  return dirs;
}

async function discoverSkills(result,cwd,home,env) {
  for (const {scope,base,parts} of skillDirs(result.id,cwd,home,env)) {
    await scanSkills(result,await plainPath(base,parts,false),scope);
  }
}

// Inspect declared installations only. Do not trust or follow marketplace
// paths, arbitrary manifest references, or cached versions no longer in use.
async function bundled(result,home,env,signal) {
  const {id} = result;
  const config = id === 'codex' ? env.CODEX_HOME || path.join(home,'.codex') :
    id === 'claude' ? env.CLAUDE_CONFIG_DIR || path.join(home,'.claude') : home;
  let failed = false;
  for (const p of result.plugins.slice(0,512)) {
    signal?.throwIfAborted();
    const [name,market] = p.name.split('@');
    if (id !== 'antigravity' && (!p.version || !market)) continue;
    const dir = id === 'antigravity' ? ['.gemini','config','plugins',name] :
      ['plugins','cache',market,name,p.version];
    try {
      const root = await plainPath(config,dir,false);
      if (!root) continue;
      await scanSkills(result,await plainPath(root,['skills'],false),'plugin',p);
      const files = id === 'codex' ? ['mcp.json','.mcp.json'] :
        id === 'claude' ? ['.mcp.json'] : ['mcp_config.json'];
      for (const file of files) {
        const data = await metadata(root,file);
        const found = {id,servers:[]};
        configured(found,data.mcpServers ? data : {mcpServers:data},'plugin');
        for (const server of found.servers) {
          if (result.servers.some(s=>s.name===server.name && s.plugin===p.name)) continue;
          const reported = id === 'codex' && result.servers.find(s=>s.name===server.name && !s.plugin);
          const row = reported || server;
          row.plugin = p.name;
          row.scope = 'plugin';
          row.readOnly = true;
          if (p.enabled === false) row.enabled = false;
          if (!reported) result.servers.push(row);
        }
      }
    } catch { failed = true; }
  }
  if (failed) result.warnings.push('Some bundled skills or MCP servers could not be listed.');
}

async function projectPlugins(result,cwd) {
  const dir = await plainPath(cwd,['.agents','plugins'],false);
  if (!dir) return;
  for (const entry of (await fs.readdir(dir,{withFileTypes:true})).slice(0,512)) {
    if (!entry.isDirectory() || !simple(entry.name)) continue;
    const folder = path.join(dir,entry.name);
    const manifest = await metadata(folder,'.antigravity-plugin','plugin.json');
    if (simple(manifest.name,pluginId)) {
      const p={name:manifest.name,scope:'project',readOnly:true};
      result.plugins.push(p);
      await scanSkills(result,await plainPath(folder,['skills'],false),'plugin',p);
      const config=await metadata(folder,'mcp_config.json');
      const found={id:result.id,servers:[]};
      configured(found,config,'plugin');
      for(const row of found.servers)result.servers.push({...row,plugin:p.name,readOnly:true});
    }
  }
}

// A plain Codex plugin list can refresh the remote marketplace for tens of
// seconds. Read only canonical local plugin sections while opening the panel.
// Fall back to the CLI for other TOML layouts. Discover always asks the CLI.
async function localCodexPlugins(home,env) {
  const base=env.CODEX_HOME || path.join(home,'.codex');
  const text=await readPlain(base,['config.toml']);
  if(!text)return;
  const list=[];
  let row;
  for(const line of text.split(/\r?\n/)){
    const s=line.trim();
    if(!s || s.startsWith('#'))continue;
    if(/"""|'''/.test(s))return;
    if(s.startsWith('[')){
      row=undefined;
      const m=/^\[plugins\.(["'])([A-Za-z0-9_.@-]+)\1\]\s*(?:#.*)?$/.exec(s);
      if(!m){if(/^\[\s*["']?plugins/.test(s))return;continue;}
      row=plugin({name:m[2]},'codex');
      if(!row || list.some(p=>p.name===row.name))return;
      list.push(row);
    }else if(row){
      const enabled=/^enabled\s*=\s*(true|false)\s*(?:#.*)?$/.exec(s);
      if(enabled)row.enabled=enabled[1]==='true';
    }
  }
  if(!list.length||list.some(r=>!Object.hasOwn(r,'enabled')))return;
  for(const row of list.slice(0,512)){
    const [name,market]=row.name.split('@');
    const dir=await plainPath(base,['plugins','cache',market,name],false);
    if(!dir)continue;
    const versions=(await fs.readdir(dir,{withFileTypes:true})).filter(e=>e.isDirectory()&&simple(e.name,/^[a-z0-9][a-z0-9._+-]{0,63}$/i));
    if(versions.length===1)row.version=versions[0].name;
  }
  return list;
}

// The installed CLI also keeps local marketplace manifests. Use only its
// registered names and known paths. Never dereference a plugin source.
async function codexCache(home,env,markets,installed){
  const base=env.CODEX_HOME||path.join(home,'.codex');
  const fixed=new Map([
    ['openai-curated',[base,'.tmp','plugins']],
    ['openai-bundled',[base,'.tmp','bundled-marketplaces','openai-bundled']],
    ['openai-primary-runtime',[home,'.cache','codex-runtimes','codex-primary-runtime','plugins','openai-primary-runtime']],
    ['claude-cowork',[base,'plugins','cache','claude-cowork']]
  ]);
  const normalize=name=>name.toLowerCase().replace(/@openai-curated-remote$/,'@openai-curated');
  const seen=new Set(installed.map(p=>normalize(p.name))),list=[];
  for(const {name} of markets.slice(0,64)){
    const root=fixed.get(name)||[base,'.tmp','marketplaces',name];
    const manifest=await metadata(...root,'.agents','plugins','marketplace.json').catch(()=>null);
    if(manifest?.name!==name||!Array.isArray(manifest.plugins))continue;
    for(const p of manifest.plugins.slice(0,5000)){
      if(!simple(p?.name)||p.policy?.installation&&p.policy.installation!=='AVAILABLE')continue;
      if(Array.isArray(p.policy?.products)&&!p.policy.products.includes('CODEX'))continue;
      const key=p.name+'@'+name;
      if(seen.has(normalize(key)))continue;
      seen.add(normalize(key));list.push({name:key});
      if(list.length>=10000)return list;
    }
  }
  return list;
}

async function inventory(options,deps={}) {
  const {id,cwd,catalog=false,signal} = options;
  check(typeof id === 'string' && Object.hasOwn(actions,id) && local(cwd) && typeof catalog === 'boolean');
  signal?.throwIfAborted();
  const result = {id,available:false,actions:[],plugins:[],servers:[],marketplaces:[],catalog:[],skills:[],warnings:[]};
  const available = await (deps.discover || cli.discover)().catch(()=>null);
  signal?.throwIfAborted();
  if (!available?.[id]?.available) {
    result.warnings.push('Install this provider’s CLI to manage extensions.');
    return result;
  }
  result.available = true;
  result.actions = [...actions[id]];
  const invoke = args => (deps.run || run)(options,args,true);
  const home = deps.home || os.homedir(), env = deps.env || process.env;
  async function read(message,fn) {
    try { await fn(); } catch { result.warnings.push(message); }
  }
  await Promise.all([
    read('Plugin list unavailable. Open the native plugin manager to check.',async()=>{
      if(id==='codex'){
        const local=await localCodexPlugins(home,env).catch(()=>null);
        if(local){result.plugins=local;result.localPlugins=true;return;}
      }
      const args = ['plugin','list','--json'];
      if (catalog && id !== 'antigravity') args.push('--available');
      pluginLists(result,JSON.parse(await invoke(args)),catalog);
    }),
    id !== 'antigravity' && read('Marketplace list unavailable.',async()=>{
      const value = JSON.parse(await invoke(['plugin','marketplace','list','--json']));
      const rows = Array.isArray(value) ? value : value.marketplaces;
      check(Array.isArray(rows));
      for (const row of rows) if (simple(row?.name)) {
        const out = {name:row.name};
        if (scopeOf(row.scope)) out.scope = row.scope;
        if (row.scope === 'managed' || protectedMarket(id,row.name)) out.readOnly = true;
        result.marketplaces.push(out);
      }
    }),
    read('Some MCP servers could not be listed. Open the native MCP manager to check.',async()=>{
      if (id === 'codex') codexServers(result,JSON.parse(await invoke(['mcp','list','--json'])));
      if (id === 'claude') await claudeServers(result,cwd,home,env.CLAUDE_CONFIG_DIR);
      if (id === 'antigravity') {
        agyServers(result,await invoke(['mcp','list']));
        configured(result,await metadata(cwd,'.agents','mcp_config.json'),'project');
      }
    }),
    read('Some skill folders could not be scanned.',()=>discoverSkills(result,cwd,home,env))
  ]);
  signal?.throwIfAborted();
  if(id==='codex'&&catalog&&result.localPlugins){
    const cached=await codexCache(home,env,result.marketplaces,result.plugins);
    if(cached.length){result.catalog=cached;result.localCatalog=true;}
    if(!cached.length||options.online===true){
      try{
        const live={id,plugins:[],catalog:[]};
        pluginLists(live,JSON.parse(await invoke(['plugin','list','--json','--available'])),true);
        result.catalog=live.catalog;
        result.plugins=live.plugins;
        result.localCatalog=result.localPlugins=false;
      }catch{
        result.warnings.push(cached.length?'Online refresh did not finish. Showing the local catalog.':'Marketplace unavailable. Open the native plugin manager or install by name.');
      }
    }
  }
  signal?.throwIfAborted();
  await bundled(result,home,env,signal);
  if (id === 'antigravity') await read('Some project plugins could not be listed.',()=>projectPlugins(result,cwd));
  signal?.throwIfAborted();
  return result;
}

module.exports = {inventory,manage,localFiles:{skillDirs,plainPath,readPlain,metadata,localCodexPlugins}};
