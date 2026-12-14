// Writes a tiny GLB (glTF 2.0 binary): a faceted "spark" crystal (an octahedron with flat normals).
// Usage: node make-glb.mjs out.glb
import { writeFileSync } from "node:fs";

const out = process.argv[2] || "spark-crystal.glb";
const V = [[0, 1.4, 0], [0, -1.4, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];
const F = [[0, 4, 2], [0, 2, 5], [0, 5, 3], [0, 3, 4], [1, 2, 4], [1, 5, 2], [1, 3, 5], [1, 4, 3]];

const pos = [], nrm = [];
for (const [a, b, c] of F) {
  const A = V[a], B = V[b], C = V[c];
  const u = B.map((v, i) => v - A[i]), w = C.map((v, i) => v - A[i]);
  let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
  const l = Math.hypot(...n); n = n.map((v) => v / l);
  for (const p of [A, B, C]) { pos.push(...p); nrm.push(...n); }
}
const posBuf = Buffer.from(new Float32Array(pos).buffer);
const nrmBuf = Buffer.from(new Float32Array(nrm).buffer);
const bin = Buffer.concat([posBuf, nrmBuf]);
const count = pos.length / 3;

const gltf = {
  asset: { version: "2.0", generator: "spark-media make-glb" },
  scene: 0, scenes: [{ nodes: [0] }],
  nodes: [{ mesh: 0, name: "crystal" }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, material: 0 }] }],
  materials: [{ pbrMetallicRoughness: { baseColorFactor: [1, 0.62, 0.15, 1], metallicFactor: 0, roughnessFactor: 0.6 } }],
  buffers: [{ byteLength: bin.length }],
  bufferViews: [
    { buffer: 0, byteOffset: 0, byteLength: posBuf.length },
    { buffer: 0, byteOffset: posBuf.length, byteLength: nrmBuf.length },
  ],
  accessors: [
    { bufferView: 0, componentType: 5126, count, type: "VEC3", min: [-1, -1.4, -1], max: [1, 1.4, 1] },
    { bufferView: 1, componentType: 5126, count, type: "VEC3" },
  ],
};

const pad = (b, fill) => (b.length % 4 ? Buffer.concat([b, Buffer.alloc(4 - (b.length % 4), fill)]) : b);
const json = pad(Buffer.from(JSON.stringify(gltf)), 0x20);
const body = pad(bin, 0);
const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4);
header.writeUInt32LE(12 + 8 + json.length + 8 + body.length, 8);
const chunk = (type, data) => { const h = Buffer.alloc(8); h.writeUInt32LE(data.length, 0); h.writeUInt32LE(type, 4); return Buffer.concat([h, data]); };
writeFileSync(out, Buffer.concat([header, chunk(0x4e4f534a, json), chunk(0x004e4942, body)]));
console.log("wrote", out);
