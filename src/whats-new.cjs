'use strict';
// Shown once after Gambit starts a new version. Update with each release.
module.exports = {
  version: '0.36.0',
  items: [
    "Grok Build joins Codex, Claude Code and Antigravity as a coding assistant. Connections → Grok Build → Install and sign in sets it up; access levels, undo, Swarm and Compare work as for the others.",
    "Open anything: Excel as a grid with sheet tabs, Word and Markdown formatted, PowerPoint slide by slide and CSV as a grid, with no extra tools. PDFs open in the new Gambit viewer, links can too (Settings → Open links in), and local HTML pages render with scripts off.",
    "Keep working while a reply runs: Settings, themes and other chats always work. Type an update and choose Send next, or Stop & send to change direction with what the assistant had done so far.",
    "Continue on another assistant: choose fallbacks in Settings. A request refused for a usage or rate limit before anything ran goes to the next assistant, and the reply says so.",
    "Tasks from Telegram: message your bot to give work to the Telegram chat in Gambit and get the reply back. Inbox in the sidebar gathers approvals, finished replies, failed checks and comparisons.",
    "Compare: send one task to two or three assistants, each on its own branch. See their checks, changes and replies side by side, then keep the best one.",
    "Check after edits: set a command such as npm test in the access window. Gambit runs it when a reply changes files, shows the result, and can send failures back to fix.",
    "Long chats: Summarize earlier turns (or /compact) sends a summary instead of excerpts. Handoffs include AGENTS.md or CLAUDE.md where an assistant would miss it, and show a token estimate."
  ]
};
