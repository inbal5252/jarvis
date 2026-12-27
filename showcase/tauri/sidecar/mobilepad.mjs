// The phone app's remote for the Mac: the live picture, a trackpad, his iPhone's keyboard and a row of keys. Served as /pad.js; macpad.mjs is the Mac's side.
// Trackpad: one finger moves, tap clicks, twice opens, hold still then move drags, two fingers scroll, tap with two is the other button.
// Picture: tap where you want to click. Everything is sent in small bundles, one at a time, so a slow line never builds up a queue of old moves.
const KEY = (k, t, d) => `<button type="button" data-k="${k}" aria-label="${t}">${d ? `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>` : t}</button>`;
export const PAD_SCREEN = `<div id="pad" role="dialog" aria-modal="true" aria-label="Control your Mac" hidden>
  <div id="pad-top"><button type="button" id="pad-close" class="glass">Done</button><p id="pad-say" role="status"></p><button type="button" id="pad-zoom" class="glass" aria-pressed="false">Zoom</button></div>
  <div id="pad-see"></div>
  <div id="pad-touch" role="application" aria-label="Trackpad. Move with one finger, tap to click, two fingers scroll"><span>Move, tap to click, two fingers to scroll</span></div>
  <div id="pad-keys">${KEY('escape', 'Esc')}${KEY('search', 'Search')}${KEY('app', 'Next app')}${KEY('windows', 'All windows')}${KEY('copy', 'Copy')}${KEY('paste', 'Paste')}${KEY('undo', 'Undo')}${KEY('left', 'Left', 'M14.500 5.500L8 12l6.500 6.500')}${KEY('up', 'Up', 'M5.500 14.500L12 8l6.500 6.500')}${KEY('down', 'Down', 'M5.500 9.500L12 16l6.500-6.500')}${KEY('right', 'Right', 'M9.500 5.500L16 12l-6.500 6.500')}${KEY('desk-left', 'Desktop left')}${KEY('desk-right', 'Desktop right')}${KEY('newtab', 'New tab')}${KEY('all', 'Select all')}${KEY('tab', 'Tab')}</div>
  <div id="pad-foot"><button type="button" id="pad-type" class="btn" aria-pressed="false">Keyboard</button><button type="button" id="pad-right" class="btn">Right click</button><button type="button" id="pad-return" class="btn">Return</button></div>
  <textarea id="pad-in" aria-label="Type on your Mac" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" tabindex="-1"></textarea>
</div>`;
export const PAD_CSS = String.raw`
/* The remote for the Mac (mobilepad.mjs): the calm glass of the rest of the app, on the 8 point grid. */
#pad { position: fixed; inset: 0; z-index: 8; display: flex; flex-direction: column; gap: 8px; background: var(--bg); padding: calc(env(safe-area-inset-top) + 8px) calc(env(safe-area-inset-right) + 16px) calc(var(--sb) + 8px) calc(env(safe-area-inset-left) + 16px); touch-action: none; overscroll-behavior: none; }
.padgo { width: 100%; min-height: 56px; display: flex; align-items: center; justify-content: center; gap: 8px; } .padgo svg { width: 24px; height: 24px; }
#pad[hidden] { display: none; }
#pad-top { flex: none; display: flex; align-items: center; gap: 8px; } #pad-top button { min-height: 44px; padding: 8px 16px; border-radius: 24px; font-weight: 500; } #pad-top button[aria-pressed=true] { background: oklch(80% var(--chroma) var(--hue) / .24); color: var(--accent-hi); }
#pad-say { flex: 1; min-width: 0; margin: 0; text-align: center; font-size: 14px; line-height: 18px; color: var(--ink-2); display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; }
#pad-see { flex: none; overflow: hidden; border-radius: 16px; background: #05070a; min-height: 96px; } #pad-see #watch { margin: 0; padding: 0; background: none; box-shadow: none; border-radius: 0; } #pad-see #watch-steps { display: none; } #pad-see #watch-say:not(:empty) { margin: 0; padding: 40px 16px; text-align: center; }
#pad-see #watch-pic { transform-origin: 0 0; } #pad-see :is(#watch-img, #watch-video) { max-height: none; border-radius: 0; }
#pad-touch { flex: 1; min-height: 120px; border-radius: 24px; background: var(--pane); box-shadow: var(--pane-rim); display: grid; place-items: center; text-align: center; color: var(--ink-3); font-size: 15px; } #pad-touch.on { background: rgba(255,255,255,.07); } #pad-touch.drag { box-shadow: inset 0 0 0 2px var(--accent); } #pad-touch span { padding: 0 24px; pointer-events: none; } #pad-touch.bad { color: var(--bad); }
#pad-keys { flex: none; display: flex; gap: 8px; overflow-x: auto; margin: 0 -16px; padding: 0 16px; scrollbar-width: none; touch-action: pan-x; } #pad-keys::-webkit-scrollbar { display: none; } #pad-keys button { flex: none; min-width: 48px; min-height: 44px; padding: 8px 16px; border-radius: 16px; background: var(--glass); font-size: 15px; display: grid; place-items: center; } #pad-keys button:active { filter: brightness(1.4); }
#pad-foot { flex: none; display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; } #pad-foot .btn { padding: 8px; }
#pad-in { position: absolute; left: 0; bottom: 0; width: 1px; height: 1px; opacity: .01; padding: 0; border: 0; resize: none; font-size: 16px; }
#pad.typing { bottom: var(--kb, 0px); padding-bottom: 8px; } #pad.typing #pad-touch { min-height: 72px; } #pad.typing #pad-touch:not(.bad) span { display: none; }
@media (orientation: landscape) { #pad { display: grid; grid-template: auto minmax(0, 1fr) auto auto / minmax(0, 1.7fr) minmax(0, 1fr); } #pad-top { grid-column: 1 / -1; } #pad-see { grid-row: 2 / 5; align-self: start; max-height: 100%; } #pad-touch { min-height: 0; } #pad-keys { margin: 0; padding: 0; } }
html:has(#pad:not([hidden])) { background: var(--bg); }
`;
export const PAD_JS = String.raw`(function () {
  var $ = function (i) { return document.getElementById(i); }, A = null, on = false, q = [], busy = false, zoom = false, pos = { x: .5, y: .5 }, fingers = new Map(), t0 = 0, moved = 0, most = 0, hold = null, drag = false, last = { t: 0, n: 0 }, KEEP = 'xx';
  // What stops him is said in the middle of the trackpad, where there is room for the whole sentence.
  var HINT = 'Move, tap to click, two fingers to scroll', bad = false;
  function say(t, no) { bad = !!no; $('pad-say').textContent = no ? '' : t || ''; var b = $('pad-touch'); b.classList.toggle('bad', bad); b.firstElementChild.textContent = bad ? t : HINT; }
  // Moves and scrolls that still wait are added up into one.
  function put(o) { var l = q[q.length - 1]; if (l && l.m === o.m && (o.m === 'by' || o.m === 'scroll')) { if (o.m === 'by') l.dx += o.dx; l.dy += o.dy; } else if (l && l.m === 'type' && o.m === 'type' && l.t.length < 800) l.t += o.t; else q.push(o); go(); }
  function go() {
    if (busy || !q.length || !on) return; busy = true; var list = q.splice(0, 40);
    A.api('/api/pad', { json: { list: list } }).then(function (r) { busy = false; if (!on) return; if (r.ok) { if (bad) say(''); pos = { x: r.x, y: r.y }; look(); go(); } else { q = []; say(r.say, true); } },
      function (e) { busy = false; q = []; if (on) say(e.status ? e.message : 'I can’t reach your Mac.', true); });
  }
  // Zoomed in, the picture follows the mouse.
  function look() { var p = $('watch-pic'), k = zoom ? 2.4 : 1, m = function (v) { return Math.min(0, Math.max(1 - k, .5 - v * k)) * 100; }; p.style.transform = k === 1 ? '' : 'translate(' + m(pos.x) + '%,' + m(pos.y) + '%) scale(' + k + ')'; }
  function drop() { clearTimeout(hold); hold = null; if (drag) { drag = false; put({ m: 'up' }); $('pad-touch').classList.remove('drag'); } }
  function down(e) { e.preventDefault(); var b = $('pad-touch'); try { b.setPointerCapture(e.pointerId); } catch (x) { /* an odd pointer */ } b.classList.add('on'); if (!fingers.size) { t0 = Date.now(); moved = 0; most = 0; clearTimeout(hold); hold = setTimeout(function () { if (fingers.size === 1 && moved < 8) { drag = true; put({ m: 'down' }); b.classList.add('drag'); } }, 420); } fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); most = Math.max(most, fingers.size); if (fingers.size > 1 && !drag) { clearTimeout(hold); hold = null; } }
  function move(e) {
    var f = fingers.get(e.pointerId); if (!f) return; e.preventDefault(); var dx = e.clientX - f.x, dy = e.clientY - f.y; f.x = e.clientX; f.y = e.clientY; moved += Math.abs(dx) + Math.abs(dy); if (moved >= 8 && !drag) { clearTimeout(hold); hold = null; }
    if (fingers.size === 1 && (most === 1 || drag)) { if (moved < 3) return; var v = Math.hypot(dx, dy), k = (zoom ? .9 : 1.5) + Math.min(2.6, v * .16); put({ m: 'by', dx: dx * k, dy: dy * k }); } // slow is exact, fast goes far
    else if (fingers.size === 2) put({ m: 'scroll', dy: dy * 1.4 });
  }
  function up(e) {
    if (!fingers.delete(e.pointerId)) return; if (fingers.size) return; $('pad-touch').classList.remove('on'); var quick = Date.now() - t0 < 300 && moved < 10 && e.type === 'pointerup', was = drag; drop(); if (!quick || was) return;
    if (most >= 2) return put({ m: 'right' }); tap(function (two) { put({ m: two ? 'double' : 'click' }); });
  }
  // The first tap clicks at once; a second one right after it makes it a double click.
  function tap(f) { var n = Date.now(); if (n - last.t < 320 && last.n === 1) { last.n = 2; f(true); } else last.n = 1, f(false); last.t = n; if (navigator.vibrate) navigator.vibrate(8); }
  function seen(e) { // a tap on the picture: click there
    e.preventDefault(); e.stopPropagation(); var v = $('watch-video').hidden ? $('watch-img') : $('watch-video'); if (v.hidden) return; var r = v.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height; if (x < 0 || y < 0 || x > 1 || y > 1) return; tap(function (two) { put({ m: 'at', x: x, y: y, do: two ? 'double' : 'click' }); });
  }
  // The iPhone's own keyboard: a hidden field that always keeps two letters, so Delete has something to take.
  function reset() { var i = $('pad-in'); i.value = KEEP; try { i.setSelectionRange(KEEP.length, KEEP.length); } catch (x) { /* not in focus */ } }
  function typed(e) {
    var t = e.inputType || '', d = e.data != null ? e.data : e.dataTransfer ? e.dataTransfer.getData('text/plain') : ''; if (/Composition/.test(t)) return; e.preventDefault();
    if (/^insert(LineBreak|Paragraph)/.test(t)) put({ m: 'key', k: 'return' }); else if (/^insert/.test(t) && d) put({ m: 'type', t: d }); else if (/^delete/.test(t)) put({ m: 'key', k: 'delete' }); reset();
  }
  function keyboard(open) { var i = $('pad-in'); if (open) { reset(); i.focus({ preventScroll: true }); reset(); } else i.blur(); }
  function fit() { var v = window.visualViewport; if (!v) return; $('pad').style.setProperty('--kb', Math.max(0, innerHeight - v.height - v.offsetTop) + 'px'); }
  function show() {
    if (on) return; on = true; q = []; zoom = false; pos = { x: .5, y: .5 }; $('pad').hidden = false; say('Looking at your Mac…'); $('pad-zoom').setAttribute('aria-pressed', false); A.watch(true); look();
    A.api('/api/pad', { json: { list: [] } }).then(function (r) { if (!on) return; if (r.ok) { pos = { x: r.x, y: r.y }; say(''); look(); } else say(r.say, true); }, function (e) { if (on) say(e.status ? e.message : 'I can’t reach your Mac.', true); });
  }
  function hide() { if (!on) return; drop(); on = false; fingers.clear(); keyboard(false); $('watch-pic').style.transform = ''; $('pad').hidden = true; A.watch(false); A.api('/api/pad', { json: { off: true } }).catch(function () { /* it rests by itself */ }); }
  function init(a) {
    A = a; var b = $('pad-touch'), i = $('pad-in'); b.addEventListener('pointerdown', down); b.addEventListener('pointermove', move); ['pointerup', 'pointercancel'].forEach(function (n) { b.addEventListener(n, up); }); $('pad-see').addEventListener('click', seen, true);
    $('pad-close').addEventListener('click', hide); $('pad-zoom').addEventListener('click', function () { zoom = !zoom; this.setAttribute('aria-pressed', zoom); look(); }); $('pad-right').addEventListener('click', function () { put({ m: 'right' }); }); $('pad-return').addEventListener('click', function () { put({ m: 'key', k: 'return' }); });
    $('pad-keys').addEventListener('click', function (e) { var k = e.target.closest('button'); if (k) put({ m: 'key', k: k.dataset.k }); });
    // Presses on the bars must not take the keyboard away.
    ['pad-keys', 'pad-foot', 'pad-top'].forEach(function (n) { $(n).addEventListener('mousedown', function (e) { e.preventDefault(); }); }); $('pad-type').addEventListener('click', function () { keyboard(document.activeElement !== i); });
    i.addEventListener('beforeinput', typed); i.addEventListener('compositionend', function (e) { if (e.data) put({ m: 'type', t: e.data }); setTimeout(reset, 0); }); i.addEventListener('focus', function () { $('pad').classList.add('typing'); $('pad-type').setAttribute('aria-pressed', true); fit(); }); i.addEventListener('blur', function () { $('pad').classList.remove('typing'); $('pad-type').setAttribute('aria-pressed', false); });
    if (window.visualViewport) { visualViewport.addEventListener('resize', fit); visualViewport.addEventListener('scroll', fit); } document.addEventListener('visibilitychange', function () { if (document.hidden) hide(); });
  }
  window.JPad = { init: init, show: show, hide: hide, get on() { return on; } };
})();`;
