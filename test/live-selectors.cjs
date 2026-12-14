'use strict';
// Optional. One synthetic request per named signed-in provider. Uses no project files.
const fs = require('node:fs');
const path = require('node:path');
const cli = require('../src/cli.cjs');

async function main() {
  const [flag, ...providers] = process.argv.slice(2);
  const models = { codex:'gpt-6.3-astra', claude:'sonnet', antigravity:'gemini-4-neon-medium' };
  if (flag !== '--send-test' || !providers.length || providers.some(id => !Object.hasOwn(models,id))) {
    throw Error('Requires --send-test followed by one or more of codex, claude, antigravity.');
  }
  delete process.env.CODEX_APP_RUNTIME_CLI_PATH;
  cli.configureAgy(path.resolve(__dirname,'../dist/tools/agy.exe'));
  for (const id of new Set(providers)) {
    const cwd = fs.mkdtempSync(path.resolve(__dirname,'../dist/level-probe-'));
    try {
      if (await cli.loginStatus({id,cwd}) !== true) throw Error('No confirmed login');
      const entry = (await cli.listModels({id,cwd})).find(row => row.id === models[id]);
      const effort = 'low';
      if (!entry?.efforts.includes(effort)) throw Error('Test model and level unavailable');
      const result = await cli.runCli({id,cwd,model:entry.id,effort,allowEdits:false,
        prompt:'Test only. No tools or file access. Reply with the single word RELAY.',
        signal:AbortSignal.timeout(60000)});
      if (result.text.trim().toUpperCase().replace(/[.*]/g,'') !== 'RELAY') throw Error('Unexpected response');
      console.log(id,entry.label,effort,'verified');
    } catch(e) {
      console.error(id,e.message);
      process.exitCode=1;
    } finally {
      if (!fs.readdirSync(cwd).length) fs.rmdirSync(cwd);
    }
  }
}
main().catch(e => { console.error(e.message); process.exitCode=1; });
