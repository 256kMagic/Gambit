'use strict';
// Shown once after Maxwell starts a new version. Update with each release.
module.exports = {
  version: '0.77.0',
  items: [
    "Fix: Codex could not create or change files in your projects on Windows with the current Codex app; it can again. Settings → Live checks can now run the Easy Swarm check too: two of your coding assistants each work on a branch of a throwaway repository and both are merged.",
    "Maxwell now runs on Electron 45. Your profile is protected with a profile key that Windows guards for your account; the first start converts it and keeps an untouched copy in Profile before 0.76. Every release is now checked by all of Maxwell's UI tests on GitHub.",
    "Live checks now run themselves: in Settings → Live checks, Run (or Run all) checks OCR, Grok Build pictures, OpenCode, a starter MCP server and Moonshine for real on this PC and records the result. Settings' page buttons now sit in one row at the top.",
    "A Swarm button beside the message box: type a goal and press it to hand the message to a team of assistants, the same as /swarm. Create now names the real downloads folder (Maxwell, or your existing Gambit folder).",
    "Better file reading: OCR can now also read one of 17 more languages, such as German, French, Spanish, Chinese or Japanese (Settings → OCR also reads; the model downloads once and is checked). Word files now show pictures in tables, text boxes, headers and footers too.",
    "Security update: Maxwell now runs on Electron 44.13.3, which includes Chromium's mitigation for compromised eMudhra intermediate certificates, and its build tools are updated. npm audit reports no known vulnerabilities.",
    "Live checks: Settings → Live checks walks you through the checks that need your real accounts, a real repository or your voice, such as Grok Build pictures, OpenCode, Moonshine and an Easy Swarm merge. Record Pass, Fail or Skip with a note, and copy a report.",
    "Releases are now built in the open: a GitHub Actions workflow runs every check and UI test, builds Setup from the tagged source with pinned tools and publishes it with its checksum. Code signing through the SignPath Foundation is ready to switch on once approved."
  ]
};
