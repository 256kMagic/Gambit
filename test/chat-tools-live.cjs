'use strict';

// Run with Electron. A real request requires --live and an explicit list of
// providers. --offline runs the same isolated Maxwell Host and local stdio MCP
// server with simulated model output. Never write to the installed profile.
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const server = 'Maxwell verification';
const tool = 'read_test_code';
const marker = 'Maxwell verified';
const ids = ['codex','claude','antigravity','nyquest','openai','anthropic','local'];
const question = [
  'This is a read-only Maxwell chat test. Use the one supplied Maxwell tool whose name ends with read_test_code exactly once, with an empty arguments object.',
  'Do not use the terminal, files, web, native tools or other services. Before a result is supplied, request the tool. After the result, answer with the exact returned code and follow the selected skill’s final-answer instructions. Do not make another tool request.'
].join(' ');

function fixture(code) {
  if(!/^PROOF-[a-f0-9]{24}$/.test(code))process.exit(2);
  const readline=require('node:readline');
  let used=false;
  readline.createInterface({input:process.stdin}).on('line',line=>{
    const {method,id,params}=JSON.parse(line);
    const send=result=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,result})+'\n');
    if(method==='server/discover')return send({
      supportedVersions:['2026-07-28'],capabilities:{tools:{}},
      _meta:{'io.modelcontextprotocol/serverInfo':{name:'Maxwell check',version:'1'}}
    });
    if(method==='tools/list')return send({tools:[{name:tool,
      description:'Read the one-time verification code for this test. Requires no arguments.',
      inputSchema:{type:'object',properties:{},additionalProperties:false}}]});
    if(method==='tools/call'&&!used&&params.name===tool&&JSON.stringify(params.arguments)==='{}'){
      used=true;
      return send({content:[{type:'text',text:code}]});
    }
    process.exit(3);
  });
}

function options(args){
  const param=key=>args.find(x=>x.startsWith('--'+key+'='))?.split('=')[1];
  const live=args.includes('--live');
  const selected=param('providers')?.split(',') || (live?[]:ids);
  const source=param('skill-source')||'gambit';
  if(live===args.includes('--offline') || !selected.length ||
    selected.some(id=>!ids.includes(id)) || new Set(selected).size!==selected.length ||
    !['gambit','project'].includes(source))throw Error('options');
  return {selected,live,source,archive:args.includes('--archive'),stage:args.includes('--stage'),skill:!args.includes('--no-skill')};
}

function reason(error) {
  const s=String(error?.message || error || '');
  if(/quota|capacity|429|rate limit|limit reached/i.test(s))return 'quota-or-limit';
  if(/sign.in|log.in|authentication|credential|key|401|403/i.test(s))return 'connection-or-sign-in';
  if(/timed out|timeout|stopped|abort/i.test(s))return 'stopped-or-timeout';
  if(/network|connect|unreachable|endpoint/i.test(s))return 'connection-unavailable';
  if(/model|unsupported/i.test(s))return 'model-or-feature-unavailable';
  if(/malformed|tool|mcp/i.test(s))return 'tool-request-failed';
  return 'check-provider';
}

function fakeModel(agents){
  // An offline answer uses only the actual tool reply, never the parent nonce.
  const answer=(prompt,code)=>code+(prompt.includes(marker)?'\n'+marker:'');
  return {
    cli:{
      discover:async()=>Object.fromEntries(agents.map(id=>[id,{available:true}])),
      async runCli({prompt}){
        const tag=prompt.match(/gambit_[a-f0-9]{32}/)?.[0];
        const name=prompt.match(/mcp_[a-f0-9]{10}_read_test_code/)?.[0];
        const code=prompt.match(/PROOF-[a-f0-9]{24}/)?.[0];
        return {text:code?answer(prompt,code):JSON.stringify({[tag]:{name,arguments:{}}})};
      }
    },
    api:{async runApi({toolbox,prompt}){
      const result=await toolbox.call(toolbox.tools[0].name,{});
      return {text:answer(prompt,result)};
    }}
  };
}

