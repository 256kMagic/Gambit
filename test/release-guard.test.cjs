'use strict';
// The release check stops a PC that is behind GitHub, has uncommitted work or
// reuses a version from releasing.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { check, newer } = require('../tools/release-guard.cjs');

const HEAD = 'a'.repeat(40), OTHER = 'b'.repeat(40), TAGOBJ = 'c'.repeat(40);
function git({ head = HEAD, branch = 'main', dirty = '', remote = HEAD, behind = false, tags = [] } = {}) {
  const calls = [];
  const run = (...args) => {
    calls.push(args.join(' '));
    switch (args[0]) {
      case 'fetch': return '';
      case 'rev-parse': return args[1] === '--abbrev-ref' ? branch : args[1] === 'origin/main' ? remote : head;
      case 'status': return dirty;
      case 'merge-base': if (behind) throw Error('not ancestor'); return '';
      case 'ls-remote': return tags.join('\n');
      default: throw Error('unexpected git ' + args.join(' '));
    }
  };
  return { run, calls };
}
// A passing npm run verify recorded for HEAD and the version, unless a test says otherwise.
const ok = v => () => ({ ok: true, commit: HEAD, version: v, dirty: false });
const tag = (v, commit, annotated = true) => annotated
  ? [TAGOBJ + '\trefs/tags/v' + v, commit + '\trefs/tags/v' + v + '^{}'] : [commit + '\trefs/tags/v' + v];

test('versions compare numerically', () => {
  assert.equal(newer('0.25.2', '0.25.1'), true);
  assert.equal(newer('0.100.0', '0.25.1'), true);
  assert.equal(newer('0.25.1', '0.25.1'), false);
  assert.equal(newer('0.9.9', '0.25.1'), false);
});

test('a new version from an up-to-date, clean main may be prepared', () => {
  const g = git({ tags: [...tag('0.25.1', OTHER), ...tag('0.17.1', OTHER, false)] });
  assert.equal(check('0.25.2', { run: g.run, verified: ok('0.25.2') }).latest, '0.25.1');
  assert.equal(g.calls[0], 'fetch --quiet --tags --force origin', 'tags are taken from GitHub even when a local copy differs');
});

test('a PC behind GitHub, with uncommitted work or off main is stopped', () => {
  assert.throws(() => check('0.25.2', { run: git({ behind: true, remote: OTHER }).run, verified: ok('0.25.2') }), /GitHub has commits this PC does not \(origin\/main is bbbbbbb\)/);
  assert.throws(() => check('0.25.2', { run: git({ dirty: ' M src/ui.js' }).run, verified: ok('0.25.2') }), /uncommitted changes/);
  assert.throws(() => check('0.25.2', { run: git({ branch: 'gambit/x' }).run, verified: ok('0.25.2') }), /on gambit\/x/);
});

test('a version already released elsewhere, or not newer than the latest, is stopped', () => {
  const tags = [...tag('0.25.1', OTHER)];
  assert.throws(() => check('0.25.1', { run: git({ tags }).run, verified: ok('0.25.1') }), /already released from another commit/);
  assert.throws(() => check('0.21.0', { run: git({ tags }).run, verified: ok('0.21.0') }), /not newer than the latest tag on GitHub, v0\.25\.1/);
  // Preparing again for a tag that is this commit is fine.
  assert.doesNotThrow(() => check('0.25.1', { run: git({ tags: tag('0.25.1', HEAD) }).run, verified: ok('0.25.1') }));
});

test('preparing needs a passing npm run verify for this commit and version on a clean tree', () => {
  const tags = tag('0.25.1', OTHER);
  assert.throws(() => check('0.25.2', { run: git({ tags }).run, verified: () => null }), /Run npm run verify on this commit first/);
  assert.throws(() => check('0.25.2', { run: git({ tags }).run, verified: () => ({ ok: false }) }), /no passing run/);
  assert.throws(() => check('0.25.2', { run: git({ tags }).run, verified: () => ({ ok: true, commit: OTHER, version: '0.25.2' }) }), /was for bbbbbbb \(0\.25\.2\), not aaaaaaa \(0\.25\.2\)/);
  assert.throws(() => check('0.25.2', { run: git({ tags }).run, verified: ok('0.25.1') }), /was for aaaaaaa \(0\.25\.1\)/);
  assert.throws(() => check('0.25.2', { run: git({ tags }).run, verified: () => ({ ok: true, commit: HEAD, version: '0.25.2', dirty: true }) }), /was for uncommitted changes/);
  // Publishing does not ask again; the installer was already prepared under this rule.
  assert.doesNotThrow(() => check('0.25.2', { stage: 'publish', run: git({ tags: tag('0.25.2', HEAD) }).run, verified: () => null }));
});

test('publishing needs the GitHub tag to be this commit', () => {
  assert.doesNotThrow(() => check('0.25.2', { stage: 'publish', run: git({ tags: tag('0.25.2', HEAD) }).run }));
  assert.doesNotThrow(() => check('0.25.2', { stage: 'publish', run: git({ tags: tag('0.25.2', HEAD, false) }).run }));
  assert.throws(() => check('0.25.2', { stage: 'publish', run: git({ tags: tag('0.25.2', OTHER) }).run }), /points at bbbbbbb, not this commit/);
  assert.throws(() => check('0.25.2', { stage: 'publish', run: git().run }), /Push tag v0\.25\.2 first/);
});

test('the release workflow may prepare and publish from its own tag, detached, when the tag is on main', () => {
  const ref = 'refs/tags/v0.70.0', tags = tag('0.70.0', HEAD);
  assert.doesNotThrow(() => check('0.70.0', { run: git({ branch: 'HEAD', remote: OTHER, tags }).run, verified: ok('0.70.0'), ref }));
  assert.doesNotThrow(() => check('0.70.0', { stage: 'publish', run: git({ branch: 'HEAD', remote: OTHER, tags }).run, ref }));
  const g = git({ branch: 'HEAD', remote: OTHER, tags });
  check('0.70.0', { run: g.run, verified: ok('0.70.0'), ref });
  assert.ok(g.calls.includes('merge-base --is-ancestor ' + HEAD + ' ' + OTHER), 'the tag is checked against main, not the other way round');
  assert.throws(() => check('0.70.0', { run: git({ branch: 'HEAD', behind: true, tags }).run, verified: ok('0.70.0'), ref }), /Tag v0\.70\.0 is not on main/);
  // A detached copy without a matching tag build is still refused.
  assert.throws(() => check('0.70.0', { run: git({ branch: 'HEAD', tags }).run, verified: ok('0.70.0'), ref: 'refs/tags/v0.69.0' }), /this copy is on HEAD/);
  assert.throws(() => check('0.70.0', { run: git({ branch: 'HEAD', tags }).run, verified: ok('0.70.0'), ref: '' }), /this copy is on HEAD/);
});
