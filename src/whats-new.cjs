'use strict';
// Shown once after Maxwell starts a new version. Update with each release.
module.exports = {
  version: '0.73.0',
  items: [
    "Better file reading: OCR can now also read one of 17 more languages, such as German, French, Spanish, Chinese or Japanese (Settings → OCR also reads; the model downloads once and is checked). Word files now show pictures in tables, text boxes, headers and footers too.",
    "Security update: Maxwell now runs on Electron 44.13.3, which includes Chromium's mitigation for compromised eMudhra intermediate certificates, and its build tools are updated. npm audit reports no known vulnerabilities.",
    "Live checks: Settings → Live checks walks you through the checks that need your real accounts, a real repository or your voice, such as Grok Build pictures, OpenCode, Moonshine and an Easy Swarm merge. Record Pass, Fail or Skip with a note, and copy a report.",
    "Releases are now built in the open: a GitHub Actions workflow runs every check and UI test, builds Setup from the tagged source with pinned tools and publishes it with its checksum. Code signing through the SignPath Foundation is ready to switch on once approved.",
    "Offline Moonshine voice: choose Settings → Voice input → Moonshine for more accurate English dictation entirely on this PC. The 44 MB model downloads once, the first time you use voice with it; audio is never saved or sent.",
    "OpenCode joins as an optional fifth coding assistant. Install it from Connections, sign in to the providers you want, and Maxwell asks before each of its changes and commands.",
    "Offline OCR: scanned PDFs and pictures in Open files now offer Read text (OCR). Maxwell reads the text on this PC, with no network, and shows it ready to attach after you check it.",
    "Starter MCP servers: in Plugins & MCP, Shared MCP now lists Files, Git, Fetch, GitHub, Memory, Sequential thinking and Time. Set up fills in the server form with a pinned version for you to check and save; connecting still asks first, and you approve every tool call."
  ]
};
