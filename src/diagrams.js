'use strict';
// Maths and diagrams in replies (0.39). TeX between $…$, $$…$$, \(…\) or \[…\]
// is drawn with the vendored KaTeX (no \href or other trusted commands). A
// ```mermaid block is drawn with the vendored Mermaid, loaded on first use, in
// its strict mode with SVG labels; the SVG passes DOMPurify without links,
// pictures or embedded HTML. Both work from text only and keep the source.
const richExtras=(()=>{
  const INLINE='\uE000', DISPLAY='\uE001', MAX_TEX=5000, MAX_DIAGRAM=20000, CACHE=60;
  const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const math=(tex,display)=>'<code>'+(display?DISPLAY:INLINE)+esc(tex.trim())+'</code>';

  // Markdown rules. Money such as "$5 and $10" stays text: an inline $ formula
  // cannot start or end with a space, and its closing $ is not followed by a digit.
  if(typeof marked!=='undefined')marked.use({extensions:[
    {name:'blockMath',level:'block',
      start:src=>src.match(/^ {0,3}(\$\$|\\\[)/m)?.index,
      tokenizer(src){
        const m=/^ {0,3}\$\$([\s\S]+?)\$\$[ \t]*(?:\n+|$)/.exec(src)||/^ {0,3}\\\[([\s\S]+?)\\\][ \t]*(?:\n+|$)/.exec(src);
        if(m&&m[1].trim())return {type:'blockMath',raw:m[0],text:m[1]};
      },
      renderer:t=>'<p>'+math(t.text,true)+'</p>'},
    {name:'inlineMath',level:'inline',
      start:src=>src.match(/\$|\\\(|\\\[/)?.index,
      tokenizer(src){
        let m=/^\$\$(?!\s)([^$]+?)\$\$/.exec(src);
        if(m)return {type:'inlineMath',raw:m[0],text:m[1],display:true};
        m=/^\$(?![\s$])((?:\\[\s\S]|[^\\$\n])+?)(?<!\s)\$(?!\d)/.exec(src);
        if(m)return {type:'inlineMath',raw:m[0],text:m[1],display:false};
        m=/^\\\(([\s\S]+?)\\\)/.exec(src);
        if(m&&!m[1].includes('\n\n'))return {type:'inlineMath',raw:m[0],text:m[1],display:false};
        m=/^\\\[([\s\S]+?)\\\]/.exec(src);
        if(m&&!m[1].includes('\n\n'))return {type:'inlineMath',raw:m[0],text:m[1],display:true};
      },
      renderer:t=>math(t.text,t.display)}]});

  // The markers are private-use characters; text that already holds them loses them.
  const clean=text=>String(text||'').replace(/[\uE000\uE001]/g,'');

  const texCache=new Map();
  function tex(source,display){
    const key=(display?'D':'I')+source;
    if(texCache.has(key))return texCache.get(key);
    let out='';
    if(typeof katex!=='undefined'&&source.length<=MAX_TEX){
      try{
        out=DOMPurify.sanitize(katex.renderToString(source,{displayMode:display,throwOnError:false,trust:false,strict:'ignore',
          output:'htmlAndMathml',maxSize:50,maxExpand:500}),{USE_PROFILES:{html:true,svg:true,mathMl:true},FORBID_TAGS:['a','image','use','foreignObject','style'],
          FORBID_ATTR:['href','xlink:href','src','id']});
      }catch{out='';}
    }
    if(texCache.size>=CACHE*4)texCache.delete(texCache.keys().next().value);
    texCache.set(key,out);
    return out;
  }
  // Replace marked <code> elements in a sanitized fragment with drawn maths.
  function drawMath(root){
    for(const code of root.querySelectorAll('code')){
      const mark=code.textContent[0];
      if(mark!==INLINE&&mark!==DISPLAY)continue;
      const source=code.textContent.slice(1), display=mark===DISPLAY, html=tex(source,display);
      const box=document.createElement(display?'div':'span');
      box.className=display?'math math-block':'math';
      box.title=source.length>300?source.slice(0,300)+'…':source;
      if(html)box.innerHTML=html;
      else{const plain=document.createElement('code');plain.textContent=source;box.append(plain);}
      // A display formula alone in a paragraph replaces the paragraph.
      const p=code.parentElement;
      if(display&&p?.tagName==='P'&&p.childNodes.length===1)p.replaceWith(box);
      else code.replaceWith(box);
    }
  }

  // Mermaid: one shared instance, loaded the first time a diagram appears.
  const svgCache=new Map(), failed=new Map();
  let loading=null, drawing=false, scheduled=false, theme='';
  const dark=()=>{
    const m=/(\d+)\D+(\d+)\D+(\d+)/.exec(getComputedStyle(document.body).backgroundColor||'');
    return !!m&&(0.2126*m[1]+0.7152*m[2]+0.0722*m[3])<128;
  };
  const keyFor=source=>(dark()?'dark':'light')+'\0'+source;
  function load(){
    if(typeof mermaid!=='undefined')return Promise.resolve();
    return loading||=new Promise((resolve,reject)=>{
      const s=document.createElement('script');
      s.src='../vendor/mermaid.min.js';
      s.onload=()=>resolve();
      s.onerror=()=>{loading=null;reject(Error('The diagram library did not load.'));};
      document.head.append(s);
    });
  }
  function configure(){
    const want=dark()?'dark':'default';
    if(theme===want)return;
    theme=want;
    mermaid.initialize({startOnLoad:false,securityLevel:'strict',theme:want,htmlLabels:false,flowchart:{htmlLabels:false},
      maxTextSize:MAX_DIAGRAM,maxEdges:500,suppressErrorRendering:true,fontFamily:getComputedStyle(document.body).fontFamily});
  }
  const cleanSvg=svg=>DOMPurify.sanitize(svg,{USE_PROFILES:{svg:true,svgFilters:true},FORBID_TAGS:['a','image','use','foreignObject','script'],
    FORBID_ATTR:['href','xlink:href','src','onload','onerror','onclick']});
  // Labels are SVG text, so HTML tags cannot show anyway. Mermaid measures a
  // label in the live page before its own cleanup, so remove the tags first
  // (0.76; Electron 45 reports the blocked handler of an <img onerror>). Line
  // breaks stay. Only HTML element names count, on one line, so arrows and
  // comparisons such as a<b] or 1 < 2 stay as they are.
  const HTML_TAG=/<\/?(?:a|abbr|audio|b|body|button|code|details|div|em|embed|font|form|h[1-6]|i|iframe|img|input|label|li|link|marquee|math|meta|object|ol|p|picture|pre|s|script|select|small|source|span|strong|style|sub|summary|sup|svg|table|td|textarea|th|tr|u|ul|video)(?=[\s/>])[^<>\n]*>/gi;
  const plainLabels=source=>source.replace(HTML_TAG,' ');
  let counter=0;
  async function render(source){
    await load();
    configure();
    const id='gambit-diagram-'+(++counter);
    try{
      const {svg}=await mermaid.render(id,plainLabels(source));
      return cleanSvg(svg);
    }finally{document.getElementById(id)?.remove();document.getElementById('d'+id)?.remove();}
  }
  function show(view,key){
    const block=view.closest('.code-block');
    if(svgCache.has(key)){
      view.innerHTML=svgCache.get(key);
      view.classList.remove('pending');
      block?.classList.add('drawn');
    }else if(failed.has(key)){
      view.textContent='This diagram could not be drawn: '+failed.get(key);
      view.classList.remove('pending');
      view.classList.add('diagramError');
      block?.classList.remove('drawn');
    }
  }
  // A reply still streaming shows its diagram source until it finishes.
  const waiting=()=>[...document.querySelectorAll('.diagram-view.pending:not(.diagramBusy)')].find(v=>!v.closest('#streaming'));
  // Draw every waiting diagram on the page, one at a time.
  async function drawPending(){
    scheduled=false;
    if(drawing)return;
    drawing=true;
    try{
      for(let view;(view=waiting());){
        const source=view.closest('.code-block')?.querySelector('pre')?.textContent||'';
        const key=keyFor(source);
        view.classList.add('diagramBusy');
        if(!svgCache.has(key)&&!failed.has(key)){
          try{
            const svg=await render(source);
            if(!svg.trim())throw Error('Mermaid returned nothing.');
            if(svgCache.size>=CACHE)svgCache.delete(svgCache.keys().next().value);
            svgCache.set(key,svg);
          }catch(e){failed.set(key,String(e?.message||e).split('\n')[0].slice(0,200));}
        }
        for(const other of document.querySelectorAll('.diagram-view.pending:not(#streaming *)'))
          if(keyFor(other.closest('.code-block')?.querySelector('pre')?.textContent||'')===key){other.classList.remove('diagramBusy');show(other,key);}
        view.classList.remove('diagramBusy');
      }
    }finally{drawing=false;}
  }
  function schedule(){
    if(scheduled||!waiting())return;
    scheduled=true;
    requestAnimationFrame(()=>drawPending().catch(()=>{}));
  }
  new MutationObserver(schedule).observe(document.documentElement,{childList:true,subtree:true});

  // Turn a ```mermaid code block wrapper into a diagram with a Code toggle.
  function diagramBlock(wrap,bar,pre){
    const source=pre.textContent;
    if(!source.trim()||source.length>MAX_DIAGRAM)return false;
    wrap.classList.add('diagram');
    const toggle=document.createElement('button');
    toggle.type='button';
    toggle.className='code-copy';
    toggle.dataset.do='diagramToggle';
    toggle.textContent='Code';
    toggle.setAttribute('aria-label','Show the diagram source');
    bar.insertBefore(toggle,bar.lastChild);
    const view=document.createElement('div');
    view.className='diagram-view pending';
    view.textContent='Drawing diagram…';
    wrap.append(view);
    show(view,keyFor(source));
    return true;
  }
  function toggle(button){
    const wrap=button.closest('.code-block');
    if(!wrap)return;
    const code=wrap.classList.toggle('showCode');
    button.textContent=code?'Diagram':'Code';
    button.setAttribute('aria-label',code?'Show the diagram':'Show the diagram source');
  }
  return {clean,drawMath,diagramBlock,toggle,tex,cleanSvg,drawPending};
})();
