// Editor operations shared by the panels, menus and keyboard shortcuts.
import { store } from "./store.js";
import * as db from "./db.js";
import * as media from "./media.js";
import { compile } from "./compile.js";
import { toast } from "./foyer/toast.js";
import { confirmChoice } from "./ui/dialogs.js";
import { newProject, newTrack, newClip, newObject, uid, index, end, maxDur, valuesAt, keyPropsFor, objStart, objDur, FADE_SHAPES, OBJECT_KEYS, CAMERA_KEYS, HOME_SHOT } from "./project.js";
import SPARK_JS from "./spark-runtime.gen.js";
import { readZip, writeZip, isZip, inflateRawBrowser } from "../../src/zip.js";

const FRAME = 1 / 30;
const p = () => store.project;
const findTrack = (id) => p().tracks.find((t) => t.id === id);
// A media item by id: from the project, or else from the shared library.
export const mediaById = (id) => p().media.find((m) => m.id === id) || store.shared.find((m) => m.id === id);
export const trackTypeFor = (m) => (m?.type === "audio" ? "audio" : "visual");

// ---------- media
const isZipName = (f) => /\.(zip|spark)$/i.test(f.name) || f.type === "application/zip" || f.type === "application/x-zip-compressed";

// Zips are opened and every supported file inside is imported (a zip holding a Spark project opens it instead).
async function expandZips(files) {
  const out = [];
  for (const f of files) {
    if (!isZipName(f)) { out.push(f); continue; }
    try {
      const entries = await readZip(new Uint8Array(await f.arrayBuffer()), inflateRawBrowser);
      if (entries.some((e) => /(^|\/)project\.json$/.test(e.name))) { await openProjectFile(f); continue; }
      const found = entries.filter((e) => media.kindOf({ name: e.name, type: "" }));
      if (!found.length) toast(`${f.name} has no images, GIFs, video, audio or GLB models in it`, { tone: "warn" });
      for (const e of found) out.push(new File([e.data], e.name.split("/").pop(), { type: "" }));
    } catch (e) {
      toast(`Couldn't read ${f.name}: ${e.message}`, { tone: "error", ttl: 6000 });
    }
  }
  return out;
}

export async function importFiles(files) {
  let n = 0;
  files = await expandZips(files);
  for (const f of files) {
    try {
      const meta = await media.importFile(f);
      store.update((pr) => pr.media.push(meta));
      n++;
    } catch (e) {
      toast(e.message, { tone: "error", ttl: 5000 });
    }
  }
  if (n) toast(`Imported ${n} file${n > 1 ? "s" : ""}`);
  return n;
}

export async function loadSamples() {
  const { SAMPLES } = await import("./samples.gen.js");
  return importFiles(SAMPLES.map(([name, uri]) => media.blobFromDataUri(uri, name)));
}

export function removeMedia(id) {
  const used = p().tracks.some((t) => t.clips.some((c) => c.media === id)) || p().scene.objects.some((o) => o.mesh === id || o.map === id);
  store.update((pr) => {
    pr.media = pr.media.filter((m) => m.id !== id);
    for (const t of pr.tracks) t.clips = t.clips.filter((c) => c.media !== id);
    pr.scene.objects = pr.scene.objects.filter((o) => o.mesh !== id).map((o) => (o.map === id ? { ...o, map: null } : o));
    pr.links = pr.links.filter((l) => index(pr).clips.has(l.from) && index(pr).clips.has(l.to));
  });
  store.fixSelection();
  if (used) toast("Removed the media and the clips that used it");
}

// ---------- tracks and clips
export function addTrack(type) {
  const n = p().tracks.filter((t) => t.type === type).length + 1;
  const t = newTrack(type, `${type === "audio" ? "Audio" : "Video"} ${n}`);
  // New video tracks go on top (they draw over everything); audio tracks at the bottom.
  store.update((pr) => (type === "audio" ? pr.tracks.push(t) : pr.tracks.unshift(t)));
  return t;
}

