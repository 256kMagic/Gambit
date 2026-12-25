'use strict';
// Bring everything into Maxwell (0.83): finding each assistant's history,
// skipping Maxwell's own and temporary sessions, trimming, running again,
// continuing the original session, and putting shortcuts away and back.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const gather = require('../src/gather.cjs');
const { Host } = require('../src/host.cjs');
const { initial, restore } = require('../src/core.cjs');

const CLAUDE = '0b6a3c9e-1f2d-4e5a-8b7c-9d0e1f2a3b4c', MAXWELL = '1b6a3c9e-1f2d-4e5a-8b7c-9d0e1f2a3b4c', TEMPS = '2b6a3c9e-1f2d-4e5a-8b7c-9d0e1f2a3b4c';
const CODEX = '01a006be-97d5-7fa2-b9e0-d55fbe63599d', CODEX_SUB = '01a006be-97d5-7fa2-b9e0-d55fbe63599e';
const GROK = '01a2957c-6ab5-7392-a455-d8c86aa7b08b';
const AGY = '7404fb7c-ffcb-4f38-9fb7-650c0b77858d', AGY_FILES = '8404fb7c-ffcb-4f38-9fb7-650c0b77858d', AGY_SUB = '9404fb7c-ffcb-4f38-9fb7-650c0b77858d';

test('origin names where a chat came from and which mark to show', () => {
  assert.equal(gather.origin({ id: 'codex', turns: [] }), null);
  assert.deepEqual(gather.origin({ id: 'claude', gathered: { source: 'Claude Code' } }), { source: 'Claude Code', mark: 'claude' });
  assert.deepEqual(gather.origin({ id: 'antigravity', gathered: { source: 'Antigravity' } }), { source: 'Antigravity', mark: 'antigravity' });
  const web = gather.SOURCES.web;
  assert.deepEqual(gather.origin({ id: 'codex', gathered: { source: web }, turns: [{ id: 'openai', answer: 'hi' }] }), { source: 'ChatGPT', mark: 'chatgpt' });
  assert.deepEqual(gather.origin({ id: 'antigravity', gathered: { source: web }, turns: [{ id: 'gemini', answer: 'hi' }] }), { source: 'Gemini', mark: 'gemini' });
  assert.deepEqual(gather.origin({ id: 'codex', gathered: { source: web }, turns: [{ id: 'codex', answer: 'hi' }] }), { source: 'Web export', mark: 'codex' });
  assert.equal(gather.origin({ id: 'codex', gathered: { source: 42 } }), null);
});

const jsonl = rows => rows.map(r => JSON.stringify(r)).join('\n') + '\n';
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };

// A small stored ZIP, as the web exports come.
function zip(entries) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, text] of Object.entries(entries)) {
    const data = Buffer.from(text), n = Buffer.from(name), crc = zlib.crc32(data);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(n.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(local, n, data); centrals.push(central, n); offset += 30 + n.length + data.length;
  }
  const dir = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(centrals.length / 2, 8); end.writeUInt16LE(centrals.length / 2, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

function claudeRows(cwd, id, pairs) {
  return pairs.flatMap(([q, a], i) => [
    { type: 'user', message: { role: 'user', content: q }, cwd, sessionId: id, timestamp: new Date(Date.UTC(2026, 11, 1, 10, i)).toISOString() },
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: a }] }, cwd, sessionId: id, timestamp: new Date(Date.UTC(2026, 11, 1, 10, i, 30)).toISOString() }]);
}

