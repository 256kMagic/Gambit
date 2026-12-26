'use strict';

// Read-only snapshots. Session files can contain private conversations. Never
// return raw records, filenames, model-supplied strings or filesystem errors.
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const HOUR = 3_600_000;
const MAX_FILES = 8;
const CLAUDE_LOG = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}\.jsonl$/i;

async function children(dir) {
  try {
    if ((await fs.lstat(dir)).isDirectory()) {
      return await fs.readdir(dir, { withFileTypes: true });
    }
  } catch { /* A provider may be absent, inaccessible or rotating its logs. */ }
  return [];
}

async function directories(root, pattern, count) {
  return (await children(root)).filter(e => e.isDirectory() && pattern.test(e.name))
    .map(e => path.join(root, e.name)).sort().reverse().slice(0, count);
}

// A long-running Codex session can live under an older start date. Rank
// files by modification time, then rely on the event's own observation time.
async function codexFolders(home) {
  const result = [];
  for (const year of await directories(path.join(home, 'sessions'), /^\d{4}$/, 2)) {
    for (const month of await directories(year, /^\d{2}$/, 3)) {
      result.push(...await directories(month, /^\d{2}$/, 31));
      if (result.length >= 32) return result.slice(0, 32);
    }
  }
  return result;
}

async function recentFiles(dirs, pattern, since) {
  const candidates = [];
  for (const dir of dirs) {
    const names = (await children(dir)).filter(e => e.isFile() && pattern.test(e.name))
      .map(e => e.name).sort().reverse();
    for (const name of names.slice(0, 512 - candidates.length)) {
      candidates.push(path.join(dir, name));
    }
    if (candidates.length >= 512) break;
  }
  const recent = [];
  for (let i = 0; i < candidates.length; i += 24) {
    await Promise.all(candidates.slice(i, i + 24).map(async file => {
      const stat = await fs.lstat(file).catch(() => null);
      if (stat?.isFile() && stat.mtimeMs >= since) recent.push({ file, time: stat.mtimeMs });
    }));
  }
  return recent.sort((a, b) => b.time - a.time).slice(0, MAX_FILES);
}

async function scanTail(file, bytes, marker, visit) {
  let fd;
  try {
    fd = await fs.open(file, 'r');
    const { size } = await fd.stat();
    const start = Math.max(0, size - bytes);
    const buffer = Buffer.alloc(size - start);
    const { bytesRead } = await fd.read(buffer, 0, buffer.length, start);
    const lines = buffer.toString('utf8', 0, bytesRead).split('\n');
    // A bounded read may begin in the middle of a JSON record.
    for (let i = start ? 1 : 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line.includes(marker)) continue;
      let record;
      try { record = JSON.parse(line); } catch { continue; }
      if (typeof record?.timestamp === 'string') visit(record, Date.parse(record.timestamp));
    }
  } catch { /* The next poll can try a locked or partially written log again. */ }
  finally { if (fd) await fd.close().catch(() => {}); }
}

function quotaWindow(window, now) {
  const { used_percent: usedPercent, window_minutes: mins, resets_at: reset } = window || {};
  if (!Number.isFinite(usedPercent) || usedPercent < 0 || usedPercent > 100 ||
      !Number.isInteger(mins) || mins < 1 || mins > 366 * 1440 ||
      !Number.isSafeInteger(reset) || reset * 1000 <= now ||
      reset * 1000 > now + mins * 60_000 + 60_000) return null;
  const label = mins % 1440 === 0 ? `${mins / 1440}d`
    : mins % 60 === 0 ? `${mins / 60}h` : `${mins}m`;
  return { label, usedPercent, resetsAt: reset * 1000 };
}

async function codexMeter(home, now) {
  const files = await recentFiles(await codexFolders(home), /^rollout-.+\.jsonl$/, now - HOUR);
  let latest;
  for (const { file } of files) {
    await scanTail(file, 256 * 1024, '"token_count"', (event, observedAt) => {
      if (event.type !== 'event_msg' || event.payload?.type !== 'token_count' ||
          !(observedAt > now - HOUR && observedAt <= now) || observedAt < latest?.observedAt) return;
      const limits = event.payload.rate_limits;
      if (!limits || (limits.limit_id != null && limits.limit_id !== 'codex')) return;
      const windows = [limits.primary, limits.secondary].map(w => quotaWindow(w, now)).filter(Boolean);
      latest = { source: 'Codex session log', observedAt, windows,
        detail: 'Last reported Codex limits on this PC. Snapshot expires after 1 hour.' };
    });
  }
  return latest?.windows.length ? latest : null;
}

