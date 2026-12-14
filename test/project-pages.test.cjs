'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const {services,target,scan}=require('../src/project-pages.cjs');
test('only known project pages can enter the library, excluding chat links and temporary URL secrets',()=>{
  const urls={
    chatgpt:'https://chatgpt.com/g/g-p-abcdef12345-build/project',
    claudeWeb:'https://claude.ai/project/a23ed113-fb03-4e61-9fe9-302586cd64f2',
    google:'https://gemini.google.com/app/notebook/examplename',
    notebook:'https://notebooklm.google.com/notebook/sample-id',
    flow:'https://labs.google/fx/tools/flow/project/flow-test',
    nyquestWeb:'https://app.nyquest.ai/dashboard/project/example-id'
  };
  for(const {id,site} of services){
    const link=urls[id];
    assert.deepEqual(target(id,link+'/?auth=example#secret'),{id:site,url:link});
    for(const wrong of [link.replace('https:','http:'),link+'/members',link.replace('https://','https://bad@'),
        link.replace(new URL(link).host,'example.invalid'),link+'/delete','file:///project/somefile','javascript:alert(1)'])
      assert.equal(target(id,wrong),undefined);
  }
  assert.equal(target('chatgpt','https://chatgpt.com/c/abcd1234'),undefined);
  assert.equal(target('google','https://gemini.google.com/app/session-1234'),undefined);
});
test('the isolated view reads explicit project links only and closes after a bounded scan',async()=>{
  const service=services.find(s=>s.id==='chatgpt');
  let closed=0,reads=0;
  const url='https://chatgpt.com/g/g-p-abcdef12345-build/project';
  const a={pathname:new URL(url).pathname,href:url+'?tracking=123',getClientRects:()=>[{}],closest:()=>null,innerText:'Research\nLast activity'};
  const doc={querySelectorAll(selector){
    if(selector==='a[href]')return [a,a,{...a,innerText:'in transcript',closest:s=>s.includes('article')?{}:null},
      {...a,href:url.replace('chatgpt.com','foreign.invalid')},
      {...a,pathname:'/c/not-in-scope',get innerText(){throw Error('Chat text read.');}}];
    return [];
  }};
  const web={isDestroyed:()=>false,loadURL:async s=>assert.equal(s,service.start),getURL:()=>service.start,
    async executeJavaScriptInIsolatedWorld(world,[{code}]){
      assert.ok(world>0);reads++;return vm.runInNewContext(code,{document:doc});
    }};
  const result=await scan(service,()=>({web,close(){closed++;}}));
  assert.equal(closed,1);assert.ok(reads>=1);
  assert.deepEqual(result,{id:'chatgpt',status:'indexed',rows:[{name:'Research',url}]});
});
test('a blocked or signed out account is never interpreted as a successful empty index',async()=>{
  const service=services[0];
  for(const state of ['timeout','redirect','signed-out','offline']){
    let closed=false;
    const web={isDestroyed:()=>false,getURL:()=>state==='redirect'?'https://auth.openai.com/':service.start,
      loadURL:async()=>{if(state==='offline')throw Error('offline');if(state==='timeout')await new Promise(()=>{});},
      executeJavaScriptInIsolatedWorld:async()=>({found:[],login:true})};
    const res=await scan(service,()=>({web,close(){closed=true;}}),20);
    assert.equal(res.status,['timeout','offline'].includes(state)?'unavailable':'sign-in');
    assert.deepEqual(res.rows,[]);assert.equal(closed,true);
  }
});
test('an in-progress dashboard redirect cannot lend its label to another project',async()=>{
  const service=services.find(s=>s.id==='claudeWeb');
  let location=service.start,reads=0;
  const url='https://claude.ai/project/example-08';
  const web={isDestroyed:()=>false,loadURL:async()=>{},getURL:()=>location,
    async executeJavaScriptInIsolatedWorld(){
      if(++reads===1){
        location=service.start+'?redirected';
        return {account:true,found:[{name:'Stale',url:url+'2'}]};
      }
      return {account:true,found:reads<4?[]:[{name:'Current',url}]};
    }};
  const result=await scan(service,()=>({web,close(){}}));
  assert.deepEqual(result,{id:'claudeWeb',status:'indexed',rows:[{name:'Current',url}]});
});
test('notebook discovery only reads an existing home tab, never a conversation, and never navigates or closes it',async()=>{
  await Promise.all(['google','notebook'].map(async id=>{
    const service=services.find(s=>s.id===id);
    const home=id==='google'?'https://gemini.google.com/app':'https://notebook.google.com/';
    const url=home.replace(/\/$/,'')+'/notebook/example-08';
    let location=url,writes=0,reads=0;
    const web={isDestroyed:()=>false,loadURL:async()=>{writes++;},getURL:()=>location,
      async executeJavaScriptInIsolatedWorld(){reads++;return {account:true,found:[{name:'Existing',url}]};}};
    const open=()=>({web,close(){writes++;}});
    assert.equal((await scan(service,()=>undefined)).status,'open-tab');
    assert.equal((await scan(service,open)).status,'open-tab');
    assert.equal(reads,0);
    location=home;
    assert.deepEqual(await scan(service,open),{id,status:'indexed',rows:[{name:'Existing',url}]});
    assert.equal(writes,0);
  }));
});
