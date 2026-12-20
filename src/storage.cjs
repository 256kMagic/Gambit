'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const UUID_RE = /^[a-f0-9-]{36}$/i;

function check(ok, message = 'Invalid profile data.') {
  if (!ok) throw Error(message);
}

// Windows scanners can briefly lock a profile. Retry only the individual
// filesystem operation, never the action recorded in the profile.
function profileIO(run) {
  for (let attempt = 0; ; attempt++) {
    try { return run(); }
    catch (error) {
      if (process.platform !== 'win32' || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code) || attempt >= 5) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5 * 2 ** attempt);
    }
  }
}

class ProfileStore {
  constructor({ dir, profile, vault }) {
    this.dir = dir;
    this.profile = profile || path.join(dir, 'relay-v1.bin');
    this.threadsDir = path.join(dir, 'threads');
    this.vault = vault;
    this.threadBodies = new Map();
  }

  threadPath(uuid) {
    check(typeof uuid === 'string' && UUID_RE.test(uuid), 'Invalid conversation identifier.');
    return path.join(this.threadsDir, uuid + '.bin');
  }

  hasExternalBody(t) {
    return !!(t.turns?.length || t.files?.length || t.notes);
  }

  serializeBody(t) {
    return JSON.stringify({
      turns: Array.isArray(t.turns) ? t.turns : [],
      files: Array.isArray(t.files) ? t.files : [],
      notes: typeof t.notes === 'string' ? t.notes : ''
    });
  }

  safeUnlink(file) {
    try {
      if (profileIO(() => fs.lstatSync(file, { throwIfNoEntry: false })))
        profileIO(() => fs.unlinkSync(file));
    } catch { /* Never mask a primary error during temporary file cleanup. */ }
  }

  writeAtomic(file, bytes, keepBackup = false) {
    const tmp = file + '.tmp-' + randomUUID();
    try {
      profileIO(() => fs.writeFileSync(tmp, bytes, { flag: 'wx', flush: true, mode: 0o600 }));
      if (keepBackup) {
        try {
          const info = profileIO(() => fs.lstatSync(file, { throwIfNoEntry: false }));
          if (info?.isFile()) {
            const bakTmp = file + '.bak.tmp-' + randomUUID();
            try {
              profileIO(() => fs.copyFileSync(file, bakTmp, fs.constants.COPYFILE_EXCL));
              profileIO(() => fs.renameSync(bakTmp, file + '.bak'));
            } finally {
              this.safeUnlink(bakTmp);
            }
          }
        } catch { /* A failed thread backup must not block saving the updated thread. */ }
      }
      profileIO(() => fs.renameSync(tmp, file));
    } finally {
      this.safeUnlink(tmp);
    }
  }

  readThreadBody(uuid, { allowMissing = false, salvage = false } = {}) {
    const primary = this.threadPath(uuid);
    const candidates = [primary, primary + '.bak'];
    let lastError = null;
    for (const file of candidates) {
      const info = profileIO(() => fs.lstatSync(file, { throwIfNoEntry: false }));
      if (!info) continue;
      check(info.isFile(), 'Expected a regular file for conversation ' + path.basename(file) + '.');
      const bytes = profileIO(() => fs.readFileSync(file));
      try {
        const raw = this.vault.decryptString(bytes);
        const parsed = JSON.parse(raw);
        check(parsed && typeof parsed === 'object' && Array.isArray(parsed.turns) &&
          Array.isArray(parsed.files) && typeof parsed.notes === 'string', 'Invalid conversation record.');
        return { body: parsed, raw: file === primary ? raw : null, salvaged: false, damaged: '' };
      } catch (error) {
        lastError = error;
      }
    }
    if (allowMissing && !lastError) {
      return { body: { turns: [], files: [], notes: '' }, raw: null, salvaged: false, damaged: '' };
    }
    if (salvage) {
      let damaged = '';
      try {
        const info = profileIO(() => fs.lstatSync(primary, { throwIfNoEntry: false }));
        if (info?.isFile()) {
          const copy = primary + '.damaged-' + Date.now();
          profileIO(() => fs.copyFileSync(primary, copy, fs.constants.COPYFILE_EXCL));
          damaged = path.basename(copy);
        }
      } catch { /* Best-effort preservation of the damaged thread file. */ }
      return { body: { turns: [], files: [], notes: '' }, raw: null, salvaged: true, damaged };
    }
    throw Object.assign(lastError || Error('Missing conversation file for ' + uuid + '.'), { threadError: true });
  }

  hydrate(raw, options = {}) {
    if (![1, 2].includes(raw?.schema) || !Array.isArray(raw.threads)) return { salvaged: [] };
    const loadedBodies = new Map();
    const salvaged = [];
    for (const t of raw.threads) {
      if (t && typeof t === 'object' && t.external === true) {
        const { body, raw: rawJson, salvaged: wasSalvaged, damaged } = this.readThreadBody(t.uuid, options);
        t.turns = body.turns;
        t.files = body.files;
        t.notes = body.notes;
        delete t.external;
        if (wasSalvaged) {
          t.failure ||= 'This conversation file was damaged and could not be read. A copy was preserved in the threads folder.';
          salvaged.push({ uuid: t.uuid, damaged });
        } else if (rawJson !== null) {
          loadedBodies.set(t.uuid, rawJson);
        }
      } else if (t && typeof t === 'object') {
        if (!Array.isArray(t.turns)) t.turns = [];
        if (!Array.isArray(t.files)) t.files = [];
        if (typeof t.notes !== 'string') t.notes = '';
      }
    }
    this.threadBodies = loadedBodies;
    return { salvaged };
  }

