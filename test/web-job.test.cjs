'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { setImmediate: tick } = require('node:timers/promises');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { Host } = require('../src/host.cjs');
const { current, thread } = require('../src/core.cjs');
const { createProject } = require('../src/projects.cjs');
const assets = require('../src/web-assets.cjs');
const { maxBytes, localAsset } = assets;
const { generate, downloadInfo } = require('../src/web-job.cjs');
const page = require('../src/gemini-page.cjs');

// The browser, page driver and download events are local doubles. The job,
// host lock, profile save, staging and accepted file writes are the real code.
const png = fs.readFileSync(path.join(__dirname, '../src/marks/ink.png'));
const wav = Buffer.from('RIFF1234WAVEfmt ');
const originalDraft = 'Create an image of a harbor.';

class Download extends EventEmitter {
  constructor(options = {}) {
    super();
    Object.assign(this, {
      name: 'untrusted filename.png', mime: 'image/png', total: png.length,
      received: 0, cancels: 0
    }, options);
  }
  getMimeType() { return this.mime; }
  getFilename() { return this.name; }
  getTotalBytes() { return this.total; }
  getReceivedBytes() { return this.received; }
  setSavePath(target) { this.target = target; }
  cancel() { this.cancels++; }
  done(bytes = png, status = 'completed') {
    if (bytes) {
      fs.writeFileSync(this.target, bytes, { flag: 'wx' });
      this.received = bytes.length;
    }
    this.emit('done', {}, status);
  }
}

function fixture(t) {
  const scratch = fs.mkdtempDisposableSync(path.join(__dirname, 'gemini-job-'));
  const temp = path.join(scratch.path, 'downloads-in-progress');
  fs.mkdirSync(temp);
  t.mock.method(os, 'tmpdir', () => temp);
  const runs = [];
  const f = {
    temp, dir: scratch.path, mounts: 0, closes: 0, external: 0,
    pages: [], states: [], picks: [], web: {}, load: Promise.withResolvers(),
    mediaReady: t.mock.fn(() => () => {})
  };
  const blocked = t.mock.fn(() => { throw Error('Unexpected provider request'); });
  t.mock.method(globalThis, 'fetch', blocked);
  const config = {
    dir: scratch.path, mediaDir: path.join(scratch.path, 'media'),
    vault: {
      isEncryptionAvailable: () => true,
      encryptString: value => Buffer.from(value).reverse(),
      decryptString: bytes => Buffer.from(bytes).reverse().toString('utf8')
    },
    cli: { runCli: blocked }, api: { runApi: blocked }, mediaGenerate: blocked,
    push: (name, data) => { if (name === 'webMedia') f.states.push(data); }
  };
  const host = f.host = new Host(config);
  const chat = f.chat = current(host.db);
  chat.draft = originalDraft;
  chat.notes = 'private note';
  host.db.usage.push({ id: 'codex', state: 'ok', at: 42 });
  const usage = structuredClone(host.db.usage);
  host.save();
  f.reopen = () => new Host(config);
  host.mountGemini = (kind, job) => {
    f.mounts++;
    f.kind = kind;
    f.job = job;
    return {
      web: f.web, load: () => f.load.promise, mediaReady: f.mediaReady,
      close() { f.closes++; if (f.closeError) throw f.closeError; },
      external: async () => { f.external++; },
      pick: async extensions => { f.picks.push(extensions); return f.choice; }
    };
  };
  t.mock.method(page, 'runPage', async (_web, args) => {
    f.pages.push(args);
    return f.driver?.(args);
  });
  f.args = { uuid: chat.uuid, kind: 'image', prompt: 'A harbor.', fromChat: true, draft: originalDraft };
  f.run = (options = {}) => {
    const pending = host.command('webGenerate', { ...f.args, ...options });
    pending.catch(() => {}); // Preserve the original rejection for the assertion.
    runs.push(pending);
    return pending;
  };
  f.action = action => host.command('webMediaAction', { action });
  f.file = (name, bytes) => {
    const file = path.join(scratch.path, name);
    fs.writeFileSync(file, bytes);
    return file;
  };
  t.after(async () => {
    try {
      host.webJob?.abort();
      f.load.resolve();
      await Promise.allSettled(runs);
      assert.equal(blocked.mock.callCount(), 0);
      assert.deepEqual(host.db.usage, usage);
      assert(!host.webJob && !host.active);
      assert.equal(f.closes, f.mounts);
    } finally {
      assert.equal(path.dirname(scratch.path), __dirname);
      assert.match(path.basename(scratch.path), /^gemini-job-[a-z0-9]{6}$/i);
      scratch.remove();
    }
  });
  return f;
}

