'use strict';
// One Inbox: approvals waiting, background replies, failed checks,
// comparisons ready to review and updates, newest first after approvals.
const inboxUI=(()=>{
  const words={approval:'Needs your approval',compare:'Comparison ready to review',failed:'Did not finish',check:'Check failed',reply:'New reply',update:'Update available'};
  const icons={approval:'shield',compare:'compare',failed:'close',check:'close',reply:'chat',update:'sync'};
  function row(i){
    const who=i.kind==='compare'?i.ids.map(metalabel).join(', '):i.kind==='update'?'Nyquest Maxwell':metalabel(i.id);
    const action=i.kind==='compare'?btn('compare','eye','Review','outline','',i.group):i.kind==='update'?btn('updates','sync','Update','outline'):
      btn('open',i.kind==='approval'?'shield':'chat',i.kind==='approval'?'Review':'Open','outline','',i.uuid);
    return '<div class="inboxRow'+(['failed','check','approval'].includes(i.kind)?' warn':'')+'">'+icon(icons[i.kind])+
      '<span><b class="ell">'+esc(i.title)+'</b><small>'+esc(who)+' · '+words[i.kind]+'</small></span>'+action+'</div>';
  }
  async function open(){
    const {items}=await call('inbox');
    const replies=items.some(i=>['reply','failed','check'].includes(i.kind));
    modal('Inbox'+(items.length?' · '+items.length:''),items.length?'<div class="inboxList" id="inboxList">'+items.map(row).join('')+'</div>':
      '<p>Nothing needs you right now. Approvals, replies that finish in other chats, failed checks and comparisons appear here.</p>',
      (replies?btn('inboxRead','check','Mark all read','outline'):'')+btn('dismiss','','Close','primary'));
  }
  // Keep the badge and an open Inbox current as replies finish.
  function finished(){
    badge();
    if(dlg.open&&$('#inboxList'))open().catch(()=>{});
  }
  function badge(){
    const b=$('#nav [data-do="inbox"]');
    if(!b)return;
    const n=state.inbox||0;
    b.classList.toggle('selected',!!n);
    let s=b.querySelector('#inboxBadge');
    if(!n){s?.remove();return;}
    if(!s){s=document.createElement('small');s.id='inboxBadge';b.append(s);}
    s.textContent=n;
  }
  return {open,finished,badge};
})();
