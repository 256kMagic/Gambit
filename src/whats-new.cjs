'use strict';
// Shown once after Gambit starts a new version. Update with each release.
module.exports = {
  version: '0.34.0',
  items: [
    "Continue on another assistant: choose fallbacks in Settings. A request refused for a usage or rate limit before anything ran goes to the next assistant, and the reply says so.",
    "Tasks from Telegram: message your bot to give work to the Telegram chat in Gambit and get the reply back. Inbox in the sidebar gathers approvals, finished replies, failed checks and comparisons.",
    "Compare: send one task to two or three assistants, each on its own branch. See their checks, changes and replies side by side, then keep the best one.",
    "Check after edits: set a command such as npm test in the access window. Gambit runs it when a reply changes files, shows the result, and can send failures back to fix.",
    "Long chats: Summarize earlier turns (or /compact) sends a summary instead of excerpts. Handoffs include AGENTS.md or CLAUDE.md where an assistant would miss it, and show a token estimate.",
    "OpenAI, Anthropic, Grok, Nyquest and local models can now read, search and, with Project edits, change files in the chat’s project, with Review and undo."
  ]
};
