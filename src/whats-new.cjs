'use strict';
// Shown once after Nyquest Maxwell starts a new version. Update with each release.
module.exports = {
  version: '0.59.0',
  items: [
    "More API tools in the Tool library: Claude Web fetch and Gemini URL context read the pages linked in your message and show what they read, Grok X Search searches posts on X and links them, and Grok can now run code.",
    "Gemini tools: in the Tool library, Google Search lets Gemini answer with sources and links to the searches it ran, and Code execution runs Python in a Google sandbox and saves a chart it draws. With the reasoning summary on in Settings, Gemini replies show their thought summary too.",
    "Gemini API: Google's Gemini models are now an API connection next to OpenAI, Claude and Grok. It uses the Gemini key you saved in Create, lists the models your key can use with Save & check, takes pictures and offers effort levels on Gemini 4 Neon, Carbon, Hydrogen and Gemini Helium.",
    "Import chat now reads Grok exports (prod-grok-backend.json) and your Gemini activity from Google Takeout (MyActivity.json), so conversations from every assistant can continue here.",
    "API assistants: Grok can search the web, OpenAI and Grok Imagine can draw pictures from the Tool library, and Settings can show a reasoning summary under replies and send attached PDFs to OpenAI and Claude as documents.",
    "Antigravity can run its own commands with your approval: with Project edits, turn on the command option in the access dialog, and each command Antigravity wants to run waits for your Approve or Deny.",
    "Cloud work: turn on Codex Cloud in a Codex chat's ✦ options to run replies in the cloud (Nyquest Maxwell asks before each send), or send a message to a Claude cloud session with Cloud session… in a Claude Code chat.",
    "Grok Build sessions can be imported: choose Import chat and a chat_history.jsonl from your .grok\\sessions folder. Grok Build's model picker now shows each model's own effort levels, such as Extra High.",
  ]
};
