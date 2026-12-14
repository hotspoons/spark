#!/usr/bin/env node
// Spark Media command line for agents. Node 18+, no dependencies.
//
//   node spark.mjs validate <manifest.json>                    check a manifest; exit 1 on errors
//   node spark.mjs pack <manifest.json> [-o page.html] [--title T] [--no-fallback]
//        inline every local asset as a data: URI (as fallback <img>/<video>/<audio> elements the
//        manifest points at with "#id") plus the runtime, giving one self-contained HTML page
//   node spark.mjs link <manifest.json> [--base https://example.com/page]
//        print a shareable "#spark=" link (assets must be absolute URLs or small data: URIs)
//   node spark.mjs compile <project.json> [-o manifest.json]   editor project -> manifest
//   node spark.mjs project <project.json> [-o name.spark-project.json]
//        embed a project's media files so it opens in the Spark Editor (Project > Open project file)
//
// Relative asset paths resolve against the manifest's (or project's) folder.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, resolve, basename, extname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { validate } from "./lib/validate.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const MIME = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif", ".svg": "image/svg+xml",
  ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime", ".m4v": "video/mp4", ".ogv": "video/ogg",
  ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg", ".oga": "audio/ogg", ".m4a": "audio/mp4", ".flac": "audio/flac", ".opus": "audio/ogg",
  ".glb": "model/gltf-binary",
};
const KIND = (mime) => (mime.startsWith("image/") ? "image" : mime.startsWith("video/") ? "video" : mime.startsWith("audio/") ? "audio" : "model");

const [cmd, file, ...rest] = process.argv.slice(2);
const opt = (name, fallback) => { const i = rest.indexOf(name); return i >= 0 ? rest[i + 1] : fallback; };
const flag = (name) => rest.includes(name);
const die = (msg) => { console.error(msg); process.exit(1); };
const readJson = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch (e) { die(`can't read ${p}: ${e.message}`); } };
const isLocal = (src) => typeof src === "string" && !/^(https?:|data:|blob:|#)/.test(src);
const dataUri = (path) => {
  if (!existsSync(path)) die(`missing media file: ${path}`);
  const mime = MIME[extname(path).toLowerCase()] || "application/octet-stream";
  return `data:${mime};base64,${readFileSync(path).toString("base64")}`;
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const runtime = () => readFileSync(resolve(here, "../assets/spark.min.js"), "utf8");

function report(m, label) {
  const { errors, warnings } = validate(m);
  for (const w of warnings) console.error(`warning: ${w}`);
  for (const e of errors) console.error(`error: ${e}`);
  console.error(`${label}: ${errors.length} error(s), ${warnings.length} warning(s)`);
  return errors.length === 0;
}

if (!cmd || !file) die(readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(1, 16).map((l) => l.replace(/^\/\/ ?/, "")).join("\n"));
const dir = dirname(resolve(file));

if (cmd === "validate") {
  process.exit(report(readJson(file), basename(file)) ? 0 : 1);
} else if (cmd === "pack") {
  const m = readJson(file);
  if (!report(m, basename(file))) die("fix the errors before packing");
  const fallback = [];
  for (const [id, spec] of Object.entries(m.assets || {})) {
    const s = typeof spec === "string" ? { src: spec } : { ...spec };
    if (!isLocal(s.src)) continue;
    const path = resolve(dir, s.src), uri = dataUri(path), kind = s.type || KIND(uri.slice(5, uri.indexOf(";")));
    if (flag("--no-fallback")) s.src = uri;
    else {
      // The no-JavaScript view shows the media; the manifest points at it, so each file is inlined once.
      const tag = kind === "image" ? `<img data-spark-id="${id}" src="${uri}" alt="${esc(basename(path))}">`
        : kind === "video" ? `<video data-spark-id="${id}" src="${uri}" controls muted playsinline></video>`
        : kind === "audio" ? `<audio data-spark-id="${id}" src="${uri}" controls></audio>`
        : `<a data-spark-id="${id}" href="${uri}" download="${esc(basename(path))}">${esc(basename(path))}</a>`;
      fallback.push(tag);
      s.src = "#" + id;
      if (!s.type && kind !== "image") s.type = kind;
    }
    m.assets[id] = s;
  }
  const title = opt("--title", m.title || "Spark");
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0912;color:#ddd;font:14px system-ui,sans-serif}figure{margin:0;width:min(96vw,${(m.size || [960])[0]}px)}figure>img,figure>video,figure>audio,figure>a{display:block;max-width:100%;margin:0 0 10px}</style>
</head><body>
<figure data-spark>
${fallback.join("\n")}
<script type="application/spark+json">${JSON.stringify(m).replace(/</g, "\\u003c")}</script>
<figcaption>${esc(title)}</figcaption>
</figure>
<script>${runtime().replace(/<\/script/gi, "<\\/script")}</script>
</body></html>
`;
  const out = opt("-o", file.replace(/(\.spark)?\.json$/, "") + ".html");
  writeFileSync(out, html);
  console.error(`wrote ${out} (${(html.length / 1024).toFixed(0)} KB)`);
} else if (cmd === "link") {
  const m = readJson(file);
  if (!report(m, basename(file))) die("fix the errors first");
  const local = Object.values(m.assets || {}).map((s) => (typeof s === "string" ? s : s.src)).filter((s) => isLocal(s) || s?.startsWith("#"));
  if (local.length) die(`a link can't carry local files or "#id" fallbacks: ${local.join(", ")}. Use absolute URLs (or tiny data: URIs).`);
  const hash = Buffer.from(JSON.stringify(m)).toString("base64url");
  const url = `${opt("--base", "https://hotspoons.github.io/spark/").replace(/#.*$/, "")}#spark=${hash}`;
  if (url.length > 8000) console.error(`warning: the link is ${url.length} characters; some apps truncate long URLs`);
  console.log(url);
} else if (cmd === "compile" || cmd === "project") {
  const p = readJson(file);
  if (p.format !== "spark-editor/1") die(`${file} isn't a Spark Editor project (format "spark-editor/1")`);
  const files = Object.fromEntries((p.media || []).map((m) => [m.id, m.file ? resolve(dir, m.file) : null]));
  if (cmd === "compile") {
    const { compile } = await import("./lib/compile.mjs");
    const out = opt("-o", file.replace(/(\.spark-project)?\.json$/, "") + ".spark.json");
    // Media paths are written relative to the output file (or inlined with --inline).
    const m = compile(p, (id) => (files[id] ? (flag("--inline") ? dataUri(files[id]) : relative(dirname(resolve(out)), files[id]).split("\\").join("/")) : p.mediaData?.[id]));
    report(m, "compiled manifest");
    writeFileSync(out, JSON.stringify(m, null, 1));
    console.error(`wrote ${out}`);
  } else {
    p.mediaData = { ...(p.mediaData || {}) };
    for (const m of p.media || []) {
      if (files[m.id]) p.mediaData[m.id] = dataUri(files[m.id]);
      if (!p.mediaData[m.id]) die(`media "${m.id}" has no "file" (and no mediaData)`);
      delete m.file;
    }
    const out = opt("-o", file.replace(/(\.spark-project)?\.json$/, "") + ".spark-project.json");
    writeFileSync(out, JSON.stringify(p));
    console.error(`wrote ${out}: open it in the Spark Editor with Project > Open project file`);
  }
} else die(`unknown command "${cmd}"`);
