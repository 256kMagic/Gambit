'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {editingItems, showCopyMenu} = require('../src/context-menu.cjs');

function menu(params, editFlags) {
  const calls = [];
  let active = true;
  const web = Object.fromEntries(['undo','redo','cut','copy','paste','delete','selectAll']
    .map(name => [name,()=>calls.push(name)]));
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