// Add a clip for media (or text when mediaId is null) to a track at a time, making a track if needed.
export function addClip(mediaId, trackId, time) {
  if (mediaId) useShared(mediaId);
  const m = mediaId ? mediaById(mediaId) : null;
  if (m?.type === "model") return addObject(mediaId);
  const type = trackTypeFor(m);
  let t = trackId && findTrack(trackId);
  if (t && t.type !== type) return toast(`${m ? m.type : "Text"} clips go on ${type} tracks`, { tone: "warn" });
  const c = newClip(p(), m, time ?? store.time);
  store.update((pr) => {
    // Without a track given, use the first track of the right kind with room at that time, else a new one.
    const free = (x) => x.type === type && !x.clips.some((o) => o.start < end(c) - 1e-3 && end(o) > c.start + 1e-3);
    t = t ? pr.tracks.find((x) => x.id === t.id) : pr.tracks.find(free) || null;
    if (!t) {
      const n = pr.tracks.filter((x) => x.type === type).length + 1;
      t = newTrack(type, `${type === "audio" ? "Audio" : "Video"} ${n}`);
      type === "audio" ? pr.tracks.push(t) : pr.tracks.unshift(t);
    }
    t.clips.push(c);
    pr.duration = Math.max(pr.duration, Math.ceil(end(c)));
  });
  store.select({ kind: "clip", id: c.id });
  return c;
}

// ---------- the shared library (media every project can use)
export async function loadShared() {
  store.shared = await media.listShared().catch(() => []);
  await media.ensureUrls(store.shared);
  store.emit("shared");
}

// Put a project's media item in the shared library.
export async function promote(id) {
  const m = p().media.find((x) => x.id === id) || store.shared.find((x) => x.id === id);
  if (!m) return;
  try {
    await media.share(m);
    await loadShared();
    toast(`“${m.name}” is in the shared library for every project`);
  } catch (e) {
    toast(`Couldn't share ${m.name}: ${e.message}`, { tone: "error" });
  }
}

// Take an item out of the shared library. Projects that use it keep it; if none does, its file goes too.
export async function unshare(id) {
  await media.unshare(id);
  await loadShared();
  if (!(await usedIds()).has(id)) await media.forget(id);
}

// Ids of the media every project (saved or open) uses.
async function usedIds() {
  const used = new Set();
  for (const k of await db.keys("projects")) (await db.get("projects", k))?.media.forEach((m) => used.add(m.id));
  for (const t of store.tabs) store.tab(t.id).project.media.forEach((m) => used.add(m.id));
  return used;
}

// Bring a shared item into this project's media (it's the same file, not a copy).
export function useShared(id) {
  if (p().media.some((m) => m.id === id)) return;
  const m = store.shared.find((x) => x.id === id);
  if (!m) return;
  const { added, ...meta } = m;
  store.update((pr) => pr.media.push(meta));
}

// A rendered file (video or audio) into the shared library (and optionally this project).
export async function addToLibrary(blob, name, { toProject = false } = {}) {
  const meta = await media.importFile(new File([blob], name, { type: blob.type }));
  await media.share(meta);
  await loadShared();
  if (toProject) store.update((pr) => pr.media.push(meta));
  return meta;
}

// A 3-D object, from `start` (the playhead by default, or 0 near the start) to the end of the spark.
export function addObject(mesh, name, start) {
  useShared(mesh);
  const m = mediaById(mesh), pr = p();
  const t0 = start ?? (store.time < 0.25 ? 0 : +store.time.toFixed(2));
  const o = newObject(mesh, name || (m ? m.name.replace(/\.glb$/i, "") : mesh[0].toUpperCase() + mesh.slice(1)), t0, Math.max(0.5, pr.duration - t0));
  if (m) o.color = "#ffffff";
  const n = p().scene.objects.length;
  o.position = [((n % 3) - 1) * 1.4, 0, 0];
  store.update((pr) => pr.scene.objects.push(o));
  store.select({ kind: "object", id: o.id });
  return o;
}

