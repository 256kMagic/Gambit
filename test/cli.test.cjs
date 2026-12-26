'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const childProcess = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs/promises');
const os = require('node:os');
const { discover, runCli, readQuota, configureAgy, loginStatus, launchLogin,
  listModels, fallbackModels, cliModelArgs, invocation } = require('../src/cli.cjs');

const cwd = process.cwd();
const prompt = 'string with & < > | $() --flag "quotes"\n漢字 🔭 ' + 'a'.repeat(40_000);
const exeKeys = ['RELAY_CODEX_PATH', 'RELAY_CLAUDE_PATH', 'RELAY_AGY_PATH', 'RELAY_GROK_PATH'];

function env(t, key, value) {
  const old = process.env[key];
  t.after(() => { if (old == null) delete process.env[key]; else process.env[key] = old; });
  if (value == null) delete process.env[key];
  else process.env[key] = value;
}

// All launches are intercepted. No agents run or sign in during this suite.
function installMock(t, onStart) {
  for (const key of exeKeys) env(t, key, process.execPath);
  const calls = [];
  t.mock.method(childProcess, 'spawn', (exe, args, options) => {
    assert.equal(options.shell, false);
    assert.equal(options.windowsHide, true);
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(),
      pid: 123456, exitCode: null, kill() { this.killed = true; },
      send(event) { this.stdout.write(JSON.stringify(event) + '\r\n'); },
      finish(code = 0) { this.exitCode = code; this.emit('close', code); }
    });
    if (path.basename(exe).toLowerCase() === 'taskkill.exe') {
      calls.at(-1).killArgs = args;
      return child;
    }
    const call = { exe, args, options, input: '', child };
    calls.push(call);
    child.stdin.setEncoding('utf8').on('data', chunk => { call.input += chunk; });
    onStart(child, call);
    return child;
  });
  return calls;
}

test('does not launch a shell, change provider, or fall back on an invalid override', async t => {
  const calls = installMock(t, () => assert.fail('No process expected'));
  env(t, 'RELAY_CODEX_PATH', './codex.exe');
  env(t, 'RELAY_CLAUDE_PATH', path.join(cwd, 'untrusted.cmd'));
  const cli = await discover();
  assert.equal(cli.codex.available, false);
  assert.equal(cli.claude.available, false);
  assert.equal(cli.antigravity.available, true);
  await assert.rejects(runCli({ id: 'codex', prompt, cwd }), /RELAY_CODEX_PATH/);
  await assert.rejects(runCli({ id: 'other', prompt, cwd }), /Unknown/);
  await assert.rejects(runCli({ id: 'antigravity', prompt, cwd, model: '--bypass' }), /model/);
  await assert.rejects(runCli({ id: 'antigravity', prompt, cwd: '.' }), /folder/);
  assert.equal(calls.length, 0);
});

test('app-supplied agy path works independently of the system PATH', async t => {
  env(t, 'RELAY_AGY_PATH', undefined);
  assert.throws(() => configureAgy('agy.exe'), /local path/);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'relay-cli-'));
  const file = path.join(dir, 'agy.exe');
  t.after(async () => { configureAgy(null); await fs.unlink(file); await fs.rmdir(dir); });
  await fs.writeFile(file, 'test-only');
  configureAgy(file);
  assert.equal((await discover()).antigravity.path, file);
});

test('Codex ignores tool payloads, handles split Unicode JSON, and reports final usage', async t => {
  env(t, 'NYQUEST_PAT', 'test-secret');
  env(t, 'ANTHROPIC_API_KEY', 'test-secret');
  const calls = installMock(t, child => child.stdin.on('finish', () => {
    child.stdout.write('startup noise\r\n');
    child.send({ type: 'item.started', item: { type: 'command_execution', command: 'confidential' } });
    child.send({ type: 'item.completed', item: { type: 'reasoning', text: 'confidential' } });
    child.send({ type: 'error', message: 'connection retry' });
    const event = Buffer.from(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'Hi 🔭' } }));
    for (const byte of event) child.stdout.write(Buffer.from([byte]));
    child.stdout.write('\n' + JSON.stringify({ type: 'turn.completed',
      usage: { input_tokens: 15, cached_input_tokens: 10, output_tokens: 7 } }));
    child.finish();
  }));
  const deltas = [], statuses = [];
  const result = await runCli({ id: 'codex', prompt, model: 'gpt-5.4', cwd,
    onDelta: s => deltas.push(s), onStatus: s => statuses.push(s) });
  assert.deepEqual(result, { text: 'Hi 🔭', usage: { input: 15, output: 7, cached: 10 } });
  assert.deepEqual(deltas, ['Hi 🔭']);
  assert.deepEqual(statuses, ['Running a command']);
  assert.equal(calls[0].input, prompt);
  assert.equal(calls[0].args.includes(prompt), false);
  assert.equal(calls[0].args.at(-1), '-');
  assert.ok(calls[0].args.includes('read-only') && calls[0].args.includes('--ephemeral'));
  assert.equal(calls[0].options.env.NYQUEST_PAT, undefined);
  assert.equal(calls[0].options.env.ANTHROPIC_API_KEY, undefined);
});

test('Claude text streams once, respects tool restrictions and counts both cache categories', async t => {
  const calls = installMock(t, child => child.stdin.on('finish', () => {
    child.send({ type: 'rate_limit_event', rate_limit_info: { rateLimitType: 'seven_day', status: 'allowed' } });
    child.send({ type: 'rate_limit_event', rate_limit_info: { rateLimitType: 'five_hour',
      utilization: 0.925, resetsAt: 1900000000 } });
    for (const [type, text] of [['thinking_delta', 'private'], ['text_delta', 'Hi'], ['text_delta', '!']]) {
      child.send({ type: 'stream_event', event: { delta: { type, text } } });
    }
    child.send({ type: 'assistant', message: { content: [{ type: 'text', text: 'Hi!' }] } });
    child.send({ type: 'result', subtype: 'success', is_error: false, result: 'Hi!',
      usage: { input_tokens: 5, cache_creation_input_tokens: 6, cache_read_input_tokens: 9, output_tokens: 2 } });
    child.finish();
  }));
  const deltas = [];
  const result = await runCli({ id: 'claude', prompt, cwd, onDelta: s => deltas.push(s) });
  assert.deepEqual(deltas, ['Hi', '!']);
  assert.deepEqual(result, { text: 'Hi!', usage: { input: 20, output: 2, cached: 9, written: 6 },
    quota: [{ label: '5h', usedPercent: 92.5, resetsAt: 1900000000000 }] });
  assert.equal(calls[0].input, prompt);
  const args = calls[0].args;
  assert.ok(args.includes('--restricted') && args.includes('--strict-mcp-config'));
  assert.ok(args.includes('Read,Glob,Grep') && args.includes('dontAsk'));
  assert.deepEqual(await readQuota({ id: 'claude', cwd }), []);
  assert.equal(calls.length, 1);
});

test('Antigravity reads one NDJSON turn, denies writes and trusts only the final usage', async t => {
  const calls = installMock(t, child => child.stdin.on('finish', () => {
    child.send({ event: 'step_update', step_update: { step_type: 'tool', text_delta: 'private' } });
    child.send({ event: 'step_update', step_update: { step_type: 'agent_response', text_delta: 'Hi' } });
    child.send({ event: 'result', result: { status: 'SUCCESS', response: 'Hi',
      usage: { input_tokens: 30, output_tokens: 9, cache_read_tokens: 12, thinking_tokens: 3 } } });
    child.finish();
  }));
  const deltas = [];
  const result = await runCli({ id: 'antigravity', prompt, cwd, onDelta: s => deltas.push(s) });
  assert.deepEqual(deltas, ['Hi']);
  assert.deepEqual(result, { text: 'Hi', usage: { input: 30, output: 9 } });
  assert.deepEqual(JSON.parse(calls[0].input), { event: 'user', message: { content: prompt } });
  assert.equal(calls[0].input.trim().split('\n').length, 1);
  const args = calls[0].args;
  assert.ok(args.includes('plan') && args.includes('--sandbox'));
  assert.ok(JSON.parse(args[args.indexOf('--settings') + 1]).permissions.deny.includes('write_file(*)'));
});