test('download metadata gates MIME, suffix, job type and reported size before a path is allocated', () => {
  for (const [name, mime, kind, ext] of [
    ['image.PNG', 'image/png', 'image', 'png'],
    ['no-extension', 'image/jpeg', 'image', 'jpg'],
    ['result.mp4', 'VIDEO/MP4; codecs=avc1', 'video', 'mp4'],
    ['sound.ogg', 'audio/ogg; codecs=opus', 'music', 'ogg'],
    ['voice.wav', 'audio/x-wav', 'music', 'wav'],
    ['track.m4a', 'audio/mp4', 'music', 'm4a']
  ]) {
    assert.deepEqual(downloadInfo(new Download({ name, mime, total: maxBytes }), kind),
      { ext, mime: mime.toLowerCase().split(';')[0] });
  }
  for (const options of [
    { name: 'result.png.exe' }, { name: 'plain.svg', mime: 'image/svg+xml' },
    { mime: 'image/jpeg' }, { mime: 'application/octet-stream' }, { mime: 'text/html' },
    { name: 'video.mp4', mime: 'video/mp4' }, { total: maxBytes + 1 }
  ]) assert.equal(downloadInfo(new Download(options), 'image'), null);
});

test('busy hosts, stale selections, absent permission and stale drafts do not mount or submit', async t => {
  const f = fixture(t);
  const { host } = f;
  for (const key of ['lock', 'active', 'webJob']) {
    const previous=host[key];
    host[key] = true;
    try { await assert.rejects(generate(host, f.args), /Finish/); }
    finally { host[key]=previous; }
  }
  await assert.rejects(f.run({ automatic: true, auto: true }), /Review/);
  assert.notEqual(host.db.prefs.autoWebMedia, true);
  await assert.rejects(f.run({ draft: 'stale' }), /draft changed/);
  await assert.rejects(f.run({ uuid: 'other' }), /conversation/);
  await assert.rejects(f.run({ prompt: ' ' }), /8,000/);
  await assert.rejects(f.action('import'), /ended/);
  delete host.mountGemini;
  await assert.rejects(f.run(), /unavailable/);
  assert.equal(f.mounts, 0);
  assert.equal(f.pages.length, 0);
  assert.equal(f.chat.draft, originalDraft);
});

test('settings persistence failure rolls back consent and mounting failure releases the host', async t => {
  const f = fixture(t);
  f.host.db.prefs.autoWebMedia = false;
  t.mock.method(f.host, 'save', () => { throw Error('save failed'); }, { times: 1 });
  await assert.rejects(f.run({ auto: true }), /save failed/);
  assert.equal(f.host.db.prefs.autoWebMedia, false);
  f.host.mountGemini = () => { throw Error('tab unavailable'); };
  await assert.rejects(f.run(), /tab unavailable/);
  assert.equal(f.chat.draft, originalDraft);
  assert.deepEqual(f.chat.turns, []);
});

test('denied automation and stale drafts reject before probing, creating folders or changing preferences', async t => {
  const f = fixture(t);
  const probe = t.mock.method(require('../src/web-assets.cjs'), 'prepare');
  f.host.db.prefs.autoWebMedia = false;
  await assert.rejects(f.run({ automatic: true, auto: true }), /Review/);
  assert(!fs.existsSync(f.host.mediaDir));
  const project = f.chat.projectDir = createProject(f.host.projectRoot, 'Review first');
  await assert.rejects(f.run({ draft: 'previous draft', auto: true }), /draft changed/);
  assert.deepEqual(fs.readdirSync(path.join(project, 'Assets')), []);
  assert.equal(probe.mock.callCount(), 0);
  assert.equal(f.host.db.prefs.autoWebMedia, false);
  assert.equal(f.mounts, 0);
  assert.equal(f.chat.draft, originalDraft);
});

test('a disposed browser cannot turn a successful save into a retry or mask a later cancellation', async t => {
  const f = fixture(t);
  f.closeError = Error('Chromium already disposed this view');
  const run = f.run();
  await f.action('takeover');
  const item = new Download();
  assert(f.job.download(item));
  item.done();
  const result = await run;
  assert.equal(f.closes, 1);
  assert(!f.host.active && !f.host.webJob);
  assert.equal(result.chat.draft, '');
  assert.equal(result.chat.turns.length, 1);
  const reopened = f.reopen();
  assert.deepEqual(current(reopened.db).turns, result.chat.turns);
  assert.deepEqual(localAsset(reopened, result.chat.turns[0].asset).bytes, png);
  assert.equal(f.mounts, 1);
  assert.deepEqual(fs.readdirSync(f.host.mediaDir), [result.chat.turns[0].asset.name]);
  const next = f.run({ fromChat: false });
  f.job.abort();
  await assert.rejects(next, /stopped/);
  assert.equal(f.closes, 2);
  assert.equal(f.chat.turns.length, 1);
});

