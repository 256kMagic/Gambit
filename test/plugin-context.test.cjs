'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {resolveSkill,resolveServer}=require('../src/plugin-context.cjs');
const {inventory}=require('../src/vendor-extensions.cjs');

async function fixture(t){
  const home=await fs.mkdtemp(path.join(os.tmpdir(),'gambit-skill-'));
  t.after(()=>fs.rm(home,{recursive:true,force:true}));
  const cwd=path.join(home,'project');
  const deps={home,env:{ProgramFiles:path.join(home,'apps')}};
  await fs.mkdir(cwd);
  async function put(name,data){
    const file=path.join(home,name);
    await fs.mkdir(path.dirname(file),{recursive:true});
    await fs.writeFile(file,typeof data==='string'||Buffer.isBuffer(data)?data:JSON.stringify(data));
    return file;
  }
  const skill=(id,name,options={})=>resolveSkill({id,name,cwd,...options},deps);
  const server=(id,name,options={})=>resolveServer({id,name,cwd,...options},deps);
  return {home,cwd,deps,put,skill,server};
}

test('project skills use the exact selected provider text and never run a hook or follow referenced files',async t=>{
  const f=await fixture(t);
  const text='---\nname: skill\n---\nReview the file. Read followup.md if needed.\n';
  await f.put('project/.agents/skills/demo/SKILL.md',text);
  await f.put('project/.agents/skills/demo/followup.md','PRIVATE');
  await f.put('project/.claude/skills/demo/SKILL.md','different');
  for(const id of ['codex','claude','antigravity']){
    assert.deepEqual(await f.skill(id,'demo',{scope:'project'}),{name:'demo',scope:'project',text:id==='claude'?'different':text});
  }
  await assert.rejects(f.skill('nyquest','demo'));
  await f.put('.agents/skills/demo/SKILL.md','user');
  await assert.rejects(f.skill('codex','demo'),/ambiguous/);
  assert.equal((await f.skill('codex','demo',{scope:'user'})).text,'user');
  await assert.rejects(f.skill('codex','demo',{signal:AbortSignal.abort()}),{name:'AbortError'});
});

test('Codex requires an enabled plugin with an unambiguous installed version',async t=>{
  const f=await fixture(t);
  const at='.codex/plugins/cache/market/example/';
  const pick={plugin:'example@market',scope:'plugin'};
  await f.put(at+'1.0/skills/read/SKILL.md','v1');
  await f.put(at+'1.0/mcp.json',{mcpServers:{docs:{url:'https://docs.example.test/mcp'}}});
  await assert.rejects(f.skill('codex','read',pick));
  await f.put('.codex/config.toml','[plugins."example@market"]\nenabled=false');
  await assert.rejects(f.skill('codex','read',pick));
  await assert.rejects(f.server('codex','docs',pick));
  await f.put('.codex/config.toml','[plugins."example@market"]\nenabled=true');
  assert.deepEqual(await f.skill('codex','read',pick),{name:'read',...pick,text:'v1'});
  assert.equal((await f.server('codex','docs',pick)).config.url,'https://docs.example.test/mcp');
  await f.put(at+'2.0/skills/read/SKILL.md','v2');
  await assert.rejects(f.skill('codex','read',pick));
});

test('Claude plugin requires the installed cache path, rejects disabled settings and resolves a Node script without starting it',async t=>{
  const f=await fixture(t);
  const at='.claude/plugins/cache/catalog/guide/1.0';
  const installPath=path.join(f.home,at);
  const pick={scope:'plugin',plugin:'guide@catalog'};
  const node=await f.put('apps/nodejs/node.exe','fixture');
  const script=await f.put(at+'/scripts/main.js','throw Error("should not be run")');
  await f.put(at+'/skills/intro/SKILL.md','intro');
  await f.put(at+'/.mcp.json',{mcpServers:{guide:{command:'node',args:['$'+'{CLAUDE_PLUGIN_ROOT}/scripts/main.js']}}});
  const save=dir=>f.put('.claude/plugins/installed_plugins.json',{plugins:{'guide@catalog':[{scope:'user',version:'1.0',installPath:dir}]}});
  await save(f.cwd);
  await assert.rejects(f.skill('claude','intro',pick));
  await save(installPath);
  assert.equal((await f.skill('claude','intro',pick)).text,'intro');
  assert.deepEqual(await f.server('claude','guide',pick),{name:'guide',...pick,config:{transport:'stdio',command:node,args:[script]}});
  await f.put('project/.claude/settings.local.json',{enabledPlugins:{'guide@catalog':false}});
  await assert.rejects(f.skill('claude','intro',pick),/disabled/);
  await assert.rejects(f.server('claude','guide',pick),/disabled/);
});

