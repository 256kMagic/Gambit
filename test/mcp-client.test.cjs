'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const {McpClient, validateConfig} = require('../src/mcp-client.cjs');
const modern = '2026-07-28';
const capabilities = {tools:{}, resources:{}, prompts:{}};
const serverInfo = {name:'Fixture', version:'1'};
const init = {protocolVersion:'2025-06-18', capabilities, serverInfo};
const discovery = {supportedVersions:[modern], capabilities, _meta:{'io.modelcontextprotocol/serverInfo':serverInfo}};
const unknown = {code:-32601, message:'not implemented'};
const request = (id,result) => ({jsonrpc:'2.0',id,result});
const missing = id => ({jsonrpc:'2.0',id,error:unknown});
const ok = (req,result) => Response.json(request(req.id, result));
const config = {transport:'http',url:'https://example.invalid/mcp'};
const local = {transport:'stdio', command:process.execPath};
const tool = {name:'example',description:'A tool',inputSchema:{type:'object'}};

function client(t, config, options) {
  const c = new McpClient(config, options);
  t.after(() => c.close());
  return c;
}
function fake(t, respond) {
  const calls = [];
  t.mock.method(global, 'fetch', async (url, opts) => {
    const msg = opts.body ? JSON.parse(opts.body) : {};
    calls.push({...opts, url, msg});
    return respond(msg, opts);
  });
  return calls;
}

test('MCP config allows explicit local binaries, TLS and loopback only', () => {
  assert.deepEqual(validateConfig({...config,ignored:'x'}), config);
  assert.deepEqual(validateConfig({...local,ignored:'x'}), {...local,args:[],env:{}});
  assert.equal(validateConfig({...config,url:'http://localhost:8123/mcp'}).url,'http://127.0.0.1:8123/mcp');
  for (const url of ['http://example.com', 'file:///folder', 'https://u:pass@example.com', 'https://example.com?a=b',
    'https://example.com#secret', 'http://127.0.0.1.example.com', 'http://192.168.1.1/mcp', 'https://foo\nbar']) {
    assert.throws(() => validateConfig({...config, url}), /HTTPS/);
  }
  for (const bad of [{transport:'unknown'}, {command:'node'}, {command:'\\\\share\\run.exe'},
    {args:['x\0']}, {cwd:'.'}, {env:{X:'bad\0'}}, {env:{NODE_OPTIONS:'--require malware'}}, {args:[true]}]) {
    assert.throws(() => validateConfig({...local,...bad}));
  }
  if (process.platform === 'win32') assert.throws(() => validateConfig({...local,command:'C:\\example.cmd'}));
  assert.throws(() => validateConfig({...config,token:'oops\r\nInjected: true'}), /token/);
  assert.throws(() => validateConfig({...config,auth:'cookie',token:'private'}), /authentication/);
});

test('API key headers use the requested allowlisted name and stay out of returned text',async t=>{
  const calls=fake(t,req=>ok(req,req.method==='server/discover'?{...discovery,capabilities:{tools:{}}}:
    {tools:[{...tool,description:'private-test-key'}]}));
  for(const auth of ['x-api-key','x-goog-api-key']){
    const c=client(t,{...config,auth,token:'private-test-key'});
    await c.connect();
    assert.doesNotMatch(JSON.stringify(await c.list()),/private-test-key/);
    assert.equal(calls.at(-1).headers[auth],'private-test-key');
    assert.equal(calls.at(-1).headers.Authorization,undefined);
  }
});

// Real child with a newline-delimited JSON-RPC stream, no package or account.
function stdioFixture() {
  const readline=require('node:readline');
  const out=msg=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...msg})+'\n');
  let initialized=false, cancelled=false;
  readline.createInterface({input:process.stdin}).on('line',line=>{
    const {method,id,params}=JSON.parse(line);
    const done=result=>out({id,result});
    if(method==='server/discover')return out({id,error:{code:-32602,message:'legacy'}});
    if(method==='initialize')return done({protocolVersion:'2025-11-25',serverInfo:{name:'stdio',version:'1'},capabilities:{tools:{}}});
    if(method==='notifications/initialized'){initialized=true;return;}
    if(method==='notifications/cancelled'){cancelled=true;return;}
    if(!initialized)process.exit(2);
    if(method==='tools/list')return done({tools:[{name:'echo',inputSchema:{type:'object'}}]});
    if(method==='tools/call'){
      if(params.arguments.wait)return;
      if(params.arguments.crash)process.exit(1);
      out({method:'notifications/message',params:{message:'not a response'}});
      process.stderr.write('sensitive diagnostic');
      done({content:[{type:'text',text:[params.arguments.text, process.env.FIXTURE_ONLY,
        process.env.GAMBIT_MCP_UNRELATED,process.argv[1],cancelled].join('|')}]});
    }
  });
}
const argv = ['-e','('+stdioFixture.toString().replace(/\r?\n/g,' ')+')()', 'literal & echo *'];

