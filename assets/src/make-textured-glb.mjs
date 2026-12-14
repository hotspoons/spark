// Writes a textured cube GLB: a base-colour texture embedded in the file (tiny.png, 96×54, so not a power
// of two), normalized 16-bit texture coordinates and indexed triangles, to exercise the GLB reader.
// Usage: node make-textured-glb.mjs texture.png out.glb
import { readFileSync, writeFileSync } from "node:fs";

const [texPath = "tiny.png", out = "textured.glb"] = process.argv.slice(2);
const png = readFileSync(texPath);
const FACES = [ // normal, u axis, v axis
  [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
  [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
  [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
];
const pos = [], nrm = [], uv = [], idx = [];
for (const [n, u, v] of FACES) {
  const base = pos.length / 3;
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    pos.push(...[0, 1, 2].map((i) => 0.5 * (n[i] + a * u[i] + b * v[i])));
    nrm.push(...n);
    uv.push(Math.round(((a + 1) / 2) * 65535), Math.round((1 - (b + 1) / 2) * 65535)); // glTF: v down
  }
  idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
}
const pad4 = (b) => (b.length % 4 ? Buffer.concat([b, Buffer.alloc(4 - (b.length % 4))]) : b);
const chunks = [Buffer.from(new Float32Array(pos).buffer), Buffer.from(new Float32Array(nrm).buffer), Buffer.from(new Uint16Array(uv).buffer), Buffer.from(new Uint16Array(idx).buffer), png].map(pad4);
let off = 0;
const views = chunks.map((c, i) => { const v = { buffer: 0, byteOffset: off, byteLength: i === 4 ? png.length : c.length }; off += c.length; return v; });
const bin = Buffer.concat(chunks), count = pos.length / 3;
const gltf = {
  asset: { version: "2.0", generator: "spark-media make-textured-glb" },
  scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: "crate" }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
  materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 }, baseColorFactor: [1, 1, 1, 1], metallicFactor: 0 } }],
  textures: [{ source: 0, sampler: 0 }], samplers: [{ magFilter: 9729, minFilter: 9987 }],
  images: [{ bufferView: 4, mimeType: "image/png" }],
  buffers: [{ byteLength: bin.length }], bufferViews: views,
  accessors: [
    { bufferView: 0, componentType: 5126, count, type: "VEC3", min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] },
    { bufferView: 1, componentType: 5126, count, type: "VEC3" },
    { bufferView: 2, componentType: 5123, normalized: true, count, type: "VEC2" },
    { bufferView: 3, componentType: 5123, count: idx.length, type: "SCALAR" },
  ],
};
const json = Buffer.from(JSON.stringify(gltf));
const jsonPad = json.length % 4 ? Buffer.concat([json, Buffer.alloc(4 - (json.length % 4), 0x20)]) : json;
const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(12 + 8 + jsonPad.length + 8 + bin.length, 8);
const chunk = (type, data) => { const h = Buffer.alloc(8); h.writeUInt32LE(data.length, 0); h.writeUInt32LE(type, 4); return Buffer.concat([h, data]); };
writeFileSync(out, Buffer.concat([header, chunk(0x4e4f534a, jsonPad), chunk(0x004e4942, bin)]));
console.log("wrote", out);
