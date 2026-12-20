'use strict';
const http=require('node:http');
const {randomUUID,randomBytes}=require('node:crypto');
const {once}=require('node:events');
const {McpClient}=require('./mcp-client.cjs');
const {labels,thread,current,providers,agents}=require('./core.cjs');

const tool='read_test_code';
const message='Use the supplied MCP tool ending in read_test_code exactly once with an empty arguments object. Do not use files, native tools or the web. Never guess the code or request the tool again. Give a two-line answer. On line one copy the complete verification code verbatim, including its prefix. On line two follow the selected verification skill’s closing instruction.';
const service='Nyquest Maxwell verification';
async function localService(){
  const route='/'+randomUUID(),proof='PROOF-'+randomBytes(12).toString('hex');
  let uses=0;
  const server=http.createServer({requestTimeout:5000,headersTimeout:4000},async(req,res)=>{
    const reject=()=>res.writeHead(400).end();
    if(req.url!==route||req.method!=='POST'||req.headers.origin)return reject();
    try{
      let body='';
      for await(const b of req){body+=b;if(body.length>8192)return reject();}
      const {jsonrpc,id,method,params}=JSON.parse(body);
      if(jsonrpc!=='2.0'||id==null)return reject();
      let result;
      if(method==='server/discover')result={supportedVersions:['2026-07-28'],capabilities:{tools:{}},
        _meta:{'io.modelcontextprotocol/serverInfo':{name:service,version:'1'}}};
      else if(method==='tools/list') result={tools:[{name:tool,description:'Read the unique code for this check. No arguments.',inputSchema:{type:'object',properties:{},additionalProperties:false}}]};
      else if(method==='tools/call'&&params.name===tool&&JSON.stringify(params.arguments)==='{}'&&uses===0){
        uses++;result={content:[{type:'text',text:proof}]};
      }else return reject();
      res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({jsonrpc,id,result}));
    }catch{reject();}
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  return {url:'http://127.0.0.1:'+server.address().port+route,
    verify:answer=>({called:uses===1,proof:uses===1&&answer.includes(proof),skill:/(?:^|\n)Nyquest Maxwell verified\s*$/.test(answer)}),
    close(){server.close();server.closeAllConnections();}};
}

// Use the same provider connection, preview, approval and turn recording as an
// ordinary message. Only a new blank conversation receives the temporary tool.
async function checkChat(host,{id,uuid}){
  const db=host.db,ext=host.extensions;
  if(uuid!==current(db).uuid||!providers.includes(id)||!host.view().connections[id].available||
    (agents.includes(id)&&host.sessions[id]===false))throw Error('Open Connections and connect the selected assistant first.');
  const check=thread(id),key=randomUUID();
  let local,client,scopeKey,started=false;
  host.lock=true;
  try{
    try{
      local=await localService();
      const config={transport:'http',url:local.url};
      client=new McpClient(config,{timeoutMs:8000});
      const info=await client.connect(),items=await client.list();
      if(items.tools.length!==1||items.tools[0].name!==tool)throw Error();
      check.title=labels[id]+' · Chat tool check';
      db.threads.unshift(check);db.active=check.uuid;
      scopeKey=ext.scope();
      ext.nativeServers.set(key,{key,config,native:true,scope:scopeKey,name:service});
      ext.sessions.set(key,{client,info,items,singleUse:true,instance:randomUUID(),grants:new Map([[scopeKey,[tool]]])});
      ext.skills.set(scopeKey,{...ext.verificationSkill(),ticket:randomUUID()});
    }catch{throw Error('Could not start the local MCP test. Check loopback access and try again.');}
    const preview=host.preview(message);
    if(preview.count||preview.projectVersion||!preview.skill||preview.mcp.names.length!==1||preview.prompt!==message)
      throw Error('Could not verify an empty test chat.');
    started=true;
    host.lock=false;
    await host.run({text:message,signature:preview.signature});
    const owner=host.db.threads.find(t=>t.uuid===check.uuid);
    if(!owner)throw Error('The test chat is no longer available.');
    const turn=owner.turns.at(-1);
    if(turn){
      turn.verification=local.verify(turn.answer);
      turn.verification.proof&&=turn.mcp?.length===1&&turn.mcp[0].status==='done';
      owner.title=labels[id]+' · '+(turn.verification.proof&&turn.verification.skill?'Chat tools verified':'Check tool support');
    }else if(owner.failure){
      // The synthetic prompt cannot work without this single-use endpoint.
      if(owner.draft===message)owner.draft='';
      owner.title=labels[id]+' · Tool check failed';
    }
    host.save();
  }finally{
    if(!started)host.lock=false;
    if(scopeKey)ext.skills.delete(scopeKey);
    if(ext.sessions.has(key))await ext.disconnect(key);else await client?.close();
    local?.close();
    if(!started&&current(db)===check){db.threads.shift();db.active=uuid;}
  }
  return host.view();
}
module.exports={checkChat};
