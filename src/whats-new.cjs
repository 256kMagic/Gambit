'use strict';
// Shown once after Gambit starts a new version. Update with each release.
module.exports = {
  version: '0.27.0',
  items: [
    "Grok joins Gambit: Connections → Grok API takes an xAI API key and lists the Grok models it can use. Grok can take part in handoffs, Swarm, reviews and scheduled tasks.",
    "Connections → Install and sign in: Gambit installs Claude Code or Antigravity with the publisher’s WinGet package, then opens its sign-in.",
    "Codex and Claude Code reach your reviewed tools directly: up to 50 reviewed calls in one reply, without restarting. Every call still asks for your approval.",
    "Project command approvals show a risk level. On Telegram, High-risk commands can be denied but approved only in Gambit, and the command line can be included if you choose.",
    "Approve tool calls and project commands from Telegram: Settings → Telegram connects your own bot. The first answer wins.",
    "Scheduled tasks: an assistant answers a saved prompt on a schedule, read-only, in the task’s own chat.",
    "Each task can have a daily cost cap. Runs respect send budgets and spending limits and are skipped, never queued, when a limit is reached.",
    "Swarms and single chats can work on git branches (0.22–0.23), and Usage → Spending estimates costs (0.21)."
  ]
};
