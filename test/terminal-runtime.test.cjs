'use strict';
// The terminal runtime Setup installs from 0.62.0, checked without makensis.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { VERSION, PREFIX, runtimeFiles, folders } = require('../tools/terminal-runtime.cjs');

function fake(t, version = VERSION, skip = '') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maxwell-pty-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const files = {
    'package.json': JSON.stringify({ name: 'node-pty', version }), LICENSE: 'MIT', 'README.md': 'x', 'binding.gyp': 'x',
    'lib/index.js': '', 'lib/index.js.map': '', 'lib/terminal.test.js': '', 'lib/testUtils.test.js': '', 'lib/windowsTerminal.js': '',
    'lib/windowsPtyAgent.js': '', 'lib/windowsConoutConnection.js': '', 'lib/worker/conoutSocketWorker.js': '', 'lib/shared/conout.js': '',
    'prebuilds/win32-x64/conpty.node': '', 'prebuilds/win32-x64/conpty.pdb': '', 'prebuilds/win32-x64/conpty_console_list.node': '',
    'prebuilds/win32-x64/pty.node': '', 'prebuilds/win32-x64/winpty.dll': '', 'prebuilds/win32-x64/conpty/conpty.dll': '',
    'prebuilds/win32-x64/conpty/OpenConsole.exe': '', 'prebuilds/win32-arm64/conpty.node': '', 'prebuilds/darwin-x64/pty.node': '',
    'src/win/conpty.cc': '', 'deps/winpty/README': '', 'scripts/post-install.js': ''
  };
  for (const [name, text] of Object.entries(files)) {
    if (name === skip) continue;
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}

test('only the x64 Windows runtime ships: no sources, tests, maps, symbols or other platforms', t => {
  const rels = runtimeFiles(fake(t)).map(f => path.relative(PREFIX, f.rel).split(path.sep).join('/'));
  assert.deepEqual(rels, ['LICENSE', 'lib/index.js', 'lib/shared/conout.js', 'lib/windowsConoutConnection.js', 'lib/windowsPtyAgent.js',
    'lib/windowsTerminal.js', 'lib/worker/conoutSocketWorker.js', 'package.json', 'prebuilds/win32-x64/conpty.node',
    'prebuilds/win32-x64/conpty/OpenConsole.exe', 'prebuilds/win32-x64/conpty/conpty.dll', 'prebuilds/win32-x64/conpty_console_list.node',
    'prebuilds/win32-x64/pty.node', 'prebuilds/win32-x64/winpty.dll']);
  for (const f of runtimeFiles(fake(t))) {
    assert.ok(f.rel.startsWith(path.join('terminal', 'node_modules', 'node-pty') + path.sep));
    assert.ok(fs.existsSync(f.src));
  }
});

test('another node-pty version or a missing ConPTY file stops the installer build', t => {
  assert.throws(() => runtimeFiles(fake(t, '1.2.0')), /pinned node-pty 1\.1\.0/);
  assert.throws(() => runtimeFiles(fake(t, VERSION, 'prebuilds/win32-x64/conpty/OpenConsole.exe')), /missing .*OpenConsole/);
  assert.throws(() => runtimeFiles(fake(t, VERSION, 'lib/worker/conoutSocketWorker.js')), /missing/);
});

test('the uninstaller removes every folder, deepest first, including folders with no files of their own', () => {
  const j = (...p) => path.join(...p);
  const dirs = folders(['Maxwell.exe', j('resources', 'app.asar'), j(PREFIX, 'package.json'), j(PREFIX, 'lib', 'index.js'),
    j(PREFIX, 'lib', 'shared', 'conout.js'), j(PREFIX, 'prebuilds', 'win32-x64', 'conpty', 'conpty.dll')]);
  for (const need of ['terminal', j('terminal', 'node_modules'), PREFIX, 'resources']) assert.ok(dirs.includes(need), need);
  for (const [i, dir] of dirs.entries()) {
    for (const later of dirs.slice(i + 1)) assert.ok(!later.startsWith(dir + path.sep), later + ' must go before ' + dir);
  }
  assert.equal(new Set(dirs).size, dirs.length);
});

const real = path.join(__dirname, '../dist/tools/node_modules/node-pty');
test('the pinned runtime on this PC is about 3 MB without debug symbols', { skip: !fs.existsSync(real) }, () => {
  const files = runtimeFiles(real);
  const bytes = files.reduce((n, f) => n + fs.statSync(f.src).size, 0);
  assert.ok(bytes < 8 * 1024 * 1024, String(bytes));
  assert.ok(files.every(f => !/\.(pdb|map|cc|h)$/.test(f.src)));
});

test('Setup installs the runtime inside the app folder and says the terminal is included', () => {
  const prepare = fs.readFileSync(path.join(__dirname, '../tools/prepare-installer.cjs'), 'utf8');
  assert.match(prepare, /require\('\.\/terminal-runtime\.cjs'\)\.runtimeFiles\(path\.join\(dist, 'tools', 'node_modules', 'node-pty'\)\)/);
  assert.match(prepare, /\.\.\.files\.map\(rel => \(\{ rel, src: path\.join\(payload, rel\) \}\)\), \.\.\.terminal/);
  assert.match(prepare, /folders\(entries\.map\(e => e\.rel\)\)/);
  const nsi = fs.readFileSync(path.join(__dirname, '../tools/installer.nsi'), 'utf8');
  assert.match(nsi, /The integrated terminal is included\./);
  assert.doesNotMatch(nsi, /omits the integrated terminal/);
});