export function deleteSelection() {
  const s = store.selection;
  if (!s) return;
  if (s.kind === "camera" && p().scene.camera.keys[s.key]?.fixed) return toast("The camera's start and end keyframes always stay. Change their values, or reset them to the regular shot.", { tone: "warn" });
  store.update((pr) => {
    if (s.kind === "clip" && s.key != null) {
      const c = index(pr).clips.get(s.id);
      c?.keys.splice(s.key, 1);
    } else if (s.kind === "clip") {
      for (const t of pr.tracks) t.clips = t.clips.filter((c) => c.id !== s.id);
      pr.links = pr.links.filter((l) => l.from !== s.id && l.to !== s.id);
    } else if (s.kind === "link") pr.links = pr.links.filter((l) => l.id !== s.id);
    else if (s.kind === "object" && s.key != null) pr.scene.objects.find((o) => o.id === s.id)?.keys.splice(s.key, 1);
    else if (s.kind === "object") pr.scene.objects = pr.scene.objects.filter((o) => o.id !== s.id);
    else if (s.kind === "camera" && s.key != null) pr.scene.camera.keys.splice(s.key, 1);
    else if (s.kind === "track" && pr.tracks.find((x) => x.id === s.id)?.type === "scene") toast("The 3-D scene's track can be hidden or moved, not deleted");
    else if (s.kind === "track") {
      const t = pr.tracks.find((x) => x.id === s.id);
      const gone = new Set(t?.clips.map((c) => c.id));
      pr.tracks = pr.tracks.filter((x) => x.id !== s.id);
      pr.links = pr.links.filter((l) => !gone.has(l.from) && !gone.has(l.to));
    }
  });
  store.select(s.key != null ? { kind: s.kind, id: s.id } : null);
}

// Split the selected clip (or every clip under the playhead on the selected track) at the playhead.
export function splitAtPlayhead() {
  const s = store.selection, T = store.time;
  const { clips, trackOf } = index(p());
  const c = s?.kind === "clip" ? clips.get(s.id) : null;
  if (!c || T <= c.start + 0.05 || T >= end(c) - 0.05) return toast("Select a clip under the playhead to split it", { tone: "warn" });
  const cut = T - c.start, right = JSON.parse(JSON.stringify(c));
  right.id = uid();
  right.start = T;
  right.dur = c.dur - cut;
  right.in = c.in + (c.kind === "media" ? cut : 0);
  right.keys = c.keys.filter((k) => k.t > cut).map((k) => ({ ...k, t: k.t - cut }));
  right.fadeIn = 0; // the left piece keeps the fade-in, the right piece the fade-out
  right.fadeOut = Math.min(c.fadeOut || 0, right.dur);
  store.update((pr) => {
    const t = pr.tracks.find((x) => x.id === trackOf.get(c.id).id), left = t.clips.find((x) => x.id === c.id);
    left.dur = cut;
    left.keys = left.keys.filter((k) => k.t <= cut);
    left.fadeOut = 0;
    left.fadeIn = Math.min(left.fadeIn || 0, cut);
    t.clips.push(right);
    for (const l of pr.links) if (l.from === c.id) l.from = right.id;
  });
  store.select({ kind: "clip", id: right.id });
}

