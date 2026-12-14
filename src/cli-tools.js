'use strict';

// Interactive terminal actions only. Empty commands deliberately show instructions.
// The terminal never receives a line ending or a command at startup.
const cliTools = (() => {
  const sources = {
    codex: 'https://learn.chatgpt.com/docs/developer-commands?surface=cli',
    claude: 'https://code.claude.com/docs/en/commands',
    antigravity: 'https://antigravity.google/docs/cli/reference/'
  };
  const items = [];
  function add(id, group, rows, source = sources[id]) {
    for (const [command, title, detail, hint] of rows) {
      items.push(Object.freeze({ id, title, detail, group, command, source, ...(hint && { hint }) }));
    }
  }

  add('codex', 'Models & usage', [
    ['/status', 'Session status', 'Check the current model, working folders, context and limits.'],
    ['/usage', 'Account usage', 'Explore ChatGPT activity and any available reset credits.', 'A reset spends a credit. Choose a time range to view usage.'],
    ['/usage daily', 'Daily token activity', 'Inspect token counts by day.'],
    ['/usage weekly', 'Weekly token activity', 'Compare weeks of ChatGPT activity.'],
    ['/usage cumulative', 'Total token activity', 'Check cumulative usage reported by ChatGPT.'],
    ['/model', 'Model and reasoning', 'Pick a model and the reasoning effort for this CLI session.'],
    ['/fast', 'Fast mode', 'Switch service tiers on eligible models. Rates can change.'],
    ['', 'Daybreak access', 'Check for an account-specific model option.', 'Look for /daybreak in the slash menu on eligible accounts.']
  ]);
  add('codex', 'Sessions', [
    ['/resume', 'Resume a chat', 'Choose a saved Codex session and continue working.'],
    ['/fork', 'Branch this chat', 'Explore an alternative in a separate copy of this session.'],
    ['/side', 'Side conversation', 'Ask a question separately. Also available as /btw.'],
    ['/new', 'New conversation', 'Start with fresh context and keep the visible scrollback.'],
    ['/rename', 'Name this chat', 'Choose a recognizable name for the session picker.'],
    ['/compact', 'Compact context', 'Condense the transcript to recover room for new turns.'],
    ['/recap', 'Summarize progress', 'Ask for a recap while keeping the full active context.'],
    ['/copy', 'Copy an answer', 'Choose a response, quote or code block to copy.'],
    ['/export', 'Export Markdown', 'Save the transcript or copy it after the current turn finishes.'],
    ['/memories', 'Memory controls', 'Choose how Codex uses and records memories, where available.'],
    ['/presets', 'Reusable prompts', 'Save commands, preferred settings and recurring requests.'],
    ['/archive', 'Archive this chat', 'Move this session out of the active list.'],
    ['', 'Edit an earlier request', 'Branch the chat at a previous prompt.', 'Press Esc twice with an empty composer.'],
    ['', 'Search prompt history', 'Find a previous request and edit it.', 'Press Ctrl+R and type a search term.'],
    ['', 'Clear the view', 'Begin a new session with a blank terminal.', 'Choose /clear after saving any important work.'],
    ['', 'Delete a session', 'Permanently remove a session and its descendants.', 'Check the active session. Use /delete manually only if you intend permanent deletion.']
  ]);
  add('codex', 'Coding', [
    ['/plan', 'Plan before editing', 'Ask Codex for an implementation plan.'],
    ['/review', 'Review code', 'Choose a target for review, including uncommitted changes.'],
    ['/diff', 'Inspect changes', 'Read the working tree diff, including new files.'],
    ['/mention', 'Reference a file', 'Give Codex a project file or directory as context.', 'Add the path after the command, or use @ to search.'],
    ['/init', 'Project instructions', 'Draft an AGENTS.md guide in the current folder.'],
    ['/pwd', 'Working directory', 'Confirm the current folder. Also available as /cwd.'],
    ['/cd', 'Change folders', 'Move an idle primary chat to a different directory.', 'Add the local directory path.'],
    ['/worktree', 'Git worktrees', 'Work in a separate checkout of this repository.'],
    ['', 'Run a local command', 'Use the CLI’s shell mode within its own permission settings.', 'Start a line with ! and review the command before submitting.']
  ]);
  add('codex', 'Agents', [
    ['/agents', 'Agent command center', 'Browse active chats and switch to another agent.'],
    ['/subagents', 'Subagent threads', 'Inspect a child agent or continue its work.'],
    ['/goal', 'Persistent goal', 'Manage a long-running objective and pause or resume it.'],
    ['/ps', 'Background terminals', 'See commands still running and their recent output.'],
    ['/daemon', 'Local server controls', 'Inspect or manage the connected background server.'],
    ['', 'Steer or queue work', 'Choose whether a follow-up applies now or on the next turn.', 'While Codex works, use Tab to queue the draft or Enter to steer the current turn.'],
    ['', 'Stop background work', 'End all background terminals in this session.', 'Check /ps first. Use /stop manually when safe.']
  ]);
  add('codex', 'Integrations', [
    ['/apps', 'Connected apps', 'Find a connector and reference it in the next prompt.'],
    ['/plugins', 'Plugin library', 'Inspect tools and manage installed or suggested plugins.'],
    ['/skills', 'Skills library', 'Choose specialized instructions for a task.'],
    ['/mcp', 'MCP tools', 'Inspect tools and servers exposed through Model Context Protocol.'],
    ['/hooks', 'Lifecycle hooks', 'Inspect scripts that can run at key points in a session.'],
    ['/ide', 'Editor context', 'Include selected text and files from a connected IDE.'],
    ['/import', 'Import another assistant', 'Review migration options for Claude Code or Cursor.'],
    ['/app', 'Continue in ChatGPT', 'Move this Codex session to the desktop app on Windows.']
  ]);
  add('codex', 'Settings', [
    ['/permissions', 'Approval settings', 'Review the actions Codex can take without asking.'],
    ['/config', 'Terminal preferences', 'Find notifications, selection behavior and other settings.'],
    ['/keymap', 'Keyboard shortcuts', 'Review or remap Codex keyboard shortcuts.'],
    ['/vim', 'Vim editing', 'Switch editing modes in the prompt editor.'],
    ['/theme', 'Code colors', 'Preview syntax themes for the terminal.'],
    ['/statusline', 'Customize the footer', 'Show model, context, usage or Git status.'],
    ['/title', 'Terminal title', 'Configure title fields for supported terminal hosts.'],
    ['/raw', 'Plain scrollback', 'Simplify formatting for text selection.'],
    ['/tui', 'Terminal layout', 'Pick fullscreen or scrollback for a future launch.'],
    ['/experimental', 'Experimental options', 'Inspect optional features in the installed build.'],
    ['/pets', 'Terminal pet', 'Choose an ambient companion in supported terminals.'],
    ['', 'Windows sandbox setup', 'Review the elevated setup when Codex offers it.', 'Use /setup-default-sandbox manually if needed. Windows may request elevation.'],
    ['', 'Pending review decision', 'Inspect a denial before deciding on any retry.', 'Review the original request. Where available, /approve authorizes one retry.'],
    ['', 'Voice conversation', 'Talk to Codex on supported devices and accounts.', 'Choose /voice in the CLI only when you want to use your microphone.']
  ]);
  add('codex', 'Help', [
    ['/warnings', 'Session warnings', 'Revisit diagnostics that appeared earlier.'],
    ['/debug-config', 'Configuration details', 'Investigate which settings and policies apply.'],
    ['', 'Available commands', 'Check which commands this build and account offer.', 'Type / at an empty prompt, then type a few letters to filter.'],
    ['', 'Feedback and diagnostics', 'Choose what information to share with support.', 'Open /feedback manually and review any included logs.'],
    ['', 'Sign out', 'Remove this CLI’s saved sign-in.', 'Type /logout only if you want to sign out of Codex.'],
    ['', 'Exit Codex', 'Close this session from inside the provider.', 'Save your work, then use /exit or /quit.']
  ]);

  add('claude', 'Models & usage', [
    ['/usage', 'Usage and cost', 'Inspect plan limits, activity and session costs. Also available as /cost.'],
    ['/stats', 'Activity statistics', 'Open the statistics tab of the usage view.'],
    ['/context', 'Context breakdown', 'See which files, tools and instructions take the most space.'],
    ['/status', 'Account and status', 'Check the Claude Code version, model and connection.'],
    ['/model', 'Model selection', 'Choose a model. Claude can save this as the default for new sessions.'],
    ['/effort', 'Reasoning effort', 'Adjust how much work Claude spends on each request.'],
    ['/effort status', 'Current effort', 'Check the effective effort and any account limits.'],
    ['/advisor', 'Second model advice', 'Configure a second model for occasional guidance.'],
    ['/fast', 'Fast mode', 'Toggle faster responses on eligible accounts. Costs may change.'],
    ['/rate-limit-options', 'When a limit is reached', 'Review ways to continue after a limit blocks a request.'],
    ['/access', 'Account eligibility', 'Check which verification programs your account has joined.'],
    ['', 'Usage credits', 'Check billing controls for credits or admin requests.', 'Open /usage-credits manually to review billing options.'],
    ['', 'Plan options', 'Review a different Claude subscription in your browser.', 'Type /upgrade to see plan options.']
  ]);
  add('claude', 'Sessions', [
    ['/resume', 'Resume a conversation', 'Find a prior or background conversation. Also available as /continue.'],
    ['/branch', 'Branch here', 'Switch into a new copy of this conversation.'],
    ['/btw', 'Side question', 'Ask a question without adding it to the main history.'],
    ['/rename', 'Name the conversation', 'Supply a name or let Claude suggest one.'],
    ['/compact', 'Compact the chat', 'Make more context available. Add instructions about what to preserve.'],
    ['/autocompact', 'Automatic compaction', 'Adjust when Claude condenses a long conversation.'],
    ['/recap', 'Session recap', 'Generate a short reminder of what you were doing.'],
    ['/copy', 'Copy a reply', 'Copy the latest reply or add a number to select an earlier one.'],
    ['/export', 'Export the transcript', 'Choose a destination for a plain-text conversation.'],
    ['/memory', 'Instructions and memory', 'Review CLAUDE.md, saved memories and automatic memory.'],
    ['/focus', 'Focus view', 'Show just the latest exchange with a short tool summary.'],
    ['/cd', 'Move the session', 'Keep the conversation and change the working directory.', 'Add a local folder path.'],
    ['/add-dir', 'Add a folder', 'Allow Claude to work with another directory.', 'Add only a folder you intend to share.'],
    ['/desktop', 'Continue on desktop', 'Open this chat in Claude Code Desktop on supported plans.'],
    ['/teleport', 'Bring a cloud session here', 'Select an eligible cloud chat to continue locally.'],
    ['', 'Rewind to a checkpoint', 'Inspect previous states before restoring code or conversation.', 'Use /rewind manually and review the restore options.'],
    ['', 'Start fresh', 'Begin a new conversation and optionally name the old one.', 'Type /clear after saving important work.']
  ]);
  add('claude', 'Coding', [
    ['/plan', 'Plan a change', 'Explore a task and review the plan before implementation.'],
    ['/diff', 'Working tree changes', 'See edits made by Claude or by you.'],
    ['/code-review', 'Review the diff', 'Check current changes or a target PR, branch or path. Also /review and /ship:review.'],
    ['/security-review', 'Review branch safety', 'Run a defensive review of the current branch’s changes.'],
    ['/eval-builder', 'Evaluate code review', 'Assess review quality against past bugs in this repository.'],
    ['/simplify', 'Simplify changes', 'Ask agents to find and apply cleanup edits in changed code.'],
    ['/run', 'Launch the project', 'Run the application to inspect a change.'],
    ['/verify', 'Verify behavior', 'Build and exercise the app to check the intended result.'],
    ['/run-skill-generator', 'Teach project launch steps', 'Create project guidance for running and verifying the app.'],
    ['/init', 'Project guide', 'Create a CLAUDE.md guide for this project.'],
    ['/claude-api', 'Claude API guidance', 'Get help integrating, updating or optimizing the Claude API.'],
    ['/debug', 'Diagnose the session', 'Enable debugging and investigate CLI problems. Logs can contain private data.'],
    ['/deep-research', 'Research a question', 'Use parallel web searches and compare sources.', 'Add your research question and consider what it shares.'],
    ['', 'Cloud review', 'Review a PR or branch in a remote sandbox.', 'Use /ultrareview manually if the repository may be shared with the cloud.'],
    ['', 'Publish and review a branch', 'Commit, push and open a PR where supported.', 'Check the diff and destination first. Use /ship manually to publish.'],
    ['', 'Watch CI and push fixes', 'Run a cloud session that follows PR feedback.', 'Use /autofix-pr manually only if you intend to push changes.'],
    ['', 'Maintain a pull request', 'Monitor an open PR locally and push fixes.', 'Review branch and PR access before using /steward manually.']
  ]);
  add('claude', 'Agents', [
    ['/agents', 'Manage subagents', 'Get instructions for creating and editing agent definitions.'],
    ['/list-agents', 'Reachable agents', 'See which sessions and teammates can receive messages.'],
    ['/tasks', 'Background tasks', 'Review jobs and completed subagents. Also available as /bashes.'],
    ['/subtask', 'Delegate a subtask', 'Let a background agent work from your context and return the result.', 'Add a precise task.'],
    ['/fork', 'Fork in the background', 'Create an independent copy while you stay here.'],
    ['/goal', 'Work toward a goal', 'Set a completion condition for Claude to follow across turns.'],
    ['/workflows', 'Workflow progress', 'Monitor or pause running workflows and review completed ones.'],
    ['/workflow-authoring', 'Workflow reference', 'Load guidance for writing scripts that coordinate tasks.'],
    ['', 'Parallel changes', 'Use independent workers for a large migration or refactor.', 'Review repository permissions and possible PRs before using /batch manually.'],
    ['', 'Detach a session', 'Leave the agent running in the background.', 'Use /background manually. Detached jobs can continue using your plan.'],
    ['', 'Repeat a request', 'Run a prompt periodically during a session.', 'Type /loop with an interval and a task only when you want ongoing activity.'],
    ['', 'Cloud schedules', 'Manage scheduled tasks in a provider-hosted environment.', 'Open /schedule manually and check recurrence and access.'],
    ['', 'Stop an attached job', 'End a background session you are attached to.', 'Confirm the active job, then use /stop manually.']
  ]);
  add('claude', 'Integrations', [
    ['/mcp', 'MCP connections', 'Manage tool servers, connection state and authentication.'],
    ['/plugin', 'Plugin manager', 'Browse, install or adjust Claude Code plugins.'],
    ['/plugin-authoring', 'Plugin reference', 'Load instructions for writing Claude Code mods.'],
    ['/reload-plugins', 'Refresh plugins', 'Apply pending changes to trusted plugins.'],
    ['/skills', 'Skills library', 'Filter skills by name or source and inspect their context use.'],
    ['/skill-doctor', 'Skill costs', 'Identify skills that consume context but see little use.'],
    ['/reload-skills', 'Refresh skills', 'Rediscover skills and custom commands added during this session.'],
    ['/hooks', 'Inspect hooks', 'Review scripts configured to run at key events.'],
    ['/ide', 'Editor connection', 'Check IDE integration status or choose an editor.'],
    ['/chrome', 'Chrome settings', 'Configure the Claude browser integration.'],
    ['/claude-in-chrome', 'Browser task', 'Ask Claude to use a connected browser.', 'Describe the page and task. Review any changes before approving.'],
    ['/remote-env', 'Cloud environment', 'Select the environment to use for future cloud sessions.'],
    ['/artifacts', 'Artifact library', 'Find shared work, attach a document or open it in your browser.'],
    ['/artifact-capabilities', 'Artifact runtime', 'Inspect capabilities available to a published artifact.'],
    ['/artifact-diagramming', 'Diagram guidance', 'Load visual guidance for diagrams in artifacts.'],
    ['/dataviz', 'Data visualization', 'Get help choosing charts or designing a dashboard.'],
    ['/slides', 'Presentation artifact', 'Draft a Claude Slides presentation where available.'],
    ['/whiteboard', 'Whiteboard artifact', 'Sketch a map or process on a Claude Whiteboard.'],
    ['/motion', 'Motion artifact', 'Create an animation from a brief on supported plans.'],
    ['/design', 'Design artifact', 'Create mockups or screen flows with Claude Design.'],
    ['', 'Design sign-in and consent', 'Manage access to Claude Design.', 'Review /design-login and /design consent or /design revoke manually.'],
    ['', 'Publish design system', 'Turn React components into a hosted design system.', 'Check what may leave the repository before using /design-sync.'],
    ['', 'Migrate another CLI', 'Review settings that Claude can import from Codex, Gemini CLI or Cursor.', 'Use /import with --dry-run to review the proposed migration.'],
    ['', 'Remote Control', 'Make a local session accessible through your Claude account.', 'Select /remote-control manually only when you intend to enable remote access.'],
    ['', 'Connect GitHub', 'Set up Claude for a repository or cloud account.', 'Review access before using /install-github-app or /web-setup.'],
    ['', 'Connect Slack', 'Authorize the Claude app in a Slack workspace.', 'Use /install-slack-app manually after checking the target workspace.']
  ]);
  add('claude', 'Settings', [
    ['/config', 'Preferences', 'Change the editor mode, including Vim, and other settings.'],
    ['/permissions', 'Tool permissions', 'Check which actions ask for approval and which are blocked.'],
    ['/claude-approvals', 'Approval policy help', 'Ask for an explanation of a Claude Approvals policy.'],
    ['/auto-mode-setup', 'Review automatic mode', 'Draft a proposed environment from recent work and inspect it before saving.'],
    ['/theme', 'Color and contrast', 'Choose a theme or adjust syntax highlighting.'],
    ['/color', 'Prompt bar color', 'Give this session a distinct color.'],
    ['/output-style', 'Response style', 'Select how Claude presents replies.'],
    ['/keybindings', 'Keyboard shortcuts', 'Open the shortcut configuration file.'],
    ['/scroll-speed', 'Scrolling speed', 'Adjust mouse wheel behavior in supported fullscreen terminals.'],
    ['/tui', 'Terminal renderer', 'Inspect or change classic and fullscreen display modes.'],
    ['/privacy-settings', 'Privacy controls', 'Review available account privacy choices.'],
    ['', 'Configure the status bar', 'Change what appears beneath the prompt.', 'Describe the layout after /statusline. Running it alone can change settings.'],
    ['', 'Tune permission prompts', 'Review possible rule changes based on past tool calls.', 'Check what transcript history can be analyzed before using /fewer-permission-prompts.'],
    ['', 'Settings assistant', 'Ask Claude to change configuration files.', 'Use /update-config manually and verify proposed settings.'],
    ['', 'Authentication providers', 'Configure a managed provider where supported.', 'Look for /setup-bedrock or /setup-vertex when using that provider.'],
    ['', 'Sandbox availability', 'Check platform support before relying on command isolation.', 'Check /help for /sandbox. Native Windows support differs from WSL.'],
    ['', 'Newline shortcuts', 'Start a new line without submitting a request.', 'Use Ctrl+J here. The /terminal-setup command is for other supported terminal hosts.'],
    ['', 'Voice dictation', 'Dictate requests on supported accounts and devices.', 'Choose /voice manually to control microphone use.']
  ]);
  add('claude', 'Help', [
    ['/help', 'Command help', 'Check what the installed CLI supports.'],
    ['/doctor', 'Setup checkup', 'Investigate installation, configuration and extension issues.'],
    ['/changelog', 'Release notes', 'Browse and search changes in Claude Code.'],
    ['/powerup', 'Interactive lessons', 'Discover features through short guided examples.'],
    ['/mobile', 'Mobile app', 'Display a QR code for the Claude app.'],
    ['/login', 'CLI sign-in', 'Open Claude’s own authentication flow.'],
    ['/stickers', 'Sticker availability', 'Check whether Claude Code stickers are available.'],
    ['', 'Claude FM', 'Listen to background music through your browser.', 'Type /radio manually to open the stream.'],
    ['', 'Invite passes', 'Check whether the current plan offers trial passes.', 'Look for /passes before choosing whether to share a pass.'],
    ['', 'Session insights', 'Generate a report using recent local Claude history.', 'Check which conversations may be analyzed before using /insights.'],
    ['', 'Team onboarding', 'Create a guide based on recent Claude Code sessions and tool use.', 'Use /team-onboarding manually only when that history can be analyzed.'],
    ['', 'Report a problem', 'Choose whether to share diagnostics or conversation history.', 'Use /bug or /feedback manually and review the consent screen.'],
    ['', 'Memory troubleshooting', 'Write a memory snapshot that can contain sensitive data.', 'Use /heapdump manually only if support needs it. Keep snapshots private.'],
    ['', 'Restart after update', 'Resume this conversation after a supported update.', 'If the footer offers it, save work and use /restart manually.'],
    ['', 'Sign out', 'End the current Claude account session.', 'Use /logout manually to clear the sign-in.'],
    ['', 'Exit Claude Code', 'Close the foreground session or detach from a background job.', 'Save your work and type /exit or /quit.']
  ]);
  add('claude', 'Sessions', [
    ['', 'Search history', 'Find and reuse earlier requests.', 'Press Ctrl+R and type a phrase.'],
    ['', 'Inspect the transcript', 'Review detailed tool output for this session.', 'Press Ctrl+O to toggle transcript view.'],
    ['', 'Set aside a draft', 'Temporarily store the text you are editing.', 'Press Ctrl+S to stash a draft. Press again on an empty line to restore it.'],
    ['', 'Edit a long prompt', 'Compose a request in your configured text editor.', 'Press Ctrl+G to open the editor.'],
    ['', 'Add a file or image', 'Refer to local files or bring in an image.', 'Type @ to find a file. On supported Windows terminals, Alt+V pastes a clipboard image.'],
    ['', 'Queue instructions', 'Add a follow-up while Claude is working.', 'Enter queues a message. Review pending items before using Ctrl+X then Ctrl+S to send now.']
  ], 'https://code.claude.com/docs/en/interactive-mode');

  add('antigravity', 'Models & usage', [
    ['/usage', 'Model quota', 'Check remaining model allowances and resets. Also available as /quota.'],
    ['/credits', 'AI credits', 'Inspect the current balance. Review any purchase separately.'],
    ['/model', 'Model selection', 'Choose a model or configure supported Orchestrator roles.'],
    ['/effort', 'Reasoning effort', 'Inspect the available thinking levels for adjustable models.'],
    ['/context', 'Context use', 'Visualize how much space this conversation takes.']
  ]);
  add('antigravity', 'Sessions', [
    ['/resume', 'Resume a conversation', 'Pick a saved conversation. Also available as /switch or /conversation.'],
    ['/fork', 'Branch the conversation', 'Continue from this point in another thread. Also /branch.'],
    ['/btw', 'Side question', 'Ask a short question alongside the current task.', 'Add your question.'],
    ['/rename', 'Name this thread', 'Give this session a recognizable name.', 'Add a name after the command.'],
    ['/compact', 'Compact the chat', 'Summarize history to free up context. Add any focus instructions.'],
    ['/copy', 'Copy a response', 'Copy the latest answer or an earlier reply. Add btw for a side answer.'],
    ['/learn', 'Remember corrections', 'Capture useful guidance from this session for future work.'],
    ['', 'Review the transcript', 'Revisit earlier messages while the agent is idle.', 'Press Esc twice on an empty prompt. The view depends on the terminal mode.'],
    ['', 'Rewind the session', 'Review options for returning to an earlier point.', 'Inspect the effects before choosing /rewind or /undo manually.'],
    ['', 'New conversation', 'Clear the current view and start with fresh context.', 'Save important work before using /new or /clear manually.']
  ]);
  add('antigravity', 'Coding', [
    ['/plan', 'Plan a task', 'Investigate requirements before making changes.'],
    ['/grill-me', 'Clarify requirements', 'Have the agent interview you about a task or design.'],
    ['/codesearch', 'Search code', 'Search indexed code where available. Also /cs or /search.', 'Add your search query.'],
    ['/diff', 'Inspect changes', 'Explore file changes in the interactive diff viewer.'],
    ['/artifact', 'Review artifacts', 'Inspect work products in Antigravity’s review panel.'],
    ['/open', 'Open a file', 'Open a project path in your configured editor.', 'Add the file path.'],
    ['/add-dir', 'Add a folder', 'Grant the session access to an additional project directory.', 'Add only a folder you intend to share.'],
    ['', 'Edit the request externally', 'Work on a long request in your preferred editor.', 'Press Ctrl+G in the prompt.']
  ]);
  add('antigravity', 'Agents', [
    ['/agents', 'Agent manager', 'Inspect active agents and manage their work.'],
    ['/tasks', 'Task manager', 'Check and manage background work.'],
    ['/goal', 'Long-running goal', 'Set a target for autonomous work.', 'Add a specific objective and completion condition.'],
    ['/boost', 'Deep reasoning', 'Use several agents to tackle a demanding question.', 'Add a task. Parallel work can consume more quota.'],
    ['/swarm', 'Coordinate a swarm', 'Give a team of workers a shared project.', 'Add a task and review the scope before submitting.'],
    ['/swarm board', 'Swarm board', 'Monitor progress across active workers.'],
    ['/teamwork', 'Team collaboration', 'Start a collaborative agent task.', 'Describe the result you want the team to produce.'],
    ['', 'Scheduled work', 'Request a one-time or recurring task.', 'Use /schedule manually with the timing and task. Review the schedule before approving.'],
    ['', 'Agent awaiting approval', 'Inspect a worker that needs a decision.', 'Press Alt+J to jump to the next waiting agent. Review the request before deciding.'],
    ['', 'Tool details', 'Show or hide the details of agent actions.', 'Press Ctrl+O while editing a prompt.']
  ]);
  add('antigravity', 'Integrations', [
    ['/mcp', 'MCP servers', 'Review connections to external tools.'],
    ['/plugin', 'Plugin manager', 'Browse or manage extensions. Also /plugins.'],
    ['/skills', 'Skills library', 'Inspect available local and global skills.'],
    ['/hooks', 'Inspect hooks', 'Review configured scripts used during tasks.'],
    ['/browser', 'Browser task', 'Ask the agent to work with a browser.', 'Add the task and permitted scope. Review proposed actions.'],
    ['/agy-customizations', 'Customize an agent', 'Get help with workflows, skills and other custom instructions.'],
    ['', 'Remote access', 'Make this session available remotely on supported accounts.', 'Review device access before choosing /remote-control manually.']
  ]);
  add('antigravity', 'Settings', [
    ['/config', 'Preferences', 'Inspect current configuration. Also /settings.'],
    ['/permissions', 'Permission rules', 'Review the rules for files, commands and external tools.'],
    ['/keybindings', 'Keyboard shortcuts', 'Inspect or change key assignments.'],
    ['/statusline', 'Customize the footer', 'Choose the information shown beneath the prompt.'],
    ['/title', 'Terminal title', 'Set title behavior where the host supports it.'],
    ['', 'Execution mode', 'Switch between review, edits, planning and supported automatic modes.', 'Use Shift+Tab in the prompt. Check the active mode before sending.'],
    ['', 'Voice and dictation', 'Talk with the agent or dictate a prompt.', 'Use /voice manually to choose live conversation or dictation.']
  ]);
  add('antigravity', 'Help', [
    ['/help', 'Commands and shortcuts', 'Check the controls available in this installation.'],
    ['/antigravity-guide', 'Ask about Antigravity', 'Get product guidance for a specific question.'],
    ['/changelog', 'Release notes', 'Explore changes in the CLI.'],
    ['', 'Feedback', 'Review what the provider will receive.', 'Use /feedback manually to open the submission panel.'],
    ['', 'Sign out', 'Clear the saved Antigravity sign-in.', 'Use /logout manually only if you intend to disconnect the account.'],
    ['', 'Exit the CLI', 'End this foreground conversation.', 'Save your work and type /exit or /quit.']
  ]);
  return items;
})();
