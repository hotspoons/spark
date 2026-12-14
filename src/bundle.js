// Loading a whole spark from one source: a URL or a data: URI holding either the manifest JSON
// (data:application/json;base64,… or data:text/plain;base64,…) or a ZIP of the manifest plus its media
// (data:application/zip;base64,…, or a .zip URL). In a zip the manifest is spark.json, manifest.json or a
// *.spark.json (or the only .json file); asset paths in it are relative to the manifest inside the zip.
import { readZip, isZip, inflateRawBrowser } from "./zip.js";
import { loadBinary } from "./assets.js";

const MIME = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", svg: "image/svg+xml",
  mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", m4v: "video/mp4", ogv: "video/ogg",
  mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", oga: "audio/ogg", m4a: "audio/mp4", flac: "audio/flac", opus: "audio/ogg",
  glb: "model/gltf-binary",
};
const TYPE = (mime) => (mime.startsWith("image/") ? "image" : mime.startsWith("video/") ? "video" : mime.startsWith("audio/") ? "audio" : "model");

// "a/./b/../c.png" -> "a/c.png"
function normalize(path) {
  const out = [];
  for (const seg of path.split("/")) {
    if (seg === "..") out.pop();
    else if (seg && seg !== ".") out.push(seg);
  }
  return out.join("/");
}

function findManifest(names) {
  return names.find((n) => /(^|\/)(spark|manifest)\.json$/i.test(n)) || names.find((n) => /\.spark\.json$/i.test(n)) ||
    (names.filter((n) => /\.json$/i.test(n)).length === 1 ? names.find((n) => /\.json$/i.test(n)) : null);
}

export async function unpackZip(bytes) {
  const entries = await readZip(bytes, inflateRawBrowser), files = new Map(entries.map((e) => [normalize(e.name), e.data]));
  const name = findManifest([...files.keys()]);
  if (!name) throw new Error("the zip has no spark.json (or manifest.json) in it");
  const m = JSON.parse(new TextDecoder().decode(files.get(name))), dir = name.includes("/") ? name.slice(0, name.lastIndexOf("/") + 1) : "";
  for (const [id, spec] of Object.entries(m.assets || {})) {
    const s = typeof spec === "string" ? { src: spec } : { ...spec };
    if (!s.src || /^(https?:|data:|blob:|#)/.test(s.src)) continue;
    const path = normalize(dir + s.src), data = files.get(path);
    if (!data) { console.warn(`spark: "${s.src}" isn't in the zip`); continue; }
    const ext = path.split(".").pop().toLowerCase(), mime = MIME[ext] || "application/octet-stream";
    s.src = URL.createObjectURL(new Blob([data], { type: mime }));
    s.type ||= TYPE(mime);
    if (ext === "gif") s.animated = true;
    m.assets[id] = s;
  }
  return m;
}

// Returns the manifest at `src` (JSON or zip, by URL or data: URI).
export async function loadSpark(src) {
  const bytes = new Uint8Array(await loadBinary(src));
  if (isZip(bytes)) return unpackZip(bytes);
  return JSON.parse(new TextDecoder().decode(bytes));
}

// Links. "#spark=" carries base64url JSON; "#sparkz=" carries base64url of deflate-compressed bytes of
// either the JSON or a zip of spark.json + media (so a link can hold a whole spark, media included).
const fromBase64url = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const inflate = async (bytes) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
export async function decodeLink(href) {
  const z = /#sparkz=([\w-]+)/.exec(href), j = /#spark=([\w-]+)/.exec(href);
  if (z) {
    const bytes = await inflate(fromBase64url(z[1]));
    return isZip(bytes) ? unpackZip(bytes) : JSON.parse(new TextDecoder().decode(bytes));
  }
  if (j) return JSON.parse(new TextDecoder().decode(fromBase64url(j[1])));
  throw new Error("no #spark= or #sparkz= in the link");
}

// A manifest as a data: URI for data-spark="…" (standard base64 of UTF-8 JSON).
export function toDataUri(manifest) {
  let s = "";
  for (const b of new TextEncoder().encode(JSON.stringify(manifest))) s += String.fromCharCode(b);
  return "data:application/json;base64," + btoa(s);
}
