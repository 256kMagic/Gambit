# Maxwell projects and swarms

## Import all projects

Press **Ctrl + P** or choose **Projects**, then select **Import all projects**. Expand **Last import** to check each source. You can run it again after signing in, creating a project or reconnecting a drive. Maxwell matches existing folders and links on each run. It keeps your pins, briefs and previously saved entries.

* **Local projects** come from Maxwell chats and from the workspace records available to signed-in connections on this PC. These include Codex, Claude Code and Desktop, Antigravity and Gemini workspace records, and Nyquest if it has a local project index. Several assistants using the same folder share a single entry with each source listed. Two different folders can have the same name. Check the path to tell them apart.
* **Browser projects** open inside Maxwell. Import checks ChatGPT, Claude, Nyquest and Flow using Maxwell's own browser sessions. It saves recognized project links and labels. A browser sign-in is separate from a CLI or API connection. Signing in to your regular browser alone may leave a source marked **Sign in needed**.
* **Gemini and NotebookLM** use an already open home tab in Maxwell. Leave that service on its home page and switch back to chat before importing. This avoids launching a notebook workspace during a scan. Untitled links appear in a separate group at the end of the list. Search by source, pin one, open it or give it a nickname to make it easier to find.
* **Search** by name, provider or path. Filter by source or press **Enter** to open the first available match. Pin favorites to keep them above **Recent**. The sidebar shows up to four shortcuts, with pins first.
* **Organize** imported projects with the pencil under the pin. A nickname changes the label only in Maxwell. You can still search by the original name. Choose **Reset** in the same editor to restore the original. Projects with identical titles get a number so you can tell them apart.
* **Reconnect** a web service by expanding **Last import** and selecting its name. Sign in inside Maxwell, return to chat, and run the import again.
* **Open** resumes the most recent Maxwell chat for a local project or starts a fresh one. The first time you use an imported folder, Maxwell creates its brief and supporting folders in the library and links the original source in place. Choose **Attach** only to keep the current chat, notes and attachments with the selected project.

The index is stored per library in your encrypted Maxwell profile. Import leaves original files in place and does not copy cloud files or conversation histories. Each scan runs on demand. The library can hold up to 3,000 imported entries. Newly opened folders may be absent until an assistant saves its local index. Hidden or paginated web projects and pages without recognizable project links may be missed. **No projects** means no supported entries appeared. **Unavailable** or **Partial** means the check could not finish reliably. **Skipped** counts excluded records, including system and profile paths. For a missing local project, use **Link folder**.

## First run

1. Open **Projects** in the sidebar. The default library is the Maxwell folder, `Documents\Maxwell`, under your Windows account. From 0.79 a library in `Documents\Maxwell Projects` or `Documents\Gambit Projects` moves there once, with a junction left at the old path so saved paths keep working. **Open** shows it in Explorer, and the copy icon copies its path. **Change location** chooses a different local library. It keeps the previous files in place. Switch the location back to see them again.
2. Type a name and select **Create project**, or use **Link folder** to keep an existing working tree at its current path. For a linked project, **Source** opens that existing folder. The other folders and brief live in the Maxwell library. The link is stored in your encrypted profile. No existing project is moved or indexed automatically.
3. In **Shared project brief**, save your goal, constraints, decisions and definition of done. Review the brief before sharing. Maxwell rereads it for shared-chat and swarm requests from chats attached to this project.
4. Choose **Start a swarm**, or use **Ctrl + G** from chat. Give the team a goal and select the assistants. Select the model and effort on a row to change its saved provider settings.
5. Choose **Review tasks**, expand any assignment and inspect what will be sent. **Start swarm** launches the reviewed team. Changing the project brief, connection settings or assignments requires a fresh review.

[Project library](dist/preview/projects.png) · [Task assignment](dist/preview/swarm.png) · [Review screen](dist/preview/swarm-review.png)

## What goes where

