'use strict';

// Zero-dependency static verifier for Nyquest Maxwell:
// 1. Syntax-checks all .cjs and .js files across src/, test/, and tools/.
// 2. Validates every local <script> and <link> asset referenced in src/index.html.
// 3. Detects duplicate top-level bindings across classic renderer scripts in src/index.html.
// 4. Verifies package.json version matches README.md, jsconfig.json is valid JSON, and renderer.d.ts exists.

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const errors = [];

function checkSyntax(dir) {
  const full = path.join(root, dir);
  if (!fs.existsSync(full)) return 0;
  let count = 0;
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    if (!entry.isFile() || !/\.(?:cjs|js)$/.test(entry.name)) continue;
    const file = path.join(full, entry.name);
    const source = fs.readFileSync(file, 'utf8');
    try {
      new vm.Script(entry.name.endsWith('.cjs') ? '(function(exports,require,module,__filename,__dirname){\n' + source + '\n})' : source, { filename: file });
      count++;
    } catch (error) {
      errors.push(`Syntax error in ${path.relative(root, file)}: ${error.message}`);
    }
  }
  return count;
}

// Extract true file-scope bindings (brace depth 0) from a classic script.
function topLevelBindings(source) {
  // Strip comments and string/template contents while preserving newlines and braces outside them.
  let clean = '', i = 0;
  const len = source.length;
  while (i < len) {
    const ch = source[i], next = source[i + 1];
    if (ch === '/' && next === '/') {
      while (i < len && source[i] !== '\n') i++;
    } else if (ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') clean += '\n';
        i++;
      }
      i += 2;
    } else if (ch === '\'' || ch === '"' || ch === '`') {
      const q = ch;
      clean += q;
      i++;
      while (i < len && source[i] !== q) {
        if (source[i] === '\\') { i += 2; continue; }
        if (source[i] === '\n') clean += '\n';
        i++;
      }
      clean += q;
      i++;
    } else {
      clean += ch;
      i++;
    }
  }
  const names = [];
  let depth = 0;
  for (const line of clean.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (depth === 0 && trimmed) {
      const fn = /^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/.exec(trimmed);
      if (fn) names.push(fn[1]);
      else {
        const destructured = /^(?:const|let|var)\s*\{\s*([^}]+)\}\s*=/.exec(trimmed);
        if (destructured) {
          for (const part of destructured[1].split(',')) {
            const alias = part.split(':').at(-1).trim().split('=')[0].trim();
            if (/^[A-Za-z_$][\w$]*$/.test(alias)) names.push(alias);
          }
        } else {
          const decl = /^(?:const|let|var)\s+([A-Za-z_$][\w$]*)/.exec(trimmed);
          if (decl) names.push(decl[1]);
        }
      }
    }
    for (const c of line) {
      if (c === '{') depth++;
      else if (c === '}') depth = Math.max(0, depth - 1);
    }
  }
  return names;
}

const checked = checkSyntax('src') + checkSyntax('test') + checkSyntax('tools');

// Verify src/index.html asset references and check classic renderer script global collisions.
const htmlPath = path.join(root, 'src', 'index.html');
const html = fs.readFileSync(htmlPath, 'utf8');
const rendererGlobals = new Map();
for (const [, ref] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
  if (/^(?:https?:|data:)/i.test(ref)) continue;
  const resolved = path.resolve(path.dirname(htmlPath), ref);
  if (!fs.existsSync(resolved)) {
    errors.push(`Missing asset referenced in src/index.html: ${ref}`);
    continue;
  }
  if (ref.endsWith('.js') && !ref.startsWith('../vendor/')) {
    const source = fs.readFileSync(resolved, 'utf8');
    for (const name of topLevelBindings(source)) {
      if (rendererGlobals.has(name)) {
        errors.push(`Duplicate renderer global "${name}" in src/${ref} (already declared in src/${rendererGlobals.get(name)})`);
      } else {
        rendererGlobals.set(name, ref);
      }
    }
  }
}

