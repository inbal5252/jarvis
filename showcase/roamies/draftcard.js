// The draft card: before Jarvis sends an email or a text or adds a calendar event, the draft drops down from the top of the
// screen (under the notch capsule when it is out) as a clean card he can read and fix: a mail card with To, subject and
// message like Gmail's New Message, a calendar card, or a message bubble. Send is his yes to exactly what the card shows;
// × and Esc are no. It only ever answers the question it was opened for (host.js openAsk): nothing here sends by itself.
// Finished tasks (a timer, the weather, a note…) drop down the same way (sidecar dropcards.mjs): read-only, gone by itself.
// Every card is only as wide and as tall as what it holds.
// His fixes go back as edits by field number, and only fields the brain marked edit (approvalreview.mjs) can change.
// The overlay is click-through, so the host asks Roamie.draftHit(x, y) (and on Linux Roamie.draftRect()).
// API: Roamie.draftCard.open({ review, onAnswer(yes, edits) }) → { close(), focus(on), select() } | null
//      Roamie.dropCard.show(card) / .close(). Roamie.draftWidth(longestLinePx) → the card's width.
//      Roamie.draftLead(review) → the line above the card. Roamie.draftChips(text) → the addresses in a To line.
(() => {
  const R = window.Roamie;
  if (!R) return;
  const first = (s) => String(s ?? '').split(/[,;]/)[0].trim();
  const nameOf = (s) => {
    const t = first(s).replace(/\s*\(.*\)\s*$/, '');
    const m = /^([^@\s]+)@/.exec(t); if (!m) return t;
    const w = m[1].split(/[._-]+/)[0]; return w ? w[0].toUpperCase() + w.slice(1) : t;
  };
  const field = (review, label) => review?.fields?.find((f) => f.label === label);
  /** The sentence above the card, like "Here is the email to Jonah, take a look." */
  R.draftLead = (review) => {
    const to = field(review, 'To')?.text;
    if (review?.kind === 'email') return ['Here is the email', to ? ` to ${nameOf(to)}, take a look.` : ', take a look.'];
    if (review?.kind === 'message') return ['Here is your message', to ? ` to ${nameOf(to)}, take a look.` : ', take a look.'];
    if (review?.kind === 'calendar') return ['Here is the event', ', take a look before I add it.'];
    return ['Take a look', ' before I do it.'];
  };
  /** As wide as the longest line needs (plus the card's padding), never narrower than its buttons or wider than a mail. */
  R.draftWidth = (px) => Math.round(Math.min(480, Math.max(360, (Number(px) || 0) + 84)));
  R.draftChips = (text) => String(text ?? '').split(/[,;\n]/).map((x) => x.trim()).filter(Boolean).slice(0, 12);
  if (typeof document === 'undefined') return;

  const css = `
.dc { position: fixed; left: 50%; top: 44px; z-index: 40; width: min(480px, calc(100vw - 32px)); box-sizing: border-box; pointer-events: auto; cursor: default;
  font: 400 14px/1.45 var(--roam-mono); color: var(--roam-ink); background: rgba(8,10,13,.97); border: 1px solid rgba(255,255,255,.08);
  border-radius: 24px; padding: 14px 12px 12px; box-shadow: 0 18px 48px rgba(0,0,0,.45); transform-origin: 50% 0;
  transform: translate(-50%, -10px) scaleY(.96); opacity: 0; transition: transform .26s cubic-bezier(.2,.9,.25,1.15), opacity .18s ease; }
.dc.on { transform: translate(-50%, 0) scaleY(1); opacity: 1; }
.dc.off { transform: translate(-50%, -8px) scaleY(.97); opacity: 0; transition-duration: .16s; }
.dc [hidden] { display: none !important; }
.dc-lead { margin: 0 6px 12px; font-size: 15px; } .dc-lead span { color: var(--roam-muted); }
.dc-m { background: #202124; border-radius: 16px; overflow: hidden; }
.dc-h { display: flex; align-items: center; gap: 10px; padding: 10px 10px 10px 16px; background: #2b2c2f; font-weight: 500; }
.dc-h b { flex: 1; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dc-ic { width: 18px; height: 18px; flex: none; }
.dc-x, .dc-cp { all: unset; box-sizing: border-box; display: grid; place-items: center; width: 28px; height: 28px; border-radius: 50%; color: var(--roam-muted); cursor: pointer; flex: none; }
.dc-x { background: rgba(255,255,255,.08); } .dc-x:hover, .dc-cp:hover { color: var(--roam-ink); background: rgba(255,255,255,.12); }
.dc-x:focus-visible, .dc-cp:focus-visible, .dc-b:focus-visible { outline: 2px solid var(--roam-mint); outline-offset: 2px; }
.dc-r { display: flex; align-items: flex-start; gap: 10px; padding: 8px 10px 8px 16px; border-top: 1px solid rgba(255,255,255,.07); min-height: 28px; }
.dc-k { color: var(--roam-muted); flex: none; line-height: 28px; min-width: 24px; }
.dc-chips { flex: 1; display: flex; flex-wrap: wrap; gap: 6px; min-height: 28px; align-items: center; cursor: text; }
.dc-chip { display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px; border-radius: 999px; background: rgba(255,255,255,.09); font-size: 13px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dc-cc { color: var(--roam-muted); font-size: 13px; line-height: 28px; flex: none; }
.dc-in, .dc-tx { all: unset; box-sizing: border-box; flex: 1; min-width: 0; color: var(--roam-ink); line-height: 28px; white-space: pre-wrap; overflow-wrap: anywhere; }
.dc-tx { line-height: 1.55; padding: 4px 0; max-height: 44vh; overflow-y: auto; resize: none; display: block; width: 100%; }
.dc-in[readonly], .dc-tx[readonly] { cursor: default; }
.dc-in:focus, .dc-tx:focus { background: rgba(255,255,255,.03); border-radius: 6px; }
.dc-body { padding: 8px 10px 12px 16px; border-top: 1px solid rgba(255,255,255,.07); display: flex; gap: 8px; align-items: flex-start; }
.dc-bub { flex: 1; display: flex; justify-content: flex-end; }
.dc-bub .dc-tx { flex: none; width: 86%; min-height: 0; padding: 8px 14px; border-radius: 18px 18px 4px 18px; background: var(--bubble, #0a84ff); color: #fff; }
.dc-when { flex: 1; line-height: 28px; }
.dc-r .dc-tx { min-height: 28px; padding: 2px 0; }
.dc-f { display: flex; align-items: center; gap: 8px; margin-top: 12px; padding: 0 2px; }
.dc-hint { flex: 1; color: var(--roam-muted); font-size: 12px; white-space: nowrap; }
.dc-hint kbd { font: 500 11px var(--roam-mono); padding: 1px 6px; border-radius: 6px; background: rgba(255,255,255,.1); color: var(--roam-ink); }
.dc-b { all: unset; box-sizing: border-box; height: 36px; padding: 0 16px; border-radius: 999px; cursor: pointer; font-weight: 500; flex: none; white-space: nowrap; display: inline-flex; align-items: center; gap: 6px; }
.dc-no { color: var(--roam-ink); background: rgba(255,255,255,.08); } .dc-no:hover { background: rgba(255,255,255,.14); }
.dc-go { background: #a8c7fa; color: #062e6f; } .dc-go:hover { background: #c2d7fb; }
.dc-go.wa { background: #25d366; color: #04260f; } .dc-go.im { background: #0a84ff; color: #fff; } .dc-go.cal { background: var(--roam-mint); color: #04201e; }
.dc-info { width: max-content; min-width: 230px; max-width: min(380px, calc(100vw - 32px)); }
.dc-info .dc-lead { margin-bottom: 10px; }
.dc-info .dc-r { padding-top: 4px; padding-bottom: 4px; }
.dc-big { padding: 10px 16px 6px; font-size: 40px; line-height: 1.1; font-weight: 500; font-variant-numeric: tabular-nums; }
.dc-v { flex: 1; line-height: 28px; overflow-wrap: anywhere; min-width: 0; }
.dc-text { padding: 10px 16px 12px; border-top: 1px solid rgba(255,255,255,.07); white-space: pre-wrap; overflow-wrap: anywhere; max-height: 30vh; overflow-y: auto; }
.dc-ok { position: absolute; right: 18px; top: 14px; font-size: 12px; color: var(--roam-mint); opacity: 0; transition: opacity .2s; } .dc-ok.on { opacity: 1; }
@media (prefers-reduced-motion: reduce) { .dc, .dc.on, .dc.off { transition: none; transform: translate(-50%, 0); } }`;
  const style = document.createElement('style'); style.textContent = css; document.head.append(style);

  const SVG = 'http://www.w3.org/2000/svg';
  const svg = (paths, view = '0 0 24 24') => { const s = document.createElementNS(SVG, 'svg'); s.setAttribute('viewBox', view); s.setAttribute('class', 'dc-ic'); s.setAttribute('aria-hidden', 'true'); for (const [d, fill, stroke] of paths) { const p = document.createElementNS(SVG, 'path'); p.setAttribute('d', d); p.setAttribute('fill', fill ?? 'none'); if (stroke) { p.setAttribute('stroke', stroke); p.setAttribute('stroke-width', '2'); p.setAttribute('stroke-linecap', 'round'); p.setAttribute('stroke-linejoin', 'round'); } s.append(p); } return s; };
  const ICON = {
    gmail: () => svg([['M3 7v11a1 1 0 001 1h3V10l5 3.8L17 10v9h3a1 1 0 001-1V7l-2-1.5L12 11 5 5.5z', '#fff'], ['M3 7l4 3V19H4a1 1 0 01-1-1z', '#4285f4'], ['M17 10l4-3v11a1 1 0 01-1 1h-3z', '#34a853'], ['M7 10V5.9L12 9.7l5-3.8V10l-5 3.8z', '#ea4335'], ['M3 7a2 2 0 013.2-1.6L7 6v4L3 7z', '#c5221f'], ['M21 7a2 2 0 00-3.2-1.6L17 6v4l4-3z', '#fbbc04']]),
    mail: () => svg([['M4 6h16v12H4z', null, 'currentColor'], ['M4 7l8 6 8-6', null, 'currentColor']]),
    cal: () => svg([['M5 5h14a1 1 0 011 1v13a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1z', null, '#67d3cd'], ['M4 10h16M8 3v4M16 3v4', null, '#67d3cd']]),
    timer: () => svg([['M12 8v5l3 2M9 3h6M12 5a8 8 0 110 16 8 8 0 010-16z', null, '#ffb86b']]),
    weather: () => svg([['M12 8a4 4 0 110 8 4 4 0 010-8zM12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4', null, '#ffd666']]),
    note: () => svg([['M6 4h12v16H6zM9 9h6M9 13h6M9 17h3', null, '#ffd666']]),
    scheduled: () => svg([['M12 4a5 5 0 015 5v4l2 3H5l2-3V9a5 5 0 015-5zM10 19h4', null, '#67d3cd']]),
    focus: () => svg([['M12 4a8 8 0 110 16 8 8 0 010-16zM12 9a3 3 0 110 6 3 3 0 010-6z', null, '#b59cff']]),
    file: () => svg([['M7 3h7l4 4v14H7zM14 3v4h4', null, '#a8c7fa']]),
    contact: () => svg([['M12 5a3.5 3.5 0 110 7 3.5 3.5 0 010-7zM5 20c1-4 4-5 7-5s6 1 7 5', null, '#67d3cd']]),
    msg: (c) => svg([['M4 12a8 7 0 118 7l-5 2 1-3.5A7 7 0 014 12z', c]]),
    x: () => svg([['M7 7l10 10M17 7L7 17', null, 'currentColor']]),
    copy: () => svg([['M9 9h10v10H9z', null, 'currentColor'], ['M5 15V5h10', null, 'currentColor']]),
  };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const copyText = async (t) => { try { await navigator.clipboard.writeText(t); return true; } catch { const a = el('textarea'); a.value = t; a.style.cssText = 'position:fixed;opacity:0'; document.body.append(a); a.select(); let ok = false; try { ok = document.execCommand('copy'); } catch {} a.remove(); return ok; } };
  const grow = (ta) => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight + 2, innerHeight * 0.44) + 'px'; };

  let card = null, place = null, info = null, infoOff = null;
  let ruler = null;
  const widest = (texts, font) => { ruler ??= document.createElement('canvas').getContext('2d'); if (!ruler) return 480; ruler.font = font; return Math.max(0, ...texts.flatMap((t) => String(t ?? '').split('\n')).map((l) => ruler.measureText(l).width)); };
  const topOf = () => { const n = R.notchRect?.(), top = n ? n[1] + n[3] + 10 : (R.safe?.top ?? 0) + 36; return Math.round(Math.min(Math.max(8, top), innerHeight * 0.4)) + 'px'; };
  const rect = () => { const c = card ?? info; if (!c) return null; const b = c.getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; };
  R.draftRect = rect;
  R.draftHit = (x, y) => { const r = rect(); return !!r && x >= r[0] - 4 && x <= r[0] + r[2] + 4 && y >= r[1] - 4 && y <= r[1] + r[3] + 4; };
  const sit = () => { if (card) card.style.top = topOf(); };

  // A finished task: read-only, one at a time, gone after a while (it waits while the pointer or the keys are on it).
  function closeInfo(now = false) {
    clearInterval(infoOff); infoOff = null;
    const c = info; info = null; if (!c) return;
    if (now) return c.remove();
    c.classList.remove('on'); c.classList.add('off'); setTimeout(() => c.remove(), 200);
  }
  function show(d) {
    if (!d || !ICON[d.type] || typeof d.head !== 'string' || card) return null; // a question on screen comes first
    closeInfo(true);
    const box = el('section', 'dc dc-info'); box.setAttribute('role', 'status'); box.setAttribute('aria-label', d.head);
    if (Array.isArray(d.lead)) { const L = el('p', 'dc-lead', d.lead[0]); L.append(el('span', '', d.lead[1])); box.append(L); }
    const m = el('div', 'dc-m'), head = el('div', 'dc-h'), ok = el('span', 'dc-ok', 'Copied');
    const x = el('button', 'dc-x'); x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.append(ICON.x()); x.onclick = () => closeInfo();
    head.append(ICON[d.type](), el('b', '', d.head)); m.append(head); box.append(ok);
    const copyBtn = (text) => { const b = el('button', 'dc-cp'); b.type = 'button'; b.setAttribute('aria-label', 'Copy'); b.append(ICON.copy()); b.onclick = async () => { if (await copyText(text)) { ok.classList.add('on'); setTimeout(() => ok.classList.remove('on'), 1200); } }; return b; };
    let clock = null;
    const left = () => { const s = Math.max(0, Math.ceil((d.until - Date.now()) / 1000)), h = Math.floor(s / 3600), mm = Math.floor(s / 60) % 60, two = (n) => String(n).padStart(2, '0'); return h ? `${h}:${two(mm)}:${two(s % 60)}` : `${mm}:${two(s % 60)}`; };
    if (d.until || d.big) { clock = el('div', 'dc-big', d.until ? left() : d.big); m.append(clock); }
    for (const r of d.rows ?? []) { const row = el('div', 'dc-r'); if (r.k) row.append(el('span', 'dc-k', r.k)); const v = el('span', 'dc-v', r.v); v.dir = 'auto'; row.append(v); if (r.copy) row.append(copyBtn(r.v)); m.append(row); }
    if (d.body) { const t = el('div', 'dc-text', d.body); t.dir = 'auto'; m.append(t); }
    if (d.copy) head.append(copyBtn(d.copy));
    head.append(x);
    box.append(m); box.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeInfo(); });
    document.body.append(box); info = box; box.style.top = topOf();
    let age = 0;
    infoOff = setInterval(() => { if (d.until && clock) clock.textContent = left(); box.style.top = topOf(); if (!box.matches(':hover, :focus-within')) age += 500; if (age >= (d.body ? 14000 : 9000)) closeInfo(); }, 500);
    requestAnimationFrame(() => box.classList.add('on'));
    return box;
  }
  R.dropCard = { show, close: () => closeInfo(), get isOpen() { return !!info; } };

  function open({ review, voice = false, onAnswer }) {
    if (!review || !Array.isArray(review.fields) || !['email', 'message', 'calendar'].includes(review.kind)) return null;
    close(true); closeInfo(true);
    const kind = review.kind, app = review.app ?? (kind === 'email' ? 'Gmail' : kind === 'calendar' ? 'Calendar' : 'Messages');
    const inputs = new Map(); // field number → the element holding its words now
    const idx = (label) => review.fields.findIndex((f) => f.label === label);
    const box = el('section', 'dc'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', review.title ?? 'Review before sending');
    const [lead, rest] = R.draftLead(review), L = el('p', 'dc-lead', lead); L.append(el('span', '', rest)); box.append(L);
    const m = el('div', 'dc-m'), head = el('div', 'dc-h');
    head.append(kind === 'email' ? (app === 'Gmail' ? ICON.gmail() : ICON.mail()) : kind === 'calendar' ? ICON.cal() : ICON.msg(app === 'WhatsApp' ? '#25d366' : '#0a84ff'));
    head.append(el('b', '', kind === 'email' ? 'New Message' : kind === 'calendar' ? 'New event' : app));
    const x = el('button', 'dc-x'); x.type = 'button'; x.setAttribute('aria-label', 'Don\u2019t send'); x.append(ICON.x()); x.onclick = () => answer(false); head.append(x); m.append(head);
    const ok = el('span', 'dc-ok', 'Copied'); box.append(ok);
    const copyBtn = (get) => { const b = el('button', 'dc-cp'); b.type = 'button'; b.setAttribute('aria-label', 'Copy'); b.append(ICON.copy()); b.onclick = async () => { if (await copyText(get())) { ok.classList.add('on'); setTimeout(() => ok.classList.remove('on'), 1200); } }; return b; };
    const fit = () => { box.style.width = `min(${R.draftWidth(widest([...inputs.values()].map((t) => t.value), `14px ${getComputedStyle(box).fontFamily}`))}px, calc(100vw - 32px))`; };
    const line = (i, { multi = false, label = null, copy = false, holder = null } = {}) => {
      const f = review.fields[i]; if (!f) return null;
      const t = el(multi ? 'textarea' : 'input', multi ? 'dc-tx' : 'dc-in'); t.value = f.text; t.dir = 'auto'; t.spellcheck = true;
      if (!f.edit) t.readOnly = true;
      t.setAttribute('aria-label', label ?? f.label); if (multi) { t.rows = 1; t.addEventListener('input', () => { fit(); grow(t); }); }
      inputs.set(i, t);
      const row = holder ?? el('div', multi && !label ? 'dc-body' : 'dc-r'); if (label && !holder) row.append(el('span', 'dc-k', label)); row.append(t); if (copy) row.append(copyBtn(() => t.value)); return row;
    };
    const chipsRow = (i, label, extra = []) => {
      const f = review.fields[i]; if (!f) return null;
      const row = el('div', 'dc-r'), chips = el('div', 'dc-chips'), t = el('input', 'dc-in'); t.value = f.text; t.dir = 'auto'; t.hidden = true; t.setAttribute('aria-label', label === 'To' ? 'To' : label); if (!f.edit) t.readOnly = true;
      const paint = () => { chips.replaceChildren(...R.draftChips(t.value).map((a) => el('span', 'dc-chip', a))); };
      paint(); inputs.set(i, t);
      if (f.edit) { chips.tabIndex = 0; chips.setAttribute('role', 'button'); chips.setAttribute('aria-label', `${label}: ${t.value}. Press to change`); const edit = () => { chips.hidden = true; t.hidden = false; t.focus(); t.select(); }; chips.onclick = edit; chips.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); edit(); } }; t.onblur = () => { t.hidden = true; chips.hidden = false; paint(); }; }
      row.append(el('span', 'dc-k', label), chips, t, ...extra); return row;
    };
    if (kind === 'email') {
      const cc = ['Cc', 'Bcc'].filter((k) => idx(k) < 0).map((k) => el('span', 'dc-cc', k));
      m.append(...[chipsRow(idx('To'), 'To', cc), idx('Cc') >= 0 ? chipsRow(idx('Cc'), 'Cc') : null, idx('Bcc') >= 0 ? chipsRow(idx('Bcc'), 'Bcc') : null].filter(Boolean));
      if (idx('Subject') >= 0) m.append(line(idx('Subject'), { copy: true }));
      if (idx('Message') >= 0) m.append(line(idx('Message'), { multi: true, copy: true }));
      if (idx('Original message') >= 0) { const r = el('div', 'dc-r'); r.append(el('span', 'dc-k', 'Reply'), el('span', 'dc-when', 'To the earlier mail in this conversation')); m.append(r); }
    } else if (kind === 'message') {
      m.append(chipsRow(idx('To'), 'To'));
      const body = el('div', 'dc-body'), bub = el('div', 'dc-bub'); if (app === 'WhatsApp') bub.style.setProperty('--bubble', '#005c4b');
      line(idx('Message'), { multi: true, label: 'Message', holder: bub }); body.append(bub, copyBtn(() => inputs.get(idx('Message'))?.value ?? '')); m.append(body);
    } else {
      if (idx('Title') >= 0) m.append(line(idx('Title'), { label: 'Title' }));
      const s = field(review, 'Starts')?.text, e = field(review, 'Ends')?.text;
      if (s) { const r = el('div', 'dc-r'); r.append(el('span', 'dc-k', 'When'), el('span', 'dc-when', whenText(s, e, field(review, 'Time zone')?.text))); m.append(r); }
      if (idx('Guests') >= 0) m.append(chipsRow(idx('Guests'), 'Guests'));
      if (idx('Description') >= 0) m.append(line(idx('Description'), { multi: true, label: 'Notes' }));
    }
    box.append(m);
    const foot = el('div', 'dc-f'), hint = el('span', 'dc-hint');
    hint.append(voice ? 'Say \u201cyes\u201d or press ' : 'Press ', el('kbd', '', '\u2318 Return'));
    const no = el('button', 'dc-b dc-no', 'Cancel'), go = el('button', 'dc-b dc-go' + (kind === 'calendar' ? ' cal' : app === 'WhatsApp' ? ' wa' : kind === 'message' ? ' im' : ''), kind === 'calendar' ? 'Add to calendar' : 'Send');
    no.type = go.type = 'button'; no.onclick = () => answer(false); go.onclick = () => answer(true);
    foot.append(hint, no, go); box.append(foot);
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); answer(false); }
      else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); answer(true); }
    });
    let done = false;
    function answer(yes) {
      if (done) return; done = true;
      const edits = [];
      if (yes) for (const [i, t] of inputs) { const f = review.fields[i]; if (f?.edit && t.value !== f.text) edits.push({ i, text: t.value }); }
      if (card === box) close(); onAnswer?.(yes, edits);
    }
    document.body.append(box); card = box; sit(); place = setInterval(sit, 250);
    fit(); for (const t of box.querySelectorAll('textarea')) grow(t);
    requestAnimationFrame(() => box.classList.add('on'));
    return {
      close: () => { done = true; if (card === box) close(); },
      focus: (on) => { if (on === false) return; (box.querySelector('textarea:not([readonly])') ?? go).focus({ preventScroll: true }); },
      select() {},
      set() {},
    };
  }
  function whenText(s, e, tz) {
    const d = (v) => { const t = Date.parse(v); return Number.isFinite(t) ? new Date(t) : null; }, a = d(s), b = d(e);
    if (!a) return [s, e].filter(Boolean).join(' \u2013 ') + (tz ? ` (${tz})` : '');
    const day = a.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }), hm = (x) => x.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    return `${day}, ${hm(a)}${b ? ' \u2013 ' + hm(b) : ''}`;
  }
  function close(now = false) {
    clearInterval(place); place = null;
    const c = card; card = null; if (!c) return;
    if (now) return c.remove();
    c.classList.remove('on'); c.classList.add('off'); setTimeout(() => c.remove(), 200);
  }
  R.draftCard = { open, close: () => close(), get isOpen() { return !!card; } };
})();
