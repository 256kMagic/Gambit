'use strict';

// Parse only explicitly selected, text-based files. Never stringify unknown
// records: exports also contain system context, tool results and hidden branches.
const unsupported = () => { throw Error('Unrecognized chat format. Choose a conversations export, session JSONL (Codex, Claude Code or Grok Build) or plain transcript.'); };
const record = v => !!v && typeof v === 'object' && !Array.isArray(v);
const string = v => typeof v === 'string' ? v : '';
const zeroId = /^00000000-0000-[04]000-[08]000-000000000000$/i;
const providers = ['openai', 'claude', 'codex', 'antigravity', 'grok', 'nyquest'];

function parseJson(text) {
  try { return JSON.parse(text); }
  catch { throw Error('Invalid JSON. Check the file format and make sure the export is complete.'); }
}

function timestamp(value) {
  const ms = typeof value === 'number' ? (value < 1e11 ? value * 1000 : value) : Date.parse(string(value));
  return Number.isFinite(ms) && ms > 0 && ms < 8.64e15 ? Math.round(ms) : Date.now();
}

function visible(m) {
  return record(m) && !m.isSidechain && !m.is_sidechain && !m.isMeta && !m.isCompactSummary &&
    !m.isApiErrorMessage && !m.isSynthetic && !m.hidden && !m.is_hidden && !m.isHidden && !m.tool_call_id &&
    !m.is_visually_hidden_from_conversation && !m.is_user_system_message && !m.metadata?.is_hidden &&
    !m.metadata?.is_visually_hidden_from_conversation && !m.metadata?.is_user_system_message &&
    !m.metadata?.user_context_message_data && (m.recipient == null || m.recipient === 'all') &&
    (m.channel == null || m.channel === 'final') && (m.phase == null || m.phase === 'final_answer');
}

function contentText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.filter(part => visible(part) && ['text', 'Text', 'input_text', 'output_text'].includes(part.type))
    .map(part => string(part.text)).filter(Boolean).join('\n');
}

function conversation(title, messages) {
  const turns = [];
  for (const { role, text, id, at } of messages) {
    if (!text.trim()) continue;
    const last = turns.at(-1);
    if (role === 'user') {
      if (last && !last.answer) last.question += '\n\n' + text;
      else turns.push({ question: text, answer: '', id, at: timestamp(at) });
    } else if (role === 'assistant' && last) {
      last.id = id;
      last.answer += (last.answer ? '\n\n' : '') + text;
    }
  }
  if (!turns.length) return null;
  const label = string(title).trim() || turns[0].question.trim();
  return { title: label.slice(0, 160).replace(/\s+/g, ' ').slice(0, 100), turns };
}

// Follow parents iteratively. Never include siblings from earlier regenerations.
function activePath(nodes, leaf, parentField) {
  const invalid = () => { throw Error('The active conversation branch is missing or inconsistent.'); };
  if (!nodes.size) return [];
  const isRoot = key => key == null || (parentField === 'parent_message_uuid' && zeroId.test(string(key)) && !nodes.has(key));
  if (leaf == null) {
    const parents = new Set([...nodes.values()].map(n => n[parentField]));
    const leaves = [...nodes.keys()].filter(key => !parents.has(key));
    if (leaves.length !== 1) invalid();
    leaf = leaves[0];
  }
  const path = [];
  const seen = new Set();
  while (!isRoot(leaf)) {
    const node = nodes.get(leaf);
    if (!record(node) || seen.has(leaf)) invalid();
    seen.add(leaf);
    path.push(node);
    leaf = node[parentField];
  }
  return path.reverse();
}

function chatGpt(chat) {
  if (!record(chat.mapping)) unsupported();
  const nodes = new Map(Object.entries(chat.mapping));
  if (![...nodes.values()].every(record)) unsupported();
  const messages = [];
  for (const node of activePath(nodes, chat.current_node, 'parent')) {
    const m = node.message;
    if (!visible(node) || !visible(m) || !['text', 'multimodal_text'].includes(m.content?.content_type)) continue;
    const parts = m.content.parts;
    if (!Array.isArray(parts)) continue;
    messages.push({ role: m.author?.role, text: parts.filter(p => typeof p === 'string').join('\n'),
      at: m.create_time, id: 'openai' });
  }
  return conversation(chat.title, messages);
}

function claudeWeb(chat) {
  let rows = chat.chat_messages;
  if (!Array.isArray(rows) || !rows.every(record)) unsupported();
  if (chat.current_leaf_message_uuid || rows.some(m => m.parent_message_uuid && !zeroId.test(string(m.parent_message_uuid)))) {
    const nodes = new Map(rows.map(m => [m.uuid, m]));
    if (nodes.size !== rows.length || rows.some(m => !string(m.uuid))) unsupported();
    rows = activePath(nodes, chat.current_leaf_message_uuid, 'parent_message_uuid');
  } else if (rows.every(m => Number.isSafeInteger(m.index))) {
    rows = rows.slice().sort((a, b) => a.index - b.index);
  }
  return conversation(chat.name, rows.filter(visible).map(m => ({
    role: m.sender === 'human' ? 'user' : m.sender, id: 'claude', at: m.created_at,
    text: m.content == null || (Array.isArray(m.content) && !m.content.length) ? string(m.text) : contentText(m.content)
  })));
}

