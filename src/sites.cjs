'use strict';

const path = require('node:path');
const { randomUUID } = require('node:crypto');
const webTools = [...require('./web-tools.js'), ...require('./studio-tools.js')];
const { formats } = require('./web-assets.cjs');

// These Google products share one isolated site partition. Antigravity keeps
// its own partition and cannot navigate to the media tools or save files.
const googlePages = Object.freeze({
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
  membership: 'https://one.google.com/',
  apikey: 'https://aistudio.google.com/apikey',
  stitch: 'https://stitch.google.com/',
  genie: 'https://labs.google/projectgenie',
  playground: 'https://playground.google/',
  labs: 'https://labs.google/'
});

// Ordinary browser tabs are manual. A user-requested project scan uses
// separate read-only landing pages. No cookie or transcript import.
const sites = {
  chatgpt: ['chatgpt.com', 'auth.openai.com', 'auth0.openai.com', 'login.microsoftonline.com', 'login.live.com', 'appleid.apple.com'],
  claude: ['claude.ai', 'accounts.claude.ai', 'auth.anthropic.com', 'appleid.apple.com'],
  nyquest: ['app.nyquest.ai', 'api.nyquest.ai'],
  antigravity: ['antigravity.google.com'],
  google: [...new Set([...Object.values(googlePages).map(url => new URL(url).hostname),'notebooklm.google.com'])],
};

// Never resolve a renderer-supplied string as a URL or path. The main process
// owns all destinations, including links opened in the system browser.
const paths = {
  chatgpt: { '': '/', images: '/images', study: '/studymode', library: '/library', plugins: '/plugins',
    gpts: '/gpts', codex: '/codex', dots: '/dots' },
  claude: { '': '/', projects: '/projects', code: '/code', artifacts: '/artifacts',
    customize: '/customize', skills: '/customize/skills', directory: '/directory',
    scheduled: '/scheduled-task', usage: '/settings/usage' },
  antigravity: { '': '/' },
  google: googlePages,
  nyquest: { '': '/', chat: '/dashboard', vault: '/dashboard#vault', images: '/dashboard#images',
    audio: '/dashboard#audio', music: '/dashboard#music', video: '/dashboard#video',
    usage: '/dashboard#usage', keys: '/dashboard#keys', providers: '/dashboard#providers',
    settings: '/dashboard#settings', savings: '/savings', help: '/help' }
};
const nativePages = {
  chatgpt: 'https://chatgpt.com/download/',
  claude: 'https://claude.com/download',
  antigravity: 'https://antigravity.google/download/'
};
const guideHosts = {
  chatgpt: ['help.openai.com', 'learn.chatgpt.com'],
  claude: ['support.claude.com', 'code.claude.com'],
  antigravity: ['antigravity.google'],
  google: ['support.google.com', 'docs.cloud.google.com', 'gemini.google', 'labs.google', 'aistudio.google.com'],
  nyquest: ['docs.nyquest.ai', 'app.nyquest.ai']
};

function destination(op, id, route) {
  if (typeof id !== 'string' || !Object.hasOwn(sites, id)) return '';
  if (op === 'source') {
    if (!Number.isSafeInteger(route) || route < 0 || route >= webTools.length) return '';
    const entry = webTools[route];
    if (entry.id !== id) return '';
    const guide = new URL(entry.source);
    if (guide.protocol !== 'https:' || guide.port || guide.username || guide.password ||
        !guideHosts[id].includes(guide.hostname)) return '';
    return guide.href;
  }
  if (typeof route !== 'string') return '';
  if (op === 'external' && route === 'desktop' && Object.hasOwn(nativePages, id)) return nativePages[id];
  if (!Object.hasOwn(paths[id], route)) return '';
  if (id === 'google') return googlePages[route];
  return 'https://' + sites[id][0] + paths[id][route];
}

function allowedHost(id, value, subframe = false) {
  if (!Object.hasOwn(sites, id)) return '';
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.port || u.username || u.password) return '';
    if (u.hostname === 'docs.google.com' && !/^\/videos(?:\/|$)/.test(u.pathname)) return '';
    if (sites[id].includes(u.hostname) || u.hostname === 'accounts.google.com') return u.hostname;
    if (subframe && u.hostname === 'challenges.cloudflare.com') return u.hostname;
  } catch {}
  return '';
}

