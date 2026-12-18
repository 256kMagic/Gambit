'use strict';
// Check after edits: when a reply changes project files, run the project's
// check command, such as npm test, and keep the result with the reply. A
// failure can go back to the same assistant to fix.
//
// The check runs code the assistant may just have changed, such as a test
// file. With Full access the assistant could run that code anyway, so the
// check runs by itself. With Project edits each run asks for approval on the
// usual review card, which Telegram can answer too.
const { validateCommandArgs, verifyCommandDir, runApprovedCommand } = require('./command-review.cjs');
const workspace = require('./workspace.cjs');

const TIMEOUT = 10 * 60_000, MAX_OUTPUT = 256 * 1024, KEEP_OUTPUT = 4000, MAX_FIX = 3;

function rule(db, folder) {
  const key = folder && workspace.folderKey(folder);
  const r = key && db.projectChecks?.[key];
  if (!r || typeof r.command !== 'string' || !r.command) return null;
  return { command: r.command, fix: Number.isInteger(r.fix) && r.fix >= 0 && r.fix <= MAX_FIX ? r.fix : 0 };
}

// Save or clear the check for the current chat's folder.
function save(host, chat, data) {
  if (!chat.folder) throw Error('Choose a project folder first.');
  if (data.folder !== undefined && data.folder !== chat.folder) throw Error('The project folder changed. Open the window again.');
  const key = workspace.folderKey(chat.folder);
  if (!key) throw Error('The project folder is unavailable.');
  const command = typeof data.command === 'string' ? data.command.trim() : '';
  const checks = host.db.projectChecks ??= {};
  if (!command) { delete checks[key]; return null; }
  validateCommandArgs({ command });
  if (!Number.isInteger(data.fix) || data.fix < 0 || data.fix > MAX_FIX) throw Error('Choose up to 3 automatic fix rounds.');
  return (checks[key] = { command, fix: data.fix });
}

function changed(saved, response, history) {
  return !!saved || !!response?.activity?.files?.length || !!response?.activity?.edits ||
    history.some(h => /^Project · (Write|Edit)/.test(h.title) && h.status === 'ok');
}

const tail = (text, n) => text.length > n ? '…' + text.slice(-n) : text;

// Run the check, asking first unless the chat has Full access. Resolves to
// the record kept on the reply, or null if the user declined.
async function run({ host, chat, accessLevel, cwd, command, signal, request, onStatus, runner = runApprovedCommand }) {
  const dir = verifyCommandDir(cwd);
  if (accessLevel !== 'full') {
    onStatus?.('Waiting for approval to run the check…');
    const allowed = await host.extensions.approveCommand({ cwd: dir.dir, command, reason: 'Check after edits' }, signal,
      { uuid: chat.uuid, id: chat.id, request });
    signal.throwIfAborted();
    if (!allowed) return { command, ok: false, declined: true, at: Date.now() };
  }
  onStatus?.('Running check: ' + command.slice(0, 80) + '…');
  const started = Date.now();
  const r = await runner({ command, cwd: dir.dir, expectedDir: dir, signal, timeoutMs: TIMEOUT, maxOutput: MAX_OUTPUT });
  const output = [r.stdout, r.stderr].filter(s => s && s.trim()).join('\n').trim();
  return { command, ok: r.exitCode === 0 && !r.timedOut, exitCode: r.exitCode ?? null, timedOut: !!r.timedOut,
    output: tail(output, KEEP_OUTPUT), ms: Date.now() - started, at: Date.now() };
}

function fixPrompt(check) {
  const why = check.timedOut ? 'did not finish within 10 minutes' : 'failed with exit code ' + check.exitCode;
  return 'The project check `' + check.command + '` ' + why + ' after your last changes. Find and fix the cause, then stop. ' +
    'Do not skip, weaken or delete the check or its tests.\n\nCheck output (last ' + KEEP_OUTPUT.toLocaleString('en-US') + ' characters):\n```\n' +
    (check.output || '(no output)') + '\n```';
}

module.exports = { rule, save, changed, run, fixPrompt, MAX_FIX, TIMEOUT };
