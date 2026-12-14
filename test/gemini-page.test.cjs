'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { runPage, recoverPage } = require('../src/gemini-page.cjs');
const references = require('../src/gemini-reference.cjs');

// Run the actual isolated script against a tiny, deterministic DOM. No window,
// live account, web request, clipboard, browser profile or real download.
function fixture(kind = 'image', input = 'Draw a tree') {
  const route = {image:'images',video:'videos',music:'music'}[kind];
  const address = 'https://gemini.google.com/' + route;
  const f = { address, scripts:[], status:[], actions:[], loads:[], checks:[], revoked:0, abort:new AbortController() };
  f.mediaChecks = [];
  const nodes = [];
  class Node {
    constructor(tag, parent, selectors = [], attributes = {}) {
      this.tagName = tag.toUpperCase();
      this.nodeType = 1;
      this.parentElement = parent;
      this.selectors = [tag,...selectors];
      this.attrs = attributes;
      this.isConnected = true;
      this.children = [];
      this.childNodes = this.children;
      this.textContent = this.innerText = this.value = '';
      this.id = attributes.id;
      parent?.children.push(this);
      this.left = nodes.length * 300;
      nodes.push(this);
    }
    closest(q) { return this.matches(q) ? this : this.parentElement?.closest(q); }
    matches(q) { return q.split(',').some(s => this.selectors.includes(s)); }
    getAttribute(k) { return this.attrs[k]; }
    hasAttribute(k) { return Object.hasOwn(this.attrs,k); }
    querySelectorAll(q) {
      return this.children.flatMap(c => c.isConnected ? [...(c.matches(q)?[c]:[]),...c.querySelectorAll(q)] : []);
    }
    querySelector(q) { return this.querySelectorAll(q)[0]; }
    focus() { document.activeElement = this; }
    contains(other) { return other===this || this.children.some(c=>c.contains(other)); }
    compareDocumentPosition(other) { return nodes.indexOf(other)>nodes.indexOf(this) ? 4 : 2; }
    getBoundingClientRect() { return {left:this.left,top:0,width:200,height:200}; }
    dispatchEvent(event) { this.onEvent?.(event.type); }
    scrollIntoView() {}
    click() { this.onClick?.(); }
  }
  const document = new Node('document');
  document.elementFromPoint = x => nodes[Math.floor(x/300)];
  document.execCommand = (op,ui,prompt) => {
    if (op !== 'insertText' || ui !== false) return false;
    document.activeElement.innerText = prompt;
    return true;
  };
  const location = new URL(address);
  const page = vm.createContext({ document, location, atob, TextDecoder,
    MouseEvent:class {constructor(type){this.type=type;}}, InputEvent:class {},
    getComputedStyle:()=>({opacity:'1',visibility:'visible',display:'block'}) });
  page.window = page.top = page;
  f.page = page;
  f.location = location;
  f.main = new Node('main',document);
  f.account = new Node('button',f.main,['[aria-label^="Google Account" i]']);
  f.account.getAttribute = () => {throw Error('Account details must never be read.');};
  f.root = new Node('input-area-v2',f.main);
  f.editor = new Node('div',f.root,['.ql-editor[contenteditable="true"]']);
  f.send = new Node('button',f.root,[],{'aria-label':'Send message'});
  f.add = (...args) => new Node(...args);
  f.seed = (prompt = input) => {
    f.turn = new Node('user-query',f.main);
    f.query = new Node('div',f.turn,['.query-text']);
    f.query.innerText = prompt;
    f.response = new Node('model-response',f.main);
    f.card = new Node('generated-'+kind,f.response);
    const media = f.media = new Node({image:'img',video:'video',music:'audio'}[kind],f.card);
    media.complete = true;
    media.naturalWidth = 256;
    const name = {image:'Download full size',video:'Download video',music:'Download'}[kind];
    f.download = new Node('button',f.card,[],{'aria-label':name,
      ...(kind === 'music' && {'aria-haspopup':'menu','aria-controls':'download-options'})});
    f.download.onClick = () => {
      f.actions.push('download');
      if (kind !== 'music') return;
      const menu = new Node('div',f.main,['[role="menu"]'],{id:'download-options'});
      for (const title of ['Video (MP4)','Audio (MP3)']) {
        const item = new Node('button',menu,['[role="menuitem"]']);
        item.innerText = title;
        item.onClick = () => f.actions.push(title);
      }
    };
    location.pathname = '/app/new-chat';
  };
  f.send.onClick = () => {
    f.actions.push('submit');
    f.seed(f.editor.innerText || f.editor.value);
    f.afterSubmit?.();
  };
  f.web = {
    isDestroyed:()=>false,
    getURL:()=>location.href,
    async loadURL(url) { f.loads.push(url); location.href=url; },
    async executeJavaScriptInIsolatedWorld(world,[{code}],gesture) {
      f.scripts.push({world, code, gesture, origin:location.origin});
      const result = vm.runInContext(code,page,{timeout:500});
      f.onStep?.(result);
      return result;
    }
  };
  f.options = {kind,prompt:input,signal:f.abort.signal,
    status:message => {f.status.push(message);f.onStatus?.(message);},
    imageReady:(...args) => {
      f.checks.push({args,actions:[...f.actions]});
      f.onImageReady?.();
      return () => { f.revoked++; };
    },
    mediaReady:(...args) => {
      f.mediaChecks.push({args,actions:[...f.actions]});
      f.onMediaReady?.();
      return () => { f.revoked++; };
    },
    ready:() => {f.actions.push('ready');f.beforeSubmit?.();}};
  f.run = () => runPage(f.web,f.options);
  f.recover = () => recoverPage(f.web,f.options);
  return f;
}

