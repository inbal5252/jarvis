// Hand mode: the camera fills the window like a mirror, Jarvis's screens float over it as cards, and his hands do what a mouse would.
// Every card is this same panel page in a frame (index.html?card=area:life), so each button, switch and list in Jarvis works here without being
// built twice. This file only moves cards and turns a pinch into a press. The points come from MediaPipe Hands, which runs on this Mac:
// no picture leaves this page (Jarvis sees through the camera only with "Jarvis sees", the same switch as always).
// The bar holds five big buttons; everything else folds out of them (Screens, Actions, More) and folds away again. What he points at lights up and stays
// the target while his fingers close, so a pinch never slips off it.
// Pinch: press, or grab and move. Two pinches on a card: bigger or smaller. Open hand held still: the wheel. Fist held still: stop.
// "My Mac" (the Mac's own windows): the cards go away, the page is glass, and the hand moves the real mouse (sidecar/handmac.mjs, src-tauri/pointer).
// There: pinch clicks, twice opens, hold and move drags, thumb and middle finger is the other button, two fingers up scroll, two pinches zoom, a fist rests.
// Rules: "Allow" and anything like it needs a pinch held for a second, never a quick one. The mouse works the whole time.
(() => {
  'use strict';
  const M = window.HandMath, $ = (s, r = document) => r.querySelector(s);
  const LIMIT = 2, HOLD_WHEEL = 900, HOLD_STOP = 700, R = 184, HOLD_OK = 1000, TAP = 22, SLIP = 64, REST = 1100, SCALE = 1.35, LIB = new URL('../vendor/hands/', document.baseURI).href;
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
  let api = null, on = false, stage = null, state = null, cards = [], top = 1, hands = null, seen = [], raf = 0, stream = null, tracker = null, busy = false, lastSeen = 0, lastRun = 0, grabs = new Map(), asks = new Map(), seq = 1e6, toastT = 0, wantStart = 0, ready = false, mac = false, origin = null, after = null, wheel = null, mouse = null, tray = null, folded = true, aims = new Map(), rest = false;

  // ---------- what is saved: which cards were open and where, in this window only ----------
  const keep = () => { if (mac) return; try { localStorage.setItem('jarvis-hand-cards', JSON.stringify(cards.map((c) => ({ id: c.id, x: c.x / innerWidth, y: c.y / innerHeight, w: c.w / innerWidth, h: c.h / innerHeight })))); } catch { /* next time it starts with Home */ } };
  const kept = () => { try { return JSON.parse(localStorage.getItem('jarvis-hand-cards') ?? '[]').filter((c) => title(c.id) && [c.x, c.y, c.w, c.h].every(Number.isFinite)).slice(0, LIMIT); } catch { return []; } };
  const title = (id) => id === 'help' ? 'Your hands' : id.startsWith('area:') ? api.areas().find(([a]) => a === id.slice(5))?.[1] : EXTRA.find(([t]) => t === id.slice(4))?.[1];

  // ---------- building ----------
  function build() {
    stage = el('div', 'hands', null, { id: 'hands' });
    stage.append(el('video', 'h-video', null, { muted: true, playsInline: true, autoplay: true }), el('div', 'h-shade'), el('canvas', 'h-lines'), el('div', 'h-cards'));
    const hud = el('div', 'h-hud'); hud.append(el('span', 'd-orb', null, { 'aria-hidden': 'true' }), el('div', 'h-say')); hud.lastChild.append(el('b', 'h-time'), el('span', 'h-status', '', { role: 'status' })); stage.append(hud);
    const out = el('button', 'h-round h-exit', null, { type: 'button', 'aria-label': 'Leave hand mode' }); out.append(api.icon('close')); out.addEventListener('click', () => leave()); stage.append(out);
    stage.append(el('div', 'h-tray', null, { hidden: true, role: 'group' }), el('div', 'h-ask', null, { hidden: true }), el('nav', 'h-dock', null, { 'aria-label': 'Hand mode' }), el('p', 'h-toast', '', { role: 'status', hidden: true }), el('div', 'h-ring'), el('div', 'h-pick', null, { hidden: true }), el('div', 'h-wheel', null, { hidden: true }));
    document.body.append(stage); try { rest = localStorage.getItem('jarvis-hand-rest') === '1'; } catch { /* off */ } dock();
  }
  const tile = (icon, text, press, cls = '') => { const b = el('button', `h-tile ${cls}`.trim(), null, { type: 'button', 'aria-label': text }); b.append(api.icon(icon), el('span', '', text)); b.addEventListener('click', press); return b; };
  function dock() {
    const line = !!state?.openLine?.on, sig = JSON.stringify([line, tray]), host = $('.h-dock', stage); if (host.dataset.sig === sig) return; host.dataset.sig = sig;
    const one = (icon, text, press, lit = null) => { const b = tile(icon, text, press, lit ? 'on' : ''); if (lit != null) b.setAttribute('aria-pressed', String(lit)); return b; }, fold = (icon, text, name) => { const b = one(icon, text, () => openTray(name), tray === name); b.setAttribute('aria-expanded', String(tray === name)); return b; };
    host.replaceChildren(fold('windows', 'Screens', 'screens'), fold('next', 'Actions', 'actions'), one(line ? 'close' : 'mic', line ? 'Stop talking' : 'Talk', () => { shutTray(); talk(); }, line), one('pointer', 'My Mac', () => { shutTray(); setMac(true); }), fold('plus', 'More', 'more'));
  }

  /** What folds out of the bar: big buttons, a few at a time. The rest is behind one more press ("More actions", "Settings"). */
  function openTray(name) { tray = tray === name ? null : name; folded = true; paintTray(); dock(); }
  const shutTray = () => { if (!tray) return; tray = null; paintTray(); dock(); };
  function paintTray() {
    const host = $('.h-tray', stage); host.hidden = !tray; stage.classList.toggle('traying', !!tray); if (!tray) return host.replaceChildren(); aims.clear();
    const go = (id) => () => { shutTray(); open(id); }, does = (fn) => () => { shutTray(); fn(); }, grid = (list) => { const g = el('div', 'h-grid'); g.append(...list); return g; }, isOpen = (id) => (cards.some((c) => c.id === id) ? 'on' : '');
    const fold = (text) => { const b = el('button', 'h-fold', null, { type: 'button', 'aria-expanded': String(!folded) }); b.append(el('span', '', folded ? text : 'Show less'), api.icon(folded ? 'plus' : 'minus')); b.addEventListener('click', () => { folded = !folded; paintTray(); }); return b; };
    const head = el('header', 'h-bar'), x = el('button', 'h-round', null, { type: 'button', 'aria-label': 'Fold away' }), text = { screens: 'Screens', actions: 'Actions', more: 'More' }[tray]; x.append(api.icon('close')); x.addEventListener('click', shutTray); head.append(el('b', '', text), x); host.setAttribute('aria-label', text);
    const body = el('div', 'h-body'), acts = DECK.map(([t, say, ic]) => tile(ic, t, does(() => ask(say))));
    if (tray === 'screens') body.append(grid([...api.areas().map(([a, name]) => tile(a, name, go(`area:${a}`), isOpen(`area:${a}`))), tile('chat', 'Chat', go('tab:chat'), isOpen('tab:chat'))]));
    else if (tray === 'actions') body.append(grid(folded ? acts.slice(0, 4) : acts), fold('More actions'));
    else if (!folded) body.append(grid(EXTRA.slice(1).map(([t, name, ic]) => tile(ic, name, go(`tab:${t}`), isOpen(`tab:${t}`)))), fold('Settings'));
    else body.append(grid([tile('wheel', 'Wheel', does(() => openWheel(innerWidth / 2, innerHeight / 2))), tile('recall', state?.camera ? 'He sees me' : 'Let him see me', does(() => api.act('camera')), state?.camera ? 'on' : ''), tile('focus', rest ? 'Rest to press: on' : 'Rest to press: off', () => { rest = !rest; try { localStorage.setItem('jarvis-hand-rest', rest ? '1' : ''); } catch { /* this time only */ } paintTray(); toast(rest ? 'Hold your hand still on a button to press it' : 'Pinch to press'); }, rest ? 'on' : ''), tile('edit', 'How it works', go('help'), isOpen('help'))]), volume(), fold('Settings'));
    host.replaceChildren(head, body);
  }

  // ---------- cards ----------
  const place = (c) => { c.x = Math.min(innerWidth - 80, Math.max(80 - c.w, c.x)); c.y = Math.min(innerHeight - 60, Math.max(8, c.y)); c.box.style.width = `${c.w}px`; c.box.style.height = `${c.h}px`; c.box.style.transform = `translate3d(${c.x}px, ${c.y}px, 0)`; };
  // Cards live between the clock and the bar at the bottom, on an 8 point grid, side by side: nothing ever covers anything after he lets go.
  const space = () => { const top = 88, foot = $('.h-dock', stage)?.offsetHeight || 112; return { x: 24, y: top, w: innerWidth - 48, h: Math.max(240, innerHeight - top - foot - 48) }; };
  function tidy() {
    if (!cards.length) return; const list = [...cards].sort((a, b) => (a.x + a.w / 2) - (b.x + b.w / 2) || a.y - b.y), big = list.findIndex((c) => c.big), spots = M.tile(list.length, space(), { big });
    if (list.length === 1) { const c = list[0], s = spots[0], w = c.big ? s.w : Math.min(s.w, 1120); spots[0] = { ...s, w, x: Math.round((s.x + (s.w - w) / 2) / 8) * 8 }; }
    list.forEach((c, i) => { c.box.classList.add('moving'); Object.assign(c, spots[i]); place(c); setTimeout(() => c.box.classList.remove('moving'), 260); });
  }
  /** He let go of a card: it snaps to the grid where it is, or everything moves up beside each other when it would cover another one. */
  function settle(c) {
    const a = space(), g = (v) => Math.round(v / 8) * 8; c.w = Math.min(g(c.w), Math.floor(a.w / 8) * 8); c.h = Math.min(g(c.h), Math.floor(a.h / 8) * 8);
    c.x = g(Math.min(a.x + a.w - c.w, Math.max(a.x, c.x))); c.y = g(Math.min(a.y + a.h - c.h, Math.max(a.y, c.y))); if (cards.some((o) => o !== c && M.covers(o, c))) tidy(); else place(c); keep();
  }
  const raise = (c) => { c.box.style.zIndex = ++top; };
  function open(id, at = null) {
    const was = cards.find((c) => c.id === id); if (was) { raise(was); was.box.classList.remove('wink'); void was.box.offsetWidth; was.box.classList.add('wink'); return was; }
    if (!title(id)) return null;
    while (cards.length >= LIMIT) shut([...cards].sort((a, b) => a.box.style.zIndex - b.box.style.zIndex)[0], false); // few at a time: each is a whole page, and his Mac has 8 GB
    const a = space(), c = { id, x: a.x, y: a.y, w: Math.min(1120, a.w), h: a.h, big: false, ...(at ?? {}) };
    c.box = el('section', 'h-card', null, { 'aria-label': title(id) }); const bar = el('header', 'h-bar'), x = el('button', 'h-round', null, { type: 'button', 'aria-label': `Close ${title(id)}` });
    x.append(api.icon('close')); x.addEventListener('click', () => shut(c)); bar.append(el('b', '', title(id)), x); c.box.append(bar);
    if (id === 'help') c.box.append(help());
    else { c.frame = el('iframe', 'h-frame', null, { title: title(id), src: `index.html?card=${encodeURIComponent(id)}` }); const hold = el('div', 'h-hold'); hold.append(c.frame); c.box.append(hold); }
    bar.addEventListener('pointerdown', (e) => { if (e.button || e.target.closest('button')) return; raise(c); const o = { x: e.clientX - c.x, y: e.clientY - c.y }; bar.setPointerCapture(e.pointerId); const mv = (m) => { c.x = m.clientX - o.x; c.y = m.clientY - o.y; place(c); }; bar.addEventListener('pointermove', mv); bar.addEventListener('pointerup', () => { bar.removeEventListener('pointermove', mv); settle(c); }, { once: true }); });
    $('.h-cards', stage).append(c.box); cards.push(c); raise(c); place(c); if (!at) tidy(); changed(); return c;
  }
  function shut(c, animate = true, by = null) {
    if (!cards.includes(c)) return; cards = cards.filter((x) => x !== c); for (const [id, g] of grabs) if (g.card === c) grabs.delete(id);
    if (by) { c.box.style.transition = 'transform 260ms ease-in, opacity 260ms'; c.box.style.transform = `translate3d(${c.x + by.vx * 0.3}px, ${c.y + by.vy * 0.3}px, 0) scale(.7)`; }
    c.box.classList.add('gone'); setTimeout(() => { if (c.frame) c.frame.src = 'about:blank'; c.box.remove(); }, animate ? 260 : 0); if (on && cards.length && animate) tidy(); changed();
  }
  const changed = () => { keep(); dock(); api.send({ type: 'dash', do: 'hands', on: true, areas: cards.filter((c) => c.id.startsWith('area:')).map((c) => c.id.slice(5)) }); };
  function volume() {
    const l = el('label', 'h-slide'), i = el('input', '', null, { type: 'range', min: 0, max: 100, step: 5, value: state?.volume ?? 100 }); l.append(el('span', '', 'Jarvis’s voice'), i); i.setAttribute('aria-label', 'Jarvis’s voice, how loud');
    i.addEventListener('change', () => api.act(`volume:${i.value}`)); return l;
  }
  const LESSONS = [['Point, then pinch', 'What you point at lights up. Thumb and index together: press.'], ['Rest to press', 'No pinch needed: switch it on under More, then keep your hand still on a button.'], ['Pinch and move', 'A card’s top bar: move it. Inside a card: scroll.'], ['Pinch with both hands', 'A card: bigger or smaller.'], ['Throw', 'Move a card fast and let go: it closes.'], ['Spread hand, held still', 'Beside the cards: the wheel. Point at a picture and pinch.'], ['Fist, held still', 'Stop whatever Jarvis is doing or saying.'], ['Allow, Send, Delete', 'Pinch and keep holding until the ring is full.'],
    ['My Mac', 'Your hand moves the real mouse. Pinch: click. Twice: open. Hold and move: drag.'], ['My Mac: two fingers up', 'Move them up or down: scroll.'], ['My Mac: thumb and middle finger', 'The other mouse button.'], ['My Mac: both hands', 'Pinch and pull apart: zoom.'], ['My Mac: fist', 'The mouse rests.']];
  const help = () => { const u = el('ul', 'h-body h-help'); for (const [a, b] of LESSONS) { const li = el('li'); li.append(el('b', '', a), el('span', '', b)); u.append(li); } return u; };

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
    if (m.kind === 'hands_at') origin = { x: m.x, y: m.y };
    if (m.kind === 'state') { state = m.state; if (m.state.hands && !on) enter(); else if (m.state.hands === false && on && Date.now() - wantStart > 1500) leave(false); if (!on) return; if (!!state.hand?.mac !== mac) showMac(!!state.hand?.mac); if (wheel) paintWheel(); dock(); paintAsk(); hud(); for (const c of cards) tell(c, { kind: 'state', state: mine(c) }); return; }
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
  /** The button nearest to a point inside one place, never one that is hidden under something else. */
  function near(root, doc, x, y, reach) {
    const list = [...root.querySelectorAll(PRESS)].filter((b) => press(b)).map((b) => { const r = b.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, node: b }; }).filter((r) => r.r > r.l && r.b > r.t && r.b > 0), best = M.nearest(list, x, y, reach)?.node; if (!best) return null;
    const r = best.getBoundingClientRect(), v = doc.elementFromPoint(Math.min(r.right - 1, Math.max(r.left + 1, x)), Math.min(r.bottom - 1, Math.max(r.top + 1, y))); return v && (best.contains(v) || v.contains(best)) ? best : null;
  }
  const away = (r, x, y) => Math.hypot(Math.max(r.x - x, 0, x - r.x - r.w), Math.max(r.y - y, 0, y - r.y - r.h));
  /** What a hand points at. It holds on to a button a little past its edge, and a lot further while the fingers close: closing them always moves the hand. */
  function target(h, now) {
    const was = aims.get(h.id), u = under(h.x, h.y); if (u.hit && !u.rect) { const r = u.hit.getBoundingClientRect(); u.rect = { x: r.left, y: r.top, w: r.width, h: r.height }; }
    if (was?.hit?.isConnected && press(was.hit) && was.hit !== u.hit && away(was.rect, h.x, h.y) < (h.gap < 0.55 ? SLIP : 16)) return was;
    if (!u.hit) { aims.delete(h.id); return null; } const t = { ...u, since: was?.hit === u.hit ? was.since : now, done: was?.hit === u.hit && was.done }; aims.set(h.id, t); return t;
  }
  function under(x, y) {
    const at = document.elementFromPoint(x, y); if (tray && !at?.closest?.('.h-tray, .h-dock, .h-ask, .h-pick, .h-exit')) return { card: null, node: at, hit: near($('.h-tray', stage), document, x, y, 64), doc: document, ox: 0, oy: 0, s: 1, bar: false, rect: null, out: true };
    let n = at, card = cards.find((c) => c.box.contains(n)) ?? null, doc = document, ox = 0, oy = 0, s = 1;
    if (card?.frame && n === card.frame) { try { doc = card.frame.contentDocument; const r = card.frame.getBoundingClientRect(); ox = r.left; oy = r.top; s = SCALE; n = doc.elementFromPoint((x - ox) / s, (y - oy) / s); } catch { n = null; } }
    let hit = press(n);
    if (!hit && n) { // a near miss still counts, within the same card (or the dock)
      const root = doc !== document ? doc : n.closest?.('.h-card, .h-dock, .h-tray, .h-ask, .h-pick') ?? (card ? null : $('.h-dock', stage)); // a hand a little under the bar still means the bar
      if (root) hit = near(root, doc, (x - ox) / s, (y - oy) / s, (card ? 44 : 64) / s);
    }
    const r = hit?.getBoundingClientRect();
    return { card, node: n, hit, doc, ox, oy, s, bar: !!card && !!n?.closest?.('.h-bar'), rect: r ? { x: r.left * s + ox, y: r.top * s + oy, w: r.width * s, h: r.height * s } : null };
  }
  const slide = (g, x) => { const i = g.hit, r = i.getBoundingClientRect(), min = Number(i.min || 0), max = Number(i.max || 100), step = Number(i.step) || 1, k = Math.min(1, Math.max(0, ((x - g.ox) / g.s - r.left) / Math.max(1, r.width))); const v = String(Math.round((min + k * (max - min)) / step) * step); if (i.value !== v) { i.value = v; i.dispatchEvent(new (i.ownerDocument.defaultView.Event)('input', { bubbles: true })); } };
  const fire = (n, type) => n.dispatchEvent(new (n.ownerDocument.defaultView.Event)(type, { bubbles: true }));
  function push(u) {
    let n = u.hit; if (n && !n.isConnected) { const again = under(u.at.x, u.at.y).hit; n = again && label(again) === u.label ? again : null; } if (!n) return; // the page was redrawn while he pinched: only the same button counts
    if (n.tagName === 'SELECT') return choose(n);
    if (n.tagName === 'TEXTAREA' || (n.tagName === 'INPUT' && !/^(?:checkbox|radio|button|submit|range)$/.test(n.type))) { u.card?.frame?.contentWindow?.focus(); n.focus(); toast('Type it, or say it'); return; }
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
    const at = hands.aim(h, now), held = aims.get(h.id), u = held?.hit?.isConnected && away(held.rect, h.x, h.y) < SLIP + 32 ? held : under(at.x, at.y), g = { ...u, x0: h.x, y0: h.y, at, t: now, kind: 'tap', moved: false };
    if (u.out && !u.hit) { shutTray(); return; }
    if (u.card) { raise(u.card); const other = [...grabs.values()].find((o) => o.card === u.card && o.hand); if (other && other.kind !== 'slide') { const a = other.hand; for (const x of [other, g]) x.kind = 'stretch'; const from = { a: { x: a.x, y: a.y }, b: { x: h.x, y: h.y }, card: { x: u.card.x, y: u.card.y, w: u.card.w, h: u.card.h } }; other.from = g.from = from; other.lead = true; other.mate = h; } }
    if (g.kind === 'tap' && u.hit?.type === 'range') { g.kind = 'slide'; slide(g, h.x); }
    else if (g.kind === 'tap' && u.bar && !u.hit) { g.kind = 'move'; g.dx = h.x - u.card.x; g.dy = h.y - u.card.y; u.card.box.classList.add('held'); }
    else if (g.kind === 'tap') { g.scroll = u.card || tray ? scroller(u.node) : null; g.top = g.scroll?.scrollTop ?? 0; g.hold = u.hit && (u.hit.dataset.hold || HEAVY.test(label(u.hit))) ? u.hit : null; g.label = label(u.hit); }
    g.hand = h; grabs.set(h.id, g);
  }
  function during(h, now) {
    const g = grabs.get(h.id); if (!g) return; const far = Math.hypot(h.x - g.x0, h.y - g.y0); if (far > (g.hit ? SLIP : TAP)) g.moved = true;
    if (g.kind === 'move') { g.card.x = h.x - g.dx; g.card.y = h.y - g.dy; place(g.card); }
    else if (g.kind === 'stretch') { if (g.lead && g.mate) { Object.assign(g.card, M.stretch({}, g.from, h, g.mate, { max: { w: innerWidth * 0.94, h: innerHeight * 0.84 } })); place(g.card); } }
    else if (g.kind === 'slide') slide(g, h.x);
    else if (g.hold) { if (far > SLIP) { g.t = now; g.x0 = h.x; g.y0 = h.y; } g.part = Math.min(1, (now - g.t) / HOLD_OK); fill(g); if (g.part >= 1) { grabs.delete(h.id); push(g); } }
    else if (g.moved && g.scroll) g.scroll.scrollTop = g.top - (h.y - g.y0) * 1.6 / g.s;
  }
  const fill = (g) => { const f = g.hold.querySelector?.('.h-fill'); if (f) f.style.transform = `scaleX(${g.part ?? 0})`; };
  function finish(h) {
    const g = grabs.get(h.id); if (!g) return; grabs.delete(h.id);
    if (g.kind === 'move') { g.card.box.classList.remove('held'); if (Math.hypot(h.vx, h.vy) > 2300 && !h.gone) shut(g.card, true, h); else settle(g.card); }
    else if (g.kind === 'stretch') { for (const [id, o] of grabs) if (o.card === g.card) grabs.delete(id); for (const o of cards) o.big = false; g.card.big = cards.length > 1 ? g.card.w > space().w / cards.length + 40 : g.card.w > 1120; settle(g.card); }
    else if (g.kind === 'slide') fire(g.hit, 'change');
    else if (g.hold) { g.part = 0; fill(g); if (!h.gone) toast('Keep the pinch for a second'); }
    else if (!h.gone && g.hit && Math.hypot(h.x - g.x0, h.y - g.y0) < SLIP + 32 && !(g.moved && g.scroll)) push(g); // a hand that left the picture never presses
  }
  // ---------- the wheel: opens around an open hand; point at a picture and pinch. Some items turn like a knob while the pinch is held ----------
  const act = (id) => api.send({ type: 'hands_do', id }), onMac = (id) => (mac ? act(id) : setMac(true, id));
  const WHEELS = {
    main: () => [['Talk', 'mic', talk], ['Apps', 'command', 'apps'], ['Windows', 'windows', 'windows'], ['Sound', 'sound', 'sound'], mac ? ['Cards', 'home', () => setMac(false)] : ['My Mac', 'pointer', () => setMac(true)], ['More', 'plus', 'more']],
    more: () => [['Jarvis', 'studio', 'jarvis'], ['Edit', 'pen', 'edit'], ['Leave', 'close', () => leave()]],
    windows: () => [['Full size', 'grow', () => onMac('win:full')], ['Next app', 'refresh', () => onMac('key:app')], ['Right half', 'right', () => onMac('win:right')], ['Next desktop', 'next', () => onMac('key:space-right')], ['All windows', 'windows', () => onMac('missions')], ['Last desktop', 'left', () => onMac('key:space-left')], ['Left half', 'left', () => onMac('win:left')], ['Middle', 'focus', () => onMac('win:center')]],
    sound: () => [['Volume', 'sound', 'knob:volume'], ['Next song', 'next', () => act('media:next')], ['Brightness', 'sun', 'knob:bright'], ['Play or pause', 'note', () => act('media:play')], ['Mute', 'minus', () => act('media:mute')], ['Song before', 'left', () => act('media:previous')]],
    edit: () => [['Dictate', 'mic', () => dictate()], ['Copy', 'folder', () => onMac('key:copy')], ['Paste', 'tick', () => onMac('key:paste')], ['Return', 'right', () => onMac('key:return')], ['Select all', 'command', () => onMac('key:all')], ['New tab', 'plus', () => onMac('key:tab')], ['Undo', 'refresh', () => onMac('key:undo')], ['Escape', 'close', () => onMac('key:escape')]],
    jarvis: () => [['Brief me', 'sun', () => ask('Give me my briefing')], ['What’s this?', 'recall', () => ask('What is on my screen?')], ['Next meeting', 'calendar', () => ask('What is next on my calendar?')], ['Check mail', 'mail', () => ask('Any important new mail?')], ['Screenshot', 'content', () => act('key:shot')], ['Tidy apps', 'broom', () => ask('Close all the apps that aren’t in my Dock')], ['Where was I?', 'refresh', () => ask('Where was I?')], ['Plan my day', 'timer', () => ask('Plan my day')]],
  };
  function items() {
    if (wheel.name !== 'apps') return WHEELS[wheel.name]().map(([t, ic, go]) => ({ t, ic, go }));
    const all = state?.hand?.apps ?? [], per = all.length > 8 ? 7 : 8, first = wheel.page * per, page = all.slice(first, first + per).map((a, i) => ({ t: a.name, img: a.icon, go: () => onMac(`app:${first + i}`) }));
    if (all.length > 8) page.push({ t: 'More', ic: 'next', go: 'more' }); return page.length ? page : [{ t: 'Reading your Dock…', ic: 'timer', go: null }];
  }
  function openWheel(x, y, name = 'main') {
    $('.h-pick', stage).hidden = true; shutTray(); const m = R + 72; wheel = { name, page: 0, x: Math.min(innerWidth - m, Math.max(m, x)), y: Math.min(innerHeight - m, Math.max(m, y)), hot: null, knob: null, pick: null, seen: performance.now() }; paintWheel(true);
  }
  const shutWheel = () => { wheel = null; const w = $('.h-wheel', stage); if (w) { w.hidden = true; w.dataset.sig = ''; } };
  const level = () => (wheel?.knob ? wheel.knob.v : state?.hand?.volume ?? 50);
  function paintWheel(fresh = false) {
    const w = $('.h-wheel', stage), list = items(), sig = JSON.stringify([wheel.name, wheel.page, list.map((i) => i.t), mac]); w.hidden = false; w.style.transform = `translate3d(${wheel.x}px, ${wheel.y}px, 0)`;
    if (fresh || w.dataset.sig !== sig) {
      w.dataset.sig = sig; const mid = el('button', 'h-mid', null, { type: 'button' }); mid.append(el('b'), el('span')); mid.addEventListener('click', () => pickItem(-1));
      w.replaceChildren(mid, ...list.map((it, i) => { const a = (i / list.length) * 2 * Math.PI, b = el('button', 'h-spoke', null, { type: 'button', 'aria-label': it.t }); b.style.left = `${Math.sin(a) * R}px`; b.style.top = `${-Math.cos(a) * R}px`; if (it.img) b.append(el('img', '', null, { src: it.img, alt: '' })); else if (it.ic) b.append(api.icon(it.ic), el('span', '', it.t)); else b.append(el('b', '', it.t.slice(0, 1))); b.addEventListener('click', () => pickItem(i)); b.addEventListener('pointerenter', () => { wheel.hot = i; paintWheel(); }); return b; }));
    }
    const k = wheel.knob, hot = wheel.hot != null && wheel.hot >= 0 ? list[wheel.hot] : null; [...w.querySelectorAll('.h-spoke')].forEach((b, i) => b.classList.toggle('hot', i === wheel.hot)); w.classList.toggle('turning', !!k);
    const [b, t] = w.querySelector('.h-mid').children; b.textContent = k ? (k.id === 'volume' ? `${k.v}%` : k.v >= 0 ? `+${k.v}` : `${k.v}`) : hot ? hot.t : wheel.name === 'main' ? 'Close' : 'Back'; t.textContent = k ? 'Turn, then let go' : hot && String(hot.go).startsWith('knob:') ? 'Pinch and turn' : hot ? 'Pinch' : ''; w.style.setProperty('--level', k?.id === 'volume' ? k.v : hot?.go === 'knob:volume' ? level() : 0);
  }
  function pickItem(i) {
    if (!wheel) return; if (i < 0) { if (wheel.name === 'main') shutWheel(); else { wheel.name = ['jarvis', 'edit'].includes(wheel.name) ? 'more' : 'main'; wheel.page = 0; wheel.hot = null; paintWheel(true); } return; }
    const it = items()[i]; if (!it?.go) return; if (it.go === 'more') { const n = Math.ceil((state?.hand?.apps ?? []).length / 7); wheel.page = (wheel.page + 1) % Math.max(1, n); return paintWheel(true); }
    if (typeof it.go === 'string') { if (it.go.startsWith('knob:')) return toast('Pinch it and turn your hand around the wheel, like a knob'); wheel.name = it.go; wheel.page = 0; wheel.hot = null; return paintWheel(true); }
    const stay = wheel.name === 'sound'; if (!stay) shutWheel(); it.go(); // music buttons are often pressed more than once
  }
  function wheelStep(h, now) {
    if (!h) { if (now - wheel.seen > 2500) shutWheel(); return; } wheel.seen = now;
    const list = items(), dx = h.x - wheel.x, dy = h.y - wheel.y, far = Math.hypot(dx, dy), angle = Math.atan2(dx, -dy);
    if (wheel.knob) {
      const k = wheel.knob; if (h.pose !== 'pinch') { if (k.id === 'volume') act(`volume:${k.v}`); wheel.knob = null; return paintWheel(); }
      if (far > 40) { k.sum += M.turned(k.a, angle); k.a = angle; } // near the middle the angle means nothing
      if (k.id === 'volume') { const v = Math.min(100, Math.max(0, Math.round((k.v0 + k.sum * 110) / 2) * 2)); if (v !== k.v) { k.v = v; if (now - k.sent > 90) { k.sent = now; act(`volume:${v}`); } } if (v === 0 || v === 100) { k.v0 = v; k.sum = 0; } }
      else { const v = Math.trunc(k.sum * 16); while (v !== k.v) { const up = v > k.v; act(up ? 'media:brighter' : 'media:darker'); k.v += up ? 1 : -1; } }
      return paintWheel();
    }
    const hot = far > R + 96 ? null : M.spoke(dx, dy, list.length);
    if (h.started) { const p = hands.aim(h, now), far0 = Math.hypot(p.x - wheel.x, p.y - wheel.y), i = far0 > R + 96 ? null : M.spoke(p.x - wheel.x, p.y - wheel.y, list.length); if (i == null) return shutWheel(); wheel.pick = i; wheel.hot = i; const go = list[i]?.go; if (i >= 0 && typeof go === 'string' && go.startsWith('knob:')) { const id = go.slice(5); wheel.knob = { id, a: angle, sum: 0, v0: id === 'volume' ? level() : 0, v: id === 'volume' ? level() : 0, sent: 0 }; } return paintWheel(); }
    if (h.ended) { const i = wheel.pick; wheel.pick = null; if (i != null && !h.gone) pickItem(i); return; }
    if (h.pose !== 'pinch' && hot !== wheel.hot) { wheel.hot = hot; paintWheel(); }
  }

  // ---------- my Mac: the hand moves the real mouse ----------
  function setMac(want, then = null) { if (want === mac) { if (then) act(then); return; } after = then; api.send({ type: 'dash', do: 'hands', on: true, mac: want }); if (want) toast('Your hand is the mouse now'); }
  function showMac(want) {
    mac = want; hands = M.createHands(); grabs.clear(); aims.clear(); mouse = null; shutTray(); shutWheel(); $('.h-pick', stage).hidden = true; document.body.classList.toggle('hand-mac', mac); document.documentElement.classList.toggle('hand-mac', mac);
    if (mac && after) { const id = after; setTimeout(() => { if (mac) act(id); }, 700); } after = null; if (!mac) setTimeout(() => { if (on && !mac) tidy(); }, 250);
  }
  const dictate = () => { const was = !!state?.transcribe; api.send({ type: 'transcribe_toggle', on: !was }); if (!was && !mac) setMac(true); toast(was ? 'Dictation is off' : 'Click where the words should go, then speak'); };
  const real = (m, p) => api.send({ type: 'hands_mouse', m, ...(p ? { x: Math.round((p.x + (origin?.x ?? 0)) * 10) / 10, y: Math.round((p.y + (origin?.y ?? 0)) * 10) / 10 } : {}) });
  const mine2 = (x, y) => !!document.elementFromPoint(x, y)?.closest?.('.h-ask, .h-pick'); // a question of Jarvis's is on this page, not on the Mac
  function macStep(now) {
    const live = seen.filter((h) => !h.gone), w = (mouse ??= { id: null, down: false, pend: null, zoom: null, scroll: null, last: null });
    const h = live.find((x) => x.id === w.id) ?? live[0] ?? null, other = live.find((x) => x !== h) ?? null, lost = seen.find((x) => x.gone && x.id === w.id);
    if (lost && w.down) { real('up'); w.down = false; } if (lost) w.pend = null; if (!h) { w.id = null; w.zoom = w.scroll = null; return; } if (h.id !== w.id) { w.id = h.id; w.pend = null; w.scroll = null; }
    // Both hands pinched: pull apart to zoom in, together to zoom out.
    if (h.pose === 'pinch' && other?.pose === 'pinch') { if (w.down) { real('up'); w.down = false; } w.pend = null; const d = Math.hypot(h.x - other.x, h.y - other.y); w.zoom ??= d; if (Math.abs(d - w.zoom) > 110) { act(d > w.zoom ? 'key:bigger' : 'key:smaller'); w.zoom = d; } return; }
    if (w.zoom != null) { if (h.pose === 'pinch' || other?.pose === 'pinch') return; w.zoom = null; }
    if (h.started) { const p = hands.aim(h, now); w.pend = { ...p, t: now }; real('move', p); return; }
    if (h.pose === 'pinch') {
      if (w.down) return real('move', h); if (!w.pend) return;
      if (Math.hypot(h.x - w.pend.x, h.y - w.pend.y) > 40 || now - w.pend.t > 700) { real('down', w.pend); w.down = true; w.pend = null; real('move', h); } return; // a pinch that moves or stays is a drag
    }
    if (h.ended) { if (w.down) { real('up', h); w.down = false; } else if (w.pend) { const p = w.pend, twice = w.last && now - w.last.t < 650 && Math.hypot(p.x - w.last.x, p.y - w.last.y) < 56, at = twice ? w.last : p; api.send({ type: 'hands_mouse', m: 'click', n: twice ? 2 : 1, x: at.x + (origin?.x ?? 0), y: at.y + (origin?.y ?? 0) }); w.last = twice ? null : { x: p.x, y: p.y, t: now }; } w.pend = null; w.rest = now + 160; return; }
    if (h.pose === 'second') { if (!w.second) { w.second = true; real('right', hands.aim(h, now)); w.rest = now + 400; } return; } w.second = false;
    if (h.pose === 'two') { w.scroll ??= { y: h.y }; const d = h.y - w.scroll.y; if (Math.abs(d) > 24) api.send({ type: 'hands_mouse', m: 'scroll', dy: Math.round(-Math.sign(d) * Math.min(90, (Math.abs(d) - 24) * 0.22)) }); return; } w.scroll = null;
    if (h.pose === 'fist' || now < (w.rest ?? 0)) return; real('move', h);
  }

  function step(points, now) {
    const v = $('.h-video', stage); seen = hands.update(points, { now, video: { w: v.videoWidth || 1280, h: v.videoHeight || 720 }, screen: { w: innerWidth, h: innerHeight }, pointer: mac, reach: mac ? null : M.NEAR });
    if (points.length) lastSeen = now; let part = 0, who = null;
    if (wheel) { const h = seen.find((x) => x.id === wheel.id && !x.gone) ?? seen.find((x) => !x.gone) ?? null; if (h) wheel.id = h.id; wheelStep(h, now); return draw(0, null); }
    const own = new Set(); for (const h of seen) { // cards and questions are pressed in this page
      const here = !mac || grabs.has(h.id) || (!mouse?.down && !mouse?.pend && mine2(h.x, h.y)); if (!here) continue; own.add(h.id);
      if (h.gone) aims.delete(h.id); else if (!grabs.has(h.id) && !h.ended && !h.started && h.pose !== 'fist') { const t = target(h, now); if (rest && !mac) resting(h, t, now); }
      if (h.ended) finish(h); else if (h.started) begin(h, now); else if (h.pose === 'pinch') during(h, now);
    }
    if (mac && !own.size) macStep(now);
    for (const h of seen) { // no order while a hand is holding something, and an open hand over a card is only pointing
      if (h.gone || grabs.size || mouse?.down || mouse?.pend) break; if (h.pose === 'palm' && !mac) { const u = under(h.x, h.y); if (u.card || u.hit) h.since = now; }
      const t = M.hold(h, 'palm', HOLD_WHEEL, now), f = M.hold(h, 'fist', HOLD_STOP, now);
      if (t.done) { openWheel(h.x, h.y); wheel.id = h.id; break; } if (f.done && (!mac || state?.busy)) { api.act('stop'); toast('Stopped'); } const k = Math.max(t.part, mac && !state?.busy ? 0 : f.part); if (k > 0.25) { part = k; who = h; }
    }
    draw(part, who);
  }
  /** "Rest to press": the hand stays on one button for a moment. Never for a button that needs a held pinch, and once per visit. */
  function resting(h, t, now) {
    if (!t || t.done || h.pose === 'fist' || t.hit.type === 'range' || t.hit.dataset.hold || HEAVY.test(label(t.hit))) { h.rest = 0; return; }
    if (Math.hypot(h.vx, h.vy) > 420) t.since = now; h.rest = Math.min(1, Math.max(0, now - t.since - 250) / REST); if (h.rest >= 1) { h.rest = 0; t.done = true; push({ ...t, at: { x: h.x, y: h.y }, label: label(t.hit) }); }
  }
  const BONES = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 13, 17], [9, 10, 11, 12], [13, 14, 15, 16], [0, 17, 18, 19, 20]];
  function draw(part, who) {
    const c = $('.h-lines', stage), k = Math.min(devicePixelRatio || 1, 2), g = c.getContext('2d'), v = $('.h-video', stage); if (c.width !== Math.round(innerWidth * k)) { c.width = Math.round(innerWidth * k); c.height = Math.round(innerHeight * k); }
    g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, innerWidth, innerHeight); g.lineCap = g.lineJoin = 'round';
    const box = mac ? v.getBoundingClientRect() : null, at = (p) => (box ? { x: box.left + (1 - p.x) * box.width, y: box.top + p.y * box.height } : M.toReach(p.x, p.y, { w: innerWidth, h: innerHeight }, M.NEAR));
    if (mac) { const h = seen.find((x) => !x.gone); if (h && box) stage.classList.toggle('flip', stage.classList.contains('flip') ? h.x > 320 || h.y < innerHeight - 320 : h.x > innerWidth - 320 && h.y > innerHeight - 320); } // the small picture steps aside for the hand
    let ring = null;
    for (const h of seen) { if (h.gone || !h.points) continue;
      g.strokeStyle = 'rgba(190, 240, 238, .34)'; g.lineWidth = mac ? 1.5 : 2; for (const b of BONES) { g.beginPath(); b.forEach((i, n) => { const q = at(h.points[i]); if (n) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y); }); g.stroke(); }
      const pin = h.pose === 'pinch'; g.beginPath(); g.arc(h.x, h.y, pin ? 12 : 14 + 22 * Math.min(1, Math.max(0, (h.gap ?? 1) - 0.25)), 0, 7); g.lineWidth = 3; g.strokeStyle = '#8fe3df'; if (pin) { g.fillStyle = '#8fe3df'; g.fill(); } g.stroke();
      const p = who === h ? part : grabs.get(h.id)?.part ?? h.rest ?? 0; if (p) { g.beginPath(); g.arc(h.x, h.y, 44, -Math.PI / 2, -Math.PI / 2 + p * 2 * Math.PI); g.lineWidth = 6; g.stroke(); }
      if (h.pose !== 'fist' && !wheel && (!mac || mine2(h.x, h.y)) && !grabs.get(h.id)?.moved) ring ??= grabs.get(h.id)?.rect ?? (h.pose === 'pinch' ? null : aims.get(h.id)?.rect);
    }
    const r = $('.h-ring', stage); r.classList.toggle('show', !!ring); if (ring) { r.style.width = `${ring.w + 8}px`; r.style.height = `${ring.h + 8}px`; r.style.transform = `translate3d(${ring.x - 4}px, ${ring.y - 4}px, 0)`; r.classList.toggle('down', seen.some((h) => grabs.get(h.id)?.rect)); }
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
      ready = true; lastSeen = performance.now(); hud(); if (!mac) toast('Hold up a hand. Point at a button, then pinch.'); loop();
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
  function enter({ mac: straight = false } = {}) {
    if (on) return; on = true; mac = false; after = null; origin = null; wheel = null; wantStart = Date.now(); hands = M.createHands(); grabs.clear(); state = api.get(); build(); document.body.classList.add('in-hands'); hud(); paintAsk();
    const was = kept(); if (was.length) for (const c of was) open(c.id, { x: c.x * innerWidth, y: c.y * innerHeight, w: Math.max(320, c.w * innerWidth), h: Math.max(240, c.h * innerHeight) }); else open('area:home');
    tidy(); changed(); start(); tickT = setInterval(hud, 5000); if (straight) setMac(true); else if (state?.hand?.mac) showMac(true);
  }
  let tickT = 0;
  function leave(tellHim = true) {
    if (!on) return; keep(); on = false; wantCount++; clearInterval(tickT); cancelAnimationFrame(raf); stream?.getTracks().forEach((t) => t.stop()); stream = null; grabs.clear(); seen = [];
    for (const c of cards) if (c.frame) c.frame.src = 'about:blank'; cards = []; stage.remove(); stage = null; document.body.classList.remove('in-hands', 'hand-mac'); document.documentElement.classList.remove('hand-mac'); mac = false; wheel = null; mouse = null; tray = null; aims.clear(); if (tellHim) api.send({ type: 'dash', do: 'hands', on: false });
  }
  addEventListener('keydown', (e) => { if (on && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); const p = $('.h-pick', stage); if (wheel) shutWheel(); else if (tray) shutTray(); else if (!p.hidden) p.hidden = true; else leave(); } }, true);
  addEventListener('resize', () => { if (on && !mac) tidy(); });
  window.HandMode = { init: (a) => { api = a; }, enter, leave, relay, receive, escape: () => leave(), get on() { return on; }, test: { tray: () => tray, openTray, step: (p, t) => step(p, t), cards: () => cards, under, wheel: () => wheel, openWheel } };
})();
