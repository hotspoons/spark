// Checks a Spark manifest against what the runtime actually does. Returns { errors, warnings }.
const EASES = ["linear", "in", "out", "inOut", "outBack", "outBounce", "outElastic"];
const DOS = ["set", "tween", "show", "hide", "play", "stop", "cue"];
const PRIMS = ["box", "plane", "sphere"];
const LAYER_PROPS = ["x", "y", "w", "h", "opacity", "scale", "rotate", "visible", "text", "volume", "fade", "alpha"];
const NODE_PROPS = ["mesh", "map", "color", "unlit", "position", "rotation", "scale", "opacity", "alpha", "visible"];
const CAMERA_PROPS = ["position", "target", "fov"];
const EXT = [[/^data:image\/|\.(png|jpe?g|gif|webp|avif|svg)(\?|#|$)/i, "image"], [/^data:video\/|\.(mp4|webm|mov|ogv|m4v)(\?|#|$)/i, "video"],
  [/^data:audio\/|\.(mp3|wav|ogg|oga|m4a|flac|opus)(\?|#|$)/i, "audio"], [/^data:model\/|\.glb(\?|#|$)/i, "model"]];
const guess = (src) => (EXT.find(([re]) => re.test(src || "")) || [, null])[1];
const vec = (v, n = 3) => Array.isArray(v) && v.length === n && v.every((x) => typeof x === "number" && isFinite(x));

export function validate(m) {
  const errors = [], warnings = [], E = (s) => errors.push(s), W = (s) => warnings.push(s);
  if (!m || typeof m !== "object") return { errors: ["the manifest must be a JSON object"], warnings };
  if (m.spark !== undefined && m.spark !== 1) W(`"spark" should be 1`);
  if (m.size && !(vec(m.size, 2) && m.size[0] > 0 && m.size[1] > 0)) E(`"size" must be [width, height] in pixels`);
  if (m.duration !== undefined && !(m.duration > 0)) E(`"duration" must be a positive number of seconds`);
  const [W0, H0] = m.size || [960, 540];

  // assets
  const assets = {};
  for (const [id, spec] of Object.entries(m.assets || {})) {
    const s = typeof spec === "string" ? { src: spec } : spec || {};
    if (!s.src) { E(`asset "${id}" has no src`); continue; }
    const type = s.type || guess(s.src);
    if (!type && !s.src.startsWith("#")) W(`asset "${id}": can't tell its type from "${s.src.slice(0, 60)}"; add "type" (image|video|audio|model)`);
    if (s.type && !["image", "video", "audio", "model"].includes(s.type)) E(`asset "${id}": type must be image, video, audio or model`);
    if (s.src.startsWith("blob:") && !s.type) E(`asset "${id}": blob: URLs need an explicit "type"`);
    assets[id] = { ...s, type: type || "fallback" }; // "#name" sources: typed by their page element at runtime
  }

  // layers and scene nodes
  const targets = new Map(); // target -> kind
  const ids = new Set();
  let scenes = 0;
  const layers = Array.isArray(m.layers) ? m.layers : (E(`"layers" must be an array`), []);
  for (const L of layers) {
    if (!L?.id) { E(`every layer needs an "id"`); continue; }
    if (ids.has(L.id)) E(`duplicate layer id "${L.id}"`);
    ids.add(L.id);
    const kinds = ["asset", "text", "scene"].filter((k) => L[k] !== undefined);
    if (kinds.length !== 1) E(`layer "${L.id}" needs exactly one of asset, text or scene (has ${kinds.join(", ") || "none"})`);
    if (L.asset !== undefined) {
      const a = assets[L.asset];
      if (!a) E(`layer "${L.id}" uses unknown asset "${L.asset}" (fallback elements with data-spark-id count only at runtime; list them in "assets" to be safe)`);
      else if (a.type === "model") E(`layer "${L.id}": GLB models go in a scene node's "mesh", not a layer`);
      targets.set(L.id, a?.type === "audio" ? "audio-layer" : "layer");
    } else if (L.text !== undefined) targets.set(L.id, "layer");
    if (L.scene) {
      scenes++;
      targets.set(L.id, "layer");
      targets.set(`${L.id}.camera`, "camera");
      const sc = L.scene, cam = sc.camera || {};
      if (cam.position && !vec(cam.position)) E(`scene "${L.id}": camera.position must be [x, y, z]`);
      if (cam.target && !vec(cam.target)) E(`scene "${L.id}": camera.target must be [x, y, z]`);
      for (const n of sc.nodes || []) {
        if (!n.id) { E(`scene "${L.id}": every node needs an "id"`); continue; }
        targets.set(`${L.id}.${n.id}`, "node");
        const mesh = n.mesh || "box";
        if (!PRIMS.includes(mesh) && !["model", "fallback"].includes(assets[mesh]?.type)) E(`node "${L.id}.${n.id}": mesh "${mesh}" isn't box/plane/sphere or a model asset id`);
        if (n.map && !["image", "video", "fallback"].includes(assets[n.map]?.type)) E(`node "${L.id}.${n.id}": map "${n.map}" must be an image, GIF or video asset`);
        if (n.rotation && vec(n.rotation) && n.rotation.some((r) => Math.abs(r) > 20)) W(`node "${L.id}.${n.id}": rotation is in radians (${n.rotation.join(", ")} looks like degrees)`);
        if (n.position && !vec(n.position)) E(`node "${L.id}.${n.id}": position must be [x, y, z]`);
      }
    }
    if (L.space === "world" && L.scene) W(`layer "${L.id}": "space" applies to 2-D layers, not scenes`);
    if (L.space && !["overlay", "world"].includes(L.space)) E(`layer "${L.id}": space must be "overlay" or "world"`);
    for (const k of ["x", "y", "w", "h"]) if (L[k] !== undefined && typeof L[k] !== "number") E(`layer "${L.id}": ${k} must be a number (pixels)`);
    if (L.x > W0 || L.y > H0) W(`layer "${L.id}" starts outside the ${W0}×${H0} stage`);
    if (L.style?.font && !/\d+(px|em|rem)/.test(L.style.font)) W(`layer "${L.id}": style.font is a CSS shorthand with a size, like "700 32px system-ui"`);
  }
  if (layers.some((L) => L.space === "world") && !scenes) W(`world-space layers need a scene layer; they act as overlays without one`);

  // timeline
  const played = new Set(), dur = m.duration;
  for (const [i, e] of (m.timeline || []).entries()) {
    const where = `timeline[${i}] (${e?.do} ${e?.target ?? e?.name ?? ""} @ ${e?.at})`;
    if (!e || typeof e !== "object") { E(`timeline[${i}] isn't an object`); continue; }
    if (!(typeof e.at === "number" && e.at >= 0)) E(`${where}: "at" must be seconds ≥ 0`);
    if (!DOS.includes(e.do)) { E(`${where}: "do" must be one of ${DOS.join(", ")}`); continue; }
    if (dur && e.at > dur) W(`${where}: starts after the end (${dur}s)`);
    if (e.do === "cue") { if (!e.name) E(`${where}: cue needs a "name"`); continue; }
    if (e.do === "play" || e.do === "stop") {
      const a = assets[e.target];
      if (!a) E(`${where}: play/stop target an asset id; "${e.target}" isn't one`);
      else if (a.type === "image" && !/gif/i.test(a.src) && !a.animated) W(`${where}: play does nothing for a still image`);
      else if (a.type === "model") E(`${where}: models can't play`);
      if (e.do === "play") played.add(e.target);
      if (e.from !== undefined && !(e.from >= 0)) E(`${where}: "from" must be seconds ≥ 0`);
      continue;
    }
    const kind = targets.get(e.target);
    if (!kind) { E(`${where}: no layer, "layer.node" or "layer.camera" called "${e.target}"`); continue; }
    if (e.do === "set" || e.do === "tween") {
      if (!e.to || typeof e.to !== "object") { E(`${where}: needs "to": { prop: value }`); continue; }
      const allowed = kind === "node" ? NODE_PROPS : kind === "camera" ? CAMERA_PROPS : LAYER_PROPS;
      for (const p of Object.keys(e.to)) if (!allowed.includes(p)) E(`${where}: "${p}" isn't animatable here (${allowed.join(", ")})`);
      if (kind === "node" && e.to.rotation && vec(e.to.rotation) && e.to.rotation.some((r) => Math.abs(r) > 20) && e.do === "set") W(`${where}: rotation is in radians`);
      if (e.do === "tween") {
        if (!(e.dur >= 0)) E(`${where}: tween needs "dur" in seconds`);
        if (e.ease && !EASES.includes(e.ease)) E(`${where}: ease must be one of ${EASES.join(", ")}`);
        if ("text" in e.to) W(`${where}: text can't tween; it switches at the end. Use "set"`);
      }
    }
  }
  for (const [id, a] of Object.entries(assets))
    if (a.type === "video" && !played.has(id) && layers.some((L) => L.asset === id || L.scene?.nodes?.some((n) => n.map === id))) W(`video "${id}" never gets a play event, so it shows its first frame only`);
  for (const [id, a] of Object.entries(assets)) if (a.type === "audio" && !played.has(id)) W(`audio "${id}" never gets a play event, so it is silent`);
  return { errors, warnings };
}
