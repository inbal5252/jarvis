// Pictures by voice, Word files, his channel, PayPal receipts, and yes to a suggestion: the parts that need no network and no Mac.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createPictures, parsePicture } from '../pictures.mjs';
import { acceptsSuggestion } from '../proactive.mjs';
import { channelSay, paypalReceipts, readChannel } from '../sources.mjs';
import { toPage, writeWord } from '../worddoc.mjs';
import { answerFrom, createDashboard, parseDashboard } from '../dashboard.mjs';
import { dayKey } from '../usage.mjs';

// ---- what counts as asking for a picture
for (const [t, prompt, shape] of [['Make a picture of a red fox in the snow', 'An image of a red fox in the snow', '1:1'], ['jarvis, can you generate an image of Tel Aviv at night.', 'An image of Tel Aviv at night', '1:1'], ['create a wallpaper of mountains', 'A wallpaper of mountains', '16:9'], ['design me a minimal logo for a coffee shop', 'A minimal logo of a coffee shop', '1:1'], ['make a vertical image of a rocket', 'A vertical image of a rocket', '9:16']]) assert.deepEqual(parsePicture(t), { kind: 'make', prompt, shape }, t);
assert.deepEqual(parsePicture('change the picture: make the sky purple'), { kind: 'change', prompt: 'make the sky purple' });
for (const t of ['make the picture bigger', 'open the picture of my dog', 'make a presentation about foxes', 'take a photo of me', 'draw an arrow on the screen', 'draw me a picture of a cat', 'make a logo in canva for me', 'send a picture to Dana', 'make me a sandwich', 'what is in this image of a cat']) assert.equal(parsePicture(t), null, t);

// ---- making it: saved, opened, changed; a key without an allowance is said plainly, NVIDIA is the way out
const dir = mkdtempSync(path.join(os.tmpdir(), 'pic-')), calls = [], opened = [], png = Buffer.from('hello').toString('base64');
let answer = () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: 'x' }, { inlineData: { mimeType: 'image/png', data: png } }] } }] }) }), nv = null, keys = ['k1', 'k2'];
const pics = createPictures({ dir: path.join(dir, 'P'), keys: async () => keys, nvidia: async () => nv, open: async (f) => opened.push(f), fetchImpl: async (url, o) => { calls.push({ url, h: o.headers, b: JSON.parse(o.body) }); return answer(url, o); } });
assert.equal((await pics.run({ kind: 'change', prompt: 'x' })).ok, false);
const one = await pics.run(parsePicture('make a picture of a red fox')); assert.ok(one.ok); assert.equal(readFileSync(one.file, 'utf8'), 'hello'); assert.deepEqual(opened, [one.file]); assert.match(path.basename(one.file), /^\d{4}-\d\d-\d\d a-red-fox\.png$/);
assert.ok(!calls[0].url.includes('k1')); assert.equal(calls[0].h['x-goog-api-key'], 'k1'); assert.equal(calls[0].b.generationConfig.imageConfig.aspectRatio, '1:1');
const two = await pics.run({ kind: 'change', prompt: 'make it blue' }); assert.ok(two.ok); assert.notEqual(two.file, one.file); assert.equal(calls[1].b.contents[0].parts[0].inlineData.data, png); assert.equal(calls[1].b.generationConfig.imageConfig, undefined);
calls.length = 0; answer = (url) => (url.includes('nvidia') ? { ok: true, status: 200, json: async () => ({ artifacts: [{ base64: png, finishReason: 'SUCCESS' }] }) } : { ok: false, status: 429 });
assert.match((await pics.run({ kind: 'make', prompt: 'An image of x', shape: '1:1' })).say, /does not give free pictures/); assert.equal(calls.length, 2, 'one try for each key, not one for each model');
nv = 'nv'; const three = await pics.run({ kind: 'make', prompt: 'An image of x', shape: '1:1' }); assert.ok(three.ok); assert.match(three.file, /\.jpg$/); assert.equal(calls.at(-1).h.authorization, 'Bearer nv');
keys = []; nv = null; assert.match((await pics.run({ kind: 'make', prompt: 'x' })).say, /need a Gemini key/);

// ---- Word: the page, and only a real Word file is ever saved
const page = toPage('# Title\n\nHello **bold** & <b>raw</b>\nsecond\n\n- one\n- two\n\n1. a\n\nשלום עולם');
for (const x of ['<h1>Title</h1>', '<b>bold</b> &amp; &lt;b&gt;raw', '<br>second', '<ul>\n<li>one</li>', '<ol>\n<li>a</li>', 'dir="rtl"']) assert.ok(page.includes(x), x);
const word = path.join(dir, 'a.docx');
await assert.rejects(writeWord(word, 'x', { run: async (a) => writeFileSync(a[a.indexOf('-output') + 1], 'nope') }), /nothing was saved/); assert.ok(!existsSync(word));
assert.equal(await writeWord(word, 'x', { run: async (a) => writeFileSync(a[a.indexOf('-output') + 1], `PK${'x'.repeat(600)}`) }), 602); assert.deepEqual(readdirSync(os.tmpdir()).filter((n) => n.startsWith('jarvis-word-')), []);

