// Helpers shared by the browser tests.
import { expect } from "@playwright/test";

// Fail a test on any page error or console error (warnings are collected but allowed).
export function watchErrors(page) {
  const errors = [], warnings = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => (m.type() === "error" ? errors.push(m.text()) : m.type() === "warning" && warnings.push(m.text())));
  return { errors, warnings, check: () => expect(errors, errors.join("\n")).toEqual([]) };
}

// The blank page with the built runtime; then add a spark's markup and wait for it to mount.
export async function blank(page) {
  await page.goto("/tests/e2e/pages/blank.html");
  await page.waitForFunction(() => window.Spark);
}
export async function addSpark(page, html, id = "t") {
  await page.evaluate(([html, id]) => {
    const wrap = document.createElement("div");
    wrap.id = id;
    wrap.innerHTML = html;
    document.body.append(wrap);
  }, [html, id]);
  await page.waitForFunction((id) => document.querySelector(`#${id} [data-spark], #${id} a`)?.__spark?.root, id);
  return page.evaluateHandle((id) => document.querySelector(`#${id} [data-spark], #${id} a`).__spark, id);
}
export const inlineSpark = (m, fallback = "") => `<figure data-spark>${fallback}<script type="application/spark+json">${JSON.stringify(m).replace(/</g, "\\u003c")}</script></figure>`;

// Seek a player and let a couple of frames render.
export async function seek(page, player, t) {
  await player.evaluate((p, t) => p.seek(t), t);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}
// A layer's rendered style.
export const layerStyle = (player, id) => player.evaluate((p, id) => {
  const l = p.layers.find((x) => x.id === id), s = l.node.style;
  return { opacity: +s.opacity, display: s.display, left: parseFloat(s.left), top: parseFloat(s.top), width: parseFloat(s.width), transform: s.transform, text: l.node.textContent };
}, id);

// Fraction of a WebGL scene canvas's pixels that are drawn (alpha > 0), read right after the player renders.
export const sceneCoverage = (player, layer = 0) => player.evaluate((p, i) => new Promise((resolve) => requestAnimationFrame(() => {
  const src = p.scenes[i].canvas, c = document.createElement("canvas");
  Object.assign(c, { width: 64, height: 36 });
  const ctx = c.getContext("2d");
  ctx.drawImage(src, 0, 0, 64, 36);
  const d = ctx.getImageData(0, 0, 64, 36).data;
  let n = 0;
  for (let k = 3; k < d.length; k += 4) n += d[k] > 8;
  resolve(n / (64 * 36));
})), layer);

export const frames = (page, n = 3) => page.evaluate((n) => new Promise((r) => { const f = () => (n-- > 0 ? requestAnimationFrame(f) : r()); f(); }), n);