test('takeover before page load prevents automatic submission, stages one download and commits once', async t => {
  const f = fixture(t);
  const run = f.run();
  const { host, job } = f;
  assert.equal(f.kind, 'image');
  assert.equal(job.armed(), false);
  assert.equal(job.download(new Download()), false);
  await assert.rejects(f.action('external'), /unavailable/);
  await assert.rejects(f.action('import'), /unavailable/);
  for (const op of ['new', 'webGenerate', 'send', 'mediaMake', 'switch']) {
    await assert.rejects(host.command(op), /Finish or stop/);
  }
  await f.action('takeover');
  f.load.resolve();
  await tick();
  assert.equal(f.pages.length, 0);
  assert.equal(job.armed(), true);
  await f.action('external');
  assert.equal(f.external, 1);
  const item = new Download({ name: '../../unsolicited.png' });
  assert(job.download(item));
  assert.equal(path.dirname(path.dirname(item.target)), f.temp);
  assert.match(path.basename(path.dirname(item.target)), /^gambit-export-[\w-]{6}$/);
  assert.equal(path.basename(item.target), 'output.part');
  assert.equal(job.armed(), false);
  assert.equal(job.download(new Download()), false);
  await assert.rejects(f.action('import'), /Wait/);
  item.done();
  item.emit('done', {}, 'completed');
  const result = await run;
  assert.deepEqual(fs.readdirSync(f.temp), []);
  assert.equal(result.chat.draft, '');
  assert.equal(result.chat.turns.length, 1);
  const [turn] = result.chat.turns;
  assert.equal(turn.model, 'Gemini web');
  assert.equal(turn.question, f.args.prompt);
  assert.match(turn.asset.name, /^Gambit-image-.*\.png$/);
  const reopened = f.reopen();
  assert.deepEqual(localAsset(reopened, current(reopened.db).turns[0].asset).bytes, png);
  assert.equal(job.download(new Download()), false);
  await assert.rejects(f.action('takeover'), /ended/);
});

test('automatic dispatch requires saved opt-in, arms once, and never retries after a page interruption', async t => {
  const f = fixture(t);
  f.host.db.prefs.autoWebMedia = true;
  f.driver = ({ kind, prompt, ready, status }) => {
    assert.equal(kind, 'image');
    assert.equal(prompt, 'A harbor.');
    status('Checking');
    ready();
    assert.throws(ready, /already running/);
  };
  const run = f.run({ automatic: true });
  f.load.resolve();
  await tick();
  assert.equal(f.pages.length, 1);
  assert.equal(f.states.at(-1).step, 'download');
  assert(f.states.at(-1).submitted && f.job.armed());
  f.job.page('gemini.google.com', 'Page interrupted.');
  assert(f.states.at(-1).manual);
  assert.equal(f.states.at(-1).host, 'gemini.google.com');
  assert(f.pages[0].signal.aborted);
  assert.throws(f.pages[0].ready);
  await f.action('takeover');
  assert.match(f.states.at(-1).message, /before sending/);
  f.job.blocked();
  assert.match(f.states.at(-1).message, /unsupported location/);
  f.choice = f.file('answer.png', png);
  await f.action('import');
  await run;
  assert.equal(f.pages.length, 1);
  assert.equal(f.mounts, 1);
  assert.equal(f.chat.turns.length, 1);
  assert(!JSON.stringify(f.states).includes('private note'));
});

test('unknown loading failures are sanitized and allow a reviewed result without retrying the page', async t => {
  const f = fixture(t);
  const run = f.run({ fromChat: false, auto: true });
  f.load.reject(Error('https://example.invalid/private?code=secret'));
  await tick();
  assert.equal(f.states.at(-1).step, 'help');
  assert(!JSON.stringify(f.states).includes('secret'));
  assert(f.job.armed());
  assert.equal(f.pages.length, 0);
  f.choice = f.file('offline.png', png);
  await f.action('import');
  await run;
  assert.equal(f.chat.draft, originalDraft);
  assert.equal(f.reopen().db.prefs.autoWebMedia, true);
});

test('invalid downloads, bad signatures, interruption and a save failure keep the draft and allow one valid retry', async t => {
  const f = fixture(t);
  const run = f.run();
  const { job, chat, host } = f;
  await f.action('takeover');
  assert.equal(job.download(new Download({ mime: 'text/html' })), false);
  assert.equal(job.download(new Download({ setSavePath() { throw Error('private details'); } })), false);
  assert(!JSON.stringify(f.states).includes('private details'));
  for (const [bytes, status] of [[null, 'completed'], [png, 'interrupted'], [Buffer.from('<html>'), 'completed']]) {
    const item = new Download();
    assert(job.download(item));
    item.done(bytes, status);
    assert.equal(f.states.at(-1).step, 'help');
    assert.equal(chat.draft, originalDraft);
    assert(job.armed());
    assert.deepEqual(chat.turns, []);
    assert.deepEqual(fs.readdirSync(f.temp), []);
  }
  const growing = new Download({ total: 0 });
  assert(job.download(growing));
  growing.received = maxBytes + 1;
  growing.emit('updated');
  assert.equal(growing.cancels, 1);
  growing.emit('done', {}, 'completed');
  assert(job.armed());
  assert.deepEqual(chat.turns, []);
  t.mock.method(host, 'save', () => { throw Error('profile unavailable'); }, { times: 1 });
  const failing = new Download();
  assert(job.download(failing));
  failing.done();
  assert.equal(chat.draft, originalDraft);
  assert.deepEqual(fs.readdirSync(host.mediaDir), []);
  const valid = new Download();
  assert(job.download(valid));
  valid.done();
  await run;
  assert.equal(chat.draft, '');
  assert.equal(chat.turns.length, 1);
  assert.equal(f.pages.length, 0);
  assert.equal(f.mounts, 1);
});

