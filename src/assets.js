// Assets: every piece of media a spark uses. A source of "#name" points at a fallback element in the
// page (an <img>, <video>, <audio> or <a> marked data-spark-id="name"), so the media a visitor sees
// without the library is the very media the player uses. Anything else is a URL or a data: URI.
import { parseGLB } from "./meshes.js";
import { decodeGIF, frameAt } from "./gif.js";

const EXT = [
  [/^data:image\/|\.(png|jpe?g|gif|webp|avif|svg)(\?|#|$)/i, "image"],
  [/^data:video\/|\.(mp4|webm|mov|ogv|m4v)(\?|#|$)/i, "video"],
  [/^data:audio\/|\.(mp3|wav|ogg|oga|m4a|flac|opus)(\?|#|$)/i, "audio"],
  [/^data:model\/|\.(glb)(\?|#|$)/i, "model"],
];
export const guessType = (src) => (EXT.find(([re]) => re.test(src)) || [, null])[1];

// Decoded GIFs and parsed models are kept per source, so rebuilding a player doesn't redo the work.
const decoded = new Map();
const once = (key, make) => (decoded.has(key) ? decoded.get(key) : (decoded.set(key, make()), decoded.get(key)));

export async function loadBinary(src) {
  const m = /^data:[^,]*?(;base64)?,(.*)$/s.exec(src);
  if (m) {
    // Percent-encoded text is UTF-8 (so é and ✦ survive); base64 (standard or base64url, padded or not) is bytes.
    if (!m[1]) return new TextEncoder().encode(decodeURIComponent(m[2])).buffer;
    const raw = atob(m[2].replace(/-/g, "+").replace(/_/g, "/").replace(/\s/g, ""));
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out.buffer;
  }
  const r = await fetch(src);
  if (!r.ok) throw new Error(`${r.status} ${src}`);
  return r.arrayBuffer();
}

function fallbackSrc(el) {
  return el.currentSrc || el.getAttribute("src") || el.querySelector?.("source")?.getAttribute("src") || el.getAttribute("href") || el.dataset.sparkSrc;
}

export function resolveAssets(manifest, host, base) {
  const specs = {};
  // Every fallback element marked with data-spark-id is an asset, even if the manifest doesn't list it.
  host?.querySelectorAll("[data-spark-id]").forEach((el) => {
    const src = fallbackSrc(el);
    if (src) specs[el.dataset.sparkId] = { src: new URL(src, document.baseURI).href, fallback: el };
  });
  for (const [id, v] of Object.entries(manifest.assets || {})) {
    const spec = typeof v === "string" ? { src: v } : { ...v };
    if (spec.src?.startsWith("#")) {
      // Look in this spark's fallback first, then anywhere on the page (media shared between sparks).
      const name = spec.src.slice(1), shared = document.querySelector(`[data-spark-id="${CSS.escape(name)}"]`);
      const f = specs[name] || (shared && fallbackSrc(shared) ? { src: new URL(fallbackSrc(shared), document.baseURI).href, fallback: shared } : null);
      spec.src = f?.src;
      spec.fallback = f?.fallback;
    } else if (spec.src && !spec.src.startsWith("data:")) spec.src = new URL(spec.src, base || document.baseURI).href;
    specs[id] = { ...specs[id], ...spec };
  }
  const assets = {};
  for (const [id, s] of Object.entries(specs)) {
    if (!s.src) continue;
    const tag = s.fallback?.tagName;
    const type = s.type || guessType(s.src) || { IMG: "image", VIDEO: "video", AUDIO: "audio" }[tag] || "image";
    const a = { id, type, src: s.src, loop: !!s.loop, volume: s.volume ?? 1, muted: !!s.muted, animated: s.animated ?? /^data:image\/gif|\.gif(\?|#|$)/i.test(s.src) };
    if (type === "image" && a.animated) animateGIF(a, s.src);
    else if (type === "image") { a.el = new Image(); a.el.decoding = "async"; }
    if (type === "video" || type === "audio") {
      a.el = document.createElement(type);
      a.el.preload = "auto";
      a.el.playsInline = true;
      a.el.setAttribute("playsinline", "");
    }
    if (s.cors && a.el) a.el.crossOrigin = "anonymous";
    if (a.el && !a.gif) a.el.src = s.src;
    if (type === "model") {
      let p;
      a.load = () => (p ||= once(`glb:${s.normalize !== false}:${s.src}`, () => loadBinary(s.src).then((b) => parseGLB(b, { normalize: s.normalize !== false }))));
    }
    assets[id] = a;
  }
  return assets;
}

// Animated GIFs are decoded and drawn onto a canvas, frame by frame, at whatever time the show says.
// Until decoding finishes (or if it fails) the canvas shows the GIF's first frame.
function animateGIF(a, src) {
  const c = (a.el = document.createElement("canvas")), ctx = c.getContext("2d");
  a.gif = { frames: null, frame: -1, version: 0 };
  const still = new Image();
  still.onload = () => {
    if (a.gif.frames) return;
    Object.assign(c, { width: still.naturalWidth, height: still.naturalHeight });
    ctx.drawImage(still, 0, 0);
    a.gif.version++;
  };
  still.src = src;
  once("gif:" + src, () => loadBinary(src).then(decodeGIF))
    .then((g) => {
      Object.assign(c, { width: g.width, height: g.height });
      Object.assign(a.gif, g, { frame: -1 });
      a.seek(a.gif.pending || 0);
    })
    .catch((e) => ((a.gif.failed = true), console.warn("spark: GIF stays still:", e.message)));
  a.seek = (ms) => {
    const g = a.gif;
    if (!g.frames) return void (g.pending = ms);
    const i = frameAt(g, ms);
    if (i === g.frame) return;
    ctx.putImageData(g.frames[i].image, 0, 0);
    g.frame = i;
    g.version++;
  };
}
