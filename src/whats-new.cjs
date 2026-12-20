'use strict';
// Shown once after Nyquest Maxwell starts a new version. Update with each release.
module.exports = {
  version: '0.50.0',
  items: [
    "Assistant options: the ✦ button beside the access level turns on Plan mode (a plan, no edits), Web search below Full access, Subagents and Grok memory for the coding assistant in this chat. Grok Build also gets reasoning effort levels.",
    "Ctrl + K forgives typos: it finds prefixes and near misses, ranks the closest match first, and now searches pinned notes and project memory as well as every message.",
    "Colab guardrails: a reminder when a hosted runtime has run no cell for 15 minutes (5 to 120, or off), an optional CU/hr estimate shown beside your balance, a daily cell-run cap, a confirmation before GPU or TPU cells on a low balance, and which project owns the connection.",
    "Fixed: installing Claude Code, Antigravity or Grok Build from Connections stopped with an error in the install window. It now runs WinGet as intended.",
    "Gambit is now Nyquest Maxwell: a new name, a new logo in every theme, and a new home screen. Your chats, settings, projects and shortcuts carried over. The project now lives at github.com/Nyquest-ai/nyquest-maxwell.",
    "One-click updates: when an update is available, choose Update now. Nyquest Maxwell downloads and checks it, closes, installs with no Setup pages to click through, and reopens with your chats, tabs, panels and window where they were.",
    "A calmer layout: the sidebar shows New chat, Search, Inbox, Projects and Swarm, with everything else under More, so more of your conversations fit. Assistants that are not set up wait behind one link.",
    "Easy swarms: type /swarm and a goal, or press Ctrl + G, pick Ask the room, Code on branches, Build + Review or Research, and start. No project needed; Nyquest Maxwell remembers your team, and finished branches show Run check, Merge and Discard on each card.",
  ]
};
