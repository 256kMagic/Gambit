'use strict';
// Local film scoring. No path, executable, filter graph or shell fragment
// comes from a prompt, renderer or website.
const fs = require('node:fs/promises');
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const path = require('node:path');
const os = require('node:os');
const { detect } = require('./file-detect.cjs');
const packaged = path.basename(path.dirname(__dirname)) === 'app.asar';
const exe = path.join(__dirname,packaged?'../../../..':'../dist','tools/gambit-media/ffmpeg.exe');
const digest = '3256173f3f8bffd7df12227c68adf68025edb1832273a9530688a7bb1ed8edec';
const maxBytes = 64*1024*1024;
const modes = new Map([['mp4','mov'],['webm','matroska'],['mp3','mp3'],['m4a','mov'],
  ['wav','wav'],['ogg','ogg'],['opus','ogg']]);
const cache = new WeakMap();
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const clamp = (n,lo,hi)=>Math.min(hi,Math.max(lo,n));

function source(bytes,kind){
  if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>maxBytes)throw Error('Invalid film source size.');
  const info=detect(bytes), format=modes.get(info.format);
  if(!format||info.kind!==kind)throw Error('Unsupported film source format.');
  return {bytes,format};
}

async function preflight(signal){
  signal?.throwIfAborted();
  const binary=await fs.realpath(exe);
  if(path.relative(exe,binary)||!((await fs.lstat(exe)).isFile()))throw Error('The offline converter is unavailable.');
  const reader=await fs.open(binary,'r'), h=createHash('sha256');
  try{
    for await(const chunk of reader.createReadStream({autoClose:false,highWaterMark:1024*1024})){
      signal?.throwIfAborted();
      h.update(chunk);
    }
  }finally{await reader.close();}
  if(h.digest('hex')!==digest)throw Error('The offline converter could not be verified.');
}

async function work(signal,fn){
  await preflight(signal);
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'gambit-film-'));
  const files=[];
  async function stage(item){
    signal?.throwIfAborted();
    const file=path.join(dir,String(files.length));
    const fd=await fs.open(file,'wx',0o600);
    files.push(file);
    try{if(item)await fd.writeFile(item.bytes,{signal});}finally{await fd.close();}
    return {file,format:item?.format};
  }
  try{return await fn(stage);}
  finally{
    for(const file of files)await fs.unlink(file).catch(()=>{});
    await fs.rmdir(dir).catch(()=>{});
  }
}