test('manual import filters by type, preserves a newer draft and saves only to the ticket’s original project', async t => {
  const f = fixture(t);
  const { chat, host } = f;
  const project = chat.projectDir = createProject(host.projectRoot, 'Harbor');
  const run = f.run({ kind: 'music', prompt: 'Instrumental harbor theme' });
  await f.action('takeover');
  for (const file of [undefined, f.file('image.png', png), f.file('bad.wav', png), 'relative.wav']) {
    f.choice = file;
    await f.action('import');
    assert(f.job.armed());
    assert.equal(chat.draft, originalDraft);
    assert.deepEqual(chat.turns, []);
  }
  assert.deepEqual(f.picks[0].sort(), ['m4a', 'mp3', 'ogg', 'wav']);
  f.choice = f.file('theme.WAV', wav);
  const other = thread('claude');
  host.db.threads.push(other);
  host.db.active = other.uuid;
  await f.action('import');
  assert.equal(host.db.active, other.uuid);
  assert.equal(chat.draft, originalDraft);
  assert.deepEqual(other.turns, []);
  host.db.active = chat.uuid;
  chat.projectDir = createProject(host.projectRoot, 'Different');
  await f.action('import');
  assert.deepEqual(chat.turns, []);
  chat.projectDir = project;
  chat.draft = 'Edited while waiting';
  await f.action('import');
  await run;
  const saved = localAsset(host, chat.turns[0].asset);
  assert.deepEqual(saved.bytes, wav);
  assert.equal(path.dirname(saved.file), path.join(project, 'Assets', 'Music'));
  assert.equal(chat.draft, 'Edited while waiting');
  assert.deepEqual(fs.readFileSync(f.choice), wav);
});

test('stopping during load closes exactly once and ignores a late load or download', async t => {
  const f = fixture(t);
  const run = f.run();
  await f.host.command('stop');
  await assert.rejects(run, /stopped/);
  f.load.resolve();
  await tick();
  assert.equal(f.pages.length, 0);
  assert.equal(f.job.download(new Download()), false);
  assert.equal(f.closes, 1);
  assert.equal(f.chat.draft, originalDraft);
  assert.deepEqual(f.chat.turns, []);
});

test('cancelling a picker defers no import, and concurrent actions cannot claim the same result', async t => {
  const f = fixture(t);
  const run = f.run();
  await f.action('takeover');
  const picked = Promise.withResolvers();
  f.choice = picked.promise;
  const importing = f.action('import');
  assert(!f.job.armed());
  assert.equal(f.job.download(new Download()), false);
  await assert.rejects(f.action('import'), /Wait/);
  f.job.abort();
  await assert.rejects(run, /stopped/);
  picked.resolve(f.file('late.png', png));
  await importing;
  assert.equal(f.chat.draft, originalDraft);
  assert.deepEqual(f.chat.turns, []);
  assert.deepEqual(fs.readdirSync(f.host.mediaDir), []);
});

test('cancel an active download and clean only the coordinator’s partial files', async t => {
  const f = fixture(t);
  const run = f.run();
  await f.action('takeover');
  const item = new Download();
  assert(f.job.download(item));
  const dir = path.dirname(item.target);
  fs.writeFileSync(item.target, png);
  fs.writeFileSync(item.target + '.crdownload', 'partial');
  fs.writeFileSync(path.join(dir, 'unrelated'), 'leave alone');
  f.job.abort();
  await assert.rejects(run, /stopped/);
  assert.equal(item.cancels, 1);
  item.emit('done', {}, 'completed');
  assert.deepEqual(fs.readdirSync(dir), ['unrelated']);
  assert.deepEqual(f.chat.turns, []);
  assert.equal(f.chat.draft, originalDraft);
});