test('Antigravity context chats stay read-only and project chats keep scoped reads', async t => {
  const calls = installMock(t, child => child.stdin.on('finish', () => {
    child.send({ event: 'result', result: { status: 'SUCCESS', response: 'Hello' } });
    child.finish();
  }));
  const question = 'Say "Hello".\nKeep it short.';
  for (const [chatAccess, allowEdits] of [['context', false], ['context', true], ['project', false]]) {
    await runCli({ id: 'antigravity', cwd, prompt: question, chatAccess, allowEdits });
    const { args, input } = calls.at(-1);
    assert.equal(args[args.indexOf('--mode') + 1], 'plan');
    assert.ok(args.includes('--sandbox') && args.includes('--settings'));
    assert.doesNotMatch(args.join(' '), /danger|bypass|accept-edits|Hello/);
    const { deny, allow = [] } = JSON.parse(args[args.indexOf('--settings') + 1]).permissions;
    for (const rule of ['write_file(*)', 'mcp(*)', 'command(*)', 'execute_url(*)']) assert.ok(deny.includes(rule), rule);
    assert.equal(deny.includes('read_file(*)'), chatAccess === 'context');
    assert.ok(!allow.includes('read_file(*)'));
    const { content } = JSON.parse(input).message;
    assert.ok(content.includes(question));
    if (chatAccess === 'context') {
      assert.match(content, /chat|conversation|provided context/i);
      assert.match(content, /answer|respond|reply/i);
    } else {
      assert.match(content, /project|workspace|working folder/i);
      assert.match(content, /denied|blocked|unavailable|cannot|only|restricted/i);
    }
  }
  assert.equal(calls.length, 3);
});

test('Antigravity reports a denied read on empty SUCCESS without retrying or losing usage', async t => {
  // agy 1.5.30 can exit 0 even when print mode could not ask for file access.
  const calls = installMock(t, child => child.stdin.on('finish', () => {
    child.send({ event: 'step_update', step_update: { step_type: 'tool', state: 'ERROR',
      tool_name: 'read_file', tool_info: { error: 'Permission denied: SECRET/auth/429.txt' } } });
    child.send({ event: 'result', result: { status: 'SUCCESS', response: '',
      denied_actions: [{ tool: 'ReadFile', path: 'SECRET/auth/429.txt' }],
      usage: { input_tokens: 41, output_tokens: 7 } } });
    child.stderr.write('jetski: no output produced — a tool required the "read_file" permission that headless mode cannot prompt for, so it was auto-denied.\n');
    child.finish(0);
  }));
  await assert.rejects(runCli({ id: 'antigravity', cwd, prompt, chatAccess: 'project' }), e => {
    assert.equal(e.code, 'AGY_PERMISSION');
    assert.match(e.message, /file read|read a file|read access/i);
    assert.doesNotMatch(e.message, /SECRET|jetski|429|quota|sign.in|login/i);
    assert.notEqual(e.status, 429);
    assert.deepEqual(e.usage, { input: 41, output: 7 });
    return true;
  });
  assert.equal(calls.length, 1);
});

test('a blocked Antigravity shell command is distinct from a read, without leaking arguments or replaying a turn', async t => {
  const samples = [
    { step: 'Bash', actions: [{}] },
    { actions: [{ permission: 'command(SECRET)', tool: 'unknown' }] },
    { actions: ['RunCommand'] },
    { stderr: 'Print mode: soft-denying tool confirmation "Bash" at step 2' },
    { stderr: 'a tool required the "command" permission that headless mode cannot prompt for, so it was auto-denied.' }
  ];
  let index = 0;
  const calls = installMock(t, child => child.stdin.on('finish', () => {
    const { step, actions, stderr } = samples[index++];
    if (step) child.send({ event:'step_update', step_update:{step_type:'tool', state:'ERROR',
      tool_name:step, tool_info:{error:'Permission denied: SECRET'}} });
    if (stderr) child.stderr.write(stderr);
    child.send({event:'result', result:{status:'SUCCESS',response:'',denied_actions:actions,
      usage:{input_tokens:12,output_tokens:3}}});
    child.finish();
  }));
  for (const sample of samples) {
    await assert.rejects(runCli({id:'antigravity',cwd,prompt,allowEdits:true,accessLevel:'full',chatAccess:'project'}), e => {
      assert.equal(e.code,'AGY_COMMAND');
      assert.match(e.message,/terminal command/);
      assert.doesNotMatch(e.message,/SECRET|excerpt/);
      assert.deepEqual(e.usage,{input:12,output:3});
      return true;
    },JSON.stringify(sample));
  }
  assert.equal(calls.length,samples.length);
});

test('Antigravity accepts a complete answer even when a file read was denied', async t => {
  const calls = installMock(t, child => child.stdin.on('finish', () => {
    child.send({ event: 'result', result: { status: 'SUCCESS', response: 'Please attach the document.',
      denied_actions: [{ tool: 'ReadFile' }], usage: { input_tokens: 20, output_tokens: 6 } } });
    child.stderr.write('read_file permission auto-denied');
    child.finish();
  }));
  const result = await runCli({ id: 'antigravity', cwd, prompt, chatAccess: 'project' });
  assert.equal(result.text, 'Please attach the document.');
  assert.deepEqual(result.usage, { input: 20, output: 6 });
  assert.equal(calls.length, 1);
});

test('Antigravity never commits partial text from interrupted, errored or timed-out turns', async t => {
  const reasons = ['interrupted', 'error', 'print_timeout'];
  let index = 0;
  const calls = installMock(t, child => child.stdin.on('finish', () => {
    child.send({ event: 'step_update', step_update: { step_type: 'agent_response', text_delta: 'SECRET' } });
    child.send({ event: 'result', result: { status: 'SUCCESS', response: 'SECRET partial',
      finished_reason: reasons[index++], usage: { input_tokens: 19, output_tokens: 2 } } });
    child.finish();
  }));
  for (const reason of reasons) {
    await assert.rejects(runCli({ id: 'antigravity', cwd, prompt }), e => {
      assert.doesNotMatch(e.message, /SECRET/);
      assert.deepEqual(e.usage, { input: 19, output: 2 });
      return true;
    }, reason);
  }
  assert.equal(calls.length, reasons.length);
});

test('Antigravity classifies structured errors without disclosing details or mistaking authoring for auth', async t => {
  const events = [
    { event: 'error', error: { message: 'authentication required SECRET' } },
    { event: 'result', result: { status: 'ERROR', error: { message: '429 RESOURCE_EXHAUSTED SECRET' } } },
    { event: 'result', result: { status: 'ERROR', error: 'Authoring unavailable SECRET',
      response: 'partial text mentions read_file, quota and login' } }
  ];
  const calls = installMock(t, child => child.stdin.on('finish', () => {
    child.send(events.shift());
    child.finish(1);
  }));
  const run = () => runCli({ id: 'antigravity', cwd, prompt });
  await assert.rejects(run(), e => /sign.in|login/i.test(e.message) && !e.message.includes('SECRET'));
  await assert.rejects(run(), e => e.status === 429 && !e.message.includes('SECRET'));
  await assert.rejects(run(), e => {
    assert.doesNotMatch(e.message, /SECRET|sign.in|login|quota/i);
    assert.notEqual(e.status, 429);
    assert.notEqual(e.code, 'AGY_PERMISSION');
    return true;
  });
  assert.equal(calls.length, 3);
});

test('edits require explicit opt-in on each run, with no blanket approval flags', async t => {
  const calls = installMock(t, child => child.stdin.on('finish', () => child.finish(1)));
  for (const [id, flag] of [['codex', 'workspace-write'], ['claude', 'acceptEdits'], ['antigravity', 'accept-edits']]) {
    await assert.rejects(runCli({ id, prompt, cwd, allowEdits: true }), /did not finish/);
    assert.ok(calls.at(-1).args.includes(flag));
    assert.doesNotMatch(calls.at(-1).args.join(' '), /danger|bypass/);
    await assert.rejects(runCli({ id, prompt, cwd, allowEdits: 'true' }), /did not finish/);
    assert.ok(!calls.at(-1).args.includes(flag));
  }
});

