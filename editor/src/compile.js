// Turns an editor project into a Spark manifest. `src(mediaId)` gives each media item's URL: object URLs
// for the live preview, data URIs for export.
//
//   tracks   -> layers (bottom track first, so the top track draws on top); the 3-D scene where its track is
//   clips    -> show/hide at their start/end, play/stop (from the trimmed in-point), keyframe tweens
//   fades    -> tweens of the layer's `fade` (sound) and `alpha` (picture) multipliers, or a colour
//               overlay layer for fades to a colour; objects tween their node `alpha` or `color`
//   links    -> transition tweens where the second clip starts (the first is held until it's done)
//   objects  -> scene nodes shown for their time span, with keyframe tweens; the camera likewise
import { CLIP_KEYS, AUDIO_KEYS, VIDEO_KEYS, OBJECT_KEYS, CAMERA_KEYS, SHAPE_EASE, end, objStart, objDur } from "./project.js";

const rad = (deg) => deg.map((d) => +((d * Math.PI) / 180).toFixed(5));
const r3 = (v) => +(+v).toFixed(3);

function textStyle(s = {}) {
  const align = { left: "flex-start", center: "center", right: "flex-end" }[s.align || "center"];
  return {
    fontSize: `${s.size || 48}px`,
    fontWeight: String(s.weight || 700),
    color: s.color || "#fff",
    justifyContent: align,
    textAlign: s.align || "center",
    ...(s.background ? { background: s.background, borderRadius: "10px", padding: "0 18px" } : {}),
    ...(s.shadow === false ? { textShadow: "none" } : {}),
    ...(s.font ? { fontFamily: s.font } : {}),
  };
}

// Tweens from the base values through each keyframe in turn (an implicit key at t=0 holds the base).
function keyTweens(push, target, keys, offset, props, map = (p, v) => v) {
  let prev = 0;
  for (const k of [...(keys || [])].sort((a, b) => a.t - b.t)) {
    const to = {};
    for (const p of props) if (k[p] !== undefined) to[p] = map(p, k[p]);
    if (Object.keys(to).length) push({ at: r3(offset + prev), do: "tween", target, dur: r3(Math.max(0.001, k.t - prev)), ease: k.ease || "inOut", to });
    prev = k.t;
  }
}

// The fade in/out lengths of a clip or object spanning `dur` seconds, kept from overlapping.
function fadeSpan(f, dur) {
  const fi = Math.max(0, Math.min(f.fadeIn || 0, dur)), fo = Math.max(0, Math.min(f.fadeOut || 0, dur - fi));
  return { fi, fo, ei: SHAPE_EASE[f.fadeInShape] || "linear", eo: SHAPE_EASE[f.fadeOutShape] || "linear" };
}

// Fades on a multiplier prop (`fade` for sound, `alpha` for picture), from 0 up and back down to 0.
function fadeProp(push, target, prop, f, start, dur) {
  const { fi, fo, ei, eo } = fadeSpan(f, dur);
  if (fi > 0) {
    push({ at: r3(start), do: "set", target, to: { [prop]: 0 } });
    push({ at: r3(start), do: "tween", target, dur: r3(fi), ease: ei, to: { [prop]: 1 } });
  }
  if (fo > 0) push({ at: r3(start + dur - fo), do: "tween", target, dur: r3(fo), ease: eo, to: { [prop]: 0 } });
}