test('the deadline ends an unattended job without a second submission or a lost draft', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture(t);
  f.driver = ({ ready }) => ready();
  const run = f.run();
  f.load.resolve();
  await tick();
  assert.equal(f.job.armed(), true);
  t.mock.timers.tick(12 * 60 * 1000);
  await assert.rejects(run, /timed out/);
  assert.equal(f.pages.length, 1);
  assert(f.pages[0].signal.aborted);
  assert.equal(f.chat.draft, originalDraft);
  assert.deepEqual(f.chat.turns, []);
});

function recoveryFixture(t) {
  const f = fixture(t);
  f.recoveries = [];
  t.mock.method(page, 'recoverPage', async (web, options) => {
    f.recoveries.push({ web, options });
    return f.recoveryDriver?.(options);
  });
  f.recover = (options = {}) => f.run({ recover: true, ...options });
  t.after(() => {
    assert.equal(f.pages.length, 0, 'Recovery must never run the generation driver');
    assert(!f.states.some(state => state.submitted));
  });
  return f;
}

// Issue real local asset tickets for synthetic files. No renderer-supplied
// filename, MIME type or bytes should be used as an animation reference.
function seedImage(f, tag) {
  const bytes = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from(tag)]);
  const ticket = assets.prepare(f.host, { uuid: f.chat.uuid, kind: 'image', prompt: tag });
  const referenceIndex = f.chat.turns.length;
  const { asset } = assets.commit(f.host, ticket, { bytes, ext: 'png', mime: 'image/png' });
  return { bytes, asset, ref: { referenceIndex, referenceHash: asset.hash } };
}

function animationRequest(f) {
  const prompt = 'Move the clouds slowly.';
  const draft = f.chat.draft = '/animate ' + prompt;
  return { kind: 'video', prompt, draft };
}

function setupFilm(t){
  const f=fixture(t);
  f.chat.projectDir=createProject(f.host.projectRoot,'Film');
  const {ref,bytes}=seedImage(f,'hero');
  const prompt='Hop twice. | Play a waltz.';
  const draft=f.chat.draft='/film '+prompt;
  f.host.db.prefs.autoWebMedia=true;
  f.film={kind:'video',film:true,automatic:true,...ref,prompt,draft};
  const mixer=require('../src/film-mix.cjs');
  f.clip=Buffer.from('000000186674797069736f6d0000020069736f6d6d703432','hex');
  t.mock.method(mixer,'preflight',async signal=>signal.throwIfAborted());
  t.mock.method(mixer,'analyzeVideo',async ({bytes})=>{
    assert.deepEqual(bytes,f.clip);
    await f.onAnalysis?.();
    return {duration:10,hits:[2.4,6.32]};
  });
  t.mock.method(mixer,'mixFilm',async ({video,music})=>{
    assert.deepEqual(video,f.clip);
    assert.deepEqual(music,wav);
    await f.onMix?.();
    return {bytes:Buffer.concat([f.clip,Buffer.from('mixed')]),offset:10,rate:.99,matched:2};
  });
  f.driver=({kind,ready,reference,prompt})=>{
    const movie=kind==='video';
    if(movie){
      assert.deepEqual(reference?.bytes,bytes);
      assert.equal(prompt,'Hop twice.');
    }else{
      assert.equal(kind,'music');
      assert.equal(reference,undefined);
      assert.match(prompt,/^Play a waltz\..*2\.4, 6\.32 seconds/);
      assert(!/Hop twice|private note|\.png/.test(prompt));
    }
    ready();
    const item= new Download(movie?{name:'video.mp4',mime:'video/mp4'}:{name:'track.wav',mime:'audio/wav'});
    assert(f.job.download(item));
    item.done(movie?f.clip:wav);
  };
  f.load.resolve();
  return f;
}

test('/film keeps a single lock through both requests and the local mix, then restores all three cards',async t=>{
  const f=setupFilm(t);
  f.onAnalysis=async()=>{
    assert(f.host.active);
    assert.equal(f.closes,1);
    await assert.rejects(f.host.command('new'),/Finish or stop/);
    await assert.rejects(f.run(f.film),/Finish or stop/);
  };
  f.onMix=()=>assert.equal(f.closes,2);
  const view=await f.run(f.film);
  assert.equal(view.running,false);
  assert.equal(view.chat.draft,'');
  assert.deepEqual(f.pages.map(p=>p.kind),['video','music']);
  assert.deepEqual([...new Set(f.states.map(s=>s.filmStep))],['video','music','mix']);
  assert(f.states.some(s=>s.step==='analyze'));
  const reopened=f.reopen(),turns=current(reopened.db).turns;
  assert.deepEqual(turns.map(t=>t.asset.kind),['image','video','music','video']);
  const film=turns[3].asset;
  assert(film.synced);
  assert.deepEqual(film.sync,{duration:10,hits:[2.4,6.32],offset:10,rate:.99,matched:2});
  assert.equal(path.dirname(localAsset(reopened,film).file),path.join(f.chat.projectDir,'Deliverables'));
});