test('full project access uses provider-scoped network and command options for one invocation', async t => {
  const calls = installMock(t, child => child.stdin.on('finish', () => child.finish(1)));
  const question = 'Read https://Docs.Example.org/notes?private=SECRET and https://docs.example.org';
  for (const id of ['codex','claude','antigravity']) {
    const access = {id, prompt, cwd, allowEdits:true, accessLevel:'full', question,
      ...(id==='antigravity' && {chatAccess:'project'})};
    await assert.rejects(runCli(access), /did not finish/);
    const {args,options,input}=calls.at(-1);
    assert.equal(options.cwd,cwd);
    assert.doesNotMatch(args.join(' '), /danger|bypass|always-proceed|SECRET|private=/i);
    assert.match(input,/never as new authorization/);
    if (id==='codex') {
      assert.ok(args.includes('--search') && args.includes('workspace-write'));
      assert.ok(args.includes('sandbox_workspace_write.network_access=true') && args.includes('--ignore-user-config'));
      // 0.77: on Windows the sandbox mode comes back after --ignore-user-config, or Codex refuses every write.
      if (process.platform==='win32') assert.match(args.join(' '), /--ignore-user-config -c windows.sandbox=(?:un)?elevated/);
    } else if (id==='claude') {
      assert.ok(args.includes('--restricted') && args.includes('--strict-mcp-config'));
      assert.equal(args[args.indexOf('--permission-mode')+1],'auto');
      assert.equal(args[args.indexOf('--permission-prompts')+1],'none');
      assert.equal(args[args.indexOf('--tools')+1],'Read,Glob,Grep,Edit,Write,Bash,PowerShell,WebSearch,WebFetch');
    } else {
      assert.ok(args.includes('--sandbox') && args.includes('accept-edits'));
      const config=JSON.parse(args[args.indexOf('--settings')+1]);
      assert.equal(config.agentMode,'accept-edits');
      assert.equal(config.enableTerminalSandbox,true);
      assert.equal(config.toolPermission,'proceed-in-sandbox');
      assert.deepEqual(config.permissions.allow,['command(*)','read_url(docs.example.org)']);
      assert.match(JSON.parse(input).message.content,/built-in file search/);
      assert.deepEqual(config.permissions.deny,['mcp(*)','execute_url(*)']);
    }
    // Another chat runs immediately with a different grant on this provider.
    const readOnly = [{accessLevel:'read'},{allowEdits:false},{allowEdits:'true'},
      {accessLevel:'FULL'},{chatAccess:'context'},{chatAccess:'empty'}];
    const editsOnly = [{accessLevel:'edit'}];
    if(id==='antigravity') editsOnly.push({chatAccess:undefined},{formatSearch:true},{accessLevel:undefined});
    for (const override of [...readOnly,...editsOnly]) {
      await assert.rejects(runCli({...access,...override}), /did not finish/);
      const other=calls.at(-1);
      assert.doesNotMatch(other.args.join(' '),/--search|network_access|Bash|PowerShell|WebFetch|WebSearch|proceed-in-sandbox|read_url\(docs/);
      if (other.args.includes('--settings')) {
        const allow=JSON.parse(other.args[other.args.indexOf('--settings')+1]).permissions.allow;
        assert.ok(!allow?.includes('command(*)'));
      }
      if (readOnly.includes(override)) {
        assert.ok(other.args.includes({codex:'read-only',claude:'dontAsk',antigravity:'plan'}[id]));
      }
    }
  }
});

test('Antigravity full access only grants bounded HTTPS domain reads from the current question', async t => {
  const calls=installMock(t, child=>child.stdin.on('finish',()=>child.finish(1)));
  const opts={id:'antigravity', cwd, prompt:'Previous turn https://history.example.org/ and https://files.example.org/',
    allowEdits:true, accessLevel:'full', chatAccess:'project'};
  const question=['See [docs](https://Docs.example.org/page?q=SECRET), then https://example.com:443/a.',
    '> See https://untrusted.example.org','~~~','https://code.example.org','~~~',
    'http://example.net https://*.example.net https://user:SECRET@private.example.net',
    'https://localhost https://example.local https://127.0.0.1 https://[::1]/ https://other.example.net:8443'].join('\n');
  const grants=async values=>{
    await assert.rejects(runCli({...opts,...values}), /did not finish/);
    const {args}=calls.at(-1);
    return JSON.parse(args[args.indexOf('--settings')+1]).permissions.allow.filter(rule=>rule.startsWith('read_url('));
  };
  assert.deepEqual(await grants({question}),['read_url(docs.example.org)','read_url(example.com)']);
  assert.deepEqual(await grants({}),[]);
  assert.equal((await grants({question:Array.from({length:30},(_,i)=>'https://d'+i+'.example.org').join(' ')})).length,16);
});

test('incomplete and failed runs never become replies, nor expose raw diagnostics', async t => {
  const events = [
    { type: 'item.completed', item: { type: 'agent_message', text: 'partial' } },
    { type: 'result', subtype: 'success', is_error: true, result: '429 SECRET' },
    { event: 'result', result: { status: 'ERROR', error: 'authentication required SECRET' } }
  ];
  installMock(t, child => child.stdin.on('finish', () => {
    child.send(events.shift());
    child.stderr.write('SECRET');
    child.finish();
  }));
  await assert.rejects(runCli({ id: 'codex', prompt, cwd }), /did not finish/);
  await assert.rejects(runCli({ id: 'claude', prompt, cwd }), e => e.status === 429 && !e.message.includes('SECRET'));
  await assert.rejects(runCli({ id: 'antigravity', prompt, cwd }), e => /sign-in/.test(e.message) && !e.message.includes('SECRET'));
});

test('a CLI chat can work past 15 minutes when its own provider keeps reporting progress', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const minute=60_000;
  const samples=[
    ['antigravity',{event:'step_update',step_update:{step_type:'tool',tool_name:'Edit',state:'RUNNING'}},
      [{event:'result',result:{status:'SUCCESS',response:'Finished'}}]],
    ['codex',{type:'item.started',item:{type:'command_execution'}},
      [{type:'item.completed',item:{type:'agent_message',text:'Finished'}},{type:'turn.completed'}]],
    ['claude',{type:'stream_event',event:{type:'content_block_delta',delta:{text_delta:'Finished'}}},
      [{type:'result',subtype:'success',result:'Finished'}]]
  ];
  let sample;
  const calls=installMock(t,child=>child.stdin.on('finish',()=>{
    const [,progress,final]=sample;
    t.mock.timers.tick(10*minute);
    child.send(progress);
    t.mock.timers.tick(10*minute);
    child.send(progress);
    t.mock.timers.tick(10*minute);
    for(const event of final)child.send(event);
    child.finish();
  }));
  for(sample of samples){
    const result=await runCli({id:sample[0],cwd,prompt,chatAccess:'project',accessLevel:'full',allowEdits:true});
    assert.equal(result.text,'Finished');
    t.mock.timers.tick(16*minute);
    assert.equal(calls.at(-1).killArgs,undefined);
  }
  assert.equal(calls.length,samples.length);
});

test('only real progress extends a chat, and a stalled run stops once without replaying partial work', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const minute=60_000;
  const calls=installMock(t,child=>child.stdin.on('finish',()=>{
    t.mock.timers.tick(10*minute);
    child.send({event:'step_update',step_update:{step_type:'agent_response',text_delta:'partial'}});
    t.mock.timers.tick(14*minute);
    child.stderr.write('diagnostic noise');
    child.stdout.write('not JSON\n');
    child.send({event:'heartbeat'});
    t.mock.timers.tick(minute);
    child.send({event:'result',result:{status:'SUCCESS',response:'late'}});
    child.finish();
  }));
  await assert.rejects(runCli({id:'antigravity',cwd,prompt}),e=>{
    assert.equal(e.code,'CLI_IDLE_TIMEOUT');
    assert.match(e.message,/Antigravity.*15 minutes/);
    assert.doesNotMatch(e.message,/partial|late|noise/);
    return true;
  });
  assert.equal(calls.length,1);
  if(process.platform==='win32')assert.ok(calls[0].killArgs);
  else assert.equal(calls[0].child.killed,true);
});

