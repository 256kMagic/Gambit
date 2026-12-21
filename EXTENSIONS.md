# Plugins & MCP in Maxwell

Open **Plugins & MCP** in the sidebar or press **Ctrl + Shift + M**. The box icon beside **Tools** opens the current assistant. A number on the icon shows how many shared tools the assistant can request.

## Google Colab

### Choose a notebook

Without a saved link, Maxwell opens a blank scratch notebook. To use an existing notebook you own or have permission to use, select your project folder and enter **/colab project** or choose **Project notebook** in **/colab**. Paste the saved Drive link in the form `https://colab.research.google.com/drive/<id>`, add an optional label and choose **Save notebook**. Choose **Unlink** to return to scratch mode.

Maxwell stores the notebook ID and label in your encrypted profile. The project key combines the library project, when present, with the working folder. Chats with that key share the link. Linking does not upload project files. The built-in server connects to one project at a time. Before switching notebooks or projects, open **/colab project** and choose **Disconnect local server** or **Disconnect other project**.

**Drive support is experimental.** Maxwell's adapter for the pinned [Google Colab MCP server](https://github.com/googlecolab/colab-mcp) has not been tested live with a Drive notebook. If the wrong notebook opens, disconnect before granting access. After upgrading from 0.16, select Colab tools again so Maxwell can associate them with the project.

Maxwell waits up to 15 minutes for a cell run to reply. A timeout or a stopped chat can leave compute running. Check the cell in Colab before retrying.

### Connect from chat

1. Enter **/colab**, choose **Connect** and review the local executable. Choose **Open Colab**. In your default browser, verify the Google account and notebook, then approve the connection within a minute. Keep the tab open.
2. To run code using Colab benefits, choose **Connect to a hosted runtime** in Colab. Leave the Google Cloud runtime option unselected. You can inspect cells without running code.
3. In Maxwell, choose **Select cloud tools** for `get_cells`, `add_code_cell` and `run_code_cell`, or select just the tools you need. Choose **Use in chat** and review the tool and arguments before each call. Try “Count the cells in this notebook without running code.”
4. When finished, use **Runtime → Disconnect and delete runtime** in Colab to release compute resources. Closing Maxwell or disconnecting the local server can leave a hosted runtime running.

