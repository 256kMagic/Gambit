'use strict';
// Shown once after Gambit starts a new version. Update with each release.
module.exports = {
  version: '0.39.0',
  items: [
    "Maths and diagrams: formulas written as $…$ or $$…$$ are typeset, and ```mermaid blocks are drawn as flowcharts, sequence diagrams and more. Code shows a diagram's source; nothing in either can run.",
    "Preview your app: when a reply mentions a local address such as localhost:3000, choose Preview to open it in a Gambit window. Attach screenshot puts the page in your next message, and it reloads after a reply changes files.",
    "Ctrl + K searches everything: chats and their messages, actions, assistants, models, settings and projects. Code in replies and code files is now highlighted.",
    "Grok Build joins Codex, Claude Code and Antigravity as a coding assistant. Connections → Grok Build → Install and sign in sets it up; access levels, undo, Swarm and Compare work as for the others.",
    "Open anything: Excel as a grid with sheet tabs, Word and Markdown formatted, PowerPoint slide by slide and CSV as a grid, with no extra tools. PDFs open in the new Gambit viewer, links can too (Settings → Open links in), and local HTML pages render with scripts off.",
    "Keep working while a reply runs: Settings, themes and other chats always work. Type an update and choose Send next, or Stop & send to change direction with what the assistant had done so far.",
    "Continue on another assistant: choose fallbacks in Settings. A request refused for a usage or rate limit before anything ran goes to the next assistant, and the reply says so.",
    "Tasks from Telegram: message your bot to give work to the Telegram chat in Gambit and get the reply back. Inbox in the sidebar gathers approvals, finished replies, failed checks and comparisons."
  ]
};
