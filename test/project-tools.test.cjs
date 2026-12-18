'use strict';
// 0.29: project tools for API assistants.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createProjectToolbox, textResults, resolve } = require('../src/project-tools.cjs');
const { Host } = require('../src/host.cjs');

function project(t) {
  const tmp = fs.mkdtempDisposableSync(path.join(__dirname, 'relay-ptools-'));
  t.after(() => tmp.remove());
  const root = path.join(tmp.path, 'proj');
  const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
  put('src/app.js', 'const a = 1;\nconst b = 2;\nconsole.log(a + b);\n');
  put('src/crlf.txt', 'one\r\ntwo\r\none\r\n');
  put('README.md', '# Demo\nHello world\n');
  put('.env', 'SECRET=1\n');
  put('keys/server.pem', 'x');
  put('node_modules/dep/index.js', 'hidden');
  put('.git/config', '[core]');
  fs.writeFileSync(path.join(root, 'logo.png'), Buffer.from([137, 80, 78, 71, 0, 0, 1]));
  fs.mkdirSync(path.join(tmp.path, 'outside'));
  fs.writeFileSync(path.join(tmp.path, 'outside', 'secret.txt'), 'outside');
  return { root, tmp: tmp.path, put };
}
const box = (root, level = 'read') => createProjectToolbox({ cwd: root, level });

test('paths stay inside the project and skip git internals, secrets and Windows device names', t => {
  const { root, tmp } = project(t);
  assert.equal(resolve(root, 'src/app.js'), path.join(root, 'src', 'app.js'));
  assert.equal(resolve(root, './src/../README.md'), path.join(root, 'README.md'));
  for (const bad of ['../outside/secret.txt', 'C:\\Windows\\win.ini', '\\\\server\\share\\x', '/etc/passwd', 'src/app.js:stream', 'a<b'])
    assert.throws(() => resolve(root, bad), /relative to the project|outside the project/, bad);
  assert.throws(() => resolve(root, '.git/config'), /Git internals/);
  for (const secret of ['.env', '.env.local', 'keys/server.pem', 'id_ed25519', 'config/credentials.json'])
    assert.throws(() => resolve(root, secret), /secrets/, secret);
  for (const device of ['CON', 'src/nul.txt', 'trailing.'])
    assert.throws(() => resolve(root, device), /not allowed on Windows/, device);
  // A junction inside the project that leads outside is refused.
  execFileSync('cmd', ['/c', 'mklink', '/J', path.join(root, 'escape'), path.join(tmp, 'outside')], { stdio: 'ignore' });
  assert.throws(() => resolve(root, 'escape/secret.txt'), /outside the project/);
});

test('read tools list, read and search text files, and never show secrets or skipped folders', async t => {
  const { root } = project(t);
  const tools = box(root);
  assert.deepEqual(tools.tools.map(x => x.name), ['gambit_list_files', 'gambit_read_file', 'gambit_search_files']);
  const listing = await tools.call('gambit_list_files', {});
  assert.match(listing, /^src\/$/m);
  assert.match(listing, /^src\/app\.js$/m);
  for (const hidden of ['.env', 'server.pem', 'node_modules', '.git/']) assert(!listing.includes(hidden), hidden);
  assert.equal(await tools.call('gambit_read_file', { path: 'src/app.js', start_line: 2, max_lines: 1 }),
    'src/app.js (4 lines)\n2\tconst b = 2;\n… 2 more lines. Continue with start_line 3.');
  assert.match(await tools.call('gambit_read_file', { path: 'logo.png' }), /^Error: This is a binary file/);
  assert.match(await tools.call('gambit_read_file', { path: '.env' }), /^Error: .*secrets/);
  assert.equal(await tools.call('gambit_search_files', { query: 'CONST B' }), 'src/app.js:2: const b = 2;');
  assert.match(await tools.call('gambit_search_files', { query: 'const [ab] =', regex: true }), /app\.js:1:.*\n.*app\.js:2:/);
  assert.equal(await tools.call('gambit_search_files', { query: 'SECRET' }), 'No matches.');
  assert.match(await tools.call('gambit_search_files', { query: '(', regex: true }), /^Error: That regular expression is invalid/);
  // Edit tools are not offered at Read only, and unknown names fail softly.
  assert.equal(await tools.call('gambit_write_file', { path: 'x.txt', content: 'x' }), 'Error: unknown project tool.');
  assert(!fs.existsSync(path.join(root, 'x.txt')));
});

