'use strict';
// Bring everything into Maxwell (0.83). One button finds the coding assistants'
// own history on this PC (Claude Code, Codex, Grok Build, Antigravity, OpenCode)
// and web exports in Documents\Maxwell\Imports, and adds each conversation as a
// Maxwell chat in its project folder. Files are only read: the other assistants
// may still be working, and their full history stays where it is. A chat keeps
// its recent turns; Claude Code, Codex, Grok Build and Antigravity chats continue
// the original session on the next send, so the assistant still has everything.
// Sessions Maxwell started itself, and ones in temporary folders, are skipped.
// Putting shortcuts away moves the other assistants' own app shortcuts and
// startup entries into a backup that Restore puts back; nothing is uninstalled.
// Clean up (0.86): a scan also lists chats it brought in earlier whose original
// is gone from the assistant's history, or archived there, for the user to
// delete from Maxwell. Only assistants whose history was read count, and web
// exports never do (removing an export file is not deleting the chat).
// Desktop sync (0.87): the Claude, Codex and Antigravity desktop apps keep their
// own list of conversations. A session the app deleted or archived is not
// brought in, and an earlier copy is offered in Clean up, so Maxwell shows what
// the apps show. Maxwell's own background runs are recognised and offered too.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const childProcess = require('node:child_process');
const { createHash, randomUUID } = require('node:crypto');
const { fileURLToPath } = require('node:url');
const { thread } = require('./core.cjs');
const { parseChats, sessionParser, conversation, claudeLine, codexLine, grokLine } = require('./import.cjs');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// What a chat keeps: Maxwell loads every chat at startup and compares them on save.
const KEEP_TURNS = 60, KEEP_CHARS = 96_000, QUESTION_CHARS = 4_000, ANSWER_CHARS = 6_000;
const HEAD = 256 * 1024, META_HEAD = 4 * 1024 * 1024;
const MAX_EXPORT = 32 * 1024 * 1024, MAX_ZIP = 512 * 1024 * 1024;
// Antigravity's artifacts (plans, walkthroughs) become file snapshots, within the attach limits.
const ARTIFACTS = 6, ARTIFACT_CHARS = 40_000;
const SHORTENED = '\n\n[Shortened in Maxwell. The full text is in the original session.]';
// Prompts Maxwell (and Gambit before it) sends to a CLI: those sessions are already Maxwell chats.
// Full access adds the cli.cjs preamble in front of the others.
const MAXWELL_PROMPT = /^\s*(?:(?:Maxwell|Gambit) access for this reply|(?:Maxwell|Gambit) chat cannot display native tool approval prompts|(?:Maxwell|Gambit) provides optional external tools for this turn|Continue the same conversation\. Answer the current request at the end\.|Use project commands and online resources only as needed for the current user request\.|Test only\. No tools or file access\.)/;
const SOURCES = { claude: 'Claude Code', codex: 'Codex', grok: 'Grok Build', antigravity: 'Antigravity', opencode: 'OpenCode', web: 'Web exports' };
// The chat continues the CLI's own session; OpenCode's IDs are not UUIDs, so it gets the text only.
const RESUMABLE = new Set(['claude', 'codex', 'grok', 'antigravity']);
// A web chat continues on the matching assistant Maxwell runs; its turns keep their origin.
const resumable = item => RESUMABLE.has(item.provider) && item.resume !== false;
const WEB_CHAT = { openai: 'codex', claude: 'claude', xai: 'grok', gemini: 'antigravity' };
const APP_NAME = /^(?:ChatGPT|Claude|Codex|Antigravity|Grok|OpenCode|Gemini)\b/i;
const NOT_OURS = /maxwell|gambit/i;
const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';

const lower = p => path.resolve(p).toLowerCase();
function inside(parent, child) {
  if (!parent || !child) return false;
  const rel = path.relative(lower(parent), lower(child));
  return rel === '' || (!!rel && !rel.startsWith('..') && !path.isAbsolute(rel));
}
const json = line => { try { const v = JSON.parse(line); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { return null; } };
const list = async dir => { try { return await fsp.readdir(dir, { withFileTypes: true }); } catch { return []; } };
const stat = async file => { try { return await fsp.stat(file); } catch { return null; } };
const isDir = dir => { try { return fs.statSync(dir).isDirectory(); } catch { return false; } };
const hash = text => createHash('sha256').update(text).digest('hex').slice(0, 32);

function places({ home = os.homedir(), env = process.env } = {}) {
  const codex = env.CODEX_HOME || path.join(home, '.codex');
  const local = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), roaming = env.APPDATA || path.join(home, 'AppData', 'Roaming');
  return {
    claude: path.join(env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), 'projects'),
    // The Claude desktop app's own list of its Claude Code sessions.
    claudeApp: [path.join(local, 'Claude-Data'), path.join(roaming, 'Claude'), path.join(local, 'Claude')],
    codex: [path.join(codex, 'sessions'), path.join(codex, 'archived_sessions')],
    codexHome: codex,
    grok: path.join(env.GROK_HOME || path.join(home, '.grok'), 'sessions'),
    antigravity: path.join(home, '.gemini', 'antigravity', 'conversation_summaries.db'),
    brain: path.join(home, '.gemini', 'antigravity', 'brain'),
    // The Antigravity CLI that Maxwell runs resumes only conversations in its own store.
    antigravityCli: path.join(home, '.gemini', 'antigravity-cli', 'conversations'),
    opencode: path.join(env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'opencode', 'opencode.db'),
    skills: { 'Claude Code': path.join(env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), 'skills'), Codex: path.join(codex, 'skills'),
      OpenCode: path.join(home, '.config', 'opencode', 'skills'), 'Grok Build': path.join(env.GROK_HOME || path.join(home, '.grok'), 'skills') },
    instructions: [path.join(env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), 'CLAUDE.md'), path.join(codex, 'AGENTS.md'),
      path.join(home, '.gemini', 'GEMINI.md'), path.join(home, '.config', 'opencode', 'AGENTS.md'), path.join(env.GROK_HOME || path.join(home, '.grok'), 'AGENTS.md')]
  };
}

