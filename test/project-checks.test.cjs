'use strict';
// 0.31: check after edits.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');
const { Host } = require('../src/host.cjs');
const projectChecks = require('../src/project-checks.cjs');

const CHECK = 'node check.js';
function fixture(t, agent) {
  const tmp = fs.mkdtempDisposableSync(path.join(__dirname, 'relay-checks-'));
  // A stopped check's process can take a moment to release its folder.
  t.after(async () => { for (let i = 0; ; i++) { try { return tmp.remove(); } catch (e) { if (i > 40) throw e; await wait(250); } } });
  const dir = path.join(tmp.path, 'proj'), profile = path.join(tmp.path, 'profile');
  fs.mkdirSync(dir); fs.mkdirSync(profile);
  // Passes once fixed.txt exists.
  fs.writeFileSync(path.join(dir, 'check.js'), "const fs=require('fs');if(!fs.existsSync('fixed.txt')){console.log('missing fixed.txt');process.exit(3)}console.log('all good')\n");
  const vault = { isEncryptionAvailable: () => true, encryptString: s => Buffer.from(s).reverse(), decryptString: b => Buffer.from(b).reverse().toString('utf8') };
  const calls = [];
  const host = new Host({ dir: profile, vault, dialog: { directory: async () => dir }, readMeters: async () => ({}), push: () => {},
    cli: { discover: async () => ({ codex: { available: true }, claude: { available: true }, antigravity: { available: true } }),
      runCli: async options => { calls.push(options); return agent(options, dir, calls.length); } },
    api: { checkApi: async () => ({ models: [] }), runApi: async () => ({ text: 'api' }) } });
  const cmd = host.command.bind(host);
  const send = async text => cmd('send', { uuid: host.db.active, text, signature: (await cmd('preview', { text })).signature });
  return { host, cmd, send, dir, calls };
}
async function settle(host, uuid, turns) {
  for (let i = 0; i < 200; i++) {
    const chat = host.db.threads.find(c => c.uuid === uuid);
    if (chat.turns.length >= turns && !chat.pending && !host.jobs.has(uuid)) return chat;
    await wait(25);
  }
  throw Error('timed out waiting for ' + turns + ' turns');
}

test('settings validate the command and fix rounds, and an empty command removes the check', async t => {
  const { host, cmd } = fixture(t, async () => ({ text: 'x' }));
  await cmd('scan');
  await cmd('switch', { id: 'claude' });
  await assert.rejects(cmd('projectCheck', { command: 'npm test', fix: 1 }), /project folder/);
  await cmd('folder');
  await assert.rejects(cmd('projectCheck', { command: 'npm test\nrm -rf /', fix: 1 }), /single-line/);
  await assert.rejects(cmd('projectCheck', { command: 'npm test', fix: 5 }), /up to 3/);
  const view = await cmd('projectCheck', { command: ' npm test ', fix: 2 });
  assert.deepEqual(view.projectCheck, { command: 'npm test', fix: 2 });
  assert.equal((await cmd('projectCheck', { command: '', fix: 0 })).projectCheck, null);
  assert.deepEqual(host.db.projectChecks, {});
});

test('with Full access a failed check goes back to the assistant, which fixes it', async t => {
  const { host, cmd, send, calls } = fixture(t, async (options, dir, n) => {
    if (n === 1) { fs.writeFileSync(path.join(options.cwd, 'a.txt'), 'change\n'); return { text: 'Changed a.txt' }; }
    assert.match(options.prompt, /The project check `node check\.js` failed with exit code 3[\s\S]*missing fixed\.txt/);
    fs.writeFileSync(path.join(options.cwd, 'fixed.txt'), 'ok\n');
    return { text: 'Fixed' };
  });
  await cmd('scan');
  await cmd('switch', { id: 'claude' });
  await cmd('folder');
  await cmd('edits', { uuid: host.db.active, folder: host.db.threads[0].folder, level: 'full' });
  await cmd('projectCheck', { command: CHECK, fix: 1 });
  const uuid = host.db.active;
  await send('Make a change');
  const chat = await settle(host, uuid, 2);
  assert.equal(calls.length, 2);
  const [first, second] = chat.turns;
  assert.equal(first.check.ok, false);
  assert.equal(first.check.exitCode, 3);
  assert.match(first.check.output, /missing fixed\.txt/);
  assert.equal(second.autoFix, 1);
  assert.equal(second.check.ok, true);
  assert.match(second.check.output, /all good/);
  assert.equal(chat.fixRound, 1);
  // Writing again resets the rounds. No change means no check.
  await send('Thanks');
  const after = await settle(host, uuid, 3);
  assert.equal(after.turns[2].check, undefined);
  assert.equal(after.fixRound, undefined);
});

