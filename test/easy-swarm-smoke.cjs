'use strict';

// Easy Swarms (0.46). Run with Electron, optionally --archive [--stage].
// Providers, sign-ins and the folder dialog are fixtures; no CLI process,
// live key or network request. Needs git with a user name (smoke:all sets one).
const { app, safeStorage, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const childProcess = require('node:child_process');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'dist', 'preview');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'gambit-easy-swarm-'));
app.setPath('userData', profile);
app.setPath('documents', profile);
app.setPath('downloads', profile);
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.commandLine.appendSwitch('disable-background-networking');
const src = process.argv.includes('--archive')
  ? path.join(root, 'dist', process.argv.includes('--stage') ? 'Maxwell-next' : 'Maxwell', 'resources/app.asar/src')
  : path.join(root, 'src');
const { Host } = require(path.join(src, 'host.cjs'));
const { createWindow } = require(path.join(src, 'window.cjs'));
const { fallbackModels } = require(path.join(src, 'cli.cjs'));
const agents = ['codex', 'claude', 'antigravity'];
const calls = [];
const blocked = [];
const unavailable = name => async () => { blocked.push(name); throw Error('Unexpected ' + name); };
const repo = path.join(profile, 'app');

async function worker(request) {
  calls.push(request);
  request.signal.throwIfAborted();
  if (request.allowEdits) fs.writeFileSync(path.join(request.cwd, 'feature.js'), 'export const ready = true;\n', { flag: 'wx' });
  await wait(30);
  return { text: request.id + ' says: ' + (request.allowEdits ? 'built the feature' : 'here is my view'), usage: { input: 12, output: 5 } };
}