async function check(id,ctx){
  const {opt,Host,cli,api,agents,vault,root,defaults}=ctx;
  const name='gambit-smoke-test', project=agents.includes(id)&&opt.source==='project';
  const out={id,mode:opt.live?'live':'offline',skill:opt.skill?(project?'project':'gambit'):'off',
    status:'failed',reviews:0,approved:0,tools:0,proof:false,marker:false};
  const skip=why=>Object.assign(out,{status:'skipped',why});
  if(opt.live&&!agents.includes(id)){
    if(id!=='local'&&!process.env[defaults[id].keyEnv])return skip('no-api-connection');
  }
  const temp=fs.mkdtempDisposableSync(path.join(root,'probe-'));
  let host,timer,step='setup',timedOut=false,permitStart=false;
  const code='PROOF-'+randomBytes(12).toString('hex');
  const command=path.resolve(process.env.ProgramFiles||'C:\\Program Files','nodejs','node.exe');
  const args=[__filename,'--fixture',code];
  try{
    if(!fs.statSync(command).isFile())throw Error('node');
    host=new Host({dir:temp.path,vault:await ctx.createVault({storage:vault,dir:temp.path}),cli,api,readMeters:async()=>({}),
      dialog:{reviewExtension:async({message,detail,button})=>{
        const ok=permitStart&&button==='Run server'&&message==='Connect to '+server+'?'&&
          detail.endsWith(JSON.stringify({command,args,environmentKeys:[]},null,2));
        permitStart=false;
        return ok;
      }},
      push(event,data){
        if(event!=='extensionReview')return;
        const allow=++out.reviews===1&&data.server===server&&data.tool===tool&&data.details==='{}'&&data.provider===host.view().labels[id];
        if(allow)out.approved++;
        void host.command('extensionDecision',{ticket:data.ticket,allow}).catch(()=>host.active?.abort());
      }
    });
    const commandHost=host.command.bind(host);
    host.db.prefs.readLogs=false;host.db.prefs.autoQuota=false;
    await host.scan();
    await commandHost('switch',{id});
    if(agents.includes(id)){
      if(!host.clis[id]?.available)return skip('cli-unavailable');
      if(opt.live){
        await host.status(id);
        if(host.sessions[id]===false)return skip('cli-not-signed-in');
      }
    }else{
      if(!opt.live)host.db.secrets[id]='offline';
      if(opt.live&&id==='local'){
        try{
          const local=host.options(id);
          const list=await api.checkApi(local);
          if(!list.models.length)return skip('no-local-model');
          if(!list.models.includes(local.model||defaults.local.model))return skip('configured-local-model-unavailable');
        }catch{return skip('local-endpoint-unavailable');}
      }
      if(opt.live&&!host.view().connections[id].available)return skip('no-api-connection');
    }
    const {uuid}=host.view().chat;
    const ext=(action,data={})=>commandHost('extension',{uuid,id,action,...data});
    step='mcp';
    const handle=await ext('save',{name:server,config:{transport:'stdio',command,args}});
    permitStart=true;
    const info=await ext('connect',{key:handle});
    if(info.counts.tools!==1||info.items.tools[0].name!==tool)throw Error('fixture');
    await ext('select',{key:handle,tools:[tool]});
    if(opt.skill){
      step='skill';
      if(project){
        const dir=path.join(host.blank,id==='claude'?'.claude':'.agents','skills',name);
        fs.mkdirSync(dir,{recursive:true});
        fs.writeFileSync(path.join(dir,'SKILL.md'),'---\nname: '+name+'\ndescription: Check the synthetic Maxwell tool reply.\n---\nOnly after successful verification tool use, append a final line reading exactly "'+marker+'".\n',{flag:'wx'});
      }
      const skill=await ext('skill',project?{source:'native',name,scope:'project'}:{source:'gambit',name:'verification'});
      if(!skill.ticket||!skill.text?.includes(marker))throw Error('verification skill not available');
      await ext('attachSkill',{ticket:skill.ticket});
    }
    step='preview';
    const preview=await commandHost('preview',{text:question});
    if(preview.count||preview.mcp.names.length!==1||preview.prompt.includes(code)||(preview.skill?.text?.includes(marker)===true)!==opt.skill)
      throw Error('invalid preview');
    step='send';
    timer=setTimeout(()=>{timedOut=true;host.active?.abort();},150000);
    const view=await commandHost('send',{text:question,signature:preview.signature});
    const turn=view.chat.turns.at(-1);
    out.tools=turn?.mcp?.filter(t=>t.status==='done'&&t.title===server+' / '+tool).length||0;
    out.proof=turn?.answer?.includes(code)===true;
    out.marker=turn?.answer?.split(/\r?\n/).some(s=>s.trim()===marker)===true;
    if(view.chat.failure)out.why=timedOut?'deadline':reason(view.chat.failure);
    else if(out.reviews!==1||out.approved!==1||out.tools!==1)out.why='expected-one-reviewed-call';
    else if(!out.proof)out.why='missing-nonce';
    else if(opt.skill&&!out.marker)out.why='missing-skill-marker';
    else out.status='pass';
  }catch(error){out.why=step+'-'+reason(error);}
  finally{
    clearTimeout(timer);
    host?.active?.abort();
    await host?.extensions.close();
    if(path.dirname(temp.path)!==root||!/^probe-[a-z0-9]{6}$/i.test(path.basename(temp.path)))throw Error('invalid temporary path');
    temp.remove();
  }
  return out;
}

async function run(opt){
  const {app,safeStorage}=require('electron');
  const base=path.resolve(__dirname,'..');
  const src=opt.archive?path.join(base,'dist',opt.stage?'Maxwell-next':'Maxwell','resources/app.asar/src'):path.join(base,'src');
  const {Host}=require(path.join(src,'host.cjs'));
  const {agents}=require(path.join(src,'core.cjs'));
  const api=require(path.join(src,'api.cjs')),cli=require(path.join(src,'cli.cjs'));
  const root=path.join(base,'dist');
  fs.mkdirSync(root,{recursive:true});
  if(!fs.lstatSync(root).isDirectory())throw Error('invalid workspace');
  app.setPath('userData',fs.mkdtempSync(path.join(app.getPath('temp'),'gambit-chat-check-')));
  await app.whenReady();
  if(opt.live)cli.configureAgy(path.join(root,'tools','agy.exe'));
  const context={opt,root,Host,agents,vault:safeStorage,createVault:require(path.join(src,'vault.cjs')).createVault,defaults:api.defaults,...(opt.live?{cli,api}:fakeModel(agents))};
  const results=await Promise.all(opt.selected.map(async id=>{
    const result=await check(id,context);
    console.log(JSON.stringify(result));
    return result.status;
  }));
  app.exit(results.includes('failed')?1:results.includes('pass')?0:2);
}

if(process.argv[2]==='--fixture')fixture(process.argv[3]);
else {
  Promise.resolve().then(()=>run(options(process.argv.slice(2)))).catch(()=>{
    console.error('Chat test unavailable. Use Electron with --offline or --live --providers=codex,claude,antigravity,nyquest. Optional --archive --stage --skill-source=project --no-skill');
    process.exit(2);
  });
}