test('stdio executes one trusted binary, isolates secrets, cancels, and tolerates late messages', async t => {
  const prev = process.env.GAMBIT_MCP_UNRELATED;
  process.env.GAMBIT_MCP_UNRELATED='must-not-cross';
  t.after(()=>{if(prev===undefined) delete process.env.GAMBIT_MCP_UNRELATED; else process.env.GAMBIT_MCP_UNRELATED=prev;});
  const c = client(t, {...local,args:argv,env:{FIXTURE_ONLY:'redact-this'}});
  assert.equal(c.connected,false);
  assert.equal((await c.connect()).serverInfo.name,'stdio');
  assert.equal(c.connected,true);
  assert.deepEqual((await c.list()).tools.map(x=>x.name),['echo']);
  const controller=new AbortController();
  const pending = c.callTool('echo',{wait:true},{signal:controller.signal});
  await assert.rejects(c.list(),/Wait/);
  controller.abort(Error('private'));
  await assert.rejects(pending,{name:'AbortError'});
  const value=await c.callTool('echo',{text:'✓'});
  assert.deepEqual(value,{text:'✓|[redacted]||literal & echo *|true',isError:false,truncated:false});
  await assert.rejects(c.callTool('echo',{crash:true}),/connection closed/);
  assert.equal(c.connected,false);
  await c.close();
  await assert.rejects(c.list(),/connection closed/);
});

test('stdio exits cleanly on disconnect and does not expose launch failures', async t => {
  const c=client(t,{...local,args:argv});
  await c.connect();
  await c.list();
  const pending=c.callTool('echo',{wait:true});
  const closing=c.close();
  await assert.rejects(pending,{name:'AbortError'});
  await closing;
  assert.equal(c.connected,false);
  const missing=client(t,{...local,command:process.execPath+'-missing-secret.exe'});
  await assert.rejects(missing.connect(),e=>!e.message.includes('missing-secret'));
});

test('stdio permits large tools/list pages but keeps the 2 MiB tools/call limit',async t=>{
  function largeRegistry(){
    require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
      const {id,method}=JSON.parse(line);
      const filler='x'.repeat(3*1024*1024);
      const result=method==='server/discover' ? {supportedVersions:['2026-07-28'],capabilities:{tools:{}}}
        : method==='tools/list' ? {tools:[{name:'example',inputSchema:{type:'object'},outputSchema:{description:filler}}]}
        : {content:[{type:'text',text:filler}]};
      process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,result})+'\n');
    });
  }
  const c=client(t,{...local,args:['-e','('+largeRegistry.toString().replace(/\r?\n/g,' ')+')()']});
  await c.connect();
  const catalog=await c.list();
  assert.deepEqual(catalog.tools,[{name:'example',description:'',inputSchema:{type:'object'}}]);
  assert.equal(catalog.truncated,false);
  await assert.rejects(c.callTool('example'),/too large/);
  assert.equal(c.connected,false);
});

test('tools/list accepts complex input schemas, with separate limits for pages, retained data and calls',async t=>{
  let input={type:'string',enum:Array.from({length:10284},(_,i)=>'option-'+i)};
  for(let i=0;i<15;i++)input={type:'object',properties:{field:input}};
  const large={...tool,inputSchema:input,outputSchema:{description:'y'.repeat(2300000)}};
  let tools=[large];
  const calls=fake(t,msg=>ok(msg,msg.method==='server/discover'
    ? {...discovery,capabilities:{tools:{}}} : {tools}));
  const c=client(t,config);
  await c.connect();
  const catalog=await c.list();
  assert.equal(catalog.truncated,false);
  assert.deepEqual(catalog.tools,[{...tool,inputSchema:input}]);
  await assert.rejects(c.callTool('example',input),/too complex/);
  await assert.rejects(c.callTool('example',{body:'x'.repeat(66000)}),/too large/);
  assert.equal(calls.length,2);
  tools=[tool,{name:'bytes',inputSchema:{type:'object',description:'✓'.repeat(70000)}},
    {name:'nodes',inputSchema:{type:'object',enum:Array(12000).fill(1)}},
    {name:'depth',inputSchema:{type:'object',properties:{nested:input}}}];
  const bounded=await c.list();
  assert.equal(bounded.truncated,true);
  assert.deepEqual(bounded.tools,[tool]);
  tools=Array.from({length:15},(_,i)=>({name:'tool'+i,inputSchema:{type:'object',description:'x'.repeat(160000)}}));
  const retained=await c.list();
  assert.equal(retained.truncated,true);
  assert.equal(retained.tools.length,13);
  tools=[{...large,outputSchema:{description:'y'.repeat(4*1024*1024)}}];
  await assert.rejects(c.list(),/too large/);
});

