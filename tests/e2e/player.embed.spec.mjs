// The player: every way to embed a spark, the no-JavaScript fallback, and the timeline as rendered.
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { watchErrors, blank, addSpark, inlineSpark, seek, layerStyle, sceneCoverage, frames } from "./helpers.mjs";

const gen = (f) => readFileSync(new URL(`../fixtures/generated/${f}`, import.meta.url));
const b64 = (buf) => Buffer.from(buf).toString("base64");
const TEXT = { spark: 1, title: "Text", size: [320, 180], duration: 4, layers: [{ id: "t", text: "hello" }], timeline: [] };

test.describe("embedding", () => {
  test("the demo gallery mounts every spark without errors", async ({ page }) => {
    const w = watchErrors(page);
    await page.goto("/dist/spark-demo.html");
    await page.waitForFunction(() => [...document.querySelectorAll("[data-spark]")].every((e) => e.__spark?.root));
    const titles = await page.evaluate(() => [...document.querySelectorAll("[data-spark]")].map((e) => e.__spark.m.title));
    expect(titles).toEqual(["Spark Media demo", "Overlay vs world", "On the beat", "GIFs on the show clock", "Easing curves", "Inline assets", "A whole spark in data-spark", "A zipped spark"]);
    await expect(page.locator(".spark-link .spark-player")).toHaveCount(1);
    await expect(page.locator("figure[data-spark-off] img").first()).toBeVisible();
    w.check();
  });

  test("inline <script type=application/spark+json>", async ({ page }) => {
    await blank(page);
    const p = await addSpark(page, inlineSpark(TEXT));
    expect(await p.evaluate((p) => p.m.title)).toBe("Text");
  });

  for (const [name, attr] of [
    ["URL to a manifest (assets relative to it)", "/tests/fixtures/generated/show.spark.json"],
    ["URL to a zip", "/tests/fixtures/generated/show.zip"],
    ["data:application/json;base64", () => "data:application/json;base64," + b64(JSON.stringify(TEXT))],
    ["data:text/plain;base64", () => "data:text/plain;base64," + b64(JSON.stringify(TEXT))],
    ["percent-encoded data:application/json", () => "data:application/json," + encodeURIComponent(JSON.stringify({ ...TEXT, title: "Ünïcode ✦" }))],
    ["data:application/zip;base64", () => "data:application/zip;base64," + b64(gen("show.zip"))],
  ]) {
    test(`data-spark = ${name}`, async ({ page }) => {
      const w = watchErrors(page);
      await blank(page);
      const value = typeof attr === "function" ? attr() : attr;
      const p = await addSpark(page, `<figure data-spark="${value}"><p>fallback</p></figure>`);
      const info = await p.evaluate((p) => ({ title: p.m.title, assets: Object.values(p.assets).map((a) => [a.type, a.src.slice(0, 5)]) }));
      expect(info.title).toMatch(/By URL|Zipped|Text|Ünïcode ✦/);
      if (name.includes("zip")) {
        expect(info.assets).toEqual([["image", "blob:"], ["image", "blob:"], ["model", "blob:"]]);
        await expect.poll(() => sceneCoverage(p)).toBeGreaterThan(0.02); // the zipped GLB and GIF-textured box draw
      }
      if (name.startsWith("URL to a manifest")) expect(info.assets[0][1]).toBe("http:");
      await expect(page.locator("#t figure > p")).toBeHidden(); // fallback hidden once the player is up
      w.check();
    });
  }

  test("#spark= links become players; anywhere else they stay links", async ({ page }) => {
    await blank(page);
    const hash = await page.evaluate((m) => Spark.encode(m), TEXT);
    const p = await addSpark(page, `<a href="https://example.com/#spark=${hash}">watch</a>`);
    expect(await p.evaluate((p) => p.m.title)).toBe("Text");
    await expect(page.locator("#t a")).toBeHidden();
  });

  test("data-spark-off stays plain media; a broken manifest leaves the fallback (no harm, no foul)", async ({ page }) => {
    const w = watchErrors(page);
    await blank(page);
    await page.evaluate(() => (document.body.innerHTML += `
      <figure id="off" data-spark-off><img src="/assets/tiny.png"><script type="application/spark+json">{"layers":[]}</script></figure>
      <figure id="broken" data-spark><img src="/assets/tiny.png"><script type="application/spark+json">{ not json</script></figure>`));
    await frames(page, 5);
    await expect(page.locator("#off img")).toBeVisible();
    await expect(page.locator("#broken img")).toBeVisible();
    await expect(page.locator(".spark-player")).toHaveCount(0);
    expect(w.warnings.join()).toMatch(/left as plain media/);
  });

  test("sparks added later (comments, chat) mount by themselves", async ({ page }) => {
    await blank(page);
    for (let i = 0; i < 3; i++) await addSpark(page, inlineSpark({ ...TEXT, title: "late " + i }), "late" + i);
    await expect(page.locator(".spark-player")).toHaveCount(3);
  });

  test("Spark.toDataUri / decode round-trip", async ({ page }) => {
    await blank(page);
    const uri = await page.evaluate((m) => Spark.toDataUri(m), TEXT);
    expect(uri.startsWith("data:application/json;base64,")).toBe(true);
    const p = await addSpark(page, `<figure data-spark="${uri}"></figure>`);
    expect(await p.evaluate((p) => p.m.layers[0].text)).toBe("hello");
  });
});

