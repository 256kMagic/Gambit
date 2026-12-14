'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { attachSites } = require('../src/sites.cjs');
const webTools = require('../src/web-tools.js');

const googleRoutes = {
  '': 'https://gemini.google.com/app',
  images: 'https://gemini.google.com/images',
  video: 'https://gemini.google.com/videos',
  music: 'https://gemini.google.com/music',
  flow: 'https://flow.google.com/',
  flowmusic: 'https://www.flowmusic.app/',
  photos: 'https://photos.google.com/login',
  pomelli: 'https://labs.google.com/pomelli/about',
  merchant: 'https://merchants.google.com/',
  youtube: 'https://studio.youtube.com/',
  cloudvideo: 'https://console.cloud.google.com/agent-platform/studio/media/video',
  vids: 'https://docs.google.com/videos/create',
  notebook: 'https://notebook.google.com/',
  speech: 'https://aistudio.google.com/generate-speech',
  studio: 'https://aistudio.google.com/',
  stitch: 'https://stitch.google.com/',
  genie: 'https://labs.google/projectgenie',
  playground: 'https://playground.google/',
  labs: 'https://labs.google/'
};

// No network requests or credentials. Capture the Electron boundaries instead.
function fixture(host={}) {
  const events = [], views = [], attached = new Set(), opened = [], sessions = new Map();
  const trusted = {
    mainFrame: {}, send: (name, value) => events.push(typeof value === 'string' ? { name, value } : { name, ...value }),
    focus() {}, isDestroyed: () => false,
  };
  const win = Object.assign(new EventEmitter(), {
    webContents: trusted, getContentSize: () => [900, 640], isDestroyed: () => false,
    contentView: { addChildView: v => attached.add(v), removeChildView: v => attached.delete(v) },
  });
  const ipcMain = {
    handle(name, fn) { assert.equal(name, 'relay:site'); this.handler = fn; },
    removeHandler() { delete this.handler; },
  };
  class View {
    constructor({ webPreferences }) {
      this.preferences = webPreferences;
      const session = sessions.get(webPreferences.partition) || Object.assign(new EventEmitter(), {
        setPermissionRequestHandler(fn) { this.request = fn; },
        setPermissionCheckHandler(fn) { this.check = fn; },
        setDevicePermissionHandler(fn) { this.device = fn; },
        setDisplayMediaRequestHandler(fn) { this.media = fn; },
        webRequest: { onBeforeRequest(fn) { this.check = fn; } },
        async closeAllConnections() { this.disconnected = true; },
        async clearData() { this.cleared = true; },
        async clearAuthCache() { this.signedOut = true; },
      });
      sessions.set(webPreferences.partition, session);
      this.webContents = Object.assign(new EventEmitter(), {
        session, loads: [], focus() {}, stop() { this.stopped = true; }, isDestroyed() { return !!this.closed; },
        close() { this.closed = true; this.emit('destroyed'); }, setAudioMuted(v) { this.muted = v; },
        setWindowOpenHandler(fn) { this.popup = fn; },
        async loadURL(url) { this.loads.push(url); this.location = url; },
        getURL() { return this.location; }, reload() { this.reloaded = true; },
        navigationHistory: {
          canGoBack() { return !!this.earlier; }, goBack() { this.back = true; },
          canGoForward() { return !!this.later; }, goForward() { this.forward = true; }
        },
      });
      this.webContents.on('did-navigate', (_, url) => { this.webContents.location = url; });
      this.webContents.on('did-navigate-in-page', (_, url, main) => { if (main) this.webContents.location = url; });
      views.push(this);
    }
    setBounds(rect) { this.bounds = rect; }
    setVisible(value) { this.visible = value; }
  }
  const shell = { async openExternal(url) { opened.push(url); } };
  const dialog = {
    calls: [],
    showSaveDialogSync(parent, opts) {
      this.calls.push({ parent, opts });
      return this.result;
    }
  };
  const mountGemini=attachSites(win, host, { ipcMain, WebContentsView: View, shell, dialog });
  const invoke = (op, id, route) => ipcMain.handler({ sender: trusted, senderFrame: trusted.mainFrame }, op, id, route);
  return { win, events, views, attached, ipcMain, invoke, opened, shell, dialog, mountGemini };
}

test('project imports do not launch Gemini or Notebook and leave open Google tabs in place',async()=>{
  const host={}, {invoke,views}=fixture(host);
  const unopened=await host.projectPages();
  for(const id of ['google','notebook'])assert.equal(unopened.find(s=>s.id===id).status,'open-tab');
  assert(!views.some(v=>v.webContents.loads.some(u=>[googleRoutes[''],googleRoutes.notebook].includes(u))));
  await invoke('open','google','');
  const main=views.at(-1).webContents;
  main.executeJavaScriptInIsolatedWorld=async()=>({found:[],login:true});
  const opened=await host.projectPages();
  assert.equal(opened.find(s=>s.id==='google').status,'sign-in');
  assert.deepEqual(main.loads,[googleRoutes['']]);
  assert.equal(main.isDestroyed(),false);
});

test('a stored web project opens in its own provider partition using only an opaque library key',async()=>{
  const key='57948988-d07d-4a3b-8b52-21d6139af922',route='project-'+key;
  const url='https://claude.ai/project/99d1d969-c3ad-4ee0-bf73-225a61bb1070';
  const root=path.resolve('test');
  const host={projectRoot:root,db:{prefs:{},projectIndexes:[{root,labels:{[key]:'Library nickname'},refs:[{key,ids:['claudeWeb'],web:true,url}]}]}};
  const {invoke,views,opened}=fixture(host);
  assert.ok((await invoke('open','google',route)).error);
  assert.ok((await invoke('open','claude',url)).error);
  assert.equal(views.length,0);
  assert.deepEqual(await invoke('open','claude',route),{});
  assert.equal(views[0].preferences.partition,'persist:relay-site-claude');
  assert.equal((await invoke('list')).tabs[0].projectLabel,'Library nickname');
  assert.deepEqual(views[0].webContents.loads,[url]);
  assert.ok(!JSON.stringify(await invoke('list')).includes(url));
  assert.deepEqual(await invoke('drop','claude',route),{});
  host.db.projectIndexes[0].refs[0].url='https://other.invalid/project/99d1d969-c3ad-4ee0-bf73-225a61bb1070';
  assert.ok((await invoke('open','claude',route)).error);
  assert.equal(views.length,1);
  assert.deepEqual(opened,[]);
});