| Folder or file | Purpose |
|---|---|
| `Brief.md` | Shared project instructions, up to 8,000 characters. A save checks for concurrent edits. |
| `Source` | Working folder for coding assistants, or a link through the app to the existing source directory. |
| `Docs` | Requirements, notes, designs and decisions. |
| `References` | Specifications, source material and examples. |
| `Assets` | Media and other resources. **Generate in Gemini** saves results to `Assets\Images`, `Assets\Videos` or `Assets\Music`. |
| `Swarm\<run ID>` | Maxwell's Markdown report, individual worker replies and a working folder per assistant. |
| `Deliverables\<run ID>\<assistant>` | Each explicitly published response as `Report.md` and its working files under `Files`. |

Start a new chat inside a project to keep the brief and source location with an empty transcript. **Detach chat** clears its project association while preserving messages, notes and attached text. Selecting another project in the same chat also preserves them. Check for unrelated context before sending.

## Create media for a project

In Maxwell 0.8.0, open **Create → Image, Video or Music → Google account** or use `/image`, `/video` or `/music` in chat. By default, you review each request. [Generate in Gemini](Google-Media.md) submits only the prompt to the signed-in website. The project brief and files stay local. This experimental feature may use plan quota.

One result can return to chat automatically. **Take over → Import file** lets you choose a saved result. Both routes save a copy in the project library, even with a linked source folder. Future handoffs can include the prompt and filename. Media bytes stay on disk. Without a shared project, or when using the separate Gemini API, the destination is `Downloads\Gambit`.

## Start a swarm in one or two clicks

From 0.46.0 a swarm works from any chat; a project is optional. Choose **Swarm** (or **Ctrl + G**), the **Swarm** button beside the message box (0.74, which takes what you typed as the goal), type `/swarm <goal>` in the message box, or pick a Swarm preset in **Ctrl + K**. The goal box starts with your message text. Pick a preset, check the team and choose **Start swarm** (or press **Ctrl + Enter**).

| Preset | What happens |
|---|---|
| **Ask the room** | Up to three assistants answer the same goal independently, read only. Coding assistants can read the chat's folder. |
| **Code on branches** | Coding assistants (Codex, Claude Code, Antigravity, Grok Build) each edit their own git branch of the folder. In a folder without git it becomes **Code in task folders**. |
| **Build + Review** | One coding assistant builds on a branch. One or two others study the code read only and list risks and tests; the first reviewer writes the final report, and sees the builder's changes as a git diff. |
| **Research** | Parallel lines of inquiry. The chat's own assistant writes the final report. |

`/swarm ask …`, `/swarm code …`, `/swarm review …` and `/swarm research …` choose the preset. Click an assistant chip to add or remove it. **Final report**, **Include this chat** (on when the chat has messages) and **Auto-split tasks** sit under the chips, with one line that says what each assistant may do. **Auto-split tasks** asks one assistant to draft the tasks first (one extra request), then starts.

Where the run lives:

- **A project chat** works as before: brief, `Swarm` folder and **Publish** to `Deliverables`.
- **A chat with a plain folder** uses that folder as the source. Branches need a git repository with at least one commit. Reports and task folders are kept in Maxwell's profile (`Swarm runs`), and **History** lists the runs for that folder.
- **A chat without a folder** can run **Ask the room** and **Research** only; **Choose folder** enables the coding presets.

**Start swarm** starts straight away. The review screen with every prompt opens first when an assistant is close to its usage warning, or when you turn on **Review prompts before starting** (or choose **Review prompts**). Maxwell remembers the preset, team, final report and switches for next time. **Customize tasks, files and access** opens the full controls below.

## Assign work

- **All connected** selects usable coding and API connections. The local model must have a checked connection, a saved key or previous usage to be selected automatically. You can select it manually. Connect missing accounts in **Connections**.
- Maxwell supports one task each for Codex, Claude Code, Antigravity, Nyquest, the OpenAI API, the Claude API and a local OpenAI-compatible model. Website sessions such as ChatGPT, Dot, Claude Design and Google media cannot join a swarm. Use **Create** separately for media. A web login alone does not authorize API calls.
- **Split work** assigns complementary roles. **Compare answers** asks for independent solutions. **Research** assigns different lines of inquiry. Customized tasks remain in place when the template changes. **Reset** restores a fresh plan.
- **Draft tasks** optionally sends the goal, shared brief and roster to one selected assistant. It uses one request. You can review the exact prompt first. A valid response fills editable assignments. No team starts until you approve the next review.
- **Maxwell · collect replies** assembles the results locally. Choose an assistant in **Final report** to have it combine successful replies and identify gaps. This sends the other workers' results to that provider and uses one additional request after the parallel tasks finish. If the lead is unavailable, Maxwell keeps completed replies.

