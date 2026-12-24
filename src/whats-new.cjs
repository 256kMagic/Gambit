'use strict';
// Shown once after Maxwell starts a new version. Update with each release.
module.exports = {
  version: '0.84.1',
  items: [
    "Antigravity chats brought in from the Antigravity desktop app now send. The Antigravity CLI that Maxwell runs cannot open the desktop app's conversations and answered \"trajectory not found\"; Maxwell now sends the chat's turns in a new session instead. Chats you already brought in are fixed on their next send.",
    "Chats now live at right. The right panel has two tabs: Chats lists every conversation with the mark of where it came from (the assistant you used in Maxwell, or Claude Code, Codex, Grok Build, Antigravity, OpenCode, ChatGPT, Claude, Grok or Gemini for chats you brought in), sorted by Recent, Name, Source or Project, with a filter; click one to switch. Assistants holds the assistant list and shared context as before. All chats in the sidebar opens the Chats tab.",
    "Bring everything into Maxwell: one button (Settings → Bring in, the new-chat screen or Ctrl + K) finds your Claude Code, Codex, Grok Build, Antigravity and OpenCode history on this PC, and web exports you put in Documents\\Maxwell\\Imports, and adds each conversation as a chat in its project folder. Claude Code, Codex, Grok Build and Antigravity chats continue their original session when you send. It can also put the other assistants' own app shortcuts away, with Restore to bring them back.",
    "Swarms, branch merges and Commit now say how to set your git name and email when git does not know them, instead of git's own error.",
    "Live checks no longer fail a check that passed. Windows can keep a check's temporary folder busy for a moment after OpenCode or another assistant finishes, and Maxwell recorded that cleanup error instead of the result. Run the OpenCode check again in Settings → Live checks.",
    "Setup's first page now says what Maxwell connects to: no telemetry, and an update check with GitHub when Maxwell starts, which you can turn off in Settings → Updates. Setup and the Installed apps list now name Michael Simpson as publisher.",
    "Maxwell's GitHub repository is now Nyquest-ai/maxwell. Updates come from it directly, and if Settings → Updates had saved the earlier Nyquest-ai/nyquest-maxwell or Gambit repository, Maxwell switches to the new name once. Older links and older copies of Maxwell still reach it through GitHub's redirect.",
    "Each assistant now starts with a daily send budget of 200 instead of 50, so the usage warning appears at 160 sends. Budgets you already saved are kept; change one with the edit button next to the assistant in Usage or Connections.",
  ]
};
