// Tiny column-major 4x4 matrix helpers (the layout WebGL expects).

export const ident = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export function mul(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
  return o;
}

export function perspective(fovDeg, aspect, near, far) {
  const t = 1 / Math.tan((fovDeg * Math.PI) / 360);
  return [t / aspect, 0, 0, 0, 0, t, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

export function lookAt(eye, target, up = [0, 1, 0]) {
  const z = norm(sub(eye, target)), x = norm(cross(up, z)), y = cross(z, x);
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1];
}

// Translation, Euler rotation (radians, applied X then Y then Z) and scale.
export function trs(p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) {
  if (typeof s === "number") s = [s, s, s];
  const [cx, cy, cz] = r.map(Math.cos), [sx, sy, sz] = r.map(Math.sin);
  return [
    cy * cz * s[0], cy * sz * s[0], -sy * s[0], 0,
    (sx * sy * cz - cx * sz) * s[1], (sx * sy * sz + cx * cz) * s[1], sx * cy * s[1], 0,
    (cx * sy * cz + sx * sz) * s[2], (cx * sy * sz - sx * cz) * s[2], cx * cy * s[2], 0,
    p[0], p[1], p[2], 1,
  ];
}

// glTF node transform: translation, quaternion [x, y, z, w], scale.
export function tqs(t = [0, 0, 0], q = [0, 0, 0, 1], s = [1, 1, 1]) {
  const [x, y, z, w] = q;
  return [
    (1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0,
    2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0,
    2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ];
}

export const xformPoint = (m, p) => [
  m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
  m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
  m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
];
export const xformDir = (m, d) => norm([
  m[0] * d[0] + m[4] * d[1] + m[8] * d[2],
  m[1] * d[0] + m[5] * d[1] + m[9] * d[2],
  m[2] * d[0] + m[6] * d[1] + m[10] * d[2],
]);
export const flatNormal = (a, b, c) => norm(cross(sub(b, a), sub(c, a)));

// Clip-space coordinates [x, y, z, w] of a world point.
export const project = (m, p) => [0, 1, 2, 3].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);

// CSS matrix3d() taking the axis-aligned rectangle src (corners TL, TR, BR, BL) onto the quad dst.
// Square-to-quad mapping after Heckbert, then pre-composed with the rectangle-to-square scale.
export function homography(src, dst) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = dst;
  const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2, sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
  const den = dx1 * dy2 - dx2 * dy1;
  if (!den) return null;
  const g = (sx * dy2 - dx2 * sy) / den, h = (dx1 * sy - sx * dy1) / den;
  const a = x1 - x0 + g * x1, b = x3 - x0 + h * x3, d = y1 - y0 + g * y1, e = y3 - y0 + h * y3;
  const rx = src[0][0], ry = src[0][1], rw = src[1][0] - rx, rh = src[3][1] - ry;
  const m = [a / rw, d / rw, 0, g / rw, b / rh, e / rh, 0, h / rh, 0, 0, 1, 0,
    x0 - (a * rx) / rw - (b * ry) / rh, y0 - (d * rx) / rw - (e * ry) / rh, 0, 1 - (g * rx) / rw - (h * ry) / rh];
  return `matrix3d(${m.join(",")})`;
}
