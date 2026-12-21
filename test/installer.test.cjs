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
    assert.equal(nsi.match(new RegExp('WriteRegStr HKCU "\\$\\{key\\}" "' + name + '" "\\$\\{target(?:Exe|Asar)\\}"', 'g'))?.length, 2, name);
    assert.match(nsi, new RegExp('ReadRegStr \\$\\d HKCU "\\$\\{key\\}" "' + name + '"'));
  }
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
  assert.equal(updater.copyKind('C:\\Users\\a\\AppData\\Local\\Programs\\Gambit\\app\\Gambit.exe', env), 'installed');
  assert.equal(updater.copyKind('c:\\users\\A\\appdata\\local\\programs\\gambit\\APP\\gambit.exe', env), 'installed');
  assert.equal(updater.copyKind('C:\\work\\relay\\dist\\Gambit\\Gambit.exe', env), 'portable');
  assert.equal(updater.copyKind('C:\\work\\relay\\node_modules\\electron\\dist\\electron.exe', env), 'source');
  assert.equal(updater.copyKind('C:\\x\\Gambit.exe', {}), 'portable');
});

test('0.63.0 names the shortcuts Maxwell and renames only Gambit or Nyquest Maxwell shortcuts that point to this copy', () => {
  assert.match(nsi, /!define link "Maxwell\.lnk"/);
  assert.match(nsi, /!define oldlink "Nyquest Maxwell\.lnk"/);
  assert.doesNotMatch(nsi.replace('!define oldlink "Nyquest Maxwell.lnk"', ''), /Nyquest/, 'every other text says Maxwell');
  assert.match(nsi, /InstallDir "\$LOCALAPPDATA\\Programs\\Gambit"/, 'the install folder stays, so earlier updaters reopen the right Gambit.exe');
  assert.match(nsi, /!define app "\$INSTDIR\\app\\Gambit\.exe"/);
  for (const where of ['DESKTOP', 'SMPROGRAMS']) {
    assert.match(nsi, new RegExp('CreateShortcut "\\$' + where + '\\\\\\$\\{link\\}"'));
    assert.match(nsi, new RegExp('Push "\\$' + where + '\\\\Gambit\\.lnk"\\s*\\n\\s*Push "\\$' + where + '\\\\\\$\\{link\\}"\\s*\\n\\s*Call RenameLink'));
    const old = '$' + where + '\\${oldlink}', now = '$' + where + '\\${link}';
    assert.ok(nsi.includes('Push "' + old + '"\n  Push "' + now + '"\n  Call RenameLink'), old + ' is renamed on update');
    assert.ok(nsi.includes('IfFileExists "' + old + '" askLinks'), old + ' counts as an existing shortcut');
    assert.ok(nsi.includes('Delete "' + old + '"'), old + ' goes when you replace shortcuts');
  }
  const rename = nsi.slice(nsi.indexOf('Function RenameLink'), nsi.indexOf('FunctionEnd', nsi.indexOf('Function RenameLink')));
  assert.match(rename, /IfFileExists "\$7" done/, 'never replaces an existing Maxwell shortcut');
  assert.ok(rename.indexOf('StrCmp $4 "${app}" 0 closeFile') < rename.indexOf('Rename "$0" "$7"'), 'checks the target first');
  const upgrade = nsi.slice(nsi.indexOf('reserved:'), nsi.indexOf('retractBoth:'));
  assert.match(upgrade, /WriteRegStr HKCU "\$\{key\}" "DisplayName" "Maxwell"/);
  const uninstall = nsi.slice(nsi.indexOf('Section "Uninstall"'));
  for (const link of ['$DESKTOP\\${link}', '$SMPROGRAMS\\${link}', '$DESKTOP\\Gambit.lnk', '$SMPROGRAMS\\Gambit.lnk', '$DESKTOP\\${oldlink}', '$SMPROGRAMS\\${oldlink}']) assert.ok(uninstall.includes('Push "' + link + '"'), link);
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
