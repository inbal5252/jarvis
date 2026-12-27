// The light at the top of the screen: there for as long as he is working on something, gone when he is not. What he is doing, how long already, and a way to stop it.
//   Roamie.working.set({ on, label, ms, more, asks }) from the sidecar's working.mjs. It sits in the middle, under the menu bar (and under the camera notch and the
// capsule when they are there). The overlay lets clicks through, so the host asks Roamie.workingHit(x, y) whether the cursor is over it.
(() => {
  const R = window.Roamie; if (!R) return;
  const css = `
.wk { position: fixed; left: 50%; top: 0; z-index: 2147483000; display: flex; align-items: center; gap: 9px; height: 34px; max-width: min(460px, calc(100vw - 32px)); box-sizing: border-box; padding: 0 5px 0 12px;
  border-radius: 999px; background: rgba(16, 20, 25, .96); color: #f5f6f8; box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .13), 0 6px 22px rgba(0, 0, 0, .32);
  font: 500 13px/1 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", sans-serif; letter-spacing: 0; white-space: nowrap; cursor: default; user-select: none; -webkit-user-select: none;
  opacity: 0; transform: translate(-50%, -14px) scale(.96); transition: opacity .18s ease, transform .28s cubic-bezier(.2, .9, .25, 1); pointer-events: none; }
.wk.on { opacity: 1; transform: translate(-50%, 0); pointer-events: auto; }
.wk[hidden] { display: none; }
.wk-orb { flex: none; width: 14px; height: 14px; border-radius: 50%; background: conic-gradient(from 0deg, rgba(103, 211, 205, 0) 8%, #67d3cd 72%, #eafaf9 100%); -webkit-mask: radial-gradient(circle, transparent 4.2px, #000 4.8px); mask: radial-gradient(circle, transparent 4.2px, #000 4.8px); animation: wk-spin 1s linear infinite; }
.wk.asks .wk-orb { background: #ffc65c; -webkit-mask: none; mask: none; width: 9px; height: 9px; margin: 0 2px; animation: wk-pulse 1.4s ease-in-out infinite; }
.wk-t { min-width: 0; overflow: hidden; text-overflow: ellipsis; line-height: 18px; }
.wk-n { flex: none; color: rgba(245, 246, 248, .62); font-variant-numeric: tabular-nums; }
.wk-n:empty { display: none; }
.wk button { flex: none; height: 24px; padding: 0 10px; border: 0; border-radius: 999px; background: rgba(255, 255, 255, .13); color: inherit; font: inherit; font-size: 12px; cursor: pointer; }
.wk.plain { padding-right: 14px; }
.wk button[hidden] { display: none; }
.wk button:hover, .wk button.hov { background: rgba(255, 255, 255, .26); }
.wk button:focus-visible { outline: 2px solid #67d3cd; outline-offset: 2px; }
@keyframes wk-spin { to { transform: rotate(1turn); } }
@keyframes wk-pulse { 50% { opacity: .45; } }
@media (prefers-reduced-motion: reduce) { .wk { transition: opacity .15s linear; } .wk-orb { animation-duration: 3s; } }`;
  document.head.appendChild(Object.assign(document.createElement('style'), { textContent: css }));
  const el = document.createElement('div'); el.className = 'wk'; el.hidden = true; el.setAttribute('role', 'status');
  el.innerHTML = '<span class="wk-orb" aria-hidden="true"></span><span class="wk-t"></span><span class="wk-n" aria-hidden="true"></span><button type="button">Stop</button>';
  document.body.appendChild(el);
  const [, text, num, stop] = el.children; let on = false, from = 0, more = 0, asks = false, tick = null, gone = null;
  const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const top = () => { const cap = R.notchRect?.(); return Math.round(Math.max(R.safeTop0 ?? 0, R.safe?.top ?? 0, R.safe?.notch?.h ?? 0, cap ? cap[1] + cap[3] : 0)) + 8; };
  const draw = () => {
    const s = Math.floor((performance.now() - from) / 1000); el.style.top = `${top()}px`; el.classList.toggle('on', on && !R.game);
    const n = [s >= 4 && s < 3600 && !asks ? clock(s) : '', more ? `${more} more` : ''].filter(Boolean).join(' · '); if (num.textContent !== n) num.textContent = n; // the clock is not news for a screen reader: the words are
  };
  stop.addEventListener('click', (e) => { e.stopPropagation(); text.textContent = 'Stopping'; R.working.send?.({ type: 'working_stop' }); });
  R.working = {
    send: null,
    set(m) {
      clearTimeout(gone); R.wake?.();
      if (!m.on) { on = false; clearInterval(tick); tick = null; draw(); gone = setTimeout(() => { el.hidden = true; }, 300); return; }
      const first = el.hidden; el.hidden = false; from = performance.now() - (m.ms || 0); more = m.more || 0; asks = !!m.asks; stop.hidden = m.stop === false; el.classList.toggle('plain', stop.hidden); el.classList.toggle('asks', asks); if (text.textContent !== m.label) text.textContent = m.label;
      if (first) void el.offsetWidth; // so that it glides in
      on = true; draw(); tick ??= setInterval(draw, 250);
    },
  };
  R.workingRect = () => { if (!on || R.game) return null; const r = el.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; };
  // Only the button takes clicks: what is behind the rest stays reachable.
  R.workingHit = (x, y) => { if (!on || R.game || stop.hidden) return false; const r = stop.getBoundingClientRect(), h = x >= r.left - 4 && x <= r.right + 6 && y >= r.top - 5 && y <= r.bottom + 5; stop.classList.toggle('hov', h); return h; };
})();