export function duplicateSelection() {
  const s = store.selection;
  if (s?.kind === "object") {
    const o = JSON.parse(JSON.stringify(p().scene.objects.find((x) => x.id === s.id)));
    o.id = uid("o");
    o.name += " copy";
    o.position = [o.position[0] + 0.5, o.position[1], o.position[2]];
    store.update((pr) => pr.scene.objects.push(o));
    return store.select({ kind: "object", id: o.id });
  }
  if (s?.kind !== "clip") return;
  const { clips, trackOf } = index(p());
  const c = JSON.parse(JSON.stringify(clips.get(s.id)));
  c.id = uid();
  c.start = end(clips.get(s.id));
  store.update((pr) => {
    pr.tracks.find((t) => t.id === trackOf.get(s.id).id).clips.push(c);
    pr.duration = Math.max(pr.duration, Math.ceil(end(c)));
  });
  store.select({ kind: "clip", id: c.id });
}

// ---------- copy and paste: a clip or 3-D object with all its settings (fades and their shapes, fade colour,
// level, mute, loop, in-point, layout, keyframes). Pasting works in any open project: the media it uses comes
// along (the same stored file).
let clipboard = null; // { kind: "clip", item, trackId, trackType, media: [meta] } | { kind: "object", item, media }
const clone = (x) => JSON.parse(JSON.stringify(x));
export const copied = () => clipboard && { kind: clipboard.kind, name: clipboard.name };

export function copySelection({ cut = false } = {}) {
  const s = store.selection, pr = p();
  if (s?.kind === "clip" && index(pr).clips.has(s.id)) {
    const { clips, trackOf } = index(pr), c = clips.get(s.id), t = trackOf.get(s.id), m = c.media && mediaById(c.media);
    clipboard = { kind: "clip", item: clone(c), trackId: t.id, trackType: t.type, media: m ? [clone(m)] : [], name: c.kind === "text" ? `“${c.text.slice(0, 24)}”` : m?.name || "clip" };
  } else if (s?.kind === "object" && pr.scene.objects.some((o) => o.id === s.id)) {
    const o = pr.scene.objects.find((x) => x.id === s.id);
    clipboard = { kind: "object", item: clone(o), media: [o.mesh, o.map].map(mediaById).filter(Boolean).map(clone), name: o.name };
  } else return toast("Select a clip or 3-D object to copy it", { tone: "warn" });
  if (cut) {
    store.select({ kind: s.kind, id: s.id }); // (the whole thing, not a selected keyframe)
    deleteSelection();
  }
  toast(`${cut ? "Cut" : "Copied"} ${clipboard.name}: ${navigator.platform?.startsWith("Mac") ? "⌘" : "Ctrl+"}V pastes it at the playhead`);
  return true;
}

// Paste at `at` (the playhead by default). A clip goes on `trackId` if given, else the selected track (or the
// selected clip's track) when it's the right kind and has room, else the track it came from, else the first
// track with room, else a new track.
export async function paste(at = store.time, trackId = null) {
  if (!clipboard) return toast("Nothing copied yet: select a clip or 3-D object and copy it first", { tone: "warn" });
  const cb = clipboard, t0 = Math.max(0, +at.toFixed(3));
  await media.ensureUrls(cb.media);
  let made;
  store.update((pr) => {
    for (const m of cb.media) if (!pr.media.some((x) => x.id === m.id)) pr.media.push(clone(m));
    if (cb.kind === "object") {
      made = { ...clone(cb.item), id: uid("o"), start: t0 };
      pr.scene.objects.push(made);
      pr.duration = Math.max(pr.duration, Math.ceil(t0 + (made.dur ?? 0)));
      return;
    }
    made = { ...clone(cb.item), id: uid(), start: t0 };
    const sel = store.selection, { trackOf } = index(pr);
    const fits = (x) => x && x.type === cb.trackType;
    const room = (x) => fits(x) && !x.clips.some((o) => o.start < end(made) - 1e-3 && end(o) > made.start + 1e-3);
    const byId = (id) => pr.tracks.find((x) => x.id === id);
    const picked = trackId ? byId(trackId) : sel?.kind === "track" ? byId(sel.id) : sel?.kind === "clip" ? trackOf.get(sel.id) : null;
    let t = trackId && fits(picked) ? picked : [picked, byId(cb.trackId)].find(room) || pr.tracks.find(room);
    if (!t) {
      const n = pr.tracks.filter((x) => x.type === cb.trackType).length + 1;
      t = newTrack(cb.trackType, `${cb.trackType === "audio" ? "Audio" : "Video"} ${n}`);
      cb.trackType === "audio" ? pr.tracks.push(t) : pr.tracks.unshift(t);
    }
    t.clips.push(made);
    pr.duration = Math.max(pr.duration, Math.ceil(end(made)));
  });
  store.select({ kind: cb.kind, id: made.id });
  return made;
}

