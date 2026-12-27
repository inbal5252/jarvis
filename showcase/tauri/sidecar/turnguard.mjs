// Per-turn scope guard for Live: a request is done with what it asked for. Destructive or account-changing steps need this
// turn's words to ask for them, and a simple single-action request ("click the profile icon") allows one effect, then stops.
const NUM = { one: 1, once: 1, two: 2, twice: 2, three: 3, four: 4, five: 5 };
const norm = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

/** True when the words ask for an empty/blank spot ("click anywhere on the white space"). */
export const asksBlank = (words) => /\b(white ?space|blank|empty (space|area|spot|part)|anywhere|background|nothing there|no ?where in particular)\b/.test(norm(words));

/** How many effect actions the words allow: 1 for a simple single action, N for "twice"/"N times", Infinity otherwise. */
export function effectLimit(words) {
  const t = norm(words);
  if (!t) return Infinity;
  const tm = /\b(\d+|two|three|four|five) times\b/.exec(t);
  if (tm) return Number(tm[1]) || NUM[tm[1]] || Infinity;
  if (/\btwice\b/.test(t)) return 2;
  if (/\b(and|then|after that|afterwards|also|next|before|all|every|each|both|others?|everything|multiple|several)\b/.test(t)) return Infinity;
  return /\b(click|press|tap|hit|open|select|choose)\b/.test(t) ? 1 : Infinity;
}

const SAYS = {
  close: /\b(close|shut|quit|exit|delete|remove|trash|get rid|clear|kill)\b/,
  quit: /\b(quit|exit|close|shut|kill|stop)\b/,
  delete: /\b(delete|remove|trash|erase|discard|get rid)\b/,
  signout: /\b(sign|log) ?(out|off)\b|\blogout\b/,
  account: /\b(switch|change|another|other|different|account|sign|log ?in|open \w+ profile)\b/,
};
const DESTRUCT_LABEL = /^\s*(close|close tab|quit|delete|remove|trash|move to trash|sign out|log out|logout|sign off|remove from chrome)\s*$/i;
const ACCOUNT_LABEL = /\bopen .+ profile\b|\badd profile\b|\bmanage (your )?(google )?account\b|\bswitch (profile|account)\b|\b(use|choose) another account\b/i;

/** What a call would do that needs this turn's words to ask for it: { kind, label } or null. */
export function sensitiveStep(name, args) {
  if (name === 'quit_app') return { kind: 'quit', label: String(args?.app ?? args?.name ?? 'the app') };
  if (name === 'window_control' && /close|quit/i.test(String(args?.action ?? ''))) return { kind: 'close', label: 'the window' };
  if (name !== 'act_in_app') return null;
  for (const s of args?.steps ?? []) {
    if (s?.do === 'close_tab') return { kind: 'close', label: 'tabs' };
    const label = String(s?.text ?? s?.label ?? '');
    if (s?.do === 'click_text' || s?.do === 'click') {
      if (/sign ?out|log ?out|logout/i.test(label)) return { kind: 'signout', label };
      if (DESTRUCT_LABEL.test(label)) return { kind: /delete|remove|trash/i.test(label) ? 'delete' : /quit/i.test(label) ? 'quit' : 'close', label };
      if (ACCOUNT_LABEL.test(label)) return { kind: 'account', label };
    }
  }
  return null;
}
const EFFECT_STEPS = new Set(['click', 'click_text', 'click_at', 'close_tab', 'tab', 'open_tab', 'move_tab', 'choose', 'press_button']);
const EFFECT_TOOLS = new Set(['quit_app', 'window_control', 'pointer_drag']);
/** How many effect actions a call carries (clicks and the like); 0 for a look or a read. */
export function effectCount(name, args) {
  if (EFFECT_TOOLS.has(name)) return 1;
  if (name !== 'act_in_app') return 0;
  return (args?.steps ?? []).filter((s) => EFFECT_STEPS.has(s?.do)).length;
}
const hitOf = (call, text) => {
  const m = /\b(?:button|link|tab|menu item|checkbox|radio button|dropdown|pop up button|control)\s+"([^"]{1,60})"/i.exec(String(text ?? ''));
  if (m) return m[1];
  const s = (call.args?.steps ?? []).find((x) => x?.text || x?.label);
  return s ? String(s.text ?? s.label) : 'that control';
};

// "Send the tidier to ...", "ask the scout ...": that specialist does it, as send_agent, and the chat does not quietly do it alone.
const CREW = /\b(?:send|sent|ask|asked|get|have|tell|use|let|dispatch|launch|start)(?: (?:out|to|for))?(?: the| my| a)? (tidier|scout|builder|writer|reviewer)\b(?!'s| (?:report|result|file|said|found|made|wrote))/;
const CREW_TOOLS = new Set(['send_agent', 'tell_agent', 'stop_agent', 'answer_agent', 'agent_report', 'find_tools', 'load_tools']);
export const namedCrew = (words) => CREW.exec(norm(words))?.[1] ?? null;

export class TurnGuard {
  constructor(words) { this.words = norm(words); this.limit = effectLimit(words); this.done = 0; this.last = null; this.crewTold = 0; this.crewDone = false; }
  update(words) { this.words = norm(words); this.limit = effectLimit(words); }
  /** A refusal text, or null when the call may run. Short or empty words (a bare "yes") are never judged. */
  check(call) {
    const who = this.crewDone || this.crewTold >= 2 || CREW_TOOLS.has(call.name) ? null : namedCrew(this.words);
    if (who) { this.crewTold++; return `Not done: he asked for the ${who}, not for you. Call send_agent now with subagent "${who}" and a complete brief (put any folder in inputs), and do none of it yourself.`; }
    if (this.words.split(' ').filter(Boolean).length < 3) return null;
    const sens = sensitiveStep(call.name, call.args);
    if (sens && !(sens.kind === 'account' ? SAYS.account : sens.kind === 'signout' ? SAYS.signout : sens.kind === 'quit' ? SAYS.quit : sens.kind === 'delete' ? SAYS.delete : SAYS.close).test(this.words)) {
      return 'Not done: the user did not ask for that in this request.';
    }
    const n = effectCount(call.name, call.args);
    if (n && this.limit !== Infinity) {
      if (this.done >= this.limit) return `The requested click was done (on ${this.last ?? 'the control'}). Stop and report it; do nothing else.`;
      if (n > this.limit - this.done) return 'Not done: the user asked for one action only. Do just that one and nothing else.';
    }
    return null;
  }
  /** Called with each finished call. */
  record(call, result) {
    if (call.name === 'send_agent' || call.name === 'tell_agent') this.crewDone = true; // launched, or it could not be: either way he may be helped another way now
    if (result?.isError) return;
    const n = effectCount(call.name, call.args);
    if (n) { this.done += n; this.last = hitOf(call, result?.text); }
  }
}
