// What comes after the wake-up briefing, and the welcome at the first unlock of the day.
// "When I clap, play music and open my school workspace": kept in the settings, done after the briefing has been spoken, so music never talks over it.
// "Welcome me when I unlock my Mac": off until he asks for it. Once a day, from 5 in the morning, the same opening and briefing as after two claps.
import { clip, tidy } from './phrases.mjs';

const LEAD = /^(?:(?:hey|ok|okay) )?(?:jarvis,? )?(?:please )?/i, CLAP = '(?:i (?:double )?clap(?: (?:twice|two times|my hands))?|you wake up|i wake you(?: up)?)';
/** → { do: 'scene', music, workspace } | { do: 'none' } | { do: 'ask' } | { do: 'unlock', on } | null */
export function parseScene(said) {
  const t = tidy(said).replace(/[’]/g, "'").replace(LEAD, '').replace(/[.!?]+$/, ''); let m;
  if (/^(?:(?:greet|welcome|brief) me (?:when|every time|the first time) i (?:first )?unlock (?:my |the )?(?:mac|computer|screen)(?: (?:in|every) (?:the )?morning| each day| every day)?|when i (?:first )?unlock (?:my |the )?(?:mac|computer|screen)(?: (?:in|every) (?:the )?morning)?,? (?:greet|welcome|brief) me)$/i.test(t)) return { do: 'unlock', on: true };
  if (/^(?:(?:stop|don't) (?:greeting|welcoming|briefing|greet|welcome|brief)(?: me)? when i (?:first )?unlock (?:my |the )?(?:mac|computer|screen))$/i.test(t)) return { do: 'unlock', on: false };
  if (new RegExp(`^what (?:happens|do you do|will you do) when ${CLAP}$`, 'i').test(t)) return { do: 'ask' };
  if (new RegExp(`^(?:when ${CLAP},? (?:just (?:give me )?(?:the |my )?briefing|only (?:the |my )?briefing|do nothing (?:else|more|extra)|don't (?:play|open) (?:anything|music))|(?:stop|don't) (?:play|playing|open|opening) (?:anything|music|.{2,40} workspace) when ${CLAP})$`, 'i').test(t)) return { do: 'none' };
  m = new RegExp(`^when(?:ever)? ${CLAP},? (?:then )?(?:also )?(.{4,160})$`, 'i').exec(t) ?? new RegExp(`^(.{4,120}?) when(?:ever)? ${CLAP}$`, 'i').exec(t); if (!m) return null;
  const out = { do: 'scene', music: null, workspace: null };
  for (const part of m[1].split(/,? and (?:then |also )?(?=(?:play|open|start|put on)\b)|, (?:then )?(?=(?:play|open|start|put on)\b)/i)) {
    const w = /^(?:open|start) (?:my |the )?(.{2,40}?) (?:workspace|setup)$/i.exec(part.trim()), p = /^(?:play|start|put on) (?:me )?(?:some )?(.{2,80}?)(?: on spotify)?$/i.exec(part.trim());
    if (w) out.workspace = w[1].toLowerCase(); else if (p) out.music = /^(?:(?:my |the )?music|spotify|songs?)$/i.test(p[1]) ? true : clip(p[1], 80); else return null; // something else he wants then: not one of the two things that are safe to do unasked
  }
  return out.music || out.workspace ? out : null;
}
export const sceneText = (s) => [s?.workspace ? `open your ${s.workspace} workspace` : '', s?.music === true ? 'play your music' : s?.music ? `play ${s.music}` : ''].filter(Boolean).join(' and ');

/** createWakeScene({ get, set, free() -> bool, open(workspace), play(true or words), workspaces() -> names, locked(), greet(), busy(), log }) */
export function createWakeScene({ get, set, free, open, play, workspaces = () => [], locked = async () => false, greet = () => {}, busy = () => false, log = () => {}, now = Date.now, wait = (ms) => new Promise((r) => { setTimeout(r, ms).unref?.(); }) }) {
  let turn = 0, was = false, looking = false; const day = () => new Date(now()).toLocaleDateString('en-CA');
  return {
    said(text) {
      const c = parseScene(text); if (!c) return null; const s = get();
      if (c.do === 'unlock') { set({ ...s, unlock: c.on, day: day() }); return c.on ? 'OK. From tomorrow, the first time you unlock your Mac, I open everything and give you your briefing.' : 'OK. I stay quiet when you unlock your Mac.'; }
      if (c.do === 'none') { set({ ...s, music: null, workspace: null }); return 'OK. Two claps give you the briefing and nothing else.'; }
      if (c.do === 'ask') { const x = sceneText(s); return `When you clap twice, I open everything and give you your briefing${x ? `. Then I ${x}` : ''}.`; }
      if (c.workspace && !workspaces().some((n) => n.includes(c.workspace))) return `I have no workspace called “${c.workspace}” yet. Set up your windows, say “save this workspace as ${c.workspace}”, and tell me again.`;
      set({ ...s, music: c.music ?? s?.music ?? null, workspace: c.workspace ?? s?.workspace ?? null }); return `OK. When you clap twice, I give you your briefing, and then I ${sceneText(get())}.`;
    },
    /** After a wake-up: waits until the briefing has been said (at most four minutes), then does his two things. */
    async after() {
      const s = get(); if (!s?.music && !s?.workspace) return; const mine = ++turn, end = now() + 240_000; let calm = 0; await wait(8000);
      while (mine === turn && calm < 2 && now() < end) { calm = free() ? calm + 1 : 0; await wait(1500); } if (mine !== turn || calm < 2) return;
      log('wake_scene', { music: !!s.music, workspace: !!s.workspace }); if (s.workspace) await Promise.resolve(open(s.workspace)).catch(() => {}); if (s.music) await Promise.resolve(play(s.music)).catch(() => {});
    },
    cancel() { turn++; },
    /** Every few seconds, only while the welcome is on: from locked to unlocked, the first time today. */
    async look() {
      const s = get(); if (!s?.unlock || looking || s.day === day() || new Date(now()).getHours() < 5) return false; looking = true;
      try { const is = await locked(); if (is) { was = true; return false; } if (!was) return false; was = false; if (busy()) return false; set({ ...s, day: day() }); log('unlock_welcome', {}); greet(); return true; } finally { looking = false; }
    },
  };
}
