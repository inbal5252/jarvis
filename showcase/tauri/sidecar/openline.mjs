// Open conversation: he just talks, for as long as he likes, and Jarvis acts while he is still talking. No keys, no "I'm done" pause.
// The microphone stays open on its own Gemini Live socket. The server decides where a request ends (a third of a second of quiet is enough),
// and his next words never cut off what is being done for the last ones (activityHandling NO_INTERRUPTION). Each request then runs through the
// same turn code, tools and safety questions as a normal Live turn (geminilive.mjs).
//  - Off until he starts it, and it ends by itself: after 30 minutes, after 5 minutes without a word, with the talk keys, or "stop listening".
//  - While Jarvis talks out loud the microphone sends silence, or he would hear himself, unless "I use headphones" is on.
//  - Long quiet is not sent at all, so an open line that nobody uses costs next to nothing.
// UNVERIFIED on a real Live session and a real microphone.
import { AUDIO_TURN_TEXT } from './livemic.mjs';
import { GeminiLive, LIVE_IN_RATE, LIVE_RATE, liveEvents } from './geminilive.mjs';

export const OPEN = { maxMs: 30 * 60_000, quietMs: 5 * 60_000, tailMs: 400, restMs: 4000, preRoll: 8, keepBytes: LIVE_IN_RATE * 2 * 8 };
export const OPEN_NOTE = `Open conversation: he keeps talking and does not wait for you. Act on each request as soon as you have understood it, with tools, while he goes on. Do not announce what you will do and do not fill pauses. Speak only to answer a question, to ask something you must know, or to say in a few words that something is done or went wrong. If he is only thinking aloud or talking to someone else, stay silent.`;

/** A Live session whose server finds the end of each request itself and never drops work because he went on talking. */
export class OpenLive extends GeminiLive {
  constructor(o) { super({ firstResponseMs: OPEN.maxMs, silenceMs: OPEN.maxMs, idleMs: OPEN.maxMs, ...o, manualActivity: false }); }
  setupMessage(replay) {
    const m = super.setupMessage(replay);
    m.setup.realtimeInputConfig = { automaticActivityDetection: { endOfSpeechSensitivity: 'END_SENSITIVITY_HIGH', prefixPaddingMs: 200, silenceDurationMs: 350 }, activityHandling: 'NO_INTERRUPTION' };
    return m;
  }
}

/** How loud a chunk of 16-bit sound is. */
export function loudness(b) { let t = 0; const n = b.length >> 1; for (let i = 0; i < n; i++) { const v = b.readInt16LE(i * 2); t += v * v; } return n ? Math.sqrt(t / n) : 0; }

/**
 * createOpenLine({ session() -> OpenLive, runTool, player(id) -> livePlayback, mic(on), onEvent(e), onTurn(record, heard), recorder(), stopWords(text) -> bool, headphones(), changed(), tell(text), log, now })
 *   start() / stop(why) / chunk(base64) / micEnded(): on, view()
 */
