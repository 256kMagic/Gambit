'use strict';
// The release workflow (0.70) publishes only from a pushed tag, pins what it
// downloads, keeps signing off until SignPath is configured, and the checksum
// file it writes is the one publish-release and the updater read.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { writeChecksum } = require('../tools/release-checksum.cjs');

const root = path.resolve(__dirname, '..');
const yml = fs.readFileSync(path.join(root, '.github', 'workflows', 'release.yml'), 'utf8');
// Steps as text blocks, split at each "- name:" or "- uses:" line.
const steps = yml.split(/\n(?=\s+- (?:name|uses):)/);

test('the workflow runs on v* tags and by hand, and only a pushed tag publishes', () => {
  assert.match(yml, /on:\n\s+push:\n\s+tags: \['v\*'\]\n\s+workflow_dispatch:/);
  assert.match(yml, /^permissions:\n\s+contents: read$/m);
  const publish = yml.slice(yml.indexOf('\n  publish:'));
  assert.match(publish, /if: github\.event_name == 'push' && github\.ref_type == 'tag'/);
  assert.match(publish, /contents: write/);
  assert.equal(yml.match(/contents: write/g).length, 1, 'only the publish job can write');
  assert.match(yml, /GITHUB_REF_NAME -ne "v\$v"/, 'the tag must match package.json');
  // GitHub rejects the runner context outside steps, and then runs nothing.
  for (const job of yml.split(/\n {2}(?=[\w-]+:\n)/).slice(1)) assert.doesNotMatch(job.split(/\n {4}steps:/)[0], /\$\{\{ runner\./, job.split('\n')[0]);
});

test('the build runs the full verify before anything is packaged', () => {
  const at = name => yml.indexOf('- name: ' + name);
  assert.ok(at('Verify') > 0 && at('Verify') < at('Prepare the installer') && at('Prepare the installer') < at('Compile Setup'));
  assert.ok(at('Compile Setup') < at('Checksum'));
  assert.match(yml, /npm run verify/);
});

test('downloads are pinned by SHA-256 and actions come from known publishers', () => {
  assert.match(yml, /nsis-3\.0\.4\.1'; sha = '9877df902530f96357d13a7a31ae2b9df67f48b11ffc9a1700a7c961574ec5fa'/);
  assert.match(yml, /nsis-resources-3\.4\.1'; sha = '593a9a92ef958321293ac6a2ee61e64bf1bd543142a5bd6b3d310709cc924103'/);
  assert.match(yml, /'3256173f3f8bffd7df12227c68adf68025edb1832273a9530688a7bb1ed8edec'/, 'the reviewed FFmpeg from SETUP.md');
  const uses = [...yml.matchAll(/uses: ([^\s@]+)@/g)].map(m => m[1]);
  assert.ok(uses.length);
  for (const action of uses) assert.match(action, /^(actions\/[\w-]+|signpath\/github-action-submit-signing-request)$/, action);
});

test('signing steps stay off until SignPath is configured', () => {
  const signing = steps.filter(s => /signpath|signed|for signing/i.test(s) && /- (name|uses):/.test(s));
  assert.ok(signing.length >= 6);
  for (const step of signing) assert.match(step, /if: vars\.SIGNPATH_ORGANIZATION_ID != ''/, step.trim().split('\n')[0]);
  assert.doesNotMatch(yml, /SIGNPATH_API_TOKEN \}\}[\s\S]*echo/, 'the token is never echoed');
});

test('the release check is skipped only for a dry run, and only while preparing', () => {
  const skipping = steps.filter(s => s.includes('GAMBIT_SKIP_RELEASE_GUARD'));
  assert.equal(skipping.length, 1);
  assert.match(skipping[0], /- name: Prepare the installer/);
  assert.match(skipping[0], /github\.event_name == 'workflow_dispatch' && '1' \|\| ''/);
});

test('the checksum file is "<sha256>  <name>" for the installer', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maxwell-sum-'));
  const name = 'Maxwell-Setup-9.9.9-x64.exe', bytes = Buffer.from('setup');
  fs.writeFileSync(path.join(dir, name), bytes);
  const hash = writeChecksum(dir, name);
  assert.equal(hash, crypto.createHash('sha256').update(bytes).digest('hex'));
  assert.equal(fs.readFileSync(path.join(dir, name + '.sha256'), 'utf8'), hash + '  ' + name + '\r\n');
  assert.throws(() => writeChecksum(dir, 'missing.exe'), /Compile Setup first/);
});

test('the workflow runs every UI test (0.76) and names each stand-in CLI', () => {
  const { SMOKES, skipList } = require('../tools/run-smokes.cjs');
  const skipped = [...yml.matchAll(/MAXWELL_SMOKE_SKIP: (.+)/g)].map(m => m[1].trim());
  assert.deepEqual(skipped, [], 'no UI test is skipped on GitHub');
  assert.deepEqual(skipList({ MAXWELL_SMOKE_SKIP: ' extensions-smoke , ' }), ['extensions-smoke']);
  assert.deepEqual(skipList({}), []);
  assert.ok(SMOKES.includes('extensions-smoke'));
  for (const key of ['CODEX', 'CLAUDE', 'AGY', 'GROK', 'OPENCODE']) assert.match(yml, new RegExp("'" + key + ':'), key);
  assert.match(yml, /System32\\where\.exe/, 'the stand-in only searches for files');
  const cli = fs.readFileSync(path.join(root, 'src', 'cli.cjs'), 'utf8');
  for (const key of ['CODEX', 'CLAUDE', 'AGY', 'GROK', 'OPENCODE']) assert.ok(cli.includes("'RELAY_" + key + "_PATH'"), key + ' is an override Maxwell reads');
});

test('every action in every workflow is pinned to a full commit, and the release version must be x.y.z (0.80)', () => {
  for (const name of fs.readdirSync(path.join(root, '.github', 'workflows')).filter(n => /\.ya?ml$/.test(n))) {
    const text = fs.readFileSync(path.join(root, '.github', 'workflows', name), 'utf8');
    const refs = [...text.matchAll(/uses: ([^\s@]+)@(\S+)/g)];
    assert.ok(refs.length, name);
    for (const [, action, ref] of refs) assert.match(ref, /^[0-9a-f]{40}$/, name + ': ' + action + ' must be pinned to a commit, not ' + ref);
  }
  assert.ok(yml.includes("$v -notmatch "), "the Version step checks the version format");
});