function simple(chat) {
  if (!Array.isArray(chat.messages)) unsupported();
  const messages = [];
  for (const m of chat.messages) {
    if (!record(m) || !string(m.role)) unsupported();
    if (!visible(m) || !['user', 'assistant'].includes(m.role) ||
        (m.type != null && !['message', m.role].includes(m.type))) continue;
    const provider = string(m.provider ?? chat.provider).toLowerCase();
    messages.push({ role: m.role, text: contentText(m.content), at: m.timestamp ?? m.created_at ?? m.create_time,
      id: providers.includes(provider) ? provider : 'imported' });
  }
  return conversation(chat.title ?? chat.name, messages);
}

function fromJson(data) {
  const items = Array.isArray(data) ? data : (Array.isArray(data?.conversations) ? data.conversations : [data]);
  if (!items.every(record)) unsupported();
  if (items.every(item => typeof item.role === 'string')) return [simple({ messages: items })];
  return items.map(chat => {
    if ('mapping' in chat) return chatGpt(chat);
    if ('chat_messages' in chat) return claudeWeb(chat);
    return simple(chat);
  });
}

function claudeLine(row) {
  const m = row.message;
  if (!visible(row) || row.agentId || !visible(m) || row.type !== m.role || m.model === '<synthetic>') return;
  if (row.type === 'user' && Array.isArray(m.content) && m.content.some(p => p?.type === 'tool_result')) return;
  const text = contentText(m.content);
  if (!text.trim() || /^\s*(?:<(?:system-reminder|local-command-|command-|task-notification|teammate-message|ide_|hook-)|\[Request interrupted by user)/i.test(text)) return;
  return { role: m.role, text, at: row.timestamp, id: 'claude' };
}

function codexLine(row) {
  // Raw response_item "user" messages can include injected project instructions.
  // Prefer the actual UI events, including newer paginated rollout records.
  const e = row.payload;
  if (!visible(row) || !visible(e)) return;
  const item = e.type === 'item_completed' ? e.item : e;
  if (!visible(item)) return;
  const user = ['user_message', 'UserMessage'].includes(item.type);
  if (!user && !['agent_message', 'AgentMessage'].includes(item.type)) return;
  if (user && item.kind != null && item.kind !== 'plain') return;
  const text = item === e ? string(e.message) : contentText(item.content);
  if (text.trim()) return { role: user ? 'user' : 'assistant', text, at: row.timestamp, id: 'codex' };
}

// Grok Build keeps each session in ~/.grok/sessions/<folder>/<id>/chat_history.jsonl
// (0.52). Real prompts carry prompt_index and sit in <user_query>; rows with
// synthetic_reason, system text, reasoning and tool calls are not conversation.
function grokLine(row) {
  if (row.message !== undefined || row.synthetic_reason !== undefined) return;
  if (row.type === 'user') {
    if (row.prompt_index === undefined) return;
    let text = contentText(row.content);
    const query = /<user_query>\n?([\s\S]*?)\n?<\/user_query>/.exec(text);
    if (query) text = query[1];
    return text.trim() ? { role: 'user', text, id: 'grok' } : undefined;
  }
  if (row.type === 'assistant') {
    const text = contentText(row.content);
    return text.trim() ? { role: 'assistant', text, id: 'grok' } : undefined;
  }
}

function session(text) {
  const messages = [];
  let previousKind, sessionId, provider;
  for (const [line] of text.matchAll(/[^\n]+/g)) {
    if (!line.trim()) continue;
    const row = parseJson(line);
    if (!record(row)) unsupported();
    if (row.type === 'session_meta' && row.payload?.source?.subagent) throw Error('Select the main Codex session.');
    let message;
    if ((row.type === 'user' || row.type === 'assistant') && row.message === undefined && 'content' in row) {
      message = grokLine(row);
    } else if (row.type === 'user' || row.type === 'assistant') {
      message = claudeLine(row);
    } else if (row.type === 'event_msg') {
      if (row.payload?.type === 'thread_rolled_back') {
        let count = row.payload.num_turns;
        if (!Number.isSafeInteger(count) || count < 0) unsupported();
        while (count && messages.length) if (messages.pop().role === 'user') count--;
        continue;
      }
      message = codexLine(row);
    }
    if (!message) continue;
    if (provider && provider !== message.id) unsupported();
    provider = message.id;
    if (row.sessionId && sessionId && row.sessionId !== sessionId) unsupported();
    sessionId ||= row.sessionId;
    const kind = row.payload?.type;
    const last = messages.at(-1);
    if (kind && kind !== previousKind && last?.role === message.role && last.text === message.text) continue;
    previousKind = kind;
    messages.push(message);
  }
  return conversation('', messages);
}

function parseChats(text, filename = '') {
  const input = string(text).trim();
  if (!input || input.includes('\0')) throw Error('Choose a nonempty UTF-8 text file.');
  let chats;
  if (/\.(jsonl|ndjson)$/i.test(filename)) chats = [session(input)];
  else if (/\.json$/i.test(filename) || /^(?:\{|\[\s*(?:\{|\[|"|\]))/.test(input)) chats = fromJson(parseJson(input));
  else {
    if (filename && !/\.(md|markdown|txt)$/i.test(filename)) unsupported();
    const name = string(filename).split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
    chats = [{ title: name.slice(0, 100) || 'Imported transcript',
      turns: [{ question: 'Imported transcript', answer: input, id: 'imported', at: Date.now() }] }];
  }
  const visibleChats = chats.filter(Boolean);
  if (!visibleChats.length) throw Error('No visible chat text found. Select a main session or text transcript.');
  return visibleChats;
}

module.exports = { parseChats };
