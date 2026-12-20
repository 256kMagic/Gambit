'use strict';

// Read by the classic renderer script and independently by the trusted host.
// A route is a symbolic key into sites.cjs, never a user-provided URL.
const webGuides = {
  chatgpt: 'https://help.openai.com/en/articles/',
  claude: 'https://support.claude.com/en/articles/',
  antigravity: 'https://antigravity.google/docs/',
  flow: 'https://support.google.com/flow/answer/',
  gemini: 'https://support.google.com/gemini/answer/',
  notebook: 'https://support.google.com/gemininotebook/answer/',
  nyquest: 'https://app.nyquest.ai/help/'
};
const webTools = [
  {
    id: 'chatgpt', group: 'Chat', route: '', title: 'Chat and model picker',
    detail: 'Start a chat and choose the model or thinking level your plan offers.',
    hint: 'Choose Chat, then open the model menu near the prompt. Available controls depend on the model.',
    source: webGuides.chatgpt + '20001275-chatgpt-work-and-codex'
  },
  {
    id: 'chatgpt', group: 'Research', route: '', title: 'Web search',
    detail: 'Get a quick answer with links to current sources.',
    hint: 'Choose Web search in the tools menu or ask ChatGPT to search the web and cite sources.',
    source: webGuides.chatgpt + '9237897-searching-the-web-with-chatgpt'
  },
  {
    id: 'chatgpt', group: 'Research', route: '', title: 'Deep research',
    detail: 'Compare multiple sources and build a report with citations.',
    hint: 'Type /Deepresearch or choose + → Deep research. Select sources and review the plan before starting.',
    source: webGuides.chatgpt + '10500283-deep-research-in-chatgpt'
  },
  {
    id: 'chatgpt', group: 'Research', route: 'study', title: 'Study mode',
    detail: 'Work through a concept step by step with questions and feedback.',
    hint: 'Start in Chat outside a project. Choose Study and learn and describe your level.',
    source: webGuides.chatgpt + '11780217-using-study-mode-in-chatgpt'
  },
  {
    id: 'chatgpt', group: 'Create', route: 'images', title: 'Images',
    detail: 'Generate pictures, revisit previous creations or edit part of an image.',
    hint: 'Describe a new image or open an existing one and use Comment to mark the change. Use a browser to download files.',
    source: webGuides.chatgpt + '11084440-images-in-chatgpt'
  },
  {
    id: 'chatgpt', group: 'Create', route: '', title: 'Canvas and inline editing',
    detail: 'Revise writing or code in editable blocks. Canvas is a legacy option on supported older models.',
    hint: 'Ask for an editable draft or code block. If your model still offers Canvas, ask it to open a canvas.',
    source: webGuides.chatgpt + '9624314-model-release-notes'
  },
  {
    id: 'chatgpt', group: 'Analysis', route: '', title: 'File and data analysis',
    detail: 'Inspect a spreadsheet, summarize a PDF or chart trends in a dataset.',
    hint: 'In Chat, use + to attach the file and ask for the calculation or chart. Attachments in Nyquest Maxwell stay separate.',
    source: webGuides.chatgpt + '9260256-chatgpt-capabilities-overview'
  },
  {
    id: 'chatgpt', group: 'Organize', route: '', title: 'Projects',
    detail: 'Keep related chats, sources and instructions together.',
    hint: 'Use + beside Projects in the sidebar. In a project, open the menu → Project settings to edit instructions.',
    source: webGuides.chatgpt + '10169521-projects-in-chatgpt'
  },
  {
    id: 'chatgpt', group: 'Organize', route: 'library', title: 'File library',
    detail: 'Find a file previously uploaded or created in ChatGPT.',
    hint: 'Look under Library in the sidebar. Some workspaces show saved items in Space instead.',
    source: webGuides.chatgpt + '20001052-using-library-to-manage-files-in-chatgpt'
  },
  {
    id: 'chatgpt', group: 'Organize', route: '', title: 'Space and pages',
    detail: 'Collect work and make pages available to others in an eligible workspace.',
    hint: 'Open Space → Your items or ask ChatGPT to create a page in a named space. Check sharing before adding private content.',
    source: webGuides.chatgpt + '20001549-getting-started-with-space-in-chatgpt'
  },
  {
    id: 'chatgpt', group: 'Automation', route: '', title: 'Work and agent mode',
    detail: 'Delegate a multi-step task that uses a cloud computer or browser.',
    hint: 'Choose Work, describe the outcome and review requests for approval. Cloud tasks require plan access.',
    source: webGuides.chatgpt + '20001275-chatgpt-work-and-codex'
  },
  {
    id: 'chatgpt', group: 'Create', route: '', title: 'Documents, spreadsheets and slides',
    detail: 'Create or revise a document, workbook or presentation in Work.',
    hint: 'Choose Work, attach the source and request the file format you need. Use Open in browser for downloads.',
    source: webGuides.chatgpt + '20001278-creating-and-editing-documents-spreadsheets-and-presentations-with-chatgpt-work'
  },
  {
    id: 'chatgpt', group: 'Automation', route: '', title: 'Scheduled tasks',
    detail: 'Set up a recurring brief, a check-in or a one-time reminder.',
    hint: 'Open Scheduled → New task. Check the time zone, schedule and notification settings in ChatGPT.',
    source: webGuides.chatgpt + '10291617-scheduled-tasks-in-chatgpt'
  },
  {
    id: 'chatgpt', group: 'Automation', route: '', title: 'Event-triggered tasks',
    detail: 'Run Work when a connected app reports an event such as a new GitHub pull request.',
    hint: 'Ask Work to monitor a supported app. Review Trigger, Condition and Prompt under Scheduled. Plan and administrator restrictions apply.',
    source: webGuides.chatgpt + '20001275-chatgpt-work-and-codex'
  },
  {
    id: 'chatgpt', group: 'Customize', route: 'plugins', title: 'Plugins',
    detail: 'Find reusable instructions, tools and connected services for your workspace.',
    hint: 'Browse Plugins and review what each plugin can access before adding it. Workspace policies apply.',
    source: webGuides.chatgpt + '20001256-plugins-in-chatgpt'
  },
  {
    id: 'chatgpt', group: 'Customize', route: 'plugins', title: 'Connected apps',
    detail: 'Connect an external service and reference it in an eligible chat.',
    hint: 'In Settings → Plugins, select the app and choose Connect. Use @ to mention it. Sign-in may need a browser.',
    source: webGuides.chatgpt + '11487775-apps-in-chatgpt'
  },
  {
    id: 'chatgpt', group: 'Customize', route: 'gpts', title: 'Custom GPTs (legacy)',
    detail: 'Retired December 11, 2026 for standard accounts. The GPT directory is for deferred workspaces only.',
    hint: 'Retirement for FedRAMP and approved Enterprise deferrals is February 28, 2027. For new workflows, open Plugins.',
    source: webGuides.chatgpt + '8554407-gpts-in-chatgpt'
  },
  {
    id: 'chatgpt', group: 'Code', route: 'codex', title: 'Codex cloud',
    detail: 'Delegate coding tasks to a hosted environment and review proposed changes.',
    hint: 'In Codex, choose the cloud environment and repository. Connect the repository first if prompted. Local files stay on this PC.',
    source: webGuides.chatgpt + '20001545-using-codex-cloud'
  },
  {
    id: 'chatgpt', group: 'Chat', route: '', title: 'Voice',
    detail: 'Speak with ChatGPT and hear the response. A browser with microphone permission is required here.',
    hint: 'Choose Open in browser, then select the voice icon in Chat. Nyquest Maxwell blocks microphone requests in its website panels.',
    source: webGuides.chatgpt + '20001274-chatgpt-voice'
  },
  {
    id: 'chatgpt', group: 'Account', route: '', title: 'Memory and personalization',
    detail: 'Review what ChatGPT remembers between conversations.',
    hint: 'Open Settings → Personalization → Memory. This setting applies to your ChatGPT account only.',
    source: webGuides.chatgpt + '8590148-memory-in-chatgpt'
  },
  {
    id: 'chatgpt', group: 'Account', route: '', title: 'Temporary Chat',
    detail: 'Start a conversation that stays out of your ChatGPT history.',
    hint: 'Open a new chat and select Temporary. Any text you separately save in Nyquest Maxwell remains in the local conversation.',
    source: webGuides.chatgpt + '8914046-temporary-chat-in-chatgpt'
  },
  {
    id: 'chatgpt', group: 'Account', route: '', title: 'Work and Codex usage',
    detail: 'Check remaining usage for your plan and when limits reset.',
    hint: 'Open Settings → Usage. Account allowances and Nyquest Maxwell’s local usage warnings are separate.',
    source: webGuides.chatgpt + '20001516-managing-usage-with-gpt-6-astra-in-work-and-codex'
  },
  {
    id: 'chatgpt', group: 'Desktop', route: 'desktop', standalone: true, title: 'Work with local apps',
    detail: 'Use the ChatGPT Windows app for Work features that need access to this computer.',
    hint: 'Choose Work in the desktop app. Review file access and action requests there. Availability depends on your plan.',
    source: webGuides.chatgpt + '20001275-chatgpt-work-and-codex'
  },

  {
    id: 'claude', group: 'Chat', route: '', title: 'Chat and Library',
    detail: 'Start a conversation or return to recent and pinned items in Claude.',
    hint: 'Open Home → New chat. Browse Library to find past work or organize it into sections.',
    source: webGuides.claude + '18694317-get-started-with-the-new-look-in-claude'
  },
  {
    id: 'claude', group: 'Research', route: '', title: 'Web search and extended thinking',
    detail: 'Choose current web sources or give Claude more time to reason.',
    hint: 'Open + to check Web search. Use the model menu for available thinking controls.',
    source: webGuides.claude + '11095361-when-should-i-use-web-search-extended-thinking-and-research'
  },
  {
    id: 'claude', group: 'Research', route: '', title: 'Research',
    detail: 'Explore a question across many sources and receive a cited report.',
    hint: 'Enable Web search, then choose + → Research. A supported paid plan is required.',
    source: webGuides.claude + '11088861-use-research-on-claude'
  },
  {
    id: 'claude', group: 'Automation', route: '', title: 'Cowork',
    detail: 'Delegate work to Claude in the cloud and return to the results later.',
    hint: 'In Home, choose Cowork by the composer or describe the desired result in the unified interface. Paid plan and workspace access apply.',
    source: webGuides.claude + '15520349-use-claude-cowork-on-web-desktop-and-mobile'
  },
  {
    id: 'claude', group: 'Automation', route: 'scheduled', title: 'Scheduled Cowork tasks',
    detail: 'Run a cloud task on a recurring schedule with an eligible paid plan.',
    hint: 'Choose New task. Set the timing, instructions and required connections, then review the schedule.',
    source: webGuides.claude + '13854387-schedule-recurring-tasks-in-claude-cowork'
  },
  {
    id: 'claude', group: 'Automation', route: '', title: 'Cowork browser',
    detail: 'Ask Cowork to use the built-in browser on a connected desktop.',
    hint: 'Keep Claude Desktop open and online. Ask Cowork to browse a site and handle any sign-in or access requests in Claude.',
    source: webGuides.claude + '16607400-use-the-built-in-browser-in-claude-cowork'
  },
  {
    id: 'claude', group: 'Automation', route: '', title: 'Cowork computer use',
    detail: 'Direct Claude to work with apps on a paired computer when your plan allows it.',
    hint: 'In Claude Desktop, open Settings → Capabilities → Computer use or System → This computer. Keep the computer online and review permissions.',
    source: webGuides.claude + '14128542-let-claude-use-your-computer-in-cowork'
  },
  {
    id: 'claude', group: 'Code', route: 'code', title: 'Claude Code on the web',
    detail: 'Run coding sessions against a connected GitHub repository in the cloud.',
    hint: 'Connect GitHub, choose a repository and environment, then describe the change. Review the diff before merging.',
    source: 'https://code.claude.com/docs/en/claude-code-on-the-web'
  },
  {
    id: 'claude', group: 'Create', route: 'artifacts', title: 'Artifacts',
    detail: 'Build an interactive tool, dashboard or reusable document alongside a chat.',
    hint: 'Choose a format in Output or Library → New. Try a browser for blocked previews. Live artifacts made before August 19, 2026 require Claude Desktop.',
    source: webGuides.claude + '17153992-what-are-artifacts-and-how-do-i-use-them'
  },
  {
    id: 'claude', group: 'Create', route: 'artifacts', title: 'Slides, sheets and whiteboards',
    detail: 'Turn source material into a presentation, data sheet or visual plan.',
    hint: 'Choose the desired format from Output or Library → New. Formats vary by plan. Download finished work from your browser.',
    source: webGuides.claude + '17153992-what-are-artifacts-and-how-do-i-use-them'
  },
  {
    id: 'claude', group: 'Organize', route: 'projects', title: 'Projects',
    detail: 'Give related conversations a common set of files and instructions.',
    hint: 'Open Projects, select or create a project, then add knowledge and project instructions.',
    source: webGuides.claude + '9519177-how-can-i-create-and-manage-projects'
  },
  {
    id: 'claude', group: 'Customize', route: 'customize', title: 'Plugins',
    detail: 'Browse packaged workflows for Claude and Cowork.',
    hint: 'Choose Plugins → Discover. Review included skills and connectors before installing.',
    source: webGuides.claude + '14328846-browse-skills-connectors-and-plugins-in-one-directory'
  },
  {
    id: 'claude', group: 'Customize', route: 'skills', title: 'Skills',
    detail: 'Add reusable instructions and resources for recurring work.',
    hint: 'In Customize → Skills, choose + → Browse skills. Review the skill before enabling it.',
    source: webGuides.claude + '14328846-browse-skills-connectors-and-plugins-in-one-directory'
  },
  {
    id: 'claude', group: 'Customize', route: 'directory', title: 'Web connectors',
    detail: 'Connect Claude to hosted services through the connector directory.',
    hint: 'Choose a service and review its permissions. Sign-in popups can require Open in browser.',
    source: webGuides.claude + '11725091-when-to-use-desktop-and-web-connectors'
  },
  {
    id: 'claude', group: 'Account', route: '', title: 'Memory and chat search',
    detail: 'Choose whether Claude can refer to earlier conversations.',
    hint: 'Open Settings → Your Claude → Search and reference chats. Claude can only recall information available to its account.',
    source: webGuides.claude + '11817273-use-claude-s-chat-search-and-memory-to-build-on-previous-context'
  },
  {
    id: 'claude', group: 'Account', route: 'usage', title: 'Usage and limits',
    detail: 'Inspect current session and weekly limits reported by Claude.',
    hint: 'Check Settings → Usage for account-specific limits and reset times. Limits vary by plan.',
    source: webGuides.claude + '11647753-how-do-usage-and-length-limits-work'
  },
  {
    id: 'claude', group: 'Desktop', route: 'desktop', standalone: true, title: 'Cowork local folder projects',
    detail: 'Start a Cowork session in a project tied to a folder on this PC.',
    hint: 'Open the folder project in Claude Desktop and start Cowork. Cloud sessions can receive copies of files they need while the app is connected.',
    source: webGuides.claude + '15520349-use-claude-cowork-on-web-desktop-and-mobile'
  },
  {
    id: 'claude', group: 'Desktop', route: 'desktop', standalone: true, title: 'Desktop extensions',
    detail: 'Set up local MCP connections to files, apps and services on this PC.',
    hint: 'In Claude Desktop, open Settings → Extensions. Review permissions and only install extensions you trust.',
    source: webGuides.claude + '11725091-when-to-use-desktop-and-web-connectors'
  },
  {
    id: 'claude', group: 'Desktop', route: 'desktop', standalone: true, title: 'Claude Code desktop editor',
    detail: 'Use Claude Desktop’s Code view with a local folder and review changes on this PC.',
    hint: 'Choose Code, select a local project and review permission settings before starting a session.',
    source: 'https://code.claude.com/docs/en/desktop'
  },

  {
    id: 'antigravity', group: 'Code', route: '', title: 'Remote Agents',
    detail: 'Start a cloud coding session that keeps working in the background.',
    hint: 'Open the instance switcher → Remote Conversations. Web access is rolling out to eligible personal Google AI Pro and Ultra accounts.',
    source: webGuides.antigravity + 'getting-started/?tab=web'
  },
  {
    id: 'antigravity', group: 'Organize', route: '', title: 'Projects and resources',
    detail: 'Add a GitHub repository, Drive resource or uploaded file to a cloud project.',
    hint: 'Open the project selector → New Project → + Add Resource. Review access before connecting an account.',
    source: webGuides.antigravity + 'remote-agents/'
  },
  {
    id: 'antigravity', group: 'Code', route: '', title: 'Environment setup',
    detail: 'Prepare project dependencies for future remote coding sessions.',
    hint: 'In a remote project conversation, enter /env-setup. Review the proposed setup script before saving it.',
    source: webGuides.antigravity + 'remote-agents/'
  },
  {
    id: 'antigravity', group: 'Customize', route: '', title: 'Model and permissions',
    detail: 'Pick a model and control which agent actions need review.',
    hint: 'Check Settings → Permissions before starting. Remote agents can run commands automatically. Choose Request Review for sensitive actions.',
    source: webGuides.antigravity + 'remote-agents/'
  },
  {
    id: 'antigravity', group: 'Code', route: '', title: 'Review changes',
    detail: 'Inspect the proposed Git changes and browse files in the remote workspace.',
    hint: 'Open a remote conversation. On the right, open Overview → Review for changes or Files for individual files.',
    source: webGuides.antigravity + 'remote-agents/'
  },
  {
    id: 'antigravity', group: 'Code', route: '', title: 'Cloud terminal',
    detail: 'Inspect the environment or run commands inside a remote agent workspace.',
    hint: 'In a remote conversation, choose Terminal on the right. Commands run in Google’s remote environment.',
    source: webGuides.antigravity + 'remote-agents/'
  },
  {
    id: 'antigravity', group: 'Code', route: '', title: 'Browser and app preview',
    detail: 'Check a running web app or follow the agent’s remote browser activity.',
    hint: 'In the remote conversation, open its preview or browser from the right panel. Use Open in browser if the preview frame is blocked.',
    source: webGuides.antigravity + 'remote-agents/'
  },
  {
    id: 'antigravity', group: 'Customize', route: '', title: 'Plugin marketplace',
    detail: 'Browse plugins such as Google Workspace and manage installed tools.',
    hint: 'Choose Customizations → Marketplace. Check Installed to review enabled plugins.',
    source: webGuides.antigravity + 'overview/'
  },
  {
    id: 'antigravity', group: 'Customize', route: '', title: 'Remote skills and rules',
    detail: 'Reuse repository instructions and personal skills across cloud sessions.',
    hint: 'Open Customizations → Skills → Add Skill and choose a reviewed folder containing SKILL.md. Connected repositories can supply AGENTS.md rules.',
    source: webGuides.antigravity + 'remote-agents/'
  },
  {
    id: 'antigravity', group: 'Automation', route: '', title: 'Swarm',
    detail: 'Split a task among coordinated agents working in the same cloud environment.',
    hint: 'In a remote conversation, type /swarm and describe the goal. Check permissions and available quota before starting parallel work.',
    source: webGuides.antigravity + 'remote-agents/'
  },
  {
    id: 'antigravity', group: 'Automation', route: '', title: 'Automations',
    detail: 'Schedule repeat work for an eligible agent project.',
    hint: 'Open Automations in the sidebar. Choose the project and check the schedule and permitted actions before enabling.',
    source: webGuides.antigravity + 'overview/'
  },
  {
    id: 'antigravity', group: 'Code', route: '', title: 'Remote control',
    detail: 'Resume work on an authorized Antigravity desktop or CLI host.',
    hint: 'Set up remote control on the host first. In the instance switcher, select the online host. Nyquest Maxwell does not pair devices.',
    source: webGuides.antigravity + 'remote-control/'
  },
  {
    id: 'antigravity', group: 'Account', route: '', title: 'Quota and AI credit overages',
    detail: 'Check baseline model usage and whether extra work can spend purchased credits.',
    hint: 'Open Settings to review quotas. On supported paid plans, set AI Credit Overages to “Never” to prevent automatic use of extra credits.',
    source: webGuides.antigravity + 'plans/'
  },
  {
    id: 'antigravity', group: 'Desktop', route: 'desktop', standalone: true, title: 'Local IDE and editor',
    detail: 'Use the installed Antigravity IDE to edit a project on this computer.',
    hint: 'Open a local folder in the IDE. Review agent permissions and changes in that workspace.',
    source: webGuides.antigravity + 'getting-started/?tab=ide'
  },

  {
    id: 'nyquest', group: 'Chat', route: 'chat', title: 'Chat and Auto routing',
    detail: 'Select a specific model or let Auto route the next request.',
    hint: 'Open the model picker in the chat header. Check the tier and rate before sending.',
    source: webGuides.nyquest + 'chat-basics/auto-router-and-tiers'
  },
  {
    id: 'nyquest', group: 'Analysis', route: 'chat', title: 'Multi-model Splicer',
    detail: 'Compare text responses from several models and synthesize an answer on Pro.',
    hint: 'Open Splicer from the right navigation menu. Select at least two models and check their costs before running.',
    source: webGuides.nyquest + 'chat-basics/multi-model-splicer'
  },
  {
    id: 'nyquest', group: 'Automation', route: 'chat', title: 'Agent mode',
    detail: 'Give a goal to an agent and follow the run in its timeline.',
    hint: 'Open Agents from the right navigation menu. Describe your goal and review the available tools before starting.',
    source: 'https://docs.nyquest.ai/agent-mode/quick-start'
  },
  {
    id: 'nyquest', group: 'Analysis', route: 'chat', title: 'TokenLens',
    detail: 'Estimate context use and cost while drafting a message.',
    hint: 'Type a prompt and open the token count in the header. Choose Optimize to review a shorter version before sending.',
    source: webGuides.nyquest + 'chat-basics/tokenlens'
  },
  {
    id: 'nyquest', group: 'Organize', route: 'chat', title: 'Projects and history',
    detail: 'Organize conversations in a Nyquest project or find a past chat.',
    hint: 'Open History → Projects to select or create a project. Select a conversation in History to continue it.',
    source: webGuides.nyquest + 'projects/creating-a-project'
  },
  {
    id: 'nyquest', group: 'Organize', route: 'vault', title: 'Artifact vault',
    detail: 'Find and reuse saved artifacts in Nyquest conversations.',
    hint: 'Open Vault, find the saved item and review its contents before using it in a chat.',
    source: webGuides.nyquest + 'artifacts/vault-overview'
  },
  {
    id: 'nyquest', group: 'Create', route: 'images', title: 'Image studio',
    detail: 'Generate images from a description with a selected image model.',
    hint: 'Select a provider, enter the prompt and check generation costs. Use a browser to download the result.',
    source: webGuides.nyquest + 'workspace/media-studio'
  },
  {
    id: 'nyquest', group: 'Create', route: 'audio', title: 'Audio studio',
    detail: 'Turn text into speech with available voices and audio providers.',
    hint: 'Select a voice and enter the script. Check prices first, as voice previews may also incur charges.',
    source: webGuides.nyquest + 'workspace/media-studio'
  },
  {
    id: 'nyquest', group: 'Create', route: 'music', title: 'Music studio',
    detail: 'Generate an instrumental track when a music provider is available.',
    hint: 'Describe the style, instruments and mood. Review provider availability and pricing before generating.',
    source: webGuides.nyquest + 'workspace/media-studio'
  },
  {
    id: 'nyquest', group: 'Create', route: 'video', title: 'Video studio',
    detail: 'Submit a video generation job and return to check progress.',
    hint: 'Choose an available model, review the cost and start the job. Use Open in browser for downloads.',
    source: webGuides.nyquest + 'workspace/media-studio'
  },
  {
    id: 'nyquest', group: 'Account', route: 'usage', title: 'Usage and wallet',
    detail: 'Review Nyquest consumption and available funds.',
    hint: 'Check Usage in the account dashboard. Activity across the Nyquest account can differ from Nyquest Maxwell’s local records.',
    source: webGuides.nyquest + 'account-billing/wallet-and-funds'
  },
  {
    id: 'nyquest', group: 'Account', route: 'savings', title: 'Savings',
    detail: 'Review the savings Nyquest reports for prompt compression.',
    hint: 'Open the savings dashboard and compare its estimates with your account usage.',
    source: webGuides.nyquest + 'chat-basics/tokenlens'
  },
  {
    id: 'nyquest', group: 'Account', route: 'providers', title: 'Provider keys (BYOK)',
    detail: 'Manage your own provider connections inside Nyquest.',
    hint: 'Choose More → Providers, then connect and activate the service in Nyquest. Nyquest Maxwell’s saved API keys stay separate.',
    source: webGuides.nyquest + 'chat-basics/byok-setup'
  },
  {
    id: 'nyquest', group: 'Account', route: 'keys', title: 'Personal API keys',
    detail: 'Create or revoke a Nyquest key for API clients.',
    hint: 'Choose More → API Keys. Save a new key in Connections if needed. Never paste keys into a conversation or handoff.',
    source: 'https://docs.nyquest.ai/developer-api/personal-api-keys'
  },
  {
    id: 'nyquest', group: 'Customize', route: 'settings', title: 'Settings and appearance',
    detail: 'Change the interface layout and theme in Nyquest.',
    hint: 'Open Settings and choose the desired chassis. This changes only the Nyquest interface.',
    source: webGuides.nyquest + 'workspace/switching-chassis'
  },
  {
    id: 'nyquest', group: 'Chat', route: 'help', title: 'Help and slash commands',
    detail: 'Find Nyquest shortcuts and instructions in the provider’s own help center.',
    hint: 'Browse Chat basics → Slash commands or type /help in a Nyquest chat.',
    source: webGuides.nyquest + 'chat-basics/slash-commands'
  },
  {
    id: 'google', group: 'Images', route: 'images', title: 'Gemini · Nano Banana',
    detail: 'Create an image from a description or blend several visual references.',
    hint: 'Choose Images in the Gemini sidebar if needed. Add your reference files and describe the subject, lighting, layout and aspect ratio.',
    source: webGuides.gemini + '14286560?hl=en'
  },
  {
    id: 'google', group: 'Images', route: 'images', title: 'Gemini · Edit a photo',
    detail: 'Retouch a specific area, replace a background or make a transparent PNG.',
    hint: 'Upload a photo or open Library → image → Chat. Click and hold the area to change, then describe the edit and what to keep.',
    source: webGuides.gemini + '14286560?hl=en'
  },
  {
    id: 'google', group: 'Images', route: 'flow', title: 'Flow · Image studio',
    detail: 'Build a set of consistent stills with Nano Banana. ImageFX and Whisk now open Flow.',
    hint: 'Open a Flow project. Select the model name → Image, pick your model and add references. Use History to compare revisions.',
    source: webGuides.flow + '16729550?hl=en'
  },
  {
    id: 'google', group: 'Images', route: 'flow', title: 'Flow · Extract layers',
    detail: 'Cut out an object or separate a composition into transparent PNG layers.',
    hint: 'Select an object in the image editor and choose Extract. For multiple layers, try Tools → Templates → Image Extract on an eligible plan.',
    source: webGuides.flow + '16729550?hl=en'
  },
  {
    id: 'google', group: 'Images', route: 'photos', title: 'Google Photos · Editor',
    detail: 'Crop, rotate, adjust light and color or apply a filter to a library photo.',
    hint: 'Open a photo → Edit, then choose Crop & rotate, Adjust or Filters. Save a copy if you want a separate version.',
    source: 'https://support.google.com/photos/answer/6128850?co=GENIE.Platform%3DDesktop&hl=en'
  },
  {
    id: 'google', group: 'Video', route: 'video', title: 'Gemini · Omni video and GIFs',
    detail: 'Animate an image, create a short video or refine a clip in conversation.',
    hint: 'In Create video, describe the movement, camera and sound. Optionally add an image or video. GIF generation depends on region and plan.',
    source: webGuides.gemini + '16126339?hl=en'
  },
  {
    id: 'google', group: 'Video', route: 'flow', title: 'Flow · Veo and Omni',
    detail: 'Generate clips in Flow (formerly VideoFX) with Veo 3.1 Lite or Omni Flash where available.',
    hint: 'Open a project → model name → Video. Compare credit cost, resolution and duration before generating. Available controls follow the model.',
    source: webGuides.flow + '16352836?hl=en'
  },
  {
    id: 'google', group: 'Video', route: 'flow', title: 'Flow · Frames and ingredients',
    detail: 'Animate between two stills or reuse a subject across different shots.',
    hint: 'Select Video → Frames and set the opening and closing images. For a recurring subject, use Ingredients instead and describe its action.',
    source: webGuides.flow + '16353334?hl=en'
  },
  {
    id: 'google', group: 'Video', route: 'flow', title: 'Flow · Edit and extend',
    detail: 'Revise uploaded footage, continue a shot or save a frame as a still.',
    hint: 'Choose Omni Flash for video editing, upload a clip and request the change. For a longer shot, select a supported clip → Extend and set its duration.',
    source: webGuides.flow + '16935718?hl=en'
  },
  {
    id: 'google', group: 'Video', route: 'flow', title: 'Flow · Scenebuilder',
    detail: 'Combine clips and arrange the timing of a longer sequence.',
    hint: 'In your project, choose More → Add to Scene on each clip. Open Scenebuilder to rearrange and trim the shots.',
    source: webGuides.flow + '16935718?hl=en'
  },
  {
    id: 'google', group: 'Video', route: 'vids', title: 'New Google Vids project',
    detail: 'Open a new Workspace video to combine generated clips, narration and slides.',
    hint: 'This opens Google’s new-video page. Choose Create AI videos or AI video → Create, then insert the result on the timeline. Requires eligible access.',
    source: 'https://support.google.com/docs/answer/16143507?hl=en'
  },
  {
    id: 'google', group: 'Video', route: 'notebook', title: 'Gemini Notebook · Video overview',
    detail: 'Turn your NotebookLM sources into a narrated visual explanation.',
    hint: 'Open a notebook with sources. Under Studio → Video Overview, customize the visual style and focus. Review producer notes if offered.',
    source: webGuides.notebook + '16454555?hl=en'
  },
  {
    id: 'google', group: 'Music', route: 'music', title: 'Gemini · Lyria music',
    detail: 'Make a song with vocals or an instrumental track from a prompt or photo.',
    hint: 'Open Music, choose a template or describe tempo, instrumentation and mood. Select Instrumental under Vocals for a background score.',
    source: 'https://gemini.google/overview/music-generation/'
  },
  {
    id: 'google', group: 'Music', route: 'flowmusic', title: 'Flow Music · Song studio',
    detail: 'Use Lyria to compose with lyrics, audio or artwork. Flow Music was previously ProducerAI. MusicFX DJ now links here.',
    hint: 'Start a New session, describe the sound and attach any references with Add. For another take, choose Songs → your track → Compose.',
    source: webGuides.flow + '17084348?hl=en'
  },
  {
    id: 'google', group: 'Music', route: 'flowmusic', title: 'Flow Music · Remix',
    detail: 'Replace a section, create a cover or extend one of your songs.',
    hint: 'Choose Songs → More → Remix. Pick Extend, Cover or Replace, select the section and describe the change. Download from the song’s More menu.',
    source: webGuides.flow + '17084348?hl=en'
  },
  {
    id: 'google', group: 'Music', route: 'flowmusic', title: 'Flow Music · Music video',
    detail: 'Direct a video around your track with an audio or image reference.',
    hint: 'Open Music videos → New music video. Choose the video model under Settings, add your music and describe the visual treatment.',
    source: webGuides.flow + '17084421?hl=en'
  },
  {
    id: 'google', group: 'Music', route: 'flowmusic', title: 'Flow Music · Spaces',
    detail: 'Design an interactive instrument, sequencer or effect.',
    hint: 'Select Spaces → New space and describe the controls, input and sound. Use your browser for microphone access or plug-in downloads.',
    source: webGuides.flow + '17083802?hl=en'
  },
  {
    id: 'google', group: 'Audio', route: 'speech', title: 'AI Studio · Speech',
    detail: 'Read a script aloud with one speaker or several distinct voices.',
    hint: 'Select a speech model, assign voices and paste a short script. Specify pace, delivery and tone. Check the selected project and billing before running.',
    source: 'https://aistudio.google.com/docs/speech-generation'
  },
  {
    id: 'google', group: 'Audio', route: 'notebook', title: 'Gemini Notebook · Audio overview',
    detail: 'Turn selected NotebookLM sources into a spoken briefing or discussion.',
    hint: 'Open your notebook → Studio → Audio Overview. Choose the format and focus, then generate and review the audio.',
    source: webGuides.notebook + '16212820?hl=en'
  },
  {
    id: 'google', group: 'Design', route: 'flow', title: 'Flow · SVG Editor',
    detail: 'Make editable vector artwork or a flattened PNG on a supported plan.',
    hint: 'In a project, choose Tools → Templates → SVG Editor. Use the browser for SVG exports. Nyquest Maxwell’s media download control accepts flattened PNGs.',
    source: webGuides.flow + '16729550?hl=en'
  },
  {
    id: 'google', group: 'Design', route: 'stitch', title: 'Stitch · UI design',
    detail: 'Explore visual directions for an app or website.',
    hint: 'Start a design in Stitch. Paste a brief describing the target screen, its controls, layout and visual style.',
    source: 'https://labs.google/'
  },
  {
    id: 'google', group: 'Google Labs', route: 'flow', title: 'Flow · Custom tools',
    detail: 'Build a reusable tool for a recurring image or video workflow.',
    hint: 'In a Flow project, choose Tools → Create Tool. Describe your inputs and controls, review the generated interface and save it.',
    source: webGuides.flow + '17104535?hl=en'
  },
  {
    id: 'google', group: 'Google Labs', route: 'genie', title: 'Project Genie',
    detail: 'Create an interactive world or remix a community environment.',
    hint: 'Choose Try Project Genie to check eligibility. Access is limited by plan and rollout. Use your browser if full-screen controls are required.',
    source: 'https://labs.google/projectgenie'
  },
  {
    id: 'google', group: 'Google Labs', route: 'playground', title: 'Playground',
    detail: 'Prototype a playable game from a text description.',
    hint: 'Choose a genre or start from scratch. Describe the world, controls, scoring and how a player wins.',
    source: 'https://labs.google/playground'
  },
  {
    id:'google', group:'Images', route:'pomelli', title:'Pomelli · Photoshoot',
    detail:'Create branded studio or lifestyle images from product photos.',
    hint:'After setting up your Business Profile, open Photoshoot → Create a product Photoshoot. Choose your product image and templates.',
    source:'https://support.google.com/labs/answer/17090481?hl=en'
  },
  {
    id:'google', group:'Video', route:'pomelli', title:'Pomelli · Promo video',
    detail:'Create a promotional video using product imagery, footage or a prompt.',
    hint:'Set up your Business Profile. Choose Promo Video, pick a type and review the source material. Check the result before downloading.',
    source:'https://support.google.com/labs/answer/19039819?hl=en'
  },
  {
    id:'google', group:'Music', route:'youtube', title:'YouTube Studio · Dream Track',
    detail:'Make a loopable instrumental for a video on an eligible channel.',
    hint:'Choose Creator Music → Discover → Create Music. Describe your instrumentation and mood in English using up to 85 characters.',
    source:'https://support.google.com/youtube/answer/11609357?hl=en'
  },
  {
    id:'google', group:'Audio', route:'youtube', title:'YouTube Studio · Audio Library',
    detail:'Search production music and sound effects for a video.',
    hint:'Open Audio library in the left menu. Review attribution and license details before using a track.',
    source:'https://support.google.com/youtube/answer/3376882'
  },
  {
    id:'google', group:'Video', route:'merchant', title:'Merchant Center · Product Studio',
    detail:'Build a video from images of an item in your catalog on supported accounts.',
    hint:'Open Product Studio. Pick a product, a video theme and an audio option. Check the headline and review your export.',
    source:'https://support.google.com/merchants/answer/15400787'
  },
  {
    id:'google', group:'Video', route:'cloudvideo', title:'Google Cloud · Image to video',
    detail:'Use a reference image as the first frame with Veo or Gemini Omni in the Google Cloud studio.',
    hint:'Select a project with the required access. Check Cloud billing before generating. Cloud charges are separate from the Gemini API budget in Nyquest Maxwell.',
    source:'https://docs.cloud.google.com/gemini/platform/models/video/generate-videos-from-an-image'
  },
  {
    id: 'google', group: 'Google Labs', route: 'labs', title: 'Google Labs directory',
    detail: 'Browse creative experiments and see which ones are open to your account.',
    hint: 'Explore Google’s directory in your browser for experiments that use pop-ups or a site outside Nyquest Maxwell’s Google list.',
    source: 'https://labs.google/'
  },
  {
    id: 'google', group: 'Chat', route: '', title: 'Gemini · Creative brief',
    detail: 'Work out your script, shot list or generation prompt before rendering.',
    hint: 'Paste a reviewed handoff into Gemini and ask for a prompt with subject, sequence, format and constraints. Transfer only the final brief to the media tool.',
    source: 'https://gemini.google/overview/image-generation/'
  },
  {
    id: 'google', group: 'Design', route: 'studio', title: 'Google AI Studio',
    detail: 'Test prompts with the image and media models available to your project.',
    hint: 'Open the playground and choose a model. Check the active project and its pricing. Google AI Studio credentials and billing stay separate from Nyquest Maxwell.',
    source: 'https://aistudio.google.com/docs/image-generation'
  },
  {
    id: 'google', group: 'Account', route: 'flow', title: 'Flow · Credit balance',
    detail: 'Check your remaining Flow credits and the cost of the next render.',
    hint: 'Open your profile at the top right for the balance. Check the prompt box settings for the current generation cost before you submit.',
    source: webGuides.flow + '16526234?hl=en'
  },
  {
    id: 'google', group: 'Account', route: 'flowmusic', title: 'Flow Music · Credits and plans',
    detail: 'Review your music plan and its generation limits separately.',
    hint: 'Select your username → Account settings → Subscription. See the provider guide for current allowances. Nyquest Maxwell cannot read Google website balances.',
    source: webGuides.flow + '17083870?hl=en'
  }
];

if (typeof module !== 'undefined') module.exports = webTools;
