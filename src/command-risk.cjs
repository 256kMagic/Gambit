'use strict';
// A cautious first look at a reviewed project command, shown beside it in
// Nyquest Maxwell and on Telegram. It is a hint for the person reviewing, not a
// sandbox: anything unrecognised is at least Medium, and High covers commands
// that delete, publish, rewrite git history, reach the network, run downloaded
// or encoded code, stop processes or change system settings. High-risk
// commands can only be approved in Nyquest Maxwell itself.

const HIGH = [
  [/\brm\b|\brmdir\b|\brd\b|\bdel\b|\berase\b|remove-item|\bri\b|clear-content|\bunlink\b|\bshred\b|\bformat(\.com)?\s+[a-z]:|format-volume|\bdiskpart\b|cipher\s+\/w/, 'deletes files'],
  [/\bgit\b.*\b(clean|filter-branch|filter-repo|update-ref|reflog\s+expire|gc\s+--prune)\b|\bgit\b.*\breset\b.*--hard|\bgit\b.*\b(branch|tag)\b.*\s-(d|D|-delete)\b|\bgit\b.*\bcheckout\b.*\s--\s|\bgit\b.*\b(restore|stash\s+(drop|clear))\b|\bgit\b.*\brebase\b/, 'changes or discards git history'],
  [/\bgit\b.*\bpush\b|\b(npm|pnpm|yarn)\b.*\b(publish|unpublish|deprecate)\b|\bgh\b|\btwine\b|\bdocker\b.*\bpush\b|\bvsce\b.*\bpublish\b/, 'publishes or sends work online'],
  [/\bcurl\b|\bwget\b|invoke-webrequest|\biwr\b|invoke-restmethod|\birm\b|start-bitstransfer|\bbitsadmin\b|\bcertutil\b|\bssh\b|\bscp\b|\bsftp\b|\brsync\b|\bftp\b|\bnc\b|\bncat\b|\btelnet\b/, 'reaches the network'],
  [/invoke-expression|\biex\b|-enc(odedcommand)?\b|frombase64string|\bmshta\b|\brundll32\b|\bregsvr32\b|\bwscript\b|\bcscript\b|\bbash\b\s+-c|\bsh\b\s+-c|\bpowershell(\.exe)?\b|\bpwsh\b|\bcmd(\.exe)?\b\s+\/[ck]/, 'runs code it builds or downloads'],
  [/stop-process|\btaskkill\b|\bkill\b|\bpkill\b|\bshutdown\b|restart-computer|stop-computer|\bsc(\.exe)?\s+(stop|delete|config)\b|stop-service|set-service/, 'stops processes or the computer'],
  [/\breg(\.exe)?\s+(add|delete|import)\b|set-itemproperty|new-itemproperty|\bsetx\b|set-executionpolicy|\bicacls\b|\btakeown\b|\bchmod\b|\bchown\b|\bsudo\b|\brunas\b|\bschtasks\b|register-scheduledtask|\bnetsh\b|\bbcdedit\b|\bwinget\b|\bchoco\b|\bmsiexec\b/, 'changes system settings or permissions'],
  [/[a-z]:\\windows|\$env:(windir|systemroot)|%(windir|systemroot)%|\\system32\\/, 'touches Windows system folders']
];

// Plain inspection commands. Low only when the whole command is one of these,
// with no chaining, pipes, redirects or substitutions.
const LOW = /^(git\s+(status|diff|log|show|blame|rev-parse|ls-files|describe|shortlog|remote\s+-v|branch(\s+(-a|-r|-v|-vv|--list|--show-current))*)\b|ls|dir|pwd|cat|type|head|tail|wc|rg|grep|findstr|find\s+\S+\s+-name|where|which|tree|get-childitem|gci|get-content|gc|get-location|select-string|test-path|node\s+(-v|--version)|npm\s+(-v|--version|ls|list|view|outdated)|python3?\s+(-v|--version)|py\s+--version)(\s|$)/;
const CHAIN = /[;&|<>`]|\$\(|\r|\n/;

function assess(command) {
  const text = String(command ?? '').trim();
  const lower = text.toLowerCase();
  if (!text) return { level: 'medium', why: 'empty command' };
  for (const [pattern, why] of HIGH) if (pattern.test(lower)) return { level: 'high', why };
  if (!CHAIN.test(text) && LOW.test(lower)) return { level: 'low', why: 'only reads the project' };
  if (CHAIN.test(text)) return { level: 'medium', why: 'combines several commands or redirects output' };
  return { level: 'medium', why: 'may build, test or change project files' };
}

const label = level => ({ low: 'Low', medium: 'Medium', high: 'High' }[level] || 'Medium');

module.exports = { assess, label };
