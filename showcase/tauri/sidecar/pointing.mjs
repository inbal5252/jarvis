// Screenshots reach the model resized (Retina pixels, then capped), so its x/y are image pixels, not screen points.
// scale 'norm1000': the model answers on a 0–1000 grid over the image whatever its size (Qwen3-VL, Qwen3.5), so
// size is that grid and the bounds checks match it.
export function shotMap([x, y, w, h], imgW, imgH, scale = 'pixels') {
  const [gw, gh] = scale === 'norm1000' ? [1000, 1000] : [imgW, imgH];
  return { origin: [x, y], sx: w / gw, sy: h / gh, size: [gw, gh], scale };
}

/** What a screenshot's result says about giving x, y: its size, and image pixels or the 0–1000 grid. */
export function shotUnits(imgW, imgH, scale = 'pixels', use = 'draw or click_at') {
  return scale === 'norm1000'
    ? ` (${imgW}×${imgH} px; for ${use} give x, y on a 0–1000 grid over this image, not pixels: 0, 0 is its top left corner and 1000, 1000 its bottom right. Wherever a tool says screenshot pixels, use this grid, for w, h too)`
    : ` (${imgW}×${imgH} px; for ${use} give x, y in this image's pixels)`;
}

/** Whether a picture of imgW×imgH can show the area [x, y, w, h]: resizing keeps the shape, so a different shape
 *  means the picture shows something else (CapCut's button had the bounds; the picture was its whole window). */
export function shotFits([, , w, h], imgW, imgH) {
  return w > 0 && h > 0 && imgW > 0 && imgH > 0 && Math.abs((w / h) / (imgW / imgH) - 1) <= 0.02;
}

/** The real control a loop drawn from screenshot pixels was meant for: the one it overlaps most, if they overlap well
 *  and are about the same size (so a loop round a group of icons stays round the group). Rects in screen points. */
export function snapRect(rect, controls) {
  const [x, y, w, h] = rect, area = w * h;
  if (!(area > 0)) return null;
  let best = null, bestFit = 0.35;
  for (const b of controls ?? []) {
    if (!Array.isArray(b) || !(b[2] > 0 && b[3] > 0)) continue;
    const ratio = (b[2] * b[3]) / area;
    if (ratio < 0.4 || ratio > 2.5) continue;
    const ix = Math.max(0, Math.min(x + w, b[0] + b[2]) - Math.max(x, b[0])), iy = Math.max(0, Math.min(y + h, b[1] + b[3]) - Math.max(y, b[1]));
    const fit = (ix * iy) / (area + b[2] * b[3] - ix * iy);
    if (fit > bestFit) { bestFit = fit; best = b; }
  }
  return best ? [...best] : null;
}

export function toScreen(map, x, y) {
  return [Math.round(map.origin[0] + x * map.sx), Math.round(map.origin[1] + y * map.sy)];
}

export function parseSipsSize(out) {
  const w = +/pixelWidth:\s*(\d+)/.exec(out)?.[1], h = +/pixelHeight:\s*(\d+)/.exec(out)?.[1];
  return w > 0 && h > 0 ? [w, h] : null;
}

export const sameBounds = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= 1);

const same = (a, b) => a.role === b.role && (a.label ?? '').trim() === (b.label ?? '').trim();

// read_window ids are list positions, so after the page changes the same id can be another control.
// expected: what read_window listed at that id; fresh: the window's controls now. Returns the live control or null.
export function rematch(expected, fresh, id) {
  if (!expected) return null;
  const now = fresh[id - 1];
  if (now && same(expected, now)) return now;
  if (!(expected.label ?? '').trim()) return null; // nothing to recognise it by
  const [ex, ey] = expected.bounds ?? [0, 0];
  const hits = fresh.filter((c) => same(expected, c));
  hits.sort((a, b) => Math.hypot(a.bounds[0] - ex, a.bounds[1] - ey) - Math.hypot(b.bounds[0] - ex, b.bounds[1] - ey));
  return hits[0] ?? null;
}

const OLD_LOOK = "That's from before the user's latest message, and the screen may have changed since (another page, tab or app). Look again first.";

/** Why a screenshot can't be used to point any more, or null if it still can. */
export function shotProblem(shot, turn) {
  if (!shot) return 'Take a screenshot first, then give x, y in its pixels.';
  if (shot.unmapped) return "That screenshot doesn't line up with the window on screen, so its pixels can't be used to point or click. Point with the thing's visible words (text) instead.";
  if (shot.turn !== turn) return `The screenshot: ${OLD_LOOK}`;
  if (shot.used) return 'Something was clicked or opened since that screenshot, so it may be out of date. Take a new screenshot.';
  return null;
}

/** Why a read_window list can't be used for this window any more, or null if it still can. */
export function readProblem(read, windowId, turn) {
  if (!read || read.win !== windowId) return 'Call read_window on this window first, then use its ids.';
  if (read.turn !== turn) return `The read_window list: ${OLD_LOOK}`;
  return null;
}

export const SHOT_REUSE_MS = 30_000, SCREEN_SHOT_REUSE_MS = 10_000;
/** Whether a screenshot from an earlier request may serve this one: mapped, nothing clicked since, and young. A window shot
 *  lives 30 s (the window's bounds are re-checked when a point is mapped); a whole-screen one, with no such check, 10 s. */
export function reusableShot(shot, now, turn) {
  if (!shot || shot.unmapped || shot.used || !Number.isFinite(shot.at)) return false;
  if (shot.turn === turn) return true;
  return now - shot.at <= (shot.win != null ? SHOT_REUSE_MS : SCREEN_SHOT_REUSE_MS);
}

/** A click_at / hover point must lie inside the screenshot (grid for norm1000). Returns a message, or null when it does. */
export function pointBoundsProblem(shot, x, y) {
  const [w, h] = shot?.size ?? [];
  if (!(w && h) || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (x < -2 || y < -2 || x > w + 2 || y > h + 2) return `${Math.round(x)}, ${Math.round(y)} is outside the screenshot (${shot.scale === 'norm1000' ? 'its 0–1000 grid' : `${w}×${h} px`}). Give x, y inside it.`;
  return null;
}

/** The model sometimes answers on a 0–1000 grid although the picture is in pixels. If this turn's draw already aimed at a
 *  point (image pixels) and the click's x, y equal that point rescaled to 0–1000, the click is the grid reading of it:
 *  returns the message to send back with the real pixel point, else null. Only for wide pixel screenshots. */
export function gridMixupProblem(shot, x, y, drawn) {
  const [w, h] = shot?.size ?? [];
  if (!shot || shot.scale === 'norm1000' || !(w > 1000) || !(h > 0) || !drawn?.length) return null;
  if (x > 1000 || y > 1000) return null;
  for (const [dx, dy] of drawn) {
    const gx = (dx * 1000) / w, gy = (dy * 1000) / h;
    const apart = Math.hypot(x - dx, y - dy) > 40; // not just the same place
    if (apart && Math.abs(x - gx) <= 25 && Math.abs(y - gy) <= 25) return `That click (${Math.round(x)}, ${Math.round(y)}) looks like a 0–1000 grid reading, but this screenshot is ${w}×${h} px and your draw earlier pointed at (${Math.round(dx)}, ${Math.round(dy)}) in its pixels. Nothing was clicked. If that is the target, click_at ${Math.round(dx)}, ${Math.round(dy)}; give x, y in the screenshot's pixels, not a 0–1000 grid.`;
  }
  return null;
}
