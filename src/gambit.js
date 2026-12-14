'use strict';
const gambitThemes={
  ink:['Midnight','Ink and sapphire','#0c1629','#15243b','#75b9ff'],
  light:['Ivory','Ivory and crimson','#3d1925','#fffdf9','#af2944'],
  dark:['Obsidian','Graphite and coral','#151519','#232329','#fb7b73'],
  sage:['Garden','Sage and pine','#153f39','#f7fbf6','#116753'],
  sand:['Parchment','Sand and amber','#493121','#fff8eb','#99511d'],
  plum:['Amethyst','Plum and lilac','#221936','#32244a','#d2a6fb'],
  system:['System','Follow Windows','#3d1925','#fffdf9','#af2944']
};
const systemDark=matchMedia('(prefers-color-scheme: dark)');
let themeSample='', shownMark='';
function gambitMark(){return 'marks/'+(document.body.dataset.theme||'ink')+'.png';}
function applyTheme(){
  const name=themeSample||state?.prefs.theme||'ink';
  const mode=name==='system'?(systemDark.matches?'dark':'light'):name;
  document.body.dataset.theme=mode;
  const badge=document.querySelector('#foot [data-do=themes] small');
  if(badge)badge.textContent=gambitThemes[name][0];
  if(shownMark!==mode){
    shownMark=mode;
    for(const img of document.querySelectorAll('img[data-gambit-mark]'))img.setAttribute('src',gambitMark());
    window.relay.call('previewIcon',mode).catch(()=>{});
  }
  document.body.classList.toggle('dark',['dark','plum','ink'].includes(mode));
  document.documentElement.style.backgroundColor=getComputedStyle(document.body).getPropertyValue('--bg');
}
systemDark.addEventListener('change',applyTheme);
function themes(){
  themeSample=state.prefs.theme;
  const tile=([id,[name,detail,side,bg,tint]])=>btn('sampleTheme','',
    '<span class="miniature" style="--tone:'+tint+';--wall:'+bg+';--nav:'+side+'"><span></span><img src="marks/'+id+'.png" alt=""><em></em></span>'+
    '<span class="themeLabel"><b>'+name+'</b><small>'+detail+'</small></span>'+icon('check',16),'swatch','',id);
  modal('Themes','<div class="swatches">'+Object.entries(gambitThemes).slice(0,6).map(tile).join('')+'</div>'+
    btn('sampleTheme','sync','Match Windows appearance'+icon('check'),'matchOS','','system'),
    btn('dismiss','','Cancel','outline')+btn('saveTheme','check','Apply theme','primary'),true);
  sampleTheme(themeSample);
}
function sampleTheme(value){
  if(!Object.hasOwn(gambitThemes,value))return;
  themeSample=value;
  applyTheme();
  for(const b of document.querySelectorAll('[data-do=sampleTheme]'))b.setAttribute('aria-pressed',String(b.dataset.arg===value));
}
// Hand-drawn chess vignette. All fills follow the active interface theme.
function boardArt(){
  const squares=[];
  for(let i=0;i<8;i++) for(let j=0;j<8;j++) {
    const x=280+(i-j)*35, y=35+(i+j)*10;
    const shade=(i+j)%2?'.26':'.065';
    squares.push('<path d="M'+x+' '+y+'l35 10-35 10-35-10Z" fill="currentColor" opacity="'+shade+'"/>');
  }
  return `<svg class="opening" viewBox="0 0 560 220" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <radialGradient id="haze"><stop stop-color="white"/><stop offset=".56" stop-color="white"/><stop offset="1" stop-color="white" stop-opacity="0"/></radialGradient>
      <mask id="falloff"><ellipse cx="280" cy="129" rx="269" ry="87" fill="url(#haze)"/></mask>
      <linearGradient id="stone" x1="0" y1="0" x2=".65" y2="1"><stop stop-color="var(--accent2)"/><stop offset="1" stop-color="var(--deep)"/></linearGradient>
      <linearGradient id="ivory" x1="0" y1="0" x2=".54" y2="1"><stop stop-color="#fffbe6"/><stop offset=".59" stop-color="#ffe5b8"/><stop offset="1" stop-color="#d68b58"/></linearGradient>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".16"/><stop offset=".95" stop-color="currentColor" stop-opacity="0"/></linearGradient>
      <path id="mark" d="M0-9Q1-1 7 0Q1 1 0 9Q-1 1-7 0Q-1-1 0-9"/>
    </defs>
    <circle cx="280" cy="109" r="92" fill="url(#sky)"/>
    <path d="M175 112A105 105 0 0 1 385 112" fill="none" stroke="currentColor" stroke-width=".85" opacity=".34" stroke-dasharray="2 4"/>
    <g fill="var(--gold)"><use href="#mark" transform="translate(152 64) scale(.72)"/><use href="#mark" transform="translate(367 26)"/><use href="#mark" transform="translate(422 68) scale(.62)"/><circle cx="343" cy="18" r="2"/><circle cx="134" cy="85" r="2"/></g>
    <g mask="url(#falloff)">${squares.join('')}</g>
    <path fill="currentColor" d="M238 142L323 124L395 145L288 173Z" opacity=".24"/>
    <g transform="translate(204 13) scale(1.13)">
      <path d="M28 107L34 95Q35 84 54 69L60 58L40 64L32 62L25 70L13 59L31 37L42 28L40 10L59 22C82 20 106 32 112 65L102 59L112 88L98 82L103 96L108 107Q70 120 28 107Z" fill="url(#stone)" stroke="var(--bg)" stroke-width="3.6" stroke-linejoin="round"/>
      <path d="M59 22C84 19 106 36 112 65L102 59L112 88L95 79C95 49 80 32 59 22Z" fill="var(--deep)"/>
      <path d="M34 95Q33 85 53 69L60 58L42 64L32 62L25 70L13 59L31 37L42 28L40 10L59 22C82 33 90 46 92 79L100 95L64 101Z" fill="url(#stone)"/>
      <path d="M13 59L31 37L42 28L40 10L51 29L33 41L18 59Z" fill="var(--accent2)"/>
      <path d="M41 41L54 36L46 45Z" fill="#fff3c2"/>
      <path d="M22 55L29 52L25 57Z" fill="var(--deep)"/>
      <path d="M25 70L33 58L60 58L42 64L32 62Z" fill="var(--deep)"/>
      <path d="M38 93Q66 74 67 52Q76 66 56 84L84 95Z" fill="var(--deep)" opacity=".8"/>
      <path d="M59 22Q93 41 95 77L103 96L91 97Q89 46 59 22Z" fill="var(--accent2)"/>
      <path d="M30 103L35 94Q67 101 100 94L108 107Q69 119 28 107Z" fill="var(--deep)"/>
      <path d="M35 94Q68 101 100 94" stroke="#f2b676" stroke-width="2.2" fill="none"/>
    </g>
    <g transform="translate(164 78) scale(.74)">
      <ellipse cx="33" cy="75" rx="38" ry="8" fill="var(--deep)" opacity=".22"/>
      <path d="M18 30Q20 53 5 65L2 75Q33 85 64 75L61 65Q43 53 46 30Z" fill="url(#ivory)"/>
      <circle fill="url(#ivory)" cx="32" cy="19" r="21"/>
      <path d="M12 37Q33 42 52 37M6 66Q34 73 61 66" fill="none" stroke="#bc7751" stroke-width="3"/>
    </g>
    <g transform="translate(365 50) scale(.8)">
      <ellipse cx="37" cy="93" rx="44" ry="8" fill="var(--deep)" opacity=".23"/>
      <path d="M4 12H18V23H28V12H42V23H52V12H66V36L55 46L58 76L65 82L68 92Q35 102 2 92L5 82L12 76L15 46L4 36Z" fill="url(#ivory)"/>
      <path d="M36 12H42V23H52V12H66V36L55 46L58 76L65 82L68 92L36 97Z" fill="#ad643f" opacity=".4"/>
      <path d="M4 36H66L55 46H15Z" fill="#ac673f" opacity=".52"/>
      <path d="M5 82Q35 88 65 82" stroke="#ad6137" stroke-width="3" fill="none"/>
    </g>
  </svg>`;
}
