'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const crashLog = require('../src/crash-log.cjs');
const { sweep } = require('../src/live-runners.cjs');

function dir(t) { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'maxwell-freeze-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; }

test('a frozen window is recorded with how long it was stuck', t => {
  const d = dir(t), win = new EventEmitter();
  let now = 1000;
  crashLog.watchWindow({ win, dir: d, version: '0.80.1', now: () => now });
  win.emit('responsive');
  assert.equal(crashLog.list(d).length, 0, 'nothing to record without a freeze');
  win.emit('unresponsive'); now += 20_000; win.emit('unresponsive'); now += 22_000; win.emit('responsive');
  win.emit('unresponsive'); now += 5_000; win.emit('closed');
  const [closed, recovered] = crashLog.list(d);
  assert.equal(recovered.kind, 'unresponsive');
  assert.match(recovered.message, /recovered after not responding for 42 s/);
  assert.match(closed.message, /was closed after not responding for 5 s/);
});

test('a blocked background process is recorded, a sleeping PC is not', t => {
  const d = dir(t);
  let now = 0, tick;
  crashLog.watchMain({ dir: d, version: '0.80.1', now: () => now, setInterval: fn => { tick = fn; return {}; } });
  now += 1000; tick();
  now += 1000 + 15_000; tick();
  now += 1000 + 30 * 60_000; tick();
  const entries = crashLog.list(d);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].name, 'MainStall');
  assert.match(entries[0].message, /blocked for 15 s/);
});

test('leftover live check folders go after an hour; anything else stays', t => {
  const d = dir(t), now = Date.now();
  const make = (name, age) => { const p = path.join(d, name); fs.mkdirSync(p); fs.writeFileSync(path.join(p, 'x'), '1'); const at = new Date(now - age); fs.utimesSync(p, at, at); return p; };
  const old = make('maxwell-live-swarm-ab12CD', 2 * 3600_000);
  const fresh = make('maxwell-live-voice-ef34GH', 60_000);
  const other = make('something-else-ab12CD', 2 * 3600_000);
  assert.equal(sweep({ dir: d, now }), 1);
  assert.ok(!fs.existsSync(old) && fs.existsSync(fresh) && fs.existsSync(other));
});
