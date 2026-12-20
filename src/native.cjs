'use strict';

const path = require('node:path');
const fs = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const { childEnv, cliModelArgs } = require('./cli.cjs');

function size({ cols, rows }) {
  return Number.isInteger(cols) && cols >= 2 && cols <= 600 &&
    Number.isInteger(rows) && rows >= 1 && rows <= 250;
}

function loadPty(packaged) {
  const base = packaged ? path.resolve(path.dirname(process.execPath), '../tools') : path.resolve(__dirname, '../dist/tools');
  return require(path.join(base, 'node_modules', 'node-pty'));
}

// One foreground session per window. Only the host supplies a working folder
// and executable. The renderer cannot pass startup arguments or environment.
function attachNative(win, host, electron = require('electron'), load = loadPty) {
  const { ipcMain, app } = electron;
  const web = win.webContents;
  let session = null;
  const channel = 'relay:terminal';
  function stop() {
    const old = session;
    session = null;
    try { old?.pty?.kill(); } catch { /* Already exited. */ }
  }
  function emit(owner, event) {
    if (owner === session && !web.isDestroyed()) web.send('relay:terminal-output', { token: owner.token, ...event });
  }
  async function start(data) {
    if (session || host.active || host.lock) return { error: 'Finish the current task first.' };
    const { id } = data;
    if (!['codex', 'claude', 'antigravity', 'grok'].includes(id) || !size(data)) return { error: 'Choose an installed CLI.' };
    const owner = { token: randomUUID() };
    session = owner;
    try {
      const view = host.view();
      const cwd = view.chat.folder || host.blank;
      if (!path.isAbsolute(cwd) || /^[\\/]{2}/.test(cwd) || !(await fs.stat(cwd)).isDirectory()) throw Error();
      const cli = (await host.cli.discover())[id];
      if (session !== owner || web.isDestroyed() || host.active) throw Error();
      if (!cli?.available || !path.isAbsolute(cli.path) || !/\.exe$/i.test(cli.path)) {
        session = null;
        return { error: 'CLI unavailable. Check Connections.' };
      }
      const env = { ...childEnv(id, view.configs?.[id]?.effort), TERM: 'xterm-256color', COLORTERM: 'truecolor' };
      delete env.NO_COLOR;
      // Only persisted, validated options can influence the interactive client.
      const saved = view.configs?.[id];
      let args;
      try { args = saved ? cliModelArgs(id, saved.model, saved.effort) : []; }
      catch {
        session = null;
        return { error: 'Check the selected model and reasoning level, then reopen the terminal.' };
      }
      const pty = owner.pty = load(app.isPackaged).spawn(cli.path, args, {
        // The pinned Windows runtime includes conpty.dll. Using it avoids
        // the system backend's console reattachment race on manual stop.
        name: 'xterm-256color', cwd, cols: data.cols, rows: data.rows, env, useConpty: true, useConptyDll: true
      });
      pty.on?.('error', () => {
        if (session !== owner) return;
        emit(owner, { kind: 'exit', exitCode: 1 });
        stop();
      });
      pty.onData(text => emit(owner, { kind: 'data', text }));
      pty.onExit(({ exitCode }) => {
        emit(owner, { kind: 'exit', exitCode });
        if (session === owner) session = null;
        // node-pty 1.1.0 leaves its Windows output worker and stdin pipe
        // alive on natural exit. Dispose these handles without killing a
        // process by an already-released PID. Recheck when upgrading.
        pty._agent?._conoutSocketWorker?.dispose?.();
        pty._agent?.inSocket?.destroy?.();
      });
      return { token: owner.token, cwd: cwd === host.blank ? 'Nyquest Maxwell work folder' : cwd,
        model: args.includes('--model') ? args[args.indexOf('--model') + 1] : '', effort: saved?.effort || '' };
    } catch {
      if (session === owner) stop();
      return { error: 'Could not start the terminal. Check the project folder, CLI and Nyquest Maxwell tools installation.' };
    }
  }
  ipcMain.handle(channel, async (event, op, data) => {
    if (web.isDestroyed() || event.sender !== web || !event.senderFrame || event.senderFrame !== web.mainFrame) {
      throw Error('Invalid origin.');
    }
    if (!data || typeof data !== 'object') return { error: 'Invalid terminal request.' };
    if (op === 'start') return start(data);
    if (!session?.pty || data.token !== session.token) return { error: 'Terminal closed.' };
    try {
      if (op === 'stop') stop();
      else if (op === 'write' && typeof data.text === 'string' && data.text.length <= 131072) session.pty.write(data.text);
      else if (op === 'resize' && size(data)) session.pty.resize(data.cols, data.rows);
      else return { error: 'Unsupported terminal input.' };
      return {};
    } catch { return { error: 'The terminal is no longer available.' }; }
  });
  web.on('render-process-gone', stop);
  web.on('did-start-navigation', event => {
    if (event.isMainFrame && !event.isSameDocument) stop();
  });
  win.once('closed', () => {
    stop();
    ipcMain.removeHandler(channel);
  });
}

module.exports = { attachNative, loadPty };