test('Antigravity discovers and resolves a project plugin without inheriting an unrelated project',async t=>{
  const f=await fixture(t);
  const at='project/.agents/plugins/example/';
  await f.put(at+'.antigravity-plugin/plugin.json',{name:'example'});
  await f.put(at+'skills/inspect/SKILL.md','Inspect the example.');
  await f.put(at+'mcp_config.json',{mcpServers:{lookup:{serverUrl:'https://example.test/mcp'}}});
  const data=await inventory({id:'antigravity',cwd:f.cwd},{...f.deps,discover:async()=>({antigravity:{available:true}}),
    run:async(_,args)=>args[0]==='plugin'?'[]':'No MCP servers configured.'});
  assert.equal(data.skills[0].plugin,'example');
  assert.equal(data.servers[0].readOnly,true);
  assert.equal((await f.skill('antigravity','inspect',data.skills[0])).text,'Inspect the example.');
  assert.equal((await f.server('antigravity','lookup',data.servers[0])).config.url,'https://example.test/mcp');
  await assert.rejects(f.skill('antigravity','inspect',{scope:'plugin',plugin:'other'}));
  await f.put('.gemini/config/config.json',{plugins:{example:{enabled:false}}});
  await assert.rejects(f.skill('antigravity','inspect',data.skills[0]));
});

test('provider-specific HTTP recipes import public endpoints only, with explicit scope matching',async t=>{
  const f=await fixture(t);
  const url='https://docs.example.test/mcp';
  await f.put('.codex/config.toml','[mcp_servers.search]\nurl = "'+url+'"');
  await f.put('.claude.json',{mcpServers:{search:{url}},projects:{[f.cwd]:{mcpServers:{second:{url}}}}});
  await f.put('.gemini/config/mcp_config.json',{mcpServers:{search:{serverUrl:url}}});
  for(const id of ['codex','claude','antigravity']){
    assert.deepEqual(await f.server(id,'search',{scope:'user'}),{name:'search',scope:'user',config:{url,transport:'http'}});
    await assert.rejects(f.server(id,'search',{scope:'project'}));
  }
  assert.equal((await f.server('claude','second',{scope:'local'})).config.url,url);
  await f.put('.codex/config.toml','[mcp_servers.search]\nurl = "'+url+'"\n[mcp_servers.search.env]\nTOKEN = "PRIVATE"');
  await assert.rejects(f.server('codex','search'));
  await f.put('.claude.json',{mcpServers:{search:{url}},projects:{[f.cwd]:{disabledMcpServers:['search']}}});
  await assert.rejects(f.server('claude','search'),/disabled/);
});

test('local node recipes permit script and mcp mode only, with no headers, environment, shell expansion or credential-bearing arguments',async t=>{
  const f=await fixture(t);
  const url='https://docs.example.test/mcp';
  const command=await f.put('apps/nodejs/node.exe','fixture');
  const other=await f.put('project/node.exe','unverified');
  const script=await f.put('project/example.mjs','throw Error("not called")');
  const recipe=async entry=>{
    await f.put('project/.mcp.json',{mcpServers:{test:entry}});
    return f.server('claude','test',{scope:'project'});
  };
  assert.deepEqual((await recipe({command,args:[script,'mcp']})).config,{transport:'stdio',command,args:[script,'mcp']});
  for(const entry of [{command:other,args:[script]},{command,args:['-e','PRIVATE']},{command,args:[script,'PRIVATE']},{command,args:[script],env:{TOKEN:'PRIVATE'}},
    {command:'cmd.exe',args:['/c','PRIVATE']},{url,headers:{Authorization:'PRIVATE'}},{url,disabled:true},
    {url:'http://example.test/mcp'},{url:'https://username:PRIVATE@example.test/mcp'},{url:url+'?auth=PRIVATE'},{url,type:'sse'}]){
    await assert.rejects(recipe(entry),e=>!e.message.includes('PRIVATE'));
  }
});

test('rejects malformed, oversized and traversal skill inputs',async t=>{
  const f=await fixture(t);
  const source='project/.agents/skills/example/SKILL.md';
  const attempt=()=>f.skill('codex','example',{scope:'project'});
  for(const value of ['','x'.repeat(96*1024+1),'secret\u0000value','secret\u202evalue',Buffer.from([0xff])]){
    await f.put(source,value);
    await assert.rejects(attempt(),e=>!e.message.includes('secret')&&!e.message.includes(f.home));
  }
  await f.put(source,'valid');
  for(const name of ['..','../example','..\\example','example:stream','example.','C:\\example','A/B'])await assert.rejects(f.skill('codex',name));
  for(const plugin of ['../example@x','p@..','p@..\\foo','p@q@r'])await assert.rejects(f.skill('codex','example',{plugin}));
});

test('refuses both junction and hardlink skill escapes when the platform permits link creation',async t=>{
  const f=await fixture(t);
  const outside=await f.put('private/SKILL.md','PRIVATE');
  const skills=path.join(f.cwd,'.agents','skills');
  await fs.mkdir(path.join(skills,'example'),{recursive:true});
  try{
    await fs.symlink(path.dirname(outside),path.join(skills,'link'),process.platform==='win32'?'junction':'dir');
    await fs.link(outside,path.join(skills,'example','SKILL.md'));
  }catch(e){
    if(['EPERM','EACCES','ENOTSUP'].includes(e.code))return t.skip('Filesystem does not allow creating test links.');
    throw e;
  }
  for(const name of ['link','example'])await assert.rejects(f.skill('codex',name,{scope:'project'}));
});
