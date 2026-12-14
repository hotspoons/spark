// Generated from editor/src/compile.js by build.mjs: the Spark Editor's project -> manifest compiler.

// editor/src/project.js
var CLIP_KEYS = ["x", "y", "w", "h", "opacity", "scale", "rotate"];
var AUDIO_KEYS = ["volume"];
var VIDEO_KEYS = [...CLIP_KEYS, "volume"];
var OBJECT_KEYS = ["position", "rotation", "scale", "color", "opacity"];
var CAMERA_KEYS = ["position", "target", "fov"];
var end = (c) => c.start + c.dur;

// editor/src/compile.js
var rad = (deg) => deg.map((d) => +(d * Math.PI / 180).toFixed(5));
var r3 = (v) => +(+v).toFixed(3);
function textStyle(s = {}) {
  const align = { left: "flex-start", center: "center", right: "flex-end" }[s.align || "center"];
  return {
    fontSize: `${s.size || 48}px`,
    fontWeight: String(s.weight || 700),
    color: s.color || "#fff",
    justifyContent: align,
    textAlign: s.align || "center",
    ...s.background ? { background: s.background, borderRadius: "10px", padding: "0 18px" } : {},
    ...s.shadow === false ? { textShadow: "none" } : {},
    ...s.font ? { fontFamily: s.font } : {}
  };
}
function keyTweens(push, target, keys, offset, props, map = (p, v) => v) {
  let prev = 0;
  for (const k of [...keys || []].sort((a, b) => a.t - b.t)) {
    const to = {};
    for (const p of props) if (k[p] !== void 0) to[p] = map(p, k[p]);
    if (Object.keys(to).length) push({ at: r3(offset + prev), do: "tween", target, dur: r3(Math.max(1e-3, k.t - prev)), ease: k.ease || "inOut", to });
    prev = k.t;
  }
}
function fades(push, id, c) {
  const fi = Math.min(c.fadeIn || 0, c.dur), fo = Math.min(c.fadeOut || 0, c.dur - fi);
  if (fi > 0) {
    push({ at: r3(c.start), do: "set", target: id, to: { fade: 0 } });
    push({ at: r3(c.start), do: "tween", target: id, dur: r3(fi), ease: "linear", to: { fade: 1 } });
  }
  if (fo > 0) push({ at: r3(end(c) - fo), do: "tween", target: id, dur: r3(fo), ease: "linear", to: { fade: 0 } });
}
function compile(p, src) {
  const [W, H] = p.size;
  const m = {
    spark: 1,
    title: p.title,
    size: p.size,
    duration: p.duration,
    loop: p.loop,
    background: p.background,
    controls: { ...p.controls },
    assets: {},
    layers: [],
    timeline: []
  };
  const push = (e) => m.timeline.push(e);
  const media = new Map(p.media.map((x) => [x.id, x]));
  const clips = /* @__PURE__ */ new Map(), trackOf = /* @__PURE__ */ new Map();
  for (const t of p.tracks) for (const c of t.clips) clips.set(c.id, c), trackOf.set(c.id, t);
  const sc = p.scene;
  if (sc.objects.length) {
    const nodes = [];
    for (const o of sc.objects) {
      const node = { id: o.id, mesh: o.mesh, color: o.color, position: o.position, rotation: rad(o.rotation), scale: o.scale, opacity: o.opacity };
      if (o.unlit) node.unlit = true;
      const glb = media.get(o.mesh);
      if (glb) {
        node.mesh = "glb_" + o.mesh;
        m.assets[node.mesh] = { src: src(o.mesh), type: "model" };
      }
      const tex = o.map && media.get(o.map);
      if (tex && src(o.map)) {
        node.map = "tex_" + o.id;
        m.assets[node.map] = { src: src(o.map), type: tex.type === "gif" ? "image" : tex.type, animated: tex.type === "gif" || void 0, loop: true, muted: true };
        if (tex.type === "video") push({ at: 0, do: "play", target: node.map });
      }
      nodes.push(node);
      keyTweens(push, "scene." + o.id, o.keys, 0, OBJECT_KEYS, (k, v) => k === "rotation" ? rad(v) : v);
    }
    const cam = sc.camera;
    m.layers.push({ id: "scene", scene: { camera: { position: cam.position, target: cam.target, fov: cam.fov }, light: sc.light, background: sc.background || void 0, nodes } });
    keyTweens(push, "scene.camera", cam.keys, 0, CAMERA_KEYS);
  }
  const until = /* @__PURE__ */ new Map();
  const links = p.links.filter((l) => clips.has(l.from) && clips.has(l.to));
  for (const l of links) {
    const a = clips.get(l.from), b = clips.get(l.to);
    if (l.type !== "cut") until.set(a.id, Math.max(until.get(a.id) ?? end(a), b.start + l.dur));
  }
  const visual = p.tracks.filter((t) => t.type === "visual" && !t.hidden).reverse();
  const audio = p.tracks.filter((t) => t.type === "audio");
  for (const t of [...visual, ...audio]) {
    for (const c of [...t.clips].sort((a, b) => a.start - b.start)) {
      const md = c.kind === "media" ? media.get(c.media) : null;
      if (c.kind === "media" && (!md || !src(c.media))) continue;
      const id = c.id, stop = until.get(id) ?? end(c);
      const sound = { volume: t.volume ?? 1, muted: t.muted || c.muted || void 0 };
      if (t.type === "audio") {
        m.assets[id] = { src: src(c.media), type: "audio", loop: c.loop || void 0, ...sound };
        m.layers.push({ id, asset: id, volume: c.volume ?? 1 });
        push({ at: r3(c.start), do: "play", target: id, from: r3(c.in) });
        push({ at: r3(stop), do: "stop", target: id });
        keyTweens(push, id, c.keys, c.start, AUDIO_KEYS);
        fades(push, id, c);
        continue;
      }
      const L = { id, x: c.x, y: c.y, w: c.w, h: c.h, opacity: c.opacity, scale: c.scale, rotate: c.rotate, visible: false };
      if (c.kind === "text") Object.assign(L, { text: c.text, style: textStyle(c.style) });
      else {
        m.assets[id] = { src: src(c.media), type: md.type === "gif" ? "image" : md.type, animated: md.type === "gif" || void 0, loop: c.loop || void 0, ...md.type === "video" ? sound : {} };
        Object.assign(L, { asset: id, fit: c.fit || "cover" }, md.type === "video" ? { volume: c.volume ?? 1 } : {});
      }
      if (c.space === "world" && sc.objects.length) Object.assign(L, { space: "world", ...c.depth ? { depth: c.depth } : {} });
      m.layers.push(L);
      push({ at: r3(c.start), do: "show", target: id });
      if (stop < p.duration) push({ at: r3(stop), do: "hide", target: id });
      if (md && md.type !== "image") {
        push({ at: r3(c.start), do: "play", target: id, from: r3(c.in) });
        if (stop < p.duration) push({ at: r3(stop), do: "stop", target: id });
      }
      keyTweens(push, id, c.keys, c.start, md?.type === "video" ? VIDEO_KEYS : CLIP_KEYS);
      if (md?.type === "video") fades(push, id, c);
    }
  }
  for (const l of links) {
    if (l.type === "cut") continue;
    const a = clips.get(l.from), b = clips.get(l.to), at = r3(b.start), dur = r3(Math.max(0.05, l.dur));
    if (trackOf.get(a.id).type === "audio") {
      push({ at, do: "set", target: b.id, to: { fade: 0 } });
      push({ at, do: "tween", target: b.id, dur, ease: "linear", to: { fade: 1 } });
      push({ at, do: "tween", target: a.id, dur, ease: "linear", to: { fade: 0 } });
      continue;
    }
    if (l.type === "crossfade") {
      push({ at, do: "set", target: b.id, to: { opacity: 0 } });
      push({ at, do: "tween", target: b.id, dur, to: { opacity: b.opacity } });
      push({ at, do: "tween", target: a.id, dur, to: { opacity: 0 } });
    } else if (l.type === "slide") {
      push({ at, do: "set", target: b.id, to: { x: b.x + W } });
      push({ at, do: "tween", target: b.id, dur, ease: "out", to: { x: b.x } });
      push({ at, do: "tween", target: a.id, dur, ease: "out", to: { x: a.x - W } });
    } else if (l.type === "zoom") {
      push({ at, do: "set", target: b.id, to: { opacity: 0, scale: b.scale * 0.6 } });
      push({ at, do: "tween", target: b.id, dur, ease: "out", to: { opacity: b.opacity, scale: b.scale } });
      push({ at, do: "tween", target: a.id, dur, ease: "in", to: { opacity: 0, scale: a.scale * 1.4 } });
    }
  }
  return m;
}
export {
  compile
};
