// Geometry: built-in primitives and a small GLB reader. Every mesh comes out as a list of parts,
// each { data: Float32Array of interleaved [x y z  nx ny nz  u v] vertices (plain triangles), color,
// texture? }, where texture = { key, mime, bytes } is the material's base-colour image (embedded in the GLB,
// or a data: URI), decoded and uploaded by the scene.
import { ident, mul, tqs, xformPoint, xformDir, flatNormal } from "./math.js";

const FACES = [ // normal, u axis, v axis (u x v = normal, so faces wind counter-clockwise)
  [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
  [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
  [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
];
const QUAD = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];

function quads(faces) {
  const v = [];
  for (const [n, u, w] of faces)
    for (const [a, b] of QUAD)
      v.push(...[0, 1, 2].map((i) => 0.5 * (n[i] + a * u[i] + b * w[i])), ...n, (a + 1) / 2, (b + 1) / 2);
  return [{ data: new Float32Array(v), color: [1, 1, 1, 1] }];
}

function sphere(seg = 32, rings = 18) {
  const P = (i, j) => {
    const t = (i / rings) * Math.PI, f = (j / seg) * Math.PI * 2;
    const n = [Math.sin(t) * Math.cos(f), Math.cos(t), -Math.sin(t) * Math.sin(f)];
    return [...n.map((x) => x / 2), ...n, j / seg, 1 - i / rings];
  };
  const v = [];
  for (let i = 0; i < rings; i++)
    for (let j = 0; j < seg; j++)
      v.push(...P(i, j), ...P(i + 1, j), ...P(i + 1, j + 1), ...P(i, j), ...P(i + 1, j + 1), ...P(i, j + 1));
  return [{ data: new Float32Array(v), color: [1, 1, 1, 1] }];
}

export const primitives = { box: () => quads(FACES), plane: () => quads([FACES[4]]), sphere: () => sphere() };

const COMP = { 5126: ["getFloat32", 4], 5125: ["getUint32", 4], 5123: ["getUint16", 2], 5121: ["getUint8", 1] };
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

export function parseGLB(buf, { normalize = true } = {}) {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error("not a GLB file");
  let off = 12, json, bin;
  while (off + 8 <= dv.byteLength) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, off + 8, len)));
    else if (type === 0x004e4942) bin = new DataView(buf, off + 8, len);
    off += 8 + len;
  }
  const read = (i) => {
    const a = json.accessors[i], bv = json.bufferViews[a.bufferView], n = SIZE[a.type];
    const [get, size] = COMP[a.componentType];
    // normalized integer data (often texture coordinates) maps to 0..1
    const scale = a.normalized ? { 5121: 1 / 255, 5123: 1 / 65535, 5125: 1 / 4294967295 }[a.componentType] || 1 : 1;
    const stride = bv.byteStride || n * size, base = (bv.byteOffset || 0) + (a.byteOffset || 0), out = [];
    for (let k = 0; k < a.count; k++) {
      const e = [];
      for (let c = 0; c < n; c++) e.push(bin[get](base + k * stride + c * size, true) * scale);
      out.push(n === 1 ? e[0] : e);
    }
    return out;
  };
  // A material's base-colour texture: the image's bytes (from a buffer view, or a data: URI).
  const textures = new Map();
  const textureOf = (mat) => {
    const ref = mat?.pbrMetallicRoughness?.baseColorTexture;
    if (!ref || !json.textures?.[ref.index]) return null;
    const tex = json.textures[ref.index], src = tex.source ?? tex.extensions?.EXT_texture_webp?.source ?? tex.extensions?.KHR_texture_basisu?.source;
    const img = json.images?.[src];
    if (!img || textures.has(src)) return textures.get(src) ?? null;
    let t = null;
    if (img.bufferView != null) {
      const bv = json.bufferViews[img.bufferView];
      t = { key: "img" + src, mime: img.mimeType || "image/png", bytes: new Uint8Array(bin.buffer, bin.byteOffset + (bv.byteOffset || 0), bv.byteLength).slice() };
    } else if (img.uri?.startsWith("data:")) {
      const [head, b64] = img.uri.split(","), raw = atob(b64), bytes = new Uint8Array(raw.length);
      for (let k = 0; k < raw.length; k++) bytes[k] = raw.charCodeAt(k);
      t = { key: "img" + src, mime: head.slice(5).split(";")[0], bytes };
    }
    textures.set(src, t);
    return t;
  };
  const parts = [];
  const visit = (ni, parent) => {
    const node = json.nodes[ni];
    const world = mul(parent, node.matrix || tqs(node.translation, node.rotation, node.scale));
    for (const pr of node.mesh != null ? json.meshes[node.mesh].primitives : []) {
      if ((pr.mode ?? 4) !== 4 || pr.attributes.POSITION == null) continue;
      const P = read(pr.attributes.POSITION), N = pr.attributes.NORMAL != null ? read(pr.attributes.NORMAL) : null;
      const mat = pr.material != null ? json.materials[pr.material] : null, texture = textureOf(mat);
      const uvSet = mat?.pbrMetallicRoughness?.baseColorTexture?.texCoord || 0, uvAttr = pr.attributes["TEXCOORD_" + uvSet] ?? pr.attributes.TEXCOORD_0;
      const U = uvAttr != null ? read(uvAttr) : null;
      const idx = pr.indices != null ? read(pr.indices) : P.map((_, i) => i);
      const v = [];
      for (let t = 0; t + 2 < idx.length; t += 3) {
        const tri = [idx[t], idx[t + 1], idx[t + 2]], pts = tri.map((i) => xformPoint(world, P[i]));
        const fn = N ? null : flatNormal(...pts);
        tri.forEach((i, k) => v.push(...pts[k], ...(N ? xformDir(world, N[i]) : fn), ...(U ? [U[i][0], 1 - U[i][1]] : [0, 0])));
      }
      const part = { data: new Float32Array(v), color: mat?.pbrMetallicRoughness?.baseColorFactor || [1, 1, 1, 1] };
      if (texture && U) part.texture = texture;
      parts.push(part);
    }
    (node.children || []).forEach((c) => visit(c, world));
  };
  const roots = json.scenes ? json.scenes[json.scene || 0].nodes : json.nodes.map((_, i) => i);
  roots.forEach((i) => visit(i, ident()));
  if (normalize) normalizeParts(parts);
  return parts;
}

// Centre the model on the origin and scale it so its largest side is 1 unit.
function normalizeParts(parts) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const { data } of parts)
    for (let i = 0; i < data.length; i += 8)
      for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], data[i + c]); hi[c] = Math.max(hi[c], data[i + c]); }
  const size = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 1, mid = lo.map((l, c) => (l + hi[c]) / 2);
  for (const { data } of parts)
    for (let i = 0; i < data.length; i += 8)
      for (let c = 0; c < 3; c++) data[i + c] = (data[i + c] - mid[c]) / size;
}