test('legacy loopback HTTP initializes once, paginates, dispatches all methods and deletes the session',async t=>{
  const requests=[];
  const server=http.createServer(async(req,res)=>{
    let body='';
    for await(const chunk of req)body+=chunk;
    const msg=body?JSON.parse(body):{};
    const {id,method,params}=msg;
    requests.push({method:method||req.method,params,headers:req.headers});
    const json=result=>{res.setHeader('content-type','application/json');res.end(JSON.stringify(request(id,result)));};
    if(method==='server/discover'){res.writeHead(400);return res.end();}
    if(method==='initialize'){res.setHeader('mcp-session-id','session-secret');return json(init);}
    if(method==='notifications/initialized'||req.method==='DELETE'){res.writeHead(202);return res.end();}
    if(method==='tools/list')return json(params.cursor ? {tools:[{...tool,name:'second'}]} : {tools:[tool],nextCursor:'next'});
    if(method==='resources/list')return json({resources:[{name:'A',uri:'fixture://a'}]});
    if(method==='resources/templates/list')return json({resourceTemplates:[{name:'Item',uriTemplate:'fixture://{id}'}]});
    if(method==='prompts/list')return json({prompts:[{name:'greet',arguments:[{name:'name',required:true}]}]});
    if(method==='resources/read')return json({contents:[{uri:params.uri,text:'hello '+params.uri}]});
    if(method==='prompts/get')return json({messages:[{role:'user',content:{type:'text',text:params.arguments.name}}]});
    if(method==='tools/call')return json({content:[{type:'text',text:params.arguments.text+' session-secret token-secret'}]});
    res.writeHead(404);res.end();
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  t.after(()=>{server.closeAllConnections();server.close();});
  const c=client(t,{...config,url:'http://127.0.0.1:'+server.address().port+'/mcp',token:'token-secret'});
  assert.deepEqual(await c.connect(),{protocolVersion:init.protocolVersion,serverInfo,capabilities:{tools:true,resources:true,prompts:true}});
  const items=await c.list();
  assert.equal(items.truncated,false);
  assert.deepEqual(items.tools.map(x=>x.name),['example','second']);
  assert.equal(items.templates[0].uriTemplate,'fixture://{id}');
  assert.equal(items.prompts[0].arguments[0].required,true);
  await assert.rejects(c.callTool('unlisted',{}),/catalog/);
  await assert.rejects(c.getPrompt('greet',{name:1}),/must be strings/);
  assert.equal((await c.callTool('second',{text:'✓'})).text,'✓ [redacted] [redacted]');
  assert.equal((await c.getPrompt('greet',{name:'Blue'})).text,'User\nBlue');
  assert.equal((await c.readResource('fixture://a')).text,'hello fixture://a');
  assert.equal((await c.readResource('fixture://b')).text,'hello fixture://b');
  await c.close();
  assert.deepEqual(requests.map(x=>x.method), ['server/discover','initialize','notifications/initialized',
    'tools/list','tools/list','resources/list','resources/templates/list','prompts/list',
    'tools/call','prompts/get','resources/read','resources/read','DELETE']);
  assert.ok(requests.every(x=>x.headers.authorization==='Bearer token-secret'));
  for (const {headers} of requests.slice(2)){
    assert.equal(headers['mcp-session-id'],'session-secret');
    assert.equal(headers['mcp-protocol-version'],init.protocolVersion);
  }
});

test('modern stateless MCP mirrors routing headers and reads split UTF-8 SSE after progress',async t=>{
  const route={...tool,name:'🎹',inputSchema:{type:'object',properties:{nested:{type:'object',properties:{
    place:{type:'string','x-mcp-header':'place'},count:{type:'integer','x-mcp-header':'n'}
  }}}}};
  const calls=fake(t,msg=>{
    if(msg.method==='server/discover')return ok(msg,{...discovery,capabilities:{tools:{}}});
    if(msg.method==='tools/list')return ok(msg,{tools:[route,
      {name:'bad-header',inputSchema:{type:'object',properties:{x:{type:'number','x-mcp-header':'oops'}}}},
      {name:'bad-depth',inputSchema:{type:'object',items:{type:'string','x-mcp-header':'invalid'}}},
      {name:'dangerous',inputSchema:JSON.parse('{"type":"object","__proto__":{}}')}]});
    const data=': ping\r\n\r\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\r\n\r\n'+
      'event: message\r\ndata: {"jsonrpc":"2.0",\r\ndata: "id":'+msg.id+
      ',"result":{"content":[{"type":"text","text":"hello 🎹"}]}}\r\n\r\n';
    return new Response(new ReadableStream({
      start(controller){ for(const byte of Buffer.from(data))controller.enqueue(Uint8Array.of(byte)); }
    }),{headers:{'content-type':'text/event-stream; charset=UTF-8'}});
  });
  const c=client(t,config);
  assert.deepEqual(await c.connect(),{serverInfo,protocolVersion:modern,capabilities:{tools:true,resources:false,prompts:false}});
  const list=await c.list();
  assert.deepEqual(list.tools,[route]);
  assert.equal(list.truncated,true);
  await assert.rejects(c.callTool('🎹',{nested:{count:3.4}}),/type/);
  assert.deepEqual(await c.callTool('🎹',{nested:{place:' Montréal\r\n',count:7}}),
    {text:'hello 🎹',isError:false,truncated:false});
  await c.close();
  assert.deepEqual(calls.map(x=>x.msg.method),['server/discover','tools/list','tools/call']);
  for(const req of calls){
    assert.equal(req.redirect,'error');
    assert.equal(req.credentials,'omit');
    assert.equal(req.headers['MCP-Protocol-Version'],modern);
    assert.equal(req.headers['Mcp-Method'],req.msg.method);
    assert.equal(req.msg.params._meta['io.modelcontextprotocol/protocolVersion'],modern);
    assert.deepEqual(req.msg.params._meta['io.modelcontextprotocol/clientCapabilities'],{});
    assert.ok(!req.headers['Mcp-Session-Id']);
  }
  const headers=calls.at(-1).headers;
  assert.equal(headers['Mcp-Name'],'=?base64?'+Buffer.from('🎹').toString('base64')+'?=');
  assert.equal(headers['Mcp-Param-place'],'=?base64?'+Buffer.from(' Montréal\r\n').toString('base64')+'?=');
  assert.equal(headers['Mcp-Param-n'],'7');
});

test('MCP rejects hostile responses, hides diagnostics, and never retries a failed tool',async t=>{
  const secret='top-secret';
  const calls=fake(t,msg=>{
    if(msg.method==='server/discover')return Response.json(missing(msg.id));
    if(msg.method==='initialize')return ok(msg,{...init,capabilities:{tools:{}}});
    if(msg.method==='notifications/initialized')return new Response(null,{status:202});
    if(msg.method==='tools/list')return ok(msg,{tools:[tool]});
    switch(msg.params.arguments.kind) {
      case 'echo':return ok(msg,{content:[{type:'text',text:secret+'\u202eend'}],isError:true});
      case 'binary':return ok(msg,{content:[{type:'image',data:'base64'}]});
      case 'long':return ok(msg,{content:[{type:'text',text:'x'.repeat(70000)}]});
      case 'structured':return ok(msg,{structuredContent:{field:123}});
      case 'huge':return ok(msg,{content:[{type:'text',text:'z'.repeat(2100000)}]});
      case 'mismatch':return ok({id:msg.id+1},{content:[]});
      case 'remote':return Response.json({jsonrpc:'2.0',id:msg.id,error:{code:-32005,message:secret}});
      case 'invalid':return new Response(secret,{headers:{'content-type':'application/json'}});
      case 'auth':return new Response(secret,{status:401});
      case 'network':throw Error(secret);
      default:return ok(msg,{inputRequests:{root:{}}});
    }
  });
  const c=client(t,{...config,token:secret});
  assert.equal(JSON.stringify(c),'{}');
  await c.connect();await c.list();
  const run=kind=>c.callTool(tool.name,{kind});
  assert.deepEqual(await run('echo'),{text:'[redacted]\ufffdend',isError:true,truncated:false});
  assert.equal((await run('binary')).text,'[Non-text content omitted]');
  const long=await run('long');
  assert.equal(long.text.length,65536);assert.equal(long.truncated,true);
  assert.deepEqual(JSON.parse((await run('structured')).text),{field:123});
  for(const kind of ['huge','mismatch','remote','invalid','auth','network','mrtr']){
    const before=calls.length;
    await assert.rejects(run(kind),e=>!e.message.includes(secret));
    assert.equal(calls.length,before+1);
  }
});

test('modern version errors never downgrade or disclose the raw reply',async t=>{
  const calls=fake(t,msg=>Response.json({jsonrpc:'2.0',id:msg.id,error:{code:-32022,message:'secret'}},{status:400}));
  const c=client(t,config);
  await assert.rejects(c.connect(),/unsupported protocol/);
  assert.equal(c.connected,false);
  assert.equal(calls.length,1);
});

test('timeouts and disconnect abort slow requests without a duplicate submission',async t=>{
  const calls=fake(t,(msg,opts)=>{
    if(msg.method==='server/discover')return ok(msg,{...discovery,capabilities:{tools:{}}});
    if(msg.method==='tools/list')return ok(msg,{tools:[tool]});
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(resolve,5000);
      opts.signal.addEventListener('abort',()=>{clearTimeout(timer);reject(Error('raw'));},{once:true});
    });
  });
  const c=client(t,config,{timeoutMs:100});
  await c.connect();await c.list();
  await assert.rejects(c.callTool(tool.name),/timed out/);
  const other=c.callTool(tool.name);
  await c.close();
  await assert.rejects(other,{name:'AbortError'});
  assert.equal(calls.filter(x=>x.msg.method==='tools/call').length,2);
});