// The first lines of a file; a line cut off at the end is dropped.
async function head(file, bytes = HEAD) {
  const fh = await fsp.open(file, 'r');
  try {
    const buffer = Buffer.alloc(bytes);
    const { bytesRead } = await fh.read(buffer, 0, bytes, 0);
    const lines = buffer.subarray(0, bytesRead).toString('utf8').split('\n');
    if (bytesRead === bytes) lines.pop();
    return lines;
  } finally { await fh.close(); }
}

async function walk(dir, depth, test, out = []) {
  for (const e of await list(dir)) {
    const full = path.join(dir, e.name);
    if (e.isDirectory() && depth > 0) await walk(full, depth - 1, test, out);
    else if (e.isFile() && test(e.name)) out.push(full);
  }
  return out;
}

// ---- Finding sessions: cheap, from the start of each file or the summary tables.

// The Claude desktop app keeps a local_<id>.json record for each Claude Code
// session it shows, naming the session file (cliSessionId). Deleting a session in
// the app removes its record; archiving sets isArchived. complete is false when
// a record could not be read, and then no session counts as deleted.
async function claudeDesktop(roots) {
  const dirs = [];
  for (const root of roots) {
    if (isDir(path.join(root, 'claude-code-sessions'))) dirs.push(path.join(root, 'claude-code-sessions'));
    for (const e of await list(root)) if (e.isDirectory() && isDir(path.join(root, e.name, 'claude-code-sessions'))) dirs.push(path.join(root, e.name, 'claude-code-sessions'));
  }
  const sessions = new Map(), archivedIds = new Set();
  let complete = true;
  for (const dir of dirs) {
    for (const file of await walk(dir, 3, n => /^archived-sessions\.idx$/i.test(n))) {
      try { for (const id of JSON.parse(await fsp.readFile(file, 'utf8')).archived || []) archivedIds.add(String(id)); } catch {}
    }
    for (const file of await walk(dir, 3, n => /^local_[\w-]{1,80}\.json$/i.test(n))) {
      const st = await stat(file);
      let r = null;
      if (st && st.size < 4 * 1024 * 1024) { try { r = JSON.parse(await fsp.readFile(file, 'utf8')); } catch {} }
      if (!r || typeof r !== 'object') { complete = false; continue; }
      const app = { title: typeof r.title === 'string' ? r.title.slice(0, 200) : '', archived: !!r.isArchived || archivedIds.has(String(r.sessionId)) };
      for (const id of [r.cliSessionId, r.lastAssistantCliSessionId]) if (typeof id === 'string' && UUID.test(id)) sessions.set(id.toLowerCase(), app);
    }
  }
  return { found: dirs.length > 0, complete, sessions };
}

async function scanClaude(dir, add, seen = () => {}, desktop = { found: false, sessions: new Map() }) {
  for (const project of await list(dir)) {
    if (!project.isDirectory()) continue;
    for (const f of await list(path.join(dir, project.name))) {
      const id = f.name.replace(/\.jsonl$/i, '');
      if (!f.isFile() || id === f.name || !UUID.test(id)) continue;
      const file = path.join(dir, project.name, f.name);
      seen('claude:' + id);
      const st = await stat(file);
      if (!st) continue;
      let cwd = '', first = '', entry = '';
      for (const line of await head(file)) {
        const row = json(line);
        if (!row) continue;
        if (!cwd && typeof row.cwd === 'string') cwd = row.cwd;
        if (!entry && typeof row.entrypoint === 'string') entry = row.entrypoint;
        if (!first && row.type === 'user') first = claudeLine(row)?.text || '';
        if (cwd && first && entry) break;
      }
      // Started in the Claude desktop app: it shows what the app shows. Terminal
      // and SDK sessions are not in the app's list and are kept as they are.
      const app = entry === 'claude-desktop' && desktop.found ? desktop.sessions.get(id.toLowerCase()) : null;
      if (entry === 'claude-desktop' && desktop.found && desktop.complete && !app) { add({ provider: 'claude', id, deleted: true }); continue; }
      add({ provider: 'claude', id, file, cwd, first, title: app?.title || '', updated: st.mtimeMs, size: st.size, ...(app?.archived && { archived: true }) });
    }
  }
}

