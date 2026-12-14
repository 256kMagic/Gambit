'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {Host}=require('../src/host.cjs');
const {projectKey,target,reserve,status,settings}=require('../src/colab-usage.cjs');
const drive='https://colab.research.google.com/drive/';
const id='1abcD_123-XYZ0987654321';
const url=drive+id;

function fixture(t){
  const tmp=fs.mkdtempDisposableSync(path.join(__dirname,'cloud-'));
  t.after(()=>tmp.remove());
  const folder=path.join(tmp.path,'source'),other=path.join(tmp.path,'other');
  fs.mkdirSync(folder);fs.mkdirSync(other);
  const dialog={directory:async()=>folder},events=[];
  const opts={dir:tmp.path,dialog,cli:{},api:{},push:(name,data)=>events.push([name,data]),
    vault:{isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s).reverse(),
      decryptString:b=>Buffer.from(b).reverse().toString()}};
  const host=new Host(opts),cmd=host.command.bind(host);
  const payload=(extra={})=>{
    const {chat,colab}=host.view();
    return {uuid:chat.uuid,folder:chat.folder,key:colab.project.key,url,label:'Notebook',...extra};
  };
  return {host,cmd,dialog,events,folder,other,payload,reload:()=>new Host(opts)};
}

test('a momentary Windows profile lock retries the save without counting a second cloud run',{skip:process.platform!=='win32'},async t=>{
  const {host,cmd,reload}=fixture(t);
  await cmd('folder');
  const original=fs.renameSync;
  let attempts=0;
  t.mock.method(fs,'renameSync',(from,to)=>{
    if(to===host.profile&&++attempts<3)throw Object.assign(Error('Locked'),{code:'EPERM'});
    return original(from,to);
  });
  reserve(host,'run_code_cell');
  assert.equal(attempts,3);
  assert.equal(reload().view().colab.project.runs,1);
  assert.equal(status(host).calls,1);
});

test('Colab persists a canonical Drive link per folder, shared across chats and providers',async t=>{
  const {host,cmd,dialog,payload,folder,other,reload}=fixture(t);
  const blank=target(host).key;
  await assert.rejects(cmd('colabProject',payload()),/folder/);
  await cmd('new');
  assert.notEqual(target(host).key,blank);
  const a=await cmd('folder');
  const key=a.colab.project.key;
  assert.equal(projectKey(a.chat),key);
  const shared=url+'?usp=sharing&authuser=fixture#scrollTo=private-cell';
  await cmd('colabProject',payload({url:shared,label:'  Model tests  '}));
  assert.deepEqual(target(host),{key,notebookId:id,linked:true,hasFolder:true,label:'Model tests',url});
  assert.ok(!JSON.stringify(host.db.colab).includes('private-cell'));
  assert.ok(!fs.readFileSync(host.profile).includes(id));
  assert.deepEqual(target(reload()),target(host));
  assert.equal((await cmd('switch',{id:'claude'})).colab.project.url,url);
  await cmd('new');
  assert.equal((await cmd('folder')).colab.project.key,key);
  assert.equal(target(host).url,url);
  dialog.directory=async()=>other;
  assert.equal((await cmd('folder')).colab.project.linked,false);
  assert.equal(target(host).notebookId,'');
  dialog.directory=async()=>folder;
  await cmd('folder');
  await cmd('colabProject',payload({url:'  '}));
  assert.equal((await cmd('open',{uuid:a.chat.uuid})).colab.project.url,'');
  assert.equal(target(reload()).label,'');
});

test('Shared projects with the same source keep independent notebook links',async t=>{
  const {cmd,host,payload}=fixture(t);
  const first=await cmd('projectCreate',{name:'First',link:true});
  await cmd('colabProject',payload());
  const same=await cmd('new');
  assert.equal(same.colab.project.url,url);
  const second=await cmd('projectCreate',{name:'Second',link:true});
  assert.equal(second.chat.folder,first.chat.folder);
  assert.notEqual(second.colab.project.key,first.colab.project.key);
  assert.equal(target(host).url,'');
  await cmd('open',{uuid:first.chat.uuid});
  assert.equal(target(host).url,url);
});

