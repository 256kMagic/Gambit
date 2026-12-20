'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Host } = require('../src/host.cjs');
const { agents, labels } = require('../src/core.cjs');
const api = require('../src/api.cjs');
const net = require('node:net');

const config = { transport: 'http', url: 'https://fixture.invalid/mcp', token: 'mcp-private-fixture' };
const secret = /mcp-private-fixture|fixture-env-secret|provider-private-fixture/;
const server = 'Reference desk', name = 'lookup.project';
const display = server + ' / ' + name;
const args = { topic: 'small board' };
const rawResult = 'internal-tool-output';
const question = 'How wide is the board?';
const answer = 'Eight squares.';
const catalog = {
  tools: [
    { name, description: 'Lookup one board.', inputSchema: { type: 'object', properties: { topic: { type: 'string' } } } },
    { name: 'unused', description: 'not selected', inputSchema: { type: 'object' } }
  ],
  resources: [{ name: 'summary', uri: 'fixture://summary' }],
  templates: [{ name: 'board', uriTemplate: 'fixture://boards/{id}' }],
  prompts: [{ name: 'check', arguments: [{ name: 'topic' }] }]
};
const usage = { input: 3, output: 2 };

// Exercise the real Host, encrypted profile interface, extension dispatcher,
// CLI protocol and API loop. Only external processes, dialogs and HTTP are fake.
// Talk to a reply's tool bridge the way the bundled tool-bridge.cjs does.
function viaBridge(bridge, message) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(bridge.pipe);
    let buffer = '';
    socket.setEncoding('utf8');
    socket.on('data', chunk => { buffer += chunk; const i = buffer.indexOf('\n'); if (i >= 0) { socket.end(); resolve(JSON.parse(buffer.slice(0, i))); } });
    socket.on('error', reject);
    socket.write(JSON.stringify({ key: bridge.server.env.GAMBIT_BRIDGE_KEY, id: 1, ...message }) + '\n');
  });
}