Example for a release plan

| Worker | Assignment |
|---|---|
| Codex | Write the rollout and rollback steps. |
| Claude | Draft a short training checklist using the project brief. |
| Antigravity | Design field tests for offline work and reconnects. |
| Nyquest | Define success metrics and a go or no-go recommendation. |

Four workers use four requests. Adding a planner and a final synthesis can bring the total to six. Each attempt counts toward the relevant provider's usage budget. Alerts are advisory. Provider charges or quotas can still apply to stopped or failed requests.

## Share only the context you choose

All selected workers receive the goal, saved brief and assignment list. API workers use text. For a limited review, leave all additional options off.

| Control | Effect |
|---|---|
| **Add project files** | Select UTF-8 project files or linked source files. This adds snapshots to the chat. Select the same file again to refresh its snapshot. The chat limit is 12 files and 40,000 characters. |
| **Include attached text** | Send all attached snapshots with the team prompt, independent of chat history. |
| **Include this chat** | Send the current conversation, pinned notes and attached text. Long histories may be excerpted. |
| **Read project files** | Allow coding clients to inspect the working folder. In a write-enabled run they receive its path as a reference, which their own restrictions can block. Use snapshots for specific files every worker needs. |
| **Create files** | Start each coding client in a separate task directory and enable its edit mode there. API workers still return text. No automatic source merge takes place. |

### Swarms on branches

When the project is linked to a source folder in a git repository, turn on **Create files** and **Work on branches**. Each coding assistant then gets its own new `maxwell/swarm-…` branch of that repository, checked out in a separate folder in Maxwell's profile, and edits the project there. API workers still return text. Your checkout is not changed during the run.

When the run finishes, each worker's card shows its branch: changed files, whether it merges cleanly, and **Run check**, **Merge** and **Discard**. **Run check** runs the folder's saved check (set in **Change access**) in that branch folder after you confirm the command, and shows pass or fail with the output. For several branches, choose **Branches** in the Swarm window. For each branch, Maxwell lists the changed files, asks git whether merging it into your checked-out branch would conflict, including work the agent did not commit, and notes files that another worker also changed. It suggests an order: clean merges first, then smaller changes. **Merge** commits the branch's uncommitted work with your git name and hooks, then merges it if there are no conflicts. Your project folder must have no uncommitted changes to tracked files. After each merge, the others are checked again. **Keep branch** removes the branch folder and keeps the branch. **Discard** deletes both. Nothing is pushed.

Use only trusted folders. The separate directories help avoid conflicting writes. Actual tool and filesystem access depends on the installed clients and Windows permissions. Check reports and generated files before running code. Briefs, reports and deliverables are ordinary Windows files. Your encrypted Maxwell profile stores the local transcript, run history and connection secrets. Website histories, downloads and scheduled jobs remain separate.

## Follow up

The [Swarm board](dist/preview/swarm-running.png) tracks each task. Stop one worker, stop the team or hide the panel while it runs. Reopen it through **Swarm**. The active run occupies the shared chat until it finishes. Closing Maxwell stops local work. Cloud processing or billing may continue.

Successful work joins the current chat for future handoffs. The [results board](dist/preview/swarm-done.png) lets you copy individual replies, open the run folder and publish selected results locally. Publishing verifies the report digest and copies the current contents of that worker's folder without overwriting an existing delivery. Each publication supports 128 MiB including the report, 1,024 entries and 16 nested folder levels. Links and junctions are rejected.

**History** shows runs for the current project, or for the chat's folder when there is no project. **Reuse tasks** and **Retry unfinished** prepare a new draft with file and chat permissions reset. Check current models and limits before launching. Interrupted runs are marked when Maxwell restarts. They do not resend automatically. Deleting a chat leaves the project files and project run history intact.
