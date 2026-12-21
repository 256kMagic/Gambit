# Maxwell terminal tools

Use **Tool library** and select **Terminal**. Search for a task such as “review” or a command such as `/usage`. Open a result to see its provider, purpose and instructions. **Provider guide** opens the official reference after confirmation.

## Run a tool

1. Choose the project in Maxwell. Only use folders you trust. A native session uses the provider’s own settings, permissions, integrations and sign-in.
2. Choose **Open terminal**. Maxwell starts the selected CLI with the saved model and effort, if specified. The startup command contains no conversation, tool command or API key. Complete any sign-in or folder confirmation first.
3. Wait for an empty CLI prompt. **Insert** places the selected text in the terminal. Review it, add any required arguments and press **Enter** yourself. A guide-only entry displays instructions instead. Use the in-terminal dropdown for another tool without ending the session.
4. To work with an existing native conversation, select **Resume** first. Open the tool dropdown again once that conversation is active. Saved histories, queues and context belong to the selected provider.
5. Use the provider’s exit action to finish normally. **Stop** ends the foreground terminal and keeps its output visible for copying. **Stop & close** closes it too. Check detached jobs, remote tasks and schedules separately in the provider.

Grok Build and OpenCode open in the same terminal. Their commands are not in the catalog yet, so type `/` to see them. In the terminal, OpenCode uses its own permission settings, not the ask-first rule Maxwell sets for chat replies.