test('site controls reject foreign frames, free-form URLs and inherited property names', async () => {
  const { ipcMain, win, invoke, views } = fixture();
  const sender = win.webContents;
  assert((await ipcMain.handler({ sender, senderFrame: {} }, 'open', 'chatgpt')).error);
  assert((await ipcMain.handler({ sender: {}, senderFrame: sender.mainFrame }, 'open', 'chatgpt')).error);
  for (const id of ['__proto__', 'constructor', 'https://chatgpt.com', ['claude']]) {
    assert((await invoke('open', id)).error);
  }
  for (const op of ['pages','list','layout','drop','forward','stop','home','close','clear','fresh']) {
    for (const senderFrame of [null, undefined, {}]) {
      assert((await ipcMain.handler({ sender, senderFrame }, op, 'chatgpt', '')).error);
    }
  }
  assert.equal(views.length, 0);
});

test('a new chat tab for each service uses its own home, keeps the original page and expires on close',async()=>{
  for(const [id,url] of Object.entries({chatgpt:'https://chatgpt.com/',claude:'https://claude.ai/',
    google:googleRoutes[''],antigravity:'https://antigravity.google.com/',nyquest:'https://app.nyquest.ai/'})){
    const {invoke,views,attached}=fixture();
    assert.ok((await invoke('fresh',id)).error);
    await invoke('open',id,'');
    const first=views[0].webContents;
    first.emit('did-navigate',{},url+'conversation/secret',200);
    assert.deepEqual(await invoke('fresh',id),{});
    const duplicate=views[1].webContents;
    const result=await invoke('list');
    const route=result.active.route;
    assert.match(route,/^chat-[a-f0-9-]{36}$/);
    assert.equal(result.tabs[1].chatNumber,2);
    assert.equal(duplicate.session,first.session);
    assert(duplicate!==first&&first.muted&&attached.has(views[1]));
    assert.deepEqual(duplicate.loads,[url]);
    assert.equal(first.getURL(),url+'conversation/secret');
    assert(!JSON.stringify(result).includes('secret'));
    assert.deepEqual(await invoke('open',id,''),{});
    assert(attached.has(views[0]));
    assert.deepEqual(first.loads,[url]);
    assert.deepEqual(await invoke('open',id,route),{});
    assert.deepEqual(duplicate.loads,[url]);
    assert.deepEqual(await invoke('close'),{});
    assert.deepEqual(await invoke('open',id),{});
    assert(attached.has(views[1]));
    assert.deepEqual(await invoke('home',id,route),{});
    assert.deepEqual(duplicate.loads,[url,url]);
    assert.deepEqual(await invoke('drop',id,route),{});
    assert.ok(duplicate.closed&&!first.closed);
    assert.ok((await invoke('open',id,route)).error);
    assert.equal(views.length,2);
  }
});

test('an extra provider tab cannot supply a destination, change accounts, open a notebook or bypass the tab limit',async()=>{
  const {invoke,views,opened}=fixture();
  await invoke('open','google','flow');
  for(const route of ['','notebook','https://example.invalid',{},null]){
    assert.ok((await invoke('fresh','google',route)).error);
  }
  assert.ok((await invoke('fresh','claude')).error);
  for(let n=2;n<=12;n++)assert.deepEqual(await invoke('fresh','google'),{});
  const {tabs,active}=await invoke('list');
  assert.equal(views.length,12);
  assert.equal(new Set(tabs.map(t=>t.route)).size,12);
  assert.deepEqual(tabs.slice(1).map(t=>t.chatNumber),[2,3,4,5,6,7,8,9,10,11,12]);
  assert(views.slice(1).every(v=>v.webContents.loads[0]===googleRoutes['']));
  assert.match((await invoke('fresh','google')).error,/12/);
  for(const id of ['claude',['google']]){
    for(const op of ['open','drop','external'])assert.ok((await invoke(op,id,active.route)).error);
  }
  assert.ok((await invoke('external','google',active.route)).error);
  assert.ok((await invoke('open','google','chat-00000000-0000-0000-0000-000000000000')).error);
  assert.deepEqual(opened,[]);
  assert.deepEqual(await invoke('list'),{tabs,active});
  assert.deepEqual(await invoke('clear','google'),{});
  assert.equal((await invoke('list')).tabs.length,0);
  assert(views.every(v=>v.webContents.closed));
});

test('browser directory lists fixed tool starts without revealing visited URLs or launching a page', async () => {
  const {invoke, views, opened}=fixture();
  const {pages}=await invoke('pages');
  assert.equal(views.length,0);
  assert.equal(opened.length,0);
  for(const [route,address] of Object.entries(googleRoutes))
    assert(pages.some(p=>p.id==='google'&&p.route===route&&p.address===address));
  assert(pages.every(p=>p.address.startsWith('https://')));
  await invoke('open','claude','');
  views[0].webContents.loads.push('https://claude.ai/chat/private-id');
  assert.deepEqual((await invoke('pages')).pages,pages);
});

test('layout is bounded, persists between tabs and stays inside the resized window', async () => {
  const {invoke, views, win} = fixture();
  assert.deepEqual(await invoke('layout', undefined, {top:130, left:256}), {});
  await invoke('open','claude','projects');
  const initial = {x:256, y:130, width:644, height:510};
  assert.deepEqual(views[0].bounds, initial);
  for (const bounds of [null, [], 0, {top:90}, {left:0}, {top:79,left:0}, {top:201,left:0},
    {top:96,left:-1}, {top:96,left:401}, {top:NaN,left:0}, {top:100.5,left:0}, {top:96,left:'0'}]) {
    assert((await invoke('layout','claude',bounds)).error);
    assert.deepEqual(views[0].bounds, initial);
  }
  assert((await invoke('layout','nyquest',{top:100,left:50})).error);
  assert.deepEqual(await invoke('layout','claude',{top:200,left:400}), {});
  await invoke('close');
  await invoke('open','chatgpt','images');
  assert.deepEqual(views[1].bounds, {x:400,y:200,width:500,height:440});
  win.getContentSize = () => [300,110];
  win.emit('resize');
  assert.deepEqual(views[1].bounds, {x:300,y:110,width:0,height:0});
  assert.deepEqual(await invoke('layout','chatgpt',{top:80,left:0}), {});
  assert.deepEqual(views[1].bounds, {x:0,y:80,width:300,height:30});
});