// ---------- links (transitions)
export function link(fromId, toId) {
  if (fromId === toId) return;
  const { clips, trackOf } = index(p());
  const a = clips.get(fromId), b = clips.get(toId);
  if (!a || !b) return;
  if (trackOf.get(fromId).type !== trackOf.get(toId).type) return toast("Transitions link clips of the same kind (visual to visual, audio to audio)", { tone: "warn" });
  const [from, to] = a.start <= b.start ? [a, b] : [b, a];
  const existing = p().links.find((l) => l.from === from.id && l.to === to.id);
  if (existing) return store.select({ kind: "link", id: existing.id });
  const l = { id: uid("l"), from: from.id, to: to.id, type: trackOf.get(fromId).type === "audio" ? "crossfade" : "crossfade", dur: 1 };
  store.update((pr) => pr.links.push(l));
  store.select({ kind: "link", id: l.id });
  toast("Linked. Pick the transition in the inspector");
}

// ---------- keyframes
const propsFor = (kind, track, clip) => (kind === "camera" ? CAMERA_KEYS : kind === "object" ? OBJECT_KEYS : keyPropsFor(clip, track, clip && mediaById(clip.media)));

// Adds (or updates) a keyframe at the playhead holding the selection's current values.
export function addKeyframe() {
  const s = store.selection, T = store.time;
  if (!s || !["clip", "object", "camera"].includes(s.kind)) return toast("Select a clip, 3-D object or the camera first", { tone: "warn" });
  const pr = p(), { clips, trackOf } = index(pr);
  const ent = s.kind === "clip" ? clips.get(s.id) : s.kind === "object" ? pr.scene.objects.find((o) => o.id === s.id) : pr.scene.camera;
  const props = propsFor(s.kind, trackOf.get(s.id), s.kind === "clip" ? ent : null);
  // Clip and object keyframes count from their start; the camera's from the start of the spark.
  const from = s.kind === "clip" ? ent.start : s.kind === "object" ? objStart(ent) : 0, span = s.kind === "clip" ? ent.dur : s.kind === "object" ? objDur(ent, pr) : pr.duration;
  const t = +(T - from).toFixed(3);
  if (t < 0 || t > span) return toast(`Move the playhead inside the ${s.kind === "clip" ? "clip" : "object's time span"} to key it`, { tone: "warn" });
  const vals = valuesAt(ent, ent.keys, t, props);
  let at = ent.keys.findIndex((k) => Math.abs(k.t - t) < 1 / 60); // (at the camera's start or end, that fixed key)
  store.update((d) => {
    const e = s.kind === "clip" ? index(d).clips.get(s.id) : s.kind === "object" ? d.scene.objects.find((o) => o.id === s.id) : d.scene.camera;
    const key = { t, ease: "inOut", ...JSON.parse(JSON.stringify(vals)) };
    if (at >= 0) e.keys[at] = { ...e.keys[at], ...key, t: e.keys[at].fixed ? e.keys[at].t : t };
    else e.keys.push(key);
    e.keys.sort((a, b) => a.t - b.t);
    at = e.keys.findIndex((k) => k.t === t);
  });
  store.select({ ...s, key: at });
}

