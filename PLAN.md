# Nyquest Fusion plan

**Windows x64 · public on GitHub · current release 0.48.0, open source under Apache-2.0.** This file is the shared plan for everyone working on Nyquest Fusion, on any PC and with any assistant. Update the status table when a stage moves. The design decisions below record why Nyquest Fusion works the way it does; for using the current build, see the [README](README.md), [Windows setup](SETUP.md) and [Plugins & MCP](EXTENSIONS.md).

The goal is one workspace that does more than any single-provider tool: one conversation across ChatGPT/Codex, Claude, Antigravity, Nyquest, API and local models, with the same review, undo and permission rules for all of them.

## Working on Nyquest Fusion from more than one PC

- Run `git pull` before starting and push when done. Commit authorship is `Michael Simpson <mike@256kmagic.com>`.
- Either PC may release. `tools/prepare-installer.cjs` and `tools/publish-release.cjs` run `tools/release-guard.cjs`, which refuses when the PC is behind GitHub, has uncommitted changes, is off `main`, or would reuse a released version.
- Release steps: bump the version (`package.json`, `package-lock.json`, `src/whats-new.cjs`, README, SETUP, START-HERE, the `extra` line in `tools/prepare-installer.cjs`), `npm run check`, `npm test`, `npm run build`, the packaged UI tests with `npm run smoke:all` (0.45.0; `tools/run-smokes.cjs` runs smoke, parallel-chat, parallel-tools, extensions, picture, undo, update, viewer, palette, preview, diagrams, voice, memory, swarm and easy-swarm smokes with `--archive`, logs in `dist/smoke-logs`, `--filter <name>` for a subset), `node tools/prepare-installer.cjs <nsis-resources>/plugins/x86-unicode`, `makensis /V2 dist/setup-<version>/installer.nsi`, the `.sha256` file, notes in `dist/release/notes-<version>.md`, tag, push, `node tools/publish-release.cjs <version>`. Since 0.28.0 Setup recognises installs from the hashes it recorded, so `tools/installer.nsi` no longer needs a new entry per release.
- Installed copies update from **Settings → Updates** using the public GitHub Releases. Since 0.21.0, Setup is started through WMI after Nyquest Fusion closes, and each step is written to `launch.log` beside the download. The first live end-to-end update was 0.25.1 → 0.25.2.

## Status toward 1.0

| Stage | Scope | Status |
|---|---|---|
| 0. Finished work | Picture attachments, no review popup for ordinary sends | Done (0.17.6) |
| 1. Review and undo | Snapshot before edits, per-reply diff, revert reply/file/hunk, line comments, review by another assistant, commit and branch | Done (0.18.0–0.19.0) |
| Updates | Settings → Updates from GitHub Releases or a folder, checksum check, progress, "updated" notice, Setup started through WMI, Setup recognises any later install from the hashes it recorded (0.28.0) | Done (0.18.1–0.28.0); live updates verified |
| 2. Separate work areas | Branch worktrees for chats (0.22) and swarm workers (0.23), notifications (0.20), spending limits and same-folder guard (0.21), scheduled read-only tasks (0.25), **Compare** on branches (0.32), one **Inbox** (0.33) | Done |
| Remote control | Telegram approvals (0.25.1), command risk levels with High risk approved only in Nyquest Fusion (0.25.2), tasks from Telegram (0.33) | Done |
| 3. One agent engine | 3a per-reply `gambit` MCP server for Codex and Claude Code, 50 reviewed calls per reply (0.26.0); 3b project tools for every API assistant with undo (0.29.0); 3c summaries of earlier turns, AGENTS.md and CLAUDE.md in handoffs, token estimates (0.30.0) | Done, with per-project memory (0.43.0) |
| Working loop | Check after edits with fix-and-retry (0.31), continue on another assistant after a usage limit (0.34), send updates while a reply runs (0.34.1) | Done |
| Files and viewer | Built-in Word, Excel and PowerPoint readers, Excel and CSV grids, rendered Markdown, the Nyquest Fusion viewer window for PDFs, local pages with scripts off, and links in a temporary session (0.35.0) | Done (0.35.0; code highlighting 0.37.0, PDF text without Python 0.41.0, pictures inside Word files 0.42.0) |
| Grok | Grok API connection (0.27.0) with project tools (0.29.0); **Grok Build as the 4th coding assistant (0.36.0)**, verified live at every access level: `grok -p` with the prompt on stdin, `--output-format stream-json`; access is the native `--tools` list plus explicit `--allow`/`--deny` rules (headless Grok ignores `--permission-mode`); `MCPTool` and `Task` always denied; Claude and Cursor imports off through `GROK_*_ENABLED=false`; a Nyquest Fusion note when Grok claims a change it was not allowed; sessions with `--session-id`/`--resume`; sign-in from `grok models`; Install and sign in with WinGet `xAI.GrokBuild` | Done. Next: reviewed tools through a per-run MCP server once Grok Build offers one (it has no per-run MCP flag yet), pictures through `--prompt-file` done in 0.44.0 (live check pending on a PC with Grok Build) |
| 4. One workspace | **Ctrl+K palette and code highlighting (0.37.0)**, **Preview for local dev servers with screenshots (0.38.0)**, **maths and Mermaid diagrams (0.39.0)**, **voice input (0.40.0)** | Done (0.37.0–0.40.0) |
| 5. Install and sign | Windows CI for every push (0.28.0); Apache-2.0 license, NOTICE, SECURITY.md, privacy statement, code signing policy and `npm run smoke:all` (0.45.0); remaining: free signing through SignPath Foundation in a GitHub Actions release workflow around the existing `build.cjs` + NSIS pipeline (0.50.0; no electron-builder) | Partly done |
| Colab | Phase A live verification (Mike) and Phase B idle and burn-rate guardrails (Decision 6, 0.49.0) | Planned |