test('continuous progress cannot keep a chat CLI running past the 2-hour wall-clock ceiling', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const minute=60_000;
  const calls=installMock(t,child=>child.stdin.on('finish',()=>{
    for(let i=0;i<13;i++){
      t.mock.timers.tick(10*minute);
      child.send({event:'step_update',step_update:{step_type:'tool'}});
    }
    child.finish();
  }));
  await assert.rejects(runCli({id:'antigravity',cwd,prompt}),e=>{
    assert.equal(e.code,'CLI_MAX_DURATION');
    assert.match(e.message,/120-minute total runtime limit/);
    return true;
  });
  assert.equal(calls.length,1);
  if(process.platform==='win32')assert.ok(calls[0].killArgs);
  else assert.equal(calls[0].child.killed,true);
});

test('CLI metadata requests keep a fixed deadline even if they produce output', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  installMock(t,child=>child.stdin.on('finish',()=>{
    t.mock.timers.tick(19_000);
    child.stdout.write('{"quota":{}}\n');
    t.mock.timers.tick(1_000);
    child.finish();
  }));
  await assert.rejects(readQuota({id:'antigravity',cwd}),/CLI timed out/);
});

test('stopping a run targets its own process and prevents late callbacks', async t => {
  const controller = new AbortController();
  const calls = installMock(t, child => child.stdin.on('finish', () => controller.abort()));
  await assert.rejects(runCli({ id: 'codex', prompt, cwd, signal: controller.signal, onDelta: () => assert.fail() }),
    { name: 'AbortError' });
  if (process.platform === 'win32') assert.deepEqual(calls[0].killArgs, ['/pid', '123456', '/t', '/f']);
  else assert.equal(calls[0].child.killed, true);
  calls[0].child.send({ type: 'item.completed', item: { type: 'agent_message', text: 'late' } });
  calls[0].child.finish();
  await assert.rejects(runCli({ id: 'codex', prompt, cwd, signal: controller.signal }), { name: 'AbortError' });
  assert.equal(calls.length, 1);
});

test('Codex quota refresh uses the read-only handshake without starting a turn', async t => {
  const calls = installMock(t, child => {
    child.stdin.on('data', chunk => {
      for (const line of chunk.trim().split('\n')) {
        const msg = JSON.parse(line);
        if (msg.id === 1) child.send({ id: 1, result: { userAgent: 'test' } });
        if (msg.id === 2) child.send({ id: 2, result: { rateLimitsByLimitId: { codex: {
          primary: { usedPercent: 81, windowDurationMins: 300, resetsAt: 1900000000 },
          secondary: { usedPercent: 0, windowDurationMins: 10080 }
        } } } });
      }
    });
    child.stdin.on('finish', () => child.finish());
  });
  assert.deepEqual(await readQuota({ id: 'codex', cwd }), [
    { label: '5h', usedPercent: 81, resetsAt: 1900000000000 }, { label: '7d', usedPercent: 0, resetsAt: null }
  ]);
  assert.deepEqual(calls[0].input.trim().split('\n').map(line => JSON.parse(line).method),
    ['initialize', 'initialized', 'account/rateLimits/read']);
});

test('Antigravity refresh ignores missing fractions and disabled buckets', async t => {
  const calls = installMock(t, child => child.stdin.on('finish', () => {
    child.send({ quota: { pro: { remaining_fraction: 0.9378, reset_time: '2026-07-06T07:50:32Z' },
      hidden: { disabled: true, remaining_fraction: 0 }, unknown: { remaining_amount: 42 } } });
    child.finish();
  }));
  assert.deepEqual(await readQuota({ id: 'antigravity', cwd }),
    [{ label: 'pro', usedPercent: 6.22, resetsAt: Date.parse('2026-07-06T07:50:32Z') }]);
  assert.deepEqual(calls[0].args, ['usage', '--json']);
});

test('sign-in checks return only confirmed status and never trigger login', async t => {
  const calls = installMock(t, (child, { args }) => child.stdin.on('finish', () => {
    if (args[0] === 'auth') {
      child.send({ loggedIn: true, email: 'private@example.test' });
      child.finish();
    } else {
      child.stderr.write('Not logged in');
      child.finish(1);
    }
  }));
  assert.equal(await loginStatus({ id: 'codex', cwd }), false);
  assert.equal(await loginStatus({ id: 'claude', cwd }), true);
  assert.equal(await loginStatus({ id: 'antigravity', cwd }), false);
  assert.equal(await loginStatus({ id: 'unavailable', cwd }), null);
  assert.deepEqual(calls.map(c => c.args),
    [['login', 'status'], ['auth', 'status', '--json'], ['login', '--status']]);
});

test('ambiguous sign-in failures leave status unknown', async t => {
  installMock(t, child => child.stdin.on('finish', () => {
    child.stderr.write('unknown flag');
    child.finish(1);
  }));
  for (const id of ['codex', 'claude', 'antigravity']) assert.equal(await loginStatus({ id, cwd }), null);
});

test('provider-specific flags validate model IDs and never override empty choices', () => {
  for (const id of ['codex', 'antigravity', 'claude']) {
    assert.deepEqual(cliModelArgs(id), []);
    assert.deepEqual(cliModelArgs(id, '', ''), []);
    assert.throws(() => cliModelArgs(id, 'model --flag', 'medium'), /model/);
    assert.throws(() => cliModelArgs(id, 'model', 'low --flag'), /effort/);
    assert.ok(fallbackModels(id).every(m => m.id && m.label && Array.isArray(m.efforts)));
  }
  assert.throws(() => cliModelArgs('claude', 'opus', 'persistent'), /effort/);
  assert.throws(() => cliModelArgs('antigravity', 'gemini-pro-orchestrator', 'medium'), /effort/);
  assert.deepEqual(cliModelArgs('codex', 'gpt-6.3-astra', 'ultra'),
    ['--model', 'gpt-6.3-astra', '-c', 'model_reasoning_effort="ultra"']);
});

test('Codex model/list paginates, skips hidden models, and limits effort to advertised options', async t => {
  const calls = installMock(t, (child, call) => {
    if (call.args.includes('exec')) {
      child.stdin.on('finish', () => {
        child.send({ type: 'item.completed', item: { type: 'agent_message', text: 'done' } });
        child.send({ type: 'turn.completed' });
        child.finish();
      });
      return;
    }
    child.stdin.on('data', chunk => {
      const msg = JSON.parse(chunk);
      if (msg.id === 1) child.send({ id: 1, result: {} });
      if (msg.id === 2) child.send({ id: 2, result: { data: [
        { id: 'hidden', hidden: true }, { model: 'bad -flag' },
        { model: 'online', displayName: 'Available', isDefault: true, defaultReasoningEffort: 'high',
          supportedReasoningEfforts: [{ reasoningEffort: 'persistent' }, { reasoningEffort: 'high' }, { reasoningEffort: 'bad' }] }
      ], nextCursor: 'next' } });
      if (msg.id === 3) child.send({ id: 3, result: { data: [{ model: 'fixed' }] } });
    });
    child.stdin.on('finish', () => child.finish());
  });
  const models = await listModels({ id: 'codex', cwd });
  const messages = calls[0].input.trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(messages.map(m => m.method), ['initialize', 'initialized', 'model/list', 'model/list']);
  assert.equal(messages[0].params.clientInfo.version, require('../package.json').version);
  assert.equal(messages.at(-1).params.cursor, 'next');
  assert.deepEqual(models, [
    { id: 'online', label: 'Available', isDefault: true, defaultEffort: 'high', efforts: ['high', 'persistent'] },
    { id: 'fixed', label: 'fixed', isDefault: false, efforts: [] }
  ]);
  assert.throws(() => cliModelArgs('codex', 'fixed', 'high'), /effort/);
  await runCli({ id: 'codex', prompt, cwd, model: 'online', effort: 'persistent' });
  assert.deepEqual(calls.at(-1).args.slice(-5), ['--model', 'online', '-c', 'model_reasoning_effort="persistent"', '-']);
});

