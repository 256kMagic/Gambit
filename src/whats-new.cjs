'use strict';
// Shown once after Maxwell starts a new version. Update with each release.
module.exports = {
  version: '0.82.2',
  items: [
    "Live checks no longer fail a check that passed. Windows can keep a check's temporary folder busy for a moment after OpenCode or another assistant finishes, and Maxwell recorded that cleanup error instead of the result. Run the OpenCode check again in Settings → Live checks.",
    "Setup's first page now says what Maxwell connects to: no telemetry, and an update check with GitHub when Maxwell starts, which you can turn off in Settings → Updates. Setup and the Installed apps list now name Michael Simpson as publisher.",
    "Maxwell's GitHub repository is now Nyquest-ai/maxwell. Updates come from it directly, and if Settings → Updates had saved the earlier Nyquest-ai/nyquest-maxwell or Gambit repository, Maxwell switches to the new name once. Older links and older copies of Maxwell still reach it through GitHub's redirect.",
    "Each assistant now starts with a daily send budget of 200 instead of 50, so the usage warning appears at 160 sends. Budgets you already saved are kept; change one with the edit button next to the assistant in Usage or Connections.",
    "Nyquest and Local model are always listed in the Assistants sidebar (as well as Ctrl + K and Compare), even before checking a local server. Adding Grok Build and OpenCode had pushed them out of the default list. Auto-fallback still skips Local model until you use it.",
    "A running swarm now holds only its own chat. Open other chats, send messages and get replies while the team works; other chats show that a swarm is running, with View tasks, and Stop in the swarm's chat stops it. The Easy Swarm live check no longer takes over your chat.",
    "Usage → Diagnostics now records a frozen window or a blocked background process, with how long it lasted, and every Create picture request with Google's HTTP status, so a failure shows whether it was a quota limit, access, Google's capacity or Maxwell. Folders an earlier live check could not remove are cleared on the next start.",
    "MAXWELL.md is now sent only as you approved it. If the file changes outside Maxwell, for example because an assistant with Full access wrote to it, assistants stop getting it until you review the new text and choose Use it. Settings → Diagnostics can now remove the old profile copies kept since 0.76."
  ]
};
