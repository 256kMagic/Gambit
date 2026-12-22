'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

// Run the same classic renderer script, without Electron, network or a model.
const source=fs.readFileSync(require.resolve('../src/create.js'),'utf8');
const {webMediaIntent,animationIntent}=vm.runInNewContext(source+'\n({webMediaIntent,animationIntent})');

test('direct generation requests retain the original wording and line breaks',()=>{
  for(const [kind,prompt] of [
    ['image','Create an image of a kingfisher.'],
    ['image','Please make me a watercolor picture of Kyoto'],
    ['image','Draw me a tiny robot wearing a red hat'],
    ['image','Can you please draw a cat at a café?'],
    ['image','Generate a photorealistic image: dawn in Iceland\nWide angle.'],
    ['video','make a video of a train in the Alps'],
    ['video','Make a video of a slow flight above a beach before sunrise.'],
    ['video','Create a short cinematic video featuring a glider'],
    ['video','Generate a 10-second video clip of a fox'],
    ['video','Make a music video for a jazz band'],
    ['music','Compose a song about the Atlantic'],
    ['music','Could you make some ambient music for a quiet morning?'],
    ['music','Produce a piano instrumental with soft drums']
  ])assert.deepEqual({...webMediaIntent('  '+prompt+'\n')},{kind,prompt},prompt);
});

test('slash commands strip only the command and surrounding whitespace',()=>{
  for(const [command,kind] of [['/image','image'],['/DRAW','image'],['/img','image'],['/video','video'],['/clip','video'],['/music','music'],['/song','music']]){
    const prompt='Sparks over the lake\nat midnight.';
    assert.deepEqual({...webMediaIntent(' '+command+'  '+prompt+'  ')},{kind,prompt});
  }
  for(const value of [null,undefined,23,'',' /image  ','/imagegen forest','/video/assets','/music --help','/image x\0','/image '+'x'.repeat(7994)])
    assert.equal(webMediaIntent(value),null);
  assert.equal(webMediaIntent('/image '+'x'.repeat(7993)).prompt.length,7993);
});

test('questions, quoted examples, coding and ambiguous nouns remain in chat',()=>{
  for(const value of [
    'How do I create an image of a city?', 'Can you explain how to make a video?',
    'Can you make a video?', 'What does “compose a song about snow” mean?',
    '"Create an image of a forest"', 'Please translate: draw me a castle',
    'Tell me whether /image is supported', 'Write a prompt to make a video',
    'Create a video editor', 'Make an image generator for the web',
    'Generate a Docker image for Python', 'Create an image with JavaScript',
    'Draw a flowchart in Mermaid', 'Draw up a contract', 'Draw a conclusion',
    'Make an image of a fox using SVG', 'Create a song about rain, lyrics only',
    'Create a music player', 'Create an image of a test. Show me the code.',
    '/image how to generate photos', '/image a meadow in HTML', '/music /scripts/song.js'
  ])assert.equal(webMediaIntent(value),null,value);
});

test('edits, file references and requests that depend on history stay in chat',()=>{
  for(const value of [
    'Edit the picture in my last message', 'Make a video of this', 'Create an image of the same character',
    'Make a video with the attached reference', 'Create an image of our project',
    'Generate a video of the previous scene', 'Generate an image of that logo',
    'Make a video about what we discussed', 'Draw me a picture of a bird I just described',
    'Make a video of a river and replace the background', 'Draw me a cat like before',
    'Compose a song about the conversation above', '/music remix that track', '/image edit my photo',
    '/video animate the uploaded photo', '/image use C:\\photos\\dog.png', '/video from still.jpg',
    '/music from https://example.org/track', '/image paint it again'
  ])assert.equal(webMediaIntent(value),null,value);
});

function webImage(char='a'){
  return {id:'google',asset:{web:true,kind:'image',name:'Gambit-image-'+char+'.png',hash:char.repeat(64),projectDir:'project'}};
}

test('/animate reserves the command and selects only the latest web image in this chat and project',()=>{
  const chat={projectDir:'project',turns:[webImage(),{id:'claude'},webImage('b'),
    {id:'google',asset:{web:true,kind:'video'}},{id:'google',asset:{kind:'image'}}]};
  const prompt='Move it slowly.\nKeep the reflection.';
  assert.deepEqual({...animationIntent('  /ANIMATE  '+prompt+' ',chat)},
    {kind:'video',prompt,referenceIndex:2,referenceHash:'b'.repeat(64)});
  for(const text of [null,'Show /animate a lake','/animated cat','/video lake','Animate that picture'])
    assert.equal(animationIntent(text,chat),null);
  for(const text of ['/animate','/animate  ','/animate!','/animate x\0','/animate '+'x'.repeat(8001)])
    assert.ok(animationIntent(text,chat).error);
  assert.equal(animationIntent('/animate '+'x'.repeat(8000),chat).prompt.length,8000);
  chat.turns[2].asset.projectDir='different';
  assert.match(animationIntent('/animate pan',chat).error,/project/);
  chat.turns[2].asset.projectDir='project';
  chat.turns[2].asset.hash='';
  assert.ok(animationIntent('/animate pan',chat).error,'must not fall back to the older image');
  chat.turns=[{id:'google',asset:{kind:'image'}}];
  assert.ok(animationIntent('/animate pan',chat).error);
});

