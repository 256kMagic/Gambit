'use strict';

// Bind editing to the originating web contents. A background browser tab
// must never direct a clipboard action at the chat composer or a new tab.
// extra(params, available) adds the caller's own items, such as Rewrite in the composer.
function attachTextMenu(win, web, current = () => true, extra = null) {
  web.on('context-menu', (event, params) => {
    const available = () => !win.isDestroyed() && !web.isDestroyed() && current();
    if (!available()) return;
    const { Menu, clipboard } = require('electron');
    const items = editingItems(params, web, clipboard, available);
    const more = extra ? extra(params, available) : [];
    if (more.length) items.push({type:'separator'}, ...more);
    if (!items.length) return;
    event.preventDefault();
    Menu.buildFromTemplate(items).popup({window:win});
  });
}

// Spelling (0.85): Chromium marks the word under the pointer with the Windows
// spell checker, which works offline and downloads nothing. A suggestion
// replaces only that word, in the field that was right-clicked.
const MAX_SUGGESTIONS = 6;
function spellingItems({misspelledWord:word, dictionarySuggestions}, web, available) {
  if (typeof word !== 'string' || !word) return [];
  const items = (Array.isArray(dictionarySuggestions) ? dictionarySuggestions : [])
    .filter(s => typeof s === 'string' && s).slice(0, MAX_SUGGESTIONS)
    .map(s => ({label:s, click() { if (available()) web.replaceMisspelling(s); }}));
  if (!items.length) items.push({label:'No spelling suggestions', enabled:false});
  items.push({label:'Add to dictionary', click() {
    if (available()) web.session.addWordToSpellCheckerDictionary(word);
  }}, {type:'separator'});
  return items;
}

function editingItems(params, web, clipboard, available) {
  const {editFlags:flags, isEditable, formControlType, linkURL, selectionText} = params;
  const password = formControlType === 'input-password';
  const items = isEditable && !password ? spellingItems(params, web, available) : [];
  function action(label, method, enabled, accelerator) {
    items.push({label, enabled:!!enabled, accelerator, click() {
      if (enabled && available()) web[method]();
    }});
  }
  if (isEditable) {
    action('Undo','undo',flags.canUndo,'Ctrl+Z');
    action('Redo','redo',flags.canRedo,'Ctrl+Y');
    items.push({type:'separator'});
    if (!password) action('Cut','cut',flags.canCut,'Ctrl+X');
  }
  if (!password && (isEditable || selectionText || flags.canCopy))
    action('Copy','copy',flags.canCopy,'Ctrl+C');
  if (isEditable) {
    action('Paste','paste',flags.canPaste,'Ctrl+V');
    action('Delete','delete',flags.canDelete,'Delete');
  }
  if (!password && /^https?:\/\//i.test(linkURL)) {
    items.push({label:'Copy link address',click() {
      if (available()) clipboard.writeText(linkURL);
    }});
  }
  if (isEditable || flags.canSelectAll) {
    if (items.length) items.push({type:'separator'});
    action('Select all','selectAll',flags.canSelectAll,'Ctrl+A');
  }
  return items;
}

// No text crosses the bridge until the user picks a copy command.
const labels = new Map([
  ['code','Copy code'], ['link','Copy link address'], ['reply','Copy reply'],
  ['message','Copy message'], ['notice','Copy notice'], ['text','Copy text']
]);
function showCopyMenu(win, keys, Menu) {
  if (!Array.isArray(keys)) return;
  const choices = [...labels].filter(([key]) => keys.includes(key));
  if (!choices.length) return;
  return new Promise(resolve => {
    const items = choices.map(([key,label]) => ({label, click:()=>resolve(key)}));
    Menu.buildFromTemplate(items).popup({window:win,callback:()=>resolve()});
  });
}
// Rewrite the selected composer text (0.85). Only the style crosses to the
// renderer, which reads its own selection and asks before replacing it.
const REWRITES = [
  ['grammar','Fix spelling and grammar'], ['shorter','Make it shorter'], ['clearer','Make it clearer'],
  ['formal','Make it more formal'], ['friendly','Make it friendlier'], ['english','Translate to English']
];
function rewriteItems(params, send, available) {
  const {isEditable, formControlType, selectionText} = params;
  if (!isEditable || formControlType === 'input-password' || !String(selectionText || '').trim()) return [];
  return [{label:'Rewrite selection', submenu:REWRITES.map(([style,label]) => ({label, click() {
    if (available()) send('menuRewrite', style);
  }}))}];
}

// Right-click menus for messages, chats and assistants (0.85). The renderer
// sends labels and keys only; no text crosses until the user picks an item,
// and the promise resolves with the chosen key, or undefined when dismissed.
const KEY = /^[\w:./-]{1,120}$/;
function menuTemplate(spec, resolve, depth = 0, count = {n:0}) {
  if (!Array.isArray(spec) || depth > 2) return [];
  const items = [];
  for (const item of spec) {
    if (++count.n > 80 || !item || typeof item !== 'object') break;
    if (item.type === 'separator') {
      if (items.length && items.at(-1).type !== 'separator') items.push({type:'separator'});
      continue;
    }
    if (typeof item.label !== 'string' || !item.label.trim()) continue;
    const label = item.label.slice(0, 100);
    if (Array.isArray(item.submenu)) {
      const submenu = menuTemplate(item.submenu, resolve, depth + 1, count);
      if (submenu.length) items.push({label, submenu});
      continue;
    }
    if (typeof item.key !== 'string' || !KEY.test(item.key)) continue;
    const key = item.key;
    items.push({label, enabled:item.enabled !== false,
      ...(typeof item.checked === 'boolean' && {type:'checkbox', checked:item.checked}),
      click:() => resolve(key)});
  }
  while (items.at(-1)?.type === 'separator') items.pop();
  return items;
}
function showMenu(win, spec, Menu) {
  return new Promise(resolve => {
    const items = menuTemplate(spec, resolve);
    if (!items.length) return resolve();
    // The close callback can run before the item's click, so let a pick win.
    Menu.buildFromTemplate(items).popup({window:win, callback:() => setTimeout(resolve, 0)});
  });
}

// Check spelling as you type: Settings, on unless turned off.
function applySpelling(session, prefs) {
  session?.setSpellCheckerEnabled?.(prefs?.spellcheck !== false);
}
module.exports = { attachTextMenu, editingItems, spellingItems, rewriteItems, REWRITES, menuTemplate, showMenu, showCopyMenu, applySpelling };
