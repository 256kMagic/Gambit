'use strict';
// Regenerates the README screenshots in docs/screenshots from a fresh demo
// profile, so they never show your own chats, folders or keys:
//
//   npm run screenshots          (after npm run check)
//
// Run it whenever the look of a screen in the README changes, and commit the
// new pictures with that change.
const { app, safeStorage } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { setTimeout: wait } = require('node:timers/promises');

const root = path.resolve(__dirname, '..');
const out = path.join(root, 'docs', 'screenshots');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'nf-shots-'));
app.setPath('userData', profile);
const { Host } = require(path.join(root, 'src', 'host.cjs'));
const { createWindow } = require(path.join(root, 'src', 'window.cjs'));
const cli = require(path.join(root, 'src', 'cli.cjs'));
cli.listModels = async ({ id }) => cli.fallbackModels(id);

const now = Date.now();
const MAIN = require('node:crypto').randomUUID();
const demo = [
  { title: 'Plan the onboarding flow', turns: [] },
  { title: 'Review the payments module', turns: [] },
  { title: 'Compare caching strategies', turns: [] },
  { title: 'Draft release notes', turns: [] },
  { title: 'Fix flaky upload test', turns: [] },
];
const conversation = [
  { id: 'claude', question: 'Our API times out under load. Where should we start?',
    answer: 'Start by measuring, not guessing. Three places usually explain a timeout under load:\n\n1. **Connection pool exhaustion**: requests wait for a database connection.\n2. **N+1 queries** in list endpoints.\n3. **Slow upstream calls** without a timeout of their own.\n\n| Check | How | Cost |\n|---|---|---|\n| Pool wait time | Driver metrics | Low |\n| Query count per request | Query log | Low |\n| Upstream latency | Tracing | Medium |\n\nI would add pool metrics first. Codex can wire them in while you collect a trace.' },
  { id: 'codex', question: 'Add pool metrics to the server.',
    answer: 'Added a gauge for waiting requests and a histogram for checkout time.\n\n```js\nconst pool = createPool({ max: 20 });\npool.on(\'acquire\', () => metrics.waiting.dec());\npool.on(\'enqueue\', () => metrics.waiting.inc());\n```\n\nThe new metrics appear on `/metrics`. Run `npm test` to check: all 214 tests pass.' },
];

async function main() {
  fs.mkdirSync(out, { recursive: true });
  const host = new Host({ dir: profile, vault: safeStorage, cli, api: { checkApi: async () => ({ models: [] }) }, readMeters: async () => ({}) });
  await host.scan();
  const base = host.db.threads[0];
  const chats = demo.map((d, i) => ({ ...JSON.parse(JSON.stringify(base)), uuid: require('node:crypto').randomUUID(), title: d.title, updated: now - (i + 1) * 3600_000,
    turns: [{ id: 'claude', at: now - (i + 1) * 3600_000, question: d.title, answer: 'Notes for ' + d.title.toLowerCase() + '.', model: '' }] }));
  const main = { ...JSON.parse(JSON.stringify(base)), uuid: MAIN, title: 'Find the API timeout', id: 'codex', updated: now,
    turns: conversation.map((t, i) => ({ ...t, at: now - (2 - i) * 60_000, model: '' })) };
  host.db.threads.push(main, ...chats);
  host.db.active = base.uuid;
  const win = await createWindow(host, false);
  win.setSize(1440, 900);
  const web = win.webContents;
  const run = code => web.executeJavaScript(code);
  const until = async code => { for (let i = 0; i < 200; i++) { if (await run('!!(' + code + ')')) return; await wait(50); } throw Error('Timed out: ' + code); };
  const shot = async (name, settle = 700) => {
    await wait(settle);
    fs.writeFileSync(path.join(out, name + '.png'), (await web.capturePage()).toPNG());
    console.log('Saved docs/screenshots/' + name + '.png');
  };
  const close = () => run('for (const d of document.querySelectorAll("dialog[open]")) d.close()');
  const click = (op, arg) => run('document.querySelector(' + JSON.stringify('[data-do="' + op + '"]' + (arg ? '[data-arg="' + arg + '"]' : '')) + ').click()');

  await until('document.querySelector("[data-do=send]")');
  await shot('home', 1200);
  await click('open', MAIN);
  await until('document.querySelector("#stream .messages")');
  await wait(500);
  await run('document.querySelector("#stream").scrollTop=0');
  await shot('chat');
  await run('const s=document.querySelector("#stream");s.scrollTop=s.scrollHeight');
  await click('swarm');
  await until('document.querySelector("#swarmGoal, #popup[open]")');
  await run('const g=document.querySelector("#swarmGoal");if(g){g.value="Find why the API times out under load and propose a fix";g.dispatchEvent(new Event("input"))}');
  await shot('swarm');
  await close();
  await click('palette');
  await until('document.querySelector("#palette")');
  await run('const i=document.querySelector("#palette");i.value="swarm";i.dispatchEvent(new Event("input"))');
  await shot('search');
  await close();
  await click('library');
  await until('document.querySelector("#popup[open]")');
  await shot('tools', 1200);
  await close();
  await click('themes');
  await until('document.querySelector(".swatches")');
  await shot('themes');
  await click('sampleTheme', 'light');
  await close();
  await shot('chat-light');
  win.close();
}
app.whenReady().then(main).then(() => app.exit(0)).catch(e => { console.error(e); app.exit(1); });