// A home folder with every assistant's history in its real layout.
function fixture(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'maxwell-gather-test-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const home = path.join(root, 'home'), alpha = path.join(root, 'work', 'alpha'), beta = path.join(root, 'work', 'beta');
  const temp = path.join(root, 'temp'), scratch = path.join(temp, 'probe'), maxwellRoot = path.join(home, 'Documents', 'Maxwell');
  for (const d of [alpha, beta, scratch]) fs.mkdirSync(d, { recursive: true });
  const claudeDir = path.join(home, '.claude', 'projects', 'C--work-alpha');
  write(path.join(claudeDir, CLAUDE + '.jsonl'), jsonl(claudeRows(alpha, CLAUDE, [['Plan the alpha release', 'Here is the plan.'], ['Add a test', 'Test added.']])));
  write(path.join(claudeDir, MAXWELL + '.jsonl'), jsonl(claudeRows(alpha, MAXWELL, [['Maxwell access for this reply: you can read files.\n\nHi', 'Hello']])));
  write(path.join(claudeDir, TEMPS + '.jsonl'), jsonl(claudeRows(scratch, TEMPS, [['Probe', 'Ok']])));
  write(path.join(claudeDir, CLAUDE, 'subagents', 'agent-1.jsonl'), jsonl(claudeRows(alpha, CLAUDE, [['Inner', 'Inner answer']])));
  const day = path.join(home, '.codex', 'sessions', '2026', '12', '01');
  write(path.join(day, 'rollout-2026-12-01T10-00-00-' + CODEX + '.jsonl'), jsonl([
    { timestamp: '2026-12-01T10:00:00Z', type: 'session_meta', payload: { id: CODEX, cwd: beta, originator: 'Codex Desktop', source: 'vscode' } },
    { timestamp: '2026-12-01T10:00:01Z', type: 'event_msg', payload: { type: 'user_message', message: 'Fix the beta build' } },
    { timestamp: '2026-12-01T10:00:02Z', type: 'event_msg', payload: { type: 'agent_message', message: 'Fixed the build.' } }]));
  write(path.join(day, 'rollout-2026-12-01T10-05-00-' + CODEX_SUB + '.jsonl'), jsonl([
    { timestamp: '2026-12-01T10:05:00Z', type: 'session_meta', payload: { id: CODEX_SUB, cwd: beta, source: { subagent: { thread_spawn: {} } } } }]));
  write(path.join(home, '.grok', 'sessions', encodeURIComponent(alpha), GROK, 'chat_history.jsonl'), jsonl([
    { type: 'system', content: 'You are Grok.' },
    { type: 'user', prompt_index: 0, content: [{ type: 'text', text: '<user_query>\nWrite the docs\n</user_query>' }] },
    { type: 'assistant', content: 'Docs written.' }]));
  // Antigravity: summaries and searchable text in one database, artifacts in brain/<id>.
  const agy = path.join(home, '.gemini', 'antigravity');
  fs.mkdirSync(agy, { recursive: true });
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(path.join(agy, 'conversation_summaries.db'));
  db.exec("create table conversation_summaries (conversation_id text, title text, preview text, step_count integer, last_modified_time text, workspace_uris text, parent_conversation_id text default '', nesting_depth integer default 0)");
  db.exec('create table conversations_fts (conversation_id text, chunk_index integer, user_body text, agent_body text, user_step_byte_offsets blob, agent_step_byte_offsets blob)');
  const uri = require('node:url').pathToFileURL(alpha).href;
  const summary = db.prepare('insert into conversation_summaries values (?, ?, ?, ?, ?, ?, ?, ?)');
  summary.run(AGY, 'Roku Dashboard', 'Roku Dashboard', 9, '2026-12-03 10:00:00.1234567+00:00', JSON.stringify([uri]), '', 0);
  summary.run(AGY_FILES, 'Home Lab Review', 'Home Lab Review', 4, '2026-12-02 10:00:00.0000000+00:00', JSON.stringify([uri]), '', 0);
  summary.run(AGY_SUB, 'Helper', 'Helper', 2, '2026-12-02 10:00:00.0000000+00:00', JSON.stringify([uri]), AGY, 1);
  const user = 'Build the dashboard\nMake it blue', agent = '\n\nDone.\nBlue now.';
  const marks = (body, at) => Buffer.from(JSON.stringify(at.map(([step, text]) => [step, Buffer.byteLength(body.slice(0, body.indexOf(text)))])));
  db.prepare('insert into conversations_fts values (?, ?, ?, ?, ?, ?)').run(AGY, -1, '', '', Buffer.from(''), Buffer.from(''));
  db.prepare('insert into conversations_fts values (?, ?, ?, ?, ?, ?)').run(AGY, 0, user, agent,
    marks(user, [[0, 'Build'], [5, 'Make']]), Buffer.from(JSON.stringify([[1, 0], [2, 1], [3, 2], [6, Buffer.byteLength('\n\nDone.\n')]])));
  db.close();
  write(path.join(agy, 'brain', AGY, 'dashboard_plan.md'), '# Plan\nBlue tiles.');
  // Roku Dashboard also ran in the Antigravity CLI, so the CLI can continue it.
  write(path.join(home, '.gemini', 'antigravity-cli', 'conversations', AGY + '.db'), '');
  write(path.join(agy, 'brain', AGY_FILES, 'review.md'), '# Review\nAll good.');
  write(path.join(agy, 'brain', AGY_FILES, 'review.md.metadata.json'), '{}');
  // OpenCode: its sessions in opencode.db.
  fs.mkdirSync(path.join(home, '.local', 'share', 'opencode'), { recursive: true });
  const oc = new DatabaseSync(path.join(home, '.local', 'share', 'opencode', 'opencode.db'));
  oc.exec('create table session_v2 (id text, directory text, title text, parent_id text, time_updated integer, time_archived integer)');
  oc.exec('create table session_message (id text, session_id text, type text, seq integer, data text)');
  oc.exec('create table session_part (message_id text, session_id text, ordinal integer, type text, data text)');
  oc.prepare('insert into session_v2 values (?, ?, ?, ?, ?, ?)').run('ses_main', beta.replace(/\\/g, '/'), 'Refactor beta', null, 1796000000000, null);
  oc.prepare('insert into session_message values (?, ?, ?, ?, ?)').run('m1', 'ses_main', 'user', 1, JSON.stringify({ text: 'Refactor the beta module', time: { created: 1796000000000 } }));
  oc.prepare('insert into session_message values (?, ?, ?, ?, ?)').run('m2', 'ses_main', 'assistant', 2, JSON.stringify({ time: { created: 1796000001000 } }));
  oc.prepare('insert into session_part values (?, ?, ?, ?, ?)').run('m2', 'ses_main', 0, 'reasoning', JSON.stringify({ text: 'thinking' }));
  oc.prepare('insert into session_part values (?, ?, ?, ?, ?)').run('m2', 'ses_main', 1, 'text', JSON.stringify({ text: 'Refactored.' }));
  oc.close();
  // Web exports in Documents\Maxwell\Imports: a Claude export in a ZIP.
  const claudeWeb = [{ uuid: 'w1', name: 'Trip ideas', chat_messages: [
    { uuid: 'a', sender: 'human', text: 'Ideas for a trip?', created_at: '2026-11-01T10:00:00Z' },
    { uuid: 'b', sender: 'assistant', text: 'Try the coast.', created_at: '2026-11-01T10:00:05Z' }] }];
  write(path.join(maxwellRoot, 'Imports', 'claude-export.zip'), zip({ 'conversations.json': JSON.stringify(claudeWeb), 'users.json': '[]' }));
  return { root, home, alpha, beta, temp, maxwellRoot, claudeFile: path.join(claudeDir, CLAUDE + '.jsonl') };
}

