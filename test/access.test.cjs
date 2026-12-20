'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {Host}=require('../src/host.cjs');

function fixture(t){
  const temp=fs.mkdtempDisposableSync(path.join(__dirname,'access-'));
  t.after(()=>temp.remove());
  const folder=path.join(temp.path,'selected'),other=path.join(temp.path,'other');
  fs.mkdirSync(folder);fs.mkdirSync(other);
  const calls=[],dialog={directory:async()=>folder};
  const run=async request=>{calls.push(request);return {text:'Completed'};};
  const opts={dir:temp.path,dialog,readMeters:async()=>({}),push:()=>{},
    vault:{isEncryptionAvailable:()=>true,encryptString:value=>Buffer.from(value).reverse(),
      decryptString:data=>Buffer.from(data).reverse().toString()},
    cli:{runCli:run},api:{runApi:run}};
  function load(){
    const host=new Host(opts);
    // The fixture folder is inside Nyquest Maxwell's own repository. Undo snapshots have their own tests.
    host.db.prefs.checkpoints=false;
    for(const id of ['codex','claude','antigravity'])host.clis[id]={available:true};
    const cmd=host.command.bind(host);
    const grant=(level,options={})=>{
      const {uuid,folder}=host.view().chat;
      return cmd('edits',{uuid,folder,level,...options});
    };
    const send=async(text='test',contextOnly=false)=>{
      const p=await cmd('preview',{text,contextOnly});
      return cmd('send',{text,contextOnly,signature:p.signature});
    };
    return {cmd,grant,send,host};
  }
  return {...load(),dialog,folder,other,calls,load};
}

test('composer identifies an empty working folder without confusing an unavailable path or hidden file with an empty folder',async t=>{
  const {cmd,host,folder}=fixture(t);
  assert.equal(host.view().folderEmpty,undefined);
  assert.equal((await cmd('folder')).folderEmpty,true);
  fs.writeFileSync(path.join(folder,'.gitignore'),'build');
  assert.equal(host.view().folderEmpty,false);
  fs.renameSync(folder,folder+'-old');
  assert.equal(host.view().folderEmpty,undefined);
});

test('a chat remembers the selected access per actual folder across agents, tab changes and restart',async t=>{
  const {cmd,grant,host,load,folder,other,dialog,calls}=fixture(t);
  const a=(await cmd('folder')).chat.uuid;
  await grant('full');
  assert.equal((await cmd('switch',{id:'claude'})).accessLevel,'full');
  const b=(await cmd('new')).chat.uuid;
  assert.equal(host.view().accessLevel,'read');
  assert.equal((await cmd('folder')).accessLevel,'read');
  await grant('edit');
  await cmd('open',{uuid:a});
  assert.equal(host.view().accessLevel,'full');
  dialog.directory=async()=>other;
  assert.equal((await cmd('folder')).accessLevel,'read');
  await grant('edit');
  await cmd('folder',{clear:true});
  assert.equal(host.view().edits,false);
  dialog.directory=async()=>folder;
  assert.equal((await cmd('folder')).accessLevel,'full');
  const reopened=load();
  assert.equal(reopened.host.view().accessLevel,'full');
  // 0.29: API assistants use project tools, so Full access means Project edits.
  const api=await reopened.cmd('switch',{id:'local'});
  assert.equal(api.accessLevel,'edit');
  await reopened.send();
  assert.equal(calls.at(-1).allowEdits,true);
  assert(calls.at(-1).toolbox.tools.some(t=>t.name==='gambit_edit_file'));
  reopened.host.db.prefs.apiProjectTools=false;
  assert.equal(reopened.host.view().accessLevel,'read');
  reopened.host.db.prefs.apiProjectTools=true;
  await reopened.cmd('switch',{id:'antigravity'});
  await reopened.cmd('notes',{text:'Old link https://example.org/ignore'});
  await reopened.send('  Visit https://example.com/  ');
  assert.equal(calls.at(-1).question,'Visit https://example.com/');
  assert.equal(calls.at(-1).accessLevel,'full');
  assert.equal(calls.at(-1).allowEdits,true);
  assert.equal(calls.at(-1).chatAccess,'project');
  await reopened.send('Only use this chat',true);
  assert.equal(calls.at(-1).accessLevel,'read');
  assert.equal(calls.at(-1).allowEdits,false);
  assert.equal(reopened.host.view().accessLevel,'full');
  assert.equal((await reopened.cmd('open',{uuid:b})).accessLevel,'edit');
});

