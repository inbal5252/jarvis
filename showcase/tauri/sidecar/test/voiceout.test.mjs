// Playback ownership, jitter, audible completion and caption timing on Linux and Mac.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {livePlayback} from '../geminilive.mjs';

const noop = () => {};
const src = fs.readFileSync(new URL('../../../roamies/voice-out.js', import.meta.url), 'utf8');
const chunk = Buffer.alloc(4410 * 2).toString('base64'); // 0.1 s at 44.1 kHz
// A player with its own clock; starts: when each chunk was scheduled to play.
function player(linux) {
  const clock = { t: 0 }, starts = [], local = [];
  class AudioContext {
    constructor() { this.state = 'running'; this.destination = {}; }
    get currentTime() { return clock.t; }
    resume() {}
    createGain() { return { gain: { value: 1, cancelScheduledValues: noop, setValueAtTime: noop, linearRampToValueAtTime: noop }, connect: noop }; }
    createAnalyser() { return { connect: noop, getFloatTimeDomainData: noop }; }
    createBuffer(_c, n, rate) { return { duration: n / rate, getChannelData: () => new Float32Array(n) }; }
    createBufferSource() { return { connect: noop, stop: noop, start(at) { starts.push({ at, d: this.buffer.duration, source: this }); } }; }
  }
  const window = { Roamie: {}, speechSynthesis: { speak: u => local.push(u), cancel: noop }, SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } }, ...(linux ? { ROAMIE_LINUX: 'x11' } : {}) };
  vm.runInNewContext(src, { window, AudioContext, Float32Array, Math, Set, atob: (s) => Buffer.from(s, 'base64').toString('latin1') });
  const out = window.Roamie.voiceOut;
  const at = (t, id) => { clock.t = t; out.handle({ id, rate: 44100, pcm: chunk }); return starts.at(-1).at - t; };
  // Silence between chunks, from the nth one on.
  const gaps = (from) => { let g = 0; for (let i = from + 1; i < starts.length; i++) g += Math.max(0, starts[i].at - (starts[i - 1].at + starts[i - 1].d)); return g; };
  return { out, at, gaps, starts, clock, local };
}
const bursty = (p, id, t0) => { for (let i = 0; i < 40; i++) p.at(t0 + i * 0.1 + (i % 2 ? 0.25 : 0), id); };