const scanOf = (f, db) => gather.scan({ db, home: f.home, env: {}, temp: f.temp, maxwellRoot: f.maxwellRoot, desktop: path.join(f.home, 'Desktop'), reg: async () => '' });

test('an Antigravity desktop-app conversation sends its transcript instead of resuming', async t => {
  const f = fixture(t);
  fs.rmSync(path.join(f.home, '.gemini', 'antigravity-cli'), { recursive: true, force: true });
  const plan = await scanOf(f, initial());
  assert.equal(gather.view(plan).sources.find(s => s.id === 'antigravity').resumable, 0);
  const read = await gather.read(plan, { sources: ['antigravity'] });
  const agy = read.chats.find(c => c.chat.title === 'Roku Dashboard').chat;
  assert.equal(agy.turns.length, 2);
  assert.equal(agy.native, undefined, 'the CLI cannot find desktop-app conversations');
});

test('a scan finds every assistant, skipping Maxwell, temporary and helper sessions', async t => {
  const f = fixture(t);
  const plan = await scanOf(f, initial());
  const view = gather.view(plan);
  const by = Object.fromEntries(view.sources.map(s => [s.id, s]));
  assert.deepEqual(Object.keys(by).sort(), ['antigravity', 'claude', 'codex', 'grok', 'opencode', 'web']);
  assert.equal(by.claude.chats, 1);
  assert.equal(by.claude.resumable, 1);
  assert.equal(by.antigravity.chats, 2);
  assert.equal(by.web.chats, 1);
  assert.equal(by.opencode.resumable, 0, 'OpenCode IDs are not UUIDs, so its chats are text only');
  assert.equal(plan.skipped.maxwell, 1);
  assert.equal(plan.skipped.temporary, 1);
  assert.equal(plan.skipped.subagent, 2);
  assert.equal(view.folders, 2);
});

test('reading builds chats in their folders that continue the original session', async t => {
  const f = fixture(t);
  const db = initial();
  const plan = await scanOf(f, db);
  const progress = [];
  const read = await gather.read(plan, { sources: ['claude', 'codex', 'grok', 'antigravity', 'opencode', 'web'], onProgress: (d, n) => progress.push([d, n]) });
  assert.equal(read.failedCount, 0, read.failed.join('\n'));
  assert.deepEqual(progress.at(-1), [7, 7]);
  const chats = Object.fromEntries(read.chats.map(c => [c.item.provider + ':' + c.chat.title, c.chat]));
  const claude = chats['claude:Plan the alpha release'];
  assert.equal(claude.id, 'claude');
  assert.equal(claude.folder, f.alpha);
  assert.deepEqual(claude.turns.map(x => [x.question, x.answer]), [['Plan the alpha release', 'Here is the plan.'], ['Add a test', 'Test added.']]);
  assert.deepEqual({ ...claude.native }, { provider: 'claude', session: CLAUDE, key: '', imported: true, turns: 2, at: claude.turns[1].at });
  assert.equal(chats['codex:Fix the beta build'].folder, f.beta);
  assert.equal(chats['codex:Fix the beta build'].native.session, CODEX);
  assert.equal(chats['grok:Write the docs'].turns[0].answer, 'Docs written.');
  const agy = chats['antigravity:Roku Dashboard'];
  assert.deepEqual(agy.turns.map(x => [x.question, x.answer]), [['Build the dashboard', 'Done.'], ['Make it blue', 'Blue now.']]);
  assert.deepEqual(agy.files.map(x => x.name), ['dashboard_plan.md']);
  assert.equal(agy.native.session, AGY, 'in the CLI store, so it continues the session');
  const files = chats['antigravity:Home Lab Review'];
  assert.equal(files.turns.length, 0, 'artifacts alone still make a chat');
  assert.deepEqual(files.files.map(x => [x.name, x.text]), [['review.md', '# Review\nAll good.']]);
  assert.equal(files.native, undefined);
  const oc = chats['opencode:Refactor beta'];
  assert.deepEqual(oc.turns.map(x => [x.question, x.answer]), [['Refactor the beta module', 'Refactored.']]);
  assert.equal(oc.native, undefined);
  const web = chats['web:Trip ideas'];
  assert.equal(web.id, 'claude', 'a Claude web chat continues on Claude');
  assert.equal(web.turns[0].answer, 'Try the coast.');
  assert.equal(web.folder, '');
  for (const c of read.chats) assert.ok(restore({ ...initial(), threads: [c.chat], active: c.chat.uuid }).threads[0].native?.imported === c.chat.native?.imported);
});

