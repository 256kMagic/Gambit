'use strict';

const { randomUUID } = require('node:crypto');
const { setTimeout: wait } = require('node:timers/promises');
const references = require('./gemini-reference.cjs');

const routes = {image:'images',video:'videos',music:'music'};
const attempted = new WeakSet();
const WORLD = 1847;
class GeminiPageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'GeminiPageError';
  }
}

// This function runs synchronously in its own isolated world. Only fixed
// status codes and a bounded player hover point can leave the page. No account fields, links, page transcript
// or media bytes are returned. There is no timer or observer in the guest.
function pageStep(encoded) {
  if (window !== window.top || location.origin !== 'https://gemini.google.com') return 'wrong';
  const {action,token,kind,route,prompt,expires,attachmentSelector,referenceRequested} = JSON.parse(new TextDecoder().decode(
    Uint8Array.from(atob(encoded), ch => ch.charCodeAt(0))));
  if (Date.now() > expires) return 'stale';
  const path = location.pathname.replace(/^\/u\/\d+(?=\/)/,'').replace(/\/$/,'');
  // Google can canonicalize /images to /image and redirect media tools to
  // /app. A general composer needs positive confirmation of its active mode.
  const home = path === '/' + route || path === '/' + kind;
  const timed = kind === 'music' || kind === 'video';
  const recovery = action === 'recover';
  const after = recovery || action === 'result' || action === 'menu';
  const generic = path === '/app' || path === '';
  if (!home && !generic &&
      !(after && new RegExp('^/(app|' + route + '|' + kind + ')/[\\w-]+$').test(path))) return 'wrong';
  const page = location.pathname.replace(/\/$/,'');
  let state = globalThis.__gambitMedia;
  if (recovery && (state || !/^\/app\/[\w-]+$/.test(path) || location.hash)) return 'wrong';
  if (!['inspect','choose','tools','fill','recover'].includes(action) && !state) return 'wrong';
  if (state && state.token !== token) return 'wrong';
  if (state?.path && state.path !== page) return 'wrong';
  if (state?.recovery && (!after || location.hash)) return 'wrong';
  const all = (root, selector) => [...root.querySelectorAll(selector)];
  function visible(node) {
    if (!node?.isConnected || node.closest('[hidden],[inert],[aria-hidden="true"]')) return false;
    const style = getComputedStyle(node);
    const rect = node.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility === 'visible' &&
      Number(style.opacity) > 0;
  }
  function enabled(node) {
    if (!visible(node) || node.disabled || node.closest('[aria-disabled="true"]')) return false;
    const r = node.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width/2, r.top + r.height/2);
    return !!hit && node.contains(hit);
  }
  const any = selector => all(document, selector).some(visible);
  const label = node => (node.getAttribute('aria-label') || node.title || node.getAttribute('mattooltip') ||
    node.getAttribute('data-tooltip') || node.innerText || '').trim().replace(/\s+/g,' ').toLowerCase();
  const read = node => node.tagName === 'TEXTAREA' ? node.value : node.innerText;
  const buttons = 'button,[role="button"]';
  const menus = '[role="menu"],.mat-mdc-menu-panel';
  const queries = 'user-query,[data-test-id="user-query"],.user-query-container';
  const responses = 'model-response,response-container,[data-test-id="model-response"],.model-response,' +
    '[id^="model-response-message-content"]';
  const generated = {
    image:'generated-image,[data-test-id="generated-image"],.generated-image',
    video:'generated-video,[data-test-id="generated-video"],.generated-video,generated-video-player',
    music:'generated-music,generated-audio,[data-test-id="generated-music"],[data-test-id="generated-audio"],' +
      '.generated-music,music-player,[data-test-id="music-player"]'
  };
  const rootNodes = (root, selector) => all(root, selector).filter(el => !el.parentElement?.closest(selector));
  function linkedMenu(trigger, container) {
    const opened = rootNodes(document,menus).filter(visible);
    if (opened.length !== 1 || !trigger?.isConnected) return null;
    const menu = opened[0], linked = trigger.getAttribute('aria-controls') || trigger.getAttribute('aria-owns');
    if (linked) return [menu,...all(menu,menus)].some(item => item.id === linked) ? menu : null;
    return (container?.contains(menu) ||
      (trigger.id && menu.getAttribute('aria-labelledby') === trigger.id) ||
      (trigger.getAttribute('aria-expanded') === 'true' && trigger.getAttribute('aria-haspopup') === 'menu')) ? menu : null;
  }
  // Account presence is checked by interface affordances only. Never read
  // account names, credential values, cookies or page-wide text.
  if (any('input[type="password"],input[type="email"],a[href*="accounts.google.com/ServiceLogin"],' +
          'button[aria-label="Sign in" i],a[aria-label="Sign in" i]')) return 'signin';
  if (any('[role="dialog"],[role="alertdialog"],dialog[open],iframe[src*="recaptcha"],' +
          'iframe[src*="challenge"],[data-test-id="quota-exceeded"]')) return 'attention';
  if (!after || recovery || state?.recovery || timed) {
    if (!any('[aria-label^="Google Account" i],a[href^="https://accounts.google.com/SignOutOptions"],' +
             '[data-test-id="account-menu"],[data-testid="account-menu"]')) return 'account';
  }
  if (!after) {
    // Music landing pages can contain example players outside any reply.
    const existing = kind === 'music' ? 'generated-music,generated-audio,[data-test-id="generated-music"],' +
      '[data-test-id="generated-audio"],.generated-music' : generated[kind];
    if (document.querySelector(queries + ',' + responses + ',' + existing)) return 'existing';
    if (location.hash || (action !== 'tools' && any(menus))) return 'wrong';
    const fields = all(document,
      'rich-textarea [contenteditable="true"],.ql-editor[contenteditable="true"],' +
      '[role="textbox"][contenteditable="true"][aria-label*="prompt" i],' +
      'textarea[aria-label*="prompt" i],textarea[placeholder*="describe" i],input-area-v2 textarea'
    ).filter(visible);
    if (fields.length > 1) return 'ambiguous';
    const editor = fields[0];
    if (!editor || (action !== 'tools' && !enabled(editor)) || editor.readOnly) return 'waiting';
    const root = editor.closest('input-area-v2,input-area,form,.input-area-container,.input-area,' +
      '[data-test-id="input-area"],.composer,media-generation-input') || editor.parentElement?.parentElement;
    if (!root || root === document.body || root === document.documentElement ||
        editor.closest('nav,aside,header,[role="search"]')) return 'ambiguous';
    const attachments = rootNodes(root,attachmentSelector);
    if (state?.referenceRequested) {
      if (kind !== 'video' || !['verify','submit'].includes(action) || !state.reference?.isConnected ||
          state.composerPage !== location.pathname || attachments.length !== 1 || attachments[0] !== state.reference ||
          all(root,'[role="alert"],[data-test-id="upload-error"]').some(visible)) return 'changed';
      const thumbnail = state.reference.querySelector('img');
      if ((thumbnail && (!thumbnail.complete || !thumbnail.naturalWidth)) ||
          all(root,'progress,[role="progressbar"],mat-progress-spinner,[aria-busy=true]').some(visible)) return 'waiting';
    } else if (attachments.length || state?.reference) return 'existing';
    if (editor.querySelector('img,video,audio,[contenteditable="false"]')) return 'existing';
    const current = read(editor);
    const deselect = all(root,buttons).filter(visible)
      .map(n => (n.getAttribute('aria-label') || '').trim().toLowerCase())
      .filter(name => /^deselect (?:music|videos|images)$/.test(name));
    if (deselect.length > 1 || (deselect.length && deselect[0] !== 'deselect ' + route)) return 'wrong';
    const videoModeLabel = kind === 'video' && deselect[0] || '';
    if (state?.referenceRequested && state.videoModeLabel !== videoModeLabel) return 'changed';
    if (generic) {
      const mode = {image:/^(create (?:an? )?images?|images?)$/,video:/^(create (?:a )?videos?|videos?)$/,
        music:/^(create music|music)$/}[kind];
      const selected = deselect.length === 1 || all(root,'[aria-pressed="true"],[aria-selected="true"],[data-selected="true"],' +
        '[data-test-id="selected-tool"],.selected-tool').some(n => visible(n) && mode.test(label(n)));
      if (action === 'choose' || action === 'tools') {
        if (state || current.trim() || editor.textContent.trim()) return 'changed';
        // Music can finish activating between the observation and this step.
        // Leave the active tool alone and recheck the composer before filling.
        if (selected) return kind === 'music' && action === 'choose' ? 'chosen' : 'changed';
        if (action === 'tools') {
          const tools = globalThis.__gambitTools;
          if (!tools || tools.token !== token || tools.editor !== editor) return 'wrong';
          if (!any(menus)) return 'waiting';
          const menu = linkedMenu(tools.trigger);
          if (!menu) return 'ambiguous';
          const options = all(menu,'[role="menuitem"],button').filter(n => enabled(n) && mode.test(label(n)));
          if (options.length !== 1) return 'ambiguous';
          delete globalThis.__gambitTools;
          options[0].click();
          return 'chosen';
        }
        // Only use the composer or explicit navigation. Never click suggestions
        // containing prompt text, conversation links, or account controls.
        const controls = all(root,buttons).filter(enabled);
        const direct = controls.filter(n => mode.test(label(n)) && /^create /.test(label(n)));
        const nav = all(document,'nav button,[role="navigation"] button,aside button')
          .filter(n => enabled(n) && mode.test(label(n)));
        const choices = direct.length ? direct : nav;
        if (choices.length === 1) { choices[0].click(); return 'chosen'; }
        if (choices.length > 1) return 'ambiguous';
        const tools = controls.filter(n => /^(upload & tools|tools|add files and tools)$/.test(label(n)) &&
          n.getAttribute('aria-haspopup') === 'menu');
        if (tools.length !== 1) return 'ambiguous';
        globalThis.__gambitTools = {token,editor,trigger:tools[0]};
        tools[0].click();
        return 'opening';
      }
      if (!selected) return current.trim() || editor.textContent.trim() ? 'existing' : 'generic';
    } else if (action === 'choose' || action === 'tools') return 'wrong';
    if (action === 'inspect' || action === 'fill') {
      if (state || current.trim() || editor.textContent.trim()) return 'existing';
      if (action === 'inspect') return 'blank';
      globalThis.__gambitMedia = {token,editor,root,prompt,stage:'filled',referenceRequested,
        composerPage:location.pathname,videoModeLabel};
      editor.focus();
      if (document.activeElement !== editor || read(editor).trim()) return 'changed';
      if (editor.tagName === 'TEXTAREA') {
        editor.value = prompt;
        editor.dispatchEvent(new InputEvent('input',{bubbles:true,composed:true,inputType:'insertText',data:prompt}));
      } else {
        // Use Chromium's normal editing pipeline for Quill. The command takes
        // plain text only, including quotes, markup and multiple lines.
        if (!document.execCommand('insertText',false,prompt)) return 'changed';
      }
      return read(editor) === prompt ? 'filled' : 'changed';
    }
    if (editor !== state.editor || root !== state.root || current !== state.prompt) return 'changed';
    const candidates = all(root,buttons).filter(btn => {
      if (!visible(btn) || btn.closest('nav,aside,header,[role="menu"],[aria-label^="Google Account" i]') ||
          btn.hasAttribute('aria-haspopup') || btn.hasAttribute('aria-pressed') || btn.hasAttribute('aria-selected') ||
          btn.matches('[data-selected="true"],[data-test-id="selected-tool"],.selected-tool')) return false;
      const name = label(btn);
      return /^(?:send|submit)(?: message| prompt)?$/.test(name) || name === 'generate' ||
        name === 'generate ' + kind || (!generic && name === 'create ' + kind) ||
        (!name && btn.matches('.send-button,[data-test-id="send-button"]'));
    });
    if (candidates.length > 1) return 'ambiguous';
    const submit = candidates[0];
    if (!submit || !enabled(submit)) return 'waiting';
    if (action === 'verify' && state.stage === 'filled') {
      state.submit = submit;
      state.stage = 'verified';
      return 'verified';
    }
    if (action !== 'submit' || state.stage !== 'verified' || state.submit !== submit) return 'changed';
    // Set before click so a synchronous handler cannot cause another send.
    state.stage = 'submitted';
    submit.click();
    return 'submitted';
  }

  // Recovery can only enter the result phase. It has no reference to the
  // composer or submit control and never navigates to a conversation.
  if (recovery) state = globalThis.__gambitMedia = {token,prompt,recovery:true,stage:'submitted'};
  // A new response may briefly pass through the generic /app landing page.
  // Pin the first concrete conversation (including its account prefix).
  if (generic) return 'waiting';
  if (!home) state.path = page;
  const turns = rootNodes(document,queries);
  if (turns.length > 1) return 'changed';
  if (!turns.length && (!home || state.turn)) return state.turn ? 'changed' : 'waiting';
  if (turns.length) {
    const turn = turns[0];
    if (state.turn && state.turn !== turn) return 'changed';
    // The accessibility heading echoes a shortened prompt. Keep the full
    // body, excluding only interface elements. Never match an individual
    // line, a prefix, a button label or a substring of the prompt.
    const attached = kind === 'video' && (state.referenceRequested || state.recovery);
    if (attached && rootNodes(turn,attachmentSelector).length > 1) return 'ambiguous';
    const chrome = 'h1,h2,h3,h4,h5,h6,[role="heading"],button,[role="button"],svg,mat-icon,' +
      'textarea,[contenteditable="true"],[hidden],[inert],[aria-hidden="true"]' +
      (attached ? ',' + attachmentSelector : '');
    const promptBody = '.query-text,[data-test-id="query-text"],.user-query-text';
    function bodyText(node) {
      if (node.nodeType === 3) return node.data;
      if (node.nodeType !== 1 || node.matches(chrome)) return '';
      if (node.matches('br')) return '\n';
      if (!node.querySelector(chrome + ',p,.query-text-line,' + promptBody))
        return node.innerText || node.textContent || '';
      const parts = [];
      for (const child of node.childNodes) {
        const value = bodyText(child);
        if (!value.trim() && !child.matches?.('p,br,.query-text-line')) continue;
        if (parts.length && child.matches?.('p,div,.query-text-line')) parts.push('\n');
        parts.push(value);
      }
      return parts.join('');
    }
    const normalize = text => text.replace(/\r\n?/g,'\n').trim();
    const text = normalize(bodyText(turn));
    if (!text || !(visible(turn) || all(turn,promptBody + ',p,.query-text-line').some(visible)))
      return state.turn ? 'changed' : 'waiting';
    if (text !== normalize(state.prompt)) {
      if (state.turn || state.mismatch) return 'changed';
      state.mismatch = true;
      return 'waiting';
    }
  }
  const replies = rootNodes(document,responses);
  if (replies.length > 1) return 'ambiguous';
  const reply = replies[0];
  if (timed && (!/^\/app\/[\w-]+$/.test(path) || location.hash)) return home ? 'waiting' : 'wrong';
  if (state.recovery || timed) {
    if (!reply) return 'waiting';
    if (turns[0].contains(reply) || !(turns[0].compareDocumentPosition(reply) & 4)) return 'changed';
  }
  // Music/video landing pages can keep unrelated sample players mounted.
  // Only a single result inside the matched answer can supply the player.
  const cards = rootNodes(state.recovery && !timed ? document : reply || document,generated[kind]);
  if (cards.length > 1 || (state.recovery && cards.length && !reply.contains(cards[0]))) return 'ambiguous';
  const result = reply || cards[0];
  if (!result || (!turns.length && !cards.length)) return 'waiting';
  if (state.result && state.result !== result) return 'changed';
  const area = cards[0] || result;
  const media = all(area,{image:'img',video:'video',music:'audio'}[kind]).filter(item => {
    if (kind === 'image') {
      const r = item.getBoundingClientRect();
      return item.complete && item.naturalWidth > 0 && r.width >= 96 && r.height >= 96;
    }
    // A player can use preload=none or insert its source only on playback.
    // Check for the element or its generated card, without reading a URL.
    return cards.length || item.readyState >= 1 || item.hasAttribute('src') || item.querySelector('source[src]');
  });
  if (media.length > 1) return 'ambiguous';
  // An early actions toolbar or an empty player is not a finished result.
  if (!media.length && !(timed && cards.length)) return 'waiting';
  if (timed && (area.matches('[aria-busy="true"]') ||
    all(area,'[data-test-id="generation-in-progress"],mat-progress-spinner').some(visible))) return 'waiting';
  if (state.area && (state.area !== area || state.player !== media[0])) return 'changed';
  const control = node => !node.form && !node.closest('form,input-area-v2,input-area,nav,aside,.send-button,[type="submit"],' +
    '[data-test-id="send-button"]') && enabled(node) &&
    node.checkVisibility?.({opacityProperty:true,visibilityProperty:true}) !== false;
  // Accept a whole format label. A video cover on a music result, an
  // upgrade, a sharing destination or a higher-resolution render never fits.
  const format = text => {
    const name = text.replace(/\(\s*\.?(mp[34])\s*\)/g,' $1').replace(/\.mp([34])\b/g,'mp$1')
      .replace(/\s+/g,' ').trim();
    if (kind === 'music') return /^(?:download )?(?:(?:audio(?: only)?|music|track|song) )?(?:as )?mp3(?: file)?$/.test(name);
    return /^(?:download )?(?:video(?: (?:as )?mp4)?|(?:as )?mp4(?: file)?)$/.test(name);
  };
  const popup = node => ['menu','true'].includes(node.getAttribute('aria-haspopup')) ||
    node.matches('.mat-mdc-menu-trigger,.mat-menu-trigger');
  // The visible "Download track" button can be nested inside the Material
  // menu trigger. Keep its ownership confined to this verified reply.
  function menuOwner(button) {
    if (kind !== 'music' || label(button) !== 'download track') return button;
    const trigger=button.closest('[aria-controls],[aria-owns],[aria-haspopup="menu"],.mat-mdc-menu-trigger,.mat-menu-trigger');
    return trigger && result.contains(trigger) ? trigger : button;
  }
  function confirmDownload(button, menu) {
    const name = label(button);
    if (!state.checkedDownload) {
      state.checkedDownload = {button,menu,name};
      return kind === 'image' ? 'matched-image' : 'matched-media';
    }
    const previous = state.checkedDownload;
    if (previous.button !== button || previous.menu !== menu || previous.name !== name) return 'changed';
  }
  if (action === 'menu') {
    if (state.stage !== 'download' || !state.result.isConnected || !result.contains(state.download) ||
        !state.download.isConnected || label(state.download) !== state.triggerName) return 'changed';
    if (!any(menus)) return 'waiting';
    const owner = menuOwner(state.download);
    if (owner !== state.owner) return 'changed';
    const menu = linkedMenu(owner,state.result);
    if (!menu) return 'unlinked';
    const options = all(menu,'[role="menuitem"],button').filter(btn => {
      if (!control(btn) || popup(btn)) return false;
      const name = label(btn);
      if (kind === 'image') return /^(?:download )?(?:full size(?: image)?|image|png|image \(png\))$/.test(name);
      if (state.share && !name.startsWith('download ')) return false;
      // Gemini's track menu has two stacked lines and may expose a material
      // icon's ligature in innerText. Match the entire audio-only option.
      if (kind === 'music' && /^(?:download|download track|download music)$/.test(state.triggerName)) {
        if (/^audio only\s*mp3 track$/.test(name)) return true;
        if (!btn.getAttribute('aria-label') || /^(?:audio only|mp3 track)$/.test(name)) {
          const words = node => node.nodeType === 3 ? node.data :
            node.nodeType !== 1 || node.matches('mat-icon,svg,google-symbol,[aria-hidden="true"],.google-symbols,.material-icons') ? '' :
            [...node.childNodes].map(words).join(' ');
          if (/^(?:(?:music_note|audio_file)\s*)?audio only\s*mp3 track$/i.test(words(btn).trim().replace(/\s+/g,' '))) return true;
        }
      }
      return format(name);
    });
    if (!options.length) return 'no-format';
    if (options.length > 1) return 'ambiguous';
    if (timed) {
      const pending = confirmDownload(options[0],menu);
      if (pending) return pending;
    }
    state.stage = 'complete';
    options[0].click();
    return 'download';
  }
  if (state.stage !== 'submitted' || any(menus)) return 'changed';
  const choices = all(result,buttons).filter(btn => {
    if (!control(btn)) return false;
    const name = label(btn);
    if (kind === 'image') return /^download(?: full[ -]size(?: image)?| image)?$/.test(name);
    if (btn.hasAttribute('aria-haspopup') && !popup(btn) && btn.getAttribute('aria-haspopup') !== 'false') return false;
    if (name === 'download') return popup(btn) || (kind === 'video' && area.contains(btn) && media.length === 1);
    if (!name.startsWith('download ')) return false;
    return format(name) || (kind === 'music' && /^download (?:audio(?: only)?|track|music|song)$/.test(name));
  });
  if (!choices.length && state.checkedDownload) return 'changed';
  if (!choices.length && state.hovered !== (media[0] || area)) {
    const target = media[0] || area;
    state.hovered = target;
    target.scrollIntoView({block:'center',inline:'nearest'});
    target.dispatchEvent(new MouseEvent('mouseover',{bubbles:true}));
    // mouseenter does not bubble. Some controls listen on the image wrapper.
    for (let el = target; el && result.contains(el); el = el.parentElement)
      el.dispatchEvent(new MouseEvent('mouseenter'));
    // A synthetic DOM event cannot activate CSS :hover. Let Chromium move
    // its in-page pointer over this verified player, never click at a point.
    // The next poll must still hit-test and verify the download by name.
    if (timed && turns.length === 1 && reply && target.isConnected && visible(target)) {
      const r = target.getBoundingClientRect();
      const x = Math.floor(r.left + r.width * 0.35), y = Math.floor(r.top + r.height * 0.42);
      const hit = document.elementFromPoint(x,y);
      if (x >= 0 && y >= 0 && x < window.innerWidth && y < window.innerHeight &&
          hit && area.contains(hit) && result.contains(target) && !hit.closest('a,button,[role="button"],input'))
        return {type:'hover-player',x,y};
    }
    return timed ? 'waiting' : 'media'; // re-check identity and hit testing after the UI settles
  }
  if (!choices.length && kind === 'video') {
    // Gemini can put Download video in a menu next to YouTube sharing.
    // Only open an actual menu, then require the exact download action.
    choices.push(...all(area,buttons).filter(btn => control(btn) && btn.getAttribute('aria-haspopup') === 'menu' &&
      /^(share|share video|share & export)$/.test(label(btn))));
    state.share = choices.length === 1;
  }
  // The result shell can precede an enabled player control by several minutes.
  if (!choices.length) return timed ? 'waiting' : 'media';
  if (choices.length !== 1) return 'ambiguous';
  const download = choices[0];
  const owner = menuOwner(download);
  const menu = popup(download) || popup(owner) || (kind === 'music' && label(download) === 'download track' &&
    (owner.hasAttribute('aria-controls') || owner.hasAttribute('aria-owns')));
  state.turn = turns[0];
  state.result = result;
  state.area = area;
  state.player = media[0];
  if ((kind === 'image' || !menu) && /^\/app\/[\w-]+$/.test(path) && reply && turns.length === 1) {
    const pending = confirmDownload(download,null);
    if (pending) return pending;
  } else if (state.checkedDownload) {
    return 'changed';
  }
  state.stage = 'download';
  state.download = download;
  state.owner = owner;
  state.triggerName = label(download);
  download.click();
  if (timed && !menu && any(menus)) {
    // If the unmarked control opens a menu, revoke its unused direct grant.
    // Issue a new one only after an exact option passes both checks.
    delete state.checkedDownload;
    return 'opened-menu';
  }
  return menu || any(menus) ? 'menu' : 'download';
}

