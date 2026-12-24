'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {editingItems, showCopyMenu, applySpelling, rewriteItems, showMenu, menuTemplate, REWRITES} = require('../src/context-menu.cjs');

function menu(params, editFlags) {
  const calls = [];
  let active = true;
  const web = Object.fromEntries(['undo','redo','cut','copy','paste','delete','selectAll']
    .map(name => [name,()=>calls.push(name)]));
  web.replaceMisspelling = word => calls.push('replace:'+word);
  web.session = {addWordToSpellCheckerDictionary:word => calls.push('learn:'+word)};
  const clipboard = {writeText:text=>calls.push(text)};
  const items = editingItems({...params,editFlags}, web, clipboard, ()=>active);
  return {calls, background:()=>{active=false;}, items:items.filter(item=>item.label),
    get:label=>items.find(item=>item.label===label)};
}

test('selection uses the native copy operation without truncating or replacing the clipboard on open',()=>{
  const m = menu({selectionText:'preview only',linkURL:'https://example.org/path'}, {canCopy:true,canSelectAll:true});
  assert.deepEqual(m.calls,[]);
  m.get('Copy').click();
  m.get('Copy link address').click();
  assert.deepEqual(m.calls,['copy','https://example.org/path']);
  assert.equal(m.get('Paste'),undefined);
  m.background();
  m.get('Copy').click();
  m.get('Copy link address').click();
  assert.equal(m.calls.length,2);
});

test('composer honors each Chromium edit capability and passwords have no Copy or Cut',()=>{
  const flags={canUndo:true,canRedo:false,canCut:true,canCopy:true,canPaste:true,canDelete:true,canSelectAll:true};
  const m=menu({isEditable:true},flags);
  assert.equal(m.get('Redo').enabled,false);
  for(const item of m.items)item.click();
  assert.deepEqual(m.calls,['undo','cut','copy','paste','delete','selectAll']);
  const masked=menu({isEditable:true,formControlType:'input-password',selectionText:'masked'},flags);
  assert.equal(masked.get('Copy'),undefined);
  assert.equal(masked.get('Cut'),undefined);
  assert.equal(masked.get('Paste').enabled,true);
  assert.equal(menu({linkURL:'javascript:void(0)'},{}).items.length,0);
});

test('whole-message menu accepts only known options and dismissal copies nothing',async()=>{
  const win={};
  let choose;
  const Menu={buildFromTemplate(items){
    return {popup({window,callback}){
      assert.equal(window,win);
      assert.deepEqual(items.map(i=>i.label),['Copy code','Copy reply']);
      if(choose) items[0].click();
      callback();
    }};
  }};
  const keys=['reply','arbitrary','code','code'];
  assert.equal(await showCopyMenu(win,keys,Menu),undefined);
  choose=true;
  assert.equal(await showCopyMenu(win,keys,Menu),'code');
  assert.equal(await showCopyMenu(win,['arbitrary'],Menu),undefined);
});

test('a misspelled word leads the composer menu with suggestions and Add to dictionary',()=>{
  const flags={canUndo:true,canCut:true,canCopy:true,canPaste:true,canSelectAll:true};
  const words=['receive','relieve','reprieve','receiver','perceive','deceive','recede','recite'];
  const m=menu({isEditable:true,misspelledWord:'recieve',dictionarySuggestions:words},flags);
  const labels=m.items.map(i=>i.label);
  assert.deepEqual(labels.slice(0,7),[...words.slice(0,6),'Add to dictionary'],'at most six suggestions, then Add to dictionary');
  assert.equal(labels[7],'Undo','editing commands follow after a separator');
  m.get('receive').click();
  m.get('Add to dictionary').click();
  assert.deepEqual(m.calls,['replace:receive','learn:recieve']);
  m.background();
  m.get('relieve').click();
  m.get('Add to dictionary').click();
  assert.equal(m.calls.length,2,'a background tab never edits or learns');
});

