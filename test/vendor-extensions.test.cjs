'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const {inventory,manage} = require('../src/vendor-extensions.cjs');
const cli = require('../src/cli.cjs');

async function fixture(t,id,output) {
  const home = await fs.mkdtemp(path.join(os.tmpdir(),'gambit-vendor-'));
  const cwd = path.join(home,'project');
  t.after(()=>fs.rm(home,{recursive:true,force:true}));
  await fs.mkdir(cwd);
  const calls = [];
  const deps = {home,env:{},discover:async()=>({[id]:{available:true}}),
    async run(ctx,args,read) {
      assert.equal(ctx.id,id);
      assert.equal(read,true);
      calls.push(args.join(' '));
      const data = output[args.join(' ')];
      if (data === undefined) throw Error('secret CLI stderr');
      return typeof data === 'string' ? data : JSON.stringify(data);
    }
  };
  async function write(name,data) {
    const file = path.join(home,name);
    await fs.mkdir(path.dirname(file),{recursive:true});
    await fs.writeFile(file,JSON.stringify(data));
  }
  return {home,cwd,calls,deps,write,read:(catalog=false)=>inventory({id,cwd,catalog},deps)};
}

test('Opening Codex reads only local canonical plugin sections before requesting the marketplace',async t=>{
  const f=await fixture(t,'codex',{
    'plugin marketplace list --json':[],'mcp list --json':[],
    'plugin list --json --available':{installed:[],available:[{pluginId:'new@demo'}]}
  });
  await f.write('.codex/plugins/cache/demo/example/1.0/skills/search/SKILL.md','private');
  await fs.writeFile(path.join(f.home,'.codex','config.toml'),'[plugins."example@demo"]\nenabled = true\nsecret = "private"\n');
  const result=await f.read();
  assert.equal(result.localPlugins,true);
  assert.deepEqual(result.plugins,[{name:'example@demo',enabled:true,version:'1.0'}]);
  assert.equal(result.skills[0].name,'search');
  assert.equal(f.calls.includes('plugin list --json'),false);
  assert.doesNotMatch(JSON.stringify(result),/private/);
  assert.equal((await f.read(true)).catalog[0].name,'new@demo');
});

test('Codex uses the registered cache for discovery and keeps it if online refresh fails',async t=>{
  const f=await fixture(t,'codex',{
    'plugin marketplace list --json':{marketplaces:[{name:'openai-curated'}]},'mcp list --json':[]
  });
  await f.write('.codex/.tmp/plugins/.agents/plugins/marketplace.json',{name:'openai-curated',plugins:[
    {name:'present'},{name:'new',source:{path:'private'}},{name:'other',policy:{products:['OTHER']}},
    {name:'blocked',policy:{installation:'NOT_AVAILABLE'}},{name:'--bad'}
  ]});
  await fs.writeFile(path.join(f.home,'.codex','config.toml'),'[plugins."present@openai-curated-remote"]\nenabled=true\n');
  const cached=await f.read(true);
  assert.equal(cached.localCatalog,true);
  assert.deepEqual(cached.catalog,[{name:'new@openai-curated'}]);
  assert.ok(!f.calls.some(x=>x.includes('--available')));
  const live=await inventory({id:'codex',cwd:f.cwd,catalog:true,online:true},f.deps);
  assert.deepEqual(live.catalog,cached.catalog);
  assert.match(live.warnings.join(' '),/local catalog/);
});

test('Codex strips private MCP configuration and plugin metadata and browses the catalog only on request',async t=>{
  const row = {name:'sample',pluginId:'sample@demo',version:'2.3.4',enabled:true,
    source:{path:'secret path'},headers:['secret header']};
  const f = await fixture(t,'codex',{
    'plugin list --json':{installed:[row]},
    'plugin list --json --available':{installed:[row],available:[row,{pluginId:'next@demo',description:'secret'}]},
    'plugin marketplace list --json':{marketplaces:[{name:'demo',root:'secret path'}]},
    'mcp list --json':[{name:'search',enabled:true,transport:{type:'streamable_http',
      url:'https://secret',env:{KEY:'secret'}}},{name:'--no',transport:{type:'secret'}}]
  });
  await f.write('.codex/skills/.system/gallery/SKILL.md','secret');
  await f.write('project/.agents/skills/sample/SKILL.md','secret');
  await f.write('.agents/skills/empty/README.md','no skill');
  const result = await f.read();
  assert.deepEqual(result.warnings,[]);
  assert.deepEqual(result.plugins,[{name:'sample@demo',enabled:true,version:'2.3.4'}]);
  assert.deepEqual(result.marketplaces,[{name:'demo'}]);
  assert.deepEqual(result.servers,[{name:'search',enabled:true,scope:'user',transport:'http'}]);
  assert.deepEqual(result.skills,[{name:'sample',scope:'project'},{name:'gallery',scope:'system'}]);
  assert.equal(result.catalog.length,0);
  assert.equal(f.calls.some(cmd=>cmd.includes('--available')),false);
  const full = await f.read(true);
  assert.deepEqual(full.catalog,[{name:'next@demo'}]);
  assert.doesNotMatch(JSON.stringify(full),/secret/);
  assert.equal(full.actions.includes('plugin.enable'),false);
  assert.equal(full.actions.includes('mcp.login'),true);
});

