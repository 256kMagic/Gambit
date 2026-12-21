'use strict';
// Shown once after Maxwell starts a new version. Update with each release.
module.exports = {
  version: '0.64.0',
  items: [
    "Built-in web browser: press Ctrl + K and choose Open web browser for an address bar, back and forward, search and developer tools (F12), in a private session. Previews of your dev server now have a Console with the page's errors and logs, and Add to chat message puts them in your message.",
    "Nyquest Maxwell is now simply Maxwell, all the way down: the app is Maxwell.exe in Programs\\Maxwell, your profile is in AppData\\Roaming\\Maxwell, and your shortcuts are Maxwell. Your chats, settings and keys came along. If you pinned the old app to the taskbar, pin Maxwell again.",
    "Built-in console: Setup now installs the terminal, so the icon beside Send opens Codex, Claude Code, Antigravity and now Grok Build. Press Ctrl + ` (or Ctrl + K, Open PowerShell) for a PowerShell console in the chat's project folder, and add any output to your message.",
    "Bring Codex Cloud changes here: in a Codex chat with a project, choose Cloud changes in the options or Ctrl + K, enter the task ID or link, look at the files it changes, and Apply. The changes arrive as a turn with Undo.",
    "Antigravity can see pictures: attach a screenshot in an Antigravity chat and it goes through Antigravity's ACP mode when your version supports it, with the chat's usual access. Commands stay off in a reply with pictures unless per-command review is on.",
    "More API tools in the Tool library: Claude Web fetch and Gemini URL context read the pages linked in your message and show what they read, Grok X Search searches posts on X and links them, and Grok can now run code.",
    "Gemini tools: in the Tool library, Google Search lets Gemini answer with sources and links to the searches it ran, and Code execution runs Python in a Google sandbox and saves a chart it draws. With the reasoning summary on in Settings, Gemini replies show their thought summary too.",
    "Gemini API: Google's Gemini models are now an API connection next to OpenAI, Claude and Grok. It uses the Gemini key you saved in Create, lists the models your key can use with Save & check, takes pictures and offers effort levels on Gemini 4 Neon, Carbon, Hydrogen and Gemini Helium.",
  ]
};
