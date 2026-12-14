'use strict';

// Main-process discovery only. These are candidate paths from the providers'
// own indexes. The project library checks existence and trust before use.
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const MiB = 1024 * 1024;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const array = value => Array.isArray(value) ? value : [];
const local = value => typeof value === 'string' && path.isAbsolute(value) &&
  !/^[\\/]{2}/.test(value) && (process.platform !== 'win32' || /^[a-z]:[\\/]/i.test(value));

function timestamp(value) {
  if (typeof value === 'string' && /^\d{4}-\d\d-\d\d/.test(value)) value = Date.parse(value);
  return Number.isFinite(value) && value > 0 && value <= 8640000000000000 ? Math.trunc(value) : 0;
}

function source(id, rows, issues) {
  const incomplete = () => issues.add(id);
  let budget = 64 * MiB;
  function add(folder, updated) {
    if (typeof folder !== 'string' || folder.length > 32768 || /[\0\r\n]/.test(folder)) return;
    // Codex stores Windows thread directories in extended-length form.
    folder = folder.replace(/^\\\\\?\\(?=[a-z]:\\)/i, '');
    if (local(folder)) rows.push({id, folder, updated:timestamp(updated)});
  }
  async function read(file, directory, consume) {
    if (!local(file)) return incomplete();
    try {
      const stat = await fs.lstat(file);
      if ((directory ? !stat.isDirectory() : !stat.isFile()) ||
          path.relative(file, await fs.realpath(file)) !== '') return incomplete();
      return await consume(stat);
    } catch (e) {
      // A provider, old config file, or optional index may simply be absent.
      // Never propagate JSON, SQLite or path diagnostics to the renderer.
      if (e.code !== 'ENOENT') incomplete();
    }
  }
  async function json(file, limit = 2 * MiB) {
    return read(file, false, async stat => {
      if (stat.size > limit || stat.size > budget) return incomplete();
      budget -= stat.size;
      const data = JSON.parse((await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
      if (!object(data)) return incomplete();
      return data;
    });
  }
  async function entries(dir, accept, max = 2048) {
    return await read(dir, true, async () => {
      const items = [];
      for await (const item of await fs.opendir(dir)) {
        if (!accept(item.name)) continue;
        if (item.isSymbolicLink()) { incomplete(); continue; }
        if (items.length === max) { incomplete(); break; }
        items.push(item);
      }
      return items;
    }) || [];
  }
  return {add, read, json, entries, incomplete};
}

function codexDatabase(s, file) {
  // An immutable URI leaves even the provider's WAL and shared-memory files
  // alone. Very recent uncheckpointed updates can also appear in global state.
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(pathToFileURL(file).href + '?mode=ro&immutable=1',
    {readOnly:true, allowExtension:false});
  try {
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY');
    const tables = new Set(db.prepare("SELECT name FROM pragma_table_list WHERE schema='main' AND type='table'")
      .all().map(row => row.name));
    const fields = table => new Set(tables.has(table) ?
      db.prepare('SELECT name FROM pragma_table_info(?)').all(table).map(row => row.name) : []);
    const roots = fields('project_roots'), projects = fields('projects'), threads = fields('threads');
    const select = sql => {
      const rows = db.prepare(sql + ' LIMIT 4097').all();
      if (rows.length > 4096) s.incomplete();
      for (const row of rows.slice(0, 4096)) s.add(row.folder, row.updated);
    };
    if (roots.has('path')) {
      const join = roots.has('project_id') && projects.has('id') && projects.has('updated_at_ms');
      select(join ? 'SELECT r.path AS folder, p.updated_at_ms AS updated FROM project_roots r ' +
        'LEFT JOIN projects p ON p.id=r.project_id ORDER BY updated DESC' :
        'SELECT path AS folder FROM project_roots');
    }
    if (threads.has('cwd')) {
      const seconds = threads.has('updated_at') ? 'updated_at * 1000' : '0';
      const updated = threads.has('updated_at_ms') ? 'coalesce(updated_at_ms, ' + seconds + ')' : seconds;
      select('SELECT cwd AS folder, max(' + updated + ') AS updated FROM threads ' +
        (threads.has('archived') ? 'WHERE archived=0 ' : '') + 'GROUP BY cwd ORDER BY updated DESC');
    }
    if (!roots.has('path') && !threads.has('cwd')) s.incomplete();
  } finally { db.close(); }
}

async function codex(s, home, env) {
  const dir = env.CODEX_HOME || path.join(home, '.codex');
  const data = await s.json(path.join(dir, '.codex-global-state.json'), 16 * MiB);
  if (data) {
    for (const project of Object.values(data['local-projects'] || {})) {
      for (const root of array(project?.rootPaths)) s.add(root, project.updatedAt ?? project.createdAt);
    }
    // Older releases index the paths directly instead of storing project IDs.
    for (const key of ['electron-saved-workspace-roots', 'active-workspace-roots', 'project-order']) {
      for (const root of array(data[key])) s.add(root);
    }
  }
  const sqlite = env.CODEX_SQLITE_HOME || dir;
  const files = await s.entries(sqlite, name => /^state_\d{1,6}\.sqlite$/.test(name), 32);
  const latest = files.sort((a,b) => b.name.localeCompare(a.name, 'en', {numeric:true}))[0];
  if (!latest) return;
  const file = path.join(sqlite, latest.name);
  await s.read(file, false, stat => {
    if (stat.size > 512 * MiB) return s.incomplete();
    codexDatabase(s, file);
  });
}

async function claudeCode(s, home, env) {
  const dir = env.CLAUDE_CONFIG_DIR || path.join(home, '.claude');
  const configFiles = [path.join(dir, '.claude.json'), path.join(dir, 'config.json')];
  if (!env.CLAUDE_CONFIG_DIR) configFiles.unshift(path.join(home, '.claude.json'));
  for (const file of configFiles) {
    const config = await s.json(file, 16 * MiB);
    if (!object(config?.projects)) continue;
    for (const [folder, project] of Object.entries(config.projects)) {
      s.add(folder, project?.updatedAt ?? project?.lastActivityAt);
    }
  }
  const sessions = path.join(dir, 'sessions');
  for (const item of await s.entries(sessions, name => /^\d+\.json$/.test(name))) {
    const data = await s.json(path.join(sessions, item.name));
    if (data) s.add(data.cwd, data.updatedAt ?? data.startedAt);
  }
  // The encoded directory names are lossy. Never guess paths from their
  // hyphens, or fall back to parsing individual conversation JSONL files.
  const projects = path.join(dir, 'projects');
  for (const item of await s.entries(projects, () => true)) {
    if (!item.isDirectory()) continue;
    const index = await s.json(path.join(projects, item.name, 'sessions-index.json'), 8 * MiB);
    if (!index) continue;
    const recent = new Map();
    if (index.originalPath) recent.set(index.originalPath, 0);
    for (const entry of array(index.entries)) {
      const folder = entry?.projectPath || index.originalPath;
      const updated = timestamp(entry?.modified ?? entry?.fileMtime ?? entry?.created);
      recent.set(folder, Math.max(updated, recent.get(folder) || 0));
    }
    for (const [folder, updated] of recent) s.add(folder, updated);
  }
}

async function claudeDesktop(s, home, env) {
  const localData = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const profiles = new Set([
    path.join(env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'Claude'),
    path.join(localData, 'Packages', 'Claude_pzs8sxrjxfjjc', 'LocalCache', 'Roaming', 'Claude')
  ]);
  if (process.platform === 'darwin') profiles.add(path.join(home, 'Library', 'Application Support', 'Claude'));
  // MSIX and desktop sandbox environments can redirect the AppData variables.
  for (const base of new Set([localData, path.join(home, 'AppData', 'Local')])) {
    const root = path.join(base, 'Claude-Data');
    for (const item of await s.entries(root, name => /^[\w-]{1,96}$/.test(name), 32)) {
      if (item.isDirectory()) profiles.add(path.join(root, item.name));
    }
  }
  let remaining = 2048;
  async function scan(dir, depth) {
    // Desktop uses <account>/<organization>/local_<uuid>.json. Only open
    // sidecar metadata. Session payload directories are never traversed.
    const files = await s.entries(dir, name => /^local_[\w-]{1,96}\.json$/.test(name) ||
      (depth < 2 && /^[\w-]{1,96}$/.test(name)));
    for (const item of files) {
      if (--remaining < 0) return s.incomplete();
      const file = path.join(dir, item.name);
      if (item.isDirectory() && depth < 2 && !item.name.startsWith('local_')) {
        await scan(file, depth + 1);
      } else if (item.isFile() && item.name.endsWith('.json')) {
        const data = await s.json(file);
        if (!data) continue;
        const updated = data.lastActivityAt ?? data.lastFocusedAt ?? data.updatedAt ?? data.createdAt;
        const folders = [data.originCwd, data.cwd || data.folderPlace?.cwd,
          ...array(data.userSelectedFolders), ...array(data.workspaceFolders)];
        for (const entry of new Set(folders)) {
          const folder = typeof entry === 'string' ? entry : entry?.path;
          if (folder && !/[\\/]scratch-workspaces[\\/]/i.test(folder)) s.add(folder, updated);
        }
      }
    }
  }
  for (const profile of profiles) {
    for (const name of ['claude-code-sessions', 'local-agent-mode-sessions']) {
      await scan(path.join(profile, name), 0);
    }
  }
}

async function discoverLocal({home = os.homedir(), env = process.env, ids = ['codex','claude']} = {}) {
  const rows = [], issues = new Set();
  // A caller supplying just an alternate home should never read this user's
  // actual Desktop or CLI profile via the inherited environment.
  if (home !== os.homedir() && env === process.env) env = {};
  for (const id of ['codex','claude']) {
    if (!ids.includes(id)) continue;
    const s = source(id, rows, issues);
    for (const discover of id === 'codex' ? [codex] : [claudeCode, claudeDesktop]) {
      try { await discover(s, home, env); } catch { s.incomplete(); }
    }
  }
  return {rows, issues:[...issues]};
}

module.exports = { discoverLocal };
