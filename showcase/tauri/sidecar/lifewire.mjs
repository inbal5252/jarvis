// Joins lifememory.mjs and leavenow.mjs to the app: what he says goes through route() on the Mac and phone() for his iPhone, and tick() runs the reminders.
import { createLifeMemory, parseLife } from './lifememory.mjs';
import { createLeaveNow, createRouter, parseLeave } from './leavenow.mjs';

const TOGGLE = /^(?:(?:hey )?jarvis[, ]+)?turn (on|off) (?:the )?leave(?:[- ]now)? alerts[.!]?$/i;

/** app: knowledge, config, save(), facts { add, list, forget }, events(from,to), mcp, where(), notify({title,body,url}), tell({title,body}), ring({why,line}), changed(), log() */
export function createLife({ knowledge, config, save = () => {}, facts = null, events, mcp = null, where, notify, tell, ring, changed = () => {}, log = () => {}, fetchImpl, now = Date.now }) {
  const kept = (key) => ({ get: () => config[key] ?? {}, set: (v) => { config[key] = v; save(); } });
  const memory = createLifeMemory({
    knowledge, state: kept('lifeMemory'), changed, log, now,
    alsoRemember: async (t) => { await facts?.add(t); },
    alsoForget: async (t) => { const same = t.trim().replace(/\s+/g, ' ').slice(0, 240); for (const f of (await facts?.list()) ?? []) if (f.text === same) await facts.forget(f.id); }, // store.mjs keeps a fact tidied and 240 characters long
  });
  const leave = createLeaveNow({ events, where, notify, ring, state: kept('leaveNow'), log, now, route: createRouter({ mcp, now, ...(fetchImpl ? { fetchImpl } : {}) }) });

  /** → a promise of the line, or null when this is not for us. Decided at once, so anything else goes on to the chat untouched. */
  function command(text) {
    const on = TOGGLE.exec(String(text ?? '').trim()); if (on) { config.leaveAlerts = on[1].toLowerCase() === 'on'; save(); return Promise.resolve(`Leave-now alerts are ${on[1].toLowerCase()}.`); }
    const l = parseLeave(text); if (l) return leave.answer(l);
    const c = parseLife(text); if (!c) return null;
    const list = memory.view(), has = (s) => list.some((r) => String(s).toLowerCase().split(/\s+/).every((w) => r.text.toLowerCase().includes(w)));
    // Nothing saved about it: the chat knows other things (contacts, the calendar, its own facts) and answers instead.
    if ((c.do === 'forget' && !has(c.what)) || (c.do === 'about' && !has(c.who)) || (c.do === 'when' && !has(`${c.name} ${c.what}`))) return null;
    return memory.answer(c).then((line) => line ?? `I have no ${c.do === 'decided' ? 'decision' : 'memory'} saved about that.`);
  }
  return {
    memory, leave, command,
    /** On the Mac. → a promise of the line, or null. offer: false where no question may be asked (a call, a Live model). */
    route(text, { offer = true } = {}) {
      const answered = memory.reply(text); if (answered) return answered;
      memory.drop();
      const c = command(text); if (c) return c;
      memory.heard(text, { quiet: offer });
      return null;
    },
    async tick() {
      for (const n of await memory.due({ morningToo: !config.morningBrief })) tell(n);
      if (config.leaveAlerts !== false) await leave.tick();
    },
  };
}
