'use strict';
const { icon, logo } = (() => {
const paths = {
 left:'m15 6-6 6 6 6',
 home:'M3 10l9-7 9 7v10h-6v-7H9v7H3Z',
 music:'M3 11v2m4-7v12m5-15v18m5-15v12m4-8v4',
 folders:'M3 7h6l2 2h10v10H3zM6 4h6l2 2h6',
 history:'M3 10a9 9 0 1 1 1.5 7M3 4v6h6m3-3v5l3 2',
 swarm:'M12 2a3 3 0 1 1 0 6 3 3 0 0 1 0-6M5 15a3 3 0 1 1 0 6 3 3 0 0 1 0-6M19 15a3 3 0 1 1 0 6 3 3 0 0 1 0-6M10.5 7.5l-4 8m7-8 4 8M8 18h8',
 grid:'M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z',
 inbox:'M3 13h5l2 3h4l2-3h5M5.5 5h13L21 13v6H3v-6z',
 compare:'M3 4h7v16H3zm11 0h7v16h-7zM5.5 8h2m-2 3h2m9-3h2m-2 3h2',
 theme:'M12 3a9 9 0 1 0 0 18c2 0 3-1 2-3s.2-3 2-3h2c5 0 4-12-6-12ZM6 11h1m2-4h1m4 0h1m2 4h1',
 globe:'M3 12h18m-9-9a9 9 0 1 0 .1 0M12 3q-8 9 0 18M12 3q8 9 0 18',
 branch:'M6 4v12m0-4c0-5 12 1 12-5M4 4a2 2 0 1 0 4 0 2 2 0 1 0-4 0M4 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0M16 5a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
 arrow:'M4 12h15m-6-6 6 6-6 6',
 bolt:'M14 2L4 14h7l-1 8 10-13h-7Z',
 external:'M10 5H4v15h15v-6M13 4h7v7M9 15L20 4',
 plus:'M12 5v14M5 12h14', down:'m6 9 6 6 6-6',right:'m9 6 6 6-6 6',up:'M12 20V4m-7 7 7-7 7 7',
 mic:'M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3ZM5 11a7 7 0 0 0 14 0M12 18v3m-4 0h8',
 search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
 chat:'M20 15a3 3 0 0 1-3 3H9l-6 3V6a3 3 0 0 1 3-3h11a3 3 0 0 1 3 3Z',
 close:'M6 6l12 12M6 18 18 6',small:'M4 12h16',max:'M5 5h14v14H5Z',
 panel:'M3 4h18v16H3zm6 0v16',inspect:'M3 4h18v16H3zm12 0v16',
 clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2',
 usage:'M4 20V10m5 10V4m6 16v-7m5 7V7',
 plug:'m8 8 8 8m-7-7-3 3a4.25 4.25 0 0 0 6 6l3-3M3 21l3-3m6-12 6 6m-5-5 3-3 4 4-3 3m0-6 3-3m-1 5 3-3',
 sync:'M20 11a8 8 0 0 0-14-4l-2 3m0-6v6h6m-6 3a8 8 0 0 0 14 4l2-3m-6 0h6v6',
 check:'M4 12l5 5L20 6',copy:'M9 9h12v12H9zm6-3V3H3v12h3',
 folder:'M2 6a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Zm0 4h20',
 edit:'m15 5 4 4m-16 12 5-1L21 7l-4-4L4 16Zm11 0h7',
 attach:'m21 10-9 9a6 6 0 0 1-8.5-8.5l9-9a4 4 0 0 1 5.7 5.7L9 16.4a2 2 0 1 1-2.8-2.8l8.3-8.3',
 note:'M4 3h16v12l-6 6H4zm10 18v-6h6M8 8h8m-8 4h5',
 import:'M3 15v5h18v-5m-9-12v12m-5-5 5 5 5-5',
 export:'M3 15v5h18v-5m-9 0V3m-5 5 5-5 5 5',
 code:'m7 7-5 5 5 5m10-10 5 5-5 5M14 3l-4 18',
 terminal:'M3 4h18v16H3zm4 5 3 3-3 3m6 0h4',
 hand:'M3 7h17l-4-4m5 14H4l4 4',shield:'m12 2 8 3v6q0 7-8 11-8-4-8-11V5Z M8 11l3 3 5-5',
 lock:'M5 10h14v11H5Zm3 0V7a4 4 0 0 1 8 0v3m-4 5v2',
 star:'m12 2 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z',
 settings:'m10 3-1 2-2 1-2-.2-2 3L4 11v2l-1 2 2 3 2 .2 2 1 1 2h4l1-2 2-1 2-.2 2-3-1-2v-2l1-2-2-3-2 .2-2-1-1-2Zm5 9a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
 stop:'M6 6h12v12H6z',dots:'M5 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2m7 0a1 1 0 1 0 0 2 1 1 0 1 0 0-2m7 0a1 1 0 1 0 0 2 1 1 0 1 0 0-2',
 trash:'M3 6h18m-12 0V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7',
 book:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5Q17 3 12 6v14',
 spark:'M10 4q1 8 9 9-8 1-9 9-1-8-9-9 8-1 9-9Zm8-3v6m-3-3h6',
 box:'M3 6l9-4 9 4v12l-9 4-9-4zm0 0 9 4 9-4m-9 4v12',
 pin:'M9 3h10m-9 0v7l-4 4v1h16v-1l-4-4V3m-4 12v7',
 info:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 11v5m0-9v.5',
 image:'M3 4h18v16H3zm0 12 5-5 4 4 3-3 6 6M14 9a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
 eye:'M2 12Q12-3 22 12 12 27 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z'
};
function icon(name, size=17) {
  return '<svg class="i" aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="'+paths[name]+'"/></svg>';
}
function logo(id,size=27) {
  if(id==='gambit')return libraryIcon(id,size);
  let body = '';
  if (id==='codex' || id==='openai' || id==='chatgpt') {
    for (let a=0;a<360;a+=60) body+='<path transform="rotate('+a+' 16 16)" d="M14 13.8V6.5l5.9-3.4a7 7 0 0 1 10.3 7" stroke="currentColor" fill="none" stroke-width="2.15" stroke-linejoin="round"/>';
    body='<g transform="translate(2 2) scale(.87)">'+body+'</g>';
  } else if (id==='claude'||id==='anthropic') {
    for(let a=0;a<360;a+=30) body+='<path d="M14.4 16 14.8 1.5 18 1.8 17 16Z" fill="#e1744e" transform="rotate('+a+' 16 16)"/>';
  } else if (id==='google'||id==='gemini'||id==='googleai') {
    body='<defs><linearGradient id="g-spark" x1="0" x2="1" y1="1" y2="0"><stop stop-color="#2ab074"/><stop offset=".31" stop-color="#4e92ff"/><stop offset=".55" stop-color="#5589f2"/><stop offset=".78" stop-color="#f1614c"/><stop offset="1" stop-color="#ffcf4d"/></linearGradient></defs><path fill="url(#g-spark)" d="M16 0 Q17 14 32 16 Q17 18 16 32 Q14 18 0 16 Q14 14 16 0Z"/>';
  } else if (id==='antigravity') {
    body='<path d="M3 25Q8 24 12 10C13 5 19 5 20 10Q24 24 29 25" fill="none" stroke="#3782f9" stroke-width="5" stroke-linecap="round"/><path d="M3 25Q8 24 12 10" stroke="#24b77f" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M11.6 11.5C13 5 18 5 20 10" stroke="#f5b822" stroke-width="5" fill="none"/><path d="M17.6 7.2Q19 7.7 20 10L22 16" stroke="#f24b46" fill="none" stroke-width="5"/>';
  } else if (id==='xai'||id==='grok') {
    // A plain ring and stroke for Grok, drawn in the current text colour.
    body='<circle cx="15" cy="17" r="9.5" fill="none" stroke="currentColor" stroke-width="2.6"/><path d="M6 28 27 4" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>';
  } else if (id==='opencode') {
    // A plain terminal frame with a cursor for OpenCode, in the current text colour.
    body='<rect x="3.5" y="5.5" width="25" height="21" rx="4" fill="none" stroke="currentColor" stroke-width="2.6"/><path d="M9 12l4 4-4 4" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M16 21h7" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>';
  } else if (id==='nyquest') return '<img class="logo" alt="" src="nyquest.png" width="'+size+'" height="'+size+'">';
  else return icon(id==='local'?'terminal':'import',size);
  return '<svg class="logo '+id+'" aria-hidden="true" viewBox="0 0 32 32" width="'+size+'" height="'+size+'">'+body+'</svg>';
}
return { icon, logo };
})();
