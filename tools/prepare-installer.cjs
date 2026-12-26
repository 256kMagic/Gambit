'use strict';
// Prepare the NSIS sources. Run makensis on the generated installer.nsi with
// the electron-builder x86-unicode plugins directory as the first argument here.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const asar = require('@electron/asar');
const dist = path.resolve(__dirname, '../dist');
assert(process.argv[2], 'Give the electron-builder x86-unicode plugins directory.');
const plugins = fs.realpathSync(process.argv[2]);
for (const dll of ['StdUtils.dll', 'nsProcess.dll']) assert(fs.existsSync(path.join(plugins, dll)), 'No ' + dll + ' in ' + plugins);
const payload = path.join(dist, 'Maxwell');
const runtime = path.dirname(require('electron'));
function filesAt(dir, prefix = '') {
  assert(fs.lstatSync(dir).isDirectory(), dir);
  return fs.readdirSync(dir, {withFileTypes:true}).flatMap(entry => {
    assert(/^[\w.-]+$/.test(entry.name) && (entry.isFile() || entry.isDirectory()), entry.name);
    const rel = path.join(prefix, entry.name);
    return entry.isFile() ? [rel] : filesAt(path.join(dir,entry.name),rel);
  });
}
const files = filesAt(payload).sort();
// From 0.62.0 Setup also installs the pinned terminal runtime inside the app
// folder, so updates back it up and the uninstaller removes it with the app.
const terminal = require('./terminal-runtime.cjs').runtimeFiles(path.join(dist, 'tools', 'node_modules', 'node-pty'));
const expected = filesAt(runtime).filter(f => f !== 'electron.exe' && !f.startsWith('resources\\'));
expected.push('Maxwell.exe', 'Maxwell.ico', 'resources\\app.asar');
for (const theme of Object.keys(require('../src/appearance.cjs').colors)) expected.push('marks\\'+theme+'.ico');
assert.deepEqual(files,expected.sort(), 'Unexpected Windows package contents');
const archive = path.join(payload,'resources/app.asar');
const {version} = JSON.parse(asar.extractFile(archive,'package.json'));
assert(/^\d+\.\d+\.\d+$/.test(version));
assert.equal(version, require('../package.json').version, 'dist/Maxwell is not built from this version. Run npm run build.');
require('./release-guard.cjs').check(version, { stage: 'prepare' });
const stage = path.join(dist, 'setup-'+(version === '0.17.3' ? '64fcf4b' : version));
// From 0.63.0 the app is Maxwell. publish-release adds the earlier names.
const output = path.join(dist,'release',require('./release-names.cjs').setupName(version));
const digest = name => crypto.createHash('sha256').update(fs.readFileSync(path.join(payload,name))).digest('hex').toUpperCase();
const targetExe = digest('Maxwell.exe'), targetAsar = digest('resources/app.asar');
if (version === '0.17.3') {
  assert.equal(targetExe,'40021105042FAB4EE8121C70826E68BCF5D558238D25B9F21307F90D1C9A4D2E');
  assert.equal(targetAsar,'D40C7CCA28DD676A4CDCD903FA77B228184D9D61407594E68708358679B64D69');
  assert.equal(asar.listPackage(archive).length,100);
}
const extra = {
  '0.17.4': 'Right-click to copy text. ',
  '0.17.5': 'Each assistant continues its own session, and replies list the files they changed. ',
  '0.17.6': 'Attach pictures to messages, and send without a review popup. ',
  '0.18.0': 'Review and undo the changes from each agent reply. ',
  '0.18.1': 'Update Maxwell from Settings. ',
  '0.19.0': 'Comment on changes, ask another assistant to review, and commit. ',
  '0.19.1': 'Updates use the git sign-in on this PC for GitHub. ',
  '0.20.0': 'Notifications for background replies, and update progress. ',
  '0.20.1': 'Notifications, update progress and a more reliable update sign-in. ',
  '0.80.0': 'MAXWELL.md only as you approved it, and old profile copies you can remove. ',
  '0.80.1': 'Freezes and failed pictures recorded under Diagnostics. ',
  '0.81.0': 'Other chats keep working while a swarm runs. ',
  '0.81.1': 'Nyquest and Local model are always shown in Assistants. ',
  '0.81.3': 'A default daily send budget of 200 per assistant. ',
  '0.82.0': 'Updates come from the renamed Nyquest-ai/maxwell repository. ',
  '0.82.1': 'Setup now shows what Maxwell connects to, before installing. ',
  '0.82.2': 'Live checks no longer fail a check that passed. ',
  '0.83.0': 'Bring every assistant\'s history into Maxwell with one button. ',
  '0.84.0': 'Chats at right, marked and sorted by where they came from. ',
  '0.84.1': 'Brought-in Antigravity desktop chats send correctly. ',
  '0.85.0': 'Right-click menus everywhere, spelling and rewrite, and extra folders. ',
  '0.86.0': 'Bring in cleans up chats deleted or archived in the assistants. ',
  '0.87.0': 'Maxwell follows your desktop apps, and Select deletes many chats at once. ',
  '0.88.0': 'Branch and reasoning summaries for every coding assistant. ',
  '0.89.0': 'Saved prompts, @ files, find, zoom, archive and the notification area. ',
  '0.90.0': 'Maxwell keeps running in the notification area, with temporary chats and a context meter. ',
  '0.79.0': 'The Maxwell folder, with shared context for every assistant. ',
  '0.78.0': 'Updates come from the current Maxwell repository. ',
  '0.77.0': 'Codex can edit projects again on Windows, and Easy Swarm checks itself. ',
  '0.76.0': 'Electron 45 and a profile key for the encrypted profile. ',
  '0.75.0': 'Live checks that run themselves, and a tidier Settings. ',
  '0.74.0': 'A Swarm button beside the message box. ',
  '0.73.0': 'OCR in 17 more languages, and pictures in Word tables, text boxes and headers. ',
  '0.72.0': 'Electron 44.13.3 with the latest security fixes. ',
  '0.71.0': 'Live checks for the 1.0 checklist, in Settings. ',
  '0.70.0': 'Releases are built and published by GitHub Actions. ',
  '0.69.0': 'Offline Moonshine voice input. ',
  '0.68.0': 'OpenCode as an optional fifth coding assistant. ',
  '0.67.0': 'Offline OCR for scanned PDFs and pictures. ',
  '0.66.0': 'Starter MCP servers in Plugins and MCP. ',
  '0.65.0': 'Side-by-side diffs in Review and undo. ',
  '0.64.0': 'A built-in web browser and a Preview console. ',
  '0.63.0': 'Nyquest Maxwell is now simply Maxwell. ',
  '0.62.0': 'The terminal is included, with a PowerShell console and Grok Build. ',
  '0.61.0': 'Codex Cloud changes brought into the project with Undo. ',
  '0.60.0': 'Antigravity reads pictures over ACP. ',
  '0.59.0': 'Claude web fetch, Gemini URL context, Grok X Search and code. ',
  '0.58.0': 'Gemini Search, code execution and thought summaries. ',
  '0.57.0': 'Gemini API connection. ',
  '0.56.0': 'Grok and Gemini chat imports; platform parity complete. ',
  '0.55.0': 'API search, pictures, reasoning summaries and PDF documents. ',
  '0.54.0': 'Antigravity runs its own commands with your approval. ',
  '0.53.0': 'Codex Cloud chats and Claude cloud sessions. ',
  '0.52.0': 'Grok Build session import and its own effort levels. ',
  '0.51.0': 'Codex review, and branches that keep the assistant session. ',
  '0.50.0': 'Assistant options: Plan mode, Web search, Subagents and Grok memory. ',
  '0.49.0': 'Ctrl + K forgives typos, and Colab reminds you about idle runtimes. ',
  '0.48.1': 'Fixes installing assistants from Connections. Gambit is now Nyquest Maxwell. ',
  '0.48.0': 'Gambit is now Nyquest Maxwell, with a new logo in every theme. ',
  '0.47.0': 'One-click updates that reopen where you left off, and a calmer layout. ',
  '0.46.0': 'Easy swarms from any chat, with presets and one-click merges. ',
  '0.45.0': 'Maxwell is open source under the Apache License 2.0. ',
  '0.44.0': 'Grok Build can read attached pictures. ',
  '0.43.0': 'Project memory for every assistant in a folder. ',
  '0.42.0': 'Pictures inside Word files, shown and ready to attach. ',
  '0.41.0': 'PDF text in Open files without extra tools. ',
  '0.40.0': 'Voice input with Windows dictation on this PC. ',
  '0.39.0': 'Maths formulas and Mermaid diagrams in replies. ',
  '0.38.0': 'Preview local dev servers and attach screenshots. ',
  '0.37.0': 'Ctrl + K search and commands, and code highlighting. ',
  '0.36.0': 'Grok Build joins as a coding assistant. ',
  '0.35.0': 'Open Office, Markdown, CSV and PDF files without extra tools, and the Maxwell viewer for links. ',
  '0.34.1': 'Keep working and send updates while a reply runs. ',
  '0.34.0': 'Maxwell can continue on another assistant at a limit. ',
  '0.33.0': 'Tasks from Telegram and one Inbox. ',
  '0.32.0': 'Compare assistants side by side on separate branches. ',
  '0.31.0': 'Maxwell checks the project after edits. ',
  '0.30.0': 'Summaries keep long chats sharp. ',
  '0.29.0': 'API assistants can read and edit your project. ',
  '0.28.0': 'Setup asks before replacing shortcuts to a portable Maxwell. ',
  '0.27.0': 'Grok joins Maxwell as an API connection. ',
  '0.26.1':'Install and sign in to Claude Code and Antigravity from Connections. ',
  '0.26.0':'Codex and Claude Code reach reviewed tools directly, up to 50 calls per reply. ',
  '0.25.2':'Telegram cards show each command’s risk, and High-risk commands are approved only in Maxwell. ',
  '0.25.1': 'Scheduled tasks and Telegram approvals. ',
  '0.25.0': 'Scheduled tasks. ',
  '0.24.0': 'Approve tool calls from another device. ',
  '0.23.0': 'Swarms that work on git branches. ',
  '0.22.0': 'Work on a branch for parallel chats. ',
  '0.21.0': 'Spending estimates and dollar limits. ',
  '0.20.2': 'Close and update waits for Maxwell to close fully. ',
}[version] || '';
const entries = [...files.map(rel => ({ rel, src: path.join(payload, rel) })), ...terminal];
const sizeKiB = Math.ceil(entries.reduce((n,f)=>n+fs.statSync(f.src).size,0)/1024);
const defines = {version, output, plugins, payload, targetExe, targetAsar, sizeKiB, extra};
const add = [], remove = [];
let currentDir;
for (const { rel, src } of entries) {
  const dir = path.dirname(rel);
  if (currentDir !== dir) {
    currentDir = dir;
    add.push('SetOutPath "' + path.join('$PLUGINSDIR','app',dir) + '"');
  }
  assert(!/[$"\r\n]/.test(src), src);
  add.push('File "'+src+'"');
  remove.push('Delete "'+path.join('$INSTDIR','app',rel)+'"');
}
for (const dir of require('./terminal-runtime.cjs').folders(entries.map(e => e.rel))) remove.push('RMDir "'+path.join('$INSTDIR','app',dir)+'"');
fs.mkdirSync(stage,{recursive:true});
fs.mkdirSync(path.dirname(output),{recursive:true});
function write(name,lines) {
  fs.writeFileSync(path.join(stage,name),'\uFEFF'+lines.join('\r\n')+'\r\n');
}
write('release.nsh',Object.entries(defines).map(([key,value])=>{
  assert(!/[$"\r\n]/.test(value));
  return '!define '+key+' "'+value+'"';
}));
write('payload.nsh',add);
write('installed-files.nsh',remove);
fs.copyFileSync(path.join(__dirname,'installer.nsi'),path.join(stage,'installer.nsi'));
console.log({stage, version, targetExe, targetAsar, files:entries.length, terminal:terminal.length, sizeKiB});
