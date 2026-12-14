'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const path=require('node:path');
const {existsSync}=require('node:fs');
const {analyzeVideo,mixFilm,preflight}=require('../src/film-mix.cjs');
const {detect}=require('../src/file-detect.cjs');
const exe=path.resolve(__dirname,'../dist/tools/gambit-media/ffmpeg.exe');
const windows={skip:process.platform!=='win32'||!existsSync(exe)?'Windows media engine not staged':false};
function sample(args){
  return execFileSync(exe,['-hide_banner','-nostdin','-loglevel','error',...args,'pipe:1'],{windowsHide:true});
}
function pulse(t0,t1,length){
  return 'aevalsrc=if(between(t\\,'+t0+'\\,'+(t0+.05)+')+between(t\\,'+t1+'\\,'+(t1+.05)+')\\,0.5*sin(2*PI*t*650)\\,0):s=48000:d='+length;
}
function movie(sound){
  return sample(['-f','lavfi','-i','color=c=blue:s=120x90:r=20:d=2',
    ...(sound?['-f','lavfi','-i',sound,'-c:a','libopus']:[]),'-c:v','libvpx-vp9','-f','webm']);
}
function song(input){return sample(['-f','lavfi','-i',input,'-c:a','libmp3lame','-f','mp3']);}

test('a shot with sharp impacts matches two offset musical accents and retains the original timing',windows,async()=>{
  await preflight();
  const video=movie(pulse(.4,1.25,2)),music=song(pulse(.8,1.65,3.5));
  const analysis=await analyzeVideo({bytes:video});
  assert.equal(analysis.detector,'audio');
  assert.equal(analysis.hits.length,2);
  assert(Math.abs(analysis.hits[0]-.4)<.04 && Math.abs(analysis.hits[1]-1.25)<.04);
  const result=await mixFilm({video,music,analysis});
  assert.equal(result.matched,2);
  assert(Math.abs(result.offset-.4)<.05);
  assert(Math.abs(result.duration-2)<.05);
  assert.equal(detect(result.bytes).format,'mp4');
});

test('silent static film and shorter music loop to a complete MP4 without fabricated hits',windows,async()=>{
  const video=movie(),music=song('sine=frequency=440:duration=0.7');
  const analysis=await analyzeVideo({bytes:video});
  assert.equal(analysis.hasAudio,false);
  assert.deepEqual(analysis.hits,[]);
  const result=await mixFilm({video,music,analysis});
  assert.equal(result.matched,0);
  assert.equal(result.offset,0);
  assert.equal(detect(result.bytes).format,'mp4');
  const recheck=await analyzeVideo({bytes:result.bytes});
  assert(recheck.hasAudio);
  assert(Math.abs(recheck.duration-2)<.05);
  await assert.rejects(mixFilm({video,music:song('anullsrc=r=48000:d=2'),analysis}),/silent/);
});

test('rejected media and canceled requests cannot run a mix',async()=>{
  const bytes=Buffer.from('#EXTM3U\n#EXTINF:10,\nhttps://example.org/fragment.mp4');
  await assert.rejects(analyzeVideo({bytes}),/Unsupported/);
  await assert.rejects(mixFilm({video:bytes,music:bytes}),/Unsupported/);
  const signal=AbortSignal.abort();
  for(const request of [preflight(signal),analyzeVideo({bytes,signal}),mixFilm({signal})])
    await assert.rejects(request,{name:'AbortError'});
});
