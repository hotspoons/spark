// The agent skill's command line (skills/spark-media/scripts/spark.mjs), end to end on temporary copies.
import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, copyFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";
import { readZip } from "../../src/zip.js";
import { decode } from "../../src/spark.js";
import { root } from "./helpers.mjs";

const cli = fileURLToPath(new URL("skills/spark-media/scripts/spark.mjs", root)), assets = fileURLToPath(new URL("assets/", root));
const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
let dir;

before(() => {
  dir = mkdtempSync(join(tmpdir(), "sparkcli-"));
  mkdirSync(join(dir, "media"));
  for (const f of ["tiny.png", "jingle.mp3", "crystal.glb", "clip.mp4"]) copyFileSync(join(assets, f), join(dir, "media", f));
  writeFileSync(join(dir, "ok.spark.json"), JSON.stringify({
    spark: 1, title: "CLI test", size: [640, 360], duration: 4,
    assets: { bg: "media/tiny.png", music: "media/jingle.mp3", gem: "media/crystal.glb" },
    layers: [{ id: "bg", asset: "bg" }, { id: "s", scene: { nodes: [{ id: "g", mesh: "gem" }] } }],
    timeline: [{ at: 0, do: "play", target: "music" }],
  }));
  writeFileSync(join(dir, "bad.spark.json"), JSON.stringify({ layers: [{ id: "x" }], timeline: [{ at: 0, do: "show", target: "nope" }] }));
  writeFileSync(join(dir, "remote.spark.json"), JSON.stringify({ assets: { p: "https://example.com/p.png" }, layers: [{ id: "p", asset: "p" }] }));
  writeFileSync(join(dir, "proj.json"), JSON.stringify({
    format: "spark-editor/1", id: "p1", title: "Proj", size: [960, 540], duration: 6, background: "#000", loop: true, controls: {},
    media: [{ id: "m1", name: "tiny.png", type: "image", file: "media/tiny.png", width: 96, height: 54 }, { id: "m2", name: "clip.mp4", type: "video", file: "media/clip.mp4", duration: 5, width: 480, height: 270 }],
    tracks: [{ id: "t1", name: "V", type: "visual", clips: [
      { id: "c1", kind: "media", media: "m1", start: 0, dur: 3, in: 0, x: 0, y: 0, w: 960, h: 540, opacity: 1, scale: 1, rotate: 0, keys: [], fadeIn: 1 },
      { id: "c2", kind: "media", media: "m2", start: 3, dur: 3, in: 1, x: 0, y: 0, w: 960, h: 540, opacity: 1, scale: 1, rotate: 0, keys: [] }] }],
    links: [{ id: "l", from: "c1", to: "c2", type: "crossfade", dur: 1 }],
    scene: { light: [0, 1, 0], camera: { position: [0, 0, 4], target: [0, 0, 0], fov: 50, keys: [] }, objects: [] },
  }));
});

