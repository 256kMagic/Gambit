'use strict';

// Run with Electron, optionally --archive [--stage]. The discovery hooks only
// return synthetic folders. No external pages, account metadata or model calls.
const { app, session, safeStorage } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');

const root = path.resolve(__dirname, '..');
const src = process.argv.includes('--archive')
  ? path.join(root, 'dist', process.argv.includes('--stage') ? 'Maxwell-next' : 'Maxwell', 'resources/app.asar/src')
  : path.join(root, 'src');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'gambit-library-'));
for (const name of ['userData', 'documents', 'downloads']) app.setPath(name, profile);
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.commandLine.appendSwitch('disable-background-networking');
const { Host } = require(path.join(src, 'host.cjs'));
const { createWindow } = require(path.join(src, 'window.cjs'));
const { fallbackModels } = require(path.join(src, 'cli.cjs'));
const agents = ['codex', 'claude', 'antigravity'];
const blocked = [];
const forbidden = name => async () => { blocked.push(name); throw Error('Unexpected ' + name); };
let phase = 'setup';

async function smoke(fixtures) {
  for (const key of ['NYQUEST_PAT', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'LOCAL_API_KEY']) delete process.env[key];
  globalThis.fetch = forbidden('network request');
  session.defaultSession.webRequest.onBeforeRequest((req, done) => {
    const cancel = !/^(?:file|data|blob):/.test(req.url);
    if (cancel) blocked.push('renderer network request');
    done({ cancel });
  });
  const projectRoot = path.join(fixtures, 'Library');
  const north = path.join(fixtures, 'North', 'Harbor pilot');
  const south = path.join(fixtures, 'South', 'Harbor pilot');
  for (const folder of [projectRoot, north, south]) fs.mkdirSync(folder, { recursive: true });
  const host = new Host({
    dir: profile, vault:await require(path.join(src,'vault.cjs')).createVault({storage:safeStorage,dir:profile}), projectRoot, readMeters: async () => ({}),
    dialog: { directory: forbidden('folder picker'), files: forbidden('file picker') },
    cli: {
      discover: async () => Object.fromEntries(agents.map(id => [id, { available: true }])),
      loginStatus: async () => true, fallbackModels, listModels: async ({ id }) => fallbackModels(id),
      runCli: forbidden('CLI request'), readQuota: async () => []
    },
    api: { runApi: forbidden('API request') }
  });
  await host.scan();
  for (const id of agents) host.sessions[id] = true;
  await host.command('notes', { text: 'Only in the original chat' });
  const original = host.view().chat.uuid;
  let release, scans = 0;
  const gate = new Promise(resolve => { release = resolve; });
  const discover = async () => {
    scans++;
    await gate;
    return { rows: [
      { id: 'codex', folder: north, updated: Date.now() },
      { id: 'claude', folder: north, updated: Date.now() - 5000 },
      { id: 'antigravity', folder: south, updated: Date.now() - 60000 }
    ], issues: [] };
  };
  host.projectSources = discover;
  host.projectPages = async () => [{id:'claudeWeb',status:'sign-in',rows:[]}];
  const win = await createWindow(host, false);
  const web = win.webContents;
  web.setBackgroundThrottling(false);
  const js = code => web.executeJavaScript(code);
  const q = sel => 'document.querySelector(' + JSON.stringify(sel) + ')';
  async function until(code) {
    for (let t = 0; t < 160; t++) {
      if (await js('!!(' + code + ')')) return;
      await wait(50);
    }
    throw Error('Timed out waiting for renderer state');
  }
  async function click(sel) {
    await until(q(sel) + ' && !' + q(sel) + '.disabled');
    await js(q(sel) + '.click()');
  }
  async function input(sel, value) {
    await until(q(sel));
    await js('(()=>{const el=' + q(sel) + ';el.value=' + JSON.stringify(value) +
      ';for(const type of ["input","change"])el.dispatchEvent(new Event(type,{bubbles:true}));})()');
  }
  async function openLibrary() {
    await click('[data-do=projects]');
    await until(q('#projectItems'));
  }
  async function fit(width, height) {
    win.setSize(width, height);
    await wait(180);
    const overflow = await js('Array.from(document.querySelectorAll("#popup,.dlgbody,.dlgfoot,#projectLibrary,.project-columns,.project-sidebar,#projectItems,.project-row")).some(el=>el.scrollWidth>el.clientWidth+3)');
    assert.equal(overflow, false, 'Horizontal overflow at ' + width);
    assert(await js(q('#projectItems') + '.clientHeight > 95'));
    if (process.argv.includes('--shots')) {
      const out = path.join(root, 'dist', 'preview');
      fs.mkdirSync(out, { recursive: true });
      fs.writeFileSync(path.join(out, 'project-library-' + width + '.png'), (await web.capturePage()).toPNG());
    }
  }
  const count = () => js('document.querySelectorAll("#projectItems [data-do=projectOpen]").length');
  const idle = q('#projectLibrary:not([aria-busy])');
  const closed = '!' + q('#popup') + '.open';
  phase = 'one-click import and deduplication';
  await until(q('#welcome'));
  await openLibrary();
  await click('[data-do=projectImport]');
  await until(q('#projectLibrary[aria-busy=true]') + ' && ' + q('[data-do=projectImport]') + '.disabled');
  release();
  await until(idle + ' && ' + q('#projectReport summary'));
  assert.equal(scans, 1);
  assert.equal(await count(), 2);
  assert.equal(host.view().chat.uuid, original);
  assert.equal(fs.readdirSync(projectRoot).length, 0);
  assert(await js(q('#projectReport') + '.textContent.includes("2 added")'));
  await click('#projectReport summary');
  assert(await js(q('#projectReport') + '.innerText.includes("Claude")'));
  assert(await js(q('#projectReport [data-do=projectSite][data-arg=claudeWeb]') + '.innerText.includes("Claude web")'));
  await click('#projectReport summary');
  phase = 'filtering and keyboard open';
  await input('#projectFilter', 'NORTH');
  assert.equal(await count(), 1);
  await input('#projectSource', 'antigravity');
  assert.equal(await count(), 0);
  await input('#projectSource', 'claude');
  assert.equal(await count(), 1);
  await js(q('#projectFilter') + '.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true,cancelable:true}))');
  await until(closed);
  const first = host.view().chat;
  assert.notEqual(first.uuid, original);
  assert.equal(first.folder, north);
  assert(!first.notes && !first.draft && !first.turns.length && !first.files.length);
  phase = 'pin, filter and unsaved brief preservation';
  await openLibrary();
  await input('#projectBrief', 'Synthetic harbor brief');
  await input('#projectFilter', 'Harbor');
  await input('#projectSource', 'antigravity');
  await click('#projectItems [data-do=projectPin]');
  await until(idle + ' && ' + q('#projectItems [aria-pressed=true]'));
  assert.equal(await js(q('#projectSource') + '.value'), 'antigravity');
  assert.equal(await js(q('#projectFilter') + '.value'), 'Harbor');
  assert(await js('projectPending()'));
  assert.equal((await host.command('projects')).project.brief, '');
  phase = 'library-only nickname and original name search';
  const originalTitle = await js(q('#projectItems .project-info b') + '.textContent');
  await click('#projectItems [data-do=projectEditLabel]');
  await input('#projectNickname', 'South design');
  await js(q('#projectNickname') + '.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true,cancelable:true}))');
  await until(idle + ' && ' + q('#projectItems .project-info b') + '?.textContent==="South design"');
  assert.equal(await js(q('#projectSource') + '.value'), 'antigravity');
  assert.equal(await js(q('#projectFilter') + '.value'), 'Harbor');
  await input('#projectFilter', originalTitle);
  assert.equal(await count(), 1);
  await input('#projectFilter', 'South design');
  assert.equal(await count(), 1);
  await input('#projectFilter', 'Harbor');
  assert(await js('projectPending()'));
  assert.equal((await host.command('projects')).project.brief, '');
  assert.deepEqual(fs.readdirSync(path.dirname(south)), ['Harbor pilot']);
  await click('#popup .dlghead [data-do=dismiss]');
  await until(q('#discardBrief'));
  assert(await js(q('#popup') + '.open && projectPending()'));
  await click('[data-do=projectImport]');
  await until(idle + ' && ' + q('#projectReport') + '.textContent.includes("0 added")');
  assert.equal(scans, 2);
  assert.equal(await count(), 1);
  assert(await js('projectPending()'));
  assert.equal(await js(q('#projectItems .project-info b') + '.textContent'), 'South design');
  await click('#projectItems [data-do=projectEditLabel]');
  await click('[data-do=projectResetLabel]');
  await until(idle + ' && !' + q('#projectNickname'));
  assert.equal(await js(q('#projectItems .project-info b') + '.textContent'), originalTitle);
  assert(await js('projectPending()'));
  await click('[data-do=projectSave]');
  await until(idle + ' && ' + q('#projectSaved') + '.textContent==="Saved"');
  assert(await js('!projectPending() && !' + q('#discardBrief')));
  await input('#projectSource', '');
  assert.equal(await count(), 2);
  assert(await js(q('#projectItems .project-path') + '.textContent.includes("South")'));
  phase = 'desktop and laptop layout';
  await fit(1440, 940);
  await fit(870, 620);
  phase = 'fresh chat and project resume';
  await click('#projectItems [data-do=projectOpen]');
  await until(closed);
  const second = host.view().chat;
  assert.notEqual(first.uuid, second.uuid);
  assert.equal(second.folder, south);
  await openLibrary();
  await input('#projectSource', 'codex');
  await click('#projectItems [data-do=projectOpen]');
  await until(closed);
  assert.equal(host.view().chat.uuid, first.uuid);
  assert.equal((await host.command('projects')).project.brief, 'Synthetic harbor brief');
  phase = 'explicit attach and unpin';
  await js('invoke("open",' + JSON.stringify(original) + ')');
  await openLibrary();
  await input('#projectFilter', 'South');
  await click('#projectItems [data-do=projectUse]');
  await until(q('#projectBrief'));
  assert.equal(host.view().chat.uuid, original);
  assert.equal(host.view().chat.notes, 'Only in the original chat');
  assert.equal(host.view().chat.folder, south);
  await click('#projectItems [data-do=projectPin]');
  await until(idle + ' && ' + q('#projectItems [aria-pressed=false]'));
  phase = 'untitled links stay separate until pinned';
  host.projectPages=async()=>[{id:'google',status:'indexed',rows:[
    {name:'Untitled notebook',url:'https://gemini.google.com/app/notebook/example-01'}
  ]}];
  await input('#projectFilter','');
  await click('[data-do=projectImport]');
  await until(idle+' && '+q('#projectItems .project-untitled:not([open])'));
  assert.equal(await js(q('#projectMatches')+'.textContent'),'2 projects · 1 untitled');
  await input('#projectFilter','Gemini');
  await click('#projectItems .project-untitled[open] [data-do=projectPin]');
  await until(idle+' && !'+q('#projectItems .project-untitled'));
  assert.equal(await js(q('#projectMatches')+'.textContent'),'1 project');
  assert.deepEqual(fs.readdirSync(north), []);
  assert.deepEqual(fs.readdirSync(south), []);
  assert.deepEqual(blocked, []);
  win.close();
  console.log('PASS · project import, deduplication, source and path filters, pinning, library nickname and reset, unsaved brief, keyboard open, fresh and resumed chats, explicit attach, two viewport sizes');
}

app.whenReady().then(async () => {
  // Use a dedicated fixture tree outside AppData, which discovery rejects.
  const parent = path.join(root, 'dist');
  fs.mkdirSync(parent, { recursive: true });
  const fixtures = fs.mkdtempSync(path.join(parent, 'project-smoke-'));
  try { await smoke(fixtures); }
  finally {
    if (path.dirname(fixtures) === parent && path.basename(fixtures).startsWith('project-smoke-')) {
      fs.rmSync(fixtures, { recursive: true, force: true });
    }
  }
}).then(() => app.exit(0)).catch(error => {
  console.error('FAIL · ' + phase + ' (' + error.name + ')');
  if (error.code === 'ERR_ASSERTION') console.error(error.stack.split('\n').find(line => line.includes('at smoke'))?.split('project-import-smoke.cjs:').at(-1));
  app.exit(1);
});
