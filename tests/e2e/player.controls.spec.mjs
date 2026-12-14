// The player's controls: precedence, buttons and keys, full screen, Explore/navigation and world space.
import { test, expect } from "@playwright/test";
import { blank, addSpark, inlineSpark, seek, frames } from "./helpers.mjs";

const SCENE = (controls) => ({
  spark: 1, size: [640, 360], duration: 6, controls,
  layers: [
    { id: "s", scene: { camera: { position: [0, 0, 4], target: [0, 0, 0] }, nodes: [{ id: "b", mesh: "box" }] } },
    { id: "hud", text: "HUD", x: 10, y: 10, w: 100, h: 40 },
    { id: "label", text: "world", space: "world", x: 270, y: 160, w: 100, h: 40 },
  ],
  timeline: [],
});
const buttons = (page) => page.locator("#t .spark-bar button").evaluateAll((bs) => bs.map((b) => b.getAttribute("aria-label")));
const key = (page, type, code, key) => page.evaluate(([type, code, key]) => document.querySelector("#t .spark-player").dispatchEvent(new KeyboardEvent(type, { code, key, bubbles: true })), [type, code, key]);

test.describe("controls", () => {
  test("only play/seek by default; page meta, manifest and embed attribute layer on top", async ({ page }) => {
    await blank(page);
    await addSpark(page, inlineSpark(SCENE()));
    expect(await buttons(page)).toEqual(["Play or pause (space)"]);
    await page.evaluate(() => document.head.insertAdjacentHTML("beforeend", '<meta name="spark-controls" content="fullscreen volume">'));
    await addSpark(page, inlineSpark(SCENE({ navigate: true })).replace("<figure data-spark", '<figure data-spark data-spark-controls="-volume"'), "t2");
    const b2 = await page.locator("#t2 .spark-bar button").evaluateAll((bs) => bs.map((b) => b.getAttribute("aria-label")));
    expect(b2).toEqual(["Play or pause (space)", "Back to the authored camera", "Full screen (f)"]);
    await expect(page.locator("#t2 .spark-explore")).toHaveCount(1);
  });

  test("Space plays and pauses; M mutes; clicking the stage plays (but never captures the mouse)", async ({ page }) => {
    await blank(page);
    const p = await addSpark(page, inlineSpark(SCENE({ volume: true, navigate: true })));
    await page.locator("#t .spark-player").focus();
    await key(page, "keydown", "Space", " ");
    expect(await p.evaluate((p) => p.playing)).toBe(true);
    await key(page, "keydown", "Space", " ");
    expect(await p.evaluate((p) => p.playing)).toBe(false);
    await key(page, "keydown", "KeyM", "m");
    expect(await p.evaluate((p) => p.muted)).toBe(true);
    await page.locator("#t .spark-stage").click({ position: { x: 60, y: 300 } }); // away from the centre buttons
    expect(await p.evaluate((p) => [p.playing, p.nav.exploring])).toEqual([true, false]);
  });

  test("the big centre buttons show on hover: play and, for navigable scenes, Explore", async ({ page }) => {
    await blank(page);
    await addSpark(page, inlineSpark(SCENE({ navigate: true })));
    await page.locator("#t .spark-player").hover();
    await expect(page.locator("#t .spark-center")).toHaveCSS("opacity", "1");
    await expect(page.locator("#t .spark-center button")).toHaveCount(2);
  });

  test("full screen: the real thing where allowed", async ({ page }) => {
    await blank(page);
    await addSpark(page, inlineSpark(SCENE({ fullscreen: true })));
    await page.locator("#t button[aria-label^='Full screen']").click();
    await expect.poll(() => page.evaluate(() => document.fullscreenElement?.className || "")).toContain("spark-player");
  });

  test("full screen: fills the frame where a sandbox blocks it, and Esc restores", async ({ page }) => {
    await page.setContent(`<iframe src="http://localhost:4173/tests/e2e/pages/blank.html" sandbox="allow-scripts allow-same-origin" allow="fullscreen 'none'" style="width:900px;height:600px;border:0"></iframe>`);
    const frame = page.frames()[1];
    await frame.waitForFunction(() => window.Spark);
    await frame.evaluate((html) => (document.body.insertAdjacentHTML("beforeend", `<div id="t">${html}</div>`)), inlineSpark(SCENE({ fullscreen: true })));
    await frame.waitForFunction(() => document.querySelector("#t figure").__spark?.root);
    await frame.locator("#t button[aria-label^='Full screen']").click();
    await expect(frame.locator("#t .spark-player")).toHaveClass(/spark-maxed/);
    expect(await frame.evaluate(() => document.querySelector("#t .spark-player").clientWidth)).toBe(900);
    await frame.locator("#t .spark-player").press("Escape");
    await expect(frame.locator("#t .spark-player")).not.toHaveClass(/spark-maxed/);
  });

  test("Explore captures the mouse; drag-to-look takes over where pointer lock fails", async ({ page }) => {
    await blank(page);
    const p = await addSpark(page, inlineSpark(SCENE({ navigate: true })));
    await page.locator("#t .spark-player").hover();
    await page.locator("#t .spark-explore").click();
    await expect.poll(() => p.evaluate((p) => [p.nav.exploring, p.nav.locked])).toEqual([true, true]);
    await page.evaluate(() => document.exitPointerLock());
    await expect.poll(() => p.evaluate((p) => p.nav.exploring)).toBe(false);
    // Simulate a page that refuses pointer lock.
    await p.evaluate((p) => { p.stage.requestPointerLock = () => Promise.reject(new Error("blocked")); });
    await page.locator("#t .spark-player").hover();
    await page.locator("#t .spark-explore").click();
    await expect.poll(() => p.evaluate((p) => [p.nav.exploring, p.nav.dragLook])).toEqual([true, true]);
    const box = await page.locator("#t .spark-stage").boundingBox();
    const yaw0 = await p.evaluate((p) => p.nav.yaw ?? 0); // mouse moves while captured above may already have turned it
    await page.mouse.move(box.x + 200, box.y + 150);
    await page.mouse.down();
    await page.mouse.move(box.x + 320, box.y + 150, { steps: 6 });
    await page.mouse.up();
    expect(await p.evaluate((p) => p.nav.yaw)).toBeCloseTo(yaw0 + 120 * 0.0025, 3); // dragging right turns right
    await key(page, "keydown", "Escape", "Escape");
    expect(await p.evaluate((p) => p.nav.exploring)).toBe(false);
  });

  test("navigation keys go by physical key (Dvorak-safe): A/D strafe, Q/E turn, W/S move, R/F fly", async ({ page }) => {
    await blank(page);
    const p = await addSpark(page, inlineSpark(SCENE({ navigate: true })));
    await page.locator("#t .spark-player").focus();
    const hold = async (code, chr) => {
      await key(page, "keydown", code, chr);
      await page.waitForTimeout(300);
      await key(page, "keyup", code, chr);
      return p.evaluate((p) => ({ pos: p.nav.pos.map((v) => +v.toFixed(2)), yaw: +p.nav.yaw.toFixed(3) }));
    };
    let s = await hold("KeyA", "a"); // Dvorak 'a' is on the same key
    expect(s.yaw).toBe(0);
    expect(s.pos[0]).toBeLessThan(0);
    s = await hold("KeyQ", "'"); // Dvorak types an apostrophe on the Q key
    expect(s.yaw).toBeLessThan(0);
    const before = s.pos;
    s = await hold("KeyR", "p");
    expect(s.pos[1]).toBeGreaterThan(before[1]);
    s = await hold("KeyW", ",");
    expect(Math.hypot(s.pos[0] - before[0], s.pos[2] - before[2])).toBeGreaterThan(0.2);
    expect(await p.evaluate((p) => p.nav.active)).toBe(true);
    await page.locator("#t button[aria-label='Back to the authored camera']").click();
    expect(await p.evaluate((p) => p.nav.active)).toBe(false);
  });

  test("world layers move with the camera; overlays stay put", async ({ page }) => {
    await blank(page);
    const p = await addSpark(page, inlineSpark(SCENE({ navigate: true })));
    await seek(page, p, 0);
    const read = () => p.evaluate((p) => ({ world: p.layers.find((l) => l.id === "label").wrap.style.transform, hud: p.layers.find((l) => l.id === "hud").node.getBoundingClientRect().x }));
    const a = await read();
    await page.locator("#t .spark-player").focus();
    await key(page, "keydown", "KeyD", "e");
    await page.waitForTimeout(400);
    await key(page, "keyup", "KeyD", "e");
    await frames(page);
    const b = await read();
    expect(b.world).not.toBe(a.world);
    expect(b.hud).toBe(a.hud);
  });

  test("ui: false players have no controls of their own", async ({ page }) => {
    await blank(page);
    const n = await page.evaluate(() => {
      const h = document.createElement("div");
      document.body.append(h);
      new Spark.Player({ spark: 1, controls: { volume: true, fullscreen: true }, layers: [{ id: "t", text: "x" }] }, h, { ui: false });
      return [h.querySelectorAll(".spark-bar").length, h.querySelectorAll(".spark-center").length];
    });
    expect(n).toEqual([0, 0]);
  });
});
