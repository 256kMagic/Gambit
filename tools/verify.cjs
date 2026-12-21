'use strict';
// One command that tests every part of a build before a release (0.49):
//   npm run verify              every step below, in order
//   npm run verify -- --strict  a skipped step counts as a failure
//   npm run verify -- --only unit,smokes   just those steps
//
// Steps: release files agree on the version, npm run check, the unit tests
// with a coverage report, the Python reader tests, a fresh build, and every
// packaged UI smoke test. Full output for each step is in dist/verify-logs.
// A passing run on a clean tree is recorded in dist/verify-logs/summary.json;
// tools/release-guard.cjs will not prepare an installer without one for the
// same commit and version.
const childProcess = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const logs = path.join(root, 'dist', 'verify-logs');
const SUMMARY = path.join(logs, 'summary.json');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const git = (...args) => childProcess.execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

class Skip extends Error {}

// Every file the release steps in PLAN.md touch, checked against package.json.
function releaseFiles(version = require('../package.json').version) {
  const problems = [];
  const lock = JSON.parse(read('package-lock.json'));
  if (lock.version !== version || lock.packages?.['']?.version !== version) problems.push('package-lock.json is not ' + version + '. Run npm install --package-lock-only.');
  const whatsNew = require('../src/whats-new.cjs'), list = whatsNew.items || [];
  if (whatsNew.version !== version) problems.push('src/whats-new.cjs is for ' + whatsNew.version + ', not ' + version + '.');
  if (list.length !== 8) problems.push("src/whats-new.cjs has " + list.length + " items; keep 8.");
  if (!read('docs/CHANGELOG.md').includes('**New in ' + version + '**')) problems.push('docs/CHANGELOG.md has no "**New in ' + version + '**" entry.');
  if (!read('PLAN.md').includes('current release ' + version)) problems.push('PLAN.md does not say "current release ' + version + '".');
  if (!read('tools/prepare-installer.cjs').includes("'" + version + "':")) problems.push('tools/prepare-installer.cjs has no installer line for ' + version + '.');
  if (!fs.existsSync(require('./release-names.cjs').notesFile(root, version))) problems.push('docs/release-notes/' + version + '.md is missing.');
  return problems;
}

function run(command, args, log, { env = {}, timeout = 30 * 60_000 } = {}) {
  return new Promise(resolve => {
    const child = childProcess.spawn(command, args, { cwd: root, env: { ...process.env, ...env }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const out = fs.createWriteStream(log);
    let tail = '';
    const keep = chunk => { out.write(chunk); tail = (tail + chunk).slice(-6000); };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    const timer = setTimeout(() => {
      keep('\nTimed out after ' + timeout / 60000 + ' minutes.\n');
      if (process.platform === 'win32') childProcess.spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true });
      else child.kill('SIGKILL');
    }, timeout);
    child.on('error', error => keep('\n' + error.message + '\n'));
    child.on('close', code => { clearTimeout(timer); out.end(); resolve({ code, tail }); });
  });
}
const node = (args, log, options) => run(process.execPath, args, log, options);
async function must(result, what) {
  if (result.code !== 0) throw Error(what + ' failed (exit ' + result.code + ').\n' + result.tail.trim().split('\n').slice(-20).join('\n'));
  return result;
}

// Line coverage from the lcov report: the total, the least covered modules,
// and main-process modules no unit test loads (those rely on the smoke tests).
function coverage(file) {
  const files = [];
  let current = null;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (line.startsWith('SF:')) current = { file: path.relative(root, line.slice(3)).replace(/\\/g, '/'), found: 0, hit: 0 };
    else if (line.startsWith('LF:') && current) current.found = Number(line.slice(3));
    else if (line.startsWith('LH:') && current) current.hit = Number(line.slice(3));
    else if (line === 'end_of_record' && current) { if (current.file.startsWith('src/')) files.push(current); current = null; }
  }
  const found = files.reduce((n, f) => n + f.found, 0), hit = files.reduce((n, f) => n + f.hit, 0);
  const loaded = new Set(files.map(f => f.file));
  const unloaded = fs.readdirSync(path.join(root, 'src')).filter(n => n.endsWith('.cjs')).map(n => 'src/' + n).filter(f => !loaded.has(f));
  const lowest = files.filter(f => f.found >= 20).map(f => ({ file: f.file, pct: 100 * f.hit / f.found })).sort((a, b) => a.pct - b.pct).slice(0, 5);
  return { pct: found ? 100 * hit / found : 0, files: files.length, unloaded, lowest };
}

