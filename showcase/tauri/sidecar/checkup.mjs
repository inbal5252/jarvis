// The Connect screen: every connection and feature is really tried, not just looked up in the settings, and each one that is not right says the one
// thing to do about it. Nothing is sent to other people, nothing is changed; the only thing he notices is one test notification on his phone.
import { tidy } from './phrases.mjs';

const LIMIT = 25_000;
export const ok = (text = 'Works.') => ({ state: 'ok', text }), bad = (text, fix = '', go = null) => ({ state: 'bad', text, fix, go }), off = (text, fix = '', go = null) => ({ state: 'off', text, fix, go });
/** macOS settings pages a button may open, and nothing else. */
export const PANES = { disk: 'Privacy_AllFiles', access: 'Privacy_Accessibility', screen: 'Privacy_ScreenCapture', contacts: 'Privacy_Contacts', automation: 'Privacy_Automation', mic: 'Privacy_Microphone' };
export const paneUrl = (id) => (Object.hasOwn(PANES, id) ? `x-apple.systempreferences:com.apple.preference.security?${PANES[id]}` : null);
export const parseCheckup = (said) => /^(?:(?:check|test|try)(?: (?:all|every|each))?(?: (?:of|one of))?(?: (?:my|your|the))? (?:connections?|features?)(?: and (?:features?|connections?))?|(?:is|are) (?:everything|all (?:my |your |the )?connections?) (?:connected|working|ok|okay)|(?:run|do|start) (?:a |the )?(?:connection check|connections? test|check ?up|full check))(?: again| now)?$/i.test(tidy(said));

/** checks: [{ id, group, name, run: async () => ok|bad|off }] */
export function createCheckup({ checks, build = () => null, load = () => ({}), save = async () => {}, log = () => {}, changed = () => {}, now = Date.now, limit = LIMIT }) {
  let running = null, rows = null;
  const last = () => rows ?? load() ?? {};
  async function one(c) {
    const t0 = now(); let r, t;
    try { r = await Promise.race([Promise.resolve().then(c.run), new Promise((res) => { t = setTimeout(() => res(bad('It did not answer in time.', 'Press Check everything again. If it stays like this, restart Jarvis.')), limit); t.unref?.(); })]); } catch (e) { r = bad('The check broke off.', String(e?.message ?? e).replace(/[A-Za-z0-9_-]{24,}/g, '…').slice(0, 140)); } finally { clearTimeout(t); }
    log('checkup', { id: c.id, state: r.state, ms: now() - t0, ...(r.state === 'ok' ? {} : { text: r.text.slice(0, 140), fix: String(r.fix ?? '').slice(0, 160) }) }); return { id: c.id, group: c.group, name: c.name, ...r };
  }
  function run(opts = {}) {
    running ??= (async () => { const out = []; changed(); try { const list = checks(opts); await Promise.all(list.map(async (c) => { out.push(await one(c)); })); const order = list.map((c) => c.id); out.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)); rows = { at: now(), rows: out, build: build() }; await save(rows); const n = count(out); log('checkup_done', { ...n, quiet: !!opts.quiet }); return rows; } finally { running = null; changed(); } })();
    return running;
  }
  const count = (l) => ({ ok: l.filter((x) => x.state === 'ok').length, bad: l.filter((x) => x.state === 'bad').length, off: l.filter((x) => x.state === 'off').length });
  return {
    /** Once after each new version, by itself. → true when it ran. */
    afterUpdate: async () => { const b = build(); if (!b || last().build === b) return false; await run({ quiet: true }); return true; },
    run, view: () => { const l = last(); return { at: l.at ?? null, rows: l.rows ?? [], running: !!running, ...count(l.rows ?? []) }; },
    say: () => { const v = last(), l = v.rows ?? [], n = count(l); if (!l.length) return 'I have not checked yet.'; const fix = l.filter((x) => x.state === 'bad'); return `${n.ok} of ${l.length} work.${n.bad ? ` ${n.bad} need${n.bad === 1 ? 's' : ''} you: ${fix.slice(0, 4).map((x) => x.name).join(', ')}${fix.length > 4 ? ` and ${fix.length - 4} more` : ''}.` : ''}${n.off ? ` ${n.off} ${n.off === 1 ? 'is' : 'are'} not set up.` : ''}${n.bad || n.off ? ' The Connect screen says what to do for each one.' : ' Everything is connected.'}`; },
  };
}
