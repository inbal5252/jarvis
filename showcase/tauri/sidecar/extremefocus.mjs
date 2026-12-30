// Extreme focus (30 Dec, Inbal): during a focus block, anything distracting that comes to the front is closed at once,
// and he hears a short push back to work ("That won't help you get it done. Back to work."). A distracting app is
// quit; a distracting site is only that tab, closed; the browser and work apps are left alone. Never Jarvis, Finder,
// Terminal, code editors or Claude. Lists can be changed in the settings file (extremeFocusApps / extremeFocusSites).

export const DISTRACTING_APPS = ['WhatsApp', 'Messages', 'Discord', 'Telegram', 'Instagram', 'TikTok', 'Facebook', 'Messenger', 'Twitter', 'X', 'Reddit', 'Netflix', 'TV', 'Music', 'Spotify', 'Podcasts', 'News', 'Steam', 'Epic Games Launcher', 'Battle.net', 'Roblox', 'Minecraft', 'Chess', 'Photo Booth', 'Twitch', 'YouTube', 'Snapchat', 'Pinterest'];
export const DISTRACTING_SITES = ['youtube.com', 'youtu.be', 'tiktok.com', 'instagram.com', 'facebook.com', 'x.com', 'twitter.com', 'reddit.com', 'netflix.com', 'twitch.tv', 'snapchat.com', 'pinterest.com', '9gag.com', 'disneyplus.com', 'primevideo.com', 'web.whatsapp.com', 'discord.com', 'roblox.com', 'chess.com', 'kick.com'];
const NEVER = /^(?:jarvis|roamies|finder|terminal|iterm2?|xcode|visual studio code|code|cursor|claude|chatgpt|codex|system settings|activity monitor|loginwindow|dock)$/i;
const BROWSERS = /^(?:google chrome|safari|arc|brave browser|microsoft edge|firefox|opera|vivaldi)$/i;

export const LINES = [
  "That won't help you get it done. Back to work.",
  'Not now. Back to your work.',
  "Closed. You're in extreme focus, so back to it.",
  "That can wait. Let's get it done first.",
  "Nice try. Back to work.",
];

/** → { kind: 'app', app } | { kind: 'tab', app, site } | null for what is in front now. */
export function distraction(front, { apps = DISTRACTING_APPS, sites = DISTRACTING_SITES } = {}) {
  const app = String(front?.app ?? '').trim(); if (!app || NEVER.test(app)) return null;
  if (BROWSERS.test(app)) {
    let host = ''; try { host = new URL(String(front?.url ?? '')).hostname.toLowerCase().replace(/^www\.|^m\./, ''); } catch { return null; }
    const site = sites.find((s) => host === s || host.endsWith(`.${s}`));
    return site ? { kind: 'tab', app, site } : null;
  }
  return apps.some((a) => a.toLowerCase() === app.toLowerCase()) ? { kind: 'app', app } : null;
}

/** EXTREME words: "extreme focus (for 2 hours) (on X)", "hard focus", "lock in", "lockdown mode". → { minutes|null, task } or null. */
export function parseExtreme(text) {
  const t = String(text ?? '').trim().replace(/[.!]+$/, '');
  const m = /^(?:(?:hey )?jarvis[, ]+)?(?:please |start |turn on |go into |enter |begin )?(?:an? )?(?:extreme|hard ?core|hard|strict|deep|total) focus(?: mode)?(?: (?:for|of) ([^,:]+?))?(?:[,:]? (?:on|to|while i|so i can) (.+))?$/i.exec(t)
    ?? /^(?:(?:hey )?jarvis[, ]+)?(?:let'?s |time to )?lock (?:me )?in(?: (?:for|of) ([^,:]+?))?(?:[,:]? (?:on|to) (.+))?$/i.exec(t);
  if (!m) return null;
  return { minutes: m[1] ? durationMin(m[1]) : null, task: String(m[2] ?? '').slice(0, 120) };
}
export const EXTREME_END = /^(?:(?:hey )?jarvis[, ]+)?(?:stop|end|turn off|cancel|exit|quit) (?:the )?(?:extreme|hard|strict|deep|total) focus(?: mode)?[.!]?$/i;
function durationMin(s) {
  const t = String(s).toLowerCase(), n = (w) => ({ a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, half: 0.5 }[w] ?? Number(w));
  let m = /(\d+(?:\.\d+)?|an?|one|two|three|four)\s*(?:and a half\s*)?(hours?|hrs?|h)\b/.exec(t); if (m) return Math.round((n(m[1]) + (/and a half/.test(t) ? 0.5 : 0)) * 60);
  m = /(\d+)\s*(?:minutes?|mins?|m)\b/.exec(t); if (m) return Number(m[1]);
  if (/half an hour/.test(t)) return 30;
  return null;
}

/** front() → { app, url }, closeTab(app), quitApp(app), say(line), on() → is a focus block still running. */
export function createExtremeFocus({ front, closeTab, quitApp, say, on, log = () => {}, lists = () => ({}), everyMs = 1500, now = Date.now }) {
  let timer = null, busy = false, last = { key: '', at: 0 }, n = 0, closed = 0;
  async function tick() {
    if (!on()) return stop('ended'); if (busy) return;
    busy = true;
    try {
      const d = distraction(await front().catch(() => null), lists()); if (!d) return;
      const key = `${d.kind}:${d.app}:${d.site ?? ''}`; if (key === last.key && now() - last.at < 4000) return; last = { key, at: now() };
      if (d.kind === 'tab') await closeTab(d.app); else await quitApp(d.app);
      closed++; log('extreme_focus', { closed: d.kind, what: d.site ?? d.app });
      say(LINES[n++ % LINES.length]);
    } catch (e) { log('extreme_focus', { error: String(e?.message ?? e).slice(0, 120) }); }
    finally { busy = false; }
  }
  function start() { if (timer) return; timer = setInterval(tick, everyMs); timer.unref?.(); void tick(); log('extreme_focus', { on: true }); }
  function stop(why = 'stopped') { if (!timer) return; clearInterval(timer); timer = null; log('extreme_focus', { on: false, why, closed }); closed = 0; }
  return { start, stop, active: () => !!timer, tick };
}