const safeError = error => error.name === 'GeminiPageError' && !/https:|private|secret/i.test(error.message);

test('a fresh dedicated page inserts literal Unicode, submits once, and uses only the matching media control', async () => {
  const prompt = 'Trees <b>🌳</b>\n\');globalThis.injection=true;// \u2028 漢字';
  await Promise.all(['image','video','music'].map(async kind => {
    const f = fixture(kind,prompt);
    if (kind==='video') {
      f.editor.tagName = 'TEXTAREA';
      f.editor.selectors = ['textarea[aria-label*="prompt" i]'];
    }
    await f.run();
    assert.equal(f.query.innerText,prompt);
    assert.equal(f.page.injection,undefined);
    assert.deepEqual(f.actions,['ready','submit','download',...(kind==='music'?['Audio (MP3)']:[])]);
    assert.deepEqual(f.checks,kind==='image'?[{args:[],actions:['ready','submit']}]:[]);
    assert.deepEqual(f.mediaChecks,kind==='image'?[]:[{
      args:[kind],actions:['ready','submit',...(kind==='music'?['download']:[])]
    }]);
    assert.equal(f.revoked,0);
    assert(f.scripts.every(s=>s.world>999 && s.gesture===false && !s.code.includes('globalThis.injection')));
    assert.match(f.status.at(-1),/Waiting for the download/);
    await assert.rejects(f.run(),safeError);
    assert.equal(f.actions.filter(a=>a==='submit').length,1);
  }));
});

test('wrong origins, tools, open chats and malformed prompts are rejected before any script', async () => {
  for (const url of ['https://gemini.google.com.evil.example/images','https://gemini.google.com/app/secret',
    'https://gemini.google.com/videos','file:///images','http://gemini.google.com/images',
    'https://private@gemini.google.com/images','https://gemini.google.com:5000/images']) {
    const f = fixture();
    f.location.href=url;
    await assert.rejects(f.run(),safeError);
    assert.equal(f.scripts.length,0);
    assert.deepEqual(f.actions,[]);
  }
  for (const changes of [{kind:'constructor'},{kind:'images'},{prompt:'  '},{prompt:'bad\0text'},{prompt:'x'.repeat(8001)}]) {
    const f = fixture();
    Object.assign(f.options,changes);
    await assert.rejects(f.run(),safeError);
    assert.equal(f.scripts.length,0);
  }
});

test('sign-in is manual and a generic account landing gets at most one fixed tool navigation', async () => {
  const f = fixture('video');
  f.location.href='https://accounts.google.com/ServiceLogin?code=secret';
  f.onStatus = message => {
    if (/Sign in/.test(message)) f.location.href='https://gemini.google.com/u/2/app';
  };
  await f.run();
  assert(f.scripts.every(s=>s.origin==='https://gemini.google.com'));
  assert.deepEqual(f.loads,['https://gemini.google.com/u/2/videos']);
  assert.deepEqual(f.actions,['ready','submit','download']);
  assert(!JSON.stringify(f.status).includes('secret'));
});

