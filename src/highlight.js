'use strict';
// Code highlighting for reply code blocks and code files (0.37). Uses the
// vendored highlight.js. It reads only the text of a block, never its markup,
// and its output passes DOMPurify with nothing but <span class>.
const codeColors=(()=>{
  const MAX=100_000, AUTO=3_000, CACHE=200;
  const cache=new Map();
  const EXT={js:'javascript',cjs:'javascript',mjs:'javascript',jsx:'javascript',ts:'typescript',tsx:'typescript',mts:'typescript',cts:'typescript',
    py:'python',pyw:'python',rb:'ruby',php:'php',java:'java',kt:'kotlin',kts:'kotlin',cs:'csharp',c:'c',h:'c',cpp:'cpp',cc:'cpp',cxx:'cpp',hpp:'cpp',hh:'cpp',
    go:'go',rs:'rust',swift:'swift',m:'objectivec',mm:'objectivec',r:'r',lua:'lua',pl:'perl',pm:'perl',sh:'bash',bash:'bash',zsh:'bash',
    ps1:'powershell',psm1:'powershell',psd1:'powershell',sql:'sql',json:'json',jsonc:'json',yml:'yaml',yaml:'yaml',toml:'ini',ini:'ini',cfg:'ini',
    xml:'xml',html:'xml',htm:'xml',svg:'xml',xaml:'xml',csproj:'xml',css:'css',scss:'scss',less:'less',md:'markdown',markdown:'markdown',
    graphql:'graphql',gql:'graphql',vb:'vbnet',diff:'diff',patch:'diff',mk:'makefile',wat:'wasm',nsi:'plaintext'};
  const NAMES={makefile:'makefile',dockerfile:'bash','.gitignore':'bash','.env.example':'ini'};
  const ready=()=>typeof hljs!=='undefined'&&typeof DOMPurify!=='undefined';
  function language(name){
    if(!ready())return '';
    const n=String(name||'').toLowerCase(), base=n.split(/[\\/]/).pop();
    const id=NAMES[base]||EXT[base.includes('.')?base.split('.').pop():''];
    return id&&hljs.getLanguage(id)?id:'';
  }
  function fenced(lang){
    const id=String(lang||'').trim().split(/\s+/)[0].toLowerCase();
    return id&&ready()&&hljs.getLanguage(id)?id:'';
  }
  // Highlighted HTML for text, or '' to leave it plain.
  function html(text,lang){
    if(!ready()||typeof text!=='string'||!text||text.length>MAX)return '';
    const id=fenced(lang);
    if(!id&&text.length>AUTO)return '';
    const key=id+'\0'+text;
    if(cache.has(key))return cache.get(key);
    let out='';
    try{
      const r=id?hljs.highlight(text,{language:id,ignoreIllegals:true}):hljs.highlightAuto(text);
      // Auto-detection guesses. Keep it plain unless the guess is confident.
      if(id||r.relevance>=5)out=DOMPurify.sanitize(r.value,{ALLOWED_TAGS:['span'],ALLOWED_ATTR:['class'],ALLOW_DATA_ATTR:false,ALLOW_ARIA_ATTR:false});
    }catch{out='';}
    if(cache.size>=CACHE)cache.delete(cache.keys().next().value);
    cache.set(key,out);
    return out;
  }
  // Colour one <code> element in place from its own text.
  function paint(code,lang){
    const out=html(code.textContent,lang);
    if(!out)return false;
    code.innerHTML=out;
    code.classList.add('hljs');
    return true;
  }
  // The fence languages of a Markdown text, in document order.
  function fences(markdown){
    const list=[];
    try{marked.walkTokens(marked.lexer(markdown),t=>{if(t.type==='code')list.push(t.codeBlockStyle==='indented'?'':t.lang||'');});}catch{}
    return list;
  }
  return {html,paint,language,fences,fenced};
})();