// The Codex app's thread list (state_<n>.sqlite): which threads are archived, and their titles.
function codexThreads(home) {
  let file = '', best = -1;
  for (const name of (() => { try { return fs.readdirSync(home); } catch { return []; } })()) {
    const m = /^state_(\d+)\.sqlite$/i.exec(name);
    if (m && Number(m[1]) > best) { best = Number(m[1]); file = path.join(home, name); }
  }
  if (!file) return null;
  let opened = null;
  try {
    opened = openDb(file);
    const cols = new Set(opened.db.prepare('pragma table_info(threads)').all().map(c => c.name));
    if (!cols.has('id') || !cols.has('archived')) return null;
    const rows = opened.db.prepare('select id, archived' + (cols.has('title') ? ', title' : '') + ' from threads').all();
    return new Map(rows.map(r => [String(r.id).toLowerCase(), { archived: !!r.archived, title: typeof r.title === 'string' ? r.title.slice(0, 200) : '' }]));
  } catch { return null; }
  finally { try { opened?.db.close(); } catch {} opened?.done(); }
}

async function scanCodex(dirs, add, seen = () => {}, threads = null) {
  for (const dir of dirs) {
    // Codex moves an archived thread to archived_sessions, often compressed (.jsonl.zst).
    const archived = path.basename(dir).toLowerCase() === 'archived_sessions';
    for (const file of await walk(dir, 4, n => /^rollout-.*\.jsonl(?:\.zst)?$/i.test(n))) {
      // Seen by its file name too, so a session whose start cannot be read is never taken as deleted.
      const named = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl(?:\.zst)?$/i.exec(file)?.[1];
      if (named) seen('codex:' + named);
      if (/\.zst$/i.test(file)) { if (named) add({ provider: 'codex', id: named, archived: true, quiet: true }); continue; }
      const st = await stat(file);
      if (!st) continue;
      let lines = await head(file), meta = json(lines[0] || '');
      if (meta?.type !== 'session_meta') { lines = await head(file, META_HEAD); meta = json(lines[0] || ''); }
      const p = meta?.type === 'session_meta' ? meta.payload : null;
      const id = String(p?.id || p?.session_id || '');
      if (!UUID.test(id)) continue;
      if (p.source?.subagent) { add({ provider: 'codex', id, skip: 'subagent' }); continue; }
      let first = '';
      for (const line of lines) { const row = json(line); const m = row?.type === 'event_msg' && codexLine(row); if (m?.role === 'user') { first = m.text; break; } }
      const app = threads?.get(id.toLowerCase());
      add({ provider: 'codex', id, file, cwd: typeof p.cwd === 'string' ? p.cwd : '', first, title: app?.title || '', updated: st.mtimeMs, size: st.size, ...((archived || app?.archived) && { archived: true }) });
    }
  }
}

async function scanGrok(dir, add, seen = () => {}) {
  for (const folder of await list(dir)) {
    if (!folder.isDirectory()) continue;
    let cwd = '';
    try { cwd = path.normalize(decodeURIComponent(folder.name)); } catch {}
    for (const s of await list(path.join(dir, folder.name))) {
      if (!s.isDirectory() || !UUID.test(s.name)) continue;
      seen('grok:' + s.name);
      const file = path.join(dir, folder.name, s.name, 'chat_history.jsonl'), st = await stat(file);
      if (!st) continue;
      let first = '';
      for (const line of await head(file)) { const row = json(line); const m = row && grokLine(row); if (m?.role === 'user') { first = m.text; break; } }
      add({ provider: 'grok', id: s.name, file, cwd, first, updated: st.mtimeMs, size: st.size });
    }
  }
}