Out of scope for 1.0: hosted cloud agents and phone access beyond approvals, because they need a hosted service.

## Next up (recorded 2026-12-18, after 0.36.0)

Both PCs run 0.36.0. Continue with Stage 4, in this order, one release each so updates stay small and testable.

**0.37.0 · Command palette and code highlighting** — done. `src/palette.js` (actions, chats, message search through the `search` op, assistants, models, settings fields, projects; runs through `act()` so the 0.34.1 `waits` rule applies), `src/highlight.js` over vendored highlight.js 11.13.0 (common build plus PowerShell, `vendor/highlight-LICENSE`), tested by `test/palette-smoke.cjs`. As planned:
- **Ctrl+K palette:** one search box over chats (title and recent text), assistants, models, Settings sections, project folders and actions (New chat, Open files, Compare, Swarm, Inbox, Updates). Arrow keys and Enter, Esc closes. Results come from the renderer's existing `state`; actions go through the same `act()`/`data-do` handlers so no new IPC is needed. Respect the 0.34.1 rule: actions in `waits` stay blocked while the open chat replies.
- **Code highlighting** in reply code blocks and in code files in the file viewer. Vendor a small highlighter (highlight.js core with a short language list, BSD-3, next to `vendor/marked.min.js`), run it after DOMPurify on `pre code` only, never on user HTML. Keep the existing copy button. Files over the text page limit stay plain.
- Tests: palette open, filter, keyboard selection and an action in `test/smoke.cjs` or a new `palette-smoke.cjs`; highlighting adds spans only inside `pre code` and never executes or keeps markup from the source.

**0.38.0 · Preview pane for local dev servers** — done. `src/preview.cjs` (loopback rules, mentions in replies and check output, one preview window per chat, screenshots through `host.attachPicture`, reload after a reply with changed files), a `preview` mode in `src/web-viewer.cjs` (scripts on, `gambit-preview` session, main frame loopback only, Attach screenshot in its menu), Preview buttons, a Screenshot chip and palette entries in the renderer; tested by `test/preview.test.cjs` and `test/preview-smoke.cjs`. As planned:
- When a reply or project check mentions `http://localhost:<port>` or `127.0.0.1`, offer **Preview** in the Nyquest Fusion viewer (`src/web-viewer.cjs`), allowing loopback only for that window. Reload on demand and after an editing reply.
- **Attach screenshot** captures the viewer page (`webContents.capturePage`) as a picture attachment for the next message, so an assistant can see the result.

**0.39.0 · Maths and diagrams** — done. `src/diagrams.js`: marked extensions turn `$…$`, `$$…$$`, `\(…\)` and `\[…\]` into marked `<code>` elements (private-use markers, stripped from reply text first) that pass DOMPurify and are then drawn with vendored KaTeX 0.19.1 (`trust: false`, output sanitized again without links, `style` or `id`); an inline `$` formula cannot start or end with a space and its closing `$` is not followed by a digit, so money stays text. ```` ```mermaid ```` blocks keep their `pre` source (Copy, **Code** toggle) and draw with vendored Mermaid 12.4.1 (`vendor/mermaid.min.js`, 5.8 MB, loaded on first use by a script tag), `securityLevel: 'strict'`, SVG labels only, SVG sanitized without `a`, `image`, `use`, `foreignObject` or `href`; results are cached per theme so redraws are instant; a reply still streaming shows the source. Mermaid 13.0.0 was three days old at the time, so 12.4.1 was chosen. Tested by `test/diagrams-smoke.cjs`. As planned:
- KaTeX for `$…$` and `$$…$$`, Mermaid for ```` ```mermaid ```` blocks, rendered in a sandboxed way (Mermaid `securityLevel: 'strict'`, output through DOMPurify), both vendored.

