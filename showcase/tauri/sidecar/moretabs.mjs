// The dashboard's newer screens: Calls, People and Connect, described once so the Mac's panel and the phone app draw the same thing.
// A screen is a list of cards. `zone`: the main column ('main') or the narrow one beside it ('side'); a phone draws them one under the other, in this order.
//   tuck: on the phone this card is one row with its title and `hint`, and opens when pressed (the Mac has room and shows it open). skip: not on the phone at all.
//   card { title, aside?, zone, big?, note?, lines?, groups?, starts?, switches?, choice?, time?, bar?, add?, buttons?, tone? }
//   line { text, sub?, side?, icon?, face?, state?, do? (a tick), off? (takes it away), acts?: [{ label, do? | fill? }], go? }
//   starts: things to press that write a sentence for him: { text, fill } into the ask box, { text, put } into the box called `put`
// A button sends back its `do`, and only what a screen offers right now is done. `fill` never sends anything by itself.
import { memoryCard } from './lifememory.mjs';
export const MORE = ['calls', 'people', 'connect', 'recall', 'brain', 'prepared', 'command', 'studio'];
const day = (t) => new Date(t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }), hm = (t) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const SIGN = { ILS: '₪', USD: '$', EUR: '€' }, cash = (n, c) => `${n < 0 ? '-' : ''}${SIGN[c] ?? ''}${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
const ago = (t, now) => { const m = Math.round((now - t) / 6e4); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : day(t); };
const face = (n) => String(n).trim().split(/\s+/).slice(0, 2).map((w) => [...w][0] ?? '').join('').toUpperCase();
const TONES = { multiwayinvitation: 'Classic', minuet: 'Minuet', calypso: 'Calypso', bloom: 'Bloom', telegraph: 'Telegraph' };
/** Was this work, or only talk? What used a tool was. Without one, only a request that names something to do: "Hey Jarvis" and half a misheard sentence are no jobs. */
const DOES = /\b(?:open|close|quit|send|text|call|write|make|create|find|search|look up|research|play|add|move|sort|clean|tidy|download|convert|summari[sz]e|book|check|fix|build|draft|compare|set up|install|read)\b/i;
export const isWork = (t) => t.steps > 0 || t.status === 'running' || t.source === 'scheduled' || (String(t.text).split(/\s+/).length > 3 && DOES.test(t.text));

/** d: what the app knows: business, calls, ring, needs, people, job, overnight, tasks, agents, checkup, mail, instinct */
export function moreCards(area, d, now = Date.now()) {
  const more = area === 'calls' ? d.extraCalls : area === 'connect' ? d.extraConnect : area === 'people' ? d.extraPeople : area === 'brain' ? d.extraBrain : null, own = ownCards(area, d, now);
  if (area === 'studio' && d.extraStudio?.length) return d.extraStudio.length > 2 ? [...d.extraStudio.slice(0, 2), ...own, ...d.extraStudio.slice(2)] : [...own, ...d.extraStudio]; if (area === 'command' && d.extraCommand?.length) return [...own.slice(0, 1), ...d.extraCommand, ...own.slice(1)];
  if (area === 'people' && more?.length) return [own[0], ...more, ...own.slice(1)];
  return more?.length ? [...own, ...more] : own; // calling out and the AirPods (callout.mjs, announce.mjs)
}
function ownCards(area, d, now) {
  if (area === 'prepared') return d.prepared?.length ? d.prepared : [{ title: 'I prepared these', zone: 'main', note: 'Nothing is waiting for you.' }];
  if (area === 'command') return d.command?.length ? d.command : [{ title: 'Command', zone: 'main', note: 'Not ready yet.' }];
  if (area === 'studio') return d.studio?.length ? d.studio : [{ title: 'Studio', zone: 'main', note: 'Not ready yet.' }];
  if (area === 'brain') return d.brain?.length ? d.brain : [{ title: 'Ask anything', zone: 'main', note: 'Not ready yet.' }];
  if (area === 'calls') {
    const c = d.calls ?? {}, r = d.ring, on = !!c.daily, w = d.presence ?? {}, l = d.line ?? {};
    return [
      { title: 'Daily call', zone: 'main', aside: on && c.next ? `next on ${day(c.next)}` : '', time: { value: c.daily?.time ?? '08:00', do: 'calltime', on, off: 'calloff' }, choice: on ? { label: 'Days', options: [{ label: 'Every day', do: 'callall', on: !c.daily.weekdays }, { label: 'Sun to Thu', do: 'callweek', on: !!c.daily.weekdays }] } : null, note: on ? 'I ring your iPhone and read you the briefing. Keep this Mac awake.' : 'Off. Pick a time and switch it on: I ring your iPhone and read you the briefing.' },
      { title: 'Call me when', zone: 'main', tuck: true, hint: `${[c.need, c.done !== false, c.life].filter(Boolean).length} of 3 on`, switches: [{ label: 'I need your OK', sub: 'Something waits for an answer from you', do: 'callneed', on: !!c.need }, { label: 'A job is done and you are not home', sub: 'At home I say it on this Mac', do: 'calldone', on: c.done !== false }, { label: 'Something about your health or bills', sub: 'You moved or slept less than usual, or a bill is due', do: 'calllife', on: !!c.life }], note: 'Only between 8:00 and 22:00, and only when you are away from this Mac.' },
      { title: 'Where you are', zone: 'side', tuck: true, hint: w.away ? 'Not home' : 'At home', choice: { label: 'Where you are', options: [{ label: 'At home', do: 'placehome', on: !w.away }, { label: 'Not home', do: 'placeaway', on: !!w.away }] },
        note: w.away ? `${w.line ?? 'Not home'}. I call you when something is done.` : `${w.line ?? 'At home'}. ${w.heard ? 'Your iPhone tells me when you leave and arrive.' : 'I can also know it by myself, from your iPhone.'}`, buttons: w.heard ? [] : [{ label: w.made ? 'Make the shortcuts again' : 'Set it by location', do: 'placemake' }] },
      { title: 'Phone line', zone: 'side', tuck: l.on ? l.state === 'on' : !!r?.on, hint: l.on ? (l.busy ? 'On a call' : 'Ready') : 'Not set up', big: !l.on ? null : l.busy ? 'On a call' : { on: 'Ready', refused: 'Not accepted', offline: 'No connection' }[l.state] ?? 'Connecting…', note: !l.on ? 'I ring your iPhone like a real phone call, and you can ring me. Free, through the app Linphone.' : l.state === 'refused' ? 'The phone service does not accept my name or password. Type them again.' : l.state === 'offline' ? 'I can’t ring you until it is back. I keep trying.' : l.one ? 'I can ring you. To ring me, I need an account of my own.' : 'I ring you there, like a real phone call. The Call button on your iPhone rings me.', buttons: [...(l.on && l.state === 'on' && !l.busy ? [{ label: 'Test call', do: 'calltest' }] : []), ...(l.busy ? [{ label: 'Hang up', do: 'lineend' }] : []), ...(l.on && l.state !== 'refused' ? [{ label: 'Turn off', do: 'lineoff' }] : [{ label: l.on ? 'Type them again' : 'Set it up', do: 'lineset' }])] },
      { title: 'Quiet times', zone: 'side', tuck: true, hint: w.quiet ? 'Quiet now' : w.times?.length ? String(w.times.length) : 'None', lines: (w.times ?? []).map((q) => ({ text: q.text, sub: q.on, off: `quietoff:${q.id}` })), note: w.quiet ? `Quiet now, until ${hm(w.quiet.until)}.` : w.times?.length ? 'I don’t call you then. What I finish, I tell you afterwards.' : 'School, sleep, anything: I don’t call you then.', add: { hint: '8:00 to 14:00, Sun to Thu', do: 'quietadd' }, starts: w.times?.length ? [] : [{ text: '8:00 to 14:00, Sun to Thu', put: true }] },
      ...(l.on ? [] : [{ title: 'Ringtone', zone: 'side', tuck: true, hint: r?.on ? r.own ?? TONES[r.tone] ?? r.tone : 'Short sound', big: r?.on ? r.own ?? TONES[r.tone] ?? r.tone : 'Short sound', note: !d.phoneOn ? 'Your iPhone is not connected yet. Connect shows how.' : r?.on ? `Rings for 30 seconds, twice${r.loud ? ', also on silent' : ''}. Change it on your iPhone: Dashboard, Calls.` : 'For a real ringtone, open Jarvis on your iPhone: Dashboard, Calls.', ...(r?.on && d.phoneOn ? { choice: { show: true, label: 'Pressing a call opens', options: [{ label: 'Through Shortcuts', do: 'ringshort', on: !c.direct }, { label: 'Jarvis directly', do: 'ringdirect', on: !!c.direct }] } } : {}), buttons: d.phoneOn ? [{ label: 'Test call', do: 'calltest' }] : [] }]),
    ];
  }
  if (area === 'people') {
    const p = d.people ?? {}, names = Object.entries(p.via ?? {}).filter(([n]) => !/^instinct$/i.test(n)).slice(-14).reverse(), th = (d.instinct?.thread ?? []).filter((m) => !m.note).slice(-4);
    return [
      { title: 'People', zone: 'main', lines: names.map(([n, c]) => ({ text: n, face: face(n), sub: c === 'whatsapp' ? 'WhatsApp' : 'Messages', acts: [{ label: 'Write', fill: `Tell ${n} ` }] })), starts: [...(names.length ? [] : [{ text: 'Tell Erez I’m on my way', fill: 'Tell Erez I’m on my way' }]), { text: names.length ? 'Write to someone else' : 'Write to someone', fill: 'Tell ' }], note: names.length ? '' : 'Everyone you write to through me shows up here, with the app you use for them.' },
      memoryCard(d.memory),
      { title: 'Send with', zone: 'side', tuck: true, hint: p.def === 'whatsapp' ? 'WhatsApp' : 'Messages', choice: { options: [{ label: 'WhatsApp', do: 'viawhatsapp', on: p.def === 'whatsapp' }, { label: 'Messages', do: 'viamessages', on: p.def !== 'whatsapp' }] }, note: 'For people without an app of their own yet.' },
      { title: 'My email', zone: 'side', tuck: true, hint: d.mail?.on ? 'On' : 'Not set up', lines: d.mail?.on ? [{ text: d.mail.address, sub: 'What arrives here, I read and tell you about' }] : [], note: d.mail?.on ? '' : 'An address of my own that lands in your Gmail.', buttons: d.mail?.on ? [{ label: 'Check it now', do: 'mailcheck' }] : [{ label: 'Set it up', do: 'mailon' }] },
      { title: 'Instinct', zone: 'side', tuck: true, hint: th.length ? String(th.at(-1).text).slice(0, 40) : '', skip: !d.instinct?.set, talk: th.map((m) => ({ text: String(m.text).slice(0, 180), me: m.from !== 'instinct' })), note: !d.instinct?.set ? 'Not set up.' : d.instinct.canRead === false ? 'I can write to it, but not read its answers yet. See Connect.' : th.length ? '' : 'No messages yet.', starts: d.instinct?.set ? [{ text: 'Ask Instinct', fill: 'Ask Instinct ' }] : [] },
    ];
  }
  if (area === 'recall') {
    const r = d.recall ?? {}, sc = r.screen ?? { status: 'off' }, te = r.teach ?? { tasks: [] }, on = sc.status !== 'off';
    if (!r.available) return [{ title: 'Screen memory and “watch me”', zone: 'main', note: 'Not available yet: the helper for them was not built. Run jarvis-build.command again.' }];
    const screen = !sc.asked && !on
      ? { title: 'Screen memory', zone: 'main', tone: 'lit', note: 'Shall I remember what is on your screen, so you can ask about it later? I keep the text of the front window on this Mac for 30 days. Never pictures, passwords, banking or private windows.', buttons: [{ label: 'Turn on', do: 'smon' }, { label: 'Not now', do: 'smno' }] }
      : { title: 'Screen memory', zone: 'main', big: { on: 'On', paused: 'Paused', off: 'Off' }[sc.status] ?? 'Off', note: sc.status === 'paused' ? `Paused until ${hm(sc.until)}.` : 'Ask me “what was the site with the cheap microphones?” Kept on this Mac for 30 days.', switches: [{ label: 'Remember my screen', sub: 'Text only, never pictures or passwords', do: 'smtoggle', on }], buttons: [...(on ? [{ label: sc.status === 'paused' ? 'Resume' : 'Pause for 1 hour', do: 'smpause' }] : []), { label: 'Forget the last hour', do: 'smhour' }, { label: 'Forget today', do: 'smtoday' }] };
    const teach = te.recording ? { title: 'Teach me', zone: 'main', tone: 'lit', big: '● Watching', note: 'Do the task, then say “done”. Passwords are never recorded. I stop by myself after 15 minutes.', buttons: [{ label: 'Done', do: 'recdone' }, { label: 'Cancel', do: 'reccancel', stop: true }] }
      : te.draft ? { title: 'Check the steps', zone: 'main', tone: 'lit', note: te.draft.name ? `Suggested name: ${te.draft.name}` : '', lines: te.draft.steps.map((x, i) => ({ text: `${i + 1}. ${x.say}`, ...(x.typed ? { acts: [{ label: x.blank ? 'Same every time' : 'Ask each time', do: `tblank:${i + 1}` }] } : {}), off: `tdrop:${i + 1}` })), add: { hint: te.draft.name || 'Name, e.g. send the weekly report', do: 'tsave', button: 'Save' }, buttons: [{ label: 'Throw away', do: 'tthrow', stop: true }] }
        : { title: 'Teach me', zone: 'main', big: te.running ? 'Working…' : '', note: te.running ? `Doing “${te.running}”. Say “stop” to end it.` : 'Press Record, or say “watch me”, and do the task. Then say “done” and give it a name.', buttons: te.running ? [{ label: 'Stop', do: 'tstop', stop: true }] : [{ label: 'Record', do: 'recstart' }] };
    return [screen, teach, ...(te.tasks.length ? [{ title: 'Taught tasks', zone: 'side', lines: te.tasks.map((t) => ({ text: t.name, sub: `${t.steps} steps`, acts: [{ label: 'Do it', do: `trun:${t.slug}` }], off: `tdel:${t.slug}` })) }] : [])];
  }
  if (area === 'connect') {
    const c = d.checkup ?? { rows: [] }, rows = c.rows, line = (x) => ({ text: x.name, icon: x.state === 'ok' ? 'ok' : x.state === 'off' ? 'off' : 'bad', sub: x.state === 'ok' ? '' : [x.text, x.fix].filter(Boolean).join(' '), state: x.state, ...(x.go ? { go: { label: x.go.label, do: `go:${x.id}` } } : {}) }), groups = [...new Set(rows.map((x) => x.group))], need = rows.filter((x) => x.state === 'bad'), unset = rows.filter((x) => x.state === 'off');
    return [
      { title: 'Connections', zone: rows.length ? 'side' : 'main', tone: 'lit', big: c.running ? 'Checking…' : rows.length ? `${c.ok} of ${rows.length} work` : 'Not checked yet', note: c.running ? 'Up to half a minute. Your iPhone gets one test notification.' : rows.length ? `Checked ${ago(c.at, now)}.` : 'I really try every connection and say what to do about each one that is not right.', bar: rows.length ? { done: c.ok, of: rows.length, text: '' } : null, buttons: c.running ? [] : [{ label: rows.length ? 'Check again' : 'Check everything', do: 'check' }] },
      ...(rows.length ? [] : [['Your accounts', 'Google Calendar, Gmail and the other services you signed in to.'], ['This Mac', 'The microphone, the screen, and what macOS lets me do.'], ['Your iPhone', 'The phone app, its notifications and your health numbers.']].map(([title, note]) => ({ title, zone: 'main', note }))),
      ...(need.length ? [{ title: 'Needs you', zone: 'main', lines: need.map(line) }] : []),
      ...(unset.length ? [{ title: 'Not set up', zone: need.length ? 'side' : 'main', tuck: true, hint: String(unset.length), lines: unset.map(line) }] : []),
      ...(rows.some((x) => x.state === 'ok') ? [{ title: 'Working', zone: 'main', tuck: true, hint: String(rows.filter((x) => x.state === 'ok').length), columns: true, groups: groups.map((g) => ({ name: g, lines: rows.filter((x) => x.group === g && x.state === 'ok').map(line) })).filter((g) => g.lines.length) }] : []),
    ];
  }
  return [];
}
/** Everything the screen offers right now: only these may be sent back. */
export const offered = (cards) => new Set(cards.flatMap((c) => [...(c.buttons ?? []), ...(c.switches ?? []), ...(c.choice?.options ?? [])].map((b) => b.do).concat([...(c.lines ?? []), ...(c.groups ?? []).flatMap((g) => g.lines)].flatMap((l) => [l.do, l.off, l.go?.do, ...(l.acts ?? []).map((a) => a.do)]), [c.add?.do, c.time?.do, c.time?.on ? c.time.off : null])).filter(Boolean));