// The camera's moves: back to just its fixed start and end keyframes, and a keyframe back to the regular shot.
export function clearCameraMoves() {
  store.update((pr) => (pr.scene.camera.keys = pr.scene.camera.keys.filter((k) => k.fixed)));
  store.select({ kind: "camera", id: "camera" });
}
export function resetCameraKey(i) {
  store.update((pr) => Object.assign(pr.scene.camera.keys[i], JSON.parse(JSON.stringify(HOME_SHOT))));
}

// ---------- the segment: mark its start or finish at the playhead (the other end stays, or defaults to the
// spark's start / end).
export function markSegment(which) {
  const r = store.range || { start: 0, end: p().duration }, t = store.time;
  if (which === "start") store.setRange({ ...r, start: t, end: r.end > t ? r.end : p().duration });
  else store.setRange({ ...r, end: t, start: r.start < t ? r.start : 0 });
  if (!store.range) toast("A segment needs some length: move the playhead first", { tone: "warn" });
}

// ---------- nudging and timing
export function nudge(dir, big) {
  const s = store.selection;
  if (s?.kind !== "clip") return;
  const step = (big ? 1 : FRAME) * dir;
  store.update((pr) => {
    const c = index(pr).clips.get(s.id);
    c.start = Math.max(0, +(c.start + step).toFixed(3));
  });
}

export function fitDuration() {
  const pr = p();
  const last = Math.max(1, ...pr.tracks.flatMap((t) => t.clips.map(end)), ...pr.scene.objects.filter((o) => o.dur != null).map((o) => objStart(o) + o.dur), ...pr.scene.camera.keys.filter((k) => !k.fixed).map((k) => k.t + 0.1)); // (camera moves end before its fixed end key)
  store.update((d) => (d.duration = +last.toFixed(2)));
}

export { maxDur };

// ---------- fades (clips and objects): presets for menus; the timeline's corner handles do the rest
const entityOf = (pr, sel) => (sel.kind === "clip" ? index(pr).clips.get(sel.id) : pr.scene.objects.find((o) => o.id === sel.id));
export function setFade(sel, patch) {
  store.update((pr) => {
    const e = entityOf(pr, sel);
    if (!e) return;
    const span = sel.kind === "clip" ? e.dur : objDur(e, pr);
    Object.assign(e, patch);
    e.fadeIn = Math.max(0, Math.min(e.fadeIn || 0, span));
    e.fadeOut = Math.max(0, Math.min(e.fadeOut || 0, span - e.fadeIn));
  });
}
export const nextShape = (s) => FADE_SHAPES[(FADE_SHAPES.indexOf(s || "linear") + 1) % FADE_SHAPES.length];

// ---------- projects and tabs
const isEmpty = (pr) => !pr.media.length && !pr.scene.objects.length && pr.tracks.every((t) => !t.clips.length);

export async function newProjectAction() {
  await store.save();
  store.openTab(newProject());
  await store.save();
}

// Open a project in a tab: over the active tab if that's an untouched empty project, else in a new one.
async function openInTab(pr) {
  const missing = await media.ensureUrls(pr.media);
  await store.save();
  if (isEmpty(store.project) && !store.past.length && !store.tabs.some((t) => t.id === pr.id)) {
    const old = store.project.id;
    store.load(pr);
    if (old !== pr.id) await db.del("projects", old).catch(() => {}); // (the placeholder was never used)
  } else store.openTab(pr);
  await store.save();
  if (missing.length) toast(`${missing.length} media file(s) are missing from this browser's storage`, { tone: "warn", ttl: 6000 });
}

export async function openProject(id) {
  if (store.tabs.some((t) => t.id === id)) return store.activate(id);
  const pr = await db.get("projects", id);
  if (!pr) return toast("That project is gone", { tone: "error" });
  await openInTab(pr);
}

