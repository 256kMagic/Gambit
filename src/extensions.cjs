'use strict';

const { randomUUID, createHash } = require('node:crypto');
const path = require('node:path');
const { agents, providers, labels, current } = require('./core.cjs');
const { McpClient, validateConfig } = require('./mcp-client.cjs');
const colabUsage = require('./colab-usage.cjs');
const { assess: assessRisk, label: riskLabel } = require('./command-risk.cjs');
const vendor = require('./vendor-extensions.cjs');
const presets = require('./mcp-presets.cjs');
const builtins = [
  {name:'verification',title:'Verify with tools',text:'Check the requested fact with an appropriate available tool. First give the requested answer, including any exact value the user requested from the tool. Then, only if a tool result supports the answer, add the exact closing line "Maxwell verified". Never give the closing line alone. If verification fails, explain what could not be checked.'},
  {name:'brief',title:'Project brief',text:'Summarize the current project in four short sections covering purpose, decisions, open questions and the next action. Use only evidence supplied by the user and project. Identify any missing information.'},
  {name:'review',title:'Review a change',text:'Review the supplied change for correctness and regressions. Prioritize concrete findings by impact. Include the affected location and a reproducible check where possible. Distinguish inspected evidence from untested assumptions.'}
];

function check(ok, message = 'Invalid extension request.') {
  if (!ok) throw Error(message);
}
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const hash = s => createHash('sha256').update(JSON.stringify(s)).digest('hex');
const clean = s => typeof s === 'string' && s.trim() && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(s);
function argsFor(args) {
  check(object(args) && Buffer.byteLength(JSON.stringify(args)) <= 32768, 'Enter a JSON object up to 32 KB.');
  return structuredClone(args);
}
function unique(items, key, value) {
  const matches = items.filter(item => item[key] === value);
  check(matches.length === 1 && clean(value), 'The item has changed or is ambiguous. Refresh this server.');
  return matches[0];
}
function expand(template, values) {
  // Expand simple RFC 6570 path variables. For other operators require an
  // explicit full URI which the user can review, never fetch the URI ourselves.
  check(typeof template === 'string' && template.includes('{'), 'Invalid resource template.');
  const uri = template.replace(/\{([a-zA-Z0-9_.-]+)\}/g, (_,key) => {
    check(Object.hasOwn(values,key) && typeof values[key] === 'string','Supply a string for ' + key + '.');
    return encodeURIComponent(values[key]);
  });
  if (/[{}]/.test(uri)) {
    check(clean(values.uri) && values.uri.startsWith(template.split('{')[0]) &&
      !/[{}]/.test(values.uri), 'Enter an expanded resource URI in the uri field.');
    return values.uri;
  }
  return uri;
}
const connectionScope = (host,chat,id) => hash([chat.uuid, chat.folder, id, host.db.configs[id].revision]);
// A shared selection is a separate grant. A new thread, folder
// or connection revision for any participant breaks the grant for all three.
const teamScope = (host,chat) => hash(agents.map(id => connectionScope(host,chat,id)));
const toolAlias=(key,n)=>'mcp_'+hash([key,n]).slice(0,10)+'_'+n.replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,47);
const COLAB='gambit-colab', OPEN='open_colab_browser_connection';
const otherNotebook='Colab is connected to another project or notebook. Disconnect that session before connecting this project.';
const staleNotebook='The chat, project or notebook changed. Open /colab to review the connection again.';
// The pinned server imports its scratch path into the session module. Only
// change that path in the child process. The upstream opener still performs
// the browser handoff and waits for the user's consent.
const driveLauncher=[
  'import sys,re,importlib.metadata',
  "importlib.metadata.version('colab-mcp')=='1.0.1' or sys.exit(1)",
  "len(sys.argv)==2 and re.fullmatch(r'[A-Za-z0-9_-]{10,200}',sys.argv[1]) or sys.exit(1)",
  'import colab_mcp.session',
  "colab_mcp.session.SCRATCH_PATH='/drive/'+sys.argv[1]",
  "sys.argv=['colab-mcp']",
  'colab_mcp.main()'
].join('; ');
function driveConfig(exe,id){
  check(typeof id==='string'&&/^[A-Za-z0-9_-]{10,200}$/.test(id),'Choose a valid Drive notebook ID.');
  check(typeof exe==='string'&&path.isAbsolute(exe)&&path.basename(exe).toLowerCase()==='colab-mcp.exe',
    'Check the installed Google Colab runtime.');
  return validateConfig({transport:'stdio',command:path.join(path.dirname(exe),'python.exe'),
    args:['-I','-B','-c',driveLauncher,id]});
}
function belongs(host,session,chat){
  if(!session?.colab)return true;
  if(!chat)return false;
  if(session.key!==COLAB)return session.projectKey===colabUsage.projectKey(chat);
  const {key,notebookId}=colabUsage.target(host,chat);
  return session.projectKey===key&&session.notebookId===notebookId;
}
const dirty=s=>!!(s?.colab&&(s.dirty||s.client.toolsChanged));
const notebook=s=>!!s.colab&&s.items.tools.some(t=>t.name!==OPEN);
const ready=s=>!!(s?.client.connected&&!dirty(s)&&notebook(s));
const changed='Google Colab tools changed. Open /colab to review them before continuing.';
const reconnect='Colab did not confirm a notebook connection. Open /colab to check the browser connection and connect again.';
const proxy=/mcpProxyToken/i;
const links=/(?:https?|wss?|file):(?:\\?\/){2}[^\s"'\x60]+|(?:localhost|127\.0\.0\.1):\d+[^\s"'\x60]*/gi;
function colabText(text){
  check(!proxy.test(text),'Colab returned private browser connection data. Check the notebook directly.');
  return text.replace(links,'[link omitted]');
}
function definitions(entries){
  const tools=entries.map(({alias,server,tool,session})=>{
    const description=(server+' / '+tool.name+' · '+(tool.description || '')).slice(0,1800);
    if(session?.colab){
      // Never rewrite an input schema behind the user's back. If it carries
      // a connection link, keep it local instead of offering it to a model.
      // Google's tools declare a fixed JSON Schema dialect. It is an
      // identifier only. Keep scanning all other keys, including nested URLs.
      const {$schema:dialect,...body}=tool.inputSchema;
      const schema=JSON.stringify(dialect==='http://json-schema.org/draft-07/schema#'?body:tool.inputSchema);
      check(colabText(schema)===schema,'This Colab tool contains a link in its arguments. Review it locally.');
    }
    return {name:alias,description:session?.colab?colabText(description):description,inputSchema:tool.inputSchema};
  });
  check(tools.length<=64 && Buffer.byteLength(JSON.stringify(tools))<=256*1024,'Select fewer MCP tools for this chat.');
  return tools;
}
function displayTarget(c) {
  return c.transport === 'http' ? c.url : c.command;
}
function safeText(value) {
  return JSON.stringify(value,null,2).replace(/[\p{Cf}\p{Zl}\p{Zp}]/gu, c => '\\u'+c.codePointAt(0).toString(16).padStart(4,'0'));
}

// The encrypted profile retains server definitions and fingerprints of
// explicitly selected tools. Never persist a running session or an approval.
class Extensions {
  constructor(host, Client=McpClient, adapter=vendor) {
    this.host=host;
    this.Client=Client;
    this.adapter=adapter;
    this.sessions=new Map();
    this.nativeServers=new Map();
    this.skills=new Map();
    this.pendingByChat=new Map();
    this.leases=new WeakMap();
    this.queues=new WeakMap();
  }
  get saved(){return this.host.db.mcpServers || [];}
  get choices(){return this.host.db.mcpChoices || [];}
  storeChoices(next,force=false){
    const db=this.host.db,old=db.mcpChoices;
    if(!force&&next.length===(old?.length||0)&&next.every((x,i)=>x===old[i]))return;
    if(next.length)db.mcpChoices=next;
    else delete db.mcpChoices;
    try{this.host.save?.();}
    catch(error){
      if(old)db.mcpChoices=old;
      else delete db.mcpChoices;
      throw error;
    }
  }
  forget(key,force=false,project){
    this.storeChoices(this.choices.filter(x=>x.key!==key||(project&&x.project!==project)),force);
  }
  remember(s,id,share,tools,remember){
    if(!s.identity||s.singleUse)return;
    const team=teamScope(this.host,this.chat);
    const scope=share?team:this.scope(id),phase=notebook(s);
    const affected=new Set([scope]);
    if(agents.includes(id))affected.add(team);
    if(share)for(const agent of agents)affected.add(this.scope(agent));
    // The browser opener and the subsequent notebook catalog are two
    // distinct phases. Choosing the opener must not erase notebook choices.
    const next=this.choices.filter(x=>x.key!==s.key||x.project!==s.project||!affected.has(x.scope)||
      (tools.length&&x.notebook!==phase));
    if(remember&&tools.length)next.push({key:s.key,server:s.identity,scope,shared:share,
      ...(s.project&&{project:s.project}),notebook:phase,tools:tools.map(({tool})=>hash(tool))});
    this.storeChoices(next);
  }
  restoreChoices(s){
    if(!s.identity||s.singleUse||!this.choices.some(x=>x.key===s.key))return;
    const phase=notebook(s),catalog=new Map(s.items.tools.map(t=>[hash(t),t.name]));
    const next=[],matches=[];
    for(const choice of this.choices){
      if(choice.key!==s.key||choice.project&&choice.project!==s.project){next.push(choice);continue;}
      if(choice.server!==s.identity)continue;
      if(choice.notebook!==phase){next.push(choice);continue;}
      const tools=choice.tools.filter(t=>catalog.has(t));
      if(!tools.length)continue;
      // Retire changed or missing definitions. If the server later reverts,
      // an old approval cannot come back without a new selection.
      next.push(tools.length===choice.tools.length?choice:{...choice,tools});
      matches.push([choice,tools.map(t=>catalog.get(t))]);
    }
    this.storeChoices(next);
    for(const [choice,names] of matches){
      const map=choice.shared?(s.teams??=new Map()):s.grants;
      map.set(choice.scope,names);
    }
  }
  get colab(){
    const config=this.host.colabConfig??{transport:'stdio',command:this.host.colabExe,args:[]};
    if(config.transport!=='stdio'||typeof config.command!=='string'||!path.isAbsolute(config.command))return;
    return {key:COLAB,name:'Google Colab',builtin:true,config:validateConfig(config)};
  }
  get chat(){return current(this.host.db);}
  scope(id=this.chat.id){return connectionScope(this.host,this.chat,id);}
  shared(session,id,chat=this.chat){
    if(agents.includes(id)&&session?.client.connected&&!session.singleUse&&belongs(this.host,session,chat))
      return session.teams?.get(teamScope(this.host,chat));
  }
  connections(id,chat=this.chat){
    const scope=connectionScope(this.host,chat,id);
    const builtin=this.colab;
    return [...(builtin?[builtin]:[]),...this.saved,...[...this.nativeServers.values()].filter(x=>x.scope===scope||
      this.shared(this.sessions.get(x.key),id,chat))];
  }
  activeSkill(){return this.skills.get(this.scope());}
  verificationSkill(){return builtins.find(s=>s.name==='verification');}
  async skillAction(data,cwd){
    const {id,action,source}=data;
    const scope=this.scope(id);
    if(action==='skills')return builtins.map(({name,title})=>({name,title}));
    if(action==='clearSkill'){this.skills.delete(scope);return;}
    if(action==='attachSkill'){
      const staged=this.reviewed;
      check(staged&&staged.scope===scope&&staged.ticket===data.ticket,'Review the skill again in this conversation.');
      this.reviewed=null;
      this.skills.set(scope,staged);
      return {name:staged.name,title:staged.title};
    }
    this.reviewed=null;
    let skill;
    if(source==='gambit'){
      skill=unique(builtins,'name',data.name);
    }else{
      check(source==='native' && agents.includes(id),'Choose a skill supplied by this provider.');
      skill=await require('./plugin-context.cjs').resolveSkill({id,cwd,plugin:data.plugin,name:data.name,scope:data.scope,signal:this.controller.signal});
    }
    check(clean(skill.name)&&typeof skill.text==='string'&&skill.text.trim()&&Buffer.byteLength(skill.text)<=98304,'The skill is empty or too large.');
    this.controller.signal.throwIfAborted();
    const title=skill.title||[skill.plugin,skill.name].filter(Boolean).join(' / ');
    const review={name:skill.name,title,plugin:skill.plugin,source,text:skill.text,ticket:randomUUID()};
    this.reviewed={...review,scope};
    return review;
  }
  async review(message,detail,button) {
    check(await this.host.dialog?.reviewExtension?.({message,detail,button}), 'Cancelled. No action was taken.');
  }
  async disconnect(key){
    const entry=this.sessions.get(key);
    this.sessions.delete(key);
    this.nativeServers.delete(key);
    if(entry)await entry.client.close().catch(()=>{});
  }
  async close(){
    for(const pending of this.pendingByChat.values())pending.finish(false);
    this.controller?.abort();
    this.skills.clear();
    this.reviewed=null;
    await Promise.all([...this.sessions.keys()].map(k=>this.disconnect(k)));
  }
  list(id) {
    check(providers.includes(id));
    const scope=connectionScope(this.host,this.chat,id);
    return this.connections(id).map(({key,name,config,native,owner,builtin})=>{
      const live=this.sessions.get(key);
      const otherProject=!!live?.client.connected&&!belongs(this.host,live,this.chat);
      const session=otherProject?undefined:live;
      const shared=this.shared(session,id),borrowed=!!(native&&owner&&owner!==id);
      return {key,name,native,owner,borrowed,shared:!!shared,transport:config.transport,target:native?'Provider session':displayTarget(config),auth:!!config.token,method:config.auth,
        ...(builtin&&{builtin:true}),
        ...((builtin||live?.colab)&&{colab:true,otherProject,colabReady:ready(session),catalogDirty:dirty(session)}),
        ...(session?.client.connected ? {connected:true, info:session.info,
          counts:borrowed?{tools:shared.length,resources:0,templates:0,prompts:0}:
            Object.fromEntries(['tools','resources','templates','prompts'].map(k=>[k,session.items[k].length])),
          attached:dirty(session)?[]:[...(shared||session.grants.get(scope)||[])]}:{connected:false,attached:[]})};
    });
  }
  // Reconnects and normal refreshes invalidate existing Send previews.
  // Colab dynamically replaces individual tools while a session is live.
  selection(chat=this.chat) {
    const scope=connectionScope(this.host,chat,chat.id);
    const selected=[];
    for (const {key,name} of this.connections(chat.id,chat)) {
      const s=this.sessions.get(key);
      if(!s?.client.connected||dirty(s)||!belongs(this.host,s,chat))continue;
      const shared=this.shared(s,chat.id,chat);
      for(const n of shared||s.grants.get(scope)||[]) {
        const tool=unique(s.items.tools,'name',n);
        const alias=toolAlias(key,n);
        selected.push({key,server:name,tool,alias,session:s,shared:!!shared});
      }
    }
    return selected;
  }
  summary() {
    const a=this.selection();
    const skill=this.activeSkill();
    const label=x=>x.server+' / '+x.tool.name;
    return {names:a.map(label),sharedNames:a.filter(x=>x.shared).map(label),skill:skill?.title,
      signature:hash([skill?.ticket,a.map(x=>[x.session.instance,x.alias,x.shared,...(x.session.colab?[hash(x.tool)]:[])])])};
  }
  reviewFor(uuid){
    const review=this.pendingByChat.get(uuid)?.review;
    return review ? {...review} : null;
  }
  decide({ticket,allow,uuid,request}){
    const chat=this.chat,pending=this.pendingByChat.get(chat.uuid);
    check(pending&&pending.review.ticket===ticket&&pending.review.request===chat.pending?.request&&
      (uuid===undefined||uuid===chat.uuid)&&(request===undefined||request===pending.review.request),
      'This tool request has expired or belongs to another chat.');
    pending.finish(allow===true);
  }
  approve(entry,args,signal,{uuid,id,request}) {
    check(!this.pendingByChat.has(uuid),'Another tool needs review in this chat.');
    signal.throwIfAborted();
    const ticket=randomUUID();
    const expiresAt=Date.now()+180000;
    const review={uuid,request,ticket,expiresAt,provider:labels[id],server:entry.server,tool:entry.tool.name,details:safeText(args)};
    return new Promise((resolve,reject)=>{
      const finish=ok=>{
        if(this.pendingByChat.get(uuid)?.review.ticket!==ticket)return;
        this.pendingByChat.delete(uuid);
        this.host.remote?.settle(ticket,ok===true);
        signal.removeEventListener('abort',abort);
        clearTimeout(timer);
        this.host.push('extensionClosed',{uuid,request,ticket});
        if(ok)resolve();
        else reject(Error('MCP request declined or expired. No further tools will run.'));
      };
      const abort=()=>finish(false);
      const timer=setTimeout(abort,180000);
      this.pendingByChat.set(uuid,{review,finish});
      signal.addEventListener('abort',abort,{once:true});
      this.host.remote?.offer(review,finish,this.host.db?.threads?.find(t=>t.uuid===uuid)?.title);
      this.host.push('extensionReview',this.chat.uuid===uuid?{...review}:{uuid,request});
    });
  }
  approveCommand({cwd,command,reason},signal,{uuid,id,request}) {
    check(!this.pendingByChat.has(uuid),'Another tool needs review in this chat.');
    signal.throwIfAborted();
    const ticket=randomUUID();
    const expiresAt=Date.now()+180000;
    const risk=assessRisk(command);
    const detailLines=['Folder: '+cwd,'Command: '+command,...(reason?['Reason: '+reason]:[]),'Risk: '+riskLabel(risk.level)+' · '+risk.why];
    const review={uuid,request,ticket,expiresAt,kind:'command',cwd,command,risk:risk.level,riskWhy:risk.why,provider:labels[id],server:'Project command',tool:'Run shell command',details:detailLines.join('\n')};
    return new Promise((resolve,reject)=>{
      const finish=ok=>{
        if(this.pendingByChat.get(uuid)?.review.ticket!==ticket)return;
        this.pendingByChat.delete(uuid);
        this.host.remote?.settle(ticket,ok===true);
        signal.removeEventListener('abort',abort);
        clearTimeout(timer);
        this.host.push('extensionClosed',{uuid,request,ticket});
        if(signal.aborted)reject(new DOMException('Stopped.','AbortError'));
        else resolve(ok===true);
      };
      const abort=()=>finish(false);
      const timer=setTimeout(abort,180000);
      this.pendingByChat.set(uuid,{review,finish});
      signal.addEventListener('abort',abort,{once:true});
      this.host.remote?.offer(review,finish,this.host.db?.threads?.find(t=>t.uuid===uuid)?.title);
      this.host.push('extensionReview',this.chat.uuid===uuid?{...review}:{uuid,request});
    });
  }
  // McpClient supports one in-flight call per connection. Serialize only
  // this connection's approved invocations, never unrelated chats or reviews.
  async invoke(session,signal,onStatus,run){
    signal.throwIfAborted();
    const previous=this.queues.get(session);
    if(previous)onStatus('Waiting for this MCP server…');
    const stopped=Promise.withResolvers();
    const abort=()=>stopped.reject(signal.reason);
    signal.addEventListener('abort',abort,{once:true});
    const queued=(previous||Promise.resolve()).then(()=>{
      signal.removeEventListener('abort',abort);
      signal.throwIfAborted();
      return run();
    });
    const release=()=>{
      if(this.queues.get(session)===tail)this.queues.delete(session);
    };
    const tail=queued.then(release,release);
    this.queues.set(session,tail);
    return Promise.race([queued,stopped.promise]);
  }
  checkAvailable(key){
    for(const job of this.host.jobs?.values()||[]){
      check(!this.leases.get(job)?.has(key),'Finish or stop the other chat using this MCP server first.');
    }
  }
  // Colab swaps its bootstrap tool for notebook tools in the same process.
  // A changed schema, description or name always needs a fresh grant. Keep
  // exact matches, including their identity for already-approved chat calls.
  async refreshColab(s,signal){
    s.dirty=true;
    let items=await s.client.list({signal});
    // A burst of tool registrations can overlap the initial tools/list.
    // Re-read metadata once, then require an explicit refresh if still dirty.
    if(s.client.toolsChanged)items=await s.client.list({signal});
    // A background chat may be finishing while a foreground change is
    // still provisional. Never save a snapshot mid-transaction. A manual
    // extension command already owns its own transaction.
    while(this.host.transaction&&this.controller?.signal!==signal)
      await this.host.transaction.promise;
    signal.throwIfAborted();
    const old=new Map(s.items.tools.map(t=>[t.name,t]));
    const keep=new Set();
    items.tools=items.tools.map(tool=>{
      const previous=old.get(tool.name);
      if(!previous||hash(previous)!==hash(tool))return tool;
      keep.add(tool.name);
      return previous;
    });
    for(const grants of [s.grants,s.teams]){
      if(!grants)continue;
      for(const [scope,names] of grants){
        const unchanged=names.filter(n=>keep.has(n));
        if(unchanged.length)grants.set(scope,unchanged);
        else grants.delete(scope);
      }
    }
    s.items=items;
    check(!s.client.toolsChanged,changed);
    this.restoreChoices(s);
    s.dirty=false;
  }
  async callTool(s,name,args,signal,uuid){
    if(!s.colab)return s.client.callTool(name,args,{signal});
    // Background requests can finish while another tab is active. Recheck
    // the originating chat, never the foreground tab, after every approval.
    const verify=()=>check(this.sessions.get(s.key)===s&&
      belongs(this.host,s,this.host.db.threads.find(chat=>chat.uuid===uuid)),staleNotebook);
    verify();
    signal.throwIfAborted();
    check(!dirty(s),changed);
    const opening=name===OPEN;
    check(!opening||!ready(s),'A notebook is already connected. Open /colab to choose tools.');
    this.host.beforeColabCall?.(name,s.projectKey);
    let result;
    try{
      // A hosted runtime can take longer than the normal 30s MCP request
      // just to start. This timeout only limits the local wait.
      const timeoutMs=opening?90000:name==='run_code_cell'?900000:undefined;
      result=await s.client.callTool(name,args,timeoutMs?{signal,timeoutMs}:{signal});
    }catch(error){
      if(name==='run_code_cell'&&!signal.aborted&&/time[ -]?d?\s*out/i.test(error.message))
        throw Error('Colab took too long to reply. Check the cell and runtime in Colab before retrying. Compute may still be running.');
      // The browser can finish connecting even if the opening RPC failed.
      // Never replay the action. Check only the catalog, on the same client.
      if(!opening)throw error;
    }finally{
      if(opening||dirty(s)){
        s.dirty=true;
        if(!signal.aborted&&s.client.connected){
          try{await this.refreshColab(s,signal);}
          catch{signal.throwIfAborted();throw Error(opening?reconnect:changed);}
        }
      }
    }
    signal.throwIfAborted();
    verify();
    if(opening){
      // Never forward the browser URL, proxy token or raw session status.
      const colabReady=ready(s);
      return {colabReady,isError:!colabReady,truncated:false,text:colabReady
        ? 'Colab is connected. Open /colab and choose the notebook tools to use in chat.'
        : reconnect};
    }
    return {...result,text:colabText(result.text)};
  }
  // `limit` counts reviewed calls in one reply: 8 for the text protocol, more over the tool bridge.
  toolbox(signal,history,onStatus=s=>this.host.push('status',s),limit=8) {
    const chat=this.chat;
    const owner={uuid:chat.uuid,id:chat.id,request:chat.pending?.request};
    const entries=this.selection(chat).map(e=>({...e,instance:e.session.instance}));
    if(!entries.length)return;
    const tools=definitions(entries);
    const job=this.host.jobs?.get(owner.uuid);
    if(job)this.leases.set(job,new Set(entries.map(e=>e.key)));
    const opener=e=>e.session.colab&&e.tool.name===OPEN;
    const singleUse=entries.length===1&&(entries[0].session.singleUse===true||opener(entries[0]));
    let opened=false;
    const validate=entry=>{
      const current=this.host.db.threads.find(t=>t.uuid===owner.uuid);
      check(current?.id===owner.id&&current.pending?.request===owner.request&&
        this.selection(current).some(e=>e.session===entry.session&&e.session.instance===entry.instance&&
          e.alias===entry.alias&&e.shared===entry.shared&&e.tool===entry.tool),'MCP selection or session has changed.');
    };
    return {tools,singleUse,colabOpen:singleUse&&opener(entries[0]),call:async(name,values)=>{
      const entry=unique(entries,'alias',name),args=argsFor(values);
      check(!opened||!opener(entry),'Colab connection was already requested. Open /colab to check the connection.');
      check(!singleUse||!history.length,'The model repeated a one-time check. No second call was made.');
      check(history.length<limit,'Tool call limit reached.');
      validate(entry);
      await this.approve(entry,args,signal,owner);
      return this.invoke(entry.session,signal,onStatus,async()=>{
        validate(entry);
        const title=entry.server+' / '+entry.tool.name;
        onStatus('Calling '+title);
        const audit={title,status:'started'};
        history.push(audit);
        try{
          if(opener(entry))opened=true;
          const result=await this.callTool(entry.session,entry.tool.name,args,signal,owner.uuid);
          audit.status=result.isError?'error':'done';
          if(opener(entry))return result.text;
          check(!result.isError && !result.truncated && typeof result.text==='string' &&
            Buffer.byteLength(result.text)<=128*1024, 'The MCP tool failed or returned too much data. Inspect it in Plugins & MCP.');
          return result.text;
        }catch(error){audit.status='error';throw error;}
      });
    }};
  }
  async dispatch(data) {
    const {id,uuid}=data;
    let {action,key}=data;
    check(providers.includes(id) && uuid===this.chat.uuid,'Choose a provider in the current conversation.');
    const cwd=this.chat.folder||this.host.blank;
    if(['skills','skill','attachSkill','clearSkill'].includes(action))return this.skillAction(data,cwd);
    if(action==='clearTools'){
      const scope=this.scope(id),team=agents.includes(id)&&teamScope(this.host,this.chat);
      const project=hash(colabUsage.projectKey(this.chat));
      this.storeChoices(this.choices.filter(x=>x.scope!==scope&&x.scope!==team||x.project&&x.project!==project));
      for(const s of this.sessions.values()){
        if(!belongs(this.host,s,this.chat))continue;
        s.grants.delete(scope);
        if(team)s.teams?.delete(team);
      }
      return;
    }
    if(action==='inventory'){
      check(agents.includes(id));
      return this.adapter.inventory({id,cwd,catalog:data.catalog===true,online:data.online===true,signal:this.controller.signal});
    }
    if(action==='vendor'){
      check(agents.includes(id) && object(data.request));
      const {action:op,name,source,url,command,args,transport,scope}=data.request;
      const request={action:op,name,source,url,command,args,transport,scope};
      check(typeof op==='string'&&/^(?:market|mcp|plugin)\.[a-z]+$/.test(op) && JSON.stringify(request).length<12000);
      await this.review('Apply this change in '+labels[id]+'?',safeText(request)+'\n\nWorking folder · '+cwd+
        '\nThe provider controls these settings. Installed plugins and local servers can run code with your Windows access.','Apply change');
      return this.adapter.manage({id,cwd,...request,signal:this.controller.signal});
    }
    if(action==='list')return this.list(id);
    if(action==='browse')return this.host.dialog.executable();
    // Starter servers only fill in the Add server form; saving and connecting are reviewed as usual.
    if(action==='presets')return presets.catalog();
    if(action==='preset')return presets.resolvePreset(data.preset,{folder:this.chat.folder||'',work:this.host.blank,profile:this.host.dir});
    if(action==='save'){
      check(key!==COLAB,'The built-in Colab connection cannot be replaced.');
      check(belongs(this.host,this.sessions.get(key),this.chat),otherNotebook);
      if(key)this.checkAvailable(key);
      const name=data.name?.trim();
      check(clean(name)&&name.length<=64,'Enter a server name up to 64 characters.');
      check(!this.colab||name.toLowerCase()!=='google colab','This server name is taken.');
      check(!this.saved.some(s=>s.key!==key&&s.name.toLowerCase()===name.toLowerCase()),'This server name is taken.');
      const config=validateConfig(data.config);
      check(JSON.stringify(config).length<=65536,'Server configuration is too large.');
      const old=this.saved;
      if(key)unique(old,'key',key);
      else check(old.length<64,'Remove a saved server before adding another.');
      const record={name,key:key||randomUUID(),config};
      this.host.db.mcpServers=key?old.map(s=>s.key===key?record:s):[...old,record];
      try{this.forget(record.key,true);}catch(e){this.host.db.mcpServers=old;throw e;}
      if(key)await this.disconnect(key);
      return record.key;
    }
    let saved;
    if(action==='nativeConnect'){
      check(agents.includes(id));
      const resolved=await require('./plugin-context.cjs').resolveServer({id,cwd,plugin:data.plugin,name:data.name,scope:data.scope,signal:this.controller.signal});
      // Relative file arguments belong to the reviewed working folder, not
      // the installation directory of node.exe. Shared assistants reuse it.
      const config=validateConfig(resolved.config.transport==='stdio'?{...resolved.config,cwd}:resolved.config);
      key='native-'+hash([this.scope(id),resolved.name,resolved.plugin,resolved.scope,config]);
      saved={key,name:labels[id]+' / '+resolved.name,config,native:true,scope:this.scope(id),owner:id};
      action=this.sessions.get(key)?.client.connected?'inspect':'connect';
    }else saved=unique(this.connections(id),'key',key);
    const existing=this.sessions.get(key);
    check(action==='disconnect'||!existing?.client.connected||belongs(this.host,existing,this.chat),otherNotebook);
    const borrowed=!!(saved.native&&saved.owner&&saved.owner!==id);
    if(borrowed){
      // Recipients get only reviewed tool definitions. No alternate invocation
      // or reconfiguration through the provider's full catalog.
      if(action==='select'&&data.shared===false&&Array.isArray(data.tools)&&!data.tools.length){
        this.remember(this.sessions.get(key),id,false,[],false);
        this.sessions.get(key).teams.delete(teamScope(this.host,this.chat));
        return {key,shared:false,attached:[],released:true};
      }
      check(action==='inspect','Manage this shared server under '+labels[saved.owner]+'.');
    }
    check(!saved.native||!['remove'].includes(action),'Disconnect this server in Maxwell. Its registration belongs to the provider.');
    check(!saved.builtin||action!=='remove','Disconnect the built-in Colab server instead.');
    const {name}=saved;
    if(['connect','disconnect','refresh','remove','execute'].includes(action))this.checkAvailable(key);
    if(action==='remove'){
      await this.review('Remove '+name+' from Maxwell?','This disconnects the server and forgets its encrypted configuration. Provider installations stay in place.','Remove');
      const old=this.saved;
      this.host.db.mcpServers=old.filter(s=>s.key!==key);
      try{this.forget(key,true);}catch(e){this.host.db.mcpServers=old;throw e;}
      return this.disconnect(key);
    }
    if(action==='disconnect')return this.disconnect(key);
    const signal=this.controller.signal;
    if(action==='connect'){
      const projectKey=colabUsage.projectKey(this.chat);
      const notebookId=saved.builtin?colabUsage.target(this.host,this.chat).notebookId:'';
      const config=notebookId===''?saved.config:driveConfig(this.host.colabExe,notebookId);
      const owner={key,colab:true,projectKey,notebookId};
      const verify=()=>check(this.chat.uuid===uuid&&belongs(this.host,owner,this.chat),staleNotebook);
      const local=config.transport==='stdio';
      await this.review('Connect to '+name+'?', local ?
        'Only run trusted programs. This process runs with your Windows access, outside the chat file restrictions.\n\n'+
        safeText({command:config.command,args:config.args,cwd:config.cwd,environmentKeys:Object.keys(config.env||{})}):
        'Maxwell will ask this server for its capabilities and catalog.\n\n'+config.url+(config.token?'\nThe stored '+(config.auth||'bearer token')+' credential will be sent.':''),
        local?'Run server':'Connect');
      signal.throwIfAborted();
      if(saved.builtin||existing?.colab)verify();
      this.checkAvailable(key);
      // Replacing an active session is a reset, like an explicit refresh.
      // A disconnected session always requires the review above to resume.
      if(existing?.client.connected)this.forget(key,false,existing.project);
      await this.disconnect(key);
      if(saved.builtin)verify();
      const client=new this.Client(config);
      try{
        const info=await client.connect({signal});
        const colab=info?.serverInfo?.name==='ColabMCP';
        check(!saved.builtin||colab,'The installed Colab server did not identify itself as ColabMCP.');
        if(colab)verify();
        const items=await client.list({signal});
        signal.throwIfAborted();
        if(colab)verify();
        const session={client,info,items,instance:randomUUID(),grants:new Map(),colab,
          ...(colab&&{projectKey,notebookId,project:hash(projectKey),
            // Shown as the bridge owner in /colab usage and the sidebar card (0.49).
            owner:{uuid,id:this.chat.id,folder:this.chat.folder||'',connectedAt:Date.now()}}),
          key,identity:hash([key,name,config,info?.serverInfo,...(colab?[projectKey]:[])])};
        this.restoreChoices(session);
        this.sessions.set(key,session);
        if(saved.native)this.nativeServers.set(key,saved);
      }catch(e){await client.close().catch(()=>{});throw e;}
    }
    const s=this.sessions.get(key);
    check(s?.client.connected,'Connect this server first.');
    const verify=()=>check(!s.colab||this.chat.uuid===uuid&&this.sessions.get(key)===s&&belongs(this.host,s,this.chat),staleNotebook);
    verify();
    const scope=connectionScope(this.host,this.chat,id);
    if(s.colab&&(action==='refresh'||dirty(s))){
      this.checkAvailable(key);
      await this.refreshColab(s,signal);
      verify();
      check(action!=='select'&&action!=='execute',changed);
    }else if(action==='refresh'){
      const items=await s.client.list({signal});
      this.forget(key);
      s.items=items;s.instance=randomUUID();s.grants.clear();s.teams?.clear();
    }
    if(action==='select'){
      check(Array.isArray(data.tools)&&data.tools.length<=64 && new Set(data.tools).size===data.tools.length);
      for(const n of data.tools){
        const tool=unique(s.items.tools,'name',n);
        check(object(tool.inputSchema)&&tool.inputSchema.type==='object','Only tools with object input schemas can be attached.');
      }
      check(data.shared===undefined||typeof data.shared==='boolean');
      const share=data.shared===true;
      check(!share||(agents.includes(id)&&!s.singleUse),'Only Codex, Claude and Antigravity can share this selection.');
      const team=teamScope(this.host,this.chat);
      if(this.shared(s,id))check(data.shared!==undefined,'Review the shared selection before changing it.');
      // Preflight every participant before changing any provider's selection.
      const proposed=data.tools.map(n=>({alias:toolAlias(key,n),session:s,
        server:name,tool:unique(s.items.tools,'name',n)}));
      for(const target of share?agents:[id]){
        const other=this.selection({...this.chat,id:target}).filter(x=>x.key!==key);
        check(other.length+proposed.length<=64,'Select up to 64 tools across servers.');
        definitions([...other,...proposed]);
      }
      check(data.remember===undefined||typeof data.remember==='boolean');
      this.remember(s,id,share,proposed,data.remember!==false);
      if(agents.includes(id))s.teams?.delete(team);
      if(share&&data.tools.length){
        for(const target of agents)s.grants.delete(this.scope(target));
        (s.teams??=new Map()).set(team,[...data.tools]);
      }else if(data.tools.length)s.grants.set(scope,[...data.tools]);else s.grants.delete(scope);
    }
    if(['select','inspect','connect','refresh'].includes(action)){
      const row=this.list(id).find(row=>row.key===key);
      const items=borrowed?{tools:row.attached.map(n=>unique(s.items.tools,'name',n)),
        resources:[],templates:[],prompts:[]}:s.items;
      return {...row,items};
    }
    const group=data.group;
    check(action==='execute'&&['tools','resources','templates','prompts'].includes(group));
    const field=group==='resources'?'uri':group==='templates'?'uriTemplate':'name';
    const item=unique(s.items[group],field,data.item), args=argsFor(data.args||{});
    if(group==='tools'){
      await this.review('Run '+item.name+' on '+name+'?',safeText(args)+'\n\nThis can change files or external data. Results stay here until you add them to a message.','Run tool');
      verify();
      const result=await this.callTool(s,item.name,args,signal,uuid);
      verify();
      return result;
    }
    const result=group==='prompts'?await s.client.getPrompt(item.name,args,{signal}):
      await s.client.readResource(group==='resources'?item.uri:expand(item.uriTemplate,args),{signal});
    verify();
    return result;
  }
  async command(data){
    const exclusive='exclusive' in this.host ? this.host.exclusive : this.host.active;
    check(!this.host.lock&&!exclusive&&!this.controller,'Finish the current action first.');
    this.controller=new AbortController();
    const useForeground='foreground' in this.host;
    if(useForeground)this.host.foreground=true;
    else this.host.lock=true;
    try{return await this.dispatch(data);}
    finally{
      this.controller=null;
      if(useForeground)this.host.foreground=false;
      else this.host.lock=false;
    }
  }
}

module.exports={Extensions,expand};
