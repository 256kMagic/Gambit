'use strict';

// Run with Electron, optionally --archive [--stage]. All providers, files and
// sign-ins are fixtures. No CLI process, live key, model or native file dialog.
const { app, safeStorage, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'dist', 'preview');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'gambit-swarm-'));
const projectRoot = path.join(profile, 'Projects');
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
const team = [...agents, 'nyquest'];
const tasks = {
  codex: 'Map the rollout and rollback steps.',
  claude: 'Draft the field training checklist.',
  antigravity: 'Define the field test scenarios.',
  nyquest: 'Choose success metrics for the pilot.'
};
const answers = {
  codex: 'Start with one crew and keep the previous schedule available for rollback.',
  claude: 'Train each crew lead to assign a shift, check coverage and report a conflict.',
  antigravity: 'Test offline edits, duplicate shifts and an interrupted connection.',
  nyquest: 'Track missed shifts, time to publish and corrections per crew.'
};
const title = 'Harbor pilot';
const brief = 'Run a two-week pilot of our scheduling app with three field crews. Keep a paper fallback.';
const goal = 'Prepare a launch plan for the field scheduling pilot.';
const summary = 'Pilot with one crew first. Rehearse offline scheduling and rollback before adding two crews in week two.';
const calls = [];
const blocked = [];
const unavailable = name => async () => { blocked.push(name); throw Error('Unexpected ' + name); };

// Hold each worker at a real asynchronous boundary. The test releases them
// after capturing the board or uses the UI to cancel them. A serial dispatcher
// therefore cannot accidentally pass the parallel execution check.
async function worker({ id, prompt, cwd, signal, onStatus, onDelta, allowEdits, apiKey, model, effort }) {
  const lead = calls.length === team.length;
  const text = lead ? summary : answers[id];
  const job = { id, prompt, cwd, signal, allowEdits, apiKey, model, effort, done: false };
  calls.push(job);
  try {
    signal.throwIfAborted();
    onStatus?.(lead ? 'Combining findings' : 'Preparing recommendations');
    onDelta?.(text.slice(0, 24));
    await new Promise(resolve => {
      job.release = resolve;
      signal.addEventListener('abort', resolve, { once: true });
    });
    signal.throwIfAborted();
    if (allowEdits && id === 'codex') {
      const actual = fs.realpathSync(cwd);
      const inside = path.relative(fs.realpathSync(projectRoot), actual);
      assert(inside && !path.isAbsolute(inside) && !inside.startsWith('..'));
      assert.equal(path.basename(actual), 'codex');
      fs.writeFileSync(path.join(actual, 'rollout.md'), text, { flag: 'wx' });
    }
    onDelta?.(text.slice(24));
    return { text, usage: { input: 87, output: 31 } };
  } finally {
    if (job.release) signal.removeEventListener('abort', job.release);
    job.done = true;
  }
}