test('long sessions keep their recent turns and say how many stay in the original', () => {
  const turns = Array.from({ length: 100 }, (_, i) => ({ question: 'Q' + i, answer: (i === 99 ? 'x'.repeat(10_000) : 'A' + i), id: 'codex', at: i }));
  const { turns: kept, omitted } = gather.trim(turns);
  assert.equal(kept.length, gather.KEEP_TURNS);
  assert.equal(omitted, 100 - gather.KEEP_TURNS);
  assert.equal(kept.at(-1).question, 'Q99');
  assert.match(kept.at(-1).answer, /^x{6000}\n\n\[Shortened in Maxwell/);
  const huge = Array.from({ length: 30 }, (_, i) => ({ question: 'q'.repeat(4000), answer: 'a'.repeat(6000), id: 'codex', at: i }));
  const big = gather.trim(huge);
  assert.ok(big.turns.reduce((n, x) => n + x.question.length + x.answer.length, 0) <= gather.KEEP_CHARS);
  assert.equal(big.omitted + big.turns.length, 30);
});

test('running again skips what is unchanged, updates what grew, and leaves continued or deleted chats alone', async t => {
  const f = fixture(t);
  const db = initial();
  const first = await gather.read(await scanOf(f, db), { sources: ['claude', 'codex', 'web'] });
  assert.deepEqual(gather.commit(db, first.chats), { added: 3, refreshed: 0 });
  let plan = await scanOf(f, db);
  assert.deepEqual(plan.items.filter(i => ['claude', 'codex', 'web'].includes(i.provider)).map(i => [i.provider, i.size, i.updated, db.gathered[i.key]]), []);
  assert.equal(plan.skipped.unchanged, 3);
  // The Claude session grew in Claude Code: the untouched chat is updated in place.
  fs.appendFileSync(f.claudeFile, jsonl(claudeRows(f.alpha, CLAUDE, [['Ship it', 'Shipped.']])));
  plan = await scanOf(f, db);
  const grown = plan.items.find(i => i.provider === 'claude');
  const uuid = db.threads.find(c => c.native?.session === CLAUDE).uuid;
  assert.equal(grown.replace, uuid);
  const again = await gather.read(plan, { sources: ['claude'] });
  assert.deepEqual(gather.commit(db, again.chats), { added: 0, refreshed: 1 });
  const chat = db.threads.find(c => c.uuid === uuid);
  assert.equal(chat.turns.length, 3);
  assert.equal(chat.native.turns, 3);
  // Continued in Maxwell: never overwritten.
  chat.turns.push({ question: 'More', answer: 'Sure', id: 'claude', at: Date.now() });
  delete chat.native.imported;
  fs.appendFileSync(f.claudeFile, jsonl(claudeRows(f.alpha, CLAUDE, [['Later', 'Ok.']])));
  plan = await scanOf(f, db);
  assert.equal(plan.items.find(i => i.provider === 'claude'), undefined);
  assert.equal(plan.skipped.continued, 1);
  // Deleted in Maxwell: not brought back.
  db.threads = db.threads.filter(c => c.native?.session !== CODEX);
  plan = await scanOf(f, db);
  assert.equal(plan.items.find(i => i.provider === 'codex'), undefined);
  assert.equal(plan.skipped.removed, 1);
  // A session Maxwell already holds is not imported twice.
  const known = initial();
  known.threads[0].native = { provider: 'codex', session: CODEX, key: 'k', turns: 1, at: 1 };
  assert.equal((await scanOf(f, known)).items.find(i => i.provider === 'codex'), undefined);
});

function makeHost(t, runCli) {
  const tmp = fs.mkdtempDisposableSync(path.join(__dirname, 'gambit-gather-'));
  t.after(() => tmp.remove());
  const vault = { isEncryptionAvailable: () => true,
    encryptString: s => Buffer.from(s).reverse(), decryptString: b => Buffer.from(b).reverse().toString('utf8') };
  return new Host({
    dir: tmp.path, vault, dialog: { directory: async () => tmp.path },
    cli: { discover: async () => ({ codex: { available: true }, claude: { available: true }, antigravity: { available: true } }), runCli },
    api: { checkApi: async () => ({ models: [] }), runApi: async () => ({ text: '' }) },
    readMeters: async () => ({}), push: () => {}
  });
}

test('a brought-in chat continues its CLI session with only the new message, then works as usual', async t => {
  const f = fixture(t);
  const calls = [];
  const host = makeHost(t, async req => { calls.push(req); return { text: 'Answer ' + calls.length, session: CLAUDE }; });
  await host.command('scan');
  host.gatherPlan = await scanOf(f, host.db);
  const pushed = [];
  host.push = (name, value) => pushed.push([name, value]);
  const result = await host.gatherImport({ sources: ['claude'] });
  assert.equal(result.added, 1);
  assert.equal(host.gatherPlan, null);
  assert.ok(pushed.some(([n]) => n === 'refresh'));
  const chat = host.db.threads.find(c => c.native?.session === CLAUDE);
  await host.command('open', { uuid: chat.uuid });
  const p = await host.command('preview', { text: 'Next step' });
  assert.equal(p.native.resume, CLAUDE);
  await host.command('send', { text: 'Next step', signature: p.signature });
  assert.deepEqual(calls[0].session, { mode: 'resume', id: CLAUDE });
  assert.equal(calls[0].prompt.trim().endsWith('Next step'), true);
  assert.doesNotMatch(calls[0].prompt, /Plan the alpha release/);
  assert.equal(chat.native.imported, undefined, 'after a reply the session is tracked as usual');
  assert.equal(chat.turns.length, 3);
  await assert.rejects(host.gatherImport({ sources: ['claude'] }), /Scan again/);
  host.gatherPlan = await scanOf(f, host.db);
  await assert.rejects(host.gatherImport({ sources: ['nope'] }), /Choose what to bring in/);
  await assert.rejects(host.gatherImport({ sources: ['claude'], days: 7 }), /how far back/);
});

test('shortcuts go to a backup and come back, startup entries too; Maxwell and shared ones stay', async t => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'maxwell-shortcuts-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const home = path.join(root, 'home'), appdata = path.join(home, 'AppData', 'Roaming'), desktop = path.join(home, 'Desktop');
  const programs = path.join(appdata, 'Microsoft', 'Windows', 'Start Menu', 'Programs');
  const env = { APPDATA: appdata, LOCALAPPDATA: path.join(home, 'AppData', 'Local'), PUBLIC: path.join(root, 'Public'), ProgramData: path.join(root, 'ProgramData') };
  for (const file of [path.join(desktop, 'Antigravity.lnk'), path.join(desktop, 'Maxwell.lnk'), path.join(desktop, 'Notes.lnk'), path.join(programs, 'ChatGPT.lnk'),
    path.join(programs, 'Startup', 'Claude.lnk'), path.join(env.PUBLIC, 'Desktop', 'Grok.lnk')]) write(file, 'lnk');
  fs.mkdirSync(path.join(env.LOCALAPPDATA, 'Packages', 'Claude_pzs8sxrjxfjjc'), { recursive: true });
  const calls = [];
  const reg = async args => {
    calls.push(args);
    return args[0] === 'query' ? '\r\nHKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Run\r\n    Claude    REG_SZ    C:\\Apps\\Claude.exe --startup\r\n    Maxwell    REG_SZ    C:\\Maxwell.exe\r\n    OneDrive    REG_SZ    C:\\OneDrive.exe\r\n' : '';
  };
  const found = await gather.shortcuts({ home, env, desktop, reg });
  assert.deepEqual(found.user.map(s => s.area + ':' + s.name).sort(), ['desktop:Antigravity', 'start:ChatGPT', 'startup:Claude']);
  assert.deepEqual(found.shared.map(s => s.name), ['Grok']);
  assert.deepEqual(found.run.map(r => r.name), ['Claude']);
  assert.deepEqual(found.store, ['Claude']);
  const backup = path.join(root, 'backup');
  const away = await gather.putAway(found, backup, { reg });
  assert.deepEqual([away.moved, away.removed, away.failed], [3, 1, []]);
  assert.ok(!fs.existsSync(path.join(desktop, 'Antigravity.lnk')));
  assert.ok(fs.existsSync(path.join(desktop, 'Maxwell.lnk')) && fs.existsSync(path.join(env.PUBLIC, 'Desktop', 'Grok.lnk')));
  assert.deepEqual(calls.at(-1), ['delete', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', '/v', 'Claude', '/f']);
  const back = await gather.restore(backup, { reg });
  assert.deepEqual(back, { back: 4, failed: [] });
  assert.ok(fs.existsSync(path.join(desktop, 'Antigravity.lnk')) && fs.existsSync(path.join(programs, 'Startup', 'Claude.lnk')));
  assert.deepEqual(calls.at(-1), ['add', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', '/v', 'Claude', '/t', 'REG_SZ', '/d', 'C:\\Apps\\Claude.exe --startup', '/f']);
  assert.deepEqual(await gather.restore(backup, { reg }), { back: 0, failed: [] }, 'restoring twice changes nothing');
});

// 0.86 · Clean up: chats whose original is gone or archived, offered for deletion.
test('Clean up lists chats whose original is gone or archived, only for histories that were read, and never web exports', async t => {
  const f = fixture(t);
  const db = initial();
  const all = ['claude', 'codex', 'grok', 'antigravity', 'opencode', 'web'];
  gather.commit(db, (await gather.read(await scanOf(f, db), { sources: all })).chats);
  let plan = await scanOf(f, db);
  assert.deepEqual(plan.cleanup, [], 'nothing is stale right after bringing in');
  // Deleted in Claude Code; archived in Codex (moved to archived_sessions) and in OpenCode.
  fs.rmSync(f.claudeFile);
  const codexFile = fs.readdirSync(path.join(f.home, '.codex', 'sessions', '2026', '12', '01')).find(n => n.includes(CODEX));
  fs.mkdirSync(path.join(f.home, '.codex', 'archived_sessions'), { recursive: true });
  fs.renameSync(path.join(f.home, '.codex', 'sessions', '2026', '12', '01', codexFile), path.join(f.home, '.codex', 'archived_sessions', codexFile));
  const { DatabaseSync } = require('node:sqlite');
  const oc = new DatabaseSync(path.join(f.home, '.local', 'share', 'opencode', 'opencode.db'));
  oc.prepare('update session_v2 set time_archived = 1 where id = ?').run('ses_main');
  oc.close();
  // Grok's whole history folder is gone (not readable), and the web export was moved away.
  fs.rmSync(path.join(f.home, '.grok'), { recursive: true, force: true });
  fs.rmSync(path.join(f.maxwellRoot, 'Imports'), { recursive: true, force: true });
  // The Claude chat was continued in Maxwell.
  const claude = db.threads.find(c => c.native?.session === CLAUDE);
  claude.turns.push({ question: 'More', answer: 'Sure', id: 'claude', at: Date.now() });
  plan = await scanOf(f, db);
  const by = Object.fromEntries(plan.cleanup.map(c => [c.source, c]));
  assert.deepEqual(Object.keys(by).sort(), ['Claude Code', 'Codex', 'OpenCode']);
  assert.deepEqual([by['Claude Code'].reason, by['Claude Code'].continued], ['gone', true]);
  assert.deepEqual([by.Codex.reason, by.Codex.continued], ['archived', false]);
  assert.equal(by.OpenCode.reason, 'archived');
  assert.equal(plan.cleanup.at(-1).source, 'Claude Code', 'continued chats come last');
  assert.deepEqual(plan.unread, ['Grok Build'], 'an unreadable history is never taken as deleted');
  assert.deepEqual(gather.view(plan).cleanup.map(c => Object.keys(c).sort().join()), Array(3).fill('continued,reason,source,title,updated,uuid'));
  assert.equal(plan.items.find(i => i.provider === 'codex' || i.provider === 'opencode'), undefined, 'archived sessions are not brought in again');
  // Delete two; one offered chat is running and stays; unknown IDs are ignored.
  const result = gather.clean(db, plan, [by.Codex.uuid, by.OpenCode.uuid, by['Claude Code'].uuid, 'not-offered'], { busy: uuid => uuid === by['Claude Code'].uuid });
  assert.equal(result.removed, 2);
  assert.match(result.kept[0], /running/);
  assert.ok(!db.threads.some(c => c.uuid === by.Codex.uuid || c.uuid === by.OpenCode.uuid));
  assert.ok(db.threads.some(c => c.uuid === db.active));
  assert.deepEqual(plan.cleanup.map(c => c.source), ['Claude Code']);
  plan = await scanOf(f, db);
  assert.equal(plan.cleanup.some(c => c.source === 'Codex'), false, 'deleted chats are not offered again');
  assert.equal(plan.skipped.removed + plan.skipped.archived >= 1, true);
});

test('a new archived session is left out, and Clean up through the host saves and needs a scan', async t => {
  const f = fixture(t);
  const day = path.join(f.home, '.codex', 'sessions', '2026', '12', '01');
  const archive = path.join(f.home, '.codex', 'archived_sessions');
  fs.mkdirSync(archive, { recursive: true });
  for (const n of fs.readdirSync(day).filter(n => n.includes(CODEX))) fs.renameSync(path.join(day, n), path.join(archive, n));
  const host = makeHost(t, async () => ({ text: 'ok' }));
  await host.command('scan');
  host.gatherPlan = await scanOf(f, host.db);
  assert.equal(host.gatherPlan.items.some(i => i.provider === 'codex'), false);
  assert.equal(host.gatherPlan.skipped.archived, 1);
  await host.gatherImport({ sources: ['claude'] });
  fs.rmSync(f.claudeFile);
  assert.throws(() => host.gatherCleanup({ uuids: ['x'] }), /Scan again/);
  host.gatherPlan = await scanOf(f, host.db);
  const [gone] = host.gatherPlan.cleanup;
  assert.equal(gone.reason, 'gone');
  assert.throws(() => host.gatherCleanup({ uuids: [] }), /Choose the chats/);
  host.db.active = gone.uuid;
  const r = host.gatherCleanup({ uuids: [gone.uuid] });
  assert.equal(r.removed, 1);
  assert.deepEqual(r.view.cleanup, []);
  assert.notEqual(host.db.active, gone.uuid);
  assert.ok(host.db.gathered['claude:' + CLAUDE], 'the record stays, so it is never brought back');
});

// 0.87 · Desktop sync: Maxwell shows what the Claude, Codex and Antigravity apps show.
const D_SHOWN = '3b6a3c9e-1f2d-4e5a-8b7c-9d0e1f2a3b4c', D_GONE = '4b6a3c9e-1f2d-4e5a-8b7c-9d0e1f2a3b4c', D_ARCH = '5b6a3c9e-1f2d-4e5a-8b7c-9d0e1f2a3b4c';
const CODEX_ZST = '01a006be-97d5-7fa2-b9e0-d55fbe63599f', AGY_GONE = 'a404fb7c-ffcb-4f38-9fb7-650c0b77858d', AGY_RUN = 'b404fb7c-ffcb-4f38-9fb7-650c0b77858d';
function desktopApps(f) {
  const claudeDir = path.join(f.home, '.claude', 'projects', 'C--work-alpha');
  for (const [id, q] of [[D_SHOWN, 'Shown question'], [D_GONE, 'Deleted question'], [D_ARCH, 'Archived question']])
    write(path.join(claudeDir, id + '.jsonl'), jsonl(claudeRows(f.alpha, id, [[q, 'Answer']]).map(r => ({ ...r, entrypoint: 'claude-desktop' }))));
  // The Claude app's records: one per session it shows; the deleted one has none.
  const store = path.join(f.home, 'AppData', 'Local', 'Claude-Data', 'claude_x', 'claude-code-sessions', 'acct', 'org');
  write(path.join(store, 'local_1.json'), JSON.stringify({ recordKind: 'ccd', sessionId: 'local_1', cliSessionId: D_SHOWN, title: 'Shown in the app' }));
  write(path.join(store, 'local_2.json'), JSON.stringify({ recordKind: 'ccd', sessionId: 'local_2', cliSessionId: D_ARCH, title: 'Archived', isArchived: true }));
  write(path.join(store, 'deleted_3'), 'deleted');
  // Codex's thread list, and a compressed archive that is not read.
  const { DatabaseSync } = require('node:sqlite');
  const st = new DatabaseSync(path.join(f.home, '.codex', 'state_5.sqlite'));
  st.exec('create table threads (id text, rollout_path text, archived integer, title text)');
  st.prepare('insert into threads values (?, ?, ?, ?)').run(CODEX, '', 0, 'Beta build fix');
  st.close();
  write(path.join(f.home, '.codex', 'archived_sessions', 'rollout-2026-11-01T10-00-00-' + CODEX_ZST + '.jsonl.zst'), 'zstd');
  // Antigravity: the app's store has a file per conversation; one summary was left behind,
  // and one CLI conversation was a Maxwell background run.
  const agy = path.join(f.home, '.gemini', 'antigravity');
  write(path.join(agy, 'conversations', AGY_FILES + '.db'), '');
  write(path.join(agy, 'conversations', AGY + '.db'), '');
  const db = new DatabaseSync(path.join(agy, 'conversation_summaries.db'));
  db.exec("alter table conversation_summaries add column source text default ''");
  const uri = require('node:url').pathToFileURL(f.alpha).href;
  db.prepare("insert into conversation_summaries values (?, ?, ?, ?, ?, ?, '', 0, '')").run(AGY_GONE, 'Old idea', 'Old idea', 3, '2026-12-01 10:00:00.0+00:00', JSON.stringify([uri]));
  db.prepare("insert into conversation_summaries values (?, ?, ?, ?, ?, ?, '', 0, 'CORTEX_TRAJECTORY_SOURCE_CLI')").run(AGY_RUN, '',
    'Maxwell chat cannot display native tool approval prompts. Limit local file access.', 3, '2026-12-01 10:00:00.0+00:00', JSON.stringify([uri]));
  db.close();
  write(path.join(f.home, '.gemini', 'antigravity-cli', 'conversations', AGY_RUN + '.db'), '');
  return { store, claudeDir };
}

test('Bring in follows the desktop apps: deleted, archived and Maxwell\'s own runs stay out', async t => {
  const f = fixture(t);
  desktopApps(f);
  const db = initial();
  const plan = await scanOf(f, db);
  const ids = plan.items.map(i => i.id);
  assert.ok(ids.includes(D_SHOWN) && ids.includes(CLAUDE), 'shown in the app, and terminal sessions, come in');
  assert.ok(!ids.includes(D_GONE) && !ids.includes(D_ARCH), 'deleted or archived in the Claude app stay out');
  assert.equal(plan.items.find(i => i.id === D_SHOWN).title, 'Shown in the app', 'the app\'s title is used');
  assert.equal(plan.items.find(i => i.id === CODEX).title, 'Beta build fix');
  assert.ok(!ids.includes(CODEX_ZST) && !ids.includes(AGY_GONE) && !ids.includes(AGY_RUN));
  assert.ok(ids.includes(AGY) && ids.includes(AGY_FILES), 'Antigravity conversations in either store come in');
  assert.equal(plan.skipped.deleted, 2);
  assert.equal(plan.skipped.archived, 1, 'compressed Codex archives are not counted');
  assert.ok(plan.skipped.maxwell >= 2);
});

test('Clean up offers chats deleted or archived in the apps, and Maxwell runs brought in before, ticked by reason', async t => {
  const f = fixture(t);
  const { store } = desktopApps(f);
  const db = initial();
  gather.commit(db, (await gather.read(await scanOf(f, db), { sources: ['claude', 'codex', 'antigravity'] })).chats);
  // An earlier version brought in a Maxwell background run.
  const run = { ...require('../src/core.cjs').thread('antigravity'), title: 'Maxwell chat cannot display…' };
  db.threads.push(run);
  db.gathered['antigravity:' + AGY_RUN] = { uuid: run.uuid, size: 3, mtime: 0, turns: 0 };
  // In the apps: the shown Claude session is deleted, Codex archives its thread,
  // and Antigravity deletes Home Lab Review.
  fs.rmSync(path.join(store, 'local_1.json'));
  const { DatabaseSync } = require('node:sqlite');
  const st = new DatabaseSync(path.join(f.home, '.codex', 'state_5.sqlite'));
  st.prepare('update threads set archived = 1 where id = ?').run(CODEX);
  st.close();
  fs.rmSync(path.join(f.home, '.gemini', 'antigravity', 'conversations', AGY_FILES + '.db'));
  let plan = await scanOf(f, db);
  const reason = Object.fromEntries(plan.cleanup.map(c => [c.key, c.reason]));
  assert.deepEqual(reason, { ['claude:' + D_SHOWN]: 'gone', ['codex:' + CODEX]: 'archived', ['antigravity:' + AGY_FILES]: 'gone', ['antigravity:' + AGY_RUN]: 'maxwell' });
  assert.deepEqual(plan.unread, []);
  // A record the app is still writing (unreadable) means no Claude session counts as deleted.
  write(path.join(store, 'local_9.json'), '{ not json');
  plan = await scanOf(f, db);
  assert.equal(plan.cleanup.some(c => c.key === 'claude:' + D_SHOWN), false);
  assert.ok(plan.items.every(i => i.id !== D_SHOWN) && plan.skipped.unchanged >= 1, 'and it is left as it is');
});

test('the Chats panel deletes several chats at once, keeping running ones and branches', async t => {
  const host = makeHost(t, async () => ({ text: 'ok' }));
  await host.command('scan');
  const { thread } = require('../src/core.cjs');
  const [a, b, c, d] = ['A', 'B', 'C', 'D'].map(title => ({ ...thread('codex'), title }));
  c.worktree = { path: 'x', branch: 'maxwell/c' };
  host.db.threads.push(a, b, c, d);
  host.db.gathered = { 'codex:x': { uuid: a.uuid, size: 1, mtime: 1, turns: 0 } };
  host.db.active = a.uuid;
  assert.throws(() => host.deleteChats({ uuids: [] }), /Choose the chats/);
  assert.throws(() => host.deleteChats({ uuids: 'x' }), /Choose the chats/);
  const r = host.deleteChats({ uuids: [a.uuid, b.uuid, c.uuid, d.uuid, 'unknown'], });
  assert.equal(r.removed, 3);
  assert.equal(r.kept.length, 1);
  assert.match(r.kept[0], /own branch/);
  assert.deepEqual(host.db.threads.filter(x => [a, b, c, d].some(y => y.uuid === x.uuid)).map(x => x.title), ['C']);
  assert.ok(host.db.threads.some(x => x.uuid === host.db.active));
  assert.ok(host.db.gathered['codex:x'], 'a brought-in chat is not brought back');
  const saved = restore(JSON.parse(JSON.stringify(host.db)));
  assert.equal(saved.threads.some(x => x.uuid === a.uuid), false);
});
