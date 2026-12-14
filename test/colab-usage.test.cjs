'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {settings,reserve,status}=require('../src/colab-usage.cjs');
const now=new Date(2026,11,9,12).getTime();
const fixture=()=>({db:{prefs:{threshold:80}},extensions:{sessions:new Map()},save(){}});
test('Colab counts notebook attempts across chats, never infers a CCU balance from calls',()=>{
  const h=fixture();
  assert.equal(status(h,now).used,null);
  settings(h.db,{allowance:null,remaining:null,limit:2},now);
  reserve(h,'open_colab_browser_connection',now);
  assert.equal(status(h,now).connections,1);
  assert.equal(status(h,now).calls,0);
  reserve(h,'list_cells',now);
  reserve(h,'list_cells',now);
  assert.throws(()=>reserve(h,'another_call',now),/daily tool cap/);
  const s=status(h,now);
  assert.equal(s.calls,2);
  assert.equal(s.ratio,100);
  assert.equal(s.remaining,null);
  assert.equal(s.warning,true);
  assert.equal(s.capped,true);
  assert.equal(status(h,now+86400000).calls,0);
  reserve(h,'list_cells',now+86400000);
  assert.equal(status(h,now+86400000).calls,1);
});
test('Manual Colab usage remains dated and distinct from the daily guard',()=>{
  const h=fixture();
  const cfg={allowance:1000,remaining:125.5,limit:null};
  settings(h.db,cfg,now);
  assert.equal(status(h,now).warning,true);
  assert.equal(status(h,now).ratio,null);
  assert.equal(status(h,now).stale,false);
  const later=now+86400000;
  settings(h.db,{...cfg,limit:3},later);
  assert.equal(status(h,later).stale,true);
  assert.equal(status(h,later).remaining,125.5);
  settings(h.db,{...cfg,confirmReading:true},later);
  assert.equal(status(h,later).stale,false);
  settings(h.db,{...cfg,remaining:0},later);
  assert.equal(status(h,later).used,100);
  settings(h.db,{...cfg,remaining:null},later);
  assert.equal(status(h,later).observedAt,null);
  for(const err of [{limit:0},{limit:1.2},{allowance:0},{remaining:-2},{limit:NaN},{remaining:Infinity},{limit:'8'}]){
    assert.throws(()=>settings(h.db,{...cfg,...err},now));
  }
});
test('Unsaved Colab reservation prevents invocation and rolls back only its own counter',()=>{
  const h=fixture();
  h.save=()=>{throw Error('disk offline');};
  assert.throws(()=>reserve(h,'list_cells',now),/disk offline/);
  assert.equal(status(h,now).calls,0);
  h.lock=true;
  assert.throws(()=>reserve(h,'list_cells',now),/saving another change/);
  assert.equal(h.db.colab,undefined);
});