**0.40.0 · Voice input** — done. `src/voice.cjs` runs Windows' offline System.Speech dictation in a Windows PowerShell child (fixed script passed as `-Command`, no double quotes; environment limited to system paths and `GAMBIT_CULTURE`), reading JSON lines: partial text, recognized text, audio level, errors (`NO_RECOGNIZER`, `NO_MIC`, `NO_SPEECH`). A byte on stdin (or the pipe closing) finishes the current phrase; `[Console]::In.ReadLineAsync()` blocks on .NET Framework, so the script reads the raw stdin stream. Stops after 90 s without speech or 10 minutes. The renderer inserts text at the cursor with spacing and mid-sentence lower-casing; the button, chip and Ctrl+Shift+Space work during replies. Tested by `test/voice.test.cjs` (including live recognition of a sentence spoken by Windows' synthesizer, skipped where Windows has no recognizer) and `test/voice-smoke.cjs`. Not done: the WinRT online recognizer (needs Windows' online speech setting; Win + H covers it).

**0.41.0 · PDF text without Python** — done. `src/pdf-text.cjs` runs vendored PDF.js 6.5.438 (legacy build, which Node needs; `vendor/pdfjs` with cmaps) in a child Gambit.exe with `ELECTRON_RUN_AS_NODE=1`, `--max-old-space-size=768`, a 60 s limit and an environment of only the file path and SystemRoot; `isEvalSupported: false`, no font faces, no XFA. Up to 500 pages and 200,000 characters, `[Page n]` markers like the Python reader. `src/file-reader.cjs` uses it first and the Python reader only as a fallback for text; page pictures still come from Python. Verified that the packaged Gambit.exe loads PDF.js from inside `app.asar`. Tested by `test/pdf-text.test.cjs` (fixtures from `test/pdf-fixture.cjs`) and `test/viewer-smoke.cjs`.

**0.42.0 · Pictures inside Word files** — done. `src/office-reader.cjs` finds `a:blip r:embed` and `v:imagedata r:id` in each top-level paragraph, resolves them through `word/_rels/document.xml.rels` (external targets ignored), and unpacks PNG, JPEG, GIF and WebP identified by their bytes (30 pictures, 8 MB each, 24 MB in all; larger parts are skipped before inflating). The Markdown gets `[Picture n: alt]` lines, with the reason for any picture not shown; `src/files.js` replaces those lines with the pictures (data URLs) and an **Attach** button that uses the existing `imageAdd` op, so Nyquest Fusion checks the bytes again. Pictures inside tables, headers and text boxes are not extracted yet. Tested in `test/office-reader.test.cjs` and `test/viewer-smoke.cjs`.

**0.43.0 · Per-project memory** — done. `db.projectMemory` maps a folder's identity (`workspace.folderKey`, the same key as saved access levels) to `{text, updated}`, up to 6,000 characters, in the encrypted profile (validated on load in `core.restore`). `workspace.shared` puts it ahead of pinned notes for every assistant, so it reaches the prompt, the preview signature and the native-session key. Ops `projectMemory` and `projectMemorySave` work during replies; the UI has **Project memory** under Shared context, **Remember for this project** on replies (the selected part of the reply, or its start), and a Ctrl+K entry. Assistants cannot write memory themselves. Tested by `test/project-memory.test.cjs` and `test/memory-smoke.cjs`.

**0.44.0 · Grok Build pictures** — done. With pictures, `runCli` makes a private `gambit-grok-*` temp folder and `invocation` writes `prompt.json` there (`wx`, 0600) as `{"type":"acp","content":[{type:'text'},{type:'image',mimeType,data}...]}`, the format xAI's source (`xai-grok-pager` `headless/cli.rs`) reads from a `.json` `--prompt-file`. `--prompt-file` replaces `-p` (they conflict) and stdin is empty; base64 pictures would overflow the Windows command line, so `--prompt-json` is not used. Access rules, isolation and stream parsing are unchanged, and the folder is deleted in `finally`. A Grok Build without `--prompt-file` fails with clap's `unexpected argument`, which becomes "This Grok Build version cannot read pictures". Built from the source; **verify live on the PC with Grok Build** (attach a picture, ask what it shows).

## Road to 1.0 (recorded 2026-12-20, after 0.44.0)

Mike's handoff plan: Apache-2.0 and no spending, one release at a time, each with `npm run check`, `npm test`, `npm run build` and `npm run smoke:all`. New dependencies must be MIT, Apache-2.0 or BSD and vendored or locked. Keep the security invariants: sanitized HTML and SVG, the encrypted profile, link and drive checks on files, no automatic retry of billable requests, and assistants never write project memory themselves.

**0.45.0 · Apache-2.0, open-source readiness and one smoke runner** — done. `LICENSE` is the unmodified Apache 2.0 text (SHA-256 checked in `test/open-source.test.cjs`), `NOTICE` names Nyquest Fusion's copyright and every library in `vendor/` (`tools/check.cjs` fails if one is missing), and both are packed into `app.asar`. `SECURITY.md` has private reporting and the security model. README has the **Privacy statement** (discloses the startup update check to `api.github.com`, which can be turned off) and the **Code signing policy** with team roles, as SignPath Foundation requires. `npm run smoke:all` runs `tools/run-smokes.cjs`.

**0.46.0 · Easy Swarms** — done. `swarm.runContext` gives project, plain folder or no-folder context; runs outside a project use a private `Swarm runs` store in the profile (a Nyquest Fusion project folder, so `createRun`, reports and reveal work unchanged), with `store` and `folder` on the record so **History** lists runs by folder. Assignments may carry `readOnly` (no branch, cwd is the source, read-only prompt), which Build + Review uses; a lead's synthesis gets each done branch's `git diff` against its base (`worktrees.diffText`), labelled as data. `db.prefs.swarm` (`core.checkSwarmPrefs`, validated in `restore`, saved by the `swarmPrefs` op) remembers preset, team, lead and switches. The launcher (`src/swarm-ui.js`) has preset pills, a context badge, assistant chips, quick toggles, a summary of each assistant's access, and the old controls in a **Customize** drawer; **Start swarm** signs a preview and starts unless a worker or the lead has a usage warning or the user asked to review. `/swarm [preset] <goal>` and four Ctrl+K entries. Worker cards show branch status (from `swarmBranches`), **Run check** (op `swarmBranchCheck`: the folder's saved check, after a confirmation that names the command and branch folder, since a modal hides the chat's approval card), **Merge** and **Discard**. A run whose only note is branches to review is now `done`, not `partial`. Tests: three new cases in `test/swarm.test.cjs`, `test/easy-swarm-smoke.cjs`. Not done: a composer Swarm button (the sidebar button, Ctrl+G, `/swarm` and Ctrl+K cover it).

**0.47.0 · One-click updates and a calmer layout** — done (Mike asked for it before the planned 0.47, so the later releases moved up one number). `tools/installer.nsi` takes `/UPDATE` (FileFunc `GetOptions` in `.onInit`): a `skipForUpdate` pre-function skips the Welcome and Finish pages, and `SetAutoClose true` runs only at `finished:`, so errors stay on screen and every hash check, backup and rollback is unchanged. `updater.launchInstaller(..., { reopen })` makes the WMI-started waiter run Setup with `/UPDATE`, wait for it and start Nyquest Fusion again with `--gambit-update=<exit code>`; `updater.updateResult` reads it and a non-zero code becomes `host.updateFailed`, shown as a notice with **Try again**. Only the installed copy (`copyKind() === 'installed'`) gets this, with no confirmation; portable and source copies keep the confirmation and the full Setup. **Update now** (`updateNow` in `src/ui.js`) checks if needed, downloads with progress in the toast, then calls `updateInstall`. `src/window-state.cjs` saves window bounds and maximized state to `window.json` in the profile (numbers only; ignored if off every screen); side and assistant panel toggles and the sidebar **More** state live in localStorage; the active chat, open tabs and drafts were already restored. The sidebar keeps New chat, Search, Inbox, Projects and Swarm, with the rest in `#navExtra`; the Assistants panel lists ready assistants and links the rest to Connections; the top bar no longer repeats Themes. Tests: `test/window-state.test.cjs`, new cases in `test/installer.test.cjs` and `test/updater.test.cjs`, and `test/update-smoke.cjs` now drives **Update now** from the notice with the launch replaced. Also: **Screenshot** in Preview tries the capture up to six times, 300 ms apart, because a preview opened a moment ago can fail with Chromium's `UnknownVizError` before its first frame (the lighter Assistants panel made `preview-smoke` reach that point sooner). Live check still to do: the first real update from 0.47.0 to the next release.

**0.48.0 · Gambit becomes Nyquest Fusion** — done. Mike's own Nyquest app has a Splicer that compares several models' answers; this app makes them work together, hence the name. The repository moved to `Nyquest-ai/nyquest-fusion` (a GitHub transfer, so old URLs and the API redirect). Every name people read changed: window title, `app.setName`, the exe's version resources (ProductName and FileDescription), the uninstall entry's DisplayName (also rewritten on update), Setup's title, the shortcuts (`Nyquest Fusion.lnk`; an update renames a `Gambit.lnk` only when it points to this install, through `RenameLink`, and uninstall removes both names), docs and UI text. Deliberately unchanged, so every install and updater keeps working: `%LOCALAPPDATA%\Programs\Gambit`, `Gambit.exe` (0.47.0's waiter reopens that path), the `local.gambit.workspace` uninstall key and AppUserModelID (taskbar pins), the `RelayWorkspace` profile, `Documents\Gambit Projects`, `Downloads\Gambit` (media are opened by that path), `gambit-project.json` with `app: 'Gambit'`, `dist\Gambit`, `gambit_*` tool names, branch prefixes, environment variables and localStorage keys. Setup is now `Nyquest-Fusion-Setup-x.y.z-x64.exe`; `updater.SETUP` accepts both names and prefers the new one, and `tools/publish-release.cjs` also uploads the same file as `Gambit-Setup-x.y.z-x64.exe` with its own checksum file, because 0.47.0 and earlier match only that name. Drop the copy once no Gambit-named build needs to update (after 1.0). Artwork: `branding/fusion/` (Codex's "braided stream" set: six theme tiles, 10-frame ICOs, mark, mono mark, wordmark in Space Grotesk outlines, licence note) replaces the rook series; `build.cjs` reads its ICOs and `src/marks/*.png` are its 512 px tiles. The home screen's chess board became `fusionArt()`: three strands flowing into the theme's mark, one beam out, animated unless reduced motion is set. README rewritten as a screenshot tour; the full manual moved to `docs/GUIDE.md` and the release history to `docs/CHANGELOG.md`. `npm run screenshots` (`tools/screenshots.cjs`) rebuilds `docs/screenshots/` from a demo profile, and `tools/check.cjs` fails if the README shows a missing picture or a screenshot goes unused. **Upkeep:** with each release, add its highlight to `docs/CHANGELOG.md`, and rerun `npm run screenshots` when a screen shown in the README changes. Tests: new cases in `test/updater.test.cjs` and `test/installer.test.cjs`.

**0.49.0 · Fuzzy Ctrl+K and Colab phase B.** Vendored MiniSearch (MIT) for prefix, typo-tolerant and ranked search over chats, messages, project memory, notes, actions, assistants, models, settings and projects, kept in memory only. Colab phase B as in Decision 6: idle-runtime reminder (default 15 minutes since the last cell, 5–120 or off), an optional local CU/hr estimate shown beside, never instead of, the manual balance, an optional daily cell cap, a low-balance confirmation and the bridge owner in `/colab usage` and the sidebar card.

**0.50.0 · Signed releases through GitHub Actions and SignPath Foundation.** Needs the SignPath Foundation approval first. `.github/workflows/release.yml` on `windows-latest` for `v*` tags (and `workflow_dispatch` with the test-signing policy): `npm ci`, check, test, build, smoke:all, sign `Gambit.exe`, run `prepare-installer` so Setup records the signed hash, `makensis`, sign Setup, then the `.sha256` from the signed installer and the GitHub release. Set `author`/`copyright` in `package.json` so the version resource matches the SignPath metadata rules, add the attribution line to the code signing policy and release notes, and verify an update from unsigned 0.47 to signed 0.48.

**0.51.0 (optional, or 1.1).** Optional offline Moonshine voice through sherpa-onnx as a separate tool next to Windows dictation; a generic ACP adapter in `src/cli.cjs` built from the Grok Build prompt blocks, with opencode as an optional CLI. Stretch for 1.2: offline OCR with tesseract.js, starter MCP presets, side-by-side diffs.

**1.0.0 · First signed open-source release.** Checklist: Grok Build pictures verified live; Colab phase A run live; an Easy Swarms branch run, check and merge on a real repository; the 0.36.0 xAI key rotated; 0.50 updates to signed 1.0 with **Update now** and reopens with a clean `launch.log`; all gates and the release workflow green.

**Mike's steps outside the code:** turn on **Private vulnerability reporting** (GitHub → Settings → Code security), turn on two-factor sign-in for GitHub if it is not on, then apply at signpath.org for the free open-source certificate. Also still open: Grok Build effort levels once Grok lists them, and the xAI key rotation.

### Notes for whoever picks this up
- **Grok Build specifics** live in `src/cli.cjs` (search `grok`). Run `grok inspect --json` in a temporary folder to see what Grok would load; `GROK_CONFIG` overlays ignore `compat` and `plugins`, so use the `GROK_*_ENABLED=false` variables.
- **Editing from a shell:** backslashes in `node -e` and heredoc scripts were mangled several times. Use the editor for regexes and Windows paths.
- **Never** link `node_modules` into a temporary `git worktree` with a junction: `git worktree remove --force` deletes the junction's target. If it happens, `npm ci` restores it from the lockfile.
- The real WMI waiter test can take long under a full test run; it allows 60 seconds.
- `test/file-smoke.cjs` needs the external `gambit-fixtures` folder and is not part of the standard UI test list.

## What informed the design

| Reference | Idea used in Nyquest Fusion |
|---|---|
| [LibreChat settings](https://www.librechat.ai/docs/features/settings) | Switch endpoints inside one conversation. Keep the draft, conversation and supporting material when changing the active assistant. |
| [CodexBar](https://github.com/steipete/CodexBar) | Put usage, windows and resets close to the assistant selector. Identify the source and separate local estimates from provider-reported limits. |
| [Codex non-interactive mode](https://learn.chatgpt.com/docs/non-interactive-mode) and [app server](https://learn.chatgpt.com/docs/app-server) | Use structured events, ephemeral invocations and restricted project permissions. Query account limits separately. |
| [Claude Code programmatic use](https://code.claude.com/docs/en/headless) and [CLI reference](https://code.claude.com/docs/en/cli-reference) | Use the authenticated CLI with streaming output and a restricted tool set for shared chat. Offer the interactive interface separately. |
| [Antigravity headless mode](https://antigravity.google/docs/cli/headless/) and [usage](https://antigravity.google/docs/cli/commands/usage/) | Feed the prompt on stdin and collect typed responses. Query quota windows independently of model calls. |
| [Nyquest OpenAI-compatible chat](https://docs.nyquest.ai/developer-api/openai-compatibility) | Token-based calls are stateless. Pass the current conversation explicitly on every request and keep the authoritative copy on this PC. |
| [OpenAI Responses](https://developers.openai.com/api/docs/guides/streaming-responses/) and [Anthropic Messages](https://platform.claude.com/docs/en/build-with-claude/streaming) | Offer separate API-key connections for streaming text. Keep credentials in the main process and treat interrupted streams as incomplete. |

## Decision 1 · One local timeline

**Accepted for the prototype.** The Windows main process owns the encrypted profile, provider clients and file dialogs. A sandboxed renderer displays the conversation. An outgoing request includes the latest relevant text, pinned decisions and file snapshots. Nyquest Fusion signs off a preview by checking a digest of the chat, assistant, settings revision, folder, edit permission and outgoing text again at dispatch.

| Option considered | Strength | Trade-off |
|---|---|---|
| Local timeline with provider adapters | Works across services and survives a restart. Outgoing text is inspectable. | Replaying context consumes tokens. Long histories need compaction. |
| Independent vendor sessions | Preserves product-specific features and state. | Each provider sees only its own work. Separate sessions can drift. |
| Shared cloud middleware | Could support synchronization across machines. | Adds a separate account, network dependency and another copy of sensitive project data. |

**Flow** — save the pending request locally, dispatch once to the selected provider, stream the answer, then commit a completed turn and usage. When switching back, use the current shared transcript. A failed send restores the draft and leaves completed history intact. Terminal sessions and sites transfer selected text by explicit user action. No vendor cookies, private chat databases or hidden reasoning are imported.

## Decision 2 · Model and effort controls

Put **Model** and **Effort** above the message field for every assistant. Save choices separately per connection. Keep the shared draft and transcript intact. A selection never grants project access or sends a prompt. Apply changes to the next request and to new native terminal sessions.

Read the Codex app server model list and group [Antigravity effort variants](https://antigravity.google/docs/cli/commands/effort/) by model. Claude Code offers exact [model versions](https://platform.claude.com/docs/en/about-claude/model-deprecations) and [family aliases](https://code.claude.com/docs/en/model-config). Each exact choice sends the full model ID. Capture the resolved version when the CLI reports it. For HTTP connections, combine the server list with known [OpenAI reasoning settings](https://developers.openai.com/api/docs/guides/reasoning), [Anthropic effort levels](https://platform.claude.com/docs/en/build-with-claude/effort) and [local server capabilities](https://docs.ollama.com/api/openai-compatibility). Leave automatic Nyquest routing and unknown models at provider defaults. Catalog access alone cannot confirm generation access.

## Decision 3 · Native functions and appearance

Nyquest Fusion starts with a sapphire knight and Midnight theme. The window and existing desktop shortcut use color variants of the same knight. Each theme changes the side panel, illustration, composer, popups and usage accents. The gallery previews changes before saving them. Legacy data stays in the existing Relay workspace for continuity.

The [tool index](Gambit-Tools.html) is generated from the application catalogs. In shared chat, the approved tool is part of the handoff signature. Changing it invalidates the preview. Native tools present explicit command drafts and instructions. Website routes use fixed provider destinations. Desktop entries resolve known [Windows application IDs](https://learn.microsoft.com/en-us/windows/configuration/store/find-aumid). Sign-ins, support and usage boundaries are explained in [the terminal guide](CLI-TOOLS.md), [the web guide](WEB-TOOLS.md) and [the API guide](API-TOOLS.md).

## Decision 4 · Creative work and delegated tasks

The **Create** panel groups Google media, [ChatGPT dots](https://help.openai.com/en/articles/20001530-getting-started-with-your-dot) and [Claude Design](https://support.claude.com/en/articles/14604416-get-started-with-claude-design). Dot and Design use account-specific web tools. Design also has a local Claude Code command draft. Provider histories stay separate until the user brings back a reply. Review external approvals, cloud jobs and billing in the provider account.

[Google media](Google-Media.md) supports direct text-to-file requests through the Gemini API and editing in Google’s own studios. The API receives the reviewed prompt and model settings. The app counts requests, records the output reference in the conversation and keeps downloaded files outside the encrypted chat. Stop cancels local waiting. Nyquest Fusion never retries a billable POST automatically.

## Decision 5 · Local project library and orchestrated swarms

Use a user-selected Windows library under Documents by default. Existing source trees can be linked in place. Keep a UTF-8 brief and separate project folders for work, reference material and output. Each chat points to a project independently. Each send rereads the brief and checks its review signature.

```text
Project brief + goal + selected context
                 |
          Editable assignments <--- optional planner request
                 |
             User review
                 |
         Nyquest Fusion orchestrator
         /       |       \
 Coding CLIs   APIs    Local model     parallel
         \       |       /
       Reports + usage checkpoints
                 |
     Local collection or a lead pass
                 |
     Shared chat + run history
                 |
     User-selected local deliverables
```

Reserve the first set of usage events before dispatch and persist each terminal state. Keep separate cancellation controls per worker. Use a single active run to prevent overlapping changes to the shared timeline. After interruption, retain completed output and mark pending work for review. Never retry a billable request automatically. See the [project and swarm guide](PROJECTS-AND-SWARMS.md) for context, credential, billing and file boundaries.

## Decision 6 · Google Colab MCP, Ultra compute usage gauges and multi-assistant governance

Connect Nyquest Fusion to hosted Google Colab notebooks (backed by Google AI Ultra compute unit benefits) through the pinned [Google Colab MCP server](https://github.com/googlecolab/colab-mcp) (`colab-mcp 1.0.1`, commit `b9ab3899e0f1fa493390b1fd6d54aa2e464ecdf1`, isolated Python 3.13 environment under `dist/tools/colab` installed by `tools/install-colab.ps1`). Keep **Colab hosted runtimes** strictly separate from **Google Cloud (GCP) runtimes**, which are billed separately through GCP; Nyquest Fusion guides users to select **Connect to a hosted runtime** and leave the Google Cloud runtime option unselected for Ultra compute tasks.

### State as of 0.17.4

- **MCP integration & notebook scoping** (`src/extensions.cjs`, `src/colab-usage.cjs`, `src/colab.js`, `src/main.cjs`, `src/host.cjs`, `src/ui.js`): Built-in `gambit-colab` server with `/colab`, `/colab project` and `/colab usage`. Supports per-project Drive notebook links (experimental) and scratchpad fallback, single-project bridge ownership (`otherProject` guard), per-call approval, shared tool selections across Codex, Claude and Antigravity in the same chat, and a 15-minute cell wait with no automatic retry.
- **Usage gauges & caps**: Sidebar inspector card (`colabCard`), Usage modal row (`usageRow`), and `/colab usage` modal showing:
  - Global daily notebook tool-call count, progress gauge and hard daily cap (`limit`, synchronously reserved across all chats before dispatch, resetting at local midnight).
  - Per-project daily counters (`calls`, `run_code_cell` attempts, and browser connection attempts).
  - Dated manual Colab Compute Unit (CCU) allowance and remaining balance from Google's Resources panel with `% used` gauge, threshold warning (`prefs.threshold`, default 80%), zero-balance warning and 24-hour staleness indicator. Because `colab-mcp` does not expose live CCU balances or GPU burn rates, manual readings stay authoritative and tool counts never fabricate a CCU balance.

### Phased plan for remaining Colab governance & gauge work

| Phase | Scope | Target files (conflict-safe boundary) |
|---|---|---|
| A. Live verification | Run `node test/colab-runtime-smoke.cjs` outside sandboxed loopback limits; run a live Google AI Ultra Drive-notebook acceptance check (CPU first, then GPU), verifying cell execution, reconnect tool restoration, and manual **Runtime → Disconnect and delete runtime** teardown. | No code changes required (`test/colab-runtime-smoke.cjs`, `EXTENSIONS.md` notes if live Drive behavior needs adjustments). |
| B. Burn-rate & idle guardrails | Add session uptime and idle-runtime reminder after a configurable window (e.g., 10–15 min since last `run_code_cell`) so hosted GPU/TPU runtimes are not left running; add an optional **local estimate** runtime-tier selector (`CPU / T4 / L4 / A100 / TPU` with editable `CU/hr`) shown strictly beside—never overwriting—the manual Colab balance; add optional daily `run_code_cell` cap and low-CCU confirmation gate before paid-tier runs; show active bridge owner (project/assistant) in `/colab usage` and the inspector card. | `src/colab-usage.cjs`, `src/colab.js`, `test/colab-usage.test.cjs`, `test/cloud-usage.test.cjs`, `EXTENSIONS.md`. |
| C. Optional GCP extension | Keep Google Cloud (Compute Engine, Vertex AI, GCS, Cloud Billing budgets) on a separate opt-in track so GCP billing is never conflated with Ultra Colab CCUs. | Dedicated future adapter and budget meter; out of scope for `gambit-colab`. |

### Multi-assistant coordination rules

- Keep future Colab work scoped to `src/colab-usage.cjs`, `src/colab.js`, Colab tests and docs (`PLAN.md`, `EXTENSIONS.md`). Avoid touching unrelated core files (`src/updater.cjs`, `src/storage.cjs`, `package.json`, `build.cjs`) while other assistants are shipping release/updater/UI work.
- Validate any Colab code change with `npm run check`, `node --test test/colab-usage.test.cjs test/cloud-usage.test.cjs test/colab-extension.test.cjs`, and `npm test`, and stage Windows builds with `node build.cjs --stage` before updating `dist/Gambit`.

## Verification record (0.5–0.17)

- **Model choices.** The packaged app displayed nine Codex models, eight Antigravity groups, 13 exact Claude versions and four Claude Code aliases. The desktop test exercised all seven selectors, preserved the draft and restored Codex High after a switch to Antigravity Low. In an earlier build, synthetic live requests succeeded on GPT-6.3-Astra, Claude Sonnet and Gemini 4 Neon with Low requested. This verifies acceptance of those arguments. It does not measure the provider's internal reasoning.
- **Real conversation test.** Codex answered with one chosen word. Antigravity retained it and appended a second. Codex then returned both words in reverse order. This used three synthetic requests in an empty folder. No user project was selected.
- **Real limits.** The installed CLI clients returned a Codex weekly window and Antigravity usage buckets. The local Claude token sample has no plan denominator.
- **Automated coverage.** Unit and integration tests exercise provider payloads, error handling, cancellation, quota math, credential isolation, imports, compaction, restart recovery, site navigation and the terminal. UI checks run against the packaged archive and validate a round trip, dark theme, warnings, encrypted storage, search and manual site exchange.
- **Examples.** The conversation, handoff and alert tests use synthetic messages and test thresholds. They run separately from saved chats.

- **Create and branding.** The packaged tests exercised all six theme marks, saved preferences, version selection, media generation with a simulated response, local previews, browser isolation and routes for Design, Dot and Flow. [Live Gemini web tests](Google-Media.md#live-verification-on-december-13-2026) cover signed-in image, video and music generation, downloads and recovery. They did not test billed API generation.

- **Projects and swarms.** The Windows test used four concurrent simulated providers, a final synthesis, optional planning, scoped text attachments, publication, cancellation, recovery and minimal window dimensions. Separate tests cover all seven connections, malformed assignments, changed briefs, usage and file conflicts. No live paid swarm was started. The project's local folder separation relies on the installed clients for permission enforcement.

- **Google Colab MCP.** Verified pinned `colab-mcp 1.0.1` (Python `3.13.18`, source commit `b9ab3899e0f1fa493390b1fd6d54aa2e464ecdf1`) under `dist/tools/colab/runtime/Scripts/colab-mcp.exe`. All 18 unit/integration checks in `test/colab-usage.test.cjs`, `test/cloud-usage.test.cjs` and `test/colab-extension.test.cjs` plus `tools/check.cjs` pass. Live Google AI Ultra Drive-notebook execution and unsandboxed `test/colab-runtime-smoke.cjs` loopback proxy verification remain to be run interactively.