For a plain console, press **Ctrl + `** or choose **Ctrl + K** → *Open PowerShell*. It starts Windows PowerShell in the chat's project folder, without CLI tools or handoffs. **Add selection to message** puts selected output in the message box as a code block.

## Carry work across providers

Use **Review handoff** inside the terminal to see the context and draft from the current shared conversation. **Paste text** opens an empty review box for custom text. Check any private information and line breaks before pasting. A multiline paste can execute immediately. Avoid pasting into sign-in dialogs.

To bring the result back, Shift-drag to select the reply, then use **Add selection to chat**. For clipboard transfers, choose **Copy selection**, then **Paste external reply** in the tool library or **Paste reply** in the handoff preview. Review both the request and response before adding them. The next shared chat message uses that updated conversation.

Native sessions do not automatically change the shared transcript, update its selected model or increment the shared chat send count. Provider usage and billing still apply. The provider’s own status and usage commands are useful when an account limit is close.

## Catalog and sources

The December 12, 2026 catalog has 247 entries. Of these, 178 offer an insertable command and 69 provide manual guidance. Entries include keyboard actions, menu routes and related subcommands. They do not represent 247 separate API integrations.

| CLI checked with local help | Command drafts | Guides | Official references |
| --- | ---: | ---: | --- |
| Codex 0.177.3 | 53 | 15 | [Interactive commands and shortcuts](https://learn.chatgpt.com/docs/developer-commands?surface=cli) |
| Claude Code 2.1.345 | 85 | 41 | [Commands](https://code.claude.com/docs/en/commands) and [interactive controls](https://code.claude.com/docs/en/interactive-mode) |
| Antigravity CLI 1.5.30 | 40 | 13 | [Commands and keybindings](https://antigravity.google/docs/cli/reference/) |

The catalog follows published commands and installed CLI help. Accounts, operating systems, subscriptions, administrator settings, project trust, hardware, plugins and terminal modes can affect what appears. Check the live slash menu by typing `/` before submitting an unfamiliar command. Some optional tools open a browser or separate desktop app. Installed skills and custom actions remain available through the native menu.

## Quick reference

The tables show the Maxwell label and either the literal draft or the manual instruction. No menu item sends a request by itself.

### Codex

| Group | Tool | Draft or manual step |
| --- | --- | --- |
| Models & usage | Session status | `/status` |
| Models & usage | Account usage | `/usage` |
| Models & usage | Daily token activity | `/usage daily` |
| Models & usage | Weekly token activity | `/usage weekly` |
| Models & usage | Total token activity | `/usage cumulative` |
| Models & usage | Model and reasoning | `/model` |
| Models & usage | Fast mode | `/fast` |
| Models & usage | Daybreak access | Look for `/daybreak` in the slash menu on eligible accounts. |
| Sessions | Resume a chat | `/resume` |
| Sessions | Branch this chat | `/fork` |
| Sessions | Side conversation | `/side` |
| Sessions | New conversation | `/new` |
| Sessions | Name this chat | `/rename` |
| Sessions | Compact context | `/compact` |
| Sessions | Summarize progress | `/recap` |
| Sessions | Copy an answer | `/copy` |
| Sessions | Export Markdown | `/export` |
| Sessions | Memory controls | `/memories` |
| Sessions | Reusable prompts | `/presets` |
| Sessions | Archive this chat | `/archive` |
| Sessions | Edit an earlier request | Press Esc twice with an empty composer. |
| Sessions | Search prompt history | Press Ctrl+R and type a search term. |
| Sessions | Clear the view | Choose `/clear` after saving any important work. |
| Sessions | Delete a session | Check the active session. Use `/delete` manually only if you intend permanent deletion. |
| Coding | Plan before editing | `/plan` |
| Coding | Review code | `/review` |
| Coding | Inspect changes | `/diff` |
| Coding | Reference a file | `/mention` |
| Coding | Project instructions | `/init` |
| Coding | Working directory | `/pwd` |
| Coding | Change folders | `/cd` |
| Coding | Git worktrees | `/worktree` |
| Coding | Run a local command | Start a line with ! and review the command before submitting. |
| Agents | Agent command center | `/agents` |
| Agents | Subagent threads | `/subagents` |
| Agents | Persistent goal | `/goal` |
| Agents | Background terminals | `/ps` |
| Agents | Local server controls | `/daemon` |
| Agents | Steer or queue work | While Codex works, use Tab to queue the draft or Enter to steer the current turn. |
| Agents | Stop background work | Check `/ps` first. Use `/stop` manually when safe. |
| Integrations | Connected apps | `/apps` |
| Integrations | Plugin library | `/plugins` |
| Integrations | Skills library | `/skills` |
| Integrations | MCP tools | `/mcp` |
| Integrations | Lifecycle hooks | `/hooks` |
| Integrations | Editor context | `/ide` |
| Integrations | Import another assistant | `/import` |
| Integrations | Continue in ChatGPT | `/app` |
| Settings | Approval settings | `/permissions` |
| Settings | Terminal preferences | `/config` |
| Settings | Keyboard shortcuts | `/keymap` |
| Settings | Vim editing | `/vim` |
| Settings | Code colors | `/theme` |
| Settings | Customize the footer | `/statusline` |
| Settings | Terminal title | `/title` |
| Settings | Plain scrollback | `/raw` |
| Settings | Terminal layout | `/tui` |
| Settings | Experimental options | `/experimental` |
| Settings | Terminal pet | `/pets` |
| Settings | Windows sandbox setup | Use `/setup-default-sandbox` manually if needed. Windows may request elevation. |
| Settings | Pending review decision | Review the original request. Where available, `/approve` authorizes one retry. |
| Settings | Voice conversation | Choose `/voice` in the CLI only when you want to use your microphone. |
| Help | Session warnings | `/warnings` |
| Help | Configuration details | `/debug-config` |
| Help | Available commands | Type / at an empty prompt, then type a few letters to filter. |
| Help | Feedback and diagnostics | Open `/feedback` manually and review any included logs. |
| Help | Sign out | Type `/logout` only if you want to sign out of Codex. |
| Help | Exit Codex | Save your work, then use `/exit` or `/quit`. |

### Claude Code

| Group | Tool | Draft or manual step |
| --- | --- | --- |
| Models & usage | Usage and cost | `/usage` |
| Models & usage | Activity statistics | `/stats` |
| Models & usage | Context breakdown | `/context` |
| Models & usage | Account and status | `/status` |
| Models & usage | Model selection | `/model` |
| Models & usage | Reasoning effort | `/effort` |
| Models & usage | Current effort | `/effort status` |
| Models & usage | Second model advice | `/advisor` |
| Models & usage | Fast mode | `/fast` |
| Models & usage | When a limit is reached | `/rate-limit-options` |
| Models & usage | Account eligibility | `/access` |
| Models & usage | Usage credits | Open `/usage-credits` manually to review billing options. |
| Models & usage | Plan options | Type `/upgrade` to see plan options. |
| Sessions | Resume a conversation | `/resume` |
| Sessions | Branch here | `/branch` |
| Sessions | Side question | `/btw` |
| Sessions | Name the conversation | `/rename` |
| Sessions | Compact the chat | `/compact` |
| Sessions | Automatic compaction | `/autocompact` |
| Sessions | Session recap | `/recap` |
| Sessions | Copy a reply | `/copy` |
| Sessions | Export the transcript | `/export` |
| Sessions | Instructions and memory | `/memory` |
| Sessions | Focus view | `/focus` |
| Sessions | Move the session | `/cd` |
| Sessions | Add a folder | `/add-dir` |
| Sessions | Continue on desktop | `/desktop` |
| Sessions | Bring a cloud session here | `/teleport` |
| Sessions | Rewind to a checkpoint | Use `/rewind` manually and review the restore options. |
| Sessions | Start fresh | Type `/clear` after saving important work. |
| Coding | Plan a change | `/plan` |
| Coding | Working tree changes | `/diff` |
| Coding | Review the diff | `/code-review` |
| Coding | Review branch safety | `/security-review` |
| Coding | Evaluate code review | `/eval-builder` |
| Coding | Simplify changes | `/simplify` |
| Coding | Launch the project | `/run` |
| Coding | Verify behavior | `/verify` |
| Coding | Teach project launch steps | `/run-skill-generator` |
| Coding | Project guide | `/init` |
| Coding | Claude API guidance | `/claude-api` |
| Coding | Diagnose the session | `/debug` |
| Coding | Research a question | `/deep-research` |
| Coding | Cloud review | Use `/ultrareview` manually if the repository may be shared with the cloud. |
| Coding | Publish and review a branch | Check the diff and destination first. Use `/ship` manually to publish. |
| Coding | Watch CI and push fixes | Use `/autofix-pr` manually only if you intend to push changes. |
| Coding | Maintain a pull request | Review branch and PR access before using `/steward` manually. |
| Agents | Manage subagents | `/agents` |
| Agents | Reachable agents | `/list-agents` |
| Agents | Background tasks | `/tasks` |
| Agents | Delegate a subtask | `/subtask` |
| Agents | Fork in the background | `/fork` |
| Agents | Work toward a goal | `/goal` |
| Agents | Workflow progress | `/workflows` |
| Agents | Workflow reference | `/workflow-authoring` |
| Agents | Parallel changes | Review repository permissions and possible PRs before using `/batch` manually. |
| Agents | Detach a session | Use `/background` manually. Detached jobs can continue using your plan. |
| Agents | Repeat a request | Type `/loop` with an interval and a task only when you want ongoing activity. |
| Agents | Cloud schedules | Open `/schedule` manually and check recurrence and access. |
| Agents | Stop an attached job | Confirm the active job, then use `/stop` manually. |
| Integrations | MCP connections | `/mcp` |
| Integrations | Plugin manager | `/plugin` |
| Integrations | Plugin reference | `/plugin-authoring` |
| Integrations | Refresh plugins | `/reload-plugins` |
| Integrations | Skills library | `/skills` |
| Integrations | Skill costs | `/skill-doctor` |
| Integrations | Refresh skills | `/reload-skills` |
| Integrations | Inspect hooks | `/hooks` |
| Integrations | Editor connection | `/ide` |
| Integrations | Chrome settings | `/chrome` |
| Integrations | Browser task | `/claude-in-chrome` |
| Integrations | Cloud environment | `/remote-env` |
| Integrations | Artifact library | `/artifacts` |
| Integrations | Artifact runtime | `/artifact-capabilities` |
| Integrations | Diagram guidance | `/artifact-diagramming` |
| Integrations | Data visualization | `/dataviz` |
| Integrations | Presentation artifact | `/slides` |
| Integrations | Whiteboard artifact | `/whiteboard` |
| Integrations | Motion artifact | `/motion` |
| Integrations | Design artifact | `/design` |
| Integrations | Design sign-in and consent | Review `/design-login` and `/design` consent or `/design` revoke manually. |
| Integrations | Publish design system | Check what may leave the repository before using `/design-sync`. |
| Integrations | Migrate another CLI | Use `/import` with --dry-run to review the proposed migration. |
| Integrations | Remote Control | Select `/remote-control` manually only when you intend to enable remote access. |
| Integrations | Connect GitHub | Review access before using `/install-github-app` or `/web-setup`. |
| Integrations | Connect Slack | Use `/install-slack-app` manually after checking the target workspace. |
| Settings | Preferences | `/config` |
| Settings | Tool permissions | `/permissions` |
| Settings | Approval policy help | `/claude-approvals` |
| Settings | Review automatic mode | `/auto-mode-setup` |
| Settings | Color and contrast | `/theme` |
| Settings | Prompt bar color | `/color` |
| Settings | Response style | `/output-style` |
| Settings | Keyboard shortcuts | `/keybindings` |
| Settings | Scrolling speed | `/scroll-speed` |
| Settings | Terminal renderer | `/tui` |
| Settings | Privacy controls | `/privacy-settings` |
| Settings | Configure the status bar | Describe the layout after `/statusline`. Running it alone can change settings. |
| Settings | Tune permission prompts | Check what transcript history can be analyzed before using `/fewer-permission-prompts`. |
| Settings | Settings assistant | Use `/update-config` manually and verify proposed settings. |
| Settings | Authentication providers | Look for `/setup-bedrock` or `/setup-vertex` when using that provider. |
| Settings | Sandbox availability | Check `/help` for `/sandbox`. Native Windows support differs from WSL. |
| Settings | Newline shortcuts | Use Ctrl+J here. The `/terminal-setup` command is for other supported terminal hosts. |
| Settings | Voice dictation | Choose `/voice` manually to control microphone use. |
| Help | Command help | `/help` |
| Help | Setup checkup | `/doctor` |
| Help | Release notes | `/changelog` |
| Help | Interactive lessons | `/powerup` |
| Help | Mobile app | `/mobile` |
| Help | CLI sign-in | `/login` |
| Help | Sticker availability | `/stickers` |
| Help | Claude FM | Type `/radio` manually to open the stream. |
| Help | Invite passes | Look for `/passes` before choosing whether to share a pass. |
| Help | Session insights | Check which conversations may be analyzed before using `/insights`. |
| Help | Team onboarding | Use `/team-onboarding` manually only when that history can be analyzed. |
| Help | Report a problem | Use `/bug` or `/feedback` manually and review the consent screen. |
| Help | Memory troubleshooting | Use `/heapdump` manually only if support needs it. Keep snapshots private. |
| Help | Restart after update | If the footer offers it, save work and use `/restart` manually. |
| Help | Sign out | Use `/logout` manually to clear the sign-in. |
| Help | Exit Claude Code | Save your work and type `/exit` or `/quit`. |
| Sessions | Search history | Press Ctrl+R and type a phrase. |
| Sessions | Inspect the transcript | Press Ctrl+O to toggle transcript view. |
| Sessions | Set aside a draft | Press Ctrl+S to stash a draft. Press again on an empty line to restore it. |
| Sessions | Edit a long prompt | Press Ctrl+G to open the editor. |
| Sessions | Add a file or image | Type @ to find a file. On supported Windows terminals, Alt+V pastes a clipboard image. |
| Sessions | Queue instructions | Enter queues a message. Review pending items before using Ctrl+X then Ctrl+S to send now. |

### Antigravity

| Group | Tool | Draft or manual step |
| --- | --- | --- |
| Models & usage | Model quota | `/usage` |
| Models & usage | AI credits | `/credits` |
| Models & usage | Model selection | `/model` |
| Models & usage | Reasoning effort | `/effort` |
| Models & usage | Context use | `/context` |
| Sessions | Resume a conversation | `/resume` |
| Sessions | Branch the conversation | `/fork` |
| Sessions | Side question | `/btw` |
| Sessions | Name this thread | `/rename` |
| Sessions | Compact the chat | `/compact` |
| Sessions | Copy a response | `/copy` |
| Sessions | Remember corrections | `/learn` |
| Sessions | Review the transcript | Press Esc twice on an empty prompt. The view depends on the terminal mode. |
| Sessions | Rewind the session | Inspect the effects before choosing `/rewind` or `/undo` manually. |
| Sessions | New conversation | Save important work before using `/new` or `/clear` manually. |
| Coding | Plan a task | `/plan` |
| Coding | Clarify requirements | `/grill-me` |
| Coding | Search code | `/codesearch` |
| Coding | Inspect changes | `/diff` |
| Coding | Review artifacts | `/artifact` |
| Coding | Open a file | `/open` |
| Coding | Add a folder | `/add-dir` |
| Coding | Edit the request externally | Press Ctrl+G in the prompt. |
| Agents | Agent manager | `/agents` |
| Agents | Task manager | `/tasks` |
| Agents | Long-running goal | `/goal` |
| Agents | Deep reasoning | `/boost` |
| Agents | Coordinate a swarm | `/swarm` |
| Agents | Swarm board | `/swarm board` |
| Agents | Team collaboration | `/teamwork` |
| Agents | Scheduled work | Use `/schedule` manually with the timing and task. Review the schedule before approving. |
| Agents | Agent awaiting approval | Press Alt+J to jump to the next waiting agent. Review the request before deciding. |
| Agents | Tool details | Press Ctrl+O while editing a prompt. |
| Integrations | MCP servers | `/mcp` |
| Integrations | Plugin manager | `/plugin` |
| Integrations | Skills library | `/skills` |
| Integrations | Inspect hooks | `/hooks` |
| Integrations | Browser task | `/browser` |
| Integrations | Customize an agent | `/agy-customizations` |
| Integrations | Remote access | Review device access before choosing `/remote-control` manually. |
| Settings | Preferences | `/config` |
| Settings | Permission rules | `/permissions` |
| Settings | Keyboard shortcuts | `/keybindings` |
| Settings | Customize the footer | `/statusline` |
| Settings | Terminal title | `/title` |
| Settings | Execution mode | Use Shift+Tab in the prompt. Check the active mode before sending. |
| Settings | Voice and dictation | Use `/voice` manually to choose live conversation or dictation. |
| Help | Commands and shortcuts | `/help` |
| Help | Ask about Antigravity | `/antigravity-guide` |
| Help | Release notes | `/changelog` |
| Help | Feedback | Use `/feedback` manually to open the submission panel. |
| Help | Sign out | Use `/logout` manually only if you intend to disconnect the account. |
| Help | Exit the CLI | Save your work and type `/exit` or `/quit`. |

## Verification

From the Maxwell source directory, run `node --test test/native.test.cjs` for the catalog, input validation, launch settings, session isolation and local Windows pseudoconsole tests. The live pseudoconsole check uses a synthetic echo process and requires the bundled 64-bit Windows tools.

Run `electron test/native-smoke.cjs` to exercise the hidden terminal dialog, guidance, command insertion, explicit paste, output, resize and shutdown. The test blocks non-file requests and substitutes a local echo program. It does not contact an AI service or validate individual provider entitlements.