async function claudeMeter(home, now) {
  const since = now - 5 * HOUR;
  const dirs = await directories(path.join(home, 'projects'), /./, 64);
  const files = await recentFiles(dirs, CLAUDE_LOG, since);
  const messages = new Map();
  let observedAt = 0;
  for (const { file } of files) {
    await scanTail(file, 512 * 1024, '"output_tokens"', (event, time) => {
      if (event.type !== 'assistant' || !(time > since && time <= now)) return;
      const id = event.message?.id;
      const count = event.message?.usage?.output_tokens;
      if (typeof id !== 'string' || !id || id.length > 256 ||
          !Number.isSafeInteger(count) || count <= 0 || count > 10_000_000) return;
      // A streamed assistant message can be repeated for each content block.
      messages.set(id, Math.max(messages.get(id) || 0, count));
      observedAt = Math.max(observedAt, time);
    });
  }
  if (!messages.size) return null;
  const output = [...messages.values()].reduce((a, b) => a + b, 0);
  return { source: 'Claude Code logs', observedAt, windows: [],
    detail: `${output.toLocaleString('en-US')} output tokens sampled on this PC in 5h. Plan quota unknown.` };
}

async function localMeter(home, meter, now) {
  if (!path.isAbsolute(home) || /^[\\/]{2}/.test(home)) return null;
  if (!(await fs.lstat(home)).isDirectory()) return null;
  return meter(home, now);
}

async function readMeters({
  codexHome = process.env.CODEX_HOME || path.join(os.homedir(), '.codex'),
  claudeHome = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'),
  now = Date.now(),
} = {}) {
  const [codex, claude] = await Promise.all([
    localMeter(codexHome, codexMeter, now).catch(() => null),
    localMeter(claudeHome, claudeMeter, now).catch(() => null),
  ]);
  return { ...(codex && { codex }), ...(claude && { claude }) };
}

// OpenCode (0.90): its own totals from `opencode stats --json`, today and the last 7 days,
// including use outside Maxwell. --standalone runs a private server that exits afterwards,
// so Maxwell never leaves OpenCode's background service running. No prompt is sent.
const { execFile } = require('node:child_process');
function opencodeStats(exe, days, run = execFile) {
  return new Promise(resolve => run(exe, ['stats', '--standalone', '--days', String(days), '--cost', '--json'],
    { shell: false, windowsHide: true, timeout: 20000, maxBuffer: 2 * 1024 * 1024, cwd: os.tmpdir() },
    (error, stdout) => { if (error) return resolve(null); try { resolve(JSON.parse(String(stdout))); } catch { resolve(null); } }));
}
function opencodeLine(stats) {
  const t = stats?.tokens, n = v => Number.isSafeInteger(v) && v >= 0 ? v : 0;
  if (!t || typeof t !== 'object') return null;
  const tokens = n(t.input) + n(t.output) + n(t.reasoning) + n(t.cache?.read) + n(t.cache?.write);
  const sessions = n(stats.sessions), cost = Number.isFinite(stats.cost) && stats.cost >= 0 ? stats.cost : 0;
  return tokens.toLocaleString('en-US') + ' tokens in ' + sessions + (sessions === 1 ? ' session' : ' sessions') + (cost ? ', $' + cost.toFixed(2) : '');
}
async function opencodeMeter(exe, { now = Date.now(), run } = {}) {
  if (typeof exe !== 'string' || !path.isAbsolute(exe)) return null;
  const [today, week] = await Promise.all([opencodeStats(exe, 0, run), opencodeStats(exe, 7, run)]);
  const a = opencodeLine(today), b = opencodeLine(week);
  if (!a && !b) return null;
  return { source: 'OpenCode stats', observedAt: now, windows: [],
    detail: [a && 'Today ' + a, b && 'last 7 days ' + b].filter(Boolean).join(' · ') + ', as OpenCode counts it on this PC (including use outside Maxwell).' };
}

module.exports = { readMeters, opencodeMeter, opencodeLine };
