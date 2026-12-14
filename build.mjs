// Builds dist/spark.min.js and dist/spark-demo.html (one self-contained file: library and media inlined).
// Usage: npm install && node build.mjs
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const here = (p) => new URL(p, import.meta.url);
const read = (p) => readFileSync(here(p), "utf8");
const { version } = JSON.parse(read("package.json"));
mkdirSync(here("dist"), { recursive: true });

await build({
  entryPoints: [here("src/spark.js").pathname],
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
  outfile: here("dist/spark.min.js").pathname,
  banner: { js: `/*! Spark Media v${version} | spark.min.js */` },
});
const js = read("dist/spark.min.js");

const MIME = { png: "image/png", gif: "image/gif", svg: "image/svg+xml", mp4: "video/mp4", mp3: "audio/mpeg", glb: "model/gltf-binary" };
const inlineAssets = (s) =>
  s.replace(/\{\{asset:([\w.-]+)\}\}/g, (_, f) => `data:${MIME[f.split(".").pop()]};base64,${readFileSync(here("assets/" + f)).toString("base64")}`);

// Readable JSON for the "View source" panels: anything short stays on one line.
const inline = (v) => JSON.stringify(v).replace(/"([^"]+)":/g, '"$1": ').replace(/,(?=["[{\d-])/g, ", ");
const pretty = (v, pad = "") => {
  if (v === null || typeof v !== "object" || inline(v).length + pad.length <= 110) return inline(v);
  const inner = pad + "  ";
  const items = Array.isArray(v) ? v.map((x) => inner + pretty(x, inner)) : Object.entries(v).map(([k, x]) => `${inner}"${k}": ${pretty(x, inner)}`);
  return (Array.isArray(v) ? "[\n" : "{\n") + items.join(",\n") + "\n" + pad + (Array.isArray(v) ? "]" : "}");
};
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const shorten = (s) => s.replace(/data:([\w/+-]+);base64,([\w+/=]{60,})/g, (_, m, b) => `data:${m};base64,… (${(b.length / 1024).toFixed(1)} KB)`);
const details = (title, code) => `<details class="src"><summary>${title}</summary><pre><code>${esc(code)}</code></pre></details>`;

const link = JSON.stringify(JSON.parse(inlineAssets(read("demo/link.spark.json"))));
const hash = Buffer.from(link).toString("base64url");
const manifest = (name) => JSON.parse(inlineAssets(read(`demo/${name}.spark.json`)));
const manifestSource = (name) => JSON.parse(read(`demo/${name}.spark.json`).replace(/\{\{asset:([\w.-]+)\}\}/g, (_, f) => `data:${MIME[f.split(".").pop()]};base64,… (${f})`));
const src = read("demo/index.src.html");

// Each <!--SPARK:name--> … <!--/SPARK:name--> block gets its manifest inlined and a "View source" panel.
const BLOCK = /<!--SPARK:([\w-]+)-->\n([\s\S]*?)<!--\/SPARK:\1-->\n/g;
const head = `<!-- in <head>: page-wide default controls -->\n<meta name="spark-controls" content="fullscreen volume">\n\n`;
const sourceOf = (name, block) =>
  block
    .replace(/\{\{asset:([\w.-]+)\}\}/g, "$1")
    .replace(/ class="plain"| id="demo"/g, "")
    .replace(`{{manifest:${name}}}`, () => "\n    " + pretty(manifestSource(name), "    ") + "\n    ")
    .replace(/^  /gm, "");
let html = src.replace(BLOCK, (_, name, block) =>
  block.replace(`{{manifest:${name}}}`, () => JSON.stringify(manifest(name)).replace(/</g, "\\u003c")) +
  details(`View source: ${manifest(name).title}`, (name === "main" ? head : "") + sourceOf(name, block) + (name === "main" ? "\n<script src=\"spark.min.js\"></script>" : "")) + "\n");
const linkSource = details("View source: spark link",
  `<a href="https://spark.example/#spark=${hash.slice(0, 40)}…">▶ a spark that fits in a link</a>\n\n<!-- the part after #spark= is base64url JSON. Spark.decode() gives: -->\n` +
  shorten(pretty(JSON.parse(link))));
const mainBlock = src.match(/<!--SPARK:main-->\n([\s\S]*?)<!--\/SPARK:main-->/)[1]
  .replace("{{manifest:main}}", () => JSON.stringify(manifest("main")).replace(/</g, "\\u003c"));
// A whole spark as a data: URI in data-spark: base64 JSON, and a zip of manifest + media.
const { writeZip } = await import(here("src/zip.js").href);
const attrUri = "data:application/json;base64," + Buffer.from(JSON.stringify(manifest("attribute"))).toString("base64");
const zipBytes = writeZip([
  { name: "spark.json", data: readFileSync(here("demo/zipped/spark.json")) },
  ...["tiny.png", "tiny.gif", "crystal.glb"].map((f) => ({ name: "media/" + f, data: readFileSync(here("assets/" + f)) })),
]);
const zipUri = "data:application/zip;base64," + Buffer.from(zipBytes).toString("base64");
const attrSource = details("View source: spark in an attribute",
  `<figure data-spark="${attrUri.slice(0, 60)}… (${(attrUri.length / 1024).toFixed(1)} KB)"></figure>\n\n<!-- the base64 decodes to this manifest: -->\n` + pretty(manifestSource("attribute")));
