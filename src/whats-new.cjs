'use strict';
// Shown once after Gambit starts a new version. Update with each release.
module.exports = {
  version: '0.29.0',
  items: [
    "OpenAI, Anthropic, Grok, Nyquest and local models can now read, search and, with Project edits, change files in the chat’s project, with Review and undo.",
    "Settings → Updates says when this Gambit runs from a portable folder, and Setup asks before replacing its shortcuts instead of refusing.",
    "Grok joins Gambit: Connections → Grok API takes an xAI API key and lists the Grok models it can use. Grok can take part in handoffs, Swarm, reviews and scheduled tasks.",
    "Connections → Install and sign in: Gambit installs Claude Code or Antigravity with the publisher’s WinGet package, then opens its sign-in.",
    "Codex and Claude Code reach your reviewed tools directly: up to 50 reviewed calls in one reply, without restarting. Every call still asks for your approval.",
    "Project command approvals show a risk level. On Telegram, High-risk commands can be denied but approved only in Gambit, and the command line can be included if you choose."
  ]
};
