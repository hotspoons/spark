// The editor's project model (what gets saved), with constructors for each kind of thing in it.
//
// project
//   size [w, h], duration, background, loop, controls { fullscreen, volume, navigate }
//   media:  [{ id, name, type: image|gif|video|audio|model, duration?, width?, height?, thumb?, peaks? }]
//   tracks: [{ id, name, type: visual|audio|scene, volume, muted, hidden, clips: [clip] }]   (top track draws on top;
//            exactly one `scene` track places the 3-D scene in that order: drag it above a video to draw over it)
//   clip:   { id, kind: media|text, media?, text?, start, dur, in, loop,
//             x, y, w, h, opacity, scale, rotate, fit, space, depth, style,
//             fadeIn, fadeOut, fadeInShape, fadeOutShape, fadeColor (null = to transparent, or a colour),
//             volume, muted (sound: audio clips and video clips), keys: [{ t, ease, ...props }] }
//   links:  [{ id, from: clipId, to: clipId, type: crossfade|slide|zoom|cut, dur }]
//   scene:  { light, background, camera { position, target, fov, keys }, objects: [object] }
//           (camera keys always start with a fixed "start" key at 0 and end with a fixed "end" key at the
//            duration: { t, fixed: "start" | "end", ease, position, target, fov }; its base values mirror the start)
//   object: { id, name, mesh: box|sphere|plane|<media id of a GLB>, map?, color, unlit, start, dur,
//             fadeIn, fadeOut, fadeInShape, fadeOutShape, fadeColor,
//             position, rotation (degrees), scale, opacity, keys: [{ t (from start), ease, ...props }] }
//
// Fades (the corner handles on the timeline, as in Foyer Studio): audio fades the sound; visual clips and
// objects fade to transparent, or to fadeColor; a video clip with sound fades both.

export const uid = (p = "c") => p + Math.random().toString(36).slice(2, 9);

export const CLIP_KEYS = ["x", "y", "w", "h", "opacity", "scale", "rotate"];
export const AUDIO_KEYS = ["volume"];
export const VIDEO_KEYS = [...CLIP_KEYS, "volume"];
export const OBJECT_KEYS = ["position", "rotation", "scale", "color", "opacity"];
export const CAMERA_KEYS = ["position", "target", "fov"];
export const TRANSITIONS = ["crossfade", "slide", "zoom", "cut"];
export const EASES = ["linear", "in", "out", "inOut", "outBack", "outBounce", "outElastic"];
export const PRIMITIVES = ["box", "sphere", "plane"];
// Fade curve shapes (Alt+drag a fade handle cycles them) and the easing each compiles to.
export const FADE_SHAPES = ["linear", "fast", "slow", "smooth"];
export const SHAPE_EASE = { linear: "linear", fast: "out", slow: "in", smooth: "inOut" };
// The regular shot: where the camera starts and ends unless keyed elsewhere.
export const HOME_SHOT = { position: [0, 0.3, 4], target: [0, 0, 0], fov: 50 };
export const FADES = { fadeIn: 0, fadeOut: 0, fadeInShape: "linear", fadeOutShape: "linear", fadeColor: null };

export function newProject(title = "Untitled spark") {
  return {
    format: "spark-editor/1",
    id: uid("p"),
    title,
    size: [960, 540],
    duration: 10,
    background: "#000000",
    loop: true,
    controls: { fullscreen: true, volume: true, navigate: false },
    media: [],
    tracks: [newTrack("visual", "Video 1"), newSceneTrack(), newTrack("audio", "Audio 1")],
    links: [],
    scene: { light: [0.4, 0.8, 1], background: null, camera: newCamera(), objects: [] },
    created: Date.now(),
    modified: Date.now(),
  };
}

const pickCam = (v) => JSON.parse(JSON.stringify({ position: v.position, target: v.target, fov: v.fov }));
export const newCamera = () => ({ ...pickCam(HOME_SHOT), keys: [{ t: 0, fixed: "start", ease: "inOut", ...pickCam(HOME_SHOT) }, { t: 10, fixed: "end", ease: "inOut", ...pickCam(HOME_SHOT) }] });

// The camera's fixed start and end keyframes: present, at 0 and at the duration (the end follows the length),
// with keyed moves only in between. Base values mirror the start key. Older projects get a start key from
// their base values and an end key holding wherever the camera was at the end.
export function fixCamera(p) {
  p.scene ||= { light: [0.4, 0.8, 1], background: null, objects: [] };
  p.scene.objects ||= [];
  p.scene.camera ||= { ...pickCam(HOME_SHOT), keys: [] };
  const cam = p.scene.camera, D = p.duration, keys = cam.keys || [];
  const start = keys.find((k) => k.fixed === "start"), end = keys.find((k) => k.fixed === "end");
  const mid = keys.filter((k) => !k.fixed && k.t > 0.001 && k.t < D - 0.001);
  const s0 = start || { t: 0, fixed: "start", ease: "inOut", ...pickCam({ ...HOME_SHOT, ...cam }) };
  s0.t = 0;
  const e0 = end || { fixed: "end", ease: "inOut", ...pickCam(valuesAt(s0, keys.filter((k) => !k.fixed), D, CAMERA_KEYS)) };
  e0.t = D;
  cam.keys = [s0, ...mid, e0];
  Object.assign(cam, pickCam(s0));
  return p;
}

