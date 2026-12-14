'use strict';

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { fileURLToPath, pathToFileURL } = require('node:url');
const { localFiles: { plainPath, readPlain } } = require('./vendor-extensions.cjs');

// Read only known indexes. Never follow a folder, workspace file, chat or
// arbitrary reference found inside an index. The caller validates candidates.
function folderPath(value) {
  if (typeof value !== 'string' || value.length > 32767) return;
  if (/^file:\/\//i.test(value)) {
    try {
      const url = new URL(value);
      if (url.hostname || url.search || url.hash) return;
      value = fileURLToPath(url);
    } catch { return; }
  }
  if (!path.isAbsolute(value) || /^[\\/]{2}|[\x00-\x1f]|\.code-workspace$/i.test(value)) return;
  if (process.platform === 'win32' && !/^[A-Za-z]:[\\/]/.test(value)) return;
  return value;
}

function timestamp(value, fallback) {
  const n = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(n) || n <= 0) return Math.trunc(fallback);
  return Math.trunc(typeof value === 'number' && n < 1e11 ? n * 1000 : n);
}

async function discoverExtras({home=os.homedir(),env=process.env,ids=['antigravity','nyquest']}={}) {
  const rows = [], issues = new Set();
  async function scan(id) {
    const partial = () => issues.add(id);
    async function attempt(read) {
      try { await read(); } catch { partial(); }
    }
    function add(candidate, updated) {
      const folder = folderPath(candidate);
      if (!folder) return;
      if (rows.length >= 8192) return partial();
      rows.push({id,folder,updated:Math.trunc(updated)});
    }
    async function index(root, parts, visit, text=false) {
      await attempt(async () => {
        const data = await readPlain(root,parts,text ? 32768 : 4*1024*1024);
        if (data === undefined) return;
        const {mtimeMs} = await fs.lstat(path.join(root,...parts));
        visit(text ? data.trim() : JSON.parse(data),mtimeMs);
      });
    }
    async function entries(root,parts,visit) {
      await attempt(async () => {
        const dir = await plainPath(root,parts,false);
        if (!dir) return;
        let count = 0;
        for await (const entry of await fs.opendir(dir)) {
          if (++count > 512) return partial();
          if (entry.isSymbolicLink()) { partial(); continue; }
          await visit(entry);
        }
      });
    }
    async function database(root,parts,visit) {
      await attempt(async () => {
        const file = await plainPath(root,parts,true,512*1024*1024);
        if (!file) return;
        // Immutable mode prevents SQLite creating locks or sidecar files in a
        // provider profile. A pending WAL may contain newer, unmerged records.
        for (const suffix of ['-wal','-journal']) {
          const sidecar = await fs.lstat(file+suffix).catch(e => {
            if (e.code !== 'ENOENT') throw e;
          });
          if (sidecar?.size) partial();
        }
        const {mtimeMs} = await fs.lstat(file);
        const { DatabaseSync } = require('node:sqlite');
        const db = new DatabaseSync(pathToFileURL(file).href+'?mode=ro&immutable=1',
          {readOnly:true,allowExtension:false});
        try {
          db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON');
          visit(db,mtimeMs);
        } finally { db.close(); }
      });
    }

    // Gemini maps absolute project roots to short names. Some registries
    // store folder records instead. Never treat a display label as a path.
    function registry(data,mtime) {
      const projects = data.projects ?? data.workspaces ?? data;
      if (!projects || typeof projects !== 'object') return partial();
      for (const [key,item] of Object.entries(projects)) {
        const location = folderPath(key) || (typeof item === 'string' ? item :
          item?.folder ?? item?.path ?? item?.root ?? item?.folderUri);
        add(location,timestamp(item?.updatedAt ?? item?.updated,mtime));
      }
    }
    if (id === 'nyquest') {
      // Nyquest's context cache and session counters are not project indexes.
      for (const file of ['projects.json','workspaces.json']) await index(home,['.nyquest',file],registry);
      return;
    }

    for (const app of ['antigravity-cli','antigravity']) {
      await database(home,['.gemini',app,'conversation_summaries.db'],(db,mtime) => {
        // Never select titles, previews, summaries or full-text search tables.
        const records = db.prepare('SELECT substr(workspace_uris,1,65537) AS uris, last_modified_time AS updated '+
          'FROM conversation_summaries ORDER BY rowid DESC LIMIT 2049');
        let count = 0;
        for (const {uris,updated} of records.iterate()) {
          if (++count > 2048) return partial();
          if (!uris) continue;
          if (uris.length > 65536) { partial(); continue; }
          try {
            const locations = JSON.parse(uris);
            if (!Array.isArray(locations)) { partial(); continue; }
            for (const uri of locations) add(uri,timestamp(updated,mtime));
          } catch { partial(); }
        }
      });
    }
    const projectDir = ['.gemini','config','projects'];
    await entries(home,projectDir,async entry => {
      if (!entry.isFile() || !entry.name.endsWith('.json')) return;
      await index(home,[...projectDir,entry.name],(project,mtime) => {
        const group = project.projectResources;
        const resources = Array.isArray(group) ? group : group?.workspaces ?? group?.folders ?? group?.resources;
        if (!Array.isArray(resources)) return;
        for (const item of resources) {
          add(typeof item === 'string' ? item : item?.workspaceUri ?? item?.folderUri ?? item?.uri,mtime);
        }
      });
    });
    const geminiHome = env.GEMINI_CLI_HOME || home;
    await index(geminiHome,['.gemini','projects.json'],registry);
    await entries(geminiHome,['.gemini','tmp'],async entry => {
      if (entry.isDirectory()) await index(geminiHome,['.gemini','tmp',entry.name,'.project_root'],add,true);
    });

    // Antigravity's VS Code based Windows IDE records both folder descriptors
    // and a recent list. Ignore recent files, remote URIs and workspace files.
    const roaming = env.APPDATA || path.join(home,'AppData','Roaming');
    for (const app of ['Antigravity','Antigravity IDE']) {
      const storage = [app,'User','globalStorage'];
      const workspaces = [app,'User','workspaceStorage'];
      await entries(roaming,workspaces,async entry => {
        if (entry.isDirectory()) await index(roaming,[...workspaces,entry.name,'workspace.json'],
          (data,mtime) => add(data.folder ?? data.folderUri,mtime));
      });
      function recent(items,mtime) {
        if (Array.isArray(items)) for (const item of items) add(item?.folderUri ?? item?.folder,mtime);
      }
      await index(roaming,[...storage,'storage.json'],(data,mtime) => {
        recent(data.backupWorkspaces?.folders,mtime);
        recent(data.openedPathsList?.workspaces3,mtime);
        recent(data.windowsState?.openedWindows,mtime);
        recent([data.windowsState?.lastActiveWindow],mtime);
      });
      await database(roaming,[...storage,'state.vscdb'],(db,mtime) => {
        const value = db.prepare('SELECT substr(value,1,4194305) AS data FROM ItemTable WHERE key=? LIMIT 1')
          .get('history.recentlyOpenedPathsList')?.data;
        if (value == null) return;
        if (value.length > 4194304) return partial();
        recent(JSON.parse(typeof value === 'string' ? value : Buffer.from(value).toString('utf8')).entries,mtime);
      });
    }
  }
  for (const id of ['antigravity','nyquest']) if (ids.includes(id)) await scan(id);
  return {rows,issues:[...issues]};
}

module.exports = { discoverExtras };