test('canonical image page, active video mode and the linked music tool menu work after redirects', async () => {
  const image=fixture(), video=fixture('video'), music=fixture('music');
  image.location.pathname='/image';
  video.location.pathname='/u/2/app';
  video.add('button',video.root,['[aria-pressed="true"]'],{'aria-label':'Create video'});
  music.location.pathname='/app';
  const trigger=music.add('button',music.root,[],{'aria-label':'Upload & tools','aria-haspopup':'menu','aria-controls':'tools'});
  trigger.onClick=()=>{
    const menu=music.add('div',music.main,['[role="menu"]'],{id:'tools'});
    const make=music.add('button',menu,[],{'aria-label':'Create music'});
    make.onClick=()=>{
      music.actions.push('select music');
      menu.isConnected=false;
      music.add('button',music.root,['[aria-pressed="true"]'],{'aria-label':'Music'});
    };
  };
  await Promise.all([image, video, music].map(f=>f.run()));
  for(const f of [image,video,music])assert(f.actions.includes('download'));
  assert.deepEqual(music.actions.slice(0,3),['select music','ready','submit']);
});

test('Music can redirect to a generic composer and activate late without a tool click or duplicate prompt', async () => {
  const f=fixture('music','Midnight Passage');
  const tools=f.add('button',f.root,[],{'aria-label':'Upload & tools','aria-haspopup':'menu'});
  tools.onClick=()=>f.actions.push('opened tool menu');
  let genericChecks=0;
  f.onStep=state=>{
    if (state==='blank' && f.location.pathname==='/music') f.location.pathname='/app';
    if (state==='generic' && ++genericChecks===4)
      f.add('button',f.root,[],{'aria-label':'Deselect Music'});
  };
  await f.run();
  assert.equal(genericChecks,4);
  assert.deepEqual(f.actions,['ready','submit','download','Audio (MP3)']);
  assert.equal(f.query.innerText,'Midnight Passage');
});

test('a draft or cancellation during music startup prevents input', async () => {
  await Promise.all(['draft','stop'].map(async scenario=>{
    const f=fixture('music');
    f.onStatus=message=>{
      if (!message.includes('finish opening'))return;
      if (scenario==='draft') f.editor.innerText='Leave this text alone';
      else f.abort.abort();
    };
    await assert.rejects(f.run(),error=>scenario==='draft'?safeError(error):error.name==='AbortError');
    assert.deepEqual(f.actions,[]);
    assert.equal(f.editor.innerText,scenario==='draft'?'Leave this text alone':'');
  }));
});

test('general chat, the wrong selected mode and unrelated menus receive no prompt', async () => {
  for(const scenario of ['general','wrong-mode','other-menu']){
    const f=fixture('music');
    f.location.pathname='/app';
    if(scenario==='wrong-mode')f.add('button',f.root,['[aria-selected="true"]'],{'aria-label':'Video'});
    if(scenario==='other-menu'){
      const trigger=f.add('button',f.root,[],{'aria-label':'Tools','aria-haspopup':'menu','aria-controls':'toolbox'});
      trigger.onClick=()=>{
        const menu=f.add('div',f.main,['[role="menu"]'],{id:'unrelated'});
        f.add('button',menu,[],{'aria-label':'Create music'}).onClick=()=>f.actions.push('wrong menu');
      };
    }
    await assert.rejects(f.run(),safeError);
    assert.deepEqual(f.actions,[]);
    assert.equal(f.editor.innerText,'');
  }
});

test('existing messages, nonempty drafts, attachments and ambiguous controls are never submitted', async () => {
  await Promise.all([
    f => {f.editor.innerText='My existing draft';},
    f => f.add('model-response',f.main),
    f => f.add('generated-image',f.main),
    f => f.add('file-preview',f.root),
    f => f.add('div',f.root,['.ql-editor[contenteditable="true"]']),
    f => f.add('button',f.root,[],{'aria-label':'Submit'}),
    f => {f.beforeSubmit=()=>{f.editor.innerText='Changed by user';};},
    f => {f.beforeSubmit=()=>{f.location.href='https://accounts.google.com/';};}
  ].map(async setup => {
    const f = fixture();
    setup(f);
    await assert.rejects(f.run(),safeError);
    assert(!f.actions.includes('submit'));
    assert(!f.actions.includes('download'));
  }));
});