export const newTrack = (type, name) => ({ id: uid("t"), name, type, volume: 1, muted: false, hidden: false, clips: [] });
export const newSceneTrack = () => ({ id: "scene", name: "3-D scene", type: "scene", hidden: false, clips: [] });

// Bring an older project up to date: one scene track, under the bottom video track (where the scene used to
// be drawn), so it looks the same as before.
export function normalize(p) {
  const scenes = p.tracks.filter((t) => t.type === "scene");
  if (scenes.length > 1) p.tracks = p.tracks.filter((t) => t.type !== "scene" || t === scenes[0]);
  if (!scenes.length) {
    const lastVisual = p.tracks.map((t) => t.type).lastIndexOf("visual");
    p.tracks.splice(lastVisual + 1, 0, newSceneTrack());
  }
  for (const t of p.tracks) t.clips ||= [];
  fixCamera(p);
  return p;
}

// Which props a clip's keyframes hold: audio clips their level, video clips their layout and level.
export const keyPropsFor = (clip, track, media) => (track?.type === "audio" ? AUDIO_KEYS : media?.type === "video" ? VIDEO_KEYS : CLIP_KEYS);
// Whether a clip makes sound (video without a detected audio track doesn't).
export const hasSound = (clip, track, media) => track?.type === "audio" || (media?.type === "video" && media.hasAudio !== false);

// A clip for a media item (or text) dropped at `start` seconds, fitted inside the stage.
export function newClip(project, media, start) {
  const [W, H] = project.size;
  const base = { id: uid(), start: Math.max(0, start), in: 0, loop: false, opacity: 1, scale: 1, rotate: 0, keys: [], ...FADES };
  if (!media) {
    return { ...base, kind: "text", text: "Your text", dur: 3, x: W * 0.1, y: H * 0.4, w: W * 0.8, h: H * 0.2, fit: "contain", space: "overlay",
      style: { size: 56, color: "#ffffff", weight: 800, align: "center", background: "", shadow: true } };
  }
  const sound = { volume: 1, muted: false };
  if (media.type === "audio") return { ...base, kind: "media", media: media.id, dur: media.duration || 5, ...sound };
  const intrinsic = media.type === "video" || media.type === "gif" ? media.duration : 0;
  let w = media.width || W, h = media.height || H;
  const s = Math.min(W / w, H / h, 1);
  w = Math.round(w * s);
  h = Math.round(h * s);
  return { ...base, kind: "media", media: media.id, dur: intrinsic || 5, loop: media.type === "gif", x: Math.round((W - w) / 2), y: Math.round((H - h) / 2), w, h, fit: "cover", space: "overlay", ...sound };
}

export function newObject(mesh, name, start = 0, dur = 10) {
  return { id: uid("o"), name: name || mesh, mesh, map: null, color: "#ffb347", unlit: false, start, dur, ...FADES,
    position: [0, 0, 0], rotation: [0, 0, 0], scale: 1, opacity: 1, keys: [] };
}

// An object's time span (older projects have none: the whole spark).
export const objStart = (o) => o.start || 0;
export const objDur = (o, project) => o.dur ?? Math.max(0.1, project.duration - objStart(o));

export const end = (c) => c.start + c.dur;

// The longest a clip may run: its media's length minus the in-point, unless it loops (or is a still/text).
export function maxDur(clip, media) {
  if (clip.kind !== "media" || clip.loop || !media?.duration) return Infinity;
  return Math.max(0.05, media.duration - clip.in);
}

// Where every clip lives, for lookups by id.
export function index(project) {
  const clips = new Map(), trackOf = new Map();
  for (const t of project.tracks) for (const c of t.clips) (clips.set(c.id, c), trackOf.set(c.id, t));
  return { clips, trackOf, media: new Map(project.media.map((m) => [m.id, m])) };
}

// Values a clip/object/camera has at absolute time `t`, from its base values and keyframes (inOut-eased
// segments, as the compiled timeline plays them closely enough for editing).
export function valuesAt(base, keys, t, props) {
  const out = {};
  for (const p of props) out[p] = base[p];
  let prev = { t: 0, ...out };
  for (const k of [...keys].sort((a, b) => a.t - b.t)) {
    if (t >= k.t) { for (const p of props) if (k[p] !== undefined) out[p] = k[p]; prev = { ...out, t: k.t }; continue; }
    const f = k.t > prev.t ? (t - prev.t) / (k.t - prev.t) : 1;
    for (const p of props) if (k[p] !== undefined) out[p] = mix(prev[p], k[p], f);
    break;
  }
  return out;
}

const mix = (a, b, f) =>
  typeof a === "number" && typeof b === "number" ? a + (b - a) * f : Array.isArray(a) && Array.isArray(b) ? a.map((v, i) => mix(v, b[i], f)) : f < 1 ? a : b;