test('opening more than twelve tabs never silently evicts another draft', async () => {
  const {invoke, views, attached} = fixture();
  assert.deepEqual(await invoke('list'),{tabs:[],active:null});
  const routes = Object.keys(googleRoutes).slice(0,12);
  for (const route of routes) assert.deepEqual(await invoke('open','google',route),{});
  const full = await invoke('list');
  assert.deepEqual(full.tabs.map(t=>t.route),routes);
  assert.deepEqual(full.active,{id:'google',route:routes.at(-1)});
  assert.match((await invoke('open','chatgpt','')).error,/12/);
  assert.deepEqual(await invoke('list'),full);
  assert.equal(views.length,12);
  assert.equal(attached.size,1);
  await invoke('open','google',routes[0]);
  assert.equal(views[0].webContents.loads.length,1);
  assert(views.slice(1).every(v=>!v.visible && v.webContents.muted));
  for (const route of [undefined,'constructor','invalid','https://gemini.google.com/',[]]) {
    assert((await invoke('drop','google',route)).error);
  }
  assert.deepEqual(await invoke('drop','google',routes[0]),{});
  assert.equal(attached.size,0);
  assert.equal((await invoke('list')).active,null);
  assert.deepEqual(await invoke('open','chatgpt',''),{});
  assert.equal((await invoke('list')).tabs.length,12);
  assert.deepEqual((await invoke('list')).active,{id:'chatgpt',route:''});
});

test('detached pages can finish navigating but never become visible, audible or active on their own', async () => {
  const {invoke, views, events, attached} = fixture();
  await invoke('open','claude','projects');
  await invoke('open','claude','artifacts');
  const [projects, artifacts] = views;
  const old = projects.webContents, n = events.length;
  old.emit('did-navigate',{},'https://accounts.claude.ai/login?code=secret',200);
  old.emit('did-stop-loading');
  old.emit('page-title-updated',{},'secret conversation');
  assert.equal(events.length,n);
  assert(old.muted && !projects.visible);
  const list = await invoke('list');
  assert.deepEqual(list.active,{id:'claude',route:'artifacts'});
  assert.equal(list.tabs[0].host,'accounts.claude.ai');
  assert(!JSON.stringify(list).includes('secret'));
  assert(!JSON.stringify(events).includes('secret'));
  await invoke('open','claude','projects');
  assert.equal(old.loads.length,1);
  assert.equal(events.at(-1).host,'accounts.claude.ai');
  assert(projects.visible && !old.muted && !artifacts.visible);
  old.emit('did-navigate',{},'https://unsafe.example/path?token=secret',200);
  assert(old.stopped && old.muted && !projects.visible);
  assert.equal(events.at(-1).host,'');
  await invoke('open','claude','artifacts');
  await invoke('open','claude','projects');
  assert(old.muted && !projects.visible);
  await invoke('home','claude','projects');
  old.emit('did-navigate',{},'https://claude.ai/projects',200);
  assert(projects.visible && !old.muted);
  old.close();
  assert.equal(attached.size,0);
  assert.equal((await invoke('list')).tabs.length,1);
  assert.equal((await invoke('list')).active,null);
});

test('clearing a provider closes every one of its pages while other providers remain available', async () => {
  const {invoke, views, attached} = fixture();
  await invoke('open','claude','projects');
  await invoke('open','google','images');
  await invoke('open','google','flow');
  const google = views[1].webContents.session;
  assert.equal(google,views[2].webContents.session);
  assert.equal(google.listenerCount('will-download'),1);
  const clearing = Promise.withResolvers();
  google.clearData = () => clearing.promise;
  google.clearAuthCache = async () => { throw Error('private auth detail'); };
  const cleared = invoke('clear','google');
  assert(views[1].webContents.closed && views[2].webContents.closed);
  assert.equal(attached.size,0);
  assert.deepEqual((await invoke('list')).tabs.map(t=>t.id),['claude']);
  await invoke('open','claude','projects');
  await new Promise(setImmediate);
  assert.match((await invoke('open','google','music')).error,/cleared/);
  clearing.resolve();
  const result = await cleared;
  assert.match(result.error,/clear site data/);
  assert(!result.error.includes('private'));
  assert(!views[0].webContents.closed);
  assert(attached.has(views[0]));
  assert.deepEqual(await invoke('open','google','flow'),{});
  assert.equal(google.listenerCount('will-download'),1);
});

test('guest shortcuts only forward fixed actions for active, non-repeating key presses', async () => {
  const {invoke, views, events, win} = fixture();
  await invoke('open','chatgpt','');
  await invoke('open','claude','code');
  const [a,b] = views.map(v=>v.webContents);
  const keydown = (web,key,flags={}) => {
    let blocked = false;
    web.emit('before-input-event',{preventDefault(){blocked=true;}},{type:'keyDown',control:true,key,...flags});
    return blocked;
  };
  for (const [key,flags,value] of [
    ['t',{},'new'], ['n',{},'fresh'], ['L',{},'location'], ['w',{},'drop'], ['Tab',{},'next'],
    ['Tab',{shift:true},'prev'], ['R',{},'reload'], ['B',{shift:true},'exit'],
    ['ArrowLeft',{alt:true,control:false},'back'], ['ArrowRight',{alt:true,control:false},'forward']
  ]) {
    const count = events.length;
    assert(keydown(b,key,flags));
    assert.equal(events.length,count+1);
    assert.deepEqual(events.at(-1),{name:'relay:browser-shortcut',value});
  }
  const count = events.length;
  for (const [key,flags] of [['r',{type:'keyUp'}],['t',{shift:true}],['w',{control:false}],
    ['t',{meta:true}],['w',{alt:true}],['l',{isComposing:true}],['b',{}],['secret',{}]]) {
    assert(!keydown(b,key,flags));
  }
  assert(keydown(b,'w',{isAutoRepeat:true}));
  assert(!keydown(a,'t'));
  await invoke('close');
  assert(!keydown(b,'w'));
  win.emit('closed');
  assert(!keydown(a,'l'));
  assert.equal(events.length,count);
});