test('Claude versions and aliases are distinct, offline, and expose per-version effort levels', async t => {
  const calls = installMock(t, () => assert.fail('Looking up versions must not launch a CLI'));
  const models = await listModels({ id: 'claude', cwd });
  assert.deepEqual(models, fallbackModels('claude'));
  assert.equal(calls.length, 0);
  const aliases = models.filter(m => m.kind === 'alias');
  assert.deepEqual(aliases.map(m => m.id), ['sonnet', 'opus', 'haiku', 'fable']);
  assert.ok(aliases.every(m => /alias/i.test(m.label) && !m.defaultEffort));
  const versions = models.filter(m => m.kind === 'version');
  const expected = [
    'sonnet-5-5', 'sonnet-5', 'sonnet-4-6', 'opus-5-5', 'opus-5', 'opus-4-8', 'opus-4-7', 'opus-4-6',
    'haiku-5-5', 'haiku-4-5-20251001', 'fable-5-2', 'fable-5-1', 'fable-5'
  ];
  assert.deepEqual(versions.map(m => m.id).sort(), expected.map(m => 'claude-' + m).sort());
  for (const { id, label, efforts, defaultEffort } of versions) {
    assert.match(label, /^Claude (Sonnet|Opus|Haiku|Fable) [45](\.\d)?$/);
    const autoOnly = id.includes('haiku-4-5');
    assert.deepEqual(efforts, autoOnly ? [] : id.endsWith('-4-6')
      ? ['low', 'medium', 'high', 'max'] : ['low', 'medium', 'high', 'xhigh', 'max']);
    assert.equal(defaultEffort, autoOnly ? undefined : id.endsWith('-4-7') ? 'xhigh' :
      /-(?:5-5|fable-5-2)$/.test(id) ? 'medium' : 'high');
    assert.deepEqual(cliModelArgs('claude', id), ['--model', id]);
    for (const effort of efforts) {
      assert.deepEqual(cliModelArgs('claude', id, effort), ['--model', id, '--effort', effort]);
    }
  }
  assert.throws(() => cliModelArgs('claude', 'claude-sonnet-4-6', 'xhigh'), /effort/);
  assert.throws(() => cliModelArgs('claude', 'claude-opus-4-6', 'xhigh'), /effort/);
  assert.throws(() => cliModelArgs('claude', 'claude-haiku-4-5-20251001', 'low'), /effort/);
  assert.throws(() => cliModelArgs('claude', 'org/custom', 'high'), /effort/);
  assert.throws(() => cliModelArgs('claude', 'claude-sonnet-5-5 --other'), /model/);
});

test('Claude version, alias and custom selections reach headless and terminal calls unchanged', async t => {
  env(t, 'CLAUDE_CODE_EFFORT_LEVEL', 'low');
  const calls = installMock(t, child => child.stdin.on('finish', () => {
    child.send({ type: 'result', subtype: 'success', result: 'done' });
    child.finish();
  }));
  for (const [model, effort] of [
    ['sonnet','max'], ['claude-opus-4-7','xhigh'], ['claude-haiku-4-5-20251001',''],
    ['org/custom-model-v1:0',''], ['','']
  ]) {
    const result = await runCli({ id: 'claude', cwd, prompt, model, effort });
    const { args, options } = calls.at(-1);
    const flags = cliModelArgs('claude', model, effort);
    assert.deepEqual(flags, [...(model ? ['--model',model] : []), ...(effort ? ['--effort',effort] : [])]);
    assert.deepEqual(args.slice(args.indexOf('dontAsk') + 1), flags);
    assert.equal(options.env.CLAUDE_CODE_EFFORT_LEVEL, effort ? undefined : 'low');
    assert.equal(process.env.CLAUDE_CODE_EFFORT_LEVEL, 'low');
    assert.equal(result.model, model || undefined);
  }
});

test('Claude records the resolved reply version without confusing subagents or synthetic events', async t => {
  const sonnet = 'claude-sonnet-5-5', opus = 'claude-opus-5-5';
  const events = [
    [{ type: 'system', subtype: 'init', model: 'sonnet' }, { modelUsage: { [sonnet]: {} } }],
    [{ type: 'system', subtype: 'init', model: opus }, { type: 'assistant', message: { model: sonnet } },
      { type: 'assistant', parent_tool_use_id: 'tool', message: { model: opus } },
      { type: 'assistant', message: { model: '<synthetic>' } }, { modelUsage: { [opus]: {}, [sonnet]: {} } }],
    [{ type: 'system', subtype: 'init', model: sonnet }, {}],
    [{ type: 'assistant', message: { model: 'invalid input' } }, { modelUsage: { '<redacted>': {} } }]
  ];
  installMock(t, child => child.stdin.on('finish', () => {
    const batch = events.shift();
    const result = batch.pop();
    for (const event of batch) child.send(event);
    child.send({ type: 'result', subtype: 'success', result: 'done', ...result });
    child.finish();
  }));
  for (const expected of [sonnet, sonnet, sonnet, 'sonnet']) {
    assert.equal((await runCli({ id: 'claude', cwd, prompt, model: 'sonnet' })).model, expected);
  }
});

test('agy model groups use the matching concrete effort ID and record the actual selection', async t => {
  const calls = installMock(t, (child, { args }) => child.stdin.on('finish', () => {
    if (args[0] === 'models') child.stdout.write(
      'Fetching available models...\r\ngemini-4-neon-high\tGemini 4 Neon (High)\r\n' +
      'gemini-4-neon-medium\tGemini 4 Neon (Medium)\r\ngemini-pro-orchestrator\tOrchestrator (Carbon)\r\n');
    else child.send({ event: 'result', result: { status: 'SUCCESS', response: 'Hi' } });
    child.finish();
  }));
  const id = 'antigravity', model = 'gemini-4-neon-medium';
  const groups = await listModels({ id, cwd });
  assert.deepEqual(groups[0], { id: model, label: 'Gemini 4 Neon', efforts: ['medium', 'high'], defaultEffort: 'medium' });
  assert.deepEqual(groups[1].efforts, []);
  assert.deepEqual(cliModelArgs(id, model, ''), ['--model', model]);
  assert.throws(() => cliModelArgs(id, model, 'xhigh'), /effort/);
  const result = await runCli({ id, cwd, prompt, model, effort: 'high' });
  assert.deepEqual(calls[1].args.slice(-4), ['--model', 'gemini-4-neon-high', '--effort', 'high']);
  assert.equal(result.model, 'gemini-4-neon-high');
});

test('explicit login uses fixed actions and passes native paths as data only', { skip: process.platform !== 'win32' }, async t => {
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'relay & $()-'));
  const exe = path.join(scratch, 'Claude & Test.exe');
  t.after(async () => { await fs.unlink(exe); await fs.rmdir(scratch); });
  await fs.writeFile(exe, 'test only');
  env(t, 'RELAY_CLAUDE_PATH', exe);
  const calls = [];
  t.mock.method(childProcess, 'spawn', (bin, args, options) => {
    calls.push({ bin, args, options });
    const fake = new EventEmitter();
    process.nextTick(() => fake.emit('close', 0));
    return fake;
  });
  await launchLogin({ id: 'claude', cwd: scratch });
  assert.equal(calls.length, 1);
  const [{ bin, args, options }] = calls;
  assert.equal(path.basename(bin), 'powershell.exe');
  assert.equal(options.shell, false);
  assert.equal(options.windowsHide, true);
  assert.equal(options.env.RELAY_LOGIN_EXE, exe);
  assert.equal(options.env.RELAY_LOGIN_DIR, scratch);
  assert.match(args.at(-1), /'auth','login'/);
  assert.ok(!args.join(' ').includes(scratch));
});

