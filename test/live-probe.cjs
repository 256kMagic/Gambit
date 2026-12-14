'use strict';
// Optional, explicit test. Sends synthetic prompts to signed-in CLIs and may count against usage.
const cli = require('../src/cli.cjs');
const { thread, packet } = require('../src/core.cjs');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');

async function main() {
  if (!process.argv.includes('--send-test')) throw Error('Requires --send-test to use live provider accounts.');
  cli.configureAgy(path.resolve(__dirname, '../dist/tools/agy.exe'));
  const cwd = fs.mkdtempSync(path.resolve(__dirname, '../dist/probe-'));
  const c = thread();
  const steps = [
    ['codex','Reply with the single word LILAC.','LILAC'],
    ['antigravity','Reply with the previous assistant’s one word followed by a space and the word AZURE.','LILAC AZURE'],
    ['codex','Reply with exactly the two words the last assistant gave, in reverse order.','AZURE LILAC']
  ];
  try {
    for (const [id, q, expected] of steps) {
      c.id = id;
      const question = 'Test only. No tools or file access. ' + q;
      const result = await cli.runCli({ id, cwd, prompt:packet(c,question).prompt,
        allowEdits:false, signal:AbortSignal.timeout(90000) });
      assert.ok(result.text.trim().toUpperCase().replace(/[.*]/g,'') === expected, id + ' reply differed from expected');
      console.log(id,'verified',result.usage);
      c.turns.push({ id,question,answer:result.text });
    }
  } finally {
    if (!fs.readdirSync(cwd).length) fs.rmdirSync(cwd);
  }
}
main().catch(e => {console.error(e.message);process.exitCode=1;});
