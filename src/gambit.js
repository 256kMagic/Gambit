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
// The home screen: three strands, one per assistant, fuse into the theme's mark.
function fusionArt(){
  const strand=(d,i)=>'<path class="strand s'+i+'" d="'+d+'" fill="none" stroke="url(#nfStrand)" stroke-width="'+(i===1?5:4)+'" stroke-linecap="round"/>';
  return `<div class="fusion-hero" aria-hidden="true"><svg viewBox="0 0 560 190" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="nfStrand" gradientUnits="userSpaceOnUse" x1="14" y1="0" x2="262" y2="0"><stop stop-color="currentColor" stop-opacity=".05"/><stop offset=".55" stop-color="currentColor" stop-opacity=".45"/><stop offset="1" stop-color="currentColor" stop-opacity=".95"/></linearGradient>
      <linearGradient id="nfBeam" gradientUnits="userSpaceOnUse" x1="298" y1="0" x2="548" y2="0"><stop stop-color="currentColor" stop-opacity=".9"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient>
      <radialGradient id="nfHalo"><stop stop-color="currentColor" stop-opacity=".24"/><stop offset=".6" stop-color="currentColor" stop-opacity=".07"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></radialGradient>
    </defs>
    <ellipse cx="280" cy="95" rx="230" ry="92" fill="url(#nfHalo)"/>
    ${['M24 34 C150 34 190 95 262 95','M14 95 H262','M24 156 C150 156 190 95 262 95'].map(strand).join('')}
    <path class="beam" d="M298 95 H548" fill="none" stroke="url(#nfBeam)" stroke-width="6" stroke-linecap="round"/>
  </svg><img data-gambit-mark src="${gambitMark()}" width="108" height="108" alt=""></div>`;
}
