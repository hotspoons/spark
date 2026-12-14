// Which optional controls a spark gets. Each layer overrides the one before it:
//   built-in defaults  <  page defaults  <  the spark's manifest  <  the embed's data-spark-controls
// Page defaults: window.SPARK_DEFAULTS = { controls: {...} } or <meta name="spark-controls" content="fullscreen volume">.
// Lists are space or comma separated names; a leading "-" turns one off ("navigate -volume").
// Objects take options: { navigate: { speed: 3, turn: 2, layer: "world" } }.

export const DEFAULTS = { navigate: false, fullscreen: false, volume: false };

function parse(v) {
  if (!v) return {};
  if (typeof v === "object" && !Array.isArray(v)) return v;
  const out = {};
  for (const name of Array.isArray(v) ? v : String(v).split(/[\s,]+/)) {
    if (!name) continue;
    out[name.replace(/^-/, "")] = !name.startsWith("-");
  }
  return out;
}

export function resolveControls(manifest, host) {
  const meta = document.querySelector('meta[name="spark-controls"]')?.content;
  return Object.assign(
    {},
    DEFAULTS,
    parse(meta),
    parse(window.SPARK_DEFAULTS?.controls),
    parse(manifest.controls),
    parse(host.getAttribute?.("data-spark-controls")),
  );
}
