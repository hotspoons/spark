// The zip module (.spark bundles, zip import) and whole-spark loading from data: URIs and zips.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { execFileSync } from "node:child_process";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { asset, dataUri } from "./helpers.mjs";
import { crc32, writeZip, readZip, isZip, inflateRawBrowser } from "../../src/zip.js";
import { loadSpark, unpackZip, toDataUri, decodeLink } from "../../src/bundle.js";
import { loadBinary } from "../../src/assets.js";
import { encode, decode } from "../../src/spark.js";

const enc = new TextEncoder(), dec = new TextDecoder();
const nodeInflate = async (raw) => new Uint8Array((await import("node:zlib")).inflateRawSync(raw));

// A deflated zip built by hand (writeZip only stores), to test the reader's inflate path.
function deflatedZip(files) {
  const parts = [], central = [];
  let off = 0;
  for (const { name, data } of files) {
    const n = enc.encode(name), comp = deflateRawSync(data), crc = crc32(data);
    const lh = Buffer.alloc(30), ch = Buffer.alloc(46);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(n.length, 26);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(off, 42);
    parts.push(lh, n, comp);
    central.push(ch, n);
    off += 30 + n.length + comp.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return new Uint8Array(Buffer.concat([...parts, cd, end]));
}

describe("zip", () => {
  test("crc32 of '123456789' is cbf43926", () => assert.equal(crc32(enc.encode("123456789")).toString(16), "cbf43926"));
  test("write -> read round trip keeps names (UTF-8) and bytes", async () => {
    const files = [{ name: "project.json", data: enc.encode('{"a":1}') }, { name: "media/ä ö/poster.png", data: asset("poster.png") }];
    const zip = writeZip(files);
    assert.ok(isZip(zip));
    const back = await readZip(zip, nodeInflate);
    assert.deepEqual(back.map((f) => f.name), files.map((f) => f.name));
    assert.deepEqual(back[1].data, files[1].data);
  });
  test("reads deflated entries (Node zlib and the browser's DecompressionStream agree)", async () => {
    const zip = deflatedZip([{ name: "a.txt", data: enc.encode("hello hello hello hello") }]);
    assert.equal(dec.decode((await readZip(zip, nodeInflate))[0].data), "hello hello hello hello");
    assert.equal(dec.decode((await readZip(zip, inflateRawBrowser))[0].data), "hello hello hello hello");
  });
  test("skips folders, __MACOSX and .DS_Store", async () => {
    const zip = writeZip([{ name: "dir/", data: new Uint8Array() }, { name: "__MACOSX/._x.png", data: enc.encode("j") }, { name: "x/.DS_Store", data: enc.encode("j") }, { name: "x/ok.png", data: asset("tiny.png") }]);
    assert.deepEqual((await readZip(zip, nodeInflate)).map((f) => f.name), ["x/ok.png"]);
  });
  test("rejects non-zips", async () => {
    assert.equal(isZip(asset("poster.png")), false);
    await assert.rejects(readZip(asset("poster.png"), nodeInflate), /not a zip/);
  });
  test("its output passes `unzip -t` where unzip is installed", (t) => {
    const dir = mkdtempSync(join(tmpdir(), "sparkzip-")), file = join(dir, "t.zip");
    writeFileSync(file, writeZip([{ name: "a/b.txt", data: enc.encode("x".repeat(1000)) }, { name: "c.glb", data: asset("crystal.glb") }]));
    try {
      assert.match(execFileSync("unzip", ["-t", file]).toString(), /No errors detected/);
    } catch (e) {
      if (e.code === "ENOENT") return t.skip("unzip not installed");
      throw e;
    }
  });
});

describe("loading a whole spark (data-spark)", () => {
  const m = { spark: 1, title: "Ünïcode ✦", layers: [{ id: "t", text: "hi" }], timeline: [] };
  test("data:application/json;base64", async () => assert.deepEqual(await loadSpark(toDataUri(m)), m));
  test("data:text/plain;base64 and base64url without padding", async () => {
    const b64 = Buffer.from(JSON.stringify(m)).toString("base64");
    assert.deepEqual(await loadSpark("data:text/plain;base64," + b64), m);
    assert.deepEqual(await loadSpark("data:text/plain;base64," + Buffer.from(JSON.stringify(m)).toString("base64url")), m);
  });
  test("percent-encoded data: JSON", async () => assert.deepEqual(await loadSpark("data:application/json," + encodeURIComponent(JSON.stringify(m))), m));
  test("data:application/zip with spark.json and media by relative path", async () => {
    const manifest = { spark: 1, assets: { bg: "media/tiny.png", anim: "media/tiny.gif", gem: "./media/../media/crystal.glb", web: "https://example.com/x.png" }, layers: [] };
    const zip = writeZip([{ name: "spark.json", data: enc.encode(JSON.stringify(manifest)) }, ...["tiny.png", "tiny.gif", "crystal.glb"].map((f) => ({ name: "media/" + f, data: asset(f) }))]);
    const out = await loadSpark(dataUri("application/zip", zip));
    assert.match(out.assets.bg.src, /^blob:/);
    assert.equal(out.assets.bg.type, "image");
    assert.equal(out.assets.anim.animated, true);
    assert.equal(out.assets.gem.type, "model");
    assert.deepEqual(new Uint8Array(await (await fetch(out.assets.gem.src)).arrayBuffer()), asset("crystal.glb"));
    assert.equal(out.assets.web, "https://example.com/x.png");
  });
  test("a manifest in a folder resolves paths relative to it; *.spark.json and manifest.json are found", async () => {
    for (const name of ["show/spark.json", "show/manifest.json", "show/my.spark.json"]) {
      const zip = writeZip([{ name, data: enc.encode(JSON.stringify({ assets: { p: "pic.png" }, layers: [] })) }, { name: "show/pic.png", data: asset("tiny.png") }]);
      assert.match((await unpackZip(zip)).assets.p.src, /^blob:/, name);
    }
  });
  test("a zip without a manifest is an error", async () => {
    await assert.rejects(unpackZip(writeZip([{ name: "a.png", data: asset("tiny.png") }, { name: "b.png", data: asset("tiny.png") }])), /no spark\.json/);
  });
  test("missing media is warned about, not fatal", async () => {
    const warn = console.warn, seen = [];
    console.warn = (...a) => seen.push(a.join(" "));
    try {
      const out = await unpackZip(writeZip([{ name: "spark.json", data: enc.encode(JSON.stringify({ assets: { p: "nope.png" }, layers: [] })) }]));
      assert.equal(out.assets.p, "nope.png");
      assert.match(seen.join(), /nope\.png/);
    } finally {
      console.warn = warn;
    }
  });
  test("link hashes: encode/decode round-trips Unicode", () => assert.deepEqual(decode(encode(m)), m));
  test("decodeLink: #spark= (JSON), #sparkz= (compressed JSON or a compressed zip with media)", async () => {
    assert.deepEqual(await decodeLink("https://x/view/#spark=" + encode(m)), m);
    assert.deepEqual(await decodeLink("https://x/view/#sparkz=" + deflateRawSync(enc.encode(JSON.stringify(m))).toString("base64url")), m);
    const zip = writeZip([{ name: "spark.json", data: enc.encode(JSON.stringify({ ...m, assets: { p: "p.png" } })) }, { name: "p.png", data: asset("tiny.png") }]);
    const z = await decodeLink("https://x/view/?a=1#sparkz=" + deflateRawSync(zip).toString("base64url"));
    assert.match(z.assets.p.src, /^blob:/);
    await assert.rejects(decodeLink("https://x/view/"), /no #spark/);
  });
  test("loadBinary decodes base64 and percent-encoded data: URIs", async () => {
    assert.equal(dec.decode(await loadBinary("data:text/plain;base64,aGk=")), "hi");
    assert.equal(dec.decode(await loadBinary("data:text/plain,h%C3%A9")), "hé");
  });
});
