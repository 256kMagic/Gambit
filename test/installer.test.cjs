'use strict';
// Static checks of the NSIS script, which this PC does not compile in tests.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const updater = require('../src/updater.cjs');

const nsi = fs.readFileSync(path.join(__dirname, '..', 'tools', 'installer.nsi'), 'utf8');
const lines = nsi.split(/\r?\n/);

test('every jump in the installer goes to a label that exists', () => {
  const labels = new Set(lines.map(l => /^([A-Za-z_][\w.]*):\s*$/.exec(l)?.[1]).filter(Boolean));
  const targets = [];
  for (const raw of lines) {
    const l = raw.trim();
    let m;
    if ((m = /^StrCmp\s+(?:"[^"]*"|\S+)\s+(?:"[^"]*"|\S+)\s+(\S+)(?:\s+(\S+))?/.exec(l))) targets.push(m[1], m[2]);
    else if ((m = /^(?:IfErrors)\s+(\S+)(?:\s+(\S+))?/.exec(l))) targets.push(m[1], m[2]);
    else if ((m = /^IfFileExists\s+"[^"]*"\s+(\S+)(?:\s+(\S+))?/.exec(l))) targets.push(m[1], m[2]);
    else if ((m = /^Goto\s+(\S+)/.exec(l))) targets.push(m[1]);
    else if (/^MessageBox/.test(l)) for (const id of l.replace(/\/SD ID\w+/, "").matchAll(/\bID(?:YES|NO|OK|CANCEL)\s+(\S+)/g)) targets.push(id[1]);
  }
  const missing = targets.filter(t => t && t !== '0' && t !== '+1' && !t.startsWith('${') && !/^[+-]\d+$/.test(t) && !labels.has(t));
  assert.deepEqual([...new Set(missing)], []);
});

test('each known build has two hashes and a version, and the list reaches 0.27.0', () => {
  const blocks = [...nsi.matchAll(/StrCmp \$2 "([0-9A-F]{64})" 0 \S+\s*\n\s*StrCmp \$1 "([0-9A-F]{64})" 0 \S+\s*\n\s*StrCpy \$previous "([\d.]+)"/g)];
  const versions = blocks.map(b => b[3]);
  assert(versions.includes('0.27.0') && versions.includes('0.20.2'), versions.join(' '));
  assert.equal(new Set(blocks.map(b => b[1])).size, blocks.length, 'each Gambit.exe hash appears once');
});

test('Setup records the installed hashes and recognises them later', () => {
  for (const name of ['AppHash', 'AsarHash']) {
    assert.equal(nsi.match(new RegExp('WriteRegStr HKCU "\\$\\{key\\}" "' + name + '" "\\$\\{target(?:Exe|Asar)\\}"', 'g'))?.length, 3, name + ' on update, move and fresh install');
    assert.match(nsi, new RegExp('ReadRegStr \\$\\d HKCU \\$oldreg "' + name + '"'));
  }
  assert.match(nsi, /StrCpy \$oldreg "\$\{key\}"/);
  assert.match(nsi, /StrCpy \$oldreg "\$\{oldkey\}"/);
});

test('existing shortcuts without an install ask before replacing, and silent Setup refuses', () => {
  const ask = lines.find(l => /MessageBox MB_YESNO/.test(l) && /shortcuts already exist/.test(l));
  assert(ask && /\/SD IDNO/.test(ask) && /IDYES prepare/.test(ask));
  assert(!/IfFileExists "\$DESKTOP\\Gambit\.lnk" occupied/.test(nsi));
});

test('/UPDATE skips the Welcome and Finish pages and closes only after a successful install', () => {
  assert.match(nsi, /!include "FileFunc\.nsh"/);
  assert.match(nsi, /\$\{GetOptions\} \$R0 "\/UPDATE" \$R1\s*\n\s*\$\{IfNot\} \$\{Errors\}\s*\n\s*StrCpy \$quick 1/);
  for (const page of ['MUI_PAGE_WELCOME', 'MUI_PAGE_FINISH']) {
    const at = lines.findIndex(l => l.includes('!insertmacro ' + page));
    const before = lines.slice(Math.max(0, at - 4), at).join('\n');
    assert.match(before, /MUI_PAGE_CUSTOMFUNCTION_PRE skipForUpdate/, page);
  }
  assert.match(nsi, /Function skipForUpdate\s*\n\s*\$\{If\} \$quick == 1\s*\n\s*Abort/);
  const close = nsi.indexOf('SetAutoClose true');
  assert.equal(nsi.indexOf('SetAutoClose true', close + 1), -1, 'one SetAutoClose');
  assert(close > nsi.indexOf('\nfinished:') && close < nsi.indexOf('SectionEnd', nsi.indexOf('\nfinished:')));
});

test('the updater tells an installed copy from a portable or source one', () => {
  const env = { LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local' };
  assert.equal(updater.copyKind('C:\\Users\\a\\AppData\\Local\\Programs\\Maxwell\\app\\Maxwell.exe', env), 'installed');
  assert.equal(updater.copyKind('c:\\users\\A\\appdata\\local\\programs\\maxwell\\APP\\maxwell.exe', env), 'installed');
  assert.equal(updater.copyKind('C:\\Users\\a\\AppData\\Local\\Programs\\Gambit\\app\\Gambit.exe', env), 'installed', 'an install from before 0.63.0');
  assert.equal(updater.copyKind('C:\\work\\relay\\dist\\Maxwell\\Maxwell.exe', env), 'portable');
  assert.equal(updater.copyKind('C:\\work\\relay\\node_modules\\electron\\dist\\electron.exe', env), 'source');
  assert.equal(updater.copyKind('C:\\x\\Maxwell.exe', {}), 'portable');
});

test('0.63.0 installs Maxwell.exe in Programs\\Maxwell with its own uninstall key, app ID and shortcuts', () => {
  assert.match(nsi, /!define key "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Maxwell"/);
  assert.match(nsi, /!define appid "Maxwell\.Desktop"/);
  assert.match(nsi, /!define app "\$INSTDIR\\app\\Maxwell\.exe"/);
  assert.match(nsi, /InstallDir "\$LOCALAPPDATA\\Programs\\Maxwell"/);
  assert.match(nsi, /StrCpy \$INSTDIR "\$LOCALAPPDATA\\Programs\\Maxwell"/);
  assert.match(nsi, /!define link "Maxwell\.lnk"/);
  assert.match(nsi, /!define MUI_ICON "\$\{payload\}\\Maxwell\.ico"/);
  const code = lines.filter(l => !/^\s*;/.test(l) && !l.startsWith('!define oldlink ')).join('\n');
  assert.doesNotMatch(code, /Nyquest/, 'outside comments, only the old shortcut name mentions Nyquest');
  assert.doesNotMatch(code.replace(/!define old(?:key|dir|app) .*/g, '').replace(/"(?:\$DESKTOP|\$SMPROGRAMS|\$5)\\Gambit\.lnk"/g, '')
    .replace(/nsProcess::_FindProcess "Gambit\.exe"/, ''), /Gambit/, 'Gambit appears only for the old install');
  for (const where of ['DESKTOP', 'SMPROGRAMS']) {
    assert.match(nsi, new RegExp('CreateShortcut "\\$' + where + '\\\\\\$\\{link\\}"'));
    const old = '$' + where + '\\${oldlink}';
    assert.ok(nsi.includes('IfFileExists "' + old + '" askLinks'), old + ' counts as an existing shortcut');
    assert.ok(nsi.includes('Delete "' + old + '"'), old + ' goes when you replace shortcuts');
  }
  const uninstall = nsi.slice(nsi.indexOf('Section "Uninstall"'));
  for (const link of ['$DESKTOP\\${link}', '$SMPROGRAMS\\${link}', '$DESKTOP\\Gambit.lnk', '$SMPROGRAMS\\Gambit.lnk', '$DESKTOP\\${oldlink}', '$SMPROGRAMS\\${oldlink}']) assert.ok(uninstall.includes('Push "' + link + '"'), link);
  assert.match(nsi, /Function un\.onInit[\s\S]*?StrCmp \$INSTDIR "\$LOCALAPPDATA\\Programs\\Maxwell" 0 invalid/);
});

test('an install in Programs\\Gambit is recognised, then moved with a backup and a full rollback', () => {
  assert.match(nsi, /!define oldkey "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\local\.gambit\.workspace"/);
  assert.match(nsi, /!define olddir "\$LOCALAPPDATA\\Programs\\Gambit"/);
  assert.match(nsi, /!define oldapp "\$LOCALAPPDATA\\Programs\\Gambit\\app\\Gambit\.exe"/);
  const check = nsi.slice(nsi.indexOf('\ncheckOld:'), nsi.indexOf('\nknown:'));
  for (const step of ['ReadRegStr $0 HKCU "${oldkey}" "InstallLocation"', 'IfErrors checkFresh', 'StrCmp $0 "${olddir}" 0 occupied',
    'IfFileExists "${olddir}\\Uninstall.exe" 0 occupied', 'IfFileExists "$INSTDIR\\*.*" occupied', 'StrCpy $moving 1', '!insertmacro hashOf "${oldapp}"']) {
    assert.ok(check.includes(step), step);
  }
  assert.match(nsi, /IfErrors checkOld/, 'only without a Maxwell install');
  const prepare = nsi.slice(nsi.indexOf('\nprepare:'), nsi.indexOf('\nupgrade:'));
  assert.match(prepare, /_FindProcess "Gambit\.exe"\s*\n\s*Pop \$1\s*\n\s*StrCmp \$1 0 running/);
  assert.match(prepare, /_FindProcess "Maxwell\.exe"\s*\n\s*Pop \$1\s*\n\s*StrCmp \$1 0 running/);
  assert.match(prepare, /StrCmp \$previous "" fresh\s*\n\s*StrCmp \$moving 1 move upgrade/);
  const move = nsi.slice(nsi.indexOf('\nmove:'), nsi.indexOf('\nfresh:'));
  const at = text => { const i = move.indexOf(text); assert.ok(i >= 0, text); return i; };
  assert.ok(at('Rename "${olddir}\\app" "$backup\\app"') < at('Rename "$PLUGINSDIR\\app" "$INSTDIR\\app"'), 'the old app is backed up first');
  assert.ok(at('WriteRegStr HKCU "${key}" "InstallLocation" "$INSTDIR"') < at('DeleteRegKey HKCU "${oldkey}"'), 'the old key goes only after the new one is written');
  assert.ok(at('Push "$SMPROGRAMS"\n  Call MoveLinks') < at('Push "$DESKTOP"\n  Call MoveLinks'));
  assert.ok(at('Rename "${olddir}\\tools" "$INSTDIR\\tools"') > 0, 'ZIP tools move along');
  // Rollback runs in reverse and puts the old app back where it was.
  const order = ['moveRetractReg:', 'moveRetractApp:', 'moveRestoreDir:', 'moveRestoreBoth:', 'moveRestoreApp:', 'moveNoBackup:'].map(at);
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.ok(at('Rename "$backup\\app" "${olddir}\\app"') > at('moveRestoreApp:'));
  assert.ok(at('Rename "$backup\\Uninstall.exe" "${olddir}\\Uninstall.exe"') > at('moveRestoreBoth:'));
  assert.match(move.slice(at('moveNoBackup:')), /SetErrorLevel 4\s*\n\s*Abort/);
});

test('after moving, Update now from 0.62.0 opens the new Maxwell.exe, since the old one reopens a path that is gone', () => {
  const move = nsi.slice(nsi.indexOf('\nmove:'), nsi.indexOf('\nfresh:'));
  assert.match(move, /\$\{If\} \$quick == 1\s*\n\s*Exec '"\$\{app\}" --gambit-update=0'\s*\n\s*\$\{EndIf\}\s*\n\s*Goto finished/);
  assert.equal(nsi.match(/^\s*Exec /gm).length, 1, 'only the move opens Maxwell; a normal update is reopened by the app itself');
  assert.deepEqual(updater.updateResult(['Maxwell.exe', '--gambit-update=0']), { code: 0 });
});

test('only shortcuts that open the old copy are replaced, by one Maxwell shortcut with the new app ID', () => {
  const fn = name => nsi.slice(nsi.indexOf('Function ' + name), nsi.indexOf('FunctionEnd', nsi.indexOf('Function ' + name)));
  const one = fn('MoveOne');
  assert.ok(one.indexOf('StrCmp $9 "${oldapp}" 0 done') < one.indexOf('Delete "$6"'), 'checks the target first');
  const links = fn('MoveLinks');
  for (const name of ['"$5\\Gambit.lnk"', '"$5\\${oldlink}"', '"$5\\${link}"']) assert.ok(links.includes('StrCpy $6 ' + name), name);
  assert.match(links, /StrCmp \$8 0 done\s*\n\s*IfFileExists "\$5\\\$\{link\}" done/, 'nothing new without an old shortcut, and never over an existing one');
  assert.match(links, /WinShell::SetLnkAUMI "\$5\\\$\{link\}" "\$\{appid\}"/);
  assert.match(fn('LinkTarget'), /StrCpy \$4 ""[\s\S]*IfFileExists "\$0" 0 done/);
  const move = nsi.slice(nsi.indexOf('\nmove:'), nsi.indexOf('\nfresh:'));
  assert.match(move, /IfFileExists "\$SMPROGRAMS\\\$\{link\}" moved\s*\n\s*CreateShortcut "\$SMPROGRAMS\\\$\{link\}"/, 'an installed app always has a Start menu shortcut');
  assert.doesNotMatch(nsi, /Function RenameLink/);
});

test('Setup is Maxwell-Setup from 0.63.0, and each release carries a copy for every earlier name', () => {
  const names = require('../tools/release-names.cjs');
  assert.equal(names.setupName('0.63.0'), 'Maxwell-Setup-0.63.0-x64.exe');
  assert.deepEqual(names.copies('0.63.0'), ['Nyquest-Maxwell-Setup-0.63.0-x64.exe', 'Gambit-Setup-0.63.0-x64.exe']);
  assert.equal(names.releaseTitle('1.0.0'), 'Maxwell 1.0.0');
  // Republishing an earlier version keeps the names it was built with.
  assert.equal(names.setupName('0.62.0'), 'Nyquest-Maxwell-Setup-0.62.0-x64.exe');
  assert.deepEqual(names.copies('0.62.0'), ['Gambit-Setup-0.62.0-x64.exe']);
  assert.equal(names.releaseTitle('0.62.0'), 'Nyquest Maxwell 0.62.0');
  // Each copy matches what that generation of the updater looks for.
  const NYQUEST = /^Nyquest-Maxwell-Setup-(\d+)\.(\d+)\.(\d+)-x64\.exe$/, GAMBIT = /^Gambit-Setup-(\d+)\.(\d+)\.(\d+)-x64\.exe$/;
  assert.ok(names.copies('0.63.0').some(n => NYQUEST.test(n)) && names.copies('0.63.0').some(n => GAMBIT.test(n)));
  assert.equal(updater.versionOf(names.setupName('0.63.0')), '0.63.0');
  const prepare = fs.readFileSync(path.join(__dirname, '..', 'tools', 'prepare-installer.cjs'), 'utf8');
  assert.ok(prepare.includes("path.join(dist,'release',require('./release-names.cjs').setupName(version))"));
  const publish = fs.readFileSync(path.join(__dirname, '..', 'tools', 'publish-release.cjs'), 'utf8');
  assert.ok(publish.includes('const setup = path.join(dir, names.setupName(version));'));
  assert.ok(publish.includes("...legacies.flatMap(legacy => [[legacy, () => fs.readFileSync(setup)], [legacy + '.sha256', () => Buffer.from(actual + '  ' + legacy"));
  assert.ok(publish.includes('name: names.releaseTitle(version)'));
});
