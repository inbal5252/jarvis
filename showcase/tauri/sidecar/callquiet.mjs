// While his iPhone is ringing, connecting or on a call, this Mac says nothing out loud (26 December: an agent's news was spoken from the
// Mac's speakers while his phone was still ringing). One place decides it: what the Mac would have said goes into the call, waits until
// he answers, or, when he does not answer, goes to his phone as a notification. It is never said on the Mac afterwards.
const ABOUT_THE_RING = /^(?:Calling your phone\.|I am already calling your phone\.)$/; // said of the ring itself: nothing to pass on
export function createCallQuiet({ ringing = () => false, active = () => false, inTurn = () => false, tell = () => {}, push = () => {}, log = () => {} } = {}) {
  let held = [];
  const yes = (f) => { try { return !!f(); } catch { return false; } }; // asked while the app is still starting: no
  const on = () => yes(ringing) || yes(active);
  const take = () => { const l = held; held = []; return l; };
  return {
    on, take,
    /** A line the Mac would say. true: it is not for the Mac. Inside a phone turn the turn's own reply carries it. */
    line(text) {
      if (!on()) return false; const t = String(text ?? '').trim(); if (!t || yes(inTurn) || ABOUT_THE_RING.test(t)) return true;
      if (yes(active)) { tell(t); log('call_quiet', { to: 'call' }); } else { held = [...held.filter((x) => x !== t), t].slice(-5); log('call_quiet', { to: 'held' }); }
      return true;
    },
    /** A { kind: 'speech' } message for the Mac's speakers. true: don't play it. */
    blocks: (msg) => msg?.kind === 'speech' && !!msg.pcm && on(),
    /** Looked at every second: what is still waiting when the ringing is over. */
    tick() { if (!held.length || yes(ringing)) return; const l = take(); if (yes(active)) for (const t of l) tell(t); else push(l.join(' ')); },
  };
}
