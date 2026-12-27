// "Save this workspace as editing", "open my editing workspace", "where was I": the open apps, their windows' places and Chrome's tabs, kept by name.
// Titles and addresses stay on this Mac. Private windows and addresses with a secret in them are left out. Opening never closes anything.
import { clip, tidy } from './phrases.mjs';

export const MAX_SNAPS = 20, MAX_TABS = 25;
export function parseSnap(said) {
  const t = tidy(said).replace(/[.!?]+$/, ''); let m;
  if ((m = /^save (?:this |my |the )?(?:workspace|setup|windows)(?: as| called| named)? (?:my )?(.{2,40})$/i.exec(t))) return { do: 'save', name: m[1].toLowerCase() };
  if ((m = /^(?:open|restore|bring back|load) (?:my |the )?(.{2,40}?) (?:workspace|setup)$/i.exec(t) ?? /^(?:open|restore|load) (?:the )?workspace (.{2,40})$/i.exec(t))) return { do: 'open', name: m[1].toLowerCase() };
  if ((m = /^(?:delete|forget) (?:my |the )?(.{2,40}?) (?:workspace|setup)$/i.exec(t))) return { do: 'drop', name: m[1].toLowerCase() };
  if (/^(?:list|show|what are) (?:me )?my (?:saved )?(?:workspaces|setups)$/i.test(t)) return { do: 'list' };
  if (/^(?:where was i|what was i (?:doing|working on)(?: before)?|bring me back(?: to (?:it|work|what i was doing))?|get me back to work)$/i.test(t)) return { do: 'back' };
  return null;
}
/** An address worth opening again: http(s), and no sign-in code or key inside it. */
export function safeTab(url) { try { const u = new URL(url); if (!/^https?:$/.test(u.protocol) || /(?:token|code|key|secret|session|auth|password|sig)=/i.test(u.search + u.hash)) return null; return u.href.slice(0, 600); } catch { return null; } }
/** windows() → [{ app, title, bounds }]; tabs() → [url]; launch(app), openUrl(url), place(app, box) */
export function createSnapshots({ files, windows, tabs, launch, openUrl, place, isPrivate = () => false, idle = () => 0, now = Date.now, wait = (ms) => new Promise((r) => setTimeout(r, ms)), own = /^(?:Jarvis|Roamies|Dock|Finder)$/i }) {
  const load = () => files.load('workspaces-saved') ?? {}, seen = []; let quiet = false;
  async function take() {
    const w = (await windows()).filter((x) => x.app && !own.test(x.app) && !isPrivate(x)), apps = []; for (const x of w) if (!apps.some((a) => a.app === x.app)) apps.push({ app: x.app, title: clip(x.title ?? '', 100), box: Array.isArray(x.bounds) ? x.bounds : null });
    return { at: now(), apps: apps.slice(0, 20), tabs: [...new Set((await tabs().catch(() => [])).map(safeTab).filter(Boolean))].slice(0, MAX_TABS) };
  }
  async function open(s) {
    let n = 0; for (const a of s.apps) { try { if (await launch(a.app) !== false) n++; } catch { /* it may be gone */ } }
    const have = new Set((await tabs().catch(() => [])).map(safeTab)); const fresh = s.tabs.filter((u) => !have.has(u)); for (const u of fresh) await openUrl(u);
    await wait(1500); for (const a of s.apps) if (a.box) await place(a.app, a.box).catch(() => {});
    return `${n} app${n === 1 ? '' : 's'}${fresh.length ? ` and ${fresh.length} tab${fresh.length === 1 ? '' : 's'}` : ''} open.`;
  }
  async function run(c) {
    const all = load(), key = Object.keys(all).find((k) => k === c.name) ?? Object.keys(all).find((k) => c.name && k.includes(c.name));
    if (c.do === 'save') { if (!all[c.name] && Object.keys(all).length >= MAX_SNAPS) return `You have ${MAX_SNAPS} saved. Delete one first.`; const s = await take(); if (!s.apps.length) return 'I see no windows to save.'; all[c.name] = s; await files.save('workspaces-saved', all); return `Saved “${c.name}”: ${s.apps.map((a) => a.app).slice(0, 5).join(', ')}${s.tabs.length ? ` and ${s.tabs.length} tabs` : ''}.`; }
    if (c.do === 'open') return key ? open(all[key]) : `I have no workspace called “${c.name}”. ${Object.keys(all).length ? `You have: ${Object.keys(all).join(', ')}.` : 'Say “save this workspace as” and a name.'}`;
    if (c.do === 'drop') { if (!key) return 'I have no workspace with that name.'; delete all[key]; await files.save('workspaces-saved', all); return `Deleted “${key}”.`; }
    if (c.do === 'list') return Object.keys(all).length ? `Your workspaces: ${Object.keys(all).join(', ')}.` : 'None yet. Set up your windows, then say “save this workspace as” and a name.';
    const b = seen.at(-1); if (!b) return 'I have not seen you work on anything since I started.';
    const t = new Date(b.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); await launch(b.app).catch(() => {}); return `At ${t} you were in ${b.app}${b.title ? `, on “${b.title}”` : ''}. It is in front again.${b.before ? ` Before that: ${b.before}.` : ''}`;
  }
  return { run, take, names: () => Object.keys(load()),
    /** Called with the front window now and then: remembers the last thing he stayed on, and stops while he is away. */
    look(f) { if (!f?.app || own.test(f.app) || isPrivate(f)) return; if (idle() > 120) { quiet = true; return; } const l = seen.at(-1), title = clip(f.title ?? '', 90); if (l && l.app === f.app && l.title === title) { l.n++; l.at = now(); return; } const stay = seen.filter((x) => x.n >= 2 && x.app !== f.app).at(-1); seen.push({ app: f.app, title, at: now(), n: 1, before: stay ? `${stay.app}${stay.title ? `, “${stay.title}”` : ''}` : '' }); if (seen.length > 30) seen.shift(); quiet = false; } };
}
