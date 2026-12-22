'use strict';
// Exercise the real renderer with no network, Electron profile or uploads.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const code=['create','ui','web-run'].map(file=>fs.readFileSync(require.resolve('../src/'+file+'.js'),'utf8')).join('\n');
const draft='/film  A blue knight leaps twice. | Plucked strings';
const image={id:'google',asset:{kind:'image',web:true,projectDir:'Blue',name:'knight.png',hash:'1'.repeat(64)}};
function setup({auto=true,files=[]}={}){
  const requests=[],chat={uuid:'blue',draft,id:'codex',turns:[image],projectDir:'Blue',files,notes:'Private'};
  const fixture={chat,prefs:{autoWebMedia:auto},project:{dir:'Blue'},running:false};
  function element(){
    return {dataset:{},style:{},focus(){},setAttribute(){},addEventListener(){},replaceChildren(){},close(){this.open=false;}};
  }
  const nodes=Object.fromEntries(['#popup','#message','#caption','[data-do="send"]','#layout','#webRun','#toast','#error','#popup .media-web-action'].map(k=>[k,element()]));
  const get=s=>nodes[s];
  get('#message').value=draft;
  let ready=false,body='';
  const renderer=vm.runInNewContext(code+'\nstate=fixture; modal=show; draw=s=>{state=s;box.value=s.chat.draft;}; ({act,resize,animationIntent,geminiPanel,inlineGemini})',{
    fixture,document:{querySelector:get,addEventListener(){}},window:{relay:{onEvent(){},async call(op,data){
      if(!ready)return new Promise(()=>{});
      if(op==='view')return fixture;
      requests.push({op,data:structuredClone(data)});
      if(op==='webGenerate'){chat.draft='';throw Error('Stopped after video');}
    }}},
    setTimeout(){},clearTimeout(){},setInterval(){},isPlanning:()=>false,swarmActive:()=>false,swarmHere:()=>false,selectedTool:()=> 'other',
    themeSample:'',applyTheme(){},icon:()=>'',logo:()=>'',libraryIcon:()=>'',
    show(title,main,footer){
      get('#popup').open=true;
      body=title+main+footer;
      for(const m of body.matchAll(/id="(\w+)"/g))nodes['#'+m[1]]=element();
      get('#mediaForm').dataset={mode:'account',kind:'video',animate:'true',review:'chat'};
      get('#webAuto').checked=auto;
    }
  });
  ready=true;
  renderer.resize();
  return {...renderer,chat,get,requests,body:()=>body};
}
test('film requires the latest Gemini image, a project and a valid motion and music brief',()=>{
  const {chat,animationIntent:intent}=setup();
  for(const s of ['/film','/film!','/film | score','/film action |','/film a|b|c','/film a|'+'x'.repeat(7001),'/film '+'a'.repeat(8001)])
    assert.ok(intent(s,chat).error);
  assert.equal(intent('/filming a new shot',chat),null);
  assert.equal(intent('/FILM  A leap ',chat).film,true);
  assert.equal(intent('/FILM  A leap ',chat).prompt,'A leap');
  assert.match(intent(draft,{...chat,projectDir:''}).error,/project/);
  chat.turns.push({id:'google',asset:{...image.asset,projectDir:'Other'}});
  assert.match(intent(draft,chat).error,/project/);
});
test('film sends one explicit request and a partial failure never opens a new generation dialog',async()=>{
  const f=setup();
  assert.match(f.get('#caption').innerHTML,/Generate film in Gemini.*Upload last image.*2 requests.*synced film/);
  await f.act('send');
  assert.deepEqual(f.requests,[{op:'webGenerate',data:{draft,uuid:'blue',kind:'video',prompt:'A blue knight leaps twice. | Plucked strings',
    film:true,fromChat:true,automatic:true,referenceIndex:0,referenceHash:image.asset.hash}}]);
  assert.equal(f.get('#message').value,'');
  assert.equal(f.get('#popup').open,undefined);
  assert.equal(f.get('#toast').textContent,'Stopped after video');
});
test('review requires the matching image and original draft, excludes attachments and offers no API or recovery',async()=>{
  const f=setup({auto:false});
  await f.act('send');
  assert.equal(f.requests.length,0);
  assert.match(f.body(),/2 Gemini requests.*knight\.png.*readonly.*Deliverables.*Generate film/s);
  assert.doesNotMatch(f.body(),/webRecover|mediaApiTab|webSendChat/);
  await assert.rejects(f.act('webRecover','video'),/cannot be retrieved/);
  f.get('#mediaPrompt').value='other';
  await assert.rejects(f.act('webGenerate','video'),/Edit the film/);
  assert.equal(f.requests.length,0);
  const attached=setup({files:[{name:'draft.txt',text:'Private'}]});
  await attached.act('send');
  assert.equal(attached.requests.length,0);
  attached.get('#webAuto').checked=false;
  await attached.act('webGenerate','video');
  assert.equal(attached.requests.length,1);
  assert.equal(attached.requests[0].data.auto,false);
  assert.equal(attached.requests[0].data.film,true);
  assert(!JSON.stringify(attached.requests).includes('Private'));
});
test('film progress and synced playback are distinct from the two originals',()=>{
  const f=setup(),panel=f.geminiPanel('video','<film>',false,true,true);
  assert.match(panel,/Animate image.*Compose soundtrack.*Sync and save film/s);
  assert.match(panel,/&lt;film&gt;/);
  const a={kind:'video',name:'clip.mp4',projectDir:'Blue',hash:'a'.repeat(64)};
  assert.match(f.inlineGemini(a,'b',0),/Generated video.*Video saved.*Blue \/ Assets \/ Videos/s);
  assert.match(f.inlineGemini({...a,synced:true},'b',2),/Synced film.*Synced film saved.*Blue \/ Deliverables/s);
  const timing=sync=>f.inlineGemini({...a,synced:true,sync},'b',2);
  assert.match(timing({hits:[2.64,6.44],matched:1}),/1 of 2 accents matched · Cues at 2.64 s and 6.44 s/);
  assert.match(timing({hits:[],matched:0}),/No distinct timing cues detected/);
  assert.doesNotMatch(timing({hits:[1.05],matched:2}),/matched/);
  assert.doesNotMatch(timing({hits:['<a>'],matched:1}),/matched|<a>/);
});
