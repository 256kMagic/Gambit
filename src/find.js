'use strict';
// Find in chat (0.89): Ctrl + F opens a bar over the conversation. Matches are
// highlighted in place (CSS Custom Highlight API, so the page is not rewritten),
// Enter goes to the next one, Shift + Enter to the previous one, Escape closes.
// Folded sections (thinking, tool calls) that hold the current match are opened.
const findBar=(()=>{
  const MAX=2000;
  let ranges=[], at=-1, query='', observer=null, timer=0;
  const bar=()=>document.getElementById('findBar');
  const stream=()=>document.getElementById('stream');
  const supported=()=>typeof CSS!=='undefined'&&CSS.highlights&&typeof Highlight!=='undefined';
  function clear(){
    if(supported()){CSS.highlights.delete('maxwell-find');CSS.highlights.delete('maxwell-find-current');}
    ranges=[];at=-1;
  }
  // Text nodes inside the conversation, skipping buttons and hidden helpers.
  function search(keep){
    const root=stream();
    const previous=keep&&ranges[at]?ranges[at].startContainer:null;
    clear();
    if(!root||!query)return status();
    const needle=query.toLowerCase();
    const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT,{acceptNode(n){
      const p=n.parentElement;
      if(!p||p.closest('button,script,style,.sr-only,[aria-hidden="true"]'))return NodeFilter.FILTER_REJECT;
      return n.nodeValue.length>=needle.length?NodeFilter.FILTER_ACCEPT:NodeFilter.FILTER_SKIP;
    }});
    for(let n=walker.nextNode();n&&ranges.length<MAX;n=walker.nextNode()){
      const hay=n.nodeValue.toLowerCase();
      for(let i=hay.indexOf(needle);i>=0&&ranges.length<MAX;i=hay.indexOf(needle,i+needle.length)){
        const r=document.createRange();r.setStart(n,i);r.setEnd(n,i+needle.length);ranges.push(r);
      }
    }
    if(ranges.length){
      at=previous?Math.max(0,ranges.findIndex(r=>r.startContainer===previous)):0;
      if(at<0)at=0;
    }
    paint(!keep);
  }
  function paint(scroll){
    if(supported()){
      CSS.highlights.set('maxwell-find',new Highlight(...ranges.filter((_,i)=>i!==at)));
      if(ranges[at])CSS.highlights.set('maxwell-find-current',new Highlight(ranges[at]));
      else CSS.highlights.delete('maxwell-find-current');
    }
    const r=ranges[at];
    if(r&&scroll){
      // Open folded sections around the match so it can be seen.
      for(let d=r.startContainer.parentElement?.closest('details:not([open])');d;d=d.parentElement?.closest('details:not([open])'))d.open=true;
      const el=r.startContainer.parentElement;
      el?.scrollIntoView({block:'center'});
    }
    status();
  }
  function status(){
    const s=document.getElementById('findCount');
    if(!s)return;
    s.textContent=!query?'':!ranges.length?'No matches':(at+1)+' of '+ranges.length+(ranges.length>=MAX?'+':'');
    bar()?.classList.toggle('none',!!query&&!ranges.length);
  }
  function step(direction){
    if(!ranges.length)return search(false);
    at=(at+direction+ranges.length)%ranges.length;
    paint(true);
  }
  function open(){
    let b=bar();
    if(!b){
      b=document.createElement('div');
      b.id='findBar';b.setAttribute('role','search');b.setAttribute('aria-label','Find in this chat');
      b.innerHTML='<input id="findInput" type="search" placeholder="Find in this chat" aria-label="Find in this chat" spellcheck="false">'+
        '<span id="findCount" aria-live="polite"></span>'+
        '<button type="button" data-find="-1" class="mini" title="Previous match (Shift + Enter)" aria-label="Previous match">'+icon('up',14)+'</button>'+
        '<button type="button" data-find="1" class="mini flip" title="Next match (Enter)" aria-label="Next match">'+icon('up',14)+'</button>'+
        '<button type="button" data-find="close" class="mini" title="Close (Escape)" aria-label="Close find">'+icon('close',14)+'</button>';
      document.querySelector('main').append(b);
      const input=b.querySelector('input');
      input.addEventListener('input',()=>{query=input.value;clearTimeout(timer);timer=setTimeout(()=>search(false),query.length<3?150:40);});
      input.addEventListener('keydown',e=>{
        if(e.key==='Enter'){e.preventDefault();step(e.shiftKey?-1:1);}
        else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();}
      });
      b.addEventListener('click',e=>{
        const t=e.target.closest('[data-find]');
        if(!t)return;
        if(t.dataset.find==='close')return close();
        step(Number(t.dataset.find));
      });
      // New text in the conversation (a streaming reply, another chat) re-runs the search.
      observer=new MutationObserver(()=>{if(query){clearTimeout(timer);timer=setTimeout(()=>search(true),250);}});
      if(stream())observer.observe(stream(),{childList:true,subtree:true,characterData:true});
    }
    // Just under the chat tabs, over the top of the conversation.
    if(stream())b.style.top=(stream().offsetTop+8)+'px';
    const input=b.querySelector('input');
    const picked=String(window.getSelection?.()||'').trim();
    if(picked&&picked.length<=200&&!picked.includes('\n')){input.value=picked;query=picked;}
    input.focus();input.select();
    if(query)search(false);
  }
  function close(){
    clearTimeout(timer);
    observer?.disconnect();observer=null;
    bar()?.remove();
    query='';clear();
    box?.focus?.();
  }
  const isOpen=()=>!!bar();
  return {open,close,isOpen,step,search:(q)=>{if(!bar())open();const i=document.getElementById('findInput');i.value=q;query=q;search(false);return ranges.length;},count:()=>ranges.length};
})();
