# Gambit implementation plan and verification

**Windows x64 prototype** · The original 0.5 implementation plan and verification record follow. For the current build, see [Windows setup](SETUP.md) and [Plugins & MCP](EXTENSIONS.md).

The goal is to move an ongoing project between ChatGPT/Codex, Claude, Antigravity and Nyquest without rebuilding the conversation. One shared timeline is the primary way to work. An integrated terminal and optional provider sites cover specialized workflows.

## What informed the design

| Reference | Idea used in Gambit |
|---|---|
| [LibreChat settings](https://www.librechat.ai/docs/features/settings) | Switch endpoints inside one conversation. Keep the draft, conversation and supporting material when changing the active assistant. |
| [CodexBar](https://github.com/steipete/CodexBar) | Put usage, windows and resets close to the assistant selector. Identify the source and separate local estimates from provider-reported limits. |
| [Codex non-interactive mode](https://learn.chatgpt.com/docs/non-interactive-mode) and [app server](https://learn.chatgpt.com/docs/app-server) | Use structured events, ephemeral invocations and restricted project permissions. Query account limits separately. |
| [Claude Code programmatic use](https://code.claude.com/docs/en/headless) and [CLI reference](https://code.claude.com/docs/en/cli-reference) | Use the authenticated CLI with streaming output and a restricted tool set for shared chat. Offer the interactive interface separately. |
| [Antigravity headless mode](https://antigravity.google/docs/cli/headless/) and [usage](https://antigravity.google/docs/cli/commands/usage/) | Feed the prompt on stdin and collect typed responses. Query quota windows independently of model calls. |
| [Nyquest OpenAI-compatible chat](https://docs.nyquest.ai/developer-api/openai-compatibility) | Token-based calls are stateless. Pass the current conversation explicitly on every request and keep the authoritative copy on this PC. |
| [OpenAI Responses](https://developers.openai.com/api/docs/guides/streaming-responses/) and [Anthropic Messages](https://platform.claude.com/docs/en/build-with-claude/streaming) | Offer separate API-key connections for streaming text. Keep credentials in the main process and treat interrupted streams as incomplete. |

## Decision 1 · One local timeline

**Accepted for the prototype.** The Windows main process owns the encrypted profile, provider clients and file dialogs. A sandboxed renderer displays the conversation. An outgoing request includes the latest relevant text, pinned decisions and file snapshots. Gambit signs off a preview by checking a digest of the chat, assistant, settings revision, folder, edit permission and outgoing text again at dispatch.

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

Gambit starts with a sapphire knight and Midnight theme. The window and existing desktop shortcut use color variants of the same knight. Each theme changes the side panel, illustration, composer, popups and usage accents. The gallery previews changes before saving them. Legacy data stays in the existing Relay workspace for continuity.

The [tool index](Gambit-Tools.html) is generated from the application catalogs. In shared chat, the approved tool is part of the handoff signature. Changing it invalidates the preview. Native tools present explicit command drafts and instructions. Website routes use fixed provider destinations. Desktop entries resolve known [Windows application IDs](https://learn.microsoft.com/en-us/windows/configuration/store/find-aumid). Sign-ins, support and usage boundaries are explained in [the terminal guide](CLI-TOOLS.md), [the web guide](WEB-TOOLS.md) and [the API guide](API-TOOLS.md).

## Decision 4 · Creative work and delegated tasks

The **Create** panel groups Google media, [ChatGPT dots](https://help.openai.com/en/articles/20001530-getting-started-with-your-dot) and [Claude Design](https://support.claude.com/en/articles/14604416-get-started-with-claude-design). Dot and Design use account-specific web tools. Design also has a local Claude Code command draft. Provider histories stay separate until the user brings back a reply. Review external approvals, cloud jobs and billing in the provider account.

[Google media](Google-Media.md) supports direct text-to-file requests through the Gemini API and editing in Google’s own studios. The API receives the reviewed prompt and model settings. The app counts requests, records the output reference in the conversation and keeps downloaded files outside the encrypted chat. Stop cancels local waiting. Gambit never retries a billable POST automatically.

## Decision 5 · Local project library and orchestrated swarms

Use a user-selected Windows library under Documents by default. Existing source trees can be linked in place. Keep a UTF-8 brief and separate project folders for work, reference material and output. Each chat points to a project independently. Each send rereads the brief and checks its review signature.

```text
Project brief + goal + selected context
                 |
          Editable assignments <--- optional planner request
                 |
             User review
                 |
         Gambit orchestrator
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

Connect Gambit to hosted Google Colab notebooks (backed by Google AI Ultra compute unit benefits) through the pinned [Google Colab MCP server](https://github.com/googlecolab/colab-mcp) (`colab-mcp 1.0.1`, commit `b9ab3899e0f1fa493390b1fd6d54aa2e464ecdf1`, isolated Python 3.13 environment under `dist/tools/colab` installed by `tools/install-colab.ps1`). Keep **Colab hosted runtimes** strictly separate from **Google Cloud (GCP) runtimes**, which are billed separately through GCP; Gambit guides users to select **Connect to a hosted runtime** and leave the Google Cloud runtime option unselected for Ultra compute tasks.

### Current state in Gambit 0.17.4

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

## Delivery sequence

| Stage | Acceptance check | Status |
|---|---|---|
| 1. Inventory and contract checks | Detect local executables, inspect available flags and identify credentials needed. | Done. Existing Codex and Claude Code found. Google CLI 1.5.30 added in the application tools folder and verified by manifest SHA-512 and Google signature. |
| 2. Shared workspace | Create, search, import and export chats. Preserve notes, snapshots, drafts and permission boundaries. | Implemented. Tested with synthetic fixtures and a Windows-encrypted temporary profile. |
| 3. Usage and switching | Separate local budgets from account limits. Warn and suggest a switch. Carry work in both directions. | Implemented. Live Codex and Antigravity limits were returned. The live round trip passed. |
| 4. Native features | Offer interactive CLI sessions and isolated web panels without silently moving conversations. | Implemented. Windows terminal echo and isolated panel exchange passed with offline fixtures. Live site sign-in and full feature coverage remain unverified. |
| 5. Account acceptance | Complete a multi-turn live test in each account and check project edits on a disposable working copy. | Partially complete. All three CLIs answered individual tests. Nyquest, direct API accounts and local inference were tested with fixtures. No real project writes were tested. |
| 6. Release hardening | Sign the app, add migration and backup drills, validate on a second Windows computer and perform longer account tests. | Proposed. This is a private prototype, with no public release. |
| 7. Google Colab MCP & usage gauges | Install pinned `colab-mcp 1.0.1`, wire reviewed tools + project notebooks + daily cap & manual CCU gauges, and govern multi-assistant compute usage. | Core installed and implemented in 0.15.0–0.17.4 (`dist/tools/colab`, `src/colab-usage.cjs`, `src/colab.js`, `src/extensions.cjs`). Live Drive acceptance and Phase B idle/burn-rate guardrails remain planned. |

## Verification on the development PC

- **Model choices.** The packaged app displayed nine Codex models, eight Antigravity groups, 13 exact Claude versions and four Claude Code aliases. The desktop test exercised all seven selectors, preserved the draft and restored Codex High after a switch to Antigravity Low. In an earlier build, synthetic live requests succeeded on GPT-6.3-Astra, Claude Sonnet and Gemini 4 Neon with Low requested. This verifies acceptance of those arguments. It does not measure the provider's internal reasoning.
- **Real conversation test.** Codex answered with one chosen word. Antigravity retained it and appended a second. Codex then returned both words in reverse order. This used three synthetic requests in an empty folder. No user project was selected.
- **Real limits.** The installed CLI clients returned a Codex weekly window and Antigravity usage buckets. The local Claude token sample has no plan denominator.
- **Automated coverage.** Unit and integration tests exercise provider payloads, error handling, cancellation, quota math, credential isolation, imports, compaction, restart recovery, site navigation and the terminal. UI checks run against the packaged archive and validate a round trip, dark theme, warnings, encrypted storage, search and manual site exchange.
- **Examples.** The conversation, handoff and alert tests use synthetic messages and test thresholds. They run separately from saved chats.

- **Create and branding.** The packaged tests exercised all six theme marks, saved preferences, version selection, media generation with a simulated response, local previews, browser isolation and routes for Design, Dot and Flow. [Live Gemini web tests](Google-Media.md#live-verification-on-december-13-2026) cover signed-in image, video and music generation, downloads and recovery. They did not test billed API generation.

- **Projects and swarms.** The Windows test used four concurrent simulated providers, a final synthesis, optional planning, scoped text attachments, publication, cancellation, recovery and minimal window dimensions. Separate tests cover all seven connections, malformed assignments, changed briefs, usage and file conflicts. No live paid swarm was started. The project's local folder separation relies on the installed clients for permission enforcement.

- **Google Colab MCP.** Verified pinned `colab-mcp 1.0.1` (Python `3.13.18`, source commit `b9ab3899e0f1fa493390b1fd6d54aa2e464ecdf1`) under `dist/tools/colab/runtime/Scripts/colab-mcp.exe`. All 18 unit/integration checks in `test/colab-usage.test.cjs`, `test/cloud-usage.test.cjs` and `test/colab-extension.test.cjs` plus `tools/check.cjs` pass. Live Google AI Ultra Drive-notebook execution and unsandboxed `test/colab-runtime-smoke.cjs` loopback proxy verification remain to be run interactively.

## Next engineering work

1. After Nyquest setup, run a four-provider acceptance conversation with a unique decision, a revised requirement and a file snapshot. Reopen the chat on the first assistant. Require correct recall of the revision and a clear indication of any omitted text.
2. Add reviewed summaries for very long projects and change detection for file snapshots. Verify recall on projects that exceed the current character cap. Offer project-specific context exclusions.
3. Add richer attachment types and provider-specific structured tool events where supported. Test file edits and interruption on disposable projects. Offer a per-model usage history where the service supplies enough information.
4. Before distribution, review bundling rights, update paths, dependency versions, Windows accessibility and code signing. Keep external history synchronization limited to supported vendor interfaces.
5. Complete Google Colab MCP Phase A (unsandboxed `test/colab-runtime-smoke.cjs` and live Ultra Drive-notebook smoke test) and Phase B (idle-runtime teardown reminder, optional local tier burn-rate estimate beside manual CCU readings, daily `run_code_cell` guard and active bridge owner display) within the isolated Colab files.