test('edit tools create and change files, keep line endings and refuse ambiguous edits', async t => {
  const { root } = project(t);
  const tools = box(root, 'edit');
  assert.equal(tools.tools.length, 5);
  assert.equal(await tools.call('gambit_write_file', { path: 'docs/new/notes.md', content: 'a\nb\n' }), 'Created docs/new/notes.md (3 lines).');
  assert.equal(fs.readFileSync(path.join(root, 'docs', 'new', 'notes.md'), 'utf8'), 'a\nb\n');
  assert.equal(await tools.call('gambit_edit_file', { path: 'src/app.js', old_text: 'const b = 2;', new_text: 'const b = 3;' }), 'Edited src/app.js.');
  assert.match(fs.readFileSync(path.join(root, 'src', 'app.js'), 'utf8'), /const b = 3;/);
  assert.match(await tools.call('gambit_edit_file', { path: 'src/crlf.txt', old_text: 'one', new_text: 'ONE' }), /^Error: old_text matches 2 places/);
  assert.equal(await tools.call('gambit_edit_file', { path: 'src/crlf.txt', old_text: 'two\none', new_text: '2\n1' }), 'Edited src/crlf.txt.');
  assert.equal(fs.readFileSync(path.join(root, 'src', 'crlf.txt'), 'utf8'), 'one\r\n2\r\n1\r\n');
  assert.match(await tools.call('gambit_edit_file', { path: 'src/app.js', old_text: 'missing', new_text: 'x' }), /not found/);
  assert.match(await tools.call('gambit_write_file', { path: '.env', content: 'x' }), /secrets/);
  assert.match(await tools.call('gambit_write_file', { path: '../escape.txt', content: 'x' }), /outside the project/);
  assert.equal(fs.readFileSync(path.join(root, '.env'), 'utf8'), 'SECRET=1\n');
  // Replacement text with $ patterns is taken literally.
  await tools.call('gambit_edit_file', { path: 'README.md', old_text: 'Hello world', new_text: 'Cost $& and $1' });
  assert.match(fs.readFileSync(path.join(root, 'README.md'), 'utf8'), /Cost \$& and \$1/);
});

test('API toolbox results are always text', async () => {
  const wrapped = textResults({ tools: [], call: async () => ({ exitCode: 0, stdout: 'ok' }) });
  assert.equal(await wrapped.call('x', {}), '{"exitCode":0,"stdout":"ok"}');
});

test('an API chat with a project gets project tools, edits files and can undo the reply', async t => {
  const { root } = project(t);
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: root });
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'add', '-A'], { cwd: root });
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'init'], { cwd: root });
  const tmp = fs.mkdtempDisposableSync(path.join(__dirname, 'relay-host-test-'));
  t.after(() => tmp.remove());
  const vault = { isEncryptionAvailable: () => true, encryptString: s => Buffer.from(s).reverse(), decryptString: b => Buffer.from(b).reverse().toString('utf8') };
  const seen = [];
  const host = new Host({ dir: tmp.path, vault, readMeters: async () => ({}), push: () => {}, dialog: { directory: async () => root },
    cli: { discover: async () => ({}), runCli: async () => ({ text: '' }) },
    api: { checkApi: async () => ({ models: ['gpt-6.2-sol'] }), runApi: async options => {
      seen.push({ tools: options.toolbox?.tools.map(x => x.name) || [], first: options.messages?.[0]?.content || options.prompt });
      if (options.toolbox) {
        assert.match(await options.toolbox.call('gambit_read_file', { path: 'src/app.js' }), /const a = 1/);
        if (options.toolbox.tools.some(x => x.name === 'gambit_edit_file'))
          await options.toolbox.call('gambit_edit_file', { path: 'src/app.js', old_text: 'const a = 1;', new_text: 'const a = 10;' });
      }
      return { text: 'Done', usage: { input: 10, output: 5 } };
    } } });
  const cmd = host.command.bind(host);
  await cmd('scan');
  await cmd('config', { id: 'openai', budget: 50, key: 'sk-test-key', model: 'gpt-6.2-sol' });
  await cmd('switch', { id: 'openai' });
  await cmd('folder');
  const send = async text => cmd('send', { uuid: host.db.active, text, signature: (await cmd('preview', { text })).signature });

  const preview = await cmd('preview', { text: 'Look' });
  assert.equal(preview.projectTools, 'read');
  await send('Look');
  assert.deepEqual(seen[0].tools, ['gambit_list_files', 'gambit_read_file', 'gambit_search_files']);
  assert.match(seen[0].first, /gambit_\* tools to list, read and search/);
  assert.equal(host.db.threads.find(c => c.uuid === host.db.active).turns.at(-1).checkpoint, undefined);

  await cmd('edits', { uuid: host.db.active, folder: root, level: 'full' });
  assert.equal(host.view().accessLevel, 'edit', 'Full access means Project edits for an API assistant');
  await send('Change it');
  assert.equal(seen[1].tools.length, 5);
  assert.match(fs.readFileSync(path.join(root, 'src', 'app.js'), 'utf8'), /const a = 10;/);
  const turn = host.db.threads.find(c => c.uuid === host.db.active).turns.at(-1);
  assert(turn.checkpoint, 'an editing API reply saves an undo checkpoint');
  const diff = await cmd('checkpointDiff', { uuid: host.db.active, turn: host.db.threads.find(c => c.uuid === host.db.active).turns.length - 1 });
  assert.deepEqual(diff.files.map(f => f.path), ['src/app.js']);

  // Turned off in Settings, API chats get no project tools.
  host.db.prefs.apiProjectTools = false;
  await send('Again');
  assert.deepEqual(seen[2].tools, []);
});