// No HTML, SVG, generic binary files or archives. Check the reported type
// against the suffix, and never use a site's proposed filename as a path.
const mediaTypes = {
  'image/png': ['png'], 'image/jpeg': ['jpg', 'jpeg'], 'image/webp': ['webp'],
  'image/gif': ['gif'], 'image/avif': ['avif'], 'video/mp4': ['mp4'],
  'video/webm': ['webm'], 'video/quicktime': ['mov'], 'audio/mpeg': ['mp3'],
  'audio/mp3': ['mp3'], 'audio/mp4': ['m4a'], 'audio/ogg': ['ogg', 'oga'],
  'audio/wav': ['wav'], 'audio/x-wav': ['wav'], 'audio/flac': ['flac'],
  'audio/webm': ['webm'], 'audio/aac': ['aac']
};
function mediaURL(value, origin) {
  const url = new URL(value);
  if (url.protocol === 'blob:') return url.origin === origin;
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return false;
  return url.origin === origin || url.hostname === 'storage.googleapis.com' ||
    /(?:^|\.)(?:googleusercontent\.com|googlevideo\.com)$/.test(url.hostname);
}

// This smaller allowlist applies only to a matched Gemini result. The job
// coordinator still verifies the extension, size and file signature.
const jobRoutes = Object.freeze({image:'images',video:'video',music:'music'});
const jobBlobTypes = {
  image: new Set(['image/png','image/jpeg','image/webp']),
  video: new Set([...formats.mp4,...formats.webm]),
  music: new Set([...formats.mp3,...formats.m4a,...formats.wav,...formats.ogg])
};

