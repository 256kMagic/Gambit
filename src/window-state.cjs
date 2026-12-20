'use strict';
// Nyquest Maxwell reopens at the size and place it closed, including after an update.
// window.json in the profile folder holds only numbers, never chat content.
const fs = require('node:fs');
const path = require('node:path');

const FILE = 'window.json';
const MIN = { width: 870, height: 620 };
const int = v => Number.isInteger(v) && Math.abs(v) < 100000;

// Returns BrowserWindow options, or {} when nothing saved fits a current display.
function load(dir, displays) {
  let saved;
  try { saved = JSON.parse(fs.readFileSync(path.join(dir, FILE), 'utf8')); } catch { return {}; }
  if (!saved || typeof saved !== 'object') return {};
  const { x, y, width, height } = saved;
  if (![x, y, width, height].every(int) || width < MIN.width || height < MIN.height) return {};
  // At least 120 by 60 pixels of the title area must land on a screen.
  const visible = (displays || []).some(({ workArea: a }) => a &&
    Math.min(x + width, a.x + a.width) - Math.max(x, a.x) >= 120 &&
    Math.min(y + 60, a.y + a.height) - Math.max(y, a.y) >= 30);
  if (!visible) return {};
  return { x, y, width, height, maximized: saved.maximized === true };
}

function save(dir, win) {
  try {
    if (win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return false;
    const { x, y, width, height } = win.getNormalBounds();
    fs.writeFileSync(path.join(dir, FILE), JSON.stringify({ x, y, width, height, maximized: win.isMaximized() }));
    return true;
  } catch { return false; }
}

module.exports = { load, save, FILE, MIN };
