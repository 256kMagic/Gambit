'use strict';
// Generate a browsable reference from the exact catalogs used by Nyquest Maxwell.
// Only loads our own display code. No application profile or network access.
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {labels}=require('./src/core.cjs');
const {version}=require('./package.json');
const context=vm.createContext({});
for (const name of ['cli-tools','api-tools','web-tools','studio-tools','library']) {
  const source=fs.readFileSync(path.join(__dirname,'src',name+'.js'),'utf8');
  vm.runInContext(source,context,{filename:name+'.js',timeout:3000});
}
const rows=vm.runInContext('catalogRecords.map(r=>({...r,label:routeTitle(r)}))',context);
const title=id=>id==='gambit'?'Nyquest Maxwell':labels[id];
const escape=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const names=vm.runInContext('sections',context);
const count=fn=>rows.filter(fn).length;
if(rows.length!==new Set(rows.map(r=>r.key)).size)throw Error('Duplicate tools');
if(!rows.every(r=>names.includes(r.item.id)))throw Error('Missing provider');
const logo=fs.readFileSync(path.join(__dirname,'src/marks/ink.png')).toString('base64');
const options=names.map(id=>'<option value="'+id+'">'+title(id)+' ('+count(r=>r.item.id===id)+')</option>').join('');
const kinds=[...new Set(rows.map(r=>r.label))].sort();
const modes=kinds.map(mode=>'<option value="'+mode+'">'+mode+'</option>').join('');
const list=names.map(id=>{
  const entries=rows.filter(r=>r.item.id===id).map(({item,mode,label})=>{
    const guide=item.source?'<a href="'+escape(item.source)+'" rel="noreferrer noopener" target="_blank">Provider guide ↗</a>':'';
    if(item.source && new URL(item.source).protocol!=='https:')throw Error('Expected an official guide');
    return '<article data-id="'+id+'" data-kind="'+escape(label)+'"><div><b>'+escape(item.title)+'</b> '+(item.command?'<code>'+escape(item.command)+'</code>':'')+'<small>'+title(id)+' · '+escape(item.group)+'</small></div><div>'+escape(item.detail)+(item.hint?'<aside>'+escape(item.hint)+'</aside>':'')+'</div><div><strong>'+escape(label)+'</strong>'+guide+'</div></article>';
  }).join('');
  return '<section><h2>'+title(id)+'</h2>'+entries+'</section>';
}).join('');
const page=`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Nyquest Maxwell · Tool reference</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f7fbff;color:#152137;font:15px/1.5 'Segoe UI',sans-serif}header{color:#f1f6fc;background:#102139;padding:32px 0 29px}
main,header>div,nav>div{width:min(93%,1120px);margin:auto}header img{width:54px;vertical-align:middle;margin-right:14px}h1{margin:0;font:36px Georgia,serif;letter-spacing:-1.3px}h1 span{display:inline-block;vertical-align:middle}header p{color:#e8d5d8;max-width:880px;margin:16px 0 0}
nav{position:sticky;top:0;background:#e8f2ff;border-bottom:1px solid #cedbef;padding:15px 0}
nav>div{display:flex;gap:12px;align-items:center}
input,select{appearance:auto;font:inherit;background:#fff;border:1px solid #d9cccc;border-radius:9px;padding:9px;color:#231820}
input{flex:1;min-width:0}output{font-size:14px;color:#235497;min-width:86px;text-align:right;font-weight:600}
h2{font:26px Georgia;color:#235497;margin-top:32px;margin-bottom:10px}article{display:grid;grid-template-columns:28% minmax(0,1fr) 155px;gap:17px;padding:16px 0;border-bottom:1px solid #e6dfe0;break-inside:avoid}
article:hover{background:#eef6ff}
strong,small,a{display:block;font-size:13px}small,aside{color:#536885;margin-top:5px}a{color:#235497;margin-top:5px}code{color:#235497;font-size:13px;overflow-wrap:anywhere}
details{margin:20px 0;padding:16px 20px;background:#eaf2fc;border-radius:12px}summary{font-weight:600;cursor:pointer}li{padding:3px 0}aside{font-size:14px}footer{margin:25px 0;color:#536885;font-size:13px}
[hidden]{display:none!important}@media(max-width:750px){article{grid-template-columns:1fr;gap:7px}nav>div{flex-wrap:wrap;gap:7px}input{flex-basis:100%}select{max-width:48%;font-size:13px}h1{font-size:26px}header img{width:41px}output{min-width:0;text-align:left}}
@media print{nav,details{display:none}body{font-size:11px}h2{break-after:avoid}}
</style></head>
<body><header><div><h1><img src="data:image/png;base64,${logo}" alt=""><span>Nyquest Maxwell / Tool reference</span></h1>
<p>Press <b>Ctrl + J</b> in Nyquest Maxwell to open the Tool library. Search for a feature or slash command, then select the star to pin it to the sidebar. This reference lists the actions and guides in version ${version}.</p></div></header>
<nav><div><input type="search" aria-label="Find a feature" placeholder="Search tools, commands or instructions"><select id="app" aria-label="Provider"><option value="">All providers</option>${options}</select><select id="kind" aria-label="Tool type"><option value="">All types</option>${modes}</select><output aria-live="polite"></output></div></nav>
<main><details><summary>Where does my work go?</summary>
<ul><li><b>Nyquest Maxwell</b> handles local chats, projects and handoffs. The model and effort selectors are above the message box. Project access is separate.</li>
<li><b>Shared chat</b> tools use the chosen API for one message. Search can share terms with other services. Hosted code runs on the provider. Check the preview and costs before sending.</li>
<li><b>Command draft</b> lets you insert a fixed slash command into a separate terminal for review. Press Enter yourself. <b>Terminal guide</b> explains a manual action or shortcut. The CLI uses its own permissions. Use Review handoff and Add selection to chat to transfer work.</li>
<li><b>Web shortcut</b> opens a provider page. <b>Web menu</b> opens the service with instructions for finding the feature. Sign in there. Use Copy handoff and Add reply to transfer the conversation.</li>
<li><b>Desktop app</b> opens the installed Windows program. Continue to the named feature there. Copy a handoff and paste the answer back manually.</li>
</ul>Menus and availability can vary by account, version, subscription and workspace policy. Provider guide links open official websites. No connection is required to browse this index.</details>
<p id="empty" hidden>No matching tools. Try a shorter search or another provider.</p>${list}
<footer>Nyquest Maxwell ${version} · Windows · December 13, 2026</footer></main>
<script>
const q=document.querySelector('input'),app=document.querySelector('#app'),kind=document.querySelector('#kind');
const items=Array.from(document.querySelectorAll('article'),el=>({el,text:el.innerText.toLowerCase()}));
function filter(){
 const terms=q.value.toLowerCase().split(/\\s+/).filter(Boolean);
 let count=0;
 for(const {el,text} of items) {
   el.hidden=!!((app.value&&app.value!==el.dataset.id)||(kind.value&&kind.value!==el.dataset.kind)||!terms.every(t=>text.includes(t)));
   if(!el.hidden)count++;
 }
 for(const s of document.querySelectorAll('section'))s.hidden=!s.querySelector('article:not([hidden])');
 document.querySelector('output').textContent=count+' of '+items.length;
 document.querySelector('#empty').hidden=!!count;
}
q.oninput=app.onchange=kind.onchange=filter;filter();
</script></body></html>`;
fs.writeFileSync(path.join(__dirname,'Gambit-Tools.html'),page);
console.log(rows.length,'unique entries',kinds.map(k=>k+' '+count(r=>r.label===k)));
