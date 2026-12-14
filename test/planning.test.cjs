'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {Host} = require('../src/host.cjs');
const {fallbackModels} = require('../src/cli.cjs');

async function fixture(t) {
  const tmp = fs.mkdtempDisposableSync(path.join(__dirname, 'plan-test-'));
  t.after(() => {
    assert.equal(path.dirname(tmp.path), __dirname);
    assert.match(path.basename(tmp.path), /^plan-test-[a-z0-9]{6}$/i);
    tmp.remove();
  });
  const calls = [], events = [];
  const input = {goal:'Design a search feature', ids:['claude','nyquest'], planner:'claude'};
  const assignments = [{id:'claude',task:'Implement search'}, {id:'nyquest',task:'Draft usability tests'}];
  const service = { reply: async () => ({text:JSON.stringify(assignments.toReversed()),
    usage:{input:13,output:20}, quota:[{label:'5h',usedPercent:84}]}) };
  function request(options) { calls.push(options); return service.reply(options); }
  const context = {
    dir:tmp.path, projectRoot:path.join(tmp.path,'Projects'),
    vault:{isEncryptionAvailable:()=>true, encryptString:s=>Buffer.from(s).reverse(), decryptString:b=>b.reverse().toString()},
    push:(key,value)=>events.push([key,value]), readMeters:async () => ({}),
    cli:{discover:async () => ({claude:{available:true}}), fallbackModels, runCli:request},
    api:{runApi:request}
  };
  const host = new Host(context), cmd = host.command.bind(host);
  await cmd('scan');
  await cmd('config',{id:'nyquest',key:'test-credential',model:'',budget:1});
  await cmd('selection',{id:'claude',model:'claude-sonnet-5-5',effort:'low'});
  await cmd('projectCreate',{name:'Test project'});
  const {dir} = host.projectContext();
  await cmd('projectSave',{dir,previous:'',text:'Search across saved posts'});
  const preview = (overrides={}) => cmd('planPreview',{...input,...overrides});
  const run = async (overrides={}) => cmd('planTasks',{...input,...overrides,signature:(await preview(overrides)).signature});
  return {host,context,dir,service,calls,events,input,assignments,preview,run,cmd};
}

test('one reviewed planner request returns editable tasks in team order, without chat data or file access', async t => {
  const {host,dir,cmd,input,assignments,preview,calls,events} = await fixture(t);
  await cmd('manual',{text:'Private question',reply:'Private response'});
  await cmd('notes',{text:'Private note'});
  await cmd('edits',{allow:true});
  const chat = host.view().chat;
  chat.files.push({name:'private.txt',text:'Private file'});
  chat.draft = 'Private draft';
  const before = structuredClone(chat);
  const review = await preview();
  assert.match(review.prompt,/Design a search feature.*Search across saved posts.*claude.*nyquest/s);
  assert.doesNotMatch(review.prompt,/private|test-credential|Test project/i);
  assert.equal(review.model,'claude-sonnet-5-5');
  assert.equal(review.effort,'low');
  assert.equal(calls.length,0);
  assert.equal(host.db.usage.length,0);
  const result = await cmd('planTasks',{...input,signature:review.signature,write:true,tool:'webSearch'});
  assert.deepEqual(result,{assignments});
  assert.equal(calls.length,1);
  const [job] = calls;
  assert.equal(job.prompt,review.prompt);
  assert.equal(job.id,'claude');
  assert.equal(job.model,review.model);
  assert.equal(job.effort,review.effort);
  assert.equal(job.cwd,host.blank);
  assert.equal(job.tool,undefined);
  assert.equal(job.apiKey,undefined);
  assert.equal(job.allowEdits,false);
  const state = await cmd('view');
  assert.equal(state.running,false);
  assert.deepEqual(state.chat,before);
  assert.deepEqual(state.swarms,[]);
  assert.deepEqual(fs.readdirSync(path.join(dir,'Swarm')),[]);
  assert.equal(state.usage.claude.used,1);
  assert.equal(state.usage.claude.tokens,33);
  assert.equal(state.usage.claude.peak.usedPercent,84);
  assert.equal(host.db.usage[0].planning,true);
  assert.equal(host.db.usage[0].state,'ok');
  assert(!JSON.stringify([events,state,result]).includes('test-credential'));
});