{ // On time, back to back: no gaps, and the cushion stays small.
  const p = player(true);
  for (let i = 0; i < 10; i++) p.at(i * 0.1, 'a');
  assert.ok(p.gaps(0) < 1e-9); assert.equal(p.out.lead(), 0.12);
}
{ // Linux, in bursts (real time on average, every other chunk 0.25 s late): the cushion grows, so most of it joins up.
  const p = player(true);
  bursty(p, 'b', 0);
  assert.ok(p.gaps(0) < 0.8, `bursty stream: ${p.gaps(0).toFixed(2)} s of gaps in 4 s`); // a fixed 0.12 s cushion leaves ~7 s
  assert.ok(p.out.lead() > 0.12 && p.out.lead() <= 1);
  // A new reply's first chunk still starts on the usual cushion; a long pause (a tool running) doesn't grow it.
  const grown = p.out.lead();
  assert.ok(Math.abs(p.at(20, 'c') - 0.12) < 1e-9, 'first chunk on the usual cushion');
  assert.ok(Math.abs(p.at(23, 'c') - 0.12) < 1e-9, 'after a long pause too');
  assert.equal(p.out.lead(), grown);
  // Replies with nothing late ease it back down.
  for (const [i, id] of ['d', 'e', 'f'].entries()) p.at(30 + i * 5, id);
  assert.ok(p.out.lead() < grown);
}
{ // Mac: preroll and adaptive buffering keep bursts together too.
  const p = player(false);
  assert.equal(p.at(0, 'warm'), 0.7);
  bursty(p, 'b', 3);
  assert.ok(p.gaps(1) < 0.8, 'bursts remain joined');
  assert.ok(p.out.lead() >= 0.7 && p.out.lead() <= 1.2);
}
{ // Mac, one chunk 0.3 s late mid-reply (30 Dec: 0.35 s late became ~1.5 s of silence): it resumes on a short
  // cushion, so the silence stays well under half a second; the bigger lead is kept for the next reply.
  const p = player(false);
  p.at(0, 'mid');
  const end = p.starts[0].at + p.starts[0].d;
  p.at(end + 0.3, 'mid');
  const silence = p.starts[1].at - end;
  assert.ok(silence > 0.3 && silence < 0.5, `mid-reply silence ${silence.toFixed(2)} s`);
  assert.ok(p.out.lead() > 0.7, 'next reply still starts on the learned cushion');
  assert.ok(Math.abs(p.at(end + 5, 'after') - p.out.lead()) < 1e-9);
}
{ // A short observed underrun raises the next reply's cushion, instead of forgetting it on the first chunk.
  const p = player(false);
  p.at(0, 'short'); p.at(0.85, 'short');
  const learned=p.out.lead();
  assert.ok(learned > 0.7 && learned <= 1.2);
  assert.ok(Math.abs(p.at(2, 'next')-learned)<1e-9);
}
{
  const p = player(false), text = 'Hello there, the result is ready.';
  p.at(0, 'caption'); p.at(0, 'caption');
  p.out.caption('caption', text);
  assert.equal(p.out.captionText('caption', text), '', 'words wait for actual playback');
  p.clock.t = 0.8;
  const half = p.out.captionText('caption', text);
  assert.ok(half.length > 0 && half.length < text.length && !/\s$/.test(half));
  p.out.handle({ id: 'caption', end: true });
  assert.equal(p.out.finished('caption'), false, 'network end cannot finish an audible sentence');
  p.clock.t = 1;
  p.starts.forEach(x => x.source.onended());
  assert.equal(p.out.finished('caption'), true);
  assert.equal(p.out.captionText('caption', text), text, 'complete text survives playback');
}
{
  const p = player(false);
  p.at(0, 'main');
  p.out.handle({id:'main-result',local:'The file is ready.',append:true});
  assert.equal(p.local.length,0,'fallback waits for the native sentence tail');
  p.out.handle({id:'main',end:true});
  p.clock.t=1; p.starts[0].source.onended();
  assert.equal(p.local.length,1);
  assert.equal(p.local[0].text,'The file is ready.');
  p.local[0].onend();
  assert.ok(p.out.finished('main-result'));
}
{
  const p=player(false),count=()=>p.starts.length;
  p.at(0,'answer');
  p.out.handle({id:'progress',pcm:chunk,rate:44100,append:true});
  p.out.handle({id:'progress',end:true,append:true});
  assert.equal(count(),1,'background commentary cannot replace an audible answer');
  p.out.handle({id:'answer',end:true});
  p.clock.t=1;p.starts[0].source.onended();
  assert.equal(count(),2,'the complete queued stream plays after the answer');
  p.out.stop();
  p.out.handle({id:'progress',pcm:chunk,rate:44100});
  assert.equal(count(),2,'late background audio cannot revive stopped work');
}
{
  const p=player(false);
  p.at(0,'streaming');
  p.out.handle({id:'background',pcm:chunk,rate:44100,append:true});
  p.clock.t=0.5;p.starts[0].source.onended();
  assert.equal(p.starts.length,1,'a gap in delivery is not the end of the sentence');
  p.at(0.6,'streaming');
  assert.equal(p.starts.length,2,'later chunks of the owned stream still play');
  p.clock.t=2;p.starts[1].source.onended();
  assert.equal(p.starts.length,2);
  p.out.handle({id:'streaming',end:true});
  assert.equal(p.starts.length,3,'queued commentary starts only after delivery AND playback complete');
}
for (const linux of [true, false]) {
  const { out, at, starts, clock } = player(linux);
  for (const count of [1, 2, 3, 5, 8, 12, 19, 30, 64, 100, 150, 300]) {
    const id = `reply-${count}`, from = starts.length;
    out.handle({ id, feel: 'happy' });
    out.handle({ id, at: 7, feel: 'calm' });
    let ended = from;
    const check = t => {
      clock.t = t;
      let heard = 0;
      for (const { at, d } of starts.slice(from)) heard += Math.max(0, Math.min(d, t - at));
      while (ended < starts.length && starts[ended].at + starts[ended].d <= t) starts[ended++].source.onended();
      const feel = ended === starts.length ? null : heard * out.cps() >= 7 ? 'calm' : 'happy';
      assert.equal(out.feel(), feel);
      assert.equal(out.played(), heard);
      assert.equal(out.feel(), feel);
    };
    for (let i = 0; i < count; i++) {
      at(clock.t, id);
      check(clock.t + 0.03);
      check(clock.t + (i % 13 === 6 ? 1.8 : i % 5 === 2 ? 0.21 : 0.04));
    }
    out.handle({ id, end: true, chars: count * 2 });
    check(starts.at(-1).at + 2);
    assert.ok(out.finished(id));
  }
  at(clock.t, 'old'); at(clock.t, 'old');
  const tail = starts.slice(-2);
  clock.t = starts.at(-2).at + 0.05;
  assert.ok(out.played() > 0);
  at(clock.t, 'replacement');
  for (const { source } of tail.reverse()) source.onended();
  assert.equal(out.played(), 0);
  assert.ok(out.playing());
  out.stop();
  assert.equal(out.played(), null);
  assert.ok(out.finished('replacement'));
}
console.log('voiceout tests: passed');
{
  const p=player(false);
  p.at(0,'old');
  p.out.stop();
  const count=p.starts.length;
  p.out.handle({id:'old',rate:44100,pcm:chunk});
  assert.equal(p.starts.length,count,'late chunks cannot revive a stopped reply');
  p.at(2,'new');
  assert.equal(p.starts.length,count+1,'the next reply still plays');
}