test('default applies only to new chats and explicit bulk change only to this exact folder',async t=>{
  const {cmd,grant,load,host,other,dialog}=fixture(t);
  const a=await cmd('projectCreate',{name:'First'});
  const b=await cmd('new');
  dialog.directory=async()=>other;
  const c=await cmd('new');
  await cmd('folder');
  await grant('edit');
  await cmd('open',{uuid:b.chat.uuid});
  assert.equal((await grant('full',{rememberProject:true})).projectChatCount,2);
  const previous=await cmd('open',{uuid:a.chat.uuid});
  assert.equal(previous.accessLevel,'read');
  assert.equal(previous.projectAccessDefault,'full');
  const d=await cmd('new');
  assert.equal(d.accessLevel,'full');
  await grant('read');
  assert.equal(host.view().projectAccessDefault,'full');
  assert.equal((await cmd('open',{uuid:b.chat.uuid})).accessLevel,'full');
  await grant('edit',{rememberProject:false,applyProject:true});
  const restarted=load();
  for(const chat of [a,b,d]){
    const view=await restarted.cmd('open',{uuid:chat.chat.uuid});
    assert.equal(view.accessLevel,'edit');
    assert.equal(view.projectAccessDefault,null);
  }
  assert.equal((await restarted.cmd('new')).accessLevel,'read');
  await restarted.grant('full',{applyProject:true});
  assert.equal((await restarted.cmd('open',{uuid:c.chat.uuid})).accessLevel,'edit');
  assert.equal((await restarted.cmd('projectOpen',{key:a.project.dir})).accessLevel,'full');
  assert.equal((await restarted.cmd('projectDetach')).accessLevel,'read');
});

test('stale reviews, malformed access levels and replaced directories cannot authorize sends',async t=>{
  const {cmd,grant,host,folder,calls}=fixture(t);
  await cmd('folder');
  await grant('edit');
  const text='Review',p=await cmd('preview',{text});
  await grant('full',{rememberProject:true});
  await assert.rejects(cmd('send',{text,signature:p.signature}),/changed/);
  await assert.rejects(grant('other'),/valid access/);
  await assert.rejects(grant('read',{applyProject:'yes'}),/valid access/);
  await assert.rejects(grant('read',{uuid:'other'}),/changed/);
  await assert.rejects(grant('read',{folder:'other'}),/changed/);
  await assert.rejects(cmd('edits',{allow:'false'}));
  const full=await cmd('preview',{text});
  fs.renameSync(folder,folder+'-old');
  fs.mkdirSync(folder);
  assert.equal(host.view().accessLevel,'read');
  assert.equal(host.view().projectAccessDefault,null);
  await assert.rejects(cmd('send',{text,signature:full.signature}),/changed/);
  assert.equal(calls.length,0);
});

test('busy sibling and failed save leave the whole project access transaction intact',async t=>{
  const {cmd,grant,host}=fixture(t);
  const first=await cmd('folder');
  await grant('edit',{rememberProject:true});
  assert.equal((await cmd('new')).accessLevel,'edit');
  const gate=Promise.withResolvers();
  host.cli.runCli=()=>gate.promise;
  const text='First',preview=await cmd('preview',{text});
  const running=cmd('send',{text,signature:preview.signature});
  await cmd('open',{uuid:first.chat.uuid});
  await assert.rejects(grant('full',{applyProject:true,rememberProject:true}),/replies/);
  gate.resolve({text:'done'});await running;
  assert.equal(host.view().accessLevel,'edit');
  const save=host.save;
  host.save=()=>{throw Error('Save interrupted');};
  await assert.rejects(grant('full',{applyProject:true,rememberProject:true}),/Save interrupted/);
  host.save=save;
  for(const {uuid} of host.db.threads){
    const state=await cmd('open',{uuid});
    assert.equal(state.accessLevel,'edit');
    assert.equal(state.projectAccessDefault,'edit');
  }
});
