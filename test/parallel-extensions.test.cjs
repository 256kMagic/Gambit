'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { initial, thread, start, labels } = require('../src/core.cjs');
const { Extensions } = require('../src/extensions.cjs');

// Deterministic, offline, and independent of any MCP registration on this PC.
function setup(t) {
  const db = initial(), events = [], calls = [], key = 'board';
  const host = { db, jobs: new Map(), push: (type, value) => events.push({type, value}) };
  const ext = new Extensions(host);
  t.after(() => ext.close());
  db.mcpServers = [{ key, name: 'Board', config: {transport:'http',url:'https://example.invalid/'} }];
  const client = {
    connected:true, close:async () => { client.connected=false; },
    async callTool(tool, args, {signal}) {
      signal.throwIfAborted();
      const done = Promise.withResolvers();
      calls.push({tool,args,done});
      return done.promise;
    }
  };
  const session = { client, grants:new Map(), instance:'initial', items:{
    tools:['read','count'].map(name => ({name, inputSchema:{type:'object'}})),
    resources:[], templates:[], prompts:[]
  }};
  ext.sessions.set(key, session);
  function begin(id, tool='read') {
    const chat=thread(id), {uuid}=chat;
    db.threads.push(chat);
    db.active=uuid;
    const {entry:{request}}=start(db,'Test');
    const controller=new AbortController(), history=[], status=[];
    host.jobs.set(uuid,{controller});
    session.grants.set(ext.scope(),[tool]);
    const box=ext.toolbox(controller.signal, history, value=>status.push(value));
    function call(topic) { return box.call(box.tools[0].name, {topic}); }
    function decide(allow=true) {
      db.active=uuid;
      ext.decide({ticket:ext.reviewFor(uuid).ticket,uuid,request,allow});
    }
    return {id,uuid,request,controller,history,status,call,decide};
  }
  return {db,ext,events,calls,begin,host,session,key};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('pending approvals retain their assistant and request when a different chat is visible',async t=>{
  const {ext,calls,events,begin}=setup(t);
  const a=begin('claude'),b=begin('nyquest','count');
  const first=a.call('private A'),second=b.call('private B');
  assert.deepEqual(events[0],{type:'extensionReview',value:{uuid:a.uuid,request:a.request}});
  const approval=ext.reviewFor(a.uuid);
  assert.equal(approval.provider,labels.claude);
  assert.equal(approval.tool,'read');
  assert.equal(JSON.parse(approval.details).topic,'private A');
  assert.equal(events[1].value.provider,labels.nyquest);
  assert.equal(events[1].value.tool,'count');
  // No response for a hidden or stale ticket can be applied to this request.
  assert.throws(()=>ext.decide({...approval,allow:true}),/expired/);
  assert.throws(()=>ext.decide({...ext.reviewFor(b.uuid),request:a.request,allow:true}),/expired/);
  b.decide(false);
  await assert.rejects(second,/declined/);
  assert.equal(ext.reviewFor(b.uuid),null);
  assert.deepEqual(ext.reviewFor(a.uuid),approval);
  assert.equal(calls.length,0);
  a.decide();
  await tick();
  assert.deepEqual(calls.map(c=>c.args.topic),['private A']);
  calls[0].done.resolve({text:'result A'});
  assert.equal(await first,'result A');
  assert.deepEqual(a.history,[{title:'Board / read',status:'done'}]);
  assert.deepEqual(b.history,[]);
  assert.equal(ext.reviewFor(a.uuid),null);
  assert.throws(()=>ext.decide({...approval,allow:true}),/expired/);
});

test('same-assistant reviews run in parallel, one server serializes calls and a waiting stop skips only its own work',async t=>{
  const {ext,calls,begin,host,key}=setup(t);
  const a=begin('codex'),b=begin('codex'),c=begin('codex');
  const first=a.call('A'),second=b.call('B'),third=c.call('C');
  a.decide(); b.decide(); c.decide();
  await tick();
  assert.deepEqual(calls.map(c=>c.args.topic),['A']);
  assert.match(b.status[0],/Waiting/);
  assert.match(c.status[0],/Waiting/);
  b.controller.abort();
  await assert.rejects(second,{name:'AbortError'});
  assert.deepEqual(b.history,[]);
  assert.deepEqual(calls.map(c=>c.args.topic),['A']);
  const other=thread();
  host.db.threads.unshift(other);
  host.db.active=other.uuid;
  for(const action of ['connect','disconnect','refresh','remove','save','execute']){
    await assert.rejects(ext.command({id:other.id,uuid:other.uuid,action,key}),/other chat/);
  }
  calls[0].done.resolve({text:'result A'});
  assert.equal(await first,'result A');
  await tick();
  assert.deepEqual(calls.map(c=>c.args.topic),['A','C']);
  calls[1].done.resolve({text:'result C'});
  assert.equal(await third,'result C');
  assert.deepEqual(c.history,[{title:'Board / read',status:'done'}]);
  host.jobs.clear();
  await ext.command({id:other.id,uuid:other.uuid,action:'disconnect',key});
  assert.equal(ext.sessions.has(key),false);
});

test('pending approvals expire on abort, session replacement or shutdown and cannot run tools',async t=>{
  const {ext,calls,events,begin,session}=setup(t);
  const a=begin('antigravity'),b=begin('claude'),c=begin('codex');
  const first=a.call('A'),second=b.call('B'),third=c.call('C');
  a.controller.abort();
  await assert.rejects(first,/declined/);
  assert.equal(ext.reviewFor(a.uuid),null);
  assert.ok(ext.reviewFor(b.uuid));
  session.instance='replacement';
  b.decide();
  await assert.rejects(second,/changed/);
  const closing=assert.rejects(third,/declined/);
  await ext.close();
  await closing;
  assert.equal(calls.length,0);
  assert.equal(ext.pendingByChat.size,0);
  assert.deepEqual(events.filter(e=>e.type==='extensionClosed').map(e=>e.value.uuid),[a.uuid,b.uuid,c.uuid]);
});

test('a shared native grant is checked against its original thread even after switching before approval and execution',async t=>{
  const {db,ext,begin,session,key,calls}=setup(t);
  const owner=begin('claude');
  const [server]=db.mcpServers.splice(0,1);
  ext.nativeServers.set(key,{...server,native:true,owner:owner.id,scope:ext.scope()});
  await ext.command({uuid:owner.uuid,id:owner.id,action:'select',key,shared:true,tools:['count']});
  const original=ext.chat;
  original.id='codex';
  original.pending.id='codex';
  const box=ext.toolbox(owner.controller.signal,[]);
  const unrelated=thread('codex');
  db.threads.push(unrelated);
  db.active=unrelated.uuid;
  assert.deepEqual(ext.selection(),[]);
  assert.deepEqual(ext.selection(original).map(e=>e.tool.name),['count']);
  const reply=box.call(box.tools[0].name,{topic:'original'});
  assert.equal(ext.reviewFor(owner.uuid).provider,labels.codex);
  owner.decide();
  db.active=unrelated.uuid;
  await tick();
  assert.equal(calls.length,1);
  assert.equal(calls[0].tool,'count');
  calls[0].done.resolve({text:'result'});
  assert.equal(await reply,'result');
  assert.equal(session.teams.size,1);
});
