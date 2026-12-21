'use strict';
// Write dist/release/Maxwell-Setup-<version>-x64.exe.sha256 for the compiled
// (and, once signing is on, signed) installer, in the "<hash>  <name>" form
// publish-release.cjs and Maxwell's updater check (0.70.0).
//
//   node tools/release-checksum.cjs [version]
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

function writeChecksum(dir, name) {
  const setup = path.join(dir, name);
  if (!fs.existsSync(setup)) throw Error('No ' + name + ' in ' + dir + '. Compile Setup first.');
  const hash = crypto.createHash('sha256').update(fs.readFileSync(setup)).digest('hex');
  fs.writeFileSync(setup + '.sha256', hash + '  ' + name + '\r\n');
  return hash;
}

if (require.main === module) {
  const version = process.argv[2] || require('../package.json').version;
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('Give a version such as 0.70.0.');
  const name = require('./release-names.cjs').setupName(version);
  console.log(writeChecksum(path.resolve(__dirname, '..', 'dist', 'release'), name) + '  ' + name);
}
module.exports = { writeChecksum };