// Exercise the actual composer, review and request handlers. Simulate a
// stopped job so the test also follows the error and retrieval paths.
function animationFixture({auto=false,turns=[webImage()],files=[]}={}){
  const draft='/animate   Let it drift across the water.';
  const chat={uuid:'chat-a',id:'openai',draft,projectDir:'project',turns,files,notes:'Private note'};
  const fixture={chat,prefs:{autoWebMedia:auto},project:{dir:'project'},running:false};
  let html='',started=false;
  const requests=[];
  const box={value:draft,style:{},scrollHeight:70,focus(){},addEventListener(){}};
  const popup={open:false,addEventListener(){},close(){this.open=false;},replaceChildren(){}};
  const elements={'#popup':popup,'#message':box,'#caption':{dataset:{}},'[data-do="send"]':{setAttribute(){}},
    '#layout':{},'#webRun':{replaceChildren(){}},'#error':{},'#toast':{}};
  const get=s=>elements[s];
  const ui=fs.readFileSync(require.resolve('../src/ui.js'),'utf8');
  const runner=fs.readFileSync(require.resolve('../src/web-run.js'),'utf8');
  const code=[source,ui,runner,
    'state=fixture;modal=show;draw=next=>{state=next;box.value=next.chat.draft;};({resize,act})'].join('\n');
  const actions=vm.runInNewContext(code,{
    fixture,document:{querySelector:get,addEventListener(){}},window:{relay:{
      onEvent(){},async call(op,data){
        if(!started)return new Promise(()=>{}); // Initial renderer load.
        if(op==='view')return fixture;
        requests.push({op,data:structuredClone(data)});
        throw Error('Stopped');
      }
    }},
    setInterval(){},setTimeout(){},clearTimeout(){},isPlanning:()=>false,swarmActive:()=>false,swarmHere:()=>false,
    themeSample:'',applyTheme(){},selectedTool:()=> 'api-tool',logo:()=>'',icon:()=>'',libraryIcon:()=>'',
    show(title,body,footer){
      popup.open=true;
      html=body+footer;
      for(const match of html.matchAll(/id="(\w+)"/g))elements['#'+match[1]]={};
      get('#mediaForm').dataset=Object.fromEntries(Array.from(body.matchAll(/data-(animate|mode|review|kind)="(\w+)"/g),m=>[m[1],m[2]]));
      get('#webAuto').checked=/id="webAuto" checked/.test(body);
      elements['#popup .media-web-action']={};
      elements['#mediaAccountPanel [data-do=webRecover]']={};
    }
  });
  started=true;
  actions.resize();
  return {...actions,get,draft,chat,box,requests,html:()=>html};
}

test('review binds the named image, carries edits through Stop and retrieves without sending a reference',async()=>{
  const {act,get,draft,box,requests,html}=animationFixture();
  assert.match(get('#caption').innerHTML,/uploading the last image to Gemini/);
  assert.doesNotMatch(get('#caption').innerHTML,/chatOnly/);
  await act('send');
  assert.match(html(),/Gambit-image-a\.png/);
  assert.match(html(),/Upload to Gemini/);
  assert.doesNotMatch(html(),/webSendChat|chatOnly|mediaApiTab|makeMedia|studioWeb/);
  assert.equal(get('#mediaPrompt').value,'Let it drift across the water.');
  assert.equal(requests.length,0);
  const edited='Move slowly.';
  get('#mediaPrompt').value=edited;
  await act('webGenerate','video');
  const base={uuid:'chat-a',kind:'video',prompt:edited,fromChat:true,draft};
  assert.deepEqual(requests[0],{op:'webGenerate',data:{...base,auto:false,referenceIndex:0,referenceHash:'a'.repeat(64)}});
  assert.equal(box.value,draft);
  assert.match(html(),/Retrieve existing result/);
  assert.equal(get('#mediaPrompt').value,edited);
  await act('webRecover','video');
  assert.deepEqual(requests[1],{op:'webGenerate',data:{...base,recover:true}});
  assert.equal(box.value,draft);
  assert.equal(get('#mediaPrompt').value,edited);
  assert.match(html(),/Gambit-image-a\.png/);
  assert.doesNotMatch(html(),/webSendChat|mediaApiTab/);
});

