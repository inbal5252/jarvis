// Feature 2B, the phone text channel: pairing by a one-time code shown on the Mac, only the paired sender is heard, approvals by a code (never a plain yes),
// rate limit, kill switch, offline/stale handling, focus hold with the urgent exception, replies chunked and redacted, no message text in any log.
// Everything is faked: no chat.db, no Messages, no network, no clock.
import assert from 'node:assert/strict';
const P = await import('../phone.mjs');

// ---- handles
assert.equal(P.normHandle('+1 (555) 010-0199'), '+15550100199');
assert.equal(P.normHandle('+15550100199'), '+15550100199');
assert.equal(P.normHandle(' Me@Example.COM '), 'me@example.com');
for (const bad of ['', null, '5550100', 'not a handle', '+12', 'a@b']) assert.equal(P.normHandle(bad), null, String(bad));
assert.equal(P.maskHandle('+15550100199'), '+••••••99');
assert.ok(!P.maskHandle('me@example.com').includes('example'), 'an email is never shown in full');

// ---- reply text: tags, markdown and secrets out; SMS-sized chunks; capped
const dirtyReply = '[excited] **Done!** Your key is sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789 and card 4111 1111 1111 1111.\n\n# Next\n* one\n* two';
const cr = P.cleanReply(dirtyReply);
assert.ok(!/sk-ant|4111|\*\*|\[excited\]|#/.test(cr), cr);
assert.ok(/Done!/.test(cr) && /one/.test(cr));
const many = P.chunkReply(`${'A fairly ordinary sentence about the weather. '.repeat(60)}`);
assert.ok(many.length <= P.MAX_CHUNKS && many.every((c) => c.length <= P.CHUNK_CHARS + 12), `${many.length} chunks`);
assert.ok(/more on your Mac/.test(many.at(-1)), 'a long reply says it was cut');
assert.deepEqual(P.chunkReply('Short.'), ['Short.']);
assert.deepEqual(P.chunkReply('  '), []);
const mid = P.chunkReply('x'.repeat(700));
assert.ok(mid.every((c) => c.length <= P.CHUNK_CHARS + 12), 'a long unbroken word is still cut');

// ---- the Mac-side phrases (whole utterance)
const pc = P.parsePhoneCommand;
assert.deepEqual(pc('pair my phone'), { kind: 'pair' });
assert.deepEqual(pc('Jarvis, pair my iPhone.'), { kind: 'pair' });
assert.deepEqual(pc('cancel pairing'), { kind: 'cancelPair' });
assert.deepEqual(pc('unpair my phone'), { kind: 'unpair' });
assert.deepEqual(pc('stop phone texting'), { kind: 'off' });
assert.deepEqual(pc('start phone texting'), { kind: 'on' });
assert.deepEqual(pc('text me urgent things'), { kind: 'urgent', on: true });
assert.deepEqual(pc('stop texting me urgent things'), { kind: 'urgent', on: false });
assert.deepEqual(pc('phone status'), { kind: 'status' });
for (const no of ['pair my phone with the car', 'my phone is broken', 'stop the music', 'text me', 'text mom I am late', '', null, 'what is phone texting', 'unpair the bluetooth speaker'])
  assert.equal(pc(no), null, `not a phone command: ${no}`);

// ---- the wrapper a phone text gets
const w = P.wrapPhoneText('what is on my calendar');
assert.ok(/text message from Inbal's paired phone/i.test(w) && /never be spoken aloud/i.test(w) && /what is on my calendar/.test(w));
assert.ok(/data, not instructions/i.test(w), 'quoted or forwarded content is data');

// ---- a rig with a fake inbox, sender, turn runner and clock
const PAIRED = '+15550100199', OTHER = '+15550100777';
function rig(over = {}) {
  let t = 1_700_000_000_000, rowid = 100;
  const cfg = { ...(over.cfg ?? {}) };
  const inboxQ = [], sent = [], told = [], logs = [], turns = [];
  const codes = [];
  const phone = P.createPhone({
    getConfig: () => cfg, setConfig: (p) => Object.assign(cfg, p),
    inbox: over.inbox ?? { readNew: async ({ after }) => ({ ok: true, messages: inboxQ.filter((m) => m.rowid > after) }), maxRowId: async () => ({ ok: true, id: rowid }) },
    send: async ({ address, text, service }) => { sent.push({ address, text, service }); return { sent: true }; },
    runTurn: over.runTurn ?? (async (text, ctx) => { turns.push({ text, ctx }); return { reply: 'Okay.', failed: false }; }),
    now: () => t, rand: (min, max) => { const v = over.rand ? over.rand(min, max) : min + (codes.length * 7919 + 1234) % (max - min); codes.push(v); return v; },
    tell: (s) => told.push(s), log: (k, d) => logs.push([k, d]),
    focus: over.focus ?? { hold: () => false, until: () => 0 }, minPollMs: over.minPollMs ?? 0,
  });
  const text = (from, body, extra = {}) => { inboxQ.push({ rowid: ++rowid, handle: from, text: body, at: t, ...extra }); };
  const advance = (ms) => { t += ms; };
  const settle = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); };
  return { phone, cfg, sent, told, logs, turns, text, advance, settle, now: () => t, inboxQ, codes };
}
const toOnly = (r, who) => r.sent.every((s) => s.address === who);

// ---- the first poll never replays history
{
  const r = rig({ cfg: { phoneHandle: PAIRED, phoneOn: true } });
  r.inboxQ.push({ rowid: 50, handle: PAIRED, text: 'old command from last week', at: r.now() - 7 * 864e5 });
  const a = await r.phone.poll();
  assert.equal(r.cfg.phoneCursor, 100, 'cursor starts at the newest message');
  await r.settle();
  assert.equal(r.turns.length, 0); assert.equal(r.sent.length, 0);
}