export function createOpenLine({ session: makeSession, runTool, player, mic, onEvent = () => {}, onTurn = () => {}, recorder, stopWords = () => false, headphones = () => false, changed = () => {}, tell = () => {}, log = () => {}, now = Date.now, limits = OPEN } = {}) {
  let on = false, s = null, ctl = null, n = 0, startedAt = 0, lastWords = 0, speakingUntil = 0, floor = 400, lastLoud = 0, resting = false, kept = [], keptBytes = 0, before = [], timer = null;
  const put = (b) => { if (s?.open && !kept.length && s.sendAudio(b)) return; if (keptBytes + b.length > limits.keepBytes) return; kept.push(b); keptBytes += b.length; };
  const flush = () => { const k = kept; kept = []; keptBytes = 0; for (const b of k) s?.sendAudio(b); };
  // Audio goes to the speakers as it arrives, faster than it plays: how long it will still be heard decides when the microphone counts again.
  const heardAloud = (p) => ({ get id() { return p.id; }, get muted() { return p.muted; }, pcm(b, rate = LIVE_RATE) { speakingUntil = Math.max(speakingUntil, now() + 300) + (p.muted ? 0 : (b.length / 2 / rate) * 1000); p.pcm(b, rate); }, end: () => p.end(), abort: () => { speakingUntil = 0; p.abort(); } });
  async function run() {
    let fails = 0;
    while (on) {
      const voice = heardAloud(player(`ol${++n}-${now().toString(36)}`)), rec = recorder(); let heard = '', stopAsked = false;
      try {
        if (!s.open || s.goAway) { await s.connect(ctl.signal); if (!on) return; }
        flush(); s.takeWs = s.ws; // this socket is the one his voice is going to
        for await (const e of liveEvents(s, AUDIO_TURN_TEXT, { player: voice, signal: ctl.signal, runTool, audio: true })) {
          if (!on) break;
          if (e.type === 'error') throw e.error;
          if (e.type === 'live_heard') { heard += e.text; lastWords = now(); if (!stopAsked && stopWords(heard)) stopAsked = true; }
          rec.add(e); try { onEvent(e); } catch { /* showing it never breaks the line */ }
        }
        fails = 0; voice.end();
      } catch (e) {
        voice.end();
        if (!on || ctl.signal.aborted) return;
        if (e?.kind === 'key' || e?.kind === 'offline' || ++fails > (e?.kind === 'empty' ? 40 : 4)) { log('open_line', { event: 'gave_up', kind: e?.kind ?? null }); finish('error'); tell(e?.live ? e.message : 'I lost the connection, so I stopped listening.'); return; }
        await new Promise((r) => { const t = setTimeout(r, e?.kind === 'empty' ? 0 : 400 * fails); t.unref?.(); });
      }
      if (!rec.empty) { try { onTurn(rec, heard.trim(), voice.id); } catch { /* the record is a courtesy */ } }
      if (stopAsked) { finish('asked'); return; }
    }
  }
  function finish(why) {
    if (!on) return; on = false; clearInterval(timer); timer = null;
    log('open_line', { event: 'off', why, minutes: Math.round((now() - startedAt) / 6e4), turns: n });
    try { ctl.abort(); } catch { /* already over */ } try { s?.close(); } catch { /* already closed */ }
    s = null; kept = []; keptBytes = 0; before = []; mic(false); changed();
  }
  return {
    get on() { return on; },
    view: () => ({ on, since: on ? startedAt : null }),
    async start() {
      if (on) return true;
      on = true; ctl = new AbortController(); startedAt = lastWords = lastLoud = now(); speakingUntil = 0; resting = false; n = 0; changed();
      try { s = makeSession(); await s.audioStart(ctl.signal); } catch (e) { log('open_line', { event: 'no_start', kind: e?.kind ?? null }); if (on) { on = false; s = null; changed(); tell(e?.live ? e.message : 'I could not reach Gemini Live.'); } return false; }
      if (!on) return false;
      log('open_line', { event: 'on' }); mic(true);
      timer = setInterval(() => { const t = now(); if (t - startedAt > limits.maxMs) { finish('time'); tell('That was half an hour, so I stopped listening. Start it again any time.'); } else if (t - lastWords > limits.quietMs) finish('quiet'); }, 5000); timer.unref?.();
      void run();
      return true;
    },
    stop(why = 'button') { finish(why); },
    /** The microphone was closed by the helper (the talk keys, a permission problem). */
    micEnded() { finish('keys'); },
    chunk(b64) {
      if (!on || typeof b64 !== 'string' || !b64) return;
      let b = Buffer.from(b64, 'base64'); const t = now(), v = loudness(b);
      if (t < speakingUntil + limits.tailMs && !headphones()) { b = Buffer.alloc(b.length); } else {
        floor = v < floor ? v : Math.min(floor * 1.01 + 0.5, 1500); // the room's own noise: falls at once, rises slowly
        if (v > Math.max(180, floor * 2.2)) lastLoud = t;
      }
      if (t - lastLoud < limits.restMs || t < speakingUntil + limits.tailMs) {
        if (resting) { resting = false; for (const x of before) put(x); before = []; } // the start of the word that woke it
        return put(b);
      }
      if (!resting) { resting = true; if (s?.open) { try { s.send({ realtimeInput: { audioStreamEnd: true } }); } catch { /* the next chunk reopens it */ } } }
      before.push(b); if (before.length > limits.preRoll) before.shift();
    },
  };
}

// ---- by voice
const clean = (t) => String(t ?? '').trim().toLowerCase().replace(/[’]/g, "'").replace(/[.!?,]+$/g, '').replace(/^(?:hey |ok )?jarvis[, ]+/, '').replace(/^(?:please|can you|could you) /, '').replace(/(?:,? please|,? jarvis)$/, '');
const START = /^(?:(?:start|open|begin) (?:an? |the )?open (?:conversation|line|mic(?:rophone)?)|open (?:conversation|line|mic(?:rophone)?)|(?:listen|keep listening|act|work|do things) while i(?:'m| am)? (?:talk|speak|talking|speaking)|(?:start|turn on) (?:open )?conversation mode|just keep listening|talk freely)$/;
const STOP = /(?:^|[.!?,] ?)(?:(?:ok(?:ay)?|jarvis)[, ]+)*(?:stop listening|(?:close|turn off) the (?:mic(?:rophone)?|line)|(?:stop|end|close) (?:the |this )?(?:open )?(?:conversation|line)|turn off (?:open )?conversation mode)(?: now| please|,? jarvis)*[.!?]*$/;
/** 'on' | 'off' | null for a whole utterance. */
export const parseOpenLine = (said) => { const t = clean(said); return START.test(t) ? 'on' : STOP.test(t) ? 'off' : null; };
/** The end of what he has said so far asks to stop. */
export const asksToStop = (heard) => STOP.test(String(heard ?? '').trim().toLowerCase());