async function smoke() {
  for (const name of ['NYQUEST_PAT', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'LOCAL_API_KEY']) delete process.env[name];
  globalThis.fetch = unavailable('network request');
  session.defaultSession.webRequest.onBeforeRequest((req, done) => {
    const cancel = !/^(?:file|data|blob):/.test(req.url);
    if (cancel) blocked.push('renderer network request');
    done({ cancel });
  });
  fs.mkdirSync(out, { recursive: true });
  const git = args => childProcess.execFileSync('git', args, { cwd: repo, encoding: 'utf8', windowsHide: true });
  fs.mkdirSync(repo);
  git(['init', '--quiet', '-b', 'main']);
  git(['config', 'core.autocrlf', 'false']);
  fs.writeFileSync(path.join(repo, 'index.js'), 'start\n');
  git(['add', '-A']);
  git(['commit', '--quiet', '-m', 'start']);
  const context = {
    dir: profile, projectRoot: path.join(profile, 'Projects'), mediaDir: path.join(profile, 'generated'), vault:await require(path.join(src,'vault.cjs')).createVault({storage:safeStorage,dir:profile}),
    dialog: { directory: async () => repo, files: unavailable('file picker') },
    readMeters: async () => ({}),
    cli: {
      discover: async () => Object.fromEntries(agents.map(id => [id, { available: true }])),
      loginStatus: async () => true, fallbackModels, listModels: async ({ id }) => fallbackModels(id),
      readQuota: async () => [], runCli: worker
    },
    api: { checkApi: async () => ({ models: ['nyquest/auto'] }), runApi: worker }
  };
  const host = new Host(context);
  await host.scan();
  for (const id of agents) await host.status(id);
  // A small Nyquest budget: after one request, the next one reaches the usage warning.
  await host.command('config', { id: 'nyquest', key: 'smoke-only', budget: 2, model: '' });
  const win = await createWindow(host, false);
  const web = win.webContents, errors = [];
  web.on('console-message', event => { if (event.level === 'error') { errors.push(event.message); console.log('UI', event.message?.slice(0, 170)); } });
  web.setBackgroundThrottling(false);
  const run = js => web.executeJavaScript(js);
  const q = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';
  const until = async (condition, label) => {
    const check = typeof condition === 'string' ? () => run('!!(' + condition + ')') : condition;
    for (let i = 0; i < 160; i++) {
      if (await check()) return;
      await wait(55);
    }
    throw Error('Timed out on ' + (label || condition) + '\n' + await run('document.body.innerText.slice(-900)'));
  };
  const present = selector => until(q(selector));
  const click = async (action, arg) => {
    const selector = '[data-do="' + action + '"]' + (arg ? '[data-arg="' + arg + '"]' : '') + ':not(:disabled)';
    await present(selector);
    await run(q(selector) + '.click()');
  };
  const shot = async name => {
    web.invalidate();
    await wait(300);
    const image = await web.capturePage();
    assert(!image.isEmpty(), name);
    fs.writeFileSync(path.join(out, name + '.png'), image.toPNG());
  };
  const fit = async label => {
    win.setSize(870, 620); await wait(200);
    const overflow = await run('Array.from(document.querySelectorAll("#popup,.dlgbody,.dlgfoot,.workspace")).filter(e=>e.scrollWidth>e.clientWidth+3).map(e=>e.id+" "+e.className)');
    assert.deepEqual(overflow, [], label + ' has horizontal overflow: ' + overflow.join(', '));
    win.setSize(1440, 940); await wait(200);
  };
  const dismiss = async () => {
    await click('dismiss');
    await until('!document.querySelector("#popup").open');
  };
  const type = async text => {
    await present("#message");
    await run('(()=>{const b=document.querySelector("#message");b.value=' + JSON.stringify(text) + ';b.dispatchEvent(new Event("input",{bubbles:true}))})()');
    await click('send');
  };
  const latest = () => host.view().swarms[0];

  // 1. A fresh chat with no project or folder: /swarm ask opens the launcher.
  await type('/swarm ask Summarize this');
  await present('#team');
  assert.equal(await run(q('#swarmGoal') + '.value'), 'Summarize this');
  assert.equal(await run(q('[data-preset=ask]') + '.getAttribute("aria-checked")'), 'true');
  assert(await run(q('[data-preset=code]') + '.disabled'), 'Coding needs a folder');
  assert(await run(q('[data-preset=review]') + '.disabled'));
  assert.match(await run(q('.ctx-badge') + '.textContent'), /No folder · read only/);
  assert(!await run(q('#projectBrief')), 'No Projects window');
  const chosen = await run('Array.from(document.querySelectorAll("#workerChips .worker-chip.on"),c=>c.dataset.chip)');
  assert.equal(chosen.length, 3);
  // Make Nyquest part of the team for the usage check later.
  if (!chosen.includes('nyquest')) await run(q('#workerChips [data-chip="nyquest"]') + '.click()');
  await until(q('#workerChips [data-chip="nyquest"].on'));
  assert(await run(q('#swarmWrite') + '.disabled'), 'Read only without a folder');
  assert.match(await run(q('#swarmSummary') + '.textContent'), /Read only: assistants answer in text/);
  assert(!await run(q('#swarmCustom') + '.open'), 'Per-worker tasks stay folded away');
  await shot('easy-swarm');await fit('Swarm launcher');
  const team = await run('Array.from(document.querySelectorAll("#workerChips .worker-chip.on"),c=>c.dataset.chip)');
  await click('swarmGo');
  await present('#swarmBoard');
  assert(!await run(q('#swarmPreview')), 'Started without the review screen');
  await until(() => latest()?.status === 'done', 'run finished');
  await until(q('#swarmBoard .job-tag.done'));
  assert.deepEqual(calls.map(c => c.id).sort(), [...team].sort());
  assert(calls.every(c => !c.allowEdits));
  assert.equal(latest().store, true);
  assert(fs.existsSync(path.join(profile, 'Swarm runs', 'Swarm', latest().uuid, 'Maxwell.md')));
  assert(!await run(q('[data-do=swarmPublish]')), 'No Deliverables outside a project');
  assert.equal(host.view().chat.turns.at(-1).id, 'gambit');
  assert.deepEqual(host.view().prefs.swarm.workers, team);
  await dismiss();
  console.log('PASS · /swarm ask from a chat without a project starts in one click and finishes on the board');

  // 0.74: the Swarm button beside the message box takes the message as the goal.
  await present('#tools [data-do=composeSwarm]');
  await run('(()=>{const b=document.querySelector("#message");b.value="Compare the two plans";b.dispatchEvent(new Event("input",{bubbles:true}))})()');
  await click('composeSwarm');
  await present('#team');
  assert.equal(await run(q('#swarmGoal') + '.value'), 'Compare the two plans');
  assert.equal(await run(q('#message') + '.value'), '', 'the goal moved into the launcher');
  await dismiss();
  console.log('PASS · the composer Swarm button opens the launcher with the message as the goal');

  // 2. The launcher remembers the team; the drawer keeps per-worker editing and
  // Review prompts. Nyquest is now near its limit, so Start shows the review.
  await click('swarm');
  await present('#team');
  assert.deepEqual(await run('Array.from(document.querySelectorAll("#workerChips .worker-chip.on"),c=>c.dataset.chip)'), team);
  assert(await run(q('#swarmChat') + '.checked'), 'A chat with turns is included');
  await run(q('#swarmCustom > summary') + '.click()');
  await until(q('#swarmCustom') + '.open');
  for (const id of team) await present('#team [data-task="' + id + '"]:not(:disabled)');
  await present('#swarmPreviewButton:not(:disabled)');
  await run('(()=>{const g=document.querySelector("#swarmGoal");g.value="Check the summary";g.dispatchEvent(new Event("input",{bubbles:true}))})()');
  const before = calls.length;
  await click('swarmGo');
  await present('#swarmPreview');
  assert.match(await run(q('#swarmPreview .project-error') + '.textContent'), /Check usage limits for Nyquest/);
  assert.equal(calls.length, before, 'A usage warning waits for the user');
  await click('swarmBack');
  await present('#team');
  await click('swarmPreview');
  await present('#swarmPreview pre');
  assert.equal(calls.length, before);
  await dismiss();
  console.log('PASS · remembered team, Customize drawer with tasks and Review prompts, and usage warnings stop for review');

  // 3. A plain git folder: /swarm code works on branches, then Run check and
  // Merge from the worker's card.
  await click('new');
  await until(() => host.view().chat.turns.length === 0, 'new chat');
  await run('invoke("setFolder")');
  await until(() => host.view().chat.folder === repo, 'folder chosen');
  await host.command('projectCheck', { command: 'git --version', fix: 0 });
  await run('draw(state)');
  await type('/swarm code Add the feature');
  await present('#team');
  assert.equal(await run(q('[data-preset=code]') + '.getAttribute("aria-checked")'), 'true');
  assert.match(await run(q('.ctx-badge') + '.textContent'), /Git repo · branches ready/);
  assert(await run(q('#swarmBranches') + '.checked'));
  // One coding assistant keeps the run small.
  for (const id of await run('Array.from(document.querySelectorAll("#workerChips .worker-chip.on"),c=>c.dataset.chip)')) {
    if (id !== 'codex') await run(q('#workerChips [data-chip="' + id + '"]') + '.click()');
  }
  await until('document.querySelectorAll("#workerChips .worker-chip.on").length===1');
  assert.match(await run(q('#swarmSummary') + '.textContent'), /Codex edit their own git branches of app/);
  const started = calls.length;
  await click('swarmGo');
  await present('#swarmBoard');
  await until(() => latest()?.status === 'done' && latest().goal === 'Add the feature', 'branch run finished');
  const job = calls[started];
  assert.equal(job.id, 'codex');
  assert.equal(job.allowEdits, true);
  assert.notEqual(job.cwd, repo);
  await present('#swarmBoard [data-do=swarmCardMerge][data-arg=codex]');
  assert.match(await run(q('#swarmBoard .branch-line') + '.textContent'), /Clean · 1 file changed/);
  await shot('easy-swarm-branch');
  await click('swarmCheck', 'codex');
  await present('[data-do=swarmCheckGo]');
  assert.match(await run(q('#popup') + '.textContent'), /git --version/);
  await click('swarmCheckGo', 'codex');
  await present('#swarmBoard .branch-check.ok');
  await click('swarmCardMerge', 'codex');
  await until(() => fs.existsSync(path.join(repo, 'feature.js')), 'merged into the checkout');
  await until(q('#swarmBoard .branch-line') + '?.textContent.includes("Merged into main")');
  assert.match(git(['log', '--oneline', '-3']), /Swarm: Codex/);
  await dismiss();
  assert.deepEqual(blocked, []);
  assert.deepEqual(errors, []);
  console.log('PASS · a plain git folder: Code on branches, Run check and one-click Merge from the worker card');
  console.log('PASS · no renderer errors');
  win.close();
}

app.whenReady().then(smoke).then(() => app.exit(0)).catch(error => { console.error(error); app.exit(1); });
