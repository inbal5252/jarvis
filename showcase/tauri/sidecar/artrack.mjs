// Keeps the highlights of the iPhone's AR camera (mobilelens.mjs) on the things they belong to while he moves the phone. Safari gives a web app no ARKit, so
// the picture itself is followed: a few dozen well-marked spots, small and grey, from frame to frame (Lucas-Kanade on three sizes), and again and again
// against the very picture that was looked at, so that small errors don't add up. There is no depth and no distance in it. Nothing leaves the phone.
// The function is sent to the phone as text (createTracker.toString()), so it may use nothing from outside itself.
export function createTracker() {
  var R = 4, N = (2 * R + 1) * (2 * R + 1), LEVELS = 3, MOST = 140;
  /** Grey values → the picture in three sizes, each half of the one before. */
  function pyramid(g, w, h) {
    var out = [{ g: g, w: w, h: h }];
    for (var l = 1; l < LEVELS; l++) { var a = out[l - 1], W = a.w >> 1, H = a.h >> 1, b = new Float32Array(W * H); for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) { var i = 2 * y * a.w + 2 * x; b[y * W + x] = (a.g[i] + a.g[i + 1] + a.g[i + a.w] + a.g[i + a.w + 1]) / 4; } out.push({ g: b, w: W, h: H }); }
    return out;
  }
  function at(p, x, y) { var i = x | 0, j = y | 0, u = x - i, v = y - j, k = j * p.w + i, g = p.g; return (g[k] * (1 - u) + g[k + 1] * u) * (1 - v) + (g[k + p.w] * (1 - u) + g[k + p.w + 1] * u) * v; }
  var inside = function (p, x, y, m) { return x >= m && y >= m && x < p.w - m - 1 && y < p.h - m - 1; };
  /** Spots that can be followed (corners), spread evenly. box: only in there, with more of them. */
  function corners(p, most, box) {
    var cell = box ? Math.max(5, Math.sqrt(box.w * box.h / most)) : Math.sqrt(p.w * p.h / most), x0 = Math.max(R + 2, box ? box.x : 0), y0 = Math.max(R + 2, box ? box.y : 0), x1 = Math.min(p.w - R - 3, box ? box.x + box.w : p.w), y1 = Math.min(p.h - R - 3, box ? box.y + box.h : p.h), out = [];
    for (var cy = y0; cy < y1; cy += cell) for (var cx = x0; cx < x1; cx += cell) {
      var top = 0, bx = 0, by = 0;
      for (var y = cy | 0; y < Math.min(y1, cy + cell); y += 2) for (var x = cx | 0; x < Math.min(x1, cx + cell); x += 2) {
        var a = 0, b = 0, c = 0; for (var j = -2; j <= 2; j++) for (var i = -2; i <= 2; i++) { var k = (y + j) * p.w + x + i, gx = p.g[k + 1] - p.g[k - 1], gy = p.g[k + p.w] - p.g[k - p.w]; a += gx * gx; b += gx * gy; c += gy * gy; }
        var s = (a + c - Math.sqrt((a - c) * (a - c) + 4 * b * b)) / 2; if (s > top) { top = s; bx = x; by = y; }
      }
      if (top > 900) out.push({ x: bx, y: by, s: top });
    }
    return out;
  }
  var T = new Float32Array(N), GX = new Float32Array(N), GY = new Float32Array(N);
  /** Where the spot (x, y) of picture A is in picture B. m: the turn and size between them [a, b]; from (qx, qy) as a first guess. → [x, y, likeness] or null */
  function follow(A, B, x, y, qx, qy, m) {
    var a = m ? m[0] : 1, b = m ? m[1] : 0;
    for (var l = LEVELS - 1; l >= 0; l--) {
      var k = 1 << l, P = A[l], Q = B[l], px = (x + .5) / k - .5, py = (y + .5) / k - .5, ux = (qx + .5) / k - .5, uy = (qy + .5) / k - .5, reach = Math.ceil(R * Math.hypot(a, b)) + 1; if (!inside(P, px, py, R + 1) || !inside(Q, ux, uy, reach)) { if (l) continue; return null; }
      var h11 = 0, h12 = 0, h22 = 0, n = 0, i, j, mt = 0;
      for (j = -R; j <= R; j++) for (i = -R; i <= R; i++, n++) { T[n] = at(P, px + i, py + j); mt += T[n]; var gx = (at(P, px + i + 1, py + j) - at(P, px + i - 1, py + j)) / 2, gy = (at(P, px + i, py + j + 1) - at(P, px + i, py + j - 1)) / 2; GX[n] = gx; GY[n] = gy; h11 += gx * gx; h12 += gx * gy; h22 += gy * gy; }
      var det = h11 * h22 - h12 * h12; if (det < 1) return null; mt /= N; var like = 0;
      for (var it = 0; it < 12; it++) {
        if (!inside(Q, ux, uy, reach)) return null; var b1 = 0, b2 = 0, mq = 0, V = []; n = 0;
        for (j = -R; j <= R; j++) for (i = -R; i <= R; i++, n++) { V[n] = at(Q, ux + a * i - b * j, uy + b * i + a * j); mq += V[n]; } mq /= N;
        var st = 0, sq = 0, tq = 0; for (n = 0; n < N; n++) { var dt = T[n] - mt, dq = V[n] - mq, e = dt - dq; b1 += e * GX[n]; b2 += e * GY[n]; st += dt * dt; sq += dq * dq; tq += dt * dq; } like = tq / Math.sqrt(st * sq + 1e-6);
        var dx = (h22 * b1 - h12 * b2) / det, dy = (h11 * b2 - h12 * b1) / det, c = Math.hypot(dx, dy); if (c > R) { dx *= R / c; dy *= R / c; } ux += a * dx - b * dy; uy += b * dx + a * dy; if (c < .02) break;
      }
      qx = (ux + .5) * k - .5; qy = (uy + .5) * k - .5;
    }
    return [qx, qy, like];
  }
  /** The move, turn and size change most pairs agree on: x' = a x - b y + c, y' = b x + a y + d. → { m: [a,b,c,d], n } or null */
  function fit(list, tol) {
    if (list.length < 3) return null; var best = null, most = 0, i, r = 7;
    var from = function (p, q) { var dx = q.x - p.x, dy = q.y - p.y, d = dx * dx + dy * dy; if (d < 36) return null; var ex = q.u - p.u, ey = q.v - p.v, a = (dx * ex + dy * ey) / d, b = (dx * ey - dy * ex) / d; return [a, b, p.u - a * p.x + b * p.y, p.v - b * p.x - a * p.y]; };
    var off = function (m, p) { return Math.hypot(m[0] * p.x - m[1] * p.y + m[2] - p.u, m[1] * p.x + m[0] * p.y + m[3] - p.v); };
    for (var t = 0; t < 60; t++) { r = (r * 1103515245 + 12345) & 0x7fffffff; var p = list[(r >> 8) % list.length]; r = (r * 1103515245 + 12345) & 0x7fffffff; var q = list[(r >> 8) % list.length], m = from(p, q); if (!m) continue; var n = 0; for (i = 0; i < list.length; i++) if (off(m, list[i]) < tol) n++; if (n > most) { most = n; best = m; } }
    if (!best || most < 3) return null; var good = list.filter(function (x) { return off(best, x) < tol; }), mx = 0, my = 0, mu = 0, mv = 0; good.forEach(function (g) { mx += g.x; my += g.y; mu += g.u; mv += g.v; }); n = good.length; mx /= n; my /= n; mu /= n; mv /= n;
    var s = 0, A = 0, B = 0; good.forEach(function (g) { var x = g.x - mx, y = g.y - my, u = g.u - mu, v = g.v - mv; s += x * x + y * y; A += x * u + y * v; B += x * v - y * u; }); if (s < 1) return null; A /= s; B /= s; return { m: [A, B, mu - A * mx + B * my, mv - B * mx - A * my], n: n };
  }
  var times = function (p, q) { return [p[0] * q[0] - p[1] * q[1], p[1] * q[0] + p[0] * q[1], p[0] * q[2] - p[1] * q[3] + p[2], p[1] * q[2] + p[0] * q[3] + p[3]]; }, put = function (m, x, y) { return [m[0] * x - m[1] * y + m[2], m[1] * x + m[0] * y + m[3]]; };
  var prev = null, holds = [], pts = [], count = 0;
  /** A picture that is being looked at. Everything found in it is followed from here on. */
  function hold() { if (!prev) return null; var a = { pic: prev, m: [1, 0, 0, 0], ok: true, lost: 0, all: corners(prev[0], 90), marks: [] }; holds.push(a); return a; }
  function release(a) { var i = holds.indexOf(a); if (i >= 0) holds.splice(i, 1); }
  /** What was found in it, in shares of that picture. Each gets spots of its own, so near and far things may move differently. */
  function add(a, list) { var p = a.pic[0]; a.marks = list.map(function (b) { var pad = .35, box = { x: (b.x - b.w * pad) * p.w, y: (b.y - b.h * pad) * p.h, w: b.w * (1 + 2 * pad) * p.w, h: b.h * (1 + 2 * pad) * p.h }; if (box.w < 28) { box.x -= (28 - box.w) / 2; box.w = 28; } if (box.h < 28) { box.y -= (28 - box.h) / 2; box.h = 28; } return { box: b, pts: corners(p, 24, box), m: a.m.slice(), ok: a.ok, sure: a.ok ? 1 : 0 }; }); return a.marks; }
  /** The spots of a held picture, looked for again in the present one. */
  function again(a, pts, m, B) {
    var got = []; pts.forEach(function (p) { var g = put(m, p.x, p.y); if (!inside(B[0], g[0], g[1], R + 2)) return; var f = follow(a.pic, B, p.x, p.y, g[0], g[1], m); if (f && f[2] > .72 && Math.hypot(f[0] - g[0], f[1] - g[1]) < 22) got.push({ x: p.x, y: p.y, u: f[0], v: f[1] }); });
    return got;
  }
  var sane = function (m) { var s = Math.hypot(m[0], m[1]); return s > .3 && s < 3.4; };
  /** One new picture (grey). → how steady it is: { moved, seen } */
  function next(grey, w, h) {
    var B = pyramid(grey, w, h), A = prev; prev = B; count++; if (!A || A[0].w !== w || A[0].h !== h) { holds = []; pts = []; return { moved: 0, seen: 0 }; }
    if (pts.length < 40 || count % 12 === 0) pts = corners(A[0], 70);
    var pairs = [], still = []; pts.forEach(function (p) { var f = follow(A, B, p.x, p.y, p.x, p.y); if (!f || f[2] < .8) return; pairs.push({ x: p.x, y: p.y, u: f[0], v: f[1] }); still.push({ x: f[0], y: f[1] }); }); pts = still;
    var g = fit(pairs, 1.6), step = g && g.n >= Math.max(5, pairs.length * .3) ? g.m : null;
    holds.forEach(function (a, at) {
      if (step && holds.length > 2 && (at + count) % holds.length > 1) { a.m = times(step, a.m); a.marks.forEach(function (k) { k.m = times(step, k.m); }); return; } // many things on the screen: they take turns with the exact look
      if (step) a.m = times(step, a.m); else a.ok = false; if (!sane(a.m)) { a.ok = false; return; }
      // Against the picture itself, in turns: this is what stops the slow drift, and what finds the place again after it was out of view.
      var got = again(a, a.all.filter(function (_, i) { return (i + count) % 2 === 0; }), a.m, B), f = fit(got, 3); if (f && f.n >= 7 && f.n > got.length * .4 && sane(f.m)) { a.m = f.m; a.ok = true; a.lost = 0; } else { a.lost++; if (a.lost > 45) a.ok = false; }
      a.marks.forEach(function (k) {
        k.m = step ? times(step, k.m) : k.m; var c = put(a.m, (k.box.x + k.box.w / 2) * w, (k.box.y + k.box.h / 2) * h), own = put(k.m, (k.box.x + k.box.w / 2) * w, (k.box.y + k.box.h / 2) * h); if (a.lost === 0 && Math.hypot(c[0] - own[0], c[1] - own[1]) > w * .25) k.m = a.m.slice();
        var got = again(a, k.pts, sane(k.m) ? k.m : a.m, B), f = fit(got, 2.2); if (f && f.n >= 5 && f.n > got.length * .45 && sane(f.m)) { k.m = f.m; k.sure = 1; } else { if (a.lost === 0) k.m = a.m.slice(); k.sure = Math.max(0, k.sure - (a.lost === 0 ? .02 : step ? .03 : .12)); } k.ok = k.sure > .1;
      });
    });
    return { moved: step ? Math.hypot(step[2] + (step[0] - 1) * w / 2 - step[1] * h / 2, step[3] + step[1] * w / 2 + (step[0] - 1) * h / 2) / w : 1, seen: pairs.length };
  }
  /** Where a found thing is now, in shares of the picture: its middle and size. ok: false when it can't be followed any more. */
  function where(k) { var w = prev[0].w, h = prev[0].h, c = put(k.m, (k.box.x + k.box.w / 2) * w, (k.box.y + k.box.h / 2) * h), s = Math.hypot(k.m[0], k.m[1]); return { x: c[0] / w, y: c[1] / h, w: k.box.w * s, h: k.box.h * s, ok: k.ok, sure: k.sure }; }
  /** Any place of the held picture (shares of it) as it lies now, moving with that thing. */
  function spot(k, x, y) { var w = prev[0].w, h = prev[0].h, c = put(k.m, x * w, y * h); return [c[0] / w, c[1] / h]; }
  /** How much bigger, and how far turned, it looks than in the held picture. */
  function pose(k) { return { size: Math.hypot(k.m[0], k.m[1]), turn: Math.atan2(k.m[1], k.m[0]) }; }
  return { spot: spot, pose: pose, next: next, hold: hold, release: release, add: add, where: where, clear: function () { holds = []; }, get ready() { return !!prev; } };
}
/** An RGBA picture → grey values, as the tracker takes them. Also sent to the phone. */
export function greyOf(d) { var n = d.length >> 2, g = new Float32Array(n); for (var i = 0; i < n; i++) g[i] = d[i * 4] * .3 + d[i * 4 + 1] * .59 + d[i * 4 + 2] * .11; return g; }
