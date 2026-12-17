'use strict';
// Shown once after Gambit starts a new version. Update with each release.
module.exports = {
  version: '0.21.0',
  items: [
    "Usage → Spending: estimated cost per assistant, model, chat and project, from the tokens each reply reports. Built-in list prices can be overridden.",
    "Daily and monthly dollar limits for the OpenAI API, Claude API and Nyquest, with a warning and an optional stop. CLI sign-ins show API-equivalent value only.",
    "Gambit refuses to start a second agent editing a folder that another chat is already editing.",
    "Crashes and unhandled errors are recorded under Usage → Diagnostics, with paths, addresses and names removed.",
    "Windows notifications when a reply finishes, fails or needs approval elsewhere (0.20)."
  ]
};
