'use strict';
// Platform parity phase 7 (0.56): Gemini (Google Takeout) and Grok web exports, on synthetic files.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseChats } = require('../src/import.cjs');

const ms = iso => ({ $date: { $numberLong: String(Date.parse(iso)) } });

test('a Grok export becomes chats, keeps the newest branch and skips Imagine posts', () => {
  const exported = {
    conversations: [
      { conversation: { id: 'c1', title: 'Trip plan', create_time: '2026-11-01T10:00:00Z' },
        responses: [
          { response: { _id: 'r1', sender: 'human', message: 'Plan a day in Rome', create_time: ms('2026-11-01T10:00:00Z') } },
          { response: { _id: 'r2', sender: 'ASSISTANT', message: 'First draft', parent_response_id: 'r1', create_time: ms('2026-11-01T10:00:05Z') } },
          // A regenerated reply replaces the first draft.
          { response: { _id: 'r3', sender: 'assistant', message: 'Morning: Colosseum.', parent_response_id: 'r1', create_time: ms('2026-11-01T10:01:00Z') } },
          { response: { _id: 'r4', sender: 'human', message: 'And lunch?', parent_response_id: 'r3', create_time: ms('2026-11-01T10:02:00Z') } },
          { response: { _id: 'r5', sender: 'assistant', message: 'Try Testaccio.', parent_response_id: 'r4', create_time: ms('2026-11-01T10:02:09Z') } },
          { response: { _id: 'r6', sender: 'assistant', message: 'deleted', parent_response_id: 'r5', soft_deleted: true, create_time: ms('2026-11-01T10:03:00Z') } }
        ] },
      { conversation: { id: 'c2', title: '' },
        responses: [
          { response: { _id: 'a', sender: 'human', message: 'Hi', create_time: { $date: '2026-11-02T09:00:00Z' } } },
          { response: { _id: 'b', sender: 'assistant', message: 'Hello!', create_time: { $date: '2026-11-02T09:00:01Z' } } },
          { response: { _id: 'c', sender: 'system', message: 'hidden', create_time: { $date: '2026-11-02T09:00:02Z' } } }
        ] },
      { id: 'post-1', original_prompt: 'a cat', media_type: 'image', link: 'https://grok.com/imagine/post/post-1' }
    ],
    projects: []
  };
  const chats = parseChats(JSON.stringify(exported), 'prod-grok-backend.json');
  assert.equal(chats.length, 2);
  assert.equal(chats[0].title, 'Trip plan');
  assert.deepEqual(chats[0].turns.map(t => [t.question, t.answer, t.id]), [
    ['Plan a day in Rome', 'Morning: Colosseum.', 'xai'],
    ['And lunch?', 'Try Testaccio.', 'xai']]);
  assert.equal(chats[0].turns[0].at, Date.parse('2026-11-01T10:00:00Z'));
  assert.equal(chats[1].title, 'Hi');
  assert.deepEqual(chats[1].turns.map(t => [t.question, t.answer]), [['Hi', 'Hello!']]);
});

test('Gemini Takeout activity becomes chats grouped by their chat link, oldest prompt first', () => {
  const activity = [
    { header: 'Gemini Apps', title: 'Prompted And in Fahrenheit?', time: '2026-10-05T08:01:00.000Z', products: ['Gemini Apps'],
      details: [{ name: 'Chat', url: 'https://gemini.google.com/app/abc123' }],
      safeHtmlItem: [{ html: '<p>That is <b>68&nbsp;&deg;F</b>.</p>' }] },
    { header: 'Gemini Apps', title: 'Prompted What is 20 °C?', time: '2026-10-05T08:00:00.000Z', products: ['Gemini Apps'],
      titleUrl: 'https://gemini.google.com/u/1/app/abc123',
      safeHtmlItem: [{ html: '<p>A mild day.</p><ul><li>Light jacket</li><li>No &lt;coat&gt;</li></ul><script>alert(1)</script>' }],
      attachedFiles: ['photo.jpg'] },
    { header: 'Gemini Apps', title: 'Eingegebener Prompt: Hallo', time: '2026-10-04T08:00:00.000Z', products: ['Gemini Apps'],
      safeHtmlItem: [{ html: '<p>Hallo!</p>' }] },
    { header: 'Gemini Apps', title: 'Gave feedback: Good response', time: '2026-10-05T08:02:00.000Z', products: ['Gemini Apps'] },
    { header: 'Search', title: 'Searched for weather', time: '2026-10-05T07:00:00.000Z', products: ['Search'] }
  ];
  const chats = parseChats(JSON.stringify(activity), 'MyActivity.json');
  assert.equal(chats.length, 2);
  const linked = chats.find(c => c.turns.length === 2);
  assert.deepEqual(linked.turns.map(t => t.question), ['What is 20 °C?\n[File not included in the import: photo.jpg]', 'And in Fahrenheit?']);
  assert.equal(linked.turns[0].answer, 'A mild day.\n- Light jacket\n- No <coat>');
  assert.equal(linked.turns[1].answer, 'That is 68 °F.');
  assert.ok(linked.turns.every(t => t.id === 'gemini'));
  assert.equal(linked.title, 'What is 20 °C?');
  const single = chats.find(c => c.turns.length === 1);
  assert.deepEqual([single.turns[0].question, single.turns[0].answer], ['Hallo', 'Hallo!']);
});

test('Takeout activity without Gemini prompts, and unrelated JSON, are refused clearly', () => {
  assert.throws(() => parseChats(JSON.stringify([{ header: 'Gemini Apps', title: 'Gave feedback', time: '2026-10-05T08:02:00Z', products: ['Gemini Apps'] }]), 'MyActivity.json'),
    /No Gemini prompts found/);
  assert.throws(() => parseChats(JSON.stringify({ conversations: [{ id: 'post', original_prompt: 'x', media_type: 'image' }] }), 'prod-grok-backend.json'), /Unrecognized|No visible/);
  assert.throws(() => parseChats(JSON.stringify({ conversations: [{ conversation: { id: 'x' }, responses: 'nope' }] })), /Unrecognized/);
});
