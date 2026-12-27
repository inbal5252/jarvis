// "How many steps did I do yesterday", "my health on Monday": the real number of that very day. The older question only knew the newest day, and answered "yesterday" with today's steps.
import { KIND } from './healthkinds.mjs'; import { tidy } from './phrases.mjs';
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'], MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'], M = MONTHS.map((m) => `${m.slice(0, 3)}(?:${m.slice(3)})?`).join('|');
const WHAT = [['steps', /\bsteps?\b/], ['sleep', /\b(?:sleep|slept)\b/], ['rhr', /\bresting heart rate\b/], ['hrv', /\b(?:hrv|heart rate variability)\b/], ['hr', /\bheart rate\b/], ['flights', /\b(?:floors?|stairs|flights)\b/], ['energy', /\b(?:calories|active energy|kcal|energy)\b/], ['exercise', /\bexercise\b/], ['weight', /\b(?:weight|weigh)\b/], ['oxygen', /\b(?:blood )?oxygen\b/], ['distance', /\b(?:how far|distance|kilomet(?:er|re)s|km)\b.*\bwalk|\bwalk(?:ed|ing)?\b.*\b(?:distance|kilomet(?:er|re)s|km)\b|\bwalking distance\b/], ['workouts', /\b(?:workouts?|runs?|ran|running|training|train|gym)\b/], ['all', /\b(?:health|fitness)\b/]];
/** How many days ago the words mean, or null. A weekday is the last one before today. */
export function daysAgo(t, now = Date.now()) {
  let m; const d = new Date(now), noon = (x) => Math.round((new Date(now).setHours(12, 0, 0, 0) - x.setHours(12, 0, 0, 0)) / 864e5);
  if (/\b(?:the )?day before yesterday\b/.test(t)) return 2; if (/\byesterday\b/.test(t)) return 1; if (/\btoday\b/.test(t)) return 0;
  if ((m = /\b(\d{1,3}|two|three|four|five|six|seven) days ago\b/.exec(t))) return /^\d/.test(m[1]) ? Number(m[1]) : ['two', 'three', 'four', 'five', 'six', 'seven'].indexOf(m[1]) + 2;
  if (/\b(?:a|one) week ago\b/.test(t)) return 7;
  if ((m = new RegExp(`\\b(?:on |last |this )?(${DAYS.join('|')})(?:'s)?\\b`).exec(t))) return ((d.getDay() - DAYS.indexOf(m[1]) + 7) % 7) || 7;
  if ((m = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?: of)? (${M})\\b`).exec(t)) || (m = new RegExp(`\\b(${M}) (?:the )?(\\d{1,2})(?:st|nd|rd|th)?\\b`).exec(t))) {
    const [n, name] = /^\d/.test(m[1]) ? [m[1], m[2]] : [m[2], m[1]], x = new Date(d.getFullYear(), MONTHS.findIndex((k) => k.startsWith(name.slice(0, 3))), Number(n)); if (x.getDate() !== Number(n)) return null; if (x > d) x.setFullYear(x.getFullYear() - 1); return noon(x);
  }
  return null;
}
/** → { what, back } or null. Only a question, and only with a day that is over (today's newest numbers have their own answer). */
export function parseHealthDay(said, now = Date.now()) {
  const t = tidy(said).toLowerCase().replace(/[‘’]/g, "'"); if (!t || t.length > 110) return null;
  if (!/^(?:how|what|what's|whats|show|tell|give|read|did i|my|and)\b/.test(t) || /\b(?:remind|calendar|goal|schedule|plan)\b/.test(t)) return null;
  const what = WHAT.find(([, re]) => re.test(t))?.[0]; if (!what || (what === 'all' && !/\bmy (?:apple )?(?:health|fitness)\b/.test(t)) || !/\b(?:i|my|me)\b/.test(t)) return null;
  // "How far did I walk this week?" (25 December: he was told to export his health data): a span of days, added up or averaged.
  const d = new Date(now).getDay(), span = /\bthis week\b/.test(t) ? [0, d] : /\blast week\b/.test(t) ? [d + 1, d + 7] : /\b(?:past|last) (?:7|seven) days\b|\bpast week\b|\bthe last week\b/.test(t) ? [0, 6] : /\bthis month\b/.test(t) ? [0, new Date(now).getDate() - 1] : null;
  if (span && what !== 'all' && what !== 'workouts') return { what, span, words: /\bthis week\b/.test(t) ? 'this week' : /\blast week\b/.test(t) ? 'last week' : /\bthis month\b/.test(t) ? 'this month' : 'in the last seven days' };
  const back = daysAgo(t, now); return back == null || back < 1 || back > 364 ? null : { what, back };
}
const hm = (h) => { const m = Math.round(h * 60); return `${Math.floor(m / 60)} hours ${m % 60} minutes`; };
const say = (x, v) => (x.key === 'sleep' ? hm(v) : `${Number(v).toLocaleString('en-US', { maximumFractionDigits: x.d ?? 0 })}${x.unit === '%' ? '%' : x.unit ? ` ${x.unit}` : ''}`);
/** The answer, from what the Life screen shows. */
export function healthDayLine(life, q, now = Date.now()) {
  if (q.span) return healthSpanLine(life, q);
  const { what, back } = q;
  const x = new Date(now); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() - back); const iso = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  const name = back === 1 ? 'yesterday' : `on ${x.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}`, Name = name[0].toUpperCase() + name.slice(1);
  if (!life) return 'I have no health data yet. Say "connect Apple Health", or press the button on the Life screen.';
  const at = (m) => m.series[m.series.length - 1 - back] ?? null, moves = (life.workouts?.recent ?? []).filter((w) => w.day === iso), did = moves.map((w) => `${w.type.toLowerCase()}${w.km ? `, ${w.km} km` : ''}, ${w.min} min`).join('; ');
  if (what === 'workouts') return !life.workouts ? 'I have no workouts of yours yet. On the Life screen, add your workouts.' : moves.length ? `${Name}: ${did}.` : `I have no workout of yours ${name}.`;
  if (what === 'all') { const l = life.metrics.map((m) => [m, at(m)]).filter(([, v]) => v != null); return l.length || moves.length ? `${Name}: ${[...l.slice(0, 6).map(([m, v]) => `${m.key === 'steps' ? '' : `${m.title.toLowerCase()} `}${say(m, v)}${m.key === 'steps' ? ' steps' : ''}`), ...(did ? [did] : [])].join(', ')}.${l.length > 6 ? ' The rest is on the Life screen.' : ''}` : `I have no health numbers ${name}.`; }
  const m = life.metrics.find((k) => k.key === what), title = (KIND[what]?.title ?? what).toLowerCase(); if (!m) return `Your iPhone has sent me no ${title}.`;
  const v = at(m); if (v == null) return `I have no ${title} for ${back === 1 ? 'yesterday' : name.slice(3)}. The newest is ${say(m, m.last)}, on ${new Date(`${m.day}T12:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}.`;
  return `${what === 'steps' ? `You walked ${say(m, v)} steps` : what === 'sleep' ? `You slept ${say(m, v)}` : what === 'distance' ? `You walked and ran ${say(m, v)}` : `Your ${title} was ${say(m, v)}`} ${name}.${m.avg30 != null ? ` Your thirty-day average is ${say(m, m.avg30)}.` : ''}`;
}

/** A span of days: the sum for what adds up (steps, distance, energy, floors, exercise), the average for the rest. */
export function healthSpanLine(life, { what, span: [a, b], words }) {
  if (!life) return 'I have no health data yet. Say "connect Apple Health", or press the button on the Life screen.';
  const m = life.metrics.find((k) => k.key === what), title = (KIND[what]?.title ?? what).toLowerCase(); if (!m) return `Your iPhone has sent me no ${title}.`;
  const vals = []; for (let k = a; k <= b; k++) { const v = m.series[m.series.length - 1 - k]; if (v != null) vals.push(v); }
  if (!vals.length) return `I have no ${title} for ${words} yet. The newest is ${say(m, m.last)}, on ${new Date(`${m.day}T12:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}.`;
  const sum = (KIND[what]?.how ?? 'sum') === 'sum', v = sum ? vals.reduce((x, y) => x + y, 0) : vals.reduce((x, y) => x + y, 0) / vals.length, days = `${vals.length} day${vals.length === 1 ? '' : 's'}`;
  const head = what === 'steps' ? `You walked ${say(m, v)} steps` : what === 'distance' ? `You walked and ran ${say(m, v)}` : what === 'sleep' ? `You slept ${say(m, v)} a night on average` : sum ? `Your ${title} came to ${say(m, v)}` : `Your ${title} was ${say(m, v)} on average`;
  return `${head} ${words}, over the ${days} your iPhone has sent.`;
}

/** All his health data the model needs for a question no phrase above answers: each measure's last 14 days (oldest first), its newest day and its 30-day average, and recent workouts. */
export function healthSummary(life, now = Date.now()) {
  if (!life?.metrics?.length) return 'No health data has come from his iPhone yet. The Jarvis Health shortcut on his iPhone sends it (the Life screen has the steps to set it up).';
  const iso = (back) => { const x = new Date(now); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() - back); return x.toISOString().slice(0, 10); };
  const lines = life.metrics.map((m) => { const l = []; for (let k = 13; k >= 0; k--) { const v = m.series[m.series.length - 1 - k]; if (v != null) l.push(`${iso(k).slice(5)} ${say(m, v)}`); } return `- ${m.title ?? m.key} (${(KIND[m.key]?.how ?? 'sum') === 'sum' ? 'a day\'s total' : 'a day\'s value'}): ${l.join(', ') || 'none in the last 14 days'}; newest ${say(m, m.last)} on ${m.day}${m.avg30 != null ? `; 30-day average ${say(m, m.avg30)}` : ''}`; });
  const w = (life.workouts?.recent ?? []).slice(0, 8).map((x) => `${x.day} ${x.type}${x.km ? ` ${x.km} km` : ''} ${x.min} min`);
  return `His Apple Health data, as his iPhone sent it (today is ${iso(0)}):\n${lines.join('\n')}${w.length ? `\nRecent workouts: ${w.join('; ')}` : ''}\nAnswer from this; add up days for a week. If what he asks about is older than yesterday, say which day is the newest.`;
}
