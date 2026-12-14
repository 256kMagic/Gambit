'use strict';
// A fixed set of account landing pages. Only explicit, canonical project
// links can be saved. Never request conversation bodies or account tokens.
const services=[
  {id:'chatgpt',site:'chatgpt',start:'https://chatgpt.com/',rules:[
    ['chatgpt.com',/^\/g\/g-p-[a-zA-Z0-9_-]{6,200}\/project$/],
    ['chatgpt.com',/^\/(?:projects?|workspace\/projects?)\/[a-zA-Z0-9_-]{8,100}$/]
  ]},
  {id:'claudeWeb',site:'claude',start:'https://claude.ai/projects',rules:[
    ['claude.ai',/^\/(?:projects?|work\/projects?)\/[a-zA-Z0-9_-]{8,100}$/]
  ]},
  {id:'nyquestWeb',site:'nyquest',start:'https://app.nyquest.ai/dashboard',rules:[
    ['app.nyquest.ai',/^\/(?:dashboard\/)?projects?\/[a-zA-Z0-9_-]{5,120}$/]
  ]},
  {id:'google',site:'google',existingOnly:true,route:'',home:/^\/(?:u\/\d+\/)?app\/?$/,rules:[
    ['gemini.google.com',/^\/(?:u\/\d+\/)?(?:app\/)?(?:notebooks?|projects?)\/[a-zA-Z0-9_-]{6,120}$/]
  ]},
  {id:'flow',site:'google',start:'https://flow.google.com/',rules:[
    ['flow.google.com',/^\/(?:u\/\d+\/)?(?:projects?|app\/project)\/[a-zA-Z0-9_-]{6,120}$/],
    ['labs.google',/^\/fx\/(?:[a-z-]{2,8}\/)?tools\/flow\/project\/[a-zA-Z0-9_-]{6,120}$/]
  ]},
  // Never launch a notebook workspace for discovery. Gemini's regular
  // sidebar also lists notebooks. Read the Notebook home only if open.
  {id:'notebook',site:'google',existingOnly:true,route:'notebook',home:/^\/(?:u\/\d+\/?)?$/,rules:[
    ['notebook.google.com',/^\/(?:u\/\d+\/)?notebook\/[a-zA-Z0-9_-]{6,120}$/],
    ['notebooklm.google.com',/^\/(?:u\/\d+\/)?notebook\/[a-zA-Z0-9_-]{6,120}$/]
  ]}
];
function target(id,value){
  const service=services.find(s=>s.id===id);
  if(!service||typeof value!=='string'||value.length>2048||/[\s\\\u0000-\u001f]/.test(value))return;
  try{
    const u=new URL(value);
    if(u.protocol!=='https:'||u.username||u.password||u.port)return;
    const pathname=u.pathname.replace(/\/$/,'');
    if(!service.rules.some(([host,re])=>host===u.hostname&&re.test(pathname)))return;
    // Only retain stable project paths, never tracking parameters or fragments.
    return {id:service.site,url:u.origin+pathname};
  }catch{}
}
function title(s){
  if(typeof s!=='string')return '';
  const value=s.trim().split(/[\n\r]/)[0].replace(/[\p{Cc}\p{Cf}]/gu,'').replace(/\s+/g,' ').trim();
  return /^(?:create|new|join|open|add)\s+(?:a )?(?:project|notebook)$/i.test(value)?'':value.slice(0,128).toWellFormed();
}
// Runs in an isolated world in a sandboxed view. Never read text
// outside project anchors, traverse into a project, click, or submit anything.
function pageIndex(){
  const visible=el=>!!(el.getClientRects().length&&!el.closest('[hidden],[aria-hidden="true"]'));
  const found=[];
  for(const a of document.querySelectorAll('a[href]')){
    if(found.length>=500)break;
    if(!visible(a)||!/(?:\/project(?:s)?(?:\/|$)|\/notebook(?:s)?\/)/i.test(a.pathname))continue;
    if(a.closest('article,[data-message-id],[contenteditable="true"]'))continue;
    found.push({name:(a.innerText||a.getAttribute('aria-label')||a.title||'').trim().slice(0,180),url:a.href.slice(0,2048)});
  }
  const login=Array.from(document.querySelectorAll('a[href*="login" i],a[href*="signin" i],a[href*="accounts.google.com/ServiceLogin"],button[data-testid*="login"],button[aria-label="Sign in" i],input[type="password"]')).some(visible);
  const account=Array.from(document.querySelectorAll('a[href*="/SignOut"],[data-testid*="profile"],[data-testid*="account"],[aria-label*="Google Account"],[data-testid="user-menu-button"],[aria-label="Account menu" i]')).some(visible);
  return {found,login,account};
}
const script='('+pageIndex.toString()+')()';
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function scan(service,open,timeout=18000){
  const id=service.id, rows=new Map();
  let panel,stopped=false,timer;
  const done=status=>({id,status,rows:[...rows.values()]});
  async function run(){
    panel=open(service);
    if(!panel)return done(service.existingOnly?'open-tab':'unavailable');
    const {web}=panel;
    // Some signed-in sites replace the initial document with a dashboard.
    // Look at its committed origin again after each navigation.
    if(!service.existingOnly){
      try{await web.loadURL(service.start);}
      catch(error){if(error.code!=='ERR_ABORTED')throw error;}
    }
    let stable=0,previous=0,account=false;
    for(let i=0;i<26&&!stopped;i++){
      if(web.isDestroyed())break;
      if(web.isLoadingMainFrame?.()){await pause(300);continue;}
      const page=new URL(web.getURL());
      if(page.protocol!=='https:'||page.username||page.password||page.port||!service.rules.some(([h])=>h===page.hostname)||
        /\/(?:auth|login|signin|sign-in)(?:\/|$)/.test(page.pathname))return done('sign-in');
      if(service.existingOnly&&!service.home.test(page.pathname))return done('open-tab');
      let result;
      try{result=await web.executeJavaScriptInIsolatedWorld(1006,[{code:script}]);}
      catch(error){
        if(web.isDestroyed()||(!web.isLoadingMainFrame?.()&&web.getURL()===page.href))throw error;
      }
      if(stopped||web.isDestroyed())return done('partial');
      if(!result||web.getURL()!==page.href){await pause(300);continue;}
      if(result.login&&!result.account)return done('sign-in');
      account||=!!result.account;
      for(const item of result.found){
        const url=target(id,item.url)?.url,name=title(item.name);
        if(url&&name)rows.set(url,{name,url});
      }
      stable=previous===rows.size?stable+1:0;previous=rows.size;
      if(rows.size&&stable>=5)return done(rows.size>=500?'partial':'indexed');
      await pause(400);
    }
    return done(rows.size?'partial':account?'empty':'unavailable');
  }
  try{
    return await Promise.race([run(),new Promise(resolve=>{
      timer=setTimeout(()=>resolve(done(rows.size?'partial':'unavailable')),timeout);
    })]);
  }catch{return done(rows.size?'partial':'unavailable');}
  finally{
    stopped=true;clearTimeout(timer);
    try{if(!service.existingOnly)panel?.close();}catch{}
  }
}
async function discoverPages(open){
  return Promise.all(services.map(service=>scan(service,open)));
}
module.exports={services,target,title,discoverPages,scan};
