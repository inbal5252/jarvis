// The owner's voice straight into Gemini Live (no dictation): while a Live model is the chat model and the voice helper
// is in PCM mode, the helper sends the mic as 16 kHz 16-bit mono chunks ({ type: 'pcm', data: base64 }) for as long as a
// take is open (talk keys held, or a hands-free listen), then { type: 'pcm_end', spoke }. The talk keys stay the gate;
// the server's activity detection decides what counts as speech. This controller sits between the helper's messages and
// the Live session; sidekick.mjs starts the answering turn through `startTurn`.
// Chunks that arrive while the socket is still opening are kept (at most MAX_BUFFERED bytes, ~10 s) and sent in order.

export const AUDIO_TURN_TEXT = '(Spoken to you live: you heard them directly.)';
const MAX_BUFFERED = 16000 * 2 * 10;
const MAX_KEPT = 16000 * 2 * 90; // the whole take (up to 90 s), in memory only and dropped when it is over: sent again when the line died under it
const AGAIN = new Set(['close', 'closed', 'connect', 'dropped', 'error', 'silence']); // a new line may work; no internet, a bad key or a used-up quota will not

// onDown(text, kind, sound): called when a take could not reach Live (the socket would not open, or dropped during the take). It is the owner's only
// signal that nothing was heard, so it always says what happened and that the words were lost. No turn is started on a dead socket. sound: the take itself
// (16 kHz, 16 bit), so that somebody else can still write it down and answer it.
// onTrouble(line): the moment a take finds Live unreachable (a second or two after it began, not when he lets go), so the
// capsule can say so while he is still talking instead of vanishing; the full telling still comes once, from onDown, at the end.
// onSilent(): the take had no voice (or was a tap), so no turn will start: the overlay must not wait for one.
export function createLiveMic({ session, active, startTurn, log = () => {}, onDown = () => {}, onTrouble = () => {}, onSilent = () => {} }) {
  let open = false, ready = null, buffered = [], size = 0, took = 0, failure = null, warned = false, all = [], kept = 0;
  const down = (kind, detail, sound = null) => {
    log('live_mic_error', { kind });
    try { onDown(`${detail ? `${detail} ` : ''}Gemini Live is not connected, so I did not hear that. Please say it again in a moment.`.trim(), kind, sound); } catch { /* telling is best effort */ }
  };
  const drop = () => { buffered = []; size = 0; };
  // The first press after a quiet spell can meet a line that opens and dies at once. His words are still here: one fresh line, and all of them again.
  const again = async (why) => {
    const s = session(), take = all;
    if (!s || !take.length || kept >= MAX_KEPT || !AGAIN.has(why)) return false;
    try { await s.audioStart(); for (const b of take) if (!s.sendAudio(b)) return false; log('live_take_resent', { why, bytes: took }); return true; } catch { return false; }
  };
  const flush = (s) => { for (const b of buffered) s.sendAudio(b); drop(); };
  return {
    get open() { return open; },
    /** A take began (voice_state listening). */
    begin() {
      if (open || !active()) return;
      const s = session();
      if (!s) return;
      open = true; took = 0; failure = null; warned = false; all = []; kept = 0; drop();
      ready = s.audioStart().then(() => { if (open) flush(s); }).catch((e) => {
        failure = { kind: e?.kind ?? 'connect', detail: e?.live ? String(e.message ?? '') : '' }; drop(); /* the take stays open until it ends, so end() reports it */
        if (open && !warned) { warned = true; try { onTrouble(failure.kind === 'offline' ? 'No internet connection' : 'Cannot reach Gemini Live'); } catch { /* telling is best effort */ } }
      });
    },
    /** One chunk from the helper. */
    chunk(b64) {
      if (!open || typeof b64 !== 'string' || !b64) return;
      const buf = Buffer.from(b64, 'base64');
      took += buf.length;
      if (kept < MAX_KEPT) { all.push(buf); kept += buf.length; }
      const s = session();
      if (s && s.open && !buffered.length && s.sendAudio(buf)) return;
      if (size + buf.length > MAX_BUFFERED) return;
      buffered.push(buf); size += buf.length;
    },
    /** The take is over. `spoke`: the helper heard a voice. A silent take sends nothing on to the model. */
    async end({ spoke = true } = {}) {
      if (!open) return false;
      await ready;
      const s = session();
      // The socket never opened: say so, start nothing. (Reported here, not when it failed, so a cancelled take stays silent.)
      let resent = false;
      if (failure) {
        const f = failure; failure = null; open = false; drop();
        resent = spoke && took >= 3200 && await again(f.kind);
        if (!resent) { const sound = spoke && took >= 3200 && kept < MAX_KEPT ? Buffer.concat(all) : null; all = []; down(f.kind, f.detail, sound); return false; }
      }
      open = false;
      if (!s) { drop(); return false; }
      const silent = !spoke || took < 3200; // under 0.1 s: nothing to answer
      if (silent) { drop(); s.discardAudio(); log('live_mic', { bytes: took, spoke }); try { onSilent(); } catch { /* telling is best effort */ } return false; } // no activityEnd: the model would answer nothing
      if (!resent) flush(s);
      // It dropped during the take: sent again on a fresh line, and only when that fails too are the words lost.
      if (!s.open) { drop(); if (!(await again('dropped'))) { const sound = kept < MAX_KEPT ? Buffer.concat(all) : null; all = []; down('dropped', '', sound); return false; } }
      all = [];
      s.audioEnd();
      log('live_mic', { bytes: took, spoke });
      startTurn();
      return true;
    },
    /** Esc or a cancelled take: what was streamed is thrown away (a fresh socket resumes the conversation). */
    cancel() {
      if (!open) return;
      open = false; drop(); all = [];
      session()?.discardAudio();
    },
  };
}
