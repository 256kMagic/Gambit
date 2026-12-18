'use strict';
// Static checks of the NSIS script, which this PC does not compile in tests.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const updater = require('../src/updater.cjs');

const nsi = fs.readFileSync(path.join(__dirname, '..', 'tools', 'installer.nsi'), 'utf8');
const lines = nsi.split(/\r?\n/);

test('every jump in the installer goes to a label that exists', () => {
  const labels = new Set(lines.map(l => /^([A-Za-z_][\w.]*):\s*$/.exec(l)?.[1]).filter(Boolean));
  const targets = [];
  for (const raw of lines) {
    const l = raw.trim();
    let m;
    if ((m = /^StrCmp\s+(?:"[^"]*"|\S+)\s+(?:"[^"]*"|\S+)\s+(\S+)(?:\s+(\S+))?/.exec(l))) targets.push(m[1], m[2]);
    else if ((m = /^(?:IfErrors)\s+(\S+)(?:\s+(\S+))?/.exec(l))) targets.push(m[1], m[2]);
    else if ((m = /^IfFileExists\s+"[^"]*"\s+(\S+)(?:\s+(\S+))?/.exec(l))) targets.push(m[1], m[2]);
    else if ((m = /^Goto\s+(\S+)/.exec(l))) targets.push(m[1]);
    else if (/^MessageBox/.test(l)) for (const id of l.replace(/\/SD ID\w+/, "").matchAll(/\bID(?:YES|NO|OK|CANCEL)\s+(\S+)/g)) targets.push(id[1]);
  }
  const missing = targets.filter(t => t && t !== '0' && t !== '+1' && !t.startsWith('${') && !/^[+-]\d+$/.test(t) && !labels.has(t));
  assert.deepEqual([...new Set(missing)], []);
});

test('each known build has two hashes and a version, and the list reaches 0.27.0', () => {
  const blocks = [...nsi.matchAll(/StrCmp \$2 "([0-9A-F]{64})" 0 \S+\s*\n\s*StrCmp \$1 "([0-9A-F]{64})" 0 \S+\s*\n\s*StrCpy \$previous "([\d.]+)"/g)];
  const versions = blocks.map(b => b[3]);
  assert(versions.includes('0.27.0') && versions.includes('0.20.2'), versions.join(' '));
  assert.equal(new Set(blocks.map(b => b[1])).size, blocks.length, 'each Gambit.exe hash appears once');
});

test('Setup records the installed hashes and recognises them later', () => {
  for (const name of ['AppHash', 'AsarHash']) {
    assert.equal(nsi.match(new RegExp('WriteRegStr HKCU "\\$\\{key\\}" "' + name + '" "\\$\\{target(?:Exe|Asar)\\}"', 'g'))?.length, 2, name);
    assert.match(nsi, new RegExp('ReadRegStr \\$\\d HKCU "\\$\\{key\\}" "' + name + '"'));
  }
});

test('existing shortcuts without an install ask before replacing, and silent Setup refuses', () => {
  const ask = lines.find(l => /MessageBox MB_YESNO/.test(l) && /shortcuts already exist/.test(l));
  assert(ask && /\/SD IDNO/.test(ask) && /IDYES prepare/.test(ask));
  assert(!/IfFileExists "\$DESKTOP\\Gambit\.lnk" occupied/.test(nsi));
});

test('the updater tells an installed copy from a portable or source one', () => {
  const env = { LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local' };
  assert.equal(updater.copyKind('C:\\Users\\a\\AppData\\Local\\Programs\\Gambit\\app\\Gambit.exe', env), 'installed');
  assert.equal(updater.copyKind('c:\\users\\A\\appdata\\local\\programs\\gambit\\APP\\gambit.exe', env), 'installed');
  assert.equal(updater.copyKind('C:\\work\\relay\\dist\\Gambit\\Gambit.exe', env), 'portable');
  assert.equal(updater.copyKind('C:\\work\\relay\\node_modules\\electron\\dist\\electron.exe', env), 'source');
  assert.equal(updater.copyKind('C:\\x\\Gambit.exe', {}), 'portable');
});
