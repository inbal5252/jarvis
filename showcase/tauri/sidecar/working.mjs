// The light at the top of his screen: on for as long as Jarvis is really busy with something, with what it is and since when. A job in the background said "On it" and
// then nothing for a minute, so he could not tell work from nothing. It looks at what is running instead of being told: a forgotten "finished" can't leave it on.
import { clip } from './phrases.mjs';

/** createWorking({ look() -> [{ id, label, at }] most important first, waiting() -> bool he has a question to answer, ui(msg) }) */
export function createWorking({ look = () => [], waiting = () => false, ui, now = Date.now, everyMs = 400, afterMs = 600, timer = (f, ms) => { const t = setInterval(f, ms); t.unref?.(); return t; } }) {
  const own = new Map(); let seq = 0, topId = null, shown = null, key = '', idle = 0;
  const items = () => { let seen = []; try { seen = look().filter(Boolean); } catch { /* never break anything over a light */ } const all = [...[...own.values()].reverse(), ...seen], known = all.filter((x) => !x.vague); return known.length ? known : all; }; // "Working on it" only when nothing better is known
  const tick = () => {
    const l = items().filter((x) => now() - x.at >= (x.soon ? 0 : afterMs));
    if (!l.length) { if (shown && ++idle > 1) { shown = null; topId = null; key = ''; ui({ kind: 'working', on: false }); } return; } // one quiet look between two steps is not the end
    idle = 0; let asks = false; try { asks = !!waiting(); } catch { /* starting up */ }
    const top = l[0], label = asks ? 'Waiting for your answer' : clip(top.label || 'Working', 46), k = [asks, label, top.at, top.id, l.length].join('|');
    if (k === key) return; key = k; shown = { kind: 'working', on: true, label, at: top.at, more: l.length - 1, asks, stop: !!top.id }; topId = top.id ?? null; ui({ ...shown, ms: now() - top.at });
  };
  timer(tick, everyMs);
  const begin = (label, { soon = false, vague = false } = {}) => { const id = ++seq, x = { label, at: now(), soon, vague }; own.set(id, x); if (soon) tick(); return { say(l) { x.label = l; x.soon = true; tick(); }, end() { own.delete(id); } }; };
  return {
    begin, tick, get on() { return !!shown; }, /** which one it shows: only what is looked up can be stopped, an app that was asked to quit can't be un-asked */ get top() { return topId; },
    /** The light is on until the promise ends. → the same promise */
    during(p, label) { if (!p?.then) return p; const w = begin(label, { vague: true }), end = () => w.end(); p.then(end, end); return p; },
    /** The overlay was opened again: it hears where things stand. */
    again() { if (shown) ui({ ...shown, ms: now() - shown.at }); },
  };
}