// Close a project's tab. Everything autosaves to browser storage, so this only asks first when closing would
// lose work: no browser storage here, or the last save failed. It can then save a project file first.
export async function closeProject(id) {
  const t = store.tab(id);
  if (!t) return;
  if (id === store.activeId && !store.saved) await store.save();
  const atRisk = !db.persistent || (id === store.activeId ? store.saveError : t.saveError);
  if (atRisk && !isEmpty(t.project)) {
    const choice = await confirmChoice({
      title: `Close “${t.project.title}”?`,
      message: db.persistent ? `Saving it to browser storage failed (${t.saveError || store.saveError}). Closing now loses your changes.` : "This browser isn't keeping projects (storage is unavailable here), so closing loses it. Save a project file first to keep it.",
      confirmLabel: "Close without saving", altLabel: "Save project file", tone: "danger",
    });
    if (choice === "cancel") return;
    if (choice === "alt") {
      if (id !== store.activeId) store.activate(id);
      await saveProjectFile();
    }
  }
  await store.closeTab(id);
  if (isEmpty(t.project) && t.project.autoTitle) await db.del("projects", id).catch(() => {}); // (nothing in it to keep)
}

export const hasUnsavedWork = () => !db.persistent && store.tabs.some((t) => !isEmpty(store.tab(t.id).project));

export async function listProjects() {
  const ids = await db.keys("projects");
  const out = [];
  for (const id of ids) {
    const pr = await db.get("projects", id);
    if (pr) out.push({ id, title: pr.title, modified: pr.modified, clips: pr.tracks.reduce((n, t) => n + t.clips.length, 0), media: pr.media.length });
  }
  return out.sort((a, b) => b.modified - a.modified);
}

export async function deleteProject(id) {
  if (store.tabs.some((t) => t.id === id)) await store.closeTab(id);
  const pr = await db.get("projects", id);
  await db.del("projects", id);
  // Forget media no other project uses.
  const keep = await usedIds();
  for (const m of pr?.media || []) if (!keep.has(m.id) && !(await media.isShared(m.id))) await media.forget(m.id); // (shared media stays)
}

// Start-up: reopen the tabs that were open (else the last project), and load the shared library.
export async function restoreLast() {
  await db.ready();
  await loadShared();
  const placeholder = store.activeId;
  const ids = (await db.get("meta", "open")) || [await db.get("meta", "last")].filter(Boolean);
  const last = await db.get("meta", "last");
  let opened = 0;
  for (const id of ids) {
    const pr = id && (await db.get("projects", id));
    if (!pr) continue;
    await media.ensureUrls(pr.media);
    store.openTab(pr, { remember: false });
    opened++;
  }
  if (opened) {
    store.tabs = store.tabs.filter((t) => t.id !== placeholder);
    store.activate(ids.includes(last) && store.tabs.some((t) => t.id === last) ? last : store.tabs[0].id, { stash: false });
  }
  store.restored = true;
  store.rememberTabs();
  await store.save();
}

// ---------- files and export
function download(name, data, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name;
  document.body.append(a);
  a.click();
  setTimeout(() => (URL.revokeObjectURL(a.href), a.remove()), 1000);
}
const slug = () => (p().title || "spark").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "spark";

async function inlineUris() {
  const uris = {};
  for (const m of p().media) uris[m.id] = await media.dataUri(m.id);
  return uris;
}

export async function exportManifest() {
  const uris = await inlineUris();
  download(`${slug()}.spark.json`, JSON.stringify(compile(p(), (id) => uris[id]), null, 1), "application/json");
}