// Read-only in place; if the running app holds it, a copy in a temporary folder.
function openDb(file) {
  const { DatabaseSync } = require('node:sqlite');
  try { return { db: new DatabaseSync(file, { readOnly: true }), done() {} }; }
  catch {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maxwell-gather-'));
    for (const suffix of ['', '-wal']) if (fs.existsSync(file + suffix)) fs.copyFileSync(file + suffix, path.join(dir, 'copy.db' + suffix));
    return { db: new DatabaseSync(path.join(dir, 'copy.db'), { readOnly: true }), done() { fs.rmSync(dir, { recursive: true, force: true }); } };
  }
}
const sqlTime = value => {
  const ms = Date.parse(String(value || '').replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1'));
  return Number.isFinite(ms) ? ms : 0;
};

async function scanAntigravity(file, add, cliStore = '') {
  if (!fs.existsSync(file)) return;
  const { db, done } = openDb(file);
  try {
    const cols = new Set(db.prepare('pragma table_info(conversation_summaries)').all().map(c => c.name));
    const rows = db.prepare("select conversation_id id, title, last_modified_time t, workspace_uris w, step_count n, parent_conversation_id parent, nesting_depth depth, preview" +
      (cols.has('source') ? ', source' : ", '' source") + ' from conversation_summaries').all();
    // Each conversation has its own file in the app's store (conversations\<id>.db),
    // and CLI ones in the CLI's store. A summary left behind without one was deleted.
    const stores = [path.join(path.dirname(file), 'conversations'), cliStore].map(dir => {
      try { return dir && isDir(dir) ? new Set(fs.readdirSync(dir).map(n => n.toLowerCase().replace(/\.(?:db|pb)$/, ''))) : null; } catch { return null; }
    }).map(s => s && s.size ? s : null);
    for (const r of rows) {
      if (!UUID.test(String(r.id))) continue;
      if (r.parent || r.depth > 0) { add({ provider: 'antigravity', id: r.id, skip: 'subagent' }); continue; }
      const own = stores[/CLI/i.test(String(r.source || '')) ? 1 : 0];
      if (own && !stores.some(s => s?.has(String(r.id).toLowerCase()))) { add({ provider: 'antigravity', id: r.id, deleted: true }); continue; }
      let cwd = '';
      try { const uri = JSON.parse(r.w || '[]')[0]; if (typeof uri === 'string' && uri.startsWith('file:')) cwd = fileURLToPath(uri); } catch {}
      // Conversations made in the desktop app live only in its store, so the CLI
      // cannot continue them; those chats send their transcript instead (0.84.1).
      const resume = !!cliStore && fs.existsSync(path.join(cliStore, r.id + '.db'));
      add({ provider: 'antigravity', id: r.id, db: file, brain: path.join(path.dirname(file), 'brain', r.id), resume, cwd, title: String(r.title || ''), first: String(r.preview || ''), updated: sqlTime(r.t), size: Number(r.n) || 0 });
    }
  } finally { db.close(); done(); }
}

async function scanOpenCode(file, add) {
  if (!fs.existsSync(file)) return;
  const { db, done } = openDb(file);
  try {
    const rows = db.prepare('select id, directory, title, parent_id parent, time_updated t, time_archived archived from session_v2').all();
    const firstText = db.prepare("select data from session_message where session_id = ? and type = 'user' order by seq limit 1");
    for (const r of rows) {
      if (r.parent) { add({ provider: 'opencode', id: r.id, skip: 'subagent' }); continue; }
      const first = json(firstText.get(r.id)?.data || '')?.text;
      add({ provider: 'opencode', id: String(r.id), db: file, cwd: path.normalize(String(r.directory || '')), title: String(r.title || ''),
        first: typeof first === 'string' ? first : '', updated: Number(r.t) || 0, size: Number(r.t) || 0, ...(r.archived && { archived: true }) });
    }
  } finally { db.close(); done(); }
}

// Web exports: ChatGPT, Claude and Grok conversation files and Gemini's Takeout
// activity, loose or in their ZIP, in Documents\Maxwell\Imports.
const EXPORT_ENTRY = /(?:^|\/)(?:conversations\.json|prod-grok-backend\.json|Gemini Apps\/MyActivity\.json)$/i;
async function scanWeb(dir, add) {
  const files = await walk(dir, 4, n => /\.(json|jsonl|ndjson|md|txt|zip)$/i.test(n));
  for (const file of files) {
    const st = await stat(file), rel = path.relative(dir, file);
    if (!st) continue;
    const take = (text, name, label) => {
      let chats;
      try { chats = parseChats(text, name); } catch (e) { add({ provider: 'web', id: rel, skip: 'unreadable', note: label + ': ' + e.message }); return; }
      chats.forEach((c, i) => add({ provider: 'web', id: hash(label + '\0' + c.title + '\0' + (c.turns[0]?.at || 0) + '\0' + String(c.turns[0]?.question || '').slice(0, 200)),
        source: label, index: i, chat: c, cwd: '', title: c.title, first: c.turns[0]?.question || '', updated: c.turns.at(-1)?.at || st.mtimeMs, size: st.size }));
    };
    if (/\.zip$/i.test(file)) {
      if (st.size > MAX_ZIP) { add({ provider: 'web', id: rel, skip: 'too large', note: rel + ' is over 512 MB. Extract it into the Imports folder.' }); continue; }
      let zip;
      try { zip = require('./office-reader.cjs').openZip(await fsp.readFile(file)); }
      catch (e) { add({ provider: 'web', id: rel, skip: 'unreadable', note: rel + ': ' + e.message }); continue; }
      for (const name of zip.names().filter(n => EXPORT_ENTRY.test(n))) {
        try { take(zip.text(name), path.basename(name), rel + '/' + name); }
        catch (e) { add({ provider: 'web', id: rel + '/' + name, skip: 'unreadable', note: rel + '/' + name + ': ' + e.message }); }
      }
      continue;
    }
    if (st.size > MAX_EXPORT) { add({ provider: 'web', id: rel, skip: 'too large', note: rel + ' is over 32 MB.' }); continue; }
    take(await fsp.readFile(file, 'utf8'), path.basename(file), rel);
  }
}

// ---- Reading a whole session: streamed, a line at a time.

async function readLines(file, add) {
  const input = fs.createReadStream(file, { encoding: 'utf8', highWaterMark: 1 << 20 });
  const lines = readline.createInterface({ input, crlfDelay: Infinity });
  try { for await (const line of lines) add(line); } finally { lines.close(); input.destroy(); }
}

function antigravityTurns(file, id) {
  const { db, done } = openDb(file);
  try {
    const rows = db.prepare('select user_body u, agent_body a, user_step_byte_offsets uo, agent_step_byte_offsets ao from conversations_fts where conversation_id = ? and chunk_index >= 0 order by chunk_index').all(id);
    const steps = [];
    const split = (body, offsets, role) => {
      const bytes = Buffer.from(String(body || ''), 'utf8');
      let marks;
      try { marks = JSON.parse(Buffer.from(offsets || '').toString('utf8') || '[]'); } catch { return; }
      if (!Array.isArray(marks)) return;
      marks.forEach(([step, from], i) => {
        const to = i + 1 < marks.length ? marks[i + 1][1] : bytes.length;
        if (Number.isInteger(step) && Number.isInteger(from) && Number.isInteger(to) && to >= from)
          steps.push({ step, role, text: bytes.subarray(from, to).toString('utf8').trim() });
      });
    };
    for (const r of rows) { split(r.u, r.uo, 'user'); split(r.a, r.ao, 'assistant'); }
    steps.sort((x, y) => x.step - y.step || (x.role === 'user' ? -1 : 1));
    return conversation('', steps.filter(s => s.text).map(s => ({ role: s.role, text: s.text, id: 'antigravity' })))?.turns || [];
  } finally { db.close(); done(); }
}

function openCodeTurns(file, id) {
  const { db, done } = openDb(file);
  try {
    const messages = db.prepare("select id, type, data from session_message where session_id = ? and type in ('user', 'assistant') order by seq").all(id);
    const parts = db.prepare("select data from session_part where message_id = ? and type = 'text' order by ordinal");
    const out = [];
    for (const m of messages) {
      const data = json(m.data) || {};
      const text = m.type === 'user' ? String(data.text || '') : parts.all(m.id).map(p => String(json(p.data)?.text || '')).join('\n\n');
      if (text.trim()) out.push({ role: m.type, text, at: data.time?.created, id: 'opencode' });
    }
    return conversation('', out)?.turns || [];
  } finally { db.close(); done(); }
}

// The conversation's Markdown artifacts, newest first, as file snapshots.
async function artifacts(dir) {
  const files = [];
  for (const e of await list(dir)) {
    if (!e.isFile() || !/\.md$/i.test(e.name)) continue;
    const st = await stat(path.join(dir, e.name));
    if (st && st.size < 4 * 1024 * 1024) files.push({ name: e.name, file: path.join(dir, e.name), at: st.mtimeMs });
  }
  files.sort((a, b) => b.at - a.at);
  const out = [];
  let left = ARTIFACT_CHARS;
  for (const a of files.slice(0, ARTIFACTS)) {
    if (left < 500) break;
    let text = (await fsp.readFile(a.file, 'utf8')).trim();
    if (!text) continue;
    if (text.length > left) text = text.slice(0, left - SHORTENED.length) + SHORTENED;
    left -= text.length;
    out.push({ name: a.name, text, sourcePath: a.file, uuid: randomUUID(), at: Math.round(a.at) });
  }
  return out;
}

async function readTurns(item) {
  if (item.provider === 'web') return item.chat.turns;
  if (item.provider === 'antigravity') return antigravityTurns(item.db, item.id);
  if (item.provider === 'opencode') return openCodeTurns(item.db, item.id);
  const parser = sessionParser({ tolerant: true });
  await readLines(item.file, line => parser.add(line));
  return parser.result()?.turns || [];
}

function shorten(text, max) { return text.length <= max ? text : text.slice(0, max) + SHORTENED; }
// The recent turns, each shortened, within KEEP_CHARS; the rest stay in the original session.
function trim(turns) {
  const kept = turns.slice(-KEEP_TURNS).map(t => ({ ...t, question: shorten(String(t.question || ''), QUESTION_CHARS), answer: shorten(String(t.answer || ''), ANSWER_CHARS) }));
  let size = kept.reduce((n, t) => n + t.question.length + t.answer.length, 0);
  while (kept.length > 1 && size > KEEP_CHARS) { const t = kept.shift(); size -= t.question.length + t.answer.length; }
  return { turns: kept, omitted: turns.length - kept.length };
}

// ---- Scan: what would come in, with nothing changed yet.

async function scan({ db, home, env, temp = os.tmpdir(), profileDir = '', maxwellRoot = '', desktop = '', reg } = {}) {
  const where = places({ home, env });
  const base = maxwellRoot || path.join(home || os.homedir(), 'Documents', 'Maxwell');
  const known = new Set(), gathered = db.gathered && typeof db.gathered === 'object' ? db.gathered : {};
  for (const t of db.threads) if (t.native?.session) known.add(String(t.native.session).toLowerCase());
  const items = [], skipped = { maxwell: 0, temporary: 0, subagent: 0, unreadable: 0, 'too large': 0, unchanged: 0, continued: 0, removed: 0, archived: 0, deleted: 0 }, notes = [];
  const seenKeys = new Set(), seen = key => seenKeys.add(key), archivedKeys = new Set(), deletedKeys = new Set(), ownKeys = new Set();
  const add = item => {
    if (item.provider !== 'web' && item.id) seen(item.provider + ':' + item.id);
    if (item.skip) { skipped[item.skip] = (skipped[item.skip] || 0) + 1; if (item.note) notes.push(item.note); return; }
    const key = item.provider + ':' + item.id;
    const before = gathered[key], chat = before && db.threads.find(t => t.uuid === before.uuid);
    // Deleted in the assistant's desktop app: not brought in, and an earlier copy is offered in Clean up.
    if (item.deleted) { if (chat) deletedKeys.add(key); else skipped.deleted++; return; }
    if (item.provider !== 'web' && known.has(String(item.id).toLowerCase()) && !before) { skipped.maxwell++; return; }
    // Maxwell's own background runs; ones brought in by an earlier version are offered in Clean up.
    if (item.provider !== 'web' && (MAXWELL_PROMPT.test(item.first || '') || inside(path.join(base, 'Chats'), item.cwd))) {
      if (chat) ownKeys.add(key);
      skipped.maxwell++; return;
    }
    if (item.cwd && (inside(temp, item.cwd) || (profileDir && inside(profileDir, item.cwd)))) { skipped.temporary++; return; }
    // You deleted the chat Maxwell made from it: do not bring it back.
    if (before && !chat) { skipped.removed++; return; }
    // Archived in the assistant: not brought in, and an earlier copy is offered in Clean up.
    // Compressed archives are not read, so they are not counted either: most are helper threads.
    if (item.archived) { if (chat) archivedKeys.add(key); else if (!item.quiet) skipped.archived++; return; }
    if (chat) {
      // Any turn added in Maxwell means you continued it here.
      if (chat.turns.length !== before.turns) { skipped.continued++; return; }
      if (before.size === item.size && before.mtime === Math.round(item.updated)) { skipped.unchanged++; return; }
      item.replace = chat.uuid;
    }
    items.push({ ...item, key, updated: Math.round(item.updated) || Date.now() });
  };
  // Which assistants' history was read in full: only their chats can count as gone.
  const read = new Set();
  if (isDir(where.claude)) read.add('claude');
  if (where.codex.some(isDir)) read.add('codex');
  if (isDir(where.grok)) read.add('grok');
  await scanClaude(where.claude, add, seen, await claudeDesktop(where.claudeApp));
  await scanCodex(where.codex, add, seen, codexThreads(where.codexHome));
  await scanGrok(where.grok, add, seen);
  try { if (fs.existsSync(where.antigravity)) { await scanAntigravity(where.antigravity, add, where.antigravityCli); read.add('antigravity'); } } catch (e) { notes.push('Antigravity: ' + e.message); }
  try { if (fs.existsSync(where.opencode)) { await scanOpenCode(where.opencode, add); read.add('opencode'); } } catch (e) { notes.push('OpenCode: ' + e.message); }
  const imports = path.join(base, 'Imports');
  await scanWeb(imports, add);
  const skills = [];
  for (const [label, dir] of Object.entries(where.skills)) {
    const n = (await list(dir)).filter(e => e.isDirectory()).length;
    if (n) skills.push({ label, count: n, dir });
  }
  const instructions = where.instructions.filter(f => { try { return fs.statSync(f).isFile(); } catch { return false; } });
  const { cleanup, unread } = stale(db, gathered, { seen: seenKeys, read, archived: archivedKeys, deleted: deletedKeys, own: ownKeys });
  return { items, skipped, notes: notes.slice(0, 20), skills, instructions, imports, cleanup, unread, shortcuts: await shortcuts({ home, env, desktop, reg }) };
}

// Clean up (0.86): chats brought in earlier whose original is gone or archived.
// "continued" ones have turns added in Maxwell since, so they start unticked.
// 0.87: deleted in the assistant's desktop app counts as gone, and "maxwell"
// marks Maxwell's own background runs that an earlier version brought in.
function stale(db, gathered, { seen, read, archived, deleted = new Set(), own = new Set() }) {
  const cleanup = [], unread = new Set();
  for (const [key, record] of Object.entries(gathered)) {
    const provider = key.slice(0, key.indexOf(':'));
    if (!Object.hasOwn(SOURCES, provider) || provider === 'web' || !record || typeof record !== 'object') continue;
    const chat = db.threads.find(t => t.uuid === record.uuid);
    if (!chat) continue;
    const reason = own.has(key) ? 'maxwell' : archived.has(key) ? 'archived' : deleted.has(key) || !seen.has(key) ? 'gone' : '';
    if (!reason) continue;
    if (reason === 'gone' && !deleted.has(key) && !read.has(provider)) { unread.add(SOURCES[provider]); continue; }
    cleanup.push({ uuid: chat.uuid, key, title: String(chat.title || '').slice(0, 120), source: SOURCES[provider], reason,
      continued: chat.turns.length !== record.turns, updated: Number(chat.updated) || 0 });
  }
  cleanup.sort((a, b) => a.continued - b.continued || b.updated - a.updated);
  return { cleanup, unread: [...unread] };
}

// Delete the chosen Clean up chats from the profile. Their record in db.gathered
// stays, so the next scan counts them as deleted in Maxwell and never brings them back.
function clean(db, plan, uuids, { busy = () => false } = {}) {
  const offered = new Set((plan?.cleanup || []).map(c => c.uuid));
  const result = removeChats(db, uuids.filter(u => offered.has(u)), { busy });
  const gone = new Set(result.uuids);
  plan.cleanup = plan.cleanup.filter(c => !gone.has(c.uuid));
  return { removed: result.removed, kept: result.kept };
}

// Delete chats from the profile (Clean up and the Chats panel's Select, 0.87).
// A running chat, or one with its own branch, is kept and named in kept.
function removeChats(db, uuids, { busy = () => false } = {}) {
  const removed = [], kept = [];
  for (const uuid of new Set(uuids)) {
    const chat = db.threads.find(t => t.uuid === uuid);
    if (!chat) continue;
    if (busy(uuid)) { kept.push(chat.title + ' (running)'); continue; }
    if (chat.worktree) { kept.push(chat.title + ' (has its own branch: merge, keep or discard it first)'); continue; }
    removed.push(uuid);
  }
  const gone = new Set(removed);
  db.threads = db.threads.filter(t => !gone.has(t.uuid));
  if (!db.threads.length) db.threads.push(thread());
  if (gone.has(db.active) || !db.threads.some(t => t.uuid === db.active)) db.active = db.threads[0].uuid;
  return { removed: removed.length, kept, uuids: removed };
}

// What the window shows: counts per source, folders, skills and shortcuts.
function view(plan) {
  const sources = {};
  for (const it of plan.items) {
    const s = sources[it.provider] ||= { id: it.provider, label: SOURCES[it.provider], chats: 0, updates: 0, resumable: 0, newest: 0 };
    if (it.replace) s.updates++; else s.chats++;
    if (resumable(it) && it.cwd && isDir(it.cwd)) s.resumable++;
    s.newest = Math.max(s.newest, it.updated);
  }
  const folders = [...new Set(plan.items.filter(it => it.cwd && isDir(it.cwd)).map(it => path.resolve(it.cwd)))];
  return { sources: Object.values(sources), folders: folders.length, folderList: folders.slice(0, 40), skipped: plan.skipped, notes: plan.notes,
    skills: plan.skills, instructions: plan.instructions, imports: plan.imports, shortcuts: plan.shortcuts,
    cleanup: (plan.cleanup || []).map(({ uuid, title, source, reason, continued, updated }) => ({ uuid, title, source, reason, continued, updated })), unread: plan.unread || [] };
}

function chatFor(item, turns, omitted, now, files = [], fallback = 'codex') {
  const id = item.provider === 'web' ? WEB_CHAT[turns.find(t => t.answer)?.id || turns[0]?.id] || fallback : item.provider;
  const c = thread(id);
  for (const t of turns) if (item.provider !== 'web') t.id = id;
  c.title = String(item.title || turns[0]?.question || '').replace(/\s+/g, ' ').trim().slice(0, 100) || 'Imported chat';
  c.turns = turns;
  c.files = files;
  c.updated = item.updated || now;
  if (item.cwd && isDir(item.cwd)) c.folder = path.resolve(item.cwd);
  if (resumable(item) && UUID.test(item.id) && c.folder && turns.at(-1)?.at)
    c.native = { provider: id, session: item.id, key: '', imported: true, turns: turns.length, at: turns.at(-1).at };
  c.gathered = { source: SOURCES[item.provider], session: item.provider === 'web' ? item.source : item.id, omitted, at: now };
  return c;
}

// Read the chosen sessions and build their chats. Nothing in the profile changes here.
async function read(plan, { sources, since = 0, onProgress = () => {}, now = Date.now(), fallback = 'codex' } = {}) {
  const chosen = plan.items.filter(it => sources.includes(it.provider) && it.updated >= since);
  const chats = [], failed = [];
  let empty = 0, done = 0;
  for (const item of chosen) {
    try {
      const all = await readTurns(item);
      for (const t of all) t.at = Number.isFinite(t.at) ? t.at : item.updated;
      const files = item.brain ? await artifacts(item.brain) : [];
      if (!all.length && !files.length || all.length && item.provider !== 'web' && MAXWELL_PROMPT.test(all[0].question)) empty++;
      else {
        const { turns, omitted } = trim(all);
        chats.push({ item, chat: chatFor(item, turns, omitted, now, files, fallback) });
      }
    } catch (e) { failed.push(SOURCES[item.provider] + ' ' + String(item.id).slice(0, 40) + ': ' + String(e.message).slice(0, 120)); }
    if (++done % 10 === 0 || done === chosen.length) onProgress(done, chosen.length);
    if (done % 25 === 0) await new Promise(r => setImmediate(r));
  }
  return { chats, empty, failed: failed.slice(0, 20), failedCount: failed.length };
}

// Add the chats to the profile: new ones after your chats, a refreshed one in place.
function commit(db, chats) {
  db.gathered = db.gathered && typeof db.gathered === 'object' && !Array.isArray(db.gathered) ? db.gathered : {};
  let added = 0, refreshed = 0;
  for (const { item, chat } of chats) {
    const at = item.replace ? db.threads.findIndex(t => t.uuid === item.replace) : -1;
    // Only a chat still exactly as imported is refreshed; one you continued is left alone.
    if (item.replace && (at < 0 || db.threads[at].turns.length !== db.gathered[item.key]?.turns)) continue;
    if (at >= 0) { chat.uuid = item.replace; chat.starred = db.threads[at].starred; db.threads[at] = chat; refreshed++; }
    else { db.threads.push(chat); added++; }
    db.gathered[item.key] = { uuid: chat.uuid, size: item.size, mtime: item.updated, turns: chat.turns.length };
  }
  return { added, refreshed };
}

// Where a chat came from, for the chat list (0.84): the source Bring everything in
// recorded, and for a web export the site its replies came from. Null when made in Maxwell.
const WEB_ORIGIN = { openai: ['ChatGPT', 'chatgpt'], claude: ['Claude web', 'claude'], xai: ['Grok web', 'grok'], gemini: ['Gemini', 'gemini'] };
const CLI_MARK = { 'Claude Code': 'claude', Codex: 'codex', 'Grok Build': 'grok', Antigravity: 'antigravity', OpenCode: 'opencode' };
function origin(chat) {
  const g = chat.gathered;
  if (!g || typeof g.source !== 'string') return null;
  if (g.source === SOURCES.web) {
    const turn = chat.turns?.find(t => t.answer && WEB_ORIGIN[t.id]) || chat.turns?.find(t => WEB_ORIGIN[t.id]);
    const w = turn && WEB_ORIGIN[turn.id];
    return w ? { source: w[0], mark: w[1] } : { source: 'Web export', mark: chat.id };
  }
  return { source: g.source, mark: CLI_MARK[g.source] || chat.id };
}

// ---- Shortcuts: the other assistants' own app shortcuts and startup entries.

function regRun(args) {
  return new Promise((resolve, reject) => childProcess.execFile('reg.exe', args, { windowsHide: true, encoding: 'utf8', timeout: 15_000 },
    (error, stdout, stderr) => error ? reject(Object.assign(Error(String(stderr || error.message).trim().split('\n')[0]), { code: error.code })) : resolve(stdout)));
}

function shortcutDirs({ home = os.homedir(), env = process.env, desktop = '' } = {}) {
  const appdata = env.APPDATA || path.join(home, 'AppData', 'Roaming');
  return {
    user: [['desktop', desktop || path.join(home, 'Desktop')], ['start', path.join(appdata, 'Microsoft', 'Windows', 'Start Menu', 'Programs')]],
    shared: [['desktop', path.join(env.PUBLIC || 'C:\\Users\\Public', 'Desktop')], ['start', path.join(env.ProgramData || 'C:\\ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs')]]
  };
}

async function shortcuts({ home, env = process.env, desktop, reg = regRun } = {}) {
  const dirs = shortcutDirs({ home, env, desktop });
  const match = name => APP_NAME.test(name) && !NOT_OURS.test(name);
  const found = async ([area, dir]) => (await walk(dir, area === 'start' ? 3 : 0, n => /\.lnk$/i.test(n) && match(n)))
    .map(file => ({ kind: 'lnk', area: /\\Startup\\/i.test(file) ? 'startup' : area, path: file, name: path.basename(file, '.lnk') }));
  const user = (await Promise.all(dirs.user.map(found))).flat();
  const shared = (await Promise.all(dirs.shared.map(found))).flat();
  const run = [];
  if (process.platform === 'win32' || reg !== regRun) {
    let out = '';
    try { out = await reg(['query', RUN_KEY]); } catch {}
    for (const m of out.matchAll(/^ {4}(\S.*?) {4}(REG_SZ|REG_EXPAND_SZ) {4}(.*?)\r?$/gm)) {
      const [, name, type, value] = m;
      if ((match(name) || /chatgpt|claude|codex|antigravity|grok|opencode|gemini/i.test(value)) && !NOT_OURS.test(name + value)) run.push({ kind: 'run', name, type, value: value.trim() });
    }
  }
  // Microsoft Store apps have no shortcut file; Windows Settings unpins or uninstalls them.
  const packages = path.join((env.LOCALAPPDATA || path.join(home || os.homedir(), 'AppData', 'Local')), 'Packages');
  const store = (await list(packages)).filter(e => e.isDirectory() && /^(?:Claude_|OpenAI\.|Google\.Gemini)/i.test(e.name))
    .map(e => /^Claude_/i.test(e.name) ? 'Claude' : /^OpenAI\./i.test(e.name) ? 'ChatGPT' : 'Gemini');
  return { user, shared: shared.map(s => ({ ...s, shared: true })), run, store: [...new Set(store)] };
}

// Move each shortcut into the backup and remove each startup entry, remembering
// how to put it back. A shortcut that cannot move is left and reported.
async function putAway(found, backupRoot, { reg = regRun, now = Date.now() } = {}) {
  const dir = path.join(backupRoot, new Date(now).toISOString().replace(/[:.]/g, '-'));
  fs.mkdirSync(dir, { recursive: true });
  const done = [], failed = [];
  for (const [i, s] of found.user.entries()) {
    const to = path.join(dir, i + '-' + path.basename(s.path));
    try { await fsp.rename(s.path, to); done.push({ kind: 'lnk', from: s.path, to, name: s.name }); }
    catch (e) {
      try { await fsp.copyFile(s.path, to); await fsp.unlink(s.path); done.push({ kind: 'lnk', from: s.path, to, name: s.name }); }
      catch { failed.push(s.name + ': ' + e.code); }
    }
  }
  for (const r of found.run) {
    try { await reg(['delete', RUN_KEY, '/v', r.name, '/f']); done.push(r); }
    catch (e) { failed.push(r.name + ': ' + e.message); }
  }
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ at: now, items: done }, null, 2));
  return { moved: done.filter(d => d.kind === 'lnk').length, removed: done.filter(d => d.kind === 'run').length, failed, dir };
}

