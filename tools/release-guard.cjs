'use strict';
// Nyquest Maxwell is developed on more than one PC. Before an installer is prepared or
// published, make sure this copy has every commit and tag on GitHub, has no
// uncommitted changes, and that the version is not already taken by a release
// made elsewhere.
//
//   require('./release-guard.cjs').check(version, { stage: 'prepare' | 'publish' })
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const parse = v => v.split('.').map(Number);
const newer = (a, b) => { const x = parse(a), y = parse(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };

function check(version, { stage = 'prepare', run = git } = {}) {
  if (process.env.GAMBIT_SKIP_RELEASE_GUARD === '1') return { skipped: true };
  run('fetch', '--quiet', '--tags', 'origin');
  const head = run('rev-parse', 'HEAD');
  const branch = run('rev-parse', '--abbrev-ref', 'HEAD');
  const problems = [];
  if (branch !== 'main') problems.push('Releases are made from main; this copy is on ' + branch + '.');
  if (run('status', '--porcelain', '--untracked-files=no')) problems.push('Commit or stash the uncommitted changes first.');
  const remote = run('rev-parse', 'origin/main');
  try { run('merge-base', '--is-ancestor', remote, head); } catch {
    problems.push('GitHub has commits this PC does not (origin/main is ' + remote.slice(0, 7) + '). Run git pull, rebuild and try again.');
  }
  // Annotated tags list twice; the ^{} line holds the commit.
  const tags = run('ls-remote', '--tags', 'origin').split('\n').flatMap(line => {
    const m = /^([0-9a-f]{40})\trefs\/tags\/v(\d+\.\d+\.\d+)(\^\{\})?$/.exec(line.trim());
    return m ? [{ commit: m[1], version: m[2], peeled: !!m[3] }] : [];
  });
  const commitOf = v => (tags.find(t => t.version === v && t.peeled) || tags.find(t => t.version === v))?.commit;
  const latest = tags.map(t => t.version).reduce((a, b) => (newer(b, a) ? b : a), '0.0.0');
  const own = commitOf(version);
  if (stage === 'prepare') {
    if (own && own !== head) problems.push('v' + version + ' is already released from another commit. Raise the version.');
    else if (!own && !newer(version, latest)) problems.push(version + ' is not newer than the latest tag on GitHub, v' + latest + '. Raise the version.');
  } else if (own !== head) {
    problems.push(own ? 'Tag v' + version + ' on GitHub points at ' + own.slice(0, 7) + ', not this commit.' : 'Push tag v' + version + ' first.');
  }
  if (problems.length) throw Error('Release check failed:\n- ' + problems.join('\n- ') + '\n(Set GAMBIT_SKIP_RELEASE_GUARD=1 only for a deliberate exception.)');
  return { head, latest };
}

module.exports = { check, newer };