test('/film cannot turn an ordinary animation, changed brief or stale reference into two requests',async t=>{
  const f=setupFilm(t);
  for(const change of [{film:false},{kind:'music'},{prompt:'Other'},{recover:true},{fromChat:false},
    {referenceHash:'f'.repeat(64)},{automatic:false,auto:undefined}]){
    await assert.rejects(f.run({...f.film,...change}));
  }
  f.chat.files=[{name:'secret.txt'}];
  await assert.rejects(f.run(f.film));
  f.chat.files=[];
  for(const prompt of [' | music','jump | ','jump | music | extra','jump | '+'x'.repeat(7001)]){
    const draft=f.chat.draft='/film '+prompt;
    await assert.rejects(f.run({...f.film,draft,prompt}));
  }
  f.chat.draft='/animate '+f.film.prompt;
  await assert.rejects(f.run({...f.film,draft:f.chat.draft}));
  assert.equal(f.mounts,0);
});

for(const stage of ['onAnalysis','onMix'])test('/film stop during '+stage+' preserves completed media without a repeat request',async t=>{
  const f=setupFilm(t);
  f[stage]=()=>f.host.command('stop');
  await assert.rejects(f.run(f.film),/stopped/);
  const count=stage==='onAnalysis'?1:2;
  assert.equal(f.mounts,count);
  assert.equal(f.chat.draft,'');
  const reopened=f.reopen(),turns=current(reopened.db).turns;
  assert.equal(turns.length,count+1);
  for(const turn of turns)assert(localAsset(reopened,turn.asset).bytes.length);
  assert.deepEqual(fs.readdirSync(path.join(f.chat.projectDir,'Deliverables')),[]);
});

async function rejectBeforeMount(f, options, pattern) {
  const run = f.run(options);
  await tick();
  assert.equal(f.mounts, 0);
  await assert.rejects(run, pattern);
}

test('/animate forwards only the newest verified Gemini image and the video download hook', async t => {
  const f = fixture(t);
  f.chat.projectDir = createProject(f.host.projectRoot, 'Clouds');
  seedImage(f, 'old');
  const { bytes, ref } = seedImage(f, 'new');
  f.chat.turns.push({ id: 'claude', question: 'Private', answer: 'Unrelated text.' });
  f.chat.turns.push({ id: 'google', asset: { kind: 'image', web: false } });
  f.host.db.prefs.autoWebMedia = true;
  const request = animationRequest(f);
  const run = f.run({ ...request, ...ref, automatic: true,
    reference: { bytes: Buffer.from('untrusted'), mime: 'text/plain', file: 'arbitrary' } });
  f.load.resolve();
  await tick();
  assert.equal(f.pages.length, 1);
  const [args] = f.pages;
  assert.equal(args.kind, 'video');
  assert.equal(args.prompt, request.prompt);
  assert.deepEqual(args.reference, { bytes, mime: 'image/png' });
  assert.equal(args.mediaReady, f.mediaReady);
  assert(!('imageReady' in args));
  assert(!('referenceIndex' in args || 'referenceHash' in args || 'draft' in args));
  assert(!JSON.stringify(f.states).includes(ref.referenceHash));
  assert.equal(f.mediaReady.mock.callCount(), 0);
  args.ready();
  args.mediaReady(args.kind);
  assert.deepEqual(f.mediaReady.mock.calls[0].arguments, ['video']);
  const mp4 = Buffer.from('000000186674797069736f6d0000020069736f6d6d703432', 'hex');
  const item = new Download({ name: 'result.mp4', mime: 'video/mp4', total: mp4.length });
  assert(f.job.download(item));
  item.done(mp4);
  await run;
  const saved = localAsset(f.host, f.chat.turns.at(-1).asset);
  assert.deepEqual(saved.bytes, mp4);
  assert.equal(path.dirname(saved.file), path.join(f.chat.projectDir, 'Assets', 'Videos'));
  assert.equal(f.chat.draft, '');
  assert.equal(f.pages.length, 1);
});

test('/animate rejects stale selection, prompt, attachment or file changes before opening Gemini', async t => {
  const f = fixture(t);
  f.host.db.prefs.autoWebMedia = true;
  const request = animationRequest(f);
  await rejectBeforeMount(f, request, /reference image/i);
  const first = seedImage(f, 'old');
  const latest = seedImage(f, 'new');
  const options = { ...request, ...latest.ref };
  for (const override of [
    first.ref, { referenceIndex: 0 }, { referenceHash: first.asset.hash },
    { referenceIndex: '1' }, { referenceHash: undefined }, { referenceIndex: undefined }
  ]) await rejectBeforeMount(f, { ...options, ...override }, /reference image/i);
  for (const override of [
    { kind: 'image' }, { fromChat: false }, { uuid: 'other' },
    { automatic: true, prompt: 'A different video.' }
  ]) await rejectBeforeMount(f, { ...options, ...override }, /animate/i);
  f.chat.files = [{ name: 'private.txt', text: 'local' }];
  await rejectBeforeMount(f, { ...options, automatic: true }, /animate/i);
  f.chat.files = [];
  const { file } = localAsset(f.host, latest.asset);
  fs.writeFileSync(file, first.bytes); // Same length and type, different hash.
  await rejectBeforeMount(f, options, /moved or changed/i);
  assert.equal(f.chat.draft, request.draft);
  assert.equal(f.chat.turns.length, 2);
});

