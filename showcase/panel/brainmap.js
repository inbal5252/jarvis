// The map of what Jarvis keeps for him: points in space around "You", turning slowly. Drag to turn it, point at one to read it, click it to ask about it, and use the names under it
// to show one kind. It draws only while it can be seen, at 30 pictures a second, and stands still when the Mac asks for less motion.
(() => {
  const HUE = { projects: 190, ideas: 85, goals: 150, people: 320, memory: 265 }, still = matchMedia('(prefers-reduced-motion: reduce)');
  let box = null, cv, tip, keys, g, data = null, sig = '', pts = [], ask = () => {}, only = null, ry = 0.4, rx = 0.25, vy = 0, drag = null, over = -1, raf = 0, last = 0, W = 0, H = 0;
  const ink = (group, a, l = 80) => `oklch(${l}% .1 ${HUE[group] ?? 190} / ${a})`;
  // Each kind has its own part of the sphere; its points spread evenly around the middle of that part.
  function place() {
    const n = data.groups.length; pts = [];
    data.groups.forEach((gr, k) => {
      const y = n === 1 ? 0 : 0.62 - 1.24 * (k / (n - 1)), a = k * 2.399, r = Math.sqrt(1 - y * y), hub = [Math.cos(a) * r * 0.62, y * 0.62, Math.sin(a) * r * 0.62], mine = data.nodes.map((x, i) => ({ ...x, i })).filter((x) => x.g === gr.id); pts.push({ hub: true, g: gr.id, t: gr.name, p: hub, i: -1 });
      mine.forEach((x, j) => { const v = 1 - 2 * (j + 0.5) / mine.length, q = Math.sqrt(1 - v * v), b = j * 2.399, s = 0.3 + 0.012 * mine.length; pts.push({ g: x.g, t: x.t, i: x.i, p: [hub[0] + Math.cos(b) * q * s, hub[1] + v * s, hub[2] + Math.sin(b) * q * s] }); });
    });
  }
  function draw() {
    const cy = Math.cos(ry), sy = Math.sin(ry), cx = Math.cos(rx), sx = Math.sin(rx), R = Math.min(W * 0.42, H * 0.47), wide = Math.max(1, Math.min(2, (W / H) * 0.72)), at = (p) => { const x = p[0] * cy + p[2] * sy, z = p[2] * cy - p[0] * sy, y = p[1] * cx - z * sx, d = z * cx + p[1] * sx, k = 2.6 / (2.6 + d); return { x: W / 2 + x * R * k * wide, y: H / 2 + y * R * k, d, k }; };
    for (const p of pts) p.s = at(p.p); const me = at([0, 0, 0]), dim = (x) => (only && x.g !== only ? 0.12 : 1), by = new Map(pts.filter((p) => !p.hub).map((p) => [p.i, p])); g.clearRect(0, 0, W, H); g.lineWidth = 1;
    const line = (a, b, c) => { g.strokeStyle = c; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); };
    let hub = null; for (const p of pts) { if (p.hub) { hub = p; line(me, p.s, ink(p.g, 0.35 * dim(p))); } else line(hub.s, p.s, ink(p.g, (0.1 + 0.16 * p.s.k) * dim(p))); }
    for (const [a, b] of data.links) { const x = by.get(a), y = by.get(b); if (x && y) { const hot = over === a || over === b; g.lineWidth = hot ? 2 : 1; line(x.s, y.s, `rgba(255,255,255,${(hot ? 0.8 : 0.28) * Math.min(dim(x), dim(y))})`); } } g.lineWidth = 1;
    const font = '-apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const p of [...pts].sort((a, b) => b.s.d - a.s.d)) { const r = (p.hub ? 7 : 4.5) * p.s.k + (p.i >= 0 && p.i === over ? 3 : 0); g.fillStyle = ink(p.g, Math.min(1, (0.35 + 0.65 * Math.max(0, Math.min(1, 0.7 - p.s.d * 0.7)))) * dim(p), p.hub ? 88 : 80); g.beginPath(); g.arc(p.s.x, p.s.y, r, 0, 7); g.fill(); }
    // Names never lie on each other: the nearest first, and one that finds no room waits until it has turned to the front.
    const took = [[me.x - 28, me.y - 16, me.x + 28, me.y + 16]], fits = (x, y, w, h) => { const b = [x - w / 2 - 4, y - h / 2 - 2, x + w / 2 + 4, y + h / 2 + 2]; if (b[0] < 0 || b[2] > W || b[1] < 0 || b[3] > H || took.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) return false; took.push(b); return true; };
    g.fillStyle = '#f3f6f8'; g.beginPath(); g.arc(me.x, me.y, 9, 0, 7); g.fill(); g.font = `600 14px ${font}`; if (fits(me.x, me.y + 28, 30, 18)) g.fillText('You', me.x, me.y + 28);
    for (const p of [...pts].sort((a, b) => (b.i >= 0 && b.i === over) - (a.i >= 0 && a.i === over) || !!b.hub - !!a.hub || a.s.d - b.s.d)) {
      if (dim(p) < 1 || (!p.hub && p.s.d > 0.1 && p.i !== over)) continue; const t = p.hub ? p.t : p.t.length > 26 ? `${p.t.slice(0, 25)}…` : p.t; g.font = `${p.hub ? '600 15px' : '400 13px'} ${font}`; const w = g.measureText(t).width; if (!fits(p.s.x, p.s.y + 18, w, 16)) continue; g.fillStyle = p.hub ? ink(p.g, 1, 88) : `rgba(233,239,244,${Math.max(0.55, Math.min(1, 0.9 - p.s.d))})`; g.fillText(t, p.s.x, p.s.y + 18);
    }
  }
  function size() { const r = cv.getBoundingClientRect(), k = Math.min(2, devicePixelRatio || 1); if (!r.width) return false; if (Math.round(r.width) !== W || Math.round(r.height) !== H || cv.width !== Math.round(r.width * k)) { W = Math.round(r.width); H = Math.round(r.height); cv.width = Math.round(r.width * k); cv.height = Math.round(r.height * k); } g.setTransform(k, 0, 0, k, 0, 0); return true; }
  function loop(t) { raf = 0; if (!box?.isConnected || document.hidden) return; if (t - last >= 32) { const dt = Math.min(60, t - last); last = t; if (!drag) { ry += vy * dt; vy *= 0.94; if (!still.matches && over < 0 && Math.abs(vy) < 1e-4) ry += dt * 0.00012; } if (size()) draw(); } if (!still.matches || drag || Math.abs(vy) > 1e-4) raf = requestAnimationFrame(loop); }
  const go = () => { if (!raf) raf = requestAnimationFrame(loop); };
  const near = (e) => { const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; let best = -1, d = 18; for (const p of pts) if (!p.hub && p.s && !(only && p.g !== only)) { const k = Math.hypot(p.s.x - x, p.s.y - y); if (k < d) { d = k; best = p.i; } } return best; };
  const show = (i) => { over = i; cv.style.cursor = i >= 0 ? 'pointer' : 'grab'; const n = data.nodes[i]; tip.textContent = n ? n.t : 'Drag to turn it. Click a point to ask me about it.'; go(); };
  function make() {
    box = document.createElement('div'); box.className = 'd-map'; cv = document.createElement('canvas'); cv.setAttribute('role', 'img'); g = cv.getContext('2d'); tip = document.createElement('p'); tip.className = 'd-none'; tip.dir = 'auto'; keys = document.createElement('div'); keys.className = 'd-row'; keys.setAttribute('role', 'group'); keys.setAttribute('aria-label', 'Show only'); box.append(cv, keys, tip);
    cv.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, far: 0 }; cv.setPointerCapture?.(e.pointerId); vy = 0; go(); });
    cv.addEventListener('pointermove', (e) => { if (!drag) return show(near(e)); const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; drag.far += Math.abs(dx) + Math.abs(dy); ry += dx * 0.006; vy = dx * 0.0002; rx = Math.max(-1.1, Math.min(1.1, rx - dy * 0.005)); go(); });
    cv.addEventListener('pointerup', (e) => { const was = drag; drag = null; if (was && was.far < 6) { const i = near(e); if (i >= 0) { const n = data.nodes[i]; ask(n.g === 'projects' ? `Explain my project ${n.t}` : `What do I know about ${n.t}`); } } go(); });
    cv.addEventListener('pointercancel', () => { drag = null; }); cv.addEventListener('pointerleave', () => { if (!drag) show(-1); }); document.addEventListener('visibilitychange', go); addEventListener('resize', go);
  }
  /** The same element each time, so the panel can draw itself again without the map starting over. */
  window.BrainMap = { view(d, onAsk) {
    if (!box) make(); ask = onAsk; const s = JSON.stringify(d);
    if (s !== sig) { sig = s; data = d; over = -1; if (only && !d.groups.some((x) => x.id === only)) only = null; place(); cv.setAttribute('aria-label', `A map of what I keep for you: ${d.groups.map((x) => `${x.n} ${x.name.toLowerCase()}`).join(', ')}`); keys.replaceChildren(...d.groups.map((x) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'd-btn'; b.dataset.k = `map:${x.id}`; b.textContent = `${x.name} ${x.n}`; b.setAttribute('aria-pressed', String(only === x.id)); b.addEventListener('click', () => { only = only === x.id ? null : x.id; for (const y of keys.children) y.setAttribute('aria-pressed', String(y === b && only === x.id)); go(); }); return b; })); show(-1); }
    setTimeout(go, 0); return box;
  } };
})();
