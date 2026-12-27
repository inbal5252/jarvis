// "Hey Jarvis" on his iPhone, without Siri. Apple lets no web app listen while it is closed, so the iPhone's own Vocal Shortcuts (Settings, Accessibility)
// listens for the two words and runs this shortcut. Back Tap and the Action button can run it too. It opens Jarvis's call page (mobilepage.mjs), which starts by
// itself: Jarvis says "Yes?" in his own voice and the conversation goes on there, exactly like a call.
//  - A plain https link always opens Safari, never the Jarvis on his Home Screen. The Shortcuts app can open that one with "webapp://" (people report it
//    since iOS 16.4; Apple does not describe it, and it may drop everything after the address). So the shortcut first asks this Mac what to open, and the Mac
//    remembers for a moment that a conversation is wanted: the app asks for that when it comes up. The Mac also learns: an address after which no app came
//    up is not used again, and the last one is the plain link. So nothing on the iPhone has to be made again for that.
//  - The shortcut holds only this Mac's private address, no key. The page opens for his own devices only (Tailscale), and works once that browser was
//    paired with the 6-digit code, like any phone.
//  - Opening a page needs an unlocked iPhone. Apple allows nothing else here: only Siri may talk on a locked one.
//  - Copies from before (they talked through Siri, with a key of their own) still get an answer at /api/hey until he makes the new one.
// UNVERIFIED on a real iPhone: that Safari starts the microphone and the sound without a tap. When it does not, the page asks for one tap.
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { action, attach, fields, filled, sealShortcut, uuid } from './healthlink.mjs';
import { tidy } from './phrases.mjs';

export const HEY = 'Hey Jarvis', HEY_PATH = '/api/hey', HEY_WAIT = 22_000, HEY_PER_HOUR = 90, HEY_LOOK = 4, HEY_OPEN = '/api/hey/open'; // HEY_LOOK: 1 had the red dictation box, 2 talked through Siri, 3 opened Safari, 4 opens the app on his Home Screen
const hash = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

const text = (string) => ({ Value: { string }, WFSerializationType: 'WFTextTokenString' });
/** What may open the app on the Home Screen, tried in this order; the last one is Safari. */
export const HEY_WAYS = [(u) => u.replace(/^https?:/, 'webapp:'), (u) => `webapp://${u}`, (u) => u];
/** Ask the Mac for the address, then open it. */
export function buildHey({ url }) {
  const link = uuid(), got = uuid(), said = uuid();
  return sealShortcut(HEY, [action('downloadurl', { UUID: got, WFURL: text(`${url.replace(/\/$/, '')}${HEY_OPEN}`), WFHTTPMethod: 'POST', ShowHeaders: true, WFHTTPBodyType: 'JSON', WFHTTPHeaders: fields({ 'X-Jarvis': 'hey' }), WFJSONValues: fields({ do: 'open' }) }),
    action('gettext', { UUID: said, WFTextActionText: filled('Contents of URL', got) }), action('url', { UUID: link, WFURLActionURL: filled('Text', said) }), action('openurl', { UUID: uuid(), WFInput: attach('URL', link) })], 1440408063);
}
/** For the Apple Watch (it has no Jarvis app): listens, sends the words, shows the answer. It has a key of its own, which only works inside his private network.
 *  UNVERIFIED on a real Watch: that its requests go through Tailscale on the iPhone. */