test('a changed conversation, ambiguous downloads or lost document after submission leave manual control', async () => {
  await Promise.all([
    f => {f.query.innerText='Different question';},
    f => f.add('user-query',f.main),
    f => f.add('model-response',f.main),
    f => f.add('button',f.card,[],{'aria-label':'Download'}),
    f => vm.runInContext('delete globalThis.__gambitMedia',f.page),
    f => {f.location.href='https://accounts.google.com/signin';}
  ].map(async change => {
    const f = fixture();
    f.afterSubmit = () => change(f);
    await f.run();
    assert.deepEqual(f.actions,['ready','submit']);
    assert.deepEqual(f.checks,[]);
    assert.match(f.status.at(-1),/Use Download/);
  }));
});

test('stopping sign-in, a consent prompt or an active generation never causes a delayed click', async () => {
  await Promise.all(['signin','attention','generation'].map(async phase => {
    const f = fixture();
    if (phase==='signin') f.account.isConnected=false;
    if (phase==='attention') f.add('div',f.main,['[role="dialog"]']);
    f.onStatus = message => {
      if (/Sign in|your attention|Waiting for the new/.test(message)) f.abort.abort();
    };
    await assert.rejects(f.run(),{name:'AbortError'});
    assert.deepEqual(f.actions,phase==='generation'?['ready','submit']:[]);
  }));
});

test('isolated renderer errors cannot expose page content or sign-in details', async () => {
  const f = fixture();
  f.web.executeJavaScriptInIsolatedWorld=async()=>{throw Error('https://accounts.google.com/?secret=private');};
  await assert.rejects(f.run(),safeError);
  assert.deepEqual(f.actions,[]);
});

function renderedImage(f) {
  f.query.isConnected = false;
  f.turn.children.length = 0;
  const heading = f.add('h2',f.turn);
  heading.innerText = 'You said ' + f.options.prompt.slice(0,8) + '…';
  f.body = f.add('div',f.turn,['[dir="auto"]']);
  for (const line of f.options.prompt.split('\n')) f.add('p',f.body).innerText = line;
  for (const label of ['Copy prompt','Edit']) f.add('button',f.turn).innerText = label;
  f.add('button',f.root,[],{'aria-label':'Deselect Images'});
  f.add('h2',f.response).innerText = 'Gemini said';
  f.add('response-actions',f.response,['[hidden]']);
  f.download.attrs['aria-label'] = 'Download full size image';
}

test('a new image waits through /app, a truncated heading, early actions and delayed media', async () => {
  const f = fixture('image','Draw an ice knight.\nPale blue background.');
  f.location.pathname = '/image';
  f.afterSubmit = () => {
    renderedImage(f);
    f.location.pathname = '/app';
    f.media.complete = false;
    let polls = 0;
    f.onStep = result => {
      if (result !== 'waiting') return;
      if (++polls === 1) f.location.pathname = '/app/new-chat';
      if (polls === 2) f.media.complete = true;
    };
  };
  await f.run();
  assert.deepEqual(f.actions,['ready','submit','download']);
  assert.deepEqual(f.checks,[{args:[],actions:['ready','submit']}]);
  assert.match(f.status.at(-1),/Waiting for the download/);
});

test('recovery waits for a selected chat, ignores the composer, and downloads one visible result', async () => {
  const f = fixture('image','Draw a tree 🐦\nSoft shadows');
  f.location.pathname = '/u/3/app';
  f.editor.innerText = 'Keep my draft';
  f.editor.focus = () => f.actions.push('focus');
  f.page.document.execCommand = () => f.actions.push('type');
  f.web.getURL = () => {
    const current = f.location.href;
    if (f.location.pathname === '/u/3/app') {
      f.seed();
      f.location.pathname = '/u/3/app/selected-1';
      renderedImage(f);
      f.response.selectors = ['[id^="model-response-message-content"]'];
      f.card.onEvent = () => f.actions.push('hover');
    }
    return current;
  };
  await f.recover();
  assert.deepEqual(f.actions,['download']);
  assert.equal(f.editor.innerText,'Keep my draft');
  assert.deepEqual(f.checks,[{args:[],actions:[]}]);
  assert.equal(f.revoked,0);
  assert.deepEqual(f.loads,[]);
  assert.match(f.status.at(-1),/Waiting for the download/);
  assert(!JSON.stringify(f.status).includes('selected-1'));
  await assert.rejects(f.run(),safeError);
  await assert.rejects(f.recover(),safeError);
});

