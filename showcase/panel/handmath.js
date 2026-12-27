// Hand mode, the thinking part: 21 finger points in, what the hand is doing out. No page, no camera, so test/handmode.test.mjs runs it in Node.
// Points come from MediaPipe Hands: 0 wrist, 4 thumb tip, 5/9/13/17 knuckles, 6/10/14/18 middle joints, 8/12/16/20 finger tips; x and y from 0 to 1.
(() => {
  const root = typeof window === 'undefined' ? globalThis : window;
  // A pinch starts when thumb and index are this close (against the size of the hand) and ends a good deal wider, so it never flickers.
  const PINCH_ON = 0.3, PINCH_OFF = 0.46, HOLD_STILL = 60;
  const TIPS = [8, 12, 16, 20], MIDS = [6, 10, 14, 18];

  /** Smooths a moving value: steady when the hand rests, quick when it moves (the 1€ filter). */
  function smooth({ min = 1.4, beta = 0.012, d = 1 } = {}) {
    let x = null, dx = 0, t = 0;
    const a = (cut, dt) => { const r = 2 * Math.PI * cut * dt; return r / (r + 1); };
    return (v, now) => {
      if (x == null) { x = v; t = now; return x; }
      const dt = Math.max(1, now - t) / 1000; t = now;
      const speed = (v - x) / dt; dx += a(d, dt) * (speed - dx);
      x += a(min + beta * Math.abs(dx), dt) * (v - x); return x;
    };
  }

  /** What one hand does: 'pinch', 'palm', 'fist' or 'free'. was: whether it was pinching a moment ago. aspect: camera width / height. */
  function pose(p, was = false, aspect = 16 / 9) {
    const far = (i, j) => Math.hypot((p[i].x - p[j].x) * aspect, p[i].y - p[j].y);
    const size = Math.max(far(0, 9), far(5, 17) * 1.4, 1e-6), gap = far(4, 8) / size;
    const curled = TIPS.map((tip, i) => far(tip, 0) < far(MIDS[i], 0)), out = TIPS.map((tip, i) => far(tip, 0) > far(MIDS[i], 0) * 1.12);
    // A fist brings the thumb to the index too. In a pinch the index still reaches out past its middle joint, or the other fingers are open.
    const fist = curled.every(Boolean);
    if (gap < (was ? PINCH_OFF : PINCH_ON) && !(fist && !was)) return { pose: 'pinch', gap, size };
    if (fist) return { pose: 'fist', gap, size };
    if (out.every(Boolean) && gap > 0.72 && (gap > 1 || far(8, 20) / size > 0.55)) return { pose: 'palm', gap, size }; // clearly spread: a hand that only points is looser than this
    if (far(4, 12) / size < 0.24 && gap > 0.4) return { pose: 'second', gap, size }; // thumb and middle finger: the other mouse button
    if (out[0] && out[1] && curled[2] && curled[3]) return { pose: 'two', gap, size }; // two fingers up: scrolling
    return { pose: 'free', gap, size };
  }

  /** A camera point (0 to 1) to the screen: the picture is mirrored and fills the screen, cut off at the sides that don't fit. */
  function toScreen(x, y, video, screen) {
    const k = Math.max(screen.w / video.w, screen.h / video.h), w = video.w * k, h = video.h * k;
    return { x: (1 - x) * w - (w - screen.w) / 2, y: y * h - (h - screen.h) / 2 };
  }

  /** The same point when the hand moves the real mouse: the comfortable middle of the picture reaches every corner of the screen. */
  const REACH = { l: 0.22, r: 0.78, t: 0.14, b: 0.7 };
  /** For the cards: a little less stretched, so the bar at the bottom is reached with the whole hand still in the picture (a hand cut off at the wrist is where tracking fails). */
  const NEAR = { l: 0.12, r: 0.88, t: 0.1, b: 0.74 };
  const toReach = (x, y, screen, k = REACH) => ({ x: ((1 - x - k.l) / (k.r - k.l)) * (screen.w - 1), y: ((y - k.t) / (k.b - k.t)) * (screen.h - 1) });
  function toPointer(x, y, screen, k = REACH) { const p = toReach(x, y, screen, k); return { x: Math.min(screen.w - 1, Math.max(0, p.x)), y: Math.min(screen.h - 1, Math.max(0, p.y)) }; }
  /** The wheel: which of n items a point is on (0 is the top, then clockwise), or -1 in the middle. */
  function spoke(dx, dy, n, inner = 64) { if (Math.hypot(dx, dy) < inner) return -1; const a = Math.atan2(dx, -dy), k = (2 * Math.PI) / n; return ((Math.round(a / k) % n) + n) % n; }
  /** How far a hand turned around the wheel, in turns, never jumping at the seam. */
  const turned = (a, b) => { let d = (b - a) / (2 * Math.PI); d -= Math.round(d); return d; };
  /** Places for cards side by side on an 8 point grid, so none covers another. big: the index of a card he made large. */
  function tile(n, area, { big = -1, gap = 16 } = {}) {
    const g = (v) => Math.round(v / 8) * 8, col = (x, w, k) => { const h = Math.floor((area.h - gap * (k - 1)) / k / 8) * 8; return Array.from({ length: k }, (_, i) => ({ x: g(x), y: g(area.y) + i * (h + gap), w: Math.floor(w / 8) * 8, h })); };
    if (n <= 1) return n ? col(area.x, area.w, 1) : [];
    if (big >= 0) { const w = Math.floor((area.w * 0.62) / 8) * 8, rest = col(area.x + w + gap, area.w - w - gap, n - 1), out = []; for (let i = 0; i < n; i++) out.push(i === big ? col(area.x, w, 1)[0] : rest.shift()); return out; }
    const cols = n === 4 || (n === 3 && area.w < 1100) ? 2 : n, w = (area.w - gap * (cols - 1)) / cols, out = [];
    for (let c = 0, left = n; c < cols; c++) { const k = Math.ceil(left / (cols - c)); out.push(...col(area.x + c * (w + gap), w, k)); left -= k; } return out;
  }
  const covers = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  /** Follows the hands from picture to picture, so a pinch stays with the hand that made it. */
  function createHands({ lostMs = 220 } = {}) {
    let next = 1, hands = [];
    return {
      /** seen: [21 points, ...]. Returns the hands on screen: { id, x, y, vx, vy, pose, started, ended, since, gone, points }. */
      update(seen, { now, video, screen, pointer = false, reach = null }) {
        const left = [...hands], out = [];
        for (const p of seen) {
          // The pointer is between thumb and index: it doesn't jump when they close.
          const mx = (p[4].x + p[8].x) / 2, my = (p[4].y + p[8].y) / 2, at = pointer ? toPointer(mx, my, screen) : reach ? toReach(mx, my, screen, reach) : toScreen(mx, my, video, screen);
          left.sort((a, b) => Math.hypot(a.rx - at.x, a.ry - at.y) - Math.hypot(b.rx - at.x, b.ry - at.y));
          let h = left[0] && Math.hypot(left[0].rx - at.x, left[0].ry - at.y) < Math.max(screen.w, screen.h) * 0.3 ? left.shift() : null;
          if (!h) h = { id: next++, fx: smooth(pointer || reach ? { min: 0.9, beta: 0.008 } : {}), fy: smooth(pointer || reach ? { min: 0.9, beta: 0.008 } : {}), pose: 'free', since: now, x: at.x, y: at.y, vx: 0, vy: 0, trail: [], still: null };
          const was = h.pose, g = pose(p, was === 'pinch', video.w / video.h);
          // One odd picture is no order: a loose pinch and letting go both need two pictures in a row. A tight pinch or a wide open hand counts at once.
          if (was === 'pinch' && g.pose !== 'pinch' && g.gap < 0.75 && !h.doubt) { h.doubt = true; g.pose = 'pinch'; } else if (was !== 'pinch' && g.pose === 'pinch' && g.gap > 0.22 && !h.doubt) { h.doubt = true; g.pose = was === 'pinch' ? 'free' : was; } else h.doubt = false;
          const ux = h.fx(at.x, now), uy = h.fy(at.y, now), x = reach ? Math.min(screen.w - 1, Math.max(0, ux)) : ux, y = reach ? Math.min(screen.h - 1, Math.max(0, uy)) : uy, dt = Math.max(1, now - (h.seen ?? now - 33));
          h.vx = 0.6 * h.vx + 0.4 * ((ux - (h.ux ?? h.x)) / dt) * 1000; h.vy = 0.6 * h.vy + 0.4 * ((uy - (h.uy ?? h.y)) / dt) * 1000; h.ux = ux; h.uy = uy; // past the edge of the screen it keeps its speed: that is how a card is thrown out
          Object.assign(h, { x, y, rx: at.x, ry: at.y, seen: now, gone: false, pose: g.pose, gap: g.gap, points: p, started: was !== 'pinch' && g.pose === 'pinch', ended: was === 'pinch' && g.pose !== 'pinch' });
          if (was !== g.pose) { h.since = now; h.fired = false; h.still = { x, y }; }
          // A hold counts only while the hand rests: waving an open hand is no order.
          if (h.still && Math.hypot(x - h.still.x, y - h.still.y) > HOLD_STILL) { h.still = { x, y }; h.since = now; }
          h.trail.push({ t: now, x, y }); while (h.trail.length > 2 && now - h.trail[0].t > 260) h.trail.shift();
          out.push(h);
        }
        // A hand that drops out for a moment (fast move, blur) keeps what it holds; after that its pinch ends.
        for (const h of left) { if (now - h.seen < lostMs) { h.started = h.ended = false; out.push(h); } else { h.ended = h.pose === 'pinch'; h.pose = 'free'; h.gone = true; out.push(h); } }
        hands = out.filter((h) => !h.gone); return out;
      },
      /** Where the hand pointed just before the fingers closed: closing them always moves the pointer a little. */
      aim: (h, now, back = 110) => { const p = h.trail.filter((q) => now - q.t >= back).at(-1) ?? h.trail[0]; return p ? { x: p.x, y: p.y } : { x: h.x, y: h.y }; },
    };
  }

  /** An open palm or a fist held still: how far along it is (0 to 1), and true once when it is done. */
  function hold(h, want, ms, now) {
    if (h.pose !== want || h.gone) return { part: 0, done: false };
    const part = Math.min(1, (now - h.since) / ms), done = part >= 1 && !h.fired; if (done) h.fired = true;
    return { part: h.fired && !done ? 0 : part, done };
  }

  /** Two hands on one card: it follows the middle between them and grows with their distance. */
  function stretch(card, from, a, b, { min = { w: 320, h: 240 }, max }) {
    const d0 = Math.max(40, Math.hypot(from.a.x - from.b.x, from.a.y - from.b.y)), k = Math.hypot(a.x - b.x, a.y - b.y) / d0;
    const w = Math.min(max.w, Math.max(min.w, from.card.w * k)), h = Math.min(max.h, Math.max(min.h, from.card.h * k));
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, m0x = (from.a.x + from.b.x) / 2, m0y = (from.a.y + from.b.y) / 2;
    return { ...card, w, h, x: mx - (m0x - from.card.x) * (w / from.card.w), y: my - (m0y - from.card.y) * (h / from.card.h) };
  }

  /** The nearest thing to press within reach: small buttons are easy to hit by hand. list: [{ l, t, r, b, ... }] */
  function nearest(list, x, y, reach = 34) {
    let best = null, d = reach;
    for (const r of list) { const e = Math.hypot(Math.max(r.l - x, 0, x - r.r), Math.max(r.t - y, 0, y - r.b)); if (e < d || (e === 0 && best && (r.r - r.l) * (r.b - r.t) < (best.r - best.l) * (best.b - best.t))) { best = r; d = e; } }
    return best;
  }
  root.HandMath = { smooth, pose, toScreen, toPointer, toReach, NEAR, spoke, turned, tile, covers, createHands, hold, stretch, nearest, PINCH_ON, PINCH_OFF };
})();
