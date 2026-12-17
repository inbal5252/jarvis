// Fix C review I1: during Live the suggestion desk runs on gates that do not mind an open mic or the auto-listen between turns (it says nothing, it shows a chip),
// but still waits for Jarvis to finish speaking, a turn to end, a real question and a take that is being processed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
const { proactiveGates } = await import('../suggest.mjs');
const { newsDesk } = await import('../agents.mjs');

let clock = 1_000_000;
const base = { busy: false, queued: 0, barOpen: false, voice: false, saidPending: false, autoListen: false, asking: false, onboarding: false, intro: false, loggingIn: false };
let g = { ...base }, live = true, processing = false;
const delivered = [];
const desk = newsDesk({ gates: () => proactiveGates(g, { live, processing }), news: () => [{ id: 'a', text: 'Your job failed.' }], markTold: () => {}, enqueue: () => {}, say: (t) => delivered.push(t), signedIn: () => false, userName: 'Inbal', textOf: (i) => i.map((x) => x.text).join(' '), now: () => clock });
const tick = () => { desk.tick(); clock += 2000; return desk.tick(); };

// Live idle between turns: the mic is open (voice 'listening') and auto-listen is armed: delivered
g = { ...base, voice: true, autoListen: true };
desk.tick(); clock += 2000; desk.tick();
assert.equal(delivered.length, 1, 'delivered during Live with the mic open and auto-listen on');
// the same gates outside Live are still blocked (the old behaviour)
delivered.length = 0; live = false; desk.tick(); clock += 2000; desk.tick(); assert.equal(delivered.length, 0, 'outside Live an open mic still holds it');
// in Live: not while Jarvis is speaking, a turn runs, a real question waits, or a take is being processed
live = true;
for (const [why, over, proc] of [['speaking', { saidPending: true }, false], ['a turn is running', { busy: true }, false], ['queued', { queued: 1 }, false], ['a question is open', { asking: true }, false], ['the type bar is open', { barOpen: true }, false], ['a take is processing', {}, true], ['onboarding', { onboarding: true }, false]]) {
  g = { ...base, voice: true, autoListen: true, ...over }; processing = proc; delivered.length = 0;
  desk.tick(); clock += 2000; desk.tick();
  assert.equal(delivered.length, 0, why);
}
// the wiring: sidekick uses it, and tracks the processing state of the take
const side = fs.readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8');
assert.match(side, /gates: \(\) => proactiveGates\(deskGates\(\), \{ live: live\.on, processing: voiceProcessing \}\)/);
assert.match(side, /voiceProcessing = m\.state === 'processing'/);
console.log('proactive in Live: passed');