test('recovery reveals wrapper controls and rechecks the hit target before clicking', async () => {
  const f = fixture();
  f.seed();
  renderedImage(f);
  let hovered = false;
  f.download.checkVisibility = () => hovered;
  f.card.onEvent = event => {
    if (event === 'mouseenter') {
      hovered = true;
      f.actions.push('wrapper');
    }
  };
  await f.recover();
  assert.deepEqual(f.actions,['wrapper','download']);
  assert.deepEqual(f.checks,[{args:[],actions:['wrapper']}]);
});

test('recovery refuses other prompts, extra turns or results, navigation, changed state and overlays', async () => {
  await Promise.all([
    f => { f.body.children[0].innerText = 'Draw a tree with birds'; },
    f => { f.add('p',f.body).innerText = 'A second line.'; },
    f => { f.body.children[0].selectors.push('.query-text'); f.add('p',f.turn).innerText = 'Additional instructions.'; },
    f => { f.turn.children[0].innerText = f.options.prompt; f.body.children[0].innerText = 'Other'; },
    f => { f.add('user-query',f.main); },
    f => { f.add('model-response',f.main); },
    f => { f.add('generated-image',f.main); },
    f => { f.add('button',f.response,[],{'aria-label':'Download'}); },
    f => { f.add('div',f.main,['[role="dialog"]']); },
    f => { f.media.complete = false; f.onStep = () => { f.location.pathname = '/app/other'; f.media.complete = true; }; },
    f => { f.media.complete = false; f.onStep = () => { f.location.pathname = '/u/2/app/new-chat'; f.media.complete = true; }; },
    f => { f.media.complete = false; f.onStep = () => { f.account.isConnected = false; f.media.complete = true; }; },
    f => { f.media.complete = false; f.onStep = () => { vm.runInContext('delete globalThis.__gambitMedia',f.page); f.media.complete = true; }; },
    f => { f.page.document.elementFromPoint = () => f.send; f.onStep = () => { f.location.pathname = '/app/other'; }; },
  ].map(async setup => {
    const f = fixture();
    f.seed();
    renderedImage(f);
    setup(f);
    await f.recover();
    assert.deepEqual(f.actions,[]);
    assert.deepEqual(f.checks,[]);
    assert.match(f.status.at(-1),/Use Download/);
  }));
});

test('recovery never targets a tool, foreign origin, fragment, other route or invalid request', async () => {
  await Promise.all(['/images','/image/other','/app/old#section','/app/old/export','/share/old',
    'https://gemini.google.com.evil.example/app/chat','https://private@gemini.google.com/app/chat',
    'https://gemini.google.com:5000/app/chat'].map(async link => {
    const f = fixture();
    f.seed();
    f.location.href = new URL(link,f.address).href;
    await f.recover();
    assert.deepEqual(f.actions,[]);
    assert.equal(f.scripts.length,0);
    assert.deepEqual(f.checks,[]);
    assert(!JSON.stringify(f.status).includes('private'));
  }));
  const f = fixture('image','bad\0prompt');
  await assert.rejects(f.recover(),safeError);
  assert.equal(f.scripts.length,0);
});

test('stopping recovery during navigation, sign-in, or a manual download prevents another click', async () => {
  await Promise.all(['landing','signin','account','manual'].map(async phase => {
    const f = fixture();
    f.seed();
    if (phase === 'landing') f.location.pathname = '/app';
    if (phase === 'signin') f.location.href = 'https://accounts.google.com/ServiceLogin?code=secret';
    if (phase === 'account') f.account.isConnected = false;
    if (phase === 'manual') {
      f.media.complete = false;
      f.onStep = () => { f.media.complete = true; f.abort.abort(); };
    }
    f.onStatus = message => {
      if (phase === 'landing' || message.startsWith('Sign in')) f.abort.abort();
    };
    await assert.rejects(f.recover(),{name:'AbortError'});
    assert.deepEqual(f.actions,[]);
    assert.deepEqual(f.checks,[]);
    assert(!JSON.stringify(f.status).includes('secret'));
    if (phase === 'signin' || phase === 'landing') assert.equal(f.scripts.length,0);
  }));
});