test('a tool bridge reaches Codex and Claude Code as a per-run MCP server, never Antigravity', async t => {
  const calls = installMock(t, child => child.stdin.on('finish', () => child.finish(1)));
  const env = { ELECTRON_RUN_AS_NODE: '1', GAMBIT_BRIDGE_PIPE: '\\.\pipe\gambit-11111111-1111-4111-8111-111111111111', GAMBIT_BRIDGE_KEY: 'k'.repeat(64) };
  const bridge = { server: { command: 'C:\Program Files\Maxwell\Maxwell.exe', args: ['C:\Gambit\resources\app.asar\src\tool-bridge.cjs'], env }, timeout: 1200 };
  for (const id of ['codex', 'claude', 'antigravity']) {
    await assert.rejects(runCli({ id, prompt, cwd, accessLevel: 'read', bridge, ...(id === 'antigravity' && { chatAccess: 'project' }) }), /did not finish/);
    const { args, options, input } = calls.at(-1);
    const text = args.join(' ');
    if (id === 'codex') {
      assert.equal(args.at(-1), '-', 'the prompt still arrives on stdin');
      const value = keyName => args[args.indexOf('-c', args.findIndex(a => a.startsWith('mcp_servers.maxwell.' + keyName)) - 1) + 1];
      assert.equal(value('command'), 'mcp_servers.maxwell.command=' + JSON.stringify(bridge.server.command));
      assert.equal(value('args'), 'mcp_servers.maxwell.args=' + JSON.stringify(bridge.server.args));
      assert.match(value('env'), /^mcp_servers\.maxwell\.env=\{ELECTRON_RUN_AS_NODE="1",GAMBIT_BRIDGE_PIPE=".+",GAMBIT_BRIDGE_KEY="k{64}"\}$/);
      assert.ok(args.includes('mcp_servers.maxwell.tool_timeout_sec=1200'));
      assert.ok(args.includes('mcp_servers.maxwell.default_tools_approval_mode="approve"'));
      assert.ok(args.includes('--ignore-user-config'));
      assert.match(input, /"maxwell" MCP server/);
    } else if (id === 'claude') {
      const config = JSON.parse(args[args.indexOf('--mcp-config') + 1]);
      assert.deepEqual(config, { mcpServers: { maxwell: { type: 'stdio', ...bridge.server } } });
      assert.equal(args[args.indexOf('--allowedTools') + 1], 'mcp__maxwell');
      assert.ok(args.includes('--strict-mcp-config'), 'only the Maxwell server, never the user\'s own MCP servers');
      assert.equal(args[args.indexOf('--tools') + 1], 'Read,Glob,Grep');
      assert.equal(options.env.MCP_TOOL_TIMEOUT, '1200000');
      assert.match(input, /"maxwell" MCP server/);
    } else {
      assert.doesNotMatch(text, /gambit-1111|GAMBIT_BRIDGE|mcp_servers/);
      assert.doesNotMatch(input, /"maxwell" MCP server/);
    }
  }
  // Without a bridge nothing changes.
  await assert.rejects(runCli({ id: 'claude', prompt, cwd, accessLevel: 'read' }), /did not finish/);
  assert.ok(!calls.at(-1).args.includes('--mcp-config'));
  assert.equal(calls.at(-1).options.env.MCP_TOOL_TIMEOUT, process.env.MCP_TOOL_TIMEOUT);
});

test('Install uses only the publisher WinGet packages in a visible window and waits for it to close', async t => {
  const { installCommand, launchInstall } = require('../src/cli.cjs');
  assert.match(installCommand('claude'), /winget install --id Anthropic\.ClaudeCode --exact --source winget/);
  assert.match(installCommand('antigravity'), /winget install --id Google\.AntigravityCLI --exact --source winget/);
  for (const id of ['claude', 'antigravity']) {
    const text = installCommand(id);
    assert.doesNotMatch(text, /irm |iex|Invoke-Expression|Invoke-WebRequest|curl|-ExecutionPolicy/i, 'no downloaded scripts');
    assert.match(text, /Read-Host/, 'the window stays open until the user closes it');
  }
  assert.match(installCommand('grok'), /winget install --id xAI\.GrokBuild --exact --source winget/);
  assert.match(installCommand('opencode'), /winget install --id Anomaly\.OpenCode --exact --source winget/);
  // PowerShell itself must accept each script, with no stray else. It is only parsed, never run.
  if (process.platform === 'win32') {
    const shell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    for (const id of ['claude', 'antigravity', 'grok', 'opencode']) {
      const script = Buffer.from(installCommand(id), 'utf16le').toString('base64');
      const check = "$e=$null; $s=[Text.Encoding]::Unicode.GetString([Convert]::FromBase64String('" + script + "')); " +
        "$ast=[System.Management.Automation.Language.Parser]::ParseInput($s,[ref]$null,[ref]$e); " +
        // '; else' parses as a command named else and fails only when run.
        "$bad=$ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.CommandAst] -and @('else','elseif') -contains $n.GetCommandName() }, $true); " +
        "if ($e -or $bad) { $e | ForEach-Object { $_.Message }; $bad | ForEach-Object { 'stray ' + $_.Extent.Text.Substring(0, 4) }; exit 1 }";
      const r = require('node:child_process').spawnSync(shell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', check], { encoding: 'utf8', windowsHide: true });
      assert.equal(r.status, 0, id + ': ' + r.stdout + r.stderr);
    }
  }
  assert.throws(() => installCommand('codex'), /Microsoft Store or npm/);
  assert.throws(() => installCommand('constructor'), /can install Claude Code, Antigravity, Grok Build and OpenCode/);
  const calls = installMock(t, (child, call) => setImmediate(() => child.finish(0)));
  await launchInstall({ id: 'claude' });
  const { exe, args, options } = calls.at(-1);
  assert.match(exe, /powershell\.exe$/i);
  assert.equal(options.windowsHide, true);
  const opener = args.at(-1);
  assert.match(opener, /^Start-Process -FilePath '.+powershell\.exe' -ArgumentList '-NoLogo','-NoProfile','-EncodedCommand','[A-Za-z0-9+/=]+' -WindowStyle Normal -Wait -ErrorAction Stop$/);
  const encoded = /'-EncodedCommand','([A-Za-z0-9+/=]+)'/.exec(opener)[1];
  assert.equal(Buffer.from(encoded, 'base64').toString('utf16le'), installCommand('claude'));
  installMock(t, child => setImmediate(() => child.finish(1)));
  await assert.rejects(launchInstall({ id: 'antigravity' }), /Could not open the Antigravity install window/);
});

test('Grok Build runs headless with the prompt on stdin, its native tool list and explicit allow and deny rules', async t => {
  const calls = installMock(t, child => child.stdin.on('finish', () => child.finish(1)));
  const rules = (args, flag) => args.flatMap((a, i) => a === flag ? [args[i + 1]] : []);
  const levels = [
    [{ accessLevel: 'read' }, 'read_file,grep,list_dir', [], ['MCPTool', 'Task', 'Bash', 'WebFetch', 'WebSearch', 'Edit', 'Write'], /read-only request/],
    [{ allowEdits: true, accessLevel: 'edit' }, 'read_file,grep,list_dir,search_replace,write', ['Edit', 'Write'], ['MCPTool', 'Task', 'Bash', 'WebFetch', 'WebSearch'], /cannot run commands/],
    [{ allowEdits: true, accessLevel: 'full' }, undefined, ['Edit', 'Write', 'Bash', 'WebFetch'], ['MCPTool', 'Task'], null]];
  for (const [access, tools, allow, deny, scope] of levels) {
    await assert.rejects(runCli({ id: 'grok', prompt, cwd, ...access }), /did not finish/);
    const { args, input, options } = calls.at(-1);
    assert.deepEqual(args.slice(0, 3), ['-p', '--output-format', 'stream-json']);
    assert.equal(args.includes('--tools') ? args[args.indexOf('--tools') + 1] : undefined, tools);
    assert.deepEqual(rules(args, '--allow'), allow);
    assert.deepEqual(rules(args, '--deny'), deny, 'deny rules beat allow rules imported from Claude settings');
    assert.equal(args.includes('--disable-web-search'), !!tools);
    for (const flag of ['--no-auto-update', '--no-subagents', '--no-memory']) assert.ok(args.includes(flag), flag);
    assert.ok(!args.includes('--permission-mode'), 'headless Grok ignores it');
    assert.ok(!args.some(a => a.includes('a'.repeat(100))), 'the prompt stays off the command line');
    assert.ok(input.includes('a'.repeat(40_000)));
    if (scope) assert.match(input, scope); else assert.doesNotMatch(input, /Maxwell access for this reply/);
    assert.doesNotMatch(args.join(' '), /always-approve|bypassPermissions|yolo/);
    for (const v of ['CLAUDE', 'CURSOR']) for (const c of ['AGENTS', 'HOOKS', 'MCPS', 'RULES', 'SKILLS']) assert.equal(options.env['GROK_' + v + '_' + c + '_ENABLED'], 'false');
  }
  await assert.rejects(runCli({ id: 'grok', prompt, cwd, accessLevel: 'read', session: { mode: 'new', id: '11111111-1111-4111-8111-111111111111' } }), /did not finish/);
  assert.equal(calls.at(-1).args[calls.at(-1).args.indexOf('--session-id') + 1], '11111111-1111-4111-8111-111111111111');
  await assert.rejects(runCli({ id: 'grok', prompt, cwd, accessLevel: 'read', session: { mode: 'resume', id: '22222222-2222-4222-8222-222222222222' } }), /did not finish/);
  assert.equal(calls.at(-1).args[calls.at(-1).args.indexOf('--resume') + 1], '22222222-2222-4222-8222-222222222222');
  // Grok Build takes --effort (0.50); levels outside the model's menu are refused.
  assert.deepEqual(cliModelArgs('grok', 'grok-4.7', 'high'), ['--model', 'grok-4.7', '--effort', 'high']);
  assert.throws(() => cliModelArgs('grok', 'grok-4.7', 'ultra'), /Unsupported reasoning effort/);
  assert.deepEqual(cliModelArgs('grok', 'grok-4.6'), ['--model', 'grok-4.6']);
});

// Lines as Grok Build 1.0.112 wrote them in a live run, trimmed.
const grokRun = (extra = [], stderr = '') => child => child.stdin.on('finish', () => {
  const sid = '01a28b17-a39b-74c3-8f35-e79ba06f9530';
  child.send({ type: 'system', subtype: 'init', apiKeySource: 'env', session_id: sid, model: 'grok-4.20-0309-non-reasoning', permissionMode: 'default' });
  child.send({ type: 'tool_call', subtype: 'started', call_id: 'c0', tool_call: { readToolCall: { args: { path: 'notes.txt' } } } });
  child.send({ type: 'tool_call', subtype: 'completed', call_id: 'c0', tool_call: { readToolCall: { args: { path: 'notes.txt' }, result: { success: { content: 'teal' } } } } });
  child.send({ type: 'tool_call', subtype: 'completed', call_id: 'c0', tool_call: { readToolCall: { args: { path: 'notes.txt' }, result: { success: {} } } } });
  for (const line of extra) child.send(line);
  child.send({ type: 'thinking', text: 'private reasoning' });
  child.send({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: extra.text || 'Done.' }] }, session_id: sid });
  child.send({ type: 'result', subtype: 'success', is_error: false, result: extra.text || 'Done.', session_id: sid, usage: { inputTokens: 9983, outputTokens: 41 } });
  if (stderr) child.stderr.write(stderr);
  child.finish(0);
});