After restarting, enter **/colab** and reconnect. Maxwell remembers the browser opener separately from notebook tools. [Matching notebook tools](#saved-tool-selections) return once Google accepts the connection and advertises them again. Confirm the browser account and notebook each time. A saved selection cannot verify your Ultra subscription or restore a previous runtime.

### Track usage

**/colab usage** shows today's project calls and code run attempts. Approved notebook calls count toward the optional daily cap across all chats, including failed attempts. Browser connections are counted separately. The cap resets at local midnight and cannot stop a running notebook.

Enter your plan allowance and remaining Colab compute units (CCUs) from Google's Resources panel, then choose **Save limits**. Maxwell dates this manual reading and flags it after a day. Tool counts cannot measure compute consumption. Check [Google AI Ultra benefits](https://support.google.com/googleone/answer/16286513?hl=en) and the [Colab FAQ](https://research.google.com/colaboratory/faq.html) for plan and runtime limits.

### Runtime guardrails (0.49)

Colab reports no runtime state or burn rate to Maxwell, so these use what it can see: when cells ran, and numbers you copy from Colab.

- **Idle reminder.** When no cell has run for 15 minutes, Maxwell shows a reminder and a Windows notification, once per idle stretch. Choose 5 to 120 minutes, or Off, in **/colab usage**. After you use **Disconnect and delete runtime** in Colab, choose **I released the runtime in Colab** to stop the reminder.
- **Local estimate.** Optionally choose the runtime type (CPU, T4, L4, A100 or TPU) and enter the CU/hr rate shown in Colab's Resources panel. Maxwell multiplies it by the time since your first cell and shows the result beside your balance, labelled as an estimate. It never changes the balance you entered.
- **Daily cell-run cap.** An optional limit on `run_code_cell` calls per day, separate from the cap on all notebook calls.
- **Low-balance confirmation.** With a GPU or TPU runtime type and a low balance (at your warning threshold, at zero, or under one hour at the entered rate), cells wait until you check Colab and choose **I checked Colab · keep running today**. A new reading or a new day asks again.
- **Bridge owner.** **/colab usage** and the sidebar card show which project and assistant hold the Colab connection, and for how long.

**Windows setup** · Install Git and uv. In the source or extracted portable folder, run `.\tools\install-colab.ps1 -MaxwellOnly` in PowerShell. This verifies a pinned Google checkout and prepares an isolated Python 3.13 environment for Maxwell without changing any provider settings. To also register the server with Antigravity, install `agy.exe` beside the Colab folder in `dist\tools` (portable build, `tools`) and run the same script without `-GambitOnly`. Existing conflicting entries are preserved. Restart Maxwell, then use **/colab**. Normal use requires no terminal.

## Work directly in chat

Send `/plugins`, `/skills` or `/mcp` on its own to open the matching panel. These shortcuts stay in Maxwell. You can also open the panel with a draft in progress.

1. In **Plugins**, choose an installed plugin and **Use in chat**. Select a skill, review its instructions and attach it. The chip above the composer shows what will be sent to this assistant on the next successful turn. Remove it to change your mind. The skill supplies instructions only. Bundled scripts, additional files and hooks do not run automatically.
2. For provider MCP entries choose **Connect in chat** and review the endpoint or local command. Select the tools to offer this assistant and click **Use in chat**. Ask your question normally. Maxwell shows the server, tool and arguments before each execution. Only approve calls you understand.
3. For a quick check choose **Test in chat → Run check**. This opens a separate blank chat with a temporary loopback server and a verification skill. It can consume model quota. Approve just **Maxwell verification / read_test_code** with `{}`. Look for **MCP code matched · Skill followed**. Maxwell checks for a single successful call, a fresh random code and the skill's closing line, then disconnects the server. This checks the selected model's chat path. Individual third-party tools may still need authentication, additional software or provider permissions.

**Chat skills** includes built-in options for every assistant, including API connections. The active skill and tool selection are scoped to the assistant and conversation. Review tool outputs before forwarding a conversation to another provider.

## Switch assistants with the same tools

1. Open a conversation and select its working folder first. Pick an installed server under its provider’s **MCP servers → Connect in chat**, or use **Shared MCP → Explore** on a connected server. Review the command and working folder. Relative paths on native local servers use the working folder shown at connection time.
2. In **Tools**, select the individual tools you need. Check **Share with Codex, Claude and Antigravity** and choose **Apply selection**. Repeat for the next server. **Use in chat** applies the selection and closes the panel.
3. Switch assistants in the same chat. The composer and send preview show the shared tools. All three assistants reuse the same live connections and server state. Each proposed call still asks for approval. Other assistants can see only the borrowed native tools you selected. Manage that catalog under the original provider.
4. Keep conclusions and record IDs in replies so the next assistant can use them. Maxwell sends the conversation history subject to its context limit. Raw arguments and results are not automatically copied into later prompts. Use the send preview to review the transcript, including any information repeated in replies.

Sharing replaces that server’s selection for the three assistants in this conversation. Other chat providers, skills, swarms and new chats are excluded. **Stop sharing** clears a borrowed selection. To keep the selection private to its owner, uncheck sharing there and apply. Removing the tool chip clears this assistant’s private tools and ends sharing for the chat.

## Saved tool selections

Maxwell remembers your selections in the Windows-encrypted profile on this PC. **Disconnect** stops the live session. After a disconnect or restart, open the same server and choose **Connect** or **Connect in chat** to review it again. Maxwell does not launch servers at startup. The server may lose its own in-memory data.

Maxwell restores matching tools for the same conversation, working folder, assistant or shared group, connection settings and server identity. It compares the tool name, description and schema. Select new or changed tools yourself. Replacing or removing a server, replacing an active connection or manually refreshing an ordinary server clears its selections. Colab's changing catalog keeps matching tools as the notebook connects.

**How the assistant reaches your tools.** Codex and Claude Code get the selected tools, and reviewed project commands, as a `gambit` MCP server that Maxwell starts for that reply only. It runs from Maxwell itself and talks to Maxwell over a named pipe with a new one-time key for each reply, with no network port. The assistant can make up to 50 reviewed calls in one reply without restarting. Each call still waits for your approval in Maxwell or on Telegram. Your own Codex and Claude Code MCP settings aren't used or changed. Antigravity, API, Nyquest and local models use Maxwell's earlier text method, with up to 8 calls per reply. To use the text method for Codex and Claude Code too, turn off **Settings → Give Codex and Claude Code reviewed tools directly**.

To forget tools, clear their checkboxes and apply the selection before disconnecting. Saved choices contain fingerprints, with no tool arguments, credentials or reusable call approvals. Review the proposed server, tool and arguments each time, even with [Full access](docs/GUIDE.md#agent-access). MCP servers can use their own permissions even when the agent is read-only.

## Try a shared tool

1. Choose an assistant and **Shared MCP**. For an API connection this is the default view.
2. Pick **OpenAI Docs** or **Microsoft Learn**, check the endpoint, then choose **Save connection**. Both documentation servers accept public queries. **Google Developer Knowledge** needs a separate Google Cloud API key.
3. Choose **Connect** to see the target and request its catalog. Under **Tools**, check the ones you need and choose **Apply selection**. By default the selection applies to one assistant. Use sharing to extend it to the three coding assistants.
4. Send a question to the chosen assistant. The preview names the tools whose descriptions and schemas will go to the model. For each requested call, read the server, tool and arguments and choose **Allow once** or **Decline**. A refusal or timeout stops the turn. Earlier actions may have already completed.
5. Open **Explore** for manual use. **Inspect & run** shows the input schema and accepts a JSON object. You can also read **Resources**, fill **Templates** and retrieve **Prompts**. Check the result, then choose **Add to draft** to append it to the current conversation without sending it.

## Native features by provider

**Discover** searches plugin identifiers and sources. Codex opens the local marketplace cache when available. Choose **Check online** for a live listing. If the service times out, Maxwell keeps the local results and displays a warning. A cached entry can be out of date or require account approval. The provider verifies the actual installation.

| Provider | What Maxwell opens or manages |
| --- | --- |
| Codex | Local plugin inventory, marketplace discovery, install and remove, marketplace sources, skills, hooks, MCP registrations and remote sign-in. Provider-managed bundles are labeled. |
| Claude Code | Plugin marketplace, install, enable, disable, update and uninstall, sources, skill and hook managers, reload, MCP and supported authentication. User, local and project scopes are available for supported commands. Project scope can affect other people who use the folder. |
| Antigravity | Install by identifier or local directory, enable, disable and remove plugins, browse skills and hooks, add, enable, disable and remove MCP servers. Project entries and plugin-owned definitions are shown for reference. |
| Nyquest, OpenAI API, Claude API, local models | Shared MCP tools through the model's function-calling interface. Support depends on the selected model, router and account. Choose either a provider-hosted API tool or shared MCP tools for a given message. |
| ChatGPT, Claude web, Gemini and Nyquest web | In-app browser links for the account's own plugin directory, connectors, connected apps or provider settings. Browser authentication and cloud permissions stay with each service. |

**Provider only** covers entries with no accessible skill or MCP server. Some MCP configurations also need the provider’s own bridge, OAuth session, unsupported transport or command launcher. Maxwell checks local definitions before connecting and explains when they cannot be used. Native administration and provider-specific sign-in can still require the original interface or terminal. Embedded websites have separate connector permissions. They do not receive Maxwell's local MCP tools.

Maxwell applies the chat's [agent access level](docs/GUIDE.md#agent-access) to local CLI work. When shared tools are selected, the CLI requests tools through a structured text response. API connections use native function calls. Nyquest Auto receives a request for complete tool messages. If a loopback server rejects its first native tool request with HTTP 400, Maxwell tries the structured text format on the same server. This requires a model that follows the format. Calls still require approval. Maxwell does not replay tool actions.

Select up to 64 tools with a combined definition size of 256 KiB. Additional model requests can consume quota. Maxwell allows four rounds per message with one call per text round or up to eight calls total for native API requests. Shared tools are excluded from automated swarms, planning and media jobs.

## Starter servers

Under **Shared MCP**, **Starter servers** lists common servers. **Set up** fills in the Add server form with a pinned version of the server. Check the form and choose **Save connection**. **Connect** then shows the program and arguments and asks before anything runs, and you approve each tool call as usual. Nothing is downloaded until you connect.

| Server | What it does | Needs |
|---|---|---|
| Files | Read, search and edit files inside the chat's project folder only | Node.js 24 or later in Program Files, a project folder |
| Git | Status, diffs, log and commits in the chat's project repository | uv, a project folder |
| Fetch | Fetch a web page and return it as Markdown | uv |
| GitHub | Repositories, issues and pull requests, read only | A GitHub personal access token |
| Memory | A small knowledge graph saved as plain text in Maxwell's profile folder (`mcp-memory\memory.jsonl`) | Node.js 24 or later |
| Sequential thinking | A step-by-step thinking tool for long problems | Node.js 24 or later |
| Time | The current time and time zone conversions | uv |

Node.js servers run the official `@modelcontextprotocol` package through the npx that comes with Node.js. Maxwell uses Node.js from `C:\Program Files\nodejs` only. Python servers run through `uvx`, found in uv's own install folders (`%USERPROFILE%\.local\bin`, WinGet or Cargo), never through PATH. Install uv from [docs.astral.sh/uv](https://docs.astral.sh/uv/), or choose `uvx.exe` with **Browse**. For GitHub, the `/readonly` address offers read tools only. Remove `/readonly` from the URL to allow changes. A starter disappears from the list once you save a server with its name.

## Bring your own server

- **Streamable HTTP** accepts HTTPS or loopback HTTP. Use the dedicated bearer token, X-API-Key or X-Goog-Api-Key field. URLs with credentials, query strings or fragments are rejected. Use the provider's native manager for browser OAuth or other authentication.
- **Local program** accepts an absolute path to a trusted Windows executable, a JSON array of arguments, an optional folder and a JSON object containing environment variables. For example, choose the installed Node executable and enter a JSON array containing the absolute path to the server script. Maxwell starts the executable directly. Local programs can access your Windows files independently of the chat's edit setting. Never put credentials in arguments.
- **Replace** overwrites the saved definition and clears its credentials. **Disconnect** ends the session. **Remove** forgets the saved definition in Maxwell. Server definitions are stored in the Windows-encrypted profile. Credentials are not copied from provider configurations.
- [Saved tool selections](#saved-tool-selections) are separate from conversation history. Results returned to an assistant can appear in its reply and future handoffs. Keep sensitive content out of drafts and check each tool's destination.
- The shared client reads bounded text and structured responses. It identifies binary attachments without opening them. It supports modern MCP discovery and legacy initialization. It does not grant server-initiated sampling, elicitation or filesystem root requests. Tools, prompts, resources and templates are listed up to 250 entries per category within message limits.

## Provider references

[Codex plugins](https://developers.openai.com/plugins/build/plugins) and [MCP](https://developers.openai.com/codex/mcp/), [Claude Code plugins](https://code.claude.com/docs/en/discover-plugins) and [MCP](https://code.claude.com/docs/en/mcp), [Antigravity plugins](https://antigravity.google/docs/plugins/) and [MCP](https://antigravity.google/docs/mcp/), [Nyquest tool forwarding](https://docs.nyquest.ai/developer-api/openai-compatibility), [ChatGPT custom connections](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) and [Gemini connected apps](https://support.google.com/gemini/answer/13695044).

The presets use [OpenAI Docs](https://developers.openai.com/resources/docs-mcp), [Microsoft Learn](https://learn.microsoft.com/training/support/mcp) and [Google Developer Knowledge](https://developers.google.com/knowledge/mcp). See the [MCP transport specification](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports) for the wire protocol.
