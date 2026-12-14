'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { Host } = require('../src/host.cjs');
const { fallbackModels } = require('../src/cli.cjs');

const example = { id: 'example', label: 'Example', efforts: ['low', 'high'], isDefault: true };

async function fixture(t) {
  const tmp = fs.mkdtempDisposableSync(path.join(__dirname, 'relay-selectors-'));
  t.after(() => {
    assert.equal(path.dirname(tmp.path), __dirname);
    assert.match(path.basename(tmp.path), /^relay-selectors-[a-z0-9]{6}$/i);
    tmp.remove();
  });
  const catalogs = [], sends = [], events = [];
  const vault = {
    isEncryptionAvailable: () => true,
    encryptString: value => Buffer.from(value).reverse(),
    decryptString: value => Buffer.from(value).reverse().toString('utf8'),
  };
  const cli = {
    discover: async () => ({ codex: { available: true }, claude: { available: true } }),
    loginStatus: async () => true,
    async listModels({ id, cwd }) {
      catalogs.push({ id, cwd });
      return [structuredClone(example)];
    },
    async runCli(request) {
      sends.push(request);
      return { text: 'CLI reply', model: request.model };
    },
  };
  const api = {
    checkApi: async () => ({ models: ['example'] }),
    async runApi(request) {
      sends.push(request);
      return { text: 'API reply', model: request.model };
    },
  };
  async function open() {
    const host = new Host({
      dir: tmp.path, vault, cli, api, readMeters: async () => ({}),
      dialog: { directory: async () => tmp.path },
      push: (name, value) => events.push([name, structuredClone(value)]),
    });
    await host.command('scan');
    const cmd = host.command.bind(host);
    const choose = (id, model, effort) => cmd('selection', { id, model, effort });
    const preview = () => cmd('preview', { text: 'Review this.' });
    const send = async () => cmd('send', { text: 'Review this.', signature: (await preview()).signature });
    return { host, cmd, choose, preview, send };
  }
  return { ...await open(), open, cli, api, sends, catalogs, events };
}

test('CLI catalog reports model capabilities without sending, charging or reading a project', async t => {
  const { cmd, host, sends, catalogs, preview } = await fixture(t);
  await cmd('folder');
  const before = await preview();
  const entries = await cmd('catalog', { id: 'codex' });
  assert(Array.isArray(entries));
  const row = entries.find(item => item.id === 'example');
  assert.equal(row.label, example.label);
  assert.equal(row.isDefault, true);
  assert.deepEqual(row.efforts, ['low', 'high']);
  assert.deepEqual(catalogs.at(-1), { id: 'codex', cwd: host.blank });
  assert.deepEqual(await preview(), before);
  assert.equal(sends.length, 0);
  assert.equal((await cmd('view')).usage.codex.used, 0);
  await assert.rejects(cmd('catalog', { id: '__proto__' }));
});

test('unsupported effort, missing or invalid model and unknown provider leave saved selections intact', async t => {
  const { cmd, choose, open, sends } = await fixture(t);
  await cmd('catalog', { id: 'codex' });
  await choose('codex', 'example', 'low');
  const saved = structuredClone((await cmd('view')).configs);
  for (const [id, model, effort] of [
    ['codex', 'example', 'medium'],
    ['codex', '', 'high'],
    ['codex', 'not-in-catalog', 'low'],
    ['codex', '--unsafe', ''],
    ['codex', 'model\nother', ''],
    ['codex', 'example', 'low\0high'],
    ['constructor', 'example', 'high'],
  ]) {
    await assert.rejects(choose(id, model, effort), JSON.stringify({ id, model, effort }));
    assert.deepEqual((await cmd('view')).configs, saved);
  }
  const reopened = await open();
  assert.deepEqual((await reopened.cmd('view')).configs, saved);
  assert.equal(sends.length, 0);
});

test('model and effort each invalidate a captured preview before any provider call', async t => {
  const { cmd, preview, choose, send, sends } = await fixture(t);
  await cmd('catalog', { id: 'codex' });
  for (const effort of ['', 'low', 'high']) {
    const before = await preview();
    await choose('codex', 'example', effort);
    const after = await preview();
    assert.equal(after.prompt, before.prompt);
    assert.notEqual(after.signature, before.signature);
    await assert.rejects(cmd('send', { text: 'Review this.', signature: before.signature }), /preview again/i);
  }
  assert.equal(sends.length, 0);
  assert.equal((await cmd('view')).usage.codex.used, 0);
  const result = await send();
  assert.equal(sends.length, 1);
  assert.equal(sends[0].id, 'codex');
  assert.equal(sends[0].model, 'example');
  assert.equal(sends[0].effort, 'high');
  assert.equal(sends[0].prompt, 'Review this.');
  assert.equal(result.chat.turns[0].effort, 'high');
  assert.equal(result.chat.turns[0].model, 'example');
});

