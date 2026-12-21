'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter, once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { attachNative, loadPty, ptyDirs, powershell, shellEnv } = require('../src/native.cjs');

const request = { id: 'codex', cols: 100, rows: 30 };

function harness(load) {
  const events = [];
  const win = new EventEmitter();
  const web = win.webContents = Object.assign(new EventEmitter(), {
    mainFrame: {}, isDestroyed: () => false,
    send(channel, event) {
      assert.equal(channel, 'relay:terminal-output');
      events.push(event);
      win.emit(event.kind, event);
    }
  });
  const handlers = new Map();
  const ipcMain = {
    handle: (channel, fn) => handlers.set(channel, fn),
    removeHandler: channel => handlers.delete(channel)
  };
  const host = {
    blank: process.cwd(), view: () => ({ chat: { folder: '' } }),
    cli: { discover: async () => ({ codex: { available: true, path: path.join(process.cwd(), 'verified.exe') } }) }
  };
  attachNative(win, host, { app: { isPackaged: false }, ipcMain }, load);
  const send = (op, data, senderFrame = web.mainFrame) => handlers.get('relay:terminal')({ sender: web, senderFrame }, op, data);
  return { host, win, web, send, events, handlers };
}

function dummy() {
  const calls = [];
  const h = harness(() => ({
    spawn(file, args, options) {
      const call = { file, args, options, killed: false };
      calls.push(call);
      return {
        onExit(fn) { call.exit = fn; },
        onData(fn) { call.output = fn; },
        write(text) { call.input = text; },
        resize(cols, rows) { call.size = [cols, rows]; },
        kill() { call.killed = true; }
      };
    }
  }));
  return { ...h, calls };
}

test('catalog routes contain either a fixed, single-line draft or instructions only', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/cli-tools.js'), 'utf8');
  const tools = vm.runInNewContext(source + '\ncliTools', {});
  const docs = fs.readFileSync(path.join(__dirname, '../CLI-TOOLS.md'), 'utf8');
  assert.ok(docs.includes('catalog has ' + tools.length + ' entries'));
  const titles = new Set(), commands = new Set();
  for (const t of tools) {
    assert.ok(['codex','claude','antigravity'].includes(t.id));
    assert.ok(t.title && t.group && t.detail);
    assert.ok(docs.includes('| ' + t.group + ' | ' + t.title + ' | '), t.title);
    assert.match(t.source, /^https:\/\/(learn\.chatgpt\.com|code\.claude\.com|antigravity\.google)\//);
    assert.equal(titles.has(t.id + t.title), false, t.title);
    titles.add(t.id + t.title);
    if (t.command === '') { assert.ok(t.hint, t.title); continue; }
    assert.match(t.command, /^\/[a-z-]+(?: [a-z-]+)?$/);
    assert.doesNotMatch(t.command, /^\/(delete|exit|logout|approve|rewind|remote-control|clear|stop|ship|schedule|loop|voice|feedback|bug|autofix-pr|upgrade)$/);
    assert.equal(commands.has(t.id + t.command), false, t.command);
    commands.add(t.id + t.command);
  }
  for (const id of ['codex','claude','antigravity']) {
    for (const action of ['/usage','/model','/plan','/diff','/mcp','/resume','/permissions','/copy']) {
      assert.ok(commands.has(id + action), id + action);
    }
  }
});

test('only validated, saved model settings reach native launch, without automatic commands', async () => {
  const { host, send, win, calls } = dummy();
  host.view = () => ({ chat: { folder: '' }, configs: { codex: { model: 'gpt-6.3-astra', effort: 'high' } } });
  const result = await send('start', { ...request, command: '/status\r', effort: 'max', model: 'unsafe' });
  assert.equal(result.cwd, 'Nyquest Maxwell work folder');
  assert.equal(result.effort, 'high');
  assert.equal(result.model, 'gpt-6.3-astra');
  assert.deepEqual(calls[0].args, ['--model','gpt-6.3-astra','-c','model_reasoning_effort="high"']);
  assert.equal(calls[0].input, undefined);
  await send('stop', { token: result.token });
  host.view = () => ({ chat: { folder: '' }, configs: { codex: { model: '--bad', effort: 'high' } } });
  assert.match((await send('start', request)).error, /model/);
  assert.equal(calls.length, 1);
  win.emit('closed');
});

