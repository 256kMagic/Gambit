'use strict';
// Voice input (0.40). Windows' own offline dictation (System.Speech) runs in a
// Windows PowerShell child process with a fixed script. Audio stays on this PC
// and is never saved; only recognized text comes back, as JSON lines. One
// session at a time. It stops when asked, after a long silence or a time limit.
const { spawn } = require('node:child_process');
const path = require('node:path');

const SILENCE_MS = 90_000, LIMIT_MS = 10 * 60_000;
const CULTURE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,3}$/;

// Passed as -Command (it has no double quotes). A line on stdin asks it to
// finish the phrase in progress and exit.
const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
function Say($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress)); [Console]::Out.Flush() }
try { Add-Type -AssemblyName System.Speech } catch { Say @{ type = 'error'; code = 'NO_SPEECH' }; exit 3 }
$all = @([System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers())
$want = $env:GAMBIT_CULTURE
$info = $all | Where-Object { $_.Culture.Name -eq $want } | Select-Object -First 1
if (-not $info) { $info = $all | Where-Object { $_.Culture.TwoLetterISOLanguageName -eq $want.Split('-')[0] } | Select-Object -First 1 }
if (-not $info) { $info = $all | Select-Object -First 1 }
if (-not $info) { Say @{ type = 'error'; code = 'NO_RECOGNIZER' }; exit 3 }
$engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine($info)
$engine.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
try {
  if ($env:GAMBIT_VOICE_WAV) { $engine.SetInputToWaveFile($env:GAMBIT_VOICE_WAV) } else { $engine.SetInputToDefaultAudioDevice() }
} catch { Say @{ type = 'error'; code = 'NO_MIC' }; exit 4 }
Register-ObjectEvent $engine SpeechRecognized -SourceIdentifier rec | Out-Null
Register-ObjectEvent $engine SpeechHypothesized -SourceIdentifier hyp | Out-Null
Register-ObjectEvent $engine AudioLevelUpdated -SourceIdentifier lvl | Out-Null
Register-ObjectEvent $engine RecognizeCompleted -SourceIdentifier done | Out-Null
$engine.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Multiple)
Say @{ type = 'ready'; culture = $info.Culture.Name }
# Console.In blocks even when read 'async' on .NET Framework; the raw stream does not.
# Any input, or Maxwell closing the pipe, finishes the session.
$buffer = New-Object byte[] 64
$stdin = [Console]::OpenStandardInput().ReadAsync($buffer, 0, 64)
$stopping = $false
$last = [DateTime]::MinValue
while ($true) {
  if (-not $stopping -and $stdin.IsCompleted) { $stopping = $true; $engine.RecognizeAsyncStop() }
  $e = Wait-Event -Timeout 1
  if (-not $e) { continue }
  Remove-Event -EventIdentifier $e.EventIdentifier
  switch ($e.SourceIdentifier) {
    'rec' { $r = $e.SourceEventArgs.Result; if ($r.Confidence -ge 0.15) { Say @{ type = 'text'; text = $r.Text } } }
    'hyp' { Say @{ type = 'partial'; text = $e.SourceEventArgs.Result.Text } }
    'lvl' { $now = [DateTime]::UtcNow; if (($now - $last).TotalMilliseconds -ge 150) { $last = $now; Say @{ type = 'level'; level = $e.SourceEventArgs.AudioLevel } } }
    'done' { Say @{ type = 'end' }; exit 0 }
  }
}
`;

const MESSAGES = {
  NO_SPEECH: 'Windows speech recognition is not available on this PC.',
  NO_RECOGNIZER: 'Windows has no speech recognizer for your language. Add one in Windows Settings → Time & language → Speech, or use Windows voice typing (Win + H).',
  NO_MIC: 'No microphone is available, or Windows blocked it. Check Windows Settings → Privacy & security → Microphone, and allow desktop apps.',
  FAILED: 'Voice input stopped unexpectedly. Windows voice typing (Win + H) also works in the message box.'
};

// Spoken punctuation that the desktop recognizer leaves as words.
function tidy(text) {
  let t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  t = t.replace(/\s*\bnew paragraph\b\s*/gi, '\n\n').replace(/\s*\bnew line\b\s*/gi, '\n')
    .replace(/\s*\b(?:question mark)\b/gi, '?').replace(/\s*\bexclamation (?:mark|point)\b/gi, '!')
    .replace(/\s*\b(?:full stop)\b/gi, '.').replace(/\s+\bcomma\b/gi, ',').replace(/\s+\bperiod$/i, '.');
  return t.slice(0, 4000);
}

function windowsCulture() {
  const tag = Intl.DateTimeFormat().resolvedOptions().locale || 'en-US';
  return CULTURE.test(tag) ? tag : 'en-US';
}

// One session at a time. emit(event) receives {type:'state'|'text'|'partial'|'level'|'error', ...}.
function createVoice({ emit, run = spawn, now = () => Date.now(), env = process.env, culture = windowsCulture } = {}) {
  let child = null, timer = null, started = 0, heard = 0, ended = false;
  const send = event => { try { emit(event); } catch {} };
  function finish(error) {
    if (ended) return;
    ended = true;
    clearInterval(timer);
    timer = null;
    const was = child;
    child = null;
    try { was?.kill(); } catch {}
    if (error) send({ type: 'error', message: MESSAGES[error] || MESSAGES.FAILED });
    send({ type: 'state', listening: false });
  }
  function start(options = {}) {
    if (child) return { listening: true };
    const tag = typeof options.culture === 'string' && CULTURE.test(options.culture) ? options.culture : culture();
    const SystemRoot = env.SystemRoot || 'C:\\Windows';
    const exe = path.join(SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const childEnv = { SystemRoot, GAMBIT_CULTURE: tag, ...(options.wav && { GAMBIT_VOICE_WAV: options.wav }) };
    for (const key of ['windir', 'TEMP', 'TMP', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'PSModulePath']) if (env[key]) childEnv[key] = env[key];
    ended = false;
    started = heard = now();
    child = run(exe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', SCRIPT], { windowsHide: true, shell: false, env: childEnv, stdio: ['pipe', 'pipe', 'pipe'] });
    const mine = child;
    let buffer = '', failed = '';
    mine.stdout.setEncoding?.('utf8');
    mine.stdout.on('data', chunk => {
      buffer += chunk;
      if (buffer.length > 1_000_000) buffer = buffer.slice(-100_000);
      let at;
      while ((at = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, at).trim();
        buffer = buffer.slice(at + 1);
        if (!line.startsWith('{')) continue;
        let event;
        try { event = JSON.parse(line); } catch { continue; }
        if (event.type === 'ready') send({ type: 'state', listening: true, culture: String(event.culture || tag).slice(0, 20) });
        else if (event.type === 'text') { const text = tidy(event.text); heard = now(); if (text) send({ type: 'text', text }); }
        else if (event.type === 'partial') { heard = now(); send({ type: 'partial', text: String(event.text || '').slice(0, 300) }); }
        else if (event.type === 'level') send({ type: 'level', level: Math.max(0, Math.min(100, Number(event.level) || 0)) });
        else if (event.type === 'error') failed = Object.hasOwn(MESSAGES, event.code) ? event.code : 'FAILED';
        else if (event.type === 'end') { if (child === mine) finish(); }
      }
    });
    mine.stderr?.on('data', () => {});
    mine.on('error', () => { if (child === mine) finish('FAILED'); });
    mine.on('exit', code => { if (child === mine) finish(failed || (code ? 'FAILED' : '')); });
    timer = setInterval(() => {
      const t = now();
      if (t - heard > SILENCE_MS || t - started > LIMIT_MS) stop();
    }, 5000);
    timer.unref?.();
    send({ type: 'state', listening: true, starting: true });
    return { listening: true };
  }
  function stop() {
    const mine = child;
    if (!mine) return { listening: false };
    // Finish the phrase in progress, then make sure it ends.
    try { mine.stdin.end('stop\n'); } catch {}
    setTimeout(() => { if (child === mine) finish(); }, 2500).unref?.();
    return { listening: false };
  }
  return { start, stop, active: () => !!child, close: () => { if (child) finish(); } };
}

// Voice engine choice (0.69): Windows dictation, or offline Moonshine when
// chosen in Settings. A session keeps the engine it started with.
function createVoiceChoice({ windows, moonshine, choice }) {
  let current = null;
  const pick = () => (choice() === 'moonshine' ? moonshine() : windows);
  return {
    start(options) { if (current?.active()) return { listening: true }; current = pick(); return current.start(options); },
    stop() { return current ? current.stop() : { listening: false }; },
    active: () => !!current?.active(),
    close() { current?.close(); }
  };
}

module.exports = { createVoice, createVoiceChoice, tidy, windowsCulture, MESSAGES, SCRIPT };
