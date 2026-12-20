# Nyquest Maxwell web and desktop tools

The Tool library includes 117 web entries and six desktop-only features in this catalog. Some entries open the same provider page with different instructions. Opening a shortcut leaves sign-in, submission and downloads under your control.

The experimental [Generate in Gemini](Google-Media.md) action uses a dedicated page in Nyquest Maxwell’s Google session for images, video and music. Each request downloads one result into chat. Both `/animate` and `/film` upload the latest verified Gemini web image in the current chat. [Film](Google-Media.md#score-a-film-with-one-prompt) uses two requests and creates a local mix. Review is the default. You can opt into automatic submission from chat in **Settings**.

## Browse inside Nyquest Maxwell

Open **Browser** in the sidebar or press **Ctrl + Shift + B**. From a new tab, choose a provider, click a Google media card or search the directory by name or supported starting address. The search runs locally. Nyquest Maxwell only opens the listed destinations. You can also open a tool from **Create** or **Tool library**.

![Nyquest Maxwell Browser](dist/preview/browser-tabs.png)

| Action | Control |
| --- | --- |
| New tab or search | **+**, **Ctrl + T** or **Ctrl + L** |
| Start another chat on this service | Click **New [provider] tab** or press **Ctrl + N**. The new tab starts on that provider’s home page with an empty prompt panel. |
| Switch tabs | **Ctrl + Tab** or **Ctrl + Shift + Tab**. The mouse wheel scrolls a crowded tab strip. |
| Navigate | **Alt + Left**, **Alt + Right** and **Ctrl + R**. The house icon returns to that tool’s start page. |
| Close the current tab | **Ctrl + W** or the tab’s **×**. Save any unsent work first. |
| Expand the page | Toggle **Project** to hide or reopen the side panel. |
| Return to the conversation | **Chat** or **Ctrl + Shift + B**. Reopen Browser to resume your last tool. |

Nyquest Maxwell keeps up to 12 browser tabs. Tabs on the same provider share its sign-in and have separate pages, history and prompt panels. Hidden tabs are muted. Their pages may continue processing jobs. Reopening a regular shortcut selects its existing tab. Choosing a different tool that uses the same page can change the instructions in the project panel. The website itself stays where you left it.

Browser tabs and panel drafts last for the current session. Website sign-ins may persist after restart. Nyquest Maxwell keeps a separate panel draft for each pairing of chat and web tab. Provider pages remain open across chats, so check the destination before pasting.

## Continue a conversation

1. In Nyquest Maxwell, use **Preview handoff** to inspect the draft, conversation, pinned notes and file excerpts that will travel. Remove anything you do not want to share.
2. In **Tool library**, select a feature. Read the guide on its card, then choose **Open in Nyquest Maxwell** or **Open in browser**. Desktop tools open the corresponding installed Windows app.
3. In **Project**, use **Prompt → Copy prompt** for just the brief, or **Handoff → Copy handoff** for the reviewed context. Paste into the intended provider chat. Check the account and destination before sending. The clipboard is shared with Windows.
4. Copy the provider’s answer. Use **Add reply** in the website toolbar or **Paste external reply** from the Tool library. Check the question and answer, then select **Add to chat**. A separate draft in the chat composer is preserved.
5. Switch assistants in the shared chat. The saved reply now goes into subsequent handoffs, subject to context limits. For a return trip to a separate website conversation, copy a fresh handoff with the latest decisions.

## Coverage

Reviewed December 12, 2026. Each card includes a **Provider guide**. These entries describe provider functionality and may depend on a subscription, workspace policies, region, rollout or the connected account. Sign-in can redirect a shortcut to the provider’s home screen. In that case, choose the feature again after signing in.

| Provider | Web entries | Desktop-only entries | Where to start |
| --- | ---: | ---: | --- |
| ChatGPT | 30 | 2 | [ChatGPT](https://chatgpt.com/) for Chat and Work. Direct links include [Images](https://chatgpt.com/images), [Study](https://chatgpt.com/studymode), [Library](https://chatgpt.com/library), [Plugins](https://chatgpt.com/plugins) and [Codex](https://chatgpt.com/codex). |
| Claude | 23 | 3 | [Claude](https://claude.ai/) for Chat and Cowork. Shortcuts include [Projects](https://claude.ai/projects), [Artifacts](https://claude.ai/artifacts), [Code](https://claude.ai/code), [Skills](https://claude.ai/customize/skills), [Connectors](https://claude.ai/directory), [Scheduled tasks](https://claude.ai/scheduled-task) and [Usage](https://claude.ai/settings/usage). |
| Google media | 35 | 0 | [Google media guide](Google-Media.md) for Gemini, Flow, Flow Music, Pomelli, YouTube Studio and other creative tools. |
| Antigravity | 13 | 1 | [Antigravity Web](https://antigravity.google.com/) opens the workspace. Select the instance and project there. The cards point to the appropriate menus and commands. |
| Nyquest | 16 | 0 | [Dashboard](https://app.nyquest.ai/dashboard) for chat and agents. Shortcuts include [Vault](https://app.nyquest.ai/dashboard#vault), [Images](https://app.nyquest.ai/dashboard#images), [Audio](https://app.nyquest.ai/dashboard#audio), [Music](https://app.nyquest.ai/dashboard#music), [Video](https://app.nyquest.ai/dashboard#video), [Usage](https://app.nyquest.ai/dashboard#usage) and [Savings](https://app.nyquest.ai/savings). |

### ChatGPT

- **Create → ChatGPT dot** opens [Dots](https://chatgpt.com/dots). Ask your dot to coordinate work or delegate a coding task to Codex. Use **Tools** to find scheduling, activity, approvals, computer and privacy controls. Dot access depends on your plan. Check the [Dot guide](https://help.openai.com/en/articles/20001530-getting-started-with-your-dot) for delegated usage and cloud access. Closing Nyquest Maxwell does not stop a scheduled job.

- Use the sidebar for [Projects](https://help.openai.com/en/articles/10169521-projects-in-chatgpt). Select **+ → Deep research** to [choose sources and review a research plan](https://help.openai.com/en/articles/10500283-deep-research-in-chatgpt). Search, data analysis, Voice, Space, file creation, memory and Temporary Chat also have cards.
- [Work and Codex](https://help.openai.com/en/articles/20001275-chatgpt-work-and-codex) cover cloud tasks, connected-app triggers and coding environments. Work access to local apps and folders requires the desktop app. Cloud tasks may continue after Nyquest Maxwell closes.
- [Custom GPTs](https://help.openai.com/en/articles/8554407-gpts-in-chatgpt) retired for standard accounts on December 11, 2026. The legacy [GPT directory](https://chatgpt.com/gpts) is for qualifying deferred workspaces with a February 28, 2027 retirement date. Existing chat history remains. Use [Plugins](https://help.openai.com/en/articles/20001256-plugins-in-chatgpt) for new workflows.
- [OpenAI’s model notes](https://help.openai.com/en/articles/9624314-model-release-notes) explain the move from Canvas to editable writing and code blocks. The card offers guidance if a legacy model still shows Canvas.

### Claude

- **Create → Claude Design** opens [Artifacts](https://claude.ai/artifacts). Choose **Design** or **Library → New**. For a local Claude Code session, look up `/design` in the tool library. [Standalone Claude Design closes December 14, 2026](https://support.claude.com/en/articles/17440474-move-from-standalone-claude-design-to-claude). If you have older projects, review migration and save conversations and comments separately before that date.

- [Cowork](https://support.claude.com/en/articles/15520349-use-claude-cowork-on-web-desktop-and-mobile) runs in the cloud on eligible paid accounts. Team access is in beta and Enterprise access depends on the workspace owner. Chat and Cowork may appear as one composer. Other cards cover Research, web search, thinking controls, memory, plugin discovery, schedules and [Claude Code on the web](https://code.claude.com/docs/en/claude-code-on-the-web).
- Access to local folders, local connectors, the built-in browser or [computer use](https://support.claude.com/en/articles/14128542-let-claude-use-your-computer-in-cowork) from a cloud session needs an authorized Claude Desktop connection. Access to a local file can send a copy to Claude. Keep the desktop app open while using these features.
- Desktop-only cards cover Cowork projects tied to a local folder, [desktop extensions](https://support.claude.com/en/articles/11725091-when-to-use-desktop-and-web-connectors) and the [Claude Code desktop editor](https://code.claude.com/docs/en/desktop). Live artifacts created before August 19, 2026 also require Claude Desktop.

### Antigravity

- [Remote Agents](https://antigravity.google/docs/remote-agents/) run in Google’s cloud. Web access is rolling out to [eligible personal Google AI Pro and Ultra accounts](https://antigravity.google/docs/getting-started/?tab=web). Cards cover projects, environment setup, terminal, file review, browser previews, permissions, skills, plugins, Swarm and automations.
- Check **Settings → Permissions** before the first task. Remote agents can proceed automatically. **Request Review** asks before sensitive operations. Check [quota and AI credit overages](https://antigravity.google/docs/plans/) before starting large jobs.
- [Remote control](https://antigravity.google/docs/remote-control/) requires a separately authorized online host. Local IDE editing uses the [installed IDE](https://antigravity.google/docs/getting-started/?tab=ide).

### Nyquest

- The dashboard routes follow the Nyquest client’s registered tabs and its [in-app help](https://app.nyquest.ai/help). The help center may require sign-in. Choose **Agents** for [agent mode](https://docs.nyquest.ai/agent-mode/quick-start) or **Splicer** for [multi-model comparison](https://app.nyquest.ai/help/chat-basics/multi-model-splicer). Both start from dashboard navigation.
- [TokenLens](https://app.nyquest.ai/help/chat-basics/tokenlens) estimates prompt cost before sending. Check [wallet and funds](https://app.nyquest.ai/help/account-billing/wallet-and-funds) before paid jobs, including previews in [Media Studio](https://app.nyquest.ai/help/workspace/media-studio). The wallet may have unsettled charges.
- [Personal API keys](https://docs.nyquest.ai/developer-api/personal-api-keys) are separate from [provider keys](https://app.nyquest.ai/dashboard#providers) managed in Nyquest. Website sign-in does not configure a Nyquest Maxwell API connection.

## Isolation and limits

Each provider uses a persistent, sandboxed browser session. Google media tabs share one session. Antigravity has its own. Pages have no Nyquest Maxwell preload, Node access or API for reading your local transcript. Nyquest Maxwell does not import browser cookies or measure website credits. Check the provider’s usage page for account totals.

**Projects → Import all projects** checks supported provider landing pages using these same sessions. For Gemini and NotebookLM it only reads an already open home tab. Other checks use temporary views. Nyquest Maxwell saves recognized project names and links in the encrypted library index. It leaves your open tabs and drafts in place. Clearing site data signs you out of the site and leaves saved project shortcuts in the library. See [Import all projects](PROJECTS-AND-SWARMS.md#import-all-projects).

In regular Google media tabs, choose **Allow one download**, start a supported download within 60 seconds and confirm **Save As**. In a **Generate in Gemini** task, Nyquest Maxwell checks the page for a blank composer and the new result. It can save one matching file up to 64 MiB directly to the current project or `Downloads\Gambit`. Use **Take over** to finish manually or **Import file** to select a saved result. See [formats and limits](Google-Media.md).

Site panels block new windows, other downloads, microphone and screen capture, device permission requests and unrelated frame destinations. Normal site resources and API traffic still go to the service. Some sign-ins, previews, integrations, downloads and Voice require **Open in browser**. This opens a fixed provider destination in your usual browser and keeps its sign-in separate. It does not transfer a private conversation URL, a prompt or session cookies.

**Chat** hides and mutes the active page. The trash control, confirmed with a second click, closes all tabs for the current provider and clears that provider’s local site data. It leaves the provider’s cloud history and the regular browser profile intact. Manage scheduled jobs and account history at the provider.

## Verification

- **Offline checks** use synthetic content. From the `relay` folder, `electron test/browser-smoke.cjs --archive` covers tabs, navigation, unsent work and manual transfers. `electron test/web-generate-smoke.cjs --archive` uses local stand-ins for Gemini and sample media to check submission, downloads, project storage, chat previews and cancellation.
- **Public page checks** reached the signed-out Gemini image, video and music pages, Flow, Flow Music and Google One. The optional `node test/browser-live.cjs --live --archive` contacts Google with a temporary profile. Page access alone cannot establish account access.
- **Live Google AI Ultra checks** are documented in [Google media](Google-Media.md#live-verification-on-december-13-2026). The report distinguishes fully automatic runs from results retrieved after an interruption.
