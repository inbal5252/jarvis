// Jarvis rings his iPhone (callme.mjs) and works on it (phonehand.mjs). Nothing here touches a real phone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCallMe, nextClock, parseCallMe, readIdle } from '../callme.mjs';
import { LINK_OK, createPhoneHand, digits, parsePhoneJob, world } from '../phonehand.mjs';
import { createMobile } from '../mobile.mjs';
import { createPhone, wrapAppText } from '../phone.mjs';
import { PAGES } from '../mobilepage.mjs';

const NOON = new Date(2026, 11, 23, 12, 0).getTime(), k = (t) => parseCallMe(t, { now: NOON });
test('"call me" in his words', () => {
  assert.equal(k('Jarvis, call me').kind, 'now'); assert.equal(k('call me now').kind, 'now'); assert.deepEqual(k('Call me with my briefing.'), { kind: 'now', brief: true, about: null });
  const d = k('call me every day at 8 am with my briefing'); assert.equal(d.kind, 'at'); assert.equal(d.daily, '08:00'); assert.equal(d.brief, true); assert.equal(new Date(d.at).getHours(), 8);
  assert.equal(k('call me in 10 minutes').at, NOON + 6e5); assert.equal(k('call me at 5 about the dentist').about, 'the dentist'); assert.equal(new Date(k('call me at 5 about the dentist').at).getHours(), 17);
  assert.deepEqual(k('call me when the scout is done'), { kind: 'done', what: 'scout' }); assert.equal(k("call me when you're done").kind, 'done'); assert.equal(k('call me if you need me').kind, 'needOn');
  assert.equal(k("don't call me").kind, 'needOff'); assert.equal(k('cancel the call').kind, 'cancel');
  for (const t of ['call me Inbal', 'call my mom', 'did anyone call me yesterday and why', 'open the phone app']) assert.equal(k(t), null, t);
  assert.equal(new Date(nextClock(8, 0, null, { now: NOON, text: 'tomorrow morning' }).at).getDate(), 24);
});
function rig(over = {}) {
  let t = NOON; const pushed = [], spoken = [], backup = [], config = {}, asks = []; let idle = 1e6;
  const c = createCallMe({ config, push: async (x) => { pushed.push(x); return 1; }, speak: async (p) => { spoken.push(p); }, brief: async () => '(the facts)', asks: () => asks, choose: () => true, idle: async () => idle, backup: async (w) => { backup.push(w); }, who: () => 'Inbal', now: () => t, limits: { every: 15, times: 3, wait: 25_000, away: 240_000, gap: 9e5, perDay: 6, from: 8, to: 22 }, ...over });
  return { c, config, pushed, spoken, backup, asks, go: (ms) => { t += ms; }, near: () => { idle = 10; } };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
test('he rings, an answer stops the ringing, and he speaks first', async () => {
  const r = rig(); assert.equal(await r.c.run(k('call me with my briefing')), 'Calling your phone.'); const { ring } = r.c.view(); assert.equal(ring.why, 'Your briefing'); assert.equal(r.pushed[0].ring, ring.id);
  assert.equal(await r.c.act({ id: 'x', do: 'answer' }), false); assert.equal(await r.c.act({ id: ring.id, do: 'answer' }), true); await wait(60); assert.equal(r.pushed.length, 1); assert.match(r.spoken[0], /^\(System, not Inbal: .*\(the facts\)$/s); assert.equal(r.c.view().ring, null); assert.deepEqual(r.backup, []);
});
test('a slow briefing starts while ringing and does not hold the first greeting after answer', async () => {
  let release, calls = 0; const spoken = [];
  const r = rig({ brief: () => { calls++; return new Promise(resolve => { release = resolve; }); }, speak: async p => { spoken.push(p); } });
  await r.c.run(k('call me with my briefing'));
  await wait(0);
  assert.equal(calls, 1, 'briefing fetch starts before the answer');
  const { ring } = r.c.view();
  await r.c.act({ id: ring.id, do: 'answer' });
  await wait(0);
  assert.equal(spoken.length, 1, 'he greets before the slow source resolves');
  assert.match(spoken[0], /Good morning Inbal/);
  release('(fresh facts)');
  await wait(0);
  assert.equal(spoken.length, 2);
  assert.match(spoken[1], /fresh facts/);
  assert.equal(calls, 1, 'briefing fetch is not repeated after answer');
});
test('nobody answers: a missed call, Instinct is asked once, and he can call back', async () => {
  const r = rig(); await r.c.run(k('call me about the dentist')); await wait(90); assert.equal(r.pushed.filter((x) => x.ring).length, 3); assert.equal(r.pushed.at(-1).title, 'You missed a call from Jarvis'); assert.deepEqual(r.backup, ['the dentist']); assert.equal(r.c.view().missed.why, 'the dentist');
  assert.equal(await r.c.act({ do: 'back' }), true); assert.match(r.spoken[0], /the dentist/); assert.equal(r.c.view().missed, null);
});
test('with his ringtone nothing else makes a sound: it rings twice in full, and the notification answers whichever call it was', async () => {
  let chimes = 0, hushed = 0, works = true; const mk = () => rig({ tone: async () => { chimes++; return works; }, hush: async () => { hushed++; }, limits: { every: 5, times: 4, bell: 40, bells: 2, wait: 25_000, away: 240_000, gap: 9e5, perDay: 6, from: 8, to: 22 } });
  let r = mk(); await r.c.run(k('call me about the dentist')); await wait(30); assert.deepEqual([chimes, r.pushed.length], [1, 0], 'no second notification cuts it off'); await wait(70); assert.equal(chimes, 2); assert.deepEqual(r.pushed.map((x) => x.title), ['You missed a call from Jarvis']); assert.equal(hushed, 0);
  assert.equal(await r.c.act({ do: 'pick' }), true, 'pressed a moment too late: he calls back'); assert.match(r.spoken[0], /the dentist/); assert.equal(await r.c.act({ do: 'pick' }), false, 'nothing rang');
  r = mk(); await r.c.run(k('call me')); assert.equal(await r.c.act({ do: 'pick' }), true); await wait(60); assert.equal(hushed, 1); assert.equal(r.pushed.length, 0); assert.equal(r.spoken.length, 1);
  works = false; r = mk(); await r.c.run(k('call me')); assert.equal(r.pushed[0].title, 'Incoming call from Jarvis', 'Bark did not take it: the plain notification'); await r.c.act({ id: r.c.view().ring.id, do: 'decline' });
});
test('"not now" ends it: no second ring, no Instinct', async () => { const r = rig(); await r.c.run(k('call me')); await r.c.act({ id: r.c.view().ring.id, do: 'decline' }); await wait(60); assert.equal(r.pushed.length, 1); assert.deepEqual(r.backup, []); assert.equal(r.c.view().missed, null); });
test('by himself: only for a waiting question, only when he is away, once for each', async () => {
  const r = rig(); r.asks.push({ id: 'a1', text: 'Send it?', choices: ['Allow', "Don't allow"], at: NOON }); await r.c.tick(); await wait(2); assert.equal(r.pushed.length, 0, 'not at once'); r.go(30_000); await r.c.tick(); await wait(2); assert.equal(r.pushed.length, 1);
  await r.c.act({ id: r.c.view().ring.id, do: 'decline' }); r.go(20 * 60_000); await r.c.tick(); await wait(2); assert.equal(r.pushed.length, 1, 'not twice for the same one');
  const n = rig(); n.near(); n.asks.push({ id: 'a1', text: 'Send it?', choices: ['Allow'], at: NOON - 60_000 }); await n.c.tick(); assert.equal(n.pushed.length, 0, 'he is at the Mac');
  const q = rig({ quiet: () => true }); q.asks.push({ id: 'a1', text: 'x', choices: ['Allow'], at: NOON - 60_000 }); await q.c.tick(); assert.equal(q.pushed.length, 0, 'a focus block');
  assert.equal(r.c.choose('a1', 'Allow'), true); assert.equal(r.c.choose('a1', 'Everything'), false); assert.equal(r.c.choose('zz', 'Allow'), false);
});
test('planned calls: once, daily, and never hours late', async () => {
  const r = rig(); await r.c.run(k('call me every day at 1 pm with my briefing')); assert.equal(r.config.callPlans.length, 1); r.go(3_610_000); await r.c.tick(); await wait(2); assert.equal(r.pushed.length, 1); assert.equal(new Date(r.config.callPlans[0].at).getDate(), 24);
  const l = rig(); await l.c.run(k('call me in 10 minutes')); l.go(3 * 36e5); await l.c.tick(); assert.equal(l.pushed.length, 0); assert.equal(l.config.callPlans.length, 0);
});
test('when the work is done', async () => { const r = rig(); await r.c.run(k('call me when the scout is done')); r.c.finished('Best budget keyboards'); await wait(5); assert.match(r.pushed[0].body, /Best budget keyboards is done/); r.c.finished('Another'); assert.equal(r.pushed.length, 1); });
test('the Mac’s idle time', () => { assert.equal(readIdle('  | "HIDIdleTime" = 61000000000'), 61000); assert.equal(readIdle('nothing'), 0); });

test('jobs for the iPhone, and what is not one', () => {
  assert.equal(parsePhoneJob('Open Waze on my phone').link.href, 'waze://'); assert.equal(parsePhoneJob('open waze', { onPhone: true }).link.href, 'waze://'); assert.equal(parsePhoneJob('Open Notes', { onPhone: true }), null, 'a Mac app stays on the Mac'); assert.equal(parsePhoneJob('open waze'), null);
  assert.match(parsePhoneJob('navigate to Dizengoff Center', { onPhone: true }).link.href, /^https:\/\/waze\.com\/ul\?q=Dizengoff%20Center/); assert.deepEqual([parsePhoneJob('call mom', { onPhone: true }).person, parsePhoneJob('call mom')], ['mom', null]);
  const t = parsePhoneJob('on my phone text Guy that I am late'); assert.deepEqual([t.person, t.text, t.how], ['Guy', 'I am late', 'sms']); assert.equal(parsePhoneJob('like the last post on Instagram on my iPhone').job, 'like the last post on Instagram');
  for (const x of ['send a notification to my phone', 'what is on my phone', 'pair my phone', 'my phone is old']) assert.equal(parsePhoneJob(x), null, x);
  assert.equal(world('052-123 4567'), '972521234567'); assert.equal(world('+1 (555) 555-0142'), '15555550142'); assert.equal(digits('+972 52-1'), '+972521'); assert.ok(LINK_OK.test('tel:1')); assert.ok(!LINK_OK.test('javascript:alert(1)'));
});
test('a message is written and handed over, never sent; two people with one name are asked about', async () => {
  const given = [], people = { Guy: [{ name: 'Guy', phones: [{ value: '052-1234567' }] }], Dan: [{ name: 'Dan A', phones: [{ value: '1' }] }, { name: 'Dan B', phones: [{ value: '2' }] }] };
  const h = createPhoneHand({ contacts: { find: async (n) => ({ ok: true, matches: people[n] ?? [] }) }, give: async (x) => { given.push(x); return true; }, atMac: async () => false });
  assert.match(await h.run(parsePhoneJob('on my phone text Guy that I am late')), /press “Open the message to Guy”/); assert.equal(given[0].link.href, 'sms:0521234567&body=I%20am%20late'); assert.match(await h.run(parsePhoneJob('call Dan', { onPhone: true }), { onPhone: true }), /Which one/); assert.match(await h.run(parsePhoneJob('call Zed', { onPhone: true }), { onPhone: true }), /did not find/);
  assert.match(await h.run(parsePhoneJob('like the last post on my phone', { onPhone: true }), { onPhone: true }), /iPhone Mirroring/);
  const m = createPhoneHand({ contacts: { find: async () => null }, give: async () => true, atMac: async () => true, mirror: async (j) => `Did: ${j}` }); assert.equal(await m.run(parsePhoneJob('open Waze on my phone')), 'Did: open Waze');
});

test('the phone app: the ring reaches the page, only a paired phone may press, and his voice comes first', async () => {
  const config = { mobileOn: true }, acts = []; let ring = null;
  const m = createMobile({ getConfig: () => config, setConfig: (p) => Object.assign(config, p), pages: PAGES, port: 0, hear: async () => '', channel: (o) => createPhone({ ...o, wrap: (t) => wrapAppText(t, 'Inbal'), echoes: false, runTurn: async () => ({ reply: '' }) }),
    rings: { view: () => ({ ring, missed: null }), act: async (x) => { acts.push(x); return x.id === 'r1'; }, choose: (id, v) => id === 'a1' && v === 'Allow' }, needs: () => [{ id: 'a1', text: 'OK?', choices: ['Allow'] }] });
  await m.listen(); const base = `http://127.0.0.1:${m.port}`, H = { 'x-jarvis': '1', 'content-type': 'application/json' }, post = (p, b, c) => fetch(base + p, { method: 'POST', headers: { ...H, ...(c ? { cookie: c } : {}) }, body: JSON.stringify(b) });
  try {
    assert.equal((await post('/api/ring', { id: 'r1', do: 'answer' })).status, 401); assert.equal(acts.length, 0);
    const r = await post('/api/pair', { code: m.code() }), cookie = r.headers.get('set-cookie').split(';')[0]; ring = { id: 'r1', why: 'Your briefing' }; m.wake();
    const j = await (await fetch(`${base}/api/messages?after=0`, { headers: { ...H, cookie } })).json(); assert.deepEqual(j.ring, ring); assert.equal(j.needs[0].id, 'a1');
    assert.equal((await post('/api/ring', { id: 'r1', do: 'answer' }, cookie)).status, 200); assert.equal((await post('/api/ring', { id: 'old', do: 'answer' }, cookie)).status, 409);
    assert.equal((await post('/api/ring', { id: 'a1', do: 'choose', value: 'Allow' }, cookie)).status, 200); assert.equal((await post('/api/ring', { id: 'a1', do: 'choose', value: 'Else' }, cookie)).status, 409);
    let gate; await m.talk(async (ctx) => { gate = ctx.approve(); return { reply: 'Hello Inbal.' }; }); assert.equal(gate, false, 'nothing in his own call is approved by itself');
    await m.give({ text: 'Ready.', link: { label: 'Open Waze', href: 'waze://' } }); const l = await (await fetch(`${base}/api/messages?after=0&rev=-1`, { headers: { ...H, cookie } })).json(); assert.equal(l.messages.at(-1).link.href, 'waze://'); assert.equal(l.messages.at(-2).text, 'Hello Inbal.');
  } finally { await m.stop().catch(() => {}); }
});
test('a background progress sentence uses its matching audio on an active phone line', () => {
  const m = createMobile({ getConfig: () => ({ mobileOn: false }), setConfig() {}, pages: PAGES, hear: async () => '', channel: () => ({}) });
  const sent = []; const connection = m.attach({ sound: x => sent.push(x), tell() {}, hangUp() {} });
  const pcm = Buffer.alloc(480);
  assert.equal(m.callProgress('Still checking the current step.', [{ pcm, rate: 24000 }]), true);
  assert.equal(sent[0].pcm, pcm); assert.equal(sent[1].end, true);
  connection.detach();
  assert.equal(m.callProgress('No call now.', [{ pcm, rate: 24000 }]), false);
});
