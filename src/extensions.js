'use strict';

const extensionUI = (() => {
  const web=['chatgpt','claudeWeb','google','nyquestWeb'];
  const names={chatgpt:'ChatGPT',claudeWeb:'Claude web',google:'Gemini',nyquestWeb:'Nyquest web'};
  const title=id=>names[id]||metalabel(id);
  const mark=id=>logo(id.replace('Web',''),21);
  const tabNames={plugins:'Plugins',catalog:'Discover',marketplaces:'Sources',servers:'MCP servers',skills:'Skills',shared:'Shared MCP',chat:'Chat skills'};
  const verbs={'plugin.install':'Install','plugin.enable':'Enable','plugin.disable':'Disable','plugin.update':'Update','plugin.remove':'Uninstall',
    'market.add':'Add source','market.remove':'Remove','market.update':'Update','mcp.login':'Sign in','mcp.logout':'Sign out',
    'mcp.enable':'Enable','mcp.disable':'Disable','mcp.remove':'Remove','mcp.add':'Add server'};
  const groups={tools:'Tools',resources:'Resources',templates:'Templates',prompts:'Prompts'};
  const colabKey='gambit-colab',colabOpener='open_colab_browser_connection';
  const cloudTools=['get_cells','add_code_cell','run_code_cell'];
  const canPickCloud=s=>s.builtin&&s.colabReady&&!s.borrowed&&cloudTools.every(name=>s.items.tools.some(t=>t.name===name));
  const colabUsage=()=>btn('colabUsage','usage','Usage','outline');
  const examples=[
    {name:'OpenAI Docs',url:'https://developers.openai.com/mcp'},
    {name:'Microsoft Learn',url:'https://learn.microsoft.com/api/mcp'},
    {name:'Google Developer Knowledge',url:'https://developerknowledge.googleapis.com/mcp',auth:'x-goog-api-key'}
  ];
  const actionBtn=(op,name,arg='',cls='outline',ico='')=>btn('ext:'+op,ico,name,cls,'',arg);
  const label=(text,field)=>'<label>'+esc(text)+field+'</label>';
  const field=(key,placeholder='',value='',type='text')=>'<input id="ex'+key+'" type="'+type+'" spellcheck="false" autocomplete="off" placeholder="'+esc(placeholder)+'" value="'+esc(value)+'">';
  const area=(key,value='',rows=4)=>'<textarea id="ex'+key+'" spellcheck="false" rows="'+rows+'" autocomplete="off">'+esc(value)+'</textarea>';
  const val=key=>$('#ex'+key)?.value.trim()||'';
  const parse=(key,empty)=>{try{return JSON.parse(val(key)||empty);}catch{throw Error('Check the JSON in '+key+'.');}};
  const hint=text=>'<p class="extHint">'+esc(text)+'</p>';
  const empty=(heading,detail)=>'<div class="exEmpty">'+icon('box',28)+'<b>'+esc(heading)+'</b><p>'+esc(detail)+'</p></div>';
  const pill=(text,good=false)=>'<small class="exPill'+(good?' good':'')+'">'+esc(text)+'</small>';
  const head=(name,body='')=>'<div class="exHead"><h3>'+esc(name)+'</h3>'+body+'</div>';
  const line=(name,info,buttons,ico='box')=>'<div class="exRow"><span class="exMark">'+icon(ico,18)+'</span><div class="exName"><b>'+esc(name)+'</b><small>'+esc(info)+'</small></div><div class="exActions">'+buttons+'</div></div>';
  // Starter servers (0.66) come from src/mcp-presets.cjs once per window.
  let starters=null;
  let id,tab,uuid,data,rows=[],query='',page=0,server,group,item,editing,request,run=0,selected=[],cachedCatalog=false,shareSelection=false;
  const shareWith='Codex, Claude and Antigravity';
  const sharedBadge=s=>s.shared?'<small class="exShared">'+icon('branch',13)+esc(s.borrowed?'Shared by '+title(s.owner):'Shared with 3')+'</small>':'';
  const rpc=(action,extra={})=>call('extension',{id,uuid,action,...extra});
  const enabled=action=>data?.actions?.includes(action);
  const native=()=>agents.includes(id);
  const shortcut=(command,name)=>cliTools.some(t=>t.id===id&&t.command===command)?actionBtn('terminal',name,command,'link','terminal'):'';
  const modalOpen=()=>dlg.open&&dlg.classList.contains('exWindow');
  function nav(){
    const links=ids=>ids.map(p=>actionBtn('provider',mark(p)+esc(title(p)),p,p===id?'selected':'')).join('');
    return '<nav class="exNav"><div class="eyebrow">Assistants</div>'+links(all)+'<div class="eyebrow">In the browser</div>'+links(web)+'</nav>';
  }
  function frame(content,foot='',tabs=true){
    const available=web.includes(id)?[]:native()?Object.keys(tabNames).filter(k=>id!=='antigravity'||!['catalog','marketplaces'].includes(k)):['shared','chat'];
    const bar=tabs&&available.length>1?'<div class="exTabs">'+available.map(k=>actionBtn('tab',tabNames[k],k,k===tab?'selected':'')).join('')+'</div>':'';
    modal('Plugins &amp; MCP','<div class="exShell">'+nav()+'<section class="exMain"><div class="exTop">'+mark(id)+'<strong>'+esc(title(id))+'</strong>'+
      (id===state.chat.id?pill('Current assistant',true):'')+'<span class="grow"></span>'+(!web.includes(id)&&tabs?actionBtn('test','Test in chat','','outline','check')+actionBtn('reload','Refresh','','link','sync'):'')+
      '</div>'+bar+'<div class="exPane">'+content+'</div></section></div>',foot,true);
    dlg.classList.add('exWindow');
  }
  async function sync(){
    const view=await call('view');
    if(view.chat.uuid===state.chat.uuid){
      state.mcp=view.mcp;
      state.colab=view.colab;
      composer();inspector();
    }
  }
  async function colab(){
    const token=++run;
    id=state.chat.id;uuid=state.chat.uuid;tab='shared';
    data=null;server=null;item=null;rows=[];cachedCatalog=false;resetSearch();
    const back=actionBtn('tab','Back to servers','shared');
    frame(empty('Google Colab','Checking your notebook connection…'),back,false);
    try{
      const result=await rpc('list');
      if(token!==run||!modalOpen())return;
      rows=data=result;
      const index=rows.findIndex(r=>r.key===colabKey&&r.builtin);
      if(index<0)return frame(empty('Google Colab is unavailable','This copy of Maxwell is missing the Colab server. Check the installation and try again.'),
        back+actionBtn('colab','Check again','','outline','sync'),false);
      if(rows[index].otherProject)return frame(head('Google Colab',colabUsage())+colabUI.summary()+
        line('Connected in another project','Disconnect the local server to switch projects. This leaves the hosted runtime running in Colab.',
          actionBtn('disconnect','Disconnect other project',index),'plug'),back,false);
      if(!rows[index].connected)return frame(head('Google Colab',colabUsage())+colabUI.summary()+
        '<p>'+(state.colab.project.linked?'Maxwell will request your saved Drive notebook. Check its name and account in Colab before using tools.':'Use a scratchpad or link a Drive notebook to this project.')+'</p>'+
        line('Connect the local server','Review the program before it starts on this PC.',actionBtn('connect','Connect',index,'primary','plug'),'plug')+
        line('Open Colab','Choose your Google account and approve the connection in your default browser.','','globe')+
        line('Choose tools','Select the notebook tools you need, then choose Use in chat. Maxwell asks before every call.','','check')+
        hint('For Ultra compute units, use a hosted runtime in Colab. Google Cloud runtimes are billed separately.'),back,false);
      const s=await rpc('inspect',{key:colabKey});
      await sync();
      if(token===run&&modalOpen())explore(s);
    }catch{
      if(token===run&&modalOpen())frame(empty('Colab needs a connection','Check the Colab tab. If the session expired, disconnect the server under Shared MCP and connect again.'),
        back+actionBtn('colab','Check again','','outline','sync'),false);
    }
  }
  function colabPanel(s){
    if(s.colabReady)return '<div id="exColabReady">'+head('Notebook connected',pill('Ready',true))+
      '<p>Verify the notebook and account in Colab. Keep the tab open and choose a hosted runtime for Ultra. Running code can spend compute units.</p>'+
      (canPickCloud(s)&&group==='tools'?line('Read, add and run code','Selects three tools for review. Choose Use in chat to attach them.',
        actionBtn('pickCloud','Select cloud tools','','outline','check'),'code'):'')+'</div>';
    if(!s.items.tools.some(t=>t.name===colabOpener))return hint('The notebook connection expired. Go back to Shared MCP, disconnect the server and connect again.');
    return line('Connect a notebook','Approve the connection in your default browser within about a minute. Leave the Colab tab open.',
      actionBtn('openColab','Open Colab','','primary','external'),'globe')+
      '<p>To ask '+esc(title(id))+' to open Colab instead, select the connection tool below and choose <b>Use in chat</b>. After approval, enter <b>/colab</b> to choose notebook tools.</p>';
  }
  async function openColab(s){
    if(!s?.colab||!s.connected||s.borrowed||s.colabReady||s.catalogDirty)throw Error('Review the current notebook connection in /colab.');
    const token=++run;
    frame('<div class="exEmpty" id="exColabWaiting" role="status">'+icon('globe',28)+
      '<b>Waiting for Google Colab</b><p>Review the tool request, then approve the connection in your default browser within about a minute. Keep the Colab tab open. Your notebook tools will appear here.</p></div>',
      btn('extStop','stop','Stop','outline'),false);
    try{
      // The main process reviews the call and refreshes this same connection.
      // Only the inspected catalog can establish readiness. Never display the handshake.
      await rpc('execute',{key:s.key,group:'tools',item:colabOpener,args:{}});
      if(token!==run||!modalOpen())return;
      const fresh=await rpc('inspect',{key:s.key});
      if(token!==run||!modalOpen())return;
      explore(fresh);
      if(!fresh.colabReady)say('Colab did not confirm the connection. Check the browser tab and try Open Colab again.');
    }catch(e){
      if(token!==run||!modalOpen())return;
      const cancelled=/cancel|abort/i.test(e.message);
      const limit=/budget|limit|cap reached/i.test(e.message);
      frame(head('Google Colab',colabUsage())+empty(cancelled?'Connection cancelled':limit?'Usage limit reached':'Check your notebook connection',
        cancelled?'You can open Colab when you are ready.':limit?'Review your Colab usage before connecting.':
          'Check the Colab tab. If your session expired, disconnect the server under Shared MCP and connect again.'),
        actionBtn('tab','Back to servers','shared')+(s.builtin&&state.chat.id===id?actionBtn('colab','Check connection','','outline','sync'):''),false);
    }finally{await sync();}
  }
  function browserPage(){
    const links={
      chatgpt:[['plugins','Plugin directory','Browse plugins and manage custom MCP connections where your account permits.'],['gpts','Explore GPTs','Open custom GPTs in your signed-in account.']],
      claudeWeb:[['directory','Connector directory','Browse integrations for Claude.'],['customize','Customize','Manage connectors, skills and account tools.'],['skills','Skills','Review skills for Claude web.']],
      google:[['','Connected apps','Open Gemini, then choose Settings and Connected Apps to manage Google and custom apps.']],
      nyquestWeb:[['providers','Providers','Manage providers on the Nyquest dashboard.'],['settings','Account settings','Configure your Nyquest workspace. For MCP tools in Maxwell, select Nyquest under Assistants.']]
    };
    frame(head('Account integrations')+'<p>These pages open inside Maxwell. Availability and permissions follow the signed-in account. Web sessions and chat connections are separate.</p>'+
      links[id].map(([route,name,desc])=>line(name,desc,actionBtn('web','Open',route,'outline','arrow'),'globe')).join(''),'',false);
  }
  function show(){
    if(tab==='shared')return shared();
    if(tab==='chat'){
      rows=data;
      return frame(head('Chat skills')+'<p>These Maxwell skills work with every chat assistant. Review one and attach it to your next message. Your draft stays in place.</p>'+
        rows.map((r,i)=>line(r.title,'Maxwell · One message',actionBtn('useSkill','Use in chat',i,'outline','chat'),'book')).join(''));
    }
    rows=data[tab]||[];
    const actions=tab==='catalog'&&id==='codex'?actionBtn('online','Check online','','outline','sync'):
      tab==='plugins'?actionBtn('form','Install by name','plugin.install','primary','plus'):
      tab==='marketplaces'?actionBtn('form','Add source','market.add','primary','plus'):
      tab==='servers'?actionBtn('form','Add server','mcp.add','primary','plus'):'';
    const menu=tab==='servers'?shortcut('/mcp','Manage MCP'):tab==='skills'?shortcut('/skills','Use skills'):
      shortcut(id==='codex'?'/plugins':'/plugin','Plugin manager');
    const note=tab==='catalog'?(data.localCatalog?'Showing cached marketplace entries. Check online for the latest availability and additional sources.':'Search available plugins from this provider’s sources.'):
      tab==='skills'?'Review a skill and use its instructions in your next chat message. Scripts and hooks stay with the provider.':
      tab==='servers'?'Connect supported servers directly to this conversation. Provider credentials stay with the provider. For a separate connection, choose Shared MCP.':
      tab==='marketplaces'?'Sources determine which plugins appear under Discover. Only add sources you trust.':
      'Use in chat opens the plugin’s available skills and MCP servers. Provider-only entries need the original app or its own runtime.';
    const detail=data.warnings.map(w=>hint(w)).join('')+(!data.available?empty('CLI unavailable','Install this provider and check Connections.'):
      head(tabNames[tab]+' · '+rows.length.toLocaleString(),actions)+'<p>'+esc(note)+(tab==='plugins'&&data.localPlugins?' Showing local Codex settings.':'')+'</p>'+
      '<div class="exNative">'+menu+shortcut('/hooks','Hooks')+(tab==='plugins'?shortcut('/reload-plugins','Reload plugins'):'')+
      actionBtn('terminal','Open terminal','','link','terminal')+'</div>'+search());
    frame(detail);
    renderRows();
  }
  function search(){return '<div class="exSearch">'+field('Search','Search by name, source or scope',query)+'<div id="exRows"></div></div>';}
  function renderRows(){
    const target=$('#exRows');
    if(!target)return;
    const list=rows.map((r,i)=>[r,i]).filter(([r])=>[r.name,r.plugin,r.scope,r.transport,r.description,r.uri,r.uriTemplate].join(' ').toLowerCase().includes(query.toLowerCase()));
    const count=Math.ceil(list.length/24);
    const pagination=count>1?'<div class="exPager">'+(page?actionBtn('page','Previous',page-1):'')+'<small>'+ (page+1)+' / '+count+'</small>'+
      (page<count-1?actionBtn('page','Next',page+1):'')+'</div>':'';
    const visible=list.slice(page*24,page*24+24);
    const html=server?.colabReady&&group==='tools'&&!server.borrowed?colabRows(visible):
      visible.map(([r,i])=>server?itemRow(r,i):providerRow(r,i)).join('');
    target.innerHTML=html+pagination||
      empty(query?'No matches':'Nothing listed',query?'Try a shorter search.':'You can still use the native manager for additional account and project items.');
  }
  function colabRows(list){
    const sections={'Read notebook':[],'Edit notebook':[],'Run code':[],'Other tools':[]};
    for(const [r,i] of list){
      const category=/^(?:run|execute|interrupt|restart|stop)/i.test(r.name)?'Run code':
        /^(?:add|create|insert|edit|delete|remove|write|set|update|replace|move|append|clear)/i.test(r.name)?'Edit notebook':
        /^(?:read|list|get|find|search|inspect|view)/i.test(r.name)?'Read notebook':'Other tools';
      sections[category].push(itemRow(r,i));
    }
    return Object.entries(sections).filter(([,items])=>items.length).map(([label,items])=>
      '<div class="eyebrow">'+esc(label)+'</div>'+items.join('')).join('');
  }
  function providerRow(r,i){
    const add=(op,visible=true)=>enabled(op)&&!r.readOnly&&visible?actionBtn('manage',verbs[op],op+'|'+i,op.endsWith('remove')?'danger':'outline'):'';
    const change=kind=>add(kind+'.enable',r.enabled!==true)+add(kind+'.disable',r.enabled!==false);
    const compatible=tab!=='plugins'||[...data.skills,...data.servers].some(x=>x.plugin===r.name&&x.enabled!==false);
    const use=['plugins','skills','servers'].includes(tab)&&r.enabled!==false?
      compatible?actionBtn(tab==='plugins'?'package':tab==='skills'?'useSkill':'server',tab==='servers'?'Connect in chat':'Use in chat',i,'outline','chat'):pill('Provider only'):'';
    const buttons=tab==='catalog'?add('plugin.install'):tab==='plugins'?change('plugin')+add('plugin.update')+add('plugin.remove'):
      tab==='marketplaces'?add('market.update')+add('market.remove'):tab==='servers'?change('mcp')+
      add('mcp.login',r.transport==='http'||r.transport==='sse')+add('mcp.logout',r.transport==='http'||r.transport==='sse')+add('mcp.remove'):'';
    const parts=r.name.split('@');
    return line(parts[0],[parts[1],r.plugin,r.version,r.transport,r.scope,r.readOnly?'Managed':''].filter(Boolean).join(' · '),
      (typeof r.enabled==='boolean'?pill(r.enabled?'Enabled':'Disabled',r.enabled):'')+use+buttons,tab==='servers'?'plug':tab==='skills'?'book':'box');
  }
  function shared(){
    rows=data;
    const intro=native()?'Choose Explore to select tools. Your selection stays private to this assistant unless you share it in this chat.':
      'Select tools for this assistant and conversation. The chosen model must support function calls.';
    const card=(r,i)=>{
      if(r.otherProject)return line(r.name,'This notebook belongs to another project. Disconnecting here leaves the runtime running in Colab.',
        actionBtn('disconnect','Disconnect other project',i),'plug');
      if(r.borrowed)return line(r.name,r.attached.length+' selected · Manage in '+title(r.owner)+' under Shared MCP',
        sharedBadge(r)+(r.connected?actionBtn('inspect','Explore',i):'')+actionBtn('stopSharing','Stop sharing',i),'plug');
      if(r.builtin){
        const status=!r.connected?'Built in · Ready to connect':r.catalogDirty?'Notebook tools changed · Review the updated list':
          r.colabReady?'Notebook connected · '+r.counts.tools+' tools · '+r.attached.length+' selected':'Server connected · Waiting for a notebook';
        return line(r.name,status,sharedBadge(r)+(r.connected?
          (!r.colabReady&&!r.catalogDirty?actionBtn('openColab','Open Colab',i,'primary','external'):'')+
          actionBtn('inspect',r.colabReady?'Explore tools':'Explore',i)+actionBtn('disconnect','Disconnect',i):
          actionBtn('connect','Connect',i,'outline','plug')),'globe');
      }
      return line(r.name,(r.transport==='http'?'HTTP':'Local')+' · '+r.target,
        sharedBadge(r)+(r.connected?pill(r.counts.tools+' tools · '+r.attached.length+' selected',true)+actionBtn('inspect','Explore',i)+actionBtn('disconnect','Disconnect',i):
          r.native?actionBtn('disconnect','Dismiss',i):actionBtn('connect','Connect',i,'outline','plug')+actionBtn('edit','Replace',i))+
          (r.native?'':actionBtn('remove','Remove',i,'danger')),'plug');
    };
    const presets=examples.map((x,i)=>rows.some(r=>r.target===x.url)?'':actionBtn('preset',esc(x.name),i,'outline','book')).join('');
    if(!starters){
      starters=[];
      rpc('presets').then(list=>{starters=list;if(modalOpen()&&tab==='shared'&&!server&&!editing&&!$('#exTransport'))shared();}).catch(()=>{starters=null;});
    }
    const starting=starters.filter(s=>!rows.some(r=>r.name.toLowerCase()===s.name.toLowerCase()));
    frame(head('Shared MCP · '+rows.length,actionBtn('add','Add server','','primary','plus'))+'<p>'+esc(intro)+'</p>'+
      (rows.length?rows.map(card).join(''):empty('Connect your first server','Use a local program through stdio or a remote Streamable HTTP endpoint. Explore tools, resources and prompts before sharing them.'))+
      (presets?'<div class="row"><small>Documentation servers</small>'+presets+'</div>':'')+
      (starting.length?'<div class="exStarters"><h4>Starter servers</h4><p>Set up fills in the server form for you to check and save. Connecting asks before the program runs, and you approve each tool call.</p>'+
        starting.map(s=>line(s.name,s.about+' · '+s.runtime,actionBtn('starter','Set up',s.id,'outline','plus'),'plug')).join('')+'</div>':'')+
      hint('Maxwell remembers your tools on this PC. Reconnect after restarting to restore matching tools. You review every model-requested call. Shared tools stay out of swarms and media jobs.'));
  }
  async function onlineCatalog(){
    if(id!=='codex'||tab!=='catalog'||!data)return;
    const token=++run;
    const panel=$('.exShell');
    panel.classList.add('checking');
    $('.dlgfoot').innerHTML='<span id="error" role="status">Checking the full Codex directory. You can search the current list while it loads.</span>'+btn('extStop','stop','Stop','outline');
    try{
      const updated=await rpc('inventory',{catalog:true,online:true});
      if(!modalOpen()||token!==run)return;
      data=updated;page=0;show();
    }catch{
      if(!modalOpen()||token!==run)return;
      show();say('Online refresh stopped. Kept the previous list.');
    }
  }
  async function load(newId=id,nextTab,refresh=false){
    const token=++run;
    const changed=id!==newId;
    if(changed){data=null;cachedCatalog=false;}
    id=newId;uuid=state.chat.uuid;tab=nextTab||(native()?'plugins':'shared');
    server=null;item=null;query='';page=0;
    if(web.includes(id))return browserPage();
    if(!refresh&&!['shared','chat'].includes(tab)&&data?.id===id&&(tab!=='catalog'||cachedCatalog))return show();
    const catalog=tab==='catalog';
    frame('<div class="exEmpty" role="status">'+icon('sync',25)+'<b>'+(catalog?'Reading plugin sources…':'Reading connections…')+'</b></div>',btn('extStop','stop','Stop','outline'));
    try{
      const result=await rpc(tab==='shared'?'list':tab==='chat'?'skills':'inventory',{catalog});
      if(token!==run||!modalOpen())return;
      data=result;cachedCatalog=catalog;
      show();
    }catch(e){
      if(token!==run||!modalOpen())return;
      frame(empty('Could not load this list',e.message)+actionBtn('reload','Try again'));
    }
  }
  function scope(){
    return id==='claude'?label('Save in','<select id="exScope"><option value="user">User · all projects</option><option value="local">Local · this folder</option><option value="project">Project · shared files</option></select>'):'';
  }
  function serverFields(sharedMode,r){
    return label('Transport','<select id="exTransport"><option value="http">Streamable HTTP</option><option value="stdio" '+(r?.transport==='stdio'?'selected':'')+'>Local program · stdio</option>'+
      (!sharedMode&&id==='claude'?'<option value="sse">Legacy SSE</option>':'')+'</select>')+
      '<div id="exRemote">'+label('Server URL',field('URL','https://example.com/mcp',r?.transport==='http'?r.target:''))+
      (sharedMode?label('Authentication','<select id="exAuth"><option value="bearer">Public or bearer token</option><option value="x-api-key">X-API-Key</option><option value="x-goog-api-key">X-Goog-Api-Key</option></select>')+
        label('Token or API key · leave blank for public servers',field('Token','Stored with Windows encryption','','password'))+
        '<p id="exGoogleInfo" hidden>Google Developer Knowledge requires a separate Google Cloud API key. Your Gemini web sign-in does not supply one.</p>':'')+'</div>'+
      '<div id="exLocal">'+label('Executable','<div class="exHead">'+field('Command',sharedMode?'Full path to a trusted .exe':'Executable name or full path',r?.transport==='stdio'?r.target:'')+actionBtn('pick','Browse')+'</div>')+
      label('Arguments · JSON array',area('Arguments','[]',2))+
      (sharedMode?label('Working folder · optional',field('Cwd','Full local path'))+label('Environment variables · JSON object',area('Environment','{}',2)):'')+
      '<p>Run only programs you trust. Local servers run outside the chat file restrictions. Keep secrets out of command arguments.</p></div>';
  }
  function transportUI(){
    if(!$('#exTransport'))return;
    $('#exRemote').hidden=val('Transport')==='stdio';
    $('#exLocal').hidden=!$('#exRemote').hidden;
  }
  function form(op,r){
    editing=r;request=op;
    const sharedMode=op==='save',market=op==='market.add',mcp=op==='mcp.add'||sharedMode;
    const name=sharedMode?(r?'Replace server':'Add shared server'):verbs[op];
    frame(head(name)+(r?hint('Replacing clears previous arguments, credentials and environment settings. Re-enter all required values.'):'')+
      label(market?'Marketplace source':mcp?'Server name':'Plugin identifier',field('Name',market?'owner/repository, HTTPS Git URL or local folder':mcp?'My server':
        id==='antigravity'?'Plugin name or absolute local folder':'plugin@marketplace',r?.name))+
      (mcp?serverFields(sharedMode,r):'')+(sharedMode?'':scope()+'<p>Changes are made by '+esc(title(id))+' in its own settings. Working folder · '+esc(state.chat.folder||'Maxwell blank workspace')+'</p>'),
      actionBtn('back','Back')+actionBtn('submit',sharedMode?'Save connection':name,'','primary','check'),false);
    if(r?.method&&$('#exAuth'))$('#exAuth').value=r.method;
    transportUI();authUI();
  }
  function authUI(){if($('#exGoogleInfo'))$('#exGoogleInfo').hidden=val('Auth')!=='x-goog-api-key';}
  function config(sharedMode){
    const transport=val('Transport');
    if(transport==='stdio')return {transport,command:val('Command'),args:parse('Arguments','[]'),
      ...(sharedMode?{env:parse('Environment','{}'),...(val('Cwd')?{cwd:val('Cwd')}:{})}:{})};
    return {transport,url:val('URL'),...(sharedMode?{token:val('Token'),auth:val('Auth')}:{})};
  }
  async function changeVendor(payload){
    const result=await rpc('vendor',{request:payload});
    if(modalOpen()){await load(id,tab,true);say(result.message);}
  }
  function resetSearch(){query='';page=0;}
  function shareHelp(){
    const note=' Each tool call needs your approval.';
    if(server.borrowed)return 'Change this selection in '+title(server.owner)+' under Shared MCP. Stopping sharing clears it for all three assistants in this chat.'+note;
    if(shareSelection)return 'Applying replaces this server’s selection for all three assistants in this chat.'+note;
    if(server.shared)return 'Applying stops sharing and keeps the selection only for '+title(id)+' in this chat.'+note;
    return 'Only '+title(id)+' can request this selection in this chat.'+note;
  }
  function sharingControls(s){
    if(!native())return '<p>Select tools for '+esc(title(id))+' in this chat. Each call needs your approval.</p>';
    return '<div class="exSharing"><label class="toggle"><input id="exShare" type="checkbox" aria-describedby="exShareHelp" '+
      (shareSelection?'checked ':'')+(s.borrowed?'disabled ':'')+'>Share with '+shareWith+'</label>'+
      '<small id="exShareHelp" aria-live="polite">'+esc(shareHelp())+'</small></div>';
  }
  function explore(s,next){
    if(server!==s){selected=[...s.attached];shareSelection=native()&&s.shared===true;}
    server=s;
    group=s.borrowed?'tools':next||Object.keys(groups).find(k=>s.counts[k])||'tools';
    rows=s.items[group];resetSearch();
    const back=actionBtn('tab','Back to servers','shared');
    const foot=s.borrowed?actionBtn('stopSharing','Stop sharing')+actionBtn('owner','Manage in '+esc(title(s.owner)),'','primary','arrow'):
      group==='tools'?actionBtn('clear','Clear')+actionBtn('select','Apply selection ('+selected.length+')')+actionBtn('useTools','Use in chat','','primary','chat'):'';
    const tabs='<div class="exTabs">'+Object.entries(groups).map(([k,v])=>actionBtn('group',v+' '+s.counts[k],k,k===group?'selected':'')).join('')+'</div>';
    frame(head(s.name,s.borrowed?sharedBadge(s):'<div class="exActions">'+(s.colab?colabUsage():'')+
      actionBtn('refresh','Refresh catalog','','outline','sync')+'</div>')+
      (s.builtin?colabUI.summary():'')+
      (s.borrowed?'':(s.colab?colabPanel(s):'<p>'+esc([s.info.serverInfo?.name,s.info.serverInfo?.version,s.info.protocolVersion].filter(Boolean).join(' · '))+
      ' · Review changed tools after refresh.</p>')+tabs)+
      (s.items.truncated?hint('Some entries were omitted due to size limits.'):'')+
      (group==='tools'?sharingControls(s):'')+
      (rows.length?search():empty('No '+groups[group].toLowerCase(),'This server has no entries in this category.')),
      back+foot,false);
    renderRows();
  }
  function itemRow(r,i){
    const key=r.name||r.uri||r.uriTemplate;
    if(server.borrowed)return line(key,r.description||'',pill('Selected',true),'code');
    const pick=group==='tools'?'<label class="toggle"><input type="checkbox" data-ext-tool="'+i+'" '+(selected.includes(r.name)?'checked':'')+' aria-label="Select '+esc(r.name)+'">Use</label>':'';
    if(server.colab&&group==='tools'&&key===colabOpener)
      return line(key,'Request a browser connection from chat.',server.colabReady?pill('Already connected',true):pick,'globe');
    return line(key,r.description||r.uri||r.uriTemplate||'',pick+actionBtn('detail',group==='tools'?'Inspect &amp; run':group==='prompts'?'Get prompt':'Read',i),'code');
  }
  const itemKey=()=>group==='resources'?item.uri:group==='templates'?item.uriTemplate:item.name;
  function detail(n){
    item=rows[n];
    const fields=group==='templates'?(item.uriTemplate.match(/\{[^}]+\}/g)||[]).map(x=>/^\{[\w.-]+\}$/.test(x)?x.slice(1,-1):'uri'):
      group==='prompts'?(item.arguments||[]).map(x=>x.name):Object.keys(item.inputSchema?.properties||{});
    const entries=Object.fromEntries(fields.map(k=>{
      if(server?.colab&&group==='tools'){
        if(item.name==='get_cells'&&['cellIndexStart','cellIndexEnd'].includes(k))return [k,0];
        if(item.name==='get_cells'&&k==='includeOutputs')return [k,false];
        if(!item.inputSchema?.required?.includes(k))return [k,item.inputSchema.properties[k]?.default];
      }
      return [k,item.inputSchema?.properties?.[k]?.default??''];
    }));
    const schema=group==='tools'?item.inputSchema:group==='prompts'?item.arguments:null;
    frame(head(itemKey())+(server?.colab&&item.name==='run_code_cell'?'<p class="notice warn">Check the cell in Colab. Running it can start a hosted runtime and spend compute units.</p>':'')+
      '<p>'+esc(item.description||'')+'</p>'+(schema?'<pre class="exCode">'+esc(JSON.stringify(schema,null,2))+'</pre>':'')+
      (group!=='resources'?label('Arguments · JSON object',area('Values',JSON.stringify(entries,null,2))):'')+
      '<div id="exResult"></div>',actionBtn('items','Back')+actionBtn('execute',group==='tools'?'Run tool':group==='prompts'?'Get prompt':'Read resource','','primary','arrow'),false);
  }
  let output='';
  let skillTicket;
  function pluginPage(row){
    const list=(kind,action)=>data[kind].map((r,n)=>r.plugin===row.name&&r.enabled!==false?
      line(r.name,kind==='skills'?'Plugin instructions':'MCP server',actionBtn(action,kind==='skills'?'Use in chat':'Connect in chat',n,'outline','chat'),kind==='skills'?'book':'plug'):'').join('');
    frame(head(row.name)+'<p>Choose one skill to review or connect an available MCP server for this conversation.</p>'+
      list('skills','useSkill')+list('servers','server'),actionBtn('tab','Back to plugins','plugins'),false);
  }
  async function skillPage(index){
    const r=tab==='chat'?rows[index]:data.skills[index];
    const skill=await rpc('skill',{source:tab==='chat'?'gambit':'native',name:r.name,plugin:r.plugin,scope:r.scope});
    if(!modalOpen())return;
    skillTicket=skill.ticket;
    frame(head(skill.title)+hint('Review the instructions below. Your next message will include this text for '+title(id)+'. Maxwell does not start bundled programs or attach other files.')+
      '<pre class="exCode exSkill">'+esc(skill.text)+'</pre>',actionBtn('tab','Back',tab)+actionBtn('attachSkill','Attach to '+esc(title(id))+' chat','','primary','chat'),false);
  }
  async function returnToChat(){
    if(id!==state.chat.id)await change('switch',{id});
    else{closeDialog();await sync();}
    box.focus();
  }
  async function execute(){
    const element=$('#exResult');
    const colab=server.colab;
    let result;
    try{result=await rpc('execute',{group,key:server.key,item:itemKey(),args:parse('Values','{}')});}
    finally{if(colab)await sync();}
    if(!element.isConnected)return;
    output=result.text;
    element.innerHTML=head(result.isError?'Server reported an error':'Result',actionBtn('copy','Copy')+(!result.isError?actionBtn('insert','Add to draft','','outline','plus'):''))+
      (result.truncated?hint('Showing a shortened result.'):'')+'<pre class="exCode">'+esc(output)+'</pre>';
    element.scrollIntoView({block:'nearest'});
  }
  async function perform(op,arg){
    const row=rows[Number(arg)];
    const source=server||(tab==='shared'?row:null);
    if(source?.borrowed&&['ext:clear','ext:useTools','ext:select','ext:refresh','ext:execute','ext:detail','ext:group','ext:remove','ext:disconnect','ext:connect','ext:edit'].includes(op))
      throw Error('Manage this server in '+title(source.owner)+' under Shared MCP.');
    switch(op){
      case 'extensions':return load(all.includes(arg)||web.includes(arg)?arg:state.chat.id,undefined,true);
      case 'ext:colab':return colab();
      case 'ext:openColab':return openColab(source);
      case 'ext:pickCloud':
        if(group!=='tools'||!server||!canPickCloud(server))throw Error('Refresh the notebook tools first.');
        selected=[...cloudTools];
        return explore(server,group);
      case 'ext:slash':return load(state.chat.id,arg,true);
      case 'ext:test':
        if(!possible(id))return setup(id);
        return frame(head('Check '+title(id)+' in Maxwell chat')+
          '<p>Maxwell will start an empty chat and ask this assistant to read a random code from a temporary local MCP server. The assistant must also follow the verification skill. Your other chats and files stay out of the test.</p>'+
          hint('The check uses your selected model and can consume quota. Approve only the read_test_code call with empty arguments.'),
          actionBtn('back','Back')+actionBtn('runTest','Run check','','primary','check'),false);
      case 'ext:runTest':{
        const request={id,uuid};
        closeDialog();
        return dispatchChat('checkChat',request);
      }
      case 'ext:package':return pluginPage(row);
      case 'ext:useSkill':return skillPage(Number(arg));
      case 'ext:attachSkill':await rpc('attachSkill',{ticket:skillTicket});return returnToChat();
      case 'ext:server':{
        const r=data.servers[Number(arg)];
        const info=await rpc('nativeConnect',{name:r.name,scope:r.scope,plugin:r.plugin});
        if(modalOpen())explore(info);
        return;
      }
      case 'ext:provider':return load(arg);
      case 'ext:tab':return load(id,arg);
      case 'ext:online':return onlineCatalog();
      case 'ext:back':case 'ext:reload':return load(id,tab,true);
      case 'ext:page':page=Number(arg);renderRows();$('.exPane').scrollTo(0,0);return;
      case 'ext:terminal':{
        const draft=arg?cliTools.find(t=>t.id===id&&t.command===arg):undefined;
        if(id!==state.chat.id)await change('switch',{id});
        else closeDialog();
        if(!state.connections[id]?.available)return setup(id);
        return window.openTerminal(id,draft);
      }
      case 'ext:web':closeDialog();return openSite(id.replace('Web',''),arg);
      case 'ext:form':return form(arg);
      case 'ext:manage':{
        const [action,n]=arg.split('|'),r=rows[Number(n)];
        if(!r||r.readOnly||!enabled(action))throw Error('Refresh the provider list.');
        if(action==='plugin.install'&&id==='claude')return form(action,r);
        return changeVendor({action,name:r.name,...(id==='claude'&&r.scope&&!['mcp.login','mcp.logout','market.update'].includes(action)?{scope:r.scope}:{})});
      }
      case 'ext:pick':{
        const cmd=$('#exCommand'),file=await rpc('browse');
        if(file&&cmd.isConnected)cmd.value=file;
        return;
      }
      case 'ext:edit':return form('save',row);
      case 'ext:preset':
        form('save');
        $('#exName').value=examples[Number(arg)].name;
        $('#exURL').value=examples[Number(arg)].url;
        $('#exAuth').value=examples[Number(arg)].auth||'bearer';authUI();
        return;
      case 'ext:add':return form('save');
      case 'ext:starter':{
        const preset=await rpc('preset',{preset:arg});
        form('save');
        $('#exName').value=preset.name;
        $('#exTransport').value=preset.config.transport;transportUI();
        if(preset.config.transport==='stdio'){
          $('#exCommand').value=preset.config.command;
          $('#exArguments').value=JSON.stringify(preset.config.args,null,1);
          $('#exEnvironment').value=JSON.stringify(preset.config.env||{});
          $('#exCwd').value=preset.config.cwd||'';
        }else{$('#exURL').value=preset.config.url;$('#exAuth').value=preset.config.auth||'bearer';authUI();}
        $('.exPane .exHead')?.insertAdjacentHTML('afterend',hint(preset.note));
        return;
      }
      case 'ext:submit':{
        const name=val('Name');
        if(!name)throw Error('Enter a name or source first.');
        if(request==='save'){
          await rpc('save',{key:editing?.key,name,config:config(true)});
          await sync();if(modalOpen())await load(id,tab,true);
          return;
        }
        return changeVendor({action:request,...(request==='market.add'?{source:name}:{name}),
          ...(request==='mcp.add'?config(false):{}),...(id==='claude'?{scope:val('Scope')}:{})});
      }
      case 'ext:remove':case 'ext:disconnect':
        await rpc(op.slice(4),{key:row.key});
        await sync();if(modalOpen())await load(id,tab,true);
        return;
      case 'ext:inspect':case 'ext:connect':case 'ext:refresh':{
        const s=await rpc(op.slice(4),{key:op==='ext:refresh'?server.key:row.key});
        await sync();if(modalOpen())explore(s);
        return;
      }
      case 'ext:group':return explore(server,arg);
      case 'ext:items':return explore(server,group);
      case 'ext:clear':selected=[];shareSelection=false;return explore(server,group);
      case 'ext:owner':if(server?.borrowed)return load(server.owner,'shared',true);return;
      case 'ext:stopSharing':{
        if(!source?.borrowed)return;
        await rpc('select',{key:source.key,tools:[],shared:false});
        await sync();if(modalOpen()){await load(id,'shared',true);say('Stopped sharing this server in this chat.');}
        return;
      }
      case 'ext:useTools':case 'ext:select':{
        if(op==='ext:useTools'&&!selected.length)throw Error('Select a tool first.');
        const shared=native()&&shareSelection&&selected.length>0;
        await rpc('select',{key:server.key,tools:selected,shared});
        if(op==='ext:useTools'){activeApiTool=null;return returnToChat();}
        await sync();
        if(modalOpen()){
          await load(id,'shared',true);
          say(!selected.length?'Cleared this server’s selection.':shared?'Shared with '+shareWith+' in this chat.':'Selection applied to '+title(id)+' for this chat.');
        }
        return;
      }
      case 'ext:detail':return detail(Number(arg));
      case 'ext:execute':return execute();
      case 'ext:copy':await call('copy',output);return say('Result copied');
      case 'ext:insert':{
        const addition='MCP reference from '+server.name+' / '+itemKey()+'\n'+output+'\nEnd of MCP reference';
        const next=[box.value,addition].filter(Boolean).join('\n\n');
        if(next.length>32000)throw Error('This result is too large for the draft. Copy a shorter excerpt.');
        if(state.chat.uuid!==uuid)throw Error('The conversation changed.');
        closeDialog();box.value=next;resize();await saveDraft();box.focus();output='';
        return;
      }
    }
  }
  async function action(op,arg){
    if(document.querySelector('.exWindow[aria-busy="true"]')){
      if(op==='ext:page'&&$('.exShell.checking'))return perform(op,arg);
      return;
    }
    const task=perform(op,arg);
    if(modalOpen())dlg.setAttribute('aria-busy','true');
    try{await task;}finally{dlg.removeAttribute('aria-busy');}
  }
  document.addEventListener('input',e=>{
    if(e.target.id==='exSearch'){query=e.target.value;page=0;renderRows();}
    if(e.target.id==='exTransport')transportUI();
    if(e.target.id==='exAuth')authUI();
    if(e.target.id==='exShare'&&server&&!server.borrowed&&native()){
      shareSelection=e.target.checked;
      $('#exShareHelp').textContent=shareHelp();
    }
    if(e.target.hasAttribute('data-ext-tool')){
      const name=rows[Number(e.target.dataset.extTool)].name;
      selected=selected.filter(n=>n!==name);
      if(e.target.checked)selected.push(name);
      const count=document.querySelector('[data-do="ext:select"]');
      if(count)count.textContent='Apply selection ('+selected.length+')';
    }
  });
  document.addEventListener('close',e=>{
    if(e.target.id!=='popup'||!e.target.classList.contains('exWindow')||e.target.open)return;
    run++;output='';server=null;data=null;rows=[];item=null;editing=null;
    if(e.target.getAttribute('aria-busy')==='true')call('extensionStop').catch(()=>{});
    e.target.replaceChildren();
  },true);
  let reviewTimer, deferredTicket='';
  function clearReview(el){
    clearInterval(reviewTimer);
    reviewTimer=null;
    if(el)el.remove();
  }
  function formatCountdown(expiresAt){
    const left=Math.max(0,Math.ceil((expiresAt-Date.now())/1000));
    const m=Math.floor(left/60),s=String(left%60).padStart(2,'0');
    return {left,text:left?m+':'+s+' left':'Expiring…'};
  }
  function review(key,value,force=false){
    const previous=document.querySelector('#exReview');
    if(key==='extensionClosed'){
      if(deferredTicket===value.ticket)deferredTicket='';
      if(previous?.dataset.ticket===value.ticket)clearReview(previous);
      return;
    }
    if(!value?.ticket||value.uuid!==state.chat.uuid||value.request!==state.chat.pending?.request)return;
    if(force&&deferredTicket===value.ticket)deferredTicket='';
    if(!force&&deferredTicket===value.ticket)return;
    if(previous?.dataset.ticket===value.ticket&&previous.isConnected){
      if(force)previous.scrollIntoView({block:'nearest',behavior:'smooth'});
      return;
    }
    if(previous)clearReview(previous);
    const el=document.createElement('section');
    const isCommand=value.kind==='command';
    el.id='exReview';el.className='exReviewCard';el.dataset.ticket=value.ticket;
    el.setAttribute('open','');
    el.setAttribute('role','region');el.setAttribute('aria-label',isCommand?'Review project command':'Review MCP call');
    const hasExpiry=Number.isFinite(value.expiresAt);
    const initial=hasExpiry?formatCountdown(value.expiresAt):null;
    el.innerHTML='<div class="exReviewHead"><div><div class="eyebrow">'+(isCommand?'Review project command':'Review MCP call')+' · '+esc(value.provider)+'</div>'+
      '<h3>'+esc(value.server)+' / '+esc(value.tool)+'</h3></div>'+
      (initial?'<span class="exTimer'+(initial.left<=30?' urgent':'')+'">'+esc(initial.text)+'</span>':'')+'</div>'+
      (isCommand?'<p class="notice warn">This command will run in your project folder with your Windows account permissions. Inspect it carefully before allowing.</p>':'')+
      (value.server==='Google Colab'&&value.tool==='run_code_cell'?'<p class="notice warn">Review the cell in Colab. Running code can spend compute units. Disconnect and delete the runtime in Colab when finished.</p>':'')+
      '<p>'+(isCommand?'Allowing runs this command once and returns its bounded output to '+esc(value.provider)+'. Declining lets '+esc(value.provider)+' finish without running it.'
        :'This tool can change files or external data. Maxwell will send these arguments to the server and return its result to '+esc(value.provider)+'.')+'</p>'+
      '<pre class="exCode">'+esc(value.details)+'</pre><div class="exActions"><button type="button" data-review-defer class="link">Review later</button><button type="button" class="outline">Decline</button><button type="button" class="primary">Allow once</button></div>';
    const working=document.querySelector('#working');
    const hostNode=working?.parentElement||document.querySelector('#stream .messages')||document.querySelector('#stream')||document.body;
    if(working&&working.parentElement===hostNode)hostNode.insertBefore(el,working);
    else hostNode.append(el);
    if(hasExpiry){
      const badge=el.querySelector('.exTimer');
      reviewTimer=setInterval(()=>{
        if(!el.isConnected){clearInterval(reviewTimer);reviewTimer=null;return;}
        const next=formatCountdown(value.expiresAt);
        badge.textContent=next.text;
        badge.classList.toggle('urgent',next.left<=30);
        if(next.left<=0){clearInterval(reviewTimer);reviewTimer=null;}
      },1000);
    }
    const submit=allow=>{
      el.querySelectorAll('button').forEach(b=>b.disabled=true);
      call('extensionDecision',{ticket:value.ticket,uuid:value.uuid,request:value.request,allow}).catch(error=>{clearReview(el);say(error.message);});
    };
    el.querySelector('[data-review-defer]').onclick=()=>{deferredTicket=value.ticket;clearReview(el);};
    el.querySelector('.outline').onclick=()=>submit(false);
    el.querySelector('.primary').onclick=()=>submit(true);
    el.scrollIntoView({block:'nearest'});
  }
  return {action,review};
})();
