import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { ident, mul, perspective, lookAt, trs, tqs, xformPoint, project, homography, norm } from "../../src/math.js";
import { anchorPlane, placeOnPlane } from "../../src/world.js";
import { near } from "./helpers.mjs";

const close = (a, b, eps = 1e-6) => a.every((v, i) => near(v, b[i], eps));
// Apply a CSS matrix3d (column-major) to a 2-D point.
function apply(css, [x, y]) {
  const m = css.slice(9, -1).split(",").map(Number);
  const X = m[0] * x + m[4] * y + m[12], Y = m[1] * x + m[5] * y + m[13], W = m[3] * x + m[7] * y + m[15];
  return [X / W, Y / W];
}

describe("matrices", () => {
  test("identity is neutral", () => assert.ok(close(mul(ident(), trs([1, 2, 3])), trs([1, 2, 3]))));
  test("trs translates, scales and rotates (Y by 90°: +x -> -z)", () => {
    assert.ok(close(xformPoint(trs([1, 2, 3]), [0, 0, 0]), [1, 2, 3]));
    assert.ok(close(xformPoint(trs([0, 0, 0], [0, 0, 0], 2), [1, 1, 1]), [2, 2, 2]));
    assert.ok(close(xformPoint(trs([0, 0, 0], [0, Math.PI / 2, 0]), [1, 0, 0]), [0, 0, -1]));
  });
  test("tqs matches trs for the same rotation", () => {
    const a = Math.PI / 3, q = [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
    assert.ok(close(tqs([1, 0, 0], q, [1, 1, 1]), trs([1, 0, 0], [0, a, 0], 1)));
  });
  test("lookAt puts the target straight ahead (-z in view space)", () => {
    const v = lookAt([0, 0, 5], [0, 0, 0]);
    assert.ok(close(xformPoint(v, [0, 0, 0]), [0, 0, -5]));
  });
  test("perspective maps the near plane to -1 and the far plane to +1", () => {
    const p = perspective(60, 1, 1, 100);
    const n = project(p, [0, 0, -1]), f = project(p, [0, 0, -100]);
    assert.ok(near(n[2] / n[3], -1) && near(f[2] / f[3], 1));
  });
  test("norm makes unit vectors", () => assert.ok(near(Math.hypot(...norm([3, 4, 12])), 1)));
});

describe("homography (world-space layers)", () => {
  test("maps the source rectangle's corners onto the quad exactly", () => {
    const src = [[100, 50], [300, 50], [300, 200], [100, 200]], dst = [[110, 60], [320, 40], [330, 230], [90, 210]];
    const css = homography(src, dst);
    src.forEach((p, i) => assert.ok(close(apply(css, p), dst[i], 1e-6), `corner ${i}`));
  });
  test("identity when the quad is the rectangle", () => {
    const r = [[0, 0], [10, 0], [10, 5], [0, 5]];
    assert.ok(close(apply(homography(r, r), [3, 4]), [3, 4]));
  });
  test("degenerate quads give null", () => assert.equal(homography([[0, 0], [1, 0], [1, 1], [0, 1]], [[0, 0], [0, 0], [0, 0], [0, 0]]), null));
});

describe("world planes", () => {
  const box = { x: 0, y: 0, w: 960, h: 540 }, cam = { position: [0, 0, 4], target: [0, 0, 0], fov: 50 };
  test("the stage centre anchors at the camera target", () => assert.ok(close(anchorPlane(cam, box)(480, 270), [0, 0, 0])));
  test("depth moves the plane along the view direction", () => assert.ok(close(anchorPlane(cam, box, 6)(480, 270), [0, 0, -2])));
  test("seen through the anchoring camera, a layer stays where it was", () => {
    const plane = anchorPlane(cam, box), s = { x: 100, y: 80, w: 200, h: 120, scale: 1 };
    const css = placeOnPlane(plane, s, cam, box);
    assert.ok(close(apply(css, [100, 80]), [100, 80], 1e-3) && close(apply(css, [300, 200]), [300, 200], 1e-3));
  });
  test("moving the camera right shifts the layer left on screen", () => {
    const plane = anchorPlane(cam, box), s = { x: 430, y: 220, w: 100, h: 100, scale: 1 };
    const css = placeOnPlane(plane, s, { ...cam, position: [1, 0, 4], target: [1, 0, 0] }, box);
    assert.ok(apply(css, [480, 270])[0] < 480);
  });
  test("a layer behind the camera is hidden (null)", () => {
    const plane = anchorPlane(cam, box), s = { x: 430, y: 220, w: 100, h: 100, scale: 1 };
    assert.equal(placeOnPlane(plane, s, { position: [0, 0, -3], target: [0, 0, -10] }, box), null);
  });
});
