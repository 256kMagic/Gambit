'use strict';
// Approve or deny Nyquest Maxwell tool calls and project commands from Telegram.
//
// Off by default. You create a bot with @BotFather and give Nyquest Maxwell its token.
// Nyquest Maxwell talks only to api.telegram.org over HTTPS and opens no port. While an
// approval is open it long-polls getUpdates for button presses, then stops.
// Telegram lets only one program read a bot's updates, so the bot must be used
// by Nyquest Maxwell alone.
//
// A card carries only the assistant, the kind of action, the MCP server and
// tool name, the expiry and, for a project command, its risk level. Command
// lines are sent only if chosen; tool arguments, file paths and message text
// never leave the PC. The chat title is included only if chosen. A High-risk
// command can be denied from Telegram but approved only in Nyquest Maxwell.
// The first answer wins: a decision in Nyquest Maxwell closes the Telegram card, and a
// button press is accepted only from the configured private chat.
//
// Tasks from Telegram (0.33) are a separate opt-in. While on, Nyquest Maxwell keeps
// long-polling and passes text messages from the configured private chat to
// the host, which runs them in its Telegram chat and sends that chat's
// replies back. Messages from anyone else, and messages sent before Nyquest Maxwell
// started listening, are ignored.
const API = 'https://api.telegram.org/bot';
const TOKEN = /^\d{5,16}:[A-Za-z0-9_-]{30,60}$/;
const CHAT = /^[1-9]\d{0,19}$/;
const TICKET = /^[0-9a-f-]{36}$/;
const BUTTON = /^g:([ad]):([0-9a-f-]{36})$/;
const SAFE = /[^\p{L}\p{N} ._:/()&+,'-]/gu;
const UPDATES = ['message', 'callback_query'];
const OFF = { enabled: false, chatId: '', title: false, finished: false, commands: false, tasks: false };
const CHUNK = 3900;
const RISK = { low: 'Low', medium: 'Medium', high: 'High' };
const MAX_COMMAND = 300;

// Command lines go out as plain text, so keep their symbols and drop only
// control characters.
function commandLine(text) {
  const line = String(text ?? '').replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').trim();
  return line.length > MAX_COMMAND ? line.slice(0, MAX_COMMAND - 1) + '…' : line;
}
// Anything not marked Low or Medium is treated as High.
const high = review => review.kind === 'command' && review.risk !== 'low' && review.risk !== 'medium';
function clean(text, max) { return String(text ?? '').replace(SAFE, ' ').replace(/\s+/g, ' ').trim().slice(0, max); }

function checkToken(token) {
  if (typeof token !== 'string' || !TOKEN.test(token.trim())) throw Error('That is not a bot token from @BotFather. A token looks like 123456789:AAE…');
  return token.trim();
}
function checkSettings(data = {}, hasToken = false) {
  const enabled = data.enabled === true;
  const chatId = String(data.chatId ?? '').trim();
  if (chatId && !CHAT.test(chatId)) throw Error('Enter your numeric Telegram chat ID, or use Find my chat.');
  if (enabled && (!hasToken || !chatId)) throw Error('Add the bot token and your chat ID before turning this on.');
  return { enabled, chatId, title: data.title === true, finished: data.finished === true, commands: data.commands === true, tasks: enabled && data.tasks === true };
}
function settings(prefs = {}) {
  try { return checkSettings(prefs.telegram || {}, true); } catch { return { ...OFF }; }
}

function failure(message, code) { return Object.assign(Error(message), { code }); }
function describe(status, description = '') {
  const d = String(description);
  if (status === 401 || status === 404) return failure('Telegram rejected the bot token. Copy it again from @BotFather.', 'TELEGRAM_TOKEN');
  if (status === 409) return failure(/webhook/i.test(d)
    ? 'This bot has a webhook. Use a bot that only Nyquest Maxwell uses.'
    : 'Another program is reading this bot’s updates. Create a separate bot for Nyquest Maxwell with @BotFather.', 'TELEGRAM_CONFLICT');
  if (status === 403) return failure('The bot cannot message you yet. Open your bot in Telegram and press Start.', 'TELEGRAM_BLOCKED');
  if (/chat not found/i.test(d)) return failure('Telegram cannot find that chat. Open your bot in Telegram, press Start, then try again.', 'TELEGRAM_CHAT');
  if (status === 429) return failure('Telegram asked Nyquest Maxwell to slow down. Try again in a minute.', 'TELEGRAM_RATE');
  return failure('Telegram error ' + (status || '') + (d ? ': ' + clean(d, 120) : ''), 'TELEGRAM_ERROR');
}
const wait = (ms, signal) => new Promise(resolve => {
  const timer = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
});

class Telegram {
  constructor({ getPrefs, getToken, fetch = globalThis.fetch, log = () => {}, delay = wait, onMessage = null }) {
    Object.assign(this, { getPrefs, getToken, fetch, log, delay, onMessage });
    this.since = 0;
    this.open = new Map();
    this.polling = null;
    this.offset = undefined;
  }
  get config() { return settings(this.getPrefs()); }
  get on() { const c = this.config; return c.enabled && !!c.chatId && TOKEN.test(this.getToken() || ''); }
  get listening() { return this.on && this.config.tasks && typeof this.onMessage === 'function'; }
  // Start or stop reading messages after the settings change.
  listen() {
    if (this.listening) { if (!this.polling) this.poll(); }
    else if (!this.open.size) this.polling?.abort();
  }

  async call(method, body = {}, { token = this.getToken(), timeout = 15_000, signal } = {}) {
    if (!TOKEN.test(token || '')) throw failure('Add a bot token first.', 'TELEGRAM_TOKEN');
    const timer = AbortSignal.timeout(timeout);
    const both = signal ? AbortSignal.any([signal, timer]) : timer;
    let response;
    try {
      response = await this.fetch(API + token + '/' + method, { method: 'POST', redirect: 'error', signal: both,
        headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    } catch {
      // Network errors can include the URL, and so the token. Never pass them on.
      if (signal?.aborted) throw failure('Stopped.', 'ABORTED');
      throw failure(timer.aborted ? 'Telegram did not answer in time.' : 'Nyquest Maxwell could not reach Telegram.', 'TELEGRAM_NETWORK');
    }
    let reply = null;
    try { reply = await response.json(); } catch {}
    if (!response.ok || reply?.ok !== true) throw describe(response.status, reply?.description);
    return reply.result;
  }

  card(review, chatTitle) {
    const c = this.config;
    const who = clean(review.provider, 40) || 'An assistant';
    const what = review.kind === 'command' ? who + ' wants to run a project command.'
      : who + ' wants to use ' + (clean(review.server, 60) || 'a server') + ' → ' + (clean(review.tool, 80) || 'a tool') + '.';
    const minutes = Math.max(1, Math.round((review.expiresAt - Date.now()) / 60_000));
    const command = review.kind !== 'command' ? [] : [
      ...(c.commands && review.command ? ['Command: ' + commandLine(review.command)] : []),
      'Risk: ' + (RISK[review.risk] || 'High') + (review.riskWhy ? ' · ' + clean(review.riskWhy, 80) : ''),
      ...(high(review) ? ['High risk: approve in Nyquest Maxwell, or deny here.'] : [])];
    return ['Nyquest Maxwell needs your approval', what, ...command, ...(c.title && chatTitle ? ['Chat: ' + clean(chatTitle, 80)] : []),
      'Expires in ' + minutes + ' min. Details are in Nyquest Maxwell.'].join('\n');
  }

  // Offer a pending review on Telegram. `finish(ok)` is the same callback the
  // Nyquest Maxwell approval card uses, so whichever answer comes first wins.
  offer(review, finish, chatTitle) {
    if (!this.on || !TICKET.test(review.ticket || '')) return;
    const { chatId } = this.config;
    const record = { ticket: review.ticket, finish, chatId, expires: review.expiresAt, text: this.card(review, chatTitle), message: null, note: null,
      denyOnly: high(review) };
    this.open.set(review.ticket, record);
    const buttons = [...(record.denyOnly ? [] : [{ text: 'Approve', callback_data: 'g:a:' + review.ticket }]), { text: 'Deny', callback_data: 'g:d:' + review.ticket }];
    this.call('sendMessage', { chat_id: chatId, text: record.text, reply_markup: { inline_keyboard: [buttons] } })
      .then(message => {
        record.message = message?.message_id ?? null;
        if (record.note) this.close(record);
      })
      .catch(error => {
        this.open.delete(review.ticket);
        this.log(error.code || 'TELEGRAM_ERROR');
      });
    this.poll();
  }

  async poll() {
    if (this.polling) return;
    const controller = this.polling = new AbortController();
    if (!this.since) this.since = Date.now();
    try {
      while ((this.open.size || this.listening) && !controller.signal.aborted) {
        try {
          // On the first poll, skip updates left from earlier sessions.
          const fresh = this.offset === undefined, began = Date.now();
          const updates = await this.call('getUpdates', fresh ? { offset: -1, timeout: 0, allowed_updates: UPDATES }
            : { offset: this.offset, timeout: 25, allowed_updates: UPDATES }, { timeout: 40_000, signal: controller.signal });
          if (fresh) this.offset = 0;
          for (const update of Array.isArray(updates) ? updates : []) {
            if (Number.isSafeInteger(update?.update_id)) this.offset = Math.max(this.offset, update.update_id + 1);
            this.handle(update);
          }
          // A long poll that returns at once with nothing must not spin.
          if (!fresh && !updates?.length && Date.now() - began < 1_000) await this.delay(1_000, controller.signal);
        } catch (error) {
          if (controller.signal.aborted) break;
          this.log(error.code || 'TELEGRAM_ERROR');
          await this.delay(error.code === 'TELEGRAM_CONFLICT' ? 15_000 : 3_000, controller.signal);
        }
      }
    } finally {
      if (this.polling === controller) this.polling = null;
      // A request offered while the last poll was stopping still needs one.
      if ((this.open.size || this.listening) && !this.polling && !this.paused) this.poll();
    }
  }

  handle(update) {
    if (update?.message) return this.message(update.message);
    const q = update?.callback_query;
    if (!q || typeof q.id !== 'string') return;
    const match = BUTTON.exec(typeof q.data === 'string' ? q.data : '');
    const record = match && this.open.get(match[2]);
    const valid = record && String(q.from?.id) === record.chatId && String(q.message?.chat?.id) === record.chatId &&
      q.message?.message_id === record.message && Date.now() < record.expires;
    if (!valid) {
      this.call('answerCallbackQuery', { callback_query_id: q.id, text: 'This request is closed.' }).catch(() => {});
      return;
    }
    const ok = match[1] === 'a';
    if (ok && record.denyOnly) {
      // An Approve press for a High-risk command, which shows no Approve button. It stays open in Nyquest Maxwell.
      this.call('answerCallbackQuery', { callback_query_id: q.id, text: 'High risk: approve in Nyquest Maxwell.' }).catch(() => {});
      return;
    }
    this.open.delete(record.ticket);
    this.call('answerCallbackQuery', { callback_query_id: q.id, text: ok ? 'Approved' : 'Denied' }).catch(() => {});
    record.note = ok ? '✅ Approved on Telegram' : '❌ Denied on Telegram';
    this.close(record);
    record.finish(ok, 'telegram');
  }

  // A text message from the configured private chat, sent after Nyquest Maxwell
  // started listening, while tasks are on.
  message(m) {
    const { chatId } = this.config;
    if (!this.listening || m?.chat?.type !== 'private' || String(m.chat.id) !== chatId || String(m.from?.id) !== chatId) return;
    if (typeof m.text !== 'string' || !m.text.trim() || !Number.isFinite(m.date) || m.date * 1000 < this.since - 5_000) return;
    Promise.resolve().then(() => this.onMessage(m.text.slice(0, 4096).toWellFormed())).catch(error => this.log(error?.code || 'TELEGRAM_TASK'));
  }
  // Plain text to the configured chat, in parts Telegram accepts.
  async send(text, { max = 4 } = {}) {
    if (!this.on) return;
    const { chatId } = this.config;
    const all = String(text ?? '').replace(/\0/g, '').toWellFormed().trim() || '(empty)';
    const parts = [];
    for (let i = 0; i < all.length && parts.length < max; i += CHUNK) parts.push(all.slice(i, i + CHUNK));
    if (all.length > CHUNK * max) parts[max - 1] = parts[max - 1].slice(0, CHUNK - 40) + '\n… The rest is in Nyquest Maxwell.';
    for (const part of parts) await this.call('sendMessage', { chat_id: chatId, text: part });
  }

  // Replace the buttons with the outcome.
  close(record) {
    if (record.message === null) return;
    this.call('editMessageText', { chat_id: record.chatId, message_id: record.message, text: record.text + '\n\n' + record.note })
      .catch(() => {});
  }

  // The review was answered in Nyquest Maxwell, stopped or expired.
  settle(ticket, ok) {
    const record = this.open.get(ticket);
    if (!record) return;
    this.open.delete(ticket);
    record.note = ok === true ? 'Approved in Nyquest Maxwell' : Date.now() >= record.expires ? 'Expired' : 'Denied or stopped in Nyquest Maxwell';
    this.close(record);
    if (!this.open.size && !this.listening) this.polling?.abort();
  }

  finished(assistant, status) {
    const c = this.config;
    if (!this.on || !c.finished || !['finished', 'failed'].includes(status)) return;
    const text = 'Nyquest Maxwell: ' + (clean(assistant, 40) || 'An assistant') + (status === 'failed' ? ' could not finish a reply.' : ' finished a reply.');
    this.call('sendMessage', { chat_id: c.chatId, text }).catch(error => this.log(error.code || 'TELEGRAM_ERROR'));
  }

  // Check the token and chat by sending a test message.
  async test(data = {}) {
    const token = checkToken(data.token || '');
    const { chatId } = checkSettings({ chatId: data.chatId });
    if (!chatId) throw Error('Enter your chat ID, or use Find my chat.');
    const me = await this.call('getMe', {}, { token });
    await this.call('sendMessage', { chat_id: chatId, text: 'Nyquest Maxwell is connected. Approval requests will appear here.' }, { token });
    return { ok: true, name: me?.username ? '@' + clean(me.username, 40) : '' };
  }

  // List private chats that recently messaged the bot, so the person can pick
  // their own after sending /start. Leaves the updates unconfirmed.
  async findChats(data = {}) {
    const token = checkToken(data.token || '');
    if (this.open.size) throw Error('Answer the open approval requests first.');
    // Pause listening for tasks: Telegram lets one request read updates at a time.
    this.paused = true;
    this.polling?.abort();
    let me, updates;
    try {
      me = await this.call('getMe', {}, { token });
      updates = await this.call('getUpdates', { timeout: 0, allowed_updates: UPDATES }, { token });
    } finally { this.paused = false; this.listen(); }
    const chats = new Map();
    for (const u of Array.isArray(updates) ? updates : []) {
      const chat = u?.message?.chat;
      if (chat?.type !== 'private' || !CHAT.test(String(chat.id))) continue;
      chats.set(String(chat.id), { id: String(chat.id),
        name: clean([chat.first_name, chat.last_name].filter(Boolean).join(' '), 60) + (chat.username ? ' @' + clean(chat.username, 40) : '') });
    }
    if (!chats.size) throw Error('No messages yet. Open @' + clean(me?.username, 40) + ' in Telegram, press Start or send hello, then try again.');
    return { bot: me?.username ? '@' + clean(me.username, 40) : '', chats: [...chats.values()].slice(-5) };
  }

  stopAll() {
    this.onMessage = null;
    for (const ticket of [...this.open.keys()]) this.settle(ticket, false);
    this.polling?.abort();
  }
}

module.exports = { Telegram, checkSettings, checkToken, settings, clean, CHUNK };
