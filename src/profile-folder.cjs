'use strict';
// Maxwell's own folders. From 0.63.0 the profile lives in %APPDATA%\Maxwell;
// earlier versions used %APPDATA%\RelayWorkspace. On the first start the old
// folder is moved, and a junction is left at the old path, so absolute paths
// saved in chats, branch folders and snapshot repositories, and older portable
// copies, keep working. If the move is not possible (another copy is open or a
// file is in use), Maxwell keeps using the old folder and tries again next time.
const fs = require('node:fs');
const path = require('node:path');

const MARK = 'relay-v1.bin';
const NEW = 'Maxwell', OLD = 'RelayWorkspace';

function profileDir(appData, fsx = fs) {
  const target = path.join(appData, NEW), old = path.join(appData, OLD);
  const stat = p => fsx.lstatSync(p, { throwIfNoEntry: false });
  const t = stat(target), o = stat(old);
  const ours = dir => !!stat(path.join(dir, MARK));
  const legacy = o?.isDirectory() && !o.isSymbolicLink() && ours(old);
  if (t) {
    if (!legacy || ours(target)) return target;
    // An empty Maxwell folder (an interrupted start) gives way to the real profile.
    let empty = false;
    try { empty = t.isDirectory() && !t.isSymbolicLink() && fsx.readdirSync(target).length === 0; } catch { /* unreadable */ }
    if (!empty) return old;
    try { fsx.rmdirSync(target); } catch { return old; }
  } else if (!legacy) return target;
  try { fsx.renameSync(old, target); } catch { return old; }
  try { fsx.symlinkSync(target, old, 'junction'); } catch {
    // Without the junction, saved absolute paths would break. Put it back.
    try { fsx.renameSync(target, old); return old; } catch { return target; }
  }
  return target;
}

// Projects and Create downloads: an existing Gambit-named folder is the user's
// own and stays where it is (chats refer to it, and Documents is often synced).
// A new install uses the Maxwell name.
function userFolder(parent, kind, fsx = fs) {
  const names = { projects: ['Maxwell Projects', 'Gambit Projects'], downloads: ['Maxwell', 'Gambit'] }[kind];
  if (!names) throw Error('Unknown folder ' + kind);
  const [now, before] = names.map(name => path.join(parent, name));
  return !fsx.lstatSync(now, { throwIfNoEntry: false }) && fsx.lstatSync(before, { throwIfNoEntry: false })?.isDirectory() ? before : now;
}

module.exports = { profileDir, userFolder, MARK };
