'use strict';

// Windows folder build. Install the locked development dependencies first.
const fs = require('node:fs');
const path = require('node:path');

const assert = require('node:assert/strict');
const asar = require('@electron/asar');
const { NtExecutable, NtExecutableResource, Resource, Data } = require('resedit');

const root = __dirname;
const dist = path.join(root, 'dist');
const out = path.join(dist, process.argv.includes('--stage') ? 'Maxwell-next' : 'Maxwell');
const runtime = require('electron');
const packageFile = path.join(root, 'package.json');
const manifest = JSON.parse(fs.readFileSync(packageFile, 'utf8'));

function directory(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir);
  assert(fs.lstatSync(dir).isDirectory(), `Expected a directory, not a link at ${dir}`);
}

function inputs(file) {
  const info = fs.lstatSync(file);
  if (info.isFile()) return [file];
  assert(info.isDirectory(), `Cannot package a link or special file at ${file}`);
  return [file, ...fs.readdirSync(file).sort().flatMap(name => inputs(path.join(file, name)))];
}

async function archive(stage) {
  // Maxwell's license and notices travel with the app (Apache-2.0 section 4).
  const files = [packageFile, path.join(root, 'LICENSE'), path.join(root, 'NOTICE'), path.join(root, 'src'), path.join(root, 'vendor')].flatMap(inputs);
  assert.equal(manifest.main, 'src/main.cjs');
  assert(files.includes(path.join(root, manifest.main)), 'Missing Maxwell main process');
  const target = path.join(stage, 'app.asar');
  await asar.createPackageFromFiles(root, target, files);
  assert.equal(asar.listPackage(target).length, files.length);
  for (const file of files) {
    if (!fs.statSync(file).isFile()) continue;
    const packaged = asar.extractFile(target, path.relative(root, file));
    assert(packaged.equals(fs.readFileSync(file)), `Archive validation failed for ${file}`);
  }
  asar.uncache(target);
  console.log(`Verified ${files.length} application archive entries.`);
}

function icons(stage) {
  const source = path.join(root, 'branding', 'maxwell', 'ink.ico');
  const bytes = fs.readFileSync(source);
  const ico = Data.IconFile.from(bytes);
  assert.deepEqual(ico.icons.map(i=>i.data.width),[16,20,24,32,40,48,64,96,128,256]);
  fs.writeFileSync(path.join(stage,'Maxwell.ico'),bytes);
  return ico.icons.map(i=>i.data);
}

function executable(stage) {
  const exe = NtExecutable.from(fs.readFileSync(runtime), { ignoreCert: true });
  const resources = NtExecutableResource.from(exe);
  const [group] = Resource.IconGroupEntry.fromEntries(resources.entries);
  Resource.IconGroupEntry.replaceIconsForResource(resources.entries, group.id, group.lang, icons(stage));
  const [version] = Resource.VersionInfo.fromEntries(resources.entries);
  version.setFileVersion(manifest.version, 1033);
  version.setProductVersion(manifest.version, 1033);
  version.setStringValues({ lang: 1033, codepage: 1200 }, {
    CompanyName: manifest.author?.name || manifest.author || 'Maxwell',
    ProductName: 'Maxwell', FileDescription: 'Maxwell', InternalName: 'Maxwell.exe',
    OriginalFilename: 'Maxwell.exe', LegalCopyright: manifest.copyright || '',
    FileVersion: manifest.version, ProductVersion: manifest.version,
  });
  version.outputToResourceEntries(resources.entries);
  resources.outputResource(exe);
  fs.writeFileSync(path.join(stage, 'Maxwell.exe'), Buffer.from(exe.generate()));
}

async function build() {
  assert.equal(path.basename(runtime).toLowerCase(), 'electron.exe', 'Requires Electron for Windows');
  directory(dist);
  const stage = fs.mkdtempSync(path.join(dist, '.relay-build-'));
  try {
    await archive(stage);
    executable(stage);
    directory(out);
    directory(path.join(out, 'resources'));
    directory(path.join(out, 'marks'));
    for (const id of Object.keys(require('./src/appearance.cjs').colors)) {
      const bytes = fs.readFileSync(path.join(root,'branding','maxwell',id+'.ico'));
      assert.equal(Data.IconFile.from(bytes).icons.length,10);
      assert(fs.existsSync(path.join(root,'src','marks',id+'.png')));
      const target = path.join(out,'marks',id+'.ico');
      assert(!fs.lstatSync(target,{throwIfNoEntry:false})?.isSymbolicLink());
      fs.writeFileSync(target,bytes);
    }
    // Publish only generated files. Never clear dist or remove unrelated files.
    const electronDir = path.dirname(runtime);
    for (const entry of fs.readdirSync(electronDir, { withFileTypes: true })) {
      if (entry.name === 'resources' || entry.name === 'electron.exe') continue;
      const source = path.join(electronDir, entry.name);
      const target = path.join(out, entry.name);
      if (entry.isDirectory()) directory(target);
      fs.cpSync(source, target, { recursive: true, filter: (_, dest) => {
        assert(!fs.lstatSync(dest, { throwIfNoEntry: false })?.isSymbolicLink(), `Unexpected link at ${dest}`);
        return true;
      } });
    }
    // Remove runtime files an earlier Electron left in the folder (0.76: Electron
    // 45 no longer ships dxil.dll). Maxwell's own files, marks and resources stay.
    (function prune(rel) {
      for (const entry of fs.readdirSync(path.join(out, rel), { withFileTypes: true })) {
        const name = path.join(rel, entry.name);
        if (!rel && ['resources', 'marks', 'Maxwell.exe', 'Maxwell.ico'].includes(entry.name)) continue;
        const source = path.join(electronDir, name);
        if (entry.isDirectory()) { if (fs.existsSync(source)) prune(name); else fs.rmSync(path.join(out, name), { recursive: true }); }
        else if (!fs.existsSync(source)) fs.rmSync(path.join(out, name));
      }
    })('');
    fs.renameSync(path.join(stage, 'Maxwell.exe'), path.join(out, 'Maxwell.exe'));
    fs.renameSync(path.join(stage, 'Maxwell.ico'), path.join(out, 'Maxwell.ico'));
    fs.renameSync(path.join(stage, 'app.asar'), path.join(out, 'resources', 'app.asar'));
    console.log(`Maxwell ${manifest.version} (unsigned) built at ${out}. Keep this folder together.`);
  } finally {
    assert.equal(path.dirname(fs.realpathSync(stage)), fs.realpathSync(dist));
    assert(path.basename(stage).startsWith('.relay-build-'));
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

build().catch(error => { console.error(error); process.exitCode = 1; });
