// The panel that opens from the menu bar or tray icon: a sidebar of pages. Home (what's going on) and Memory,
// then a page per group of settings: Model, Appearance, Voice, Behavior and About, and What's new.
// The sidecar owns every value: it sends the whole state when the panel opens and after each change, and the
// panel sends back the same actions the menu used ({type:'menu', id}). Opened in a plain browser it shows a
// labelled preview with sample data instead.
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  // A card in hand mode (hand.js): this same page in a frame, showing one screen. It speaks to Jarvis through the window around it.
  const CARD = window.parent && window.parent !== window ? new URLSearchParams(location.search).get('card') : null, STAGE = CARD ? window.parent.HandMode : null;
  const TAURI = window.__TAURI__?.core?.invoke;
  const invoke = STAGE ? async (cmd, args) => (cmd === 'sidecar_send' ? STAGE.relay(args.msg, CARD) : null) : TAURI ?? preview();
  const send = (msg) => invoke('sidecar_send', { msg }).catch(() => {});
  const hide = () => invoke('panel_hide').catch(() => {});
  // The scale the page really draws at (Windows' text size and zoom count too), so the window fits it (#215).
  let dprSent = 0;
  const sendScale = () => { if (TAURI && !CARD && devicePixelRatio !== dprSent) { dprSent = devicePixelRatio; invoke('panel_scale', { dpr: dprSent }).catch(() => { dprSent = 0; }); } };
  sendScale();
  addEventListener('resize', sendScale);
  // An action from the menu's list. away: it happens on the desktop, so the panel steps aside first.
  const act = (id, away = false) => { if (away) hide(); send({ type: 'menu', id }); };

  let state = null, tab = 'home', deferred = false;
  // What's open in the panel itself: a key field (provider id, 'fish' or 'gemini'), the row action waiting for its
  // Confirm, each long list's page (pg) and how many rows fit on one (per, measured), Memory's tab and its search.
  const ui = { key: null, kind: {}, arm: null, add: { label: '', url: '', key: '', images: false }, addSent: null, pg: {}, rec: null, mtab: 'facts', tabs: {}, q: '', bindShown: new Set() };
  let armTimer = 0;
  const disarm = () => { clearTimeout(armTimer); if (ui.arm) { ui.arm = null; return true; } return false; };

  const el = (tag, props = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'on') for (const [ev, f] of Object.entries(v)) n.addEventListener(ev, f);
      else if (k.startsWith('aria-') || k === 'role' || k.startsWith('data-')) n.setAttribute(k, String(v));
      else n[k] = v;
    }
    n.append(...kids.flat().filter((c) => c != null && c !== false));
    return n;
  };
  const btn = (label, onclick, { kind = 'ghost', k, disabled, wide, aria, title } = {}) =>
    el('button', { className: `px btn ${kind}${wide ? ' wide' : ''}`, type: 'button', textContent: label, disabled, title, 'data-k': k, 'aria-label': aria, on: { click: onclick } });
  const link = (label, onclick, { k, danger, aria, disabled } = {}) =>
    el('button', { className: `link${danger ? ' danger' : ''}`, type: 'button', textContent: label, 'data-k': k, 'aria-label': aria, disabled, on: { click: onclick } });
  // A row's action, played out: the row steps out, then the action goes. Re-rendering brings the list in line.
  // A block opening in place grows into its room and fades in; closing, the reverse. Marked with data-anim (its id).
  const shown = (n) => !n.hidden && n.getClientRects().length > 0;
  function grow(n, open) {
    if (REDUCED.matches || !shown(n)) return Promise.resolve();
    const h = n.offsetHeight, gap = parseFloat(getComputedStyle(n.parentElement).rowGap) || 0;
    n.classList.remove('appear', 'vanish'); void n.offsetWidth; n.classList.add(open ? 'appear' : 'vanish');
    const shut = { height: '0px', marginTop: `${-gap}px` }, full = { height: `${h}px`, marginTop: '0px' };
    n.style.overflow = 'hidden';
    return n.animate(open ? [shut, full] : [full, shut], { duration: open ? 200 : 160, easing: 'cubic-bezier(.2, .8, .2, 1)', fill: open ? 'none' : 'forwards' })
      .finished.catch(() => {}).then(() => { n.style.overflow = ''; if (open) n.classList.remove('appear'); });
  }
  // Closes the open block `id` (animated), then runs then().
  const shutBlock = (id, then) => { const n = document.querySelector(`.pane [data-anim="${CSS.escape(id)}"]`); return n && shown(n) ? grow(n, false).then(then) : then(); };
  // The key field under a row: opens (closing another first), or closes if it's the one open.
  function toggleKey(id) {
    const prev = ui.key;
    if (prev === id) return closeKey();
    const open = () => { ui.key = id; render(`key-${id}`); };
    return prev ? shutBlock(`key-${prev}`, open) : open();
  }
  function closeKey() {
    const id = ui.key;
    if (!id) return;
    shutBlock(`key-${id}`, () => { if (ui.key === id) { ui.key = null; render(`addkey:${id}`); } });
  }
  // A row being removed dissolves out, then leaves the list at once (the rows below step up as it goes, so no empty
  // gap waits for the sidecar). Until the new state drops it, every redraw keeps it out, so it never blinks back; if
  // the removal didn't happen after a few seconds, it returns.
  const gone = new Map(); // the row's action key → when to give up on it
  const rowOf = (k) => document.querySelector(`.pane [data-k="${CSS.escape(k)}"]`)?.closest('li');
  const keepGone = () => { for (const [k, until] of gone) { if (Date.now() > until) gone.delete(k); else rowOf(k)?.classList.add('gone'); } };
  const leave = (from, id) => {
    const k = from.dataset.k, row = from.closest('li');
    if (k) gone.set(k, Date.now() + 4000);
    row?.classList.add('leaving');
    setTimeout(() => { row?.classList.add('gone'); act(id); }, REDUCED.matches ? 0 : 190);
    setTimeout(() => { if (k && gone.delete(k) && rowOf(k)) render(); }, 4100);
  };
  // Asks first in the same spot: the first press turns it into Confirm (for 4 s), the second does it.
  const armed = (label, yes, k, id, aria) => {
    const on = ui.arm === k;
    const b = el('button', { className: label === 'Done' ? 'link arm' : 'link danger arm', type: 'button', 'data-k': k, 'aria-pressed': String(on), 'aria-label': on ? `Confirm: ${aria}` : aria },
      el('span', { className: 'no', textContent: label, 'aria-hidden': 'true' }), el('span', { className: 'yes', textContent: yes, 'aria-hidden': 'true' }));
    b.addEventListener('click', () => {
      if (ui.arm === k) { disarm(); b.setAttribute('aria-pressed', 'false'); return leave(b, id); }
      clearTimeout(armTimer); ui.arm = k; render(k);
      armTimer = setTimeout(() => { if (ui.arm === k) { ui.arm = null; render(); } }, 4000);
    });
    return b;
  };
  // No title: the section is alone in its tab, which names it.
  const group = (title, desc, n, ...kids) => el('div', { className: 'group' },
    el('div', { className: 'ghead' }, title ? el('h2', {}, title, n != null ? el('span', { className: 'n', textContent: String(n) }) : null) : null, desc ? el('p', { textContent: desc }) : null),
    ...kids);
  // A page's tabs (Memory, Model, Appearance, Listening): one part of the page at a time. tabs: [id, label]; pick(id) switches.
  const tabRow = (label, panel, tabs, on, pick) => el('div', { className: 'tabs', role: 'tablist', 'aria-label': label }, tabs.map(([id, text]) => el('button', {
    className: 'tab', type: 'button', role: 'tab', id: `tab-${id}`, 'aria-selected': String(on === id), 'aria-controls': panel, tabIndex: on === id ? 0 : -1, 'data-k': `tab-${id}`,
    on: { click: () => { if (on !== id) { pick(id); disarm(); render(`tab-${id}`); } } },
  }, text)));
  // The tab picked on a page: the one kept from before when it's still offered, else the first.
  const pageTab = (page, tabs, first = tabs[0][0]) => (tabs.some(([id]) => id === ui.tabs[page]) ? ui.tabs[page] : first);
  const tabPanel = (id, on, ...kids) => el('div', { className: 'tabpanel', role: 'tabpanel', id, 'aria-labelledby': `tab-${on}` }, ...kids);
  const toggle = (label, hint, on, onflip, k) => el('div', { className: 'setting' },
    el('span', { id: `lbl-${k}` }, label, hint ? el('small', { textContent: hint }) : null),
    el('button', { className: 'px switch', type: 'button', role: 'switch', 'aria-checked': String(!!on), 'aria-labelledby': `lbl-${k}`, 'data-k': k, on: { click: onflip } }));
  // tips: { value: text } shown in a tooltip on hover or keyboard focus, and read out as the option's description.
  const picks = (label, list, value, pick, k, tips = null, hint = tips?.[value]) => el('div', { className: 'picks', role: 'radiogroup', 'aria-label': label },
    list.map(([v, text, name]) => el('button', {
      className: 'px chord', type: 'button', role: 'radio', 'aria-label': name, 'aria-checked': String(v === value), tabIndex: v === value ? 0 : -1, 'data-k': `${k}:${v}`,
      'data-tip': tips?.[v] ?? null, 'aria-describedby': tips?.[v] ? `tip-${k}-${v}` : null,
      on: { click: () => v !== value && pick(v) },
    }, el('span', { className: 'px cap', textContent: text }), tips?.[v] ? el('span', { className: 'sr-only', id: `tip-${k}-${v}`, textContent: tips[v] }) : null)),
    hint ? el('p', { className: 'why choice-hint', textContent: hint }) : null);

  // ---- tooltip: one box, by whatever has a data-tip under the pointer or keyboard focus ----
  // It can be hovered (it sits right against its control), Esc closes it, and it never covers its control.
  let tipFor = null, tipTimer = 0;
  const tipBox = () => $('tip');
  function showTip(target, own = null) {
    clearTimeout(tipTimer);
    const t = tipBox(), text = own ?? target.dataset.tip;
    if (!text) return;
    if (tipFor !== target) { t.textContent = text; t.classList.remove('in'); void t.offsetWidth; t.classList.add('in'); }
    tipFor = target; t.hidden = false;
    const r = target.getBoundingClientRect(), gut = 12;
    // Fit the text, up to 300px (or the window): a one-word tip gets a small card.
    t.style.maxWidth = `${Math.min(300, innerWidth - gut * 2)}px`;
    const w = t.offsetWidth, h = t.offsetHeight, below = r.bottom + 6 + h <= innerHeight - 8;
    const x = Math.round(Math.min(Math.max(r.left, gut), innerWidth - gut - w)), y = Math.round(below ? r.bottom + 6 : r.top - 6 - h);
    t.style.left = `${x}px`; t.style.top = `${y}px`;
    // The frame can be what "fixed" is measured from (its open/close effects): correct by where it actually landed.
    const at = t.getBoundingClientRect();
    t.style.left = `${x + (x - Math.round(at.left))}px`; t.style.top = `${y + (y - Math.round(at.top))}px`;
  }
  function hideTip(soon = false) {
    clearTimeout(tipTimer);
    if (soon) { tipTimer = setTimeout(() => hideTip(), 120); return; }
    tipFor = null; const t = tipBox(); if (t) t.hidden = true;
  }
  // A description cut to one line ("…") shows in full: on hover, and when its row's control has keyboard focus.
  const clipped = (n) => (n && n.scrollWidth > n.clientWidth ? n.textContent : null);
  document.addEventListener('pointerover', (e) => {
    const d = e.target.closest?.('.pane p:not(.sub, .note), .pane small:not(.cmd)');
    if (d) { const full = clipped(d); if (full) d.dataset.tip = full; else delete d.dataset.tip; }
  }, true);
  document.addEventListener('pointerover', (e) => { const x = e.target.closest?.('[data-tip]'); if (x) showTip(x); else if (e.target.closest?.('#tip')) clearTimeout(tipTimer); });
  document.addEventListener('pointerout', (e) => { if (e.target.closest?.('[data-tip], #tip') && !e.relatedTarget?.closest?.('[data-tip], #tip')) hideTip(true); });
  document.addEventListener('focusin', (e) => {
    const x = e.target.closest?.('[data-tip]');
    if (x && x.matches(':focus-visible')) return showTip(x);
    const full = !x && e.target.matches?.(':focus-visible') ? clipped(e.target.closest?.('.setting')?.querySelector(':scope > span small')) : null;
    if (full) showTip(e.target, full); else hideTip();
  });
  document.addEventListener('focusout', () => hideTip(true));

  const ago = (at) => {
    const s = Math.max(0, (Date.now() - at) / 1000);
    if (s < 45) return 'now';
    if (s < 3600) return `${Math.round(s / 60)}m`;
    if (s < 86400) return `${Math.round(s / 3600)}h`;
    return new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  };
  const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');
  const tokens = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
  // Why pick each voice model: a line under the choice, and more in its tooltip with the cost.
  const WHY = { 'drama-3': 'More emotion. Slower, and costs more.', 's2.1-pro': 'Natural pace. Less emotion, costs less.' };
  const WHY_LONG = {
    'drama-3': 'The most expressive: whispers, laughs and real excitement. It talks slower, with pauses between sentences.',
    's2.1-pro': 'A natural, quicker pace. Feelings only come through lightly.',
  };
  // A spoken reply is about 200 characters (1 to 3 short sentences), so 100 replies are about 20,000. The offer's
  // last day is shown in Pacific time, as Fish states it (it ends Dec 1, 00:00 PT).
  const price = (c) => {
    const per100 = (perM) => `$${(perM * 0.02).toFixed(2)}`;
    const promo = c.promo && Date.now() < Date.parse(c.promo.until)
      ? ` (${per100(c.promo.perM)} until ${new Date(Date.parse(c.promo.until) - 1).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'America/Los_Angeles' })})` : '';
    return `$${c.perM} per million characters: about ${per100(c.perM)} per 100 replies${promo}. Billed to your Fish Audio account.`;
  };
  // Gemini's two: a reply is about 12 seconds of speech, so 100 replies are about 20 minutes.
  const GEMINI_WHY = { 'gemini-3.8-flash-lite-tts': 'Quick. Costs less.', 'gemini-3.8-flash-tts': 'Studio quality. Costs more.' };
  const GEMINI_WHY_LONG = {
    'gemini-3.8-flash-lite-tts': 'The quick, cheaper one: good for everyday replies.',
    'gemini-3.8-flash-tts': "Google's best voice quality, with more feeling in it.",
  };
  const geminiPrice = (c) => `About $${(c.per10s * 120).toFixed(2)} per 100 replies, billed to your Google AI Studio account (it has a free tier).`;
  const where = () => (state?.os === 'mac' ? 'a private file in the Roamies folder' : state?.os === 'win' ? 'Windows, encrypted for your account' : state?.os === 'linux' ? 'your keyring' : 'this computer');

  const paths = {
    close: 'M6 6l12 12M18 6L6 18',
    down: 'M6 9l6 6 6-6',
    next: 'M9 5l7 7-7 7',
    send: 'M12 19V5M5 12l7-7 7 7',
    plus: 'M5 12h14M12 5v14',
    home: 'M3 10l9-8 9 8v10a1 1 0 01-1 1h-5v-7H9v7H4a1 1 0 01-1-1Z',
    memory: 'M5 3h14v18l-7-5-7 5z',
    abilities: 'M12 2c1 7 3 9 10 10-7 1-9 3-10 10-1-7-3-9-10-10 7-1 9-3 10-10Z',
    list: 'M10 6h11M10 12h11M10 18h11M3 6l1.2 1.2L7 4.5M3 12l1.2 1.2L7 10M3 18l1.2 1.2L7 16',
    snap: 'M8 3H4a1 1 0 00-1 1v4M16 3h4a1 1 0 011 1v4M21 16v4a1 1 0 01-1 1h-4M8 21H4a1 1 0 01-1-1v-4M9 12h6m-3-3v6',
    ask: 'M5 4h14a2 2 0 012 2v10a2 2 0 01-2 2h-9l-6 4v-4a2 2 0 01-1-2V6a2 2 0 012-2Z',
    chat: 'M5 4h14a2 2 0 012 2v10a2 2 0 01-2 2h-9l-6 4v-4a2 2 0 01-1-2V6a2 2 0 012-2ZM8 9h8M8 13h5',
    globe: 'M22 12a10 10 0 11-20 0 10 10 0 0120 0M2 12h20M12 2c-6 4-6 16 0 20 6-4 6-16 0-20',
    screen: 'M3 4h18v13H3zM12 17v4M8 21h8',
    bad: 'M22 12a10 10 0 11-20 0 10 10 0 0120 0M12 7v6m0 4v.1',
    power: 'M12 2v9M7 5a9 9 0 1010 0',
    update: 'M20 5v6h-6M4 19v-6h6M20 11a8 8 0 00-15-3m-1 5a8 8 0 0015 3',
    stop: 'M5 5h14v14H5z',
    mic: 'M12 3a3 3 0 00-3 3v5a3 3 0 006 0V6a3 3 0 00-3-3ZM5.500 11a6.500 6.500 0 0013 0M12 17.500V21',
    folder: 'M3 6h7l2 2h9v12H3zM3 6V4h7l2 2',
    connect: 'M9 8l6 8M7 3l4 4-4 4-4-4zM17 13l4 4-4 4-4-4z',
    moon: 'M20 15A9 9 0 019 4a9 9 0 1011 11Z',
    gear: 'M12 8a4 4 0 100 8 4 4 0 000-8M10 2h4l1 4 4 1 3 5-3 5-4 1-1 4h-4l-1-4-4-1-3-5 3-5 4-1z',
    camera: 'M3 7h4l2-3h6l2 3h4v13H3zM12 17a4 4 0 100-8 4 4 0 000 8',
  };
  const icon = (name) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', paths[name]); svg.append(path);
    return svg;
  };
  for (const [page, pic] of [['home', 'home'], ['chat', 'chat'], ['memory', 'memory'], ['abilities', 'abilities'], ['activity', 'list']]) $(`nav-${page}`).prepend(icon(pic));
  $('head-quit').prepend(icon('power'));
  $('head-model').append(icon('down'));
  $('head-accounts').onclick = () => { ui.tabs.model = 'accounts'; show('model', true); };
  const pickModel = (e) => act(`model:${e.target.value}`);
  $('model-picker').addEventListener('change', pickModel);
  let pickerKey;
  function syncModelPicker() {
    const current = defaultModel();
    const available = state.providers.filter(p => p.on && p.models.length);
    $('model-picker').disabled = !!state.busy;
    $('head-model').hidden = !available.length;
    $('head-accounts').hidden = !!available.length;
    // Leave an open native menu alone when only status or activity changes.
    const key = JSON.stringify([current, available.map(p => [p.id, p.label, p.models.map(m => [m.id, m.name])])]);
    if (key !== pickerKey) {
      $('model-picker').replaceChildren(...defaultOptions(current));
      pickerKey = key;
    }
  }
  // ---------------------------------------------------------------- header
  function head() {
    const s = state.status;
    const now = $('now');
    now.dataset.state = s.state;
    const progress = state.loggingIn && s.text.match(/(\d+)%/);
    let status = !state.loggingIn || state.busy ? s.text : progress ? `↓ ${progress[1]}%`
      : /browser/i.test(s.text) ? 'Use browser' : 'Signing in…';
    // The one interaction state (interactionstate.mjs): when ready but listening or speaking, say so; the busy text already says what it's doing.
    const ix = state.interaction;
    if (s.state === 'ready' && ix && ix.state && ix.state !== 'idle') status = { listening: 'Listening…', thinking: 'Thinking…', speaking: 'Speaking…', executing: ix.label || 'Working…' }[ix.state] ?? status;
    if (ix?.state) now.dataset.ix = ix.state; else delete now.dataset.ix;
    if ($('status-text').textContent !== status) $('status-text').textContent = status;
    // The workspace, as a small badge beside the status (nothing in everyday).
    const wsName = state.workspace && state.workspace.id !== 'everyday' ? state.workspace.name : '';
    const badge = $('ws-badge');
    if (badge && badge.textContent !== wsName) { badge.textContent = wsName; badge.hidden = !wsName; }
    if (status !== s.text || clipped($('status-text'))) now.dataset.tip = s.text;
    else delete now.dataset.tip;
    now.setAttribute('aria-label', s.text);
    syncModelPicker();
    const model = state.hybrid?.active ? `${modelName(state.hybrid.active)} (this job)` : state.model?.name || 'Pick a model';
    if ($('model-name').textContent !== model) $('model-name').textContent = model;
    if (state.busy) $('head-model').dataset.tip = 'Wait for my reply before switching models.';
    else if (clipped($('model-name'))) $('head-model').dataset.tip = model;
    else delete $('head-model').dataset.tip;
    updateButton();
    react();
    // The sidebar marks a page that needs you: no account to answer with.
    mark('model', s.state === 'off' ? 'not signed in' : null);
  }
  // One button for updates, updated in place (not rebuilt) so it keeps focus: Check for updates, then Update to x
  // (it downloads, installs and restarts), then Done. "Up to date" shows for a few seconds after a check.
  const FRESH = 6000;
  let freshTimer = 0;
  function updateButton() {
    const u = state.update, b = $('head-update'), v = u.available;
    const fresh = u.result?.ok && Date.now() - (u.result.at ?? 0) < FRESH;
    const [label, aria, kind, off] =
      u.done ? ['Done', `Roamies ${u.done} is installed. Restarting`, 'ghost', true]
      : u.installing ? ['Updating…', `Installing Roamies ${v}`, 'ghost', true]
      : v ? (u.page ? [`Get ${v}`, `Open the download page for Roamies ${v}`, 'primary', false] : [`Update to ${v}`, `Install Roamies ${v} and restart`, 'primary', false])
      : u.checking ? ['Checking…', 'Checking for updates', 'ghost', true]
      : fresh ? ['Up to date', `Roamies ${state.version} is up to date`, 'ghost', true]
      : u.result ? ['Check again', "Couldn't check for updates. Check again", 'ghost', false]
      : ['Check for updates', 'Check for updates', 'ghost', false];
    b.hidden = false; b.disabled = off;
    if (b.getAttribute('aria-label') !== aria) {
      b.replaceChildren(label === 'Check for updates' ? icon('update') : el('span', { textContent: label }));
    }
    b.className = kind;
    b.setAttribute('aria-label', aria);
    b.dataset.tip = u.result && !u.result.ok && !v && !u.checking ? u.result.error || aria : aria;
    clearTimeout(freshTimer);
    if (fresh) freshTimer = setTimeout(() => state && updateButton(), FRESH - (Date.now() - u.result.at) + 50);
  }
  $('head-update').addEventListener('click', () => act(state?.update?.available ? 'install_update' : 'update'));
  // Quit asks first: the first press turns it into Confirm for 4 s, the second quits.
  const quitB = $('head-quit');
  let quitTimer = 0;
  const unarmQuit = () => { clearTimeout(quitTimer); quitB.setAttribute('aria-pressed', 'false'); quitB.setAttribute('aria-label', 'Quit Jarvis'); };
  quitB.addEventListener('click', () => {
    if (quitB.getAttribute('aria-pressed') === 'true') { unarmQuit(); act('quit'); return; }
    quitB.setAttribute('aria-pressed', 'true'); quitB.setAttribute('aria-label', 'Confirm: quit Jarvis');
    quitTimer = setTimeout(unarmQuit, 4000);
  });
  const closeB = $('head-close');
  closeB.append(icon('close'));
  closeB.addEventListener('click', hide);
  function mark(page, why) {
    const b = $(`nav-${page}`);
    b.classList.toggle('flag', !!why);
    let sr = b.querySelector('.sr-only');
    if (why && !sr) b.append(sr = el('span', { className: 'sr-only' }));
    if (sr) { if (why) sr.textContent = ` (${why})`; else sr.remove(); }
  }

  // ---------------------------------------------------------------- live Roamies
  // The same LED renderer as on the desktop and in the setup guide, drawn small: one in the header (the Roamie
  // you have, reacting to what's going on) and one per look on the Appearance page. One loop draws them all,
  // only while the panel is up and each canvas is on screen.
  const LED = [[4, 16, 18], [14, 92, 96], [40, 196, 184], [120, 255, 226], [230, 255, 250]];
  const live = new Set();
  let pointer = null; // the cursor in page px, for their eyes
  addEventListener('pointermove', (e) => { pointer = [e.clientX, e.clientY]; }, { passive: true });
  document.addEventListener('mouseleave', () => { pointer = null; });
  const ACT_SECS = { hype: 2.8, upset: 3.4, wave: 3.1, remind: 3.1, motivate: 3.1 };
  const POSES = {
    think: (t) => ({ arms: 1, tl: [-0.08, 0.5 + Math.sin(t * 2) * 0.03], tr: [0.98, 0.34], mouth: Math.sin(t * 0.9) > 0.6 ? 'o' : 'flat', brow: 'raised' }),
    concerned: () => ({ arms: 0.7, tl: [-0.45, 0.95], tr: [0.45, 0.95], mouth: 'frown', brow: 'raised' }),
  };
  // A Roamie on a canvas of w×h CSS px: the one on screen at half scale (the app's unit, every dot half size), so
  // each size shows its own art (the full face, the small one, the pointer) at its real size next to the others.
  const ZOOM = 0.5, UNIT = 340;
  function liveRoamie(canvas, w, h, { look = 'classic', y = 0.56, form = 'default' } = {}) {
    if (!window.Roamie?.ditherKit) return null;
    const dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    const z = ZOOM, unit = UNIT;
    w /= z; h /= z;
    const env = {
      w, h, dpr, t: 0, unit, transparent: true, spawn: { x: w / 2, y: h * y },
      safe: { left: 0, right: 0, top: 0, bottom: 0 }, mouse: { x: w / 2, y: h * y, inside: false, active: false }, sleepy: 0, reduced: REDUCED.matches,
    };
    let K = null, clock = 0, actUntil = 0;
    const me = {
      pose: null, look, form,
      kit: Roamie.ditherKit({
        id: 'panel', label: 'Panel', compactReactions: true, matrix: true, pixel: 1.3, glow: 0.55, speed: 80, pal: LED,
        // busy: no acts of its own; pose: whatever's going on, except while it's acting something out.
        plugin: (kit) => { K = kit; return { busy: () => true, pose: () => (clock < actUntil ? null : POSES[me.pose]?.(clock) ?? null) }; },
      }).create(env),
      act(name) { if (!K || REDUCED.matches) return; K.startAct(name); actUntil = clock + (ACT_SECS[name] ?? 3); },
      setLook(l) { if (l === me.look) return; me.look = l; me.kit.setLook(l); },
      setForm(f) { if (f === me.form) return; me.form = f; me.kit.setForm(f); },
      appear(v = 'materialize') { me.kit.appear(REDUCED.matches ? 'crt' : v, w / 2, h * y); },
      step(dt) {
        clock += dt; env.t += dt; env.reduced = REDUCED.matches;
        // Eyes on the cursor, wherever it is in the panel; looking ahead when it's away.
        const r = canvas.getBoundingClientRect();
        if (pointer) Object.assign(env.mouse, { x: (pointer[0] - r.left) / z, y: (pointer[1] - r.top) / z, inside: true, active: true });
        else Object.assign(env.mouse, { x: w * 1.6, y: h * y, inside: true, active: true });
        me.kit.update(dt, env);
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.setTransform(dpr * z, 0, 0, dpr * z, 0, 0);
        ctx.save(); me.kit.draw(ctx, env); ctx.restore();
      },
    };
    me.kit.setLook(look); me.kit.setForm(form); me.kit.resize(env);
    me.kit.mover.anchor = { x: w / 2, y: h * y, r: 1.5 };
    me.kit.vanish(null, true);
    live.add({ me, canvas });
    return me;
  }
  let lastFrame = 0, frameRequest = null;
  const resumeAvatar=()=>{if(!frameRequest&&!document.hidden&&!state?.standby)frameRequest=requestAnimationFrame(loop);};
  document.addEventListener('visibilitychange',resumeAvatar);
  function loop(now) {
    frameRequest=null;
    if(document.hidden||state?.standby||$('frame').classList.contains('shut'))return;
    resumeAvatar();
    const dt = Math.min(1 / 30, (now - (lastFrame || now)) / 1000); lastFrame = now;
    if (document.hidden || $('frame').classList.contains('shut')) return;
    for (const { me, canvas } of live) if (canvas.isConnected && canvas.offsetParent) me.step(dt);
  }
  resumeAvatar();

  // Keep look changes in the avatar so the header doesn't reflow.
  // The same size and detail as the look tiles (fewer dots than that and the faces turn to noise).
  const avatar = liveRoamie($('avatar'), 100, 74, { y: 0.55 });
  const seen = { look: null, update: null, opened: 0 };
  // Announce updates without duplicating the visible update button.
  function quip(text) { $('saying').textContent = text; }
  function react() {
    if (!avatar) return;
    avatar.pose = state.busy ? 'think' : state.status.state === 'off' ? 'concerned' : null;
    avatar.setLook(state.look);
    if (seen.look && state.look !== seen.look) avatar.act('wave');
    avatar.setForm(state.size);
    if (state.update.available && state.update.available !== seen.update && seen.look) {
      avatar.act('hype'); quip(`Roamies ${state.update.available} is here!`);
    }
    seen.look = state.look; seen.update = state.update.available;
  }

  // ---------------------------------------------------------------- Home
  let question = '', request = 0, pending = null, usageOpen = false;
  function asked(id, error) {
    if (!pending || pending.id !== id) return;
    const p = pending;
    clearTimeout(p.timer);
    if (!error) { if (p.chat) { if (chatInput && chatInput.value === p.draft) { chatInput.value = ''; growChat(); } } else if (question === p.draft) question = ''; }
    pending = null;
    if (p.chat) { if (tab === 'chat') render(); } else if (tab === 'home') render('question');
    if (error) note(error, true);
    else if (!p.chat) hide(); // a question from Home steps aside; the Chat tab stays so the answer can be read
  }
  function submitQuestion(e) {
    e.preventDefault();
    if (state.busy || pending) return;
    const text = question.trim();
    if (!text) return $('question').focus();
    if (state.status.state === 'off') return show('model', true);
    const id = ++request;
    pending = { id, draft: question, timer: setTimeout(() => asked(id, 'No confirmation. Check recent activity before retrying.'), 10000) };
    render('question');
    invoke('sidecar_send', { msg: { type: 'panel_ask', id, text } })
      .catch(() => asked(id, 'Could not send your question. Try again.'));
  }
  // ---------------------------------------------------------------- Chat
  // The chat keeps the full reply. Speech follows the owner's existing Voice/Text preference.
  // the sidecar sends its last 30 messages (state.chat, only while this tab is open) and the turn running now. The input
  // is one element kept across renders so a draft, focus and the caret survive live updates.
  let chatInput = null, chatSig = '',chatFollow=true;
  function submitChat(e) {
    e?.preventDefault();
    if (!state || pending) return;
    const text = chatInput.value.trim();
    if (!text) return chatInput.focus();
    const id = ++request;
    pending = { id, draft: chatInput.value, chat: true, timer: setTimeout(() => asked(id, 'No confirmation. Check recent activity before retrying.'), 10000) };
    chatControls();
    invoke('sidecar_send', { msg: { type: 'panel_ask', id, text, chat: true } })
      .catch(() => asked(id, 'Could not send your message. Try again.'));
  }
  const localOpens = {model:'Open my last model', video:'Open my last video', build:'Open my last build', report:'Open my goal report'};
  const chatRows = () => {
    const msgs = state.chat?.messages ?? [];
    return msgs.length ? msgs.map((m) => el('li', { className: `msg ${m.role === 'user' ? 'me' : 'bot'}${m.pending ? ' pending' : ''}` },
      el('span', { className: 'sr-only', textContent: m.role === 'user' ? 'You: ' : `${state.name}: ` }), el('p', { dir: 'auto', textContent: m.text }),
      ...(m.preview?[el('details',{},el('summary',{textContent:'Preview · '+m.preview.kind}),
        el('h3',{textContent:m.preview.title}),el('p',{textContent:m.preview.intro}),
        el('ol',{},m.preview.items.map(t=>el('li',{textContent:t}))))]:[]),
      ...(Object.hasOwn(localOpens,m.open)||/^(?:result|build)-[a-f0-9]{8}$/.test(m.open) ? [el('button',{type:'button',className:'px btn','aria-label':localOpens[m.open]||(m.open.startsWith('result-')?'Open result':'Open build'),textContent:'Open',on:{click:()=>{
        if (/^build-[a-f0-9]{8}$/.test(m.open)) return send({type:'panel_preview',ref:m.open.slice(6)});
        if (chatInput.value.trim() || pending || state.busy) return chatInput.focus();
        chatInput.value=localOpens[m.open]||m.open.replace(/^(build|result)-/,'Open $1 ');submitChat();
      }}})] : [])))
      : [el('li', { className: 'chat-empty', textContent: `Start a conversation with ${state.name}.` })];
  };
  // Busy: the indicator and Stop show, and sending waits.
  function chatControls() {
    const busy = state.busy;
    $('chat-busy').hidden = !(busy||state.localWork);
    $('chat-busy').textContent=state.localWork||state.name+' is working…';
    $('chat-stop').hidden = !(busy||state.localWork);
    $('chat-send').disabled = !!pending;
    chatInput.placeholder = busy ? `Ask ${state.name} to switch tasks…` : `Message ${state.name}…`;
  }
  // While the talk is short: a few things to ask. Pressing one only writes it in the box.
  const IDEAS = ['Goal mode for 2 hours, ', 'Live guide, ', 'Build a website for ', 'Make a 3D model of ', 'Make a motion graphics video about ', 'Local commands', 'New tools'];
  const chatIdeas = () => el('div', { id: 'chat-ideas', className: 'chat-ideas', hidden: (state.chat?.messages?.length ?? 0) > 3 }, el('h2', { textContent: 'Try asking' }),
    ...IDEAS.map((t) => el('button', { type: 'button', 'data-k': `idea:${t}`, textContent: t.endsWith(' ') ? `${t}…` : t, on: { click: () => { chatInput.value = t; growChat(); chatInput.focus(); } } })));
  // The list is rebuilt only when its messages changed, and kept at the newest one.
  function updateChat() {
    const sig = JSON.stringify([state.name, state.chat?.messages ?? null]), list = $('chat-list');
    if (sig !== chatSig) { chatSig = sig; list.replaceChildren(...chatRows()); list.scrollTop = list.scrollHeight; $('chat-ideas').hidden = (state.chat?.messages?.length ?? 0) > 3; }
    chatControls(); workspaceUi?.chrome(tab);if(chatFollow)requestAnimationFrame(()=>{const l=$('chat-list');if(l&&chatFollow)l.scrollTop=l.scrollHeight;});const listen=$('workspace-listening');if(listen)listen.textContent=state.openLine?.on?'Listening':state.localWork||state.status?.text||'Ready when you are';
  }
  // One line to start with, taller as he writes (max-height stops it, then it scrolls).
  function growChat() { if (!chatInput) return; chatInput.style.height = 'auto'; if (chatInput.value && chatInput.scrollHeight) chatInput.style.height = `${chatInput.scrollHeight}px`; }
  function chatPage() {
    if (!chatInput) {
      chatInput = el('textarea', { id: 'chat-input', rows: 1, maxLength: 2000, dir: 'auto', autocomplete: 'off' });
      let warmAt=0;
      const prepare=()=>{const now=Date.now();if(now-warmAt<15000)return;warmAt=now;send({type:'prepare_chat'});};
      chatInput.addEventListener('focus',prepare);
      chatInput.addEventListener('input',()=>{growChat();prepare();});
      // Enter sends, Shift+Enter is a new line (and Enter while composing with an input method is left alone).
      chatInput.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) submitChat(e); });
    }
    chatInput.setAttribute('aria-label', `Message ${state.name}`);
    chatSig = JSON.stringify([state.name, state.chat?.messages ?? null]);
    chatFollow=true;
    const list = el('ol', { on:{scroll:e=>{const l=e.target;chatFollow=l.scrollHeight-l.scrollTop-l.clientHeight<40;}},id: 'chat-list', className: 'chat-list', role: 'log', tabIndex: 0, 'aria-label': `Conversation with ${state.name}` }, ...chatRows());
    const page = el('div', { className: 'chat' }, ...(window.PanelWorkspace?[el('div',{className:'workspace-chat-lead'},el('div',{className:'workspace-orb','aria-hidden':'true'}),el('div',{},el('h2',{textContent:(new Date().getHours()<12?'Good morning':new Date().getHours()<18?'Good afternoon':'Good evening')+', sir'}),el('p',{id:'workspace-listening',textContent:state.openLine?.on?'Listening':'Ready when you are'})))]:[]),list, chatIdeas(),
      el('p', { id: 'chat-busy', className: 'chat-busy', role: 'status', hidden: !(state.busy||state.localWork), textContent: state.localWork||`${state.name} is working…` }),
      el('form', { className: 'chat-box', on: { submit: submitChat } }, chatInput,
        ...(window.PanelWorkspace?[el('button',{type:'button',className:'px btn ghost','aria-label':'Talk to Jarvis',on:{click:()=>act('openline')}},icon('mic'))]:[]),
        el('button', { id: 'chat-stop', className: 'px btn ghost', type: 'button', hidden: !(state.busy||state.localWork), 'data-k': 'chat-stop', 'aria-label': `Stop ${state.name}`, title: `Stop ${state.name}`, on: { click: () => act('stop') } }, icon('stop')),
        el('button', { id: 'chat-send', className: 'px btn primary', type: 'submit', disabled: !!pending, 'data-k': 'chat-send', 'aria-label': 'Send message' }, icon('send'))));
    chatInput.placeholder = state.busy ? `Ask ${state.name} to switch tasks…` : `Message ${state.name}…`;
    setTimeout(() => { const l = $('chat-list'); if (tab === 'chat' && l) l.scrollTop = l.scrollHeight; }, 0); // newest at the bottom once it is laid out
    return [page];
  }
  // The camera button: off at every start, on until pressed again or a quiet spell passes. The red dot and "on" show it.
  const cameraButton = () => el('button', { type: 'button', className: `cam${state.camera ? ' on' : ''}`, 'data-k': 'camera', 'aria-pressed': String(!!state.camera),
    title: state.camera ? 'Camera on: press to turn it off' : 'Turn the camera on so I can see', on: { click: () => send({ type: 'camera_toggle', on: !state.camera }) } },
    icon('camera'), state.camera ? 'Camera on' : 'Camera', state.camera ? el('i', { className: 'cam-dot', 'aria-hidden': 'true' }) : null);
  // Transcribe: his words are typed where his cursor is, instead of being a request.
  const transcribeButton = () => el('button', { type: 'button', className: `cam${state.transcribe ? ' on' : ''}`, 'data-k': 'transcribe', 'aria-pressed': String(!!state.transcribe),
    title: state.transcribe ? 'Stop typing what I say' : 'Type what I say where my cursor is, instead of treating it as a request', on: { click: () => send({ type: 'transcribe_toggle', on: !state.transcribe }) } },
    icon('chat'), state.transcribe ? 'Transcribing: on' : 'Transcribe');
  // Screen sharing with Live: only with a Live model; it switches itself off after 10 minutes.
  const screenShareButton = () => el('button', { type: 'button', className: `cam${state.screenShare ? ' on' : ''}`, 'data-k': 'screenshare', 'aria-pressed': String(!!state.screenShare),
    title: state.screenShare ? 'Sharing my screen with Live: press to stop' : 'Let Live watch my screen (off by itself after 10 minutes)', on: { click: () => send({ type: 'screen_share_toggle', on: !state.screenShare }) } },
    icon('screen'), state.screenShare ? 'Screen on' : 'Screen', state.screenShare ? el('i', { className: 'cam-dot', 'aria-hidden': 'true' }) : null);
  const guideButton = () => el('button', { type: 'button', className: 'cam on', 'data-k': 'coach-stop', title: 'Stop guide mode (I stop looking at your screen)',
    on: { click: () => send({ type: 'coach_stop' }) } }, state.coach.paused ? 'Guide paused (password)' : 'Guide on', ' · Stop', el('i', { className: 'cam-dot', 'aria-hidden': 'true' }));
  function home() {
    const mac = state.os === 'mac', disabled = state.busy || !!pending;
    const quick = (name, label, id = name, away = true, off = false) =>
      el('button', { type: 'button', title: label, 'data-k': id, disabled: off, on: { click: () => act(id, away) } }, icon(name), label);
    const input = el('input', { id: 'question', value: question, autocomplete: 'off', maxLength: 2000, dir: 'auto',
      placeholder: state.busy ? state.status.text : `Ask ${state.name}…`, 'aria-label': `Ask ${state.name}`,
      on: { input: (e) => { question = e.target.value; } } });
    return [
      el('div', { className: 'composer' },
        el('form', { className: 'ask-box', on: { submit: submitQuestion } }, input,
          state.askKeys && !state.busy ? el('kbd', { textContent: state.askKeys, title: 'Tap anywhere to ask' }) : null,
          state.openLine ? el('button', { className: `mic${state.openLine.on ? ' on' : ''}`, type: 'button', 'data-k': 'openline', 'aria-pressed': String(!!state.openLine.on), 'aria-label': state.openLine.on ? 'Stop listening' : 'Talk freely', 'data-tip': state.openLine.on ? 'Listening until you press this, or say “stop listening”' : 'Talk as long as you like. Jarvis acts while you speak.', on: { click: () => act('openline') } }, icon('mic')) : null,
          el('button', { className: 'px btn primary', type: 'submit', 'data-k': 'send', disabled,
            'aria-label': state.status.state === 'off' ? 'Sign in to ask' : 'Send question' }, icon('send'))),
        !state.dash || state.dash.area === 'home' ? el('div', { className: 'quick' },
          (state.snap ?? mac) ? quick('snap', 'Ask about an area') : null,
          state.dash ? null : quick('list', 'Show list'), // the dashboard has it on screen (To do)
          state.busy ? quick('stop', 'Stop', 'stop', false) : quick('plus', 'New chat', 'new', false, !state.canNew),
          cameraButton(),
          transcribeButton(),
          state.screenShareOk ? screenShareButton() : null,
          state.coach ? guideButton() : null,
          mac ? null : quick('screen', `Show ${state.name}`, 'show')) : null),
      ...(state.dash && dashUi ? dashUi.screen() : [state.card ? taskCard() : null, state.recentActivity === false ? null : recentList()]),
      !state.dash || state.dash.area === 'home' ? usageGroup() : null,
    ];
  }
  // Tokens used over time: today's input, output and cache hits, the last week as bars, and the 7- and 30-day
  // totals. From usage.jsonl in the data folder, which only ever holds counts and timings.
  function usageGroup() {
    const u = state.usage ?? state.usageTotals?.month;
    if (!u || (!u.requests && !u.tokens)) return null;
    const card = (name, value) => el('div', { className: 'usage-card' },
      el('span', { className: 'k', textContent: name }),
      el('span', { className: 'v', textContent: value }));
    const days = (state.usageHistory ?? []).slice(-7);
    const max = Math.max(1, ...days.map((d) => d.tokens));
    const week = state.usageTotals?.week, month = state.usageTotals?.month;
    const totals = week && month ? `7 days ${tokens(week.tokens)} · 30 days ${tokens(month.tokens)}` : state.usage ? 'Today' : '30 days';
    // The week as one row of short columns, so Recent keeps its room on Home; each day's count is in its tooltip.
    const day = (d) => {
      const name = new Date(`${d.day}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short' }), said = `${name}: ${tokens(d.tokens)} tokens`;
      const bar = el('span', { className: 'usage-bar' });
      bar.style.height = d.tokens ? `${Math.max(8, Math.round((d.tokens / max) * 100))}%` : '0';
      return el('span', { className: 'usage-day', 'data-tip': said },
        el('span', { className: 'usage-track', 'aria-hidden': 'true' }, bar),
        el('span', { className: 'sr-only', textContent: said }));
    };
    const toggle = () => {
      usageOpen = !usageOpen;
      render('tokens');
      if (usageOpen) $('usage-details').scrollIntoView({ block: 'nearest' });
    };
    return el('div', { className: 'usage-group' },
      el('button', { type: 'button', className: 'usage-row', 'data-k': 'tokens', 'aria-expanded': String(usageOpen),
        'aria-controls': 'usage-details', on: { click: toggle } },
        el('strong', { textContent: 'Tokens' }),
        el('span', { textContent: `${tokens(u.tokens)} ${state.usage ? 'today' : 'in 30 days'}` }),
        el('span', { className: 'usage-week', 'aria-hidden': 'true' }, days.map(day)), icon('down')),
      el('div', { className: 'group', id: 'usage-details', hidden: !usageOpen },
        el('p', { className: 'why', textContent: totals }),
        el('div', { className: 'usage-cards' }, card('Input', tokens(u.input)), card('Output', tokens(u.out)),
          card('Cache hits', tokens(u.cacheRead)), card('Requests', String(u.requests))),
        // Only with a second Google key saved (sidekick.mjs, googleKey): how today's questions were shared between the two.
        state.usage && (u.key1 || u.key2) ? el('p', { className: 'why', textContent: `Google keys today: ${u.key1} on the first, ${u.key2} on the second. Subagents are not counted.` }) : null));
  }
  // The task card: the request, each step with its honest result, elapsed time and the end label.
  function taskCard() {
    const c = state.card, secs = Math.max(0, Math.round(c.elapsedMs / 1000));
    const mark = { done: 'Done', unconfirmed: 'Not confirmed', failed: 'Failed', running: 'Working' };
    const row = (s) => el('li', { className: `item ${s.status === 'failed' ? 'bad' : 'did'}` },
      el('span', { className: 'text', dir: 'auto', textContent: s.note && s.status === 'failed' ? `${s.label}: ${s.note}` : s.label }),
      el('span', { className: 'meta', textContent: mark[s.status] ?? '' }));
    return el('div', { className: 'feed', id: 'task-card' },
      el('div', { className: 'ghead' }, el('h2', { textContent: c.title }), el('span', { className: 'meta', textContent: `${secs}s` })),
      el('ul', { className: 'list', 'aria-label': 'Task steps' }, c.steps.map(row)),
      el('p', { className: 'why', textContent: c.endLabel ?? (c.current ? `${c.current}…` : 'Working on it…') }));
  }
  function recentList() {
    const row = (r) => el('li', { className: `item ${r.kind}` },
      icon(r.kind === 'bad' ? 'bad' : r.kind === 'ask' ? 'ask' : 'abilities'),
      el('span', { className: 'text', dir: 'auto', textContent: r.kind === 'ask' ? `“${r.text}”` : r.text }),
      el('span', { className: 'meta', textContent: ago(r.at) }));
    return el('div', { className: 'feed' }, el('div', { className: 'ghead' }, el('h2', { textContent: 'Recent activity' })),
      state.recent.length ? el('ul', { id: 'activity', className: 'list', tabIndex: 0, 'aria-label': 'Recent activity' }, state.recent.map(row))
        : el('p', { className: 'empty', textContent: EMPTY }));
  }

  // ---------------------------------------------------------------- pages of a long list
  // As many rows as fit (measured after drawing, see fit()), the rest a page away with the arrows in the footer.
  const EMPTY = 'Nothing yet…';
  // pin: the index of a row that must stay in view (an open key field), whatever page that puts it on.
  function paged(key, items, row, { label, empty = EMPTY, id, pin = -1 } = {}) {
    const box = el('div', { className: 'pagebox', 'data-pager': key, 'data-pin': pin, id },
      items.length ? el('ul', { className: 'list', 'aria-label': label }, items.map(row)) : el('p', { className: 'empty', textContent: empty }));
    // Reserve the arrows' space before measuring, including a wrapped footer at larger text sizes.
    return { box, nav: items.length > 1 ? pager(key, [0, 1], 0, label) : null };
  }
  function pager(key, starts, pg, label) {
    const pages = starts.length;
    const go = (d) => {
      ui.pg[key] = starts[pg + d]; disarm();
      if (key === 'accounts') ui.key = null;
      // Keep focus on an arrow that still works at the end of the list.
      const edge = pg + d === 0 || pg + d === pages - 1;
      refresh(`${key}:${edge ? (d < 0 ? 'next' : 'prev') : d < 0 ? 'prev' : 'next'}`);
      const area = $('pane-' + tab).querySelector('.page-body');
      area.scrollTop = area.scrollHeight > area.clientHeight ? area.querySelector('.pagebox').offsetTop : 0;
    };
    return el('div', { className: 'pager', role: 'group', 'aria-label': `${label}: page ${pg + 1} of ${pages}` },
      btn('‹', () => go(-1), { kind: 'ghost mini', k: `${key}:prev`, disabled: pg === 0, aria: 'Previous page' }),
      el('span', { className: 'pnum', textContent: `${pg + 1} / ${pages}`, 'aria-hidden': 'true' }),
      btn('›', () => go(1), { kind: 'ghost mini', k: `${key}:next`, disabled: pg === pages - 1, aria: 'Next page' }));
  }
  // The page's footer: something about the whole list on the left, the arrows on the right; none when both are empty.
  const foot = (left, nav, id) => (left || nav ? el('div', { className: 'pfoot', id }, el('div', { className: 'pfoot-l' }, left), nav) : null);
  // Pack whole rows using their actual height. Only an oversized row or expanded form needs to scroll.
  function fit() {
    const area = $('pane-' + tab).querySelector('.page-body');
    const box = area?.querySelector('.pagebox'), list = box?.querySelector('.list');
    if (!list || list.children.length < 2) {
      if (box) ui.pg[box.dataset.pager] = 0;
      return;
    }
    const key = box.dataset.pager, pin = Number(box.dataset.pin);
    const rows = [...list.children], room = area.clientHeight - box.offsetTop - 1 - (parseFloat(getComputedStyle(box.parentElement).paddingBottom) || 0); // the card the list is in ends below it
    const starts = [0];
    let top = rows[0].offsetTop;
    for (let i = 1; i < rows.length; i++) {
      if (rows[i].offsetTop + rows[i].offsetHeight - top > room) {
        starts.push(i);
        top = rows[i].offsetTop;
      }
    }
    // Keep the first visible item (or the open account) on screen across size changes.
    const anchor = pin >= 0 ? pin : ui.pg[key] ?? 0;
    const pg = starts.findLastIndex(start => start <= anchor);
    ui.pg[key] = pin >= 0 ? pin : starts[pg];
    list.replaceChildren(...rows.slice(starts[pg], starts[pg + 1]));
    const footer = area.nextElementSibling, nav = footer.querySelector('.pager');
    if (starts.length > 1) nav.replaceWith(pager(key, starts, pg, list.getAttribute('aria-label')));
    else if (footer.querySelector('.pfoot-l').childElementCount) nav.remove();
    else footer.remove();
  }

  // ---------------------------------------------------------------- Memory
  // Two tabs, What I remember and Commitments, each a page at a time; Get to know me at the end of the tab row.
  function memory() {
    const on = ui.mtab === 'commits' ? 'commits' : 'facts';
    return [
      el('div', { className: 'mhead' },
        tabRow('Memory', 'mem-panel', [['facts', 'What I remember'], ['commits', 'Commitments']], on, (id) => { ui.mtab = id; }),
        link('Get to know me', () => act('intro', true), { k: 'intro', disabled: state.intro })),
      ...(on === 'commits' ? commitList() : factList()),
    ];
  }
  // ---------------------------------------------------------------- Abilities
  // What I can do beyond talking, a tab each: skills I know, apps I'm connected to, and what I do on my own.
  const ABILITY_TABS = [['skills', 'Skills'], ['connections', 'Connections'], ['routines', 'Routines']];
  function abilitiesPage() {
    const t = pageTab('abilities', ABILITY_TABS);
    const head = el('div', { className: 'mhead' }, tabRow('Abilities', 'ab-panel', ABILITY_TABS, t, (id) => { ui.tabs.abilities = id; }));
    const { body, foot: end } = t === 'connections' ? connectionsTab() : t === 'routines' ? routinesTab() : skillList();
    return [head, tabPanel('ab-panel', t, ...body), end];
  }
  // How-tos I learned (by asking me to remember how, or on my own after a long task that worked). View opens the file;
  // Remove, like the other Abilities tabs (Forget is for what I remember about them).
  function skillList() {
    const k = state.skills ?? [];
    const { box, nav } = paged('skills', k, (x) => el('li', { className: 'item mem' },
      el('span', { className: 'text', dir: 'auto', title: x.description }, x.name, el('small', { textContent: x.description })),
      el('span', { className: 'row-btns' },
        link('View', () => act(`skill:view:${x.slug}`, true), { k: `skill:view:${x.slug}`, aria: `View the skill ${x.name}` }),
        armed('Remove', 'Confirm', `skill:forget:${x.slug}`, `skill:forget:${x.slug}`, `Remove the skill ${x.name}`))),
    { label: 'Skills', empty: `None yet. Say “remember how to do this” after I've done something.` });
    return { body: [el('div', { className: 'group paged' }, box)], foot: foot(k.length ? el('p', { className: 'usage', textContent: `${k.length} skill${k.length === 1 ? '' : 's'}` }) : null, nav) };
  }
  // Activity: what he asked for and what came of it, and whether everything Jarvis depends on is working. Read when the page opens.
  const STATUS = { done: 'Done', failed: 'Did not finish', stopped: 'Stopped', running: 'Working on it' };
  const when = (t) => { const a = ago(t); return /^\d/.test(a) ? `${a} ago` : a; };
  const lasted = (ms) => (ms < 1000 ? 'under a second' : ms < 60_000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60_000)} min`);
  function activityPage() {
    const tabs = [['tasks', 'Tasks'], ['check', 'Health check']], t = pageTab('activity', tabs), v = state.activityLog, again = btn('Check again', () => send({ type: 'dash', do: 'history' }), { kind: 'ghost', k: 'act-again' });
    const head = el('div', { className: 'mhead' }, tabRow('Activity', 'act-panel', tabs, t, (id) => { ui.tabs.activity = id; ui.task = null; }));
    if (!v) return [head, tabPanel('act-panel', t, el('p', { className: 'empty', textContent: 'Reading…' }))];
    if (t === 'check') {
      const items = v.health?.items ?? [], bad = items.filter((i) => i.status !== 'ok');
      const { box, nav } = paged('checks', [...bad, ...items.filter((i) => i.status === 'ok')], (i) => el('li', { className: `item mem${i.status === 'ok' ? '' : ' bad'}` }, el('span', { className: 'text' }, i.detail, i.fix ? el('small', { textContent: i.fix }) : null)), { label: 'Health check', empty: 'Nothing to check yet.' });
      return [head, tabPanel('act-panel', t, el('div', { className: 'group paged' }, el('div', { className: 'ghead' }, el('p', { role: 'status', textContent: bad.length ? `${bad.length} thing${bad.length === 1 ? ' needs' : 's need'} you. The rest works.` : 'Everything works.' })), box)), foot(again, nav)];
    }
    const one = ui.task ? v.tasks.find((x) => x.id === ui.task) : null, open = one && v.open?.id === one.id ? v.open : null;
    if (one) {
      const back = btn('Back to tasks', () => { ui.task = null; render(`task:${one.id}`); }, { kind: 'ghost', k: 'task-back' });
      const steps = paged('steps', open?.events ?? [], (e) => el('li', { className: `item mem${e.kind === 'error' ? ' bad' : ''}` }, el('span', { className: 'text', dir: 'auto', textContent: e.text }), e.at ? el('span', { className: 'meta', textContent: new Date(e.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) }) : null), { label: 'Steps', empty: open ? 'No steps were written down for this one.' : 'Reading…' });
      return [head, tabPanel('act-panel', t, el('div', { className: 'group paged' }, el('div', { className: 'ghead' }, el('h2', { dir: 'auto', textContent: one.text || 'A task' }), el('p', { textContent: `${STATUS[one.status] ?? one.status}, ${when(one.at)}${one.took == null ? '' : `, took ${lasted(one.took)}`}` })), open?.result ? el('p', { className: 'why wrap', dir: 'auto', textContent: open.result }) : null, steps.box)), foot(back, steps.nav)];
    }
    const { box, nav } = paged('tasks', v.tasks, (x) => el('li', { className: `item mem${x.status === 'failed' ? ' bad' : ''}` },
      el('span', { className: 'text', dir: 'auto' }, x.text || 'A task', el('small', { textContent: `${STATUS[x.status] ?? x.status}, ${when(x.at)}${x.source && x.source !== 'chat' ? `, ${x.source === 'schedule' || x.source === 'job' ? 'on a schedule' : `from ${x.source}`}` : ''}` })),
      el('span', { className: 'row-btns' }, link('View', () => { ui.task = x.id; send({ type: 'dash', do: 'history', id: x.id }); render('task-back'); }, { k: `task:${x.id}`, aria: `What happened in: ${x.text}` }))), { label: 'Tasks', empty: 'Nothing yet. What you ask for shows here with how it went.' });
    return [head, tabPanel('act-panel', t, el('div', { className: 'group paged' }, box)), foot(again, nav)];
  }
  function factList() {
    const f = state.facts, q = ui.q.trim().toLowerCase();
    const hits = q ? f.filter((x) => x.text.toLowerCase().includes(q)) : f;
    const { box, nav } = paged('facts', hits, (x) => el('li', { className: 'item mem' },
      el('span', { className: 'text', dir: 'auto', textContent: x.text, title: x.text }),
      el('span', { className: 'row-btns' }, armed('Forget', 'Confirm', `forget:${x.id}`, `forget:${x.id}`, `Forget: ${x.text}`))), { label: 'What I remember', empty: q ? `No match for "${ui.q.trim()}".` : 'Ask me to remember something, or choose “Get to know me”.', id: 'facts-box' });
    const search = f.length || q ? el('div', { className: 'find' }, el('span', { className: 'px field' },
      el('input', { type: 'search', id: 'find-facts', value: ui.q, placeholder: `Search ${f.length} memories`, 'aria-label': 'Search what I remember', 'data-k': 'find-facts', autocomplete: 'off', spellcheck: false,
        on: { input: (e) => { ui.q = e.target.value; ui.pg.facts = 0; refreshFacts(); }, keydown: (e) => { if (e.key === 'Escape' && ui.q) { e.preventDefault(); e.stopPropagation(); e.target.value = ui.q = ''; refreshFacts(); } } } }))) : null;
    return [
      el('div', { className: 'group paged', role: 'tabpanel', id: 'mem-panel', 'aria-labelledby': 'tab-facts' }, search, box),
      foot(f.length ? armed('Forget all', `Forget all ${f.length}`, 'forget-all', 'forgetall:yes', `Forget all ${f.length} things I remember`) : null, nav, 'facts-foot'),
    ];
  }
  // Searching redraws just the list and its footer, so the search field keeps its focus and caret.
  function refreshFacts(resetScroll = true) {
    const [panel, ft] = factList(), box = $('facts-box');
    if (!box) return render();
    box.replaceWith(panel.querySelector('#facts-box'));
    const old = $('facts-foot');
    if (old && ft) old.replaceWith(ft); else if (old) old.remove(); else if (ft) $('mem-panel').after(ft);
    fit();
    if (resetScroll) $('mem-panel').closest('.page-body').scrollTop = 0;
  }
  function commitList() {
    const { box, nav } = paged('commits', state.commitments, (x) => el('li', { className: 'item mem' },
      el('span', { className: 'text', dir: 'auto', title: x.text }, x.text, x.unread ? el('small', { className: 'late', textContent: 'Not yet read' }) : null, x.when ? el('small', { className: x.overdue ? 'late' : '', textContent: x.overdue ? `Overdue · ${x.when}` : x.when }) : null),
      el('span', { className: 'row-btns' },
        x.unread ? link('Mark read', () => act(`read:${x.id}`), { k: `read:${x.id}`, aria: `Mark read: ${x.text}` }) : armed('Done', 'Confirm', `done:${x.id}`, `done:${x.id}`, `Done: ${x.text}`),
        armed('Drop', 'Confirm', `drop:${x.id}`, `drop:${x.id}`, `Drop: ${x.text}`))), { label: 'Commitments', empty: 'No open commitments.' });
    const n = state.commitments.filter((x) => !x.unread).length, nu = state.commitments.length - n;
    return [el('div', { className: 'group paged', role: 'tabpanel', id: 'mem-panel', 'aria-labelledby': 'tab-commits' }, box), foot(n || nu ? el('p', { className: 'usage', textContent: `${n} open${nu ? ` · ${nu} not yet read` : ''}` }) : null, nav)];
  }
  // A page arrow: the search field (if it has focus) is kept by redrawing only the list.
  const refresh = (focusKey) => (tab === 'memory' && ui.mtab === 'facts' && document.activeElement?.id === 'find-facts' ? refreshFacts() : render(focusKey));

  // ---------------------------------------------------------------- Settings
  // A masked key field that opens in place. id: a provider, or a voice service ('fish', 'gemini'). kinds: the kinds of key it takes
  // (Kimi and Xiaomi: a plan key or a pay-per-token key), picked above the field; onsave gets the kind's id.
  function keyForm(id, label, onsave, kinds = null) {
    const kind = kinds?.find((x) => x.id === ui.kind[id]) ?? kinds?.[0];
    const name = kind?.label ?? label;
    const input = el('input', { type: 'password', id: `key-${id}`, autocomplete: 'off', spellcheck: false, placeholder: `${name} key`, 'aria-label': `${name} API key`, maxLength: 1000 });
    const save = () => { const v = input.value.trim(); if (!v) return input.focus(); onsave(v, kind?.id); input.value = ''; closeKey(); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); else if (e.key === 'Escape') { e.stopPropagation(); closeKey(); } });
    const row = el('div', { className: 'keyform', hidden: ui.key !== id, 'data-anim': `key-${id}` }, el('span', { className: 'px field' }, input), btn('Save', save, { k: `save:${id}` }));
    if (!kinds) return row;
    row.hidden = false; delete row.dataset.anim;
    return el('div', { className: 'keykinds', hidden: ui.key !== id, 'data-anim': `key-${id}` },
      picks(`${label} key type`, kinds.map((x) => [x.id, x.label]), kind.id, (v) => { ui.kind[id] = v; render(`kind-${id}:${v}`); }, `kind-${id}`,
        Object.fromEntries(kinds.map((x) => [x.id, x.billing]))),
      row);
  }

  const signIn = (p) => link('Sign in', () => act(`login:${p.id}`), { k: `login:${p.id}`, aria: `Sign in to ${p.label}`, disabled: !!state.loggingIn });
  const connect = (s) => link('Connect', () => act(`local:connect:${s.id}`), { k: `local:connect:${s.id}`, aria: `Connect ${s.label}` });
  const addKey = (p) => link(ui.key === p.id ? 'Cancel' : 'Add key', () => toggleKey(p.id), { k: `addkey:${p.id}`, aria: `Add ${p.label} API key` });

  // A connected account's key: replace it (saving under the same kind overwrites it), or add one next to a sign-in.
  const changeKey = (p) => link(ui.key === p.id ? 'Cancel' : p.keySaved ? 'Change key' : 'Add key', () => toggleKey(p.id),
    { k: `addkey:${p.id}`, aria: `${p.keySaved ? 'Change the' : 'Add a'} ${p.label} API key` });

  // Settings, one page per concern.
  const SIZE_TIPS = { default: 'My full size.', small: 'I shrink to half size.', cursor: 'I turn into a small arrow.' };
  // The runnable models, one optgroup per signed-in provider, values 'provider:modelId'; `current` is the selected one ('' for none).
  // text: also the models that can't see images, in their own group per provider (subagents only).
  const modelOptgroups = (current, text = false) => state.providers.filter((p) => p.on).flatMap((p) => [
    p.models.length ? el('optgroup', { label: p.label }, p.models.map((m) => el('option', { value: `${p.id}:${m.id}`, textContent: m.name, selected: `${p.id}:${m.id}` === current }))) : null,
    text && p.textModels?.length ? el('optgroup', { label: `${p.label}, text only` },
      p.textModels.map((m) => el('option', { value: `${p.id}:${m.id}`, textContent: m.name, selected: `${p.id}:${m.id}` === current }))) : null,
  ].filter(Boolean));
  const defaultModel = () => state.model ? `${state.model.provider}:${state.model.id}` : '';
  const defaultOptions = (model) => [
    ...(!model ? [el('option', { value: '', textContent: 'Pick a model', disabled: true, selected: true })] : []),
    ...modelOptgroups(model),
  ];
  // The model a 'provider:modelId' names (undefined when it isn't listed), and its display name (the raw id when it isn't).
  const findModel = (v) => {
    const i = v.indexOf(':');
    const p = i < 0 ? null : state.providers.find((x) => x.id === v.slice(0, i)), id = v.slice(i + 1);
    return p ? p.models.find((x) => x.id === id) ?? p.textModels?.find((x) => x.id === id) : undefined;
  };
  const modelName = (v) => findModel(v)?.name ?? v;
  // A model select with a first option `first` (value ''), for the value `current`; onpick gets the select element.
  const modelSelect = (aria, k, current, first, onpick, text = false) => el('span', { className: 'px field select' },
    el('select', { 'aria-label': aria, 'data-k': k, on: { change: (e) => onpick(e.target) } },
      el('option', { value: '', textContent: first, selected: !current }),
      modelOptgroups(current, text)));
  // Effort: how hard a model thinks before it answers. A model's `levels` are the thinking levels it supports (none: it
  // can't think). The stops are Off, then those levels; the automatic value ('') starts at the app default, 'low'.
  const EFFORT_NAMES = { off: 'Off', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra', max: 'Max', ultra: 'Ultra' };
  const EFFORT_HINT = 'Higher is smarter but slower.';
  const effortStops = (m) => (m?.levels?.length ? ['off', ...m.levels.filter((x) => x !== 'off')] : null);
  // Where a slider starts: the slot's level when its model has it, else low, else the model's lowest level.
  const effortStart = (stops, v) => stops.indexOf(stops.includes(v) ? v : stops.includes('low') ? 'low' : stops[1]);
  const effortHint = () => el('p', { className: 'why wrap effort-hint', textContent: EFFORT_HINT });
  // The Effort slider for a slot ('default', a job kind, 'backup1' or 'backup2') running `value` ('provider:modelId').
  // Nothing when no model is chosen; a note when the model can't think. hint: show the explanation under it.
  function effortRow(slot, value, hint = false) {
    const m = findModel(value);
    if (!m) return null;
    const stops = effortStops(m);
    const custom = state.localServers?.some((x) => x.custom && value.startsWith(`local:local/${x.id}/`));
    const change = (label) => link(label, () => act(`local:thinks:${m.id}`), { k: `thinks:${slot}`, aria: `${label} for ${m.name}` });
    if (!stops && custom) return el('p', { className: 'effort-none' }, 'Thinking not detected. ', change('Enable effort'));
    if (!stops) return el('p', { className: 'effort-none', textContent: "This model doesn't think." });
    const ticks = el('div', { className: 'effort-ticks', 'aria-hidden': 'true' }, stops.map((s, i) => { const t = el('span', { textContent: EFFORT_NAMES[s] ?? s }); t.style.setProperty('--i', i); return t; }));
    ticks.style.setProperty('--n', stops.length);
    // Moving the thumb (input) highlights its stop; letting go (change) sends it.
    const show = (i) => {
      range.style.setProperty('--p', i / (stops.length - 1));
      range.setAttribute('aria-valuetext', EFFORT_NAMES[stops[i]] ?? stops[i]);
      [...ticks.children].forEach((t, j) => t.classList.toggle('on', j === i));
    };
    const range = el('input', {
      type: 'range', className: 'effort-range', min: 0, max: stops.length - 1, step: 1, value: effortStart(stops, state.efforts?.[slot] ?? ''),
      'data-k': `effort_${slot}`, 'aria-label': `Effort for ${m.name}`,
      on: { input: (e) => show(Number(e.target.value)), change: (e) => act(`effort_${slot}:${stops[Number(e.target.value)]}`) },
    });
    show(Number(range.value));
    return el('div', { className: 'effort' }, el('p', { className: 'sub', textContent: 'Effort' }), range, ticks, hint ? effortHint() : null,
      m.thinkingOverride ? el('p', { className: 'effort-none' }, change('Use automatic detection')) : null);
  }
  function modelPage() {
    const on = state.providers.filter((p) => p.on);
    const model = defaultModel();
    const select = on.length ? el('span', { className: 'px field select' },
      el('select', { 'aria-label': 'Model', 'data-k': 'model', disabled: !!state.busy, on: { change: pickModel } }, defaultOptions(model))) : null;
    // The accounts, then each local server (Ollama, LM Studio, the ones added) and the Add a server row.
    const servers = state.localServers ?? [];
    if (ui.addSent != null && servers.length > ui.addSent) { ui.addSent = null; ui.add = { label: '', url: '', key: '', images: false }; if (ui.key === ADD) ui.key = null; }
    const accounts = [...state.providers.filter((p) => p.id !== 'local' && (p.on || p.method)), ...servers.map((x) => ({ ...x, server: true })), { id: ADD, add: true }];
    const { box, nav } = paged('accounts', accounts, (p) => (p.add ? addServerRow() : p.server ? serverRow(p) : el('li', { className: `acct${ui.key === p.id ? ' open' : ''}` },
      el('div', { className: 'setting' },
        // Connected: a lit dot by the name, its word in a tooltip (and for screen readers).
        el('span', { className: 'acct-name' }, p.label, p.on ? el('span', { className: 'led on', role: 'img', 'aria-label': p.method === 'local' ? 'Connected' : 'Signed in', 'data-tip': p.method === 'local' ? 'Connected' : 'Signed in' }) : null),
        p.on ? el('span', { className: 'links' },
          ui.key === p.id ? null : armed(p.signedIn && !p.keySaved ? 'Sign out' : 'Remove', 'Confirm', `signout:${p.id}`, `signout:${p.id}`, `Remove ${p.label} from Jarvis`),
          p.key ? changeKey(p) : null)
          : state.loggingIn === p.id ? el('span', { className: 'waiting', textContent: 'Signing in…' })
          : p.method === 'oauth' ? (p.key ? el('span', { className: 'links' }, signIn(p), addKey(p)) : signIn(p))
          : addKey(p)),
      p.method === 'key' || p.key ? keyForm(p.id, p.label, (key, kind) => send({ type: 'panel_key', provider: p.id, kind, key }), p.kinds) : null,
      p.id === 'gemini' && p.on ? el('div', { className: 'setting' },
        el('span', { className: 'acct-name', textContent: 'Second key' }),
        el('span', { className: 'links' },
          link(ui.key === 'gemini2' ? 'Cancel' : p.backupKey ? 'Change' : 'Add', () => toggleKey('gemini2'), { k: 'addkey:gemini2', aria: 'Add a second Gemini API key for scheduled runs' }),
          p.backupKey && ui.key !== 'gemini2' ? link('Remove', () => send({ type: 'panel_geminibackup_remove' }), { k: 'gem2rm', aria: 'Remove the second Gemini API key' }) : null)) : null,
      p.id === 'gemini' && p.on ? keyForm('gemini2', 'Second Gemini', (key) => send({ type: 'panel_geminibackup', key })) : null)),
    { label: 'Accounts', pin: accounts.findIndex((p) => p.id === ui.key) });
    // Tabs, so each part fits the window: the model you talk to, hybrid models, subagents, backups and the accounts. The
    // middle three need a signed-in account; with none, the page opens on Accounts.
    const hybrid = hybridGroup(), crew = subagentGroup(), backups = fallbackGroup();
    const tabs = [['default', 'Default'], hybrid ? ['hybrid', 'Hybrid'] : null, crew ? ['crew', 'Subagents'] : null, backups ? ['backups', 'Backups'] : null, ['accounts', 'Accounts']].filter(Boolean);
    const t = pageTab('model', tabs, on.length ? 'default' : 'accounts');
    const head = el('div', { className: 'mhead' }, tabRow('Model', 'model-panel', tabs, t, (id) => { ui.tabs.model = id; }));
    if (t === 'accounts') return [head, tabPanel('model-panel', t, el('div', { className: 'group paged' }, el('div', { className: 'ghead' }, el('p', { textContent: 'Sign in, add a key or link a server.' })), box)), foot(null, nav)];
    return [head, tabPanel('model-panel', t, ...(t === 'hybrid' ? [hybrid] : t === 'crew' ? [crew] : t === 'backups' ? [backups] : [group('Chat model', null, null,
      select ?? el('p', { className: 'empty', textContent: 'Sign in on the Accounts tab first.' }),
      effortRow('default', model, true),
      state.geminiLiveVoice && state.geminiVoices?.length ? el('div', { className: 'setting' }, el('p', { className: 'sub', textContent: 'Live voice' }),
        el('span', { className: 'px field select' }, el('select', { 'aria-label': 'Gemini Live voice', 'data-k': 'gemlivevoice', on: { change: (e) => act(`gemlivevoice:${e.target.value}`) } },
          state.geminiVoices.map((g) => el('option', { value: g.id, textContent: `${g.id} · ${g.style}`, selected: g.id === state.geminiLiveVoice }))))) : null,
      state.geminiLiveVoice ? toggle('Live audio', 'Off: Jarvis answers in text only (nothing is played).', state.liveAudio, () => act('liveaudio'), 'liveaudio') : null,
      state.geminiLiveVoice ? toggle('Live transcript', state.liveAudio ? 'Show what you and Jarvis say as text.' : 'Always shown while Live audio is off.', state.liveTranscript || !state.liveAudio, () => act('livetranscript'), 'livetranscript') : null,
      toggle('Lite mode', 'For small or local models. Fewer features.', state.lite, () => act('lite'), 'lite'))]))];
  }
  // Hybrid models: a fast default for chatting, and the jobs that switch to a model picked here, then back. Shown once
  // an account is signed in. Each job's value is '' (the default model) or 'provider:modelId'.
  function hybridGroup() {
    const h = state.hybrid;
    if (!h || !state.providers.some((p) => p.on)) return null;
    // The master switch: off leaves only the title, description and switch; on shows the job rows as well.
    const on = !!h.on;
    return el('div', { className: 'group' },
      el('div', { className: 'ghead' }, el('p', { className: 'wrap', textContent: 'Choose a model for each job.' }),
        on && h.active ? el('p', { className: 'why', role: 'status', textContent: `Using ${modelName(h.active)} for this job` }) : null),
      toggle('Use hybrid models', 'Or name one: "use Opus for this".', on, () => act('hybrid'), 'hybrid'),
      on ? el('div', { className: 'setting' },
        el('span', { id: 'lbl-heavyall' }, 'Set all jobs to'),
        modelSelect('Set all jobs to', 'heavyall', '', 'Choose…', (sel) => { if (sel.value) { act(`heavyall:${sel.value}`); sel.value = ''; } })) : null,
      on ? h.jobs.map((j) => el('div', { className: 'slot' },
        el('div', { className: 'setting' },
          el('span', { id: `lbl-heavy-${j.kind}` }, j.label),
          modelSelect(`${j.label} model`, `heavy_${j.kind}`, j.value, 'Default model', (sel) => act(`heavy_${j.kind}:${sel.value}`))),
        j.value ? effortRow(j.kind, j.value) : null)) : null);
  }
  // If a limit is reached: up to two backup models, tried in order when a model hits its limit. Shown once an account
  // is signed in. state.fallbacks.slots are the first and second backup ('' or 'provider:modelId').
  function fallbackGroup() {
    const f = state.fallbacks;
    if (!f || !state.providers.some((p) => p.on)) return null;
    // The master switch: off leaves only the title, description and switch; on shows the backups and their status.
    const on = !!f.on;
    const slots = f.slots ?? ['', ''];
    const limits = (f.limited ?? []).map((x) => el('p', { className: 'why', role: 'status', textContent: x.until
      ? `${x.label} is at its limit until ${new Date(x.until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
      : `${x.label} is at its limit; I'll try it again soon` }));
    const chain = state.model && slots.some(Boolean) ? `Order: ${[state.model.name, ...slots.filter(Boolean).map(modelName)].join(' → ')}` : null;
    const row = (i, label) => el('div', { className: 'slot' },
      el('div', { className: 'setting' },
        el('span', { id: `lbl-fallback-${i}` }, label),
        modelSelect(label, `fallback_${i}`, slots[i - 1] ?? '', 'None', (sel) => act(`fallback_${i}:${sel.value}`))),
      slots[i - 1] ? effortRow(`backup${i}`, slots[i - 1]) : null);
    return el('div', { className: 'group' },
      el('div', { className: 'ghead' }, el('p', { className: 'wrap', textContent: 'Up to two, tried in order.' }),
        on ? limits : null,
        on && f.using ? el('p', { className: 'why', role: 'status', textContent: `Using ${modelName(f.using)} for now` }) : null),
      toggle('Use backup models', 'Switch when a model hits its limit.', on, () => act('backups'), 'backups'),
      on ? row(1, 'First backup') : null,
      on ? row(2, 'Second backup') : null,
      on && chain ? el('p', { className: 'why wrap', textContent: chain }) : null);
  }
  // The phone app: setup step by step. Every state says what to do next.
  function mobileGroup() {
    const m = state.mobile;
    if (!m) return null;
    const p = (t, cls = 'why wrap') => el('p', { className: cls, textContent: t }), go = (label, what, o = {}) => btn(label, () => act(`mobile:${what}`), { k: `mobile:${what}`, ...o });
    const kids = m.state === 'on' ? [
      p('On your iPhone, with Tailscale connected, open this address in Safari:'),
      el('p', { className: 'mob-url', textContent: m.url }),
      p('Then press Share, Add to Home Screen, and open Jarvis from there.'),
      m.code ? el('p', { className: 'mob-code', role: 'status', 'aria-label': `Pairing code ${m.code.split('').join(' ')}`, textContent: m.code.replace(/(...)/, '$1 ') }) : null,
      p(m.code ? 'Type this code on the phone. It works for 10 minutes.' : m.phones ? `${m.phones} ${m.phones === 1 ? 'phone is' : 'phones are'} paired.` : 'No phone is paired yet.'),
      el('div', { className: 'actions' }, go(m.phones ? 'Pair another phone' : 'New code', 'code'), m.phones ? go('Forget phones', 'forget') : null, go('Turn off', 'off')),
      p(m.screen ? 'Your phone can show this screen, live while I work for you. It never shows while a password manager is in front.' : 'Your phone can’t see this screen. Allow it to watch what I do here, live.'),
      el('div', { className: 'actions' }, go(m.screen ? 'Stop showing my screen' : 'Let my phone see this screen', 'screen')),
      p(m.control ? 'Your phone can move the mouse and type here: in the app, Mac, Control my Mac.' : 'Your phone can also be the trackpad and keyboard for this Mac. Only a paired phone can, and never while a password manager is in front.'),
      el('div', { className: 'actions' }, go(m.control ? 'Stop controlling this Mac' : 'Let my phone control this Mac', 'control')),
      p(m.hey?.made ? `“Hey Jarvis” is made.${m.hey.at ? ' Last used ' + new Date(m.hey.at).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' }) + '.' : ' It has not been used yet.'} First press it once in Shortcuts on your iPhone: type the code from here (press Pair another phone) and allow the microphone. Then: Settings, Accessibility, Vocal Shortcuts, Add Action, choose the shortcut Hey Jarvis, and say “Hey Jarvis” three times. After that the two words open me, and I answer in my own voice. The iPhone has to be unlocked.` : 'Say “Hey Jarvis” to your iPhone, without Siri, and I answer in my own voice.'),
      el('div', { className: 'actions' }, go(m.hey?.made ? 'Make it again' : 'Make “Hey Jarvis”', 'hey'), m.hey?.made ? go('Turn off Hey Jarvis', 'heyoff') : null),
    ] : m.state === 'no_tailscale' ? [
      p('First install Tailscale (free) on this Mac and on your iPhone, and sign in to both with the same account. It makes a private link that only your own devices can open.'),
      el('div', { className: 'actions' }, go('Get Tailscale', 'get', { kind: 'primary' }), go('Try again', 'on')),
    ] : m.state === 'signed_out' ? [p('Tailscale is installed but not connected. Open it, sign in, and turn it on.'), el('div', { className: 'actions' }, go('Try again', 'on', { kind: 'primary' }))]
      : m.state === 'needs_https' ? [p('One last step: Tailscale needs you to allow the private address once. Open its page, press Enable, then come back.'), el('div', { className: 'actions' }, go('Open the page', 'link', { kind: 'primary' }), go('Try again', 'on'))]
        : m.state === 'starting' ? [p('Starting…')]
          : [m.state === 'error' ? p(m.error, 'why wrap bad') : p('Chat with me, call me and see your day from your iPhone. It works while this Mac is awake.'), el('div', { className: 'actions' }, go('Set up', 'on', { kind: 'primary' }))];
    return group('Your iPhone', null, null, ...kids);
  }
  // Subagents: specialists the chat hands background work to. Each runs on the model picked here; one with no model
  // follows the model hybrid models set for its kind of job (when those are on), else it is not on the crew.
  function subagentGroup() {
    const sa = state.subagents;
    if (!sa || !state.providers.some((p) => p.on)) return null;
    const on = !!sa.on, hybridOn = !!(state.hybrid && state.hybrid.on);
    return el('div', { className: 'group' },
      el('div', { className: 'ghead' }, el('p', { className: 'wrap', textContent: 'Specialists I hand background work to.' })),
      toggle('Use subagents', 'Up to three at once. They report back.', on, () => act('subagents'), 'subagents'),
      on ? el('div', { className: 'setting' },
        el('span', { id: 'lbl-delegate' }, 'Hand off'),
        picks('Hand off', [['ask', 'When I ask'], ['auto', 'On its own too']], sa.delegate ?? 'ask', (x) => act(`delegate_${x}`), 'delegate')) : null,
      on ? el('p', { className: 'why wrap', textContent: sa.delegate === 'auto' ? 'I also hand off long jobs myself.' : 'Only when you ask for an agent.' }) : null,
      on ? sa.crew.map((c) => el('div', { className: 'slot' },
        el('div', { className: 'setting' },
          el('span', { id: `lbl-crew-${c.id}` }, c.label, el('small', { className: 'wrap', textContent: c.via === 'hybrid' ? `${c.hint} Uses ${modelName(c.uses)}.` : c.hint })),
          modelSelect(`${c.label} model`, `crew_${c.id}`, c.value, hybridOn ? 'Follow hybrid' : 'Off', (sel) => act(`crew_${c.id}:${sel.value}`), true)),
        c.value ? effortRow(`sub_${c.id}`, c.value) : null)) : null,
      // One click: every specialist on Gemini's lightest model, so background work spends the least free allowance.
      on && sa.nvidia ? el('div', { className: 'setting' }, el('span', { className: 'wrap' }, 'Use NVIDIA', el('small', { className: 'wrap', textContent: 'Tries each NVIDIA model with your key and gives every specialist the one that suits it.' })), sa.nvidia === 'busy' ? el('span', { className: 'links', textContent: 'Trying…' }) : btn('Set up', () => act('nvidiacrew'), { k: 'nvidiacrew' })) : null,
      on ? saveUsageRow(sa) : null);
  }
  function saveUsageRow(sa) {
    const g = state.providers.find((p) => p.id === 'gemini' && p.on);
    const lite = g && [...(g.textModels ?? []), ...(g.models ?? [])].find((m) => /flash-lite/i.test(m.id) && !/live/i.test(m.id));
    if (!lite) return null;
    const spec = `gemini:${lite.id}`, done = sa.crew.every((c) => c.value === spec);
    return el('div', { className: 'setting' },
      el('span', { className: 'wrap' }, 'Save usage', el('small', { className: 'wrap', textContent: `Put every specialist on ${lite.name ?? lite.id}, the lightest Gemini model.` })),
      done ? el('span', { className: 'links', textContent: 'On' }) : btn('Apply', () => { for (const c of sa.crew) act(`crew_${c.id}:${spec}`); }, { k: 'save-usage' }));
  }
  // A local server: connected (a lit dot) or not, its address if it was added, and why its models aren't in the
  // Model menu (not running, or none can see images). Ollama and LM Studio disconnect; added ones are removed.
  function serverRow(x) {
    const remove = armed(x.custom ? 'Remove' : 'Disconnect', 'Confirm', `local:remove:${x.id}`, `local:remove:${x.id}`, `${x.custom ? 'Remove' : 'Disconnect'} ${x.label}`);
    return el('li', { className: 'acct' },
      el('div', { className: 'setting' },
        // An added server's address is in its name's tooltip, so every row stays one line.
        el('span', { className: 'acct-name' }, el('span', { className: 'acct-label', 'data-tip': x.baseUrl ?? null, tabIndex: x.baseUrl ? 0 : null, 'aria-describedby': x.baseUrl ? `addr-${x.id}` : null }, x.label, x.baseUrl ? el('span', { className: 'sr-only', id: `addr-${x.id}`, textContent: x.baseUrl }) : null),
          x.on ? el('span', { className: 'led on', role: 'img', 'aria-label': 'Connected', 'data-tip': 'Connected' }) : null),
        el('span', { className: 'row-btns' }, x.on ? remove : x.custom ? el('span', { className: 'links' }, connect(x), remove) : connect(x))),
      x.note ? el('p', { className: 'empty note', textContent: x.note }) : null);
  }
  // Any other OpenAI-compatible server (llama.cpp, vLLM, oMLX…): a name, its address, a key if it needs one, and
  // whether its models can see images (most servers don't say). Saved once it answers; the sidecar says if it didn't.
  const ADD = 'local-add';
  function addServerRow() {
    const a = ui.add, open = ui.key === ADD;
    const field = (id, prop, label, o = {}) => el('span', { className: 'px field' }, el('input', {
      id, value: a[prop], 'aria-label': label, placeholder: o.placeholder ?? label, type: o.type ?? 'text', autocomplete: 'off', spellcheck: false, maxLength: o.max ?? 200,
      on: { input: (e) => { a[prop] = e.target.value; }, keydown: (e) => { if (e.key === 'Enter') save(); else if (e.key === 'Escape') { e.stopPropagation(); closeKey(); } } } }));
    const save = () => {
      const label = a.label.trim(), url = a.url.trim();
      if (!label) return $(`${ADD}-name`)?.focus() ?? $(`key-${ADD}`)?.focus();
      if (!url) return $(`${ADD}-url`)?.focus();
      ui.addSent = (state.localServers ?? []).length;
      send({ type: 'panel_local_add', label, baseUrl: url, key: a.key.trim(), images: a.images });
    };
    return el('li', { className: `acct${open ? ' open' : ''}` },
      el('div', { className: 'setting' },
        el('span', { className: 'acct-label', 'data-tip': 'llama.cpp, vLLM, oMLX or any OpenAI-compatible server.' }, 'Another server'),
        el('span', { className: 'row-btns' }, link(open ? 'Cancel' : 'Add server', () => toggleKey(ADD), { k: `addkey:${ADD}`, aria: open ? 'Cancel adding a server' : 'Add a server' }))),
      open ? el('div', { className: 'addserver', 'data-anim': `key-${ADD}` },
        el('div', { className: 'keyform' }, field(`key-${ADD}`, 'label', 'Server name', { placeholder: 'Name', max: 40 }), field(`${ADD}-url`, 'url', 'Server address', { placeholder: 'http://127.0.0.1:8080', max: 500 })),
        el('div', { className: 'keyform' }, field(`${ADD}-key`, 'key', 'API key (optional)', { type: 'password', max: 1000 }), btn('Save', save, { k: `save:${ADD}` })),
        el('div', { className: 'keyform' }, btn('Fill in NVIDIA', () => { a.label = 'NVIDIA'; a.url = 'https://integrate.api.nvidia.com/v1'; render(`fill:${ADD}`); }, { k: `fill:${ADD}` })),
        toggle('Its models can see images', 'Most servers don\'t say, so tell me.', a.images, () => { a.images = !a.images; render(`img:${ADD}`); }, `img:${ADD}`)) : null);
  }
  function appearancePage() {
    const tabs = [['look', 'Look'], ['size', 'Size'], ['theme', 'Theme']], t = pageTab('appearance', tabs);
    const head = el('div', { className: 'mhead' }, tabRow('Appearance', 'look-panel', tabs, t, (id) => { ui.tabs.appearance = id; }));
    return [head, tabPanel('look-panel', t, t === 'look'
      ? group(`Look: ${state.name}`, 'Each look has its own voice.', null, lookTiles())
      : t === 'theme'
        ? group('Panel theme', 'Glass is Jarvis: your day, Life and Goals. Classic is the old panel.', null, picks('Theme', [['glass', 'Glass'], ['classic', 'Classic']], state.panelTheme ?? 'classic', (x) => act(`theme:${x}`), 'theme'),
          state.panelGlass && state.panelTheme === 'glass' ? el('div', { className: 'setting' }, el('span', {}, 'Window', el('small', { textContent: 'How much of your desktop shows through. Pick Solid if the words are hard to read.' })), picks('Window', [['regular', 'Frosted'], ['clear', 'Clear'], ['solid', 'Solid']], state.panelGlass, (x) => act(`glass:${x}`), 'glass')) : null)
        : group('Size on screen', null, null, picks('Size', state.sizes, state.size, (x) => act(`size:${x}`), 'size', SIZE_TIPS)))];
  }
  // The looks as live tiles: each one's character, playing, at the size picked below. Kept between renders (a state update mustn't restart
  // them); hovering or focusing one makes it wave; picking it makes it cheer.
  const tiles = new Map();
  function lookTiles() {
    const g = tiles.get('_group') ?? el('div', { className: 'looks', role: 'radiogroup', 'aria-label': 'Look' });
    tiles.set('_group', g);
    g.replaceChildren(...state.looks.map(([id, name]) => {
      let t = tiles.get(id);
      if (!t) {
        const cv = el('canvas', { 'aria-hidden': 'true' });
        const b = el('button', { className: 'px looktile', type: 'button', role: 'radio', 'data-k': `look:${id}` }, cv, el('span', { className: 'name', textContent: name }));
        const r = liveRoamie(cv, 104, 76, { look: id, y: 0.55, form: state.size });
        t = { b, r, waved: 0 };
        const wave = () => { if (r && Date.now() - t.waved > 3500) { t.waved = Date.now(); r.act('wave'); } };
        b.addEventListener('pointerenter', wave);
        b.addEventListener('focus', () => b.matches(':focus-visible') && wave());
        b.addEventListener('click', () => { if (state.look !== id) { r?.act('hype'); act(`look:${id}`); } });
        tiles.set(id, t);
        r?.appear('crt');
      }
      t.r?.setForm(state.size);
      const on = state.look === id;
      t.b.setAttribute('aria-checked', String(on)); t.b.tabIndex = on ? 0 : -1;
      t.b.dataset.tip = on ? `I'm ${name} now.` : `Switch me to ${name}, with ${name}'s own voice.`;
      return t.b;
    }));
    return g;
  }
  // VoiceStudio on this computer: whether it's ready (or exactly why not), its engine, the voice, and Check again.
  function studioRows() {
    const vs = state.studio ?? { checking: true };
    const status = vs.checking ? 'Checking VoiceStudio…' : vs.ok ? `Connected${vs.engine ? ` · ${vs.engine}` : ''}` : vs.message || "VoiceStudio isn't available.";
    const voices = vs.voices ?? [];
    return [
      el('div', { className: 'setting' },
        el('span', {}, 'VoiceStudio', el('small', { className: vs.ok || vs.checking ? '' : 'bad', textContent: status, role: vs.ok || vs.checking ? null : 'alert' })),
        el('span', { className: 'row-btns' }, link('Check again', () => act('voicestudio_check'), { k: 'voicestudio_check', aria: 'Check VoiceStudio again' }))),
      vs.ok ? el('div', { className: 'reveal', 'data-anim': 'studio-voice' },
        el('p', { className: 'sub', textContent: `Voice for ${state.name}` }),
        el('span', { className: 'px field select' },
          el('select', { 'aria-label': 'VoiceStudio voice', 'data-k': 'studiovoice', on: { change: (e) => act(`studiovoice:${e.target.value}`) } },
            el('option', { value: 'default', textContent: 'Engine default', selected: !vs.voice || !voices.some((x) => x.id === vs.voice) }),
            voices.map((x) => el('option', { value: x.id, textContent: x.name, selected: x.id === vs.voice })))),
        voices.length ? null : el('p', { className: 'why', textContent: 'Save a voice in VoiceStudio first.' }),
      ) : null,
    ];
  }
  const TTS_NAMES = { fish: 'Fish Audio', gemini: 'Gemini', voicestudio: 'VoiceStudio' };
  // How loud I am: my voice and my sounds together (#136). Moving it shows the level; letting go saves it.
  function volumeRow() {
    const said = el('p', { className: 'why', 'aria-hidden': 'true' });
    const show = (n) => {
      const t = n === 0 ? 'Muted' : `${n}%`;
      range.style.setProperty('--p', n / 100);
      range.setAttribute('aria-valuetext', t);
      said.textContent = t;
    };
    const range = el('input', {
      type: 'range', className: 'effort-range', min: 0, max: 100, step: 5, value: state.volume ?? 100, 'data-k': 'volume', 'aria-label': 'Volume',
      on: { input: (e) => show(Number(e.target.value)), change: (e) => act(`volume:${e.target.value}`) },
    });
    show(Number(range.value));
    return el('div', { className: 'effort' }, el('p', { className: 'sub', textContent: 'Volume' }), range, said);
  }
  function speakingPage() {
    // The service that speaks, each with its own key: Fish Audio's voice is the look's and it has models to pick
    // from; Gemini has a list of voices and two models; VoiceStudio runs on this computer and needs no key.
    const tts = TTS_NAMES[state.tts] ? state.tts : 'fish', T = TTS_NAMES[tts], local = tts === 'voicestudio', hasKey = local || !!state[`${tts}Key`];
    // Gemini can speak with the key the AI already has (the Model page), until the voice gets one of its own.
    const shared = tts === 'gemini' && hasKey && !!state.geminiShared;
    return [
      group('Replies', null, null,
        picks('Replies', [['text', 'Text only'], ['voice', 'Voice and text']], state.replies, (x) => {
          if (x === 'voice' && !hasKey) { ui.key = tts; render(`key-${tts}`); note(`Add a ${T} key to hear me talk.`); return; }
          act(`replies:${x}`);
        }, 'replies', { text: 'I answer in writing only.', voice: `I say my answers out loud too, in the voice below${hasKey ? '' : `. Needs a ${T} key`}.` }, state.replies === 'voice' ? 'Read replies aloud and show the text.' : 'Show replies without speaking.'),
        state.replies === 'voice' ? volumeRow() : null),
      group('Voice provider', null, null,
        picks('Voice provider', Object.entries(TTS_NAMES), tts, (x) => {
          if (x !== 'voicestudio' && !state[`${x}Key`]) { ui.key = x; note(`Add a ${TTS_NAMES[x]} key to hear me talk.`); } // its key field opens with it
          act(`tts:${x}`);
        }, 'tts', { fish: 'A voice for each look, acted out with feeling. Billed to your Fish Audio account.', gemini: "Google's voices: pick one of 30. Billed to your Google AI Studio account.", voicestudio: 'The free VoiceStudio app on this computer, in the engine and voices you set up there. Nothing leaves your computer.' },
        { fish: 'Character voices billed by Fish Audio.', gemini: '30 voices billed by Google AI Studio.', voicestudio: 'Free voices on this computer.' }[tts]),
        local ? el('div', { className: 'reveal', 'data-anim': 'studio' }, studioRows()) : null,
        local ? el('div', { className: 'reveal', 'data-anim': 'studio-speak' },
          el('p', { className: 'sub', textContent: 'How much it speaks' }),
          picks('How much it speaks', [['short', 'Short'], ['medium', 'Medium'], ['full', 'Everything']], state.voice?.studioSpeak ?? 'short', (x) => act(`studiospeak_${x}`), 'studiospeak'),
          el('p', { className: 'why wrap', textContent: 'The full reply always appears as text.' })) : null,
        tts === 'gemini' && hasKey && state.geminiVoices?.length ? el('div', { className: 'reveal', 'data-anim': 'gemini-voice' },
          el('p', { className: 'sub', textContent: `Voice for ${state.name}` }),
          el('span', { className: 'px field select' },
            el('select', { 'aria-label': 'Gemini voice', 'data-k': 'geminivoice', on: { change: (e) => act(`geminivoice:${e.target.value}`) } },
              state.geminiVoices.map((g) => el('option', { value: g.id, textContent: `${g.id} · ${g.style}`, selected: g.id === state.geminiVoice })))),
        ) : null,
        tts === 'gemini' && state.replies === 'voice' && hasKey && state.geminiModels?.length ? el('div', { className: 'reveal', 'data-anim': 'gemini-model' },
          el('p', { className: 'sub', textContent: 'Voice model' }),
          picks('Voice model', state.geminiModels.map((c) => [c.id, c.name]), state.geminiModel, (x) => act(`geminimodel:${x}`), 'geminimodel',
            Object.fromEntries(state.geminiModels.map((c) => [c.id, `${GEMINI_WHY_LONG[c.id] ?? ''} ${geminiPrice(c)}`.trim()])), null),
          el('p', { className: 'why', textContent: GEMINI_WHY[state.geminiModel] ?? '' }),
        ) : null,
        tts === 'fish' && state.replies === 'voice' && state.fishModels?.length ? el('div', { className: 'reveal', 'data-anim': 'fish-model' },
          el('p', { className: 'sub', textContent: 'Voice model' }),
          picks('Voice model', state.fishModels.map((c) => [c.id, c.name]), state.fishModel, (x) => act(`fishmodel:${x}`), 'fishmodel',
            Object.fromEntries(state.fishModels.map((c) => [c.id, `${WHY_LONG[c.id] ?? ''} ${price(c)}`.trim()])), null),
          el('p', { className: `why${state.fishFree ? ' late' : ''}`, textContent: state.fishFree ? "No credit left, so it's on Fish's free tier" : WHY[state.fishModel] ?? '' }),
          fishLongRows(),
          fishVoiceRow(),
        ) : null,
        local ? null : el('div', { className: 'setting' },
          el('span', {}, `${T} key`, el('small', { textContent: shared ? 'Shared with the Model page' : hasKey ? `Saved in ${where()}` : state.keyLost?.[tts] ? `Enter this key once more: Roamies no longer uses the Keychain` : 'Needed for spoken replies' })),
          el('span', { className: 'row-btns' },
            link(ui.key === tts ? 'Cancel' : shared ? 'Use another' : hasKey ? 'Change' : 'Add', () => toggleKey(tts), { k: `addkey:${tts}`, aria: hasKey ? `Change the ${T} key` : `Add a ${T} key` }),
            hasKey && !shared && ui.key !== tts ? armed('Remove', 'Confirm', `${tts}key-remove`, `${tts}key_remove`, `Remove the ${T} key`) : null)),
        local ? null : keyForm(tts, T, (key) => send({ type: `panel_${tts}key`, key }))),
      group('On screen', 'How long my replies stay up, and where the camera self-view sits.', null,
        picks('Self-view corner', [['bottom-left', 'Bottom left'], ['bottom-right', 'Bottom right'], ['top-left', 'Top left'], ['top-right', 'Top right']].map(([v, n]) => [v, n, n]),
          state.cameraPreview?.corner ?? 'bottom-left', (v) => act(`campreviewcorner:${v}`), 'campreviewcorner'),
        picks('Self-view size', [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']].map(([v, n]) => [v, n, n]),
          state.cameraPreview?.size ?? 'medium', (v) => act(`campreviewsize:${v}`), 'campreviewsize'),
        toggle('Show the self-view', 'A small picture of what the camera sees, while it is on.', state.cameraPreview?.on !== false, () => act('campreview'), 'campreview'),
        toggle('Keep replies up', state.keepReplies ? 'Click a reply or press Esc to hide it.' : 'Replies fade after a short delay.', state.keepReplies, () => act('keepreplies'), 'keepreplies')),
    ];
  }
  // Long replies (#222): past a length, the rest of a reply goes on in a cheaper model, and replies I start myself
  // (reminders, agent reports) can be in it all the way. Offered while there's a model cheaper than the one picked.
  // Lengths are UTF-8 bytes, which Fish bills by: the same as characters for English.
  function fishLongRows() {
    const all = state.fishModels ?? [], at = all.findIndex((c) => c.id === state.fishModel), cheaper = at < 0 ? [] : all.slice(at + 1);
    if (!cheaper.length || !state.fishLongAfters?.length) return null;
    const on = cheaper.find((c) => c.id === state.fishLongModel), after = state.fishLongAfter;
    return [
      el('p', { className: 'sub', textContent: 'Long replies' }),
      picks('Long replies', [['off', 'Same model'], ...cheaper.map((c) => [c.id, c.name])], on?.id ?? 'off', (x) => act(`fishlong:${x}`), 'fishlong',
        { off: `Every reply is in ${all[at].name}.`, ...Object.fromEntries(cheaper.map((c) => [c.id, `A long reply goes on in ${c.name} past the length you pick. ${price(c)}`])) }, on ? null : `Every reply is in ${all[at].name}.`),
      on ? el('p', { className: 'sub', textContent: 'Switch after (characters)' }) : null,
      on ? picks('Switch after (characters)', state.fishLongAfters.map((n) => [String(n), String(n)]), String(after), (x) => act(`fishlongafter:${x}`), 'fishlongafter') : null,
      on ? el('p', { className: 'why wrap', textContent: `Switch to ${on.name} after ${after} characters.` }) : null,
      on ? toggle('Reminders and agent reports', `All in ${on.name}`, state.fishLongApp, () => act('fishlongapp'), 'fishlongapp') : null,
    ];
  }
  // This look's Fish Audio voice (#133): its own, or an ID or link pasted from fish.audio, with Reset to go back.
  function fishVoiceRow() {
    const K = 'fishvoice', mine = state.fishVoice;
    const input = el('input', { type: 'text', id: `key-${K}`, autocomplete: 'off', spellcheck: false, placeholder: 'Voice ID or fish.audio link', 'aria-label': `Fish Audio voice ID for ${state.name}`, maxLength: 300 });
    const save = () => { const v = input.value.trim(); if (!v) return input.focus(); send({ type: 'panel_fishvoice', id: v }); input.value = ''; closeKey(); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); else if (e.key === 'Escape') { e.stopPropagation(); closeKey(); } });
    return [
      el('div', { className: 'setting' },
        el('span', {}, `Voice for ${state.name}`, el('small', { title: mine ?? '', textContent: mine ? `Your own Fish voice · ${mine.slice(0, 8)}…` : `${state.name}'s own voice` })),
        el('span', { className: 'row-btns' },
          link(ui.key === K ? 'Cancel' : mine ? 'Change' : 'Use my own', () => toggleKey(K), { k: `addkey:${K}`, aria: `Use your own Fish Audio voice for ${state.name}` }),
          mine && ui.key !== K ? link('Reset', () => act('fishvoice_reset'), { k: 'fishvoice_reset', aria: `Go back to ${state.name}'s own voice` }) : null)),
      el('div', { className: 'keyform', hidden: ui.key !== K, 'data-anim': `key-${K}` }, el('span', { className: 'px field' }, input), btn('Save', save, { k: `save:${K}` })),
    ];
  }
  // Which mic I listen on (from #59, by overspend1): automatic (the system's default, or on a Mac the built-in mic while
  // that's a Bluetooth headset, which would drop to call-quality sound), or one picked here, kept while it's unplugged.
  function micPicker(v) {
    if (!v.mics?.length) return null;
    const gone = v.mic && !v.mics.some((m) => m.id === v.mic);
    return el('div', { className: 'reveal', 'data-anim': 'mic' },
      el('p', { className: 'sub', textContent: 'Microphone' }),
      el('span', { className: 'px field select' },
        el('select', { 'aria-label': 'Microphone', 'data-k': 'mic', on: { change: (e) => act(`mic:${e.target.value}`) } },
          el('option', { value: '', textContent: v.micAuto ? `Automatic (${v.micAuto})` : 'Automatic', selected: !v.mic }),
          v.mics.map((m) => el('option', { value: m.id, textContent: m.name, selected: m.id === v.mic })),
          gone ? el('option', { value: v.mic, textContent: 'Picked mic (unplugged, using automatic)', selected: true }) : null)));
  }
  // The language I listen for (macOS). 'auto' follows the Mac's own languages; a locale id names one. langOnline: true when
  // Apple's servers recognise it (the audio leaves this Mac); null when unknown, which is what Arabic and Hebrew do today.
  const SPEAK_LANGS = [['auto', 'Automatic (my Mac\'s languages)'], ['en-US', 'English'], ['ar-SA', 'العربية · Arabic'], ['he-IL', 'עברית · Hebrew'],
    ['es-ES', 'Español · Spanish'], ['fr-FR', 'Français · French'], ['de-DE', 'Deutsch · German'], ['it-IT', 'Italiano · Italian'],
    ['pt-BR', 'Português · Portuguese'], ['ja-JP', '日本語 · Japanese'], ['ko-KR', '한국어 · Korean'], ['zh-CN', '中文 · Chinese'], ['hi-IN', 'हिन्दी · Hindi']];
  const SPEAK_ONLINE = 'This language goes to Apple\'s servers. Add it under Dictation in System Settings to keep it on this Mac.';
  // The Speak in select, shown on a Mac while voice control is on, with the online hint under it when it applies.
  function speakPicker(v) {
    const lang = v.lang ?? 'auto';
    const online = v.langOnline === true || (['ar-SA', 'he-IL'].includes(lang) && v.langOnline == null);
    return el('div', { className: 'reveal', 'data-anim': 'speakin' },
      el('p', { className: 'sub', textContent: 'Speak in' }),
      el('p', { className: 'why wrap', textContent: 'The language you talk to me in.' }),
      el('span', { className: 'px field select' },
        el('select', { 'aria-label': 'Language I speak', 'data-k': 'speechlang', on: { change: (e) => act(`speechlang:${e.target.value}`) } },
          SPEAK_LANGS.map(([code, label]) => el('option', { value: code, textContent: label, dir: 'auto', selected: code === lang })))),
      online ? el('p', { className: 'why wrap', role: 'status', textContent: SPEAK_ONLINE }) : null);
  }
  // Wayland: the commands to bind to keys in the desktop's settings (no app may hold its own shortcuts there).
  // A command shows only after copying it failed, so it can be copied by hand.
  const BIND_ROWS = [['talk', 'Talk to me'], ['summon', 'Show or hide me'], ['ask', 'Ask me'], ['list', 'Your list'], ['panel', 'This panel']];
  // Talking to me, and when the mic opens without a key.
  function listeningPage() {
    const v = state.voice;
    if (!v) return [group('Listening', 'Voice input isn’t available on this computer.', null)];
    const needs = (hint) => (v.on ? hint : 'Needs Voice control on');
    const tabs = [['talking', 'Talking'], ['handsfree', 'Hands-free']], t = pageTab('listening', tabs);
    const head = el('div', { className: 'mhead' }, tabRow('Listening', 'listen-panel', tabs, t, (id) => { ui.tabs.listening = id; }));
    return [head, tabPanel('listen-panel', t, t === 'talking'
      ? group('Voice input', null, null,
        toggle('Voice control', v.download
          ? (v.download.status === 'downloading' ? `Downloading the voice model… ${v.download.pct}%` : v.download.status === 'error' ? 'The download failed' : `Needs a ${v.download.size} download`)
          : v.keys ? `Hold ${v.keys} to talk` : 'Press your talk shortcut to talk', v.on, () => act('voice'), 'voice'),
        v.download && v.download.status !== 'downloading' ? el('div', { className: 'links' }, link(v.download.status === 'error' ? 'Retry the download' : `Download (${v.download.size})`, () => act('voicedl'), { k: 'voicedl' })) : null,
        micPicker(v),
        v.mac && v.on ? toggle('Mute Mac while talking', 'Other sounds go quiet while you talk', v.mute, () => act('mutetalk'), 'mutetalk') : null,
        v.mac && v.on ? speakPicker(v) : null,
        // What a Live model sees while he talks; both go off 8 seconds after the answer.
        state.openLine ? toggle('I use headphones', 'In open conversation, Jarvis hears you while he talks too. Leave it off with speakers, or he hears himself.', state.openLine.headphones, () => act('openheadphones'), 'openheadphones') : null,
        state.cameraOnSpeak != null ? toggle('Camera while I talk', needs(state.screenShareOk ? 'Live sees you while you speak.' : 'Only with a Gemini Live chat model.'), state.cameraOnSpeak, () => send({ type: 'camera_speak_toggle', on: !state.cameraOnSpeak }), 'camspeak') : null,
        state.screenOnSpeak != null ? toggle('Screen while I talk', needs(state.screenShareOk ? 'Live sees your screen while you speak, never a password window.' : 'Only with a Gemini Live chat model.'), state.screenOnSpeak, () => send({ type: 'screen_speak_toggle', on: !state.screenOnSpeak }), 'screenspeak') : null)
      : group(null, 'When the mic opens without a key.', null,
        toggle('Auto-listen', needs(v.listenEvery ? 'Mic opens after every spoken reply.' : 'Mic opens when I ask you something.'), v.autoListen, () => act('autolisten'), 'autolisten'),
        toggle('Live conversation', needs(v.wake ? 'Say the wake word or “let’s talk”, then just keep talking. Bye, Esc or a pause ends it.' : 'Say “let’s talk”, then just keep talking. Bye, Esc or a pause ends it.'), v.liveVoice, () => act('livevoice'), 'livevoice'),
        v.on && v.autoListen && v.listenChoices ? el('div', { className: 'reveal', 'data-anim': 'listen-more' },
          toggle('After every reply', needs('Keep talking after any reply.'), v.listenEvery, () => act('listenevery'), 'listenevery'),
          el('p', { className: 'sub', textContent: 'Mic waits for you' }),
          picks('Mic waits for you', v.listenChoices.map((s) => [String(s), `${s} s`]), String(v.listenSecs), (x) => act(`listensecs:${x}`), 'listensecs')) : null,
        toggle('Listen after reminders', needs('Say “snooze 10 minutes” after a reminder.'), v.snoozeListen, () => act('snoozelisten'), 'snoozelisten'),
        v.wake ? toggle('Wake word', needs(`Say “Hey ${v.wakeName || 'Roamies'}” to talk. Mic stays on.`), v.wakeWord, () => act('wakeword'), 'wakeword') : null,
        v.wake && v.wakeWord ? el('div', { className: 'setting' }, el('span', {}, 'Wake word name', el('small', { textContent: `Hey ${v.wakeName || 'Roamies'}` })),
          link('Change', () => act('wakename'), { k: 'wakename', aria: 'Change the wake word name' })) : null))];
  }
  // The keys that work from anywhere. On Wayland no app may hold its own, so it lists the commands to bind instead.
  const SHORTCUT_LABELS = { summon: 'Show or hide me', snap: 'Ask about an area', list: 'Your list' };
  const MOD_SYMBOL = { control: '⌃', option: '⌥', shift: '⇧', command: '⌘' };
  function shortcutPicks(label, key, { pairs, value }) {
    const mac = state.os === 'mac';
    const options = pairs.map(([id, name]) => [id, mac && id !== 'off' ? id.split('+').map(k => MOD_SYMBOL[k]).join('') : name, name]);
    const hints = Object.fromEntries(pairs.map(([id, name]) => [id, id === 'off' ? 'You can still type on Home.'
      : key === 'write' ? `Tap ${name}.` : id === state.writeKeys?.value ? `${name} swaps the two shortcuts.` : `Hold ${name} to talk.`]));
    const choices = picks(label, options, value, id => act(`${key}:${id}`), key, hints);
    if (mac) choices.classList.add('keys-mac');
    return choices;
  }
  function shortcutsPage() {
    const b = state.bind, sc = state.shortcuts, w = state.writeKeys;
    if (b) {
      return [group('Shortcuts', 'Add these as custom shortcuts in your keyboard settings, with any keys you like.', null,
        BIND_ROWS.filter(([k]) => b[k]).map(([k, label]) => el('div', { className: 'setting' },
          el('span', {}, label, ui.bindShown.has(k) ? el('small', { className: 'cmd', textContent: b[k] }) : null),
          link('Copy', () => send({ type: 'copy_bind', which: k }), { k: `bind-${k}`, aria: `Copy the command for ${label.toLowerCase()}` }))))];
    }
    if (!sc) return [group('Shortcuts', 'This computer doesn’t allow shortcuts that work from anywhere.', null)];
    return [
      sc.talk ? group('Talk', 'Tap for hands-free mode.', null,
        shortcutPicks('Talk keys', 'talk', sc.talk)) : null,
      w ? group('Type to me', 'Type beside the cursor.', null,
        shortcutPicks('Type-to-ask keys', 'write', { ...w, pairs: [...w.pairs, ['off', 'Off']] })) : null,
      group('Other keys', 'Press Esc to cancel.', null,
        sc.keys.map(({ id, words }) => {
          const rec = ui.rec === id, label = SHORTCUT_LABELS[id] ?? id;
          return el('div', { className: `setting${rec ? ' recording' : ''}` },
            el('span', {}, label, el('small', { textContent: rec ? 'Press the new keys…' : words, 'aria-live': rec ? 'polite' : null })),
            link(rec ? 'Cancel' : 'Change', () => { ui.rec = rec ? null : id; render(`rec-${id}`); }, { k: `rec-${id}`, aria: rec ? `Stop changing the keys for ${label.toLowerCase()}` : `Change the keys for ${label.toLowerCase()}` }));
        })),
    ];
  }
  // When the morning briefing is spoken by itself (a time, default 08:00), and where the weather is for (lat, lon; blank: no weather).
  function briefTimeRow() {
    return el('div', { className: 'setting' },
      el('span', { id: 'lbl-brieftime' }, 'Briefing time', el('small', { textContent: 'I speak it by myself at this time, once a day.' })),
      el('span', { className: 'px field' }, el('input', { type: 'time', value: state.brief.time || '08:00', min: '04:00', 'aria-labelledby': 'lbl-brieftime', 'data-k': 'brieftime', on: { change: (e) => { if (/^\d\d:\d\d$/.test(e.target.value)) act(`brieftime:${e.target.value}`); } } })));
  }
  // When the evening wrap-up comes by itself (default 21:00), also by voice: "wrap up my day".
  function wrapTimeRow() {
    return el('div', { className: 'setting' },
      el('span', { id: 'lbl-wraptime' }, 'Wrap-up time', el('small', { textContent: 'A summary of the day at this time, once a day.' })),
      el('span', { className: 'px field' }, el('input', { type: 'time', value: state.brief.wrap.time || '21:00', 'aria-labelledby': 'lbl-wraptime', 'data-k': 'wraptime', on: { change: (e) => { if (/^\d\d:\d\d$/.test(e.target.value)) act(`wraptime:${e.target.value}`); } } })));
  }
  function homeLocRow() {
    const input = el('input', { type: 'text', value: state.brief.loc || '', placeholder: 'Latitude, longitude (32.08, 34.78)', 'aria-labelledby': 'lbl-homeloc', 'data-k': 'homeloc', autocomplete: 'off', spellcheck: false, maxLength: 40 });
    const save = () => { const v = input.value.trim(); if (!v) return act('homeloc:clear'); if (/^-?\d{1,3}(\.\d+)?\s*[,;/\s]\s*-?\d{1,3}(\.\d+)?$/.test(v)) act(`homeloc:${v}`); else input.focus(); };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
    input.addEventListener('change', save);
    return el('div', { className: 'setting' },
      el('span', { id: 'lbl-homeloc' }, 'Home location', el('small', { className: 'wrap', textContent: 'For the weather in the briefing (Open-Meteo). Leave blank for none.' })),
      el('span', { className: 'px field' }, input));
  }
  // How many suggestions I may speak a day (proactive.mjs); also by voice: "be less proactive", "stop suggestions".
  function proactiveRow() {
    const n = state.proactive.level, list = [...new Set([0, 1, 2, 3, 5, n])].sort((x, y) => x - y);
    return el('div', { className: 'setting' },
      el('span', { id: 'lbl-proactive' }, 'Suggestions a day', el('small', { className: 'wrap', textContent: 'How often I may speak up with a heads-up. Off means never.' })),
      picks('Suggestions a day', list.map((x) => [String(x), x === 0 ? 'Off' : String(x)]), String(n), (x) => act(`proactive:${x}`), 'proactive'));
  }
  // Things I do on my own through the day.
  function routinesTab() {
    const f = state.focus;
    return { body: [
      state.reminders ? group('Reminders', 'How a reminder reaches you. Say “read my reminders”, or click the notification, to hear it.', null,
        toggle('Reminders as notifications', state.reminders.available ? 'A macOS notification from Jarvis, also on your list as “not yet read”.' : 'Notifications failed or are blocked: check System Settings, Notifications, Jarvis.', state.reminders.notify, () => act('remnotify'), 'remnotify'),
        toggle('Read reminders aloud when they fire', 'Off: I stay quiet until you ask or click.', state.reminders.aloud, () => act('remaloud'), 'remaloud'),
        el('div', { className: 'links' }, link('Send a test notification', () => act('remtest'), { k: 'remtest' }))) : null,
      group('Daily routines', null, null,
        state.proactive ? proactiveRow() : null,
        state.brief ? toggle('Morning briefing', 'Start each day with what’s due.', state.brief.on, () => act('morningbrief'), 'morningbrief') : null,
        state.brief?.on ? briefTimeRow() : null,
        state.brief?.unlock != null ? toggle('Welcome me at the first unlock', `Once a day, when you first unlock this Mac: every screen opens and you get your briefing.${state.brief.scene ? ` After it, and after two claps, I ${state.brief.scene}.` : ' Say “when I clap, play music” to add to it.'}`, state.brief.unlock, () => act('unlockhello'), 'unlockhello') : null,
        state.brief?.wrap ? toggle('Evening wrap-up', 'What got done, tomorrow, and what is due, once in the evening.', state.brief.wrap.on, () => act('wrapup'), 'wrapup') : null,
        state.brief?.wrap?.on ? wrapTimeRow() : null,
        state.everyday ? toggle('Weekly review', 'Sundays at 10:00: a notification, then ask “how was my week”.', state.everyday.week, () => act('weekauto'), 'weekauto') : null,
        state.everyday ? toggle('Morning inbox', state.everyday.gmail ? 'At 8:30 I sort new mail and leave reply drafts in Gmail. I never send them.' : 'Needs Gmail. Say “connect Gmail”.', state.everyday.inbox, () => act('inboxdaily'), 'inboxdaily') : null,
        state.brief?.deadlines ? toggle('Find bills in my mail', `Reads recent Gmail, at most every 6 hours, and asks before adding a deadline. Nothing is paid or opened.${state.brief.deadlines.open ? ` ${state.brief.deadlines.open} on my list.` : ''}`, state.brief.deadlines.scan, () => act('deadlinescan'), 'deadlinescan') : null,
        state.brief?.on ? homeLocRow() : null,
        state.brief?.on && state.brief.canTodoist ? toggle('Include Todoist', 'I open Todoist to read tasks. Stay signed in.', state.brief.todoist, () => act('brieftodoist'), 'brieftodoist') : null,
        f ? el('div', { className: 'setting' },
          el('span', {}, f.until ? 'Focus block running' : 'Focus distractions',
            el('small', { className: 'wrap', textContent: f.until ? `Until ${new Date(f.until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}${f.task ? ` · ${f.task}` : ''}` : `Say “focus for 30 minutes”. I watch for: ${f.list.slice(0, 4).join(', ')}${f.list.length > 4 ? '…' : ''}` })),
          f.until ? link('Stop', () => act('focusstop'), { k: 'focusstop', aria: 'Stop the focus block' }) : link('Edit', () => act('distractions'), { k: 'distractions', aria: 'Edit the distraction list' })) : null),
      watchGroup(),
      nightGroup(),
      jobGroup(),
    ] };
  }
  // Kitchen timers and the pages I look at every hour (sidecar/everyday.mjs). Both are made by asking; here they are stopped.
  function watchGroup() {
    const e = state.everyday; if (!e || !(e.timers.length || e.watches.length)) return null;
    const row = (title, small, id, stop) => el('li', { className: 'item mem' }, el('span', { className: 'text', dir: 'auto', title }, title, el('small', { textContent: small })), el('span', { className: 'row-btns' }, link('Stop', () => act(id), { k: id, aria: stop })));
    return group('Timers and watched pages', null, e.timers.length + e.watches.length, el('ul', { className: 'list', 'aria-label': 'Timers and watched pages' },
      ...e.timers.map((t) => row(t.name, `Rings at ${new Date(t.ends).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, `timerstop:${t.id}`, `Stop ${t.name}`)),
      ...e.watches.map((w) => row(w.title, w.what === 'price' ? `Price ${w.price.v.toLocaleString('en-US')} ${w.price.cur ?? ''}, checked every hour` : 'Changes, checked every hour', `watchstop:${w.id}`, `Stop watching ${w.title}`))));
  }
  // What he asked me to do while he sleeps (sidecar/overnight.mjs), and how last night went.
  function nightGroup() {
    const o = state.overnight; if (!o) return null;
    const last = o.report?.jobs ?? [], item = (title, small, bad, side = null) => el('li', { className: 'item mem' }, el('span', { className: 'text', dir: 'auto', title }, title, small ? el('small', { className: bad ? 'late' : '', textContent: small, title: small }) : null), side);
    const reports = (o.report?.jobs ?? []).map((j, i) => (j.report ? link(`Open report ${i + 1}`, () => act(`nightreport:${i}`), { k: `nightreport:${i}`, aria: `Open the report on ${j.text}` }) : null)).filter(Boolean);
    return group('Overnight', 'Say “overnight”, then what you want done. I start at 1:00 and report in the morning.', o.jobs.length || null,
      o.jobs.length || last.length ? el('ul', { className: 'list', 'aria-label': 'Overnight jobs' }, ...o.jobs.map((j) => item(j.text, j.state === 'working' ? 'Working on it' : 'Waiting for the night', false, j.state === 'waiting' ? el('span', { className: 'row-btns' }, link('Remove', () => act(`overnightstop:${j.id}`), { k: `overnightstop:${j.id}`, aria: `Remove ${j.text}` })) : null)),
        ...last.map((j) => item(j.text, j.state === 'done' ? j.short || j.outcome || 'Done' : `Not finished${j.outcome ? `: ${j.outcome}` : ''}`, j.state !== 'done'))) : el('p', { className: 'empty', textContent: 'Nothing for tonight yet.' }), reports.length ? el('span', { className: 'row-btns' }, ...reports) : null);
  }
  // Work an agent does at set times. They're made by asking (schedule_job); here they're run, paused or removed.
  function jobGroup() {
    const jobs = state.jobs ?? [];
    return group('Scheduled jobs', 'Ask me to schedule a recurring task.', jobs.length || null,
      jobs.length ? el('ul', { className: 'list', 'aria-label': 'Scheduled jobs' }, jobs.map((j) => el('li', { className: 'item mem' },
        el('span', { className: 'text', dir: 'auto', title: j.title }, j.title,
          el('small', { textContent: `${j.next}${j.repeat ? ` · ↻ ${j.repeat}` : ''}` }),
          j.last ? el('small', { className: j.bad ? 'late' : '', textContent: j.last, title: j.last }) : null),
        el('span', { className: 'row-btns' },
          link('Run now', () => act(`job:run:${j.id}`), { k: `job:run:${j.id}`, aria: `Run ${j.title} now` }),
          link(j.paused ? 'Resume' : 'Pause', () => act(`job:${j.paused ? 'resume' : 'pause'}:${j.id}`), { k: `job:pause:${j.id}`, aria: `${j.paused ? 'Resume' : 'Pause'} ${j.title}` }),
          armed('Remove', 'Confirm', `job:remove:${j.id}`, `job:remove:${j.id}`, `Remove ${j.title}`))))) : el('p', { className: 'empty', textContent: 'No scheduled jobs yet.' }));
  }
  // Apps and services I use through their MCP servers. They're added by asking me (I find the server, ask before
  // connecting, and take any key in the chat input); here they're switched off, signed in to or removed.
  const CONN_STATE = { connected: (x) => `Connected · ${x.toolCount} tool${x.toolCount === 1 ? '' : 's'}`, 'needs-login': () => 'Needs sign-in', 'needs-key': (x) => `Needs a key${x.error ? ` (${x.error.replace(/^needs /, '')})` : ''}`,
    error: (x) => `Not working: ${x.error ?? 'no answer'}`, off: () => 'Off', connecting: () => 'Connecting…', idle: () => 'Not connected yet' };
  function connectionsTab() {
    const list = state.connections ?? [];
    const { box, nav } = paged('connections', list, (x) => {
      const bad = x.state === 'error' || x.state === 'needs-key' || x.state === 'needs-login';
      // Two lines: the connection and its switch, then its approval and actions (one row was too tight at 560px).
      const always = state.trustAll || x.trust === 'always';
      return el('li', { className: 'acct conn' },
        el('div', { className: 'setting' },
          el('span', { id: `lbl-mcp-${x.name}` }, el('span', { className: 'acct-name' }, x.name, x.state === 'connected' ? el('span', { className: 'led on', role: 'img', 'aria-label': 'Connected', 'data-tip': 'Connected' }) : null),
            el('small', { className: bad ? 'late' : '', textContent: (CONN_STATE[x.state] ?? CONN_STATE.idle)(x), title: x.where })),
          el('button', { className: 'px switch', type: 'button', role: 'switch', 'aria-checked': String(!!x.enabled), 'aria-labelledby': `lbl-mcp-${x.name}`, 'data-k': `mcp:sw:${x.name}`,
            on: { click: () => act(`mcp:${x.enabled ? 'off' : 'on'}:${x.name}`) } })),
        el('div', { className: 'conn-acts' },
          el('label', { className: 'conn-trust' }, el('span', { textContent: 'Approval' }),
            el('span', { className: 'px field select' },
              el('select', { 'aria-label': `Approval for ${x.name}`, 'data-k': `mcp:trust:${x.name}`, disabled: !!state.trustAll,
                title: state.trustAll ? 'Allow every connection is on' : null,
                on: { change: (e) => act(`mcp:trust:${x.name}:${e.target.value}`) } },
                el('option', { value: 'ask', textContent: 'Ask first', selected: !always }),
                el('option', { value: 'always', textContent: 'Always allow', selected: always })))),
          el('span', { className: 'row-btns' },
            x.state === 'needs-login' ? link('Sign in', () => act(`mcp:login:${x.name}`, true), { k: `mcp:login:${x.name}`, aria: `Sign in to ${x.name}` }) : null,
            armed('Remove', 'Confirm', `mcp:remove:${x.name}`, `mcp:remove:${x.name}`, `Remove the ${x.name} connection and its keys`))));
    }, { label: 'Connections', empty: 'No apps connected yet.' });
    return {
      body: [
        group('App permissions', null, null,
          toggle('Allow every connection', 'I still ask to delete, send or pay.', !!state.trustAll, () => act('mcp:trustall'), 'trustall')),
        el('div', { className: 'group paged' }, box),
      ],
      foot: foot(btn('Connect an app', () => act('askconnect', true), { k: 'askconnect' }), nav),
    };
  }
  // What I may do, and when I start.
  // Jarvis's own computer (sidecar/workplace.mjs).
  function computerGroup() {
    const c = state.computer; if (!c) return null;
    const words = { unset: 'Not set up. Long jobs run on this Mac.', ok: 'Answering', down: 'Not answering', nonode: 'Answers, but not set up yet', unknown: 'Not tested yet' }[c.state];
    return group('Jarvis’s computer', 'A server of yours, over Tailscale and SSH, for long jobs that need no Mac apps.', null,
      el('p', { className: 'why wrap', textContent: c.host ? `${c.host}: ${words}` : words }),
      el('span', { className: 'row-btns' }, ...[['setup', c.host ? 'Change' : 'Set up'], ['test', 'Test'], ['copy', 'Copy server setup'], ...(c.host ? [['remove', 'Remove']] : [])].map(([id, label]) => link(label, () => act(`computer:${id}`), { k: `computer:${id}` }))));
  }
  function generalPage() {
    return [
      computerGroup(),
      group('App preferences', null, null,
        toggle('Sound effects', null, state.sound, () => act('sound'), 'sound'),
        state.login ? toggle(state.login.keep ? 'Keep Jarvis open' : 'Open at login', state.login.keep ? 'I open when you log in, and again if I ever stop. Quit from the menu and I stay closed.' : null, state.login.on, () => act('login'), 'login') : null,
        state.notch != null ? group('Where I appear', null, null,
          picks('Where I appear', [['off', 'Beside the cursor'], ['drop', 'Capsule'], ...(state.notchReal ? [['spread', 'Notch']] : [])], state.notch, (x) => act(`notch_${x}`), 'notch',
            { off: 'I follow your cursor.', spread: 'I expand sideways from the notch.', drop: state.notchReal ? 'I drop down from the notch.' : 'I appear at the top of the screen.' })) : null,
        state.gameMode != null ? toggle('Game mode', 'I move to the edge in fullscreen games.', state.gameMode, () => act('gamemode'), 'gamemode') : null,
      ),
      group('Permissions', null, null,
        toggle('Allow file edits and commands', null, state.actions, () => act('actions'), 'actions'),
        state.actions ? toggle('Skip Allow prompts', 'Blocked steps stay blocked.', state.skipAllow, () => act('skipallow'), 'skipallow') : null,
        state.actions ? toggle('Screen control in missions', 'Mission helpers can look at and use other apps.', state.missionScreen !== false, () => act('missionscreen'), 'missionscreen') : null,
        state.actions ? group('Ask before (in missions)', null, null,
          ...[['payment', 'Payments'], ['message', 'Sending messages and emails'], ['public', 'Posting publicly'], ['delete', 'Deleting things'], ['account', 'Creating accounts'], ['install', 'Installing skills and connections']]
            .map(([c, n]) => toggle(n, null, !(state.approvalsOff ?? []).includes(c), () => act(`apprskip:${c}`), `apprskip-${c}`))) : null,
        state.contextAware != null ? toggle('Know what I am working on', 'The app and window in front, never a password window.', state.contextAware, () => act('ctxaware'), 'ctxaware') : null,
        state.clipHistory != null ? toggle('Remember what I copy', 'The last 10 texts, never on disk. Passwords are skipped.', state.clipHistory, () => act('cliphistory'), 'cliphistory') : null,
        state.away?.on ? toggle('Call my iPhone when you need me', 'When a question waits for you and you are away from this Mac. 8:00 to 22:00.', state.away.need, () => act('callneed'), 'callneed') : null,
        state.away?.on && state.instinctLink?.set ? toggle('If I miss it, ask Instinct to phone me', null, state.away.backup, () => act('callbackup'), 'callbackup') : null,
        state.away ? toggle('Finish what the voice starts', 'When I only talk about doing something, a second model does it.', state.away.finisher, () => act('finisher'), 'finisher') : null,
        state.instinctLink?.set ? toggle('Link with Instinct', state.instinctLink.canRead ? 'I read its messages as they come and tell you.' : 'I need Full Disk Access to read them: System Settings, Privacy & Security, Full Disk Access, Terminal (it starts me). Then restart me.', state.instinctLink.on, () => act('instinctlink'), 'instinctlink') : null,
        state.instinctLink?.set && state.instinctLink.on ? toggle('Do simple things Instinct asks', 'Reminders, timers, notes, web pages, music, calendar. For anything else I ask you.', state.instinctLink.act, () => act('instinctact'), 'instinctact') : null,
        state.instinctLink?.set && state.instinctLink.on ? toggle('Share my memory with Instinct', 'You see the list first. Never health, money or passwords.', state.instinctLink.share, () => act('instinctshare'), 'instinctshare') : null,
        state.instinctAsk != null ? toggle('Ask before texting Instinct', null, state.instinctAsk, () => act('instinctask'), 'instinctask') : null,
        state.recentActivity != null ? toggle('Recent activity', 'Show history on Home until I quit.', state.recentActivity, () => act('recentactivity'), 'recentactivity') : null,
        state.learnSkills != null ? toggle('Learn skills', 'Save steps from successful long tasks.', state.learnSkills, () => act('learnskills'), 'learnskills') : null,
      ),
      state.screenMemory ? group('Screen memory', 'The text of the window in front, kept on this Mac for 30 days. Never pictures, passwords, banking or private windows.', null,
        toggle('Remember what was on my screen', null, state.screenMemory.status !== 'off', () => act('screenmem'), 'screenmem'),
        state.screenMemory.status !== 'off' ? el('div', { className: 'actions' }, btn(state.screenMemory.status === 'paused' ? 'Resume screen memory' : 'Pause screen memory for 1 hour', () => act('screenmem:pause'), { k: 'screenmem-pause' })) : null,
      ) : null,
      mobileGroup(),
      state.sync ? group('Memory sync', null, null,
        el('div', { className: 'setting' },
          el('span', {}, 'Sync memory', el('small', { title: state.sync.dir, textContent: !state.sync.dir ? 'Share reminders and memory across devices.' : state.sync.error ? `Not syncing: ${state.sync.error}` : `Via ${state.sync.dir.split(/[\\/]/).filter(Boolean).pop()}${state.sync.at ? ` · ${new Date(state.sync.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}` })),
          state.sync.dir ? [state.sync.paused ? link('Sync anyway', () => act('syncallow'), { k: 'syncallow', danger: true, aria: 'Sync anyway, removing those items on every computer' }) : null,
            link('Stop', () => act('syncstop'), { k: 'syncstop', aria: 'Stop syncing memory' })] : link('Set up', () => act('syncsetup'), { k: 'syncsetup', aria: 'Set up memory sync' }))) : null,
    ];
  }
  document.addEventListener('scroll', (e) => { if (e.target.classList?.contains('pane')) e.target.classList.toggle('up', e.target.scrollTop > 4); }, { capture: true, passive: true }); // the fade under the header (dash.css)
  // Update Jarvis (self-built copies only: state.jarvisUpdate is null elsewhere). Asks once, then the app pulls,
  // rebuilds and restarts itself; the last lines of progress show here meanwhile.
  function jarvisUpdateGroup() {
    const u = state.jarvisUpdate;
    if (!u) return null;
    const running = u.phase === 'running' || u.phase === 'done';
    return group('Update Jarvis', 'Builds the newest version, the one on this Mac or else the latest online, and restarts me. It takes a few minutes. No Terminal needed.', null,
      el('div', { className: 'links' },
        running ? el('span', { className: 'empty', role: 'status', textContent: u.phase === 'done' ? 'Restarting…' : `${u.step || 'Starting'}…` })
          : armed('Update Jarvis', 'Yes, update now', 'jarvis-update', 'jarvis_update', 'Update Jarvis and restart it')),
      u.phase === 'failed' ? el('p', { className: 'empty', role: 'alert', textContent: u.message }) : null,
      running && u.lines.length ? el('pre', { className: 'empty', 'aria-label': 'Progress', textContent: u.lines.join('\n') }) : null);
  }
  function aboutPage() {
    return [
      jarvisUpdateGroup(),
      group('Help', null, null,
        el('div', { className: 'links' },
          link('Setup guide', () => act('setup', true), { k: 'setup' }))),
      group('Diagnostics', null, null,
        el('div', { className: 'links' },
          link('Show logs', () => act('logs'), { k: 'logs' }),
          link('Save diagnostics', () => act('diagnostics'), { k: 'diagnostics', aria: 'Save a diagnostics file to send when something goes wrong' }),
          // Only once there is one: the latest error anyone saw, in full, for pasting into a report.
          state.problem ? link('Copy last error', copyProblem, { k: 'copy-problem' }) : null)),
    ];
  }

  // ---------------------------------------------------------------- What's new
  // One change per row, from whatsnew.json (written with each commit): this update's first, lit, then the rest.
  // This update: everything since the version they updated from (whatsNewFrom), else this version's own.
  let news = null;
  fetch('whatsnew.json').then((r) => r.json()).then((d) => { news = Array.isArray(d?.updates) ? d.updates : []; })
    .catch(() => { news = []; }).finally(() => { if (state && tab === 'whatsnew') render(); });
  const KIND = { new: 'New', improved: 'Improved', fixed: 'Fixed', removed: 'Removed' };
  const later = (a, b) => {
    const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
    for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
    return false;
  };
  function whatsNewPage() {
    if (!news) return [];
    const from = state.whatsNewFrom, now = state.version;
    const fresh = (u) => u.version == null || (from ? later(u.version, from) && !later(u.version, now) : u.version === now);
    const all = news.flatMap((u) => (u.items ?? []).map((it) => ({ ...it, version: u.version, date: u.date, fresh: fresh(u) })));
    all.sort((a, b) => b.fresh - a.fresh);
    const lit = all.filter((r) => r.fresh).length;
    const day = (d) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    const { box, nav } = paged('whatsnew', all, (r) => el('li', { className: `item wn${r.fresh ? ' fresh' : ''}` },
        el('div', { className: 'wn-top' },
          el('span', { className: 'wn-title', textContent: r.title }),
          el('span', { className: `wn-kind k-${r.kind}`, textContent: KIND[r.kind] ?? r.kind })),
        el('span', { className: 'wn-date', textContent: `${day(r.date)} · ${r.version ? `v${r.version}` : 'Not out yet'}` }),
        el('p', { className: 'wn-text', textContent: r.text }),
        r.fresh ? el('span', { className: 'sr-only', textContent: 'In this update.' }) : null),
    { label: "What's new", empty: 'Nothing here yet.' });
    return [
      el('div', { className: 'group paged' }, el('div', { className: 'ghead' },
        el('h2', {}, "What's new", el('span', { className: 'n', textContent: `v${now}` })),
        el('p', { textContent: lit ? `${lit} ${lit === 1 ? 'change' : 'changes'} in this update, highlighted below.` : 'Latest changes first.' })), box),
      foot(null, nav),
    ];
  }

  // ---------------------------------------------------------------- render
  const workspaceUi=window.PanelWorkspace?.({el,icon,send,act,show,get:()=>state,
    voiceSettings:()=>[...(state.geminiLiveVoice?[group('Conversation voice',null,null,el('p',{textContent:'Gemini Live · '+state.geminiLiveVoice}),toggle('Speak replies','Hear replies and task updates in the same voice.',state.replies==='voice',()=>act('replies:'+(state.replies==='voice'?'text':'voice')),'workspace-speech'),volumeRow())]:speakingPage()),...listeningPage()],settings:generalPage,
    fill:t=>{if(!chatInput)chatPage();chatInput.value=t;growChat();chatInput.focus();},
    legacy:{render,card:taskCard,areas:()=>dashUi?.areas()??[]}})??null;
  if(workspaceUi)for(const name of Object.keys(workspaceUi.pages)){
    const b=el('button',{id:'nav-'+name,type:'button','data-page':name,textContent:({workspaceSettings:'Settings',appconnections:'Connections'})[name]??name[0].toUpperCase()+name.slice(1)});
    document.querySelector('.nav').append(el('li',{},b));
    document.querySelector('.body').append(el('section',{className:'pane',id:'pane-'+name,hidden:true,'aria-label':name}));
  }
  const PANES = { home, chat: chatPage, memory, abilities: abilitiesPage, activity: activityPage, model: modelPage, appearance: appearancePage, speaking: speakingPage, listening: listeningPage, shortcuts: shortcutsPage, general: generalPage, about: aboutPage, whatsnew: whatsNewPage, ...(workspaceUi?.pages??{}) };
  // focusKey: what to focus after (a data-k, or an element id); otherwise whatever had focus keeps it.
  function render(focusKey, animate = false) {
    if (!state) return;
    const active = document.activeElement;
    head();
    if(!focusKey&&tab==='notes'&&active?.id==='workspace-note')return;
    try { dashUi?.chrome($('frame'), tab); } catch (e) { console.error('dashboard header', e); }
    // The Chat tab updates in place: its input keeps focus, its draft and its caret.
    if (tab === 'chat' && !focusKey && !animate && $('chat-list') && !$('pane-chat').hidden) return updateChat();
    const typing = active?.id === 'question' && tab === 'home' && !focusKey && !animate;
    // Refit around a focused search field without replacing it or moving its caret.
    if (active?.id === 'find-facts' && !focusKey && !animate && tab === 'memory' && ui.mtab === 'facts') return refreshFacts(false);
    // Never rebuild under someone typing a key: catch up when they leave the field.
    if (!typing && !focusKey && !animate && active?.tagName === 'INPUT' && active.closest('.pane')) { deferred = true; return; }
    deferred = false;
    const keep = focusKey ?? active?.dataset?.k ?? (active?.closest('.pane') ? active.id : null);
    hideTip();
    const pane = $(`pane-${tab}`);
    const scroll = (pane.querySelector('.page-body') ?? pane).scrollTop, activityScroll = $('activity')?.scrollTop;
    const field = ui.key && pane.querySelector(`#key-${CSS.escape(ui.key)}`);
    const draft = field?.value;
    const same = render.tab === tab; render.tab = tab;
    const before = new Set([...pane.querySelectorAll('[data-anim]')].filter(shown).map((n) => n.dataset.anim));
    const page = PANES[tab];
    const content = page().flat().filter(Boolean);
    const footer = content.at(-1)?.classList.contains('pfoot') ? content.pop() : null;
    const paged = !!footer || content.some(n => n.querySelector('.pagebox'));
    const scroller = paged ? el('div', { className: 'page-body' }, ...content) : pane;
    pane.classList.toggle('paged', paged);
    if (typing) {
      // Keep the live input attached for composition, selection and native undo.
      const [composer, ...rest] = content, form = composer.querySelector('form'), input = form.querySelector('input');
      active.placeholder = input.placeholder;
      active.setAttribute('aria-label', input.getAttribute('aria-label'));
      const updateAfter = (node, ...siblings) => {
        while (node.nextElementSibling) node.nextElementSibling.remove();
        node.after(...siblings);
      };
      updateAfter(active, ...Array.from(form.children).slice(1));
      updateAfter(active.parentElement, ...[composer.querySelector('.quick')].filter(Boolean));
      updateAfter(active.closest('.composer'), ...rest);
    } else pane.replaceChildren(...(paged ? [scroller, footer].filter(Boolean) : content));
    keepGone();
    workspaceUi?.chrome(tab);
    fit();
    if (draft && ui.key) {
      const input = pane.querySelector(`#key-${CSS.escape(ui.key)}`);
      if (input) input.value = draft;
    }
    if (activityScroll && $('activity')) $('activity').scrollTop = activityScroll;
    const screen = tab === 'home' ? state.dash?.area : tab, other = render.screen !== screen; render.screen = screen; // another screen starts at its top
    scroller.scrollTop = other || focusKey?.startsWith('tab-') ? 0 : scroll; pane.classList.toggle('up', pane.scrollTop > 4);
    if (same && !animate) for (const n of pane.querySelectorAll('[data-anim]')) if (shown(n) && !before.has(n.dataset.anim)) grow(n, true);
    // Rows fill in one after another (a page's worth; the rest come with the last), only when it opens or
    // the tab changes, never on the updates that arrive while it's open.
    pane.classList.toggle('enter', animate);
    if (animate) {
      let i = 0;
      for (const n of pane.children) { n.style.setProperty('--i', Math.min(i++, 10)); for (const li of n.querySelectorAll('.list > li')) li.style.setProperty('--i', Math.min(i++, 10)); }
      clearTimeout(render.t); render.t = setTimeout(() => pane.classList.remove('enter'), 600);
    }
    if (keep && !typing) pane.querySelector(`[data-k="${CSS.escape(keep)}"], #${CSS.escape(keep)}`)?.focus({ preventScroll: !focusKey });
  }
  document.addEventListener('focusout', (e) => { if (deferred && e.target.tagName === 'INPUT') setTimeout(() => deferred && render(), 0); });
  // The window changes size with the screen it opens on: as many rows as fit there.
  let resizeTimer = 0;
  addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => state && render(), 120); });

  // Text zoom can change the space for rows without a window resize.
  const refit = () => { if (state && $('pane-' + tab).classList.contains('paged')) render(); };
  if (window.ResizeObserver) new ResizeObserver(refit).observe(document.querySelector('.split'));
  document.fonts?.ready.then(refit);

  // copy: the app has the full error behind this line; Copy details puts it on the clipboard (and the note stays
  // up longer, to leave time to press it).
  const copyProblem = () => send({ type: 'copy_problem', from: 'panel' });
  let noteTimer = 0;
  function note(text, bad = false, copy = false) {
    const n = $('note');
    n.replaceChildren(el('span', { textContent: text, title: text }), ...(copy ? [link('Copy details', copyProblem, { k: 'note-copy' })] : []));
    n.append(el('button', { type: 'button', className: 'link', 'aria-label': 'Dismiss message', on: { click: () => { n.hidden = true; } } }, icon('close')));
    n.removeAttribute('title'); n.className = `note${bad ? ' bad' : ''}`; n.hidden = false;
    clearTimeout(noteTimer); noteTimer = setTimeout(() => { n.hidden = true; }, copy ? 20000 : bad ? 9000 : 5000);
  }

  // ---------------------------------------------------------------- sidebar and keys
  const TABS = Object.keys(PANES);
  // The dashboard (dash.js): its header, its screens and its bar, drawn with this page's tools.
  const dashUi = window.PanelDash?.({ el, icon, send, act, ui, get: () => state, render, show, ago, card: taskCard,
    // Writes a sentence into the ask box for him to finish. The cursor goes to the first gap (two spaces), else to the end.
    fill: (t) => { if (tab !== 'home') show('home'); question = t; render('question'); const i = $('question'); if (!i) return; i.focus(); const gap = t.indexOf('  '), at = gap < 0 ? t.length : gap + 1; i.setSelectionRange?.(at, at); } }) ?? null;
  // Full window: the header moves it, like any window's title bar.
  $('dash-top')?.addEventListener('mousedown', (e) => { if (state?.dash?.full && e.button === 0 && e.detail === 1 && !e.target.closest('button')) invoke('drag_window').catch(() => {}); });
  const navi = (t) => $(`nav-${t}`);
  function show(name, focus = false) {
    // Pages that became Abilities tabs (and Memory's old Skills tab) open that tab.
    if (ABILITY_TABS.some(([id]) => id === name)) { ui.tabs.abilities = name; name = 'abilities'; }
    if (!Object.hasOwn(PANES, name)) name = name === 'settings' ? 'model' : 'home';
    const changed = name !== tab;
    if (!changed && !focus) return;
    if (changed && (['chat','voice'].includes(tab) || ['chat','voice'].includes(name))) send({type:'chat_watch',on:['chat','voice'].includes(name)});
    if(changed&&['notes','files','overview','appconnections'].includes(name))workspaceUi?.refresh(); // the sidecar sends the messages only while the tab is open
    if(changed&&(tab==='voice'||name==='voice'))send({type:'panel_meter_watch',on:name==='voice'});
    tab = name; if (name === 'activity') { ui.task = null; send({ type: 'dash', do: 'history' }); }
    disarm(); ui.key = null; ui.rec = null;
    for (const t of TABS) {
      if (t === name) navi(t).setAttribute('aria-current', 'page'); else navi(t).removeAttribute('aria-current');
      $(`pane-${t}`).hidden = t !== name;
    }
    if (changed) $('pane-' + name).scrollTop = 0;
    render(null, changed);
    const t = navi(name);
    if (changed) { t.classList.remove('ping'); void t.offsetWidth; t.classList.add('ping'); }
    compactPages.options[TABS.indexOf(name)].selected = true;
    if (focus) (t.offsetWidth === 0 ? compactPages : t).focus({ preventScroll: true });
  }
  document.querySelector('.side').addEventListener('animationend', (e) => e.target.classList.remove('ping'));
  const compactPages = el('select', { id: 'compact-pages', 'aria-label': 'Page', on: { change: e => show(e.target.value) } },
    TABS.map(t => el('option', { value: t, textContent: navi(t).textContent, selected: t === tab })));
  document.querySelector('.side').prepend(compactPages);
  for (const t of TABS) navi(t).addEventListener('click', () => show(t));
  // Up and down walk the sidebar (Home and End jump to its ends); Tab goes on into the page.
  document.querySelector('.side').addEventListener('keydown', (e) => {
    const i = TABS.indexOf(e.target.dataset?.page);
    if (i < 0) return;
    const n = TABS.length;
    const j = e.key === 'ArrowDown' ? (i + 1) % n : e.key === 'ArrowUp' ? (i + n - 1) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
    if (j >= 0) { e.preventDefault(); show(TABS[j], true); }
  });
  // Changing a shortcut on the Shortcuts page: the next key with Control, Option (Alt) or Command (Win) is the new one.
  const KEY_CODE = /^(Key[A-Z]|Digit\d|F\d{1,2}|Space|Backquote|Minus|Equal|BracketLeft|BracketRight|Backslash|Semicolon|Quote|Comma|Period|Slash)$/;
  document.addEventListener('keydown', (e) => {
    const which = ui.rec;
    if (!which) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.key === 'Escape') { ui.rec = null; render(`rec-${which}`); return; }
    if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key) || !KEY_CODE.test(e.code)) return;
    const mods = [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Command'].filter(Boolean);
    if (!mods.some((x) => x !== 'Shift')) { note(state.os === 'mac' ? 'Hold Control, Option or Command too.' : 'Hold Ctrl or Alt too.', true); return; }
    ui.rec = null;
    act(`shortcut:${which}:${[...mods, e.code].join('+')}`);
    render(`rec-${which}`);
  }, true);
  // Radio groups: arrows move the choice, like the setup guide's.
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.defaultPrevented && tipFor) { e.preventDefault(); hideTip(); return; }
    if (e.key === 'Escape' && !e.defaultPrevented) { const was = ui.arm; if (ui.key) closeKey(); else if (disarm()) render(was ?? undefined); else hide(); return; }
    const tl = e.target.closest?.('[role="tablist"]');
    if (tl && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      e.preventDefault();
      const all = [...tl.querySelectorAll('[role="tab"]')], i = all.indexOf(e.target);
      all[(i + (e.key === 'ArrowRight' ? 1 : all.length - 1)) % all.length]?.click();
      return;
    }
    const g = e.target.closest?.('[role="radiogroup"]');
    if (!g || !['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    const all = [...g.querySelectorAll('[role="radio"]')], i = all.indexOf(e.target);
    const next = all[(i + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length];
    next?.click();
    // Focus follows the choice (the group may be redrawn when the new state arrives).
    const k = next?.dataset.k;
    if (k) { next.focus(); setTimeout(() => document.querySelector(`[data-k="${CSS.escape(k)}"]`)?.focus(), 200); }
  });
  // The recent list's "2m ago" stays true while it's open.
  setInterval(() => { if (tab === 'home' && !document.hidden) render(); }, 30000);

  // Switching on and off. main.rs calls these as it shows the window and before it hides it. One listener, and it
  // only acts on the animation that's playing now: a close cut short (the window hides on the last frame, which
  // pauses it) must never finish later and blank the panel it just reopened.
  const body = $('frame');
  body.addEventListener('animationend', (e) => {
    if (e.target !== body) return;
    if (e.animationName === 'crt-on' && body.classList.contains('opening')) body.classList.remove('opening');
    else if (e.animationName === 'crt-off' && body.classList.contains('shutting')) { body.classList.remove('shutting'); body.classList.add('shut'); }
  });
  window.__panelOpen = (fromBottom = false) => {
    body.classList.remove('shut', 'shutting', 'opening');resumeAvatar();
    // The Roamie switches on with the panel, and waves if it's been a while.
    if (avatar) { avatar.kit.vanish(null, true); setTimeout(() => { avatar.appear(); if (Date.now() - seen.opened > 10 * 60e3) setTimeout(() => avatar.act('wave'), 500); seen.opened = Date.now(); }, REDUCED.matches ? 0 : 120); }
    body.classList.toggle('from-bottom', !!fromBottom);
    if (tab === 'chat') send({ type: 'chat_watch', on: true }); // the sidecar forgets it when the panel closes
    if (REDUCED.matches) return render(null, false);
    void body.offsetWidth;
    body.classList.add('opening');
    render(null, true);
  };
  window.__panelShut = () => {
    send({type:'panel_meter_watch',on:false});window.Rise?.end(); if (window.HandMode?.on) window.HandMode.leave(false); // the camera never runs behind a closed window
    disarm(); ui.key = null; unarmQuit();
    body.classList.remove('opening');
    if (REDUCED.matches) { body.classList.add('shut'); return; }
    body.classList.add('shutting');
  };
  // A click anywhere else puts an armed Confirm back.
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest?.('#head-quit')) unarmQuit();
    if (ui.arm && !e.target.closest?.('.arm[aria-pressed="true"]')) {
      const b = document.querySelector('.pane .arm[aria-pressed="true"]');
      disarm();
      if (b) {
        b.setAttribute('aria-pressed', 'false');
        b.setAttribute('aria-label', b.getAttribute('aria-label').replace(/^Confirm: /, ''));
      }
    }
  }, true);

  let buildFrame=null, buildRef=null;
  function showBuildPreview(p) {
    if (!p?.html || p.html.length>2000000) return;
    document.getElementById('builder-view')?.remove();
    buildRef=p.ref; const frame=buildFrame=el('iframe',{title:p.title,sandbox:'allow-scripts allow-forms allow-modals',srcdoc:p.html});
    const box=el('section',{id:'builder-view',role:'dialog','aria-label':p.title},
      el('header',{},el('strong',{textContent:p.title}),btn('Close preview',()=>{box.remove();buildFrame=null;buildRef=null;})),frame);
    document.body.append(box);
  }
  addEventListener('message',e=>{const m=e.data;if(!buildFrame||e.source!==buildFrame.contentWindow||!m?.jarvis||!Number.isSafeInteger(m.i)||!['load','save'].includes(m.k)||!buildRef)return;
    send({type:'panel_preview_data',ref:buildRef,id:m.i,action:m.k,value:m.v});
  });
  window.__panel = (m) => {
    window.HandMode?.receive(m);
    if (m.kind === 'state') {
      const first = !state,notesChanged=tab==='notes'&&state?.workspaceData?.at!==m.state.workspaceData?.at; state = m.state;
      if (m.state.mtab === 'facts' || m.state.mtab === 'commits') ui.mtab = m.state.mtab;
      if (ui.arm && !document.querySelector(`[data-k="${CSS.escape(ui.arm)}"]`)) ui.arm = null;
      if(!state.standby){render(notesChanged?'workspace-note':null, first);resumeAvatar();} if (!CARD) window.Rise?.state(state);
      if(first&&workspaceUi&&!m.state.tab&&!CARD)show('chat',true);
      if (m.state.tab) show(m.state.tab, true); // opened for a reason (asked with nothing signed in: the Model page)
    }
    else if(m.kind==='compose'){show('chat');chatInput.value=String(m.text??'');growChat();chatInput.focus();}
    else if(m.kind==='voice_meter')workspaceUi?.meter(m.v);
    else if (m.kind === 'note_saved') {workspaceUi?.saved(m.id);note('Note saved.');render('workspace-note');}
    else if (m.kind === 'builder_preview') showBuildPreview(m.preview);
    else if (m.kind === 'builder_data' && m.ref===buildRef) buildFrame?.contentWindow.postMessage({jarvis:1,i:m.id,v:m.value,no:m.error},'*');
    else if (m.kind === 'asked') asked(m.id, m.error);
    else if (m.kind === 'note') note(m.text, m.bad, m.copy);
    else if (m.kind === 'close') hide(); // "close the dashboard"
    else if (m.kind === 'copied' && m.which === 'problem') note(m.ok ? 'Copied the error details. Paste them into your report.' : "Couldn't copy the error details. Try Save diagnostics.", !m.ok);
    else if (m.kind === 'copied') {
      if (!m.ok && state?.bind?.[m.which]) { ui.bindShown.add(m.which); render(`bind-${m.which}`); }
      note(m.ok ? 'Copied. Paste it into a new custom shortcut.' : "Couldn't copy it. Select the command and copy it instead.", !m.ok);
    }
  };
  if (CARD) { document.documentElement.classList.add('in-card'); if (CARD.startsWith('tab:')) show(CARD.slice(4)); }
  else window.HandMode?.init({ send, act, icon: (n) => dashUi?.ic(n) ?? icon(n), areas: () => dashUi?.areas() ?? [], get: () => state });
  if (!CARD) window.Rise?.init({ icon: (n) => dashUi?.ic(n) ?? icon(n), areas: () => dashUi?.areas() ?? [], standby:(wake)=>send({type:'dash',do:'standby',on:false,wake}),restore:()=>send({type:'standby_view_end'}),paint:(at)=>send({type:'wake_painted',at,ms:Math.max(0,Date.now()-at)}),go: (area) => { if(area==='chat'){show('chat');render();return;}send({ type: 'dash', do: 'area', area }); if (state?.dash) state.dash.area = area; show('home'); render(); } });
  send({ type: 'panel_open' });
  // The first show: the window was made hidden, so the switch-on is played here (main.rs's call may land
  // before this script has run).
  window.__panelOpen();

  // ---------------------------------------------------------------- browser preview
  function preview() {
    document.title = 'Roamies panel (preview with sample data)';
    const at = Date.now(), q = new URLSearchParams(location.search);
    const CLAUDE_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'];
    const s = {
      version: '0.9.0', os: /Win/.test(navigator.platform) ? 'win' : 'mac',
      status: { state: 'ready', text: 'Ready' }, busy: false, canNew: true,
      model: q.has('effort') ? { provider: 'local', id: 'local/gpu-box/qwen3', name: 'Qwen3', providerLabel: 'Local models' } : { provider: 'anthropic', id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', providerLabel: 'Anthropic' },
      providers: [
        { id: 'anthropic', label: 'Anthropic', on: true, method: 'oauth', key: true, signedIn: true, models: [{ id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', levels: CLAUDE_LEVELS }, { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', levels: CLAUDE_LEVELS }] },
        { id: 'openai', label: 'OpenAI', on: false, method: 'oauth', key: true, models: [] },
        { id: 'gemini', label: 'Gemini', on: true, method: 'key', key: true, keySaved: true, models: [{ id: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash', levels: ['high'] }, { id: 'gemini-4-neon', name: 'Gemini 4 Neon', levels: ['high'] }] },
        { id: 'moonshot', label: 'Kimi (Moonshot)', on: false, method: 'key', models: [], kinds: [
          { id: 'kimi-code', label: 'Kimi Code', billing: 'Uses your Kimi Code plan. Create the key in the Kimi Code Console.' },
          { id: 'moonshot', label: 'Moonshot', billing: 'Pay-per-token from platform.moonshot.ai.' }] },
        { id: 'local', label: 'Local models', on: q.has('local'), method: 'local', models: q.has('local') ? [...(q.has('effort') ? [{ id: 'local/gpu-box/qwen3', name: 'Qwen3 (GPU box)', levels: [] }] : []), { id: 'local/ollama/qwen3-vl:8b', name: 'qwen3-vl:8b (Ollama)', levels: [] }] : [],
          // A coding model that can't see images: only the subagent pickers offer it.
          textModels: q.has('local') ? [{ id: 'local/ollama/qwen3-coder:30b', name: 'qwen3-coder:30b (Ollama)', levels: [] }] : [] },
        ...['xAI', 'GLM (Z.ai)', 'MiniMax', 'Xiaomi', 'DeepSeek', 'Sakana', 'OpenRouter', 'Hugging Face'].map((label) => ({ id: label.toLowerCase().replace(/\W/g, ''), label, on: false, method: 'key', models: [] })),
      ],
      // ?local: Ollama connected, LM Studio not running, and an added server whose models can't see images.
      localServers: [
        { id: 'ollama', label: 'Ollama', custom: false, baseUrl: null, on: q.has('local'), note: '' },
        { id: 'lmstudio', label: 'LM Studio', custom: false, baseUrl: null, on: q.has('local'), note: q.has('local') ? "LM Studio isn't running." : '' },
        ...(q.has('local') ? [{ id: 'gpu-box', label: 'GPU box', custom: true, baseUrl: 'http://192.168.1.40:8000/v1', on: true, note: q.has('effort') ? '' : 'None marked as seeing images. Re-add to change.' }] : []),
      ],
      loggingIn: null,
      chat: { messages: [{ role: 'user', text: 'What is on my list today?' }, { role: 'assistant', text: 'Two things: the dentist at 3 and the report due tonight.' }] },
      recent: [
        { at: at - 20e3, kind: 'did', text: 'Saved to memory' },
        { at: at - 25e3, kind: 'did', text: 'Searched the web' },
        { at: at - 30e3, kind: 'ask', text: "what's a good name for the new release?" },
        { at: at - 9 * 60e3, kind: 'bad', text: "Couldn't finish: read budget.xlsx" },
        { at: at - 9.2 * 60e3, kind: 'did', text: 'Looked at your screen' },
        { at: at - 9.4 * 60e3, kind: 'ask', text: 'what does this error mean' },
      ],
      usage: { requests: 14, tokens: 31240, input: 18400, cacheRead: 96500, cacheWrite: 2140, out: 10700 },
      usageHistory: [8, 0, 12, 41, 27, 5, 0, 19, 64, 38, 22, 0, 47, 31].map((k, i) => ({ day: new Date(at - (13 - i) * 864e5).toLocaleDateString('en-CA'), tokens: k * 1000, requests: Math.round(k / 2) })),
      usageTotals: { week: { tokens: 1_420_000, requests: 141 }, month: { tokens: 2_310_000, requests: 230 } },
      trustAll: false,
      facts: [{ id: 'f1', text: 'Prefers short answers in the morning' }, { id: 'f2', text: 'Working on the Roamies 1.0 launch, due end of month' }, { id: 'f3', text: 'Has a cat called Miso' }],
      commitments: [{ id: 'c1', text: 'Send the launch email', when: 'Fri 7 Nov, 10:00', overdue: false }, { id: 'c2', text: 'Book the dentist', when: 'Mon 3 Nov, 09:00', overdue: true }],
      jobs: [{ id: 'j1a2b3c', title: 'Tech news', paused: false, next: 'Thu 6 Nov, 08:00', repeat: 'weekdays', last: 'Last: Summed up 6 stories on AI chips and a Mac update', bad: false },
        { id: 'j4d5e6f', title: 'Tidy Downloads', paused: true, next: 'Paused', repeat: 'Fri', last: "Didn't run: Allow File Edits & Commands is off", bad: true }],
      skills: [{ slug: 'export-figma-frames', name: 'Export Figma frames', description: 'When they want frames out of Figma as PNGs at 2x.' },
        { slug: 'weekly-invoice', name: 'Weekly invoice', description: 'When making the Friday invoice in Numbers from the hours sheet.' }], learnSkills: true, recentActivity: true,
      connections: [{ name: 'linear', remote: true, where: 'https://mcp.linear.app/mcp', enabled: true, state: 'connected', toolCount: 23, error: null, trust: 'always' },
        { name: 'notion', remote: true, where: 'https://mcp.notion.com/mcp', enabled: true, state: 'needs-login', toolCount: 0, error: 'Requires login.' },
        { name: 'everything', remote: false, where: 'npx -y @modelcontextprotocol/server-everything', enabled: true, state: 'error', toolCount: 0, error: 'spawn npx ENOENT' },
        { name: 'files', remote: false, where: 'npx -y @modelcontextprotocol/server-filesystem ~/Desktop', enabled: false, state: 'off', toolCount: 0, error: null }],
      name: 'Roamie', look: 'classic', looks: [['classic', 'Roamie'], ['jarvis', 'JARVIS'], ['glayos', 'GlayOS'], ['ultren', 'Ultren'], ['anime', 'Anime Girl'], ['sarah', 'Sarah'], ['adrian', 'Adrian'], ['rita', 'Rita X']],
      size: 'default', sizes: [['default', 'Default'], ['small', 'Small'], ['cursor', 'Cursor']],
      replies: 'voice', fishKey: true, fishModel: 'drama-3', fishFree: false,
      // ?fishlong: long replies go on in S2.1 Pro (#222).
      fishLongModel: q.has('fishlong') ? 's2.1-pro' : null, fishLongAfter: 400, fishLongAfters: [200, 400, 800], fishLongApp: false,
      // ?tts=gemini: Gemini as the voice, its key saved.
      tts: new URLSearchParams(location.search).get('tts') === 'gemini' ? 'gemini' : 'fish', geminiKey: new URLSearchParams(location.search).get('tts') === 'gemini', geminiVoice: 'Kore',
      geminiVoices: [['Zephyr', 'Bright'], ['Puck', 'Upbeat'], ['Charon', 'Informative'], ['Kore', 'Firm']].map(([id, style]) => ({ id, style })),
      // &shared: speaking with the AI's Gemini key, none saved for the voice.
      geminiShared: new URLSearchParams(location.search).has('shared'), geminiModel: 'gemini-3.8-flash-lite-tts',
      geminiModels: [{ id: 'gemini-3.8-flash-lite-tts', name: 'Flash Lite', per10s: 0.0015 }, { id: 'gemini-3.8-flash-tts', name: 'Flash', per10s: 0.00225 }],
      fishModels: [{ id: 'drama-3', name: 'Drama 3', perM: 50, promo: { perM: 10, until: '2026-12-01T08:00:00Z' } }, { id: 's2.1-pro', name: 'S2.1 Pro', perM: 15 }],
      // Hybrid models: a job on a model picked here (the sidecar sends these; active is the one a heavy job is on right now).
      hybrid: { on: true, jobs: [
        { kind: 'code', label: 'Coding and commands', value: '' },
        { kind: 'computer', label: 'Computer use', value: 'anthropic:claude-sonnet-5-5' },
        { kind: 'web', label: 'Web research', value: '' },
        { kind: 'draw', label: 'Drawing', value: '' },
        { kind: 'agents', label: 'Background agents', value: '' } ], active: '' },
      // Subagents: Scout has its own model, Builder follows hybrid's coding model (none set here, so it is off the crew).
      subagents: { on: true, delegate: 'auto', crew: [
        { id: 'scout', label: 'Scout', hint: 'Web research.', value: 'gemini:gemini-3.8-flash', via: 'own', uses: 'gemini:gemini-3.8-flash' },
        { id: 'builder', label: 'Builder', hint: 'Code, pages and scripts.', value: '', via: 'hybrid', uses: 'anthropic:claude-sonnet-5-5' },
        { id: 'writer', label: 'Writer', hint: 'Documents, slides and copy.', value: '', via: '', uses: '' } ] },
      // If a limit is reached: backups 1 and 2 (the Gemini model is free while Claude is at its limit, so it's in use).
      fallbacks: { on: true, slots: ['gemini:gemini-3.8-flash', ''], limited: [{ label: 'Claude', until: at + 40 * 60e3 }], using: 'gemini:gemini-3.8-flash' },
      // Effort per slot: '' is automatic (low); computer use is set to High, and backup 1 (Gemini, which only thinks at High) too.
      efforts: { default: '', computer: 'high', code: '', agents: '', draw: '', web: '', backup1: 'high', backup2: '' },
      voice: { on: true, keys: '⌃⌥', ready: true, mac: true, lang: 'auto', langOnline: null, studioSpeak: 'short', mute: true, autoListen: q.has('listen'), listenEvery: false, listenSecs: 8, listenChoices: [3, 5, 8, 10, 15], mics: [{ id: 'BuiltIn', name: 'MacBook Pro Microphone' }, { id: 'airpods', name: 'AirPods Pro' }], mic: '', micAuto: 'MacBook Pro Microphone', wake: !q.has('nowake'), wakeWord: false, wakeName: 'Roamies', download: null }, askKeys: '⌥⌘', proactive: { level: 3 }, brief: { on: true, todoist: false, canTodoist: true, time: '08:00', loc: '32.08, 34.78' }, focus: { until: null, task: '', list: ['YouTube', 'Reddit', 'X', 'Steam', 'Netflix'], custom: false }, sync: { dir: '', at: null, error: null, paused: false }, shortcuts: { talk: { value: 'control+option', pairs: [['control+option', 'Control+Option'], ['option+command', 'Option+Command'], ['control+command', 'Control+Command'], ['control+shift', 'Control+Shift'], ['option+shift', 'Option+Shift']] }, keys: [{ id: 'summon', words: 'Control+Option+S' }, { id: 'snap', words: 'Control+Option+A' }, { id: 'list', words: 'Control+Option+L' }] }, writeKeys: { value: 'option+command', pairs: [['option+command', 'Option+Command'], ['control+command', 'Control+Command'], ['control+shift', 'Control+Shift'], ['option+shift', 'Option+Shift']] },
      sound: true, notch: q.has('notch') || q.has('capsule') ? 'drop' : null, notchReal: q.has('notch'), actions: true, skipAllow: true, login: { on: true },
      update: { available: new URLSearchParams(location.search).has('update') && new URLSearchParams(location.search).get('update') !== 'failed' ? '0.9.1' : null, installing: false, checking: false, result: null },
      intro: false,
    };
    if (q.has('busy')) Object.assign(s, { busy: true, status: { state: 'busy', text: 'Reading notes.md' } });
    if (q.has('signedout')) {
      Object.assign(s, { model: null, status: { state: 'off', text: 'Not signed in' } });
      for (const p of s.providers) p.on = p.signedIn = p.keySaved = false;
    }
    if (q.has('permissions')) Object.assign(s, { actions: true, sync: { dir: '/sample/Shared', paused: true, error: 'Confirm before removing synced items.' } });
    if (q.has('wayland')) s.bind = { ask: 'roamies --ask', talk: 'roamies --talk' };
    if (q.has('empty')) Object.assign(s, { usageTotals: null, recent: [], facts: [], commitments: [], jobs: [], skills: [], connections: [], usage: null });
    if (q.has('many')) {
      const things = ['Prefers short answers', 'Drinks oat flat whites', 'Works late on Thursdays', 'Has a cat called Miso', 'Training for a 10k in March', 'Learning Japanese', 'Uses Figma for design', 'Ships on Fridays', 'Allergic to peanuts', 'Sister is called Ana'];
      s.facts = Array.from({ length: 100 }, (_, i) => ({ id: `f${i}`, text: `${things[i % things.length]}${i >= things.length ? ` (${Math.floor(i / things.length) + 1})` : ''}` }));
      s.commitments = Array.from({ length: 14 }, (_, i) => ({ id: `c${i}`, text: `Follow up on item ${i + 1}`, when: 'Fri 7 Nov, 10:00', overdue: i < 2 }));
      s.recent = Array.from({ length: 30 }, (_, i) => ({ ...s.recent[i % s.recent.length], at: at - i * 70e3 }));
    }
    // ?problem: an error was shown earlier (About gets Copy last error). ?note=bad: a failed save, with Copy details.
    // ?update=failed: the last check for updates failed (the button's tooltip says why).
    if (q.has('problem') || q.get('note') === 'bad') s.problem = { code: 'E30', at };
    if (q.get('note') === 'bad') setTimeout(() => window.__panel({ kind: 'note', text: "That key didn't save. Try again.", bad: true, copy: true }), 400);
    if (q.get('update') === 'failed') s.update.result = { ok: false, error: "Couldn't check for updates. Check your internet." };
    if (q.has('checking')) s.update.checking = true;
    if (q.has('norecent')) s.recentActivity = false;
    if (q.has('fishvoice')) s.fishVoice = 'e13fa398a7f445a685316a3de6089ce7';
    // ?studio: VoiceStudio is the voice provider (?studio=off: it isn't running; ?studio=engine: its engine isn't ready; ?studio=empty: no saved voices).
    const STUDIO = {
      on: { ok: true, engine: 'OmniVoice', voices: [{ id: 'a642d572', name: 'Ben' }, { id: 'fa08aff1', name: 'British · Female · Young Adult · High' }], voice: 'fa08aff1' },
      empty: { ok: true, engine: 'KittenTTS', voices: [], voice: null },
      off: { ok: false, reason: 'offline', message: 'Run VoiceStudio first.' },
      engine: { ok: false, reason: 'engine', message: "VoiceStudio's voice engine isn't ready (CosyVoice): not installed. Pick or install an engine in VoiceStudio, then press Check again." },
    };
    if (q.has('studio')) Object.assign(s, { tts: 'voicestudio', studio: STUDIO[q.get('studio')] ?? STUDIO.on });
    if (q.has('uptodate')) s.update.result = { ok: true, at: Date.now() + 60e3 };
    // ?v=0.1.36&from=0.1.35: What's new as it looks just after updating from one version to the other.
    if (q.get('v')) s.version = q.get('v');
    if (q.get('from')) s.whatsNewFrom = q.get('from');
    if (q.get('tab')) setTimeout(() => { if (q.get('mtab')) ui.mtab = q.get('mtab'); if (q.get('atab')) ui.tabs.abilities = q.get('atab'); show(q.get('tab')); }, 0);
    setTimeout(() => window.__panel({ kind: 'state', state: s }), 0);
    return async (cmd, args) => {
      if (cmd !== 'sidecar_send') return null;
      if (args.msg?.type === 'panel_ask' && args.msg.chat) {
        const { text, id } = args.msg;
        setTimeout(() => {
          s.chat.messages.push({ role: 'user', text }); s.busy = true;
          window.__panel({ kind: 'asked', id, error: null }); window.__panel({ kind: 'state', state: s });
          setTimeout(() => { s.chat.messages.push({ role: 'assistant', text: 'This is the preview, so there is no real answer here.' }); s.busy = false; window.__panel({ kind: 'state', state: s }); }, 600);
        }, 150);
        return;
      }
      if (args.msg?.type === 'panel_ask') {
        const { text, id } = args.msg;
        const error = q.has('fail') ? 'Could not send your question. Try again.' : null;
        setTimeout(() => {
          if (!error) s.recent.unshift({ kind: 'ask', text, at: Date.now() });
          window.__panel({ kind: 'asked', id, error });
        }, 150);
        return;
      }
      // A look change comes back as new state, as from the sidecar, so the Roamie's reaction can be seen.
      if (args.msg?.type === 'copy_problem') setTimeout(() => window.__panel({ kind: 'copied', which: 'problem', ok: q.get('copy') !== 'fail' }), 150);
      const id = args.msg?.id ?? '';
      if (id.startsWith('model:')) {
        const spec = id.slice(6), provider = spec.split(':')[0], model = findModel(spec);
        if (model) {
          s.model = { provider, id: model.id, name: model.name, providerLabel: s.providers.find(p => p.id === provider).label };
          s.hybrid.active = null;
          window.__panel({ kind: 'state', state: s });
        }
      }
      if (id.startsWith('size:')) { s.size = id.slice(5); setTimeout(() => window.__panel({ kind: 'state', state: s }), 120); }
      if (id.startsWith('tts:')) { s.tts = id.slice(4); s.studio = s.tts === 'voicestudio' ? STUDIO[q.get('studio')] ?? STUDIO.on : null; setTimeout(() => window.__panel({ kind: 'state', state: s }), 120); }
      if (id.startsWith('studiovoice:') && s.studio) { s.studio.voice = id.slice(12) === 'default' ? null : id.slice(12); setTimeout(() => window.__panel({ kind: 'state', state: s }), 120); }
      const toggleKey = { voice: 'on', wakeword: 'wakeWord' }[id];
      if (toggleKey) { s.voice[toggleKey] = !s.voice[toggleKey]; setTimeout(() => window.__panel({ kind: 'state', state: s }), 120); }
      if (id.startsWith('replies:')) { s.replies = id.slice(8); setTimeout(() => window.__panel({ kind: 'state', state: s }), 120); }
      if (id === 'lite') { s.lite = !s.lite; setTimeout(() => window.__panel({ kind: 'state', state: s }), 120); }
      if (id === 'campreview') { s.cameraPreview = { ...(s.cameraPreview ?? { corner: 'bottom-left', size: 'medium' }), on: s.cameraPreview?.on === false }; setTimeout(() => window.__panel({ kind: 'state', state: s }), 120); }
      if (id.startsWith('campreviewcorner:')) { s.cameraPreview = { ...(s.cameraPreview ?? { on: true, size: 'medium' }), corner: id.slice(17) }; setTimeout(() => window.__panel({ kind: 'state', state: s }), 120); }
      if (id.startsWith('campreviewsize:')) { s.cameraPreview = { ...(s.cameraPreview ?? { on: true, corner: 'bottom-left' }), size: id.slice(15) }; setTimeout(() => window.__panel({ kind: 'state', state: s }), 120); }
      if (id === 'keepreplies') { s.keepReplies = !s.keepReplies; setTimeout(() => window.__panel({ kind: 'state', state: s }), 120); }
      if (id.startsWith('fishmodel:')) { s.fishModel = id.slice(10); setTimeout(() => window.__panel({ kind: 'state', state: s }), 120); }
      if (id.startsWith('fishlong:')) { s.fishLongModel = id.slice(9) === 'off' ? null : id.slice(9); setTimeout(() => window.__panel({ kind: 'state', state: s }), 120); }
      if (id.startsWith('fishlongafter:')) { s.fishLongAfter = Number(id.slice(14)); setTimeout(() => window.__panel({ kind: 'state', state: s }), 120); }
      if (id === 'fishlongapp') { s.fishLongApp = !s.fishLongApp; setTimeout(() => window.__panel({ kind: 'state', state: s }), 120); }
      if (id === 'hybrid') { s.hybrid.on = !s.hybrid.on; setTimeout(() => window.__panel({ kind: 'state', state: s }), 120); }
      if (id === 'backups') { s.fallbacks.on = !s.fallbacks.on; setTimeout(() => window.__panel({ kind: 'state', state: s }), 120); }
      if (id.startsWith('local:thinks:')) {
        const m = s.providers.find((p) => p.id === 'local').models.find((x) => x.id === id.slice(13));
        m.thinkingOverride = !m.thinkingOverride;
        m.levels = m.thinkingOverride ? ['low', 'medium', 'high'] : [];
        window.__panel({ kind: 'state', state: s });
      }
      if (id.startsWith('effort_')) { const at = id.indexOf(':'); s.efforts[id.slice(7, at)] = id.slice(at + 1); setTimeout(() => window.__panel({ kind: 'state', state: s }), 120); }
      if (s.voice && ['autolisten', 'listenevery', 'livevoice'].includes(id)) { const k = id === 'autolisten' ? 'autoListen' : id === 'livevoice' ? 'liveVoice' : 'listenEvery'; s.voice[k] = !s.voice[k]; setTimeout(() => window.__panel({ kind: 'state', state: s }), 120); }
      if (s.voice && id.startsWith('speechlang:')) { s.voice.lang = id.slice(11); s.voice.langOnline = ['ar-SA', 'he-IL'].includes(s.voice.lang) ? true : null; setTimeout(() => window.__panel({ kind: 'state', state: s }), 120); }
      if (s.proactive && id.startsWith('proactive:')) { s.proactive.level = Number(id.slice(10)); setTimeout(() => window.__panel({ kind: 'state', state: s }), 120); }
      if (s.voice && id.startsWith('listensecs:')) { s.voice.listenSecs = Number(id.slice(11)); setTimeout(() => window.__panel({ kind: 'state', state: s }), 120); }
      // Removing a row (a skill, connection, job, fact or commitment) comes back as new state, as from the sidecar.
      const gone = [[/^skill:forget:(.+)$/, 'skills', (x, v) => x.slug === v], [/^mcp:remove:(.+)$/, 'connections', (x, v) => x.name === v], [/^job:remove:(.+)$/, 'jobs', (x, v) => x.id === v],
        [/^forget:(.+)$/, 'facts', (x, v) => x.id === v], [/^(?:done|drop):(.+)$/, 'commitments', (x, v) => x.id === v]].find(([re]) => re.test(id));
      if (gone) { const v = id.match(gone[0])[1]; s[gone[1]] = s[gone[1]].filter((x) => !gone[2](x, v)); setTimeout(() => window.__panel({ kind: 'state', state: s }), Number(q.get('lag') ?? 120)); }
      if (id.startsWith('mcp:trust:')) { const [, , name, mode] = id.split(':'); s.connections = s.connections.map((x) => (x.name === name ? { ...x, trust: mode } : x)); setTimeout(() => window.__panel({ kind: 'state', state: s }), 120); }
      if (id === 'mcp:trustall') { s.trustAll = !s.trustAll; setTimeout(() => window.__panel({ kind: 'state', state: s }), 120); }
      if (id.startsWith('look:')) { s.look = id.slice(5); s.name = s.looks.find(([v]) => v === s.look)?.[1] ?? s.name; setTimeout(() => window.__panel({ kind: 'state', state: s }), 120); }
      return null;
    };
  }
})();