test('sites use separate restricted sessions, keep header visible, reuse pages and clean up on exit', async () => {
  const { invoke, views, attached, events, win, ipcMain } = fixture();
  const sites = { chatgpt: 'chatgpt.com', claude: 'claude.ai', nyquest: 'app.nyquest.ai',
    antigravity: 'antigravity.google.com', google: 'gemini.google.com' };
  for (const [id, host] of Object.entries(sites)) {
    assert.deepEqual(await invoke('open', id), {});
    const v = views.at(-1);
    assert.equal(attached.size, 1);
    assert(attached.has(v));
    assert.deepEqual(v.bounds, { x: 0, y: 96, width: 900, height: 544 });
    assert.deepEqual(v.webContents.loads, [id === 'google' ? googleRoutes[''] : 'https://' + host + '/']);
    assert.deepEqual(events.at(-1), { name: 'relay:site-state', id, route:'', host:'', loading:true,
      error:'', canBack:false, canForward:false });
    v.webContents.emit('did-navigate', {}, v.webContents.getURL(), 200);
    assert.equal(events.at(-1).host, host);
    assert(v.preferences.sandbox && v.preferences.contextIsolation && v.preferences.webSecurity);
    assert(!v.preferences.preload && !v.preferences.nodeIntegration && !v.preferences.webviewTag);
    assert.equal(v.webContents.session.check(), false);
    assert.equal(v.webContents.session.device(), false);
    v.webContents.session.request(null, 'media', ok => assert.equal(ok, false));
    assert.deepEqual(v.webContents.popup({ url: 'https://' + host }), { action: 'deny' });
  }
  assert.equal(new Set(views.map(v => v.preferences.partition)).size, 5);
  win.getContentSize = () => [1400, 800];
  win.emit('resize');
  assert.equal(views.at(-1).bounds.height, 704);
  await invoke('close');
  assert.equal(attached.size, 0);
  assert(views.at(-1).webContents.muted);
  await invoke('open', 'claude');
  assert.equal(views.length, 5);
  assert.equal(views[1].webContents.loads.length, 1);
  assert(attached.has(views[1]));
  const stale = ipcMain.handler;
  win.emit('closed');
  assert(views.every(v => v.webContents.closed));
  assert.equal(ipcMain.handler, undefined);
  assert.equal(win.listenerCount('resize'),0);
  assert((await stale({sender:win.webContents,senderFrame:win.webContents.mainFrame},'open','claude')).error);
  assert.equal(views.length,5);
});

test('navigation and redirects block unrelated hosts and only report the committed hostname', async () => {
  const { invoke, views, events } = fixture();
  await invoke('open', 'chatgpt');
  const web = views[0].webContents;
  web.emit('did-navigate', {}, web.getURL(), 200);
  for (const url of ['https://chatgpt.com.example.org/', 'file:///local', 'https://claude.ai/',
    'http://chatgpt.com/', 'https://chatgpt.com:5000/', 'https://name@chatgpt.com/', 'mailto:user@example.org']) {
    for (const event of ['will-redirect', 'will-frame-navigate', 'will-navigate']) {
      let prevented = false;
      web.emit(event, { url, isMainFrame: true, preventDefault() { prevented = true; } });
      assert(prevented, url);
    }
    web.session.webRequest.check({ resourceType: 'mainFrame', url }, result => assert(result.cancel));
  }
  const auth = 'https://auth.openai.com/login?code=private-secret';
  web.emit('will-redirect', { url: auth, preventDefault: assert.fail });
  web.emit('did-start-navigation', { isMainFrame: true, url: auth });
  assert.equal(events.at(-1).host, 'chatgpt.com');
  web.emit('did-navigate', {}, auth, 200);
  web.emit('did-stop-loading');
  assert.equal(events.at(-1).host, 'auth.openai.com');
  assert.equal(events.at(-1).loading, false);
  web.emit('did-fail-load', {}, -1, 'private-secret', auth, true);
  assert(events.at(-1).error);
  assert(!JSON.stringify(events).includes('private-secret'));
  await invoke('open', 'claude');
  web.emit('did-stop-loading');
  assert.equal(events.at(-1).id, 'claude');
});

test('reload, back, forward, stop and explicit clear affect only the active site', async () => {
  const { invoke, views, attached } = fixture();
  await invoke('open', 'claude');
  await invoke('open', 'nyquest');
  const web = views[1].webContents;
  assert((await invoke('back')).error);
  assert((await invoke('forward')).error);
  web.navigationHistory.earlier = web.navigationHistory.later = true;
  await invoke('reload');
  await invoke('back');
  await invoke('forward');
  await invoke('stop');
  assert(web.reloaded && web.navigationHistory.back && web.navigationHistory.forward && web.stopped);
  assert.deepEqual((await invoke('list')).tabs[1], { id:'nyquest', route:'', host:'', loading:false,
    error:'', canBack:true, canForward:true });
  assert((await invoke('clear', 'claude')).error);
  const clear = invoke('clear', 'nyquest');
  assert((await invoke('open', 'nyquest')).error);
  assert.deepEqual(await clear, {});
  assert(web.closed && web.session.disconnected && web.session.cleared && web.session.signedOut);
  assert(!views[0].webContents.session.cleared);
  assert.equal(attached.size, 0);
  await invoke('open', 'nyquest');
  assert.equal(views.length, 3);
});

test('classic script and trusted host agree on the entire Web tool catalog and guide order', () => {
  const js = fs.readFileSync(require.resolve('../src/web-tools.js'), 'utf8');
  const browser = vm.runInNewContext(js + '\nwebTools', {});
  assert.equal(JSON.stringify(browser), JSON.stringify(webTools));
  const titles = new Set();
  for (const t of webTools) {
    const name = t.id + '/' + t.title;
    assert(!titles.has(name), name);
    titles.add(name);
    for (const field of ['id', 'title', 'group', 'detail', 'hint', 'source']) {
      assert.equal(typeof t[field], 'string', name);
      assert(t[field].trim(), name);
    }
    assert.match(t.route, /^[a-z]{0,24}$/);
    assert.equal(!!t.standalone, t.route === 'desktop');
    assert.equal(new URL(t.source).protocol, 'https:');
  }
  for (const entry of ['chatgpt/Images', 'chatgpt/Deep research', 'chatgpt/Custom GPTs (legacy)',
    'chatgpt/Canvas and inline editing', 'claude/Cowork', 'claude/Desktop extensions',
    'antigravity/Remote Agents', 'nyquest/Multi-model Splicer', 'google/Gemini · Nano Banana',
    'google/Flow · Veo and Omni', 'google/Gemini · Lyria music', 'google/Flow Music · Song studio',
    'google/AI Studio · Speech']) assert(titles.has(entry), entry);
  assert.deepEqual(new Set(webTools.filter(t => t.id === 'google').map(t => t.route)), new Set(Object.keys(googleRoutes)));
});

