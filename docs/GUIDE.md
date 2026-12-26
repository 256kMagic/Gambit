# Maxwell user guide

Everything in Maxwell, step by step. For a quick tour with screenshots, see the [README](../README.md). For installing from source, see [Windows setup](../SETUP.md).

## Tool reference

[Browse all 406 entries offline](../Gambit-Tools.html) by opening the file locally. This index covers the built-in tools. Use **Plugins & MCP** for the current provider catalogs.

| Location | Entries | Operation |
|---|---:|---|
| Maxwell | 26 | Conversation, context, model, browser and appearance actions. Includes Create and three [Google media tools](../Google-Media.md) with account and API options. |
| [Shared chat](../API-TOOLS.md) | 14 | OpenAI, Claude or Grok API web search, Google Search for the Gemini API, Claude web fetch and Gemini URL context, Grok X Search, OpenAI, Claude, Grok and Gemini code execution, OpenAI and Grok pictures, plus Nyquest live web data. Requires the relevant API connection and a compatible model. Review costs and context before sending. |
| [Terminal](../CLI-TOOLS.md) | 247 | 178 command drafts and 69 manual guides. Insert places the command in an interactive CLI. You decide when to press Enter. |
| [Web app](../WEB-TOOLS.md) | 117 | 80 shortcuts to specific pages and 37 guides to features within provider menus. Some use the same URL. |
| Desktop app | 11 | Five Windows launch actions and six desktop feature guides. ChatGPT and Codex share a Windows app here. The Nyquest Windows entry is an installed browser app. IDs reflect this PC. |

Feature availability varies with provider version, region, account and organization. A listing does not guarantee access. Browser opening for answer citations requires confirmation. External websites and apps have their own permissions.

## Get started

