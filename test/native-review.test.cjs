'use strict';
// 0.51 · platform parity phase 2: Codex review and native forks.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const review = require('../src/native-review.cjs');
const { invocation } = require('../src/cli.cjs');

function repo(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maxwell-review-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'core.autocrlf=false', ...args], { cwd: dir, encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(dir, 'add.js'), 'module.exports = (a, b) => a + b;\n');
  git('add', '.'); git('commit', '-q', '-m', 'first');
  return { dir, git };
}

test('review targets are validated before any git command', () => {
  assert.deepEqual(review.target({ target: 'uncommitted', instructions: '  security  ' }), { target: 'uncommitted', instructions: 'security' });
  assert.deepEqual(review.target({ target: 'base', base: ' main ' }), { target: 'base', base: 'main' });
  assert.deepEqual(review.target({ target: 'commit', commit: 'ABCDEF1' }), { target: 'commit', commit: 'abcdef1' });
  for (const bad of [null, {}, { target: 'all' }, { target: 'base', base: '--output=x' }, { target: 'base', base: 'a..b' }, { target: 'base' },
    { target: 'commit', commit: 'xyz' }, { target: 'commit', commit: '-p' }]) assert.throws(() => review.target(bad), undefined, JSON.stringify(bad));
  assert.equal(review.question({ target: 'base', base: 'dev', instructions: 'tests' }), 'Codex review · changes against dev\ntests');
});

test('uncommitted changes include edits and new files, and leave out secrets', async t => {
  const { dir } = repo(t);
  await assert.rejects(review.changes(dir, { target: 'uncommitted' }), /There are no uncommitted changes to review/);
  fs.writeFileSync(path.join(dir, 'add.js'), 'module.exports = (a, b) => a - b;\n');
  fs.writeFileSync(path.join(dir, 'new.js'), 'console.log("new");\n');
  fs.writeFileSync(path.join(dir, '.env'), 'TOKEN=secret-value\n');
  const text = await review.changes(dir, { target: 'uncommitted' });
  assert.match(text, /-module\.exports = \(a, b\) => a \+ b;/);
  assert.match(text, /\+module\.exports = \(a, b\) => a - b;/);
  assert.match(text, /New file new\.js:\nconsole\.log\("new"\);/);
  assert.match(text, /New file \.env: left out/);
  assert.doesNotMatch(text, /secret-value/);
  const prompt = review.prompt({ target: 'uncommitted', instructions: 'math' }, text);
  assert.match(prompt, /^Review the uncommitted changes in this repository\./);
  assert.match(prompt, /focus on: math/);
  assert.match(prompt, /--- Changes ---\n[\s\S]*--- End of changes ---$/);
});

test('branch and commit reviews read only that range, and secrets in tracked files are dropped', async t => {
  const { dir, git } = repo(t);
  git('checkout', '-q', '-b', 'feature');
  fs.writeFileSync(path.join(dir, 'add.js'), 'module.exports = (a, b) => a * b;\n');
  fs.writeFileSync(path.join(dir, 'secrets.json'), '{"key":"hidden-value"}\n');
  git('add', '.'); git('commit', '-q', '-m', 'multiply');
  const sha = git('rev-parse', 'HEAD').trim();
  const branch = await review.changes(dir, { target: 'base', base: 'main' });
  assert.match(branch, /a \* b/);
  assert.doesNotMatch(branch, /hidden-value/);
  const commit = await review.changes(dir, { target: 'commit', commit: sha.slice(0, 10) });
  assert.match(commit, /multiply/);
  assert.doesNotMatch(commit, /hidden-value/);
  await assert.rejects(review.changes(dir, { target: 'base', base: 'nope' }), /no branch or ref named nope/);
  await assert.rejects(review.changes(dir, { target: 'commit', commit: 'abcdef1234' }), /no commit abcdef1234/);
  const plain = fs.mkdtempSync(path.join(os.tmpdir(), 'maxwell-plain-'));
  t.after(() => fs.rmSync(plain, { recursive: true, force: true }));
  await assert.rejects(review.changes(plain, { target: 'uncommitted' }), /needs a git repository/);
});

test('Codex review runs exec review, read only, with the changes on stdin and no session', () => {
  const { args, input } = invocation('codex', 'Review the changes', 'gpt-6.3-astra', false, '', undefined, false, '', undefined, [], [], { review: true });
  // On Windows the sandbox mode follows --ignore-user-config (0.77).
  const winbox = require('../src/cli.cjs').codexWindowsSandbox();
  assert.deepEqual(args, ['-a', 'never', '--sandbox', 'read-only', 'exec', 'review', '--json', '--ephemeral', '--ignore-user-config', ...winbox, '--skip-git-repo-check', '--model', 'gpt-6.3-astra', '-']);
  assert.equal(input, 'Review the changes');
});

test('a branched chat forks the native session on Codex, Claude Code and Grok Build', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const fork = { mode: 'resume', id, fork: true };
  const codex = invocation('codex', 'Next', '', false, '', undefined, false, '', fork).args;
  assert.deepEqual(codex.slice(codex.indexOf('exec'), codex.indexOf('exec') + 2), ['exec', 'fork']);
  assert.equal(codex.at(-2), id);
  const resumed = invocation('codex', 'Next', '', false, '', undefined, false, '', { mode: 'resume', id }).args;
  assert.deepEqual(resumed.slice(resumed.indexOf('exec'), resumed.indexOf('exec') + 2), ['exec', 'resume']);
  for (const cli of ['claude', 'grok']) {
    const a = invocation(cli, 'Next', '', false, '', undefined, false, '', fork).args;
    assert.deepEqual(a.slice(a.indexOf('--resume'), a.indexOf('--resume') + 3), ['--resume', id, '--fork-session'], cli);
    assert.ok(!invocation(cli, 'Next', '', false, '', undefined, false, '', { mode: 'resume', id }).args.includes('--fork-session'));
  }
  for (const bad of [{ mode: 'new', fork: true }, { mode: 'resume', id, fork: 'yes' }])
    assert.throws(() => invocation('claude', 'Next', '', false, '', undefined, false, '', bad), /Invalid session/);
});