test('each fixed route and guide opens only at its provider, with no panel for browser-only operations', async () => {
  const { invoke, views, opened, attached } = fixture();
  const origins = { chatgpt: 'https://chatgpt.com', claude: 'https://claude.ai',
    nyquest: 'https://app.nyquest.ai', antigravity: 'https://antigravity.google.com' };
  const desktop = { chatgpt: 'https://chatgpt.com/download/', claude: 'https://claude.com/download',
    antigravity: 'https://antigravity.google/download/' };
  for (const [index, t] of webTools.entries()) {
    assert.deepEqual(await invoke('source', t.id, index), {}, t.title);
    assert.equal(opened.at(-1), t.source);
    assert.deepEqual(await invoke('external', t.id, t.route), {}, t.title);
    if (t.standalone) {
      assert.equal(opened.at(-1), desktop[t.id]);
      assert((await invoke('open', t.id, t.route)).error);
    } else if (t.id === 'google') {
      assert.equal(opened.at(-1), googleRoutes[t.route], t.title);
    } else {
      assert.equal(new URL(opened.at(-1)).origin, origins[t.id]);
    }
  }
  assert.equal(views.length, 0);
  assert.equal(opened.length, webTools.length * 2);
  const seen = new Set();
  for (const [index, t] of webTools.entries()) {
    if (t.standalone) continue;
    const key = t.id + ':' + t.route;
    if (seen.has(key)) continue;
    seen.add(key);
    assert.deepEqual(await invoke('open', t.id, t.route), {}, t.title);
    assert.equal(attached.size, 1);
    assert.equal([...attached][0].webContents.getURL(), opened[2 * index + 1], t.title);
    assert.deepEqual(await invoke('drop', t.id, t.route), {});
  }
  assert.equal(views.length, seen.size);
  assert.equal(attached.size, 0);
  assert.equal(opened.length, webTools.length * 2);
});

test('named routes keep separate live pages and omitted routes resume the most recently selected tab', async () => {
  const { invoke, views, events, attached } = fixture();
  await invoke('open', 'chatgpt', 'images');
  const web = views[0].webContents;
  assert.equal(web.getURL(), 'https://chatgpt.com/images');
  web.emit('did-navigate', {}, 'https://chatgpt.com/c/private-thread?code=private-code', 200);
  web.emit('did-stop-loading');
  await invoke('close');
  await invoke('open', 'chatgpt');
  assert.equal(web.loads.length, 1);
  await invoke('open', 'chatgpt', '');
  assert.equal(views[1].webContents.getURL(), 'https://chatgpt.com/');
  assert.equal(views[1].webContents.session, web.session);
  assert(web.muted && !views[0].visible);
  await invoke('open', 'chatgpt', 'plugins');
  assert.equal(views[2].webContents.getURL(), 'https://chatgpt.com/plugins');
  await invoke('open', 'chatgpt', 'images');
  assert.equal(web.loads.length, 1);
  assert(views[0].visible && !web.muted);
  assert(web.getURL().includes('private-thread'));
  await invoke('open', 'claude', 'code');
  assert.equal(views[3].webContents.getURL(), 'https://claude.ai/code');
  await invoke('open', 'chatgpt');
  assert(attached.has(views[0]));
  const list = await invoke('list');
  assert.deepEqual(list.tabs.map(t=>t.route), ['images','','plugins','code']);
  assert(!JSON.stringify([events,list]).includes('private-'));
  assert.deepEqual(await invoke('home','chatgpt','images'), {});
  assert.deepEqual(web.loads, ['https://chatgpt.com/images','https://chatgpt.com/images']);
  assert.deepEqual(await invoke('drop','chatgpt','images'), {});
  assert.equal(attached.size, 0);
  assert(web.closed);
  await invoke('open','chatgpt');
  assert(attached.has(views[2]));
  assert.deepEqual(await invoke('drop','chatgpt',''), {});
  assert(attached.has(views[2]));
  assert.equal(views.length, 4);
  await invoke('open', 'nyquest', 'images');
  assert.equal(views[4].webContents.getURL(), 'https://app.nyquest.ai/dashboard#images');
  await invoke('open', 'nyquest', 'usage');
  assert.equal(views[5].webContents.getURL(), 'https://app.nyquest.ai/dashboard#usage');
  views[5].webContents.emit('did-navigate-in-page', {}, views[5].webContents.getURL(), true);
  assert.equal(events.at(-1).loading, false);
  assert(!JSON.stringify(events).includes('/dashboard'));
});

test('untrusted callers, malformed routes and mismatched guide indexes never launch the browser', async () => {
  const { invoke, win, ipcMain, views, opened, shell } = fixture();
  const sender = win.webContents;
  const first = webTools[0].id;
  for (const op of ['open', 'external', 'source']) {
    const route = op === 'source' ? 0 : '';
    for (const origin of [{ sender, senderFrame: {} }, { sender: {}, senderFrame: sender.mainFrame }]) {
      assert((await ipcMain.handler(origin, op, first, route)).error);
    }
    for (const bad of ['https://chatgpt.com/', 'https://evil.example/', '//evil.example', 'file:///local',
      'javascript:alert(1)', '/images', 'images?dest=evil', 'images#frag', 'constructor', 'toString', '__proto__',
      ['images'], { route: 'images' }, null, false, -1]) {
      assert((await invoke(op, 'chatgpt', bad)).error);
    }
    for (const id of [['chatgpt'], '__proto__', 'constructor', {}, null]) assert((await invoke(op, id, route)).error);
  }
  for (const index of [undefined, '0', [0], 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER]) {
    assert((await invoke('source', first, index)).error);
  }
  assert((await invoke('source', first === 'chatgpt' ? 'claude' : 'chatgpt', 0)).error);
  assert((await invoke('external', 'nyquest', 'desktop')).error);
  assert((await invoke('external', 'claude', 'images')).error);
  assert((await invoke('open', 'chatgpt', 'usage')).error);
  assert.equal(views.length, 0);
  assert.deepEqual(opened, []);
  shell.openExternal = async () => { throw Error('internal detail'); };
  assert.deepEqual(await invoke('source', first, 0), { error: 'Website action failed.' });
});

