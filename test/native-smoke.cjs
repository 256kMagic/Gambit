'use strict';

// Run with Electron on Windows. The only executable is local Node running an
// offline echo. No agents, sign-ins, customer data, or external connections.
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const archive = process.argv.includes('--archive');
const here = path.join(__dirname,archive?'../dist/Gambit/resources/app.asar/src':'../src');
const { attachNative, loadPty } = require(path.join(here,'native.cjs'));
const pty = archive ? require(path.join(__dirname,'../dist/tools/node_modules/node-pty')) : loadPty(false);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-term-smoke-'));
app.setPath('userData', dir);
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: 1200, height: 780,
    webPreferences: { preload: path.join(here, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false }
  });
  const web = win.webContents;
  web.session.webRequest.onBeforeRequest((req, done) => done({ cancel: !req.url.startsWith('file:') }));
  const node = path.join(process.env.ProgramFiles, 'nodejs', 'node.exe');
  const host = { blank: dir, view: () => ({ chat: { folder: '' } }),
    cli: { discover: async () => ({ codex: { available: true, path: node } }) } };
  const writes = [];
  attachNative(win, host, require('electron'), () => ({
    spawn(file, args, options) {
      assert.equal(file, node);
      assert.deepEqual(args, []);
      const child = pty.spawn(node, ['-e', "process.stdout.write('READY');process.stdin.once('data',s=>{console.log('ECHO:'+s);process.exit()})"],
        { ...options, env: { SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP } });
      const write = child.write.bind(child);
      child.write = text => { writes.push(text); write(text); };
      return child;
    }
  }));
  // Disable the unrelated chat path and load the actual frontend assets.
  require('electron').ipcMain.handle('relay', (_,op) => op==='preview'?{value:{prompt:'Synthetic handoff'}}:{ error: 'Synthetic terminal test' });
  await win.loadFile(path.join(here, 'index.html'));
  const run = code => web.executeJavaScript(code);
  await run("window.openTerminal('codex', cliTools.find(t => t.id === 'codex' && t.command === '/status'))");
  async function until(expr) {
    for (let n = 0; n < 100; n++) { if (await run(expr)) return; await wait(75); }
    throw Error('Terminal check timed out on ' + expr);
  }
  await until("document.querySelector('.xterm-rows').textContent.includes('READY')");
  await run("document.querySelector('.nt-handoff').click()");
  await until("document.querySelector('#nt-text').value==='Synthetic handoff'");
  assert.ok(writes.every(t=>!t.includes('Synthetic')));
  await run("document.querySelector('.nt-cancel').click()");
  assert.equal(await run("document.querySelector('.nt-prefill').textContent"), 'Insert /status');
  assert.ok(writes.every(t => !t.includes('/') && !/[\r\n]/.test(t)));
  // No launch-time input, no typed actions for manual-only guidance.
  await run(`const list = document.querySelector('.nt-actions-list');
    list.value = Array.from(list.options).find(o=>o.textContent==='Delete a session').value;
    list.dispatchEvent(new Event('change'))`);
  assert.ok(await run("document.querySelector('.nt-prefill').hidden"));
  assert.match(await run("document.querySelector('.nt-guidance').textContent"), /permanent/);
  await run(`list.value = Array.from(list.options).find(o=>o.textContent.endsWith(' · /status')).value;
    list.dispatchEvent(new Event('change'))`);
  win.setSize(870,620);
  await wait(150);
  assert.ok(await run(`(() => {const d=document.querySelector('.native-terminal');
    return d.scrollWidth <= d.clientWidth && d.scrollHeight <= d.clientHeight;})()`));
  await run("document.querySelector('.nt-prefill').click()");
  await until("document.querySelector('.nt-prefill').textContent === 'Inserted'");
  assert.equal(writes.at(-1), '/status');
  assert.ok(writes.every(t => !/[\r\n]/.test(t)));
  // Only the following deliberate, separate paste submits the synthetic line.
  await run(`document.querySelector('.nt-paste').click();document.querySelector('#nt-text').value='RELAY123\\n';document.querySelector('.nt-insert').click()`);
  await until("document.querySelector('.xterm-rows').textContent.includes('ECHO:/statusRELAY123')");
  await until("document.querySelector('.nt-state').textContent.includes('Exited')");
  await run("document.querySelector('.nt-close').click()");
  await until("!document.querySelector('dialog.native-terminal')");
  await run("window.openTerminal('codex',undefined,'skill example from test@demo')");
  await until("document.querySelector('.xterm-rows').textContent.includes('READY')");
  await until("document.querySelector('#nt-text').value.startsWith('Use the skill example from test@demo')");
  assert.ok(writes.every(t=>!t.includes('Synthetic')&&!t.includes('test@demo')));
  await run("document.querySelector('.nt-cancel').click()");
  assert.ok(await run("document.querySelector('.nt-prefill').hidden"));
  await run("document.querySelector('.nt-close').click()");
  await until("!document.querySelector('dialog.native-terminal')");
  console.log('CLI tool draft, manual-only hints, no automatic Enter, manual paste, echo, stop and close passed.');
  app.exit(0);
}).catch(e => { console.error(e); app.exit(1); });
