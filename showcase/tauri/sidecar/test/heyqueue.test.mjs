// "He is still working on it": one message that waited for Allow used to hold up every question after it for a hundred seconds, and the late answers then came
// to the wrong questions. Now each question gets its own answer, and whatever hangs is let go.
import assert from 'node:assert/strict'; import test from 'node:test';
import { createMobile } from '../mobile.mjs'; import { createPhone } from '../phone.mjs'; import { PAGES } from '../mobilepage.mjs';
const zz = (ms) => new Promise((r) => setTimeout(r, ms));
async function rig(answer, { heyMs = 1500, askMs = 60_000, now } = {}) {
  const cfg = {}, begun = []; let m; const hey = { allowed: () => true, take: () => true, begin: () => begun.push(1) };
  m = createMobile({ getConfig: () => cfg, setConfig: (p) => Object.assign(cfg, p), pages: PAGES, port: 0, askMs, heyMs, hey, ...(now ? { now } : {}), tailscale: { host: async () => ({ state: 'ok', name: 'm.ts.net' }), serve: async () => ({ ok: true, https: 443 }), stop: async () => ({ ok: true }) }, channel: (o) => createPhone({ ...o, minPollMs: 0, echoes: false, rateIn: 240, rateOut: 480, runTurn: (t, ctx) => m.turn(ctx, () => answer(String(t).split('\n').at(-1), ctx)) }) });
  await m.start(); let cookie = ''; const post = async (p, b) => { const r = await fetch(`http://127.0.0.1:${m.port}/api/${p}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-jarvis': '1', cookie }, body: JSON.stringify(b) }); return [r.status, await r.json(), r]; };
  const pr = await post('pair', { code: m.view().code }); cookie = pr[2].headers.get('set-cookie').split(';')[0]; const list = async () => (await (await fetch(`http://127.0.0.1:${m.port}/api/messages?after=0`, { headers: { 'x-jarvis': '1', cookie } })).json());
  return { m, begun, post, list, ask: async (text, n) => (await post('hey', { text, ...(n ? { n: String(n) } : {}) }))[1] };
}
test('something else asked while a message waits for Allow: answered at once, and the message is not sent', async () => {
  const said = []; const r = await rig(async (t, ctx) => { if (/^text/.test(t)) { const v = await ctx.decide({ question: `${t}?` }); said.push([t, v]); return { reply: v ? 'Sent.' : 'Not sent. You did not press Allow.' }; } return { reply: `Answer to ${t}` }; });
  try {
    assert.match((await r.ask('text Erez hi')).say, /needs your OK/); let t0 = Date.now(); assert.deepEqual(await r.ask('what time is it'), { say: 'Answer to what time is it' }); assert.ok(Date.now() - t0 < 700, 'no waiting'); assert.deepEqual(said, [['text Erez hi', false]]);
    assert.match((await r.ask('text Mom hi')).say, /needs your OK/); assert.deepEqual(await r.ask('yes'), { say: 'Open Jarvis on your phone and press Allow. I can’t take a spoken yes for that.', end: '1' }); assert.equal((await r.list()).needs.length, 1, 'still there to press');
    assert.deepEqual(await r.ask('no'), { say: 'Not sent. You did not press Allow.' }); assert.equal((await r.list()).needs.length, 0);
    assert.match((await r.ask('text Dad hi')).say, /needs your OK/); assert.deepEqual(await r.ask('cancel'), { say: 'OK. I did nothing.', end: '1' }); await zz(30); assert.deepEqual(said.at(-1), ['text Dad hi', false]);
    // the press itself still works
    const p = r.ask('text Noa hi'); assert.match((await p).say, /needs your OK/); const id = (await r.list()).needs[0].id; await r.post('ring', { do: 'choose', id, value: 'Allow' }); await zz(30); assert.deepEqual(said.at(-1), ['text Noa hi', true]); assert.equal((await r.list()).messages.at(-1).text, 'Sent.');
  } finally { await r.m.stop(); }
});
test('each question gets its own answer; the same question twice is answered once', async () => {
  let runs = 0; const r = await rig(async (t) => { runs++; if (/slow/.test(t)) await zz(900); return { reply: `Answer to ${t}` }; }, { heyMs: 120 });
  try {
    assert.match((await r.ask('a slow one')).say, /takes longer/); assert.match((await r.ask('A slow one')).say, /takes longer|Answer to a slow one/i); await zz(700); assert.equal(runs, 1, 'not done twice');
    assert.match((await r.ask('another slow one')).say, /takes longer/); await zz(600); const q = await r.ask('quick'); assert.deepEqual(q, { say: 'Answer to quick' }, 'never the late answer to the one before'); assert.ok((await r.list()).messages.some((x) => x.text === 'Answer to another slow one'));
  } finally { await r.m.stop(); }
});
test('an answer that fails says why; one that hangs on a silent model is let go', async () => {
  let later = 0, stopped = 0; const r = await rig(async (q, ctx) => { if (/hang/.test(q)) { await new Promise((res) => { ctx.stop = () => { stopped++; res(); }; }); return { reply: '' }; } if (/bad/.test(q)) return { reply: '', failed: true, why: 'Gemini’s free limit for today is used up.' }; if (/odd/.test(q)) return { reply: '', failed: true }; return { reply: 'Fine.' }; }, { heyMs: 150, now: () => Date.now() + later });
  try {
    assert.deepEqual(await r.ask('a bad one'), { say: 'Gemini’s free limit for today is used up.' }); assert.deepEqual(await r.ask('an odd one'), { say: "I couldn't answer that just now." });
    assert.match((await r.ask('this will hang')).say, /takes longer/); later += 30_000; assert.deepEqual(await r.ask('are you there'), { say: 'Fine.' }); assert.equal(stopped, 1);
  } finally { await r.m.stop(); }
});
test('a new conversation does not finish the message of an earlier one', async () => {
  const r = await rig(async (t) => ({ reply: `ok ${t}` })); try { await r.ask('one', 1); assert.equal(r.begun.length, 1); await r.ask('two', 2); assert.equal(r.begun.length, 1); await r.ask('thanks', 3); assert.equal(r.begun.length, 2); await r.ask(''); assert.equal(r.begun.length, 3); } finally { await r.m.stop(); }
});
