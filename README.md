# Gambit for Windows

Gambit 0.47.0 is a local, unsigned Windows x64 prototype. Run independent chats at the same time, or keep one conversation going across Codex, Claude Code, Antigravity, Grok and Nyquest.

**New in 0.47.0** — **One-click updates and a calmer layout.** When an update is available, choose **Update now** in the notice or in **Settings → Updates**. Gambit downloads it, checks it against the release checksum, closes, installs it with only a progress window (no Setup pages to click through) and reopens with your chats, open tabs, side panels and window size and place as you left them. If Setup cannot finish, the previous version stays in place and Gambit says so when it reopens. This works from 0.47.0 on, for the installed copy; a portable copy still gets the full Setup. The sidebar now shows **New chat**, **Search**, **Inbox**, **Projects** and **Swarm**; **More** holds the rest and stays as you left it, and **Ctrl + K** finds everything. The Assistants panel lists the assistants that are ready and puts the rest behind **Set up more assistants**.

**New in 0.46.0** — **Easy swarms.** Start a swarm from any chat in one or two clicks: type `/swarm` and a goal (or `/swarm code …`, `review`, `research`), press **Ctrl + G**, or use **Ctrl + K**. Choose a preset (**Ask the room**, **Code on branches**, **Build + Review** or **Research**), click assistants on or off, and **Start swarm**. No project is needed: a chat's folder is the source, and a chat without a folder runs read only. The prompt review opens only when an assistant is near its usage warning or you ask for it, and Gambit remembers your team. When the run ends, each branch shows whether it merges cleanly, with **Run check**, **Merge** and **Discard** on the worker's card. In **Build + Review**, the reviewer sees the builder's diff. See [Projects and swarms](PROJECTS-AND-SWARMS.md#start-a-swarm-in-one-or-two-clicks).