test('Claude reads scopes without starting any MCP health checks or exposing other projects',async t=>{
  const f = await fixture(t,'claude',{
    'plugin list --json --available':{installed:[{id:'native@builtin',scope:'managed',version:'1',enabled:false}],
      available:[{pluginId:'add@sample',source:{url:'secret'}}]},
    'plugin marketplace list --json':[{name:'sample',installLocation:'secret path'}]
  });
  await f.write('.claude.json',{mcpServers:{remote:{type:'http',url:'secret'}},projects:{
    [f.cwd.replaceAll('\\','/')]:{mcpServers:{localserver:{command:'secret'}},disabledMcpServers:['remote']},
    unrelated:{mcpServers:{secret:{command:'other'}}}
  }});
  await f.write('project/.mcp.json',{mcpServers:{fixture:{type:'sse',url:'secret',headers:{private:'secret'}}}});
  const r = await f.read(true);
  assert.deepEqual(r.warnings,[]);
  assert.deepEqual(f.calls.sort(),['plugin list --json --available','plugin marketplace list --json']);
  assert.deepEqual(r.servers,[{name:'remote',transport:'http',scope:'user',enabled:false},
    {name:'localserver',transport:'stdio',scope:'local'},{name:'fixture',transport:'sse',scope:'project'}]);
  assert.deepEqual(r.catalog,[{name:'add@sample'}]);
  assert.equal(r.plugins[0].readOnly,true);
  assert.doesNotMatch(JSON.stringify(r),/secret/);
});

test('Antigravity table parsing discards commands and separates read-only project settings',async t=>{
  const f = await fixture(t,'antigravity',{
    'plugin list --json':[{name:'demo',version:'1.0.0',path:'secret',enabled:false}],
    'mcp list':'NAME    TYPE     STATUS     COMMAND/URL\r\nlocal   stdio    enabled    secret args\r\nlab   http  disabled  https://secret'
  });
  await f.write('project/.agents/mcp_config.json',{mcpServers:{team:{serverUrl:'secret'}}});
  const r = await f.read(true);
  assert.deepEqual(r.warnings,[]);
  assert.deepEqual(r.servers,[{name:'local',scope:'user',transport:'stdio',enabled:true},
    {name:'lab',scope:'user',transport:'http',enabled:false},
    {name:'team',scope:'project',transport:'http',readOnly:true}]);
  assert.equal(r.plugins[0].enabled,false);
  assert.equal(r.actions.includes('mcp.enable'),true);
  assert.equal(r.actions.includes('market.add'),false);
  assert.doesNotMatch(JSON.stringify(r),/secret/);
});

test('Unavailable or broken inventory is distinct from an empty installation',async t=>{
  const f = await fixture(t,'antigravity',{'mcp list':'No MCP servers configured.\n','plugin list --json':'secret'});
  const r = await f.read();
  assert.equal(r.available,true);
  assert.equal(r.warnings.length,1);
  assert.ok(r.actions.includes('plugin.install'));
  assert.doesNotMatch(JSON.stringify(r),/secret/);
  f.deps.discover = async()=>({});
  const missing = await f.read();
  assert.equal(missing.available,false);
  assert.deepEqual(missing.actions,[]);
  await assert.rejects(inventory({id:'__proto__',cwd:f.cwd},f.deps));
  const stopped = {id:'codex',cwd:f.cwd,signal:AbortSignal.abort()};
  await assert.rejects(inventory(stopped,f.deps),{name:'AbortError'});
  await assert.rejects(manage({...stopped,action:'mcp.remove',name:'sample'},f.deps.run),{name:'AbortError'});
});

test('Bundled skills and servers stay linked to the installed plugin and cannot be mistaken for user entries',async t=>{
  const f = await fixture(t,'codex',{
    'plugin list --json':{installed:[{pluginId:'gallery@openai-bundled',version:'1.2.3',enabled:true,
      source:{path:'outside'}}]},
    'plugin marketplace list --json':{marketplaces:[{name:'openai-curated'}]},
    'mcp list --json':[{name:'included',transport:{type:'stdio'},enabled:true}]
  });
  const base = '.codex/plugins/cache/openai-bundled/gallery/';
  await f.write(base+'1.2.3/skills/illustrate/SKILL.md','secret');
  await f.write(base+'1.2.3/.mcp.json',{mcpServers:{included:{command:'secret'}}});
  await f.write(base+'1.2.2/skills/old/SKILL.md','ignored');
  await f.write('outside/skills/injected/SKILL.md','ignored');
  const r = await f.read();
  assert.deepEqual(r.warnings,[]);
  assert.equal(r.plugins[0].readOnly,true);
  assert.equal(r.marketplaces[0].readOnly,true);
  assert.deepEqual(r.skills,[{name:'illustrate',scope:'plugin',plugin:'gallery@openai-bundled',readOnly:true}]);
  assert.deepEqual(r.servers,[{name:'included',scope:'plugin',plugin:'gallery@openai-bundled',readOnly:true,enabled:true,transport:'stdio'}]);
  assert.doesNotMatch(JSON.stringify(r),/secret|outside|injected/);
});

