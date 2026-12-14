// Playwright global setup: builds the test fixtures under tests/fixtures/generated/ (git-ignored).
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { writeZip } from "../../src/zip.js";

const root = new URL("../../", import.meta.url), out = new URL("tests/fixtures/generated/", root);
const asset = (f) => readFileSync(new URL(`assets/${f}`, root));
const enc = new TextEncoder();

export default function setup() {
  if (!existsSync(new URL("dist/spark.min.js", root)) || !existsSync(new URL("dist/editor/index.html", root))) throw new Error("run `node build.mjs` first");
  mkdirSync(out, { recursive: true });
  mkdirSync(new URL("media/", out), { recursive: true });
  for (const f of ["tiny.png", "tiny.gif", "crystal.glb", "clip.mp4", "jingle.mp3", "loop.gif", "poster.png"]) writeFileSync(new URL(`media/${f}`, out), asset(f));
  writeFileSync(new URL("media/av.mp4", out), readFileSync(new URL("tests/fixtures/av.mp4", root)));

  // A manifest fetched by URL, with assets relative to it.
  const show = { spark: 1, title: "By URL", size: [320, 180], duration: 4, assets: { pic: "media/tiny.png" }, layers: [{ id: "pic", asset: "pic" }], timeline: [] };
  writeFileSync(new URL("show.spark.json", out), JSON.stringify(show));

  // A zipped spark (manifest + media), fetched by URL or inlined as data:application/zip.
  const zipped = { spark: 1, title: "Zipped", size: [320, 180], duration: 4, assets: { pic: "media/tiny.png", anim: "media/tiny.gif", gem: "media/crystal.glb" },
    layers: [{ id: "pic", asset: "pic" }, { id: "s", scene: { nodes: [{ id: "g", mesh: "gem" }, { id: "c", mesh: "box", map: "anim", position: [1, 0, 0] }] } }], timeline: [] };
  writeFileSync(new URL("show.zip", out), writeZip([
    { name: "spark.json", data: enc.encode(JSON.stringify(zipped)) },
    ...["tiny.png", "tiny.gif", "crystal.glb"].map((f) => ({ name: `media/${f}`, data: asset(f) })),
  ]));

  // A zip of media for the editor's zip import, with a folder, a non-media file and Mac junk.
  writeFileSync(new URL("media-pack.zip", out), writeZip([
    { name: "pack/", data: new Uint8Array() },
    { name: "pack/tiny.png", data: asset("tiny.png") },
    { name: "pack/sub/jingle.mp3", data: asset("jingle.mp3") },
    { name: "pack/readme.txt", data: enc.encode("not media") },
    { name: "__MACOSX/pack/._tiny.png", data: enc.encode("junk") },
  ]));
}
