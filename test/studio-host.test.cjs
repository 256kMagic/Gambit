'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {Host}=require('../src/host.cjs');
function setup(t){
  const tmp=fs.mkdtempDisposableSync(path.join(__dirname,'studio-'));
  t.after(()=>tmp.remove());
  const calls=[];
  const context={dir:tmp.path,mediaDir:path.join(tmp.path,'downloads'),cli:{},vault:{
    isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s).reverse(),decryptString:b=>b.reverse().toString()
  },mediaGenerate:async opts=>{calls.push(opts);return {bytes:Buffer.from('test asset'),ext:'png'};}};
  const host=new Host(context);
  const cmd=host.command.bind(host);
  const view=host.view();
  const options={model:view.media.models.find(m=>m.kind==='image').id,prompt:'Test landscape',uuid:view.chat.uuid};
  const make=(opts={})=>cmd('mediaMake',{...options,...opts});
  const save=()=>cmd('mediaSettings',{key:'fixture-only',budget:1});
  return {host,context,cmd,calls,view,options,make,save};
}
test('Google generation is explicit, limited to the reviewed prompt and carries the text into later handoffs',async t=>{
  const {host,context,cmd,calls,view,make,save}=setup(t);
  await save();
  await cmd('draft',{uuid:view.chat.uuid,text:'Other draft'});
  host.db.threads[0].notes='Private note';
  const result=await make();
  assert.equal(calls.length,1);
  assert.equal(calls[0].prompt,'Test landscape');
  assert.equal(calls[0].key,'fixture-only');
  assert.equal(JSON.stringify(result).includes('fixture-only'),false);
  assert.equal(result.chat.draft,'Other draft');
  assert.equal(result.chat.id,'codex');
  assert.equal(result.media.used,1);
  assert.equal(result.media.warning,true);
  const restarted=new Host(context);
  const preview=restarted.preview('Use that idea');
  assert.match(preview.prompt,/Generated an image/);
  assert.match(preview.prompt,/Test landscape/);
  assert.equal(preview.prompt.includes(context.dir),false);
  assert.equal(preview.prompt.includes('test asset'),false);
  assert.match(await restarted.command('mediaAsset',{index:0}),/^data:image\/png;base64,/);
  const file=path.join(context.mediaDir,result.chat.turns[0].asset.name);
  fs.writeFileSync(file,'changed');
  await assert.rejects(cmd('mediaAsset',{index:0}),/changed/);
  await assert.rejects(cmd('mediaAsset',{index:'0'}));
  assert.equal((await cmd('mediaSettings',{remove:true,budget:10})).media.saved,false);
});
test('rejected Google requests do not count or send, failures count without changing chat',async t=>{
  const {host,cmd,view,make,calls,save}=setup(t);
  await save();
  await assert.rejects(cmd('mediaSettings',{key:'one\ntwo',budget:10}));
  for(const opts of [{uuid:'different'},{model:'other'},{prompt:''},{model:view.media.models.find(m=>m.kind==='video').id,duration:16,aspectRatio:'9:16'}]){
    await assert.rejects(make(opts));
  }
  assert.equal(host.view().media.used,0);
  assert.equal(calls.length,0);
  host.mediaGenerate=async()=>({bytes:Buffer.from('x'),ext:'exe'});
  await assert.rejects(make(),/Unexpected/);
  assert.equal(host.view().media.used,1);
  assert.equal(host.view().chat.turns.length,0);
  assert.equal(host.active,null);
});
test('media requests can be stopped and cannot race a switch or second request',async t=>{
  const {host,cmd,make,save}=setup(t);
  await save();
  host.mediaGenerate=({signal})=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted'))));
  const pending=make();
  await assert.rejects(cmd('switch',{id:'claude'}),/current request/);
  await assert.rejects(make(),/current request/);
  await cmd('stop');
  await assert.rejects(pending,/Stopped/);
  assert.equal(host.view().running,false);
  assert.equal(host.view().media.used,1);
  assert.equal(host.db.usage[0].state,'failed');
  const result=await cmd('manual',{site:'google',text:'Generate music',reply:'Song saved.'});
  assert.equal(result.chat.turns.at(-1).id,'google');
  assert.match(host.preview('next').prompt,/Google media \(pasted\)/);
});
test('picture requests go in Diagnostics with Google’s status, never the prompt or key (0.80.1)',async t=>{
  const {host,make,save}=setup(t);
  await save();
  await make();
  host.mediaGenerate=async()=>{throw Object.assign(Error('Google reported a rate or quota limit.'),{status:429});};
  await assert.rejects(make(),/quota/);
  const [failed,ok]=host.diagnostics.list().filter(e=>e.kind==='media');
  assert.deepEqual([ok.provider,ok.outcome,ok.code],['google','ok',undefined]);
  assert.deepEqual([failed.outcome,failed.httpStatus,failed.code],['error',429,'RATE_LIMIT']);
  assert.ok(!JSON.stringify(host.diagnostics.list()).includes('Test landscape')&&!JSON.stringify(host.diagnostics.list()).includes('fixture-only'));
});
