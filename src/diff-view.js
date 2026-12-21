'use strict';
// Diff layout for Review and undo (0.65). hunkLines() numbers each line of a
// unified hunk; sideBySide() pairs them into old and new columns, with a run
// of removed lines matched line by line against the added lines that follow;
// changedSpan() finds the changed middle of a matched pair so only that part is
// marked. Loaded as a renderer script and by require() in tests.
const diffRows=(()=>{
  // Each line knows its number in the old or new file, so comments can name it.
  function hunkLines(h){
    const rows=String(h||'').replace(/\n$/,'').split('\n');
    const m=/^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(rows[0]||'');
    let old=m?Number(m[1]):0,now=m?Number(m[2]):0;
    return rows.map((text,k)=>{
      if(!k)return {text,kind:'hunkhead'};
      if(text[0]==='+')return {text,kind:'add',line:now++};
      if(text[0]==='-')return {text,kind:'del',line:old++,old:true};
      if(text[0]==='\\')return {text,kind:'hunkhead'};
      return {text,kind:'',line:now++,oldLine:old++};
    });
  }

  // Rows of {left, right} cells ({row, k} or null), or {head} for a hunk header or "\ No newline".
  function sideBySide(rows){
    const out=[];
    let dels=[],adds=[];
    const flush=()=>{
      for(let i=0;i<Math.max(dels.length,adds.length);i++)out.push({left:dels[i]||null,right:adds[i]||null});
      dels=[];adds=[];
    };
    rows.forEach((row,k)=>{
      if(row.kind==='del'){if(adds.length)flush();dels.push({row,k});return;}
      if(row.kind==='add'){adds.push({row,k});return;}
      flush();
      if(row.kind==='hunkhead')out.push({head:{row,k}});
      else out.push({left:{row,k},right:{row,k}});
    });
    flush();
    return out;
  }

  // The changed middle of two similar lines, as [start, end) in each, or null
  // when the lines share too little for a partial mark to help.
  function changedSpan(a,b){
    a=String(a);b=String(b);
    if(a===b||a.length>2000||b.length>2000)return null;
    let pre=0;
    const most=Math.min(a.length,b.length);
    while(pre<most&&a[pre]===b[pre])pre++;
    let post=0;
    while(post<most-pre&&a[a.length-1-post]===b[b.length-1-post])post++;
    // Keep whole surrogate pairs together.
    const low=c=>/[\uDC00-\uDFFF]/.test(c||'');
    while(pre>0&&low(a[pre]))pre--;
    while(post>0&&low(a[a.length-post]))post--;
    const shared=pre+post;
    if(shared<3||shared*2<Math.min(a.length,b.length))return null;
    return {a:[pre,a.length-post],b:[pre,b.length-post]};
  }

  const api={hunkLines,sideBySide,changedSpan};
  if(typeof module==='object'&&module.exports)module.exports=api;
  return api;
})();
