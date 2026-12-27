// The dashboard (Appearance > Theme > Glass, or "show my dashboard"): a header, its screens (home, life, goals, people, calls, connect; money by asking) and the bar that
// switches them. The data and its rules are in the sidecar (dashboard.mjs): a tile says where its number is from and how old it is, a source that
// is missing gets one line and a button, never a zero that looks real. panel.js owns the page; this only draws, from the tools it is handed.
window.PanelDash = ({ el, icon, send, act, ui, get, render, show, ago, card: taskCard, fill }) => {
  const NS = 'http://www.w3.org/2000/svg';
  const AREAS = [['home', 'Home'], ['command', 'Command'], ['studio', 'Studio'], ['life', 'Life'], ['goals', 'Goals'], ['people', 'People'], ['calls', 'Calls'], ['recall', 'Recall'], ['brain', 'Brain'], ['connect', 'Connect']];
  const NAME = Object.fromEntries(AREAS), GROUPS = [['home', 'command', 'studio'], ['life', 'goals'], ['people', 'calls', 'recall', 'brain'], ['connect']], FIXED = ['home', 'connect'];
  // The screens he took off the bar: a choice of this window only, so it never needs the sidecar. Home and Connect always stay.
  const off = () => { try { return JSON.parse(localStorage.getItem('jarvis-off') ?? '[]').filter((x) => NAME[x] && !FIXED.includes(x)); } catch { return []; } };
  const setOff = (l) => { try { localStorage.setItem('jarvis-off', JSON.stringify(l)); } catch { /* this window then shows them all */ } };
  // Hand-drawn for this app: one 24-unit grid, one stroke width, round ends (panel.css sets the stroke).
  const PATHS = {
    moon: 'M19.500 14.200A8 8 0 019.800 4.500a8 8 0 109.700 9.700Z',
    pointer: 'M6 3.500l12.500 9-5.700.900 3.200 5.900-2.700 1.400-3.100-5.900L6 18.500Z', wheel: 'M12 20.500a8.500 8.500 0 100-17 8.500 8.500 0 000 17M12 9.500a2.500 2.500 0 100 5 2.500 2.500 0 000-5M12 3.500v6M12 14.500v6M3.500 12h6M14.500 12h6', windows: 'M3.500 5.500h11v9h-11ZM9.500 9.500h11v9h-11Z', sound: 'M4 9.500v5h3.500L12 18.500v-13L7.500 9.500ZM15.500 9a4 4 0 010 6M18 6.500a8 8 0 010 11', mic: 'M12 15a3 3 0 003-3V6.500a3 3 0 00-6 0V12a3 3 0 003 3ZM6 11.500a6 6 0 0012 0M12 17.500v3',
    hand: 'M8 12.500V6a1.500 1.500 0 013 0v5M11 11V4.500a1.500 1.500 0 013 0V11M14 11V6a1.500 1.500 0 013 0v7.500a7 7 0 01-7 7c-2.600 0-4-1.300-5.200-3.400L3.300 14a1.500 1.500 0 012.500-1.600L8 15',
    studio: 'M12 4l1.900 5.100L19 11l-5.100 1.900L12 18l-1.900-5.100L5 11l5.100-1.900ZM19 16v4M17 18h4', command: 'M5 5h5v5H5ZM14 5h5v5h-5ZM5 14h5v5H5ZM16.500 14v5M14 16.500h5', recall: 'M4 5h16v11H4ZM9 20h6M12 16v4M12 8v3l2 1.500', brain: 'M10.500 17a6.500 6.500 0 100-13 6.500 6.500 0 000 13M15.500 15.500L20 20', left: 'M14.500 5.500L8 12l6.500 6.500', right: 'M9.500 5.500L16 12l-6.500 6.500',
    business: 'M4 8h16v11H4ZM9 8V5.500h6V8M4 13h16', calls: 'M5 3.500h3.200l1.700 4.300-2 1.600a12 12 0 006.700 6.700l1.600-2 4.300 1.700V19a1.800 1.800 0 01-1.900 1.800A16.500 16.500 0 013.200 5.400 1.800 1.800 0 015 3.500Z', people: 'M9 11a3.500 3.500 0 100-7 3.500 3.500 0 000 7M2.500 20a6.500 6.500 0 0113 0M16 4.500a3.500 3.500 0 010 6.500M18 14.500a6.500 6.500 0 013.500 5.500', work: 'M5 6.500l1.500 1.500L9 5M5 12.500L6.500 14 9 11M5 18.500L6.500 20 9 17M12.500 7H20M12.500 13H20M12.500 19H20', connect: 'M9 3.500v4M15 3.500v4M6.500 7.500h11V11a5.500 5.500 0 01-11 0ZM12 16.500v4',
    web: 'M12 21a9 9 0 100-18 9 9 0 000 18M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
    content: 'M4 6h16M4 12h10M4 18h7M17 13v6m-2.6-2.4L17 19.2l2.6-2.6', life: 'M3 12h4l2.2-5.5L13 18l2.6-6H21', money: 'M4 8h14a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2h11M16.5 14h.1',
    goals: 'M6 21V4M6 4.5c5-2.6 7 2.6 12 0v8.6c-5 2.6-7-2.6-12 0', gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9.4a2.4 2.4 0 100-4.8 2.4 2.4 0 000 4.8M9 19.4a2.4 2.4 0 100-4.8 2.4 2.4 0 000 4.8',
    edit: 'M5 6h14M5 12h14M5 18h8', broom: 'M4 5h7v7H4ZM14.500 5.500l5 5M19.500 5.500l-5 5M4 16h16M4 20h10', sun: 'M12 16.500a4.500 4.500 0 100-9 4.500 4.500 0 000 9M12 2.500v2M12 19.500v2M4.500 12h-2M21.500 12h-2M6 6L4.800 4.800M19.200 19.200L18 18M18 6l1.200-1.200M4.800 19.200L6 18',
    alert: 'M12 7.500v5.500M12 16.500v.1M12 21a9 9 0 100-18 9 9 0 000 18', next: 'M9.500 6l6 6-6 6', pen: 'M5 19l1-4L16 5l3 3L9 18ZM14 7l3 3', moon: 'M19.500 14.500A8 8 0 019.500 4.500a8 8 0 1010 10', ring: 'M12 20a8 8 0 108-8',
    grow: 'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7', shrink: 'M20 10h-6V4M14 10l6-6M4 14h6v6M10 14l-6 6', folder: 'M3 7a2 2 0 012-2h4l2 2.4h8a2 2 0 012 2V17a2 2 0 01-2 2H5a2 2 0 01-2-2Z',
    calendar: 'M5 5h14a1.6 1.6 0 011.6 1.6v12A1.6 1.6 0 0119 20.200H5a1.600 1.600 0 01-1.600-1.600v-12A1.600 1.600 0 015 5ZM3.400 10h17.200M8 3v4M16 3v4', tick: 'M5 12.500l4.600 4.600L19 7.500', note: 'M9 18V5.500L19 3.500V16M9 18a2.500 2.500 0 11-5 0 2.500 2.500 0 015 0M19 16a2.500 2.500 0 11-5 0 2.500 2.500 0 015 0',
    bell: 'M6 16.500V11a6 6 0 0112 0v5.500l1.500 1.500h-15ZM10 20.500h4', focus: 'M12 21a9 9 0 100-18 9 9 0 000 18M12 16.500a4.500 4.500 0 100-9 4.500 4.500 0 000 9', timer: 'M12 21a7.500 7.500 0 100-15 7.500 7.500 0 000 15M12 9.500v4.200l2.600 1.500M9.500 3h5', minus: 'M5 12h14', plus: 'M5 12h14M12 5v14', mail: 'M4 5.500h16a1 1 0 011 1v11a1 1 0 01-1 1H4a1 1 0 01-1-1v-11a1 1 0 011-1ZM3.500 7l8.500 6 8.500-6', refresh: 'M20 5v5h-5M20 10a8 8 0 10.600 4',
  };
  const S = (tag, a = {}, ...kids) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) if (v != null) n.setAttribute(k, String(v)); n.append(...kids.filter(Boolean)); return n; };
  const ic = (name) => (PATHS[name] ? S('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, S('path', { d: PATHS[name] })) : icon(name));
  const dash = (o) => send({ type: 'dash', ...o });
  const clock = (t) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const midnight = (t) => new Date(t).setHours(0, 0, 0, 0);
  const daysTo = (t) => Math.round((midnight(t) - midnight(Date.now())) / 864e5); // calendar days: today is 0 all day long
  const inDays = (n) => (n < 0 ? `${-n} day${n === -1 ? '' : 's'} late` : n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`);
  const day = (iso, o = { day: 'numeric', month: 'short' }) => new Date(`${iso}T12:00`).toLocaleDateString('en-GB', o);
  const cash = (v, cur) => { try { return new Intl.NumberFormat('en-US', { style: 'currency', currency: cur, maximumFractionDigits: Math.abs(v) >= 1000 || v % 1 === 0 ? 0 : 2 }).format(v); } catch { return `${v} ${cur}`; } };
  const age = (at) => { const s = Math.max(0, (Date.now() - at) / 1000), n = -daysTo(at); return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : n === 0 ? `${Math.round(s / 3600)} h ago` : n === 1 ? 'yesterday' : new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };
  const button = (text, on, { k, name, cls = '', aria, pressed, title } = {}) => el('button', { type: 'button', className: `d-btn ${cls}`.trim(), 'data-k': k, 'aria-label': aria, 'aria-pressed': pressed == null ? null : String(pressed), title, on: { click: on } }, name ? ic(name) : null, text ? el('span', { textContent: text }) : null);

  // ---- tiles
  const source = (t) => (t?.source && t.at ? el('p', { className: `d-src${t.state === 'stale' ? ' old' : ''}`, textContent: `${t.source}, ${age(t.at)}${t.state === 'stale' ? '. Older than usual' : ''}` }) : null);
  const tile = (title, body, { t = null, cls = '', head = null } = {}) => el('section', { className: `d-tile ${cls}`.trim() }, el('div', { className: 'd-head' }, el('h2', { textContent: title }), head), ...[body].flat(), source(t));
  // One honest line for everything that isn't an answer.
  const data = (title, t, draw, { missing, action, cls, head } = {}) => {
    const line = (text, ...more) => tile(title, [el('p', { className: 'd-none', textContent: text }), ...more], { cls });
    if (!t || t.state === 'loading') return line('Reading…');
    if (t.state === 'not_connected') return line(missing, action);
    if (t.state === 'error' || t.value == null) return line(t.note || 'That could not be read just now.', button('Try again', () => dash({ do: 'refresh' }), { k: `retry-${title}` }));
    return tile(title, draw(t.value), { t, cls, head });
  };
  const rows = (items, label) => el('ul', { className: 'd-rows', 'aria-label': label }, items);
  const row = (main, side, { sub, cls = '' } = {}) => el('li', { className: cls }, el('span', { className: 'd-main', dir: 'auto' }, el('span', { title: typeof main === 'string' ? main : null, textContent: main }), sub ? el('small', { textContent: sub }) : null), side == null ? null : typeof side === 'string' ? el('span', { className: 'd-side', textContent: side }) : side);
  const stat = (value, unit, sub) => el('div', { className: 'd-stat' }, el('span', { className: 'd-big' }, value, unit ? el('small', { textContent: unit }) : null), sub ? el('p', { className: 'd-sub', textContent: sub }) : null);
  const bar = (done, of, label) => el('div', { className: 'd-bar', role: 'progressbar', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': String(of), 'aria-valuenow': String(Math.min(done, of)) }, (() => { const f = el('i'); f.style.width = `${Math.min(100, (done / Math.max(of, 1e-9)) * 100)}%`; return f; })());
  const ring = (pct, text) => { const c = 2 * Math.PI * 26; return S('svg', { viewBox: '0 0 64 64', class: 'd-ring', 'shape-rendering': 'geometricPrecision', role: 'img', 'aria-label': text }, S('circle', { cx: 32, cy: 32, r: 26, class: 'rail' }), S('circle', { cx: 32, cy: 32, r: 26, class: 'on', 'stroke-dasharray': `${(c * Math.min(1, Math.max(0.001, pct))).toFixed(1)} ${c.toFixed(1)}`, transform: 'rotate(-90 32 32)' })); };

  // ---- the big chart: bars from zero for amounts, a line for rates that never get near zero. points: [{ v, label, tip }], null = no data that day.
  function chart(points, { line = false, mean = null, name, fmt, share = 1, on = null, pick = null, tiny = null }) {
    // Drawn at the width it is shown at, so bars, labels and corners keep their shape in any window size.
    const room = Math.min(1216, (document.querySelector('.body')?.clientWidth || 640) - 40) - 34, W = Math.max(280, Math.round(room > 860 ? room * share : room)), H = W > 800 ? 210 : 128, pad = 6, have = points.filter((p) => p.v != null).map((p) => p.v);
    if (!have.length) return el('p', { className: 'd-none', textContent: 'Nothing in this period.' });
    const lo = line ? Math.min(...have) : 0, hi = Math.max(...have, mean ?? 0), span = hi - lo || 1, floor = line ? lo - span * 0.25 : 0, top = hi + (line ? span * 0.15 : 0);
    const head = tiny && points.length <= 7 ? 20 : 0, y = (v) => H - pad - ((v - floor) / (top - floor || 1)) * (H - pad * 2 - head), step = W / points.length, bw = Math.max(2, Math.min(44, step * 0.68));
    const s = S('svg', { viewBox: `0 0 ${W} ${H}`, class: 'd-chart', 'shape-rendering': 'geometricPrecision', role: 'img', 'aria-label': `${name}: lowest ${fmt(Math.min(...have))}, highest ${fmt(Math.max(...have))}${mean != null ? `, average ${fmt(mean)}` : ''}` });
    const x = (i) => i * step + step / 2, newest = points.findLastIndex((p) => p.v != null);
    if (line) {
      let d = '', pen = false; points.forEach((p, i) => { if (p.v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.v).toFixed(1)}`; pen = true; });
      s.append(S('path', { d, class: 'line' }));
      if (points.length <= 31) points.forEach((p, i) => p.v != null && s.append(S('circle', { cx: x(i), cy: y(p.v), r: i === on ? 5.5 : 3, class: 'dot' })));
      else if (on != null && points[on]?.v != null) s.append(S('circle', { cx: x(on), cy: y(points[on].v), r: 4.5, class: 'dot' }));
    } else points.forEach((p, i) => p.v != null && s.append(S('rect', { x: (x(i) - bw / 2).toFixed(1), y: y(p.v).toFixed(1), width: bw.toFixed(1), height: Math.max(1.5, y(0) - y(p.v)).toFixed(1), rx: Math.min(5, bw / 2), class: i === (on ?? newest) ? 'bar now' : 'bar' })));
    if (mean != null) s.append(S('line', { x1: 0, x2: W, y1: y(mean), y2: y(mean), class: 'mean' }));
    if (head) points.forEach((p, i) => { if (p.v == null) return; const t = S('text', { x: x(i).toFixed(1), y: (y(p.v) - 8).toFixed(1), 'text-anchor': 'middle', class: i === on ? 'num now' : 'num' }); t.textContent = tiny(p.v); s.append(t); });
    points.forEach((p, i) => { const r = S('rect', { x: i * step, y: 0, width: step, height: H, fill: 'transparent', ...(pick ? { class: 'hit' } : {}) }, S('title')); r.firstChild.textContent = `${p.tip}: ${p.v == null ? 'no data' : fmt(p.v)}`; if (pick) r.addEventListener('click', () => pick(i)); s.append(r); });
    const n = points.length, shown = n <= 12 ? points.map((_, i) => i) : [0, Math.floor(n / 4), Math.floor(n / 2), Math.floor((3 * n) / 4), n - 1];
    const labels = el('div', { className: 'd-axis', 'aria-hidden': 'true' }, shown.map((i) => { const l = el('span', { textContent: points[i].label }); l.style.left = `${(x(i) / W) * 100}%`; return l; }));
    return el('div', { className: 'd-plot' }, s, labels);
  }
  const seg = (key, options, label) => el('div', { className: 'd-seg', role: 'group', 'aria-label': label }, options.map(([id, text]) => button(text, () => { ui[key] = id; render(`${key}:${id}`); }, { k: `${key}:${id}`, pressed: ui[key] === id })));

  // ---- the day: a greeting, what needs him now in bubbles, the clock, and the hours from morning to midnight with what is in them
  const clip = (t, n = 46) => { t = String(t); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };
  const hello = (now) => { const h = new Date(now).getHours(); return h < 5 || h >= 18 ? 'Good evening' : h < 12 ? 'Good morning' : 'Good afternoon'; };
  const allDay = (e) => e.end - e.start >= 20 * 36e5;
  // What needs him now, each thing in its own bubble (words never float loose on the page): what is on or starts soon, what is late, what is due.
  function updates(s, d) {
    const now = Date.now(), out = [], add = (icon, what, when, cls = '') => out.push(el('li', { className: `d-bub ${cls}`.trim() }, ic(icon), el('bdi', { textContent: clip(what, 40) }), when ? el('span', { textContent: when }) : null));
    const ev = d.calendar?.value ?? null, on = ev?.find((e) => e.start <= now && e.end > now && !allDay(e)), next = ev?.find((e) => e.start > now && e.start - now < 36e5); // the line below shows the rest of the day
    // Fixes that are on this Mac but not in use yet: pressing it opens the page with the button.
    if (s.jarvisUpdate?.waiting) out.push(el('li', { className: 'd-bub' }, ic('bell'), el('bdi', { textContent: 'An update is waiting' }), button('Update', () => show('about'), { k: 'd-update', cls: 'small' })));
    if (d.focus) add('focus', d.focus.task || 'Focus', `until ${clock(d.focus.until)}`);
    const [t] = s.everyday?.timers ?? []; if (t) add('timer', s.everyday.timers.length > 1 ? `${t.name} and ${s.everyday.timers.length - 1} more` : t.name, `rings ${clock(t.ends)}`);
    if (on) add('calendar', on.title, `until ${clock(on.end)}`); else if (next) add('calendar', next.title, `at ${clock(next.start)}`);
    const c = s.commitments ?? [], late = c.filter((x) => x.overdue), today = c.filter((x) => !x.overdue && x.due && midnight(x.due) === midnight(now));
    if (late.length) add('bell', late.length === 1 ? late[0].text : `${late.length} things on your list`, 'late', 'late');
    if (today.length) add('tick', `${today.length} thing${today.length === 1 ? '' : 's'} to do today`);
    if (!out.length) add('tick', ev && !ev.length ? 'Nothing due, and a clear calendar' : 'Nothing is due today');
    return el('ul', { className: 'd-bubs', 'aria-label': 'What needs you now' }, out.slice(0, 4));
  }
  function hours(s, d) {
    const now = Date.now(), base = midnight(now), from = new Date(now).getHours() < 6 ? 0 : 6, a = base + from * 36e5, b = base + 864e5, at = (t) => Math.max(0, Math.min(100, ((t - a) / (b - a)) * 100));
    const items = [...(d.calendar?.value ?? []).filter((e) => e.start < b && e.end > a && !allDay(e)).map((e) => ({ l: at(e.start), r: at(e.end), title: e.title, at: clock(e.start), say: `${e.title}, ${clock(e.start)} to ${clock(e.end)}` })),
      ...(s.commitments ?? []).filter((x) => !x.overdue && x.due > now && x.due < b).map((x) => ({ l: at(x.due), r: at(x.due), title: x.text, at: clock(x.due), say: `${x.text}, ${clock(x.due)}`, dot: true }))].sort((x, y) => x.l - y.l).slice(0, 8);
    const put = (cls, l, w, o = {}) => { const e = el('span', { className: cls, ...o }); e.style.left = `${l.toFixed(2)}%`; if (w != null) e.style.width = `${w.toFixed(2)}%`; return e; };
    const labels = items.map((x, i) => { const room = (items[i + 1]?.l ?? 100) - x.l; if (room < 11) return null; return put('d-what', x.l, room - 1.5, { dir: 'auto', textContent: `${x.at} ${x.title}` }); });
    return el('div', { className: 'd-line', role: 'img', 'aria-label': `Today, ${from}:00 to midnight. It is ${clock(now)}. ${items.map((x) => x.say).join('. ')}` }, el('div', { className: 'd-in' },
      put('d-past', 0, at(now)), ...items.map((x) => put(`d-mark${x.dot ? ' dot' : ''}`, x.l, x.dot ? null : Math.max(1.2, x.r - x.l), { title: x.say })), put('d-tick', at(now)), ...labels.filter(Boolean),
      ...[...Array((24 - from) / 3 + 1)].map((_, i) => put('d-hour', at(a + i * 3 * 36e5), null, { textContent: String(from + i * 3).padStart(2, '0') }))));
  }
  const today = (s, d) => { const now = new Date(); return el('section', { className: 'd-day', 'aria-label': 'Your day' }, el('div', { className: 'd-lead' }, el('div', { className: 'd-hey' }, el('h2', { className: 'd-say', dir: 'auto', textContent: `${hello(now)}, ${d.user}` }), updates(s, d)), el('div', { className: 'd-clock' }, el('b', { textContent: clock(now) }), el('span', { textContent: now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) }))), hours(s, d)); };

  // One press for what he asks for most. Closing apps asks once more, in place.
  const QUICK = [['brief', 'Brief me', 'sun'], ['focus', 'Focus 25 min', 'focus'], ['away', 'I’m going out', 'calls'], ['tidy', 'Tidy apps', 'broom']];
  const quicks = (isAway) => el('div', { className: 'd-quick', role: 'group', 'aria-label': 'Quick actions' }, QUICK.map(([id, text, name]) => { const k = `q:${id}`, armed = ui.dArm === k; return button(armed ? 'Close all?' : id === 'away' && isAway ? 'I’m home' : text, () => { if (id === 'tidy' && !armed) { ui.dArm = k; render(k); setTimeout(() => { if (ui.dArm === k) { ui.dArm = null; render(); } }, 4000); return; } ui.dArm = null; dash({ do: 'quick', id }); render(k); }, { k, name, cls: armed ? 'danger' : '', title: id === 'tidy' ? 'Close every app that is not in your Dock' : undefined }); }));
  // Hand mode, always in reach on Home: Jarvis's own screens, or the whole Mac.
  const handRow = () => (window.HandMode ? el('div', { className: 'd-hands', role: 'group', 'aria-label': 'Hand mode' }, button('Hand mode', () => window.HandMode.enter(), { k: 'h:cards', name: 'hand', cls: 'main', title: 'See yourself and control Jarvis with your hands' }), button('My Mac by hand', () => window.HandMode.enter({ mac: true }), { k: 'h:mac', name: 'pointer', title: 'Your hand moves the real mouse' }), button('Standby', () => dash({ do: 'standby', on: true }), { k: 'h:standby', name: 'moon', title: 'I wait with everything closed. Clap twice and I open up and brief you' })) : null);
  // Which screens are on the bar.
  const pickScreens = () => [grid(tile('Your screens', [el('p', { className: 'd-none', textContent: 'Turn off the ones you don’t use. You can still ask for them: “show my money”.' }), el('div', { className: 'd-picks' }, AREAS.filter(([id]) => !FIXED.includes(id)).map(([id, name]) => { const on = !off().includes(id); return button(name, () => { setOff(on ? [...off(), id] : off().filter((x) => x !== id)); render(`pick:${id}`); }, { k: `pick:${id}`, name: id, pressed: on }); })), button('Done', () => { ui.dEdit = false; render('d-edit'); }, { k: 'd-done', cls: 'main' })], { cls: 'wide' }))];

  // ---- Home's cards for the sky and for his body today
  const toLife = () => { dash({ do: 'area', area: 'life' }); d0().area = 'life'; render('area:life'); }, d0 = () => get().dash;
  function weatherCard(d) {
    const w = d.weather;
    return tile('Weather', w ? [el('p', { className: 'd-temp' }, el('b', { textContent: `${w.now ?? w.high}°` }), w.what ? el('span', { textContent: w.what }) : null),
      el('p', { className: 'd-sub', textContent: [w.high != null ? `High ${w.high}°, low ${w.low}°` : '', w.rain ? `${w.rain}% chance of rain` : '', w.air ? `air ${w.air.word}` : ''].filter(Boolean).join(' · ') })]
      : d.located ? el('p', { className: 'd-none', textContent: 'Reading…' }) : [el('p', { className: 'd-none', textContent: 'Tell me where you live and I show the weather here.' }), button('Set my town', () => show('general'), { k: 'wx-set' })]);
  }
  function healthToday(d) {
    const v = d.vitals, list = ['steps', 'sleep', 'distance', 'rhr', 'energy'].map((k) => v?.metrics?.find((m) => m.key === k)).filter(Boolean).slice(0, 4), now = new Date(), todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    return tile('Health today', list.length ? [rows(list.map((m) => row(m.title, F1(m).fmt(m.last), { sub: m.day === todayKey ? '' : `from ${day(m.day)}` })), 'Health today'), button('Open Life', toLife, { k: 'ht-open', cls: 'quiet' })]
      : [el('p', { className: 'd-none', textContent: 'No health numbers yet.' }), button('Connect Apple Health', toLife, { k: 'ht-open' })]);
  }

  // ---- screens
  function home(s, d) {
    const now = Date.now(), c = s.commitments ?? [], soon = c.filter((x) => x.overdue || !x.due || midnight(x.due) === midnight(now)), later = c.length - soon.length;
    const next = data('Next up', d.calendar, (v) => (v.length ? rows(v.map((e) => row(e.title, el('span', { className: 'd-side' }, clock(e.start), el('small', { textContent: midnight(e.start) === midnight(now) ? `to ${clock(e.end)}` : new Date(e.start).toLocaleDateString('en-GB', { weekday: 'short' }) })))), 'Next events') : el('p', { className: 'd-none d-empty', textContent: 'Nothing in the next three days.' })),
      { missing: 'Your calendar is not connected.', action: button('Connect Google Calendar', () => dash({ do: 'connect', app: 'Google Calendar' }), { k: 'con-cal', name: 'calendar' }) });
    const todo = tile('To do', soon.length ? [rows(soon.slice(0, 4).map((x) => row(x.text, x.overdue ? 'late' : x.due ? clock(x.due) : null, { cls: x.overdue ? 'late' : '' })), 'To do today'), soon.length > 4 || later ? button(`${soon.length > 4 ? `${soon.length - 4} more today` : ''}${soon.length > 4 && later ? ', ' : ''}${later ? `${later} later` : ''}`, () => show('memory'), { k: 'todo-more', cls: 'quiet' }) : null].filter(Boolean)
      : [el('p', { className: 'd-none d-empty', textContent: 'Nothing due today.' }), later ? button(`${later} later`, () => show('memory'), { k: 'todo-more', cls: 'quiet' }) : null].filter(Boolean));
    const recent = (s.recent ?? []).slice(0, 3);
    const music = d.music?.value?.track ? data('Playing', d.music, (v) => [el('p', { className: 'd-track', dir: 'auto' }, el('b', { textContent: v.track }), el('span', { textContent: v.artist })), v.state === 'paused' ? el('p', { className: 'd-sub', textContent: 'Paused' }) : null].filter(Boolean)) : null;
    const work = s.card ? el('section', { className: 'd-tile' }, taskCard()) : tile('Just now', recent.length ? rows(recent.map((r) => row(r.kind === 'ask' ? `“${r.text}”` : r.text, ago(r.at), { cls: r.kind === 'bad' ? 'late' : '' })), 'What Jarvis did last') : el('p', { className: 'd-none d-empty', textContent: 'Nothing yet. Hold your talk keys and ask.' }));
    const f = d.focus, pct = f ? (now - f.startedAt) / Math.max(1, f.until - f.startedAt) : 0;
    const focus = f ? tile('Focus', el('div', { className: 'd-row' }, ring(pct, `Focus ${Math.round(pct * 100)} percent done`), (f.until - now < 6e4 ? stat(String(Math.max(0, Math.ceil((f.until - now) / 1e3))), 'sec left', f.task || `until ${clock(f.until)}`) : stat(String(Math.max(0, Math.ceil((f.until - now) / 6e4))), 'min left', f.task || `until ${clock(f.until)}`)))) : null;
    const due = (d.deadlines ?? []).length ? tile('Coming up', rows(d.deadlines.map((x) => row(x.title, inDays(daysTo(x.due)), { cls: daysTo(x.due) < 0 ? 'late' : '', sub: x.amount })), 'Deadlines')) : null;
    const left = (d.goals?.habits ?? []).filter((h) => !h.today);
    const habits = !f && d.goals?.habits?.length ? tile('Habits today', left.length ? rows(left.slice(0, 3).map((h) => row(h.title, check(h))), 'Habits left today') : el('p', { className: 'd-none d-empty', textContent: 'All done today.' })) : null;
    // Today at a glance, every card as tall as what is in it: a running job and a focus block first.
    const night = (s.overnight?.report?.jobs ?? []).length ? tile('While you slept', rows(s.overnight.report.jobs.map((j, i) => row(j.short || j.outcome || j.text, j.report ? button('Open', () => dash({ do: 'nightreport', id: String(i) }), { k: `night-${i}`, cls: 'quiet' }) : null)), 'Night reports')) : null;
        // What the chief of staff prepared, first: each card waits for his Approve.
        const ready = d.prepared?.length ? more(s, { ...d, area: 'prepared', more: { cards: d.prepared } }) : [];
        for (const c of [next, todo]) c?.classList.add('d-first');
        return [today(s, d), el('div', { className: 'd-acts' }, quicks(d.away), handRow()), ...ready, desk(s.card ? work : null, focus, next, todo, weatherCard(d), healthToday(d), s.card ? null : work, f ? null : habits, due, night, music)];
  }
  const hmin = (v) => { const m = Math.round(v * 60); return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`; };
  // How a measure is written and drawn: totals as bars, readings as a line.
  const F1 = (m) => ({ line: m.how === 'level', fmt: m.key === 'sleep' ? hmin : (v) => `${Number(v).toLocaleString('en-US', { maximumFractionDigits: m.d ?? 0 })}${m.unit ? (m.unit === '%' ? '%' : ` ${m.unit}`) : ''}` });
  const mean = (xs) => { const h = xs.filter((v) => v != null); return h.length ? h.reduce((a, b) => a + b, 0) / h.length : null; };
  // Days for a week or a month, any number of them back; a year as its 52 week averages (365 bars can't be read).
  function points(series, period, back = 0) {
    const at = (i) => { const x = new Date(); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() - i); return x; }, n = series.length;
    if (period !== 'year') { const k = period === 'week' ? 7 : 30, end = n - back * k; return series.slice(Math.max(0, end - k), end).map((v, i, l) => { const x = at(back * k + l.length - 1 - i); return { v, label: period === 'week' ? x.toLocaleDateString('en-GB', { weekday: 'short' }) : x.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), tip: x.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }), x }; }); }
    return [...Array(52)].map((_, w) => { const end = n - (51 - w) * 7, x = at((51 - w) * 7 + 6); return { v: mean(series.slice(Math.max(0, end - 7), end)), label: x.toLocaleDateString('en-GB', { month: 'short' }), tip: `Week of ${x.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}, average`, x }; });
  }
  const setup = (title, lines, problems, second = false) => el('section', { className: 'd-tile wide d-setup' }, el('h2', { textContent: title }), el('ol', {}, lines.map((x) => el('li', { textContent: x }))), el('div', { className: 'd-row' }, button('Open the Import folder', () => dash({ do: 'folder' }), { k: 'imp-open', name: 'folder', cls: second ? '' : 'main' }), button('Check again', () => dash({ do: 'refresh' }), { k: 'imp-again', name: 'refresh' })), ...(problems ?? []).map((p) => el('p', { className: 'd-warn', textContent: p })), el('p', { className: 'd-src', textContent: 'Read on this Mac only. Nothing is sent anywhere.' }));
  // Apple Health by itself: one shortcut on the iPhone. Each state shows only the next thing to do.
  function healthCard(d) {
    const h = d.health; if (!h) return null;
    const ready = h.phone === 'on' && h.phones > 0, go = (what) => () => dash({ do: 'health', what }), line = (t) => el('p', { className: 'd-none', textContent: t }), steps = (l) => el('ol', {}, l.map((x) => el('li', { textContent: x })));
    const part = !ready ? [line('Your iPhone sends its health days to this Mac over your own private connection, so the Jarvis phone app comes first.'), el('div', { className: 'd-row' }, button('Set up the phone app', () => show('general'), { k: 'hl-phone', cls: 'main' }))]
      : !h.made || h.old ? [line(h.old ? 'Your shortcut is the old one: it only sends the last days. The new one sends the past year of everything your iPhone has: steps, distance, sleep, heart, and more.' : 'Jarvis makes a shortcut for your iPhone. It sends the past year of your steps, distance, sleep, heart and more, and after that every new day.'), el('div', { className: 'd-row' }, button(h.old ? 'Make the new one' : 'Make my shortcut', go('make'), { k: 'hl-make', cls: 'main' }))]
        : [steps([h.at ? 'To send everything now, run Jarvis Health in Shortcuts on your iPhone.' : 'In the window that opened here, press Add Shortcut. On your iPhone, open Shortcuts and run Jarvis Health. Press Always Allow each time it asks.', 'If it stops, run it again: it leaves out what your iPhone doesn’t have.', 'For every day: Shortcuts, Automation, New, App, choose WhatsApp or another one you open daily, Is Opened, Run Immediately, then Jarvis Health. A locked iPhone can’t read Health.']),
          el('div', { className: 'd-row' }, button('Make it again', go('make'), { k: 'hl-again', name: 'refresh' }), button('Show the file', go('show'), { k: 'hl-show', name: 'folder', cls: 'quiet' }), h.at ? button('Disconnect', go('forget'), { k: 'hl-off', cls: 'quiet' }) : null), h.at ? null : el('p', { className: 'd-src', textContent: 'Waiting for the first run on your iPhone.' })];
    const more = !ready || !h.made || h.old ? [] : [el('h3', { textContent: 'New workouts and runs' }), line(h.actions ? 'Your iPhone sends them through the app Actions.' : 'Apple’s Shortcuts can’t read workouts. The free app Actions, by Sindre Sorhus, can: get it from the App Store, open it once, then press this.'), el('div', { className: 'd-row' }, button(h.actions ? 'Stop sending workouts' : 'I have the Actions app', go(h.actions ? 'noactions' : 'actions'), { k: 'hl-act', cls: h.actions ? 'quiet' : '' }))];
    return el('section', { className: 'd-tile d-setup' }, el('h2', { textContent: 'Connect Apple Health' }), ...part.filter(Boolean), ...more);
  }
  // His whole history in one file, workouts and runs included: the only way to old workouts, since Apple gives them to no shortcut.
  const historyCard = (d) => el('section', { className: 'd-tile d-setup' }, el('h2', { textContent: 'Add your whole history' }), el('p', { className: 'd-none', textContent: 'Once, for all your past workouts, runs, sleep and heart data.' }),
    el('ol', {}, ['On your iPhone, open Health, tap your picture, then Export All Health Data. It takes a few minutes.', 'Choose AirDrop and send it to this Mac.', 'Press the button here.'].map((x) => el('li', { textContent: x }))),
    el('div', { className: 'd-row' }, button('Take it from Downloads', () => dash({ do: 'health', what: 'export' }), { k: 'hl-export', cls: 'main' }), button('Open the Import folder', () => dash({ do: 'folder' }), { k: 'imp-open', name: 'folder', cls: 'quiet' }), button('Check again', () => dash({ do: 'refresh' }), { k: 'imp-again', name: 'refresh', cls: 'quiet' })), el('p', { className: 'd-src', textContent: 'Strava: put activities.csv from your Strava archive in the Import folder.' }), ...(d.problems ?? []).map((p) => el('p', { className: 'd-warn', textContent: p })));
  function life(s, d) {
    const t = d.life, v = t?.value, r = d.goals?.reading;
    if (!t || t.state === 'loading') return [grid(tile('Life', el('p', { className: 'd-none', textContent: 'Reading… a big Health file takes a minute the first time.' }), { cls: 'wide' }))];
    if (!v) return [grid(...[healthCard(d), historyCard(d)].filter(Boolean))];
    const m = v.metrics.find((x) => x.key === ui.dMetric) ?? v.metrics[0], w = v.workouts, period = ui.dPeriod, size = period === 'week' ? 7 : 30, len = m?.series.length ?? 0, F = m ? F1(m) : null;
    const date = (i) => { const x = new Date(); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() - i); return x; }, iso = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`, on = (x, i) => x.series[len - 1 - i] ?? null, moved = (i) => (w?.recent ?? []).filter((x) => x.day === iso(date(i))), has = (i) => v.metrics.some((x) => on(x, i) != null) || moved(i).length > 0;
    let newest = 0, oldest = Math.max(0, len - 1); while (newest < len - 1 && !has(newest)) newest++; while (oldest > newest && !has(oldest)) oldest--;
    // One day is always chosen, and everything on this screen is that day's own number. back: how many days ago.
    const back = Math.max(0, Math.min(ui.dBack ?? newest, Math.max(0, len - 1))), turn = (n, k) => () => { ui.dBack = Math.max(0, Math.min(oldest, n)); render(k); }, win = Math.floor(back / size), dm = (x) => x.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), named = back === 0 ? 'Today' : back === 1 ? 'Yesterday' : date(back).toLocaleDateString('en-GB', { weekday: 'long' });
    const pts = m ? points(m.series, period, win) : [], avg = mean(pts.map((p) => p.v)), mine = m ? on(m, back) : null, tiny = (x) => (m.key === 'sleep' ? `${Math.floor(x)}:${String(Math.round((x % 1) * 60) % 60).padStart(2, '0')}` : Number(x).toLocaleString('en-US', { maximumFractionDigits: m.d ?? 0 }));
    const pick = el('input', { type: 'date', 'data-k': 'l-date', 'aria-label': 'Choose a day', value: iso(date(back)), min: iso(date(oldest)), max: iso(date(0)), on: { change: (e) => { const x = Date.parse(`${e.target.value}T12:00`); if (x) turn(Math.round((date(0) - x) / 864e5), 'l-date')(); } } });
    const days = m ? el('div', { className: 'd-tile d-daynav' }, button('', turn(back + 1, 'l-prev'), { k: 'l-prev', name: 'left', aria: 'The day before', cls: 'round' }), el('div', { className: 'd-which' }, el('strong', { textContent: named }), el('span', { className: 'd-sub', textContent: date(back).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }) })), button('', turn(back - 1, 'l-next'), { k: 'l-next', name: 'right', aria: 'The day after', cls: 'round' }), pick) : null;
    if (days) { days.children[0].disabled = back >= oldest; days.children[2].disabled = back <= 0; }
    const hero = m ? tile(m.title, [el('div', { className: 'd-hero' }, stat(mine == null ? '–' : F.fmt(mine), '', mine == null ? (back === 0 ? 'Nothing from today yet' : 'Nothing recorded that day') : named === 'Today' ? 'so far today' : ''), m.avg30 != null ? stat(F.fmt(m.avg30), '', '30-day average, the dashed line') : null), chart(pts, { line: F.line, mean: m.avg30, name: m.title, fmt: F.fmt, tiny, on: period === 'year' ? 51 - Math.floor(back / 7) : pts.length - 1 - (back - win * size), pick: (i) => turn(period === 'year' ? (51 - i) * 7 : win * size + pts.length - 1 - i, 'l-prev')() }),
      period !== 'year' ? el('div', { className: 'd-row d-turn' }, (win + 1) * size <= oldest ? button('Earlier', turn((win + 1) * size, 'l-back'), { k: 'l-back' }) : null, el('span', { className: 'd-sub', textContent: `${dm(pts[0].x)} to ${dm(pts.at(-1).x)}${avg != null ? `, ${F.fmt(avg)} a day` : ''}` }), win ? button('Later', turn(win * size - 1, 'l-on'), { k: 'l-on' }) : null) : null].filter(Boolean), { t, cls: 'wide', head: seg('dPeriod', [['week', 'Week'], ['month', 'Month'], ['year', 'Year']], 'Period') }) : null;
    const all = !!ui.dAll, chosen = v.metrics.indexOf(m), shown = all ? v.metrics : v.metrics.filter((_, i) => i < 6 || i === chosen);
    const small = shown.map((x) => { const f = F1(x).fmt, n = on(x, back), b = el('button', { type: 'button', className: 'd-tile d-pick', 'aria-pressed': String(x === m), 'data-k': `metric:${x.key}`, on: { click: () => { ui.dMetric = x.key; render(`metric:${x.key}`); } } }, el('span', { className: 'd-k', textContent: x.title }), el('span', { className: 'd-mid', textContent: n != null ? f(n) : ui.dBack == null ? f(x.last) : '–' }, n == null && ui.dBack == null ? el('small', { textContent: day(x.day) }) : null), spark(x.series.slice(Math.max(0, len - back - 30), len - back))); return b; });
    // The same days as the chart, as plain numbers.
    const seen = period === 'year' || !m ? [] : pts.map((p, i) => ({ p, i: win * size + pts.length - 1 - i })).filter((x) => x.p.v != null).reverse(), list = seen.length ? tile(`${m.title}, day by day`, [el('ul', { className: 'd-days', 'aria-label': `${m.title}, day by day` }, seen.map(({ p, i }) => el('li', {}, el('button', { type: 'button', className: 'd-dayrow', 'data-k': `day:${i}`, 'aria-pressed': String(i === back), on: { click: turn(i, `day:${i}`) } }, el('span', { textContent: i === 0 ? 'Today' : i === 1 ? 'Yesterday' : p.x.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) }), el('span', { className: 'd-side', textContent: F.fmt(p.v) }))))) ], { cls: 'wide' }) : null;
    const that = moved(back), sport = that.length ? tile(`Workouts ${back === 0 ? 'today' : back === 1 ? 'yesterday' : `on ${dm(date(back))}`}`, rows(that.map((x) => row(x.type, `${x.km ? `${x.km} km, ` : ''}${x.min} min`)), 'Workouts that day'), { cls: 'wide' }) : null;
    const long = ui.dMoves ? 40 : 5, moves = w?.recent?.length ? tile('Workouts and runs', [el('div', { className: 'd-hero' }, stat(String(w.week), '', `this week, ${w.minutes} min`), w.runs ? stat(w.runs.km ? `${w.runs.km} km` : String(w.runs.month), '', `run in 30 days${w.runs.km ? `, ${w.runs.month} run${w.runs.month === 1 ? '' : 's'}` : ''}`) : null, w.gym ? stat(String(w.gym), '', 'times at the gym in 30 days') : null),
      rows(w.recent.slice(0, long).map((x) => row(x.type, el('span', { className: 'd-side' }, x.km ? `${x.km} km` : `${x.min} min`, el('small', { textContent: [x.km ? `${x.min} min` : '', x.kcal ? `${x.kcal} kcal` : ''].filter(Boolean).join(', ') || null })), { sub: day(x.day, { weekday: 'short', day: 'numeric', month: 'short' }) })), 'Newest workouts'), w.recent.length > 5 ? button(ui.dMoves ? 'Show less' : `Show ${w.recent.length - 5} more`, () => { ui.dMoves = !ui.dMoves; render('l-moves'); }, { k: 'l-moves', cls: 'quiet' }) : null].filter(Boolean), { t: { ...t, source: w.source, at: w.at }, cls: 'wide' }) : null;
    // What is still missing, as one line and one button; both cards open under it.
    const [note, act] = d.health?.made && d.health.old ? ['There is a new shortcut that also sends your past year, sleep, heart and more.', 'Get everything'] : d.health && !d.health.made ? ['These numbers come from a file.', 'Keep it up to date from my iPhone'] : !w ? ['Workouts, runs and older days are one step away.', 'Add workouts and history'] : [d.health?.at ? `Your iPhone last sent its days ${age(d.health.at)}.` : 'These numbers come from a file.', 'iPhone and history'];
    const link = ui.dLink ? grid(healthCard(d), historyCard(d)) : el('div', { className: 'd-tile wide d-link' }, el('p', { className: 'd-none' }, note), button(act, () => { ui.dLink = true; render('hl-make'); }, { k: 'hl-open' }));
    const lastDay = v.metrics.reduce((a, x) => (x.day > a ? x.day : a), ''), old = lastDay ? Math.floor((Date.now() - new Date(`${lastDay}T23:59`).getTime()) / 864e5) : 0;
    const late = old > 2 ? tile('These numbers are old', el('p', { className: 'd-none', textContent: `The newest day is ${old} days ago. ${d.health?.at ? 'Unlock your iPhone and run Jarvis Health in Shortcuts, and check its daily automation is on.' : 'Connect your iPhone below, and new days come in by themselves.'}` }), { cls: 'wide' }) : null;
    // Refresh from iPhone: the iPhone gets a notification that opens Jarvis's Refresh health button (only the iPhone can read Health).
    const sent = d.health?.at ? Math.round((Date.now() - d.health.at) / 60000) : null, ask = d.health?.made ? el('div', { className: 'd-tile wide d-link' }, el('p', { className: 'd-none', textContent: sent == null ? 'Your iPhone has not sent health yet.' : `Your iPhone last sent health ${sent < 1 ? 'just now' : sent < 60 ? `${sent} min ago` : sent < 1440 ? `${Math.round(sent / 60)} h ago` : `${Math.round(sent / 1440)} days ago`}.` }), button('Refresh from iPhone', () => dash({ do: 'health', what: 'ask' }), { k: 'hl-ask', name: 'refresh' })) : null;
    return [ask, late ? grid(late) : null, days, el('div', { className: 'd-small' }, small.length > 1 ? small : null, r?.any ? tile('Reading', stat(String(r.today), 'min today', '')) : null), v.metrics.length > 6 ? el('div', { className: 'd-fold' }, button(all ? 'Show less' : `Show all ${v.metrics.length} measures`, () => { ui.dAll = !all; render('l-all'); }, { k: 'l-all', cls: 'quiet' })) : null, sport ? grid(sport) : null, (hero?.classList.add('d-first'), grid(hero)), list ? grid(list) : null, moves ? grid(moves) : null, link, ...(ui.dLink ? [] : (d.problems ?? []).map((p) => el('p', { className: 'd-warn', textContent: p })))].filter(Boolean);
  }
  function spark(values) {
    const W = 100, H = 26, have = values.filter((v) => v != null); if (have.length < 2) return null;
    const lo = Math.min(...have), span = Math.max(...have) - lo || 1; let p = '', pen = false;
    values.forEach((v, i) => { if (v == null) { pen = false; return; } p += `${pen ? 'L' : 'M'}${((i / (values.length - 1)) * W).toFixed(1)} ${(H - 3 - ((v - lo) / span) * (H - 6)).toFixed(1)}`; pen = true; });
    return S('svg', { viewBox: `0 0 ${W} ${H}`, class: 'd-spark', preserveAspectRatio: 'none', 'shape-rendering': 'geometricPrecision', 'aria-hidden': 'true' }, S('path', { d: p, 'vector-effect': 'non-scaling-stroke' }));
  }
  function moneyPage(s, d) {
    const t = d.money, v = t?.value, sv = d.goals?.savings;
    if (!t || t.state === 'loading') return [grid(tile('Money', el('p', { className: 'd-none', textContent: 'Reading…' }), { cls: 'wide' }))];
    const mailOn = d.receipts != null && d.receipts !== 'not_connected', receipts = (cls) => button('Read my PayPal receipts in Gmail', () => dash({ do: 'receipts' }), { k: 'pp-mail', name: 'mail', cls });
    const bills = (d.deadlines ?? []).length ? tile('Bills and deadlines', rows(d.deadlines.map((x) => row(x.title, inDays(daysTo(x.due)), { cls: daysTo(x.due) < 0 ? 'late' : '', sub: x.amount })), 'Bills and deadlines')) : null, plan = [d.budget ? null : { text: 'Set a monthly budget', fill: 'Set my monthly budget to ' }, sv ? null : { text: 'Save for something', fill: 'Set my savings goal to  for ' }, { text: 'Remember a bill', fill: 'My  bill is due on ' }].filter(Boolean), plans = tile('Plan ahead', starts(plan));
    if (!v) return [desk([mailOn ? tile('PayPal', el('p', { className: 'd-none', textContent: d.receipts === 'loading' ? 'Reading your receipts…' : d.receiptMails > 0 ? `I found ${d.receiptMails} PayPal mail${d.receiptMails === 1 ? '' : 's'} in your Gmail but could not read the amounts in them. Add the PayPal file instead: the steps are below.` : 'No PayPal receipts in the last six months of your Gmail.' })) : tile('See what you spend', [el('p', { className: 'd-none', textContent: 'PayPal mails you a receipt for every payment. I read those in your Gmail and add them up here. I never log in to PayPal and can’t pay.' }), el('div', { className: 'd-row' }, receipts('main'))]),
      setup('Or add a file, for every payment', ['On paypal.com, open Activity and choose Download.', 'Pick the dates, choose CSV, and create the report.', 'Put the file in the Import folder. Add a newer one whenever you like.'], d.problems, !mailOn)], [d.budget ? budgetTile(d.budget, (n) => cash(n, d.budget.cur ?? 'ILS')) : null, bills, sv ? savings(sv) : null, plans])];
    const x = v.months.find((m) => m.month === v.month) ?? { out: 0, in: 0 }, name = day(`${v.month}-15`, { month: 'long' }), f = (n) => cash(n, v.currency);
    return [desk([
      tile(`Paid in ${name}`, [el('div', { className: 'd-hero' }, stat(f(x.out)), stat(f(x.in), '', 'received')), v.months.length > 1 ? chart(v.months.map((m) => ({ v: m.out, label: day(`${m.month}-15`, { month: 'short' }), tip: day(`${m.month}-15`, { month: 'long', year: 'numeric' }) })), { name: 'Paid each month', fmt: f, share: .64 }) : null, el('p', { className: 'd-src', textContent: `${v.receipts ? 'From your PayPal receipts' : 'PayPal only'}, up to ${day(v.upTo)}${v.others.length ? `. Payments in ${v.others.join(', ')} are not counted here` : ''}.` })].filter(Boolean)),
      tile('Last payments', rows(v.recent.map((p) => row(p.name, p.amount < 0 ? f(-p.amount) : `+${f(p.amount)}`, { sub: day(p.day) })), 'Last payments'))], [
      d.budget ? budgetTile(d.budget, f) : null, bills,
      v.recurring.length ? tile('Repeating', rows(v.recurring.map((p) => row(p.name, f(p.amount), { sub: `last ${day(p.last)}` })), 'Repeating payments')) : null,
      sv ? savings(sv) : null, plans, mailOn ? null : tile('From your Gmail', [el('p', { className: 'd-none', textContent: 'These payments come from a file.' }), receipts('')])]), ...(d.problems ?? []).map((p) => el('p', { className: 'd-warn', textContent: p }))];
  }
  // The budget against this month's PayPal payments (budgetView in goals.mjs does the comparing; this only draws it).
  function budgetTile(b, f) {
    if (b.why) return tile('Monthly budget', [stat(b.amount.toLocaleString('en-US'), b.cur ?? ''), el('p', { className: 'd-none', textContent: `I can't compare it: ${b.why}.` })]);
    return tile('Monthly budget', [stat(f(b.over || b.left), b.over ? `over your ${f(b.amount)}` : `left of ${f(b.amount)}`, 'Counting PayPal only.'), bar(b.used, b.amount, 'Budget used this month')], { cls: b.over ? 'over' : '' });
  }
  const savings = (x) => tile(`Saving for ${x.title}`, [stat(x.saved.toLocaleString('en-US'), `of ${x.target.toLocaleString('en-US')}`), bar(x.saved, x.target, 'Saved so far')]);
  const check = (h) => button('', () => dash({ do: 'tick', id: h.id, on: !h.today }), { k: `tick:${h.id}`, name: 'tick', cls: `d-check${h.today ? ' on' : ''}`, pressed: h.today, aria: `${h.title}, done today` });
  // Removing asks once more, in place, like the panel's other removals.
  const remove = (x) => { const k = `rm:${x.id}`, armed = ui.dArm === k; return button(armed ? 'Remove?' : '', () => { if (armed) { ui.dArm = null; dash({ do: 'remove', id: x.id }); } else { ui.dArm = k; render(k); setTimeout(() => { if (ui.dArm === k) { ui.dArm = null; render(); } }, 4000); } }, { k, name: armed ? null : 'close', cls: armed ? 'danger' : 'quiet', aria: armed ? `Confirm: remove ${x.title}` : `Remove ${x.title}` }); };
  const adder = (what, hint) => { const k = `add-${what}`, i = el('input', { type: 'text', maxLength: 60, autocomplete: 'off', placeholder: hint, 'aria-label': `Add a ${what}`, 'data-k': k, value: ui[k] ?? '', on: { input: (e) => { ui[k] = e.target.value; }, keydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } else if (e.key === 'Escape') { e.stopPropagation(); ui[k] = e.target.value = ''; e.target.blur(); } } } }), go = () => { const t = i.value.trim(); if (!t) return i.focus(); ui[k] = i.value = ''; dash({ do: 'add', what, text: t }); };
    return el('div', { className: 'd-add' }, i, button('Add', go, { k: `${k}-go` })); };
  function goalsPage(s, d) {
    const g = d.goals; if (!g) return [grid(tile('Goals', el('p', { className: 'd-none', textContent: 'Your goals could not be read.' })))];
    const c = g.countdown, tr = g.travel, next = tr.next, names = [...Array(7)].map((_, i) => new Date(Date.now() - (6 - i) * 864e5).toLocaleDateString('en-GB', { weekday: 'narrow' }));
    const missing = [c ? null : { text: 'Count down to a day', fill: 'Count down to  on ' }, g.savings ? null : { text: 'Save for something', fill: 'Set my savings goal to  for ' }, next || tr.trips ? null : { text: 'Add a trip', fill: 'Add a trip to  from  to ' }].filter(Boolean);
    return [desk([
      tile('Goals this year', [adder('goal', 'Add a goal'), g.goals.length ? el('ul', { className: 'd-goals', 'aria-label': 'Goals' }, g.goals.map((x) => el('li', {}, el('span', { className: 'd-main', dir: 'auto' }, el('span', { title: x.title, textContent: x.title }), bar(x.done, x.target, x.title)), el('span', { className: 'd-side', textContent: `${x.done} of ${x.target}` }), button('', () => dash({ do: 'bump', id: x.id, by: -1 }), { k: `dn:${x.id}`, name: 'minus', aria: `One less: ${x.title}`, cls: 'quiet' }), button('', () => dash({ do: 'bump', id: x.id, by: 1 }), { k: `up:${x.id}`, name: 'plus', aria: `One more: ${x.title}` }), remove(x)))) : null, g.goals.length < 3 ? starts(['Read 12 books', 'Run 10 races', 'Save 1,000 shekels'].filter((t) => !g.goals.some((x) => x.title === t)).map((t) => ({ text: t, box: 'add-goal' }))) : null].filter(Boolean)),
      tile('Habits', [adder('habit', 'Add a habit'), g.habits.length ? el('ul', { className: 'd-goals', 'aria-label': 'Habits' }, el('li', { className: 'd-days', 'aria-hidden': 'true' }, el('span', { className: 'd-main' }), el('span', { className: 'd-week' }, names.map((n) => el('i', { textContent: n }))), el('span'), el('span')), g.habits.map((h) => el('li', {}, el('span', { className: 'd-main', dir: 'auto' }, el('span', { title: h.title, textContent: h.title }), h.streak > 1 ? el('small', { textContent: `${h.streak} days in a row` }) : null), el('span', { className: 'd-week', role: 'img', 'aria-label': `${h.week.filter(Boolean).length} of the last 7 days` }, h.week.map((on) => el('i', { className: on ? 'on' : '' }))), check(h), remove(h)))) : starts(['Stretch', 'Walk 20 minutes', 'Read before bed'].map((t) => ({ text: t, box: 'add-habit' })))]),
    ], [
      c ? tile('Countdown', stat(String(Math.max(0, daysTo(c.date))), daysTo(c.date) === 1 ? 'day to go' : 'days to go', c.title), { cls: 'lit' }) : null,
      g.savings ? savings(g.savings) : null,
      tr.trips || next ? tile('Travel this year', [stat(String(tr.trips), tr.trips === 1 ? 'trip' : 'trips', `${tr.places} place${tr.places === 1 ? '' : 's'}, ${tr.nights} night${tr.nights === 1 ? '' : 's'} away`), next ? el('p', { className: 'd-sub', textContent: `Next: ${next.place}, ${inDays(daysTo(next.from))}` }) : null].filter(Boolean)) : null,
      tile('On your list', (s.commitments ?? []).length ? [rows(s.commitments.slice(0, 5).map((x) => row(x.text, x.overdue ? 'late' : x.due ? day(new Date(x.due).toLocaleDateString('en-CA')) : null, { cls: x.overdue ? 'late' : '' })), 'On your list')] : [el('p', { className: 'd-none d-empty', textContent: 'Nothing on your list.' }), starts([{ text: 'Remind me to…', fill: 'Remind me to ' }])]),
      missing.length ? tile('Add more', starts(missing), { cls: 'chips' }) : null])];
  }
  const grid = (...tiles) => el('div', { className: 'd-grid' }, tiles.filter(Boolean));
  // ---- a desk: the screen's cards, the main ones first, laid out evenly by evenOut below.
  const desk = (...tiles) => el('div', { className: 'd-desk' }, tiles.flat().filter(Boolean));
  // Things to press that write a sentence for him, into the ask box or into a box on this screen. Nothing is sent until he sends it.
  const put = (box, text) => { ui[box] = text; render(box); const i = document.querySelector(`#pane-home input[data-k="${box}"]`); if (i) { i.value = text; i.focus(); } };
  const starts = (list, wide = false) => el('ul', { className: `d-starts${wide ? ' wide' : ''}` }, list.map((x) => el('li', {}, el('button', { type: 'button', className: `d-start${x.put || x.box ? ' plus' : ''}`, 'data-k': `s:${x.text}`, on: { click: () => (x.box ? put(x.box, x.text) : x.put ? put(`m:${x.put}`, x.text) : fill(x.fill)) } }, el('span', { textContent: x.text }), ic(x.put || x.box ? 'plus' : 'next')))));
  const SAYS = { ok: 'Done', run: 'Working on it', wait: 'Waiting', off: 'Not done', bad: 'Needs you' };
  const badge = (name) => el('span', { className: `d-badge ${name}`, role: 'img', 'aria-label': SAYS[name] }, ic({ ok: 'tick', run: 'ring', wait: 'moon', off: 'minus', bad: 'alert' }[name]));
  // The newer screens: cards made in the sidecar (moretabs.mjs), drawn here and in the phone app from the same description.
  function more(s, d) {
    const go = (what, text) => dash({ do: 'more', area: d.area, what, ...(text ? { text } : {}) });
    const line = (l) => el('li', { className: `d-item${l.state === 'bad' ? ' late' : ''}` }, l.do ? button('', () => go(l.do), { k: `m:${l.do}`, name: 'tick', cls: 'd-check', aria: `Done: ${l.text}`, title: 'Done' }) : l.icon ? badge(l.icon) : l.face ? el('span', { className: 'd-face', 'aria-hidden': 'true', textContent: l.face }) : null,
      el('span', { className: 'd-main', dir: 'auto' }, el('span', { title: l.text, textContent: l.text }), l.sub ? el('small', { textContent: l.sub }) : null), l.side ? el('span', { className: 'd-side', textContent: l.side }) : null,
      ...(l.acts ?? []).map((a) => button(a.label, () => (a.fill ? fill(a.fill) : go(a.do)), { k: `m:${a.do ?? a.fill}`, cls: 'small', aria: `${a.label}: ${l.text}` })), l.go ? button(l.go.label, () => go(l.go.do), { k: `m:${l.go.do}`, cls: 'small' }) : null, l.off ? button('', () => go(l.off), { k: `m:${l.off}`, name: 'close', cls: 'quiet', aria: `Take off the list: ${l.text}` }) : null);
    const list = (items, label) => el('ul', { className: 'd-list', 'aria-label': label }, items.map(line));
    const box = (a) => { const k = `m:${a.do}`, i = el('input', { type: 'text', maxLength: 300, placeholder: a.hint, 'aria-label': a.hint, 'data-k': k, value: ui[k] ?? '', on: { input: (e) => { ui[k] = e.target.value; } } }), send1 = () => { const t = i.value.trim(); if (!t) return i.focus(); ui[k] = ''; i.value = ''; go(a.do, t); }; i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); send1(); } }); return el('div', { className: 'd-add' }, i, button(a.button ?? 'Add', send1, { k: `mb:${a.do}` })); };
    const sw = (on, label, press, k) => el('button', { type: 'button', role: 'switch', className: 'd-switch', 'aria-checked': String(!!on), 'aria-label': label, 'data-k': k, on: { click: press } });
    const lead = (d.more?.cards ?? []).find((c) => c.zone === 'main' && !c.columns); // the one card this screen is about
    const draw = (c) => tile(c.title, [
      c.big ? el('p', { className: `d-big${c.big.length > 8 ? ' words' : ''}`, textContent: c.big }) : null,
      c.time ? (() => { // his clock is a 24-hour one, whatever the Mac's own field would show; "8" and "8:30" are read too
        const mins = (t) => { const m = /^(\d{1,2})(?:[:. ]?(\d\d))?$/.exec(t.trim()); return m && +m[1] < 24 && +(m[2] ?? 0) < 60 ? +m[1] * 60 + +(m[2] ?? 0) : null; }, hhmm = (n) => { n = (n + 1440) % 1440; return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`; }, set = (n) => go(c.time.do, hhmm(n)), at = mins(c.time.value) ?? 480;
        const i = el('input', { type: 'text', inputMode: 'numeric', maxLength: 5, value: c.time.value, 'aria-label': 'Time of the daily call', 'data-k': 'm:calltime', disabled: !c.time.on, on: { focus: (e) => e.target.select?.(), keydown: (e) => { if (e.key === 'Enter') e.target.blur(); }, change: (e) => { const n = mins(e.target.value); if (n == null) e.target.value = c.time.value; else set(n); } } });
        return el('div', { className: 'd-time' }, i, c.time.on ? el('div', { className: 'd-row' }, button('', () => set(at - 15), { k: 'm:t-', name: 'minus', aria: '15 minutes earlier' }), button('', () => set(at + 15), { k: 'm:t+', name: 'plus', aria: '15 minutes later' })) : null, sw(c.time.on, 'Daily call', () => (c.time.on ? go(c.time.off) : go(c.time.do, c.time.value)), 'm:callsw')); })() : null,
      c.bar ? bar(c.bar.done, c.bar.of, c.title) : null, c.bar?.text ? el('p', { className: 'd-sub', textContent: c.bar.text }) : null,
      c.choice?.show ? el('p', { className: 'd-none', textContent: c.choice.label }) : null, c.choice ? el('div', { className: 'd-seg', role: 'group', 'aria-label': c.choice.label ?? c.title }, c.choice.options.map((o) => button(o.label, () => go(o.do), { k: `m:${o.do}`, pressed: !!o.on }))) : null,
      c.switches ? el('ul', { className: 'd-list' }, c.switches.map((x) => el('li', { className: 'd-item' }, el('span', { className: 'd-main' }, el('span', { textContent: x.label }), el('small', { textContent: x.sub })), sw(x.on, x.label, () => go(x.do), `m:${x.do}`)))) : null,
      c.map && window.BrainMap ? window.BrainMap.view(c.map, (t) => fill(t)) : null,
      c.add?.first ? box(c.add) : null, c.lines?.length ? list(c.lines, c.title) : null,
      c.groups ? el('div', { className: `d-groups${c.columns ? ' columns' : ''}` }, c.groups.map((g) => el('section', {}, el('h3', {}, g.face ? el('span', { className: 'd-face', 'aria-hidden': 'true', textContent: g.face }) : null, g.name), list(g.lines, g.name)))) : null,
      c.talk?.length ? el('ul', { className: 'd-talk' }, c.talk.map((m) => el('li', { className: m.me ? 'me' : '', dir: 'auto', textContent: m.text }))) : null,
      c.starts?.length && c.wide ? starts(c.starts, true) : null, c.note ? el('p', { className: `d-none${/^(Not |No |None|Nothing)/.test(c.note) && !(c.big || c.time || c.bar || c.choice || c.switches || c.add || c.lines?.length || c.groups || c.talk?.length) ? ' d-empty' : ''}`, dir: 'auto', textContent: c.note }) : null, c.starts?.length && !c.wide ? starts(c.starts) : null,
      c.buttons?.length ? el('div', { className: 'd-row' }, c.buttons.map((b) => button(b.label, () => go(b.do), { k: `m:${b.do}`, cls: b.stop ? 'd-stop' : c.tone === 'lit' && !b.plain ? 'main' : '' }))) : null,
      c.add && !c.add.first ? box(c.add) : null,
    ].filter(Boolean), { cls: `${c.tone ?? ''}${c === lead ? ' d-first' : ''}${c.columns ? ' wide' : ''}`, head: c.aside ? el('span', { className: 'd-aside', textContent: c.aside }) : null });
    const every = d.more?.cards ?? [], cards = every.filter((c) => !c.map), main = cards.filter((c) => c.zone !== 'side' && !c.columns), side = cards.filter((c) => c.zone === 'side' && !c.columns);
    const turns = [...Array(Math.max(main.length, side.length))].flatMap((_, i) => [main[i], side[i]]).filter(Boolean);
    const out = desk([...every.filter((c) => c.map), ...turns, ...cards.filter((c) => c.columns)].map(draw)); if (d.area === 'connect' || d.area === 'brain') out.classList.add('pairs');
    return [out];
  }
  const SCREENS = { home, life, money: moneyPage, goals: goalsPage, calls: more, people: more, recall: more, brain: more, command: more, studio: more, connect: more };

  // ---- the header and the bar, kept between updates so the orb never restarts and a press is never lost
  let orb = null;
  function header(host, s, d, tab) {
    const nav = document.getElementById('areas');
    const now = new Date(), w = d.weather, ix = s.interaction?.state;
    const mood = s.status.state === 'off' ? 'off' : ix === 'listening' ? 'listening' : ix === 'speaking' ? 'speaking' : s.busy ? 'busy' : 'idle';
    orb ??= el('span', { className: 'd-orb', 'aria-hidden': 'true' }); if (orb.dataset.mood !== mood) orb.dataset.mood = mood;
    const status = document.getElementById('status-text')?.textContent || s.status.text;
    const focus = document.activeElement?.closest?.('#dash-top') ? document.activeElement.dataset.k : null;
    const onDay = tab === 'home' && d.area === 'home', plain = [onDay ? '' : clock(now), w ? `${w.now ?? w.high}°` : ''].filter(Boolean).join('  ·  ');
    host.replaceChildren(...[orb,
      el('div', { className: 'd-hello' }, el('h1', { textContent: ui.dEdit && tab === 'home' ? 'Screens' : tab !== 'home' ? document.getElementById(`nav-${tab}`)?.textContent.trim() || 'Settings' : onDay ? 'Jarvis' : NAME[d.area] ?? (d.area === 'money' ? 'Money' : 'Jarvis') }), el('p', { role: 'status', title: status, textContent: d.agents ? `${status}, ${d.agents} working` : status })),
      d.needs ? el('button', { type: 'button', className: 'd-needs', 'data-k': 'd-needs', textContent: `${d.needs} need${d.needs === 1 ? 's' : ''} you`, on: { click: () => act('list', true) } }) : null,
      plain ? el('span', { className: 'd-plain', title: w ? [w.high != null && `High ${w.high}°, low ${w.low}°`, w.rain ? `${w.rain}% chance of rain` : '', w.air ? `Air quality ${w.air.aqi}, ${w.air.word}` : ''].filter(Boolean).join('. ') : '', textContent: plain }) : null,
      el('div', { className: 'd-tools' },
        nav?.hidden ? button('', () => show('home'), { k: 'd-gear', name: 'gear', aria: 'Back to the dashboard', title: 'Back to the dashboard', pressed: true }) : null,
        button('', () => window.HandMode?.enter(), { k: 'd-hands', name: 'hand', aria: 'Hand mode', title: 'Hand mode: control Jarvis with your hands' }),
        button('', () => dash({ do: 'size', full: !d.full }), { k: 'd-size', name: d.full ? 'shrink' : 'grow', aria: d.full ? 'Small panel' : 'Full window', title: d.full ? 'Small panel' : 'Full window' }))].filter(Boolean));
    if (focus) host.querySelector(`[data-k="${focus}"]`)?.focus({ preventScroll: true });
  }
  function areas(host, s, d, tab) {
    const focus = document.activeElement?.closest?.('#areas') ? document.activeElement.dataset.k : null;
    const gone = off(), go = (id) => { ui.dEdit = false; dash({ do: 'area', area: id }); d.area = id; if (tab !== 'home') show('home'); else render(`area:${id}`); };
    const one = (id, name, ic, on, press) => { const b = button('', press, { k: id, name: ic, aria: name }); if (on) b.setAttribute('aria-current', 'page'); return b; };
    host.replaceChildren(...GROUPS.map((g) => g.filter((id) => !gone.includes(id) || d.area === id).map((id) => one(`area:${id}`, NAME[id], id, tab === 'home' && d.area === id && !ui.dEdit, () => go(id)))).filter((g) => g.length).map((g) => el('div', { className: 'd-set' }, g)),
      el('div', { className: 'd-set d-foot' }, one('d-chat', 'Chat', 'chat', tab === 'chat', () => show(tab === 'chat' ? 'home' : 'chat')), one('d-edit', 'Choose screens', 'edit', tab === 'home' && !!ui.dEdit, () => { ui.dEdit = !ui.dEdit; if (tab !== 'home') show('home'); else render('d-edit'); }), one('d-gear', 'Settings', 'gear', false, () => show('model'))));
    if (focus) host.querySelector(`[data-k="${focus}"]`)?.focus({ preventScroll: true });
  }
  ui.dPeriod ??= 'week';
  // ---- even cards. Two equal columns on a 1px row grid; nothing moves in the DOM, so focus, typing and tab order stay. Cards of about the
  // same height stand in rows, as tall as each other. Very different ones fill two balanced columns that end on the same line. A card with
  // nothing beside it takes the whole width.
  function evenOut(box) {
    const cards = [...box.children], width = box.clientWidth;
    if (!width) return;
    for (const c of cards) c.style.gridColumn = c.style.gridRow = c.style.alignSelf = '';
    box.classList.toggle('two', width >= 600);
    if (width < 600) return;
    // Connect and Brain: plain rows of two, so the browser keeps each pair as tall as each other (also when something in one grows later).
    if (box.classList.contains('pairs')) { let open = null; for (const c of cards) { if (!c.matches('.wide, .chips')) { open = open ? null : c; continue; } if (open) open.style.gridColumn = '1 / -1'; open = null; c.style.gridColumn = '1 / -1'; } if (open) open.style.gridColumn = '1 / -1'; return; }
    const gap = parseFloat(getComputedStyle(box).columnGap) || 14;
    const tall = (c, col) => { c.style.gridColumn = col; c.style.alignSelf = 'start'; return c.offsetHeight + gap; };
    const groups = [[]];
    for (const c of cards) if (c.matches('.wide, .chips')) groups.push([c], []); else groups.at(-1).push(c);
    const put = [];
    let top = 0;
    for (const g of groups.filter((x) => x.length)) {
      if (g.length === 1) { const h = tall(g[0], '1 / -1'); put.push([g[0], '1 / -1', top, h]); top += h; continue; }
      const hs = g.map((c) => tall(c, '1'));
      if (g.every((_, i) => i % 2 || i + 1 === g.length || Math.abs(hs[i] - hs[i + 1]) <= 110)) {
        for (let i = 0; i < g.length; i += 2) {
          if (!g[i + 1]) { const h = tall(g[i], '1 / -1'); put.push([g[i], '1 / -1', top, h]); top += h; continue; }
          const h = Math.max(hs[i], hs[i + 1]); put.push([g[i], '1', top, h], [g[i + 1], '2', top, h]); top += h;
        }
        continue;
      }
      // Every way of sharing them out (the first stays on the left); the one whose columns differ least, keeping the order within each.
      const n = Math.min(g.length, 12), total = (bits, col) => hs.reduce((a, h, i) => a + (((bits >> i) & 1) === col ? h : 0), 0);
      let best = 0, least = Infinity;
      for (let bits = 0; bits < 1 << n; bits += 2) { const d = Math.abs(total(bits, 0) - total(bits, 1)); if (d < least) { least = d; best = bits; } }
      const end = Math.max(total(best, 0), total(best, 1));
      for (const col of [0, 1]) {
        const mine = g.map((c, i) => [c, hs[i], i]).filter(([, , i]) => ((best >> i) & 1) === col);
        let y = top;
        mine.forEach(([c, h], j) => { const span = j === mine.length - 1 ? top + end - y : h; put.push([c, String(col + 1), y, span]); y += span; });
      }
      top += end;
    }
    for (const [c, col, y, h] of put) { c.style.gridColumn = col; c.style.gridRow = `${Math.round(y) + 1} / span ${Math.round(h)}`; c.style.alignSelf = ''; }
  }
  const page = document.getElementById?.('pane-home');
  if (page && window.MutationObserver) {
    const all = () => { const at = page.scrollTop; page.querySelectorAll('.d-desk, .d-grid').forEach(evenOut); page.scrollTop = at; };
    new window.MutationObserver(all).observe(page, { childList: true, subtree: true });
    let wide = 0; if (window.ResizeObserver) new window.ResizeObserver(() => { if (page.clientWidth !== wide) { wide = page.clientWidth; all(); } }).observe(page);
    document.fonts?.ready.then(all);
  }
  // A double click: the first one redraws the screen, and the second would press whatever stands there now ("I'm going out" went straight back to "I'm home").
  let hit = null; document.addEventListener?.('click', (e) => {
    const b = e.target.closest?.('button'); if (!b || !e.isTrusted) return;
    const name = `${b.getAttribute('aria-label') ?? b.textContent}|${b.dataset.k}`, t = Date.now(), was = hit, state = `${b.getAttribute('aria-pressed')}${b.getAttribute('aria-checked')}`;
    const step = /^(?:m:t[-+]|d-(?:back|next)|day)/.test(b.dataset.k ?? '') || /earlier|later|before|after|more|less/i.test(name);
    if (was && !step && !was.b.isConnected && t - was.t < 500 && Math.abs(e.clientX - was.x) < 14 && Math.abs(e.clientY - was.y) < 14 && (name !== was.name || state !== was.state)) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    hit = { b, t, x: e.clientX, y: e.clientY, name, state };
  }, true);
  return {
    ic, areas: () => { const gone = off(); return AREAS.filter(([id]) => !gone.includes(id)); }, // for hand mode's own bar (hand.js)
    /** The active screen's tiles. */
    screen: () => { const s = get(), d = s.dash; if (ui.dEdit) return pickScreens(); try { return SCREENS[d.area]?.(s, d) ?? []; } catch (e) { console.error('dashboard', e); return [grid(tile('Dashboard', el('p', { className: 'd-none', textContent: 'This screen could not be drawn. The rest of the panel still works.' })))]; } },
    /** Header, bar and the frame's classes, on every update and on every page. */
    chrome(frame, tab) {
      const s = get(), d = s.dash, on = !!d, top = document.getElementById('dash-top'), nav = document.getElementById('areas');
      frame.classList.toggle('glass', on); frame.classList.toggle('native', on && (s.panelGlass === 'regular' || s.panelGlass === 'clear')); frame.classList.toggle('clear', on && s.panelGlass === 'clear'); frame.classList.toggle('in-settings', on && tab !== 'home' && tab !== 'chat');
      frame.classList.toggle('on-day', on && tab === 'home' && d.area === 'home');
      if (on) { frame.dataset.area = tab === 'home' ? d.area : 'home'; } else { delete frame.dataset.area; delete frame.dataset.mood; }
      if (!top || !nav) return;
      top.hidden = nav.hidden = !on;
      if (!on) return;
      nav.hidden = frame.classList.contains('in-settings'); // Settings has its own list of pages, Home first
      frame.classList.toggle('railed', !nav.hidden); header(top, s, d, tab); frame.dataset.mood = orb.dataset.mood; if (!nav.hidden) areas(nav, s, d, tab);
    },
  };
};