test('an API planner uses only its own key with no workspace or extra tool', async t => {
  const {run,preview,calls,host} = await fixture(t);
  const choice = {planner:'nyquest'};
  assert.equal((await preview(choice)).warning,true);
  await run(choice);
  assert.equal(calls.length,1);
  assert.equal(calls[0].apiKey,'test-credential');
  assert.equal(calls[0].cwd,undefined);
  assert.equal(calls[0].tool,undefined);
  assert.equal(calls[0].allowEdits,false);
  assert.equal(host.view().usage.nyquest.used,1);
});

test('invalid and changed planner reviews are rejected before any provider request', async t => {
  const {host,input,dir,preview,calls,cmd} = await fixture(t);
  for (const invalid of [{ids:[]}, {ids:['claude','claude']}, {planner:'codex'}, {goal:' '},
    {goal:'x'.repeat(8001)}, {ids:['__proto__'],planner:'__proto__'}]) await assert.rejects(preview(invalid));
  const {signature} = await preview();
  const stale = options => assert.rejects(cmd('planTasks',{...input,signature,...options}),/preview again/i);
  await stale({planner:'nyquest'});
  await stale({goal:'New question'});
  await stale({ids:['claude']});
  await stale({signature:''});
  await cmd('selection',{id:'claude',model:'claude-opus-4-7',effort:'xhigh'});
  await stale({});
  const changed = await preview();
  await cmd('projectSave',{dir,previous:'Search across saved posts',text:'Changed brief'});
  await stale({signature:changed.signature});
  host.sessions.claude=false;
  await assert.rejects(preview(),/connect/i);
  assert.equal(calls.length,0);
  assert.equal(host.db.usage.length,0);
});

test('strict output validation rejects malformed, extra, duplicate and missing tasks without retries', async t => {
  const {host,assignments,run,calls,service} = await fixture(t);
  const bad = [
    'A response containing SECRET', '~~~json\n'+JSON.stringify(assignments)+'\n~~~', JSON.stringify({assignments}),
    JSON.stringify(assignments.slice(1)), JSON.stringify([assignments[0],assignments[0]]),
    ...[{id:'openai'}, {task:' '}, {task:'x'.repeat(2001)}, {task:'test\0'}, {command:'run this'}]
      .map(change => JSON.stringify([{...assignments[0],...change},assignments[1]]))
  ];
  for (const text of bad) {
    service.reply = async () => ({text, usage:{input:5,output:2}});
    await assert.rejects(run(),e=>/valid assignment/.test(e.message)&&!e.message.includes('SECRET'));
  }
  assert.equal(calls.length,bad.length);
  assert.equal(host.view().usage.claude.tokens,bad.length*7);
  assert(host.db.usage.every(row=>row.state==='failed'));
  assert.deepEqual(host.db.swarms,[]);
  assert(!JSON.stringify(host.db).includes('SECRET'));
});

test('planning supports stop, locks other actions, recovers interruption and rejects late work', async t => {
  const {host,context,run,cmd,calls,service} = await fixture(t);
  const waiting = Promise.withResolvers(), entered = Promise.withResolvers();
  service.reply = () => {entered.resolve();return waiting.promise;};
  const started = run();
  await entered.promise;
  assert.equal(host.view().running,true);
  await assert.rejects(cmd('switch',{id:'nyquest'}), /finish or stop/i);
  await assert.rejects(cmd('planTasks'), /finish or stop/i);
  assert.equal(new Host(context).db.usage[0].state,'interrupted');
  await cmd('stop');
  await assert.rejects(started,/stopped/i);
  assert.equal(host.view().running,false);
  assert.equal(calls[0].signal.aborted,true);
  assert.equal(host.db.usage[0].state,'cancelled');
  waiting.resolve({text:'Late output'});
  await new Promise(setImmediate);
  assert.equal(calls.length,1);
  assert.equal(host.view().chat.turns.length,0);
});

test('provider failures count once and update quota, failed storage prevents dispatch', async t => {
  const {host,run,calls,service} = await fixture(t);
  service.reply = async () => {throw Object.assign(Error('PRIVATE'),{status:429,quota:[{label:'5h',usedPercent:97}]});};
  await assert.rejects(run(),e=>/limit/i.test(e.message)&&!e.message.includes('PRIVATE'));
  assert.equal(host.view().usage.claude.peak.usedPercent,97);
  host.save = () => {throw Error('Disk full');};
  await assert.rejects(run(),/disk full/i);
  assert.equal(host.db.usage.length,1);
  assert.equal(calls.length,1);
  assert.equal(host.view().running,false);
});