// Only inherited, seekable descriptors. Disallow playlists, external tracks,
// URL inputs and nested protocols. Use a fixed demuxer per verified source.
async function run(inputs,args,signal,{output,optionalAudio=false}={}){
  signal?.throwIfAborted();
  const fds=[];
  const open=async(file,mode)=>{const f=await fs.open(file,mode);fds.push(f);return f.fd;};
  try{
    const stdio=[await open(inputs[0].file,'r'),output?await open(output.file,'r+'):'pipe','pipe'];
    if(inputs.length===2)stdio.push(await open(inputs[1].file,'r'));
    const cmd=['-nostdin','-hide_banner','-loglevel','error','-xerror','-max_alloc','134217728',
      '-filter_threads','2','-filter_complex_threads','2'];
    for(const [i,{format}] of inputs.entries())cmd.push('-threads','2','-max_streams','16',
      '-max_pixels','33554432','-protocol_whitelist','fd','-probesize','8388608','-analyzeduration','15000000',
      '-f',format,...(format==='mov'?['-enable_drefs','0','-use_absolute_path','0']:[]),
      '-fd',i?'3':'0','-i','fd:');
    signal?.throwIfAborted();
    const child=spawn(exe,[...cmd,...args],{stdio,cwd:path.dirname(exe),windowsHide:true,
      shell:false,env:{SystemRoot:process.env.SystemRoot}});
    const chunks=[];
    let size=0,err='',stopped=false;
    const stop=()=>{stopped=true;child.kill('SIGKILL');};
    const timer=setTimeout(stop,45000);
    signal?.addEventListener('abort',stop,{once:true});
    try{
      child.stdout?.on('data',part=>{
        size+=part.length;
        if(size>10*1024*1024)stop();else chunks.push(part);
      });
      child.stderr.on('data',part=>{if(err.length<4096)err+=part.toString();});
      const code=await new Promise((resolve,reject)=>{
        child.once('error',reject);
        child.once('close',resolve);
      });
      signal?.throwIfAborted();
      if(stopped)throw Error('Film processing exceeded its time or data limit.');
      if(code!==0){
        if(optionalAudio && /Stream map ['"]?(?:0:a:0)?['"]? matches no streams/i.test(err))return null;
        throw Error('Nyquest Maxwell could not decode or mix the downloaded media.');
      }
      return Buffer.concat(chunks);
    }finally{
      clearTimeout(timer);
      signal?.removeEventListener('abort',stop);
    }
  }finally{await Promise.all(fds.map(f=>f.close()));}
}

// 10 ms RMS envelopes. A first difference emphasizes short, sharp attacks
// while the broadband envelope keeps lower notes and wooden taps audible.
async function envelope(input,signal,video=false){
  const pcm=await run([input],['-map','0:a:0','-t',video?'61':'300','-ac','1','-ar','12000',
    '-f','s16le','pipe:1'],signal,{optionalAudio:video});
  if(!pcm)return null;
  const samples=new Int16Array(pcm.buffer,pcm.byteOffset,pcm.length/2);
  const power=[],edge=[];
  let peak=0;
  for(let i=0;i+120<=samples.length;i+=120){
    let sum=0,hi=0;
    for(let j=i;j<i+120;j++){
      const x=samples[j]/32768;
      sum+=x*x;
      hi+=(x-(samples[j-1]||0)/32768)**2;
    }
    power.push(sum/120);
    edge.push((sum+hi*3)/120);
    peak=Math.max(peak,sum/120);
  }
  const strength=edge.map((v,i)=>{
    let prior=0;
    for(let k=i-10;k<i;k++)prior+=edge[k]||0;
    const rise=Math.log10((v+1e-8)/(prior/10+1e-8));
    return Math.max(0,rise)*Math.pow(v,0.35);
  });
  const attacks=[];
  for(let i=1;i<strength.length-1;i++){
    if(strength[i]>.0001 && strength[i]>strength[i-1] && strength[i]>=strength[i+1])
      attacks.push(i);
  }
  attacks.sort((a,b)=>strength[b]-strength[a]);
  return {power,peak,attacks,strength};
}

// If the clip is silent, look for transitions from movement to rest in
// low-resolution luminance samples. A static shot has no invented cue points.
function motion(frames){
  const delta=[0],area=40*24;
  for(let i=area;i<frames.length;i+=area){
    let sum=0;
    for(let k=i;k<i+area;k++)sum+=Math.abs(frames[k]-frames[k-area]);
    delta.push(sum/area);
  }
  const candidates=[];
  for(let i=10;i+10<delta.length;i++){
    let before=0,after=0;
    for(let j=0;j<10;j++){before+=delta[i-j];after+=delta[i+j+1];}
    if(before>18 && before>after*2.4)candidates.push({time:i/50,value:before-after});
  }
  candidates.sort((a,b)=>b.value-a.value);
  const hits=[];
  for(const c of candidates){
    if(c.value<candidates[0].value*.4 || hits.length>=4)break;
    if(hits.every(t=>Math.abs(t-c.time)>.75))hits.push(c.time);
  }
  return hits.sort((a,b)=>a-b);
}

async function inspect(input,signal){
  const frames=await run([input],['-map','0:V:0','-t','61','-vf','scale=40:24,format=gray,fps=50',
    '-threads:v','1','-f','rawvideo','pipe:1'],signal);
  const duration=frames.length/(40*24*50);
  if(duration<.4||duration>60)throw Error('Use a video between 0.4 and 60 seconds for scoring.');
  const sound=await envelope(input,signal,true);
  let hits=[];
  if(sound?.peak>0.000003){
    const {attacks,power,peak,strength}=sound;
    for(const i of attacks){
      if(hits.length>=5||strength[i]<strength[attacks[0]]*.15)break;
      if(i<12||i>=100*duration-6||power[i]<peak*.025)continue;
      if(hits.every(t=>Math.abs(t-i/100)>.6))hits.push(i/100);
    }
  }
  let detector='audio';
  if(!hits.length){hits=motion(frames); detector=hits.length?'motion':'none';}
  return {duration,hits:hits.sort((a,b)=>a-b),hasAudio:!!sound,detector};
}

async function analyzeVideo({bytes,signal}){
  signal?.throwIfAborted();
  const video=source(bytes,'video');
  const result=await work(signal,async stage=>inspect(await stage(video),signal));
  Object.freeze(result.hits);
  cache.set(result,hash(bytes));
  return Object.freeze(result);
}

// Compare salient musical attacks against every cue, allowing a slight
// pitch-preserving tempo adjustment. Prefer natural speed, an audible
// opening, and a phrase that falls away toward the end of the shot.
function place({duration,hits},{power,attacks,strength,peak}){
  if(power.length<25||peak<1e-8)throw Error('The soundtrack is empty or silent.');
  const prefix=[0];
  for(const p of power)prefix.push(prefix.at(-1)+p);
  const average=(start,end)=>(prefix[Math.min(end,power.length)]-prefix[start])/Math.max(1,Math.min(end,power.length)-start);
  const length=Math.round(duration*100),levels=new Float32Array(power.length);
  const norm=strength[attacks[0]]||1;
  for(const i of attacks)for(let j=-5;j<=5;j++){
    const k=i+j;
    if(k>=0&&k<levels.length)levels[k]=Math.max(levels[k],Math.sqrt(strength[i]/norm)*(1-Math.abs(j)/6));
  }
  let best;
  function consider(start,rate){
    const end=start+Math.round(length*rate);
    if(start<0||end>power.length && !(start===0&&rate===1))return;
    const energy=average(start,end);
    const tail=average(Math.max(start,Math.min(end,power.length)-50),end);
    const opening=average(start,Math.min(end,start+65));
    let score=-Math.abs(1-rate)*3+.1*clamp(1-tail/(energy+1e-10),-1,1)
      -.12*start/power.length + (start===0?.045:0);
    if(energy<peak*.003)score-=.8;
    if(opening<energy*.03)score-=.24;
    let matched=0;
    for(const t of hits){
      const weight=levels[start+Math.round(t*100*rate)]||0;
      score+=weight;
      if(weight>.13)matched++;
    }
    if(!best||score>best.score)best={score,matched,offset:start/100,rate,energy};
  }
  consider(0,1);
  if(power.length>=length){
    for(const i of attacks.slice(0,180)){
      if(!hits.length)consider(Math.max(0,i-8),1);
      for(const t of hits)for(let speed=970;speed<=1030;speed+=2){
        const rate=speed/1000;
        consider(i-Math.round(t*100*rate),rate);
      }
    }
  }
  return best;
}

async function mixFilm({video,music,analysis,signal}){
  signal?.throwIfAborted();
  const v=source(video,'video'),m=source(music,'audio');
  return work(signal,async stage=>{
    const clip=await stage(v),track=await stage(m);
    const info=cache.get(analysis)===hash(video)?analysis:await inspect(clip,signal);
    const {duration,hits,hasAudio}=info;
    const musicData=await envelope(track,signal);
    const {offset,rate,matched,energy}=place(info,musicData);
    const gain=clamp(-20-10*Math.log10(energy+1e-10),-18,10).toFixed(2);
    const fade=Math.min(1.15,duration*.12);
    const loop=musicData.power.length<duration*100?'aloop=loop=-1:size='+musicData.power.length*480+',':'';
    const filter='[1:a:0]atrim=start='+offset+',asetpts=PTS-STARTPTS,aresample=48000,'+
      'aformat=channel_layouts=stereo,'+loop+(rate===1?'':'atempo='+rate+',')+
      'apad=whole_dur='+duration+',atrim=duration='+duration+',volume='+gain+'dB,'+
      'afade=t=in:d=0.065:curve=hsin,afade=t=out:st='+(duration-fade).toFixed(3)+':d='+fade.toFixed(3)+':curve=hsin'+
      (hasAudio?'[song];[0:a:0]aresample=48000,asetpts=PTS-STARTPTS,atrim=duration='+duration+
        ',afade=t=out:st='+(duration-.1).toFixed(3)+':d=0.1[fx];[song][fx]amix=inputs=2:duration=first:normalize=0':'')+
      ',alimiter=limit=0.83:attack=5:release=65:latency=1:level=0,atrim=duration='+duration+'[mix]';
    const output=await stage();
    // Copy all original video packets, including the final GOP. Only audio
    // is re-encoded. This also avoids a lossy preview transcode of the source.
    await run([clip,track],['-filter_complex',filter,'-map','0:V:0','-map','[mix]',
      '-map_metadata','-1','-map_metadata:s','-1','-map_chapters','-1',
      '-c:v','copy','-c:a','aac','-b:a','256k','-ar','48000','-ac','2',
      '-fs',String(maxBytes),'-f','mp4','fd:'],signal,{output});
    const stat=await fs.lstat(output.file);
    if(!stat.isFile()||!stat.size||stat.size>=maxBytes)throw Error('The finished film must fit within 64 MiB.');
    const check=await run([{...output,format:'mov'}],['-map','0:V:0','-map','0:a:0','-progress','pipe:1',
      '-f','null','-'],signal);
    const measured=Number([...check.toString().matchAll(/out_time_us=(\d+)/g)].at(-1)?.[1])/1e6;
    if(!Number.isFinite(measured)||Math.abs(measured-duration)>.1)throw Error('The finished film duration could not be verified.');
    const bytes=await fs.readFile(output.file,{signal});
    if(source(bytes,'video').format!=='mov')throw Error('The finished film did not pass MP4 validation.');
    return {bytes,offset,rate,duration,hits,matched};
  });
}
module.exports={preflight,analyzeVideo,mixFilm};