test('Colab rejects stale, invalid, private and replaced-folder saves',async t=>{
  const {cmd,host,folder,payload}=fixture(t);
  await cmd('folder');
  await cmd('colabProject',payload());
  const old=payload({url:''});
  for(const value of [null,id,'http://colab.research.google.com/drive/'+id,
    drive+'../drive/'+id,drive+'x',url+'/edit',drive+'%2e%2e',
    'https://colab.research.google.com@invalid.test/drive/'+id,
    'https://colab.research.google.com.invalid.test/drive/'+id,
    url+'#mCpProXyTOKEN=private',url+'?%6DcpProxyPort=1234'])
    await assert.rejects(cmd('colabProject',payload({url:value})),/Colab|saved notebook/);
  for(const label of ['bad\nlabel','x'.repeat(101),'mcpProxyToken=private'])
    await assert.rejects(cmd('colabProject',payload({label})),/label|private/);
  for(const field of ['uuid','folder','key'])
    await assert.rejects(cmd('colabProject',{...old,[field]:'wrong'}),/changed/);
  assert.equal(target(host).url,url);
  fs.renameSync(folder,folder+'-retired');
  assert.equal(target(host).hasFolder,false);
  fs.mkdirSync(folder);
  assert.equal(target(host).url,'');
  await assert.rejects(cmd('colabProject',old),/changed/);
});

test('Colab readiness and notebook changes honor the active bridge owner',async t=>{
  const {cmd,host,payload,dialog,other}=fixture(t);
  await cmd('folder');
  await cmd('colabProject',payload());
  const bridge={projectKey:target(host).key,notebookId:id,client:{connected:true},
    items:{tools:[{name:'run_code_cell'}]}};
  host.extensions.sessions.set('gambit-colab',bridge);
  assert.equal(status(host).ready,true);
  await assert.rejects(cmd('colabProject',payload({url:''})),/Disconnect/);
  bridge.notebookId='';
  assert.equal(status(host).ready,false);
  bridge.notebookId=id;
  dialog.directory=async()=>other;
  await cmd('folder');
  assert.equal(status(host).otherProject,true);
  assert.equal(status(host).connected,false);
  assert.equal(status(host).ready,false);
  await cmd('colabProject',payload({url:url+'2'}));
  assert.equal(target(host).notebookId,id+'2');
  bridge.client.connected=false;
  assert.equal(status(host).otherProject,false);
});

test('Background calls debit the initiating project and publish the visible one',async t=>{
  const {host,cmd,events,reload,payload}=fixture(t);
  const first=await cmd('folder');
  const key=first.colab.project.key;
  await cmd('colabProject',payload());
  await cmd('new');
  const active=target(host).key;
  host.beforeColabCall('open_colab_browser_connection',key);
  host.beforeColabCall('run_code_cell',key);
  host.beforeColabCall('get_cells',key);
  const [name,event]=events.at(-1);
  assert.equal(name,'colabUsage');
  assert.equal(event.calls,2);
  assert.equal(event.connections,1);
  assert.equal(event.project.key,active);
  assert.equal(event.project.calls,0);
  assert.equal(event.project.runs,0);
  await cmd('open',{uuid:first.chat.uuid});
  await cmd('colabProject',payload({url:''}));
  const project=reload().view().colab.project;
  assert.equal(project.calls,2);
  assert.equal(project.runs,1);
  assert.equal(project.connections,1);
});

test('Global cap, manual balance and project attempts survive rollback and reset independently',async t=>{
  const {cmd,host,payload}=fixture(t);
  await cmd('folder');
  await cmd('colabProject',payload());
  const now=new Date(2026,11,9,12).getTime(),later=now+86400000;
  const key=target(host).key,other=projectKey({uuid:'another'});
  settings(host.db,{limit:2,remaining:45,allowance:100},now);
  reserve(host,'run_code_cell',now,key);
  const save=host.save,previous=structuredClone(host.db.colab);
  host.save=()=>{throw Error('disk offline');};
  assert.throws(()=>reserve(host,'run_code_cell',now,key),/offline/);
  assert.deepEqual(host.db.colab,previous);
  await assert.rejects(cmd('colabProject',payload({url:''})),/offline/);
  assert.deepEqual(host.db.colab,previous);
  host.save=save;
  reserve(host,'get_cells',now,other);
  assert.throws(()=>reserve(host,'get_cells',now,key),/daily tool cap/);
  assert.equal(status(host,now).calls,2);
  assert.equal(status(host,now).project.runs,1);
  assert.equal(status(host,later).project.runs,0);
  reserve(host,'get_cells',later,other);
  assert.equal(status(host,later).project.calls,0);
  assert.equal(status(host,later).calls,1);
  assert.equal(status(host,later).remaining,45);
  assert.equal(status(host,later).project.url,url);
});
