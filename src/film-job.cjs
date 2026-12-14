'use strict';

// One explicit brief authorizes a single video and a single score. Keep the
// reference inside the video request. Only numeric timings cross from the
// downloaded clip into the music prompt. The original files stay intact.
const {current}=require('./core.cjs');
const assets=require('./web-assets.cjs');
const mixer=require('./film-mix.cjs');

function parseBrief(prompt){
  if(typeof prompt!=='string' || prompt.length>8000 || !prompt.isWellFormed() || prompt.includes('\0'))
    throw Error('Describe your film in up to 8,000 characters.');
  const parts=prompt.split('|').map(s=>s.trim());
  if(!parts[0] || parts.length>2 || parts[1]==='' || parts[1]?.length>7000)
    throw Error('Use /film followed by motion directions, optionally followed by | and a music brief up to 7,000 characters.');
  return {motion:parts[0],brief:parts[1] || 'Compose a cinematic instrumental with a clear, memorable motif, contrasting dynamics and a resolved ending. No vocals.'};
}

const seconds=value=>String(Number(value.toFixed(2)));
function scorePrompt(brief,{duration,hits}){
  if(!Number.isFinite(duration) || duration<=0 || !Array.isArray(hits))throw Error('Unable to measure the video.');
  const cues=hits.filter(n=>Number.isFinite(n)&&n>0&&n<duration).slice(0,12).map(seconds);
  const timing=cues.length ? 'Place clear musical accents at '+cues.join(', ')+' seconds from the start, synchronized to the action.' :
    'Use a clear pulse and a slow build into the final cadence.';
  return [brief,'Write a complete opening cue for a '+seconds(duration)+'-second film. Begin immediately without a count-in.',
    timing,'Resolve shortly before the end of the cue and let the last note ring. Music only, without added scene sounds.'].join(' ');
}

async function runFilm(host,options,{signal,start,request}){
  const chat=current(host.db);
  const {uuid,prompt,draft}=options,projectDir=chat.projectDir;
  const {motion,brief}=parseBrief(prompt);
  const initialTurns=chat.turns.length;
  const saved=[];
  function check(){
    signal.throwIfAborted();
    if(current(host.db)!==chat || chat.uuid!==uuid || chat.projectDir!==projectDir ||
      chat.turns.length!==initialTurns+saved.length || saved.some((t,i)=>chat.turns[initialTurns+i]!==t) ||
      chat.draft!==(saved.length?'':draft))
      throw Error('The film project, conversation or draft changed.');
  }
  function status(step,message){
    host.push?.('webMedia',{filmStep:step==='analyze'?'music':'mix',step,
      message,host:'On this PC',folder:film.folder,prompt,manual:false,submitted:false});
  }
  check();
  const video=assets.prepare(host,{uuid,kind:'video',prompt:motion});
  const musicFolder=assets.prepare(host,{uuid,kind:'music',prompt:brief});
  const film=assets.prepareFilm(host,{uuid,prompt});
  try{
    await mixer.preflight(signal);
    check();
    start();
    saved.push(await request(video));
    check();
    status('analyze','Video saved. Measuring the action and timing the score…');
    const videoBytes=assets.localAsset(host,saved[0].asset).bytes;
    const analysis=await mixer.analyzeVideo({bytes:videoBytes,signal});
    check();
    const music=assets.prepare(host,{uuid,kind:'music',prompt:scorePrompt(brief,analysis)});
    if(music.folderId!==musicFolder.folderId)throw Error('The project music folder changed.');
    saved.push(await request(music));
    check();
    const musicBytes=assets.localAsset(host,saved[1].asset).bytes;
    status('mix','Music saved. Aligning the score, balancing scene audio and exporting the film…');
    const mix=await mixer.mixFilm({video:videoBytes,music:musicBytes,analysis,signal});
    check();
    assets.commitFilm(host,film,{...mix,duration:analysis.duration,hits:analysis.hits});
  }catch(error){
    const reason=signal.aborted?'Film stopped. Check Gemini before sending another request.':
      error.code?'Check the media tools and project folder.':error.message;
    const progress=['',' The original video is saved.',' The original video and music are saved.'][saved.length];
    throw Error(reason+progress);
  }
}

module.exports={runFilm,parseBrief,scorePrompt};
