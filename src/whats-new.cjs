'use strict';
// Shown once after Maxwell starts a new version. Update with each release.
module.exports = {
  version: '0.80.1',
  items: [
    "Usage → Diagnostics now records a frozen window or a blocked background process, with how long it lasted, and every Create picture request with Google's HTTP status, so a failure shows whether it was a quota limit, access, Google's capacity or Maxwell. Live checks now say Easy Swarm takes about a minute and other chats wait, and folders an earlier check could not remove are cleared on the next start.",
    "MAXWELL.md is now sent only as you approved it. If the file changes outside Maxwell, for example because an assistant with Full access wrote to it, assistants stop getting it until you review the new text and choose Use it. Settings → Diagnostics can now remove the old profile copies kept since 0.76.",
    "The Maxwell folder: Documents\\Maxwell is now Maxwell's home. Projects live there, chats without a project work in Maxwell\\Chats, and MAXWELL.md in it is shared context every assistant gets at the start of a conversation. Edit it from Settings or Ctrl + K.",
    "Updates: if Settings → Updates still named the old Gambit repository from an earlier version, Maxwell now uses Nyquest-ai/nyquest-maxwell directly instead of relying on GitHub to redirect the old name, and clears the unused update folder saved with it.",
    "Fix: Codex could not create or change files in your projects on Windows with the current Codex app; it can again. Settings → Live checks can now run the Easy Swarm check too: two of your coding assistants each work on a branch of a throwaway repository and both are merged.",
    "Maxwell now runs on Electron 45. Your profile is protected with a profile key that Windows guards for your account; the first start converts it and keeps an untouched copy in Profile before 0.76. Every release is now checked by all of Maxwell's UI tests on GitHub.",
    "Live checks now run themselves: in Settings → Live checks, Run (or Run all) checks OCR, Grok Build pictures, OpenCode, a starter MCP server and Moonshine for real on this PC and records the result. Settings' page buttons now sit in one row at the top.",
    "A Swarm button beside the message box: type a goal and press it to hand the message to a team of assistants, the same as /swarm. Create now names the real downloads folder (Maxwell, or your existing Gambit folder)."
  ]
};