// ---- his channel: numbers as text, a real week, nothing invented
const now = Date.parse('2026-12-22T12:00:00'), mcp = { status: () => [{ name: 'composio', enabled: true, state: 'connected' }] };
let store = { [dayKey(now - 8 * 864e5)]: [900, 50_000] };
const read = async (_m, slug) => ({ YOUTUBE_GET_CHANNEL_STATISTICS: { items: [{ snippet: { title: 'WhatIfProductions' }, statistics: { subscriberCount: '1012', viewCount: '61234', videoCount: '40' } }] }, YOUTUBE_LIST_CHANNEL_VIDEOS: { response_data: { items: [{ snippet: { title: 'What if', publishedAt: '2026-12-21T10:00:00Z', resourceId: { videoId: 'abcdefghijk' } } }] } }, YOUTUBE_GET_VIDEO_DETAILS_BATCH: { items: [{ id: 'abcdefghijk', statistics: { viewCount: '1500', likeCount: '20' } }] } })[slug];
const ch = await readChannel(mcp, { now, read, history: { load: () => store, save: async (o) => { store = o; } } });
assert.deepEqual(ch.value.week, { subs: 112, views: 11_234 }); assert.equal(ch.value.latest[0].views, 1500); assert.deepEqual(store[dayKey(now)], [1012, 61_234]);
assert.match(channelSay(ch), /1,012 subscribers and 61,234 views\. This week: up 112 subscribers, and 11,234 new views\. Your newest video, What if, has 1,500 views/);
assert.equal((await readChannel({ status: () => [] })).state, 'none'); assert.equal((await readChannel(mcp, { read: async () => { throw new Error('No connected account found for toolkit youtube'); } })).state, 'none'); assert.equal((await readChannel(mcp, { read: async () => { throw new Error('timeout'); } })).state, 'error');
// The Content screen is gone: these go to the model, which reads YouTube through his connection.
assert.equal(parseDashboard('how is my youtube channel doing?'), null); assert.equal(parseDashboard('how many subscribers do I have'), null);

// ---- receipts: only PayPal's own mail, only what is certain, and the CSV stays the full record
const at = now, mail = (id, from, subject, text) => ({ id, from, subject, text, at });
const list = paypalReceipts([mail('1', 'PayPal <service@paypal.com>', 'Receipt for your payment to Spotify', 'You sent a payment of $9.99 USD to Spotify AB (a@b.c)'), mail('2', '"PayPal" <service@intl.paypal.com>', 'You have received a payment', 'You received a payment of €20,00 EUR from Dana Levi. Transaction ID 1'),
  mail('3', 'x@paypal.com.evil.io', 'Receipt', 'You sent $500.00 USD to Thief'), mail('4', 'service@paypal.com', 'Your payment was declined', 'You sent $5.00 USD to Shop'), mail('5', 'service@paypal.com', 'News', 'Save $10 today'), mail('6', 'service@paypal.com', 'x', "You paid ₪1,250.50 to KSP on December 20")]);
assert.deepEqual(list.map((x) => [x.name, x.v, x.cur]), [['Spotify AB', -9.99, 'USD'], ['Dana Levi', 20, 'EUR'], ['KSP', -1250.5, 'ILS']]);
const csv = [{ day: '2026-12-10', name: 'Old', type: 'x', cur: 'USD', v: -5, n: 'q' }], scan = { health: null, workouts: null, problems: [], money: { at, list: csv, view: { currency: 'USD', others: [], month: '2026-12', months: [{ month: '2026-12', out: 5, in: 0 }], recent: [], recurring: [], upTo: '2026-12-10' } } };
const mk = (o) => createDashboard({ events: async () => ({ state: 'none' }), mail: async () => ({ state: 'none' }), imports: { scan: async () => scan }, now: () => now, ...o });
const d = mk({ receipts: async () => ({ state: 'ok', list: [{ day: '2026-12-09', name: 'Twice', cur: 'USD', v: -99, type: '', n: '1' }, ...list] }) }); await d.want('money');
const m = d.view('money'); assert.equal(m.money.value.months.at(-1).out, 14.99, 'a receipt from before the last CSV day is already in the CSV'); assert.match(m.money.source, /file and your receipts/); assert.equal(m.receipts, 'ok');
assert.match(answerFrom(await d.imported(), 'spent', now), /you paid \$14\.99/);
const off = mk({ receipts: async () => null }); await off.want('money'); assert.equal(off.view('money').money.source, 'PayPal file'); assert.equal(off.view('money').receipts, 'not_connected');

// ---- no answer at all is "could not reach", never "could not save"; mails from PayPal it could not read are counted
const down = createPictures({ dir: path.join(dir, 'Q'), keys: async () => ['k'], nvidia: async () => 'n', fetchImpl: async () => { throw new TypeError('fetch failed'); } });
assert.match((await down.run({ kind: 'make', prompt: 'An image of a fox' })).say, /could not reach/);
const few = mk({ receipts: async () => ({ state: 'ok', list: [], mails: 4 }) }); await few.want('money'); assert.equal(few.view('money').receiptMails, 4);

// ---- yes to a suggestion
for (const t of ['yes', 'Yes, do it.', 'do it', 'go ahead', 'okay do that please', 'jarvis, take that suggestion']) assert.ok(acceptsSuggestion(t), t);
for (const t of ['yes but later', 'do it tomorrow', 'no', 'yesterday', 'do the dishes', '']) assert.ok(!acceptsSuggestion(t), t);
rmSync(dir, { recursive: true, force: true });
console.log('pictures, word, channel, receipts ok');