const zipSource = details("View source: zipped spark",
  `<figure data-spark="${zipUri.slice(0, 60)}… (${(zipUri.length / 1024).toFixed(1)} KB)"></figure>\n\n<!-- the zip holds:\n     spark.json\n     media/tiny.png\n     media/tiny.gif\n     media/crystal.glb\n     spark.json is: -->\n` + read("demo/zipped/spark.json"));
html = html
  .replace("{{spark-data:attribute}}", () => attrUri)
  .replace("{{spark-zip:zipped}}", () => zipUri)
  .replace("{{zip-size}}", () => `${(zipBytes.length / 1024).toFixed(1)} KB`)
  .replace("<!--SOURCE:attribute-->", () => attrSource)
  .replace("<!--SOURCE:zipped-->", () => zipSource);
html = inlineAssets(html)
  .replace("<!--SOURCE:link-->", () => linkSource)
  .replace("{{link-hash}}", () => hash)
  .replace("{{link-length}}", () => (hash.length + 28).toLocaleString("en"))
  .replace("<!--FALLBACK-COPY-->", () => inlineAssets(mainBlock).replace("data-spark ", "data-spark-off ").replace(' id="demo"', ""))
  .replace("<!--SPARK-JS-->", () => `<script>${js.replace(/<\/script/gi, "<\\/script")}</script>`);
writeFileSync(here("dist/spark-demo.html"), html);

console.log(`spark.min.js ${(js.length / 1024).toFixed(1)} KB · spark-demo.html ${(html.length / 1024).toFixed(0)} KB`);

// ---------- Spark viewer: dist/view/index.html, the runtime inlined (it mounts sparks itself: SPARK_MANUAL).
mkdirSync(here("dist/view"), { recursive: true });
writeFileSync(here("dist/view/index.html"), read("view/index.src.html").replace("<!--SPARK-JS-->", () => `<script>window.SPARK_MANUAL = true;</script>\n<script>${js.replace(/<\/script/gi, "<\\/script")}</script>`));

// ---------- Spark Editor: dist/editor/index.html, one self-contained file (Lit, the Spark runtime,
// fonts and sample media all inlined, so it deploys anywhere and runs offline).
writeFileSync(here("editor/src/spark-runtime.gen.js"), `export default ${JSON.stringify(js)};\n`);
const SAMPLES = ["poster.png", "loop.gif", "clip.mp4", "jingle.mp3", "crystal.glb"];
writeFileSync(here("editor/src/samples.gen.js"),
  `export const SAMPLES = ${JSON.stringify(SAMPLES.map((f) => [f, `data:${MIME[f.split(".").pop()]};base64,${readFileSync(here("assets/" + f)).toString("base64")}`]))};\n`);
mkdirSync(here("dist/editor"), { recursive: true });
const ed = await build({
  entryPoints: [here("editor/src/main.js").pathname],
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2022",
  write: false,
  legalComments: "eof",
  logOverride: { "duplicate-object-key": "silent" },
  banner: { js: `/*! Spark Editor v${version} | includes Lit (BSD-3-Clause) and widgets from Foyer Studio (Apache-2.0) */` },
});
const edJs = ed.outputFiles[0].text;
const edHtml = read("editor/index.src.html")
  .replace(/\{\{font:([\w.-]+)\}\}/g, (_, f) => `data:font/woff2;base64,${readFileSync(here("editor/fonts/" + f)).toString("base64")}`)
  .replace("<!--FAVICON-->", () => `<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,${readFileSync(here("editor/favicon.svg")).toString("base64")}">`)
  .replace("<!--EDITOR-JS-->", () => `<script>${edJs.replace(/<\/script/gi, "<\\/script")}</script>`);
writeFileSync(here("dist/editor/index.html"), edHtml);
console.log(`editor/index.html ${(edHtml.length / 1024).toFixed(0)} KB (script ${(edJs.length / 1024).toFixed(0)} KB)`);

// ---------- agent skill: the runtime and the editor's project compiler, kept in step with the source
mkdirSync(here("skills/spark-media/assets"), { recursive: true });
writeFileSync(here("skills/spark-media/assets/spark.min.js"), js);
await build({
  entryPoints: [here("editor/src/compile.js").pathname],
  bundle: true,
  format: "esm",
  platform: "neutral",
  outfile: here("skills/spark-media/scripts/lib/compile.mjs").pathname,
  banner: { js: "// Generated from editor/src/compile.js by build.mjs: the Spark Editor's project -> manifest compiler." },
});
await build({
  entryPoints: [here("src/zip.js").pathname],
  bundle: true,
  format: "esm",
  platform: "neutral",
  outfile: here("skills/spark-media/scripts/lib/zip.mjs").pathname,
  banner: { js: "// Generated from src/zip.js by build.mjs: the zip reader/writer behind .spark project bundles." },
});
console.log("skills/spark-media: runtime, compiler and zip module updated");
