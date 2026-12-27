// The mini agent: a small version of Jarvis's orb drawn on a small canvas, in the poses of a background agent's
// life: hatch, fly, work, wait, done, fail, stop. Also the file icons of the "made" shelf and fileKind.
// API: Roamie.minis.draw(ctx, { size, dpr, pose, t, time, glyph, vx, vy, squash, reduce, seed }), .icon(kind),
//      .fileKind(name, dir), .KINDS
(() => {
  const R = window.Roamie;

  // ---------- which icon a file gets ----------
  const EXT = {
    doc: 'txt md markdown rtf doc docx odt pages', pdf: 'pdf', web: 'html htm', image: 'png jpg jpeg gif webp svg bmp tif tiff heic ico avif',
    sheet: 'csv tsv xls xlsx ods numbers', slides: 'ppt pptx key odp',
    code: 'js mjs cjs ts tsx jsx py rb go rs java c cc cpp h hpp cs css scss json yml yaml toml sh bash zsh swift kt php sql xml lua',
    model: 'stl obj glb gltf fbx 3mf usdz ply blend', audio: 'mp3 wav m4a aac flac ogg opus aiff aif', video: 'mp4 mov webm mkv avi m4v',
    archive: 'zip tar gz tgz bz2 xz 7z rar dmg',
  };
  const BY_EXT = new Map(Object.entries(EXT).flatMap(([k, list]) => list.split(' ').map((e) => [e, k])));
  const KINDS = ['folder', 'doc', 'pdf', 'web', 'image', 'sheet', 'slides', 'code', 'model', 'audio', 'video', 'archive', 'other'];
  const fileKind = (name, dir = false) => {
    const n = String(name ?? '');
    if (dir || n.endsWith('/')) return 'folder';
    const m = /\.([a-z0-9]+)$/i.exec(n);
    return (m && BY_EXT.get(m[1].toLowerCase())) || 'other';
  };

  // ---------- file icons: rounded line drawings like the app's own, in the accent ----------
  const PAGE = 'M6 3h8l4 4v12a2 2 0 01-2 2H8a2 2 0 01-2-2zM14 3v4h4';
  const PATHS = {
    doc: `${PAGE}M9 12h6M9 15.5h6`,
    pdf: `${PAGE}M9 17c2-1 3.5-3.5 3.5-6 0-1.5-1.5-1.5-1.5 0 0 2.5 2 4.5 4 4.5`,
    sheet: `${PAGE}M9 11h6v7H9zM9 14.5h6M12 11v7`,
    code: `${PAGE}M10.5 12l-2 2.5 2 2.5M13.5 12l2 2.5-2 2.5`,
    audio: `${PAGE}M11 17.5V11l4 1.5M11 17.5a1.5 1.5 0 11-3 0 1.5 1.5 0 013 0z`,
    video: `${PAGE}M10 11.5l5 3-5 3z`,
    archive: `${PAGE}M10 5h2M12 7h-2M10 9h2M12 11h-2M10 13h2v4h-2z`,
    other: PAGE,
    folder: 'M3 7a2 2 0 012-2h4l2 2.5h8a2 2 0 012 2V17a2 2 0 01-2 2H5a2 2 0 01-2-2z',
    web: 'M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
    image: 'M5 4h14a2 2 0 012 2v12a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2zM3 17l5-5 4 4 3-3 6 6M15.5 9.5a1 1 0 100-2 1 1 0 000 2z',
    slides: 'M4 4h16v11a1 1 0 01-1 1H5a1 1 0 01-1-1zM12 16v3M8 21l4-2 4 2M8 12V9M12 12V8M16 12v-2',
    model: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9',
  };
  // An inline SVG. Decorative: the tile's button carries the name.
  const icon = (kind) => `<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="#67d3cd" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${PATHS[kind] ?? PATHS.other}"/></svg>`;

  // ---------- the mini agent ----------
  const PAL = ['#10141a', '#28595a', '#45aca6', '#67d3cd', '#eafaf9'];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = (u) => 1 - Math.pow(1 - clamp(u, 0, 1), 3);
  // What it's doing (writing, the web, a command, reading): a line drawing on a 24 x 24 grid, in a small round badge.
  const GLYPHS = {
    pen: 'M5 19l1-4L16 5l3 3L9 18z',
    lens: 'M10.5 4a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM15.5 15.5L20 20',
    gear: 'M5 7l5 5-5 5M12 18h7',
    eye: 'M3 12s3-6 9-6 9 6 9 6-3 6-9 6-9-6-9-6zM12 14a2 2 0 100-4 2 2 0 000 4z',
  };
  const badge = (ctx, x, y, r, inside) => {
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = 'rgba(16,20,25,0.96)'; ctx.fill();
    ctx.save(); ctx.translate(x, y); inside(); ctx.restore();
  };

  // The orb, lit from the top left like the app's own. Coordinates in device pixels; rot turns it (flying along its path).
  function blob(ctx, cx, cy, r, sx, sy, rot, cell, alpha = 1) {
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot); ctx.scale(r*sx, r*sy); ctx.globalAlpha = alpha;
    const gel = ctx.createRadialGradient(-.3,-.4,.02,0,0,1.05);
    gel.addColorStop(0, '#ffffff'); gel.addColorStop(.25, '#b4ece9'); gel.addColorStop(.58, PAL[3]); gel.addColorStop(1, PAL[1]);
    ctx.beginPath(); ctx.ellipse(0,0,1,1,0,0,Math.PI*2); ctx.fillStyle = gel; ctx.fill(); ctx.restore();
  }

  /** Draws one frame of a mini on a canvas of size x size CSS px. t: seconds in this pose; time: a shared clock. */
  function draw(ctx, { size = 32, dpr = 1, pose = 'work', t = 0, time = 0, glyph = null, vx = 0, vy = 0, squash = 0, reduce = false, seed = 0 } = {}) {
    const G = R.glass, S = size * dpr, cell = Math.max(3, Math.round(2 * dpr)), T = reduce ? 0 : time;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    let cx = S / 2, cy = S / 2 + 2 * dpr, r = S * 0.34, sx = 1, sy = 1, rot = 0, alpha = 1;
    const css = () => ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (pose === 'hatch') {
      const u = reduce ? 1 : clamp(t / 0.6, 0, 1);
      if (u < 1) {
        // Three dots gathering into an egg.
        for (let i = 0; i < 3; i++) {
          const a = (i * Math.PI * 2) / 3 + t * 6, d = (1 - ease(u)) * S * 0.32;
          blob(ctx, cx + Math.cos(a) * d, cy + Math.sin(a) * d, S * 0.09 + u * S * 0.08, 1, 1, 0, cell);
        }
        return;
      }
      const pulse = reduce ? 0 : Math.sin((t - 0.6) * 6) * 0.05;
      blob(ctx, cx, cy, r * (0.72 + pulse), 0.86, 1.1, 0, cell);
      return;
    }
    if (pose === 'fly') {
      const sp = Math.hypot(vx, vy), k = clamp(sp / 1600, 0, 0.35);
      sx = 1 + k - squash * 0.2; sy = 1 - k * 0.6 + squash * 0.25; rot = sp > 1 ? Math.atan2(vy, vx) : 0;
      if (squash < 0) { sx = 1 - squash * 0.35; sy = 1 + squash * 0.3; rot = 0; }
      blob(ctx, cx, cy, r, sx, sy, rot, cell);
      return;
    }
    if (pose === 'work') {
      cy += Math.sin(T * 2.4 + seed) * 1.2 * dpr; sy = 1 + Math.sin(T * 4.8 + seed) * 0.03; sx = 2 - sy;
      blob(ctx, cx, cy, r, sx, sy, 0, cell);
      if (glyph && GLYPHS[glyph] && typeof Path2D !== 'undefined') badge(ctx, S - 5.5 * dpr, 5.5 * dpr, 5.5 * dpr, () => {
        const k = (8 * dpr) / 24; ctx.scale(k, k); ctx.translate(-12, -12);
        ctx.strokeStyle = '#eafaf9'; ctx.lineWidth = 2.4; ctx.lineCap = ctx.lineJoin = 'round'; ctx.stroke(new Path2D(GLYPHS[glyph]));
      });
      return;
    }
    if (pose === 'wait') {
      const p = T % 2, hop = !reduce && p < 0.45 ? Math.sin((p / 0.45) * Math.PI) * 4 * dpr : 0;
      if (!reduce && p >= 0.45 && p < 0.6) { sy = 0.86; sx = 1.12; }
      blob(ctx, cx, cy - hop + (1 - sy) * r, r, sx, sy, 0, cell);
      // A "?" in a small badge, top right.
      badge(ctx, S - 5.5 * dpr, 5.5 * dpr, 5.5 * dpr, () => {
        ctx.fillStyle = G?.ACC ?? '#67d3cd'; ctx.font = `700 ${9 * dpr}px ${G?.MONO ?? 'system-ui'}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('?', 0, 0.5 * dpr);
      });
      return;
    }
    if (pose === 'done') {
      const hop = reduce ? 0 : t < 0.5 ? Math.sin((t / 0.5) * Math.PI) * 5 * dpr : 0;
      if (!reduce && t >= 0.5 && t < 0.62) { sy = 0.86; sx = 1.12; }
      blob(ctx, cx, cy - hop, r, sx, sy, 0, cell);
      css();
      // Sparkles, then the pen's tick (agent-cards.js draws the same mark).
      if (!reduce && t < 1.2) for (let i = 0; i < 4; i++) {
        const a = -Math.PI / 2 + (i - 1.5) * 0.9, d = 6 + t * 8, f = clamp(1 - Math.abs(t - 0.5) / 0.6, 0, 1);
        ctx.globalAlpha = f; ctx.fillStyle = i % 2 ? (G?.ACC ?? '#67d3cd') : (G?.HOT ?? '#eafaf9');
        const x = size / 2 + Math.cos(a) * (size * 0.3 + d) - 1, y = size / 2 - 4 + Math.sin(a) * (size * 0.3 + d) - 1;
        ctx.fillRect(x, y - 1, 1, 3); ctx.fillRect(x - 1, y, 3, 1);
      }
      ctx.globalAlpha = 1;
      if (G) G.pen(ctx, [[size - 10, 6], [size - 7.5, 8.5], [size - 3, 2.5]], G.HOT, 2, reduce ? 1 : clamp((t - 0.4) / 0.3, 0, 1));
      return;
    }
    if (pose === 'fail') {
      sx = 1.14; sy = 0.8; cy += 2 * dpr;
      blob(ctx, cx, cy, r, sx, sy, 0, cell, 0.9);
      css();
      if (G) { G.pen(ctx, [[size - 9, 2.5], [size - 3, 8.5]], G.CORAL, 2, reduce ? 1 : clamp(t / 0.15, 0, 1)); G.pen(ctx, [[size - 3, 2.5], [size - 9, 8.5]], G.CORAL, 2, reduce ? 1 : clamp((t - 0.1) / 0.15, 0, 1)); }
      return;
    }
    if (pose === 'stop') {
      const u = reduce ? 1 : clamp(t / 0.45, 0, 1);
      if (u < 0.7) blob(ctx, cx, cy, r * (1 - u / 0.7), 1, 1, 0, cell, 1 - u);
      // A poof of dots flying out.
      ctx.globalAlpha = 1 - u;
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + seed, d = (0.2 + ease(u) * 0.5) * S;
        ctx.fillStyle = PAL[3 + (i % 2)];
        ctx.beginPath(); ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, cell / 2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
      return;
    }
    blob(ctx, cx, cy, r, 1, 1, 0, cell);
  }

  R.minis = { draw, icon, fileKind, KINDS, GLYPHS: Object.keys(GLYPHS) };
})();
