'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { attachReference, ReferenceDialogTimeout } = require('../src/gemini-reference.cjs');

const title = 'Creating content from images and files';
// Exercise the actual isolated script with synthetic elements and a synthetic
// paste event. No clipboard, file, account, network or Electron session.
function fixture() {
  const f = {actions:[], statuses:[], states:[], abort:new AbortController()};
  class Element {
    constructor(parent, selectors, attrs = {}) {
      this.parentElement = parent;
      this.selectors = selectors;
      this.attrs = attrs;
      this.children = [];
      this.isConnected = true;
      parent?.children.push(this);
    }
    getAttribute(key) { return this.attrs[key]; }
    getBoundingClientRect() { return {width:100,height:64}; }
    contains(el) { return this === el || this.children.some(node => node.contains(el)); }
    matches(selector) { return selector.split(',').some(value => this.selectors.includes(value)); }
    closest(selector) { return this.matches(selector) ? this : this.parentElement?.closest(selector); }
    querySelectorAll(selector) {
      return this.children.flatMap(node => node.isConnected ?
        [...(node.matches(selector) ? [node] : []),...node.querySelectorAll(selector)] : []);
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0]; }
    focus() { document.activeElement = this; }
    click() { f.actions.push('unexpected click'); }
  }
  const document = new Element(null,[]);
  const main = new Element(document,[]);
  const root = new Element(main,[]);
  const editor = new Element(root,[]);
  const location = new URL('https://gemini.google.com/videos');
  editor.innerText = 'Animate the scene';
  const state = {
    root, editor, token:'fixture', stage:'filled', referenceRequested:true,
    videoModeLabel:'deselect videos', composerPage:'/videos', prompt:editor.innerText
  };
  f.state = state;
  f.account = new Element(main,['[aria-label^="Google Account" i]']);
  f.mode = new Element(root,['button'],{'aria-label':'Deselect Videos'});
  f.preview = () => new Element(root,['file-preview']);
  f.dialog = (kind = 'heading', label = title) => {
    main.selectors = ['[inert]'];
    const dialog = new Element(document,['[role="dialog"]']);
    const heading = new Element(dialog,['h2']);
    heading.textContent = label;
    if (kind === 'label') dialog.attrs['aria-label'] = label;
    if (kind === 'labelledby') {
      dialog.attrs['aria-labelledby'] = 'heading';
      document.getElementById = id => id === 'heading' ? heading : null;
    }
    new Element(dialog,['button'],{'aria-label':'Agree'});
    Object.defineProperty(dialog,'textContent',{get(){throw Error('Do not read the dialog body');}});
    return () => {
      dialog.isConnected = false;
      main.selectors = [];
    };
  };
  f.challenge = () => new Element(document,['iframe[src*="recaptcha"]']);
  editor.dispatchEvent = event => {
    f.actions.push(event.type);
    f.files = event.clipboardData.files;
    f.onPaste?.();
  };
  class DataTransfer {
    files = [];
    items = {add:file => this.files.push(file)};
  }
  class ClipboardEvent {
    constructor(type,props) { this.type = type; Object.assign(this,props); }
  }
  const page = vm.createContext({
    document, location, __gambitMedia:state, DataTransfer, ClipboardEvent, File,
    Uint8Array:{fromBase64:data => Buffer.from(data,'base64')}
  });
  page.window = page.top = page;
  const web = {
    getURL:() => location.href,
    async executeJavaScriptInIsolatedWorld(world,[{code}],gesture) {
      assert.equal(world,1847);
      assert.equal(gesture,false);
      const result = vm.runInContext(code,page,{timeout:500});
      f.states.push(result);
      f.onStep?.(result);
      return result;
    }
  };
  f.run = () => attachReference(web,{
    signal:f.abort.signal, reference:{bytes:Buffer.from('synthetic'),mime:'image/png'},
    token:state.token, world:1847, status:message => { f.statuses.push(message); f.onStatus?.(message); }
  });
  return f;
}

test('one human-cleared notice permits the same preview or one that appears after clearing', async () => {
  await Promise.all(['heading','label','labelledby'].map(async kind => {
    const f = fixture();
    let preview, close, reviews = 0;
    f.onPaste = () => {
      if (kind !== 'label') preview = f.preview();
      close = f.dialog(kind);
    };
    f.onStep = state => {
      if (state === 'review' && ++reviews === 2) {
        assert.equal(f.state.reference,undefined);
        close();
        preview ??= f.preview();
      }
    };
    await f.run();
    assert.deepEqual(f.states,['pasted','review','review','uploading','ready']);
    assert.equal(f.state.reference,preview);
    assert.equal(f.state.editor.innerText,f.state.prompt);
    assert.deepEqual(f.actions,['paste']);
    assert.equal(f.files.length,1);
    assert.equal(f.statuses.length,2);
    assert.match(f.statuses[0],/Creating content from images and files/);
    assert.match(f.statuses[1],/Checking/);
  }));
});

test('a pre-existing dialog, unrelated or multiple dialogs, and challenges never enter review', async () => {
  const before = fixture();
  before.dialog();
  await assert.rejects(before.run(),/before the image/);
  assert.deepEqual(before.actions,[]);
  await Promise.all([
    f => f.dialog('heading',title + ' for paid plans'),
    f => { f.dialog(); f.dialog('label'); },
    f => { f.dialog(); f.challenge(); }
  ].map(async setup => {
    const f = fixture();
    f.onPaste = () => setup(f);
    await assert.rejects(f.run(),/not submitted/);
    assert.deepEqual(f.actions,['paste']);
    assert.deepEqual(f.statuses,[]);
    assert.equal(f.state.reference,undefined);
  }));
});

test('clearing the notice cannot substitute an attachment, edit the prompt, or skip mode and account checks', async () => {
  await Promise.all([
    (f,original) => { original.isConnected = false; f.preview(); },
    (f,original) => { original.isConnected = false; },
    f => f.preview(),
    f => { f.state.editor.innerText = 'Other prompt'; },
    f => { f.account.isConnected = false; },
    f => { f.mode.isConnected = false; }
  ].map(async change => {
    const f = fixture();
    let close, original;
    f.onPaste = () => { original = f.preview(); close = f.dialog(); };
    f.onStep = state => {
      if (state === 'review') { close(); change(f,original); }
    };
    await assert.rejects(f.run(),/not submitted/);
    assert.deepEqual(f.actions,['paste']);
    assert.equal(f.state.reference,undefined);
  }));
});

test('cancellation during review stops immediately with no additional paste or dialog interaction', async () => {
  const f = fixture();
  f.onPaste = () => f.dialog();
  f.onStatus = () => f.abort.abort();
  await assert.rejects(f.run(),{name:'AbortError'});
  assert.deepEqual(f.states,['pasted','review']);
  assert.deepEqual(f.actions,['paste']);
  assert.equal(f.state.reference,undefined);
});

test('a persistent notice times out with a safe, specific error and no resubmission', async t => {
  const f = fixture();
  const now = Date.now;
  let offset = 0;
  t.mock.method(Date,'now',() => now()+offset);
  f.onPaste = () => f.dialog();
  f.onStatus = () => { offset = 120001; };
  await assert.rejects(f.run(),error => error instanceof ReferenceDialogTimeout &&
    error.message.includes(title) && error.message.includes('not submitted'));
  assert.deepEqual(f.actions,['paste']);
  assert.equal(f.statuses.length,1);
  assert.equal(f.state.reference,undefined);
});
