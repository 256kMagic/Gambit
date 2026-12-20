'use strict';

// Existing provider sessions and named routes only. A launch never grants
// access, creates a cloud task, transfers a prompt or starts a migration.
const studioTools = (() => {
  const dotGuide = 'https://help.openai.com/en/articles/20001530-getting-started-with-your-dot';
  const dotDocs = 'https://learn.chatgpt.com/docs/dots';
  const designGuide = 'https://support.claude.com/en/articles/14604416-get-started-with-claude-design';
  const designSystems = 'https://support.claude.com/en/articles/14604397-set-up-your-design-system-in-claude-design';
  const migration = 'https://support.claude.com/en/articles/17440474-move-from-standalone-claude-design-to-claude';

  const dot = (title, detail, hint, source = dotGuide, route = 'dots') => ({
    id: 'chatgpt', group: 'ChatGPT dots', route, title, detail, hint, source,
    ...(route === 'desktop' && { standalone: true })
  });
  const design = (title, detail, hint, source = designGuide, route = 'artifacts') => ({
    id: 'claude', group: 'Claude Design', route, title, detail, hint, source
  });

  return [
    dot('ChatGPT dot',
      'Set up or message a personal agent that can delegate tasks to Codex and ChatGPT Work.',
      'Open Dots in an eligible account. Describe the goal and when to ask for approval. Your dot can keep working in the cloud after you close Nyquest Maxwell.'),
    dot('Delegate coding to your dot',
      'Ask your dot to build, test or review a change in a Codex cloud environment.',
      'Create the environment in Codex first. Give your dot its name, the repository and the scope. Check the resulting Codex thread before merging.',
      dotDocs + '/computers-and-apps'),
    dot('Dot activity and approvals',
      'Inspect task progress, see pending decisions and redirect work.',
      'Select the avatar at the top of the conversation → Activity. Open a task to see its timeline and review any requests.'),
    dot('Dot schedules and reminders',
      'Ask your dot to run a recurring check or remind you at a specific time.',
      'Confirm the schedule in Activity. Open the task menu to pause or resume it. Independently scheduled tasks can continue when your dot is paused.'),
    dot('Dot context and memory',
      'Bring earlier ChatGPT decisions into a task and check what your dot remembers.',
      'Ask your dot to find the earlier chat or summarize its saved notes. Use Copy handoff for context that exists only in Nyquest Maxwell.',
      dotDocs + '/tasks-and-memory'),
    dot('Dot cloud browser',
      'Inspect a browser session running on your dot’s cloud computer.',
      'Open the task preview. Use Take control for a sign-in and Return control when finished. Try Open in browser if the preview is blocked.'),
    dot('Dot permissions and custom rules',
      'Choose when your dot should ask before taking an action.',
      'After setup, open Settings → Personalization → Permissions → Custom rules if available. Review app access separately in Plugins.',
      dotDocs + '/controls'),
    dot('Dot usage and pause controls',
      'Work and Codex tasks your dot delegates count toward those tools’ usage limits.',
      'Check Settings → Usage. To pause the dot, open its profile menu → Pause. Review and stop separate Work, Codex and scheduled tasks individually.',
      dotDocs),
    dot('Dot access to this PC',
      'Review optional access to local projects, skills and Codex tasks in the ChatGPT desktop app.',
      'Open your dot’s profile → Computers → Your computer. Local access starts off. Review file access before allowing it and choose Revoke access to disconnect.',
      dotGuide, 'desktop'),

    design('Claude Design',
      'Create a clickable prototype, mockup or one-page design with Claude.',
      'Choose the Design template in Artifacts or Library → New. In a chat, choose Output → Design. Use Open in browser if the canvas is blocked.'),
    design('Edit a design on the canvas',
      'Move, resize or align elements and leave feedback on a specific area.',
      'Open a design from Artifacts or Library. Select an element to edit it or add an inline comment. On Windows, use Shift+G for layout guides.'),
    design('Design systems',
      'Use brand assets and component libraries to keep new designs consistent.',
      'On supported paid plans, ask Claude to build a system from approved assets. Manage it in Settings → Capabilities → Design systems or Settings → Design systems.',
      designSystems, ''),
    design('Hand off a design to Claude Code',
      'Continue from a working design in a coding session.',
      'Open the design → Export → Handoff to Claude Code. Choose a local coding agent or Claude Code Web. Review what will be shared before sending.'),
    design('Export and share a design',
      'Save a PDF, PowerPoint, HTML or ZIP file, or review sharing permissions.',
      'Choose Open in browser for downloads. Open the design and select Export. For links, use Share and check who can view, comment or edit.'),
    design('Find existing Claude Design projects',
      'Find moved designs in Artifacts. The standalone site closes December 14, 2026.',
      'Before closure, open an older project from Artifacts and review its move or download options in a browser. Save chats and comments separately. Both are omitted.',
      migration),
    design('Claude Design usage',
      'Design work draws on the same usage allowance as your other Claude and Claude Code work.',
      'Review Settings → Usage for your current limits and reset times. Usage credits may apply if you have enabled them.',
      designGuide, 'usage')
  ];
})();

if (typeof module !== 'undefined') module.exports = studioTools;