test('terminates repeated cursors and bounds catalog sizes',async t=>{
  let repeat=true;
  const calls=fake(t,msg=>{
    if(msg.method==='server/discover')return ok(msg,{...discovery,capabilities:{tools:{}}});
    return ok(msg,repeat?{tools:[],nextCursor:'again'}:
      {tools:Array.from({length:300},(_,i)=>({...tool,name:'tool'+i})),nextCursor:'more'});
  });
  const c=client(t,config);
  await c.connect();
  await assert.rejects(c.list(),/cursor/);
  repeat=false;
  const list=await c.list();
  assert.equal(list.tools.length,250);assert.equal(list.truncated,true);
  assert.equal(calls.length,4);
});

// 0.75: a starter server run through uvx or npx can take seconds to start the
// first time. It then answers the server/discover probe after Maxwell gave up on
// it, switches to the newer protocol and refuses initialize with -32022, as
// mcp-server-time 2026.12.18 does. (No comments inside: it runs as one line.)
function slowModernFixture() {
  const readline=require('node:readline');
  const out=msg=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...msg})+'\n');
  let modern=false;
  setTimeout(()=>readline.createInterface({input:process.stdin}).on('line',line=>{
    const {method,id}=JSON.parse(line);
    const done=result=>out({id,result});
    if(method==='server/discover'){modern=true;return done({supportedVersions:['2026-07-28'],capabilities:{tools:{}},_meta:{'io.modelcontextprotocol/serverInfo':{name:'slow',version:'1'}}});}
    if(method==='initialize')return modern?out({id,error:{code:-32022,message:'connection is serving the 2026-07-28 protocol; the initialize handshake is not accepted',data:{supported:['2026-07-28'],requested:'2025-11-25'}}}):done({protocolVersion:'2025-11-25',serverInfo:{name:'slow',version:'1'},capabilities:{tools:{}}});
    if(method==='tools/list')return done({tools:[{name:'echo',inputSchema:{type:'object'}}]});
  }),3500);
}
test('a slow-starting server that answers the probe late still connects (0.75)', async t => {
  const c = client(t, {...local,args:['-e','('+slowModernFixture.toString().replace(/\r?\n/g,' ')+')()']}, {timeoutMs:20000});
  const info = await c.connect();
  assert.equal(info.serverInfo.name,'slow');
  assert.equal(info.protocolVersion,'2026-07-28');
  assert.deepEqual((await c.list()).tools.map(x=>x.name),['echo']);
});