test('provider panels cannot use popup links, third-party frames, downloads or screen sharing to bypass isolation', async () => {
  const { invoke, views, opened } = fixture();
  await invoke('open', 'antigravity', '');
  const web = views[0].webContents;
  const session = web.session;
  assert.deepEqual(web.popup({ url: 'https://antigravity.google.com/' }), { action: 'deny' });
  let prevented = 0;
  const preventDefault = () => { prevented++; };
  session.emit('will-download', { preventDefault });
  web.emit('will-attach-webview', { preventDefault });
  web.emit('content-bounds-updated', { preventDefault });
  assert.equal(prevented, 3);
  session.media({}, result => assert.equal(result, null));
  for (const [url, resourceType, cancel] of [
    ['https://evil.example', 'subFrame', true],
    ['https://accounts.google.com/', 'mainFrame', false],
    ['https://challenges.cloudflare.com/', 'subFrame', false],
    ['https://challenges.cloudflare.com/', 'mainFrame', true],
    ['https://assets.example', 'image', false]
  ]) session.webRequest.check({ url, resourceType }, result => assert.equal(result.cancel, cancel));
  assert.deepEqual(opened, []);
});

test('Google tools stay on named hosts, restrict Docs to Vids and share no Antigravity site data', async () => {
  const { invoke, views, events, opened } = fixture();
  for (const route of ['__proto__', 'prototype', 'desktop', 'https://flow.google.com/', 'flow?x=1', ['flow']]) {
    assert((await invoke('open', 'google', route)).error);
    assert((await invoke('external', 'google', route)).error);
  }
  const index = webTools.findIndex(t => t.id === 'google');
  assert((await invoke('source', 'antigravity', index)).error);
  assert.deepEqual(opened, []);
  await invoke('open', 'antigravity');
  await invoke('open', 'google', 'flowmusic');
  const [antigravity, google] = views;
  google.webContents.emit('did-navigate', {}, google.webContents.getURL(), 200);
  assert.equal(events.at(-1).host, 'www.flowmusic.app');
  assert.notEqual(google.preferences.partition, antigravity.preferences.partition);
  const web = google.webContents;
  const check = (view, url, cancel) => view.webContents.session.webRequest.check(
    { resourceType: 'mainFrame', url }, result => assert.equal(result.cancel, cancel, url));
  for (const url of Object.values(googleRoutes)) {
    check(google, url, false);
    check(antigravity, url, true);
  }
  check(google, 'https://accounts.google.com/', false);
  for (const url of ['https://docs.google.com/document/d/secret', 'https://docs.google.com/videosX',
    'https://docs.google.com/videos/../document/', 'https://antigravity.google.com/',
    'https://www.flowmusic.app.evil.invalid/', 'https://flow.google.com@evil.example/',
    'http://gemini.google.com/', 'https://flow.google.com:234', 'https://mail.google.com/',
    'https://storage.googleapis.com/', 'https://lh3.googleusercontent.com/']) check(google, url, true);
  web.emit('did-navigate', {}, 'https://accounts.google.com/?code=private-secret', 200);
  web.emit('did-stop-loading');
  assert.equal(events.at(-1).host, 'accounts.google.com');
  assert(!JSON.stringify(events).includes('private-secret'));
  assert((await invoke('allowSave', 'google')).error);
  assert.deepEqual(await invoke('clear', 'google'), {});
  assert(web.session.cleared);
  assert(!antigravity.webContents.session.cleared);
});

function download(web, opts = {}) {
  const result = { blocked: false };
  const url = opts.url || 'blob:https://flow.google.com/abcdef';
  web.session.emit('will-download', { preventDefault() { result.blocked = true; } }, {
    getMimeType: () => opts.type || 'image/png',
    getFilename: () => opts.name || 'remote-secret.png',
    getURLChain: () => opts.chain || [url],
    getURL: () => url,
    setSavePath(filename) { result.saved = filename; }
  }, opts.source || web);
  return result;
}

test('an opaque image blob requires one exact prompt match on the active result page',async()=>{
  for(const kind of ['image','music','video']){
    const f=fixture(),issues=[];
    let enabled=false,accepted=0;
    const view=f.mountGemini(kind,{recover:true,abort(){},armed:()=>enabled,page(){},
      blocked:reason=>issues.push(reason),download(){accepted++;return true;}});
    const {web}=view;
    await view.load();
    assert.equal(web.getURL(),'https://gemini.google.com/app');
    web.emit('did-navigate',{},web.getURL(),200);
    const uuid='78c07508-c2e9-4e89-8664-0455d86b9e95';
    const url='blob:null/'+uuid;
    assert(download(web,{url}).blocked);
    enabled=true;
    view.imageReady();
    assert(download(web,{url}).blocked);
    web.emit('did-navigate-in-page',{},'https://gemini.google.com/app/first',true);
    assert(download(web,{url}).blocked);
    view.imageReady();
    web.emit('did-navigate-in-page',{},'https://gemini.google.com/app/second',true);
    assert(download(web,{url}).blocked);
    view.imageReady();
    assert.equal(download(web,{url}).blocked,kind!=='image');
    assert(download(web,{url}).blocked);
    for(const bad of [{url,type:'text/html'},{url,chain:['https://unknown.example/private',url]},
      {url:'data:text/html;base64,YQ=='},{url:'data:image/svg+xml;base64,YQ=='},
      {url:'data:image/png;base64,iVBORw0KGgo='},{url:'blob:null/unknown'},
      {url:'blob:https://unknown.example/'+uuid},{url:'blob:https://googleusercontent.com.fake.example/'+uuid},
      {url:'data:image/png,abcdef'},{url:'https://accounts.google.com/private?code=secret'},
      {url:'blob:https://other.example/id'},{url:'https://gemini.google.com.fake.example/file'}
    ]){
      view.imageReady();
      assert(download(web,bad).blocked);
    }
    web.emit('did-navigate',{},'https://accounts.google.com',200);
    assert(download(web,{url}).blocked);
    assert(!JSON.stringify(issues).match(/private|secret|iVBOR|data:/));
    assert.equal(accepted,kind==='image'?1:0);
    view.close();
  }
});

