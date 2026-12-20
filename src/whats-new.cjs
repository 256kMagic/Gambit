'use strict';
// Shown once after Nyquest Maxwell starts a new version. Update with each release.
module.exports = {
  version: '0.55.0',
  items: [
    "API assistants: Grok can search the web, OpenAI and Grok Imagine can draw pictures from the Tool library, and Settings can show a reasoning summary under replies and send attached PDFs to OpenAI and Claude as documents.",
    "Antigravity can run its own commands with your approval: with Project edits, turn on the command option in the access dialog, and each command Antigravity wants to run waits for your Approve or Deny.",
    "Cloud work: turn on Codex Cloud in a Codex chat's ✦ options to run replies in the cloud (Nyquest Maxwell asks before each send), or send a message to a Claude cloud session with Cloud session… in a Claude Code chat.",
    "Grok Build sessions can be imported: choose Import chat and a chat_history.jsonl from your .grok\\sessions folder. Grok Build's model picker now shows each model's own effort levels, such as Extra High.",
    "Codex review: in a Codex chat with a project, Ctrl + K → Codex review checks uncommitted changes, a branch or a commit in Codex's own review mode and lists findings by priority. Branching from the latest reply now keeps the assistant's own session.",
    "Assistant options: the ✦ button beside the access level turns on Plan mode (a plan, no edits), Web search below Full access, Subagents and Grok memory for the coding assistant in this chat. Grok Build also gets reasoning effort levels.",
    "Ctrl + K forgives typos: it finds prefixes and near misses, ranks the closest match first, and now searches pinned notes and project memory as well as every message.",
    "Colab guardrails: a reminder when a hosted runtime has run no cell for 15 minutes (5 to 120, or off), an optional CU/hr estimate shown beside your balance, a daily cell-run cap, a confirmation before GPU or TPU cells on a low balance, and which project owns the connection.",
  ]
};
