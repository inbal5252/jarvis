import test from 'node:test'; import assert from 'node:assert/strict';
import { parseWebFast, searchUrl } from '../webfast.mjs'; import { isScreenJob, restUntil, REST_MS } from '../jobfast.mjs';

test('clear requests are understood', () => {
  const yt = (q, play = false, n = 1) => ({ kind: 'youtube', query: q, play, n });
  for (const [said, want] of [
    ['Open YouTube and search MrBeast', yt('MrBeast')],
    ['Jarvis, can you open youtube and search for MrBeast, then play the second video?', yt('MrBeast', true, 2)],
    ['open youtube and search MrBeast and play a video', yt('MrBeast', true)],
    ['Search YouTube for lo-fi beats', yt('lo-fi beats')],
    ['search for Tom and Jerry on YouTube', yt('Tom and Jerry')],
    ['Play MrBeast on YouTube please', yt('MrBeast', true)],
    ['play the second video', { kind: 'video', n: 2 }],
    ['play the first video on youtube', { kind: 'video', n: 1 }],
    ['search google for weather in Tel Aviv', { kind: 'google', query: 'weather in Tel Aviv' }],
    ['search for cheap flights on Google', { kind: 'google', query: 'cheap flights' }],
    ['open YouTube', { kind: 'site', url: 'https://www.youtube.com/', name: 'youtube' }],
    ['go to ynet.co.il', { kind: 'site', url: 'https://ynet.co.il', name: 'ynet.co.il' }],
  ]) assert.deepEqual(parseWebFast(said), want, said);
  assert.equal(searchUrl(yt('a b&c')), 'https://www.youtube.com/results?search_query=a%20b%26c');
});

test('anything else goes the usual way', () => {
  for (const said of [
    'open youtube and search MrBeast and subscribe', 'open youtube and search MrBeast then send it to mom', 'search youtube for cats and email me the best one',
    'open youtube and search MrBeast, play the first video and like it', 'play that on youtube', 'play my playlist on youtube', 'play the latest MrBeast video on youtube',
    'open youtube on my phone', 'play some music', 'play despacito on spotify', 'open Spotify', 'open notes', 'open google drive', 'open the report.pdf', 'open readme.md',
    'search my files for the invoice', 'find my keys', 'google docs', 'how do I search youtube for MrBeast', "don't open youtube", 'open youtube and call me when you’re done',
    'play the next video', 'open youtube and comment great video', '(Reminder: open youtube)', 'open amazon and buy socks', 'search google for shoes and buy the first pair', 'open the first one',
  ]) assert.equal(parseWebFast(said), null, said);
});

test('screen jobs and resting models', () => {
  assert.ok(isScreenJob('open youtube and play a video') && !isScreenJob('organise my downloads folder'));
  const now = 1000;
  assert.equal(restUntil('local:x', new Error('429 RESOURCE_EXHAUSTED: x is at its limit (no answer)'), now), now + REST_MS);
  assert.equal(restUntil('local:x', new Error('request timed out'), now), now + REST_MS);
  assert.equal(restUntil('local:x', new Error('bad arguments'), now), null);
  assert.equal(restUntil('gemini:gemini-3.5-flash-lite', new Error('429'), now), null);
});