const pageScript = '(' + pageStep.toString() + ')';

// No code supplied by a renderer or website is executed. Base64 holds only
// UTF-8 JSON and cannot terminate a string literal in the fixed script.
async function step(web, token, kind, action, prompt, referenceRequested = false) {
  const data = Buffer.from(JSON.stringify({token,kind,route:routes[kind],action,prompt,expires:Date.now()+5000,
    attachmentSelector:references.attachmentSelector,referenceRequested})).toString('base64');
  return web.executeJavaScriptInIsolatedWorld(WORLD,[{code:pageScript + "('" + data + "')"}],false);
}

function locationOf(web, kind, after) {
  const route = routes[kind];
  const url = new URL(web.getURL());
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return 'wrong';
  if (url.hostname === 'accounts.google.com') return 'signin';
  if (url.hostname !== 'gemini.google.com') return 'wrong';
  const path = url.pathname.replace(/^\/u\/\d+(?=\/)/,'').replace(/\/$/,'');
  if (path === '/' + route || path === '/' + kind) return 'tool';
  if (path === '/app' || path === '') return 'generic';
  if (after && new RegExp('^/(app|' + route + '|' + kind + ')/[\\w-]+$').test(path)) return 'result';
  return 'wrong';
}

function pageJob(web, {kind, prompt, signal, status, imageReady, mediaReady, referenceRequested}) {
  signal?.throwIfAborted();
  if (typeof kind !== 'string' || !Object.hasOwn(routes,kind) || typeof prompt !== 'string' ||
      !prompt.trim() || prompt.length > 8000 || !prompt.isWellFormed() || prompt.includes('\0') ||
      typeof status !== 'function' || (imageReady !== undefined && typeof imageReady !== 'function') ||
      (mediaReady !== undefined && typeof mediaReady !== 'function')) throw new GeminiPageError('Check the Gemini request.');
  if (attempted.has(web)) throw new GeminiPageError('Start in a fresh Gemini tab. This tab has already been used.');
  attempted.add(web);
  const token = randomUUID();
  const start = Date.now();
  let last;
  const notify = value => { if (value !== last) { last = value; status(value); } };
  const check = () => {
    signal?.throwIfAborted();
    if (web.isDestroyed()) throw new GeminiPageError('The Gemini tab was closed.');
  };
  async function inspect(action) {
    check();
    const place = locationOf(web,kind,['recover','result','menu'].includes(action));
    if (place === 'wrong' || place === 'signin') return place;
    if (action === 'recover') {
      if (place === 'generic' || web.isLoadingMainFrame?.()) return 'generic';
      const url = new URL(web.getURL());
      if (place !== 'result' || !/^\/(?:u\/\d+\/)?app\/[\w-]+\/?$/.test(url.pathname) || url.hash) return 'wrong';
    }
    let result = await step(web,token,kind,action,['fill','recover'].includes(action) ? prompt : undefined,
      action === 'fill' && referenceRequested);
    check();
    if (result?.type === 'hover-player' && kind !== 'image' && ['result','recover'].includes(action)) {
      if (place !== 'result' || locationOf(web,kind,true) !== 'result') return 'changed';
      const scale = web.getZoomFactor();
      const x = Math.round(result.x * scale), y = Math.round(result.y * scale);
      if (![x,y].every(v => Number.isSafeInteger(v) && v >= 0 && v < 32768)) return 'changed';
      web.sendInputEvent({type:'mouseMove',x,y});
      return 'waiting';
    }
    if (result === (kind === 'image' ? 'matched-image' : 'matched-media')) {
      // Only the final matched download gets a one-use handoff. Re-check
      // the same prompt, response, player and control before its single click.
      if(locationOf(web,kind,true)!=='result')return 'changed';
      const revoke=kind==='image' ? imageReady?.() : mediaReady?.(kind);
      let confirmed=false;
      try {
        check();
        result=await step(web,token,kind,action==='menu'?'menu':'result');
        check();
        if (result==='opened-menu' && kind!=='image' && action!=='menu') return 'menu';
        confirmed=result==='download'||(kind==='image'&&result==='menu');
        if (!confirmed) return 'changed';
      } finally {
        if(!confirmed && typeof revoke==='function')revoke();
      }
    }
    return result;
  }
  const pause = ms => wait(ms,undefined,{signal});
  return {check,inspect,notify,pause,start,signal,token};
}