export const WATCH = 'Ask Jarvis';
export function buildWatch({ url, key }) {
  const heard = uuid(), got = uuid();
  return sealShortcut(WATCH, [action('dictatetext', { UUID: heard, WFDictateTextStopListening: 'After Pause' }),
    action('downloadurl', { UUID: got, WFURL: text(`${url.replace(/\/$/, '')}${HEY_PATH}`), WFHTTPMethod: 'POST', ShowHeaders: true, WFHTTPBodyType: 'JSON', WFHTTPHeaders: fields({ Authorization: `Bearer ${key}`, 'X-Plain': '1' }), WFJSONValues: fields({ text: filled('Dictated Text', heard) }) }),
    action('showresult', { UUID: uuid(), Text: filled('Contents of URL', got) })], 1440408063);
}
/** settings heyKey (a hash), heyMadeAt, heyAt */
export function createHey({ dir, secrets = null, getConfig, setConfig, address, run = (cmd, args) => new Promise((res) => execFile(cmd, args, { timeout: 60_000 }, (e) => res({ ok: !e }))), now = Date.now, log = () => {}, changed = () => {}, begin = () => {} }) { // begin(): a conversation starts or is over
  const out = path.join(dir, `${HEY}.shortcut`), cfg = () => getConfig() ?? {}; let times = [], oldAt = null, wanted = 0, tried = 0, misses = 0;
  return {
    begin,
    async make({ open = true } = {}) {
      const url = address(); if (!url) return { ok: false, say: 'Set up the Jarvis phone app first. “Hey Jarvis” uses the same private connection.' };
      const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'jarvis-hey-')), raw = path.join(tmp, `${HEY}.shortcut`);
      try {
        await fs.mkdir(dir, { recursive: true }); await fs.writeFile(raw, buildHey({ url }), { mode: 0o600 });
        const sign = (mode) => run('/usr/bin/shortcuts', ['sign', '--mode', mode, '--input', raw, '--output', out]);
        let r = await sign('people-who-know-me'); if (!r.ok) { await run('/usr/bin/plutil', ['-convert', 'binary1', raw]); r = await sign('people-who-know-me'); }
        if (!r.ok) { log('hey', { event: 'sign_failed' }); return { ok: false, say: 'macOS did not sign the shortcut. Check that you are signed in to iCloud on this Mac and online, then try again.' }; }
        await Promise.resolve(secrets?.set('hey-key', '')).catch(() => {}); setConfig({ heyKey: null, heyMadeAt: now(), heyAt: null, heyWent: null, heyWay: 0, heyWayOk: false, heyLook: HEY_LOOK }); log('hey', { event: 'made' }); changed();
        if (open) await run('/usr/bin/open', [out]);
        return { ok: true, say: 'The shortcut is open on this Mac. Press Add Shortcut, and Replace if it asks. It comes to your iPhone by itself through iCloud.' };
      } finally { await fs.rm(tmp, { recursive: true, force: true }).catch(() => {}); }
    },
    async makeWatch({ open = true } = {}) {
      const url = address(); if (!url) return { ok: false, say: 'Set up the Jarvis phone app first. The Watch uses the same private connection.' };
      const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'jarvis-watch-')), raw = path.join(tmp, `${WATCH}.shortcut`), to = path.join(dir, `${WATCH}.shortcut`), key = crypto.randomBytes(24).toString('base64url');
      try {
        await fs.mkdir(dir, { recursive: true }); await fs.writeFile(raw, buildWatch({ url, key }), { mode: 0o600 });
        const r = await run('/usr/bin/shortcuts', ['sign', '--mode', 'people-who-know-me', '--input', raw, '--output', to]); if (!r.ok) return { ok: false, say: 'macOS did not sign the shortcut. Check that you are signed in to iCloud on this Mac and online, then try again.' };
        setConfig({ watchKey: hash(key), watchMadeAt: now() }); log('hey', { event: 'watch_made' }); changed(); if (open) await run('/usr/bin/open', [to]);
        return { ok: true, say: 'The shortcut “Ask Jarvis” is open on this Mac. Press Add Shortcut. Then on your iPhone: Shortcuts, hold Ask Jarvis, Details, Show on Apple Watch.' };
      } finally { await fs.rm(tmp, { recursive: true, force: true }).catch(() => {}); }
    },
    allowed(header) { const k = /^Bearer ([A-Za-z0-9_-]{20,80})$/.exec(String(header ?? ''))?.[1], is = (h) => !!k && !!h && crypto.timingSafeEqual(Buffer.from(hash(k)), Buffer.from(String(h).padEnd(64).slice(0, 64))); if (is(cfg().watchKey)) return true; const yes = is(cfg().heyKey); if (!yes) { oldAt = now(); log('hey', { event: 'old_copy' }); } return yes; },
    /** The shortcut asks what to open. The one before never brought the app up, and that was not a moment ago: the next way is used from now on. */
    open() {
      const url = address(); if (!url) return null; const t = now(), c = cfg(); let way = Math.min(c.heyWay ?? 0, HEY_WAYS.length - 1);
      if (tried && t - tried > 4000) misses++; // one that worked before gets a second chance
      if (misses > (c.heyWayOk ? 1 : 0) && way < HEY_WAYS.length - 1) { misses = 0; setConfig({ heyWay: ++way, heyWayOk: false }); log('hey', { event: 'next_way', way }); changed(); }
      wanted = tried = t; log('hey', { event: 'open', way }); return HEY_WAYS[way](`${url.replace(/\/$/, '')}/?talk`);
    },
    wants: () => wanted > 0 && now() - wanted < 20_000,
    /** A page wants to know whether to start. home: the app on his Home Screen, not Safari; fresh: it just came to the front (one that was open all along proves nothing). → yes only once. */
    came(home, fresh = true) {
      const t = now(), yes = wanted > 0 && t - wanted < 20_000, app = (cfg().heyWay ?? 0) < HEY_WAYS.length - 1; if (yes) { misses = 0; if (home && fresh && app && t - tried < 10_000 && !cfg().heyWayOk) { setConfig({ heyWayOk: true }); log('hey', { event: 'app_opened', way: cfg().heyWay ?? 0 }); changed(); } tried = 0; }
      wanted = 0; return yes;
    },
    /** For a call's notification: this shortcut opens the app where a link would open Safari. Only once that was seen to work. */
    inApp: () => {
      if ((cfg().heyLook ?? 1) < 4 || !cfg().heyWayOk || !cfg().heyMadeAt) return null; const url = address();
      // ringDirect: his choice on the Calls page. Whether another app than Shortcuts may open a Home Screen app is not certain; reports differ.
      return cfg().ringDirect && url ? HEY_WAYS[Math.min(cfg().heyWay ?? 0, HEY_WAYS.length - 2)](`${url.replace(/\/$/, '')}/?answer`) : `shortcuts://run-shortcut?name=${encodeURIComponent(HEY)}`;
    },
    /** The call page was opened by his words. */
    used() { if (now() - (cfg().heyAt ?? 0) > 5000) { setConfig({ heyAt: now() }); log('hey', { event: 'talk' }); changed(); } },
    /** How that conversation went (mobilepage.mjs, "report"): only what helps to find a silent microphone is kept. */
    went(i) { setConfig({ heyWent: { at: now(), why: i.why, sent: i.sent ?? 0, heard: i.heard ?? 0, peak: i.peak ?? 0, listened: i.listened ?? 0 } }); changed(); },
    /** What to tell him when the last one failed, or null. */
    trouble() {
      const w = cfg().heyWent; if (!w || w.at < (cfg().heyMadeAt ?? 0) || w.heard > 0) return null;
      if (w.why === 'refused') return ['Jarvis opened, but Safari did not allow the microphone.', 'On your iPhone, on that page: the button left of the address, Website Settings, Microphone, Allow.'];
      if (w.why === 'nomic') return ['Jarvis opened, but the microphone did not start.', 'Close other apps that use the microphone, then try again.'];
      if (w.listened < 5) return null;
      return w.peak === 0 ? ['Jarvis opened, but your iPhone gave no sound at all.', 'Restart the iPhone, then try again.'] : w.sent ? ['Jarvis heard you, but could not make out words.', 'Try again in a quieter place.'] : ['Jarvis opened and listened, but heard no voice.', 'Talk after he says “Yes?”, close to the iPhone.'];
    },
    /** Counts one question. false: too many in an hour. */
    take() { const t = now(); times = times.filter((x) => t - x < 36e5); if (times.length >= HEY_PER_HOUR) return false; times.push(t); if (t - (cfg().heyAt ?? 0) > 60_000) { setConfig({ heyAt: t }); changed(); } return true; },
    view: () => ({ safari: (cfg().heyWay ?? 0) >= HEY_WAYS.length - 1, app: !!cfg().heyWayOk, look: cfg().heyLook ?? 1, made: cfg().heyMadeAt ?? null, at: cfg().heyAt ?? null, oldAt }),
    async forget() { await secrets?.set('hey-key', ''); setConfig({ heyKey: null, heyMadeAt: null, heyAt: null, heyWent: null }); await fs.rm(out, { force: true }).catch(() => {}); changed(); },
  };
}
/** What ends the conversation. */
export const HEY_END = /^(?:(?:ok(?:ay)?|no|yes|and|that's|thats)[, ]+)*(?:stop|bye|good ?bye|bye bye|thanks|thank you|that's all|that is all|that's it|nothing(?: else)?|never ?mind|cancel|i'm done|we're done|done|go to sleep|good night)(?: (?:jarvis|for now|now|bye|very much|so much))*$/i;
export const parseWatch = (said) => /^(?:set ?up|connect|make|create|add|install) (?:jarvis (?:on|for) )?(?:the |my )?(?:apple )?watch(?: shortcut| commands?)?$/i.test(tidy(said));
export const parseHey = (said) => /^(?:set ?up|connect|make|create|turn on|install) (?:the |my )?[“"']?(?:hey jarvis|siri shortcut|car mode)[”"']?(?: shortcut)?(?: (?:on|for|to|with) (?:my |the )?(?:i?phone|car|speaker|siri))?$/i.test(tidy(said).replace(/^hey /i, 'hey '));