test('selection persists per provider across restarts and switching back to defaults', async t => {
  const { cmd, choose, open, sends } = await fixture(t);
  await cmd('config', { id: 'codex', budget: 37, model: '' });
  for (const [id, effort] of [['codex', 'low'], ['claude', 'high']]) {
    await cmd('switch', { id });
    await cmd('catalog', { id });
    await choose(id, 'example', effort);
  }
  const resumed = await open();
  const view = await resumed.cmd('view');
  assert.equal(view.configs.codex.budget, 37);
  assert.equal(view.configs.codex.effort, 'low');
  assert.equal(view.configs.claude.effort, 'high');
  await resumed.send();
  await resumed.cmd('switch', { id: 'codex' });
  await resumed.send();
  await resumed.choose('codex', '', '');
  await resumed.send();
  assert.deepEqual(sends.map(({ id, model, effort }) => [id, model, effort]), [
    ['claude', 'example', 'high'], ['codex', 'example', 'low'], ['codex', '', ''],
  ]);
  const reopened = await open();
  const saved = await reopened.cmd('view');
  assert.equal(saved.configs.codex.effort, '');
  assert.equal(saved.configs.codex.model, '');
  assert.equal(saved.configs.codex.budget, 37);
  assert.equal(saved.configs.claude.effort, 'high');
});

test('Claude exact versions persist across launches and alias resolution only affects reply history', async t => {
  const { cmd, cli, choose, open, sends } = await fixture(t);
  cli.fallbackModels = fallbackModels;
  const id = 'claude', model = 'claude-opus-4-7';
  await cmd('switch', { id });
  const initial = await cmd('view');
  assert.ok(initial.connections[id].choices.some(m => m.id === model && m.kind === 'version'));
  await choose(id, model, 'xhigh');
  await assert.rejects(choose(id, 'claude-opus-4-6', 'xhigh'), /effort/);
  await assert.rejects(choose(id, 'claude-haiku-4-5-20251001', 'high'), /effort/);
  const reopened = await open();
  const reply = await reopened.send();
  assert.equal(sends[0].model, model);
  assert.equal(sends[0].effort, 'xhigh');
  assert.equal(reply.chat.turns[0].model, model);
  await reopened.choose(id, 'org/custom-v1:0', '');
  await reopened.send();
  assert.equal(sends[1].model, 'org/custom-v1:0');
  assert.equal(sends[1].effort, '');
  await reopened.choose(id, 'sonnet', 'low');
  cli.runCli = async ({ model, effort }) => {
    assert.equal(model, 'sonnet');
    assert.equal(effort, 'low');
    return { text: 'Versioned reply', model: 'claude-sonnet-5-5' };
  };
  const resolved = await reopened.send();
  assert.equal(resolved.chat.turns.at(-1).model, 'claude-sonnet-5-5');
  assert.equal(resolved.configs.claude.model, 'sonnet');
});

