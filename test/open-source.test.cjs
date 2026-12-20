'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { SMOKES, options } = require('../tools/run-smokes.cjs');

const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');

test('LICENSE is the unmodified Apache License 2.0 and package.json declares it', () => {
  // SHA-256 of https://www.apache.org/licenses/LICENSE-2.0.txt
  const hash = crypto.createHash('sha256').update(read('LICENSE').replace(/\r\n/g, '\n')).digest('hex');
  assert.equal(hash, 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30');
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.license, 'Apache-2.0');
  assert.equal(pkg.repository, 'https://github.com/Nyquest-ai/nyquest-maxwell');
  assert.equal(pkg.scripts['smoke:all'], 'node tools/run-smokes.cjs');
});

test('NOTICE names every vendored library with a license file that exists', () => {
  const notice = read('NOTICE');
  assert.match(notice, /^Nyquest Maxwell\nCopyright 2026 Michael Simpson\n/);
  for (const [, file] of notice.matchAll(/Licenses?: ([^\n]+)/g)) {
    for (const ref of file.split(', ')) assert.ok(fs.existsSync(path.join(root, ref.trim())), ref);
  }
  for (const entry of fs.readdirSync(path.join(root, 'vendor')).filter(e => !/license|notice/i.test(e))) {
    assert.ok(notice.includes('vendor/' + entry), entry);
  }
});

test('the README carries the privacy statement and code signing policy, and the build packs the license', () => {
  const readme = read('README.md');
  assert.match(readme, /^### Privacy statement$/m);
  assert.match(readme, /^## Code signing policy$/m);
  assert.match(readme, /\*\*Approvers\*\*/);
  assert.match(read('SECURITY.md'), /Report a vulnerability/);
  assert.match(read('build.cjs'), /path\.join\(root, 'LICENSE'\), path\.join\(root, 'NOTICE'\)/);
});

test('the smoke runner lists existing tests and parses --filter and --source', () => {
  for (const name of SMOKES) assert.ok(fs.existsSync(path.join(root, 'test', name + '.cjs')), name);
  assert.equal(new Set(SMOKES).size, SMOKES.length);
  assert.deepEqual(options([]), { filter: '', source: false });
  assert.deepEqual(options(['--filter', 'swarm', '--source']), { filter: 'swarm', source: true });
  assert.throws(() => options(['--filter']), /Give a name after --filter/);
});