async function expectCommand(id,action,fields,expected) {
  let calls = 0;
  const ctx = {id,action,...fields};
  const result = await manage(ctx,async(options,args,read)=>{
    assert.equal(options,ctx);
    assert.equal(read,false);
    assert.deepEqual(args,expected);
    calls++;
  });
  assert.equal(calls,1);
  assert.equal(result.ok,true);
}

test('Provider-specific plugin and marketplace commands preserve scope and avoid unattended command acceptance',async()=>{
  await expectCommand('codex','plugin.install',{name:'sample@demo'},['plugin','add','sample@demo']);
  await expectCommand('codex','plugin.remove',{name:'sample@demo'},['plugin','remove','sample@demo']);
  await expectCommand('codex','market.update',{name:'demo'},['plugin','marketplace','upgrade','demo']);
  await expectCommand('claude','plugin.install',{name:'sample@demo'},['plugin','install','--scope','user','sample@demo']);
  await expectCommand('claude','plugin.remove',{name:'sample',scope:'project'},
    ['plugin','uninstall','--scope','project','--keep-data','sample']);
  await expectCommand('claude','market.add',{source:'owner/repo'},['plugin','marketplace','add','--scope','user','owner/repo']);
  await expectCommand('claude','market.remove',{name:'demo',scope:'local'},
    ['plugin','marketplace','remove','--scope','local','demo']);
  await expectCommand('antigravity','plugin.install',{name:os.tmpdir()},['plugin','install',os.tmpdir()]);
  await expectCommand('antigravity','plugin.disable',{name:'sample'},['plugin','disable','sample']);
});

test('MCP additions use provider flags and separate stdio arguments from options',async()=>{
  const url = 'https://example.org/mcp';
  await expectCommand('codex','mcp.add',{name:'lab',transport:'http',url},['mcp','add','lab','--url',url]);
  await expectCommand('antigravity','mcp.add',{name:'lab',transport:'http',url},['mcp','add','--type','http','lab',url]);
  await expectCommand('claude','mcp.add',{name:'lab',transport:'sse',url,scope:'local'},
    ['mcp','add','--scope','local','--transport','sse','lab',url]);
  for (const id of ['codex','claude','antigravity']) {
    const args = ['--test','some path','--scope','local','& | $(not parsed)'];
    await expectCommand(id,'mcp.add',{name:'lab',transport:'stdio',command:'node',args},
      ['mcp','add',...id==='claude'?['--scope','user']:[],'lab','--','node',...args]);
  }
  await expectCommand('claude','mcp.login',{name:'lab'},['mcp','login','lab']);
  await expectCommand('codex','mcp.logout',{name:'lab'},['mcp','logout','lab']);
  await expectCommand('antigravity','mcp.enable',{name:'lab'},['mcp','enable','lab']);
});

test('Untrusted options, unsupported actions and malformed inputs are rejected before spawning',async()=>{
  let invoked = false;
  for (const fields of [
    {action:'plugin.disable',name:'--all'},{action:'plugin.install',name:'--yes'},
    {action:'plugin.remove',name:'essential@builtin'},
    {id:'codex',action:'plugin.remove',name:'core@openai-primary-runtime'},
    {id:'codex',action:'market.remove',name:'openai-curated'},
    {action:'plugin.install',name:'user@demo\n-r'},{action:'plugin.update',scope:'managed'},
    {action:'market.add',source:'--scope'},{action:'market.add',source:'https://user:secret@example.org/market'},
    {id:'codex',action:'plugin.enable'},{id:'codex',action:'plugin.install'},{id:'antigravity',action:'mcp.login'},
    {id:'nyquest'},{id:'constructor'},{action:'mcp.list'},{action:'mcp.add',name:'--project'},
    {scope:'--global'},{url:'http://example.org'},{url:'https://test.invalid/mcp?secret=123'},
    {url:'file:///test'},{url:'https://user:pass@test.invalid'},
    {transport:'stdio',command:'--url'},{transport:'stdio',command:'node --flag'},
    {transport:'stdio',command:'node',args:['arg\0']},{transport:'stdio',command:'node',args:[{}]}
  ]) await assert.rejects(manage({id:'claude',action:'mcp.add',name:'lab',transport:'http',url:'https://example.org',...fields},
    async()=>{invoked=true;}));
  assert.equal(invoked,false);
});

test('Use the shared bounded CLI lifecycle and redact provider failures',async t=>{
  let call;
  t.mock.method(cli,'execute',async opts=>{
    call = opts;
    opts.onChunk('secret bearer key');
    opts.finish(1,'private account identifier');
  });
  const error = await manage({id:'codex',cwd:process.cwd(),action:'mcp.remove',name:'lab'}).catch(err=>err);
  assert.equal(call.input,'');
  assert.ok(call.timeout>0);
  assert.deepEqual(call.args,['mcp','remove','lab']);
  assert.match(error.message,/Refresh/);
  assert.doesNotMatch(error.message,/private|secret/);
});