**New in 0.45.0** — **Open source.** Gambit is now licensed under the [Apache License 2.0](LICENSE); [NOTICE](NOTICE) lists the libraries it includes. See the [privacy statement](#privacy-statement) for every connection Gambit makes, the [code signing policy](#code-signing-policy), and [SECURITY.md](SECURITY.md) to report a security problem privately. For contributors, `npm run smoke:all` runs every packaged UI test in one go.

**New in 0.44.0** — **Grok Build reads pictures.** Pictures you attach or paste now reach Grok Build too, like Claude Code, Codex and the API assistants. Gambit writes the message and its pictures to a private temporary prompt file for Grok Build (`--prompt-file`) and deletes it when the reply ends. A Grok Build version without that option says to update it.

**New in 0.43.0** — **Project memory.** Keep notes for a project folder, such as how to run the tests, where things live and decisions you have made. Every assistant gets them in every chat that uses that folder, ahead of the chat's pinned notes, so you stop repeating yourself. Open **Project memory** under **Shared context** (or with **Ctrl + K**), or select part of a reply and choose **Remember for this project**. Memory is stored encrypted in your Gambit profile, not in the folder, and is limited to 6,000 characters per folder.

**New in 0.42.0** — **Pictures in Word files.** **Open files** shows the pictures in a Word document where they appear, with their alt text. **Attach** under a picture (or **Attach all pictures** for up to six) adds it to your next message like a pasted picture, so an assistant can see charts and screenshots from the document. PNG, JPEG, GIF and WebP pictures are shown; others, such as Windows metafiles, are named in the text.

**New in 0.41.0** — **PDF text without extra tools.** **Open files** now shows the text of a PDF page by page, so you can select part of it and **Attach excerpt…** to a message. It is read by a built-in copy of Mozilla's PDF.js in a separate, time-limited process; nothing is sent anywhere. Scanned pages have no text layer and still open in the PDF viewer. The optional Python document tools are now only needed for page pictures and older Office formats.

**New in 0.40.0** — **Voice input.** Click the microphone next to the message box, or press **Ctrl + Shift + Space**, and speak. Windows' own speech recognition turns your words into text on this PC: no audio leaves it, and nothing is recorded or saved. A chip shows what it is hearing; the text goes in where your cursor is, and you can say "comma", "question mark" or "new line". It also works while a reply runs, so you can dictate an update and choose **Send next** or **Stop & send**. Press the shortcut again or click **×** to stop; it also stops after 90 seconds of silence. For higher accuracy, Windows voice typing (**Win + H**) also works in the message box. See [Voice input](SETUP.md#voice-input).

**New in 0.39.0** — **Maths and diagrams.** Formulas in replies written as `$…$`, `$$…$$`, `\(…\)` or `\[…\]` are typeset with KaTeX, while amounts such as $5 and $10 stay as text. ```` ```mermaid ```` blocks are drawn as diagrams (flowcharts, sequence diagrams, Gantt charts and more); **Code** shows the source and **Copy** copies it. Both are drawn from the text only: links, pictures and HTML in a formula or diagram are not kept, and nothing in them runs. Diagrams follow a light or dark theme.

**New in 0.38.0** — **Preview your app.** When a reply or a check after edits mentions a local address such as `http://localhost:5173`, choose **Preview** under the reply. The page opens in a Gambit preview window that runs its scripts but only moves between local addresses; other sites open in the normal viewer. **Screenshot** next to the message box (or **Ctrl + Shift + S** in the preview) attaches the page to your next message so the assistant can see it, and the preview reloads after a reply changes files. See [Preview](FILES.md#preview-local-dev-servers).

**New in 0.37.0** — **Ctrl + K and coloured code.** **Ctrl + K** (or **Search** in the sidebar) opens one search box over your chats and their message text, actions such as New chat, Compare, Inbox and Updates, assistants, models for the current assistant, individual settings and projects. Use the arrow keys and **Enter**. Code in replies is now highlighted, with its language shown above the block, and code files in **Open files** are highlighted by their extension. Highlighting only colours the text; nothing in a code block ever runs or becomes markup.

**New in 0.36.0** — **Grok Build joins as a coding assistant.** xAI's `grok` CLI now works like Codex, Claude Code and Antigravity: project access levels, review and undo, its own continuing session, Swarm, Compare, handoffs and scheduled tasks. **Connections → Grok Build → Install and sign in** sets it up. See [Connect the services](#connect-the-services).

**New in 0.35.0** — **Open anything.** Excel opens as a grid with sheet tabs, Word and Markdown as formatted text, PowerPoint slide by slide, and CSV as a grid, all built in with no Python or Office needed. PDFs open in the new **Gambit viewer** with zoom, search and print. Links can open there too, in a separate temporary session, and local HTML or SVG pages render with scripts off. See [Opening files](FILES.md#the-gambit-viewer).

**New in 0.34.1** — **Keep working while a reply runs.** Settings, themes, Telegram, the Inbox and other chats work at any time, and the message box stays open. Type an update and choose **Send next** (or press Enter) to send it when the reply finishes, or **Stop & send** to stop the reply and send your update with the original request and what the assistant had written so far. Only changes to the running chat's assistant, model, folder or access wait. See [Run multiple chats](#run-multiple-chats).

**New in 0.34.0** — **Continue on another assistant.** In **Settings**, choose up to three assistants to continue with. When a reply is refused for a usage, rate or credit limit before it changed anything, Gambit sends the same request in the same chat to the first one that is set up, below your usage warning and within its spending limit, and the reply says which assistant answered. It also works for tasks from Telegram. See [Continue on another assistant](#continue-on-another-assistant).

**New in 0.33.0** — **Tasks from Telegram and one Inbox.** Turn on **Take tasks from Telegram** in **Settings → Telegram**, then message your bot from your phone. Gambit runs each message in its **Telegram** chat and sends the reply back, with the check result when there is one. Commands such as `/use claude`, `/new`, `/status`, `/inbox` and `/stop` control it. The new **Inbox** in the sidebar collects everything that needs you: approvals, replies that finished in other chats, failed checks, comparisons ready to review and updates. See [Tasks from Telegram](#tasks-from-telegram) and [Inbox](#inbox).

**New in 0.32.0** — **Compare.** Send one task to two or three assistants at once with the compare button beside the branch button, or type `/compare` and the task. Each works in its own chat on its own git branch, so they never touch each other’s files or yours. Gambit runs your [check after edits](#check-after-edits) on every branch and shows the results side by side: check result, files and lines changed, the reply and the full diff. **Keep this one** merges the result you choose and deletes the other branches. See [Compare assistants](#compare-assistants).

**New in 0.31.0** — **Check after edits.** Set a check command for a project, such as `npm test`, in the access window. When a reply changes files, Gambit runs it and shows the result under the reply, with the output. **Ask … to fix** puts the failure in the message box, or let Gambit send it back automatically, up to three times. With **Full access** the check runs by itself. Otherwise Gambit asks first, because the check runs code the assistant may have just changed. See [Check after edits](#check-after-edits).

**New in 0.30.0** — **Long chats stay sharp.** When a handoff has to shorten earlier turns, **Preview handoff** offers **Summarize earlier turns**, or type `/compact`. The chat’s assistant summarizes all but the last two turns once, and later handoffs send that summary instead of excerpts. Gambit also adds `AGENTS.md`, `CLAUDE.md` or `GEMINI.md` from the project for assistants that would not read it themselves, sizes handoffs to local models to fit the context window set in **Settings**, and shows an estimate of the tokens each handoff uses. See [What goes with a handoff](#what-goes-with-a-handoff).

**New in 0.29.0** — **Every assistant can work on your project.** OpenAI, Anthropic, Grok, Nyquest and local models now get project tools for a chat’s linked folder, like Codex, Claude Code and Antigravity. At **Read only** they can list, read and search files. With **Project edits** they can also create and change files, and Gambit saves an undo snapshot first, so **Review and undo** works for their replies too. With command review on, they can ask to run a project command, approved one at a time. Paths stay inside the folder, and files such as `.env` and keys are never shared. Turn it off in **Settings**. See [API assistants](#api-assistants).

**New in 0.28.0** — **Updates that explain themselves.** Settings → Updates says when Gambit runs from a portable folder or from source, because Setup installs and updates a separate copy in your Programs folder. Setup now asks before replacing Gambit shortcuts that open a portable copy, instead of refusing. Setup also records the files it installed, so later updates recognise any unmodified install without a hand-kept list. Tests run on GitHub for every change.

**New in 0.27.0** — **Grok.** **Connections → Grok API** takes an [xAI API key](https://docs.x.ai/developers/api-reference) and lists the Grok models it can use. Grok can then take part in shared chats, handoffs, Swarm, reviews and scheduled tasks like the other API connections. Usage is billed per token by xAI. Grok Build, xAI's coding CLI, is planned as a coding assistant next to Codex, Claude Code and Antigravity.

**New in 0.26.1** — **Install and sign in from Gambit.** If Claude Code or Antigravity isn't installed, **Connections** offers **Install and sign in**. Gambit opens a window that installs the publisher's WinGet package (`Anthropic.ClaudeCode` or `Google.AntigravityCLI`), with no administrator rights or downloaded scripts. When you close that window, Gambit finds the new CLI and opens its own sign-in. Codex uses the Codex app from the Microsoft Store, and Gambit picks up the sign-in you made there. Gambit never copies a sign-in between PCs: each PC signs in to each service itself.

**New in 0.26.0** — **Reviewed tools reach Codex and Claude Code directly.** Selected MCP tools and reviewed project commands arrive as a `gambit` MCP server for each reply, so an assistant can make up to 50 reviewed calls in one run instead of restarting for each call, with a limit of 12 before. Every call still waits for your approval. See [Plugins & MCP](EXTENSIONS.md). Turn it off in **Settings** to go back to the earlier text method.

**New in 0.25.2** — Project command approvals show a risk level: Low, Medium or High. On Telegram, High-risk commands show only **Deny** and must be approved in Gambit, and **Settings → Telegram** can include the command line on each card. Release tools refuse to prepare or publish from a PC that is behind GitHub or reuses a version.

**New in 0.25.1** — **Approve from Telegram.** **Settings → Telegram** sends tool-call and project-command approvals to your own Telegram bot, with Approve and Deny buttons. Create a bot with @BotFather, paste its token, press Start and choose **Find my chat**. The first answer, in Telegram or in Gambit, wins. Cards carry only the assistant, the action type and the tool name. Off by default. This replaces the SSH relay from 0.24.0.

**New in 0.25.0** — **Scheduled tasks.** Choose **Scheduled** in the sidebar to have an assistant answer a saved prompt on chosen days and times, or every few hours, for example a weekday-morning summary of a project. Runs are read-only, use no MCP tools or history, respect send budgets, spending limits and a per-task daily cost cap, and post to the task's own chat with a notification.

**New in 0.24.0** — **Approve from another device.** Tool-call and command approvals could also be answered elsewhere. 0.25.1 replaces the 0.24.0 SSH relay with built-in Telegram support.

**New in 0.23.0** — **Swarms on branches.** With **Create files** and **Work on branches** on, each coding assistant in a swarm edits its own new git branch of the project's linked source, instead of an empty task folder. Afterwards, **Branches** in the Swarm window shows each branch's files, flags files that two workers both changed, checks each branch for conflicts with your checked-out branch, and suggests a merge order. Merge, keep or discard each branch.

**New in 0.22.0** — **Work on a branch.** In a git project, the branch button beside the folder gives a chat its own copy of the repository on a new `gambit/…` branch, so several chats can change one repository at once without touching each other or your checkout. When the work is ready, **Merge** commits anything uncommitted on the branch and merges it into your checked-out branch if git finds no conflicts. Or keep the branch for later, or discard it. Nothing is pushed.

**New in 0.21.0** — **Usage → Spending** estimates what each reply cost from the tokens the assistant reported, using built-in list prices for current Claude and OpenAI models that you can override. Direct API connections show a charge; Codex, Claude Code and Antigravity sign-ins show the API-equivalent value, usually covered by your plan. Set daily and monthly dollar limits for the OpenAI API, Claude API and Nyquest, with a warning at your alert threshold and an optional stop. Two chats can no longer edit the same project folder at the same time. Crashes and unhandled errors are now recorded, scrubbed of paths and names, under **Usage → Diagnostics**.

**New in 0.20.2** — "Close and update" waits for every Gambit process to close before starting Setup, and notes each step in `launch.log` next to the download. The repository is now public, so updates need no token or sign-in.

**New in 0.20.1** — Updates find git even when it is not on the PATH Gambit started with, allow more time for Git Credential Manager, and say why a sign-in could not be used.

**New in 0.20.0** — Windows notifications when a reply finishes, fails or needs approval in another chat or while Gambit is in the background. Click one to open the chat, or turn them off in Settings. **Settings → Updates** shows download progress, and Gambit tells you once when it has been updated, with what is new.

**New in 0.19.1** — **Settings → Updates** no longer needs a token for a private repository. Gambit uses the GitHub sign-in that git already has on this PC.

**New in 0.19.0** — In **Review and undo**, click any line to comment on it and send the comments to the assistant to fix. Ask another assistant to review the diff, for example Claude reviewing Codex. In git projects, commit the reply's changes, optionally to a new branch, with your own git name and hooks.

**New in 0.18.1** — Gambit can update itself. Open **Settings → Updates** to check the latest GitHub Release, or a folder such as a network share or OneDrive. Gambit downloads the Setup file, checks it against its checksum, then closes and runs it. See [Updates](#updates).

**New in 0.18.0** — Review and undo agent edits. Before Codex, Claude Code or Antigravity edits a project, Gambit saves a snapshot. Each editing reply then shows a button such as **+12 −3 · 2 files · Review and undo** with a diff for each file. Revert one part, one file or the whole reply. See [Review and undo](#review-and-undo).

**New in 0.17.6** — Paste, drop or attach up to 6 pictures with a message for Codex, Claude Code and the API assistants. Large pictures are shrunk to fit. Pictures are sent once and never saved; the chat keeps only their names. The Antigravity CLI accepts text only. Messages now send without a review popup unless something needs approval, such as a project brief, an API tool, a skill or MCP tools.

**New in 0.17.5** — Each assistant continues its own Codex, Claude Code or Antigravity session when it answers again, so it keeps what it already read and only your new message is sent (Settings → Continue each assistant's own session, on by default). Each reply shows what the agent changed, such as "3 files changed · 2 commands", and handoffs tell the next assistant which files changed. Claude can ask to run commands in Project edits with in-chat approval, a reply can make up to 12 reviewed tool calls, and Connections warns when an installed CLI is missing an option Gambit relies on.

**New in 0.17.4** — Select text and right-click **Copy**, or right-click a message, reply, code block, link or notice to copy it without selecting it first. Right-click the composer for editing commands.

[Windows test release](https://github.com/256kMagic/Gambit/releases/tag/v0.17.3) · [Second PC checklist](START-HERE.txt) · [Build from source](SETUP.md) · [Get started](#get-started) · [Plugins & MCP](EXTENSIONS.md) · [Opening files](FILES.md) · [Plan and research](PLAN.md)

**New in 0.17.3** · Profile schema v2 stores conversation transcripts in per-thread encrypted files with atomic rollback and single-thread salvage recovery. Active CLI chats continue past 15 minutes while reporting progress (capped at 15 minutes idle and 2 hours total). Inline MCP and Antigravity project-command approvals run without blocking other tabs, with verbatim Windows command quoting, TOCTOU-checked snapshot refreshes, configurable handoff limits up to 256,000 characters, structured API handoffs, and redacted local diagnostics.

**New in 0.17.1** · Try the portable x64 package with a fresh Windows profile. It includes the terminal runtime. Basic file previews work without Codex Python. Gambit keeps three encrypted profile backups and shows the running version in Settings.

**New in 0.17.0** · Enter **/colab project** to [link a Drive notebook](EXTENSIONS.md#google-colab) to a project. Drive support is experimental. Projects without a link open a blank scratch notebook. In **/colab**, connect, choose **Select cloud tools** and then **Use in chat** to read, add and run cells. Review each call before it runs.

**New in 0.16.0** · Gambit remembers [agent access](#agent-access) for each chat and folder. Set a default for new chats or update all existing chats in the same folder. [Saved MCP selections](EXTENSIONS.md#saved-tool-selections) return when you reconnect and Gambit verifies the tools. Each call still requires review.

**New in 0.15.0** · Use **/colab** to connect a Google Colab notebook and choose tools for chat. **/colab usage** shows local call counts, an optional daily cap and your last recorded compute balance. [Setup and limits](EXTENSIONS.md#google-colab)

**New in 0.14.1** · When Antigravity stops for file or tool approval, Gambit keeps your draft. Choose **Attach excerpt** to review a file, or **Use chat only** to preview one new request with project access, edits, skills and MCP calls off. Press **Send to Antigravity** to submit it. Check any earlier actions before retrying. A chat-only reply can explain an installation but cannot perform it.

**New in 0.14.0** · [Run multiple chats](#run-multiple-chats) with the same assistant or different ones. Click **+** for another chat or the counter next to it to see live replies and tool approvals across tabs.

**New in 0.13.2** · Press **Ctrl + P → Import all projects** to index available local workspaces and visible browser project links. Pin favorites, give projects local nicknames, search by folder or provider, and press Enter to resume the first match. [Project import and access](PROJECTS-AND-SWARMS.md#import-all-projects)

**New in 0.12.0** · Keep selected MCP tools connected while switching between Codex, Claude and Antigravity in one chat. Go to **Plugins & MCP → Explore → Tools** and check **Share with Codex, Claude and Antigravity**. Each call requires review. See [the integration guide](EXTENSIONS.md#switch-assistants-with-the-same-tools).

**New in 0.10.0** · [Plugins & MCP](EXTENSIONS.md) opens from the sidebar, Tool library, Connections or the box icon beside Tools. Press **Ctrl + Shift + M** to manage native extensions or select reviewed MCP tools for one assistant in the current conversation.

**New in 0.9.0** · [Score a film with one prompt](Google-Media.md#score-a-film-with-one-prompt). In a project chat with a Gemini web image, try `/film The blue knight jumps twice across the board. Keep the landing taps. | Playful cello and celesta.` Gambit requests a clip and a soundtrack, synchronizes them locally, and adds all three files to the conversation.

**New in 0.8.7** · Gambit gives Gemini Music time to switch from the general composer to the track editor. It checks that the editor stays empty before inserting your prompt. If you stop the task or type a draft during startup, Gambit leaves the prompt unsent.

**New in 0.8.6** · Gambit selects **Audio only → MP3 track** from a verified Gemini Music download menu. It can also reveal a video player’s download controls and wait for you to read Gemini’s upload notice. [See live test results](Google-Media.md#live-verification-on-december-13-2026).

## What changed in Gambit

**New in 0.8.3** · Type `/animate The knight hops across two squares` in a chat with a Gemini web image. Gambit checks the latest image against the saved file, then uploads that single image with the motion prompt. Use `/video` for a text-only clip and `/music` for a separate soundtrack.

**New in 0.8.2** · Gambit can save a full-size Gemini image from a browser export after matching the prompt and image. To recover a finished result, enter the original prompt in **Create**, choose **Retrieve existing result**, then open its Gemini conversation. This sends no new generation request.

**New in 0.8.0 · Experimental Gemini website generation.** Type `/image a blue knight on a chessboard`, `/video a flight over the coast` or `/music soft piano and cello` in chat. Or open **Create → Image, Video or Music → Google account**. Review the prompt and choose **Generate in Gemini**. Gambit uses the signed-in Gemini website, attempts one download and adds the result to chat. See the [Google media guide](Google-Media.md) for storage, **Take over** and **Import file**.

Review is on by default. **Settings → Run media requests in Gemini without review** lets recognized chat requests use your Google account’s quota immediately. Both `/animate` and `/film` upload the last Gemini image. Gambit cannot verify Ultra access or remaining credits. The optional Gemini API has separate billing. See [Google media](Google-Media.md) for live verification and limits.

Gambit 0.7 added a [tabbed browser](WEB-TOOLS.md) for Google, ChatGPT, Claude, Antigravity and Nyquest. Click **Browser** or press **Ctrl + Shift + B**.

Gambit 0.6 added **Open files** with **Ctrl + O**, drag and drop, reviewed excerpts, audiobook chapters and local document previews. The [file guide](FILES.md) describes coverage and how to ask Codex to research an unsupported format.

Gambit 0.5 introduced [shared projects and parallel swarms](PROJECTS-AND-SWARMS.md). Choose **Projects** to create a project in `Documents\Gambit Projects` or link an existing source folder. Press **Ctrl + G** to orchestrate a team.

This upgrades Gambit 0.7.1 and earlier releases. Gambit uses the same Windows-encrypted profile and site partitions. Keep the original profile folder name. Use one build at a time.

- **Create** opens [Google media](Google-Media.md), [Claude Design](https://support.claude.com/en/articles/14604416-get-started-with-claude-design) and [ChatGPT dot](https://help.openai.com/en/articles/20001530-getting-started-with-your-dot). The **Tools** button beside each service opens its guides. Use **Ctrl + J** and type `/design` for the Claude Code command.
- **Midnight** is the new default. The knight changes in the app, the tool library and the window icon while you preview themes. Applying a theme updates the original Gambit desktop shortcut if its target and icon still belong to this build. Windows can cache a pinned icon. The executable icon stays blue. An older Ivory or Windows-following profile opens once in Midnight. You can save any theme after the upgrade.
- Click **Themes** to preview Midnight, Ivory, Obsidian, Garden, Parchment or Amethyst. Choose **Match Windows appearance** to follow light and dark mode. Apply to save. Cancel or Escape restores the previous theme.
- Press **Ctrl + J** for the **Tool library**. Filter by assistant, category and location. Search by name, feature or slash command. Pin a tool with the star. The grid beside each assistant opens its own list.
- For each shared reply, the branch button starts a new conversation through that turn. The edit button creates a branch with the original request ready for editing. Current pinned notes, file snapshots and project carry over. The branch starts read-only with no selected MCP tools. No prompt is sent until you press Send.
- **ChatGPT** on the right opens an isolated web app. **Codex** is the shared chat connection using the installed CLI. The website has its own sign-in, model choices, history and usage.

### Tool reference

[Browse all 406 entries offline](Gambit-Tools.html) by opening the file locally. This index covers the built-in tools. Use **Plugins & MCP** for the current provider catalogs.

| Location | Entries | Operation |
|---|---:|---|
| Gambit | 26 | Conversation, context, model, browser and appearance actions. Includes Create and three [Google media tools](Google-Media.md) with account and API options. |
| [Shared chat](API-TOOLS.md) | 5 | OpenAI or Claude API web search and code execution, plus Nyquest live web data. Requires the relevant API connection and a compatible model. Review costs and context before sending. |
| [Terminal](CLI-TOOLS.md) | 247 | 178 command drafts and 69 manual guides. Insert places the command in an interactive CLI. You decide when to press Enter. |
| [Web app](WEB-TOOLS.md) | 117 | 80 shortcuts to specific pages and 37 guides to features within provider menus. Some use the same URL. |
| Desktop app | 11 | Five Windows launch actions and six desktop feature guides. ChatGPT and Codex share a Windows app here. The Nyquest Windows entry is an installed browser app. IDs reflect this PC. |

Feature availability varies with provider version, region, account and organization. A listing does not guarantee access. Browser opening for answer citations requires confirmation. External websites and apps have their own permissions.

## Get started

1. For a source checkout, follow [Windows setup](SETUP.md) first. Run `dist\Gambit\Gambit.exe` and keep `dist\Gambit` and `dist\tools` together. Open **Connections** to check the providers you use.
2. Pick an assistant at right and type a message. Press **Enter** to send or **Shift + Enter** for a line break. Use **Ctrl + N** for a new chat. **Ctrl + K** opens search and commands: chats and the text of their messages, actions, assistants, models, settings and projects. Use the arrow keys and **Enter**; **Esc** closes it.
3. To continue elsewhere, wait for this chat's reply and click a different assistant in the same conversation. The draft, completed replies, project folder, notes and attached text remain in place. The first send across providers opens a review. Check the text, then choose **Send to** the new assistant. Switch back the same way.
4. To resume existing work, choose **Import chat**. Use an unzipped ChatGPT or Claude JSON export, one Codex or Claude Code JSONL session, a JSON message array or UTF-8 TXT or Markdown. Choose a conversation and check the visible text. Importing never sends it. Use the title menu for rename, favorite, Markdown export or deletion.

## Run multiple chats

Send your first request. While it runs, choose **+** or **Ctrl + N** for a new chat with the same assistant. Choose a provider under **Start another chat** to open a separate conversation with that assistant. Each tab can have one reply in flight. Two tabs can use the same provider at the same time. Account limits, usage and billing still apply to the combined requests.

| Task | Control |
| --- | --- |
| Monitor all open chats | Click the counter beside **+** to see live previews. Select a card to open it. |
| Switch chats | Click a tab, press **Ctrl + Tab** or **Ctrl + Shift + Tab**, or use **Ctrl + 1** through **9**. |
| Review an MCP action | Select the tab marked **Review**. Only the requesting chat can approve the call. **Review later** leaves it waiting until its approval expires. |
| Cancel one reply | Open its tab and click **Stop**. The prompt returns to that chat. Other chats continue. |
| Add to a running reply | Type while it works and choose **Send next** or press **Enter**. The message sends when the reply finishes; **Edit** takes it back. If the reply fails, it returns to the message box. |
| Change direction | Type your update and choose **Stop & send**. Gambit stops the reply and sends your update with the original request, what the assistant had written so far and any files it changed. |
| Use Gambit during a reply | Settings, themes, Telegram, Usage, the Inbox, notes, pictures, attachments and other chats all work. Only switching the running chat's assistant or model, or changing its folder, access or undo history, waits until you stop it or it finishes. |
| Close a finished tab | Click **×** or press **Ctrl + W**. Reopen it from Conversations or **Ctrl + K**. |

Each conversation keeps its own transcript, notes, attachments, drafts, model choices, agent access and tool selections. A new chat inside a shared project retains its folder and brief. Already dispatched requests keep their original permissions, so avoid assigning overlapping edits to the same files. For a team with separate work folders, use [Swarm](PROJECTS-AND-SWARMS.md).

### Inbox

**Inbox** in the sidebar shows a count of what needs you: approvals waiting in any chat, replies that finished in a chat you were not looking at, replies whose [check](#check-after-edits) failed or that did not finish, [comparisons](#compare-assistants) whose assistants have all finished, and an available update. Approvals come first. **Open** or **Review** takes you there. **Mark all read** clears finished replies; approvals and comparisons stay until you answer or end them.

The app restores recent tabs on restart. Closing Gambit while requests are running asks whether to stop all of them. Interrupted prompts return as drafts and never resend automatically. Guided planning, swarm runs and media generation use their own foreground controls. Existing background chat requests can finish during those operations. In [Browser](WEB-TOOLS.md), press **Ctrl + N** to open the current service again in a separate tab.

## Choose a model and reasoning effort

At the top of the message box, click **Model** beside the assistant's name. Search the list, enter a custom model ID or choose **Use default**. Open **Effort** on the right to choose how much reasoning the assistant should use. **Auto · Medium** means the model reports Medium as its default. Higher settings can take longer and use more of your allowance.

Gambit remembers model and effort per assistant in each chat. Your latest selection also sets the default for new chats. Switching back to an existing conversation restores its choices. Choosing an explicit effort also selects a specific model. Changing models resets incompatible levels to **Auto**. Set [agent access](#agent-access) separately.

- Codex and Antigravity get their lists from the installed tools. Claude Code lists 13 [versioned model IDs](https://platform.claude.com/docs/en/about-claude/model-deprecations) before four aliases. Selecting an exact version pins it. Aliases can change. Model access, overrides and any additional credits depend on your account. The Claude API picker takes its list from the account after a successful model check. Choose a model first if the CLI default is unknown.
- Nyquest Auto chooses the route. Select a compatible OpenAI route for manual effort. API and local models show effort levels where Gambit knows the setting. Unknown models use **Auto**.
- The settings apply to the next shared-chat message and to newly opened native terminals. An existing terminal and a site under **Browser** have their own controls.

## Connect the services

| Choice | Setup and scope |
|---|---|
| **Codex** | Uses the Codex app from the Microsoft Store (or an npm install) and the sign-in made on this PC, including ChatGPT sign-in. Direct **OpenAI API** requests use a separate API key. For the ChatGPT website choose **Browser → ChatGPT**. |
| **Claude** | If Claude Code is missing, choose **Connections → Claude → Install and sign in**. Otherwise choose **Sign in** and complete the Claude Code sign-in. Return to **Check sign-in**. A Claude Desktop session can be separate. **Claude API** uses an Anthropic key. |
| **Antigravity** | Uses Google's `agy` CLI. If it is missing, choose **Connections → Antigravity → Install and sign in**. The CLI uses its Google sign-in. The web panel and native CLI offer different features. |
| **Grok Build** | xAI's coding CLI, `grok`, as a fourth coding assistant next to Codex, Claude Code and Antigravity. If it is missing, choose **Connections → Grok Build → Install and sign in**: Gambit installs WinGet package `xAI.GrokBuild` and opens `grok login`, which signs in with your Grok account (SuperGrok or X Premium+). If `XAI_API_KEY` is set in your environment, Grok Build uses it instead, billed per token by xAI; Gambit passes that key only to Grok Build. **Read only** gives it read, search and list tools; **Project edits** adds editing and new files; **Full access** adds commands and web fetch. Gambit sets this with Grok's tool list and explicit allow and deny rules, which win over the Claude Code permission rules Grok would otherwise import. For Gambit's runs, Grok's import of Claude and Cursor skills, rules, instruction files, MCP servers and hooks is turned off, and MCP tools and subagents are always denied; your own Grok, Claude and Cursor settings are unchanged. If Grok says it did something its access level did not allow, Gambit adds a note under the reply. It continues its own session between messages. Pictures you attach are sent to it in a private temporary prompt file (0.44.0). |
| **Grok** | Under **Connections → Grok API**, paste an xAI API key from the [xAI console](https://docs.x.ai/developers/api-reference) and choose **Save & check** to list the models your key can use. Requests go only to `https://api.x.ai/v1` and are billed per token by xAI. Hosted web search and code tools are not offered for Grok yet. |
| **Nyquest** | Under **Connections → Nyquest**, enter a [personal API token](https://docs.nyquest.ai/developer-api/openai-compatibility) and choose **Save & check**. Leave the model blank for `nyquest/auto`. |
| **Local model** | Select via the assistant menu next to **Model**. Supply a running OpenAI-compatible loopback server and installed model ID. The default is `http://127.0.0.1:11434/v1` and `llama3.2`. Gambit includes no model weights. Check your server's own routing to ensure local inference. |

API connections use saved keys or `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `NYQUEST_PAT` and optionally `LOCAL_API_KEY`. Enter keys only in Connections. **Save & check** requests the model list. This checks connectivity and listing access. It does not prove the account can generate with the selected model. Use **Model** above the message field to match account access. Direct API calls may incur charges. CLIs use their own authentication and billing settings, including their respective environment variables.

## What goes with a handoff

**Preview handoff** shows the exact text Gambit supplies. The provider's CLI can add its own instructions and read project files. Use **Pinned notes** for non-negotiable decisions, current status and the next step. Pin a useful reply with its pin icon. Attached text files are snapshots. Remove and reattach them after edits.

| Item | Limit in this build |
|---|---|
| Chat input and pinned notes | 32,000 and 8,000 characters respectively |
| Project memory | 6,000 characters per folder |
| Attached snapshots | Up to 12 reviewed text excerpts totaling 40,000 characters |
| Chat imports | 32 MiB per file. Supported structured imports select visible text and exclude tool payloads. Plain text is included verbatim. |
| Outgoing text | 64,000, 128,000 or 256,000 characters, chosen in **Settings**. Local models get less, to fit the context window set in **Settings** (8,192 tokens unless you change it). The preview shows an estimate of the tokens. |

When history grows, Gambit prioritizes notes, attached files, the original goal and recent turns. It labels excerpts and reports the number of omitted turns before sending. The original transcript remains local. Pin a missing decision before continuing. A repeated long history can increase provider token usage.

**Summarize earlier turns** in the preview, or `/compact` in the message box, asks the chat’s current assistant to summarize everything except the last two turns, with no tools and no project access. The request counts toward usage and spending like a reply. Later handoffs send the summary in place of those turns. The preview shows the summary and can remove it. Gambit stops using a summary if any turn it covers changes.

If the project folder has `AGENTS.md`, `CLAUDE.md` or `GEMINI.md` in its root, Gambit adds it to the handoff for an assistant that would not read it itself: Claude Code gets `AGENTS.md` when there is no `CLAUDE.md`, Codex gets `CLAUDE.md` when there is no `AGENTS.md`, and API assistants with project tools get the first file found. Up to 32 KB is included, marked as instructions that grant no permissions. Antigravity keeps its own rules.

## Agent access

Choose a trusted local folder in **Projects**, select an assistant, then click the access level beside the composer. Gambit remembers your choice for that chat and folder across assistant switches, tab changes and restarts. Returning to a folder restores its choice. A replacement folder at the same path starts read-only.

| Level | What the agent can request |
|---|---|
| **Read only** | Inspect project files without editing them. This is the starting level unless you set a folder default. |
| **Project edits** | Read and change files in the working project. |
| **Full access** | Edit the project, run commands and use online resources for your request, subject to the installed agent's controls. |

To set the same level across a project, wait for active replies to finish and check **Apply to all … chats in this folder** when multiple chats share the folder. To use the level for future chats too, choose **New chats in this folder → Use the selected level**. Click **Save access**. Changing the default alone leaves other existing chats as they were. To reduce access, choose **Read only** and update both settings as needed.

With **Full access**, Codex gets search and network access in its workspace-write sandbox. Claude Code gets shell and web tools in automatic permission mode. Antigravity can run commands without prompting, even when the Windows sandbox is unavailable. These commands can reach files outside your project and the network with your Windows account’s permissions. Only use Full access for trusted projects. Antigravity’s built-in URL reader can read eligible HTTPS hosts you include in the current prompt. Provider rules can still block actions. Websites, API connections, terminals and swarms have separate controls. [MCP tools](EXTENSIONS.md#saved-tool-selections) require review at every level and can act outside the project. [Colab](EXTENSIONS.md#google-colab) also requires browser consent.

### Check after edits

Click the access level beside the message box and enter **Check after edits**, such as `npm test` or `dotnet test`. It is saved for that folder. When a reply changes files there, Gambit runs the check in the chat’s working folder (its branch folder when it has one), for up to 10 minutes, and shows **Check passed** or **Check failed** under the reply, with the last 4,000 characters of output.

- With **Full access**, the check runs by itself. With **Project edits**, Gambit asks first on the usual approval card, which Telegram can answer, because the check runs code the assistant may have just changed, such as a test file.
- **When the check fails** can show the result and let you decide, or send the failure back to the same assistant up to three times. Automatic rounds happen only while the chat is open, and start again when you write. **Ask … to fix** puts the failure in the message box for you to review and send.
- **Stop** during a check ends the check and keeps the reply.
- The check never runs for a reply that changed nothing.

### API assistants

OpenAI, Anthropic, Grok, Nyquest and local models use Gambit’s project tools for the chat’s linked folder, or its branch folder when the chat [works on a branch](#work-on-a-branch). They have no shell of their own, so **Full access** works like **Project edits** for them.

| Level | Tools |
|---|---|
| **Read only** | `gambit_list_files`, `gambit_read_file` and `gambit_search_files` |
| **Project edits** | Also `gambit_write_file` and `gambit_edit_file`. Gambit saves an undo snapshot first. With **Settings → Let … API assistants request project commands**, also `gambit_run_command`, approved one at a time. |

Paths must be relative to the folder. Gambit refuses paths outside it, junctions and links that lead outside, `.git` internals, Windows device names, and files that usually hold secrets, such as `.env`, `.npmrc`, `*.pem`, `*.key` and `id_rsa`. Listings and searches skip `node_modules`, build output and those files. A reply can make up to 60 tool calls. The provider receives the file contents the model reads. Turn the tools off with **Settings → Give API assistants project tools**. API chats then send only attached snapshots, as before 0.29.0.

If Antigravity stops at a terminal command, check the folder beside the message box. An **(empty)** label means Gambit found no entries there. To work on existing code, select the folder that contains it. The command permission applies only to Antigravity requests in a project with **Full access**, including saved choices. Gambit leaves the global Antigravity settings alone.

In a Codex, Claude Code or Antigravity CLI chat, each progress update restarts a 15-minute inactivity timer. Long tasks can keep working while the agent reports progress. A silent command can still time out. Use **Stop** to end a run sooner.

### Review and undo

Before Codex, Claude Code or Antigravity edits a project, Gambit saves a snapshot of the folder. After the reply, a button such as **+12 −3 · 2 files · Review and undo** opens a diff for each file. Revert one part of a file, a whole file or every change from that reply. Gambit leaves alone any file that a later reply or you changed since, and says which files it kept. Replies that fail or are stopped after editing get the same option in the error notice.

In a git project, snapshots are hidden commits under `refs/gambit/` in that repository. Your branches, staging area, HEAD and files are never changed, and nothing is pushed. In other folders, Gambit keeps a separate repository in its profile folder and skips `node_modules` and similar folders. New files over 20 MB are not saved. Snapshots expire after 30 days. Commands such as database changes or deployments cannot be undone this way. Turn snapshots off in **Settings → Save an undo snapshot before agents edit a project**.

In the same window, click any line to comment on it. **Send comments** puts them in the message box for the same assistant, so you can check them before sending. **Ask another assistant to review** switches the chat to the assistant you pick and drafts a review request with the diff. In a git project, **Commit these changes** commits only this reply's files that are still in place, optionally on a new branch. It uses your git name and runs your hooks. Other staged work stays staged, and nothing is pushed.

Only one chat at a time can edit a project folder. If another chat is already editing it, Gambit asks you to wait. Read-only chats in the same folder can still run.

### Work on a branch

To run several editing chats on one git repository, click the branch button beside the folder and choose **Start branch**. Gambit creates a new `gambit/…` branch from your current commit and checks it out in a separate folder inside its profile (a git worktree). That chat's agent reads and edits only there, so other chats and your own checkout are untouched. Uncommitted changes in your folder are not copied, so commit them first if the agent needs them. Undo snapshots and **Review and undo** work in the branch folder too.

Click the branch button again to see the files and commits on the branch:

| Action | What happens |
|---|---|
| **Merge into …** | Commits any uncommitted work on the branch with your git name and hooks, then merges it into the branch checked out in your project folder. Gambit first asks git whether the merge would conflict. If it would, nothing changes and Gambit lists the files, so you can ask the agent to merge your branch into its own and resolve them. Your folder must have no uncommitted changes to tracked files. |
| **Keep branch** | Removes the branch folder and returns the chat to your project folder. The branch stays in your repository. |
| **Discard** | Deletes the branch folder and the branch, including unmerged work. |

Nothing is pushed. A chat with a branch cannot change folders or be deleted until you merge, keep or discard it.

### Compare assistants

To see how different assistants handle the same change, click the compare button beside the branch button, or type `/compare` followed by the task. Choose two or three assistants. Gambit creates a chat for each on its own `gambit/…` branch from your current commit, sends them the task at the same time and leaves your current chat open. A notice above the message box shows their progress.

- Each assistant gets the same access as the chat you started from, which must be **Project edits** or **Full access**. Compare never raises access. API assistants need project tools turned on in **Settings**.
- If the folder has a [check after edits](#check-after-edits), it runs on every branch. Automatic fix rounds run in the background for comparison chats.
- The comparison shows each result side by side: the check, the files and lines changed, the reply, and **Changes** for the full diff including uncommitted work. **Open chat** continues with one assistant on its branch.
- **Keep this one** commits that assistant’s work on its branch with your git name and hooks, merges it into the branch checked out in your project folder if git finds no conflicts, then deletes every comparison branch. **Discard all** deletes them without merging. The chats stay in your history.
- Each assistant uses its own quota or API credit, so a comparison of three costs about three times as much.

Stopping a request cannot reverse actions already taken outside the project folder. Gambit keeps your draft after a failed or interrupted send and never retries automatically, except as you set in [Continue on another assistant](#continue-on-another-assistant). If a task stops, ask the agent to check the files and finish only the remaining work.

## Watching usage

Enter **/colab usage** to see this project's notebook calls and code run attempts today. You can cap calls across all chats and manually record the compute units shown by Google. The cap cannot stop an active runtime. [Check usage and release a Colab runtime](EXTENSIONS.md#google-colab).

Google media has a separate API attempt meter. Website generation draws on the signed-in account’s plan. Check Google directly for available credits and limits.

**Usage** lists local send attempts today, reported token counts, known provider percentages, reset times and sources. Each provider starts with an adjustable local budget of 50 sends per day. Reset is local midnight. Failed and cancelled sends count because the provider may have received them. Imported and pasted turns do not. An 80% warning offers a switch for the active assistant. Change **Settings** for the threshold or **Connections** for a daily budget. These are advisory limits. Confirm the destination before sending.

### Continue on another assistant

In **Settings → When an assistant reaches a limit, continue with**, choose up to three assistants in order. It is off until you choose one. When a reply is refused because the assistant reached a usage, rate or credit limit, Gambit sends the same request in the same chat to the first assistant in your list that:

- is set up and signed in,
- is below your usage warning (**Warn when usage reaches**) and within its [spending limit](#spending), and
- has project tools, if the chat has a project folder.

The reply shows **Continued on … because … reached a limit**. If that assistant reaches a limit too, Gambit tries the next one. Each assistant is tried once, then the chat shows the last error and keeps your message as a draft.

Gambit switches only when nothing ran: the refused reply made no file changes and used no tools. If it changed files or the undo snapshot is off for a project chat, Gambit shows the error instead, so you can check the files first. Other failures, **Stop**, API tool requests and [comparisons](#compare-assistants) never switch. Each assistant uses its own quota or credit.

### Spending

**Usage → Spending** estimates what replies cost from the token counts each assistant reports, including cache reads and writes where the provider reports them. Built-in list prices cover current Claude and OpenAI models as of December 16, 2026. Add or override a model under **Custom prices**, one per line: the model ID, then USD per million input, cached input and output tokens. Replies from a model with no price are counted separately.

- **OpenAI API, Claude API and Nyquest** are billed per token. Set daily and monthly dollar limits. Gambit warns at your alert threshold and, if you choose, stops sending to these connections until the limit resets.
- **Codex, Claude Code and Antigravity** sign-ins usually draw on a subscription. Their figure is the API-equivalent value, never a charge, and limits do not apply to them.
- **Local models** are free.

Totals cover the last 31 days of send attempts, including failed attempts that reported tokens. Project totals add up the saved replies of every chat linked to that folder. These are estimates. Check each provider's billing for actual charges.

Signed-in Codex and Antigravity account limits refresh at startup and every 10 minutes while Gambit is running. Use **Fetch limits** for an immediate check. **Settings** can turn off automatic requests and recent local-log readings independently. Local samples cover bounded portions of recent files, may include more than one account and can miss other devices and older sessions. Claude can report percentages during a conversation. Its sampled output tokens alone do not establish a plan limit. An API rate window describes short-term capacity. Check provider billing separately.

### Approve from Telegram

**Settings → Telegram** sends each tool-call and project-command approval to your Telegram as a card with **Approve** and **Deny** buttons. Answer there or in Gambit. The first answer wins, and the other card closes. An expired card never approves anything. Gambit's own three-minute expiry still applies.

To set it up:

1. In Telegram, message **@BotFather**, send `/newbot` and copy the bot token.
2. Paste the token in **Settings → Telegram**.
3. Open your new bot in Telegram and press **Start**.
4. Choose **Find my chat**, then **Send test**. Turn on **Send approval requests to Telegram** and save.

Use a bot only for Gambit. Telegram lets one program at a time read a bot's messages, so a bot that another program or webhook already uses won't work. Gambit reports this when it happens. You can also turn on a short message when a reply finishes or fails.

The token is stored in Gambit's encrypted profile and never shown in the window again. Gambit connects only to `api.telegram.org` and opens no network port. While a card is open, it checks Telegram for button presses. It accepts a press only from your own private chat with the bot, for that card, before it expires. Cards include the assistant, whether it is a tool call or a project command, the MCP server and tool name, a project command's risk level, and the expiry. Tool arguments, file paths and message text never leave this PC. Command lines and chat titles are sent only if you choose; chat titles come from your first message. Telegram stores the cards like any other message, and bot messages are not end-to-end encrypted.

The risk level is a cautious hint, not a sandbox. **Low** is only for plain read-only commands such as `git status` or `rg`. **High** covers deleting files, pushing or publishing, rewriting git history, network access, running downloaded or encoded code, stopping processes and changing system settings. Everything else is **Medium**. A High-risk command shows only **Deny** on Telegram and can be approved only in Gambit.

### Tasks from Telegram

Turn on **Take tasks from Telegram and send their replies back** in **Settings → Telegram**. While Gambit is running, any text you send to your bot goes to one Gambit chat, the **Telegram** chat, as if you typed it there. Gambit answers *“Codex is working on it.”* and, when the reply finishes, sends it back with the [check](#check-after-edits) result when there is one. Long replies are split into up to four messages; the rest stays in Gambit. Approvals for that chat arrive as cards, as above.

| Command | What it does |
|---|---|
| any text | Sends it to the Telegram chat. One task at a time. |
| `/new [task]` | Starts a fresh Telegram chat with the same assistant, project and access, and optionally sends the task. |
| `/use claude` | Switches the Telegram chat's assistant: `codex`, `claude`, `antigravity`, `openai`, `anthropic`, `grok`, `nyquest` or `local`. It must be set up in Gambit. |
| `/status` | Lists running replies and the Telegram chat's assistant, project and access. |
| `/inbox` | Lists what is in the [Inbox](#inbox). |
| `/last` | Sends the last reply again. |
| `/stop` | Stops the Telegram chat's reply. |

The Telegram chat starts with no project folder, so its assistant works in a scratch folder with read-only access. To let it work on a project, open the chat in Gambit and choose a folder and access there. Telegram can never change folders, access or settings. Gambit accepts messages only from your own private chat with the bot, ignores messages sent before it started listening, and keeps listening only while this setting is on. Anyone who can use your Telegram account can send tasks, so protect it like a password. Reply text is sent to Telegram only for these tasks, and like all bot messages it is not end-to-end encrypted.

## Scheduled tasks

Choose **Scheduled** in the sidebar, then **New task**. Give it a name and a prompt, pick an assistant and optionally a model, and choose days and a time or a number of hours between runs. For Codex, Claude Code and Antigravity, you can let the assistant read the current chat's project folder.

| Rule | Detail |
|---|---|
| Read-only | Agents run with read-only access. Gambit offers no MCP tools or reviewed commands, and asks the assistant not to change anything. |
| Fresh each time | Each run sends the saved prompt alone, without earlier answers, so its cost stays predictable. |
| Own chat | Answers go to a chat named **Scheduled · *task*** and you get a notification. Gambit never switches your open chat. |
| Limits | Runs count toward the assistant's daily send budget and spending limits. Each task can have its own daily cost cap, required for the OpenAI API, Claude API and Nyquest. A run that would pass a limit is skipped and noted, never queued. |
| Missed runs | Gambit must be open. If it was closed at the scheduled time, the task runs once when Gambit opens, within six hours. Older missed runs are skipped. |

**Run now** starts a task immediately. A task that is already running never starts a second time.

## Native tools and websites

The terminal icon beside Send opens an interactive native CLI inside Gambit. That session uses the CLI's normal permissions, independent of Gambit's shared-chat access level. Use **Review handoff** to inspect the text before pasting. Shift-drag over an answer and choose **Add selection to chat**. Confirm the question and edited response before saving. Close the terminal when done.

**Browser** opens supported provider pages in up to 12 tabs. Click **+** to find another tool. In **Project**, edit the local prompt or preview a handoff, copy it and paste it into the page. Choose **Add reply** to review and save a reply or result. **Chat** hides the pages while work continues. Each provider has its own sign-in session. The trash button clears all tabs for that provider after a second click. Some sign-ins need a regular browser. See [browser controls and limits](WEB-TOOLS.md).

**Settings → Continue each assistant’s own session** (on by default) lets Codex, Claude and Antigravity resume their own session when they answer again in the same chat with the same project, access level, model, notes and snapshots. Gambit then sends only the new message, so the agent keeps what it already read and the provider can reuse its prompt cache. Each CLI stores those session files in its own folder on this PC, outside Gambit’s encrypted profile. A turn from another assistant, a pasted reply, a failed reply, a branch or a settings change sends the full conversation again. If a CLI has deleted its session, Gambit resends the full conversation automatically.

The shared chat carries context across assistants. Separate terminal sessions and ordinary website tabs require manual transfer. **Generate in Gemini** can return one media result automatically. Future handoffs can include its prompt and filename. The media itself stays in the project’s `Assets` folder or `Downloads\Gambit`. Gambit does not synchronize provider histories or memories.

## Updates

Open **Settings → Updates**. Gambit shows the installed version and checks one source:

- **GitHub Releases** for `256kMagic/Gambit`, or another repository you enter. For a private repository, Gambit uses the GitHub sign-in that git already has on this PC, without asking, and sends it only to GitHub. A public repository needs no sign-in. You can save a token instead to use a different account. It is stored with your encrypted profile.
- **A folder**, such as a network share or OneDrive, that holds `Gambit-Setup-x.y.z-x64.exe` and its `.sha256` file. Gambit uses the newest version in the folder.

Gambit checks once at startup and shows a notice when an update is available. Choose **Update now**, in the notice or in **Settings → Updates**. Gambit downloads the update and installs only a download that matches its checksum. Then it closes, Setup backs up the current version and installs the new one showing only its progress, and Gambit reopens where you left off: the same chat, open tabs, panels, window size and place, and any unsent draft. If Setup cannot finish, it restores the previous version, and Gambit reopens and says why. **Check now** checks again. The source, a token and the startup check are under **Update settings** in the same window. Builds before 0.47.0 use the older steps: **Check now**, **Download**, then **Close and update**, which opens the full Setup. Builds before 0.18.1 have no updater, so install 0.18.1 by running its Setup once.

Setup installs Gambit in `%LOCALAPPDATA%\Programs\Gambit` and updates only that copy. If you run Gambit from a portable folder or from source, **Settings → Updates** says so, and the button reads **Download and open Setup**: Setup then shows its pages and installs a separate copy, which shares your chats and settings because both use the same profile. If Gambit shortcuts already exist without an installed copy, Setup asks before replacing them. Run silently, it refuses instead. Setup checks that the installed files are unmodified before updating them. From 0.28.0 it records their hashes in the uninstall entry for this check.

## Storage and privacy

The Windows app and chat history are local. Hosted providers process submitted content remotely. Review notes, imports and snapshots for secrets before sharing. The Windows-encrypted profile is `%APPDATA%\RelayWorkspace\relay-v1.bin`. It holds shared chats, settings, keys and recent usage events. Each launch keeps the three previous copies beside it as `relay-v1.bin.bak1` to `.bak3`. If the profile is unreadable or missing, Gambit opens the newest readable copy, tells you, and keeps the unreadable file as `relay-v1.bin.damaged-…`. Backups contain the same chats and keys, so delete them too when removing a profile. Website partitions, vendor CLIs, downloaded files and provider histories follow their own storage rules. Markdown exports include notes and snapshots. Exports and clipboard copies are plain text. Deleting a Gambit chat leaves independent usage records and any provider-side records untouched.

### Privacy statement

Gambit sends no telemetry, analytics or crash reports to its authors. It transfers information to other networked systems only when you ask it to:

- Messages, attached files and pictures go to the provider you choose for that chat: a coding CLI (Codex, Claude Code, Antigravity, Grok Build) or an API service you connected. Their privacy policies apply to what they receive.
- Services you set up yourself: usage and model lists from connected providers, Telegram approvals, Google Colab, scheduled tasks and websites you open in Gambit.
- Installs you start: WinGet packages and optional tools.
- **One exception:** by default Gambit asks GitHub (`api.github.com`) once at startup whether a newer release exists. That request carries no chat content, keys or account data. Turn it off in **Settings → Updates**.

## Build and test

Use [SETUP.md](SETUP.md) for a clean checkout, optional document and media tools, tests and upgrade instructions. The source includes the theme icons, browser libraries and their notices. Install Electron and the separate terminal runtime from the two lockfiles. The repository excludes builds, provider executables, local previews, project files and account profiles.

Run `npm run smoke:all` after `npm run build` to run every packaged UI test in one go; `npm run smoke:all -- --filter swarm` runs a subset. Keep browser library licenses in `vendor`, the packaged runtime notices and the notices for any tools you install.

## Code signing policy

Gambit releases are not code-signed yet, so Windows SmartScreen may warn when you run Setup. Check each download against the `.sha256` file published with it. Signing is planned through the SignPath Foundation's free program for open-source projects; this section will name the certificate once it is approved.

Every release is built from this repository's source with `npm run build` and `tools/prepare-installer.cjs`.

**Team roles**

- **Authors** (may change the source without further review): [Michael Simpson (@256kMagic)](https://github.com/256kMagic)
- **Reviewers** (review changes from anyone else): Michael Simpson
- **Approvers** (approve each release for signing): Michael Simpson

See the [privacy statement](#privacy-statement) and [SECURITY.md](SECURITY.md).

## License

Gambit is open source under the [Apache License 2.0](LICENSE). Copyright 2026 Michael Simpson. Third-party libraries in `vendor` keep their own licenses; see [NOTICE](NOTICE).
