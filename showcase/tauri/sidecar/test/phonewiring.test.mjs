// Feature 2B wiring (source checks): a phone text never reaches the Mac-side phrase routes (so it cannot pair, unpair, switch the channel on, or run a note/focus/read command),
// every ask inside a phone turn becomes a code challenge (never a prompt on the Mac and never a text answer), Instinct sends are held for phone turns, the poll is darwin-only,
// the Mac-side voice commands exist for pairing and the kill switch, and no model tool was added (the prompt budget).
import assert from 'node:assert/strict';
import fs from 'node:fs';
const sk = fs.readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8');
assert.match(sk, /from '\.\/phone\.mjs'/, 'sidekick imports phone');
// enqueue: the phone branch comes before every phrase route
const enq = sk.slice(sk.indexOf('function enqueue('), sk.indexOf('// The welcome tour'));
assert.ok(enq.indexOf('if (phone)') >= 0 && enq.indexOf('if (phone)') < enq.indexOf('readRoute('), 'the phone branch precedes the phrase routes');
assert.match(enq, /phoneRoute\(text, \{ textOnly \}\)/, 'the Mac-side phone phrases are a route');
assert.match(enq, /phoneRun\(text, phone\)/);
// ask: a phone turn's asks are never shown on the Mac
const askFn = sk.slice(sk.indexOf('function ask(opts, signal)'), sk.indexOf('function showAsk('));
assert.match(askFn, /phoneTurn\.getStore\(\) \?\? activePhone/, 'ALS first, then the serial-turn flag');
assert.match(askFn, /phone\.approve\(/, 'a choice question becomes a code challenge');
assert.match(askFn, /return Promise\.resolve\(null\)|: null\)/, 'a typed-answer question gets nothing');
assert.doesNotMatch(askFn.slice(0, askFn.indexOf('askQueued')), /isYes/, 'no yes is ever read from the phone');
assert.match(sk, /unattended: turnByApp \|\| !!activePhone/, 'ask_instinct is held for a phone turn');
assert.match(sk, /process\.platform === 'darwin'[^\n]*phone\.poll\(\)|phone\.poll\(\)[^\n]*process\.platform/, 'polling only on a Mac');
assert.match(sk, /createInboxReader\(\)/); assert.match(sk, /createMessageSender\(\)/);
assert.match(sk, /focusQuiet\.hold\(item\)/, 'the focus block holds phone texts, the urgent one passes');
assert.match(sk, /phone\.notifyUrgent\(/, 'important reminders can be texted (off by default)');
assert.match(sk, /text-only|textOnly: true/);
assert.doesNotMatch(sk, /name: 'phone_|name: 'text_phone|name: 'pair_phone/, 'no new model tool (prompt budget)');
// Mac-side commands
for (const k of ["'pair'", "'unpair'", "'off'", "'on'", "'urgent'", "'cancelPair'", "'status'"]) assert.ok(sk.includes(`case ${k}:`), `phone command ${k}`);
// the pairing code is never saved into the chat
assert.match(sk, /record: 'Phone pairing code shown\.'|'Phone pairing code shown\.'/, 'the saved chat gets a neutral line, not the code');
console.log('phonewiring ok');