  rotate(backups) {
    try {
      const tmp = this.profile + '.tmp-' + randomUUID();
      try {
        // A failed copy must leave every prior backup generation intact.
        profileIO(() => fs.copyFileSync(this.profile, tmp, fs.constants.COPYFILE_EXCL));
        for (let n = backups.length - 1; n > 0; n--) {
          const previous = backups[n - 1];
          if (profileIO(() => fs.lstatSync(previous, { throwIfNoEntry: false })))
            profileIO(() => fs.renameSync(previous, backups[n]));
        }
        profileIO(() => fs.renameSync(tmp, backups[0]));
      } finally {
        this.safeUnlink(tmp);
      }
    } catch { /* A failed backup must not block opening a readable profile. */ }
  }

  load(restore) {
    const backups = [1, 2, 3].map(n => this.profile + '.bak' + n);
    let failure, damaged = '', profileThreadError = false;
    for (const file of [this.profile, ...backups]) {
      // Only a genuinely absent file or unreadable contents justify trying
      // an older generation. A failed stat or read must leave all files alone.
      const info = profileIO(() => fs.lstatSync(file, { throwIfNoEntry: false }));
      if (!info) continue;
      check(info.isFile(), 'Expected a regular file for ' + path.basename(file) + '.');
      const bytes = profileIO(() => fs.readFileSync(file));
      let db;
      try {
        const raw = JSON.parse(this.vault.decryptString(bytes));
        this.hydrate(raw, { allowMissing: file !== this.profile, salvage: false });
        db = restore(raw);
      } catch (error) {
        if (error.newer) throw error;
        if (file === this.profile) {
          if (error.threadError) profileThreadError = true;
          damaged = this.profile + '.damaged-' + Date.now();
        }
        failure ??= error;
        continue;
      }
      if (file === this.profile) {
        this.rotate(backups);
        return { db, recovered: null };
      }
      // Keep the original in place until save() can atomically replace it.
      if (damaged) profileIO(() => fs.copyFileSync(this.profile, damaged, fs.constants.COPYFILE_EXCL));
      return { db, recovered: { backup: path.basename(file), damaged: path.basename(damaged) } };
    }
    // If the main profile index itself is intact and no older backup could supply
    // the missing/corrupt external thread body, salvage the remaining conversations
    // instead of refusing to open the entire profile.
    if (profileThreadError) {
      const bytes = profileIO(() => fs.readFileSync(this.profile));
      const raw = JSON.parse(this.vault.decryptString(bytes));
      const { salvaged } = this.hydrate(raw, { allowMissing: true, salvage: true });
      const db = restore(raw);
      this.rotate(backups);
      return {
        db,
        recovered: {
          backup: 'partial thread recovery',
          damaged: salvaged.map(s => s.damaged).filter(Boolean).join(', ')
        }
      };
    }
    if (failure) throw damaged ? failure : Error('The Nyquest Maxwell profile is missing and no backup could be read.');
    this.threadBodies = new Map();
    return null;
  }

  cleanup(activeExternal) {
    for (const uuid of [...this.threadBodies.keys()]) {
      if (!activeExternal.has(uuid)) this.threadBodies.delete(uuid);
    }
    const dirInfo = profileIO(() => fs.lstatSync(this.threadsDir, { throwIfNoEntry: false }));
    if (!dirInfo?.isDirectory()) return;
    for (const entry of fs.readdirSync(this.threadsDir, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const match = /^([a-f0-9-]{36})\.bin(?:\.bak)?$/i.exec(entry.name);
      if (match && !activeExternal.has(match[1])) {
        try { profileIO(() => fs.unlinkSync(path.join(this.threadsDir, entry.name))); } catch { /* Best-effort cleanup */ }
      }
    }
  }

  save(db, { indexOnly = false } = {}) {
    db.schema = 2;
    const staged = [];
    const activeExternal = new Set();
    const indexThreads = db.threads.map(t => {
      const external = indexOnly ? this.threadBodies.has(t.uuid) : this.hasExternalBody(t);
      if (!external) return t;
      activeExternal.add(t.uuid);
      if (!indexOnly) {
        const bodyJson = this.serializeBody(t);
        if (this.threadBodies.get(t.uuid) !== bodyJson) {
          staged.push({
            uuid: t.uuid,
            file: this.threadPath(t.uuid),
            bodyJson,
            bytes: this.vault.encryptString(bodyJson)
          });
        }
      }
      const stub = { ...t, turns: [], files: [], notes: '', external: true };
      return stub;
    });
    const indexBytes = this.vault.encryptString(JSON.stringify({ ...db, schema: 2, threads: indexThreads }));
    const written = [];
    try {
      if (staged.length) {
        fs.mkdirSync(this.threadsDir, { recursive: true });
        check(fs.lstatSync(this.threadsDir).isDirectory(), 'Expected a regular threads directory.');
        for (const item of staged) {
          const existed = !!profileIO(() => fs.lstatSync(item.file, { throwIfNoEntry: false }))?.isFile();
          this.writeAtomic(item.file, item.bytes, true);
          written.push({ item, existed });
        }
      }
      this.writeAtomic(this.profile, indexBytes, false);
    } catch (error) {
      // Roll back staged thread writes if the index commit did not succeed.
      for (const { item, existed } of written.reverse()) {
        try {
          if (existed) {
            const bak = item.file + '.bak';
            if (profileIO(() => fs.lstatSync(bak, { throwIfNoEntry: false }))?.isFile()) {
              profileIO(() => fs.copyFileSync(bak, item.file));
            }
          } else {
            this.safeUnlink(item.file);
          }
        } catch { /* Best-effort rollback; preserve original error. */ }
      }
      throw error;
    }
    for (const item of staged) this.threadBodies.set(item.uuid, item.bodyJson);
    if (!indexOnly) this.cleanup(activeExternal);
  }
}

module.exports = { ProfileStore, profileIO };