export function compile(p, src) {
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
    timeline: [],
  };
  const push = (e) => m.timeline.push(e);
  const media = new Map(p.media.map((x) => [x.id, x]));
  const clips = new Map(), trackOf = new Map();
  for (const t of p.tracks) for (const c of t.clips) (clips.set(c.id, c), trackOf.set(c.id, t));

  // ---- 3-D scene: built here, placed among the layers where its track sits (a hidden scene track hides it)
  const sc = p.scene, sceneTrack = p.tracks.find((t) => t.type === "scene");
  let sceneLayer = null;
  if (sc.objects.length && !sceneTrack?.hidden) {
    const nodes = [];
    for (const o of sc.objects) {
      const id = "scene." + o.id, start = objStart(o), dur = objDur(o, p);
      const node = { id: o.id, mesh: o.mesh, color: o.color, position: o.position, rotation: rad(o.rotation), scale: o.scale, opacity: o.opacity };
      if (o.unlit) node.unlit = true;
      if (start > 0.001) node.visible = false;
      const glb = media.get(o.mesh);
      if (glb) {
        node.mesh = "glb_" + o.mesh;
        m.assets[node.mesh] = { src: src(o.mesh), type: "model" };
      }
      const tex = o.map && media.get(o.map);
      if (tex && src(o.map)) {
        node.map = "tex_" + o.id;
        m.assets[node.map] = { src: src(o.map), type: tex.type === "gif" ? "image" : tex.type, animated: tex.type === "gif" || undefined, loop: true, muted: true };
        if (tex.type === "video") push({ at: r3(start), do: "play", target: node.map });
      }
      nodes.push(node);
      // Its time span, then its keyframes (times from its start), then its fades.
      if (start > 0.001) push({ at: r3(start), do: "show", target: id });
      if (start + dur < p.duration - 0.001) push({ at: r3(start + dur), do: "hide", target: id });
      keyTweens(push, id, o.keys, start, OBJECT_KEYS, (k, v) => (k === "rotation" ? rad(v) : v));
      if (o.fadeColor) {
        const { fi, fo, ei, eo } = fadeSpan(o, dur);
        if (fi > 0) (push({ at: r3(start), do: "set", target: id, to: { color: o.fadeColor } }), push({ at: r3(start), do: "tween", target: id, dur: r3(fi), ease: ei, to: { color: o.color } }));
        if (fo > 0) push({ at: r3(start + dur - fo), do: "tween", target: id, dur: r3(fo), ease: eo, to: { color: o.fadeColor } });
      } else fadeProp(push, id, "alpha", o, start, dur);
    }
    const cam = sc.camera;
    sceneLayer = { id: "scene", scene: { camera: { position: cam.position, target: cam.target, fov: cam.fov }, light: sc.light, background: sc.background || undefined, nodes } };
    keyTweens(push, "scene.camera", cam.keys, 0, CAMERA_KEYS);
  }

  // ---- links: when each clip must stay up until (a transition holds the outgoing clip)
  const until = new Map();
  const links = p.links.filter((l) => clips.has(l.from) && clips.has(l.to));
  for (const l of links) {
    const a = clips.get(l.from), b = clips.get(l.to);
    if (l.type !== "cut") until.set(a.id, Math.max(until.get(a.id) ?? end(a), b.start + l.dur));
  }

  // ---- clips
  // Drawing order: the track list bottom-up (the scene track included); audio tracks after.
  const visual = p.tracks.filter((t) => (t.type === "visual" || t.type === "scene") && !t.hidden).reverse();
  const audio = p.tracks.filter((t) => t.type === "audio");
  if (sceneLayer && !visual.some((t) => t.type === "scene")) visual.unshift({ type: "scene", clips: [] }); // (no scene track: beneath)
  for (const t of [...visual, ...audio]) {
    if (t.type === "scene") {
      if (sceneLayer) m.layers.push(sceneLayer);
      continue;
    }
    for (const c of [...t.clips].sort((a, b) => a.start - b.start)) {
      const md = c.kind === "media" ? media.get(c.media) : null;
      if (c.kind === "media" && (!md || !src(c.media))) continue;
      const id = c.id, stop = until.get(id) ?? end(c);
      // Sound: the asset carries the track's level and mutes; the layer carries the clip's level and fades.
      const sound = { volume: t.volume ?? 1, muted: t.muted || c.muted || undefined };
      if (t.type === "audio") {
        m.assets[id] = { src: src(c.media), type: "audio", loop: c.loop || undefined, ...sound };
        m.layers.push({ id, asset: id, volume: c.volume ?? 1 });
        push({ at: r3(c.start), do: "play", target: id, from: r3(c.in) });
        push({ at: r3(stop), do: "stop", target: id });
        keyTweens(push, id, c.keys, c.start, AUDIO_KEYS);
        fadeProp(push, id, "fade", c, c.start, c.dur);
        continue;
      }
      const video = md?.type === "video";
      const L = { id, x: c.x, y: c.y, w: c.w, h: c.h, opacity: c.opacity, scale: c.scale, rotate: c.rotate, visible: false };
      if (c.kind === "text") Object.assign(L, { text: c.text, style: textStyle(c.style) });
      else {
        m.assets[id] = { src: src(c.media), type: md.type === "gif" ? "image" : md.type, animated: md.type === "gif" || undefined, loop: c.loop || undefined, ...(video ? sound : {}) };
        Object.assign(L, { asset: id, fit: c.fit || "cover" }, video ? { volume: c.volume ?? 1 } : {});
      }
      const world = c.space === "world" && sceneLayer ? { space: "world", ...(c.depth ? { depth: c.depth } : {}) } : {};
      Object.assign(L, world);
      m.layers.push(L);
      push({ at: r3(c.start), do: "show", target: id });
      if (stop < p.duration) push({ at: r3(stop), do: "hide", target: id });
      if (md && md.type !== "image") {
        push({ at: r3(c.start), do: "play", target: id, from: r3(c.in) });
        if (stop < p.duration) push({ at: r3(stop), do: "stop", target: id });
      }
      const props = video ? VIDEO_KEYS : CLIP_KEYS;
      keyTweens(push, id, c.keys, c.start, props);
      if (video) fadeProp(push, id, "fade", c, c.start, c.dur); // a video clip's fades fade its sound too
      if (!c.fadeColor) fadeProp(push, id, "alpha", c, c.start, c.dur);
      else {
        // Fade to (or from) a colour: a solid layer over the clip, following its box and keyframed motion.
        const ov = id + "__fade", { fi, fo, ei, eo } = fadeSpan(c, c.dur);
        m.layers.push({ id: ov, text: "", x: c.x, y: c.y, w: c.w, h: c.h, scale: c.scale, rotate: c.rotate, opacity: 0, visible: false,
          style: { background: c.fadeColor, textShadow: "none" }, ...world });
        keyTweens(push, ov, c.keys, c.start, ["x", "y", "w", "h", "scale", "rotate"]);
        if (fi > 0) {
          push({ at: r3(c.start), do: "show", target: ov });
          push({ at: r3(c.start), do: "set", target: ov, to: { opacity: 1 } });
          push({ at: r3(c.start), do: "tween", target: ov, dur: r3(fi), ease: ei, to: { opacity: 0 } });
        }
        if (fo > 0) {
          push({ at: r3(end(c) - fo), do: "show", target: ov });
          push({ at: r3(end(c) - fo), do: "tween", target: ov, dur: r3(fo), ease: eo, to: { opacity: 1 } });
        }
        if (fi > 0 || fo > 0) push({ at: r3(stop), do: "hide", target: ov });
      }
    }
  }

  // ---- transitions, after the clips' own events so they win at the same instant
  const [W] = p.size;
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