// Browser-created files can have an opaque origin in a sandboxed export
// frame. Only handle one matching blob after the page controller matched
// the exact prompt and its download button. Never navigate to these URLs.
function jobDownloadIssue(item,matchedKind) {
  const final=item.getURL();
  const chain=[...item.getURLChain(),final];
  for (const value of chain) {
    if (typeof value!=='string'||!value) return 'unknown source';
    if (!mediaURL(value,'https://gemini.google.com')) {
      const u=new URL(value);
      if(u.protocol==='blob:'){
        if(!matchedKind)return 'no matching result';
        if(!chain.every(v=>v===final))return 'redirected blob';
        const source=/^blob:(null|https:\/\/[a-z0-9.-]+)\/[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.exec(value)?.[1];
        if(!source)return 'invalid blob identifier';
        if(source!=='null' && !/(^|\.)(googleusercontent\.com|usercontent\.goog|gstatic\.com)$/.test(new URL(source).hostname))
          return 'unexpected blob host';
        const type=item.getMimeType().split(';',1)[0].trim().toLowerCase();
        if(!jobBlobTypes[matchedKind].has(type))return 'different blob type';
        continue;
      }
      if(u.protocol==='https:'&&/(^|\.)(google\.com|googleapis\.com|gstatic\.com|googleusercontent\.com)$/.test(u.hostname))
        return u.hostname;
      return 'unrecognized source';
    }
  }
  return '';
}

// The host alone is insufficient. AI Studio also serves the API key page.
function exportHost(panel) {
  const { id, route, host, loading } = panel.state;
  if (id !== 'google' || loading || panel.hidden || route === 'membership' || route === 'apikey' ||
      !sites.google.includes(host) || host === 'one.google.com') return '';
  const value = panel.web.getURL();
  if (allowedHost(id, value) !== host) return '';
  const pathname = decodeURIComponent(new URL(value).pathname);
  return /\/(?:log-?in|sign-?in|accounts?|api-?keys?)(?:\/|$)/i.test(pathname) ? '' : host;
}

function shortcut(input) {
  if (input.type !== 'keyDown' || input.meta || input.isComposing) return;
  const key = input.key?.toLowerCase();
  if (input.alt && !input.control && !input.shift) {
    if (key === 'arrowleft') return 'back';
    if (key === 'arrowright') return 'forward';
  }
  if (!input.control || input.alt) return;
  if (key === 'tab') return input.shift ? 'prev' : 'next';
  if (input.shift) return key === 'b' ? 'exit' : undefined;
  if (key === 't') return 'new';
  if (key === 'n') return 'fresh';
  if (key === 'l') return 'location';
  if (key === 'w') return 'drop';
  if (key === 'r') return 'reload';
}

const googleDownloads = new WeakMap();
const generationViews = new Map();
function jobPage(url) {
  return ['gemini.google.com','accounts.google.com'].includes(allowedHost('google',url));
}
// Signed file redirects can be main-frame navigation requests before Chromium
// classifies them as downloads. They never become a visible/controlled page.
function jobNavigation(job,url) {
  try {
    return jobPage(url) || (job.armed() && mediaURL(url,'https://gemini.google.com'));
  } catch {return false;}
}
const hardened = new WeakSet();
function isolate(session, id) {
  if (hardened.has(session)) return;
  session.setPermissionRequestHandler((_web, _name, done) => done(false));
  session.setPermissionCheckHandler(() => false);
  session.setDevicePermissionHandler(() => false);
  session.setDisplayMediaRequestHandler((_request, done) => done(null));
  session.on('will-download', (event, item, source) => {
    try {
      if (id === 'google' && source?.session === session && googleDownloads.get(source)?.(item)) return;
    } catch {} // Missing, malformed or interrupted requests always fail closed.
    event.preventDefault();
  });
  // Covers programmatic navigation and history as well as user links. Vendor
  // scripts, styles, images and API calls still use the site's normal network.
  session.webRequest.onBeforeRequest((request, done) => {
    const frame = request.resourceType === 'subFrame';
    const navigation = frame || request.resourceType === 'mainFrame';
    const job = id === 'google' && request.resourceType === 'mainFrame' && generationViews.get(request.webContentsId);
    done({ cancel: job ? !jobNavigation(job, request.url) : navigation && !allowedHost(id, request.url, frame) });
  });
  hardened.add(session);
}

function attachSites(win, _host, { ipcMain, WebContentsView, shell, dialog } = require('electron')) {
  const trusted = win.webContents;
  // Insertion order is tab order. A separate selection counter lets an
  // omitted route resume the most recently visited surviving provider tab.
  const panels = new Map();
  const chatNumbers=new Map();
  const scanning=new Set();
  const clearing = new Set();
  const limit = 12;
  let active, generation, sequence = 0, top = 96, left = 0, closed = false;
  const alive = () => !closed && !win.isDestroyed() && !trusted.isDestroyed();

  function stateOf(panel) {
    const history = panel.web.navigationHistory;
    return { ...panel.state, canBack: history.canGoBack(), canForward: history.canGoForward() };
  }

  function revoke(panel) {
    delete panel.grant;
    delete panel.mediaGrant;
    panel.revision++;
  }

  function report(panel, change) {
    if (panels.get(panel.key) !== panel || panel.web.isDestroyed()) return;
    Object.assign(panel.state, change);
    if (active !== panel || !alive()) return;
    if (panel.job) panel.job.page(panel.state.host,panel.state.error);
    else trusted.send('relay:site-state', stateOf(panel));
  }

  function mediaDownload(panel, item) {
    const grant = panel.grant;
    delete panel.grant;
    const current = () => active === panel && !panel.web.isDestroyed() && alive();
    if (!current()) return false;
    if (!grant || grant.revision !== panel.revision || Date.now() >= grant.expires || exportHost(panel) !== grant.host) {
      report(panel, { error: 'Download blocked. Allow one download, then choose Download on the Google page.' });
      return false;
    }
    const blocked = () => {
      report(panel, { error: 'This export is unavailable in Nyquest Maxwell. Try your browser.' });
      return false;
    };
    const type = item.getMimeType().toLowerCase();
    const ext = path.extname(item.getFilename()).slice(1).toLowerCase();
    if (!Object.hasOwn(mediaTypes, type) || !mediaTypes[type].includes(ext) ||
        ![...item.getURLChain(), item.getURL()].every(url => mediaURL(url, 'https://' + grant.host))) {
      return blocked();
    }
    // Electron requires setSavePath during will-download. A native, modal
    // Save As is the final user confirmation even after a site was armed.
    const kind = type.split('/')[0];
    const result = dialog.showSaveDialogSync(win, {
      title: 'Save ' + kind + ' from ' + grant.host,
      defaultPath: 'Gambit-' + kind + '-' + Date.now() + '.' + ext,
      filters: [{ name: ext.toUpperCase() + ' ' + kind, extensions: [ext] }]
    });
    if (!result || !current() || grant.revision !== panel.revision || exportHost(panel) !== grant.host) return false;
    if (!path.isAbsolute(result) || /^[\\\/]{2}/.test(result) ||
        /[:\x00-\x1f]/.test(result.replace(/^[a-z]:/i, '')) ||
        path.extname(result).toLowerCase() !== '.' + ext) return blocked();
    item.setSavePath(result);
    return true;
  }

  function create(id, route, key, url, job) {
    const view = new WebContentsView({ webPreferences: {
      partition: 'persist:relay-site-' + id, sandbox: true, contextIsolation: true,
      nodeIntegration: false, nodeIntegrationInSubFrames: false, webviewTag: false,
      devTools: false, disableDialogs: true, webSecurity: true, navigateOnDragDrop: false,
    } });
    const web = view.webContents;
    const panel = { key, view, web, job, webId:web.id, revision: 0, loadId: 0,
      state: { id, route, host: '', loading: true, error: '' } };
    view.setVisible(false);
    web.setAudioMuted(true);
    // Background chats may still be receiving replies while the user works
    // in another tab. They stay detached and muted until selected again.
    if(!job&&!key.startsWith('scan:'))web.setBackgroundThrottling?.(false);
    isolate(web.session, id);
    if (job) {
      generationViews.set(web.id,job);
      googleDownloads.set(web,item=>{
        const grant=panel.mediaGrant;
        delete panel.mediaGrant;
        if (active!==panel || generation!==panel || !alive() || web.isDestroyed() || panel.hidden ||
            !job.armed() || allowedHost('google',web.getURL())!=='gemini.google.com') return false;
        const matchedKind=grant && jobRoutes[grant.kind]===route &&
          grant.expires>Date.now() && grant.url===web.getURL() && grant.kind;
        const reason=jobDownloadIssue(item,matchedKind);
        if (reason) {
          job.blocked(reason);
          return false;
        }
        return job.download(item);
      });
    } else if (id === 'google') googleDownloads.set(web, item => mediaDownload(panel, item));
    const failed = () => {
      revoke(panel);
      report(panel, { loading: false, error: 'Page unavailable. Reload or open in your default browser.' });
    };
    const blocked = () => {
      revoke(panel);
      report(panel, { loading: false, error: 'This link or sign-in method is unavailable inside Nyquest Maxwell.' });
    };
    const guard = (event, url) => {
      const frame = event.isMainFrame === false;
      if (job && !frame ? jobNavigation(job,event.url||url) : allowedHost(id,event.url||url,frame)) return;
      event.preventDefault();
      if (!frame) blocked();
    };
    web.on('will-navigate', guard);
    web.on('will-frame-navigate', guard);
    web.on('will-redirect', guard);
    web.on('will-attach-webview', event => event.preventDefault());
    web.on('content-bounds-updated', event => event.preventDefault());
    web.setWindowOpenHandler(() => { blocked(); return { action: 'deny' }; });
    require('./context-menu.cjs').attachTextMenu(win, web, () => active === panel && !panel.hidden && alive());
    web.on('before-input-event', (event, input) => {
      if (job || active !== panel || !alive() || web.isDestroyed()) return;
      const action = shortcut(input);
      if (!action) return;
      event.preventDefault();
      if (!input.isAutoRepeat) trusted.send('relay:browser-shortcut', action);
    });
    web.on('did-start-navigation', event => {
      if (!event.isMainFrame) return;
      revoke(panel);
      report(panel, { loading: true, error: '' });
    });
    // Only send the committed hostname. Paths and query strings can contain
    // private chat identifiers and temporary sign-in codes.
    function committed(value, status, sameDocument) {
      if (panels.get(key) !== panel || web.isDestroyed()) return;
      revoke(panel);
      const host = job && !jobPage(value) ? '' : allowedHost(id, value);
      panel.hidden = !host;
      view.setVisible(!!host && active === panel);
      web.setAudioMuted(!host || active !== panel);
      if (!host) {
        panel.state.host = '';
        web.stop();
        return blocked();
      }
      report(panel, { host, ...(sameDocument && { loading: false }),
        error: status >= 400 ? 'The website returned an error.' : '' });
    }
    web.on('did-navigate', (_event, value, status) => committed(value, status, false));
    // Switching between dashboard tabs can be a same-document hash change.
    web.on('did-navigate-in-page', (_event, value, main) => {
      if (main) committed(value, 200, true);
    });
    web.on('did-stop-loading', () => report(panel, { loading: false }));
    web.on('did-fail-load', (_e, code, _reason, _url, main) => {
      if (main && code !== -3) failed(); // Redirects and cancellations can abort an earlier request.
    });
    web.on('render-process-gone', failed);
    web.once('destroyed', () => forget(panel));
    panel.load = () => {
      const request = ++panel.loadId;
      revoke(panel);
      report(panel, { loading: true, error: '' });
      web.loadURL(url).catch(error => {
        if (request === panel.loadId && error.code !== 'ERR_ABORTED') failed();
      });
    };
    return panel;
  }

  function layout() {
    if (!active || !alive()) return;
    const [width, height] = win.getContentSize();
    const x = Math.min(left, width), y = Math.min(top, height);
    active.view.setBounds({ x, y, width: width - x, height: height - y });
  }

  function detach() {
    if (!active) return;
    revoke(active);
    const { web, view } = active;
    active = undefined;
    if (!web.isDestroyed()) {
      web.setAudioMuted(true);
      view.setVisible(false);
    }
    if (alive()) {
      win.contentView.removeChildView(view);
      trusted.focus();
    }
  }

  function forget(panel) {
    if (panels.get(panel.key) !== panel) return;
    if (active === panel) detach();
    revoke(panel);
    googleDownloads.delete(panel.web);
    if(panel.job)generationViews.delete(panel.webId);
    panels.delete(panel.key);
  }

  function dispose(panel) {
    forget(panel);
    if (!panel.web.isDestroyed()) panel.web.close({ waitForBeforeUnload: false });
  }

  function latestRoute(id) {
    let last;
    for (const panel of panels.values()) {
      if (panel.state.id === id && (!last || panel.selected > last.selected)) last = panel;
    }
    return last?.state.route ?? '';
  }

  // Only keys already in the active encrypted library can resolve to a
  // provider project. Neither page HTML nor an arbitrary URL crosses IPC.
  function projectURL(id,route){
    if(typeof route!=='string'||!/^project-[a-f0-9-]{36}$/.test(route))return '';
    try{
      const link=require('./project-catalog.cjs').page(_host,route.slice(8));
      return link.id===id&&allowedHost(id,link.url)?link.url:'';
    }catch{return '';}
  }
  // Extra chats have no renderer-supplied destination. An opaque tab handle
  // only reactivates its own live view and expires when the view is dropped.
  function tabURL(id,route) {
    if(typeof id!=='string'||typeof route!=='string')return '';
    const panel=panels.get(id+':'+route);
    if(panel?.state.chatNumber&&panel.state.id===id&&panel.state.route===route)
      return destination('open',id,'');
    return destination('open',id,route)||projectURL(id,route);
  }
  if(_host)_host.projectPages??=()=>require('./project-pages.cjs').discoverPages(service=>{
    if(!alive()||generation||clearing.has(service.site))return;
    if(service.existingOnly){
      const current=panels.get(service.site+':'+service.route);
      if(current&&!current.web.isDestroyed())return {web:current.web};
      return;
    }
    const panel=create(service.site,'','scan:'+service.id,service.start);
    scanning.add(panel);
    panel.view.setBounds({x:0,y:0,width:1360,height:900});
    panel.web.setBackgroundThrottling?.(false);
    return {web:panel.web,close(){scanning.delete(panel);dispose(panel);}};
  });
  ipcMain.handle('relay:site', async (event, op, id, route) => {
    if (!alive() || event.sender !== trusted || !event.senderFrame || event.senderFrame !== trusted.mainFrame) {
      return { error: 'Invalid origin.' };
    }
    try {
      if(generation) return {error:'Finish or stop the Gemini request first.'};
      for (const panel of panels.values()) if (panel.web.isDestroyed()) forget(panel);
      if (op === 'pages') {
        // Static starting addresses only. A live URL may include sign-in codes.
        return { pages: Object.keys(paths).flatMap(id => Object.keys(paths[id]).map(route => ({
          id, route, address: destination('open', id, route)
        }))) };
      } else if (op === 'list') {
        return { tabs: Array.from(panels.values(), stateOf),
          active: active ? { id: active.state.id, route: active.state.route } : null };
      } else if (op === 'layout') {
        if ((id != null && (typeof id !== 'string' || !Object.hasOwn(sites, id) || (active && id !== active.state.id))) ||
            !route || typeof route !== 'object' || Array.isArray(route) ||
            !Number.isSafeInteger(route.top) || route.top < 80 || route.top > 200 ||
            !Number.isSafeInteger(route.left) || route.left < 0 || route.left > 400) {
          return { error: 'Invalid website layout.' };
        }
        top = route.top;
        left = route.left;
        layout();
      } else if (op === 'source' || op === 'external') {
        const url = destination(op, id, route);
        if (!url) return { error: 'Unknown browser destination.' };
        await shell.openExternal(url);
      } else if (op === 'open'||op==='fresh') {
        const fresh=op==='fresh';
        if(fresh){
          if(!active||active.state.id!==id||route!==undefined)return {error:'Choose an open provider first.'};
          route='chat-'+randomUUID();
        }else if(route===undefined)route=latestRoute(id);
        const url = fresh?destination('open',id,''):tabURL(id,route);
        if (!url) return { error: 'Unknown website destination.' };
        if (clearing.has(id)) return { error: 'Site data is still being cleared.' };
        const key = id + ':' + route;
        const saved = panels.get(key);
        if (!saved && panels.size >= limit) return { error: 'Close a tab before opening more than 12.' };
        const panel = saved || create(id, route, key, url);
        if(fresh){
          panel.state.chatNumber=(chatNumbers.get(id)||1)+1;
          chatNumbers.set(id,panel.state.chatNumber);
        }
        if(route.startsWith('project-')){
          const label=require('./project-catalog.cjs').index(_host).labels?.[route.slice(8)];
          if(label)panel.state.projectLabel=label;
        }
        if (!saved) panels.set(key, panel);
        panel.selected = ++sequence;
        if (active !== panel) {
          detach();
          active = panel;
          layout();
          win.contentView.addChildView(panel.view);
          panel.view.setVisible(!panel.hidden);
          panel.web.setAudioMuted(!!panel.hidden);
        }
        // Selecting a route preserves its current location, draft and history.
        // Only the explicit Home action reloads the route's original URL.
        if (!saved) panel.load();
        else report(panel, {});
        if (!panel.hidden) panel.web.focus();
      } else if (op === 'drop') {
        const panel = tabURL(id,route) && panels.get(id + ':' + route);
        if (!panel) return { error: 'No matching website tab.' };
        dispose(panel);
      } else if (op === 'close') {
        detach();
      } else {
        if (!active || (id != null && id !== active.state.id) ||
            (route !== undefined && route !== active.state.route)) return { error: 'No matching website is open.' };
        const { web, state } = active;
        if (op === 'allowSave') {
          if (id !== 'google' || route !== undefined || !exportHost(active)) {
            return { error: 'Open a Google media page and wait for it to load.' };
          }
          active.grant = { host: state.host, revision: active.revision, expires: Date.now() + 60000 };
          report(active, { error: '' });
        } else if (op === 'back' || op === 'forward') {
          const history = web.navigationHistory;
          if (op === 'back' && !history.canGoBack()) return { error: 'No earlier page.' };
          if (op === 'forward' && !history.canGoForward()) return { error: 'No later page.' };
          revoke(active);
          active.loadId++;
          report(active, { loading: true, error: '' });
          if (op === 'back') history.goBack();
          else history.goForward();
        } else if (op === 'stop') {
          revoke(active);
          active.loadId++;
          web.stop();
          report(active, { loading: false });
        } else if (op === 'home') {
          active.load();
        } else if (op === 'reload') {
          if (allowedHost(state.id, web.getURL())) {
            revoke(active);
            active.loadId++;
            report(active, { loading: true, error: '' });
            web.reload();
          } else active.load();
        } else if (op === 'clear') {
          const session = web.session;
          clearing.add(state.id);
          try {
            for(const panel of scanning)if(panel.state.id===state.id)dispose(panel);
            for (const panel of panels.values()) if (panel.state.id === state.id) dispose(panel);
            await session.closeAllConnections();
            const results = await Promise.allSettled([session.clearData(), session.clearAuthCache()]);
            if (results.some(result => result.status === 'rejected')) throw Error();
          } finally { clearing.delete(state.id); }
        } else return { error: 'Unknown website action.' };
      }
      return {};
    } catch {
      return { error: op === 'clear' ? 'Could not fully clear site data. Reopen the site and try again.' : 'Website action failed.' };
    }
  });
  win.on('resize', layout);
  win.once('closed', () => {
    closed = true;
    generation?.job.abort();
    // The window's native view hierarchy has already been torn down. Only
    // dispose the remaining WebContents, without refocusing or detaching.
    active = undefined;
    win.removeListener('resize', layout);
    ipcMain.removeHandler('relay:site');
    for (const panel of scanning) dispose(panel);
    scanning.clear();
    for (const panel of panels.values()) dispose(panel);
  });

  // This capability is private to the Windows host. The renderer cannot supply
  // a destination, script, download path or tab identifier to the controller.
  return function mountGemini(kind,job) {
    if (!alive() || active || generation || clearing.has('google'))
      throw Error('Return to chat and wait for the existing browser task to finish.');
    if(typeof kind!=='string'||!Object.hasOwn(jobRoutes,kind))throw Error('Choose an image, video or music.');
    const route=jobRoutes[kind];
    const url=destination('open','google',job.recover?'':route);
    if(!url||!route)throw Error('Choose an image, video or music.');
    const panel=create('google',route,'gemini-job',url,job);
    const {web,view}=panel;
    const previous={top,left};
    top=84;left=294;
    generation=active=panel;
    panels.set(panel.key,panel);
    const abort=()=>job.abort();
    function close(){
      if(generation!==panel)return;
      web.removeListener('destroyed',abort);
      generation=undefined;
      top=previous.top;left=previous.left;
      dispose(panel);
    }
    function mediaReady(requestedKind){
      delete panel.mediaGrant;
      if(requestedKind!==kind||active!==panel||generation!==panel||!alive()||
         web.isDestroyed()||!job.armed()||panel.hidden)return;
      const address=web.getURL();
      if(allowedHost('google',address)!=='gemini.google.com'||
         !/^\/(?:u\/\d+\/)?app\/[\w-]+\/?$/.test(new URL(address).pathname))return;
      const grant={kind,url:address,expires:Date.now()+60000};
      panel.mediaGrant=grant;
      return ()=>{if(panel.mediaGrant===grant)delete panel.mediaGrant;};
    }
    try {
      web.once('destroyed',abort);
      layout();
      win.contentView.addChildView(view);
      view.setVisible(true);
      web.setAudioMuted(false);
      web.focus();
      return {web,load:()=>web.loadURL(url),close,external:()=>shell.openExternal(url),
        mediaReady,imageReady:()=>mediaReady('image'),
        async pick(extensions) {
          const choice=await dialog.showOpenDialog(win,{title:'Choose your saved Gemini result',properties:['openFile'],
            filters:[{name:'Media',extensions}]});
          return !choice.canceled && choice.filePaths[0];
        }};
    } catch(e){close();throw e;}
  };
}

module.exports = { attachSites };
