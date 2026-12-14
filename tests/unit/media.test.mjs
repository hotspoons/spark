// The GIF decoder and the GLB reader, against the repository's sample files.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { asset, near } from "./helpers.mjs";
import { decodeGIF, frameAt } from "../../src/gif.js";
import { parseGLB, primitives } from "../../src/meshes.js";

describe("GIF decoder", () => {
  const g = decodeGIF(asset("loop.gif"));
  test("reads size, frame count and timing", () => {
    assert.equal(g.width, 200);
    assert.equal(g.height, 113);
    assert.equal(g.frames.length, 20);
    assert.equal(g.duration, 2000);
    assert.ok(g.frames.every((f) => f.delay === 100));
  });
  test("frames are full RGBA images with opaque pixels", () => {
    const f = g.frames[5].image;
    assert.equal(f.data.length, 200 * 113 * 4);
    assert.ok(f.data[3] === 255 && f.data[f.data.length - 1] === 255);
  });
  test("frames differ over time (it really animates)", () => {
    const a = g.frames[0].image.data, b = g.frames[10].image.data;
    let diff = 0;
    for (let i = 0; i < a.length; i += 97) diff += a[i] !== b[i];
    assert.ok(diff > 20);
  });
  test("frameAt picks the frame showing at a time and loops", () => {
    assert.equal(frameAt(g, 0), 0);
    assert.equal(frameAt(g, 99), 0);
    assert.equal(frameAt(g, 100), 1);
    assert.equal(frameAt(g, 1999), 19);
    assert.equal(frameAt(g, 2050), 0);
    assert.equal(frameAt(g, -50), 19);
  });
  test("decodes the tiny 16-colour GIF too", () => {
    const t = decodeGIF(asset("tiny.gif"));
    assert.equal(t.width, 64);
    assert.ok(t.frames.length >= 6);
  });
  test("rejects non-GIF data", () => assert.throws(() => decodeGIF(asset("poster.png")), /not a GIF/));
});

describe("GLB reader and primitives", () => {
  const parts = parseGLB(asset("crystal.glb").buffer.slice(0));
  test("reads the crystal's one primitive: 8 triangles, 8 floats per vertex", () => {
    assert.equal(parts.length, 1);
    assert.equal(parts[0].data.length, 8 * 3 * 8);
  });
  test("keeps the material's base colour", () => assert.deepEqual([...parts[0].color].map((c) => +c.toFixed(2)), [1, 0.62, 0.15, 1]));
  test("normalises: centred, largest side 1", () => {
    const d = parts[0].data, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let i = 0; i < d.length; i += 8) for (let c = 0; c < 3; c++) (lo[c] = Math.min(lo[c], d[i + c])), (hi[c] = Math.max(hi[c], d[i + c]));
    assert.ok(near(Math.max(...hi.map((h, c) => h - lo[c])), 1, 1e-5));
    assert.ok(hi.every((h, c) => near(h + lo[c], 0, 1e-5)));
  });
  test("normalize: false keeps the original size", () => {
    const raw = parseGLB(asset("crystal.glb").buffer.slice(0), { normalize: false })[0].data;
    assert.ok(Math.max(...Array.from({ length: raw.length / 8 }, (_, i) => raw[i * 8 + 1])) > 1.3);
  });
  test("normals are unit length", () => {
    const d = parts[0].data;
    for (let i = 0; i < d.length; i += 8) assert.ok(near(Math.hypot(d[i + 3], d[i + 4], d[i + 5]), 1, 1e-4));
  });
  test("rejects non-GLB data", () => assert.throws(() => parseGLB(asset("poster.png").buffer.slice(0)), /not a GLB/));
  test("box has 36 vertices, plane 6, sphere 32×18×6", () => {
    assert.equal(primitives.box()[0].data.length / 8, 36);
    assert.equal(primitives.plane()[0].data.length / 8, 6);
    assert.equal(primitives.sphere()[0].data.length / 8, 32 * 18 * 6);
  });
});

describe("GLB textures", () => {
  const parts = parseGLB(asset("textured.glb").buffer.slice(0));
  test("the base-colour texture comes out with the part: its image bytes and type", () => {
    assert.equal(parts.length, 1);
    const t = parts[0].texture;
    assert.equal(t.mime, "image/png");
    assert.deepEqual([...t.bytes.slice(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
    assert.deepEqual(t.bytes, asset("tiny.png"));
  });
  test("indexed triangles are expanded; normalized 16-bit UVs map to 0..1 (v flipped for WebGL)", () => {
    const d = parts[0].data;
    assert.equal(d.length / 8, 36);
    const uvs = Array.from({ length: d.length / 8 }, (_, i) => [d[i * 8 + 6], d[i * 8 + 7]]);
    assert.ok(uvs.every(([u, v]) => u >= 0 && u <= 1 && v >= 0 && v <= 1));
    assert.ok(uvs.some(([u]) => near(u, 1, 1e-4)) && uvs.some(([u]) => near(u, 0, 1e-4)));
  });
  test("a model without a texture has none", () => assert.equal(parseGLB(asset("crystal.glb").buffer.slice(0))[0].texture, undefined));
});