test('native IPC only runs an approved provider with host-selected trusted parameters', async () => {
  const { host, send, calls, win, handlers } = dummy();
  await assert.rejects(send('start', request, {}), /origin/);
  assert.ok((await send('start', { ...request, id: 'cmd' })).error);
  assert.ok((await send('start', { ...request, rows: -1 })).error);
  host.active = true;
  assert.ok((await send('start', request)).error);
  host.active = false;
  assert.equal(calls.length, 0);
  const { token } = await send('start', { ...request, file: 'bad.exe', args: ['bad'], env: { TEST: 'secret' }, cwd: 'bad' });
  assert.ok(token);
  const [p] = calls;
  assert.equal(path.basename(p.file), 'verified.exe');
  assert.equal(p.options.cwd, host.blank);
  assert.deepEqual(p.args, []);
  assert.notEqual(p.options.env.TEST, 'secret');
  assert.equal(p.options.env.NYQUEST_PAT, undefined);
  assert.ok((await send('start', request)).error);
  assert.ok((await send('write', { token: 'other', text: 'bad' })).error);
  assert.ok((await send('write', { token, text: 'x'.repeat(131073) })).error);
  assert.equal(p.input, undefined);
  await send('write', { token, text: 'hello' });
  assert.equal(p.input, 'hello');
  await send('resize', { token, rows: 32, cols: 101 });
  assert.deepEqual(p.size, [101,32]);
  win.emit('closed');
  assert.equal(p.killed, true);
  assert.equal(handlers.size, 0);
});

test('stale events cannot cross sessions and navigation stops an active terminal', async () => {
  const { send, web, calls, events } = dummy();
  const { token } = await send('start', request);
  calls[0].output('first');
  await send('stop', { token });
  const next = await send('start', request);
  calls[0].output('late');
  calls[0].exit({ exitCode: 1 });
  calls[1].output('second');
  assert.notEqual(token, next.token);
  assert.deepEqual(events.map(e => e.text), ['first', 'second']);
  web.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false });
  assert.equal(calls[1].killed, true);
});

const node = process.versions.electron ? path.join(process.env.ProgramFiles || '', 'nodejs', 'node.exe') : process.execPath;
const live = process.platform === 'win32' && process.arch === 'x64' && fs.existsSync(node) &&
  fs.existsSync(path.join(__dirname, '../dist/tools/node_modules/node-pty'));
test('Windows ConPTY round trip with a synthetic offline echo process', { skip: !live, timeout: 15000 }, async t => {
  const script = "process.stdout.write('READY');process.stdin.once('data',s=>{console.log('ECHO:'+s);process.exit()})";
  const { send, win } = harness(() => ({
    spawn(_file, _args, options) {
      return loadPty(false).spawn(node, ['-e', script], {
        ...options, env: { SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP }
      });
    }
  }));
  t.after(() => win.emit('closed'));
  let output = '';
  const ready = new Promise(resolve => win.on('data', e => {
    output += e.text;
    if (output.includes('READY')) resolve();
  }));
  const exit = once(win, 'exit');
  const { token, error } = await send('start', request);
  assert.ok(token, error);
  await ready;
  await send('resize', { token, cols: 101, rows: 28 });
  await send('write', { token, text: 'RELAY123\r' });
  assert.equal((await exit)[0].exitCode, 0);
  assert.match(output, /ECHO:RELAY123/);
});

test('Setup installs the runtime next to the app; a portable copy keeps it in tools', () => {
  const exe = 'C:\\Users\\a\\AppData\\Local\\Programs\\Gambit\\app\\Gambit.exe';
  assert.deepEqual(ptyDirs(true, exe), [
    'C:\\Users\\a\\AppData\\Local\\Programs\\Gambit\\app\\terminal\\node_modules\\node-pty',
    'C:\\Users\\a\\AppData\\Local\\Programs\\Gambit\\tools\\node_modules\\node-pty']);
  assert.equal(ptyDirs(false).length, 1);
  assert.throws(() => loadPty(true, exe, () => false), e => e.code === 'NO_PTY');
  const seen = [];
  assert.throws(() => loadPty(true, exe, file => { seen.push(file); return false; }));
  assert.ok(seen[0].includes('\\app\\terminal\\'), 'the installed runtime is tried first');
});