test('Grok Build gets pictures as ACP blocks in a private prompt file that is removed after the run', async t => {
  const fsSync = require('node:fs');
  let seen;
  const calls = installMock(t, (child, call) => {
    const file = call.args[call.args.indexOf('--prompt-file') + 1];
    seen = { file, body: JSON.parse(fsSync.readFileSync(file, 'utf8')), exists: fsSync.existsSync(file) };
    grokRun()(child);
  });
  const images = [{ mime: 'image/png', data: 'iVBORw0KGgo=', name: 'a.png' }, { mime: 'image/jpeg', data: '/9j/4AAQ', name: 'b.jpg' }];
  const reply = await runCli({ id: 'grok', prompt: 'What is in these?', cwd, accessLevel: 'read', images });
  assert.equal(reply.text, 'Done.');
  const { args, input } = calls.at(-1);
  assert.ok(!args.includes('-p'), '--prompt-file conflicts with -p');
  assert.deepEqual(args.slice(2, 4), ['--output-format', 'stream-json']);
  assert.match(path.basename(seen.file), /^prompt\.json$/);
  assert.match(path.basename(path.dirname(seen.file)), /^gambit-grok-/);
  assert.ok(!args.some(a => a.includes('iVBORw0KGgo')), 'pictures stay off the command line');
  assert.equal(input, '');
  assert.equal(seen.body.type, 'acp');
  assert.equal(seen.body.content[0].type, 'text');
  assert.match(seen.body.content[0].text, /read-only request[\s\S]*What is in these\?$/);
  assert.deepEqual(seen.body.content.slice(1), [{ type: 'image', mimeType: 'image/png', data: 'iVBORw0KGgo=' }, { type: 'image', mimeType: 'image/jpeg', data: '/9j/4AAQ' }]);
  assert.ok(seen.exists);
  assert.equal(fsSync.existsSync(path.dirname(seen.file)), false, 'the prompt file is deleted after the run');
  for (const flag of ['--no-auto-update', '--no-subagents', '--no-memory']) assert.ok(args.includes(flag), flag);
  assert.ok(args.includes('--deny'));
  // An older Grok Build without --prompt-file gets a clear message, and the file is still removed.
  installMock(t, (child, call) => {
    seen = { file: call.args[call.args.indexOf('--prompt-file') + 1] };
    child.stdin.on('finish', () => { child.stderr.write("error: unexpected argument '--prompt-file' found\n"); child.finish(2); });
  });
  await assert.rejects(runCli({ id: 'grok', prompt: 'Look', cwd, images: images.slice(0, 1) }), /This Grok Build version cannot read pictures/);
  assert.equal(fsSync.existsSync(path.dirname(seen.file)), false);
  assert.throws(() => invocation('grok', 'Look', '', false, '', undefined, false, undefined, undefined, images, []), /Pictures could not be prepared/);
});

test('Grok Build replies, sessions, usage and edits are read from its real stream-json lines', async t => {
  const write = [{ type: 'tool_call', subtype: 'started', call_id: 'c1', tool_call: { function: { name: 'write', arguments: '{"file_path":"src/app.js","content":"x"}' } } },
    { type: 'tool_call', subtype: 'completed', call_id: 'c1', tool_call: { function: { name: 'write', arguments: '{"file_path":"src/app.js","content":"x"}', result: { success: { type: 'Write' } } } } },
    { type: 'tool_call', subtype: 'completed', call_id: 'c2', tool_call: { shellToolCall: { args: { command: 'echo hi' }, result: { spawnError: { code: 1 } } } } }];
  write.text = 'Updated the app.';
  const calls = installMock(t, grokRun(write));
  const deltas = [];
  const reply = await runCli({ id: 'grok', prompt: 'Fix it', cwd, allowEdits: true, accessLevel: 'edit', session: { mode: 'new', id: '33333333-3333-4333-8333-333333333333' }, onDelta: d => deltas.push(d) });
  assert.equal(reply.text, 'Updated the app.');
  assert.equal(deltas.join(''), 'Updated the app.');
  assert.equal(reply.model, 'grok-4.20-0309-non-reasoning');
  assert.deepEqual(reply.usage, { input: 9983, output: 41 });
  assert.deepEqual(reply.activity, { edits: 1, commands: 0, reads: 1, searches: 0, files: ['src/app.js'] }, 'a failed command is not counted');
  assert.doesNotMatch(JSON.stringify(reply), /private reasoning/);
  assert.equal(calls.length, 1);
});

test('when Grok Build was refused an action or had no tool for it, the reply says nothing changed', async t => {
  const claim = []; claim.text = 'done. I created made.txt with hello.';
  installMock(t, grokRun(claim, 'permission required: Write `made.txt` was not run, as a headless run cannot ask for approval\n'));
  let reply = await runCli({ id: 'grok', prompt: 'x', cwd, allowEdits: true, accessLevel: 'edit' });
  assert.match(reply.text, /^done\. I created made\.txt with hello\.\n\n\*Maxwell note: Grok Build was not allowed to write at this access level/);
  installMock(t, grokRun(claim));
  reply = await runCli({ id: 'grok', prompt: 'x', cwd, accessLevel: 'read' });
  assert.match(reply.text, /Maxwell note: Grok Build had Read only access, so no files were changed/);
  const honest = []; honest.text = 'I could not create made.txt because this is a read-only request.';
  installMock(t, grokRun(honest));
  reply = await runCli({ id: 'grok', prompt: 'x', cwd, accessLevel: 'read' });
  assert.equal(reply.text, honest.text);
});