test('with Project edits each check asks first, and a declined check is recorded without a fix', async t => {
  const { host, cmd, send, calls } = fixture(t, async options => { fs.writeFileSync(path.join(options.cwd, 'a.txt'), String(Math.random())); return { text: 'Changed' }; });
  await cmd('scan');
  await cmd('switch', { id: 'claude' });
  await cmd('folder');
  await cmd('edits', { uuid: host.db.active, folder: host.db.threads[0].folder, level: 'edit' });
  await cmd('projectCheck', { command: CHECK, fix: 2 });
  const uuid = host.db.active;
  const answer = async allow => {
    for (let i = 0; i < 200 && !host.extensions.reviewFor(uuid); i++) await wait(25);
    const review = host.extensions.reviewFor(uuid);
    assert.equal(review.kind, 'command');
    assert.match(review.details, /Command: node check\.js[\s\S]*Reason: Check after edits/);
    host.extensions.decide({ ticket: review.ticket, allow });
  };
  let sent = send('First');
  await answer(false);
  await sent;
  let chat = await settle(host, uuid, 1);
  assert.deepEqual([chat.turns[0].check.declined, calls.length], [true, 1]);
  sent = send('Second');
  await answer(true);
  await sent;
  chat = await settle(host, uuid, 2);
  assert.equal(chat.turns[1].check.ok, false);
  // The automatic fix asks again before its own check.
  await answer(false);
  chat = await settle(host, uuid, 3);
  assert.equal(chat.turns[2].autoFix, 1);
  assert.equal(chat.turns[2].check.declined, true);
  assert.equal(calls.length, 3);
});

test('Stop during a check keeps the finished reply', async t => {
  const { host, cmd, send } = fixture(t, async options => { fs.writeFileSync(path.join(options.cwd, 'a.txt'), 'x'); return { text: 'Changed' }; });
  await cmd('scan');
  await cmd('switch', { id: 'claude' });
  await cmd('folder');
  await cmd('edits', { uuid: host.db.active, folder: host.db.threads[0].folder, level: 'full' });
  await cmd('projectCheck', { command: 'node -e "setTimeout(()=>{},30000)"', fix: 0 });
  const uuid = host.db.active;
  const sent = send('Change');
  for (let i = 0; i < 200 && !/Running check/.test(host.jobs.get(uuid)?.status || ''); i++) await wait(25);
  await cmd('stop');
  await sent;
  const chat = await settle(host, uuid, 1);
  assert.equal(chat.failure, undefined);
  assert.equal(chat.turns[0].answer, 'Changed');
  assert.match(chat.turns[0].check.error, /Stopped/);
});

test('the fix prompt quotes the check and asks not to weaken it', () => {
  const text = projectChecks.fixPrompt({ command: 'npm test', exitCode: 1, output: 'FAIL x.test.js' });
  assert.match(text, /`npm test` failed with exit code 1[\s\S]*Do not skip, weaken or delete[\s\S]*FAIL x\.test\.js/);
  assert.match(projectChecks.fixPrompt({ command: 'npm test', timedOut: true, output: '' }), /did not finish within 10 minutes[\s\S]*\(no output\)/);
});