// Both flows use the same post-submit checks and the same one-shot download.
// No recovery step can enter tool selection, text entry or submission.
async function watchResult({inspect,notify,pause,start,signal}, recovery) {
  const manual = (detail='') => notify((recovery ? 'Use Download on the matching Gemini result in this tab.' :
    'Use Download on the new Gemini result in this tab. Do not submit the prompt again.') + (detail ? ' '+detail : ''));
  const clicked = () => notify('Waiting for the download. If needed, click Download on your result.');
  const select = () => notify('Open the Gemini chat with this result. You can also use Download on it yourself.');
  const deadline = start + (recovery ? 300000 : 630000);
  let mediaAt, selecting = recovery;
  if (selecting) select();
  try {
    while (Date.now() < deadline) {
      await pause(1000);
      if (Date.now() >= deadline) break;
      const state = await inspect(selecting ? 'recover' : 'result');
      if (selecting) {
        if (state === 'generic') { select(); continue; }
        if (state === 'signin' || state === 'account') {
          notify('Sign in to Gemini in this tab and open the chat with your result.');
          continue;
        }
        selecting = false;
        if (state === 'waiting') notify('Waiting for the matching Gemini result. You can also use Download yourself.');
      }
      if (state === 'download') return clicked();
      if (state === 'menu') {
        let issue;
        for (let i = 0; i < 10; i++) {
          await pause(200);
          if (Date.now() >= deadline) break;
          const choice = await inspect('menu');
          if (choice === 'download') return clicked();
          issue = choice;
          if (choice !== 'waiting' && choice !== 'no-format' && choice !== 'unlinked') break;
        }
        return manual(({unlinked:'Nyquest Maxwell could not verify which player opened the menu.',
          'no-format':'No matching download format was available.',changed:'The player or menu changed.',
          ambiguous:'Several possible downloads were found.'})[issue] || 'The download menu could not be verified.');
      }
      if (state === 'media') {
        mediaAt ??= Date.now();
        notify('Move the pointer over the result to show Download. You can also click it yourself.');
        if (Date.now()-mediaAt > 8000) break;
      } else if (state !== 'waiting') break;
    }
  } catch {
    signal?.throwIfAborted();
  }
  manual();
}

