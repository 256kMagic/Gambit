'use strict';
// Fuzzy ranking for Ctrl+K and message search (0.49). MiniSearch (vendored,
// MIT) finds prefixes ("sett" → Settings), typos ("spendng" → Spending) and
// ranks by relevance. Plain substring matches that MiniSearch misses ("ctor"
// in "vector") still count and follow its results, so nothing found before
// 0.49 goes missing. Indexes live in memory only and are never saved.
// Loaded as a renderer script (MiniSearch is a global there) and by require()
// in the main process and in tests.
const fuzzy=(()=>{
  const Mini=typeof MiniSearch==='function'?MiniSearch:require('../vendor/minisearch.js');
  // One edit for words of 4 to 7 letters, two from 8. Shorter words match exactly or as a prefix.
  const typo=term=>term.length>=4?(term.length>=8?2:1):false;
  const OPTIONS={prefix:true,fuzzy:typo,maxFuzzy:2,combineWith:'AND'};
  const words=query=>String(query||'').toLowerCase().split(/\s+/).filter(Boolean);
  const text=(item,fields)=>fields.map(f=>String(item[f]??'')).join(' ').toLowerCase();

  // items: objects with the given text fields. Returns the matching items, best first.
  //   boost   extra weight for a field, e.g. {label:3}
  //   weight  (item, words) => multiplier for an item's score
  //   limit   most results to return (default 40)
  function rank(items,query,{fields=['label','words','group'],boost={label:3},weight,limit=40}={}){
    const list=words(query);
    if(!list.length)return [];
    const index=new Mini({fields,storeFields:[],extractField:(doc,field)=>field==='id'?doc.id:String(items[doc.id][field]??'')});
    index.addAll(items.map((_,id)=>({id})));
    const scored=index.search(list.join(' '),{...OPTIONS,boost})
      .map(hit=>[hit.score*(weight?weight(items[hit.id],list):1),hit.id])
      .sort((a,b)=>b[0]-a[0]||a[1]-b[1]);
    const seen=new Set(scored.map(([,id])=>id));
    const rest=items.flatMap((item,id)=>!seen.has(id)&&list.every(w=>text(item,fields).includes(w))?[id]:[]);
    return [...scored.map(([,id])=>id),...rest].slice(0,limit).map(id=>items[id]);
  }

  // A long-lived index whose documents are replaced in groups (one group per
  // chat), so a change to one chat re-indexes only that chat.
  function store(fields,boost){
    const index=new Mini({fields,storeFields:[],extractField:(doc,field)=>doc[field]});
    const groups=new Map();
    return {
      // Replaces a group's documents when its signature changes. Returns true if it did.
      put(group,signature,make){
        const old=groups.get(group);
        if(old?.signature===signature)return false;
        for(const id of old?.ids||[])index.discard(id);
        const docs=make();
        index.addAll(docs);
        groups.set(group,{signature,ids:docs.map(d=>d.id)});
        return true;
      },
      // Drops groups not in keep (chats that were deleted).
      keep(live){
        for(const [group,{ids}] of groups)if(!live.has(group)){for(const id of ids)index.discard(id);groups.delete(group);}
      },
      search:query=>words(query).length?index.search(words(query).join(' '),{...OPTIONS,boost}):[],
      get size(){return index.documentCount;}
    };
  }
  const api={rank,store,words,typo};
  if(typeof module==='object'&&module.exports)module.exports=api;
  return api;
})();
