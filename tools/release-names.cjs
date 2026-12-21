'use strict';
// Setup file names and release titles by version. The app was Gambit up to
// 0.47.0, Nyquest Maxwell from 0.48.0 and Maxwell from 0.63.0. An installed
// copy only recognises its own Setup name, so each release also carries the
// same installer under every earlier name.
const { newer } = require('./release-guard.cjs');

const renamed = version => !newer('0.63.0', version);
const setupName = version => (renamed(version) ? 'Maxwell' : 'Nyquest-Maxwell') + '-Setup-' + version + '-x64.exe';
const copies = version => [...(renamed(version) ? ['Nyquest-Maxwell'] : []), 'Gambit'].map(name => name + '-Setup-' + version + '-x64.exe');
const releaseTitle = version => (renamed(version) ? 'Maxwell ' : 'Nyquest Maxwell ') + version;

module.exports = { setupName, copies, releaseTitle };