1. For a source checkout, follow [Windows setup](../SETUP.md) first. Run `dist\Maxwell\Maxwell.exe` and keep `dist\Maxwell` and `dist\tools` together. Open **Connections** to check the providers you use.
2. Pick an assistant in the **Assistants** tab at right and type a message. Press **Enter** to send or **Shift + Enter** for a line break. Use **Ctrl + N** for a new chat. **Ctrl + K** opens search and commands: chats and the text of their messages, actions, assistants, models, settings and projects. Use the arrow keys and **Enter**; **Esc** closes it.
3. To continue elsewhere, wait for this chat's reply and click a different assistant in the same conversation. The draft, completed replies, project folder, notes and attached text remain in place. The first send across providers opens a review. Check the text, then choose **Send to** the new assistant. Switch back the same way.
4. To resume existing work, choose **Import chat**. Use an unzipped ChatGPT, Claude or Grok JSON export (Grok's is `prod-grok-backend.json`), Gemini's `My Activity/Gemini Apps/MyActivity.json` from Google Takeout (choose JSON as the activity format), one Codex, Claude Code or Grok Build JSONL session (Grok Build keeps them as `chat_history.jsonl` under `%USERPROFILE%\.grok\sessions`), a JSON message array or UTF-8 TXT or Markdown. Choose a conversation and check the visible text. Importing never sends it. Use the title menu for rename, favorite, Markdown export or deletion.

### Bring everything into Maxwell

To move to Maxwell from the assistants you already use, choose **Bring everything in** on a new chat, **Settings → Bring in**, or **Ctrl + K** → *Bring everything into Maxwell*. Maxwell scans this PC and shows what it found before changing anything:

- **Claude Code, Codex, Grok Build, Antigravity and OpenCode history.** Each conversation becomes a chat with that assistant, in the project folder it worked in. Their files are only read, so an assistant working at the time is not disturbed, and their full history stays where it is.
- **Recent turns, and the whole session.** A chat keeps its last 60 turns, up to about 96,000 characters, with long replies shortened. A notice says how many earlier turns stay in the assistant's own history. Claude Code, Codex, Grok Build and Antigravity CLI chats continue the original session when you send, so the assistant still has everything. Conversations from the Antigravity desktop app, and OpenCode chats, bring their text: Maxwell's Antigravity CLI cannot open the desktop app's conversations, so the first send includes the chat's turns instead.
- **Antigravity's artifacts.** Its plans, walkthroughs and other Markdown artifacts are attached to the chat as file snapshots.
- **Web chats.** ChatGPT, Claude, Grok and Gemini keep your history on their sites. Request an export from each, then put the ZIP, or its `conversations.json` (Grok: `prod-grok-backend.json`; Gemini: `My Activity/Gemini Apps/MyActivity.json` from Google Takeout), in **Documents\Maxwell\Imports** and choose **Scan again**. A web chat continues on the matching assistant: ChatGPT on Codex, Claude on Claude, Grok on Grok Build and Gemini on Antigravity.
- **What is left out:** sessions Maxwell started itself, helper threads inside another session (subagents, Codex reviews), sessions in temporary folders, sessions with no readable text, (0.86) sessions you archived in Codex or OpenCode, and (0.87) conversations you deleted or archived in the Claude, Codex or Antigravity desktop app.

Choose the assistants and how far back to go, then **Bring in**. Run it again whenever you like: it adds only new conversations, updates chats you have not continued in Maxwell, and never brings back a chat you deleted. Skills need no copying: each assistant keeps using its own when Maxwell runs it, and they are listed in **Plugins & MCP**.

**Clean up.** Bring in never deletes chats by itself. When a conversation you brought in earlier has since been deleted or archived in the assistant, a scan lists its chat under **Clean up**, grouped as *Deleted in the assistant*, *Archived in the assistant*, *Started by Maxwell itself* (Maxwell's own background runs that earlier versions brought in) and *Continued in Maxwell* (chats you added turns to here, whose new turns exist only in Maxwell). Everything except continued chats comes ticked; untick any to keep, or use **Select all** / **Select none**, then **Delete ticked chats…** and confirm. Since 0.87 Maxwell follows the desktop apps: a Claude Code session the Claude app started and no longer lists was deleted there (terminal and SDK sessions, which the app never lists, are kept; if one of the app's records cannot be read, no Claude session counts as deleted), Codex's thread list says which threads are archived, and an Antigravity conversation whose file is gone from the app's store was deleted. The chats are removed from Maxwell only, and Bring in never brings them back. Running chats and chats with their own branch are kept. Only assistants whose history Maxwell could read count: if a history folder is missing, the window says so and its chats are left alone. Web chats are never listed, since removing an export file does not mean you deleted the chat. Claude Code deletes its own sessions after 30 days unless you change its `cleanupPeriodDays` setting, so some listed chats may be ones you did not delete yourself.

**Launch everything from Maxwell.** **Put away shortcuts** moves the other assistants' own app shortcuts (desktop, Start menu and startup) and their startup entries into `Shortcuts put away` in Maxwell's profile folder, and **Restore shortcuts** puts them back. Nothing is uninstalled: Maxwell runs Claude Code, Codex, Grok Build, OpenCode and Antigravity, so keep them installed. Shortcuts shared by all users need administrator rights, and Microsoft Store apps such as the ChatGPT and Claude desktop apps are unpinned or uninstalled in Windows Settings.

### Chats and Assistants at right

The panel at right has two tabs. **Chats** lists every conversation with the mark of where it came from: the assistant you started it with in Maxwell, or the assistant or website it was [brought in](#bring-everything-into-maxwell) from, with a small download badge. Click a chat to switch to it. Sort by **Recent** (Starred, Today, Last 7 days, Older), **Name**, **Source** or **Project**, fold a group by clicking its heading, and type in **Filter chats** to narrow the list by title, source, assistant or project. **Assistants** holds the assistant list and this chat's shared context (folder, notes, memory, attachments). **All chats** in the sidebar opens the Chats tab, and Maxwell remembers your tab, sort and folded groups.

**Archive (0.89).** Right-click a chat → **Archive**, type **/archive** in the message box, or **Ctrl + K** → *Archive this chat* to move it out of your list into a folded **Archived** group at the end. It keeps everything and still turns up in search; **Unarchive** puts it back. **Select** → **Archive** or **Unarchive** does several at once. The chat counts leave archived chats out.

**Delete many chats at once (0.87).** Choose **Select** beside the filter. Click chats to tick them, click a group heading to tick or clear every chat it shows, or **All shown** for everything the filter shows (filter by an assistant or project first to take all of those), then **Delete…**. The confirmation names the chats; running chats and chats with their own branch are kept, and chats brought in from other assistants are not brought in again. **Done** leaves Select. Right-click any chat → **Select chats…** starts with that one ticked.

### Right-click menus

Right-click almost anything for what you can do with it. Nothing is sent until you press Send: items that ask an assistant put the request in the message box for you to check.

| Right-click | What you can do |
|---|---|
| **A reply** | Copy it as Markdown or plain text, **Quote in message**, **Ask another assistant about this** (the chat switches to that assistant, or a new chat opens with it while this one replies), **Retry with** any assistant (a new branch of the chat with your question ready to send), **Compare assistants on this question**, **Branch from here**, **Pin to notes**, **Remember for project**, **Save reply as file…**, and **Read aloud** with the Windows voice (right-click again to stop). |
| **Text you selected in a reply** | Copy, Quote, **Explain with** or **Check with** any assistant, **Search the web**, add it to pinned notes or project memory. |
| **Your message** | Copy, **Edit and send again**, **Send again to** another assistant, Compare, **Save as a prompt…** (0.89). |
| **A code block** | Copy, **Save code as file…** (starting in the project folder), **Explain this code**, **Review code with** any assistant. |
| **A link or a Windows path** | Open the link in Maxwell or your default browser, copy it; show a path in File Explorer or copy it. |
| **A chat** (tab or Chats list) | Open, **Attach to this chat**, Rename, Star, **Continue with** another assistant, Export, Close tab, **Close other tabs**, **Archive** or **Unarchive**, Select chats, Delete. |
| **An assistant** (Assistants tab) | New chat with it, Switch this chat to it, its terminal, Assistant options, **What it can do here**, its tools, connection and sign-in, usage. |
| **An attached file** | Refresh from disk, remove. |

**Attach to this chat** lets the open chat's assistant read another Maxwell chat: it adds that chat's transcript as a file snapshot (its Compact summary and the turns after it, shortened to fit the 40,000-character snapshot limit), marked as data from another conversation. Assistants cannot open other chats on their own; only the chats you attach go along, and you can remove the snapshot like any other.

### Saved prompts, / commands and @ files

**Saved prompts (0.89).** Text you send often, such as a review checklist, is kept under a short name. Type **/** at the start of the message box: a menu lists your saved prompts and Maxwell's commands, narrowing as you type. **↑ ↓** move, **Enter** or **Tab** picks, **Esc** closes. A saved prompt goes into the message box for you to edit; nothing is sent until you press Send. Make one with **/prompts** (or **Ctrl + K** → *Saved prompts* or *New saved prompt*), or right-click a message you sent → **Save as a prompt…**. Names use letters, numbers and dashes. Each saved prompt is also in **Ctrl + K**.

| Command | What it does |
|---|---|
| **/new** | A new chat. |
| **/temp** | A [temporary chat](#find-zoom-and-the-desktop) (0.90). |
| **/prompts** | Add, edit or delete saved prompts. |
| **/compare** · **/swarm** | Compare assistants, or give one message to a team. |
| **/plan** | Plan mode on or off, for assistants that have it. |
| **/find** | Find in this chat. |
| **/archive** | Archive this chat. |
| **/help** | What this assistant can do here. |

**@ project files (0.89).** In a chat with a project folder, type **@** and part of a file name anywhere in the message: Maxwell lists matching files in the project (best matches first) and attaches the one you pick as a snapshot, the same as **Attach**, with `@path` left in your message so the assistant knows which file you mean. Folders such as `.git`, `node_modules`, `dist` and other hidden or generated folders are skipped, files that usually hold secrets (such as `.env` and keys) are never listed, and the same file is attached only once.

### Find, zoom and the desktop

**Find in chat (0.89).** **Ctrl + F** (or **/find**) opens a find bar over the conversation. Matches are highlighted as you type, with *n of m*; **Enter** goes to the next, **Shift + Enter** to the previous, **Esc** closes. Folded thinking and tool sections that hold a match open. Text you selected first is searched for. To search every chat, use **Ctrl + K**.

**Zoom.** **Ctrl + plus** and **Ctrl + minus** make everything larger or smaller (50% to 200%), **Ctrl + 0** goes back to 100%, and so does **Ctrl + mouse wheel**. Maxwell remembers the zoom.

**Maxwell keeps running (0.90).** Like the Claude and Codex apps, closing the window does not exit Maxwell: it keeps running as a small Maxwell icon in the notification area (beside the clock; Windows may put it under the **^** overflow at first, and you can drag it out), so replies, [scheduled tasks](#scheduled-tasks) and [Telegram](#approve-from-telegram) carry on. The first time, a notice says where it went.

| On the Maxwell icon | What happens |
|---|---|
| **Click** | Opens Maxwell. |
| **Hover** | Says how many replies are running and approvals waiting. |
| **Right-click** | Chats that **need you** (an approval), are **working**, are **unread**, and five **recent** ones (click one to open it), then **New chat**, **Open Maxwell**, **Keep running when the window is closed**, **Start with Windows** and **Quit Maxwell**. |

To exit Maxwell, right-click the icon → **Quit Maxwell**, press **Ctrl + Q**, or **Ctrl + K** → *Quit Maxwell*. If a reply is still running, Maxwell asks first. Updates and Windows signing out still close it. To have closing the window quit Maxwell instead, as before 0.90, turn off **Settings → Keep Maxwell running in the notification area when you close the window** (or the same item on the icon's menu).

Also in **Settings**: **Start Maxwell in the notification area when you sign in to Windows** (installed copy only), and **Ctrl + Alt + M opens Maxwell on a new message from any app** (on by default; if another app already uses that shortcut, Settings says so and Maxwell leaves it alone). Right-click Maxwell on the taskbar for **New chat** and **New temporary chat**.

**Temporary chats (0.90).** **Ctrl + Shift + N**, **/temp**, **Ctrl + K** → *New temporary chat* or the taskbar's jump list opens a chat that is not listed in Chats, the tray or Ctrl + K, never searched, and deleted as soon as you open another chat or quit Maxwell (a reply still running finishes first). **Keep this chat** on its notice turns it into an ordinary chat. The assistant's own app may still keep its side of the session, as it does for any chat.

**Context meter (0.90).** After a reply, the line under the message box shows how full the assistant's own context is, such as *Context 19% · 48k of 258k*, when the assistant reports it: Codex (from its session file, as the Codex app shows), Claude Code, and Antigravity and OpenCode over ACP. It turns amber from 60% and red from 85%; when it is nearly full, start a new chat or use **Summarize earlier turns** in Ctrl + K. Other assistants show no meter.

**Keyboard shortcuts.** **Ctrl + /** lists them all.

### Spelling and Rewrite selection

Maxwell underlines misspelled words in the message box and other text fields with the Windows spell checker, which works offline. Right-click an underlined word for up to six suggestions or **Add to dictionary**. Turn it off in **Settings → Check spelling as you type**.

Select text in the message box and right-click → **Rewrite selection** to fix spelling and grammar, make it shorter, clearer, more formal or friendlier, or translate it to English. The chat's assistant rewrites it in one read-only request, which counts as one send in Usage and never goes into the chat. You see the result, can edit it, and choose **Replace selection** or **Copy**.

## Run multiple chats

Send your first request. While it runs, choose **+** or **Ctrl + N** for a new chat with the same assistant. Choose a provider under **Start another chat** in the **Assistants** tab to open a separate conversation with that assistant. Each tab can have one reply in flight. Two tabs can use the same provider at the same time. Account limits, usage and billing still apply to the combined requests.

| Task | Control |
| --- | --- |
| Monitor all open chats | Click the counter beside **+** to see live previews. Select a card to open it. |
| Switch chats | Click a tab, press **Ctrl + Tab** or **Ctrl + Shift + Tab**, or use **Ctrl + 1** through **9**. |
| Review an MCP action | Select the tab marked **Review**. Only the requesting chat can approve the call. **Review later** leaves it waiting until its approval expires. |
| Cancel one reply | Open its tab and click **Stop**. The prompt returns to that chat. Other chats continue. |
| Add to a running reply | Type while it works and choose **Send next** or press **Enter**. The message sends when the reply finishes; **Edit** takes it back. If the reply fails, it returns to the message box. |
| Change direction | Type your update and choose **Stop & send**. Maxwell stops the reply and sends your update with the original request, what the assistant had written so far and any files it changed. |
| Use Maxwell during a reply | Settings, themes, Telegram, Usage, the Inbox, notes, pictures, attachments and other chats all work. Only switching the running chat's assistant or model, or changing its folder, access or undo history, waits until you stop it or it finishes. |
| Close a finished tab | Click **×** or press **Ctrl + W**. Reopen it from the **Chats** tab or **Ctrl + K**. |

Each conversation keeps its own transcript, notes, attachments, drafts, model choices, agent access and tool selections. A new chat inside a shared project retains its folder and brief. Already dispatched requests keep their original permissions, so avoid assigning overlapping edits to the same files. For a team with separate work folders, use [Swarm](../PROJECTS-AND-SWARMS.md).

### Inbox

**Inbox** in the sidebar shows a count of what needs you: approvals waiting in any chat, replies that finished in a chat you were not looking at, replies whose [check](#check-after-edits) failed or that did not finish, [comparisons](#compare-assistants) whose assistants have all finished, and an available update. Approvals come first. **Open** or **Review** takes you there. **Mark all read** clears finished replies; approvals and comparisons stay until you answer or end them.

The app restores recent tabs on restart. Closing Maxwell while requests are running asks whether to stop all of them. Interrupted prompts return as drafts and never resend automatically. Guided planning and media generation use their own foreground controls. Existing background chat requests can finish during those operations. Since 0.81 a swarm belongs to the chat it started in, like a reply: that chat waits, and other chats open, send and get replies while the team works. Branches, Compare, merges, scheduled tasks and Telegram tasks wait for the swarm. In [Browser](../WEB-TOOLS.md), press **Ctrl + N** to open the current service again in a separate tab.

## Choose a model and reasoning effort

At the top of the message box, click **Model** beside the assistant's name. Search the list, enter a custom model ID or choose **Use default**. Open **Effort** on the right to choose how much reasoning the assistant should use. **Auto · Medium** means the model reports Medium as its default. Higher settings can take longer and use more of your allowance.

Maxwell remembers model and effort per assistant in each chat. Your latest selection also sets the default for new chats. Switching back to an existing conversation restores its choices. Choosing an explicit effort also selects a specific model. Changing models resets incompatible levels to **Auto**. Set [agent access](#agent-access) separately.

- Codex and Antigravity get their lists from the installed tools. Claude Code lists 13 [versioned model IDs](https://platform.claude.com/docs/en/about-claude/model-deprecations) before four aliases. Selecting an exact version pins it. Aliases can change. Model access, overrides and any additional credits depend on your account. The Claude API picker takes its list from the account after a successful model check. Choose a model first if the CLI default is unknown.
- Nyquest Auto chooses the route. Select a compatible OpenAI route for manual effort. API and local models show effort levels where Maxwell knows the setting. Unknown models use **Auto**.
- The settings apply to the next shared-chat message and to newly opened native terminals. An existing terminal and a site under **Browser** have their own controls.

## Connect the services

| Choice | Setup and scope |
|---|---|
| **Codex** | Uses the Codex app from the Microsoft Store (or an npm install) and the sign-in made on this PC, including ChatGPT sign-in. Direct **OpenAI API** requests use a separate API key. For the ChatGPT website choose **Browser → ChatGPT**. |
| **Claude** | If Claude Code is missing, choose **Connections → Claude → Install and sign in**. Otherwise choose **Sign in** and complete the Claude Code sign-in. Return to **Check sign-in**. A Claude Desktop session can be separate. **Claude API** uses an Anthropic key. |
| **Antigravity** | Uses Google's `agy` CLI. If it is missing, choose **Connections → Antigravity → Install and sign in**. The CLI uses its Google sign-in. The web panel and native CLI offer different features. Pictures you attach (0.60) go to Antigravity through its ACP mode when your version accepts them, with the same access as print mode: reads, and edits at Project edits, inside the project. Commands are off in a reply with pictures unless per-command review is on, and a note says which commands did not run. |
| **OpenCode** | The open-source coding agent `opencode` (MIT), as an optional fifth coding assistant (0.68.0). It is listed under Assistants once installed. If it is missing, choose **Connections → OpenCode → Install and sign in**: Maxwell installs WinGet package `Anomaly.OpenCode` and opens `opencode auth login`, where you sign in to the model providers you want, such as an API key or a local model. The model picker lists `opencode models`, with **OpenCode default** first. Maxwell runs it over the Agent Client Protocol (ACP), like Antigravity, and tells it to ask before every tool: the inline config Maxwell passes outranks your project and global OpenCode settings. Maxwell answers each request from the chat's access: **Read only** uses OpenCode's plan agent and allows reads and searches in the project; **Project edits** uses its build agent, allows edits inside the project and shows the approval card for every command; **Full access** also runs commands inside the project without a card. Anything outside the project is refused and nothing is allowed "always". If OpenCode still changes a file or runs a command without asking, for example because an administrator's managed settings allow it, Maxwell stops the reply and points you to Review and undo. It continues its own session between messages and can read pictures you attach. |
| **Grok Build** | xAI's coding CLI, `grok`, as a fourth coding assistant next to Codex, Claude Code and Antigravity. If it is missing, choose **Connections → Grok Build → Install and sign in**: Maxwell installs WinGet package `xAI.GrokBuild` and opens `grok login`, which signs in with your Grok account (SuperGrok or X Premium+). If `XAI_API_KEY` is set in your environment, Grok Build uses it instead, billed per token by xAI; Maxwell passes that key only to Grok Build. **Read only** gives it read, search and list tools; **Project edits** adds editing and new files; **Full access** adds commands and web fetch. Maxwell sets this with Grok's tool list and explicit allow and deny rules, which win over the Claude Code permission rules Grok would otherwise import. For Maxwell's runs, Grok's import of Claude and Cursor skills, rules, instruction files, MCP servers and hooks is turned off, and MCP tools and subagents are always denied; your own Grok, Claude and Cursor settings are unchanged. If Grok says it did something its access level did not allow, Maxwell adds a note under the reply. It continues its own session between messages. Pictures you attach are sent to it in a private temporary prompt file (0.44.0). |
| **Grok** | Under **Connections → Grok API**, paste an xAI API key from the [xAI console](https://docs.x.ai/developers/api-reference) and choose **Save & check** to list the models your key can use. Requests go only to `https://api.x.ai/v1` and are billed per token by xAI. Grok web search, X Search (0.59), code execution (0.59) and Grok Imagine pictures are in the [Tool library](../API-TOOLS.md). |
| **Gemini API** | Google's Gemini models billed per token (0.57). It uses the Gemini API key you saved in **Create**; to use a different one, paste a key from [Google AI Studio](https://aistudio.google.com/apikey) under **Connections → Gemini API**, and choose **Save & check** to list the Gemini and Gemma models it can use. Requests go only to Google's OpenAI-compatible endpoint, `https://generativelanguage.googleapis.com/v1beta/openai`. Gemini 4 Neon, Carbon and Hydrogen and Gemini Helium offer reasoning effort levels; other models use Google's default. Pictures can be attached. **Google Search**, **Code execution** (0.58) and **URL context** (0.59) are in the [Tool library](../API-TOOLS.md). Maxwell has no built-in prices for Gemini models yet, so add them under **Usage → Spending → Custom prices** for cost estimates and [spending limits](#spending). |
| **Nyquest** | Under **Connections → Nyquest**, enter a [personal API token](https://docs.nyquest.ai/developer-api/openai-compatibility) and choose **Save & check**. Leave the model blank for `nyquest/auto`. |
| **Local model** | Select via the assistant menu next to **Model**. Supply a running OpenAI-compatible loopback server and installed model ID. The default is `http://127.0.0.1:11434/v1` and `llama3.2`. Maxwell includes no model weights. Check your server's own routing to ensure local inference. |

API connections use saved keys or `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `XAI_API_KEY`, `GEMINI_API_KEY`, `NYQUEST_PAT` and optionally `LOCAL_API_KEY`. Enter keys only in Connections. **Save & check** requests the model list. This checks connectivity and listing access. It does not prove the account can generate with the selected model. Use **Model** above the message field to match account access. Direct API calls may incur charges. CLIs use their own authentication and billing settings, including their respective environment variables.

## What goes with a handoff

**Preview handoff** shows the exact text Maxwell supplies. The provider's CLI can add its own instructions and read project files. Use **Pinned notes** for non-negotiable decisions, current status and the next step. Pin a useful reply with its pin icon. Attached text files are snapshots. Remove and reattach them after edits.

| Item | Limit in this build |
|---|---|
| Chat input and pinned notes | 32,000 and 8,000 characters respectively |
| Project memory | 6,000 characters per folder |
| Attached snapshots | Up to 12 reviewed text excerpts totaling 40,000 characters |
| Chat imports | 32 MiB per file. Supported structured imports select visible text and exclude tool payloads. Plain text is included verbatim. |
| Outgoing text | 64,000, 128,000 or 256,000 characters, chosen in **Settings**. Local models get less, to fit the context window set in **Settings** (8,192 tokens unless you change it). The preview shows an estimate of the tokens. |

When history grows, Maxwell prioritizes notes, attached files, the original goal and recent turns. It labels excerpts and reports the number of omitted turns before sending. The original transcript remains local. Pin a missing decision before continuing. A repeated long history can increase provider token usage.

**Summarize earlier turns** in the preview, or `/compact` in the message box, asks the chat’s current assistant to summarize everything except the last two turns, with no tools and no project access. The request counts toward usage and spending like a reply. Later handoffs send the summary in place of those turns. The preview shows the summary and can remove it. Maxwell stops using a summary if any turn it covers changes.

If the project folder has `AGENTS.md`, `CLAUDE.md` or `GEMINI.md` in its root, Maxwell adds it to the handoff for an assistant that would not read it itself: Claude Code gets `AGENTS.md` when there is no `CLAUDE.md`, Codex gets `CLAUDE.md` when there is no `AGENTS.md`, and API assistants with project tools get the first file found. Up to 32 KB is included, marked as instructions that grant no permissions. Antigravity keeps its own rules.

## Agent access

Choose a trusted local folder in **Projects**, select an assistant, then click the access level beside the composer. Maxwell remembers your choice for that chat and folder across assistant switches, tab changes and restarts. Returning to a folder restores its choice. A replacement folder at the same path starts read-only.

| Level | What the agent can request |
|---|---|
| **Read only** | Inspect project files without editing them. This is the starting level unless you set a folder default. |
| **Project edits** | Read and change files in the working project. |
| **Full access** | Edit the project, run commands and use online resources for your request, subject to the installed agent's controls. |

To set the same level across a project, wait for active replies to finish and check **Apply to all … chats in this folder** when multiple chats share the folder. To use the level for future chats too, choose **New chats in this folder → Use the selected level**. Click **Save access**. Changing the default alone leaves other existing chats as they were. To reduce access, choose **Read only** and update both settings as needed.

With **Full access**, Codex gets search and network access in its workspace-write sandbox. Claude Code gets shell and web tools in automatic permission mode. Antigravity can run commands without prompting, even when the Windows sandbox is unavailable. These commands can reach files outside your project and the network with your Windows account’s permissions. Only use Full access for trusted projects. Antigravity’s built-in URL reader can read eligible HTTPS hosts you include in the current prompt. Provider rules can still block actions. Websites, API connections, terminals and swarms have separate controls. [MCP tools](../EXTENSIONS.md#saved-tool-selections) require review at every level and can act outside the project. [Colab](../EXTENSIONS.md#google-colab) also requires browser consent.

### Assistant options

The ✦ **Options** button beside the access level holds switches for features of the coding assistant itself, saved for the chat, and the chat's extra folders. Its tooltip names every option and which are on. In **Ctrl + K**, type an option's name to turn it on or off directly (*Codex · Turn on Live web search*), or *What Codex can do here* for a table of every feature Maxwell uses for that assistant, whether it is on, and where to find it; right-clicking an assistant shows the same. None of the options goes beyond the chat's access level.

| Option | Assistants | What it does |
|---|---|---|
| **Plan mode** | Codex, Claude Code, Antigravity, Grok Build, OpenCode | The assistant investigates and replies with a numbered plan. Nothing is edited and no commands run, whatever the access level; Antigravity uses its own plan mode and OpenCode its plan agent. The button shows **Plan** while it is on. Turn it off and say *go* to carry the plan out. |
| **Web search** | Codex, Claude Code, Grok Build | Web search and page reads at Read only and Project edits. Full access always has them. Codex searches without opening its sandbox to the network. |
| **Subagents** | Codex, Claude Code, Grok Build | The assistant may start helper agents for parts of the task. Needs Project edits; Grok Build needs Full access. Uses more of your plan. |
| **Live web search** | Codex | When web search is on (the Web search option, or Full access), Codex searches the live web for fresh pages (`--web-search live`) instead of its cached results. |
| **Fast replies** | Codex | Codex's fast service tier (`--service-tier fast`) for new threads and branches. Replies come sooner and use your plan's limits faster. |
| **Ask before each command** | Antigravity | At Full access, each command Antigravity wants to run waits for your approval card in Maxwell, over ACP, instead of running in its own sandbox, which has no network. An approved command can reach your local network, other PCs and the internet. Plan mode turns it off. |
| **Short replies** | Codex | Shorter, more direct write-ups (`--verbosity low`) on models that support it; the work itself is unchanged. |
| **Grok memory** | Grok Build | Grok Build keeps and recalls its own notes across sessions on this PC; each reply waits until they are saved (`--memory-flush`). Maxwell's project memory works either way. |
| **Codex Cloud** | Codex | Each reply runs in Codex Cloud on your ChatGPT plan, in your default cloud environment or the environment ID you enter. Codex Cloud picks its own model, permissions and web access, and its changes stay in the cloud until you bring them here. Maxwell shows the handoff and asks before every send. Pictures are not sent. To bring a task's changes into the project (0.61), choose **Cloud changes…** in the options or **Bring Codex Cloud changes here** in Ctrl + K, and enter the task ID or its chatgpt.com/codex/tasks link. Maxwell gets the diff with `codex cloud diff`, lists the files, and applies them only when you choose **Apply**, as a new turn with **Undo**. It refuses changes to files outside the project or inside `.git`, symbolic links and submodules, and a diff that no longer fits leaves the folder untouched. |

**Codex review.** In a Codex chat with a project folder, choose **Codex review…** in the options, or **Ctrl + K** → *Codex review*. Pick uncommitted changes, changes against a branch, or one commit, and optionally what to focus on. Codex reviews them in its own review mode and lists findings by priority ([P1] first). Maxwell collects the changes from the folder, leaves out files that usually hold secrets, and nothing is edited.

**Claude cloud sessions.** In a Claude Code chat, choose **Cloud session…** in the options, or **Ctrl + K** → *Claude cloud session*. Enter a cloud session ID or its claude.ai/code link and a message, and Claude Code sends it to that session; Claude works there on your Claude plan, and you follow it at claude.ai/code. The chat keeps links to your recent sessions. With a self-hosted environment ID (`ccpool_…`) instead, Claude Code starts a new session there from the project's GitHub repository. Claude Code starts other new cloud sessions only in its own terminal. To bring cloud work to this PC, run `claude --teleport` with the session ID in the project folder.

**Antigravity asks before each command.** With **Project edits** and *Let Antigravity run its own commands* in the access dialog, Antigravity works through the Agent Client Protocol (ACP). Every terminal command it wants to run waits for your **Approve** or **Deny** on the usual approval card, which Telegram can answer too, and Antigravity runs only the commands you approve. Maxwell answers its other requests from the chat's access: file reads and edits inside the project go ahead, while anything outside the project and Antigravity's own MCP tools are refused. Nothing is allowed "always", so every command is asked about. If you deny a command, the reply says so. Grok Build's ACP runs some commands without asking, such as creating folders, so Grok Build keeps its fixed access rules. OpenCode works the same way as Antigravity at Project edits, always with the approval card, and runs project commands without a card at Full access.

**Extra folders.** A coding chat works in its project folder. To let it use other folders too, such as a second repository or a folder of settings, open **Options** and choose **Add folder…** under *Extra folders*, or **Ctrl + K** → *Add an extra folder*. The assistant may use them at the chat's access level, and Maxwell names them in each request. Codex, Claude Code, Antigravity and Grok Build get them natively (`--add-dir`; Codex can write there only at Project edits or above), and Antigravity and OpenCode over ACP. Maxwell refuses a whole drive, your whole user folder, Windows, Program Files, ProgramData and AppData, and checks each folder again on every message; a folder deleted since drops out. Anything in an extra folder, including files that hold tokens or keys, is readable by the assistant, so add only folders you trust it with.

**Reasoning shown.** With **Settings → Show a summary of the reasoning** on, Codex's reasoning summaries and the thinking of Claude Code, Grok Build, OpenCode and (when it runs over ACP, with pictures or per-command approval) Antigravity appear collapsed above the reply, as for the API assistants. Antigravity's usual print mode reports only how much it thought. They are never handed to another assistant.

**Branch keeps the session.** In a project chat with Codex, Claude Code, Grok Build, or (0.88) Antigravity and OpenCode, **Branch** on the latest reply continues a copy of the assistant's own session, so it keeps its full context without the conversation being sent again. A branch from an earlier reply starts a new session from the transcript, and so does a branch when the assistant cannot copy its session.

Antigravity reads web pages at every level except chat-only, so it has no Web search switch. [Platform parity](PLATFORM-PARITY.md) lists every feature of each assistant and when Maxwell adds it.

### Check after edits

Click the access level beside the message box and enter **Check after edits**, such as `npm test` or `dotnet test`. It is saved for that folder. When a reply changes files there, Maxwell runs the check in the chat’s working folder (its branch folder when it has one), for up to 10 minutes, and shows **Check passed** or **Check failed** under the reply, with the last 4,000 characters of output.

- With **Full access**, the check runs by itself. With **Project edits**, Maxwell asks first on the usual approval card, which Telegram can answer, because the check runs code the assistant may have just changed, such as a test file.
- **When the check fails** can show the result and let you decide, or send the failure back to the same assistant up to three times. Automatic rounds happen only while the chat is open, and start again when you write. **Ask … to fix** puts the failure in the message box for you to review and send.
- **Stop** during a check ends the check and keeps the reply.
- The check never runs for a reply that changed nothing.

### API assistants

**Reasoning, PDFs and pictures (0.55).** In **Settings**, *Show a summary of the reasoning* puts a collapsed **Reasoning summary** above OpenAI, Claude and Grok API replies; it is never sent to other assistants. *Send attached PDFs … as documents* lets OpenAI and Claude, and since 0.90 Antigravity and OpenCode (as ACP embedded resources), read the pages themselves instead of the extracted text. In the **Tool library**, **Image generation** (OpenAI) and **Grok Imagine picture** draw a picture for the next message and save it in Downloads, and Grok gets **Web search**. See [shared chat tools](../API-TOOLS.md).

OpenAI, Anthropic, Grok, Nyquest and local models use Maxwell’s project tools for the chat’s linked folder, or its branch folder when the chat [works on a branch](#work-on-a-branch). They have no shell of their own, so **Full access** works like **Project edits** for them.

| Level | Tools |
|---|---|
| **Read only** | `gambit_list_files`, `gambit_read_file` and `gambit_search_files` |
| **Project edits** | Also `gambit_write_file` and `gambit_edit_file`. Maxwell saves an undo snapshot first. With **Settings → Let … API assistants request project commands**, also `gambit_run_command`, approved one at a time. |

Paths must be relative to the folder. Maxwell refuses paths outside it, junctions and links that lead outside, `.git` internals, Windows device names, and files that usually hold secrets, such as `.env`, `.npmrc`, `*.pem`, `*.key` and `id_rsa`. Listings and searches skip `node_modules`, build output and those files. A reply can make up to 60 tool calls. The provider receives the file contents the model reads. Turn the tools off with **Settings → Give API assistants project tools**. API chats then send only attached snapshots, as before 0.29.0.

If Antigravity stops at a terminal command, check the folder beside the message box. An **(empty)** label means Maxwell found no entries there. To work on existing code, select the folder that contains it. The command permission applies only to Antigravity requests in a project with **Full access**, including saved choices. Maxwell leaves the global Antigravity settings alone.

In a Codex, Claude Code or Antigravity CLI chat, each progress update restarts a 15-minute inactivity timer. Long tasks can keep working while the agent reports progress. A silent command can still time out. Use **Stop** to end a run sooner.

### Review and undo

Before Codex, Claude Code or Antigravity edits a project, Maxwell saves a snapshot of the folder. After the reply, a button such as **+12 −3 · 2 files · Review and undo** opens a diff for each file. On a wide window the diff is **Side by side**, the old file on the left and the new one on the right with their line numbers; **Unified** shows one column with + and − signs. Maxwell remembers your choice. In both, the changed words in a changed line are marked more strongly than the rest of the line. Revert one part of a file, a whole file or every change from that reply. Maxwell leaves alone any file that a later reply or you changed since, and says which files it kept. Replies that fail or are stopped after editing get the same option in the error notice.

In a git project, snapshots are hidden commits under `refs/gambit/` in that repository. Your branches, staging area, HEAD and files are never changed, and nothing is pushed. In other folders, Maxwell keeps a separate repository in its profile folder and skips `node_modules` and similar folders. New files over 20 MB are not saved. Snapshots expire after 30 days. Commands such as database changes or deployments cannot be undone this way. Turn snapshots off in **Settings → Save an undo snapshot before agents edit a project**.

In the same window, click any line to comment on it. **Send comments** puts them in the message box for the same assistant, so you can check them before sending. **Ask another assistant to review** switches the chat to the assistant you pick and drafts a review request with the diff. In a git project, **Commit these changes** commits only this reply's files that are still in place, optionally on a new branch. It uses your git name and runs your hooks. Other staged work stays staged, and nothing is pushed.

Only one chat at a time can edit a project folder. If another chat is already editing it, Maxwell asks you to wait. Read-only chats in the same folder can still run.

### Work on a branch

To run several editing chats on one git repository, click the branch button beside the folder and choose **Start branch**. Maxwell creates a new `maxwell/…` branch from your current commit and checks it out in a separate folder inside its profile (a git worktree). That chat's agent reads and edits only there, so other chats and your own checkout are untouched. Uncommitted changes in your folder are not copied, so commit them first if the agent needs them. Undo snapshots and **Review and undo** work in the branch folder too.

Click the branch button again to see the files and commits on the branch:

| Action | What happens |
|---|---|
| **Merge into …** | Commits any uncommitted work on the branch with your git name and hooks, then merges it into the branch checked out in your project folder. Maxwell first asks git whether the merge would conflict. If it would, nothing changes and Maxwell lists the files, so you can ask the agent to merge your branch into its own and resolve them. Your folder must have no uncommitted changes to tracked files. |
| **Keep branch** | Removes the branch folder and returns the chat to your project folder. The branch stays in your repository. |
| **Discard** | Deletes the branch folder and the branch, including unmerged work. |

Nothing is pushed. A chat with a branch cannot change folders or be deleted until you merge, keep or discard it.

### Compare assistants

To see how different assistants handle the same change, click the compare button beside the branch button, or type `/compare` followed by the task. Choose two or three assistants. Maxwell creates a chat for each on its own `gambit/…` branch from your current commit, sends them the task at the same time and leaves your current chat open. A notice above the message box shows their progress.

- Each assistant gets the same access as the chat you started from, which must be **Project edits** or **Full access**. Compare never raises access. API assistants need project tools turned on in **Settings**.
- If the folder has a [check after edits](#check-after-edits), it runs on every branch. Automatic fix rounds run in the background for comparison chats.
- The comparison shows each result side by side: the check, the files and lines changed, the reply, and **Changes** for the full diff including uncommitted work. **Open chat** continues with one assistant on its branch.
- **Keep this one** commits that assistant’s work on its branch with your git name and hooks, merges it into the branch checked out in your project folder if git finds no conflicts, then deletes every comparison branch. **Discard all** deletes them without merging. The chats stay in your history.
- Each assistant uses its own quota or API credit, so a comparison of three costs about three times as much.

Stopping a request cannot reverse actions already taken outside the project folder. Maxwell keeps your draft after a failed or interrupted send and never retries automatically, except as you set in [Continue on another assistant](#continue-on-another-assistant). If a task stops, ask the agent to check the files and finish only the remaining work.

## Watching usage

Enter **/colab usage** to see this project's notebook calls and code run attempts today. You can cap calls across all chats and manually record the compute units shown by Google. The cap cannot stop an active runtime. [Check usage and release a Colab runtime](../EXTENSIONS.md#google-colab).

Google media has a separate API attempt meter. Website generation draws on the signed-in account’s plan. Check Google directly for available credits and limits.

**Usage** lists local send attempts today, reported token counts, known provider percentages, reset times and sources. Each provider starts with an adjustable local budget of 200 sends per day. Reset is local midnight. Failed and cancelled sends count because the provider may have received them. Imported and pasted turns do not. An 80% warning offers a switch for the active assistant. Change **Settings** for the threshold or **Connections** for a daily budget. These are advisory limits. Confirm the destination before sending.

### Continue on another assistant

In **Settings → When an assistant reaches a limit, continue with**, choose up to three assistants in order. It is off until you choose one. When a reply is refused because the assistant reached a usage, rate or credit limit, Maxwell sends the same request in the same chat to the first assistant in your list that:

- is set up and signed in,
- is below your usage warning (**Warn when usage reaches**) and within its [spending limit](#spending), and
- has project tools, if the chat has a project folder.

The reply shows **Continued on … because … reached a limit**. If that assistant reaches a limit too, Maxwell tries the next one. Each assistant is tried once, then the chat shows the last error and keeps your message as a draft.

Maxwell switches only when nothing ran: the refused reply made no file changes and used no tools. If it changed files or the undo snapshot is off for a project chat, Maxwell shows the error instead, so you can check the files first. Other failures, **Stop**, API tool requests and [comparisons](#compare-assistants) never switch. Each assistant uses its own quota or credit.

### Spending

**Usage → Spending** estimates what replies cost from the token counts each assistant reports, including cache reads and writes where the provider reports them. Built-in list prices cover current Claude and OpenAI models as of December 16, 2026. Add or override a model under **Custom prices**, one per line: the model ID, then USD per million input, cached input and output tokens. Replies from a model with no price are counted separately.

- **OpenAI API, Claude API and Nyquest** are billed per token. Set daily and monthly dollar limits. Maxwell warns at your alert threshold and, if you choose, stops sending to these connections until the limit resets.
- **Codex, Claude Code and Antigravity** sign-ins usually draw on a subscription. Their figure is the API-equivalent value, never a charge, and limits do not apply to them.
- **Local models** are free.

Totals cover the last 31 days of send attempts, including failed attempts that reported tokens. Project totals add up the saved replies of every chat linked to that folder. These are estimates. Check each provider's billing for actual charges.

Signed-in Codex and Antigravity account limits refresh at startup and every 10 minutes while Maxwell is running. Use **Fetch limits** for an immediate check. **Settings** can turn off automatic requests and recent local-log readings independently. Local samples cover bounded portions of recent files, may include more than one account and can miss other devices and older sessions. Claude can report percentages during a conversation. Its sampled output tokens alone do not establish a plan limit. An API rate window describes short-term capacity. Check provider billing separately.

### Approve from Telegram

**Settings → Telegram** sends each tool-call and project-command approval to your Telegram as a card with **Approve** and **Deny** buttons. Answer there or in Maxwell. The first answer wins, and the other card closes. An expired card never approves anything. Maxwell's own three-minute expiry still applies.

To set it up:

1. In Telegram, message **@BotFather**, send `/newbot` and copy the bot token.
2. Paste the token in **Settings → Telegram**.
3. Open your new bot in Telegram and press **Start**.
4. Choose **Find my chat**, then **Send test**. Turn on **Send approval requests to Telegram** and save.

Use a bot only for Maxwell. Telegram lets one program at a time read a bot's messages, so a bot that another program or webhook already uses won't work. Maxwell reports this when it happens. You can also turn on a short message when a reply finishes or fails.

The token is stored in Maxwell's encrypted profile and never shown in the window again. Maxwell connects only to `api.telegram.org` and opens no network port. While a card is open, it checks Telegram for button presses. It accepts a press only from your own private chat with the bot, for that card, before it expires. Cards include the assistant, whether it is a tool call or a project command, the MCP server and tool name, a project command's risk level, and the expiry. Tool arguments, file paths and message text never leave this PC. Command lines and chat titles are sent only if you choose; chat titles come from your first message. Telegram stores the cards like any other message, and bot messages are not end-to-end encrypted.

The risk level is a cautious hint, not a sandbox. **Low** is only for plain read-only commands such as `git status` or `rg`. **High** covers deleting files, pushing or publishing, rewriting git history, network access, running downloaded or encoded code, stopping processes and changing system settings. Everything else is **Medium**. A High-risk command shows only **Deny** on Telegram and can be approved only in Maxwell.

### Tasks from Telegram

Turn on **Take tasks from Telegram and send their replies back** in **Settings → Telegram**. While Maxwell is running, any text you send to your bot goes to one Maxwell chat, the **Telegram** chat, as if you typed it there. Maxwell answers *“Codex is working on it.”* and, when the reply finishes, sends it back with the [check](#check-after-edits) result when there is one. Long replies are split into up to four messages; the rest stays in Maxwell. Approvals for that chat arrive as cards, as above.

| Command | What it does |
|---|---|
| any text | Sends it to the Telegram chat. One task at a time. |
| `/new [task]` | Starts a fresh Telegram chat with the same assistant, project and access, and optionally sends the task. |
| `/use claude` | Switches the Telegram chat's assistant: `codex`, `claude`, `antigravity`, `openai`, `anthropic`, `grok`, `nyquest` or `local`. It must be set up in Maxwell. |
| `/status` | Lists running replies and the Telegram chat's assistant, project and access. |
| `/inbox` | Lists what is in the [Inbox](#inbox). |
| `/last` | Sends the last reply again. |
| `/stop` | Stops the Telegram chat's reply. |

The Telegram chat starts with no project folder, so its assistant works in a scratch folder with read-only access. To let it work on a project, open the chat in Maxwell and choose a folder and access there. Telegram can never change folders, access or settings. Maxwell accepts messages only from your own private chat with the bot, ignores messages sent before it started listening, and keeps listening only while this setting is on. Anyone who can use your Telegram account can send tasks, so protect it like a password. Reply text is sent to Telegram only for these tasks, and like all bot messages it is not end-to-end encrypted.

## Scheduled tasks

Choose **Scheduled** in the sidebar, then **New task**. Give it a name and a prompt, pick an assistant and optionally a model, and choose days and a time or a number of hours between runs. For Codex, Claude Code and Antigravity, you can let the assistant read the current chat's project folder.

| Rule | Detail |
|---|---|
| Read-only | Agents run with read-only access. Maxwell offers no MCP tools or reviewed commands, and asks the assistant not to change anything. |
| Fresh each time | Each run sends the saved prompt alone, without earlier answers, so its cost stays predictable. |
| Own chat | Answers go to a chat named **Scheduled · *task*** and you get a notification. Maxwell never switches your open chat. |
| Limits | Runs count toward the assistant's daily send budget and spending limits. Each task can have its own daily cost cap, required for the OpenAI API, Claude API and Nyquest. A run that would pass a limit is skipped and noted, never queued. |
| Missed runs | Maxwell must be open. If it was closed at the scheduled time, the task runs once when Maxwell opens, within six hours. Older missed runs are skipped. |

**Run now** starts a task immediately. A task that is already running never starts a second time.

## Native tools and websites

The terminal icon beside Send opens an interactive native CLI inside Maxwell. That session uses the CLI's normal permissions, independent of Maxwell's shared-chat access level. Use **Review handoff** to inspect the text before pasting. Shift-drag over an answer and choose **Add selection to chat**. Confirm the question and edited response before saving. Close the terminal when done. Codex, Claude Code, Antigravity, Grok Build and OpenCode each have a terminal. Setup installs the terminal from 0.62.0; earlier installers left it out.

**PowerShell** (**Ctrl + `**, or **Ctrl + K** → *Open PowerShell*) opens Windows PowerShell in the chat's project folder, or in Maxwell's work folder without one. It is your own console: commands run as you, with your usual environment, and no assistant can type into it. Select some output and choose **Add selection to message** to put it in the message box as a code block, then send it when ready. PowerShell opens between replies, not while one is running.

**Open web browser** (**Ctrl + K**) opens an empty Maxwell viewer window with an address bar: type an address, a site name or words to search, and use Back, Forward, Reload and **F12** for developer tools. It uses the viewer's private session, cleared when Maxwell closes, and follows the viewer's rules (web pages only, permissions refused, downloads ask where to save). A **Preview** of a local dev server has the same bar plus **Console** (**Ctrl + Shift + J**): the page's errors and logs, with **Add to chat message** to put them in the message box. See [the Maxwell viewer](../FILES.md#the-maxwell-viewer).

**Browser** opens supported provider pages in up to 12 tabs. Click **+** to find another tool. In **Project**, edit the local prompt or preview a handoff, copy it and paste it into the page. Choose **Add reply** to review and save a reply or result. **Chat** hides the pages while work continues. Each provider has its own sign-in session. The trash button clears all tabs for that provider after a second click. Some sign-ins need a regular browser. See [browser controls and limits](../WEB-TOOLS.md).

**Settings → Continue each assistant’s own session** (on by default) lets Codex, Claude Code, Antigravity, Grok Build and OpenCode resume their own session when they answer again in the same chat with the same project, access level, model, notes and snapshots. Maxwell then sends only the new message, so the agent keeps what it already read and the provider can reuse its prompt cache. Each CLI stores those session files in its own folder on this PC, outside Maxwell’s encrypted profile. A turn from another assistant, a pasted reply, a failed reply, a branch or a settings change sends the full conversation again. If a CLI has deleted its session, Maxwell resends the full conversation automatically.

The shared chat carries context across assistants. Separate terminal sessions and ordinary website tabs require manual transfer. **Generate in Gemini** can return one media result automatically. Future handoffs can include its prompt and filename. The media itself stays in the project’s `Assets` folder or `Downloads\Gambit`. Maxwell does not synchronize provider histories or memories.

## Updates

Open **Settings → Updates**. Maxwell shows the installed version and checks one source:

- **GitHub Releases** for `Nyquest-ai/maxwell`, or another repository you enter. For a private repository, Maxwell uses the GitHub sign-in that git already has on this PC, without asking, and sends it only to GitHub. A public repository needs no sign-in. You can save a token instead to use a different account. It is stored with your encrypted profile.
- **A folder**, such as a network share or OneDrive, that holds `Gambit-Setup-x.y.z-x64.exe` and its `.sha256` file. Maxwell uses the newest version in the folder.

Maxwell checks once at startup and shows a notice when an update is available. Choose **Update now**, in the notice or in **Settings → Updates**. Maxwell downloads the update and installs only a download that matches its checksum. Then it closes, Setup backs up the current version and installs the new one showing only its progress, and Maxwell reopens where you left off: the same chat, open tabs, panels, window size and place, and any unsent draft. If Setup cannot finish, it restores the previous version, and Maxwell reopens and says why. **Check now** checks again. The source, a token and the startup check are under **Update settings** in the same window. Builds before 0.47.0 use the older steps: **Check now**, **Download**, then **Close and update**, which opens the full Setup. Builds before 0.18.1 have no updater, so install 0.18.1 by running its Setup once.

Setup installs Maxwell in `%LOCALAPPDATA%\Programs\Maxwell` and updates only that copy. An install from before 0.63.0 in `Programs\Gambit` moves there on its first update. If you run Maxwell from a portable folder or from source, **Settings → Updates** says so, and the button reads **Download and open Setup**: Setup then shows its pages and installs a separate copy, which shares your chats and settings because both use the same profile. If Maxwell shortcuts already exist without an installed copy, Setup asks before replacing them. Run silently, it refuses instead. Setup checks that the installed files are unmodified before updating them. From 0.28.0 it records their hashes in the uninstall entry for this check.

### Live checks

**Settings → Live checks** (or **Ctrl + K**, *Live checks*) lists the checks no automated test can cover because they need your real accounts, a real repository or your voice: an update with **Update now**, Grok Build reading a picture, OpenCode editing a project, a starter MCP server, Moonshine voice, OCR, an Easy Swarm merge and Colab. Open one for its steps and what counts as a pass, then choose **Pass**, **Fail** or **Skip** with an optional note. Results are kept in `live-checks.json` in your profile folder with the Maxwell version, ten per check, and notes have paths, emails and keys removed. **Copy report** copies a Markdown table of the latest results, for an issue or the plan.

Since 0.75, **Run** does a check for real on this PC and records the result, marked *Automatic*; **Run all** runs each of them in turn. OCR reads a page Maxwell draws; Grok Build is sent one small picture and must name the word in it; OpenCode is asked to write one file in a temporary folder at Project edits; the Time starter server is started with uv (downloaded once) and asked the time in Tokyo; Moonshine transcribes a sentence spoken by Windows' speech synthesizer (the model downloads once). Grok Build and OpenCode use your own sign-ins. A check that cannot run on this PC, such as an assistant that is not installed, says why and records nothing. *Update now installs and reopens* records itself when Update now reopens Maxwell. Since 0.77, Easy Swarm runs too: two signed-in coding assistants each add a file on their own branch of a throwaway repository, and both branches are merged; it runs in a temporary chat that is deleted afterwards, and since 0.81 your own chat stays open and usable while it runs. Colab needs you: follow its steps and choose Pass, Fail or Skip.

## The Maxwell folder

`Documents\Maxwell` is Maxwell's home folder (0.79). It holds the project library, and each chat without a project works in its own folder in `Maxwell\Chats`, which every assistant in that chat uses. Chats from before 0.79 keep their earlier folders so their assistants' sessions continue.

**MAXWELL.md** in the Maxwell folder is shared context: whatever you write there goes to every assistant, whether Codex, Claude, Antigravity, Grok, OpenCode, Nyquest, API or local models, at the start of each conversation, in every chat, with or without a project. Text inside `<!-- -->` comment marks is not sent. Open it from **Settings → Edit MAXWELL.md** or **Ctrl + K**, *Edit shared context*. Since 0.80, Maxwell sends it only as you approved it: after you save a change, or if anything else changes the file (an assistant with Full access can write to it), a notice asks you to **Review** the text and choose **Use it** or **Keep it off**, and assistants do not get the file until you do. A project's own `AGENTS.md`, `CLAUDE.md` or `GEMINI.md` and its project memory are added as before. A CLI that continues its own session already has the shared context from that session's first message.

## Storage and privacy

The Windows app and chat history are local. Hosted providers process submitted content remotely. Review notes, imports and snapshots for secrets before sharing. The Windows-encrypted profile is `%APPDATA%\Maxwell\relay-v1.bin`. It holds shared chats, settings, keys and recent usage events. Each launch keeps the three previous copies beside it as `relay-v1.bin.bak1` to `.bak3`. If the profile is unreadable or missing, Maxwell opens the newest readable copy, tells you, and keeps the unreadable file as `relay-v1.bin.damaged-…`. Backups contain the same chats and keys, so delete them too when removing a profile. Website partitions, vendor CLIs, downloaded files and provider histories follow their own storage rules. Markdown exports include notes and snapshots. Exports and clipboard copies are plain text. Deleting a Maxwell chat leaves independent usage records and any provider-side records untouched.

Since 0.76, the profile and each chat file are encrypted with a random 256-bit profile key (AES-256-GCM), kept in `profile.key` (and a copy, `profile.key.bak`) and protected by Windows for your account, as the profile itself was before. The first start of 0.76 converts the existing files and first copies each original, unchanged, into `%APPDATA%\Maxwell\Profile before 0.76`. Older versions of Maxwell cannot read the converted profile. To go back to 0.75 or earlier, close Maxwell, copy the contents of `Profile before 0.76` back into `%APPDATA%\Maxwell` (replacing the files there), then install the older version. Chats and settings changed after updating to 0.76 are not in those copies. Never delete `profile.key` and `profile.key.bak` together: without them the profile cannot be opened.
