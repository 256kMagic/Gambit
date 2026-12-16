'use strict';
// Shown once after Gambit starts a new version. Update with each release.
module.exports = {
  version: '0.20.2',
  items: [
    '“Close and update” now waits until Gambit has fully closed before starting Setup.',
    'Updates find git even when Gambit starts without it on the PATH, wait longer for Git Credential Manager, and say why a GitHub sign-in could not be used.',
    'Windows notifications when a reply finishes, fails or needs approval in another chat or while Gambit is in the background. Click one to open the chat. Turn them off in Settings.',
    'Settings → Updates shows download progress, and Gambit tells you when it has been updated.',
    'Review and undo: comment on lines, ask another assistant to review, and commit a reply’s changes in git projects (0.19).',
    'Updates use this PC’s git sign-in for a private repository, with no token to enter (0.19.1).'
  ]
};
