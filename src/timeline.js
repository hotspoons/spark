// The timeline is pure: given the base state and a time T, it folds every event that has started
// by T into a fresh state. Scrubbing, looping and seeking all come out right for free.

export const EASE = {
  linear: (k) => k,
  in: (k) => k * k * k,
  out: (k) => 1 - (1 - k) ** 3,
  inOut: (k) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2),
  outBack: (k) => 1 + 2.70158 * (k - 1) ** 3 + 1.70158 * (k - 1) ** 2,
  outBounce: (k) => {
    const n = 7.5625, d = 2.75;
    if (k < 1 / d) return n * k * k;
    if (k < 2 / d) return n * (k -= 1.5 / d) * k + 0.75;
    if (k < 2.5 / d) return n * (k -= 2.25 / d) * k + 0.9375;
    return n * (k -= 2.625 / d) * k + 0.984375;
  },
  outElastic: (k) => (k === 0 || k === 1 ? k : 2 ** (-10 * k) * Math.sin(((k * 10 - 0.75) * 2 * Math.PI) / 3) + 1),
};

const copy = (v) => (Array.isArray(v) ? v.slice() : v);

export function lerp(a, b, k) {
  if (a === undefined) return copy(b);
  if (typeof b === "number" && typeof a === "number") return a + (b - a) * k;
  if (Array.isArray(b)) {
    if (typeof a === "number") a = b.map(() => a); // scale: 1 -> [x, y, z]
    return b.map((v, i) => lerp(a[i] ?? v, v, k));
  }
  return k < 1 ? a : b; // strings and booleans switch at the end
}

// events: sorted by `at`. Returns { state, media } where media maps asset id -> start time.
export function evaluate(base, events, T, prep = (v) => v) {
  const state = {};
  for (const k in base) {
    state[k] = {};
    for (const p in base[k]) state[k][p] = copy(base[k][p]);
  }
  const media = {};
  for (const e of events) {
    if (e.at > T) break;
    // play: { at, target, from } starts the media `from` seconds in (a trimmed clip's in-point).
    if (e.do === "play") { media[e.target] = e.at - (+e.from || 0); continue; }
    if (e.do === "stop") { media[e.target] = null; continue; }
    const s = state[e.target];
    if (!s) continue;
    if (e.do === "show") s.visible = true;
    else if (e.do === "hide") s.visible = false;
    else if (e.do === "set") for (const p in e.to) s[p] = copy(prep(e.to[p], p));
    else if (e.do === "tween") {
      const k = (EASE[e.ease] || EASE.inOut)(e.dur > 0 ? Math.min(1, (T - e.at) / e.dur) : 1);
      for (const p in e.to) s[p] = lerp(s[p], prep(e.to[p], p), k);
    }
  }
  return { state, media };
}

export const endOf = (events) => events.reduce((m, e) => Math.max(m, e.at + (e.dur || 0)), 0);
