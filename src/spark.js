// Spark Media: finds sparks in a page and turns them into players. Without this script a spark is
// just its plain media (and a link stays a link), so nothing is ever lost.
//
//   <figure data-spark> fallback media marked data-spark-id + <script type="application/spark+json"> </figure>
//   <figure data-spark="show.spark.json"> fallback media </figure>          (or a .zip of manifest + media)
//   <figure data-spark="data:application/json;base64,…"> </figure>         (or data:application/zip;base64,…)
//   <a href="https://example.com/page#spark=BASE64URL_MANIFEST">a link anyone can paste</a>
import { Player } from "./player.js";
import { loadSpark, toDataUri } from "./bundle.js";

export const VERSION = "0.6.0";
const MIME = "application/spark+json";
const SELECTOR = '[data-spark], a[href*="#spark="]';

// Manifests travel in URLs as base64url-encoded UTF-8 JSON.
export function encode(manifest) {
  let s = "";
  for (const b of new TextEncoder().encode(JSON.stringify(manifest))) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decode(str) {
  const raw = atob(str.replace(/-/g, "+").replace(/_/g, "/"));
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(raw, (c) => c.charCodeAt(0))));
}

async function manifestFor(el) {
  if (el.tagName === "A") {
    const href = el.getAttribute("href");
    return [decode(href.slice(href.indexOf("#spark=") + 7)), el.href];
  }
  const inline = el.querySelector(`script[type="${MIME}"]`);
  if (inline) return [JSON.parse(inline.textContent)];
  const src = el.getAttribute("data-spark");
  if (src) return [await loadSpark(src), src.startsWith("data:") ? undefined : new URL(src, document.baseURI).href];
  throw new Error("no manifest");
}

export async function mount(el) {
  if (el.__spark !== undefined || el.hasAttribute("data-spark-off")) return el.__spark;
  el.__spark = null;
  try {
    const [manifest, base] = await manifestFor(el);
    let host = el;
    if (el.tagName === "A") {
      host = document.createElement("div");
      host.className = "spark-link";
      const c = el.getAttribute("data-spark-controls");
      if (c) host.setAttribute("data-spark-controls", c);
      el.after(host);
    }
    const player = new Player(manifest, host, { base });
    if (el.tagName === "A") el.style.display = "none";
    return (el.__spark = player);
  } catch (e) {
    console.warn("spark: left as plain media:", e);
    return null;
  }
}

export function scan(root = document) {
  const found = root.matches?.(SELECTOR) ? [root] : [];
  root.querySelectorAll?.(SELECTOR).forEach((e) => found.push(e));
  return Promise.all(found.map(mount));
}

function start() {
  scan();
  // Pick up sparks that arrive later: comments, chat messages, infinite scroll.
  new MutationObserver((records) => {
    for (const r of records)
      for (const n of r.addedNodes) if (n.nodeType === 1 && !n.closest(".spark-player")) scan(n);
  }).observe(document.documentElement, { childList: true, subtree: true });
}

if (typeof window !== "undefined") {
  window.Spark = { mount, scan, encode, decode, toDataUri, Player, VERSION };
  if (!window.SPARK_MANUAL) document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", start) : start();
}
