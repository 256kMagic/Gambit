'use strict';
// Live checks (0.71): the 1.0 items no automated test can cover, because they
// need a real account, a real repository or a person listening. Settings →
// Live checks walks through each one; the result is recorded in the profile
// folder for this PC with the Maxwell version it was run on. Notes are
// scrubbed like the crash log: no paths, emails or secrets.
const fs = require('node:fs');
const path = require('node:path');
const { scrub } = require('./crash-log.cjs');

const FILE = 'live-checks.json';
const RESULTS = new Set(['pass', 'fail', 'skip']);
const KEEP = 10;

const CHECKS = [
  { id: 'update', title: 'Update now installs and reopens', since: '0.47.0',
    steps: ['On the previous release, open Settings → Updates → Check now.', 'Choose Update now and wait for Maxwell to reopen.',
      'Settings shows the new version and the update notice appears once.'],
    pass: 'Maxwell reopened on the new version without running Setup by hand.' },
  { id: 'grok-pictures', title: 'Grok Build reads an attached picture', since: '0.44.0',
    steps: ['Open a chat with Grok Build signed in.', 'Attach a picture with clear text or a simple object in it.', 'Ask what the picture shows.'],
    pass: 'The reply describes the picture correctly.' },
  { id: 'opencode', title: 'OpenCode edits a project', since: '0.68.0',
    steps: ['Connections → OpenCode → Install and sign in, if needed.', 'In a scratch project at Project edits, ask OpenCode to add a line to a file.',
      'Open Review and undo, then undo the change.'],
    pass: 'The edit shows in Review and undo, and undoing restores the file.' },
  { id: 'mcp-starter', title: 'A starter MCP server connects', since: '0.66.0',
    steps: ['Plugins & MCP → Shared MCP → Time → Set up, then save.', 'Connect it and approve the review.', 'Select its tool in a chat and ask for the time in Tokyo.'],
    pass: 'The tool call is approved in Maxwell and the reply uses its result.' },
  { id: 'moonshine', title: 'Moonshine voice input', since: '0.69.0',
    steps: ['Settings → Voice input → Moonshine, then Save settings.', 'Press Ctrl + Shift + Space and say a sentence.', 'Stop voice input.'],
    pass: 'The model downloaded once and your sentence appeared in the message box.' },
  { id: 'ocr', title: 'OCR on a scanned PDF', since: '0.67.0',
    steps: ['Open files → choose a scanned PDF or a photo of a page.', 'Choose Read text (OCR).'],
    pass: 'Readable text appears and can be attached to a chat.' },
  { id: 'easy-swarm', title: 'Easy Swarm on a real repository', since: '0.46.0',
    steps: ['Open a chat on a git repository you can experiment in.', 'Start an Easy Swarm with a small task.',
      'Let the workers finish, run the check, then merge with one click.'],
    pass: 'Each worker had its own branch and the merge landed on your branch cleanly.' },
  { id: 'colab-a', title: 'Colab phase A', since: '0.49.0',
    steps: ['Connect Colab from Plugins & MCP with your Google account.', 'Run one cell on a CPU runtime, then reconnect and run another.',
      'In Colab, choose Runtime → Disconnect and delete runtime.'],
    pass: 'Both cells ran, tools came back after reconnecting, and the runtime was deleted.' },
];
const byId = new Map(CHECKS.map(c => [c.id, c]));

function load(dir) {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(dir, FILE), 'utf8'));
    return data && typeof data.results === 'object' && !Array.isArray(data.results) ? data : { results: {} };
  } catch { return { results: {} }; }
}

// Every check with its recorded runs, newest first.
function list(dir) {
  const { results } = load(dir);
  return CHECKS.map(check => {
    const runs = (Array.isArray(results[check.id]) ? results[check.id] : []).filter(r => RESULTS.has(r?.result)).slice(-KEEP).reverse();
    const { AUTO, SELF } = require('./live-runners.cjs');
    return { ...check, auto: AUTO[check.id] || '', self: SELF[check.id] || '', last: runs[0] || null, runs };
  });
}

function record(dir, id, result, note, version, now = Date.now()) {
  if (!byId.has(id)) throw Error('Unknown live check.');
  if (!RESULTS.has(result)) throw Error('Choose Pass, Fail or Skip.');
  const data = load(dir);
  const runs = Array.isArray(data.results[id]) ? data.results[id] : [];
  runs.push({ result, at: now, version: /^\d+\.\d+\.\d+$/.test(version) ? version : '', note: note ? scrub(note) : '' });
  data.results[id] = runs.slice(-KEEP);
  const file = path.join(dir, FILE), tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
  return list(dir);
}

// A Markdown summary to paste into an issue or PLAN.md.
function report(dir, version) {
  const rows = list(dir).map(c => '| ' + c.title + ' | ' + (c.last ? c.last.result.toUpperCase() + ' on ' + (c.last.version || '?') + ', ' +
    new Date(c.last.at).toISOString().slice(0, 10) : 'not run') + ' | ' + (c.last?.note || '').replace(/\|/g, '/') + ' |');
  return ['## Maxwell live checks (' + version + ')', '', '| Check | Last result | Note |', '|---|---|---|', ...rows].join('\n') + '\n';
}

module.exports = { CHECKS, FILE, list, record, report };
