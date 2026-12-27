// The opening after standby: two claps, and Jarvis comes up out of the dark, his screens fly out of him to their places, and he gives the briefing.
// Every card says one true thing from that screen, and a press opens it. It folds into Home by itself when he has finished speaking.
// It plays once per wake (state.rise, sidecar/standby.mjs). Only drawing: nothing is started or changed from here.
(() => {
  'use strict';
  const el = (tag, cls = '', text = null) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const hm = (t) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }), short = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 90);
  /** One line about a screen, or a quiet one when it has nothing. */
  function line(area, d, s, now = Date.now()) {
    if (!d) return 'Reading';
    if (area === 'home') { const e = (d.calendar?.value ?? []).filter((x) => x.end > now && x.title).sort((a, b) => a.start - b.start)[0]; const late = (s.commitments ?? []).filter((c) => c.overdue).length; return e ? `${e.start <= now ? 'Now' : hm(e.start)}  ${short(e.title)}` : late ? `${late} thing${late === 1 ? '' : 's'} late` : 'A clear calendar'; }
    if (area === 'life') { const m = d.life?.value?.metrics?.find((x) => x.key === 'sleep') ?? d.life?.value?.metrics?.[0]; return m ? (m.key === 'sleep' ? `Slept ${Math.floor(m.last)}h ${Math.round((m.last % 1) * 60)}m` : `${m.title} ${Math.round(m.last).toLocaleString('en-US')} ${m.unit ?? ''}`.trim()) : 'No health data yet'; }
    if (area === 'goals') { const h = d.goals?.habits ?? s.dash?.goals?.habits ?? [], g = d.goals?.goals ?? s.dash?.goals?.goals ?? []; return h.length ? `${h.filter((x) => x.today).length} of ${h.length} habits today` : g[0] ? `${short(g[0].title)}: ${g[0].done} of ${g[0].target ?? '?'}` : 'No goals yet'; }
    const c = d.more?.cards ?? [], big = c.find((x) => x.big), l = c.find((x) => x.lines?.length), n = c.find((x) => x.note); return big ? `${short(big.title)}: ${short(big.big)}` : l ? short(l.lines[0].text) : n ? short(n.note) : 'Nothing new';
  }
  let api = null, box = null, played = 0, spoke = false, from = 0, timer = null, quiet = 0;
  function end(area = null) {
    if (!box) return; const was = box; box = null; clearInterval(timer); if (area) api.go(area); was.classList.add('out'); setTimeout(() => was.remove(), 420);
  }
  function play(s) {
    box?.remove(); clearInterval(timer); spoke = false; quiet = 0; from = Date.now(); box = el('section', 'rise'); box.setAttribute('aria-label', 'Jarvis is back');
    const list = api.areas(), h = new Date().getHours(), top = el('div', 'r-top'), core = el('div', 'r-core'), orb = el('span', 'd-orb'); orb.setAttribute('aria-hidden', 'true'); core.append(el('i', 'r-ring'), el('i', 'r-ring two'), orb);
    const words = el('div', 'r-words'); words.append(el('h2', '', `Good ${h < 5 ? 'night' : h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'}, ${s.dash?.user ?? ''}`.replace(/, $/, '')), el('p', '', new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) + '  ·  ' + hm(Date.now()))); top.append(core, words);
    const grid = el('div', 'r-grid'); list.forEach(([id, name], i) => { const b = el('button', 'r-card'); b.type = 'button'; b.dataset.area = id; b.style.setProperty('--i', i); const head = el('span', 'r-name'); head.append(api.icon(id), el('b', '', name)); b.append(head, el('span', 'r-line')); b.lastChild.dir = 'auto'; b.addEventListener('click', () => end(id)); grid.append(b); });
    const foot = el('button', 'r-home', 'Go to Home'); foot.type = 'button'; foot.addEventListener('click', () => end('home')); box.append(top, grid, foot); document.body.append(box); fill(s);
    // Each card starts in the middle of him and flies to its place.
    const c = core.getBoundingClientRect(), x = c.left + c.width / 2, y = innerHeight / 2; for (const b of grid.children) { const r = b.getBoundingClientRect(); b.style.setProperty('--dx', `${Math.round(x - r.left - r.width / 2)}px`); b.style.setProperty('--dy', `${Math.round(y - r.top - r.height / 2)}px`); }
    top.style.setProperty('--mid', `${Math.round(y - c.top - c.height / 2)}px`); requestAnimationFrame(() => box?.classList.add('go'));
    timer = setInterval(() => { const t = Date.now() - from; if (t > 150_000 || (spoke && quiet && Date.now() - quiet > 5000) || (!spoke && t > 60_000)) end(); }, 500);
  }
  function fill(s) {
    if (!box) return; const d = s.dash; for (const b of box.querySelectorAll('.r-card')) { const a = b.dataset.area, t = line(a, d?.screens?.[a] ?? (d?.area === a ? d : null), s), n = b.lastChild; if (n.textContent !== t) n.textContent = t; }
    const st = s.interaction?.state; box.querySelector('.d-orb').dataset.mood = st === 'speaking' ? 'speaking' : s.busy ? 'busy' : 'idle';
    if (st === 'speaking') { spoke = true; quiet = 0; } else if (spoke && !s.busy) quiet ||= Date.now(); else quiet = 0;
  }
  window.Rise = { init: (a) => { api = a; }, state(s) { if (!api) return; if (s.rise && s.rise !== played) { played = s.rise; play(s); } else fill(s); }, end, get on() { return !!box; }, line };
  addEventListener('keydown', (e) => { if (box && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); end(); } }, true);
})();
