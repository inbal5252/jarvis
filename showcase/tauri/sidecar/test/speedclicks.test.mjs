import assert from 'node:assert/strict';
import { GeminiLive, silenceFor } from '../geminilive.mjs';
import { reusableShot, shotMap, toScreen, SHOT_REUSE_MS, SCREEN_SHOT_REUSE_MS } from '../pointing.mjs';
import { searchText } from '../tools.mjs';
import { oneShot, clearPlanFails, planFailed, PLAN_FAIL_MS, notePlanFail } from '../brain.mjs';

// 1. silence: short after a tool result, long otherwise
assert.equal(silenceFor({ silenceMs: 45000, toolSilenceMs: 12000, toolReturned: true }), 12000);
assert.equal(silenceFor({ silenceMs: 45000, toolSilenceMs: 12000, toolReturned: false }), 45000);
assert.equal(silenceFor({ silenceMs: 5000, toolSilenceMs: 12000, toolReturned: true }), 5000);

// 1b. a live turn: tool result sent, model silent -> the result is resent once, then the socket closes with the honest error
{
  const pcm = Buffer.from(new Int16Array(4).fill(1).buffer).toString('base64');
  const made = [];
  class WS {
    constructor() { this.sent = []; this.readyState = 0; this.l = {}; made.push(this); queueMicrotask(() => { this.readyState = 1; this.emit('open', {}); }); }
    addEventListener(t, f) { (this.l[t] ??= []).push(f); }
    emit(t, ev) { for (const f of this.l[t] ?? []) f(ev); }
    server(o) { this.emit('message', { data: JSON.stringify(o) }); }
    send(d) { const m = JSON.parse(d); this.sent.push(m); queueMicrotask(() => {
      if (m.setup) return this.server({ setupComplete: {} });
      if (m.clientContent?.turnComplete && !this.called) { this.called = true; this.server({ toolCall: { functionCalls: [{ id: 'c1', name: 'get_context', args: {} }] } }); }
      // after the toolResponse: nothing at all (a stall); on the resend (2nd toolResponse) answer
      if (m.toolResponse) { this.tr = (this.tr ?? 0) + 1; if (this.tr === 2 && this.answerOnResend) { this.server({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: pcm } }] } } }); this.server({ serverContent: { turnComplete: true } }); } }
    }); }
    close(code = 1000) { if (this.readyState === 3) return; this.readyState = 3; this.emit('close', { code, reason: '' }); }
  }
  const run = async (answerOnResend) => {
    made.length = 0; WS.prototype.answerOnResend = answerOnResend;
    const s = new GeminiLive({ getKey: async () => 'k', model: 'gemini-3.8-live', system: 's', WebSocketImpl: WS, silenceMs: 5000, toolSilenceMs: 60, firstResponseMs: 5000 });
    const t0 = Date.now(); let err = null; const ev = [];
    try { for await (const e of s.turn('what is on', { runTool: async () => ({ text: 'ctx ok', isError: false, images: [] }) })) ev.push(e); } catch (e) { err = e; }
    return { err, ms: Date.now() - t0, sock: made[0], ev };
  };
  let r = await run(false);
  assert.ok(r.err && /stopped answering/i.test(r.err.message), 'still honest when nothing comes back');
  assert.ok(r.ms < 1500, `gave up after the short silence, not 5 s (${r.ms})`);
  assert.equal(r.sock.sent.filter((m) => m.toolResponse).length, 2, 'the tool result was resent once');
  r = await run(true);
  assert.ok(!r.err, 'a stall that the resend cures ends normally'); assert.ok(r.ev.some((e) => e.type === 'audio'));
}

// 3. shot reuse
const shot = (o) => ({ turn: 3, at: 1000, win: 7, ...o });
assert.equal(reusableShot(shot(), 1000 + SHOT_REUSE_MS, 4), true, 'window shot, 30 s old, new request');
assert.equal(reusableShot(shot(), 1000 + SHOT_REUSE_MS + 1, 4), false, 'too old');
assert.equal(reusableShot(shot({ win: null }), 1000 + SCREEN_SHOT_REUSE_MS, 4), true);
assert.equal(reusableShot(shot({ win: null }), 1000 + SCREEN_SHOT_REUSE_MS + 1, 4), false, 'screen shots live shorter');
assert.equal(reusableShot(shot({ used: true }), 1100, 4), false, 'something was clicked since');
assert.equal(reusableShot(shot({ unmapped: true }), 1100, 4), false);
assert.equal(reusableShot(null, 1100, 4), false);
assert.equal(reusableShot(shot({ at: undefined }), 1100, 4), false);

// 4. one mapping for draw and click_at: retina 2x window at (100,50) 1000x600 pt shown as a 1000x600 image, and a downscaled 500x300 one
{
  const px = shotMap([100, 50, 1000, 600], 1000, 600);
  assert.deepEqual(toScreen(px, 795, 40), [895, 90]);
  const down = shotMap([100, 50, 1000, 600], 500, 300);
  assert.deepEqual(toScreen(down, 397.5, 20), [895, 90], 'downscaled image: same screen point');
  const grid = shotMap([100, 50, 1000, 600], 800, 480, 'norm1000');
  assert.deepEqual(toScreen(grid, 795, 66.667), [895, 90], '0-1000 grid maps to the same point');
  // an offset between two answers for the same icon is the model's, not the mapping's: y 40 vs 31 differ by exactly 9 points
  assert.equal(toScreen(px, 795, 40)[1] - toScreen(px, 795, 31)[1], 9);
}

// 2. search_files cap
{
  const calls = [];
  const partial = async (cmd, args, o) => { calls.push(o); return { err: Object.assign(new Error('x'), { killed: true, signal: 'SIGTERM' }), stdout: 'a.txt:1:tax', stderr: '' }; };
  const out = await searchText('tax', '/d', partial, 5000);
  assert.equal(calls[0].timeout, 5000); assert.match(out, /a\.txt:1:tax/); assert.match(out, /Stopped after 5s.*partial/);
  const none = await searchText('tax', '/d', async () => ({ err: Object.assign(new Error('x'), { killed: true, signal: 'SIGTERM' }), stdout: '', stderr: '' }), 5000);
  assert.match(none, /Stopped after 5s.*incomplete/);
  assert.equal(await searchText('tax', '/d', async () => ({ err: { code: 1 }, stdout: '', stderr: '' })), 'No matches.');
}

// 5. oneShot remembers a plan refusal
{
  const { summaryModelFor } = await import('../brain.mjs');
  const cheap = summaryModelFor('anthropic', 'claude-opus-4-1'); // whatever side model gg-core picks for this one
  clearPlanFails(); const tried = [];
  const run = async (o) => { tried.push(o.model); if (o.model === cheap && cheap !== 'claude-opus-4-1') throw new Error('This model is not available on your plan'); return 'ok'; };
  const o = { provider: 'anthropic', model: 'claude-opus-4-1', run };
  if (cheap !== o.model) {
    await oneShot(o); assert.deepEqual(tried, [cheap, o.model], 'first call tries the side model, then falls back');
    tried.length = 0; await oneShot(o); assert.deepEqual(tried, [o.model], 'second call skips the refused side model');
    clearPlanFails(); tried.length = 0; await oneShot(o); assert.equal(tried[0], cheap, 'the memory can expire');
  }
  notePlanFail('zzz', 1000); assert.ok(planFailed('zzz', 1000 + PLAN_FAIL_MS - 1)); assert.ok(!planFailed('zzz', 1000 + PLAN_FAIL_MS));
}
console.log('speedclicks ok');
