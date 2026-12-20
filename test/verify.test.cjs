'use strict';
// 0.49: npm run verify, the one command that tests a build before a release.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { STEPS, options, coverage, releaseFiles } = require('../tools/verify.cjs');
const root = path.join(__dirname, '..');

test('verify runs every step in release order and parses its options', () => {
  assert.deepEqual(STEPS.map(s => s.name), ['release-files', 'check', 'unit', 'python', 'build', 'smokes']);
  assert.deepEqual(options([]), { strict: false, only: [] });
  assert.deepEqual(options(['--strict', '--only', 'unit,smokes']), { strict: true, only: ['unit', 'smokes'] });
  assert.throws(() => options(['--only']), /Give step names/);
  assert.throws(() => options(['--only', 'lint']), /No step "lint"/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts.verify, 'node tools/verify.cjs');
});

test('the release files of this version agree', () => {
  const problems = releaseFiles().filter(p => !p.startsWith('dist/release/notes-'));  // release notes are not committed
  assert.deepEqual(problems, []);
  assert.match(releaseFiles('9.9.9').join('\n'), /package-lock\.json is not 9\.9\.9[\s\S]*whats-new\.cjs is for[\s\S]*New in 9\.9\.9[\s\S]*current release 9\.9\.9[\s\S]*installer line for 9\.9\.9/);
});

test('coverage lists the total, the least covered modules and modules no unit test loads', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maxwell-lcov-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'lcov.info');
  const record = (name, found, hit) => 'SF:' + path.join(root, name) + '\nLF:' + found + '\nLH:' + hit + '\nend_of_record\n';
  fs.writeFileSync(file, record('src/core.cjs', 100, 90) + record('src/fuzzy.js', 40, 10) + record('test/x.cjs', 10, 0));
  const c = coverage(file);
  assert.equal(c.files, 2);
  assert.equal(c.pct, 100 * 100 / 140);
  assert.deepEqual(c.lowest.map(f => [f.file, f.pct]), [['src/fuzzy.js', 25], ['src/core.cjs', 90]]);
  assert.ok(c.unloaded.includes('src/host.cjs'));
  assert.ok(!c.unloaded.includes('src/core.cjs'));
});

test('the release guard asks for a passing verify before an installer is prepared', () => {
  const guard = fs.readFileSync(path.join(root, 'tools', 'release-guard.cjs'), 'utf8');
  assert.match(guard, /require\('\.\/verify\.cjs'\)\.recorded\(\)/);
  assert.match(fs.readFileSync(path.join(root, 'tools', 'prepare-installer.cjs'), 'utf8'), /release-guard\.cjs'\)\.check\(version, \{ stage: 'prepare' \}\)/);
});
