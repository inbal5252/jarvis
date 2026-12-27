// Window layouts: "put Chrome on the left and Notes on the right", "Chrome and Notes side by side", "make this full size". Each window is moved by
// the Mac helper (hands place) and read back, so what is said is what happened. The old places are returned for "undo that".
import { tidy, clip } from './phrases.mjs';

const H = 0.5, T = 1 / 3;
export const SPOTS = {
  left: [0, 0, H, 1], right: [H, 0, H, 1], top: [0, 0, 1, H], bottom: [0, H, 1, H], full: [0, 0, 1, 1], center: [0.15, 0.1, 0.7, 0.8],
  'top left': [0, 0, H, H], 'top right': [H, 0, H, H], 'bottom left': [0, H, H, H], 'bottom right': [H, H, H, H],
  'left third': [0, 0, T, 1], 'middle third': [T, 0, T, 1], 'right third': [2 * T, 0, T, 1], 'left two thirds': [0, 0, 2 * T, 1], 'right two thirds': [T, 0, 2 * T, 1],
};
const SPOT = '(top left|top right|bottom left|bottom right|left two[- ]thirds|right two[- ]thirds|left third|middle third|center third|centre third|right third|left|right|top|bottom|middle|center|centre)(?:[- ](?:side|half|corner|hand side))?';
const PUT = new RegExp(`^(put|move|place|snap|have|set)?\\s*(.+?)\\s+(?:on|to|in|at|into)?\\s*(?:the\\s+)?${SPOT}(?:\\s+(?:of|on)\\s+(?:the|my)\\s+screen)?$`, 'i');
const NOT_APP = /\b(?:mouse|cursor|pointer|files?|folders?|tabs?|icons?|text|pictures?|image|camera|bubble|yourself|you|him|me|button|word|words|line|scroll|page|video|song|dock|it to|everything|all)\b/i;
const spotOf = (s) => { const k = s.toLowerCase().replace(/-/g, ' ').replace('centre', 'center'); return k === 'middle' ? 'center' : k === 'center third' ? 'middle third' : k; };
const appOf = (s) => { const t = s.replace(/^(?:the|my|a)\s+/i, '').replace(/\s+(?:window|app)$/i, '').trim(); if (/^(?:it|this|that|this one|window|current window|this window)$/i.test(t)) return 'front'; return t && t.split(' ').length <= 4 && !NOT_APP.test(t) && /^[\p{L}\d][\p{L}\d .+&'-]*$/u.test(t) ? t : null; };
/** The whole utterance as [{ app: 'front' | name, spot }], or null. */
export function parseLayout(said) {
  const t = tidy(said); if (!t || t.length > 160) return null; let m;
  if ((m = /^(?:put|show|open|place|arrange|have)?\s*(.+?)\s+(?:and|next to|beside)\s+(.+?)(?:\s+(?:side by side|next to each other))$/i.exec(t))) { const a = appOf(m[1]), b = appOf(m[2]); return a && b ? [{ app: a, spot: 'left' }, { app: b, spot: 'right' }] : null; }
  if ((m = /^(?:make|set)\s+(.+?)\s+(?:full size|fill the screen|fill my screen|as big as possible|maximi[sz]ed)$/i.exec(t) ?? /^(?:maximi[sz]e|fill the screen with)\s+(.+)$/i.exec(t))) { const a = appOf(m[1]); return a ? [{ app: a, spot: 'full' }] : null; }
  if ((m = /^(?:cent(?:er|re))\s+(this|this window|the window|.+ window)$/i.exec(t))) { const a = appOf(m[1]); return a ? [{ app: a, spot: 'center' }] : null; }
  const parts = t.split(/\s*(?:,\s*(?:and\s+|then\s+)?|\s+and\s+(?:then\s+)?)(?=\S)/i), out = [];
  if (parts.length > 4) return null;
  for (const [i, p] of parts.entries()) {
    if (!(m = PUT.exec(p)) || (!m[1] && (parts.length === 1 || i === 0 && parts.length < 2))) return null;
    const app = appOf(m[2]); if (!app) return null;
    out.push({ app, spot: spotOf(m[3]) });
  }
  return new Set(out.map((x) => x.spot)).size === out.length && new Set(out.map((x) => x.app.toLowerCase())).size === out.length ? out : null;
}
const PLACE = { full: 'full size', center: 'in the middle' }, where = (s) => PLACE[s] ?? `on the ${s}`;
/** place(target, [x, y, w, h], absolute) → the helper's answer; launch(app) → opened or not. → { say, moved: [{ app, id, before }] } */
export async function runLayout(items, { place, launch = async () => false, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const done = [], bad = [], moved = [];
  for (const x of items) {
    const target = x.app === 'front' ? 'front' : `app:${x.app}`, go = () => place(target, SPOTS[x.spot]).catch((e) => ({ error: String(e?.message ?? e) }));
    let r = await go();
    if (/no matching window/i.test(r?.error ?? '') && x.app !== 'front' && await launch(x.app)) for (let i = 0; i < 4 && r?.error; i++) { await wait(900); r = await go(); }
    const name = r?.window?.app ?? (x.app === 'front' ? 'that window' : clip(x.app, 30));
    if (r?.error || !r?.after) { bad.push(/no matching window/i.test(r?.error ?? '') ? `I couldn't find a ${name} window` : /no-access/.test(r?.error ?? '') ? 'macOS is not letting me move windows. Switch Jarvis on in System Settings, Privacy & Security, Accessibility' : /full screen/i.test(r?.error ?? '') ? `${name} is in full screen, and macOS does not let me move it there` : `${name} did not move`); continue; }
    moved.push({ app: name, id: r.window.id, before: r.before });
    const [bx, by, bw, bh] = r.wanted ?? r.after, [ax, ay, aw, ah] = r.after, near = Math.abs(ax - bx) < 40 && Math.abs(ay - by) < 40 && Math.abs(aw - bw) < 40 && Math.abs(ah - bh) < 40;
    done.push(`${name} is ${where(x.spot)}${near ? '' : ', as close as that app allows'}`);
  }
  return { say: [done.length ? `${done.join(' and ')}.` : '', bad.length ? `${[...new Set(bad)].join('. ')}.` : ''].filter(Boolean).join(' '), moved };
}
