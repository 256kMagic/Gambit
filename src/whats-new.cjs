'use strict';
// Shown once after Nyquest Maxwell starts a new version. Update with each release.
module.exports = {
  version: '0.48.1',
  items: [
    "Fixed: installing Claude Code, Antigravity or Grok Build from Connections stopped with an error in the install window. It now runs WinGet as intended.",
    "Gambit is now Nyquest Maxwell: a new name, a new logo in every theme, and a new home screen. Your chats, settings, projects and shortcuts carried over. The project now lives at github.com/Nyquest-ai/nyquest-maxwell.",
    "One-click updates: when an update is available, choose Update now. Nyquest Maxwell downloads and checks it, closes, installs with no Setup pages to click through, and reopens with your chats, tabs, panels and window where they were.",
    "A calmer layout: the sidebar shows New chat, Search, Inbox, Projects and Swarm, with everything else under More, so more of your conversations fit. Assistants that are not set up wait behind one link.",
    "Easy swarms: type /swarm and a goal, or press Ctrl + G, pick Ask the room, Code on branches, Build + Review or Research, and start. No project needed; Nyquest Maxwell remembers your team, and finished branches show Run check, Merge and Discard on each card.",
    "Nyquest Maxwell is open source under the Apache License 2.0. The README now has a privacy statement listing every connection Nyquest Maxwell makes, and SECURITY.md says how to report a security problem privately.",
    "Grok Build reads pictures: pictures you attach or paste now go to Grok Build too, as they already do for Claude Code, Codex and the API assistants. This needs a Grok Build version with --prompt-file; an older one says so.",
    "Project memory: keep notes for a project folder, such as conventions and decisions, and every assistant gets them in every chat on that folder. Open it from Shared context, or select part of a reply and choose Remember.",
  ]
};