// Put back everything from the backups not yet restored. A shortcut whose place is taken is left in the backup.
async function restore(backupRoot, { reg = regRun } = {}) {
  let back = 0;
  const failed = [];
  for (const e of await list(backupRoot)) {
    const file = path.join(backupRoot, e.name, 'manifest.json');
    let m;
    try { m = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { continue; }
    if (m.restored) continue;
    const left = [];
    for (const it of m.items || []) {
      try {
        if (it.kind === 'lnk') {
          if (fs.existsSync(it.from)) throw Error('a shortcut is already there');
          fs.mkdirSync(path.dirname(it.from), { recursive: true });
          await fsp.rename(it.to, it.from);
        } else if (it.kind === 'run') await reg(['add', RUN_KEY, '/v', it.name, '/t', it.type === 'REG_EXPAND_SZ' ? 'REG_EXPAND_SZ' : 'REG_SZ', '/d', it.value, '/f']);
        back++;
      } catch (err) { left.push(it); failed.push(it.name + ': ' + err.message); }
    }
    fs.writeFileSync(file, JSON.stringify({ ...m, items: left, restored: !left.length }, null, 2));
  }
  return { back, failed };
}

module.exports = { scan, view, read, commit, stale, clean, removeChats, trim, origin, shortcuts, putAway, restore, places, SOURCES, MAXWELL_PROMPT, KEEP_TURNS, KEEP_CHARS };