test('Claude picker distinguishes aliases, prioritizes exact ID searches and clears incompatible effort', async () => {
  // Exercise the actual renderer functions with a minimal dialog and no Electron profile.
  const id = 'claude', choices = fallbackModels(id);
  const state = { chat: { id }, configs: { [id]: { model:'claude-opus-4-7', effort:'xhigh' } },
    connections: { [id]: { choices } } };
  const list = { children:[{}] }, search = { value:'' }, info = {}, selections = [];
  const nodes = { '#pick-list':list, '#pick-search':search, '#pick-info':info, '#selectors':{}, '#change-model':{} };
  const picker = { addEventListener(){}, close(){} };
  const context = vm.createContext({
    document: { getElementById:()=>picker, querySelectorAll:()=>[] }, window: { addEventListener(){} },
    state, $:selector=>nodes[selector], icon:()=>'', logo:()=>'', btn:()=>'', esc:String, metalabel:()=>id,
    box: { focus(){} }, say(){},
    async call(op, payload) {
      assert.equal(op, 'selection');
      selections.push([payload.id, payload.model, payload.effort]);
      return state;
    }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/picker.js'),'utf8'),context);
  vm.runInContext("pickerId='claude'; pickerKind='model'; renderList()",context);
  assert.match(list.innerHTML, /Exact versions.*Claude Sonnet 5\.5.*Family aliases.*Claude Sonnet · alias/s);
  assert.match(list.innerHTML, /data-value="claude-opus-4-7" aria-pressed="true"/);
  assert.match(info.textContent, /usage credits/);
  for (const query of ['Opus 5','claude-opus-5','Claude Opus 5']) {
    search.value=query;
    context.renderList();
    assert.equal(list.innerHTML.match(/data-value="([^"]+)"/)[1], 'claude-opus-5');
  }
  search.value='alias';
  context.renderList();
  assert.doesNotMatch(list.innerHTML, /Exact versions/);
  assert.match(list.innerHTML, /data-value="opus"/);
  await context.saveChoice('claude-opus-4-6');
  await context.saveChoice('claude-opus-5-5');
  await context.saveChoice('org/custom-v1:0');
  assert.deepEqual(selections, [
    [id,'claude-opus-4-6',''], [id,'claude-opus-5-5','xhigh'], [id,'org/custom-v1:0','']
  ]);
  state.configs.claude = { model:'claude-opus-4-6', effort:'' };
  vm.runInContext("pickerKind='effort'; renderList()",context);
  assert.match(list.innerHTML, /data-value="max"/);
  assert.doesNotMatch(list.innerHTML, /data-value="xhigh"/);
  state.configs.claude.model='claude-haiku-4-5-20251001';
  context.renderList();
  assert.match(list.innerHTML, /Haiku 4\.5 uses automatic effort/);
  assert.doesNotMatch(list.innerHTML, /data-value="low"/);
});

test('changing an API model preserves its key, endpoint and budget without exposing the key', async t => {
  const { cmd, choose, open, sends, events } = await fixture(t);
  const key = 'test-secret-only', baseUrl = 'http://127.0.0.1:7070/v1';
  await cmd('config', { id: 'local', model: '', key, baseUrl, budget: 73 });
  await cmd('switch', { id: 'local' });
  await cmd('check', { id: 'local' });
  await choose('local', 'example', '');
  const resumed = await open();
  const state = await resumed.send();
  assert.equal(state.connections.local.saved, true);
  assert.equal(state.configs.local.budget, 73);
  assert.equal(state.configs.local.baseUrl, baseUrl);
  assert.equal(sends[0].apiKey, key);
  assert.equal(sends[0].baseUrl, baseUrl);
  assert.equal(sends[0].model, 'example');
  assert(!JSON.stringify([state, events, await resumed.preview()]).includes(key));
});

test('selection cannot change underneath an in-flight provider request', async t => {
  const { cmd, choose, cli, send } = await fixture(t);
  await cmd('catalog', { id: 'codex' });
  await choose('codex', 'example', 'low');
  const pending = Promise.withResolvers();
  const started = Promise.withResolvers();
  cli.runCli = request => { started.resolve(request); return pending.promise; };
  const sending = send();
  const request = await started.promise;
  try {
    assert.equal(request.effort, 'low');
    await assert.rejects(choose('codex', 'example', 'high'), /finish or stop/i);
  } finally {
    pending.resolve({ text: 'Done' });
  }
  assert.equal((await sending).configs.codex.effort, 'low');
});

test('a delayed model list cannot cross accounts after the API key changes', async t => {
  const { api, cmd, sends } = await fixture(t);
  const id = 'nyquest';
  const configure = key => cmd('config', { id, key, budget: 37, model: '' });
  await configure('test-old');
  const pending = Promise.withResolvers();
  const calls = [];
  api.checkApi = options => {
    calls.push(options.apiKey);
    return pending.promise;
  };
  const old = cmd('catalog', { id });
  const same = cmd('catalog', { id });
  assert.deepEqual(calls, ['test-old']);
  await configure('test-new');
  pending.resolve({ models: ['previous-account-only'] });
  await Promise.all([old, same].map(p => assert.rejects(p, /connection changed/i)));
  const state = await cmd('view');
  assert(!JSON.stringify(state).includes('previous-account-only'));
  assert.equal(state.connections.nyquest.listed, false);
  api.checkApi = async options => {
    calls.push(options.apiKey);
    return { models: ['new-account-only'] };
  };
  const rows = await cmd('catalog', { id });
  assert(rows.some(row => row.id === 'new-account-only'));
  assert.deepEqual(calls, ['test-old', 'test-new']);
  assert.equal(sends.length, 0);
});

test('connection edits keep the chosen effort only for the same model', async t => {
  const { cmd, choose } = await fixture(t);
  await cmd('catalog', { id: 'codex' });
  await choose('codex', 'example', 'high');
  const same = await cmd('config', { id: 'codex', model: 'example', budget: 61 });
  assert.equal(same.configs.codex.effort, 'high');
  const changed = await cmd('config', { id: 'codex', model: 'different', budget: 61 });
  assert.equal(changed.configs.codex.effort, '');
});

test('a failed selector save restores the previous model, level and preview', async t => {
  const { host, cmd, choose, open, preview } = await fixture(t);
  await cmd('catalog', { id: 'codex' });
  await choose('codex', 'example', 'low');
  const previous = await preview();
  const encrypt = host.vault.encryptString;
  host.vault.encryptString = () => { throw Error('Unable to save test profile'); };
  try {
    await assert.rejects(choose('codex', 'example', 'high'), /save test profile/);
  } finally {
    host.vault.encryptString = encrypt;
  }
  assert.deepEqual(await preview(), previous);
  const reopened = await open();
  assert.deepEqual(await reopened.preview(), previous);
  assert.equal((await reopened.cmd('view')).configs.codex.effort, 'low');
});
test('Claude API suggests the same exact versions until the connected account supplies a model list',()=>{
  const {apiModels}=require('../src/api.cjs');
  const versions=fallbackModels('claude').filter(m=>m.kind==='version');
  assert.deepEqual(apiModels('anthropic').map(m=>[m.id,m.label]),versions.map(m=>[m.id,m.label]));
  assert.equal(apiModels('anthropic',['claude-sonnet-5']).length,1);
});