describe("spark.mjs", () => {
  test("validate: exit 0 for a good manifest, 1 with errors listed for a bad one", () => {
    assert.equal(run("validate", join(dir, "ok.spark.json")).status, 0);
    const r = run("validate", join(dir, "bad.spark.json"));
    assert.equal(r.status, 1);
    assert.match(r.stderr, /exactly one of asset, text or scene/);
    assert.match(r.stderr, /no layer/);
  });
  test("pack: one self-contained page with fallback media, the manifest pointing at it, and the runtime", () => {
    const out = join(dir, "ok.html");
    assert.equal(run("pack", join(dir, "ok.spark.json"), "-o", out).status, 0);
    const html = readFileSync(out, "utf8");
    assert.match(html, /<img data-spark-id="bg" src="data:image\/png;base64,/);
    assert.match(html, /<audio data-spark-id="music" src="data:audio\/mpeg;base64,/);
    assert.match(html, /<a data-spark-id="gem" href="data:model\/gltf-binary;base64,/);
    const manifest = JSON.parse(html.match(/<script type="application\/spark\+json">(.*?)<\/script>/s)[1]);
    assert.equal(manifest.assets.bg.src, "#bg");
    assert.match(html, /Spark Media v\d/);
  });
  test("pack --no-fallback inlines media into the manifest instead", () => {
    const out = join(dir, "nofb.html");
    run("pack", join(dir, "ok.spark.json"), "-o", out, "--no-fallback");
    const manifest = JSON.parse(readFileSync(out, "utf8").match(/<script type="application\/spark\+json">(.*?)<\/script>/s)[1]);
    assert.match(manifest.assets.bg.src, /^data:image\/png;base64,/);
  });
  test("pack refuses an invalid manifest", () => assert.equal(run("pack", join(dir, "bad.spark.json")).status, 1));
  test("link: a #spark= URL that decodes back to the manifest; local files are refused", () => {
    const r = run("link", join(dir, "remote.spark.json"), "--base", "https://example.org/page");
    assert.equal(r.status, 0);
    const url = r.stdout.trim();
    assert.ok(url.startsWith("https://example.org/page#spark="));
    assert.deepEqual(decode(url.split("#spark=")[1]), JSON.parse(readFileSync(join(dir, "remote.spark.json"), "utf8")));
    assert.equal(run("link", join(dir, "ok.spark.json")).status, 1);
  });
  test("link --zip: the manifest and its local media, compressed into #sparkz=, for the viewer", async () => {
    const r = run("link", join(dir, "ok.spark.json"), "--zip");
    assert.equal(r.status, 0, r.stderr);
    const url = r.stdout.trim();
    assert.ok(url.startsWith("https://hotspoons.github.io/spark/view/#sparkz="));
    const { decodeLink } = await import("../../src/bundle.js");
    const m = await decodeLink(url);
    assert.equal(m.title, "CLI test");
    assert.match(m.assets.gem.src, /^blob:/);
  });
  test("inline: the whole spark as a data:application/json attribute, local media inlined", async () => {
    const r = run("inline", join(dir, "ok.spark.json"));
    assert.equal(r.status, 0, r.stderr);
    const uri = r.stdout.match(/data-spark="([^"]+)"/)[1];
    assert.ok(uri.startsWith("data:application/json;base64,"));
    const m = JSON.parse(Buffer.from(uri.split(",")[1], "base64").toString());
    assert.match(m.assets.bg.src, /^data:image\/png;base64,/);
    assert.match(r.stdout, /spark\.min\.js/);
  });
  test("inline --zip: data:application/zip of spark.json plus the media by relative path", async () => {
    const r = run("inline", join(dir, "ok.spark.json"), "--zip");
    assert.equal(r.status, 0, r.stderr);
    const uri = r.stdout.match(/data-spark="([^"]+)"/)[1];
    assert.ok(uri.startsWith("data:application/zip;base64,"));
    const entries = await readZip(new Uint8Array(Buffer.from(uri.split(",")[1], "base64")), (d) => new Uint8Array(inflateRawSync(d)));
    assert.deepEqual(entries.map((e) => e.name).sort(), ["media/crystal.glb", "media/jingle.mp3", "media/tiny.png", "spark.json"]);
    const { unpackZip } = await import("../../src/bundle.js");
    const m = await unpackZip(new Uint8Array(Buffer.from(uri.split(",")[1], "base64")));
    assert.match(m.assets.gem.src, /^blob:/);
  });
  test("inline --zip with a missing media file says which", () => {
    writeFileSync(join(dir, "gone.spark.json"), JSON.stringify({ assets: { p: "media/nope.png" }, layers: [{ id: "p", asset: "p" }] }));
    assert.match(run("inline", join(dir, "gone.spark.json"), "--zip").stderr, /missing media file/);
  });
  test("compile: an editor project becomes a valid manifest with paths relative to the output", () => {
    const out = join(dir, "out", "proj.spark.json");
    mkdirSync(join(dir, "out"), { recursive: true });
    const r = run("compile", join(dir, "proj.json"), "-o", out);
    assert.equal(r.status, 0, r.stderr);
    const m = JSON.parse(readFileSync(out, "utf8"));
    assert.equal(m.assets.c1.src, "../media/tiny.png");
    assert.ok(m.timeline.some((e) => e.target === "c2" && e.do === "play" && e.from === 1));
    assert.ok(m.timeline.some((e) => e.target === "c1" && e.do === "tween" && e.to.alpha === 1));
  });
  test("compile --inline embeds the media", () => {
    const out = join(dir, "inline.spark.json");
    run("compile", join(dir, "proj.json"), "-o", out, "--inline");
    assert.match(JSON.parse(readFileSync(out, "utf8")).assets.c1.src, /^data:image\/png;base64,/);
  });
  test("project: a .spark bundle with project.json and each media file; compile reads it back", async () => {
    const out = join(dir, "proj.spark");
    assert.equal(run("project", join(dir, "proj.json"), "-o", out).status, 0);
    const entries = await readZip(new Uint8Array(readFileSync(out)), (d) => new Uint8Array(inflateRawSync(d)));
    assert.deepEqual(entries.map((e) => e.name).sort(), ["media/m1/tiny.png", "media/m2/clip.mp4", "project.json"]);
    const pj = JSON.parse(new TextDecoder().decode(entries.find((e) => e.name === "project.json").data));
    assert.ok(pj.media.every((m) => !m.file && m.mime));
    const back = join(dir, "from-bundle.spark.json");
    assert.equal(run("compile", out, "-o", back).status, 0);
    assert.match(JSON.parse(readFileSync(back, "utf8")).assets.c2.src, /^data:video\/mp4;base64,/);
  });
  test("helpful errors: no arguments, unknown command, not a project", () => {
    assert.notEqual(run().status, 0);
    assert.match(run("frobnicate", join(dir, "ok.spark.json")).stderr, /unknown command/);
    assert.match(run("compile", join(dir, "ok.spark.json")).stderr, /isn't a Spark Editor project/);
  });
});