// Verify package.json version matches README.md, SETUP.md, and START-HERE.txt.
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
if (!readme.includes('Nyquest Maxwell ' + pkg.version)) {
  errors.push(`Version mismatch: package.json is ${pkg.version}, but README.md does not mention "Nyquest Maxwell ${pkg.version}".`);
}
const setup = fs.readFileSync(path.join(root, 'SETUP.md'), 'utf8');
if (!setup.includes('v' + pkg.version)) {
  errors.push(`Version mismatch: package.json is ${pkg.version}, but SETUP.md does not reference "v${pkg.version}".`);
}
const startHere = fs.readFileSync(path.join(root, 'START-HERE.txt'), 'utf8');
if (!startHere.includes('v' + pkg.version)) {
  errors.push(`Version mismatch: package.json is ${pkg.version}, but START-HERE.txt does not reference "v${pkg.version}".`);
}

// Open-source readiness: Apache-2.0 text, notices for every vendored library, a security policy.
if (pkg.license !== 'Apache-2.0') errors.push('package.json must declare "license": "Apache-2.0".');
for (const name of ['LICENSE', 'NOTICE', 'SECURITY.md']) {
  if (!fs.existsSync(path.join(root, name))) errors.push('Missing ' + name + '.');
}
if (fs.existsSync(path.join(root, 'LICENSE'))) {
  const license = fs.readFileSync(path.join(root, 'LICENSE'), 'utf8');
  if (!/^\s*Apache License\s+Version 2\.0, January 2004/.test(license) || !license.includes('END OF TERMS AND CONDITIONS')) {
    errors.push('LICENSE is not the full Apache License 2.0 text.');
  }
}
if (fs.existsSync(path.join(root, 'NOTICE'))) {
  const notice = fs.readFileSync(path.join(root, 'NOTICE'), 'utf8');
  for (const entry of fs.readdirSync(path.join(root, 'vendor'))) {
    if (/license|notice/i.test(entry)) continue;
    const ref = 'vendor/' + entry + (fs.statSync(path.join(root, 'vendor', entry)).isDirectory() ? '/' : '');
    if (!notice.includes(ref)) errors.push('NOTICE does not list ' + ref + '.');
  }
}
// README pictures: every one it shows exists, and none sits unused. Regenerate with npm run screenshots.
{
  const shown = [...readme.matchAll(/(?:!\[[^\]]*\]\(|<img src=")([^)"\s]+\.(?:png|svg))/g)].map(m => m[1]);
  for (const file of shown) if (!fs.existsSync(path.join(root, file))) errors.push('README.md shows ' + file + ', which does not exist. Run npm run screenshots.');
  const folder = path.join(root, 'docs', 'screenshots');
  if (fs.existsSync(folder)) for (const name of fs.readdirSync(folder)) {
    if (name.endsWith('.png') && !shown.includes('docs/screenshots/' + name)) errors.push('docs/screenshots/' + name + ' is not used in README.md.');
  }
}
if (!/^## Code signing policy$/m.test(readme) || !/^### Privacy statement$/m.test(readme)) {
  errors.push('README.md needs the "Code signing policy" and "Privacy statement" sections.');
}

// Verify jsconfig.json & renderer.d.ts.
try {
  JSON.parse(fs.readFileSync(path.join(root, 'jsconfig.json'), 'utf8'));
} catch (error) {
  errors.push(`Invalid jsconfig.json: ${error.message}`);
}
if (!fs.existsSync(path.join(root, 'src', 'renderer.d.ts'))) {
  errors.push('Missing src/renderer.d.ts.');
}

if (errors.length) {
  for (const e of errors) console.error('FAIL:', e);
  process.exit(1);
}
console.log(`PASS · ${checked} JS/CJS files syntax-checked, ${rendererGlobals.size} unique renderer bindings verified, index.html assets verified, version ${pkg.version} consistent.`);
