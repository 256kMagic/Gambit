'use strict';
// Shown once after Gambit starts a new version. Update with each release.
module.exports = {
  version: '0.30.0',
  items: [
    "Long chats: Summarize earlier turns (or /compact) sends a summary instead of excerpts. Handoffs include AGENTS.md or CLAUDE.md where an assistant would miss it, and show a token estimate.",
    "OpenAI, Anthropic, Grok, Nyquest and local models can now read, search and, with Project edits, change files in the chat’s project, with Review and undo.",
    "Settings → Updates says when this Gambit runs from a portable folder, and Setup asks before replacing its shortcuts instead of refusing.",
    "Grok joins Gambit: Connections → Grok API takes an xAI API key and lists the Grok models it can use. Grok can take part in handoffs, Swarm, reviews and scheduled tasks.",
    "Connections → Install and sign in: Gambit installs Claude Code or Antigravity with the publisher’s WinGet package, then opens its sign-in.",
    "Codex and Claude Code reach your reviewed tools directly: up to 50 reviewed calls in one reply, without restarting. Every call still asks for your approval."
  ]
};
