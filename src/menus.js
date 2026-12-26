'use strict';
// Right-click menus (0.85). What each right-click offers, as plain data:
// spec(ctx, env) returns items {key,label} / {label,submenu} / {type:'separator'}
// for the main process to show (context-menu.cjs showMenu), which returns the
// chosen key. ui.js gathers ctx from the clicked element and carries out the key.
//   ctx.kind  turn     a message or reply (index, part 'question'|'answer'|'stream',
//                      plus code, link, path and selected when under the pointer)
//             chat     a chat in the tabs or the Chats list (uuid, tab, current, starred, running);
//                      Attach to this chat adds another chat's transcript to the open one
//             assistant  an assistant in the Assistants list (id)
//             file     a file snapshot chip (uuid)
//             notice / text   copy only
//   env       {assistants:[{id,label}], current, busy}
// ✦ items are what a single-assistant app cannot do: ask, retry or compare with another assistant.
const menus=(()=>{
  const sep={type:'separator'};
  // Every ready assistant, the chat's own first.
  const pick=(prefix,env,skipCurrent)=>(env.assistants||[])
    .filter(a=>!(skipCurrent&&a.id===env.current))
    .sort((a,b)=>(b.id===env.current)-(a.id===env.current))
    .map(a=>({key:prefix+':'+a.id,label:a.label+(a.id===env.current?' (this chat)':'')}));
  const sub=(label,items)=>items.length?[{label,submenu:items}]:[];
  const short=(text,n=40)=>{const t=String(text||'').replace(/\s+/g,' ').trim();return t.length>n?t.slice(0,n-1)+'…':t;};

  function turn(ctx,env){
    const items=[],answer=ctx.part==='answer',done=ctx.part!=='stream',sel=ctx.selected;
    if(sel){
      items.push({key:'copy:selection',label:'Copy'},{key:'quote:selection',label:'Quote in message'},
        ...sub('Explain with',pick('explain',env)),...sub('Check with',pick('verify',env)),
        {key:'search:selection',label:'Search the web for “'+short(sel,28)+'”'},
        {key:'notes:selection',label:'Add to pinned notes'},{key:'memory:selection',label:'Remember for project'},sep);
    }
    if(ctx.code){
      items.push({key:'copy:code',label:'Copy code'},{key:'save:code',label:'Save code as file…'},
        {key:'explain:code',label:'Explain this code'},...sub('Review code with',pick('review',env)),sep);
    }
    if(ctx.link){
      items.push({key:'link:open',label:'Open link'},{key:'link:browser',label:'Open in default browser'},
        {key:'copy:link',label:'Copy link address'},sep);
    }
    if(ctx.path){
      items.push({key:'path:show',label:'Show in File Explorer'},{key:'copy:path',label:'Copy path'},sep);
    }
    if(answer||ctx.part==='stream'){
      items.push({key:'copy:reply',label:'Copy reply'},{key:'copy:plain',label:'Copy as plain text'});
      if(done){
        items.push({key:'quote:reply',label:'Quote in message'},sep,
          ...sub('Ask another assistant about this',pick('ask',env,true)),
          ...sub('Retry with',pick('retry',env)),
          {key:'compare',label:'Compare assistants on this question',enabled:!env.busy},
          {key:'branch',label:'Branch from here'},sep,
          {key:'pin',label:'Pin to notes'},{key:'memory:reply',label:'Remember for project'},
          {key:'save:reply',label:'Save reply as file…'});
      }
      items.push({key:'speak',label:env.speaking?'Stop reading aloud':'Read aloud'});
    }else if(ctx.part==='question'){
      items.push({key:'copy:message',label:'Copy message'},{key:'edit',label:'Edit and send again'},
        ...sub('Send again to',pick('retry',env)),{key:'compare',label:'Compare assistants on this question',enabled:!env.busy},
        {key:'prompt:save',label:'Save as a prompt…'});
    }
    return items;
  }
  function chat(ctx,env){
    return [
      ...(ctx.current?[]:[{key:'chat:open',label:'Open'}]),
      ...(ctx.current?[]:[{key:'chat:attach',label:'Attach to this chat'}]),
      {key:'chat:rename',label:'Rename…'},
      {key:'chat:star',label:ctx.starred?'Unstar':'Star'},
      ...sub('Continue with',pick('continue',env,!!ctx.current)),
      {key:'chat:export',label:'Export as Markdown…'},
      ...(ctx.tab?[sep,{key:'chat:close',label:'Close tab',enabled:!ctx.running},{key:'chat:closeOthers',label:'Close other tabs'}]:[]),
      sep,{key:'chat:archive',label:ctx.archived?'Unarchive':'Archive'},{key:'chat:select',label:'Select chats…'},{key:'chat:delete',label:'Delete…',enabled:!ctx.running}
    ];
  }
  function assistant(ctx,env){
    const mine=ctx.id===env.current;
    return [
      {key:'agent:new',label:'New chat with this assistant'},
      ...(mine?[]:[{key:'agent:switch',label:'Switch this chat to it',enabled:!env.busy}]),
      ...(ctx.cli?[{key:'agent:terminal',label:'Open its terminal'},{key:'agent:options',label:'Assistant options…',enabled:mine}]:[]),
      {key:'agent:abilities',label:'What it can do here'},
      {key:'agent:tools',label:'Browse its tools'},sep,
      {key:'agent:connection',label:'Connection and sign-in…'},{key:'agent:usage',label:'Usage'}
    ];
  }
  function spec(ctx,env={}){
    if(!ctx)return [];
    switch(ctx.kind){
      case 'turn':return turn(ctx,env);
      case 'chat':return chat(ctx,env);
      case 'assistant':return assistant(ctx,env);
      case 'file':return [{key:'file:refresh',label:'Refresh from disk',enabled:!!ctx.live},{key:'file:remove',label:'Remove from chat'}];
      case 'notice':return [{key:'copy:notice',label:'Copy notice'}];
      case 'text':return [{key:'copy:text',label:'Copy text'},...(ctx.path?[{key:'path:show',label:'Show in File Explorer'}]:[])];
    }
    return [];
  }
  // Keys are prefix:value; value may be an assistant id.
  const parse=key=>{const i=String(key||'').indexOf(':');return i<0?[key,'']:[key.slice(0,i),key.slice(i+1)];};
  // A Windows path in a reply: C:\..., \\server\share\..., quoted or in backticks.
  const windowsPath=text=>{
    const t=String(text||'').trim().replace(/^["'`]|["'`]$/g,'');
    return /^(?:[A-Za-z]:\\|\\\\[^\\\s]+\\)[^<>"|?*\r\n]*$/.test(t)&&t.length<=400?t:'';
  };
  // What to ask another assistant. The quote stays short: the assistant gets the chat anyway.
  const quote=(text,n=1500)=>{const t=String(text||'').trim();return (t.length>n?t.slice(0,n)+'…':t).split('\n').map(l=>'> '+l).join('\n');};
  const prompts={
    ask:(label,text)=>'About this reply from '+label+':\n\n'+quote(text)+'\n\nDo you agree? Point out anything wrong or missing, and say what you would do differently.',
    explain:text=>'Explain this:\n\n'+quote(text,4000),
    verify:text=>'Check this for mistakes. Say what is correct, what is wrong and how you know:\n\n'+quote(text,4000),
    explainCode:code=>'Explain what this code does, step by step, and point out any problems:\n\n```\n'+code.slice(0,12000)+'\n```',
    review:code=>'Review this code for bugs, security problems and clearer ways to write it:\n\n```\n'+code.slice(0,12000)+'\n```'
  };
  return {spec,parse,windowsPath,quote,prompts,short};
})();
if(typeof module!=='undefined')module.exports=menus;
