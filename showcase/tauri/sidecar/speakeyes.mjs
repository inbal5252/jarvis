// "Camera when I speak" and "Screen when I speak": a feed that comes on by itself when he starts talking to a Live model and goes off
// `afterMs` after everything is quiet. release() may be called from anywhere, any number of times: when its timer fires it looks again,
// so an old turn ending can't switch the feed off while he is still talking, and a turn that failed or never started can't leave it on.
// A feed he turned on himself is his: manual() hands it over and this never touches it.
export function createSpeakEyes({ enabled, isOn, set, active = () => false, afterMs = 8000, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  let auto = false, timer = null;
  const stop = () => { clearTimer(timer); timer = null; };
  const off = () => { stop(); if (!auto) return; auto = false; if (isOn()) set(false); };
  const arm = () => { stop(); timer = setTimer(() => { timer = null; if (!auto) return; if (active()) arm(); else off(); }, afterMs); timer?.unref?.(); };
  return {
    begin() { stop(); if (!enabled()) return off(); if (!isOn()) { auto = true; set(true); } },
    release() { if (auto) arm(); },
    manual() { stop(); auto = false; },
    off,
    get auto() { return auto; },
  };
}

/** Live takes one picture a second. With the camera and the screen both on they take turns, so neither starves the other: a feed that
 *  has nothing to give (a private window, a camera still starting) gives its turn to the other one. feeds: [{ on(), frame() }]. */
export function takeTurns(feeds) {
  let next = 0;
  return async () => {
    for (let i = 0; i < feeds.length; i++) {
      const at = (next + i) % feeds.length;
      if (!feeds[at].on()) continue;
      const f = await feeds[at].frame();
      if (f) { next = (at + 1) % feeds.length; return f; }
    }
    return null;
  };
}