test('an image handoff rechecks the selected page, turn and button before the click', async () => {
  await Promise.all([
    f => { f.location.pathname = '/app/replaced'; },
    f => { f.query.innerText = 'Edited'; },
    f => { f.download.isConnected = false; },
    f => { f.add('user-query',f.main); },
    f => { f.page.document.elementFromPoint = () => f.editor; }
  ].map(async change => {
    const f = fixture();
    f.seed();
    f.onImageReady = () => change(f);
    await f.recover();
    assert.deepEqual(f.checks,[{args:[],actions:[]}]);
    assert.equal(f.revoked,1);
    assert.deepEqual(f.actions,[]);
  }));
});

test('a standalone tool result cannot authorize a conversation image handoff', async () => {
  const f = fixture();
  f.afterSubmit = () => {
    f.location.pathname = '/image';
    f.turn.isConnected = false;
  };
  await f.run();
  assert.deepEqual(f.checks,[]);
  assert.equal(f.actions.filter(a=>a==='submit').length,1);
});

test('recovery stops automatic scanning after five minutes on the chat list', async t => {
  const f = fixture();
  f.location.pathname = '/app';
  const now = Date.now;
  let offset = 0;
  t.mock.method(Date,'now',() => now()+offset);
  f.web.getURL = () => { offset = 300001; return f.location.href; };
  await f.recover();
  assert.deepEqual(f.actions,[]);
  assert.deepEqual(f.checks,[]);
  assert.deepEqual(f.scripts,[]);
  assert.match(f.status.at(-1),/Use Download/);
});

function formats(f,trigger,names) {
  Object.assign(f.download.attrs,{'aria-label':trigger,'aria-haspopup':'menu','aria-controls':'formats'});
  f.download.onClick = () => {
    f.actions.push('open menu');
    f.menu = f.add('div',f.main,['[role="menu"]'],{id:'formats'});
    f.items = names.map(name => {
      const item = f.add('button',f.menu,['[role="menuitem"]'],{'aria-label':name});
      item.onClick = () => f.actions.push(name);
      return item;
    });
  };
}

