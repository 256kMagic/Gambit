'use strict';
// Shown once after Gambit starts a new version. Update with each release.
module.exports = {
  version: '0.25.0',
  items: [
    "Scheduled tasks: an assistant answers a saved prompt on a schedule, read-only, in the task’s own chat.",
    "Each task can have a daily cost cap. Runs respect send budgets and spending limits and are skipped, never queued, when a limit is reached.",
    "Approve tool calls from another device through an SSH relay (0.24).",
    "Swarms and single chats can work on git branches (0.22–0.23), and Usage → Spending estimates costs (0.21)."
  ]
};