async function recoverPage(web, {kind, prompt, signal, status, imageReady, mediaReady}) {
  return watchResult(pageJob(web,{kind,prompt,signal,status,imageReady,mediaReady}),true);
}

async function runPage(web, {kind, prompt, signal, status, ready, imageReady, mediaReady, reference}) {
  if (typeof ready !== 'function') throw new GeminiPageError('Check the Gemini request.');
  const referenceRequested = reference !== undefined;
  if (referenceRequested && (kind !== 'video' || !Buffer.isBuffer(reference?.bytes) ||
      !reference.bytes.length || reference.bytes.length > 20 * 1024 * 1024 ||
      !['image/jpeg','image/png','image/webp'].includes(reference.mime)))
    throw new GeminiPageError('Choose one JPEG, PNG or WebP image up to 20 MB for your Gemini video.');
  const job = pageJob(web,{kind,prompt,signal,status,imageReady,mediaReady,referenceRequested});
  const {check,inspect,notify,pause,start} = job, route = routes[kind];
  let signedOut = false, returned = false, armed = false;
  const unavailable = 'Open a new Gemini ' + kind + ' page and complete the request manually.';
  try {
    notify('Checking the Gemini ' + kind + ' page…');
    let found = false, waitingAt, chosenAt, landing;
    while (Date.now()-start < 180000) {
      const state = await inspect('inspect');
      // A cold tab can render the composer before the Music chip or video
      // upload handler is ready. Require a stable blank composer before
      // filling. Never retry a fill, upload or submission.
      if ((kind === 'music' || referenceRequested) && (state === 'blank' || state === 'generic')) {
        const page = web.getURL();
        if (landing?.page !== page || landing.state !== state) landing = {page,state,at:Date.now()};
        const age = Date.now() - landing.at;
        if (state === 'blank' ? age < (referenceRequested ? 2200 : 900) : !chosenAt && age < 2400) {
          notify(referenceRequested ? 'Waiting for Gemini Video to finish opening…' : 'Waiting for Gemini Music to finish opening…');
          await pause(300);
          continue;
        }
      } else landing = undefined;
      if (state === 'blank') { found = true; break; }
      if (state === 'signin' || state === 'account') {
        signedOut = true;
        notify('Sign in to Gemini in this tab to continue.');
      } else if (state === 'generic' && signedOut && !returned) {
        returned = true;
        notify('Opening the Gemini ' + kind + ' page…');
        const accountPath = new URL(web.getURL()).pathname.match(/^\/u\/\d+(?=\/)/)?.[0] || '';
        await web.loadURL('https://gemini.google.com' + accountPath + '/' + route);
      } else if (state === 'generic' && !chosenAt) {
        notify('Selecting the Gemini ' + kind + ' tool…');
        let choice = await inspect('choose');
        if (choice === 'opening') {
          for (let i=0; i<12; i++) {
            await pause(200);
            choice = await inspect('tools');
            if (choice !== 'waiting') break;
          }
        }
        if (choice !== 'chosen') break;
        chosenAt = Date.now();
      } else if (state === 'generic' && Date.now()-chosenAt < 8000) {
        notify('Checking that Gemini selected the requested tool…');
      } else if (state === 'attention') {
        notify('Gemini needs your attention. Review the page in this tab.');
      } else if (state === 'waiting') {
        notify('Waiting for a blank Gemini prompt…');
        waitingAt ??= Date.now();
        if (Date.now()-waitingAt > 30000) break;
      } else if (state === 'existing') {
        throw new GeminiPageError('A conversation or draft is already present. Use a new Gemini page.');
      } else break;
      await pause(600);
    }
    if (!found || await inspect('fill') !== 'filled') throw Error(unavailable);
    if (referenceRequested) {
      await pause(500);
      check();
      notify('Attaching the selected image to Gemini…');
      try {
        await references.attachReference(web,{signal,reference,token:job.token,world:WORLD,status:notify});
      } catch (error) {
        signal?.throwIfAborted();
        if (error instanceof references.ReferenceDialogTimeout) throw new GeminiPageError(error.message);
        throw new GeminiPageError('Nyquest Maxwell could not verify the image attachment. The video prompt was not submitted.');
      }
      check();
    }
    notify('Checking the prompt before sending…');
    let verified = false;
    for (let i = 0; i < (referenceRequested ? 120 : 20); i++) {
      await pause(referenceRequested ? 500 : 200);
      const state = await inspect('verify');
      if (state === 'verified') { verified = true; break; }
      if (state !== 'waiting') break;
    }
    if (!verified) throw Error(unavailable);
    check();
    ready();
    armed = true;
    if (await inspect('submit') !== 'submitted') throw Error(unavailable);
    notify('Waiting for the new Gemini ' + kind + '…');
    return watchResult(job,false);
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof GeminiPageError) throw error;
    if (armed) throw new GeminiPageError('Check whether Gemini received the prompt before sending anything again.');
    throw new GeminiPageError(unavailable);
  }
}

// Read-only diagnostics can check the sign-in gate without typing a prompt.
async function probePage(web,kind) {
  if(!Object.hasOwn(routes,kind))return 'wrong';
  const place=locationOf(web,kind,false);
  if(place==='wrong'||place==='signin')return place;
  return step(web,randomUUID(),kind,'inspect');
}
module.exports = { runPage, recoverPage, probePage };
