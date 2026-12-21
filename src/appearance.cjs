'use strict';
const path = require('node:path');
const fs = require('node:fs');
const colors = Object.freeze({ ink:'#152137', plum:'#302343', sage:'#f7fbf6', sand:'#fff8eb', light:'#fffdf9', dark:'#202024' });
const themeId = id => typeof id === 'string' && Object.hasOwn(colors,id);
const resolveTheme = (id, dark) => id === 'system' ? (dark ? 'dark' : 'light') : themeId(id) ? id : 'ink';
function syncShortcut(shell, link, exe, mode) {
  if (!themeId(mode) || !fs.existsSync(link)) return false;
  const normalize = file => path.resolve(file).toLowerCase();
  const location = id => path.join(path.dirname(exe),'marks',id+'.ico');
  const target = location(mode);
  if (!fs.existsSync(target)) return false;
  const info = shell.readShortcutLink(link);
  if (normalize(info.target)!==normalize(exe)) return false;
  if (info.icon) {
    const oldIcon=normalize(info.icon);
    if (oldIcon===normalize(target)) return true;
    if (![exe,...Object.keys(colors).map(location)].some(file=>normalize(file)===oldIcon)) return false;
  }
  return shell.writeShortcutLink(link,'update',{icon:target,iconIndex:0});
}
function appearance(win, theme, show, {app, nativeTheme, nativeImage, shell}) {
  let current;
  function preview(mode) {
    if (!themeId(mode)) throw Error('Unknown theme.');
    if (mode===current || win.isDestroyed()) return;
    win.setBackgroundColor(colors[mode]);
    const icon=nativeImage.createFromPath(path.join(__dirname,'marks',mode+'.png'));
    if(!icon.isEmpty())win.setIcon(icon);
    current=mode;
  }
  function save(next) {
    theme=next;
    const mode=resolveTheme(theme,nativeTheme.shouldUseDarkColors);
    preview(mode);
    if (show && app.isPackaged && process.platform==='win32') {
      // Only synchronize Maxwell's own shortcut. A user-customized icon is left alone.
      // From 0.63.0 the shortcut is Maxwell.lnk; older installs may still have Nyquest Maxwell.lnk or Gambit.lnk.
      for (const name of ['Maxwell.lnk','Nyquest Maxwell.lnk','Gambit.lnk']) {
        try {syncShortcut(shell,path.join(app.getPath('desktop'),name),process.execPath, mode);}
        catch { /* The desktop may be redirected or read-only, or the shortcut is missing. */ }
      }
    }
  }
  const changed = () => { if (theme==='system') save(theme); };
  nativeTheme.on('updated', changed);
  win.once('closed',()=>nativeTheme.off('updated',changed));
  save(theme);
  return { save, preview };
}
module.exports = { colors, resolveTheme, syncShortcut, appearance };