test('/animate refuses a different project even with the same project name, file name and contents', async t => {
  const f = fixture(t);
  f.chat.projectDir = createProject(f.host.projectRoot, 'Harbor');
  const { asset, ref, bytes } = seedImage(f, 'scene');
  const other = createProject(path.join(f.dir, 'Other library'), 'Harbor');
  const folder = path.join(other, 'Assets', 'Images');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, asset.name), bytes);
  f.chat.projectDir = other;
  const read = t.mock.method(assets, 'localAsset');
  await rejectBeforeMount(f, { ...animationRequest(f), ...ref }, /original project/i);
  assert.equal(read.mock.callCount(), 0);
  assert(!fs.existsSync(path.join(other, 'Assets', 'Videos')));
});

test('ordinary video and music requests never read or upload a prior image', async t => {
  const f = fixture(t);
  const { ref } = seedImage(f, 'private image');
  const read = t.mock.method(assets, 'localAsset');
  await rejectBeforeMount(f, { kind: 'video', ...ref }, /animate/i);
  f.load.resolve();
  for (const kind of ['video', 'music']) {
    const draft = f.chat.draft = 'Create a ' + kind + ' result.';
    const run = f.run({ kind, draft, prompt: draft, reference: { bytes: png } });
    await tick();
    const args = f.pages.at(-1);
    assert.equal(args.kind, kind);
    assert.equal(args.mediaReady, f.mediaReady);
    assert(!('reference' in args));
    f.job.abort();
    await assert.rejects(run, /stopped/);
  }
  assert.equal(read.mock.callCount(), 0);
  assert.equal(f.pages.length, 2);
});

test('retrieving an /animate result passes the video hook but never reads or uploads the source', async t => {
  const f = recoveryFixture(t);
  const { ref } = seedImage(f, 'private image');
  const request = animationRequest(f);
  const read = t.mock.method(assets, 'localAsset');
  await rejectBeforeMount(f, { ...request, ...ref, recover: true }, /animate/i);
  const run = f.recover(request);
  f.load.resolve();
  await tick();
  assert.equal(f.recoveries.length, 1);
  const [{ options }] = f.recoveries;
  assert.equal(options.mediaReady, f.mediaReady);
  assert.deepEqual(Object.keys(options).sort(), ['kind', 'mediaReady', 'prompt', 'signal', 'status']);
  assert.equal(options.kind, 'video');
  assert.equal(read.mock.callCount(), 0);
  f.job.abort();
  await assert.rejects(run, /stopped/);
  assert.equal(f.chat.draft, request.draft);
});

test('recovery rejects automatic mode even with opt-in and checks the original draft and destination before opening', async t => {
  const f = recoveryFixture(t);
  f.host.db.prefs.autoWebMedia = true;
  for (const overrides of [
    { automatic: true }, { draft: undefined }, { draft: originalDraft + ' ' },
    { uuid: 'wrong' }, { kind: 'unknown' }, { prompt: '' }
  ]) {
    const attempt = f.recover(overrides);
    await tick();
    assert.equal(f.mounts, 0);
    await assert.rejects(attempt);
  }
  assert.equal(f.host.db.prefs.autoWebMedia, true);
  assert.equal(f.chat.draft, originalDraft);
  assert.deepEqual(f.recoveries, []);
  assert.deepEqual(f.chat.turns, []);
});

test('recovery arms immediately and accepts a manual download before the landing page finishes loading', async t => {
  const f = recoveryFixture(t);
  f.host.db.prefs.autoWebMedia = false;
  f.host.save();
  const saves = t.mock.method(f.host, 'save');
  const run = f.recover({ auto: true });
  assert.equal(f.job.recover, true);
  assert(f.job.armed());
  assert.equal(saves.mock.callCount(), 0);
  assert.equal(f.host.db.prefs.autoWebMedia, false);
  f.job.page('accounts.google.com');
  f.job.page('gemini.google.com');
  const result = new Download();
  assert(f.job.download(result));
  assert(!f.job.download(new Download()));
  result.done();
  const saved = await run;
  f.load.resolve();
  await tick();
  assert.deepEqual(f.recoveries, []);
  assert.equal(saves.mock.callCount(), 1);
  assert.equal(saved.chat.draft, '');
  assert.equal(saved.chat.turns.length, 1);
  assert.equal(saved.chat.turns[0].question, f.args.prompt);
  assert.deepEqual(localAsset(f.host, saved.chat.turns[0].asset).bytes, png);
  assert.equal(f.reopen().db.prefs.autoWebMedia, false);
});

