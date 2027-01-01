// Standby: what is a double clap and what is not, the helper's life, the words for it, and the build.
import assert from 'node:assert/strict'; import { EventEmitter } from 'node:events'; import { readFileSync } from 'node:fs'; import { test } from 'node:test';
import { createClaps, createStandby, parseStandby } from '../standby.mjs';
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
/** 5 ms pieces: [loudness, sharpness]. sounds: [{ at, kind, v }] */
function room(ms, sounds, { noise = 0.002 } = {}) {
  const f = Array.from({ length: ms / 5 }, () => [noise, 0.3]), put = (i, r, s) => { if (f[i] && r > f[i][0]) f[i] = [r, s]; };
  for (const { at, kind = 'clap', v = 0.25 } of sounds) { const i = at / 5;
    if (kind === 'clap') [0.7, 1, 0.8, 0.5, 0.35, 0.25, 0.2, 0.15, 0.12, 0.1, 0.08, 0.06].forEach((k, n) => put(i + n, v * k, 0.9));
    if (kind === 'knock') [0.8, 1, 0.8, 0.5, 0.3, 0.2, 0.1].forEach((k, n) => put(i + n, v * k, 0.04));
    if (kind === 'talk') for (let n = 0; n < 60; n++) put(i + n, v * Math.sin((n / 60) * Math.PI), 0.15); }
  return f;
}
const count = (f, k) => { let n = 0; const c = createClaps(() => n++); for (let i = 0; i < f.length; i += 10) c.feed({ t: i * 5, f: f.slice(i, i + 10), ...(k == null ? {} : { k }) }); return n; };
test('two claps, and nothing else', () => {
  for (const gap of [200, 350, 500, 800]) assert.equal(count(room(4000, [{ at: 1500 }, { at: 1500 + gap }])), 1, `gap ${gap}`);
  assert.equal(count(room(4000, [{ at: 1500 }, { at: 1900, v: 0.1 }], { noise: 0.008 })), 1, 'one softer, a noisy room');
  const no = { one: [{ at: 1500 }], 'three quick ones': [{ at: 1500 }, { at: 1800 }, { at: 2100 }], applause: Array.from({ length: 12 }, (_, i) => ({ at: 1000 + i * 180 })), 'too far apart': [{ at: 1500 }, { at: 2800 }], knocking: [{ at: 1500, kind: 'knock' }, { at: 1900, kind: 'knock' }], talking: Array.from({ length: 6 }, (_, i) => ({ at: 800 + i * 350, kind: 'talk' })), 'far away': [{ at: 1500, v: 0.03 }, { at: 1900, v: 0.03 }], 'in the middle of talking': [{ at: 1200, kind: 'talk' }, { at: 1520 }, { at: 1900 }, { at: 2000, kind: 'talk' }] };
  for (const [name, s] of Object.entries(no)) assert.equal(count(room(5000, s)), 0, name);
  assert.equal(count(room(4000, [{ at: 1500 }, { at: 1900 }]), 0.05), 0, 'his keyboard');
  let n = 0; const c = createClaps(() => n++), f = room(2000, [{ at: 300 }, { at: 700 }]); c.feed({ t: 60_000, f }); assert.equal(n, 1, 'after a quiet hour'); for (const bad of [null, {}, { t: 'x', f: [] }, { t: 1, f: 'no' }, { t: 1, f: [null, ['a', 1]] }]) c.feed(bad);
});
const fake = () => { const p = new EventEmitter(); p.stdout = new EventEmitter(); p.stdin = Object.assign(new EventEmitter(), { end: () => { p.ended = true; } }); p.kill = () => {}; p.say = (o) => p.stdout.emit('data', `${JSON.stringify(o)}\n`); return p; };
test('it waits, wakes once, and is over then; a locked Mac stays closed; no microphone is said plainly', async () => {
  const ps = []; let woke = 0, lock = true; const s = createStandby({ helper: () => '/x', start: () => { const p = fake(); ps.push(p); setTimeout(() => p.say({ ready: true }), 1); return p; }, locked: async () => lock, wake: () => woke++, later: (f, ms) => { const t = setTimeout(f, Math.min(ms, 20_000)); t.unref(); return t; } });
  assert.equal(await s.on(), ''); assert.ok(s.active); const clap = (t) => ps.at(-1).say({ t, f: room(2000, [{ at: 300 }, { at: 700 }]) }), soon = () => new Promise((r) => setTimeout(r, 5));
  clap(5000); await soon(); assert.equal(woke, 0); assert.ok(s.active, 'locked: he still waits'); lock = false; clap(20_000); await soon(); assert.equal(woke, 1); assert.ok(!s.active); assert.ok(ps[0].ended, 'the microphone is closed'); clap(30_000); await soon(); assert.equal(woke, 1);
  const no = createStandby({ helper: () => '/x', start: () => { const p = fake(); setTimeout(() => p.say({ error: 'permission' }), 1); return p; } }); assert.match(await no.on(), /Privacy & Security, Microphone/); assert.ok(!no.active);
  assert.match(await createStandby({ helper: () => null }).on(), /missing from this build/);
});
test('the words for it', () => {
  for (const t of ['standby', 'Jarvis, go to standby', 'stand by', 'go into standby mode', 'wait for my clap', 'Please turn on standby mode.', 'standby mode']) assert.deepEqual(parseStandby(t), { on: true }, t);
  assert.deepEqual(parseStandby('turn off standby'), { on: false, wake: false }); assert.deepEqual(parseStandby('wake up', { waiting: true }), { on: false, wake: true }); assert.equal(parseStandby('wake up'), null);
  for (const t of ['stand by me', 'play Stand By Me', 'put the TV on standby', 'what is standby', 'clap', 'wake me up at 7']) assert.equal(parseStandby(t), null, t);
});
test('wake word and clap share one checked wake; Stop and unknown lock state cannot wake later',async()=>{
  const ps=[];let woke=0,unlock;
  const s=createStandby({helper:()=>'/x',start:()=>{const p=fake();ps.push(p);queueMicrotask(()=>p.say({ready:true}));return p;},locked:()=>new Promise(r=>unlock=r),wake:()=>woke++});
  await s.on();const waking=s.trigger('word');await s.trigger('clap');assert.equal(woke,0);unlock(false);assert.equal(await waking,true);assert.equal(woke,1);assert.equal(s.active,false);
  await s.on();const late=s.trigger('word');s.off('stop');unlock(false);assert.equal(await late,false);assert.equal(woke,1);
  const fail=createStandby({helper:()=>'/x',start:()=>{const p=fake();queueMicrotask(()=>p.say({ready:true}));return p;},locked:async()=>{throw Error('unavailable');},wake:()=>woke++});await fail.on();assert.equal(await fail.trigger('word'),false);assert.equal(woke,1);fail.off();
});
test('the helper is an extra that can never break the build, and it sends no sound', () => {
  const rs = read('../../src-tauri/build.rs'); assert.match(rs, /build_ear_helper\(\);/); assert.doesNotMatch(rs.slice(rs.indexOf('fn build_ear_helper')), /panic!|exit\(|unwrap\(\)/);
  assert.doesNotMatch(read('../../src-tauri/ear/main.swift'), /base64|write\(to|AVAudioFile/);
});
test('reopening the app wakes standby, but not the window standby itself has just shown', async () => {
  let woke = [], t = 10_000;
  const s = createStandby({ helper: () => '/x', start: () => { const p = fake(); queueMicrotask(() => p.say({ ready: true })); return p; }, wake: (x) => woke.push(x.source), now: () => t });
  assert.equal(await s.reopen(), false, 'not on standby');
  await s.on(); assert.equal(await s.reopen(), false); assert.ok(s.active);
  t += 3000; assert.equal(await s.reopen(), true); assert.deepEqual(woke, ['button']); assert.ok(!s.active);
});