test("without JavaScript a spark is just its media", async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false });
  const page = await ctx.newPage();
  await page.goto("/dist/spark-demo.html");
  const fig = page.locator("#demo");
  await expect(fig.locator("img").first()).toBeVisible();
  await expect(fig.locator("video")).toBeVisible();
  await expect(fig.locator("audio")).toBeVisible();
  await expect(fig.locator("a[download]")).toBeVisible();
  await expect(page.locator(".spark-player")).toHaveCount(0);
  await ctx.close();
});

test.describe("timeline", () => {
  const M = {
    spark: 1, size: [400, 200], duration: 6, background: "#000",
    layers: [
      { id: "box", text: "A", x: 10, y: 20, w: 100, h: 50, opacity: 0.5, visible: false },
      { id: "cap", text: "one" },
    ],
    timeline: [
      { at: 1, do: "show", target: "box" },
      { at: 1, do: "tween", target: "box", dur: 2, ease: "linear", to: { x: 110, opacity: 1, rotate: 90, scale: 2 } },
      { at: 2, do: "set", target: "cap", to: { text: "two" } },
      { at: 3, do: "tween", target: "box", dur: 1, ease: "linear", to: { alpha: 0 } },
      { at: 5, do: "hide", target: "box" },
    ],
  };
  test("layers render the state at the seeked time", async ({ page }) => {
    await blank(page);
    const p = await addSpark(page, inlineSpark(M));
    await seek(page, p, 0.5);
    expect((await layerStyle(p, "box")).display).toBe("none");
    expect((await layerStyle(p, "cap")).text).toBe("one");
    await seek(page, p, 2);
    const s = await layerStyle(p, "box");
    expect(s.display).toBe("");
    expect(s.left).toBeCloseTo(60, 1);
    expect(s.opacity).toBeCloseTo(0.75, 2);
    expect(s.transform).toBe("rotate(45deg) scale(1.5)");
    expect((await layerStyle(p, "cap")).text).toBe("two");
    await seek(page, p, 3.5); // alpha multiplies opacity (a fade that doesn't touch opacity keys)
    expect((await layerStyle(p, "box")).opacity).toBeCloseTo(0.5, 2);
    await seek(page, p, 5.5);
    expect((await layerStyle(p, "box")).display).toBe("none");
  });

  test("tweens of props that were never set start from their defaults (a lone fade-out fades, not cuts)", async ({ page }) => {
    await blank(page);
    const p = await addSpark(page, inlineSpark({ spark: 1, duration: 4, layers: [{ id: "a", text: "x" }, { id: "s", scene: { nodes: [{ id: "n" }] } }],
      timeline: [{ at: 1, do: "tween", target: "a", dur: 2, ease: "linear", to: { alpha: 0 } }, { at: 1, do: "tween", target: "s.camera", dur: 2, ease: "linear", to: { fov: 30 } }] }));
    await seek(page, p, 2);
    expect((await layerStyle(p, "a")).opacity).toBeCloseTo(0.5, 2);
  });

  test("playing advances the clock, loops and fires cues in order", async ({ page }) => {
    await blank(page);
    const p = await addSpark(page, inlineSpark({ spark: 1, duration: 1, loop: true, layers: [{ id: "t", text: "x" }], timeline: [{ at: 0.2, do: "cue", name: "a" }, { at: 0.7, do: "cue", name: "b" }] }));
    await page.evaluate(() => { window.cues = []; document.querySelector("#t figure").addEventListener("spark:cue", (e) => cues.push(e.detail.name)); });
    await p.evaluate((p) => p.play());
    await page.waitForFunction(() => cues.length >= 4, null, { timeout: 8000 });
    expect((await page.evaluate(() => cues)).slice(0, 4)).toEqual(["a", "b", "a", "b"]);
  });

  test("without loop it pauses at the end", async ({ page }) => {
    await blank(page);
    const p = await addSpark(page, inlineSpark({ spark: 1, duration: 0.5, layers: [{ id: "t", text: "x" }], timeline: [] }));
    await p.evaluate((p) => p.play());
    await expect.poll(() => p.evaluate((p) => [p.playing, p.T])).toEqual([false, 0.5]);
  });

  test("media: trims play from the in-point, stop pauses, and levels multiply", async ({ page }) => {
    await blank(page);
    const p = await addSpark(page, inlineSpark({
      spark: 1, duration: 6, controls: { volume: true },
      assets: { v: { src: "/tests/fixtures/generated/media/av.mp4", volume: 0.5 } },
      layers: [{ id: "v", asset: "v", volume: 0.8 }],
      timeline: [{ at: 1, do: "play", target: "v", from: 0.5 }, { at: 1, do: "set", target: "v", to: { fade: 0.5 } }, { at: 1.8, do: "stop", target: "v" }],
    }));
    await page.waitForFunction((id) => document.querySelector("#t video").readyState >= 2, null);
    await seek(page, p, 1.4);
    await expect.poll(() => p.evaluate((p) => +p.assets.v.el.currentTime.toFixed(2))).toBeCloseTo(0.9, 1);
    expect(await p.evaluate((p) => +p.assets.v.el.volume.toFixed(3))).toBe(0.2); // 0.5 × 0.8 × 0.5
    await p.evaluate((p) => (p.volume = 0.5));
    await frames(page);
    expect(await p.evaluate((p) => +p.assets.v.el.volume.toFixed(3))).toBe(0.1);
    await p.evaluate((p) => (p.muted = true));
    await frames(page);
    expect(await p.evaluate((p) => p.assets.v.el.muted)).toBe(true);
    await p.evaluate((p) => { p.seek(1.2); p.play(); });
    await page.waitForFunction(() => document.querySelector("#t figure").__spark.T > 1.95);
    await expect.poll(() => p.evaluate((p) => p.assets.v.el.paused)).toBe(true);
  });

  test("GIFs follow the show's clock: hold while paused, jump when seeked", async ({ page }) => {
    await blank(page);
    const p = await addSpark(page, inlineSpark({ spark: 1, duration: 4, assets: { g: "/assets/loop.gif" }, layers: [{ id: "g", asset: "g" }], timeline: [{ at: 1, do: "play", target: "g" }] }));
    await page.waitForFunction(() => document.querySelector("#t figure").__spark.assets.g.gif.frames);
    await seek(page, p, 0.5);
    expect(await p.evaluate((p) => p.assets.g.gif.frame)).toBe(0); // before its play event
    await seek(page, p, 1.55);
    expect(await p.evaluate((p) => p.assets.g.gif.frame)).toBe(5);
    await page.waitForTimeout(400);
    expect(await p.evaluate((p) => p.assets.g.gif.frame)).toBe(5); // paused: holds
    await seek(page, p, 3.05); // 2.05 s in: loops to frame 0
    expect(await p.evaluate((p) => p.assets.g.gif.frame)).toBe(0);
  });

  test("3-D nodes draw, hide by their time span, and fade with alpha", async ({ page }) => {
    await blank(page);
    const p = await addSpark(page, inlineSpark({
      spark: 1, size: [320, 180], duration: 6,
      layers: [{ id: "s", scene: { camera: { position: [0, 0, 3] }, nodes: [{ id: "b", mesh: "box", color: "#ff0000", scale: 1.4, visible: false }] } }],
      timeline: [{ at: 1, do: "show", target: "s.b" }, { at: 1, do: "set", target: "s.b", to: { alpha: 0 } }, { at: 1, do: "tween", target: "s.b", dur: 2, ease: "linear", to: { alpha: 1 } }, { at: 5, do: "hide", target: "s.b" }],
    }));
    await seek(page, p, 0.5);
    expect(await sceneCoverage(p)).toBe(0);
    await seek(page, p, 4);
    const full = await sceneCoverage(p);
    expect(full).toBeGreaterThan(0.1);
    await seek(page, p, 5.5);
    expect(await sceneCoverage(p)).toBe(0);
  });

  test("the stage re-fits when the player's box resizes (even from zero width)", async ({ page }) => {
    await blank(page);
    const r = await page.evaluate(async () => {
      const h = document.createElement("div");
      h.style.width = "0px";
      document.body.append(h);
      const p = new Spark.Player({ spark: 1, size: [960, 540], layers: [{ id: "t", text: "x" }] }, h);
      h.style.width = "800px";
      await new Promise((ok) => setTimeout(ok, 200));
      return [p.stage.getBoundingClientRect().width, p.root.getBoundingClientRect().height];
    });
    expect(r).toEqual([800, 450]);
  });

  test("destroy() removes the player, stops media and frees the GL context", async ({ page }) => {
    await blank(page);
    const p = await addSpark(page, inlineSpark({ spark: 1, layers: [{ id: "s", scene: { nodes: [{ id: "b" }] } }] }));
    const lost = await p.evaluate((p) => { const gl = p.scenes[0].gl.gl; p.destroy(); return new Promise((r) => setTimeout(() => r(gl.isContextLost()), 50)); });
    expect(lost).toBe(true);
    await expect(page.locator(".spark-player")).toHaveCount(0);
  });

  test("inside a web component's shadow root, the player brings its stylesheet along", async ({ page }) => {
    await blank(page);
    const ok = await page.evaluate(async () => {
      class X extends HTMLElement { constructor() { super(); this.attachShadow({ mode: "open" }).innerHTML = "<div id=h></div>"; } }
      customElements.define("x-host", X);
      const el = document.createElement("x-host");
      document.body.append(el);
      new Spark.Player({ spark: 1, layers: [{ id: "t", text: "x" }] }, el.shadowRoot.getElementById("h"));
      await new Promise((r) => requestAnimationFrame(r));
      const root = el.shadowRoot.querySelector(".spark-player");
      return { css: !!el.shadowRoot.getElementById("spark-css"), position: getComputedStyle(root).position };
    });
    expect(ok).toEqual({ css: true, position: "relative" });
  });
});
