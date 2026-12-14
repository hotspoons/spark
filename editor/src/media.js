// Media library: importing files into browser storage, probing what they are (size, duration,
// thumbnail, audio peaks), and handing out object URLs (for the preview) or data URIs (for export).
import { decodeGIF } from "../../src/gif.js";
import { parseGLB } from "../../src/meshes.js";
import * as db from "./db.js";

const urls = new Map(); // media id -> object URL

export function kindOf(file) {
  const t = file.type || "", n = file.name.toLowerCase();
  if (t === "image/gif" || n.endsWith(".gif")) return "gif";
  if (t.startsWith("image/") || /\.(png|jpe?g|webp|avif|svg)$/.test(n)) return "image";
  if (t.startsWith("video/") || /\.(mp4|webm|mov|m4v|ogv)$/.test(n)) return "video";
  if (t.startsWith("audio/") || /\.(mp3|wav|ogg|oga|m4a|flac|opus|aac)$/.test(n)) return "audio";
  if (t === "model/gltf-binary" || n.endsWith(".glb")) return "model";
  return null;
}

const MIME = { gif: "image/gif", image: "image/png", video: "video/mp4", audio: "audio/mpeg", model: "model/gltf-binary" };
const uid = () => "m" + Math.random().toString(36).slice(2, 9);
const once = (el, ev) => new Promise((ok, fail) => { el.addEventListener(ev, ok, { once: true }); el.addEventListener("error", () => fail(new Error(`can't read ${ev}`)), { once: true }); });

function thumbFrom(src, w, h) {
  const c = document.createElement("canvas"), s = Math.min(160 / w, 90 / h);
  c.width = Math.max(1, Math.round(w * s));
  c.height = Math.max(1, Math.round(h * s));
  c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.75);
}

function peaksFrom(buf) {
  const ch = buf.getChannelData(0), n = 200, step = Math.floor(ch.length / n) || 1, peaks = [];
  for (let i = 0; i < n; i++) {
    let m = 0;
    for (let j = i * step; j < (i + 1) * step && j < ch.length; j += 16) m = Math.max(m, Math.abs(ch[j]));
    peaks.push(+m.toFixed(3));
  }
  return peaks;
}
const peaksOf = async (blob) => peaksFrom(await new OfflineAudioContext(1, 44100, 44100).decodeAudioData(await blob.arrayBuffer()));

async function probe(meta, blob, url) {
  if (meta.type === "image") {
    const img = new Image();
    img.src = url;
    await img.decode();
    Object.assign(meta, { width: img.naturalWidth, height: img.naturalHeight, thumb: thumbFrom(img, img.naturalWidth, img.naturalHeight) });
  } else if (meta.type === "gif") {
    const g = decodeGIF(await blob.arrayBuffer()), c = document.createElement("canvas");
    Object.assign(c, { width: g.width, height: g.height });
    c.getContext("2d").putImageData(g.frames[0].image, 0, 0);
    Object.assign(meta, { width: g.width, height: g.height, duration: g.duration / 1000, frames: g.frames.length, thumb: thumbFrom(c, g.width, g.height) });
  } else if (meta.type === "video") {
    const v = Object.assign(document.createElement("video"), { muted: true, preload: "auto", src: url });
    await once(v, "loadeddata");
    v.currentTime = Math.min(1, v.duration / 2);
    await once(v, "seeked");
    Object.assign(meta, { width: v.videoWidth, height: v.videoHeight, duration: v.duration, thumb: thumbFrom(v, v.videoWidth, v.videoHeight) });
    // Its soundtrack, if the browser can decode one: whether it has sound, and peaks for the waveform.
    try {
      Object.assign(meta, { hasAudio: true, peaks: await peaksOf(blob) });
    } catch {
      meta.hasAudio = false;
    }
  } else if (meta.type === "audio") {
    const buf = await new OfflineAudioContext(1, 44100, 44100).decodeAudioData(await blob.arrayBuffer());
    Object.assign(meta, { duration: buf.duration, peaks: peaksFrom(buf) });
  } else if (meta.type === "model") {
    const parts = parseGLB(await blob.arrayBuffer());
    meta.triangles = parts.reduce((n, p) => n + p.data.length / 24, 0);
  }
  return meta;
}

export async function importFile(file) {
  const type = kindOf(file);
  if (!type) throw new Error(`${file.name}: not an image, GIF, video, audio file or GLB model`);
  const meta = { id: uid(), name: file.name, type, mime: file.type || MIME[type], size: file.size };
  const url = URL.createObjectURL(file);
  try {
    await probe(meta, file, url);
  } catch (e) {
    URL.revokeObjectURL(url);
    throw new Error(`${file.name}: ${e.message}`);
  }
  await db.put("media", meta.id, { meta, blob: file });
  urls.set(meta.id, url);
  return meta;
}

// Object URLs for every media item a project uses (after a reload they come back from storage).
export async function ensureUrls(list) {
  const missing = [];
  for (const m of list) {
    if (urls.has(m.id)) continue;
    const rec = await db.get("media", m.id);
    if (rec?.blob) urls.set(m.id, URL.createObjectURL(rec.blob));
    else missing.push(m);
  }
  return missing;
}

export const urlFor = (id) => urls.get(id);

export async function dataUri(id) {
  const rec = await db.get("media", id);
  if (!rec?.blob) throw new Error("media missing from storage");
  return new Promise((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = () => fail(r.error);
    r.readAsDataURL(rec.blob);
  });
}

// Decoded by hand rather than with fetch(), which sandboxed pages may not have.
export function blobFromDataUri(uri, name) {
  const comma = uri.indexOf(","), head = uri.slice(5, comma), bin = atob(uri.slice(comma + 1)), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return new File([out], name, { type: head.split(";")[0] });
}

// Re-registers a media item (with its stored id) from a project file: a Blob, or a data: URI (older files).
export async function restore(meta, data) {
  const file = typeof data === "string" ? blobFromDataUri(data, meta.name) : new File([data], meta.name, { type: meta.mime || data.type });
  await db.put("media", meta.id, { meta, blob: file });
  const old = urls.get(meta.id);
  if (old) URL.revokeObjectURL(old);
  urls.set(meta.id, URL.createObjectURL(file));
}

export async function blobFor(id) {
  return (await db.get("media", id))?.blob || null;
}

// ---------- the shared library: media available to every project (metas here, blobs in "media")
export const listShared = async () => (await Promise.all((await db.keys("library")).map((k) => db.get("library", k)))).filter(Boolean).sort((a, b) => (b.added || 0) - (a.added || 0));
export async function share(meta) {
  if (!(await db.get("media", meta.id))) throw new Error("its file is missing from browser storage");
  await db.put("library", meta.id, { ...meta, added: Date.now() });
}
export const unshare = (id) => db.del("library", id);
export const isShared = async (id) => !!(await db.get("library", id));

export async function forget(id) {
  await db.del("media", id);
  const u = urls.get(id);
  if (u) URL.revokeObjectURL(u);
  urls.delete(id);
}