describe('verified video and music downloads', {concurrency:true}, () => {
  test('selected tool chips are proof only and unrelated music examples stay untouched', async () => {
    await Promise.all(['music','video','image'].map(async kind => {
      const f = fixture(kind);
      f.location.pathname = '/app';
      const mode = {music:'Music',video:'Videos',image:'Images'}[kind];
      const chip = f.add('button',f.root,[],{'aria-label':'Deselect '+mode});
      chip.onClick = () => f.actions.push('wrong mode');
      if (kind === 'music') {
        const example = f.add('music-player',f.main);
        for (const name of ['Download MP3','Play']) {
          f.add('button',example,[],{'aria-label':name}).onClick = () => f.actions.push('example');
        }
      }
      await f.run();
      assert.deepEqual(f.actions,['ready','submit','download',...(kind==='music'?['Audio (MP3)']:[])]);
    }));
    const wrong = fixture('video');
    wrong.location.pathname = '/app';
    wrong.add('button',wrong.root,[],{'aria-label':'Deselect Music'});
    await assert.rejects(wrong.run(),safeError);
    assert.deepEqual(wrong.actions,[]);
    assert.equal(wrong.editor.innerText,'');
  });

  test('direct MP3 and MP4 controls receive one grant just before the click', async () => {
    await Promise.all([['music','Download audio (.mp3)'],['music','Download MP3'],
      ['video','Download video (MP4)'],['video','Download as MP4']].map(async ([kind,name]) => {
      const f = fixture(kind);
      f.seed();
      f.download.attrs = {'aria-label':name};
      f.download.onClick = () => f.actions.push('save');
      if (kind === 'music') {
        f.media.isConnected = false; // player creates audio only when played
        const sample = f.add('music-player',f.main);
        f.add('button',sample,[],{'aria-label':'Download MP3'}).onClick = () => f.actions.push('wrong');
        f.add('button',f.card,[],{'aria-label':'Download video (MP4)'}).onClick = () => f.actions.push('cover');
      } else {
        f.add('file-preview',f.turn).innerText = 'reference.png';
      }
      await f.recover();
      assert.deepEqual(f.mediaChecks,[{args:[kind],actions:[]}]);
      assert.deepEqual(f.actions,['save']);
      assert.deepEqual(f.checks,[]);
      assert.equal(f.revoked,0);
    }));
  });

  test('linked format menus select the requested download and never a cover, upgrade or publish action', async () => {
    await Promise.all([
      ['video','Share','Download video'],
      ['video','Download','Video (.mp4)'],
      ['music','Download','Audio only (.MP3)'],
      ['music','Download track','Audio only MP3 track'],
      ['music','Download music','Download MP3']
    ].map(async ([kind,trigger,choice]) => {
      const f = fixture(kind);
      f.seed();
      formats(f,trigger,['Publish','Share on YouTube','Upgrade','Download in 4K',
        kind==='music'?'Video (MP4)':'Audio (MP3)',choice]);
      await f.recover();
      assert.deepEqual(f.actions,['open menu',choice]);
      assert.deepEqual(f.mediaChecks,[{args:[kind],actions:['open menu']}]);
      assert.deepEqual(f.checks,[]);
      assert.equal(f.revoked,0);
    }));
  });

  test('a track menu linked on opening revokes a direct grant before selecting the exact MP3', async () => {
    const f=fixture('music');
    f.seed();
    formats(f,'Download track',['Video Audio with cover art','Audio only MP3 track']);
    const open=f.download.onClick;
    f.download.attrs={'aria-label':'Download track'};
    f.download.onClick=()=>{f.download.attrs['aria-controls']='formats';open();};
    await f.recover();
    assert.deepEqual(f.actions,['open menu','Audio only MP3 track']);
    assert.equal(f.revoked,1);
    assert.equal(f.mediaChecks.length,2);
  });

  test('CSS-hidden player controls get a scoped pointer move, then a separate verified download', async () => {
    const f = fixture('video');
    f.seed();
    f.page.innerWidth=10000;
    f.page.innerHeight=800;
    let moves=[];
    f.web.getZoomFactor=()=>1.25;
    f.web.sendInputEvent=event=>moves.push(event);
    f.download.checkVisibility=()=>moves.length>0;
    await f.recover();
    assert.deepEqual(moves,[{type:'mouseMove',x:Math.round((f.media.left+70)*1.25),y:105}]);
    assert.deepEqual(f.mediaChecks,[{args:['video'],actions:[]}]);
    assert.deepEqual(f.actions,['download']);
  });

  test('an incomplete player may change before its enabled download becomes available', async () => {
    const f = fixture('video');
    f.seed();
    f.download.disabled = true;
    f.onStep = state => {
      if (state !== 'waiting') return;
      f.media.isConnected = false;
      f.media = f.add('video',f.card);
      f.download.disabled = false;
    };
    await f.recover();
    assert.deepEqual(f.mediaChecks,[{args:['video'],actions:[]}]);
    assert.deepEqual(f.actions,['download']);
  });

  test('the second check revokes changed media, labels, menus, controls or cancelled requests', async () => {
    await Promise.all([
      ['video',false,f => { f.media.isConnected=false; f.add('video',f.card); }],
      ['video',false,f => { f.query.innerText='Edited'; }],
      ['video',false,f => { f.download.attrs['aria-label']='Download MP4'; }],
      ['video',true,f => { f.location.pathname='/app/replaced'; }],
      ['music',true,f => { f.items[0].attrs['aria-label']='Video (MP4)'; }],
      ['music',true,f => { f.menu.id='different'; }],
      ['music',true,f => { f.items[0].isConnected=false; f.add('button',f.menu,[],{'aria-label':'MP3'}); }],
      ['music',true,f => { f.abort.abort(); }]
    ].map(async ([kind,menu,change]) => {
      const f = fixture(kind);
      f.seed();
      if (menu) formats(f,'Download',[kind==='music'?'MP3':'MP4']);
      f.onMediaReady = () => change(f);
      await f.recover().catch(error => {
        assert.equal(f.abort.signal.aborted,true);
        assert.equal(error.name,'AbortError');
      });
      const actions = menu?['open menu']:[];
      assert.deepEqual(f.actions,actions);
      assert.deepEqual(f.mediaChecks,[{args:[kind],actions}]);
      assert.equal(f.revoked,1);
    }));
  });

  test('no handoff for an unsupported format, ambiguous choices, unrelated menu, or mismatched prompt', async () => {
    await Promise.all([
      f => formats(f,'Download',['Video (MP4)','Cover art','Share to YouTube']),
      f => formats(f,'Download track',['Video Audio with cover art','Audio only MP3 track with video']),
      f => formats(f,'Download',['Audio (MP3)','Download MP3']),
      f => { formats(f,'Download',['MP3']); f.download.attrs['aria-controls']='someone-else'; },
      f => { f.query.innerText='Draw a tree near a lake'; },
      f => { f.add('model-response',f.main); }
    ].map(async setup => {
      const f = fixture('music');
      f.seed();
      setup(f);
      await f.recover();
      assert(f.actions.every(action => action === 'open menu'));
      assert.deepEqual(f.mediaChecks,[]);
      assert.match(f.status.at(-1),/Use Download/);
    }));
  });

  test('a reference is allowed only for an explicit video with supported binary image data', async () => {
    for (const [kind,reference] of [
      ['image',{bytes:Buffer.from('a'),mime:'image/png'}],['music',{bytes:Buffer.from('a'),mime:'image/jpeg'}],
      ['video',null],['video',{bytes:'secret',mime:'image/webp'}],['video',{bytes:Buffer.alloc(0),mime:'image/png'}],
      ['video',{bytes:Buffer.from('a'),mime:'text/html'}],['video',{bytes:Buffer.alloc(20*1024*1024+1),mime:'image/png'}]
    ]) {
      const f = fixture(kind);
      f.options.reference = reference;
      await assert.rejects(f.run(),safeError);
      assert.equal(f.scripts.length,0);
      assert.deepEqual(f.actions,[]);
    }
  });

  test('one verified reference survives upload and submit, with unchanged prompt and attachment identity', async t => {
    const cases = new Map();
    t.mock.method(references,'attachReference',async (web,options) => {
      const f = cases.get(web);
      const state = f.page.__gambitMedia;
      assert.equal(state.stage,'filled');
      assert.equal(state.referenceRequested,true);
      assert.equal(state.editor.innerText,f.options.prompt);
      assert.equal(options.token,state.token);
      assert.equal(options.world,f.scripts[0].world);
      assert.equal(options.signal,f.options.signal);
      assert.equal(options.reference,f.options.reference);
      f.actions.push('attach');
      const original = f.add('file-preview',f.root);
      if (f.scenario !== 'unverified') state.reference = original;
      if (f.scenario === 'duplicate') f.add('attachment-preview',f.root);
      if (f.scenario === 'edited') f.editor.innerText = 'changed';
      if (f.scenario === 'failed') throw Error('private upload details');
      if (f.scenario === 'replaced') f.beforeSubmit = () => {
        original.isConnected=false;
        f.add('file-preview',f.root);
      };
      if (f.scenario === 'ok') {
        f.send.disabled = true;
        f.onStep = code => { if (code === 'waiting') f.send.disabled = false; };
        f.afterSubmit = () => { f.add('file-preview',f.turn).innerText='reference.png'; };
      }
    });
    await Promise.all(['ok','duplicate','edited','failed','unverified','replaced'].map(async scenario => {
      const f = fixture('video','Animate this gently.');
      f.scenario = scenario;
      cases.set(f.web,f);
      f.options.reference = {bytes:Buffer.from('synthetic'),mime:'image/png'};
      f.add('button',f.root,[],{'aria-label':'Deselect Videos'});
      if (scenario === 'ok') {
        await f.run();
        assert.deepEqual(f.actions,['attach','ready','submit','download']);
        assert.equal(f.mediaChecks.length,1);
      } else {
        await assert.rejects(f.run(),safeError);
        assert.deepEqual(f.actions,scenario==='replaced'?['attach','ready']:['attach']);
        assert.deepEqual(f.mediaChecks,[]);
      }
    }));
  });
});