export async function exportHtml() {
  const uris = await inlineUris(), manifest = compile(p(), (id) => uris[id]);
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(p().title)}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0912;font:14px system-ui,sans-serif;color:#ddd}figure{margin:0;width:min(96vw,${p().size[0]}px)}</style>
</head><body>
<figure data-spark>
<p>${esc(p().title)}: this page needs JavaScript to play.</p>
<script type="application/spark+json">${JSON.stringify(manifest).replace(/</g, "\\u003c")}</script>
</figure>
<script>${SPARK_JS.replace(/<\/script/gi, "<\\/script")}</script>
</body></html>`;
  download(`${slug()}.html`, html, "text/html");
  toast("Exported a self-contained HTML page");
}

// A project file is a .spark bundle: a zip holding project.json and media/<id>/<name> for each media item.
export const PROJECT_EXT = ".spark";

// A spark bundle: a zip of spark.json (the compiled manifest) and media/<file> for every file it uses.
// It plays wherever a spark can be fetched: data-spark="bundle.zip", or the viewer's ?url=.
export async function bundleBytes() {
  const pr = p(), names = {}, files = [];
  for (const m of pr.media) {
    const blob = await media.blobFor(m.id);
    if (!blob) continue;
    names[m.id] = `media/${m.id}-${m.name.replace(/[^\w.-]+/g, "_")}`;
    files.push({ name: names[m.id], data: new Uint8Array(await blob.arrayBuffer()) });
  }
  const manifest = compile(pr, (id) => names[id]);
  return writeZip([{ name: "spark.json", data: new TextEncoder().encode(JSON.stringify(manifest)) }, ...files]);
}

export async function exportBundle() {
  download(`${slug()}.zip`, await bundleBytes(), "application/zip");
  toast("Exported a spark bundle: host it and open it in the viewer with ?url=…");
}

// The viewer next to this editor (…/spark/view/), or the public one when the editor runs from a file.
export function viewerBase() {
  return /\/editor\/?/.test(location.pathname) && location.protocol.startsWith("http") ? new URL("../view/", location.href.split(/[?#]/)[0]).href : "https://hotspoons.github.io/spark/view/";
}

// A link that carries the whole spark: deflate-compressed bundle, base64url, after #sparkz=.
export async function shareLink() {
  const zip = await bundleBytes();
  const packed = new Uint8Array(await new Response(new Blob([zip]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
  let s = "";
  for (let i = 0; i < packed.length; i += 0x8000) s += String.fromCharCode(...packed.subarray(i, i + 0x8000));
  const b64 = btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return { url: `${viewerBase()}#sparkz=${b64}`, zipBytes: zip.length };
}

export async function saveProjectFile() {
  const enc = new TextEncoder(), files = [{ name: "project.json", data: enc.encode(JSON.stringify(p(), null, 1)) }];
  for (const m of p().media) {
    const blob = await media.blobFor(m.id);
    if (blob) files.push({ name: `media/${m.id}/${m.name}`, data: new Uint8Array(await blob.arrayBuffer()) });
  }
  download(slug() + PROJECT_EXT, writeZip(files), "application/zip");
  toast(`Saved ${slug()}${PROJECT_EXT} (project and media in one file)`);
}

// Opens a .spark bundle, or an older .spark-project.json (media inlined as data: URIs).
export async function openProjectFile(file) {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let data, blobs = {};
    if (isZip(bytes)) {
      const entries = await readZip(bytes, inflateRawBrowser), pj = entries.find((e) => e.name === "project.json" || e.name.endsWith("/project.json"));
      if (!pj) throw new Error("no project.json inside");
      data = JSON.parse(new TextDecoder().decode(pj.data));
      for (const e of entries) {
        const m = /^(?:.*\/)?media\/([^/]+)\//.exec(e.name);
        if (m) blobs[m[1]] = new Blob([e.data]);
      }
    } else data = JSON.parse(new TextDecoder().decode(bytes));
    if (data.format !== "spark-editor/1") throw new Error("not a Spark Editor project");
    for (const m of data.media) {
      const src = blobs[m.id] || data.mediaData?.[m.id];
      if (src) await media.restore(m, src);
    }
    delete data.mediaData;
    await openInTab(data);
    toast(`Opened “${data.title}”`);
  } catch (e) {
    toast(`Couldn't open ${file.name}: ${e.message}`, { tone: "error", ttl: 6000 });
  }
}