test('PowerShell comes from the system folder, never PATH, and drops Nyquest Maxwell variables', () => {
  assert.equal(powershell({ SystemRoot: 'C:\\Windows' }), 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  assert.equal(powershell({ SystemRoot: '\\\\server\\share' }), '');
  assert.equal(powershell({ SystemRoot: 'Windows' }), '');
  assert.equal(powershell({}), '');
  const env = shellEnv({ PATH: 'p', OPENAI_API_KEY: 'mine', NYQUEST_PAT: 'x', ELECTRON_RUN_AS_NODE: '1', NODE_OPTIONS: '--x', RELAY_X: '1', NO_COLOR: '1' });
  assert.deepEqual(env, { PATH: 'p', OPENAI_API_KEY: 'mine' });
});

test('the PowerShell console starts in the chat folder without CLI settings or input', async () => {
  const { host, send, calls, win } = dummy();
  host.view = () => ({ chat: { folder: '' }, configs: { codex: { model: 'gpt-6.3-astra', effort: 'high' } } });
  host.cli.discover = async () => { throw Error('A shell must not look up CLIs.'); };
  const result = await send('start', { ...request, id: 'powershell', model: 'x', args: ['-Command', 'bad'] });
  assert.ok(result.token, result.error);
  assert.equal(result.model, '');
  assert.equal(result.effort, '');
  const [p] = calls;
  assert.equal(p.file, powershell());
  assert.deepEqual(p.args, ['-NoLogo']);
  assert.equal(p.options.cwd, host.blank);
  assert.equal(p.options.env.NYQUEST_PAT, undefined);
  assert.equal(p.options.env.TERM, 'xterm-256color');
  assert.equal(p.input, undefined);
  host.active = true;
  await send('stop', { token: result.token });
  assert.match((await send('start', { ...request, id: 'powershell' })).error, /current task/);
  win.emit('closed');
});

test('a missing runtime explains how to get the terminal', async () => {
  const h = harness(() => { throw Object.assign(Error('gone'), { code: 'NO_PTY' }); });
  const result = await h.send('start', { ...request, id: 'powershell' });
  assert.match(result.error, /terminal runtime is not installed/);
  assert.ok((await h.send('start', { ...request, id: 'powershell' })).error, 'a new attempt is allowed and reports the same');
  h.win.emit('closed');
});

test('the trimmed runtime Setup installs runs a ConPTY session from app\\terminal', { skip: !live, timeout: 20000 }, async t => {
  const { runtimeFiles } = require('../tools/terminal-runtime.cjs');
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'maxwell-installed-'));
  const app = path.join(root, 'app');
  for (const f of runtimeFiles(path.join(__dirname, '../dist/tools/node_modules/node-pty'))) {
    fs.mkdirSync(path.dirname(path.join(app, f.rel)), { recursive: true });
    fs.copyFileSync(f.src, path.join(app, f.rel));
  }
  const pty = loadPty(true, path.join(app, 'Gambit.exe'));
  const child = pty.spawn(node, ['-e', "process.stdout.write('READY');process.stdin.once('data',s=>{console.log('ECHO:'+s);process.exit()})"],
    { cols: 80, rows: 24, cwd: root, env: { SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP }, useConpty: true, useConptyDll: true });
  let output = '';
  const done = new Promise(resolve => child.onExit(resolve));
  child.onData(text => {
    output += text;
    if (output.includes('READY') && !output.includes('SENT')) { output += 'SENT'; child.write('TRIM42\r'); }
  });
  assert.equal((await done).exitCode, 0);
  assert.match(output, /ECHO:TRIM42/);
  child._agent?._conoutSocketWorker?.dispose?.();
  child._agent?.inSocket?.destroy?.();
  t.after(() => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* conpty.dll may stay loaded */ } });
});
