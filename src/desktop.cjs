'use strict';
const path = require('node:path');
const {execFile} = require('node:child_process');
const {promisify} = require('node:util');
// Only the installed, named applications are launchable. No URL, local file,
// draft, directory or untrusted command line is passed to the application.
const desktopIDs=Object.freeze({
  chatgpt:'OpenAI.Codex_2p2nqsd0c76g0!App',codex:'OpenAI.Codex_2p2nqsd0c76g0!App',
  claude:'Claude_pzs8sxrjxfjjc!Claude',antigravity:'electron.app.Antigravity',
  nyquest:'Chrome._crx_hdjbffadkmhagdmnkmipbepcbh'
});
async function openDesktop(id) {
  if(typeof id!=='string'||!Object.hasOwn(desktopIDs,id))throw Error('Unsupported desktop app.');
  const shell=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  const command="$ErrorActionPreference='Stop'; $entry=(New-Object -ComObject Shell.Application).Namespace('shell:AppsFolder').ParseName($env:GAMBIT_APPLICATION); if (!$entry) { exit 2 }; $entry.InvokeVerb()";
  try {
    await promisify(execFile)(shell,['-NoProfile','-NoLogo','-NonInteractive','-Command',command],{
      env:{...process.env,GAMBIT_APPLICATION:desktopIDs[id]}, windowsHide:true,shell:false,timeout:12000
    });
  } catch {throw Error('Windows could not open that app. Check its installation or try the Nyquest Maxwell browser.');}
}
function webLink(value) {
  if(typeof value==='string'&&value.length<=4096&&/^https:\/\//i.test(value)&&!/[\\\x00-\x20]/.test(value)){
    const url=new URL(value);
    if(url.protocol==='https:'&&url.hostname&&!url.username&&!url.password&&!url.port)return url.href;
  }
  throw Error('Only standard HTTPS links can open in a browser.');
}
module.exports={openDesktop,webLink};