const STEPS = [
  { name: 'release-files', label: 'Release files agree on the version', async run() {
    const problems = releaseFiles();
    if (problems.length) throw Error(problems.join('\n'));
    return 'package, lock, What’s new, changelog, plan, installer line and notes';
  } },
  { name: 'check', label: 'npm run check', async run(log) {
    await must(await node(['tools/check.cjs'], log), 'check');
    return 'PASS';
  } },
  { name: 'unit', label: 'Unit tests with coverage', async run(log) {
    const lcov = path.join(logs, 'lcov.info');
    const tests = fs.readdirSync(path.join(root, 'test')).filter(n => n.endsWith('.test.cjs')).map(n => 'test/' + n);
    const result = await node(['--test', '--test-concurrency=1', '--experimental-test-coverage', '--test-coverage-include=src/**',
      '--test-reporter=spec', '--test-reporter-destination=stdout', '--test-reporter=lcov', '--test-reporter-destination=' + lcov, ...tests], log);
    const text = fs.readFileSync(log, 'utf8');
    const count = key => Number((new RegExp('ℹ ' + key + ' (\\d+)').exec(text) || [])[1] || 0);
    await must(result, count('fail') + ' of ' + count('tests') + ' unit tests');
    const c = coverage(lcov);
    this.coverage = c;
    return count('pass') + ' of ' + count('tests') + ' pass · ' + c.pct.toFixed(1) + '% of lines in ' + c.files + ' src modules';
  } },
  { name: 'python', label: 'Python reader tests', async run(log) {
    const python = path.join(root, 'dist', 'test-python', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
    if (!fs.existsSync(python)) throw new Skip('No dist/test-python. Create it as in SETUP.md "File preview tests".');
    await must(await run(python, ['-B', 'test/document_reader_test.py'], log), 'Python reader tests');
    return 'PASS';
  } },
  { name: 'build', label: 'npm run build', async run(log) {
    await must(await node(['build.cjs'], log), 'build');
    return 'dist/Maxwell ' + require('../package.json').version;
  } },
  { name: 'smokes', label: 'Packaged UI smoke tests', async run(log) {
    const { SMOKES, skipList } = require('./run-smokes.cjs');
    await must(await node(['tools/run-smokes.cjs'], log, { timeout: 120 * 60_000 }), 'smoke tests');
    const skipped = skipList().filter(name => SMOKES.includes(name));
    return skipped.length ? (SMOKES.length - skipped.length) + ' pass, ' + skipped.length + ' skipped (' + skipped.join(', ') + ')' : 'all ' + SMOKES.length + ' pass';
  } },
];

function options(argv) {
  const at = argv.indexOf('--only');
  const only = at >= 0 ? String(argv[at + 1] || '').split(',').filter(Boolean) : [];
  if (at >= 0 && !only.length) throw Error('Give step names after --only: ' + STEPS.map(s => s.name).join(','));
  for (const name of only) if (!STEPS.some(s => s.name === name)) throw Error('No step "' + name + '". Steps: ' + STEPS.map(s => s.name).join(', '));
  return { strict: argv.includes('--strict'), only };
}

async function main() {
  const { strict, only } = options(process.argv.slice(2));
  fs.mkdirSync(logs, { recursive: true });
  fs.rmSync(SUMMARY, { force: true });
  const version = require('../package.json').version;
  const steps = only.length ? STEPS.filter(s => only.includes(s.name)) : STEPS;
  console.log('Verifying Maxwell ' + version + ' · ' + steps.length + ' steps · logs in dist/verify-logs\n');
  const results = [];
  for (const step of steps) {
    const started = Date.now();
    let outcome;
    try { outcome = { status: 'PASS', detail: await step.run.call(step, path.join(logs, step.name + '.log')) }; }
    catch (error) { outcome = { status: error instanceof Skip ? 'SKIP' : 'FAIL', detail: error.message }; }
    const seconds = (Date.now() - started) / 1000;
    results.push({ name: step.name, ...outcome, seconds });
    const [first, ...rest] = String(outcome.detail).split('\n');
    console.log(outcome.status.padEnd(5) + step.label.padEnd(38) + seconds.toFixed(1).padStart(7) + ' s  ' + first);
    for (const line of rest) console.log('      ' + line);
    if (step.coverage) {
      if (step.coverage.lowest.length) console.log('      Least covered: ' + step.coverage.lowest.map(f => f.file.slice(4) + ' ' + f.pct.toFixed(0) + '%').join(', '));
      if (step.coverage.unloaded.length) console.log('      No unit test loads (smoke tests only): ' + step.coverage.unloaded.map(f => f.slice(4)).join(', '));
    }
  }
  const failed = results.filter(r => r.status === 'FAIL' || (strict && r.status === 'SKIP'));
  const skipped = results.filter(r => r.status === 'SKIP');
  const ok = !failed.length;
  console.log('\n' + (ok ? 'PASS' : 'FAILED') + ' · ' + results.filter(r => r.status === 'PASS').length + ' passed, ' +
    (results.length - results.filter(r => r.status === 'PASS').length - skipped.length) + ' failed, ' + skipped.length + ' skipped.');
  // Only a full run counts for the release guard.
  if (ok && !only.length) {
    const dirty = !!git('status', '--porcelain', '--untracked-files=no');
    fs.writeFileSync(SUMMARY, JSON.stringify({ ok, version, commit: git('rev-parse', 'HEAD'), dirty, strict, at: new Date().toISOString(), results }, null, 2));
    if (dirty) console.log('The tree has uncommitted changes, so this run cannot clear a release. Commit and run it again.');
  }
  if (!ok) process.exitCode = 1;
}

function recorded() {
  try { return JSON.parse(fs.readFileSync(SUMMARY, 'utf8')); } catch { return null; }
}

if (require.main === module) main().catch(error => { console.error('FAIL: ' + error.message); process.exitCode = 1; });
module.exports = { STEPS, options, releaseFiles, coverage, recorded, SUMMARY };
