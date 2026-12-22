'use strict';
// A small, redacted record of crashes and unhandled errors, kept beside the
// profile so it survives a restart. Like diagnostics, it never stores prompts,
// replies, keys, file paths or user names: only the error class, a scrubbed
// message, the Maxwell source file and line, and when it happened.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const FILE = 'crash.log';
const MAX_BYTES = 256 * 1024;
const KINDS = new Set(['main', 'promise', 'renderer', 'child', 'unresponsive']);

function scrub(text, extra = []) {
  let value = String(text ?? '').slice(0, 2000)
    .replace(/https?:\/\/[^\s'"`<>]+/gi, '<url>')
    .replace(/[A-Za-z]:[\\/][^\s'"`<>|]*/g, '<path>')
    .replace(/\\\\[^\s'"`<>|]+/g, '<path>')
    .replace(/(?:^|(?<=\s))\/(?:[\w.-]+\/)+[\w.-]*/g, '<path>');
  for (const word of extra.filter(w => typeof w === 'string' && w.length >= 3)) value = value.split(word).join('<user>');
  return value
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '<email>')
    .replace(/\b(?:sk|pk|ghp|gho|github_pat|xox[abp])[-_][A-Za-z0-9_-]{8,}/g, '<secret>')
    .replace(/\b[A-Za-z0-9+/_-]{32,}={0,2}/g, '<secret>')
    .replace(/\s+/g, ' ').trim().slice(0, 300);
}
// Keep only frames from Maxwell's own source, as file:line.
function frames(stack) {
  const result = [];
  for (const line of String(stack || '').split('\n').slice(1, 30)) {
    const m = /([\w.-]+\.(?:cjs|js)):(\d+)(?::\d+)?\)?\s*$/.exec(line);
    if (m && !/node:|electron|internal/i.test(line)) result.push(m[1] + ':' + m[2]);
    if (result.length === 6) break;
  }
  return result;
}
function entry(kind, error, version, now = Date.now()) {
  const user = (() => { try { return os.userInfo().username; } catch { return ''; } })();
  const isError = error && typeof error === 'object';
  return {
    at: now, kind: KINDS.has(kind) ? kind : 'main', version: /^\d+\.\d+\.\d+$/.test(version) ? version : '',
    name: isError && /^[A-Za-z]{1,40}$/.test(error.name) ? error.name : typeof error === 'string' ? 'Reason' : 'Error',
    ...(isError && typeof error.code === 'string' && /^[A-Z0-9_]{2,40}$/.test(error.code) && { code: error.code }),
    message: scrub(isError ? error.message : error, [user, os.homedir()]),
    where: isError ? frames(error.stack) : []
  };
}
function record(dir, kind, error, version, now) {
  try {
    const file = path.join(dir, FILE);
    const stat = fs.statSync(file, { throwIfNoEntry: false });
    if (stat && stat.size > MAX_BYTES) fs.renameSync(file, file + '.1');
    const item = entry(kind, error, version, now);
    fs.appendFileSync(file, JSON.stringify(item) + '\n');
    return item;
  } catch { return null; } // Logging must never cause a second failure.
}
function list(dir, limit = 20) {
  try {
    const lines = fs.readFileSync(path.join(dir, FILE), 'utf8').trim().split('\n').slice(-limit);
    return lines.map(line => { try { return JSON.parse(line); } catch { return null; } })
      .filter(x => x && Number.isFinite(x.at) && KINDS.has(x.kind)).reverse();
  } catch { return []; }
}
function clear(dir) {
  for (const name of [FILE, FILE + '.1']) fs.rmSync(path.join(dir, name), { force: true });
}
// Main-process hooks. A listener replaces Electron's default error dialog, so
// show one only for the first uncaught error in a session.
function install({ app, dir, version, dialog }) {
  let told = false;
  process.on('uncaughtException', error => {
    record(dir, 'main', error, version);
    if (!told && dialog) {
      told = true;
      try { dialog.showErrorBox('Maxwell hit an unexpected error', 'Maxwell recorded it under Usage → Diagnostics. Save your work and restart Maxwell if something stops responding.'); } catch { /* best effort */ }
    }
  });
  process.on('unhandledRejection', reason => record(dir, 'promise', reason, version));
  app.on('render-process-gone', (_e, _contents, details) => {
    if (details?.reason !== 'clean-exit') record(dir, 'renderer', { name: 'RendererGone', message: 'Window process ended: ' + details?.reason + ' (exit ' + details?.exitCode + ')' }, version);
  });
  app.on('child-process-gone', (_e, details) => {
    if (details?.reason !== 'clean-exit' && details?.reason !== 'killed') {
      record(dir, 'child', { name: 'ChildGone', message: (details?.type || 'helper') + ' process ended: ' + details?.reason + ' (exit ' + details?.exitCode + ')' }, version);
    }
  });
  watchMain({ dir, version });
}

// Freezes (0.80.1). A window that stops responding is recorded once it recovers,
// with how long it was stuck; one closed while stuck is recorded then. The main
// process checks its own timer: a gap of 10 seconds or more means something
// blocked it. Gaps over 10 minutes are the PC sleeping, not a freeze.
const STALL_MS = 10_000, SLEEP_MS = 10 * 60_000;
function seconds(ms) { return Math.max(1, Math.round(ms / 1000)) + ' s'; }
function watchWindow({ win, dir, version, now = Date.now }) {
  let since = 0;
  const done = what => {
    if (!since) return;
    record(dir, 'unresponsive', { name: 'WindowFrozen', message: 'The Maxwell window ' + what + ' after not responding for ' + seconds(now() - since) + '.' }, version);
    since = 0;
  };
  win.on('unresponsive', () => { since ||= now(); });
  win.on('responsive', () => done('recovered'));
  win.on('closed', () => done('was closed'));
}
function watchMain({ dir, version, every = 1000, now = Date.now, setInterval: tick = setInterval }) {
  let last = now();
  const timer = tick(() => {
    const at = now(), gap = at - last - every;
    last = at;
    if (gap >= STALL_MS && gap < SLEEP_MS) record(dir, 'unresponsive', { name: 'MainStall', message: 'Maxwell’s background process was blocked for ' + seconds(gap) + '.' }, version);
  }, every);
  timer.unref?.();
  return timer;
}

module.exports = { scrub, frames, entry, record, list, clear, install, watchWindow, watchMain, FILE, STALL_MS, SLEEP_MS };
