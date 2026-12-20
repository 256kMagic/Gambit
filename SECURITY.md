# Security policy

## Reporting a vulnerability

Please report security problems privately, not in a public issue:

- **GitHub:** open the repository's **Security** tab and choose **Report a vulnerability**.
- **Email:** mike@256kmagic.com, with "Nyquest Maxwell security" in the subject.

Include the Nyquest Maxwell version (**Settings → Updates** shows it), what you did, what happened and, if you can, a small example. You should get a reply within a week. Please give us a reasonable time to release a fix before you disclose the problem publicly. Reports are credited in the release notes unless you ask otherwise.

## Supported versions

Only the latest release on the [Releases page](https://github.com/Nyquest-ai/nyquest-maxwell/releases) gets security fixes. Update from **Settings → Updates**.

## Security model

Nyquest Maxwell is a local Windows app. There is no Nyquest Maxwell server or account.

- **Profile:** chats, settings, API keys and usage records are stored in one file encrypted with Windows data protection for your Windows account (Electron `safeStorage`), at `%APPDATA%\RelayWorkspace\relay-v1.bin`, with three encrypted backups beside it.
- **No telemetry:** Nyquest Maxwell sends no analytics, crash reports or usage data to its authors. See the privacy statement in the [README](README.md#privacy-statement) for every network connection it makes.
- **Isolated windows:** the main window runs sandboxed with context isolation, no Node.js integration and a strict content security policy (no remote scripts and no network access from the page). Websites, previews and documents open in separate sandboxed sessions with permission requests denied and navigation guarded.
- **Rendered content:** Markdown, HTML and SVG from replies and files are sanitized with DOMPurify before display; code highlighting, maths and diagrams never run content from the source.
- **Assistant access:** coding assistants get the access level you choose for the chat (Read only, Project edits or Full access). Calls to Nyquest Maxwell's own tools wait for your approval, high-risk commands from remote approvals still need approval in Nyquest Maxwell, and edits can be reviewed and undone.
- **Files:** file readers refuse links, junctions and paths outside the chosen folder or drive, and cap sizes before reading.
- **Updates:** Nyquest Maxwell installs only a download from the official GitHub release that matches its published SHA-256 checksum, and Setup verifies the installed files before updating them.

Vendor CLIs (Codex, Claude Code, Antigravity, Grok Build) and hosted providers have their own security and data policies; Nyquest Maxwell does not change their settings outside a single run.

## Code signing

Releases are currently unsigned, so Windows SmartScreen may warn when you run Setup. Check each download against the `.sha256` file published with it. See the [code signing policy](README.md#code-signing-policy).