test('spelling items appear only for a misspelled word in an editable, non-password field',()=>{
  const none=menu({isEditable:true,misspelledWord:'qzxv',dictionarySuggestions:[]},{canPaste:true});
  assert.equal(none.get('No spelling suggestions').enabled,false);
  assert.ok(none.get('Add to dictionary'));
  assert.equal(menu({isEditable:true,misspelledWord:''},{canPaste:true}).get('Add to dictionary'),undefined);
  assert.equal(menu({isEditable:true},{canPaste:true}).get('Add to dictionary'),undefined);
  assert.equal(menu({selectionText:'recieve',misspelledWord:'recieve',dictionarySuggestions:['receive']},{canCopy:true}).get('receive'),undefined,'read-only text offers no replacements');
  assert.equal(menu({isEditable:true,formControlType:'input-password',misspelledWord:'hunter2',dictionarySuggestions:['hunter']},{canPaste:true}).get('hunter'),undefined);
  const odd=menu({isEditable:true,misspelledWord:'teh',dictionarySuggestions:['the',null,'',7,'tech']},{});
  assert.deepEqual(odd.items.slice(0,3).map(i=>i.label),['the','tech','Add to dictionary']);
});

test('Check spelling as you type is on unless the setting turns it off',()=>{
  const states=[];
  const session={setSpellCheckerEnabled:on=>states.push(on)};
  applySpelling(session,undefined);
  applySpelling(session,{});
  applySpelling(session,{spellcheck:true});
  applySpelling(session,{spellcheck:false});
  assert.deepEqual(states,[true,true,true,false]);
  assert.doesNotThrow(()=>applySpelling(undefined,{spellcheck:false}));
  assert.doesNotThrow(()=>applySpelling({},{}));
});

// 0.85 · Right-click menus everywhere and Rewrite selection.
test('menus keep only valid keys and labels, nest submenus and tidy separators',()=>{
  const picked=[];
  const items=menuTemplate([{type:'separator'},{key:'copy:reply',label:'Copy reply'},{key:'bad key!',label:'Nope'},{key:'x',label:''},
    {type:'separator'},{type:'separator'},{label:'Ask',submenu:[{key:'ask:claude',label:'Claude'},{label:'Deep',submenu:[{label:'Deeper',submenu:[{key:'too:deep',label:'Too deep'}]}]}]},
    {label:'Empty',submenu:[]},{key:'pin',label:'Pin',enabled:false},{key:'tick',label:'Tick',checked:true},{type:'separator'}],key=>picked.push(key));
  assert.deepEqual(items.map(i=>i.type==='separator'?'-':i.label),['Copy reply','-','Ask','Pin','Tick']);
  assert.deepEqual(items[2].submenu.map(i=>i.label),['Claude'],'three levels at most');
  assert.equal(items[3].enabled,false);
  assert.equal(items[4].type,'checkbox');
  items[2].submenu[0].click();
  assert.deepEqual(picked,['ask:claude']);
  assert.equal(menuTemplate([{key:'a'.repeat(121),label:'Long'}],()=>{}).length,0);
  assert.equal(menuTemplate(Array.from({length:200},(_,i)=>({key:'k'+i,label:'L'+i})),()=>{}).length,80);
  assert.deepEqual(menuTemplate('nope',()=>{}),[]);
});

test('a menu returns the chosen key, or nothing when dismissed',async()=>{
  let choose='';
  const Menu={buildFromTemplate(items){return {popup({callback}){
    const item=items.flatMap(i=>i.submenu||[i]).find(i=>i.label===choose);
    if(item)item.click();
    callback();
  }};}};
  const spec=[{key:'copy:reply',label:'Copy reply'},{label:'Retry with',submenu:[{key:'retry:grok',label:'Grok'}]}];
  assert.equal(await showMenu({},spec,Menu),undefined);
  choose='Grok';
  assert.equal(await showMenu({},spec,Menu),'retry:grok');
  assert.equal(await showMenu({},[],Menu),undefined);
});

test('Rewrite selection appears only for selected text in an editable field, and sends only the style',()=>{
  const sent=[];let active=true;
  const send=(name,value)=>sent.push([name,value]);
  assert.deepEqual(rewriteItems({isEditable:true,selectionText:'  '},send,()=>active),[]);
  assert.deepEqual(rewriteItems({isEditable:false,selectionText:'hello'},send,()=>active),[]);
  assert.deepEqual(rewriteItems({isEditable:true,formControlType:'input-password',selectionText:'secret'},send,()=>active),[]);
  const [menu]=rewriteItems({isEditable:true,selectionText:'teh text'},send,()=>active);
  assert.equal(menu.label,'Rewrite selection');
  assert.deepEqual(menu.submenu.map(i=>i.label),REWRITES.map(r=>r[1]));
  menu.submenu[1].click();
  active=false;
  menu.submenu[0].click();
  assert.deepEqual(sent,[['menuRewrite','shorter']]);
});
