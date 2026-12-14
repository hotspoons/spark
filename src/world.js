// World-space 2-D layers ("space": "world"). The layer is pinned to a plane in the 3-D scene, exactly
// where it appears through the camera at its anchor time (0 by default), `depth` units in front of that
// camera (by default, as far as the camera's target). It then moves, scales and foreshortens like scene
// geometry as the camera moves or is navigated, while staying a crisp DOM element.
import { mul, perspective, lookAt, norm, project, homography } from "./math.js";

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// Returns (stageX, stageY) -> world point on the layer's plane.
export function anchorPlane(cam = {}, box, depth) {
  const pos = cam.position || [0, 0, 4], tgt = cam.target || [0, 0, 0];
  const off = [tgt[0] - pos[0], tgt[1] - pos[1], tgt[2] - pos[2]];
  const f = norm(off), d = depth ?? Math.hypot(...off);
  const r = norm(cross(f, [0, 1, 0])), u = cross(r, f);
  const hh = d * Math.tan(((cam.fov || 50) * Math.PI) / 360), hw = (hh * box.w) / box.h;
  const c = pos.map((p, i) => p + f[i] * d);
  return (sx, sy) => {
    const nx = ((sx - box.x) / box.w) * 2 - 1, ny = 1 - ((sy - box.y) / box.h) * 2;
    return c.map((v, i) => v + r[i] * nx * hw + u[i] * ny * hh);
  };
}

// The CSS transform that puts layer state `s` (on `plane`) where camera `cam` sees it inside the
// scene box, or null when part of the layer is behind the camera.
export function placeOnPlane(plane, s, cam = {}, box) {
  const pv = mul(perspective(cam.fov || 50, box.w / box.h, 0.05, 200), lookAt(cam.position || [0, 0, 4], cam.target || [0, 0, 0]));
  const cx = s.x + s.w / 2, cy = s.y + s.h / 2, hw = Math.max(1, (s.w * s.scale) / 2), hh = Math.max(1, (s.h * s.scale) / 2);
  const src = [[cx - hw, cy - hh], [cx + hw, cy - hh], [cx + hw, cy + hh], [cx - hw, cy + hh]];
  const dst = [];
  for (const [x, y] of src) {
    const c = project(pv, plane(x, y));
    if (c[3] < 0.05) return null;
    dst.push([box.x + ((c[0] / c[3] + 1) / 2) * box.w, box.y + ((1 - c[1] / c[3]) / 2) * box.h]);
  }
  return homography(src, dst);
}
