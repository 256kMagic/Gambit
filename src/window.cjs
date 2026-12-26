'use strict';
const { BrowserWindow, ipcMain, clipboard, dialog, app, Menu } = require('electron');
const { appearance, colors, resolveTheme } = require('./appearance.cjs');
const fs = require('node:fs');
const path = require('node:path');
const { openDesktop, webLink } = require('./desktop.cjs');
const { attachTextMenu, rewriteItems, showMenu, showCopyMenu, applySpelling } = require('./context-menu.cjs');
function nativeDialogs(win) {
  async function pick(properties, filters, defaultPath) {
    const d = await dialog.showOpenDialog(win,{ properties, filters, defaultPath });
    return d.canceled ? [] : d.filePaths;
  }
  return {
    directory: async () => (await pick(['openDirectory']))[0],
    executable: async () => (await pick(['openFile'], [{name:'MCP executable',extensions:['exe']}]))[0],
    reviewExtension: async ({message,detail,button}) => {
      const result=await dialog.showMessageBox(win,{type:'question',title:'Maxwell · Plugins & MCP',
        message,detail,buttons:['Cancel',button],defaultId:0,cancelId:0,noLink:true});
      return result.response===1;
    },
    files: dir => pick(['openFile','multiSelections'],undefined,dir),
    images: () => pick(['openFile','multiSelections'],[{name:'Pictures',extensions:['png','jpg','jpeg','gif','webp']}]),
    importFile: async () => (await pick(['openFile'], [{name:'Conversations',extensions:['json','jsonl','ndjson','md','txt','markdown']}]))[0],
    exportFile: async content => {
      const d = await dialog.showSaveDialog(win,{defaultPath:'Maxwell conversation.md', filters:[{name:'Markdown',extensions:['md']}]});
      if (d.canceled) return false;
      fs.writeFileSync(d.filePath, content, 'utf8');
      return true;
    }
  };
}
// hidden (0.89): started by Windows at sign-in, the window waits in the notification area.
async function createWindow(host, show = true, { hidden = false } = {}) {
  Menu.setApplicationMenu(null);
  const theme = host.view().prefs.theme;
  const mode = resolveTheme(theme,require('electron').nativeTheme.shouldUseDarkColors);
  // Test windows (show=false) always use the default size.
  const place = show && host.dir ? require('./window-state.cjs').load(host.dir, require('electron').screen.getAllDisplays()) : {};
  const win = new BrowserWindow({
    width: place.width || 1440, height: place.height || 940, ...(place.x === undefined ? {} : { x: place.x, y: place.y }), minWidth: 870, minHeight: 620, show: false, frame: false,
    title: 'Maxwell', backgroundColor:colors[mode], icon:path.join(__dirname,'marks',mode+'.png'),
    webPreferences: { preload:path.join(__dirname,'preload.cjs'), sandbox:true, offscreen:!show,
      contextIsolation:true, nodeIntegration:false, webSecurity:true, devTools:!app.isPackaged }
  });
  const look = appearance(win, theme, show, require('electron'));
  const web = win.webContents;
  attachTextMenu(win, web, () => true, (params, available) =>
    rewriteItems(params, (name, value) => web.send('event', name, value), available));
  applySpelling(web.session, host.db?.prefs);
  host.dialog ||= nativeDialogs(win);
  require('./file-window.cjs').attachFiles(win,host);
  // Voice input (0.40): Windows dictation on this PC; text comes back as 'voice' events.
  // 0.69: or offline Moonshine, when chosen in Settings (downloads its model on first use).
  if(!host.voice){
    const voice=require('./voice.cjs'), emit=event=>host.push?.('voice',event);
    let moonshine=null;
    host.voice=voice.createVoiceChoice({windows:voice.createVoice({emit}),choice:()=>host.db?.prefs?.voiceEngine,
      moonshine:()=>moonshine||(moonshine=require('./voice-moonshine.cjs').createMoonshine({emit,profileDir:host.dir}))});
  }
  const previews=require('./preview.cjs').createPreviews({host,parent:win,openViewer:require('./web-viewer.cjs').openViewer});
  host.mediaDir ||= require('./profile-folder.cjs').userFolder(app.getPath('downloads'),'downloads');
  const send = (name, value) => { if (!win.isDestroyed()) web.send('event',name,value); };
  // Off-screen windows, such as test runs, never notify or flash the taskbar.
  const notify = show ? require('./notify.cjs').createNotifier({ win, host, Notification: require('electron').Notification, send }) : () => {};
  host.push = (name, value) => {
    send(name, value);
    try { notify(name, value); } catch {}
  };
  // Colab idle reminder (0.49): once a minute, check for a hosted runtime with no recent cell.
  const colabIdle = setInterval(() => {
    try { const due = require('./colab-usage.cjs').remind(host); if (due) host.push('colabIdle', due); } catch {}
  }, 60_000);
  colabIdle.unref?.();
  win.on('closed', () => clearInterval(colabIdle));
  win.on('focus', () => win.flashFrame(false));
  // The desktop (0.89): notification area, Start with Windows, Ctrl + Alt + M and zoom. Never for test windows.
  // The tray icon follows the theme, like the window's.
  const desktop = require('./desktop-shell.cjs'), electron = require('electron');
  const trayIcon = () => desktop.trayIconPath(resolveTheme(host.db?.prefs?.theme, electron.nativeTheme.shouldUseDarkColors), { packaged: electron.app.isPackaged, exe: process.execPath });
  const shell = show ? desktop.createShell({ electron, win, host, icon: trayIcon, send }) : null;
  if (shell) { const themed = () => shell.apply(); electron.nativeTheme.on('updated', themed); win.on('closed', () => electron.nativeTheme.removeListener('updated', themed)); }
  host.desktop = shell;
  // A frozen window goes in the crash log with how long it was stuck (0.80.1).
  if (show && host.dir) require('./crash-log.cjs').watchWindow({ win, dir: host.dir, version: require('../package.json').version });
  web.setWindowOpenHandler(() => ({action:'deny'}));
  web.on('will-navigate', event => event.preventDefault());
  web.on('will-attach-webview', event => event.preventDefault());
  web.session.setPermissionRequestHandler((_w,_permission,callback) => callback(false));
  web.session.setPermissionCheckHandler(() => false);
  web.session.on('will-download', event => event.preventDefault());
  ipcMain.handle('relay', async (event,op,data) => {
    if (event.sender !== web || !event.senderFrame || event.senderFrame !== web.mainFrame) throw Error('Invalid origin.');
    try {
      switch (op) {
        // The Maxwell folder and its shared context file (0.79), opened by Windows.
        case 'maxwellFolder': case 'maxwellShared': {
          const root=require('./workspace.cjs').root(host);
          require('./projects.cjs').ensureRoot(root);
          const target=op==='maxwellShared'?require('./instructions.cjs').ensureShared(root):root;
          if(await require('electron').shell.openPath(target))throw Error('Windows could not open '+(op==='maxwellShared'?'MAXWELL.md':'the Maxwell folder')+'.');
          return { value:{root} };
        }
        case 'projectReveal': {
          const dir=require('./workspace.cjs').location(host,data);
          if(await require('electron').shell.openPath(dir))throw Error('Windows could not open this folder.');
          break;
        }
        case 'mediaReveal': require('electron').shell.showItemInFolder(require('./studio.cjs').localAsset(host,data.index).file); break;
        case 'previewIcon': look.preview(data); break;
        case 'theme':
        case 'prefs': {
          const value = await host.command(op,data);
          look.save(value.prefs.theme);
          applySpelling(web.session, host.db?.prefs);
          shell?.apply(host.db?.prefs);
          return { value };
        }
        case 'desktopApp': await openDesktop(data); break;
        // Bring everything into Maxwell (0.83).
        case 'gatherScan': return { value: await host.gatherScan({ desktop: require('electron').app.getPath('desktop') }) };
        case 'gatherImport': return { value: await host.gatherImport(data) };
        case 'gatherShortcuts': return { value: await host.gatherShortcuts({ desktop: require('electron').app.getPath('desktop') }) };
        case 'gatherRestore': return { value: await host.gatherRestore() };
        case 'gatherCleanup': return { value: host.gatherCleanup(data) };
        case 'deleteChats': return { value: host.deleteChats(data) };
        case 'gatherImports': {
          const dir = require('node:path').join(require('./workspace.cjs').root(host), 'Imports');
          require('node:fs').mkdirSync(dir, { recursive: true });
          if (await require('electron').shell.openPath(dir)) throw Error('Windows could not open the Imports folder.');
          return { value: { dir } };
        }
        // Local dev servers open in a preview window tied to the chat.
        case 'voiceStart': return { value:host.voice.start() };
        case 'voiceStop': return { value:host.voice.stop() };
        case 'voiceModel': {
          const model=require('./voice-model.cjs');
          if(data?.remove){ if(host.voice.active())throw Error('Stop voice input first.'); model.remove(host.dir); }
          const s=model.status(host.dir);
          return { value:{ready:s.ready,mb:model.MB} };
        }
        // OCR languages (0.73): the list for Settings, and removing the downloaded models.
        case 'ocrLanguages': {
          const languages=require('./ocr-languages.cjs');
          if(data?.remove)languages.removeAll(host.dir);
          const have=languages.installed(host.dir);
          return { value:{ chosen:languages.chosen(host.db?.prefs), languages:Object.entries(languages.LANGS).map(([code,l])=>({code,name:l.name,mb:Math.round(l.size/1e5)/10,installed:have.includes(code)})) } };
        }
        // Live checks (0.75): run one for real, with this PC's sign-ins and tools.
        case 'liveCheckRun': return { value:await require('./live-runners.cjs').run(String(data?.check||''),{host,electron:require('electron'),version:require('../package.json').version}) };
        case 'previewOpen': return { value:previews.open(data?.uuid,data?.url) };
        case 'previewReload': if(!previews.reload(data?.uuid))throw Error('Open a preview first.'); break;
        case 'browserOpen': require('./web-viewer.cjs').openViewer({ blank:true, parent:win }); break;
        case 'previewShot': { const picture=await previews.shot(data?.uuid); return { value:picture.images }; }
        case 'openLink': {
          const local=require('./preview.cjs').loopbackUrl(data);
          if(local)return { value:previews.open(host.db.active,local) };
          // Ask each time unless the user chose to remember Maxwell's viewer or their browser.
          const url=webLink(data);
          let target=host.db.prefs.linkTarget||'ask';
          if(target==='ask'){
            const result=await dialog.showMessageBox(win,{type:'question',title:'Maxwell',buttons:['Cancel','Open in Maxwell','Open in browser'],
              defaultId:1,cancelId:0,message:'Open '+new URL(url).hostname+'?',detail:url+'\n\nThe Maxwell viewer keeps its own temporary session, separate from your browser and from Maxwell.',
              checkboxLabel:'Remember my choice (change it in Settings)'});
            target=[null,'gambit','browser'][result.response];
            if(target&&result.checkboxChecked)await host.command('linkTarget',{target});
          }
          if(target==='gambit')require('./web-viewer.cjs').openViewer({url,parent:win});
          else if(target==='browser')await require('electron').shell.openExternal(url);
          break;
        }
        case 'minimize': win.minimize(); break;
        case 'maximize': win.isMaximized() ? win.unmaximize() : win.maximize(); break;
        case 'close': win.close(); break;
        case 'updateInstall': {
          // Only a download that matched its checksum, and only with no work running.
          const ready=host.update?.ready;
          if(!ready||!require('node:fs').existsSync(ready.file))throw Error('Download the update first.');
          if(host.workingCount)throw Error('Wait for running replies to finish before updating.');
          const updater=require('./updater.cjs');
          // The installed copy updates in one step: Maxwell closes, Setup shows
          // only its progress and Maxwell reopens where it was. A portable or
          // source copy gets the full Setup, which installs a separate copy.
          const reopen=updater.copyKind()==='installed';
          if(!reopen){
            const result=await dialog.showMessageBox(win,{type:'question',title:'Maxwell',buttons:['Cancel','Close and open Setup'],defaultId:1,cancelId:0,
              message:'Close Maxwell and open Setup for '+ready.version+'?',detail:'This copy is not the installed one, so Setup installs Maxwell in your Programs folder. Open Maxwell from the new shortcut afterwards. Chats and settings are shared.'});
            if(result.response!==1)break;
          }
          // Maxwell stays open if the waiter could not start, and says where Setup is.
          await updater.launchInstaller(ready.file,process.pid,undefined,process.execPath,{reopen});
          app.quit();
          break;
        }
        case 'copyMenu': return { value:await showCopyMenu(win,data,Menu) };
        // The desktop (0.89): whether Ctrl + Alt + M is Maxwell's, and zoom steps from the toolbar or Settings.
        case 'desktopStatus': return { value:{ ...(host.shell||{}), zoom:Math.round((host.db?.prefs?.zoom||1)*100) } };
        // Quit Maxwell (0.90): Ctrl + Q or Ctrl + K, since closing the window keeps it running.
        case 'quit': if (shell) shell.quit(); else win.close(); break;
        case 'zoom': return { value:shell?Math.round(shell.zoom(data===1?1:data===-1?-1:0)*100):100 };
        // Right-click menus (0.85): labels and keys in, the chosen key out.
        case 'menu': return { value:await showMenu(win,data,Menu) };
        // Save a reply or code block where the user chooses; the dialog starts in the chat's project.
        case 'saveText': {
          const text=typeof data?.text==='string'?data.text:'';
          if(!text||text.length>5_000_000)throw Error('Nothing to save.');
          const name=String(data.name||'reply.md').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,120)||'reply.md';
          const folder=require('./core.cjs').current(host.db)?.folder;
          const start=folder&&fs.existsSync(folder)?path.join(folder,name):path.join(app.getPath('documents'),name);
          const result=await dialog.showSaveDialog(win,{title:'Save as',defaultPath:start});
          if(result.canceled||!result.filePath)return { value:'' };
          fs.writeFileSync(result.filePath,text);
          return { value:result.filePath };
        }
        // A file path shown in a reply: only an existing absolute path opens in Explorer.
        case 'showInFolder': {
          const target=typeof data==='string'?data.trim().replace(/^["'`]|["'`]$/g,''):'';
          if(!path.isAbsolute(target)||!fs.existsSync(target))throw Error('That file or folder is not on this PC.');
          require('electron').shell.showItemInFolder(target);
          break;
        }
        case 'openExternal': await require('electron').shell.openExternal(webLink(data)); break;
        case 'copy': if (typeof data === 'string') clipboard.writeText(data); break;
        default: return { value:await host.command(op, data) };
      }
      return {};
    } catch (e) { return { error:e.message || 'Action failed.' }; }
  });
  win.on('close', e => {
    // Kept in the notification area (0.89): hide; replies, schedules and Telegram keep running.
    if (shell?.keepOpen()) { e.preventDefault(); shell.hide(); return; }
    const count=host.workingCount??Number(!!host.active);
    if (!count) return;
    const result = dialog.showMessageBoxSync(win, {type:'question', buttons:['Keep working','Stop and close'],
      defaultId:0, cancelId:0, message:count===1?'An assistant is working. Stop it and close Maxwell?':
        count+' requests are running. Stop all and close Maxwell?',detail:'This includes work in background chats. Completed work may still count toward provider usage.'});
    if (result !== 1) e.preventDefault();
    else if(host.stopAll)host.stopAll();
    else host.active?.abort();
  });
  if (show && host.dir) win.on('close', e => { if (!e.defaultPrevented) require('./window-state.cjs').save(host.dir, win); });
  win.on('closed', () => { ipcMain.removeHandler('relay');host.extensions?.close();host.voice?.close?.(); });
  require('./native.cjs').attachNative(win, host);
  host.mountGemini = require('./sites.cjs').attachSites(win,host);
  web.on('render-process-gone',()=>{host.webJob?.abort();host.extensions?.close();});
  web.on('did-start-navigation',event=>{if(event.isMainFrame&&!event.isSameDocument){host.webJob?.abort();if(host.voice?.active?.())host.voice.close();}});
  await win.loadFile(path.join(__dirname,'index.html'));
  if (show && !hidden) { if (place.maximized) win.maximize(); win.show(); }
  return win;
}
module.exports = { createWindow };
