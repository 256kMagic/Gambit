'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseChats } = require('../src/import.cjs');

const at = Date.UTC(2026, 3, 10);
const timestamp = new Date(at).toISOString();
const json = data => parseChats(JSON.stringify(data), 'conversations.json');
const log = rows => parseChats('\ufeff' + rows.map(row => JSON.stringify({ timestamp, ...row })).join('\r\n'), 'session.jsonl');
const turn = (id, question = 'Question', answer = 'Answer') => ({ id, question, answer, at });
const block = text => ({ type: 'text', text });

test('ChatGPT follows the selected regeneration, keeping only visible text strings', () => {
  const node = (parent, role, parts, extra) => ({ parent, message: { author: { role }, create_time: at / 1000,
    content: { content_type: 'text', parts }, ...extra } });
  const mapping = {
    root: { parent: null, message: null },
    prompt: node('root', 'system', ['hidden']),
    memory: node('prompt', 'user', ['hidden'], { metadata: { is_user_system_message: true } }),
    q: node('memory', 'user', ['Question', { asset_pointer: 'hidden' }]),
    thought: node('q', 'assistant', ['hidden'], { channel: 'analysis' }),
    call: node('thought', 'assistant', ['hidden'], { recipient: 'tool' }),
    result: node('call', 'tool', ['hidden']),
    note: node('result', 'assistant', ['hidden'], { metadata: { is_visually_hidden_from_conversation: true } }),
    a: node('note', 'assistant', ['Answer'], { channel: 'final', recipient: 'all' }),
    unused: node('q', 'assistant', ['different branch'])
  };
  assert.deepEqual(json([{ title: 'Test', mapping, current_node: 'a' }]), [{ title: 'Test', turns: [turn('openai')] }]);
});

test('Claude web follows UUID links and drops tool and thinking blocks, even if text contains merged data', () => {
  const chat = { name: 'Claude', current_leaf_message_uuid: 'a', chat_messages: [
    { uuid: 'q', parent_message_uuid: '00000000-0000-4000-8000-000000000000', sender: 'human', text: 'Question', created_at: timestamp },
    { uuid: 'thought', parent_message_uuid: 'q', sender: 'assistant', content: [{ type: 'thinking', text: 'hidden' }], text: 'hidden' },
    { uuid: 'a', parent_message_uuid: 'thought', sender: 'assistant', content: [{ type: 'tool_result', text: 'hidden' }, block('Answer')] },
    { uuid: 'other', parent_message_uuid: 'q', sender: 'assistant', text: 'different branch' }
  ] };
  const old = { name: 'Old', chat_messages: [
    { sender: 'assistant', index: 2, text: 'Answer', content: [] },
    { sender: 'human', index: 1, text: 'Question', created_at: timestamp }
  ] };
  assert.deepEqual(json([chat, old]), [{ title: 'Claude', turns: [turn('claude')] }, { title: 'Old', turns: [turn('claude')] }]);
});

test('Codex legacy and paginated visible events, duplicate records and rollback', () => {
  const event = (type, props) => ({ type: 'event_msg', payload: { type, ...props } });
  const item = (type, text) => event('item_completed', { item: { type, content: [block(text)] } });
  const rows = [
    { type: 'session_meta', payload: { instructions: 'hidden' } },
    { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'hidden' }] } },
    event('user_message', { message: 'Question', kind: 'plain' }),
    item('UserMessage', 'Question'),
    event('agent_message', { message: 'progress report', phase: 'commentary' }),
    event('agent_reasoning', { message: 'hidden' }),
    { type: 'response_item', payload: { type: 'function_call_output', output: 'hidden' } },
    event('agent_message', { message: 'Answer', phase: 'final_answer' }),
    event('task_complete', { last_agent_message: 'Answer' }),
    event('user_message', { message: 'undone' }),
    event('agent_message', { message: 'undone' }),
    event('thread_rolled_back', { num_turns: 1 }),
    item('UserMessage', 'Follow up'),
    item('Reasoning', 'hidden'),
    event('item_completed', { item: { type: 'AgentMessage', content: [{ type: 'Text', text: 'Yes' }] } })
  ];
  assert.deepEqual(log(rows), [{ title: 'Question', turns: [turn('codex'), turn('codex', 'Follow up', 'Yes')] }]);
});

test('Claude Code omits sidechains, control messages, hidden summary, tool results and thinking', () => {
  const row = (type, content, extra) => ({ type, message: { role: type, content }, ...extra });
  assert.deepEqual(log([
    row('user', 'hidden', { isMeta: true }),
    row('user', 'hidden', { isCompactSummary: true }),
    row('user', '<local-command-stdout>hidden</local-command-stdout>'),
    row('user', 'Question'),
    row('assistant', [block('hidden')], { isSidechain: true }),
    row('assistant', [block('hidden')], { agentId: 'helper' }),
    row('assistant', [{ type: 'tool_use', text: 'hidden' }]),
    row('user', [{ type: 'tool_result', content: 'hidden' }, block('hidden')]),
    row('assistant', [{ type: 'thinking', text: 'hidden' }, block('Answer')])
  ]), [{ title: 'Question', turns: [turn('claude')] }]);
});

test('Simple JSON message arrays and provider-labelled conversations preserve history and omit metadata', () => {
  const messages = [
    { role: 'developer', content: 'hidden' },
    { role: 'user', type: 'tool_result', content: 'hidden' },
    { role: 'assistant', isHidden: true, content: 'hidden' },
    { role: 'user', content: 'Question', timestamp: at },
    { role: 'assistant', content: [block('Answer')], reasoning: 'hidden' }
  ];
  assert.deepEqual(json(messages), [{ title: 'Question', turns: [turn('imported')] }]);
  assert.deepEqual(json({ conversations: [{ title: 'Test', provider: 'Nyquest', messages }] }),
    [{ title: 'Test', turns: [turn('nyquest')] }]);
});

test('Plain Markdown and text become one historical turn without exposing the directory', () => {
  const [chat] = parseChats('# Header\n\nUser: Hi\nBot: Hi!', 'C:\\Private\\History.md');
  assert.equal(chat.title, 'History');
  assert.equal(chat.turns.length, 1);
  assert.equal(chat.turns[0].id, 'imported');
  assert.equal(chat.turns[0].answer, '# Header\n\nUser: Hi\nBot: Hi!');
  assert.equal(parseChats('A pasted conversation')[0].turns[0].answer, 'A pasted conversation');
  assert.equal(parseChats('[User] Message', 'chat.txt')[0].turns[0].answer, '[User] Message');
});

test('Malformed JSON, unrecognized content, tool-only sessions and ambiguous branches never become plain transcripts', () => {
  const fail = fn => assert.throws(fn, e => !e.message.includes('secret'));
  fail(() => parseChats('{secret', 'broken.json'));
  fail(() => parseChats('{"key":"secret"}', 'wrong.txt'));
  fail(() => parseChats('{"secret":false}\nnot-json', 'broken.jsonl'));
  fail(() => parseChats('secret', 'file.zip'));
  fail(() => parseChats('data\0secret', 'bad.txt'));
  fail(() => json([{ role: 'system', content: 'secret' }]));
  fail(() => json({ current_node: 'a', mapping: { a: { parent: 'a' } } }));
  fail(() => json({ current_node: 'missing', mapping: { a: { parent: null } } }));
  fail(() => json({ mapping: { a: { parent: null }, b: { parent: null } } }));
  fail(() => log([{ type: 'session_meta', payload: { source: { subagent: 'helper' } } }]));
  fail(() => log([{ type: 'response_item', payload: { role: 'user', content: 'secret' } }]));
});