test('automation sends one /animate request, even with a selected tool, and never includes chat context',async()=>{
  const {act,get,draft,box,requests}=animationFixture({auto:true,turns:[webImage(),webImage('b')]});
  assert.match(get('#caption').innerHTML,/Send uploads the last image to Gemini/);
  await act('send');
  assert.deepEqual(requests,[{op:'webGenerate',data:{uuid:'chat-a',kind:'video',prompt:'Let it drift across the water.',
    fromChat:true,automatic:true,draft,referenceIndex:1,referenceHash:'b'.repeat(64)}}]);
  assert.equal(box.value,draft);
  assert.equal(get('#mediaPrompt').value,'Let it drift across the water.');
});

test('invalid, stale and ambiguous animation requests cannot be sent through chat or the API',async()=>{
  const missing=animationFixture({auto:true,turns:[]});
  for(const op of ['send','chatOnly','webSendChat','confirm','preview'])
    await assert.rejects(missing.act(op),/image in this chat/);
  assert.deepEqual(missing.requests,[]);
  const reviewed=animationFixture({auto:true,files:[{name:'private.txt',text:'private'}]});
  await reviewed.act('send');
  assert.equal(reviewed.requests.length,0);
  reviewed.chat.turns.push(webImage('b'));
  await assert.rejects(reviewed.act('webGenerate','video'),/last image changed/);
  reviewed.box.value='/animate different';
  await assert.rejects(reviewed.act('webGenerate','video'),/draft changed/);
  assert.deepEqual(reviewed.requests.filter(x=>x.op!=='draft'),[]);
});

test('review keeps edits local through mode and settings changes, then clears the chat fallback',()=>{
  const box={value:'/image Arctic sunset'};
  const state={chat:{uuid:'a'},media:{models:[{kind:'image',id:'fixture',label:'Fixture'}]},prefs:{}};
  const elements={};
  const $=key=>elements[key];
  let html;
  const editor=vm.runInNewContext(source+'\n({reviewWebMedia,mediaEditor})',{
    box,state,$,esc:String,icon:()=>'',logo:()=>'',
    btn:(op,icon,label,cls='',title,arg='')=>'<button data-do="'+op+'" data-arg="'+arg+'" class="'+cls+'">'+label+'</button>',
    modal:(title,body,footer)=>{
      html=body+footer;
      for(const match of html.matchAll(/id="(\w+)"/g))elements['#'+match[1]]={setAttribute(){}};
      elements['#error']={};
      elements['#popup .media-web-action']={};
      elements['#mediaAccountPanel [data-do=webRecover]']={};
      elements['#popup .media-api-action']={};
      $('#mediaModel').value='fixture';
      $('#mediaForm').dataset={review:html.match(/data-review="(\w+)"/)[1]};
      $('#webAuto').checked=/id="webAuto" checked/.test(html);
      delete elements['#mediaKey'];
    }
  });
  editor.reviewWebMedia('image','Arctic sunset');
  assert.match(html,/data-do="webGenerate" data-arg="image"/);
  assert.match(html,/data-do="webRecover" data-arg="image"/);
  assert.equal($('#mediaAccountPanel [data-do=webRecover]').disabled,false);
  assert.match(html,/data-do="webSendChat"/);
  // 0.74: the folder actually used, Maxwell unless an existing Gambit folder is kept.
  assert.match(html,/Downloads \/ Maxwell/);
  state.mediaFolder='Gambit';
  editor.reviewWebMedia('image','Arctic sunset');
  assert.match(html,/Downloads \/ Gambit/);
  delete state.mediaFolder;
  editor.reviewWebMedia('image','Arctic sunset');
  assert.equal($('#mediaPrompt').value,'Arctic sunset');
  assert.equal($('#webAuto').checked,false);
  assert.equal($('#popup .media-api-action').hidden,true);
  $('#mediaPrompt').value='Aurora';
  $('#webAuto').checked=true;
  $('#mediaForm').oninput();
  $('#mediaApiTab').onclick();
  assert.equal($('#popup .media-web-action').hidden,true);
  elements['#mediaKey']={};
  editor.mediaEditor('image');
  assert.equal($('#mediaForm').dataset.mode,'api');
  $('#mediaAccountTab').onclick();
  assert.equal($('#mediaPrompt').value,'Aurora');
  assert.equal($('#webAuto').checked,true);
  assert.equal($('#popup .media-web-action').hidden,false);
  assert.match(html,/data-do="webSendChat"/);
  assert.equal(box.value,'/image Arctic sunset');
  assert.deepEqual(state.prefs,{});
  state.project={dir:'fixture'};
  editor.mediaEditor('image');
  assert.doesNotMatch(html,/data-do="webSendChat"/);
  assert.match(html,/Project \/ Assets \/ Images/);
  assert.equal($('#webAuto').checked,false);
  state.prefs.autoWebMedia=true;
  editor.reviewWebMedia('image','Fresh prompt');
  assert.equal($('#mediaPrompt').value,'Fresh prompt');
  assert.equal($('#webAuto').checked,true);
  $('#mediaPrompt').value=' ';
  $('#mediaForm').oninput();
  assert.equal($('#popup .media-web-action').disabled,true);
  assert.equal($('#mediaAccountPanel [data-do=webRecover]').disabled,true);
});