test('Gemini grants are restricted to the current result, media kind and one download',async t=>{
  t.mock.timers.enable({apis:['Date'],now:1000});
  const uuid='78c07508-c2e9-4e89-8664-0455d86b9e95';
  const url='blob:null/'+uuid;
  for(const [kind,route,types] of [
    ['image','images',['image/png','image/jpeg','image/webp']],
    ['video','video',['video/mp4','video/webm; codecs=vp9']],
    ['music','music',['audio/mpeg','audio/mp3','audio/wav','audio/x-wav','audio/ogg','audio/mp4','audio/x-m4a']]
  ]){
    const f=fixture(),received=[];
    let armed=false;
    const view=f.mountGemini(kind,{abort(){},armed:()=>armed,page(){},blocked(){},
      download(item){received.push(item.getMimeType());return true;}});
    const {web}=view;
    await view.load();
    assert.equal(web.getURL(),googleRoutes[route]);
    web.emit('did-navigate',{},web.getURL(),200);
    const data={url,type:types[0]};
    const denied=()=>assert(download(web,data).blocked,kind);
    armed=true;
    assert.equal(view.mediaReady(kind),undefined);
    denied();
    const result='https://gemini.google.com/u/1/app/exact-result?hl=en';
    const navigate=address=>web.emit('did-navigate-in-page',{},address,true);
    navigate(result);
    armed=false;
    assert.equal(view.mediaReady(kind),undefined);
    armed=true;
    denied();
    for(const wrong of ['image','video','music','audio','__proto__',undefined].filter(key=>key!==kind)){
      assert.equal(view.mediaReady(wrong),undefined);
      denied();
    }
    for(const wrong of [
      {type:'application/octet-stream'},{type:'text/html'},{type:'audio/flac'},{type:'video/quicktime'},
      {type:kind==='video'?'audio/mp4':'video/mp4'},{type:kind==='image'?'audio/mpeg':'image/png'},
      {url:'blob:null/bad'},{url:'blob:https://usercontent.goog.invalid/'+uuid},
      {chain:['https://storage.googleapis.com/source',url]}
    ]){
      view.mediaReady(kind);
      assert(download(web,{...data,...wrong}).blocked);
      denied();
    }
    view.mediaReady(kind);
    navigate(result+'#changed');
    navigate(result);
    denied();
    view.mediaReady(kind);
    web.location=result+'&new=1'; // Also check the live URL before a navigation event arrives.
    denied();
    navigate(result);
    view.mediaReady(kind);
    t.mock.timers.tick(60000);
    denied();
    const cancel=view.mediaReady(kind);
    cancel();
    denied();
    for(const [index,type] of types.entries()){
      const revokeEarlier=view.mediaReady(kind);
      view.mediaReady(kind);
      revokeEarlier();
      const item={type,url:index%2?'blob:https://media.usercontent.goog/'+uuid:url};
      assert.equal(download(web,item).blocked,false,type);
      assert(download(web,item).blocked);
    }
    assert.deepEqual(received,types);
    view.close();
    assert.equal(view.mediaReady(kind),undefined);
    denied();
  }
});

test('matching a Gemini job cannot grant another tab or a manual Save As an opaque blob',async()=>{
  const f=fixture();
  await f.invoke('open','google','video');
  const manual=f.views.at(-1).webContents;
  const address='https://gemini.google.com/app/result';
  manual.emit('did-navigate',{},address,200);
  manual.emit('did-stop-loading');
  const data={url:'blob:null/78c07508-c2e9-4e89-8664-0455d86b9e95',type:'video/mp4',name:'movie.mp4'};
  assert.deepEqual(await f.invoke('allowSave','google'),{});
  assert(download(manual,data).blocked);
  assert.equal(f.dialog.calls.length,0);
  await f.invoke('close');
  const view=f.mountGemini('video',{recover:true,abort(){},armed:()=>true,page(){},blocked(){},download:()=>true});
  await view.load();
  assert.equal(view.web.session,manual.session);
  view.web.emit('did-navigate-in-page',{},address,true);
  view.mediaReady('video');
  assert(download(manual,data).blocked);
  assert(!download(view.web,data).blocked);
  view.close();
});

async function onFlow(f) {
  await f.invoke('open', 'google', 'flow');
  const web = f.views.at(-1).webContents;
  assert((await f.invoke('allowSave', 'google')).error);
  web.emit('did-navigate', {}, googleRoutes.flow, 200);
  web.emit('did-stop-loading');
  return web;
}

test('Google membership and API keys use fixed destinations without download privileges', async () => {
  const {invoke,views,opened,dialog} = fixture();
  const pages = {membership:'https://one.google.com/', apikey:'https://aistudio.google.com/apikey'};
  for (const [route,url] of Object.entries(pages)) {
    assert.deepEqual(await invoke('open','google',route),{});
    const web = views.at(-1).webContents;
    assert.deepEqual(web.loads,[url]);
    web.emit('did-navigate',{},url,200);
    web.emit('did-stop-loading');
    assert((await invoke('allowSave','google')).error);
    web.emit('did-navigate',{},googleRoutes.flow,200);
    assert((await invoke('allowSave','google')).error);
    assert.deepEqual(download(web),{blocked:true});
    assert.deepEqual(await invoke('home','google',route),{});
    assert.equal(web.getURL(),url);
    assert((await invoke('open','antigravity',route)).error);
  }
  await invoke('open','google','studio');
  const web = views.at(-1).webContents;
  for (const url of [...Object.values(pages),googleRoutes.photos,'https://accounts.google.com/',
    'https://aistudio.google.com/u/0/apikey?code=secret','https://gemini.google.com/signin']) {
    web.emit('did-navigate',{},url,200);
    web.emit('did-stop-loading');
    assert((await invoke('allowSave','google')).error,url);
  }
  assert.equal(dialog.calls.length,0);
  assert.deepEqual(opened,[]);
});

