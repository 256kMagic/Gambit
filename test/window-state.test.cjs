'use strict';
// Nyquest Maxwell reopens at the size and place it closed, including after an update.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const state = require('../src/window-state.cjs');

const temp = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gambit-win-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
const screens = [{ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }, { workArea: { x: 1920, y: 0, width: 1280, height: 1000 } }];
const fakeWin = (bounds, flags = {}) => ({ isDestroyed: () => false, isMinimized: () => !!flags.min, isFullScreen: () => false,
  isMaximized: () => !!flags.max, getNormalBounds: () => bounds });

test('a saved place comes back, maximized included', t => {
  const dir = temp(t);
  assert.equal(state.save(dir, fakeWin({ x: 2000, y: 40, width: 1100, height: 800 }, { max: true })), true);
  assert.deepEqual(state.load(dir, screens), { x: 2000, y: 40, width: 1100, height: 800, maximized: true });
  assert.doesNotMatch(fs.readFileSync(path.join(dir, state.FILE), 'utf8'), /[a-z]{12}/i, 'numbers only');
});

test('a place off every screen, too small or damaged falls back to the default', t => {
  const dir = temp(t);
  const put = v => fs.writeFileSync(path.join(dir, state.FILE), typeof v === 'string' ? v : JSON.stringify(v));
  assert.deepEqual(state.load(dir, screens), {}, 'nothing saved');
  put({ x: 4000, y: 40, width: 1100, height: 800 });
  assert.deepEqual(state.load(dir, screens), {}, 'monitor unplugged');
  put({ x: 100, y: -900, width: 1100, height: 800 });
  assert.deepEqual(state.load(dir, screens), {}, 'title bar above the screen');
  put({ x: 0, y: 0, width: 300, height: 200 });
  assert.deepEqual(state.load(dir, screens), {}, 'smaller than the minimum');
  put({ x: '0', y: 0, width: 1100, height: 800 });
  assert.deepEqual(state.load(dir, screens), {});
  put('{oops');
  assert.deepEqual(state.load(dir, screens), {});
  put({ x: 10, y: 10, width: 1100, height: 800, maximized: 'yes' });
  assert.deepEqual(state.load(dir, screens), { x: 10, y: 10, width: 1100, height: 800, maximized: false });
});

test('a minimized window keeps the last saved place', t => {
  const dir = temp(t);
  assert.equal(state.save(dir, fakeWin({ x: 0, y: 0, width: 900, height: 700 }, { min: true })), false);
  assert.equal(fs.existsSync(path.join(dir, state.FILE)), false);
});