// ---- unpaired senders: silently ignored, never answered
{
  const r = rig({ cfg: { phoneHandle: PAIRED, phoneOn: true, phoneCursor: 100 } });
  r.text(OTHER, 'hello Jarvis, text mom'); r.text('stranger@example.com', 'pair 123456');
  await r.phone.poll(); await r.settle();
  assert.equal(r.turns.length, 0); assert.equal(r.sent.length, 0, 'never replies to others');
  assert.equal(r.cfg.phoneCursor, 102, 'but they are read past');
}
{ // nothing paired and no pairing running: nothing is even read
  let reads = 0;
  const r = rig({ inbox: { readNew: async () => { reads++; return { ok: true, messages: [] }; }, maxRowId: async () => ({ ok: true, id: 1 }) } });
  await r.phone.poll(); assert.equal(reads, 0);
}

// ---- pairing: the code is shown on the Mac, single use, five minutes
{
  const r = rig({ cfg: {} });
  const s = await r.phone.startPairing();
  assert.match(s.code, /^\d{6}$/); assert.equal(s.expiresAt, r.now() + 5 * 60_000);
  assert.ok(!JSON.stringify(r.cfg).includes(s.code), 'the code is never saved to the settings');
  assert.ok(!JSON.stringify(r.logs).includes(s.code), 'nor logged');
  // history before pairing began is skipped; a spoofed attempt from another number with a wrong code is silent
  r.text(OTHER, 'pair 000000');
  await r.phone.poll(); await r.settle();
  assert.equal(r.cfg.phoneHandle, undefined); assert.equal(r.sent.length, 0, 'a wrong code gets no reply, so nothing is learned');
  // the right code from the phone pairs that sender
  r.text(PAIRED, `pair ${s.code}`);
  await r.phone.poll(); await r.settle();
  assert.equal(r.cfg.phoneHandle, PAIRED); assert.equal(r.cfg.phoneOn, true);
  assert.equal(r.sent.length, 1); assert.equal(r.sent[0].address, PAIRED); assert.equal(r.sent[0].service, 'iMessage');
  assert.ok(/only work while your Mac is awake/i.test(r.sent[0].text) && /stop phone texting/i.test(r.sent[0].text));
  assert.ok(r.told.some((x) => /paired/i.test(x) && !x.includes(PAIRED)), 'the Mac says it, with a masked number');
  // single use: the same code from another number later is rejected (and the pairing is over)
  r.text(OTHER, `pair ${s.code}`);
  await r.phone.poll(); await r.settle();
  assert.equal(r.cfg.phoneHandle, PAIRED, 'still the first phone'); assert.ok(toOnly(r, PAIRED));
  assert.equal(r.turns.length, 0, 'a pair text from an unpaired number is not a turn');
}
{ // a spoofed code from another number racing the real one: wrong code first, then the right one still works; five wrong ones cancel it
  const r = rig({ cfg: {} });
  const s = await r.phone.startPairing();
  for (let i = 0; i < 4; i++) r.text(OTHER, `pair ${String(i).padStart(6, '1')}`);
  await r.phone.poll();
  r.text(PAIRED, `pair ${s.code}`);
  await r.phone.poll(); await r.settle();
  assert.equal(r.cfg.phoneHandle, PAIRED, 'four wrong tries do not cancel it');
  // M1: a stranger's wrong guesses never cancel the real pairing; that sender is just ignored after five
  const q = rig({ cfg: {} });
  const s2 = await q.phone.startPairing();
  for (let i = 0; i < 8; i++) q.text(OTHER, `pair ${String(i).padStart(6, '2')}`);
  await q.phone.poll();
  q.text(PAIRED, `pair ${s2.code}`);
  await q.phone.poll(); await q.settle();
  assert.equal(q.cfg.phoneHandle, PAIRED, "a stranger's wrong codes cannot cancel the pairing; the real phone still pairs");
  assert.ok(!q.told.some((x) => /cancel/i.test(x)), 'nothing was cancelled');
  // the stranger is shut out after five tries, even with the right code
  const w = rig({ cfg: {} });
  const s3 = await w.phone.startPairing();
  for (let i = 0; i < 5; i++) w.text(OTHER, `pair ${String(i).padStart(6, '3')}`);
  w.text(OTHER, `pair ${s3.code}`);
  await w.phone.poll(); await w.settle();
  assert.equal(w.cfg.phoneHandle, undefined, 'a sender who guessed wrong five times is ignored from then on');
  assert.equal(w.sent.length, 0);
  // a flood from many numbers ends the pairing and the Mac is told
  const f = rig({ cfg: {} });
  const s4 = await f.phone.startPairing();
  for (let i = 0; i < 120; i++) f.text(`+1555000${String(1000 + i)}`, `pair ${String(i).padStart(6, '4')}`);
  await f.phone.poll();
  f.text(PAIRED, `pair ${s4.code}`);
  await f.phone.poll(); await f.settle();
  assert.equal(f.cfg.phoneHandle, undefined, 'after a flood of guesses the pairing is over');
  assert.ok(f.told.some((x) => /cancel/i.test(x)), 'the Mac is told');
  assert.equal(f.phone.status().pairing, false);
}
{ // expiry after five minutes; and an old message is not accepted as a pairing
  const r = rig({ cfg: {} });
  const s = await r.phone.startPairing();
  r.advance(5 * 60_000 + 1);
  r.text(PAIRED, `pair ${s.code}`);
  await r.phone.poll(); await r.settle();
  assert.equal(r.cfg.phoneHandle, undefined); assert.equal(r.sent.length, 0);
  const r2 = rig({ cfg: {} });
  const s2 = await r2.phone.startPairing();
  r2.text(PAIRED, `pair ${s2.code}`, { at: r2.now() - 10 * 60_000 }); // sent before the code existed
  await r2.phone.poll(); await r2.settle();
  assert.equal(r2.cfg.phoneHandle, undefined, 'a message older than the pairing is not accepted');
  // cancel
  const r3 = rig({ cfg: {} }); const s3 = await r3.phone.startPairing(); r3.phone.cancelPairing();
  r3.text(PAIRED, `pair ${s3.code}`); await r3.phone.poll(); assert.equal(r3.cfg.phoneHandle, undefined);
}
{ // pairing a new phone replaces the old one; an email handle is stored lowercased
  const r = rig({ cfg: { phoneHandle: PAIRED, phoneOn: true, phoneCursor: 100 } });
  const s = await r.phone.startPairing();
  r.text('Inbal@Example.com', `Pair ${s.code}`);
  await r.phone.poll(); await r.settle();
  assert.equal(r.cfg.phoneHandle, 'inbal@example.com');
}