async function fixture(t, { bridge: useBridge = true } = {}) {
  const temp = fs.mkdtempDisposableSync(path.join(__dirname, 'gambit-extensions-'));
  const hosts = [], calls = [], clientConfigs = [], approvals = [], events = [], prompts = [], requests = [], vendor = [], bridged = [];
  const behavior = { confirm: true };
  t.after(async () => {
    for (const h of hosts) {
      h.active?.abort();
      await h.extensions.close();
    }
    assert.equal(path.dirname(temp.path), __dirname);
    assert.match(path.basename(temp.path), /^gambit-extensions-[a-z0-9]{6}$/i);
    temp.remove();
  });
  const vault = {
    isEncryptionAvailable: () => true,
    encryptString: s => Buffer.from(s).reverse(),
    decryptString: bytes => Buffer.from(bytes).reverse().toString('utf8')
  };
  class Client {
    constructor(c) { clientConfigs.push(structuredClone(c)); }
    async connect({signal}) {
      signal.throwIfAborted();
      if (behavior.slowConnect) {
        behavior.slowConnect.resolve();
        await new Promise((_,reject) => signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
      }
      this.connected = true;
      return { serverInfo: { name: 'fixture', version: '1' } };
    }
    async list({signal}) {
      signal.throwIfAborted();
      return structuredClone(catalog);
    }
    async close() { this.connected = false; }
    async callTool(id, values, {signal}) {
      signal.throwIfAborted();
      calls.push({id, values});
      return { text: rawResult, isError: !!behavior.toolError };
    }
    async getPrompt(id, values) { return { text: id + ' ' + values.topic }; }
    async readResource(uri) { return { text: uri }; }
  }
  const cli = {
    discover: async () => Object.fromEntries(agents.map(id => [id, { available: true }])),
    async runCli({id, prompt, onDelta, bridge}) {
      prompts.push({id, prompt, ...(bridge && { bridged: true })});
      if (bridge) {
        const { tools } = await viaBridge(bridge, { method: 'list' });
        for (let i = 0; i < (behavior.repeat || 1); i++) {
          const reply = await viaBridge(bridge, { method: 'call', name: behavior.unknown ? 'other' : tools[0].name, arguments: args });
          bridged.push(reply);
          if (reply.error) return { text: 'The tool failed: ' + reply.error, usage };
        }
        onDelta?.(answer);
        return { text: answer, usage };
      }
      const tag = prompt.match(/gambit_[a-f0-9]{32}/)?.[0];
      const alias = prompt.match(/mcp_[a-f0-9]{10}_[a-zA-Z0-9_-]+/)?.[0];
      if (tag && !prompt.includes(rawResult)) {
        const request = { [tag]: { name: behavior.unknown ? 'other' : alias, arguments: args } };
        return { text: JSON.stringify(request), usage };
      }
      onDelta?.(answer);
      return { text: answer, usage };
    }
  };
  t.mock.method(global, 'fetch', async (url, options) => {
    const body = JSON.parse(options.body);
    requests.push({url,body});
    const done = !body.tools || body.messages.some(m => m.role === 'tool');
    const message = done ? {content:answer} : {content:null,tool_calls:[{
      type:'function', id:'call_1', function:{name:body.tools[0].function.name,arguments:JSON.stringify(args)}
    }]};
    return Response.json({
      choices:[{message,finish_reason:done?'stop':'tool_calls'}],
      usage:{prompt_tokens:4,completion_tokens:2}
    });
  });
  async function open() {
    let review;
    const host = new Host({
      dir: temp.path, vault, api, cli, readMeters: async () => ({}),
      dialog: {
        directory: async () => temp.path,
        reviewExtension: async data => {
          approvals.push(structuredClone(data));
          return behavior.confirm;
        }
      },
      push(event, data) {
        events.push([event, structuredClone(data)]);
        if (event === 'extensionReview') review?.resolve(data);
      }
    });
    hosts.push(host);
    host.extensions.Client = Client;
    host.extensions.adapter = {
      async inventory(data) { vendor.push(data); return {plugins:[]}; },
      async manage(data) { vendor.push(data); return {applied:true}; }
    };
    if (!useBridge) host.db.prefs.toolBridge = false;
    const cmd = host.command.bind(host);
    await cmd('scan');
    const ext = (action, options = {}) => {
      const {id,uuid} = host.view().chat;
      return cmd('extension', {id, uuid, action, ...options});
    };
    async function attach() {
      const key = await ext('save',{name:server,config});
      await ext('connect',{key});
      await ext('select',{key,tools:[name]});
      return key;
    }
    const preview = () => cmd('preview',{text:question});
    const send = async () => cmd('send',{text:question,signature:(await preview()).signature});
    async function start() {
      review = Promise.withResolvers();
      const result = send();
      const ticket = await Promise.race([review.promise, result.then(r => {
        throw Error('Expected tool approval. Turn ended early. ' + (r.chat.failure || ''));
      })]);
      return { result, ticket, decide: allow => cmd('extensionDecision',{ticket:ticket.ticket,allow}) };
    }
    return { host, cmd, ext, attach, preview, send, start };
  }
  return { ...await open(), open, behavior, calls, clientConfigs, approvals, events, prompts, requests, vendor, bridged };
}

test('one-time MCP checks cannot request a second approval or repeat an execution', async t => {
  const f = await fixture(t);
  const key = await f.attach();
  f.host.extensions.sessions.get(key).singleUse = true;
  const prompt = await f.start();
  await prompt.decide(true);
  const data = await prompt.result;
  assert.equal(data.chat.turns.at(-1).answer, answer);
  assert.match(f.prompts[1].prompt, /internal-tool-output/);
  assert.doesNotMatch(f.prompts[1].prompt, /gambit_[a-f0-9]{32}/);
  const box = f.host.extensions.toolbox(new AbortController().signal, [{status:'done'}]);
  await assert.rejects(box.call(box.tools[0].name,{}), /one-time check/);
  assert.equal(f.calls.length, 1);
  assert.equal(f.events.filter(([event])=>event==='extensionReview').length,1);
});

test('chat accepts a large tool schema and still bounds the selection sent to a model', async t => {
  const f = await fixture(t);
  const key = await f.attach();
  const schema = f.host.extensions.sessions.get(key).items.tools[0].inputSchema;
  schema.description = 'a'.repeat(155000);
  assert.equal(f.host.extensions.toolbox(new AbortController().signal, []).tools[0].inputSchema.description.length, 155000);
  schema.description = 'a'.repeat(256 * 1024);
  assert.throws(() => f.host.extensions.toolbox(new AbortController().signal, []), /fewer MCP tools/);
});

test('server settings survive the profile round trip while active sessions and attachments do not', async t => {
  const f = await fixture(t);
  const key = await f.attach();
  const stdio = await f.ext('save',{name:'Offline',config:{
    transport:'stdio',command:process.execPath,args:['--version'],env:{DEMO:'fixture-env-secret'}
  }});
  await f.ext('connect',{key:stdio});
  const rows = await f.ext('list');
  assert.equal(rows[0].auth,true);
  assert.deepEqual(rows[0].counts,{tools:2,resources:1,templates:1,prompts:1});
  assert.deepEqual(rows[0].attached,[name]);
  assert.deepEqual(f.clientConfigs[0],config);
  assert.doesNotMatch(JSON.stringify([rows,await f.ext('inspect',{key}),await f.preview(),f.host.view(),f.approvals]),secret);
  assert.doesNotMatch(fs.readFileSync(f.host.profile,'utf8'),secret);
  await f.host.extensions.close();
  const next = await f.open();
  const restored = await next.ext('list');
  assert.equal(restored.length,2);
  assert.ok(restored.every(row => !row.connected && !row.attached.length));
  assert.deepEqual((await next.preview()).mcp.names,[]);
  assert.equal(f.clientConfigs.length,2);
  await next.ext('connect',{key});
  assert.equal(f.clientConfigs.at(-1).token,config.token);
  await next.ext('remove',{key});
  assert.deepEqual((await (await f.open()).ext('list')).map(row=>row.key),[stdio]);
});

test('a saved tool grant is confined to its provider, conversation and working folder', async t => {
  const f = await fixture(t);
  const key = await f.attach();
  const {uuid} = f.host.view().chat;
  assert.deepEqual((await f.preview()).mcp.names,[display]);
  await f.cmd('switch',{id:'local'});
  assert.deepEqual((await f.ext('list'))[0].attached,[]);
  assert.deepEqual((await f.preview()).mcp.names,[]);
  await f.send();
  assert.equal(f.requests[0].body.tools,undefined);
  await f.cmd('switch',{id:'codex'});
  assert.deepEqual((await f.preview()).mcp.names,[display]);
  await f.cmd('new');
  assert.deepEqual((await f.preview()).mcp.names,[]);
  await assert.rejects(f.ext('select',{key,tools:[name],uuid}),/current conversation/i);
  await f.cmd('open',{uuid});
  assert.deepEqual((await f.ext('list'))[0].attached,[name]);
  await f.cmd('folder');
  assert.deepEqual((await f.ext('list'))[0].attached,[]);
  assert.equal(f.calls.length,0);
});

test('an explicitly shared tool follows the CLI conversation and requires a fresh approval at each handoff', async t => {
  const f = await fixture(t, { bridge: false });
  const key = await f.attach();
  const {uuid} = f.host.view().chat;
  assert.deepEqual((await f.preview()).mcp.sharedNames,[]);
  for (const id of ['claude','antigravity']) {
    await f.cmd('switch',{id});
    assert.deepEqual((await f.preview()).mcp.names,[]);
  }
  await f.ext('select',{key,tools:['unused']});
  await f.cmd('switch',{id:'codex'});
  const privatePreview = await f.preview();
  await f.ext('select',{key,tools:[name],shared:true});
  await assert.rejects(f.cmd('send',{text:question,signature:privatePreview.signature}),/preview again/i);

  const route = ['codex','claude','antigravity','codex'];
  const tickets = new Set();
  let alias;
  for (const [i,id] of route.entries()) {
    await f.cmd('switch',{id});
    const preview = await f.preview();
    assert.deepEqual(preview.mcp.names,[display]);
    assert.deepEqual(preview.mcp.sharedNames,[display]);
    const [row] = await f.ext('list');
    assert.equal(row.shared,true);
    assert.deepEqual(row.attached,[name]);
    const pending = await f.start();
    const {ticket} = pending;
    assert.equal(ticket.provider,labels[id]);
    assert.equal(ticket.server,server);
    assert.equal(ticket.tool,name);
    assert.deepEqual(JSON.parse(ticket.details),args);
    assert.ok(!tickets.has(ticket.ticket));
    tickets.add(ticket.ticket);
    assert.equal(f.calls.length,i);
    const request = f.prompts.at(-1);
    assert.equal(request.id,id);
    const offered = request.prompt.match(/mcp_[a-f0-9]{10}_[a-zA-Z0-9_-]+/g);
    assert.equal(offered?.length,1);
    alias ??= offered[0];
    assert.equal(offered[0],alias);
    for (const previous of route.slice(0,i)) {
      assert.ok(request.prompt.includes([question,labels[previous],answer].join('\n')));
    }
    assert.doesNotMatch(request.prompt,/unused|internal-tool-output|small board|mcp-private-fixture/);
    await pending.decide(true);
    const {chat} = await pending.result;
    assert.equal(chat.uuid,uuid);
    assert.equal(chat.turns.length,i+1);
    assert.equal(chat.turns.at(-1).answer,answer);
    assert.deepEqual(chat.turns.at(-1).mcp,[{title:display,status:'done'}]);
    assert.deepEqual(f.calls[i],{id:name,values:args});
  }
  assert.equal(f.calls.length,route.length);
  assert.equal(f.clientConfigs.length,1);
  assert.equal(f.requests.length,0);
  await f.cmd('switch',{id:'claude'});
  await f.ext('clearTools');
  for (const id of agents) {
    await f.cmd('switch',{id});
    assert.deepEqual((await f.ext('list'))[0].attached,[]);
    assert.deepEqual((await f.preview()).mcp.names,[]);
    assert.deepEqual((await f.preview()).mcp.sharedNames,[]);
  }
});

test('shared CLI tools stay in one chat, folder and live server session', async t => {
  const f = await fixture(t);
  const key = await f.attach();
  const {uuid} = f.host.view().chat;
  const share = () => f.ext('select',{key,tools:[name],shared:true});
  async function checkAgents(expected) {
    for (const id of agents) {
      await f.cmd('switch',{id});
      const {mcp} = await f.preview();
      assert.deepEqual(mcp.names,expected);
      assert.deepEqual(mcp.sharedNames,expected);
    }
  }
  await share();
  await f.cmd('new');
  await checkAgents([]);
  await f.cmd('open',{uuid});
  await checkAgents([display]);
  await f.cmd('folder');
  await checkAgents([]);
  await share();
  await checkAgents([display]);
  await f.ext('refresh',{key});
  await checkAgents([]);
  await f.cmd('switch',{id:'claude'});
  await share();
  await checkAgents([display]);
  await f.ext('connect',{key});
  await checkAgents([]);
  assert.equal(f.calls.length,0);
});

test('API and local connections cannot receive or grant CLI tool sharing', async t => {
  const f = await fixture(t);
  const key = await f.attach();
  await f.ext('select',{key,tools:[name],shared:true});
  for (const id of ['nyquest','openai','anthropic','local']) {
    await f.cmd('switch',{id});
    const {mcp} = await f.preview();
    assert.deepEqual(mcp.names,[]);
    assert.deepEqual(mcp.sharedNames,[]);
    assert.deepEqual((await f.ext('list'))[0].attached,[]);
    await assert.rejects(f.ext('select',{key,tools:['unused'],shared:true}),/share/i);
    assert.deepEqual((await f.preview()).mcp.names,[]);
  }
  for (const id of agents) {
    await f.cmd('switch',{id});
    assert.deepEqual((await f.preview()).mcp.sharedNames,[display]);
  }
  assert.equal(f.requests.length,0);
  assert.equal(f.calls.length,0);
});

test('a connection change revokes the previous model endpoint’s tool selection', async t => {
  const f=await fixture(t);
  await f.cmd('switch',{id:'local'});
  await f.attach();
  assert.deepEqual((await f.preview()).mcp.names,[display]);
  await f.cmd('config',{id:'local',baseUrl:'http://localhost:8125/v1',model:'testing',budget:10});
  assert.deepEqual((await f.preview()).mcp.names,[]);
});

test('changed selection, refresh, reconnect and edits invalidate stale Send previews', async t => {
  const f = await fixture(t);
  const key = await f.attach();
  for (const action of ['select','refresh','connect','save']) {
    const {signature} = await f.preview();
    await f.ext(action,{key,tools:[],name:server,config});
    assert.deepEqual((await f.preview()).mcp.names,[]);
    if (action === 'connect' || action === 'refresh') await f.ext('select',{key,tools:[name]});
    await assert.rejects(f.cmd('send',{text:question,signature}),/preview again/i);
    if (action === 'select') await f.ext('select',{key,tools:[name]});
  }
  assert.equal(f.prompts.length,0);
  assert.equal(f.calls.length,0);
  assert.equal(f.host.view().usage.codex.used,0);
});

test('Nyquest uses only the approved MCP tool, records audited usage, and keeps tool arguments out of handoffs', async t => {
  const f = await fixture(t);
  await f.cmd('config',{id:'nyquest',model:'',budget:30,key:'provider-private-fixture'});
  await f.cmd('switch',{id:'nyquest'});
  const key = await f.attach();
  await assert.rejects(f.cmd('preview',{text:question,tool:'webSearch'}),/either|deselect/i);
  const pending = await f.start();
  const {ticket} = pending;
  assert.equal(ticket.provider,'Nyquest');
  assert.equal(ticket.server,server);
  assert.equal(ticket.tool,name);
  assert.deepEqual(JSON.parse(ticket.details),args);
  assert.equal(f.requests[0].body.tools.length,1);
  assert.equal(f.calls.length,0);
  await assert.rejects(f.cmd('extensionDecision',{ticket:'stale',allow:true}),/expired/i);
  await assert.rejects(f.ext('disconnect',{key}),/finish/i);
  const next=await f.cmd('new');
  assert.notEqual(next.chat.uuid,ticket.uuid);
  assert.equal(next.running,false);
  assert.doesNotMatch(JSON.stringify(next),/small board|internal-tool-output/);
  await assert.rejects(pending.decide(true),/expired|another chat/i);
  await assert.rejects(f.ext('disconnect',{key}),/finish/i);
  await f.cmd('open',{uuid:ticket.uuid});
  assert.deepEqual(f.host.extensions.reviewFor(ticket.uuid),ticket);
  await pending.decide(true);
  const state = await pending.result;
  await assert.rejects(pending.decide(true),/expired/i);
  assert.deepEqual(f.calls,[{id:name,values:args}]);
  assert.equal(f.requests.length,2);
  assert.equal(f.requests[1].body.messages.at(-1).content,rawResult);
  assert.equal(state.chat.turns[0].answer,answer);
  assert.deepEqual(state.chat.turns[0].mcp,[{title:display,status:'done'}]);
  assert.equal(state.usage.nyquest.tokens,12);
  assert.equal(state.usage.nyquest.used,1);
  assert.equal(f.events.filter(([event])=>event==='extensionClosed').length,1);
  assert.doesNotMatch(JSON.stringify([state,f.events,f.approvals,f.requests]),secret);
  assert.doesNotMatch(JSON.stringify([state,await f.preview()]),/internal-tool-output|small board|mcp_[a-f0-9]{10}/);
  assert.deepEqual((await f.open()).host.view().chat.turns[0].mcp,state.chat.turns[0].mcp);
});

test('two Codex conversations can independently review the same MCP server while one stops',async t=>{
  const f=await fixture(t, { bridge: false });
  const key=await f.attach();
  const first=await f.start();
  const {chat}=await f.cmd('new');
  assert.notEqual(chat.uuid,first.ticket.uuid);
  assert.deepEqual((await f.preview()).mcp.names,[]);
  await f.ext('select',{key,tools:[name]});
  const second=await f.start();
  assert.notEqual(first.ticket.request,second.ticket.request);
  assert.notEqual(first.ticket.ticket,second.ticket.ticket);
  await assert.rejects(first.decide(true),/expired|another chat/i);
  await f.cmd('open',{uuid:first.ticket.uuid});
  await f.cmd('stop');
  await first.result;
  assert.match(f.host.view().chat.failure,/stopped/i);
  assert.equal(f.host.extensions.reviewFor(first.ticket.uuid),null);
  assert.deepEqual(f.host.extensions.reviewFor(chat.uuid),second.ticket);
  await f.cmd('open',{uuid:chat.uuid});
  await second.decide(true);
  await second.result;
  assert.equal(f.host.view().chat.turns[0].answer,answer);
  assert.deepEqual(f.calls,[{id:name,values:args}]);
  assert.equal(f.host.extensions.reviewFor(chat.uuid),null);
  const previous=await f.cmd('open',{uuid:first.ticket.uuid});
  assert.equal(previous.chat.turns.length,0);
  assert.equal(previous.chat.draft,question);
});

for (const id of agents) test(id + ' handles a reviewed tool round without exposing the CLI protocol to chat', async t => {
  const f = await fixture(t, { bridge: false });
  await f.cmd('switch',{id});
  await f.attach();
  const pending = await f.start();
  assert.equal(f.calls.length,0);
  assert.deepEqual(JSON.parse(pending.ticket.details),args);
  await pending.decide(true);
  const state = await pending.result;
  assert.deepEqual(f.prompts.map(p=>p.id),[id,id]);
  assert.match(f.prompts[1].prompt,/internal-tool-output/);
  assert.doesNotMatch(JSON.stringify(f.prompts),/unused|mcp-private-fixture/);
  assert.deepEqual(f.calls,[{id:name,values:args}]);
  assert.equal(state.chat.turns[0].answer,answer);
  assert.deepEqual(state.chat.turns[0].mcp,[{title:display,status:'done'}]);
  assert.equal(state.usage[id].tokens,10);
  assert.doesNotMatch(JSON.stringify([state,f.events]),/gambit_[a-f0-9]{32}|internal-tool-output/);
});

for (const id of ['codex', 'claude']) test(id + ' gets reviewed tools over the per-reply bridge in one CLI run', async t => {
  const f = await fixture(t);
  await f.cmd('switch',{id});
  await f.attach();
  const pending = await f.start();
  assert.equal(f.calls.length,0);
  assert.deepEqual(JSON.parse(pending.ticket.details),args);
  await pending.decide(true);
  const state = await pending.result;
  // One CLI run, no text protocol, the tool result delivered through the bridge.
  assert.deepEqual(f.prompts.map(p=>[p.id,p.bridged]),[[id,true]]);
  assert.doesNotMatch(f.prompts[0].prompt,/gambit_[a-f0-9]{32}/);
  assert.deepEqual(f.bridged,[{id:1,text:rawResult}]);
  assert.deepEqual(f.calls,[{id:name,values:args}]);
  assert.equal(state.chat.turns[0].answer,answer);
  assert.deepEqual(state.chat.turns[0].mcp,[{title:display,status:'done'}]);
  assert.doesNotMatch(JSON.stringify([state,f.events]),/internal-tool-output|GAMBIT_BRIDGE_KEY|\\\\\.\\pipe/);
});

test('over the bridge, a declined review stops further tools for the reply and an unknown tool is refused', async t => {
  const f = await fixture(t);
  await f.cmd('switch',{id:'codex'});
  await f.attach();
  f.behavior.repeat = 2;
  const pending = await f.start();
  await pending.decide(false);
  const state = await pending.result;
  assert.equal(f.calls.length,0);
  assert.match(f.bridged[0].error,/declined or expired/);
  assert.equal(f.bridged.length,1,'the fake CLI stops at the first error');
  assert.match(state.chat.turns[0].answer,/declined or expired/);
  f.behavior.unknown = true;
  const unknown = await f.send();
  assert.match(f.bridged.at(-1).error,/Unknown Nyquest Maxwell tool: other/);
  assert.equal(unknown.chat.turns.length,2);
  assert.equal(f.calls.length,0);
});

test('over the bridge, more than eight reviewed calls fit in one reply; antigravity keeps the text protocol', async t => {
  const f = await fixture(t);
  f.host.extensions.approve = async () => {};
  await f.cmd('switch',{id:'claude'});
  const key = await f.attach();
  f.behavior.repeat = 10;
  const state = await f.send();
  assert.equal(f.calls.length,10);
  assert.equal(state.chat.turns[0].mcp.length,10);
  assert.equal(f.prompts.length,1);
  await f.cmd('switch',{id:'antigravity'});
  await f.ext('select',{key,tools:[name]});
  f.prompts.length = 0;
  f.behavior.repeat = 1;
  await f.send();
  assert.ok(f.prompts.every(p => !p.bridged));
  assert.match(f.prompts[0].prompt,/gambit_[a-f0-9]{32}/);
});

test('denied, invalid and aborted approvals close exactly once with no tool call or follow-up', async t => {
  const f = await fixture(t);
  await f.cmd('switch',{id:'local'});
  await f.attach();
  for (const [i, decision] of [false,'true','abort'].entries()) {
    const pending = await f.start();
    if (decision==='abort') await f.cmd('stop');
    else await pending.decide(decision);
    const state = await pending.result;
    assert.match(state.chat.failure,decision==='abort'?/stopped/i:/declined/i);
    assert.equal(state.running,false);
    assert.equal(state.chat.turns.length,0);
    assert.equal(state.chat.draft,question);
    assert.equal(f.calls.length,0);
    assert.equal(f.requests.length,i+1);
    assert.equal(state.usage.local.tokens,6*(i+1));
    assert.equal(f.events.filter(([event])=>event==='extensionClosed').length,i+1);
    await assert.rejects(pending.decide(true),/expired/i);
  }
});

test('unavailable CLI tool and failed tool leave the draft and record known usage without retry', async t => {
  const f = await fixture(t, { bridge: false });
  await f.attach();
  f.behavior.unknown = true;
  const invalid = await f.send();
  assert.match(invalid.chat.failure,/invalid MCP/i);
  assert.equal(f.calls.length,0);
  assert.equal(invalid.usage.codex.tokens,5);
  f.behavior.unknown = false;
  f.behavior.toolError = true;
  const pending = await f.start();
  await pending.decide(true);
  const failed = await pending.result;
  assert.match(failed.chat.failure,/previous MCP actions/i);
  assert.doesNotMatch(failed.chat.failure,/internal-tool-output/);
  assert.equal(failed.usage.codex.tokens,10);
  assert.equal(failed.chat.draft,question);
  assert.equal(f.prompts.length,2);
  assert.equal(f.calls.length,1);
});

test('native sharing lends only selected tools, preserves the working folder and blocks reconfiguration', async t => {
  const f=await fixture(t);
  await f.cmd('switch',{id:'claude'});
  await f.cmd('folder');
  const cwd=f.host.view().chat.folder;
  const context=require('../src/plugin-context.cjs');
  t.mock.method(context,'resolveServer',async()=>({name:'workbench',scope:'user',
    config:{transport:'stdio',command:process.execPath,args:['--version']}}));
  const {key}=await f.ext('nativeConnect',{name:'workbench',scope:'user'});
  assert.equal(f.clientConfigs[0].cwd,cwd);
  await f.ext('select',{key,tools:[name]});
  assert.deepEqual(await f.ext('list',{id:'codex'}),[]);
  const old=await f.preview();
  await f.ext('select',{key,tools:[name],shared:true});
  assert.notEqual((await f.preview()).signature,old.signature);
  for(const id of ['codex','antigravity']){
    await f.cmd('switch',{id});
    const row=await f.ext('inspect',{key});
    assert.ok(row.shared&&row.borrowed);
    assert.equal(row.owner,'claude');
    assert.deepEqual(row.items,{tools:[catalog.tools[0]],resources:[],templates:[],prompts:[]});
    assert.equal(row.counts.tools,1);
    for(const action of ['connect','refresh','remove','disconnect','execute','select'])
      await assert.rejects(f.ext(action,{key,tools:['unused'],shared:true,group:'tools',item:'unused'}),/Manage this shared server/);
    assert.equal(f.calls.length,0);
  }
  assert.deepEqual(await f.ext('list',{id:'local'}),[]);
  assert.equal((await f.ext('select',{key,tools:[],shared:false})).released,true);
  assert.deepEqual(await f.ext('list'),[]);
  await f.cmd('switch',{id:'claude'});
  assert.deepEqual((await f.ext('inspect',{key})).attached,[]);
  await f.ext('select',{key,tools:[name],shared:true});
  await f.cmd('config',{id:'codex',model:'',budget:10});
  assert.deepEqual(await f.ext('list',{id:'antigravity'}),[]);
  assert.deepEqual((await f.preview()).mcp.sharedNames,[]);
});

test('manual tools, prompts and resources only accept catalog entries and never enter chat by themselves', async t => {
  const f = await fixture(t);
  const key = await f.attach();
  const execute = (group,item,args) => f.ext('execute',{key,group,item,args});
  f.behavior.confirm = false;
  await assert.rejects(execute('tools',name,args),/cancel/i);
  assert.equal(f.calls.length,0);
  f.behavior.confirm = true;
  await assert.rejects(execute('tools','absent',args),/changed|ambiguous/i);
  await assert.rejects(execute('resources','file:///missing'),/changed|ambiguous/i);
  assert.equal((await execute('tools',name,args)).text,rawResult);
  assert.equal((await execute('resources','fixture://summary')).text,'fixture://summary');
  assert.equal((await execute('templates','fixture://boards/{id}',{id:'a/b c'})).text,'fixture://boards/a%2Fb%20c');
  assert.equal((await execute('prompts','check',args)).text,'check small board');
  assert.equal(f.host.view().chat.turns.length,0);
  assert.equal(f.host.view().chat.draft,'');
  assert.equal(f.requests.length,0);
});

test('provider inventory is read-only and native changes require a separate explicit review', async t => {
  const f = await fixture(t);
  await assert.rejects(f.ext('inventory',{id:'nyquest'}));
  await f.ext('inventory',{catalog:true});
  assert.equal(f.approvals.length,0);
  assert.equal(f.vendor.length,1);
  assert.equal(f.vendor[0].signal.aborted,false);
  assert.deepEqual(f.vendor[0],{id:'codex',cwd:f.host.blank,catalog:true,online:false,signal:f.vendor[0].signal});
  const request = {action:'plugin.enable',name:'fixture',ignored:'renderer data'};
  f.behavior.confirm = false;
  await assert.rejects(f.ext('vendor',{request}),/cancel/i);
  assert.equal(f.vendor.length,1);
  f.behavior.confirm = true;
  await f.ext('vendor',{request});
  assert.equal(f.vendor.length,2);
  assert.equal(f.vendor[1].id,'codex');
  assert.equal(f.vendor[1].name,'fixture');
  assert.equal(f.vendor[1].action,'plugin.enable');
  assert.equal(f.vendor[1].ignored,undefined);
  assert.match(f.approvals.at(-1).detail,/plugin\.enable/);
});

test('a cancelled MCP connection releases the Host lock and the server can reconnect', async t => {
  const f = await fixture(t);
  const key = await f.ext('save',{name:server,config});
  f.behavior.slowConnect = Promise.withResolvers();
  const connecting = f.ext('connect',{key});
  await f.behavior.slowConnect.promise;
  await assert.rejects(f.cmd('new'),/finish/i);
  await f.cmd('extensionStop');
  await assert.rejects(connecting,{name:'AbortError'});
  assert.equal((await f.ext('list'))[0].connected,false);
  f.behavior.slowConnect = null;
  assert.equal((await f.ext('connect',{key})).connected,true);
});
