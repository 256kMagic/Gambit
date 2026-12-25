<p align="center">
  <img src="branding/maxwell/maxwell-wordmark.svg" alt="Maxwell" width="300">
</p>

<p align="center">
  <b>Many AI assistants. One workspace.</b><br>
  Run Codex, Claude Code, Antigravity, Grok Build, OpenCode, Nyquest and API models side by side.<br>
  Hand a conversation from one to the next, or have them work on it together.
</p>

<p align="center">
  <a href="https://github.com/Nyquest-ai/maxwell/releases/latest"><b>Download for Windows</b></a> ·
  <a href="docs/GUIDE.md">User guide</a> ·
  <a href="docs/CHANGELOG.md">What's new</a> ·
  <a href="SECURITY.md">Security</a>
</p>

![Maxwell: the home screen, with conversations on the left and assistants on the right](docs/screenshots/home.png)

Maxwell 0.86.0 is a local Windows x64 app, free and open source under the Apache License 2.0. It uses the assistants you already have: the coding CLIs installed on your PC, API keys you add, and the websites you sign in to. Your chats stay on your PC in a profile encrypted by Windows. Each release is built and published from this repository by GitHub Actions; releases are not code-signed yet (see the [code signing policy](#code-signing-policy)).

> **Now simply Maxwell.** Gambit became Nyquest Maxwell in 0.48.0 and is Maxwell from 0.63.0. Same app: updating keeps your chats, settings, projects and shortcuts. See [Coming from Gambit or Nyquest Maxwell](#coming-from-gambit-or-nyquest-maxwell).

## One conversation, any assistant

![A conversation where Claude plans and Codex continues the same chat](docs/screenshots/chat.png)

- **Switch assistants mid-conversation.** Ask Claude to plan, then click Codex to build it. The next assistant catches up on what it missed, and you can [preview exactly what it receives](docs/GUIDE.md#what-goes-with-a-handoff).
- **Run chats at the same time.** Each tab is its own chat with its own assistant, and replies keep coming in the background. Finished replies wait in the **Inbox**.
- **Stay in control of your files.** Each chat has an [access level](docs/GUIDE.md#agent-access): read only, project edits or full access. [Review and undo](docs/GUIDE.md#review-and-undo) every change an assistant makes, run your tests after each edit, or let it work on [its own git branch](docs/GUIDE.md#work-on-a-branch).
- **Compare answers.** Send one question to several assistants and read the replies side by side.

## Assistants that work together

![The swarm launcher with presets, a goal and the assistants taking part](docs/screenshots/swarm.png)

Type `/swarm` and a goal, or press **Ctrl + G**. Pick a preset and start:

| Preset | What happens |
|---|---|
| **Ask the room** | Up to three assistants answer independently, and a final report brings their answers together. |
| **Code on branches** | Each coding assistant works on its own git branch. Check, merge or discard each one from its card. |
| **Build + Review** | One assistant builds while the others review its changes, read only. |
| **Research** | The question is split into parts, and the chat's own assistant writes the final report. |

No project is needed, and Maxwell remembers your team. See [Projects and swarms](PROJECTS-AND-SWARMS.md).

## Find anything

![Ctrl+K search showing chats, actions and swarm presets](docs/screenshots/search.png)

**Ctrl + K** searches your chats, messages, pinned notes, project memory, actions, assistants, models and settings in one place. It finds prefixes and typos, so `spendng` still finds Spending. The sidebar keeps the everyday places in view. **More** holds the rest.

## Tools, plugins and websites

![The tool library listing built-in tools, plugins and web shortcuts](docs/screenshots/tools.png)

- **[Plugins & MCP](EXTENSIONS.md)**: connect MCP servers once and share their tools with every assistant, or start from seven starter servers such as Files, Git and GitHub. You review each tool call.
- **Tool library** (**Ctrl + J**): over 400 tools, commands and shortcuts across all assistants, filtered by assistant and category.
- **[Browser](WEB-TOOLS.md)**: Google, ChatGPT, Claude and other sites in tabs, each in its own private session.
- **[Create](Google-Media.md)**: make images, video and music with Google's models from a chat.
- **[Open files](FILES.md)** (**Ctrl + O**): read PDFs, Word files and audiobooks, read scanned pages and pictures with offline OCR, and attach the parts you need.
- **Terminal**: the icon beside Send opens Codex, Claude Code, Antigravity, Grok Build or OpenCode in its own interactive terminal.
- **PowerShell** (**Ctrl + `**): a console in the chat's project folder. Select output and add it to your message.
- **Web browser** (**Ctrl + K** → *Open web browser*): an address bar, back and forward, search and developer tools (**F12**), in a private session cleared when Maxwell closes.
- **Preview**: open your local dev server from a reply, attach a screenshot of it, and add its console errors to your message.
- **Voice input**: speak instead of typing, recognized on this PC by Windows or, for English, by the offline Moonshine model.
- **Maths and diagrams**: formulas and Mermaid diagrams are drawn in replies.

## Make it yours

<p>
  <img src="docs/screenshots/themes.png" alt="The six themes: Midnight, Ivory, Obsidian, Garden, Parchment and Amethyst" width="49%">
  <img src="docs/screenshots/chat-light.png" alt="A conversation in the Ivory theme" width="49%">
</p>

Six themes, each with its own logo colour, which also shows on the window, the taskbar and the desktop shortcut. **Match Windows appearance** follows light and dark mode.

## Also included

- **[Projects](PROJECTS-AND-SWARMS.md)** with a shared brief and project memory that every assistant reads.
- **[Usage and spending](docs/GUIDE.md#watching-usage)** meters for each assistant, with warnings before you run out.
- **[Telegram](docs/GUIDE.md#approve-from-telegram)** approvals and tasks from your phone.
- **[Scheduled tasks](docs/GUIDE.md#scheduled-tasks)** that run a prompt at set times.
- **[API connections](docs/GUIDE.md#connect-the-services)** for OpenAI, Claude, Grok, Gemini, Nyquest and local models, with each provider's own [tools](API-TOOLS.md): web search, Google Search, X Search, web fetch, code execution and pictures.
- **Every assistant's own features** inside Maxwell: plan mode, subagents, native review and forks, cloud tasks with their changes brought home, and pictures for all four coding assistants. See [platform parity](docs/PLATFORM-PARITY.md).
- **Import** chats from ChatGPT, Claude and Grok exports, Gemini activity from Google Takeout, and Codex, Claude Code and Grok Build sessions.
- **One-click updates**: choose **Update now**, and Maxwell installs the update and reopens where you left off.

## Install

1. Download `Maxwell-Setup-<version>-x64.exe` and its `.sha256` file from [the latest release](https://github.com/Nyquest-ai/maxwell/releases/latest).
2. Check the download: `Get-FileHash .\Maxwell-Setup-<version>-x64.exe` should match the `.sha256` file.
3. Run it. Windows SmartScreen may warn because releases are not signed yet. Choose **More info → Run anyway**.
4. Open **Maxwell** from Start. Under **Connections**, sign in to the assistants you use.

Maxwell checks for updates when it starts. When one is ready, choose **Update now**. To build from source, see [Windows setup](SETUP.md).

### Coming from Gambit or Nyquest Maxwell

Gambit 0.47.0 and earlier find this release under **Settings → Updates** as usual, because each release also includes a `Gambit-Setup-<version>-x64.exe` copy of the same installer. Nyquest Maxwell 0.48.0 to 0.62.0 find it the same way through a `Nyquest-Maxwell-Setup-<version>-x64.exe` copy. From 0.63.0 Maxwell is Maxwell all the way down. The first update moves the app from `%LOCALAPPDATA%\Programs\Gambit` (`Gambit.exe`) to `%LOCALAPPDATA%\Programs\Maxwell` (`Maxwell.exe`), keeps the previous app in `%LOCALAPPDATA%\Maxwell Backups`, replaces your Gambit or Nyquest Maxwell shortcuts with Maxwell ones and opens Maxwell again. On its first start Maxwell moves its profile from `%APPDATA%\RelayWorkspace` to `%APPDATA%\Maxwell` and leaves a link at the old path. Your chats, settings and keys come along. A taskbar pin of the old app stops working, so pin Maxwell again. Folders with your own files stay where they are: an existing `Documents\Gambit Projects` and `Downloads\Gambit` keep being used, and new installs get `Maxwell Projects` and `Downloads\Maxwell`.

## Documentation

| Guide | Covers |
|---|---|
| [User guide](docs/GUIDE.md) | Every feature, step by step |
| [What's new](docs/CHANGELOG.md) | Highlights of each release |
| [Windows setup](SETUP.md) | Building from source, optional tools and tests |
| [Projects and swarms](PROJECTS-AND-SWARMS.md) | Shared projects, swarm presets and branches |
| [Plugins & MCP](EXTENSIONS.md) | MCP servers, tool sharing and review |
| [Files](FILES.md) · [Web tools](WEB-TOOLS.md) · [API tools](API-TOOLS.md) · [CLI tools](CLI-TOOLS.md) · [Google media](Google-Media.md) | Reference for each area |
| [Plan](PLAN.md) · [Platform parity](docs/PLATFORM-PARITY.md) | Roadmap, design decisions, and what each assistant's own platform offers |

## Storage and privacy

Your chats, settings and keys are stored on this PC in `%APPDATA%\Maxwell\relay-v1.bin`, encrypted with your Windows account, with three backups beside it. Hosted assistants process what you send them on their own servers. See the [user guide](docs/GUIDE.md#storage-and-privacy) for details.

### Privacy statement

Maxwell sends no telemetry, analytics or crash reports to its authors. It transfers information to other networked systems only when you ask it to:

- Messages, attached files and pictures go to the provider you choose for that chat: a coding CLI (Codex, Claude Code, Antigravity, Grok Build, OpenCode) or an API service you connected. OpenCode sends them on to the model providers you signed in to there. Their privacy policies apply to what they receive.
- Services you set up yourself: usage and model lists from connected providers, Telegram approvals, Google Colab, scheduled tasks and websites you open in Maxwell.
- Installs you start: WinGet packages and optional tools.
- Models you choose, each downloaded once and checked against a fixed SHA-256: the Moonshine voice model from Hugging Face, and a second OCR language from jsDelivr (`cdn.jsdelivr.net`).
- **One exception:** by default Maxwell asks GitHub (`api.github.com`) once at startup whether a newer release exists. That request carries no chat content, keys or account data. Turn it off in **Settings → Updates**.

## Build and test

Use [SETUP.md](SETUP.md) for a clean checkout. Then:

```powershell
npm ci
npm run check        # static checks
npm test             # unit tests
npm run build        # dist\Maxwell\Maxwell.exe
npm run smoke:all    # every packaged UI test; -- --filter swarm runs a subset
npm run verify       # all of the above plus release-file and coverage checks; required before a release
npm run screenshots  # regenerates the pictures in this README
```

The README pictures come from a demo profile, never from your own chats. When a change alters a screen shown here, run `npm run screenshots` and commit the new pictures with the change. Keep browser library licenses in `vendor`, the packaged runtime notices and the notices for any tools you install.

## Code signing policy

Maxwell has applied to the SignPath Foundation's free code signing program for open-source projects (December 2026). Once approved, Windows releases will carry free code signing provided by [SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org). Until then releases are unsigned, so Windows SmartScreen may warn when you run Setup; check each download against the `.sha256` file published with it.

**How releases are built and signed**

- Every release is built from this repository's source by the [release workflow](.github/workflows/release.yml) on a GitHub-hosted Windows runner, from the tagged commit on `main`, after every check and UI test. The workflow, build scripts and installer script are part of the source and change only through reviewed commits.
- Only Maxwell's own files are signed: `Maxwell.exe` and `Maxwell-Setup-<version>-x64.exe`, both with the product name **Maxwell** and the release version. Third-party open-source components shipped with Maxwell (listed in [NOTICE](NOTICE)) are included as their projects publish them and are not signed under this program.
- Each release must be approved by an approver before it is signed. Nothing is signed by hand or from a build outside the workflow.
- Maxwell contains no proprietary components: it is Apache-2.0, and every bundled component uses an OSI-approved license.

**Team roles**

- **Committers and reviewers** (change the source and review every change from anyone else, such as pull requests): [Michael Simpson (@256kMagic)](https://github.com/256kMagic)
- **Approvers** (approve each release for signing): [Michael Simpson (@256kMagic)](https://github.com/256kMagic)

Everyone on the team must use multi-factor authentication for GitHub and SignPath.

**Privacy and uninstalling:** see the [privacy statement](#privacy-statement). Maxwell sends no telemetry; Setup shows the one automatic connection (the update check) before installing. Remove Maxwell from **Windows Settings → Apps → Installed apps**. Report security problems as described in [SECURITY.md](SECURITY.md).

## License

Maxwell is open source under the [Apache License 2.0](LICENSE). Copyright 2026 Michael Simpson. The Maxwell logo and artwork in `branding/maxwell` are original work released under the same license; the wordmark uses Space Grotesk (SIL Open Font License 1.1) converted to outlines. Third-party libraries in `vendor` keep their own licenses; see [NOTICE](NOTICE).