test('a Google grant stays with one active document and cannot cross hidden pages or survive navigation', async () => {
  const f = fixture();
  const flow = await onFlow(f);
  const allow = async () => assert.deepEqual(await f.invoke('allowSave','google'),{});
  await allow();
  await f.invoke('open','google','images');
  const images = f.views.at(-1).webContents;
  images.emit('did-navigate',{},googleRoutes.images,200);
  images.emit('did-stop-loading');
  await allow();
  assert.deepEqual(download(flow),{blocked:true});
  assert.equal(f.dialog.calls.length,0);
  f.dialog.result = path.resolve('my-choice.png');
  assert.deepEqual(download(images,{url:'blob:https://gemini.google.com/export'}),{blocked:false,saved:f.dialog.result});
  await f.invoke('open','google','flow');
  assert.deepEqual(download(flow),{blocked:true});
  await allow();
  flow.emit('did-start-navigation',{isMainFrame:true,url:googleRoutes.flow});
  assert.deepEqual(download(flow),{blocked:true});
  flow.emit('did-stop-loading');
  await allow();
  flow.emit('did-navigate-in-page',{},googleRoutes.flow+'#another',true);
  assert.deepEqual(download(flow),{blocked:true});
  await allow();
  f.dialog.showSaveDialogSync = () => {
    flow.emit('did-navigate',{},googleRoutes.flow+'changed',200);
    return f.dialog.result;
  };
  assert.deepEqual(download(flow),{blocked:true});
  await allow();
  await f.invoke('drop','google','flow');
  assert.deepEqual(download(flow),{blocked:true});
});

test('each Google media export needs an explicit gate plus a native Save As with the matching format', async () => {
  const f = fixture();
  const { win, invoke, dialog, ipcMain, events, opened } = f;
  const web = await onFlow(f);
  assert((await ipcMain.handler({ sender: win.webContents, senderFrame: {} }, 'allowSave', 'google')).error);
  assert((await invoke('allowSave', 'google', 'file:///path')).error);
  assert((await invoke('allowSave')).error);
  assert((await invoke('allowSave', 'antigravity')).error);
  assert.deepEqual(download(web), { blocked: true });
  assert.equal(dialog.calls.length, 0);
  for (const [ext, type, url] of [
    ['png', 'image/png', 'blob:https://flow.google.com/abcdef'],
    ['jpeg', 'image/jpeg', 'https://lh3.googleusercontent.com/image?id=secret'],
    ['mp4', 'video/mp4', 'https://storage.googleapis.com/video'],
    ['webm', 'video/webm', 'https://r1.googlevideo.com/video'],
    ['mp3', 'audio/mpeg', 'https://flow.google.com/file'],
    ['wav', 'audio/wav', 'blob:https://flow.google.com/abcdef']
  ]) {
    assert.deepEqual(await invoke('allowSave', 'google'), {});
    dialog.result = path.resolve('my-choice.' + ext);
    const data = { name: 'remote-secret.' + ext, type, url };
    assert.deepEqual(download(web, data), { blocked: false, saved: dialog.result });
    const { parent, opts } = dialog.calls.at(-1);
    assert.equal(parent, win);
    assert.equal(path.extname(opts.defaultPath), '.' + ext);
    assert.deepEqual(opts.filters[0].extensions, [ext]);
    assert(opts.title.includes('flow.google.com'));
    assert(!JSON.stringify(opts).includes('secret'));
    assert.deepEqual(download(web, data), { blocked: true });
  }
  assert.equal(dialog.calls.length, 6);
  assert(!JSON.stringify(events).includes('secret'));
  assert.deepEqual(opened, []);
});

test('Google exports reject unsafe types, mismatched extensions, foreign sources and unsafe destination paths', async () => {
  const f = fixture();
  const web = await onFlow(f);
  for (const options of [
    { type: 'image/svg+xml', name: 'file.svg' }, { type: 'application/zip', name: 'archive.zip' },
    { type: 'text/html' }, { type: 'application/octet-stream' }, { type: 'image/jpeg' },
    { name: 'image.png.exe' }, { name: 'missing-extension' }, { url: 'data:image/png;base64,abcd' },
    { url: 'https://googleusercontent.com.attacker.invalid/image' }, { url: 'https://badgooglevideo.com/' },
    { url: 'https://user@flow.google.com/' }, { url: 'https://storage.googleapis.com:876/' },
    { url: 'http://lh3.googleusercontent.com/' }, { url: 'blob:https://evil.example/file' },
    { url: 'blob:https://gemini.google.com/file' }, { url: 'file:///private' },
    { url: 'https://accounts.google.com/' }, { url: 'malformed' }, { chain: ['https://example.org/'] },
    { source: { session: web.session } }
  ]) {
    assert.deepEqual(await f.invoke('allowSave', 'google'), {});
    assert.deepEqual(download(web, options), { blocked: true }, JSON.stringify(options));
  }
  assert.equal(f.dialog.calls.length, 0);
  for (const dest of [undefined, '', 'relative.png', path.resolve('payload.exe'), path.resolve('stream:alt.png'),
    '\\\\share\\file.png', 'https://example.org/image.png']) {
    assert.deepEqual(await f.invoke('allowSave', 'google'), {});
    f.dialog.result = dest;
    assert.deepEqual(download(web), { blocked: true });
    assert.deepEqual(download(web), { blocked: true });
  }
  assert.equal(f.dialog.calls.length, 7);
});

test('switching, closing, navigation and timeout invalidate Google download permission', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  const f = fixture();
  const web = await onFlow(f);
  const arm = async () => assert.deepEqual(await f.invoke('allowSave', 'google'), {});
  await arm();
  t.mock.timers.tick(60000);
  assert.deepEqual(download(web), { blocked: true });
  await arm();
  web.emit('did-navigate', {}, googleRoutes.flow + 'different-project', 200);
  assert.deepEqual(download(web), { blocked: true });
  await arm();
  await f.invoke('close');
  await f.invoke('open', 'google');
  assert.deepEqual(download(web), { blocked: true });
  await arm();
  await f.invoke('open', 'antigravity');
  assert((await f.invoke('allowSave', 'antigravity')).error);
  assert.deepEqual(download(f.views.at(-1).webContents), { blocked: true });
  await f.invoke('open', 'google');
  assert.deepEqual(download(web), { blocked: true });
  await arm();
  await f.invoke('clear', 'google');
  assert.deepEqual(download(web), { blocked: true });
  assert.equal(f.dialog.calls.length, 0);
});
