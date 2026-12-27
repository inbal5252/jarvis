// Hand mode: the camera fills the window like a mirror, Jarvis's screens float over it as cards, and his hands do what a mouse would.
// Every card is this same panel page in a frame (index.html?card=area:life), so each button, switch and list in Jarvis works here without being
// built twice. This file only moves cards and turns a pinch into a press. The points come from MediaPipe Hands, which runs on this Mac:
// no picture leaves this page (Jarvis sees through the camera only with "Jarvis sees", the same switch as always).
// Pinch: press, or grab and move. Two pinches on a card: bigger or smaller. Open hand held still: talk. Fist held still: stop.
// Rules: "Allow" and anything like it needs a pinch held for a second, never a quick one. The mouse works the whole time.
(() => {
  'use strict';
  const M = window.HandMath, $ = (s, r = document) => r.querySelector(s);
  const LIMIT = 4, HOLD_TALK = 1100, HOLD_STOP = 700, HOLD_OK = 1000, TAP = 14, LIB = new URL('../vendor/hands/', document.baseURI).href;
  const PRESS = 'button, a[href], input, select, textarea, summary, [role=button], [role=tab], [role=radio], [role=switch], label[for]';
  const EXTRA = [['chat', 'Chat', 'chat'], ['memory', 'Memory', 'brain'], ['abilities', 'Abilities', 'studio'], ['activity', 'Activity', 'timer'], ['model', 'Model', 'gear'], ['appearance', 'Appearance', 'edit'], ['speaking', 'Speaking', 'note'], ['listening', 'Listening', 'bell'], ['shortcuts', 'Shortcuts', 'command'], ['general', 'General', 'gear'], ['about', 'About', 'alert'], ['whatsnew', 'What’s new', 'sun']];
  // Buttons that let something happen which can't be taken back: by hand they need a held pinch too, wherever they stand.
  const HEAVY = /^(?:confirm|allow|approve|yes\b|send|pay|buy|order|post|publish|delete|remove|erase|forget|install|quit|sign out|unpair)/i;
  const label = (n) => (n?.getAttribute('aria-label') ?? n?.textContent ?? '').trim();
  // The deck: things he would otherwise say. Sent as his own words, so every rule about asking first stays the same.
  const DECK = [['Brief me', 'Give me my briefing', 'sun'], ['Plan my day', 'Plan my day', 'calendar'], ['What’s on my screen?', 'What is on my screen?', 'recall'], ['What am I holding?', 'Look through the camera: what am I holding?', 'content'],
    ['Play or pause', 'Pause or play the music', 'note'], ['Next song', 'Next song', 'next'], ['Check my mail', 'Any important new mail?', 'mail'], ['Next meeting', 'What is next on my calendar?', 'timer'],
    ['Focus 25 min', 'Start a 25 minute focus session', 'focus'], ['Tidy apps', 'Close all the apps that aren’t in my Dock', 'broom'], ['Where was I?', 'Where was I?', 'refresh'], ['Check this Mac', 'Run Sentinel protocol', 'alert']];

  const el = (tag, cls = '', text = null, props = {}) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; for (const [k, v] of Object.entries(props)) { if (k.startsWith('aria-') || k === 'role') n.setAttribute(k, v); else n[k] = v; } return n; };
  let api = null, on = false, stage = null, state = null, cards = [], top = 1, hands = null, seen = [], raf = 0, stream = null, tracker = null, busy = false, lastSeen = 0, lastRun = 0, grabs = new Map(), asks = new Map(), seq = 1e6, toastT = 0, wantStart = 0, ready = false;

  // ---------- what is saved: which cards were open and where, in this window only ----------
  const keep = () => { try { localStorage.setItem('jarvis-hand-cards', JSON.stringify(cards.map((c) => ({ id: c.id, x: c.x / innerWidth, y: c.y / innerHeight, w: c.w / innerWidth, h: c.h / innerHeight })))); } catch { /* next time it starts with Home */ } };
  const kept = () => { try { return JSON.parse(localStorage.getItem('jarvis-hand-cards') ?? '[]').filter((c) => title(c.id) && [c.x, c.y, c.w, c.h].every(Number.isFinite)).slice(0, LIMIT); } catch { return []; } };
  const title = (id) => id === 'deck' ? 'Quick actions' : id === 'all' ? 'Everything' : id === 'help' ? 'Your hands' : id.startsWith('area:') ? api.areas().find(([a]) => a === id.slice(5))?.[1] : EXTRA.find(([t]) => t === id.slice(4))?.[1];

  // ---------- building ----------
  function build() {
    stage = el('div', 'hands', null, { id: 'hands' });
    stage.append(el('video', 'h-video', null, { muted: true, playsInline: true, autoplay: true }), el('div', 'h-shade'), el('canvas', 'h-lines'), el('div', 'h-cards'));
    const hud = el('div', 'h-hud'); hud.append(el('span', 'd-orb', null, { 'aria-hidden': 'true' }), el('div', 'h-say')); hud.lastChild.append(el('b', 'h-time'), el('span', 'h-status', '', { role: 'status' })); stage.append(hud);
    const out = el('button', 'h-round h-exit', null, { type: 'button', 'aria-label': 'Leave hand mode' }); out.append(api.icon('close')); out.addEventListener('click', () => leave()); stage.append(out);
    stage.append(el('div', 'h-ask', null, { hidden: true }), el('nav', 'h-dock', null, { 'aria-label': 'Hand mode' }), el('p', 'h-toast', '', { role: 'status', hidden: true }), el('div', 'h-ring'), el('div', 'h-pick', null, { hidden: true }));
    document.body.append(stage); dock();
  }
  const tile = (icon, text, press, cls = '') => { const b = el('button', `h-tile ${cls}`.trim(), null, { type: 'button', 'aria-label': text }); b.append(api.icon(icon), el('span', '', text)); b.addEventListener('click', press); return b; };
  function dock() {
    const line = state?.openLine?.on, cam = !!state?.camera, open = (id) => cards.some((c) => c.id === id);
    const one = (icon, text, press, { lit = false, id } = {}) => { const b = tile(icon, text, press, lit || (id && open(id)) ? 'on' : ''); if (lit != null && id == null) b.setAttribute('aria-pressed', String(!!lit)); return b; };
    const sig = JSON.stringify([line, cam, cards.map((c) => c.id), api.areas().map(([a]) => a)]); const host = $('.h-dock', stage); if (host.dataset.sig === sig) return; host.dataset.sig = sig;
    host.replaceChildren(...api.areas().map(([a, name]) => one(a, name, () => toggle(`area:${a}`), { id: `area:${a}` })), el('i', 'h-gap'), one('chat', 'Chat', () => toggle('tab:chat'), { id: 'tab:chat' }), one('next', 'Quick', () => toggle('deck'), { id: 'deck' }), one('folder', 'All', () => toggle('all'), { id: 'all' }), el('i', 'h-gap'),
      one('bell', line ? 'Listening' : 'Talk', () => talk(), { lit: line }), one('recall', cam ? 'He sees' : 'Jarvis sees', () => api.act('camera'), { lit: cam }), one('edit', 'Help', () => toggle('help'), { id: 'help' }));
  }

  // ---------- cards ----------
  const place = (c) => { c.x = Math.min(innerWidth - 80, Math.max(80 - c.w, c.x)); c.y = Math.min(innerHeight - 60, Math.max(8, c.y)); c.box.style.width = `${c.w}px`; c.box.style.height = `${c.h}px`; c.box.style.transform = `translate3d(${c.x}px, ${c.y}px, 0)`; };
  const raise = (c) => { c.box.style.zIndex = ++top; };
  const toggle = (id) => { const c = cards.find((x) => x.id === id); if (c) shut(c); else open(id); };
  function open(id, at = null) {
    const was = cards.find((c) => c.id === id); if (was) { raise(was); was.box.classList.remove('wink'); void was.box.offsetWidth; was.box.classList.add('wink'); return was; }
    if (!title(id)) return null;
    while (cards.length >= LIMIT) shut([...cards].sort((a, b) => a.box.style.zIndex - b.box.style.zIndex)[0], false); // few at a time: each is a whole page, and his Mac has 8 GB
    const small = ['deck', 'help', 'all'].includes(id), w = Math.min(small ? 460 : 560, innerWidth * 0.46), h = Math.min(id === 'help' ? 560 : small ? 440 : 520, innerHeight * (id === 'help' ? 0.74 : 0.66)), spots = [[40, 88], [innerWidth - w - 40, 88], [(innerWidth - w) / 2, 104], [(innerWidth - w) / 2 + 48, 152]];
    const [x0, y0] = spots.find(([x, y]) => !cards.some((o) => Math.abs(o.x - x) < 120 && Math.abs(o.y - y) < 40)) ?? spots[3]; // the first free place: left, right, middle
    const c = { id, w, h, x: x0, y: y0, ...(at ?? {}) };
    c.box = el('section', 'h-card', null, { 'aria-label': title(id) }); const bar = el('header', 'h-bar'), x = el('button', 'h-round', null, { type: 'button', 'aria-label': `Close ${title(id)}` });
    x.append(api.icon('close')); x.addEventListener('click', () => shut(c)); bar.append(el('b', '', title(id)), x); c.box.append(bar);
    if (id === 'deck' || id === 'all') {
      const g = el('div', 'h-body h-grid');
      g.append(...(id === 'deck' ? DECK.map(([t, say, ic]) => tile(ic, t, () => ask(say))) : EXTRA.map(([t, name, ic]) => tile(ic, name, () => open(`tab:${t}`)))));
      if (id === 'deck') g.append(volume()); c.box.append(g);
    } else if (id === 'help') c.box.append(help());
    else { c.frame = el('iframe', 'h-frame', null, { title: title(id), src: `index.html?card=${encodeURIComponent(id)}` }); c.box.append(c.frame); }
    bar.addEventListener('pointerdown', (e) => { if (e.button || e.target.closest('button')) return; raise(c); const o = { x: e.clientX - c.x, y: e.clientY - c.y }; bar.setPointerCapture(e.pointerId); const mv = (m) => { c.x = m.clientX - o.x; c.y = m.clientY - o.y; place(c); }; bar.addEventListener('pointermove', mv); bar.addEventListener('pointerup', () => { bar.removeEventListener('pointermove', mv); keep(); }, { once: true }); });
    $('.h-cards', stage).append(c.box); cards.push(c); raise(c); place(c); changed(); return c;
  }
  function shut(c, animate = true, by = null) {
    if (!cards.includes(c)) return; cards = cards.filter((x) => x !== c); for (const [id, g] of grabs) if (g.card === c) grabs.delete(id);
    if (by) { c.box.style.transition = 'transform 260ms ease-in, opacity 260ms'; c.box.style.transform = `translate3d(${c.x + by.vx * 0.3}px, ${c.y + by.vy * 0.3}px, 0) scale(.7)`; }
    c.box.classList.add('gone'); setTimeout(() => { if (c.frame) c.frame.src = 'about:blank'; c.box.remove(); }, animate ? 260 : 0); changed();
  }
  const changed = () => { keep(); dock(); api.send({ type: 'dash', do: 'hands', on: true, areas: cards.filter((c) => c.id.startsWith('area:')).map((c) => c.id.slice(5)) }); };
  function volume() {
    const l = el('label', 'h-slide'), i = el('input', '', null, { type: 'range', min: 0, max: 100, step: 5, value: state?.volume ?? 100 }); l.append(el('span', '', 'Jarvis’s voice'), i); i.setAttribute('aria-label', 'Jarvis’s voice, how loud');
    i.addEventListener('change', () => api.act(`volume:${i.value}`)); return l;
  }
  const help = () => { const u = el('ul', 'h-body h-help'); for (const [a, b] of [['Pinch', 'Thumb and index together, then open: press a button.'], ['Pinch and move', 'On a card’s top bar: move the card. Inside a card: scroll.'], ['Pinch with both hands', 'On one card: make it bigger or smaller.'], ['Throw', 'Move a card fast and let go: it closes.'], ['Open hand, held still', 'Beside the cards: talk to Jarvis. Again: stop the conversation.'], ['Fist, held still', 'Stop whatever Jarvis is doing or saying.'], ['Allow, Send, Delete', 'Pinch and keep holding until the ring is full.'], ['Mouse and keyboard', 'Both keep working. Esc leaves hand mode.']]) { const li = el('li'); li.append(el('b', '', a), el('span', '', b)); u.append(li); } return u; };

  // ---------- Jarvis ----------
  const toast = (t, bad = false) => { const n = $('.h-toast', stage); if (!n || !t) return; n.textContent = t; n.classList.toggle('bad', bad); n.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { n.hidden = true; }, bad ? 7000 : 3500); };
  const talk = () => { api.act('openline'); toast(state?.openLine?.on ? 'Conversation ended' : 'I’m listening'); };
  const ask = (text) => { const id = ++seq; asks.set(id, { card: null }); api.send({ type: 'panel_ask', id, text }); toast(`“${text}”`); };
  const mine = (c) => { const s = state; if (!s) return null; const a = c.id.startsWith('area:') ? c.id.slice(5) : null; return { ...s, tab: null, mtab: null, hands: false, dash: s.dash ? { ...s.dash, ...(a ? s.dash.screens?.[a] ?? {} : {}), area: a ?? 'home', full: true } : s.dash }; };
  const tell = (c, m) => { try { c.frame?.contentWindow?.__panel?.(m); } catch { /* it is still loading: it asks for its state when it is up */ } };
  /** A card's page speaks to Jarvis through here. */
  function relay(msg, id) {
    const c = cards.find((x) => x.id === id); if (!on || !msg) return null;
    if (msg.type === 'panel_open') { if (c && state) setTimeout(() => tell(c, { kind: 'state', state: mine(c) }), 0); return null; }
    if (msg.type === 'dash' && msg.do === 'area') { if (`area:${msg.area}` !== id) open(`area:${msg.area}`); return null; }
    if (msg.type === 'dash' && ['size', 'hands'].includes(msg.do)) return null;
    if (msg.type === 'panel_ask') { const n = ++seq; asks.set(n, { card: id, id: msg.id }); return api.send({ ...msg, id: n }); }
    return api.send(msg);
  }
  /** Everything the sidecar tells the panel comes by here too. */
  function receive(m) {
    if (m.kind === 'state') { state = m.state; if (m.state.hands && !on) enter(); else if (m.state.hands === false && on && Date.now() - wantStart > 1500) leave(false); if (!on) return; dock(); paintAsk(); hud(); for (const c of cards) tell(c, { kind: 'state', state: mine(c) }); return; }
    if (!on) return;
    if (m.kind === 'note') toast(m.text, m.bad);
    else if (m.kind === 'asked') { const a = asks.get(m.id); asks.delete(m.id); if (a?.card) { const c = cards.find((x) => x.id === a.card); if (c) tell(c, { ...m, id: a.id }); } else if (a && m.error) toast(m.error, true); }
    else if (m.kind === 'copied') for (const c of cards) tell(c, m);
    else if (m.kind === 'close') leave(false);
  }
  function hud() {
    if (!stage) return; const t = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }), w = state?.dash?.weather, n = $('.h-time', stage), s = $('.h-status', stage), ix = state?.interaction?.state;
    n.textContent = `${t}${w?.now != null ? `  ·  ${w.now}°` : ''}`; const text = !ready ? 'Getting your camera ready…' : state?.status?.text ?? ''; if (s.textContent !== text) s.textContent = text;
    $('.d-orb', stage).dataset.mood = stage.dataset.mood = ix === 'listening' || state?.openLine?.on ? 'listening' : ix === 'speaking' ? 'speaking' : state?.busy ? 'busy' : 'idle';
  }
  /** A question of his ("Allow?"), pressed here with a held pinch. The first choice is the yes. */
  function paintAsk() {
    const host = $('.h-ask', stage), q = state?.asks?.[0]; if (host.dataset.id === (q?.id ?? '')) return; host.dataset.id = q?.id ?? ''; host.hidden = !q; if (!q) return host.replaceChildren();
    const row = el('div', 'h-row'); q.choices.forEach((c, i) => { const b = el('button', `h-choice${i ? '' : ' hold'}`, null, { type: 'button' }); b.append(el('i', 'h-fill'), el('span', '', c)); if (!i) b.dataset.hold = '1'; b.addEventListener('click', () => { host.hidden = true; api.send({ type: 'panel_choose', id: q.id, value: c }); }); row.append(b); });
    host.replaceChildren(el('b', '', 'Jarvis needs your OK'), el('p', '', q.text, { dir: 'auto' }), row, el('small', '', 'By hand: pinch the first button and keep holding for a second.'));
  }

  // ---------- pressing: what is under a point, in this page or inside a card's page ----------
  const press = (n) => { const b = n?.closest?.(PRESS); return b && !b.disabled && b.getAttribute('aria-disabled') !== 'true' ? b : null; };
  function under(x, y) {
    let n = document.elementFromPoint(x, y), card = cards.find((c) => c.box.contains(n)) ?? null, doc = document, ox = 0, oy = 0;
    if (card?.frame && n === card.frame) { try { doc = card.frame.contentDocument; const r = card.frame.getBoundingClientRect(); ox = r.left; oy = r.top; n = doc.elementFromPoint(x - ox, y - oy); } catch { n = null; } }
    let hit = press(n);
    if (!hit && n) { // a near miss still counts, within the same card (or the dock)
      const root = doc !== document ? doc : n.closest?.('.h-card, .h-dock, .h-ask, .h-pick') ?? null;
      if (root) { const list = [...root.querySelectorAll(PRESS)].filter((b) => press(b)).map((b) => { const r = b.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, node: b }; }).filter((r) => r.r > r.l && r.b > r.t && r.b > 0);
        const best = M.nearest(list, x - ox, y - oy, 26)?.node; if (best) { const r = best.getBoundingClientRect(), v = doc.elementFromPoint(Math.min(r.right - 1, Math.max(r.left + 1, x - ox)), Math.min(r.bottom - 1, Math.max(r.top + 1, y - oy))); if (v && (best.contains(v) || v.contains(best))) hit = best; } } // not one hidden under something else
    }
    const r = hit?.getBoundingClientRect();
    return { card, node: n, hit, doc, ox, oy, bar: !!n?.closest?.('.h-bar'), rect: r ? { x: r.left + ox, y: r.top + oy, w: r.width, h: r.height } : null };
  }
  const slide = (g, x) => { const i = g.hit, r = i.getBoundingClientRect(), min = Number(i.min || 0), max = Number(i.max || 100), step = Number(i.step) || 1, k = Math.min(1, Math.max(0, (x - g.ox - r.left) / Math.max(1, r.width))); const v = String(Math.round((min + k * (max - min)) / step) * step); if (i.value !== v) { i.value = v; i.dispatchEvent(new (i.ownerDocument.defaultView.Event)('input', { bubbles: true })); } };
  const fire = (n, type) => n.dispatchEvent(new (n.ownerDocument.defaultView.Event)(type, { bubbles: true }));
  function push(u) {
    let n = u.hit; if (n && !n.isConnected) { const again = under(u.at.x, u.at.y).hit; n = again && label(again) === u.label ? again : null; } if (!n) return; // the page was redrawn while he pinched: only the same button counts
    if (n.tagName === 'SELECT') return choose(n);
    if (n.tagName === 'TEXTAREA' || (n.tagName === 'INPUT' && !/^(?:checkbox|radio|button|submit|range)$/.test(n.type))) { u.card?.frame?.contentWindow?.focus(); n.focus(); toast('Type it, or hold an open hand and say it'); return; }
    const W = n.ownerDocument.defaultView; n.dispatchEvent(new W.PointerEvent('pointerdown', { bubbles: true, cancelable: true })); n.click();
  }
  /** A list the Mac would open itself (a <select>) can't be pressed by hand, so its choices are shown as big buttons. */
  function choose(sel) {
    const p = $('.h-pick', stage), end = () => { p.hidden = true; p.replaceChildren(); };
    p.replaceChildren(...[...sel.options].filter((o) => !o.disabled).slice(0, 40).map((o) => { const b = el('button', o.selected ? 'on' : '', o.textContent, { type: 'button' }); b.addEventListener('click', () => { end(); sel.value = o.value; fire(sel, 'change'); }); return b; }), (() => { const b = el('button', 'quiet', 'Cancel', { type: 'button' }); b.addEventListener('click', end); return b; })()); p.hidden = false;
  }
  const scroller = (n) => { for (let x = n; x && x.nodeType === 1; x = x.parentElement) { if (x.scrollHeight > x.clientHeight + 4 && /auto|scroll/.test(x.ownerDocument.defaultView.getComputedStyle(x).overflowY)) return x; } return null; };

  // ---------- hands ----------
  function begin(h, now) {
    const at = hands.aim(h, now), u = under(at.x, at.y), g = { ...u, x0: h.x, y0: h.y, at, t: now, kind: 'tap', moved: false };
    if (u.card) { raise(u.card); const other = [...grabs.values()].find((o) => o.card === u.card && o.hand); if (other && other.kind !== 'slide') { const a = other.hand; for (const x of [other, g]) x.kind = 'stretch'; const from = { a: { x: a.x, y: a.y }, b: { x: h.x, y: h.y }, card: { x: u.card.x, y: u.card.y, w: u.card.w, h: u.card.h } }; other.from = g.from = from; other.lead = true; other.mate = h; } }
    if (g.kind === 'tap' && u.hit?.type === 'range') { g.kind = 'slide'; slide(g, h.x); }
    else if (g.kind === 'tap' && u.bar && !u.hit) { g.kind = 'move'; g.dx = h.x - u.card.x; g.dy = h.y - u.card.y; u.card.box.classList.add('held'); }
    else if (g.kind === 'tap') { g.scroll = u.card ? scroller(u.node) : null; g.top = g.scroll?.scrollTop ?? 0; g.hold = u.hit && (u.hit.dataset.hold || HEAVY.test(label(u.hit))) ? u.hit : null; g.label = label(u.hit); }
    g.hand = h; grabs.set(h.id, g);
  }
  function during(h, now) {
    const g = grabs.get(h.id); if (!g) return; const far = Math.hypot(h.x - g.x0, h.y - g.y0); if (far > TAP) g.moved = true;
    if (g.kind === 'move') { g.card.x = h.x - g.dx; g.card.y = h.y - g.dy; place(g.card); }
    else if (g.kind === 'stretch') { if (g.lead && g.mate) { Object.assign(g.card, M.stretch({}, g.from, h, g.mate, { max: { w: innerWidth * 0.94, h: innerHeight * 0.84 } })); place(g.card); } }
    else if (g.kind === 'slide') slide(g, h.x);
    else if (g.hold) { if (far > 40) { g.t = now; g.x0 = h.x; g.y0 = h.y; } g.part = Math.min(1, (now - g.t) / HOLD_OK); fill(g); if (g.part >= 1) { grabs.delete(h.id); push(g); } }
    else if (g.moved && g.scroll) g.scroll.scrollTop = g.top - (h.y - g.y0) * 1.6;
  }
  const fill = (g) => { const f = g.hold.querySelector?.('.h-fill'); if (f) f.style.transform = `scaleX(${g.part ?? 0})`; };
  function finish(h) {
    const g = grabs.get(h.id); if (!g) return; grabs.delete(h.id);
    if (g.kind === 'move') { g.card.box.classList.remove('held'); if (Math.hypot(h.vx, h.vy) > 2300 && !h.gone) shut(g.card, true, h); else keep(); }
    else if (g.kind === 'stretch') { for (const [id, o] of grabs) if (o.card === g.card) grabs.delete(id); keep(); }
    else if (g.kind === 'slide') fire(g.hit, 'change');
    else if (g.hold) { g.part = 0; fill(g); if (!h.gone) toast('Keep the pinch for a second'); }
    else if (!h.gone && g.hit && Math.hypot(h.x - g.x0, h.y - g.y0) < 46 && !(g.moved && g.scroll)) push(g); // a hand that left the picture never presses
  }
  function step(points, now) {
    const v = $('.h-video', stage); seen = hands.update(points, { now, video: { w: v.videoWidth || 1280, h: v.videoHeight || 720 }, screen: { w: innerWidth, h: innerHeight } });
    for (const h of seen) { if (h.ended) finish(h); else if (h.started) begin(h, now); else if (h.pose === 'pinch') during(h, now); }
    const free = seen.filter((h) => !h.gone && !grabs.has(h.id)); let part = 0, who = null;
    for (const h of free) { // no order while the other hand is holding something, and an open hand over a card is only pointing
      if (grabs.size) break; if (h.pose === 'palm') { const u = under(h.x, h.y); if (u.card || u.hit) h.since = now; } const t = M.hold(h, 'palm', HOLD_TALK, now), s = M.hold(h, 'fist', HOLD_STOP, now);
      if (t.done) talk(); if (s.done) { api.act('stop'); toast('Stopped'); } if (Math.max(t.part, s.part) > 0.25) { part = Math.max(t.part, s.part); who = h; }
    }
    if (points.length) lastSeen = now; draw(part, who);
  }
  const BONES = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 13, 17], [9, 10, 11, 12], [13, 14, 15, 16], [0, 17, 18, 19, 20]];
  function draw(part, who) {
    const c = $('.h-lines', stage), k = Math.min(devicePixelRatio || 1, 2), g = c.getContext('2d'), v = $('.h-video', stage); if (c.width !== Math.round(innerWidth * k)) { c.width = Math.round(innerWidth * k); c.height = Math.round(innerHeight * k); }
    g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, innerWidth, innerHeight); g.lineCap = g.lineJoin = 'round';
    const at = (p) => M.toScreen(p.x, p.y, { w: v.videoWidth || 1280, h: v.videoHeight || 720 }, { w: innerWidth, h: innerHeight });
    let ring = null;
    for (const h of seen) { if (h.gone || !h.points) continue;
      g.strokeStyle = 'rgba(190, 240, 238, .34)'; g.lineWidth = 2; for (const b of BONES) { g.beginPath(); b.forEach((i, n) => { const q = at(h.points[i]); if (n) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y); }); g.stroke(); }
      const pin = h.pose === 'pinch'; g.beginPath(); g.arc(h.x, h.y, pin ? 9 : 15, 0, 7); g.lineWidth = 2.5; g.strokeStyle = '#8fe3df'; if (pin) { g.fillStyle = '#8fe3df'; g.fill(); } g.stroke();
      const p = who === h ? part : grabs.get(h.id)?.part ?? 0; if (p) { g.beginPath(); g.arc(h.x, h.y, 30, -Math.PI / 2, -Math.PI / 2 + p * 2 * Math.PI); g.lineWidth = 5; g.stroke(); }
      if (h.pose !== 'fist' && !grabs.get(h.id)?.moved) ring ??= grabs.get(h.id)?.rect ?? (h.pose === 'pinch' ? null : under(h.x, h.y).rect);
    }
    const r = $('.h-ring', stage); r.classList.toggle('show', !!ring); if (ring) { r.style.width = `${ring.w + 8}px`; r.style.height = `${ring.h + 8}px`; r.style.transform = `translate3d(${ring.x - 4}px, ${ring.y - 4}px, 0)`; }
  }

  // ---------- camera and tracking ----------
  const script = (src) => new Promise((ok, no) => { if (window.Hands) return ok(); const s = el('script', '', null, { src, onload: ok, onerror: () => no(new Error('tracker')) }); document.head.append(s); });
  async function start() {
    const mineStart = ++wantCount; ready = false; hud();
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
      if (!on || mineStart !== wantCount) { s.getTracks().forEach((t) => t.stop()); return; }
      stream = s; const v = $('.h-video', stage); v.srcObject = s; await v.play();
      if (!tracker) { await script(`${LIB}hands.js`); tracker = new window.Hands({ locateFile: (f) => LIB + f }); tracker.setOptions({ maxNumHands: 2, modelComplexity: 1, minDetectionConfidence: 0.5, minTrackingConfidence: 0.55 }); tracker.onResults((r) => { if (on) step(r.multiHandLandmarks ?? [], performance.now()); }); await tracker.initialize(); }
      if (!on || mineStart !== wantCount) return;
      ready = true; lastSeen = performance.now(); hud(); toast('Hold up a hand. Pinch to press.'); loop();
    } catch (e) {
      if (!on) return; ready = true; hud(); $('.h-status', stage).textContent = 'No hand control';
      toast(e?.name === 'NotAllowedError' ? 'macOS is not letting me use the camera. Open System Settings, Privacy & Security, Camera, and switch Jarvis on.' : e?.message === 'tracker' ? 'The hand tracker is missing from this build. The mouse still works here.' : `The camera did not start (${e?.name ?? 'unknown'}). The mouse still works here.`, true);
    }
  }
  let wantCount = 0;
  function loop() {
    cancelAnimationFrame(raf); raf = requestAnimationFrame(async (now) => {
      if (!on) return; const v = $('.h-video', stage), idle = performance.now() - lastSeen > 6000; // nobody's hand for a while: look less often, so the Mac stays cool
      if (!busy && !document.hidden && v.readyState >= 2 && now - lastRun > (idle ? 160 : 28)) { busy = true; lastRun = now; try { await tracker.send({ image: v }); } catch (e) { console.error('hands', e); } busy = false; }
      loop();
    });
  }

  // ---------- in and out ----------
  function enter() {
    if (on) return; on = true; wantStart = Date.now(); hands = M.createHands(); grabs.clear(); state = api.get(); build(); document.body.classList.add('in-hands'); hud(); paintAsk();
    const was = kept(); if (was.length) for (const c of was) open(c.id, { x: c.x * innerWidth, y: c.y * innerHeight, w: Math.max(320, c.w * innerWidth), h: Math.max(240, c.h * innerHeight) }); else { open('area:home'); open('help'); }
    changed(); start(); tickT = setInterval(hud, 5000);
  }
  let tickT = 0;
  function leave(tellHim = true) {
    if (!on) return; keep(); on = false; wantCount++; clearInterval(tickT); cancelAnimationFrame(raf); stream?.getTracks().forEach((t) => t.stop()); stream = null; grabs.clear(); seen = [];
    for (const c of cards) if (c.frame) c.frame.src = 'about:blank'; cards = []; stage.remove(); stage = null; document.body.classList.remove('in-hands'); if (tellHim) api.send({ type: 'dash', do: 'hands', on: false });
  }
  addEventListener('keydown', (e) => { if (on && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); const p = $('.h-pick', stage); if (!p.hidden) p.hidden = true; else leave(); } }, true);
  addEventListener('resize', () => { if (on) cards.forEach(place); });
  window.HandMode = { init: (a) => { api = a; }, enter, leave, relay, receive, escape: () => leave(), get on() { return on; }, test: { step: (p, t) => step(p, t), cards: () => cards, under } };
})();