test('after load only the recovery driver watches navigation and a previously generated result can be saved once', async t => {
  const f = recoveryFixture(t);
  const navigating = Promise.withResolvers();
  f.recoveryDriver = ({ status }) => {
    status('Waiting for the existing result');
    return navigating.promise;
  };
  const run = f.recover();
  assert(f.job.armed());
  assert.equal(f.recoveries.length, 0);
  f.load.resolve();
  await tick();
  assert.equal(f.recoveries.length, 1);
  const [{ web, options }] = f.recoveries;
  assert.equal(web, f.web);
  assert.deepEqual(Object.keys(options).sort(), ['kind', 'prompt', 'signal', 'status']);
  assert.equal(options.kind, f.args.kind);
  assert.equal(options.prompt, f.args.prompt);
  assert.equal(options.signal.aborted, false);
  assert.equal(f.states.at(-1).message, 'Waiting for the existing result');
  f.job.page('accounts.google.com');
  f.job.page('gemini.google.com');
  assert(f.job.armed());
  const item = new Download();
  assert(f.job.download(item));
  item.done();
  await run;
  assert(options.signal.aborted);
  const count = f.states.length;
  navigating.resolve();
  await tick();
  assert.equal(f.states.length, count);
  assert.equal(f.recoveries.length, 1);
  assert(!f.job.download(new Download()));
  assert.equal(f.chat.turns.length, 1);
  assert.deepEqual(fs.readdirSync(f.temp), []);
});

test('recovery from Create falls back to import without sending, changing settings or clearing the unrelated draft', async t => {
  const f = recoveryFixture(t);
  f.host.db.prefs.autoWebMedia = true;
  f.host.save();
  f.recoveryDriver = () => { throw Error('https://example.invalid/private?code=secret'); };
  const run = f.recover({
    fromChat: false, draft: undefined, kind: 'music', prompt: 'A harbor theme', auto: false
  });
  f.load.resolve();
  await tick();
  assert.equal(f.recoveries.length, 1);
  assert.equal(f.recoveries[0].options.kind, 'music');
  assert.equal(f.states.at(-1).manual, true);
  assert(!JSON.stringify(f.states).includes('secret'));
  assert(f.job.armed());
  f.choice = f.file('existing-theme.wav', wav);
  await f.action('import');
  await run;
  const restored = f.reopen();
  const chat = current(restored.db);
  assert.equal(restored.db.prefs.autoWebMedia, true);
  assert.equal(chat.draft, originalDraft);
  assert.equal(chat.turns.length, 1);
  assert.equal(chat.turns[0].asset.kind, 'music');
  assert.equal(chat.turns[0].model, 'Imported result');
  assert.deepEqual(localAsset(restored, chat.turns[0].asset).bytes, wav);
});

test('recovery takeover keeps the download gate open without asking for another submission', async t => {
  const f = recoveryFixture(t);
  const run = f.recover();
  f.load.resolve();
  await tick();
  assert.equal(f.recoveries.length, 1);
  assert(f.job.armed());
  await f.action('takeover');
  const help = f.states.at(-1);
  assert(help.manual);
  assert.match(help.message, /download/i);
  assert.doesNotMatch(help.message, /submit the prompt/i);
  assert(f.recoveries[0].options.signal.aborted);
  const item = new Download();
  assert(f.job.download(item));
  item.done();
  await run;
  assert.equal(f.chat.turns.length, 1);
  assert.equal(f.recoveries.length, 1);
});

test('stopping recovery before load prevents page requests and later downloads', async t => {
  const f = recoveryFixture(t);
  const run = f.recover();
  assert(f.job.armed());
  await f.host.command('stop');
  await assert.rejects(run);
  f.load.resolve();
  await tick();
  assert.equal(f.recoveries.length, 0);
  assert(!f.job.armed());
  assert(!f.job.download(new Download()));
  assert.equal(f.chat.draft, originalDraft);
  assert.deepEqual(f.chat.turns, []);
});

test('stopping recovery while waiting for a result aborts the watcher and keeps the original draft', async t => {
  const f = recoveryFixture(t);
  f.recoveryDriver = ({ signal }) => new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
  const run = f.recover();
  f.load.resolve();
  await tick();
  assert.equal(f.recoveries.length, 1);
  f.job.abort();
  await assert.rejects(run);
  assert(f.recoveries[0].options.signal.aborted);
  assert(!f.job.download(new Download()));
  assert.equal(f.chat.draft, originalDraft);
  assert.deepEqual(f.chat.turns, []);
  assert.deepEqual(fs.readdirSync(f.host.mediaDir), []);
});
