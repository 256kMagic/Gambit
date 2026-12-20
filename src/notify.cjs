'use strict';
// Windows notifications for work you are not looking at: a reply that
// finished or failed in another chat or while Nyquest Maxwell is in the background,
// and a tool call waiting for approval. Toasts can show on the lock screen,
// so they name the chat and assistant only, never message text.
const { labels } = require('./core.cjs');

function createNotifier({ win, host, Notification, send }) {
  const shown = new Set();
  const supported = () => { try { return Notification.isSupported(); } catch { return false; } };
  const enabled = () => host.db?.prefs?.notifications !== false && supported();
  const watching = uuid => win.isFocused() && !win.isMinimized() && host.db.active === uuid;
  const title = uuid => {
    const chat = host.db.threads.find(t => t.uuid === uuid);
    return chat ? { chat, name: String(chat.title || 'Chat').slice(0, 80) } : null;
  };
  function show(key, heading, body, uuid) {
    if (shown.has(key)) return;
    shown.add(key);
    if (shown.size > 500) shown.delete(shown.values().next().value);
    const note = new Notification({ title: heading, body, silent: false });
    note.on('click', () => {
      if (win.isDestroyed()) return;
      if (win.isMinimized()) win.restore();
      win.show(); win.focus();
      send('openChat', { uuid });
    });
    note.show();
    if (!win.isFocused()) win.flashFrame(true);
  }
  return function notify(name, value) {
    // A hosted Colab runtime with no cell for a while. No chat or notebook text.
    if (name === 'colabIdle' && enabled() && !win.isDestroyed() && Number.isFinite(value?.lastRunAt)) {
      if (!shown.has('colabIdle:' + value.lastRunAt)) {
        shown.add('colabIdle:' + value.lastRunAt);
        const note = new Notification({ title: 'Colab runtime idle', body: 'No cell has run for ' + value.minutes + ' minutes. If you are done, use Disconnect and delete runtime in Colab.', silent: false });
        note.on('click', () => { if (win.isDestroyed()) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); send('colabIdleOpen', {}); });
        note.show();
      }
      return;
    }
    if (!enabled() || !value || typeof value.uuid !== 'string' || win.isDestroyed()) return;
    if (watching(value.uuid)) return;
    const found = title(value.uuid);
    if (!found) return;
    const { chat, name: chatName } = found;
    if (name === 'chatFinished') {
      // A request you stopped yourself needs no reminder.
      if (chat.failure?.startsWith('Stopped')) return;
      const who = labels[chat.failure ? chat.failedProvider || chat.id : chat.turns.at(-1)?.id || chat.id] || 'The assistant';
      if (chat.failure) show('fail:' + value.request, 'Reply failed · ' + chatName, who + ' did not finish. Open the chat to see why.', value.uuid);
      else show('done:' + value.request, 'Reply ready · ' + chatName, who + ' finished replying.', value.uuid);
    } else if (name === 'extensionReview' && value.request) {
      show('review:' + value.request + ':' + (value.ticket || ''), 'Approval needed · ' + chatName,
        (labels[chat.id] || 'The assistant') + ' is waiting for you to approve a tool call.', value.uuid);
    }
  };
}

module.exports = { createNotifier };