// A late abort belongs to its own stream, including after generation ended but before sound drained.
{
  const p=player(false),sent=[],emit=m=>{sent.push(m);p.out.handle(m);};
  const old=livePlayback({id:'old-status',emit});
  old.pcm(Buffer.alloc(4410*2),44100);old.end();
  const next=livePlayback({id:'new-answer',emit});next.pcm(Buffer.alloc(4410*2),44100);
  old.abort();assert.equal(p.out.speaking(),true,'late old cancellation cannot stop the new reply');
  assert.deepEqual(sent.at(-1),{kind:'speech',id:'old-status',stop:true});
  const count=p.starts.length;old.pcm(Buffer.alloc(4410*2),44100);assert.equal(p.starts.length,count);
  next.end();next.abort();assert.equal(p.out.speaking(),false,'ended generation can still cancel its buffered sound');
  const stops=sent.length;next.abort();assert.equal(sent.length,stops,'cancellation is idempotent');
}
{
  const p=player(false);p.at(0,'main');
  p.out.handle({id:'cancelled-update',pcm:chunk,append:true});
  p.out.handle({id:'kept-update',pcm:chunk,append:true});
  p.out.handle({id:'kept-update',end:true,append:true});
  p.out.handle({id:'cancelled-update',stop:true});
  p.out.handle({id:'main',end:true});p.clock.t=2;
  for(const x of [...p.starts])x.source.onended();
  assert.equal(p.starts.length,2,'only the cancelled queued stream is removed');
  p.out.handle({stop:true});assert.equal(p.out.speaking(),false,'explicit Stop still cancels all audio');
}

{
 const sent=[],p=livePlayback({id:'parent',emit:m=>sent.push(m)});
 p.exact('A verified result.');p.end();p.abort();
 assert.deepEqual(sent.filter(m=>m.stop).map(m=>m.id),['parent','parent-result'],'cancellation includes its own queued exact-result voice');
}
