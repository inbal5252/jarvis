// Saying yes or no out loud to a pending Allow prompt, for the "always ask" tier (a connection's tool that sends,
// deletes, pays, posts or deploys). Narrow on purpose:
//  - only the user's own speech (the voice helper's final transcript, wired in sidekick.mjs onVoice) calls this;
//    tool results, web pages and model text never reach it;
//  - the WHOLE utterance must be one of the short phrases below (nothing before or after it);
//  - only a prompt registered as voiceable counts, and only when exactly one is waiting;
//  - an utterance that matches is consumed (it is not also sent to the model); anything else is untouched.
const YES = new Set(['yes', 'yeah', 'yep', 'yes please', 'yes do it', 'yes go ahead', 'yes allow it', 'yes send it', 'yeah send it', 'send it', 'approve', 'approve it', 'approved', 'go ahead', 'do it', 'allow', 'allow it']);
const NO = new Set(['no', 'no thanks', 'no thank you', 'nope', 'dont send it', 'do not send it', 'no dont send it', 'no do not', 'no dont', 'cancel', 'cancel it', 'dont', 'dont do it', 'do not', 'do not do it', 'deny', 'deny it', 'never mind', 'nevermind']);

const YES_HE = new Set(['כן', 'כן בבקשה', 'כן תשלח', 'תשלח', 'מאשר', 'אני מאשר']), NO_HE = new Set(['לא', 'לא תודה', 'אל תשלח', 'לא תשלח', 'בטל', 'תבטל', 'עזוב']);

/** 'yes', 'no' or null. Exact short phrases only; punctuation and case are ignored, nothing else is. */
export function spokenVerdict(text) {
  const he = String(text ?? '').replace(/[\u0591-\u05C7]/g, '').replace(/[^\u05D0-\u05EA\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (he && !/[a-z0-9]/i.test(String(text))) return YES_HE.has(he) ? 'yes' : NO_HE.has(he) ? 'no' : null;
  const t = String(text ?? '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t || t.length > 24) return null;
  if (YES.has(t)) return 'yes';
  if (NO.has(t)) return 'no';
  return null;
}

// A MISSION prompt (approvals.mjs) is stricter: a bare yes/no counts only when the question was really spoken aloud in the
// last 90 s; otherwise the user has to say the class out loud ("allow payments"), which names what is being allowed.
export const SPOKEN_WINDOW_MS = 90_000;
/** How long a plain question can be answered out loud. Later on a "yes" is more likely meant for something else; its buttons stay. */
export const VOICE_ANSWER_MS = 3 * 60_000;
const CLASS_WORDS = {
  payment: ['payment', 'payments', 'paying', 'purchase', 'purchases', 'purchasing'],
  message: ['message', 'messages', 'messaging', 'email', 'emails', 'emailing'],
  public: ['post', 'posts', 'posting', 'publish', 'publishing', 'publication', 'publications', 'public'],
  delete: ['delete', 'deleting', 'deletion', 'deletions', 'deletes', 'remove', 'removing', 'removal'],
  account: ['account', 'accounts', 'signup', 'signups', 'registration'],
  install: ['install', 'installs', 'installing', 'installation', 'installations'],
};
/** 'yes' when the whole utterance is "allow <word for this class>" (optionally "yes"/"please" around it), else null. */
export function allowPhrase(text, cls) {
  const words = CLASS_WORDS[cls];
  if (!words) return null;
  const t = String(text ?? '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t || t.length > 40) return null;
  const m = /^(?:yes )?allow (?:the |all |all the )?([a-z]+)(?: actions?)?(?: please)?$/.exec(t);
  return m && words.includes(m[1]) ? 'yes' : null;
}

/** The prompts waiting on the user. add() registers one (voiceable: may be answered by voice); the caller's own
 *  resolve is called with 'yes' or 'no' (any non-yes is a no everywhere isYes is used). */
export function createVoiceAsks({ changed = () => {} } = {}) {
  const asks = new Map(); // id → { resolve, voiceable, at, spoiled }
  const fresh = (a, now) => !a.spoiled && now - a.at <= VOICE_ANSWER_MS;
  return {
    /** Would a plain spoken yes or no be an answer right now? Then the next take is written down, not sent to the live voice as sound (sidekick.mjs liveMicOn). */
    waiting(now = Date.now()) { const open = [...asks.values()].filter((a) => a.voiceable); return open.length === 1 && (open[0].mission ? open[0].mission.spokenAt != null && now - open[0].mission.spokenAt <= SPOKEN_WINDOW_MS : fresh(open[0], now)); },
    /** Something else was asked of him meanwhile: a bare yes may be the answer to that, so only the buttons count for these. */
    spoil() { for (const a of asks.values()) if (!a.mission) a.spoiled = true; changed(); },
    /** mission: null for an ordinary prompt, or { cls, spokenAt } for a mission approval (spokenAt = when its question was read aloud). */
    add(id, resolve, voiceable = false, mission = null, now = Date.now()) { asks.set(id, { resolve, at: now, spoiled: false, voiceable: !!voiceable, mission: mission ? { cls: mission.cls ?? null, spokenAt: mission.spokenAt ?? null } : null }); changed(); },
    drop(id) { if (asks.delete(id)) changed(); },
    /** He started on something else: the plain question he could have answered out loud is closed, unanswered (a mission's stays: it has its own rules). */
    dismiss() { const gone = [...asks].filter(([, a]) => a.voiceable && !a.mission); for (const [id] of gone) asks.delete(id); if (gone.length) changed(); for (const [, a] of gone) a.resolve(null); return gone.length; },
    /** What a spoken line does: returns { id, verdict } when it answered the one pending voiceable prompt, else null. */
    answer(text, now = Date.now()) {
      const open = [...asks].filter(([, a]) => a.voiceable);
      if (open.length !== 1) return null;
      const [id, a] = open[0];
      let verdict = spokenVerdict(text);
      if (a.mission) {
        const heard = a.mission.spokenAt != null && now - a.mission.spokenAt >= 0 && now - a.mission.spokenAt <= SPOKEN_WINDOW_MS;
        if (!heard) verdict = null; // never heard the question: a bare yes/no does nothing
        if (!verdict) verdict = allowPhrase(text, a.mission.cls); // "allow <class>" always works, heard or not
      } else if (!fresh(a, now)) verdict = null;
      if (!verdict) return null;
      asks.delete(id); changed();
      a.resolve(verdict);
      return { id, verdict };
    },
    get size() { return asks.size; },
  };
}
