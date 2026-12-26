# Platform parity plan

Maxwell runs other companies' assistants. This plan lists what each platform offers on its own, what Maxwell does with it today, and the phase that closes each gap. Each phase is one release, with its own tests, and ships only after `npm run verify` passes.

**Sources, checked 2026-12-20; see the [third pass](#third-pass-checked-2026-12-24-for-0850) for 2026-12-24 and the [fourth pass](#fourth-pass-checked-2026-12-25-for-0880) for 2026-12-25.** The help output of the CLIs installed on the development PC: Codex CLI 0.179.0, Claude Code 2.1.353, Antigravity CLI 1.6.1 and Grok Build 1.0.116. Also the [Codex changelog](https://learn.chatgpt.com/docs/changelog), the [Claude Code changelog](https://code.claude.com/docs/en/changelog), the [Antigravity CLI README](https://github.com/google-antigravity/antigravity-cli), the [Grok Build README](https://github.com/xai-org/grok-build) and the [Nyquest API guide](https://docs.nyquest.ai/developer-api/openai-compatibility). Flags change often. Maxwell checks each CLI's `--help` before it uses an optional flag, and leaves an option off when the installed version lacks it.

**Status key.** **Have**: works in Maxwell today. **Waiting**: the platform does not offer it to other apps yet; the row says what Maxwell will use when it does. **Browser**: use the platform's own website in a Maxwell browser tab. **Out**: deliberately not integrated, with the reason.

## The coding CLIs

| Feature | Codex | Claude Code | Antigravity | Grok Build | Maxwell today |
|---|---|---|---|---|---|
| Headless turn with streamed JSON | `exec --json` | `-p --output-format stream-json` | `-p --output-format stream-json` | `-p --output-format streaming-json` | Have |
| Model and reasoning effort | `-m`, `model_reasoning_effort` | `--model`, `--effort` | `--model`, `--effort` | `--model`, `--reasoning-effort` | Have; Grok Build effort since 0.50, and since 0.52 each model's own menu (such as low to xhigh) from Grok Build's model cache |
| Resume a session | `exec resume` | `--resume` | `--conversation` | `--resume` | Have |
| Pictures | `--image` | stream-json image blocks | ACP image blocks (none in print mode) | `--prompt-file` (ACP blocks) | Have for all four; Antigravity (0.60) over ACP when `agy` advertises image prompts, with print mode's access and commands off unless per-command review is on |
| Access levels and sandbox | `--sandbox`, `-a` | `--tools`, `--permission-mode` | `--settings` rules, `--sandbox` | `--tools`, `--allow`, `--deny` | Have (Read only, Project edits, Full access) |
| Web search | `--search` | `WebSearch`, `WebFetch` tools | `read_url` | on unless `--disable-web-search` | Have (0.50): **Web search** option below Full access; Antigravity reads pages at every level |
| Native plan mode | none in `exec` | `--permission-mode plan` | `--mode plan` | plan mode (`--no-plan` turns it off) | Have (0.50): **Plan mode** option for all four; read only plus a plan request, and `--mode plan` for Antigravity. A plan arrives as reply text for every assistant, which Claude's native plan mode would not give in print mode |
| Subagents | `--subagents` | `Agent` tool, `--agents` | `--agent` | spawns subagents unless `--no-subagents` | Have (0.50): **Subagents** option, at Project edits (Full access for Grok Build) |
| Cross-session memory | memory import | auto memory (`MEMORY.md`) | n/a | `--no-memory` | Have: Maxwell's project memory for all, and (0.50) the **Grok memory** option |
| Spending cap per reply | `/status` warnings | `--max-budget-usd` | n/a | n/a | Out: Claude Code on a subscription is not billed per dollar, and Maxwell's spending limits cover billed API connections, so a dollar cap would stop subscription replies for no reason |
| Code review | `exec review --uncommitted / --base / --commit` | `/code-review`, `ultrareview` (cloud, billed) | n/a | n/a | Have: cross-assistant review of changes, and (0.51) **Codex review** in Codex's own review mode. Codex's Windows sandbox refuses git in a headless run, so Maxwell collects the changes and passes them as the review instructions. Claude's `/code-review` needs slash commands, which Maxwell turns off for predictable access; `ultrareview` is a billed cloud service the user starts in Claude Code |
| Fork a session | `exec fork` | `--resume --fork-session` | n/a | `--resume --fork-session` | Have (0.51): **Branch** from the latest reply in a project chat continues a fork of the assistant's own session; verified live on all three |
| Structured output | `--output-schema` | `--json-schema` | `--json-schema` | `--json-schema` | Out: swarm planning already validates its JSON plan and refuses a malformed one, and each CLI returns schema output in a different place than the reply text, so the flag would add a parser per CLI for no gain a user can see |
| Usage and limits | app-server rate limits | utilization in turns | `usage --json` | `usage` | Have for Codex, Claude and Antigravity. Grok Build: waiting on Grok, because `grok usage --json` (1.0.116, rechecked 2026-12-22) answers that plan usage shows only inside its TUI, and its help says it needs Grok's background service, which a minimized TUI did not start; Maxwell will read it once the command does |
| Model catalog | app-server | built-in list | `models` | `models` | Have |
| Import sessions | `~/.codex/sessions` | `~/.claude/projects` | `conversations` | `sessions`, `export` | Have for Codex, Claude and (0.52) Grok Build `chat_history.jsonl`. Antigravity: out, because it stores conversations as undocumented protobuf records in SQLite that change between versions; Antigravity chats made in Maxwell are already here |
| Skills and slash commands | `$skill` | `/skill`, plugins | skills, plugins | skills, plugins | Have: Plugins & MCP lists each assistant's plugins and skills, and **Use in chat** attaches a reviewed skill to the next message for any assistant |
| MCP servers | `mcp` | `--mcp-config` | `mcp` | `mcp` | Have: shared, reviewed MCP tools |
| Git worktrees | `--worktree` | `--worktree` | n/a | `--worktree` | Have: Maxwell's own worktrees for every assistant |
| Cloud tasks | `exec --cloud --env` | `--cloud`, `--environment`, `--teleport` | `--remote-agent` | n/a | Have (0.53): **Codex Cloud** as an Assistant option, with each send confirmed, the cloud thread continued by `exec --cloud resume`, and no local access; **Claude cloud session** sends a message to an existing session (`-p --cloud`) or starts one on a self-hosted environment (`-p --environment`). Claude Code 2.1.353 starts other new cloud sessions only interactively and `--teleport` is interactive, so the Guide gives the command. Antigravity: waiting on Antigravity, because agy 1.6.2 (rechecked 2026-12-22) still answers that `--remote-agent` does not support print mode yet. Have (0.61): **Bring Codex Cloud changes here** gets a task's diff with `codex cloud diff`, lists the files, and applies it with a checkpoint, so Undo works as for local replies |
| Background sessions | `agents` | `--bg`, `agents`, `attach` | `agentview` | `dashboard` | Have: every chat runs in the background with an Inbox |
| Native approval prompts | `--approve-for-me` | `--permission-prompts` | ACP | ACP | Access rules decided up front; per-command review for Codex and Claude through Maxwell's command tool. Have (0.54): Antigravity over ACP (`agy acp`) with per-command review, so each of its own command requests reaches Maxwell's approval card, and other requests are answered from the chat's access. Grok Build: out, because its ACP server (`grok agent stdio`, 1.0.116) runs commands it considers safe, such as `mkdir`, without asking, and imports Claude's MCP servers unless isolated, so it keeps its print-mode rules |
| Remote control from a phone | `remote-control` | `remote-control` | `remote-control` | n/a | Out: Telegram approvals and tasks cover this without a hosted relay |
| Voice | realtime voice | n/a | `mic-serve` | n/a | Out: Windows dictation (Have) |
| Hooks | hooks | hooks | hooks | hooks | Out: they run inside each CLI from the user's own settings. Maxwell starts Codex with `--ignore-user-config` and Claude with `--restricted` for predictable access, so hooks apply only in the CLIs' own terminals |
| IDE and desktop apps | Codex app | Desktop, VS Code | Antigravity 2.0 | Cursor worker | Out: Maxwell is the desktop app |

## The API connections

| Feature | OpenAI API | Claude API | Grok API | Gemini API | Nyquest | Local (Ollama and others) | Maxwell today |
|---|---|---|---|---|---|---|---|
| Streamed chat, models, effort | Responses | Messages | Chat completions | OpenAI-compatible chat, `reasoning_effort` | `nyquest/auto` routing | `/v1/chat/completions` | Have; the Gemini API since 0.57, using Create's Gemini key unless it has its own |
| Pictures in | `input_image` | image blocks | `image_url` | `image_url` | `image_url` | `image_url` | Have |
| Web search | `web_search` | `web_search` tool | Live Search tools | Google Search grounding | `x-nyquest-web` | n/a | Have for OpenAI, Claude, Nyquest, (0.55) Grok, through xAI's Responses API, and (0.58) Gemini, through its Interactions API, with the searches it ran shown as Google links |
| Code execution | Code Interpreter | code execution | `code_interpreter` | `code_execution` | n/a | n/a | Have; Gemini since 0.58, which saves a chart it draws with the reply, and Grok since 0.59 |
| Read a linked page | n/a | `web_fetch` | n/a | URL context | n/a | n/a | Have (0.59): Claude **Web fetch** reads up to five pages linked in the conversation, never links from tool results, and lists the pages under the reply; Gemini **URL context** reads up to 20 public links and cites them |
| Search X | n/a | n/a | `x_search` | n/a | n/a | n/a | Have (0.59): Grok **X Search** links the posts it cites |
| Reasoning shown | reasoning summaries | thinking summaries | reasoning content | thought summaries | n/a | n/a | Have (0.55): Settings switch; OpenAI `reasoning.summary`, Claude adaptive thinking with `display: summarized`, Grok `reasoning_content`, and (0.58) Gemini `thinking_summaries`; collapsed above the reply, never handed off |
| PDF and document input | `input_file` | document blocks | n/a | inline PDF parts | n/a | n/a | Have: Maxwell extracts text, and (0.55, Settings) sends attached PDFs to OpenAI and Claude as documents. Gemini reads the extracted text |
| Image generation | `image_generation` tool | n/a | image models | Gemini and Imagen models | n/a | n/a | Have: Google media through Create, and (0.55) OpenAI image generation and Grok Imagine as tools, saved like Create's media |
| Rate limits and funds | `Retry-After` | `Retry-After` | `Retry-After` | `429`, `Retry-After` | 402, `Retry-After`, `x-nyquest-settlement` | n/a | Have, including (0.55) a note when Nyquest reports `x-nyquest-settlement: pending` |
| Function calling and MCP | tools | tools | tools | tools | tools forwarded | tools | Have: Maxwell's project tools and reviewed MCP |

## The consumer apps

ChatGPT, Claude.ai, Gemini and Grok on the web offer projects, memory, canvas or artifacts, deep research, agents that use a browser or the screen, voice and video, and shopping or plugin stores. These run on the providers' servers under the user's subscription and have no supported API for a desktop client to drive.

| Feature | Maxwell today |
|---|---|
| Use the website, signed in, beside your chats | Have: Browser tabs, each in its own private session |
| Bring conversations across | Have for ChatGPT and Claude exports, and (0.56) Grok exports (`prod-grok-backend.json`, newest branch of each conversation) and Gemini activity from Google Takeout (`MyActivity.json`, grouped into chats by their gemini.google.com link). Takeout keeps no other chat structure, so a prompt without a link becomes its own chat, and attached files are named but not included |
| Deep research | Have: the Research swarm preset, and Codex, Claude and Gemini through their CLIs |
| Images, video and music | Have: Create with Google's models, and (0.55) OpenAI and Grok pictures from the Tool library |
| Screen and camera sharing, computer-use agents | Out: they act on the user's machine with provider-side control |

## Phases

Each phase: build it, add unit tests for every new option on every assistant, run `npm run verify` (unit tests, build and all packaged UI tests), commit, push, and wait for green CI. Paid or account-changing calls are never made by the automated tests; they use simulated CLI output and HTTP responses, and live checks are listed for the user to run.

| Phase | Release | Scope | Tests |
|---|---|---|---|
| 1 · Native switches · **done** | 0.50.0 | A per-chat **Assistant options** panel: Web search, Plan mode, Subagents and Grok memory, each shown only for assistants that support it; Grok reasoning effort | Arguments for each switch on each CLI, flag detection from `--help`, access rules still deny what the access level forbids |
| 2 · Review and fork · **done** | 0.51.0 | Codex review of uncommitted changes, a branch or a commit; branch a chat with the native fork for Claude, Codex and Grok | Review arguments and parsing, fork arguments and fallback when the session is gone, schema validation |
| 3 · Grok sessions and efforts · **done** | 0.52.0 | Import Grok Build sessions; Grok effort menus from its model cache. Skills were already covered; Grok usage and Antigravity import are recorded above with the reason | Parser on a synthetic session and the real session format, effort menu from a cache file and its fallback |
| 4 · Cloud tasks · **done** | 0.53.0 | Codex Cloud chats; Claude cloud sessions (message one, or start one on a self-hosted environment) with recent links kept on the chat. Antigravity remote agents recorded above with the reason | Simulated cloud CLI runs and results, flags Codex Cloud refuses, targets and links checked, confirmation before every cloud send, session keys and forks |
| 5 · ACP approvals · **done** | 0.54.0 | An ACP client for Antigravity's per-command review: initialize, session new or resume, Default mode, model, prompt, permission requests and cancel. Grok Build recorded above with the reason | A scripted in-process ACP agent: approvals, denials, the permission policy, resume and missing sessions, Stop during an approval |
| 6 · API platform tools · **done** | 0.55.0 | Grok API search, reasoning summaries (OpenAI, Claude, Grok), PDF input (OpenAI, Claude), OpenAI and Grok image generation in chat, the Nyquest settlement notice | Simulated HTTP streams for each provider and tool |
| 7 · Web app imports · **done** | 0.56.0 | Gemini (Takeout) and Grok conversation exports | Parsers on synthetic exports |

All seven phases shipped in 0.50.0 to 0.56.0. Everything not integrated is recorded in the tables above as waiting on the platform or out, each with its reason, and is checked again when an assistant ships a new version.

## Second pass (checked 2026-12-20, after 0.56.0)

A second review of every platform, against the providers' current documentation and the Codex CLI's own `--help`, found gaps the first pass missed. None of them is waiting on a platform:

- **No Gemini API connection.** Google is the only assistant maker with a CLI (Antigravity) but no API connection, although Maxwell already keeps a Gemini API key for Create. Gemini's [OpenAI-compatible endpoint](https://aistudio.google.com/docs/openai) gives streamed chat, pictures, a model list and `reasoning_effort` (`minimal` to `xhigh`, per model); the native `streamGenerateContent` API adds Google Search grounding with sources, code execution and thought summaries.
- **Hosted tools added since the first pass.** The Claude API's [web fetch tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-fetch-tool) (`web_fetch`, reads a page or PDF named in the conversation), and the Grok API's [X Search and Code Execution](https://docs.grok.com/docs/guides/tools/overview) tools (`x_search`, `code_interpreter`).
- **Antigravity pictures.** Print mode takes no pictures, but ACP prompts can carry image blocks when the agent says so (`promptCapabilities.image`), and Maxwell already speaks ACP to `agy` since 0.54.
- **Codex Cloud changes stay in the cloud.** A Codex Cloud reply's code changes are only in the cloud task. `codex cloud diff <task>` prints them as a unified diff, which Maxwell can review and apply with its own checkpoint, so Undo works as for local edits.

| Phase | Release | Scope | Tests |
|---|---|---|---|
| 8 · Gemini API · **done** | 0.57.0 | A **Gemini API** connection through the OpenAI-compatible endpoint: streamed replies, pictures, the models the key can use, per-model effort, rate limits and spending; uses Create's Gemini key unless its own is saved | Simulated streams, the request body per model and effort, the key fallback, labels, swarm and handoff membership |
| 9 · Gemini tools · **done** | 0.58.0 | Google Search with sources, code execution and thought summaries through Gemini's native streaming API | Simulated native streams with grounding metadata, code parts and thought parts |
| 10 · More hosted tools · **done** | 0.59.0 | Claude **Web fetch**, Gemini **URL context**, Grok **X search** and Grok **Code execution** in the Tool library | Request bodies and simulated streams for each tool |
| 11 · Antigravity pictures · **done** | 0.60.0 | Pictures in Antigravity chats over ACP when `agy` advertises image prompts, with the chat's access deciding its requests when per-command review is off | The scripted ACP agent with and without image support, access decisions per level |
| 12 · Codex Cloud changes · **done** | 0.61.0 | **Bring changes here** on a Codex Cloud reply: `codex cloud diff`, Maxwell's review, then apply with a checkpoint for Undo | Simulated `codex cloud diff` output, refused and empty diffs, apply and undo on a temporary repository |

Each phase follows the rules above: unit tests for every new path, `npm run verify`, commit, push and green CI. Live checks that cost money or need a CLI this PC lacks are listed in each release's notes for the user to run.

All five phases shipped in 0.57.0 to 0.61.0. What is still not integrated, each with its reason in the tables above:

- **Waiting on a platform:** Grok Build plan usage (`grok usage --json` works only inside its TUI) and Antigravity remote agents (`--remote-agent` refuses print mode). Both are rechecked when a new version ships; last rechecked 2026-12-22 with Grok Build 1.0.116 and agy 1.6.2, both still refused.
- **Out by decision:** a per-reply dollar cap for Claude Code, structured output flags, Claude's `/code-review` and `ultrareview`, Grok Build over ACP, the CLIs' own hooks, phone remote control, realtime voice, Antigravity's protobuf session import, screen-control agents, and the IDE and desktop apps.
- **Live checks to run** (no paid or account-changing calls in the automated tests): the Gemini API with each tool, Claude web fetch, Grok X Search and code execution, Antigravity pictures on the PC with Antigravity, and Bring Codex Cloud changes here on a real task, which also confirms whether a Codex Cloud chat's session ID is accepted as a task ID.

Code signing through the SignPath Foundation stays a separate track. It ships in whichever release follows its approval.

## Third pass (checked 2026-12-24, for 0.85.0)

**Sources.** The `--help` of the CLIs Maxwell runs on the development PC: Codex 0.180.0-alpha.5.1 (from the Codex desktop app; the npm `codex` on PATH is older and Maxwell prefers the desktop one), Claude Code 2.1.355 (bundled with Claude Desktop), Antigravity CLI 1.6.4, Grok Build 1.0.116 and OpenCode 2.6.5. Two tiny live prompts checked the output formats: one to Claude Code (Haiku) and two to Codex, each in an empty folder with no tools.

| Feature | Codex | Claude Code | Antigravity | Grok Build | OpenCode | Maxwell today |
|---|---|---|---|---|---|---|
| Extra folders beside the project | `--add-dir` | `--add-dir` | `--add-dir` | `--add-dir` | ACP `additionalDirectories` | Have (0.85): **Extra folders** in Assistant options, at the chat's access level; Codex writes there only at Project edits or above; drive roots, the user folder, Windows, Program Files, ProgramData and AppData refused; Antigravity over ACP also gets `additionalDirectories` |
| Commands with network after approval | `-a` (refused headless) | `--permission-prompts` | ACP permission requests | ACP (runs some commands unasked) | ACP | Have (0.85): Antigravity **Ask before each command** at Full access, over ACP instead of its network-less sandbox. Codex and Claude keep Maxwell's command tool; Grok Build stays out as before |
| Web search mode | `--web-search disabled\|cached\|indexed\|live` | n/a | n/a | n/a | n/a | Have (0.85): **Live web search** option; cached (`--search`) stays the default |
| Service tier | `--service-tier fast\|flex` | n/a | n/a | n/a | n/a | Have (0.85): **Fast replies** for new threads and forks (the flag applies only there). Flex: out, slower with no saving on a subscription |
| Reasoning shown | `--reasoning-summary`, `reasoning` items | `thinking` blocks | n/a | `thinking` events (not shown yet) | `--thinking` (run only) | Have (0.85): Settings → Show a summary of the reasoning covers Codex and Claude Code. Live check: both test prompts answered without reasoning, so the Codex `reasoning` item format is from its JSON schema, and a prompt that makes it think is still to be checked |
| Follow-up suggestions | n/a | `--prompt-suggestions` | n/a | n/a | n/a | Waiting: Claude Code 2.1.355 sent no `prompt_suggestion` message in print mode in the live check |
| Fallback model | n/a | `--fallback-model` | n/a | n/a | n/a | Out: Maxwell's own **Continue on another assistant** already moves a reply to another model or assistant when one is busy or at its limit |
| Extra rules or instructions | n/a | `--append-system-prompt` | n/a | `--rules` | n/a | Out: pinned notes, project memory and MAXWELL.md already reach every assistant, so a per-CLI rule would split the same instructions in two |
| Custom agents | profiles (`-p`) | `--agent`, `--agents` | `--agent` | `--agent`, `--agents` | `--agent` | Out for now: Maxwell starts Codex with `--ignore-user-config` and Claude with `--restricted` for predictable access, which also leave out the user's agent files; OpenCode's plan agent is Plan mode |
| Max turns | n/a | n/a | n/a | `--max-turns` | n/a | Out: Stop and the 2-hour ceiling cover a runaway reply for every assistant |
| Effort levels | Have | Have | Have | Have | `provider/model#variant` | Waiting: `opencode models` 2.6.5 does not list the variants, so Maxwell cannot offer a menu |
| Memory | `--read-memories` | auto memory | n/a | Have | n/a | Out: Maxwell's project memory works for every assistant |
| Resume with a code snapshot | n/a | `--from-pr` | n/a | `--restore-code` | n/a | Out: Maxwell's branches and Undo snapshots cover this for every assistant |

**Rechecked and still waiting:** Antigravity remote agents and Grok Build plan usage were not rechecked in this pass, because the check sends a prompt; they stay as recorded above.

**Maxwell's own features on every assistant (0.85).** Right-click a reply to ask, retry or compare it with another assistant, or a selection to explain or check it with one; right-click selected text in the message box to rewrite it; right-click an assistant for **What it can do here**, a table of this page's features for that assistant and where each one is.

## Fourth pass (checked 2026-12-25, for 0.88.0)

**Sources.** The `--help` of Codex 0.180.0-alpha.5.1 (and `exec`, `exec resume`, `exec fork`), Claude Code 2.1.358, Antigravity CLI 1.6.4, Grok Build 1.0.116 and OpenCode 2.6.5 (and `run`, `session`); the [Claude Code changelog](https://code.claude.com/docs/en/changelog) to 2.1.358, the [Codex CLI changelog](https://learn.chatgpt.com/docs/changelog?type=codex-cli) to 0.180.0, and the [Antigravity changelog](https://antigravity.google/docs/changelog/?tab=cli); the ACP `initialize` answer of `agy acp` and `opencode acp`. Live checks, each in an empty folder with no tools: one Grok Build prompt and one Antigravity print-mode prompt to see how thinking arrives, and ACP `session/new` plus `session/fork` on both ACP agents (no prompt). The test sessions were deleted afterwards.

| Feature | Codex | Claude Code | Antigravity | Grok Build | OpenCode | Maxwell today |
|---|---|---|---|---|---|---|
| Branch with the assistant's own session | `exec fork` | `--fork-session` | ACP `session/fork` | `--fork-session` | ACP `session/fork` | Have for all five (0.88). Antigravity's print mode cannot fork, so Maxwell copies the session over ACP first (no prompt) and continues the copy; OpenCode runs over ACP anyway. An agent that cannot fork, or a session that is gone, starts the branch afresh from the transcript |
| Reasoning shown | `reasoning` items | `thinking` blocks | ACP `agent_thought_chunk`; print mode gives only `thinking_tokens` | `thinking` deltas | ACP `agent_thought_chunk` | Have (0.88) for Grok Build, OpenCode, and Antigravity over ACP (pictures or per-command approval); Antigravity's print mode stays a count only |
| Continue its own session | Have | Have | Have | Have | ACP `session/resume` with `ses_…` IDs | Fixed (0.88): Maxwell accepted only UUIDs, so an OpenCode project chat failed from its second message |
| Reply length | `--verbosity low\|medium\|high` | n/a | n/a | n/a | n/a | Have (0.88): **Short replies** in Assistant options (low; the default is the model's own) |
| Memory saved in a headless run | n/a | n/a | n/a | `--memory-flush` | n/a | Have (0.88): with **Grok memory** on, each reply waits for the save |
| PDF, audio and other files in the prompt | `--image` only | stream-json documents | ACP `embeddedContext`, `audio` | ACP blocks | ACP `embeddedContext` | Have (0.90): with *Send attached PDFs as documents* on, Antigravity and OpenCode get the PDF itself as an ACP embedded resource (checked live: both read a test PDF) |
| Context window in use | app-server | `/context` | ACP `usage_update` (used, size) | n/a | n/a | Next: a context meter for ACP replies. Maxwell shows tokens per reply already |
| Steer a running turn | `queue` | stream-json input | n/a | n/a | ACP `_meta.steering` | Out for now: **Stop & send** and **Queue** cover it for every assistant; OpenCode's steering extension is undocumented |
| Manage the assistant's sessions | `archive`, `delete`, `unarchive` | `rm`, `purge` | `conversations list/clean/compact` | `sessions` | `session delete` | Out: Maxwell only reads the assistants' history (Bring everything in); Clean up and Select delete from Maxwell only, so nothing you keep in an app is lost |
| Automatic approval review | `--approvals-reviewer auto-review`, `--approve-for-me` | auto mode | ACP `autoReview` | `--permission-mode auto` | `--auto` | Out: Maxwell decides access before the reply and reviews commands itself, the same way for every assistant |
| Hand the session to the desktop app | `codex app` | `--desktop` (API key or Console sign-in only) | `--hub`, `agentview` | `dashboard` | `serve`, `pair` | Out: Maxwell is the desktop app, and Claude's hand-off does not work with a subscription sign-in |
| Session display names | thread titles | `--name` | n/a | `/rename` | `--title` | Out: Maxwell's own runs are not listed in the desktop apps, and Bring in uses the apps' titles (0.87) |
| Claude in Chrome | n/a | `--chrome` | built-in browser | n/a | n/a | Out: browser control by the provider; Maxwell's browser tabs keep each site in its own session |
| Publish artifacts | n/a | Artifact tool (claude.ai) | n/a | n/a | n/a | Out: it publishes to Anthropic's servers; Maxwell's preview shows pages and files locally |
| Plan usage | Have | Have | Have | `grok usage` | `stats` | Grok Build still waiting: `grok usage --json` (1.0.116, rechecked 2026-12-25) answers that plan usage shows only inside its TUI. OpenCode: next, `stats` prints tokens per period as text only |
| Cloud and remote agents | Have | Have | `--remote-agent` | cloud VMs (announced) | `machine` | Antigravity still waiting (not rechecked: the check sends a prompt). Grok Build's cloud agents are not in the installed 1.0.116 help |

**Still out from earlier passes, unchanged:** a dollar cap per reply, structured output, Claude's `/code-review` and `ultrareview` (billed cloud review), Grok Build over ACP, the CLIs' own hooks and custom agents (Maxwell starts Codex with `--ignore-user-config` and Claude with `--restricted`; this PC has no custom agents for any of them), phone remote control, realtime voice, and screen-control agents.

## Fifth pass (checked 2026-12-26, for 0.90.0)

- **Desktop apps.** The Claude (20.3155) and Codex (26.1218) Windows apps keep running in the notification area when their window closes. Claude shows a balloon the first time ("runs in the background even when you close the window… right-click to quit"), keeps the tray on unless *menu bar* is turned off (then closing quits), and offers Show App, Quick Entry and Exit. Codex hides its last window to the tray, uses a fixed tray GUID for the installed app and light and dark icons, and its tray menu lists Running, Unread, Pinned and Recent chats, New Chat and Quit. Claude also has taskbar jump list tasks. Maxwell 0.90 does the same: closing to the tray by default, a one-time notice, a theme-coloured .ico, a fixed GUID for the installed copy, a live tooltip, a menu of chats that need you, work, are unread or recent, Quit Maxwell (also Ctrl + Q), and New chat and New temporary chat in the jump list.
- **ACP, checked live** (one prompt each in an empty folder, no tools; both sessions deleted): Antigravity 1.6.4 and OpenCode 2.6.5 read a PDF sent as an `embeddedContext` resource block, and both send `session/update` `usage_update` with `used` and `size` (1,048,576 for their models), which Maxwell now shows as the context meter.
- **Context numbers.** Codex writes `token_count` events with `last_token_usage` and `model_context_window` to its session file; Claude Code reports each message's usage and the model's `contextWindow` in `modelUsage`. A turn's summed usage counts the context once per tool call, so the meter never uses it.
- **OpenCode usage.** `opencode stats --json` (with `--standalone`, so no background service is left running) gives today's and the week's tokens and cost, shown in Usage.
- **Still waiting or next:** a context meter for Grok Build, the API assistants and Antigravity's print mode (no window reported); OpenCode steering (`_meta.steering`); a quick-entry window like Claude's.