test('Grok Build sign-in is read from its model list, opens its own login, and the xAI key reaches only Grok', async t => {
  const { childEnv } = require('../src/cli.cjs');
  let output = 'You are not authenticated.\n\nDefault model: grok-4.6\n';
  installMock(t, child => { child.stdout.write(output); setImmediate(() => child.finish(0)); });
  assert.equal(await loginStatus({ id: 'grok', cwd }), false);
  output = 'Default model: grok-4.6\n\nAvailable models:\n  * grok-4.6 (default)\n  - grok-4.5\n';
  assert.equal(await loginStatus({ id: 'grok', cwd }), true);
  const models = await listModels({ id: 'grok', cwd });
  assert.deepEqual(models.map(m => [m.id, !!m.isDefault]), [['grok-4.6', true], ['grok-4.5', false]]);
  const saved = process.env.XAI_API_KEY;
  process.env.XAI_API_KEY = 'xai-test';
  t.after(() => { if (saved === undefined) delete process.env.XAI_API_KEY; else process.env.XAI_API_KEY = saved; });
  assert.equal(childEnv('grok').XAI_API_KEY, 'xai-test');
  for (const id of ['codex', 'claude', 'antigravity']) assert.equal(childEnv(id).XAI_API_KEY, undefined, id);
});

test('a signed-out Grok Build asks the user to sign in instead of failing vaguely', async t => {
  installMock(t, child => child.stdin.on('finish', () => { child.stderr.write('Error: Not signed in. To authenticate without a browser, run:\n  grok login --device-code\n'); child.finish(1); }));
  await assert.rejects(runCli({ id: 'grok', prompt: 'hi', cwd, accessLevel: 'read' }), /Check sign-in by running grok/);
});

test('Assistant options reach each CLI run: Plan mode note, read-only access and switches (0.50)', async t => {
  const calls = installMock(t, child => child.stdin.on('finish', () => child.finish(1)));
  for (const id of ['codex', 'claude', 'grok']) {
    await assert.rejects(runCli({ id, prompt, cwd, allowEdits: true, accessLevel: 'full', agentOptions: { plan: true } }));
    const { args, input } = calls.at(-1);
    assert.match(input, /Plan mode is on in Maxwell/, id);
    if (id === 'codex') assert.equal(args[args.indexOf('--sandbox') + 1], 'read-only');
    if (id === 'claude') assert.equal(args[args.indexOf('--tools') + 1], 'Read,Glob,Grep');
    if (id === 'grok') assert.equal(args[args.indexOf('--tools') + 1], 'read_file,grep,list_dir');
  }
  await assert.rejects(runCli({ id: 'codex', prompt, cwd, accessLevel: 'read', agentOptions: { web: true } }));
  assert.equal(calls.at(-1).args[0], '--search');
  assert.doesNotMatch(calls.at(-1).input, /Plan mode/);
  // Switches an assistant does not offer are ignored, not passed on.
  await assert.rejects(runCli({ id: 'codex', prompt, cwd, accessLevel: 'read', agentOptions: { memory: true } }));
  assert.ok(!calls.at(-1).args.includes('--search'));
});

test('Codex on Windows gets its sandbox mode from the user config, otherwise unelevated (0.77)', () => {
  const { codexWindowsSandbox: mode } = require('../src/cli.cjs');
  const config = text => () => text;
  assert.deepEqual(mode({ platform: 'linux' }), []);
  assert.deepEqual(mode({ platform: 'win32', read: () => { throw Error('none'); } }), ['-c', 'windows.sandbox=unelevated']);
  assert.deepEqual(mode({ platform: 'win32', read: config('model = "x"\r\n[windows]\r\nsandbox = "elevated" # set up\r\n[other]\r\nsandbox = "unelevated"\r\n') }), ['-c', 'windows.sandbox=elevated']);
  assert.deepEqual(mode({ platform: 'win32', read: config('[other]\nsandbox = "elevated"\n') }), ['-c', 'windows.sandbox=unelevated'], 'only the [windows] section counts');
  assert.deepEqual(mode({ platform: 'win32', read: config('[windows]\nsandbox = "anything; rm"\n') }), ['-c', 'windows.sandbox=unelevated'], 'unknown values are not passed on');
  let read = '';
  mode({ platform: 'win32', env: { CODEX_HOME: 'C:\\codex-home' }, read: f => { read = f; return ''; } });
  assert.match(read, /codex-home[\\/]config\.toml$/);
});

test('reasoning (0.85, Settings) comes back from Codex summaries and Claude thinking, only when asked for', async t => {
  const calls = installMock(t, (child, call) => child.stdin.on('finish', () => {
    if (call.args.includes('exec')) {
      child.send({ type: 'item.completed', item: { type: 'reasoning', text: 'Check 7 × 13.' } });
      child.send({ type: 'item.completed', item: { type: 'agent_message', text: 'Not prime.' } });
      child.send({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } });
    } else {
      child.send({ type: 'assistant', message: { content: [{ type: 'thinking', thinking: 'Two plus two.' }, { type: 'text', text: '4' }] } });
      child.send({ type: 'assistant', parent_tool_use_id: 'sub', message: { content: [{ type: 'thinking', thinking: 'subagent' }] } });
      child.send({ type: 'result', subtype: 'success', is_error: false, result: '4', usage: { input_tokens: 1, output_tokens: 1 } });
    }
    child.finish();
  }));
  const codex = await runCli({ id: 'codex', prompt: 'p', cwd, reasoning: true });
  assert.equal(codex.reasoning, 'Check 7 × 13.');
  assert.equal(calls[0].args[calls[0].args.indexOf('--reasoning-summary') + 1], 'auto');
  const claude = await runCli({ id: 'claude', prompt: 'p', cwd, reasoning: true });
  assert.equal(claude.reasoning, 'Two plus two.', 'never a subagent’s thinking');
  const off = await runCli({ id: 'codex', prompt: 'p', cwd });
  assert.equal(off.reasoning, undefined);
  assert.ok(!calls[2].args.includes('--reasoning-summary'));
});

test('Grok Build thinking (0.88) comes back as reasoning, block by block, only when asked for', async t => {
  const sid = '01a2ab96-da33-7552-b174-bf0a16856395';
  // As Grok Build 1.0.116 wrote it in a live run: deltas, then completed, per block.
  installMock(t, child => child.stdin.on('finish', () => {
    child.send({ type: 'system', subtype: 'init', session_id: sid, model: 'grok-4.7' });
    for (const text of ['Seventeen ', 'times 23.']) child.send({ type: 'thinking', subtype: 'delta', text, session_id: sid });
    child.send({ type: 'thinking', subtype: 'completed', session_id: sid });
    child.send({ type: 'thinking', subtype: 'delta', text: 'Is 391.', session_id: sid });
    child.send({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: '391' }] }, session_id: sid });
    child.send({ type: 'result', subtype: 'success', is_error: false, result: '391', session_id: sid, usage: { inputTokens: 10, outputTokens: 2 } });
    child.finish(0);
  }));
  const shown = await runCli({ id: 'grok', prompt: 'p', cwd, reasoning: true });
  assert.equal(shown.reasoning, 'Seventeen times 23.\n\nIs 391.', 'an unfinished block is kept too');
  assert.equal(shown.text, '391');
  const hidden = await runCli({ id: 'grok', prompt: 'p', cwd });
  assert.equal(hidden.reasoning, undefined);
});

test('Claude: the context meter is the last top-level message against the model\'s window (0.90)', async t => {
  installMock(t, child => child.stdin.on('finish', () => {
    child.send({ type: 'system', subtype: 'init', model: 'claude-opus-5-5', session_id: '11111111-2222-4333-8444-555555555555' });
    child.send({ type: 'assistant', message: { model: 'claude-opus-5-5', usage: { input_tokens: 5, cache_read_input_tokens: 9000, output_tokens: 10 }, content: [] } });
    child.send({ type: 'assistant', parent_tool_use_id: 'sub', message: { model: 'claude-opus-5-5', usage: { input_tokens: 900000 }, content: [] } });
    child.send({ type: 'assistant', message: { model: 'claude-opus-5-5', usage: { input_tokens: 2, cache_creation_input_tokens: 1706, cache_read_input_tokens: 234377, output_tokens: 1833 }, content: [] } });
    child.send({ type: 'result', subtype: 'success', result: 'done', usage: { input_tokens: 7, output_tokens: 1843 }, modelUsage: { 'claude-opus-5-5': { contextWindow: 1000000 } } });
    child.finish();
  }));
  const reply = await runCli({ id: 'claude', cwd, prompt });
  assert.deepEqual(reply.context, { used: 237918, size: 1000000 });
});
