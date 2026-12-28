import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dropNotes, looksLikeNotes, noteLines, tidyReply } from '../replyguard.mjs';
import { dayListLine, parseCalendarAsk } from '../calendarask.mjs';
import { CAMERA_LINE } from '../phoneeyes.mjs';
import { wrapAppText } from '../phone.mjs';
import { KNOWN_ACTIONS } from '../composio.mjs';

// What his iPhone showed on 28 December, line by line.
const SEEN = 'The calendar events list returned empty items (`items: []`) across all connected accounts.\nLet\'s check commitments/reminders due today:\nIn live state:\n- Open commitments:\n  - c0a386a: Cancel plan [reminder] (due Sun, Jan 24, 6:14 PM)\nNone are due today.';

test('the model\'s own notes are found, ordinary answers are left alone', () => {
  assert.equal(noteLines(SEEN).length, 4);
  for (const t of ['{"items":[]}', 'GOOGLECALENDAR_EVENTS_LIST came back with nothing.', 'I used use_connection for that.', 'Per the live state you have two jobs.', '- 3f9a1c2: Pay rent', '(System, not Inbal: hello)', 'Now let me check the reminders:'])
    assert.ok(looksLikeNotes(t), t);
  for (const t of ['You have nothing on your calendar today.', "I'll look into it.", 'Let me check that for you.', 'Next up: your dentist at 15:00.', 'Here are your reminders:\n- Call mum\n- Pay rent', 'Sure, I will check the weather tomorrow morning.', 'Your code is 4 digits long.'])
    assert.ok(!looksLikeNotes(t), t);
});

test('a note-like answer is put in plain words, or its note lines are taken out', async () => {
  assert.equal(dropNotes(SEEN), 'None are due today.');
  let asked = '';
  const tidied = await tidyReply({ question: 'What’s on today?', reply: SEEN, name: 'Inbal', ask: async (sys, q) => { asked = `${sys}\n${q}`; return 'Nothing on your calendar today, and nothing is due.'; } });
  assert.deepEqual(tidied, { text: 'Nothing on your calendar today, and nothing is due.', how: 'tidied' });
  assert.match(asked, /What’s on today\?/); assert.match(asked, /never mention tools/i);
  assert.equal((await tidyReply({ reply: SEEN, ask: async () => 'items: [] again' })).how, 'dropped', 'a rewrite that is notes again is not used');
  assert.equal((await tidyReply({ reply: SEEN, ask: async () => { throw new Error('limit'); } })).text, 'None are due today.');
  assert.equal((await tidyReply({ reply: SEEN, ask: () => new Promise(() => {}), timeoutMs: 30 })).how, 'dropped', 'a slow model is not waited for');
  assert.equal((await tidyReply({ reply: 'items: []\nLet\'s check jobs:' })).how, 'dropped'); assert.match((await tidyReply({ reply: 'items: []' })).text, /nothing to tell you/);
  assert.deepEqual(await tidyReply({ reply: 'Your dentist is at 15:00.', ask: async () => { throw new Error('not asked'); } }), { text: 'Your dentist is at 15:00.', how: 'kept' });
});

test('"What’s on today?" is answered from his calendar and his list, without a model', () => {
  const now = new Date(2026, 11, 28, 10, 34).getTime();
  for (const s of ['What’s on today?', 'what is on today', 'Anything on today?', "what's happening today", 'what do i have on tomorrow', 'whats planned for today']) assert.ok(parseCalendarAsk(s, now), s);
  assert.equal(parseCalendarAsk('What’s on today?', now).name, 'today');
  for (const s of ['whats on', 'what is on the news today', "what's on tv tonight", "what's on your mind"]) assert.equal(parseCalendarAsk(s, now), null, s);
  assert.equal(dayListLine([]), 'Nothing is due on your list today.');
  assert.equal(dayListLine(['Pay rent']), 'On your list for today: Pay rent.');
  assert.equal(dayListLine(['Pay rent', 'Call mum', 'Pay rent'], 1), 'On your list for today: Pay rent and Call mum. One of them is overdue.');
  assert.match(dayListLine(['a', 'b', 'c', 'd', 'e', 'f', 'g']), /^On your list for today: a, b, c, d and e, and 2 more\.$/);
});

test('the phone note asks for the answer only, and the calendar hint has no fixed date', () => {
  assert.match(wrapAppText('hi'), /Write only the answer itself: never what you are checking or what a tool returned/);
  assert.doesNotMatch(KNOWN_ACTIONS, /20\d\d-\d\d-\d\d/);
});

test('on a Linphone call the camera no longer ends the call', () => {
  assert.doesNotMatch(CAMERA_LINE, /ends this call/); assert.match(CAMERA_LINE, /The call goes on/);
});
