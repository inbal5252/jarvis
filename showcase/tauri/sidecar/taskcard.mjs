// A visible task card for every action: the request's title, each effect step with its honest result
// (done / not confirmed / failed with the real reason) and elapsed time, finished with one plain end label.
// Fed by the same tool events as activity.mjs, so voice, Live and missions all show it. Never holds typed text or paths.
import { describe } from './activity.mjs';
import { UNCONFIRMED_RESULT } from './geminilive.mjs';

// Tools that change something (EFFECTISH + the ones that open, play, connect or send).
export const CARD_TOOLS = new Set(['draw', 'act_in_app', 'web_page', 'type_in_window', 'window_control', 'pointer_drag', 'focus_app', 'write_in_docs', 'play_music', 'open',
  'quit_app', 'run_command', 'write_file', 'add_connection', 'use_connection', 'message_contact', 'schedule_job', 'update_job']);

const clip = (s, n) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
// The real reason from a failed result, one short line, no paths.
const reasonOf = (r) => clip(String(r ?? '').replace(/(?:\/[\w.@ -]+){2,}/g, 'a file'), 90) || 'it failed';

export function createTaskCard({ now = () => Date.now() } = {}) {
  let card = null; const open = new Map(); // tool id -> step
  return {
    get exists() { return !!card; },
    // First effect tool of a request starts the card; later ones add steps. Other tools never make one.
    start(id, name, args, title) {
      if (!CARD_TOOLS.has(name)) return false;
      const d = describe(name, args ?? {});
      if (!card || card.endLabel) { card = { title: clip(title, 70) || d?.[0] || 'Working', startedAt: now(), endedAt: null, steps: [], endLabel: null }; open.clear(); }
      const step = { tool:name, label: d?.[0] ?? name.replace(/_/g, ' '), status: 'running', note: '', at: now(), ms: null };
      card.steps.push(step); open.set(id, step); return true;
    },
    end(id, isError, result) {
      const s = open.get(id); if (!s) return false; open.delete(id);
      const text = typeof result === 'string' ? result : result == null ? '' : (result.text ?? JSON.stringify(result));
      s.ms = now() - s.at;
      if (isError) { s.status = 'failed'; s.note = reasonOf(text); }
      else if (UNCONFIRMED_RESULT.test(text) || /\bnot verified\b/i.test(text)) { s.status = 'unconfirmed'; s.note = 'not confirmed'; }
      else s.status = 'done';
      return true;
    },
    // The request is over; steps still running were cut off. Returns the honest end label.
    finish({ stopped = false } = {}) {
      if (!card || card.endLabel) return card?.endLabel ?? null;
      for (const s of open.values()) { s.status = 'failed'; s.note = 'stopped before it finished'; }
      open.clear();
      const bad = card.steps.find((s) => s.status === 'failed'), un = card.steps.some((s) => s.status === 'unconfirmed');
      const recovered=bad&&card.steps.filter(s=>s.status==='failed').every(f=>{
        const i=card.steps.indexOf(f);return card.steps.slice(i+1).some(s=>s.tool===f.tool&&s.status==='done');
      });
      card.endLabel = stopped ? 'Stopped' : recovered&&!un?'Done after recovery':bad ? `Didn't finish: ${bad.note}` : un ? 'Done, but not confirmed. Please check' : 'Done';
      card.endedAt = now(); return card.endLabel;
    },
    clear() { card = null; open.clear(); },
    // For the panel: null when there is no card.
    state() {
      if (!card) return null;
      const t = now();
      return { title: card.title, active: !card.endLabel, elapsedMs: (card.endedAt ?? t) - card.startedAt, endLabel: card.endLabel,
        current: [...open.values()].at(-1)?.label ?? null, steps: card.steps.map((s) => ({ label: s.label, status: s.status, note: s.note, ms: s.ms })) };
    },
  };
}