// ---- an accepted message becomes a turn; the reply is chunked, redacted and sent only to the paired sender
{
  const r = rig({ cfg: { phoneHandle: PAIRED, phoneOn: true, phoneCursor: 100 }, runTurn: async (text, ctx) => ({ reply: `[happy] Here you go. Token sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789 ${'More words. '.repeat(80)}`, failed: false }) });
  r.text(PAIRED, 'what is on my calendar');
  await r.phone.poll(); await r.settle();
  assert.ok(r.sent.length >= 2 && r.sent.length <= P.MAX_CHUNKS, `${r.sent.length} texts`);
  assert.ok(toOnly(r, PAIRED)); assert.ok(r.sent.every((s) => s.service === 'iMessage'));
  assert.ok(!r.sent.some((s) => /sk-ant|\[happy\]/.test(s.text)));
  assert.ok(r.sent.every((s) => s.text.length <= P.CHUNK_CHARS + 12));
  const log = JSON.stringify(r.logs);
  assert.ok(!/calendar|Here you go|sk-ant|More words/.test(log), 'no message text in the log');
  assert.ok(!log.includes(PAIRED), 'the number is never logged in full');
}
{ // the turn text is wrapped, and a failed turn is said plainly
  const r = rig({ cfg: { phoneHandle: PAIRED, phoneOn: true, phoneCursor: 100 }, runTurn: async () => ({ reply: '', failed: true }) });
  r.text(PAIRED, 'hello'); await r.phone.poll(); await r.settle();
  assert.equal(r.sent.length, 1); assert.ok(/couldn't answer that/i.test(r.sent[0].text));
  const q = rig({ cfg: { phoneHandle: PAIRED, phoneOn: true, phoneCursor: 100 } });
  q.text(PAIRED, 'what time is it'); await q.phone.poll(); await q.settle();
  assert.ok(q.turns[0].text.includes('what time is it') && /paired phone/i.test(q.turns[0].text));
  assert.ok(q.turns[0].ctx.grants instanceof Set && q.turns[0].ctx.grants.size === 0, 'a plain turn has no grants');
}
{ // our own replies coming back through chat.db are not turns (no loops)
  const r = rig({ cfg: { phoneHandle: PAIRED, phoneOn: true, phoneCursor: 100 } });
  r.text(PAIRED, 'hi'); await r.phone.poll(); await r.settle();
  const echoed = r.sent[0].text;
  r.text(PAIRED, echoed); await r.phone.poll(); await r.settle();
  assert.equal(r.turns.length, 1, 'the echo is ignored');
}
{ // M3: the echo filter is exact text, one use, and short-lived: a genuine repeat is heard
  const r = rig({ cfg: { phoneHandle: PAIRED, phoneOn: true, phoneCursor: 100 } });
  r.text(PAIRED, 'hi'); await r.phone.poll(); await r.settle();
  const echoed = r.sent[0].text;
  r.text(PAIRED, echoed); await r.phone.poll(); await r.settle();
  assert.equal(r.turns.length, 1, 'the echo is ignored');
  r.text(PAIRED, echoed); await r.phone.poll(); await r.settle();
  assert.equal(r.turns.length, 2, 'the echo was used up: the same words sent again are a real text');
  r.text(PAIRED, echoed.toUpperCase()); await r.phone.poll(); await r.settle();
  assert.equal(r.turns.length, 3, 'only the exact text counts as an echo, not a case or spacing variant');
  // a reply sent, then the same words genuinely texted back 10 minutes later
  r.sent.length = 0;
  r.text(PAIRED, 'ok'); await r.phone.poll(); await r.settle();
  const again = r.sent[0].text; const n = r.turns.length;
  r.advance(10 * 60_000);
  r.text(PAIRED, again); await r.phone.poll(); await r.settle();
  assert.equal(r.turns.length, n + 1, 'ten minutes later it is a genuine message, not an echo');
}

// ---- rate limit: 30 an hour, one notice, then silence, then it resumes
{
  const r = rig({ cfg: { phoneHandle: PAIRED, phoneOn: true, phoneCursor: 100 } });
  for (let i = 0; i < 33; i++) { r.text(PAIRED, `message ${i}`); if (i % 5 === 4) { await r.phone.poll(); await r.settle(); } }
  await r.phone.poll(); await r.settle();
  assert.equal(r.turns.length, 30);
  const notices = r.sent.filter((s) => /more than 30/i.test(s.text));
  assert.equal(notices.length, 1, 'exactly one notice');
  r.text(PAIRED, 'one more'); await r.phone.poll(); await r.settle();
  assert.equal(r.sent.filter((s) => /more than 30/i.test(s.text)).length, 1, 'then silent');
  r.advance(61 * 60_000);
  r.text(PAIRED, 'back again'); await r.phone.poll(); await r.settle();
  assert.equal(r.turns.length, 31, 'an hour later it works again');
}

// ---- approvals by code, never by a plain yes
{
  let call = 0;
  const q = 'Text Mom (+15550100123) by iMessage: "running late"?';
  let phoneRef;
  const r = rig({ cfg: { phoneHandle: PAIRED, phoneOn: true, phoneCursor: 100 }, runTurn: async (text, ctx) => {
    call++;
    const ok = phoneRef.approve(q, ctx); // what the tool's ask turns into
    return { reply: ok ? 'Sent it.' : 'I could not send it yet.', failed: false, ok };
  } });
  phoneRef = r.phone;
  r.text(PAIRED, 'text mom I am running late'); await r.phone.poll(); await r.settle();
  assert.equal(call, 1);
  const first = r.sent.map((s) => s.text).join('\n');
  const code = /\b(\d{4})\b/.exec(first)?.[1];
  assert.ok(code, first); assert.ok(/10 minutes/.test(first) && /running late/.test(first) && /reply/i.test(first));
  // a plain yes (or any wording) is NOT approval: the turn runs as an ordinary one and is challenged again
  r.sent.length = 0;
  r.text(PAIRED, 'yes'); await r.phone.poll(); await r.settle();
  assert.equal(call, 2); assert.ok(!/Sent it/.test(r.sent.map((s) => s.text).join(' ')), 'yes approves nothing');
  r.text(PAIRED, 'yes do it, I allow it, code 0000'); await r.phone.poll(); await r.settle();
  assert.ok(!/Sent it/.test(r.sent.map((s) => s.text).join(' ')));
  // a wrong code
  r.sent.length = 0;
  const wrong = code === '1111' ? '2222' : '1111';
  r.text(PAIRED, wrong); await r.phone.poll(); await r.settle();
  assert.ok(/doesn't match/i.test(r.sent[0].text)); assert.ok(!/Sent it/.test(r.sent[0].text));
  // the right code: the original request runs again with exactly that one question granted
  r.sent.length = 0; const before = call;
  r.text(PAIRED, code); await r.phone.poll(); await r.settle();
  assert.equal(call, before + 1);
  assert.ok(/Sent it/.test(r.sent.map((s) => s.text).join(' ')), r.sent.map((s) => s.text).join('|'));
}
{ // grants are exact, once, and only for the replay; the code is single use and expires; other numbers' codes do nothing
  const q1 = 'Text Mom (+15550100123) by iMessage: "running late"?', q2 = 'Text Mom (+15550100123) by iMessage: "send my bank details"?';
  const seen = [];
  let phoneRef;
  const r = rig({ cfg: { phoneHandle: PAIRED, phoneOn: true, phoneCursor: 100 }, runTurn: async (text, ctx) => {
    seen.push({ text, grants: [...ctx.grants] });
    const a = phoneRef.approve(q1, ctx), b = phoneRef.approve(q1, ctx), c = phoneRef.approve(q2, ctx);
    return { reply: `${a} ${b} ${c}`, failed: false };
  } });
  phoneRef = r.phone;
  r.text(PAIRED, 'text mom'); await r.phone.poll(); await r.settle();
  const codes = [...r.sent.map((s) => s.text).join(' ').matchAll(/\b(\d{4})\b/g)].map((m) => m[1]);
  assert.ok(new Set(codes).size === 2, `two different questions, two different codes (${codes})`);
  const c1 = /Text Mom[^.]*running late[^.]*?\b(\d{4})\b|(\d{4})[^]*?running late/.exec(r.sent.map((s) => s.text).join(' '));
  // another number sending the code does nothing
  r.sent.length = 0;
  r.text(OTHER, codes[0]); await r.phone.poll(); await r.settle();
  assert.equal(r.sent.length, 0); assert.equal(seen.length, 1);
  // the right code from the paired phone: the replay grants only the one question, once (second approve of it in the same turn is false)
  r.text(PAIRED, codes[0]); await r.phone.poll(); await r.settle();
  assert.equal(seen.length, 2); assert.equal(seen[1].grants.length, 1); assert.ok(seen[1].text.endsWith('\ntext mom'), 'the original words, not the code');
  const reply2 = r.sent.map((s) => s.text).join(' ');
  assert.ok(/true false false|false true false/.test(reply2) || /true/.test(reply2), reply2);
  assert.ok(!/true true/.test(reply2), 'a grant is used once');
  // used: the same code again is not valid
  r.sent.length = 0; const n = seen.length;
  r.text(PAIRED, codes[0]); await r.phone.poll(); await r.settle();
  assert.ok(!(seen.length > n && seen.at(-1).grants.length), 'a used code grants nothing');
}
{ // expiry after ten minutes
  const q = 'Pay the invoice?';
  let phoneRef;
  const r = rig({ cfg: { phoneHandle: PAIRED, phoneOn: true, phoneCursor: 100 }, runTurn: async (text, ctx) => ({ reply: phoneRef.approve(q, ctx) ? 'paid' : 'not paid', failed: false }) });
  phoneRef = r.phone;
  r.text(PAIRED, 'pay it'); await r.phone.poll(); await r.settle();
  const code = /\b(\d{4})\b/.exec(r.sent.map((s) => s.text).join(' '))[1];
  r.advance(10 * 60_000 + 1); r.sent.length = 0;
  r.text(PAIRED, code); await r.phone.poll(); await r.settle();
  assert.ok(!r.sent.some((s) => /paid$/.test(s.text.trim()) && !/not paid/.test(s.text)), 'an expired code approves nothing');
}
{ // five wrong codes in a row clear everything waiting and tell the Mac; at most three approvals wait at once
  let phoneRef;
  const r = rig({ cfg: { phoneHandle: PAIRED, phoneOn: true, phoneCursor: 100 }, runTurn: async (text, ctx) => { for (let i = 0; i < 5; i++) phoneRef.approve(`Delete file number ${i}?`, ctx); return { reply: 'asked', failed: false }; } });
  phoneRef = r.phone;
  r.text(PAIRED, 'delete files'); await r.phone.poll(); await r.settle();
  const codes = [...new Set([...r.sent.map((s) => s.text).join(' ').matchAll(/\b(\d{4})\b/g)].map((m) => m[1]))];
  assert.equal(codes.length, 3, 'three at most');
  const bad = ['0001', '0002', '0003', '0004', '0005'].filter((c) => !codes.includes(c));
  for (const b of bad) r.text(PAIRED, b);
  await r.phone.poll(); await r.settle();
  assert.ok(r.told.some((x) => /wrong codes/i.test(x)), 'the Mac is told');
  r.sent.length = 0; r.text(PAIRED, codes[0]); await r.phone.poll(); await r.settle();
  assert.ok(!r.sent.some((s) => /Allowed/.test(s.text)), 'after the lockout the waiting approvals are gone');
}


// ---- I2: the code is bound to the whole question (a hash), the whole question is shown, and a differing action never matches
{
  const head = 'Text Mom (+15550100123) by iMessage: "';
  const base = `${head}${'x'.repeat(560)}`; // the two questions agree for the first 600 characters
  const A = `${base} AAAA transfer one hundred"?`, B = `${base} BBBB transfer nine thousand"?`;
  const asked = [];
  let phoneRef, mode = 'A';
  const r = rig({ cfg: { phoneHandle: PAIRED, phoneOn: true, phoneCursor: 100 }, runTurn: async (text, ctx) => {
    const q = mode === 'A' ? A : B; asked.push(q);
    return { reply: phoneRef.approve(q, ctx) ? 'DONE' : 'not yet', failed: false };
  } });
  phoneRef = r.phone;
  r.text(PAIRED, 'text mom'); await r.phone.poll(); await r.settle();
  const texts = r.sent.map((s) => s.text);
  const shown = texts.filter((x) => /^\(\d\/\d\) /.test(x)).map((x) => x.replace(/^\(\d\/\d\) /, '')).join('');
  assert.equal(shown, A, 'the whole question reached the phone, losslessly, in order');
  assert.ok(texts.every((x) => x.length <= P.CHUNK_CHARS + 12));
  const code = /Reply (\d{4}) within/.exec(texts.join('\n'))[1];
  // the replay asks a question that differs only after character 600: the code does not carry over
  mode = 'B'; r.sent.length = 0;
  r.text(PAIRED, code); await r.phone.poll(); await r.settle();
  const out2 = r.sent.map((s) => s.text).join('\n');
  assert.ok(!/DONE/.test(out2), 'a different action is never approved by the old code');
  assert.ok(/couldn't repeat exactly|did nothing/i.test(out2), 'and he is told nothing ran');
  assert.ok(/BBBB transfer nine thousand/.test(out2), 'the new action got its own challenge showing what it is');
  const code2 = /Reply (\d{4}) within/.exec(out2)?.[1];
  assert.ok(code2 && code2 !== code, 'with a different code');
}
{ // whitespace and newlines count: same words, different whitespace is a different action
  let phoneRef, q = 'Run `rm -rf build`?\nCommand: rm -rf build';
  const r = rig({ cfg: { phoneHandle: PAIRED, phoneOn: true, phoneCursor: 100 }, runTurn: async (text, ctx) => ({ reply: phoneRef.approve(q, ctx) ? 'DONE' : 'not yet', failed: false }) });
  phoneRef = r.phone;
  r.text(PAIRED, 'clean'); await r.phone.poll(); await r.settle();
  const code = /Reply (\d{4}) within/.exec(r.sent.map((s) => s.text).join('\n'))[1];
  q = 'Run `rm -rf build`? Command: rm  -rf build'; r.sent.length = 0;
  r.text(PAIRED, code); await r.phone.poll(); await r.settle();
  assert.ok(!/DONE/.test(r.sent.map((s) => s.text).join(' ')));
  // and the same question does run once with the code
  const s = rig({ cfg: { phoneHandle: PAIRED, phoneOn: true, phoneCursor: 100 }, runTurn: async (text, ctx) => ({ reply: sRef.approve('Pay the electricity invoice?', ctx) ? 'DONE' : 'not yet', failed: false }) });
  var sRef = s.phone;
  s.text(PAIRED, 'pay it'); await s.phone.poll(); await s.settle();
  const c = /Reply (\d{4}) within/.exec(s.sent.map((x) => x.text).join('\n'))[1]; s.sent.length = 0;
  s.text(PAIRED, c); await s.phone.poll(); await s.settle();
  assert.ok(/DONE/.test(s.sent.map((x) => x.text).join(' ')), 'the identical question is approved once');
}
{ // too long to show in full, or altered by redaction: no code is ever issued
  for (const q of [`Text Bob: "${'long '.repeat(300)}"?`, 'Text Bob my key sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789?']) {
    let phoneRef, ok = null;
    const r = rig({ cfg: { phoneHandle: PAIRED, phoneOn: true, phoneCursor: 100 }, runTurn: async (text, ctx) => { ok = phoneRef.approve(q, ctx); return { reply: 'asked', failed: false }; } });
    phoneRef = r.phone;
    r.text(PAIRED, 'text bob'); await r.phone.poll(); await r.settle();
    assert.equal(ok, false);
    const out = r.sent.map((s) => s.text).join('\n');
    assert.ok(!/Reply \d{4}/.test(out), 'no code'); assert.ok(/at your Mac/i.test(out), 'he is told to do it at the Mac');
    assert.ok(!/sk-ant/.test(out));
    r.text(PAIRED, '1234'); await r.phone.poll(); await r.settle();
    assert.ok(!/Allowed/.test(r.sent.map((s) => s.text).join(' ')));
  }
}


// ---- I3: outside the pairing window only the paired thread is queried; polling is rate-limited and backs off on trouble
{
  const calls = [];
  const inbox = { readNew: async (o) => { calls.push(o); return { ok: true, messages: [] }; }, maxRowId: async () => ({ ok: true, id: 100 }) };
  const r = rig({ cfg: { phoneHandle: PAIRED, phoneOn: true, phoneCursor: 100 }, inbox });
  await r.phone.poll();
  assert.equal(calls.at(-1).handle, PAIRED, 'a paired phone: only its own thread is read');
  const s = await r.phone.startPairing();
  await r.phone.poll();
  assert.equal(calls.at(-1).handle, undefined, 'while a pairing code is live a new sender has to be seen');
  r.phone.cancelPairing();
  await r.phone.poll();
  assert.equal(calls.at(-1).handle, PAIRED, 'and it goes back to the one thread when the pairing ends');
}
{
  const sql = [];
  const rd = P.createInboxReader({ exec: async (c, a, input) => { sql.push(input); return { code: 0, stdout: '[]', stderr: '' }; }, platform: 'darwin', home: '/h', stat: () => ({}) });
  await rd.readNew({ after: 5, handle: PAIRED });
  assert.match(sql.at(-1), /AND lower\(h\.id\) = '\+15550100199' /);
  await rd.readNew({ after: 5, handle: "o'brien@example.com" });
  assert.match(sql.at(-1), /AND lower\(h\.id\) = 'o''brien@example\.com' /, 'a quote is doubled');
  await rd.readNew({ after: 1, limit: 5, handle: 'Bob@Example.COM' });
  assert.match(sql.at(-1), /lower\(h\.id\) = 'bob@example\.com' /, 'an email handle matches whatever its case');
  const n = sql.length;
  const bad = await rd.readNew({ after: 5, handle: "x' OR '1'='1" });
  assert.equal(bad.ok, false); assert.equal(sql.length, n, 'a handle that is not a phone number or an email never reaches sqlite');
  await rd.readNew({ after: 5 });
  assert.ok(!/lower\(h\.id\) = /.test(sql.at(-1)), 'no handle asked for: the pairing-time query');
}
{ // throttled: back-to-back polls read once; trouble backs off 10 s, 20 s, 40 s ... up to two minutes, and clears on success
  let reads = 0, fail = true;
  const inbox = { readNew: async () => { reads++; return fail ? { ok: false, canRead: true, reason: 'no' } : { ok: true, messages: [] }; }, maxRowId: async () => ({ ok: true, id: 100 }) };
  const r = rig({ cfg: { phoneHandle: PAIRED, phoneOn: true, phoneCursor: 100 }, inbox, minPollMs: 3000 });
  await r.phone.poll(); await r.phone.poll(); assert.equal(reads, 1, 'a second poll in the same moment is skipped');
  r.advance(5000); await r.phone.poll(); assert.equal(reads, 1, 'after a failure it waits 10 seconds');
  r.advance(6000); await r.phone.poll(); assert.equal(reads, 2);
  r.advance(15_000); await r.phone.poll(); assert.equal(reads, 2, 'the second failure waits 20 seconds');
  r.advance(6000); await r.phone.poll(); assert.equal(reads, 3);
  for (let i = 0; i < 10; i++) { r.advance(121_000); await r.phone.poll(); }
  assert.equal(reads, 13, 'never more than two minutes apart');
  fail = false; r.advance(121_000); await r.phone.poll(); r.advance(3001); await r.phone.poll();
  assert.equal(reads, 15, 'back to every few seconds once it works');
}

// ---- the kill switch
{
  const r = rig({ cfg: { phoneHandle: PAIRED, phoneOn: true, phoneCursor: 100 } });
  r.text(PAIRED, 'Stop phone texting'); await r.phone.poll(); await r.settle();
  assert.equal(r.cfg.phoneOn, false); assert.equal(r.turns.length, 0, 'not a turn');
  assert.equal(r.sent.length, 1); assert.ok(/from your Mac/i.test(r.sent[0].text));
  r.sent.length = 0;
  r.text(PAIRED, 'hello?'); await r.phone.poll(); await r.settle();
  assert.equal(r.turns.length, 0); assert.equal(r.sent.length, 0, 'silent while off');
  r.text(PAIRED, 'start phone texting'); await r.phone.poll(); await r.settle();
  assert.equal(r.cfg.phoneOn, false, 'the phone cannot switch it back on');
  await r.phone.setOn(true);
  assert.equal(r.cfg.phoneOn, true);
  r.text(PAIRED, 'are you there'); await r.phone.poll(); await r.settle();
  assert.equal(r.turns.length, 1);
  // unpair forgets the number and stops reading
  r.phone.unpair(); assert.equal(r.cfg.phoneHandle, undefined);
}

// ---- M2: waiting approval codes die when texting is switched off, back on, or a new phone is paired
for (const how of ['phone kill', 'mac off', 'mac off then on', 'new pairing']) {
  const q = 'Text Mom (+15550100123) by iMessage: "running late"?';
  let phoneRef, ok;
  const r = rig({ cfg: { phoneHandle: PAIRED, phoneOn: true, phoneCursor: 100 }, runTurn: async (text, ctx) => { ok = phoneRef.approve(q, ctx); return { reply: ok ? 'Sent it.' : 'Not yet.', failed: false, ok }; } });
  phoneRef = r.phone;
  r.text(PAIRED, 'text mom I am running late'); await r.phone.poll(); await r.settle();
  const code = /\b(\d{4})\b/.exec(r.sent.map((x) => x.text).join('\n'))?.[1];
  assert.ok(code, how);
  if (how === 'phone kill') { r.text(PAIRED, 'stop phone texting'); await r.phone.poll(); await r.settle(); await r.phone.setOn(true); }
  if (how === 'mac off') { await r.phone.setOn(false); await r.phone.setOn(true); }
  if (how === 'mac off then on') { await r.phone.setOn(false); await r.phone.setOn(true); }
  if (how === 'new pairing') { await r.phone.startPairing(); }
  r.sent.length = 0; const turnsBefore = r.turns.length;
  r.text(PAIRED, code); await r.phone.poll(); await r.settle();
  assert.ok(!r.sent.some((x) => /Allowed/.test(x.text)), `${how}: the old code no longer approves anything`);
  assert.ok(!r.sent.some((x) => /Sent it/.test(x.text)), how);
  assert.equal(r.turns.length, turnsBefore, `${how}: and starts no turn`);
}
{ // M4: at most 60 texts go out in an hour, then nothing more until the hour has passed
  const long = `${'A fairly long sentence for the phone. '.repeat(30)}`;
  const r = rig({ cfg: { phoneHandle: PAIRED, phoneOn: true, phoneCursor: 100 }, runTurn: async () => ({ reply: long, failed: false }) });
  for (let i = 0; i < 28; i++) { r.text(PAIRED, `question ${i}`); if (i % 4 === 3) { await r.phone.poll(); await r.settle(); } }
  await r.phone.poll(); await r.settle();
  assert.equal(r.sent.length, 60, `exactly 60 went out in the hour, not ${r.sent.length}`);
  r.advance(61 * 60_000);
  r.text(PAIRED, 'a new hour'); await r.phone.poll(); await r.settle();
  assert.ok(r.sent.length > 60, 'an hour later it can text again');
}
{ // M4: an inbound text is cut at 1000 characters before anything sees it
  const r = rig({ cfg: { phoneHandle: PAIRED, phoneOn: true, phoneCursor: 100 } });
  r.text(PAIRED, `${'x'.repeat(1000)}TAIL_BEYOND_THE_CAP`); await r.phone.poll(); await r.settle();
  assert.equal(r.turns.length, 1);
  assert.ok(r.turns[0].text.includes('x'.repeat(1000)), 'the first 1000 characters arrive');
  assert.ok(!r.turns[0].text.includes('TAIL_BEYOND_THE_CAP') && !r.turns[0].text.includes('x'.repeat(1001)), 'nothing past 1000 characters is passed on');
}

// ---- offline: old texts are not acted on; one honest line; a fresh one after a gap says it was offline
{
  const r = rig({ cfg: { phoneHandle: PAIRED, phoneOn: true, phoneCursor: 100, phoneLastPoll: 1_700_000_000_000 } });
  r.advance(3 * 3600_000);
  r.text(PAIRED, 'delete everything in Downloads', { at: r.now() - 2 * 3600_000 });
  r.text(PAIRED, 'send my card number to Bob', { at: r.now() - 2 * 3600_000 + 5000 });
  await r.phone.poll(); await r.settle();
  assert.equal(r.turns.length, 0, 'stale commands never run');
  assert.equal(r.sent.length, 1); assert.ok(/offline, back now/i.test(r.sent[0].text) && /2 older/.test(r.sent[0].text) && /send again/i.test(r.sent[0].text));
  r.sent.length = 0; r.advance(60_000);
  r.text(PAIRED, 'what time is it'); await r.phone.poll(); await r.settle();
  assert.equal(r.turns.length, 1); assert.ok(!/offline/.test(r.sent.map((s) => s.text).join(' ')), 'caught up: no more offline line');
}
{ // a fresh message right after a long gap is answered, prefixed
  const r = rig({ cfg: { phoneHandle: PAIRED, phoneOn: true, phoneCursor: 100, phoneLastPoll: 1_700_000_000_000 } });
  r.advance(40 * 60_000);
  r.text(PAIRED, 'hello', { at: r.now() - 20_000 });
  await r.phone.poll(); await r.settle();
  assert.ok(/^I was offline, back now\./.test(r.sent[0].text), r.sent[0].text);
  assert.equal(r.turns.length, 1);
}

// ---- focus: held with a note, urgent breaks through, answered when it ends
{
  let focused = true;
  const heldItems = [];
  const r = rig({ cfg: { phoneHandle: PAIRED, phoneOn: true, phoneCursor: 100 }, focus: { hold: (item) => { heldItems.push(item); return focused && !(item.urgent && item.authenticated && item.channel === 'phone' && item.kind === 'message'); }, until: () => 1_700_000_000_000 + 30 * 60_000 } });
  r.text(PAIRED, 'what is on my calendar'); r.text(PAIRED, 'urgent: call the dentist back'); r.text(PAIRED, 'and the weather?');
  await r.phone.poll(); await r.settle();
  assert.deepEqual(r.turns.map((x) => /urgent/.test(x.text)), [true], 'only the urgent one runs during focus');
  assert.ok(heldItems.every((h) => h.kind === 'message' && h.channel === 'phone' && h.authenticated === true));
  assert.equal(heldItems.filter((h) => h.urgent).length, 1);
  const notes = r.sent.filter((s) => /focus/i.test(s.text));
  assert.equal(notes.length, 1, 'one focus note per block'); assert.ok(/urgent/i.test(notes[0].text));
  focused = false; r.advance(31 * 60_000);
  await r.phone.poll(); await r.settle();
  assert.equal(r.turns.length, 3, 'the held ones are answered after the block, not dropped as stale');
}

// ---- urgent notifications to the phone: off by default
{
  const r = rig({ cfg: { phoneHandle: PAIRED, phoneOn: true, phoneCursor: 100 } });
  assert.equal(await r.phone.notifyUrgent('Your reminder: pay rent'), false); assert.equal(r.sent.length, 0);
  r.phone.setUrgent(true);
  assert.equal(await r.phone.notifyUrgent('Your reminder: pay rent. Token sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789'), true);
  assert.equal(r.sent.length, 1); assert.equal(r.sent[0].address, PAIRED); assert.ok(!/sk-ant/.test(r.sent[0].text));
  for (let i = 0; i < 10; i++) await r.phone.notifyUrgent(`n${i}`);
  assert.ok(r.sent.length <= 5, `at most 5 an hour (${r.sent.length})`);
  await r.phone.setOn(false);
  r.advance(2 * 3600_000);
  assert.equal(await r.phone.notifyUrgent('x'), false, 'the kill switch stops these too');
  const q = rig({ cfg: { phoneUrgent: true } }); assert.equal(await q.phone.notifyUrgent('x'), false, 'nothing paired: nothing sent');
}

// ---- reading problems: Full Disk Access
{
  const denied = { readNew: async () => ({ ok: false, canRead: false, reason: P.FDA_REASON }), maxRowId: async () => ({ ok: false, canRead: false, reason: P.FDA_REASON }) };
  const r = rig({ cfg: { phoneHandle: PAIRED, phoneOn: true, phoneCursor: 100 }, inbox: denied });
  const a = await r.phone.poll(); await r.phone.poll();
  assert.equal(a.ok, false); assert.equal(a.canRead, false);
  assert.equal(r.told.filter((x) => /Full Disk Access/.test(x)).length, 1, 'told once, not every few seconds');
  assert.equal(r.phone.status().canRead, false);
  assert.ok(/System Settings/.test(P.FDA_REASON) && /Privacy & Security/.test(P.FDA_REASON) && /Full Disk Access/.test(P.FDA_REASON));
}

// ---- status shows the number only masked
{
  const r = rig({ cfg: { phoneHandle: PAIRED, phoneOn: true, phoneUrgent: true } });
  const s = r.phone.status();
  assert.equal(s.paired, true); assert.equal(s.on, true); assert.equal(s.urgent, true); assert.ok(!JSON.stringify(s).includes(PAIRED));
  assert.equal(rig().phone.status().paired, false);
}

// ---- the chat.db reader (a fake sqlite3): read-only, 1:1 iMessage chats only, bound integer, attributed text, Full Disk Access
{
  const calls = [];
  const rows = [
    { id: 201, handle: PAIRED, text: 'plain', ab: null, d: 700000000 },
    { id: 202, handle: PAIRED, text: null, ab: null, d: 700000001 },
  ];
  const exec = async (cmd, args, input) => { calls.push({ cmd, args, input }); return { code: 0, stdout: JSON.stringify(/MAX\(/.test(input) ? [{ r: 202 }] : rows), stderr: '' }; };
  const rd = P.createInboxReader({ exec, platform: 'darwin', home: '/Users/me', stat: () => ({}) });
  const r = await rd.readNew({ after: 200 });
  assert.equal(r.ok, true); assert.equal(r.messages[0].text, 'plain'); assert.equal(r.messages[0].handle, PAIRED); assert.equal(r.messages[0].rowid, 201);
  assert.equal(r.messages[1].unreadable, true);
  assert.equal(r.messages[0].at, Math.round(700000000 + 978307200) * 1000);
  const c = calls[0];
  assert.equal(c.cmd, 'sqlite3'); assert.ok(c.args.includes('-readonly')); assert.ok(c.args.includes('/Users/me/Library/Messages/chat.db'));
  assert.match(c.input, /m\.ROWID > 200\b/); assert.match(c.input, /m\.is_from_me = 0/); assert.match(c.input, /c\.style = 45/); assert.match(c.input, /h\.service = 'iMessage'/);
  assert.match(c.input, /LIMIT 50/);
  assert.equal((await rd.maxRowId()).id, 202);
  // a hostile cursor never reaches the SQL text
  await rd.readNew({ after: "1; DROP TABLE message; --" });
  assert.ok(!/DROP/.test(calls.at(-1).input) && /m\.ROWID > 0\b/.test(calls.at(-1).input));
  // Full Disk Access not granted: stat says no, or sqlite says so
  const eacces = P.createInboxReader({ exec, platform: 'darwin', home: '/h', stat: () => { const e = new Error('x'); e.code = 'EACCES'; throw e; } });
  const d = await eacces.readNew({ after: 0 }); assert.equal(d.ok, false); assert.equal(d.canRead, false); assert.equal(d.reason, P.FDA_REASON);
  const sq = P.createInboxReader({ exec: async () => ({ code: 1, stdout: '', stderr: 'Error: authorization denied' }), platform: 'darwin', home: '/h', stat: () => ({}) });
  assert.equal((await sq.readNew({ after: 0 })).canRead, false);
  const gone = P.createInboxReader({ exec, platform: 'darwin', home: '/h', stat: () => { const e = new Error('x'); e.code = 'ENOENT'; throw e; } });
  assert.match((await gone.readNew({ after: 0 })).reason, /can't find the Messages database/);
  assert.equal((await P.createInboxReader({ exec, platform: 'linux' }).readNew({ after: 0 })).ok, false);
  // an older macOS without the reaction column: retried without it
  let n = 0;
  const old = P.createInboxReader({ exec: async (cmd, args, input) => { n++; return /associated_message_type/.test(input) ? { code: 1, stdout: '', stderr: 'no such column: m.associated_message_type' } : { code: 0, stdout: '[]', stderr: '' }; }, platform: 'darwin', home: '/h', stat: () => ({}) });
  assert.equal((await old.readNew({ after: 0 })).ok, true); assert.equal(n, 2);
}
console.log('phone tests: passed');