async function smoke() {
  for (const name of ['NYQUEST_PAT', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'LOCAL_API_KEY']) {
    delete process.env[name];
  }
  globalThis.fetch = unavailable('network request');
  session.defaultSession.webRequest.onBeforeRequest((req, done) => {
    const cancel = !/^(?:file|data|blob):/.test(req.url);
    if (cancel) blocked.push('renderer network request');
    done({ cancel });
  });
  fs.mkdirSync(projectRoot);
  fs.mkdirSync(out, { recursive: true });
  const context = {
    dir: profile, projectRoot, mediaDir: path.join(profile, 'generated'), vault:await require(path.join(src,'vault.cjs')).createVault({storage:safeStorage,dir:profile}),
    dialog: { directory: unavailable('folder picker'), files: unavailable('file picker') },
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
  await host.command('config', { id: 'nyquest', key: 'smoke-only', budget: 30, model: '' });
  const command = host.command.bind(host);
  let reviewed;
  host.command = async (op, data) => {
    const result = await command(op, data);
    if (op === 'swarmPreview') reviewed = structuredClone(result);
    return result;
  };
  const win = await createWindow(host, false);
  const web = win.webContents;
  web.setBackgroundThrottling(false);
  const run = js => web.executeJavaScript(js);
  const q = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';
  const until = async (condition, label, tries = 120) => {
    const check = typeof condition === 'string' ? () => run('!!(' + condition + ')') : condition;
    for (let i = 0; i < tries; i++) {
      if (await check()) return;
      await wait(55);
    }
    throw Error('Timed out on ' + (label || condition) + '\n' + await run('document.body.innerText.slice(-750)'));
  };
  const present = selector => until(q(selector));
  const click = async (action, arg) => {
    const selector = '[data-do="' + action + '"]' + (arg ? '[data-arg="' + arg + '"]' : '') + ':not(:disabled)';
    await present(selector);
    await run(q(selector) + '.click()');
  };
  const input = async (selector, value) => {
    await present(selector);
    await run('(()=>{const e=' + q(selector) + ';e.value=' + JSON.stringify(value) +
      ';e.dispatchEvent(new Event("input",{bubbles:true}));e.dispatchEvent(new Event("change",{bubbles:true}))})()');
  };
  const check = async (selector, desired) => {
    await present(selector);
    if (await run(q(selector) + '.checked') !== desired) await run(q(selector) + '.click()');
    await until(q(selector) + '?.checked===' + desired);
  };
  const shot = async name => {
    web.invalidate();
    await wait(350);
    const image = await web.capturePage();
    assert(!image.isEmpty(), name);
    fs.writeFileSync(path.join(out, name + '.png'), image.toPNG());
  };
  const fit=async label=>{
    win.setSize(870,620);await wait(200);
    const overflow=await run('Array.from(document.querySelectorAll("#popup,.dlgbody,.dlgfoot,.workspace")).filter(e=>e.scrollWidth>e.clientWidth+3).map(e=>e.id+" "+e.className)');
    assert.deepEqual(overflow,[],label+' has horizontal overflow: '+overflow.join(', '));
    win.setSize(1440,940);await wait(200);
  };
  const dismiss = async () => {
    await click('dismiss');
    await until('!document.querySelector("#popup").open');
  };

  await present('#welcome');
  await click('projects');
  await input('#projectName', title);
  await click('projectCreate');
  await input('#projectBrief', brief);
  await click('projectSave');
  await until(async () => (await host.command('projects')).project?.brief === brief, 'saved project brief');
  const project = host.view().project;
  assert.equal(path.dirname(project.dir), projectRoot);
  const source = path.join(project.dir, 'Source');
  assert.equal(host.view().chat.folder, source);
  assert(fs.statSync(source).isDirectory());
  assert.deepEqual(fs.readdirSync(project.dir, { withFileTypes: true }).filter(f => f.isDirectory())
    .map(f => f.name).sort(), ['Assets', 'Deliverables', 'Docs', 'References', 'Source', 'Swarm']);
  await until(q('#projectSaved') + '?.textContent==="Saved"');
  await shot('projects');await fit('Projects');
  await click('projectDetach');
  await until('!document.querySelector("#popup").open && !state.project');
  assert.equal(host.view().chat.folder, '');
  await click('projects');
  await input('#projectFilter', 'Other account');
  assert.equal(await run('document.querySelectorAll("#projectItems [data-do=projectUse]").length'), 0);
  await input('#projectFilter', 'HARBOR');
  await click('projectUse');
  await until(q('#projectBrief') + '?.value===' + JSON.stringify(brief));
  assert.equal(host.view().chat.folder, source);
  await dismiss();
  console.log('PASS · isolated project creation, source folder, saved brief, detach and library search');

  const configure = async (ids, objective, {write = false, lead = '', includeChat = false, inspect = false} = {}) => {
    await click('swarm');
    await present('#swarmGoal');
    if (write) {
      // Ask the room (the default preset) lets coding assistants read the project, read only.
      assert.equal(await run(q('#swarmInspect') + '.checked'), true);
      assert.equal(await run(q('#swarmWrite') + '.checked'), false);
      await click('swarmAll');
      for (const id of ids) await until(q('[data-worker="' + id + '"]') + '?.checked');
    }
    await click('swarmNone');
    await until('!document.querySelector("#team [data-worker]:checked")');
    assert(await run(q('#swarmPreviewButton') + '.disabled'));
    for (const id of ids) await check('#team [data-worker="' + id + '"]', true);
    await input('#swarmGoal', objective);
    for (const id of ids) await input('#team [data-task="' + id + '"]', tasks[id]);
    await check('#swarmWrite', write);
    await check('#swarmChat', includeChat);
    await check('#swarmInspect', inspect);
    await input('#swarmLead', lead);
    assert.equal(await run(q('#swarmLead') + '.value'), lead);
    if (write) {
      await click('swarmModel', 'claude');
      await input('#jobModel', 'claude-opus-5-5');
      await input('#jobEffort', 'high');
      await click('swarmModelSave', 'claude');
      await present('#swarmGoal');
      assert.equal(await run(q('#swarmGoal') + '.value'), objective);
      await shot('swarm');await fit('Swarm');
    }
    const before = calls.length;
    reviewed = undefined;
    await click('swarmPreview');
    await present('#swarmPreview');
    assert.equal(reviewed.goal, objective);
    assert.equal(reviewed.write, write);
    assert.equal(reviewed.lead, lead);
    assert.equal(reviewed.inspect, inspect);
    assert.equal(reviewed.includeChat, includeChat);
    assert.equal(calls.length, before, 'Preview cannot dispatch a worker');
    const review = await run(q('#swarmPreview') + '.textContent');
    assert(review.includes(objective));
    assert(!review.includes('smoke-only'));
    const prompts = await run('Array.from(document.querySelectorAll("#swarmPreview pre"),e=>e.textContent)');
    assert.deepEqual(prompts.slice(0, ids.length), reviewed.workers.map(w => w.prompt));
    if (write) await shot('swarm-review');
    await click('swarmStart');
    await present('#swarmBoard');
    await until(() => calls.length === before + ids.length, 'parallel worker start');
    for (const id of ids) await present('#swarmBoard [data-job="' + id + '"]');
    const batch = calls.slice(before);
    assert.deepEqual(batch.map(job => job.id).sort(), [...ids].sort());
    for (const job of batch) {
      assert(!job.done && !job.signal.aborted);
      assert.equal(job.prompt, reviewed.workers.find(w => w.id === job.id).prompt);
      assert(job.prompt.includes(brief) && job.prompt.includes(objective) && job.prompt.includes(tasks[job.id]));
      assert.equal(job.prompt.includes(summary), includeChat);
      assert(!job.prompt.includes('smoke-only'));
      if (!inspect) assert(!job.prompt.includes(JSON.stringify(source)), 'Inspect was off');
      if (inspect && !write && agents.includes(job.id)) assert.equal(job.cwd, source);
      assert.equal(job.apiKey, job.id === 'nyquest' ? 'smoke-only' : undefined);
      assert.equal(!!job.allowEdits, write && agents.includes(job.id));
    }
    return Object.fromEntries(batch.map(job => [job.id, job]));
  };
  const latest = () => host.view().swarms[0];
  const settled = async () => {
    await until(() => !host.view().running, 'all workers stopped');
    await until('!state.running', 'the window sees the swarm finished');
    // A progress snapshot delivered after swarmStart returned (seen on a slow
    // runner) must not mark the finished run as running again.
    host.push('swarm', { ...structuredClone(latest()), status: 'running' });
    await wait(300);
    assert.equal(await run('state.running'), false, 'a late snapshot left the window running');
    await present('#swarmBoard');
  };
  const jobs = await configure(team, goal, {write:true, lead:'claude'});
  assert.equal(jobs.claude.model, 'claude-opus-5-5');
  assert.equal(jobs.claude.effort, 'high');
  const uuid = latest().uuid;
  for (const id of agents) {
    assert.equal(jobs[id].cwd, path.join(project.dir, 'Swarm', uuid, id));
    assert(fs.statSync(jobs[id].cwd).isDirectory());
  }
  jobs.nyquest.release();
  await until(() => latest().workers.some(w => w.id === 'nyquest' && w.status === 'done'), 'one finished worker');
  assert.equal(calls.length, team.length);
  await shot('swarm-running');
  // 0.81: the running swarm holds only its chat. Another chat works meanwhile,
  // and coming back shows the swarm chat locked again.
  const swarmChat = host.view().chat.uuid;
  await dismiss();
  await until('state.running && document.querySelector("#message").disabled', 'the swarm chat waits');
  await click('new');
  await until('state.chat.uuid!==' + JSON.stringify(swarmChat) + ' && !state.running && !document.querySelector("#message").disabled', 'another chat works during the swarm');
  assert.match(await run('document.querySelector("#notices").textContent'), /Swarm .*(running in another chat|tasks finished)/);
  assert.equal(host.view().list.find(c => c.uuid === swarmChat).running, true);
  await click('open', swarmChat);
  await until('state.chat.uuid===' + JSON.stringify(swarmChat) + ' && state.running && document.querySelector("#message").disabled', 'back in the swarm chat');
  await click('swarm');
  await present('#swarmBoard');
  console.log('PASS · a running swarm holds only its chat; another chat opens and works');
  for (const job of Object.values(jobs)) job.release();
  await until(() => calls.length === team.length + 1, 'one final synthesis');
  const lead = calls.at(-1);
  assert.equal(lead.id, 'claude');
  assert(!lead.allowEdits);
  assert(lead.prompt.startsWith(reviewed.leadPrompt));
  assert(Object.values(jobs).every(job => job.done));
  for (const result of Object.values(answers)) assert(lead.prompt.includes(result));
  lead.release();
  await settled();
  assert.equal(latest().status, 'done');
  assert.equal(latest().summary, summary);
  assert.equal(host.view().chat.turns.at(-1).id, 'gambit');
  assert.equal(host.view().chat.turns.at(-1).answer, summary);
  for (const { id, status, answer } of latest().workers) {
    assert.equal(status, 'done');
    assert.equal(answer, answers[id]);
    assert.equal(host.view().usage[id].used, id === 'claude' ? 2 : 1);
  }
  await present('[data-do="swarmPublish"][data-arg="codex"]');
  await shot('swarm-done');await fit('Swarm results');
  const delivery = path.join(project.dir, 'Deliverables', uuid, 'codex');
  const published = path.join(delivery, 'Files', 'rollout.md');
  assert(!fs.existsSync(published));
  await click('swarmPublish', 'codex');
  await until(() => fs.existsSync(published), 'publish isolated output');
  assert.equal(fs.readFileSync(published, 'utf8'), answers.codex);
  assert(fs.readFileSync(path.join(delivery, 'Report.md'), 'utf8').includes(answers.codex));
  assert(!fs.existsSync(path.join(source, 'rollout.md')));
  assert(!fs.readFileSync(host.profile).includes(summary));
  await dismiss();
  console.log('PASS · reviewed launch, four parallel assistants, isolated edits, read-only lead and explicit publication');

  const second = await configure(['codex', 'claude'], 'Check the pilot for missed risks.', { inspect:true, includeChat:true });
  await click('swarmStop', 'claude');
  await until(() => second.claude.signal.aborted && second.claude.done, 'individual stop');
  assert(!second.codex.signal.aborted && !second.codex.done);
  second.codex.release();
  await settled();
  assert.equal(latest().status, 'partial');
  assert.equal(latest().workers.find(w => w.id === 'codex').answer, answers.codex);
  assert.equal(latest().workers.find(w => w.id === 'claude').status, 'cancelled');
  await dismiss();
  const last = await configure(['codex', 'antigravity'], 'Compare rollout alternatives.');
  await dismiss();
  assert(host.view().running);
  await click('swarm');
  await present('#swarmBoard');
  await click('swarmCancel');
  await settled();
  assert(Object.values(last).every(job => job.signal.aborted && job.done));
  assert.equal(latest().status, 'cancelled');
  assert.equal(calls.length, team.length + 1 + 2 + 2, 'No synthesis when no lead is selected');
  await click('swarmHistory');
  await until('document.querySelectorAll(".run-list [data-do=swarmView]").length===3');
  await click('swarmView', uuid);
  await present('#swarmBoard [data-output=synthesis]');
  assert((await run(q('[data-output=synthesis] .answer') + '.textContent')).includes(summary));
  assert(!await run(q('[data-do=swarmPublish][data-arg=codex]')));
  await dismiss();
  const file=path.join(project.dir,'Docs','choices.md');
  fs.writeFileSync(file,'A verified snapshot.');
  host.dialog.files=async()=>[file];
  const planned=[];
  host.cli.runCli=async req=>{
    planned.push(req);
    assert.equal(req.cwd,host.blank);
    assert.equal(req.allowEdits,false);
    assert.match(req.prompt,/Run a two-week pilot/);
    assert(!req.prompt.includes('A verified snapshot.'));
    assert(!req.prompt.includes(summary));
    return {text:JSON.stringify([{id:'claude',task:'Check the weekly targets.'},{id:'codex',task:'Draft a launch memo.'}])};
  };
  await click('swarm');await present('#swarmGoal');
  // A chat with turns is included by default; this run leaves it out.
  assert(await run(q('#swarmChat')+'.checked'));
  await check('#swarmChat',false);
  await click('swarmNone');
  for(const id of ['codex','claude'])await check('#team [data-worker="'+id+'"]',true);
  await input('#swarmGoal','Plan next week.');
  await click('swarmFiles');await present('#swarmFiles');
  assert(await run(q('#swarmFiles')+'.checked'));
  await click('swarmPlan');await present('#plannerId');
  assert.equal(planned.length,0);
  await click('swarmPlanGo');await present('#swarmGoal');
  assert.equal(planned.length,1);
  assert.equal(await run(q('[data-task=codex]')+'.value'),'Draft a launch memo.');
  assert.equal(await run(q('[data-task=claude]')+'.value'),'Check the weekly targets.');
  assert.equal(host.view().swarms.length,3);
  await click('swarmPreview');await present('#swarmPreview');
  assert.equal(reviewed.includeFiles,true);
  assert.equal(reviewed.includeChat,false);
  assert(reviewed.workers.every(w=>w.prompt.includes('A verified snapshot.')&&!w.prompt.includes(summary)));
  await dismiss();
  console.log('PASS · optional planning, editable assignments, scoped files and no automatic dispatch');
  const restarted = new Host(context);
  const reloaded = restarted.view();
  assert.equal(reloaded.project.dir, project.dir);
  assert.equal((await restarted.command('projects')).project.brief, brief);
  assert.equal(reloaded.swarms.length, 3);
  assert.equal(reloaded.swarms.find(s => s.uuid === uuid).summary, summary);
  assert.deepEqual(blocked, []);
  console.log('PASS · per-worker stop, partial results, background progress, stop all and encrypted history after restart');
  win.close();
}

app.whenReady().then(smoke).then(() => app.exit(0)).catch(error => { console.error(error); app.exit(1); });
