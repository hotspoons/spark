// Editor: the timeline. Everything is done with the mouse and keyboard; results are read from the project
// and from the live preview player.
import { test, expect } from "@playwright/test";
import { openEditor, ed, clips, samples, zoom, clipEl, drag, box, menuItems, menuPick, physicalKey, laneOf, headOf } from "./editor-helpers.mjs";

// A project with a 4 s image clip at 0 and the 5 s video at 6 on Video 1, and the jingle on Audio 1.
async function setup(page) {
  await openEditor(page);
  const ids = await samples(page);
  const c = await ed(page, (p, s, a, ids) => {
    const img = a.addClip(ids.poster, null, 0);
    s.update((d) => (d.tracks[0].clips[0].dur = 4));
    const vid = a.addClip(ids.clip, s.project.tracks[0].id, 6);
    const aud = a.addClip(ids.jingle, null, 0);
    s.update((d) => (d.duration = 12));
    s.select(null);
    return { img: img.id, vid: vid.id, aud: aud.id };
  }, ids);
  return { ids, c, z: await zoom(page) };
}
const clip = (page, id) => ed(page, (p, s, a, id) => p.tracks.flatMap((t) => t.clips.map((c) => ({ ...c, track: t.name }))).find((c) => c.id === id), id);
const lower = (b) => [b.x + b.width / 2, b.y + b.height - 8]; // below the fade triangles and gain strip

test.describe("clips", () => {
  test("dragging a clip moves it and snaps to other clips' edges (Alt bypasses)", async ({ page }) => {
    const { c, z } = await setup(page);
    let b = await box(clipEl(page, c.vid));
    await drag(page, ...lower(b), -1.92 * z); // 6 → ~4.08, within snap range of the image's end (4)
    expect((await clip(page, c.vid)).start).toBe(4);
    b = await box(clipEl(page, c.vid));
    await drag(page, ...lower(b), 0.08 * z, 0, { alt: true });
    expect((await clip(page, c.vid)).start).toBeCloseTo(4.08, 1);
  });

  test("dragging a clip onto another track of the same kind moves it there; never onto the audio track", async ({ page }) => {
    const { c } = await setup(page);
    await ed(page, (p, s, a) => a.addTrack("visual"));
    const b = await box(clipEl(page, c.img));
    const dest = await box(laneOf(page, "Video 2"));
    await drag(page, ...lower(b), 0, dest.y + dest.height / 2 - lower(b)[1]);
    expect((await clip(page, c.img)).track).toBe("Video 2");
    const aud = await box(laneOf(page, "Audio 1"));
    const b2 = await box(clipEl(page, c.img));
    await drag(page, ...lower(b2), 0, aud.y + aud.height / 2 - lower(b2)[1]);
    expect((await clip(page, c.img)).track).not.toBe("Audio 1");
  });

  test("trimming: the right edge shortens; the left edge moves the start and the in-point; video can't outrun its file", async ({ page }) => {
    const { c, z } = await setup(page);
    let b = await box(clipEl(page, c.vid).locator(".edge.r"));
    await drag(page, b.x + 3, b.y + b.height - 6, -1 * z);
    expect((await clip(page, c.vid)).dur).toBeCloseTo(4, 2);
    b = await box(clipEl(page, c.vid).locator(".edge.l"));
    await drag(page, b.x + 2, b.y + b.height - 6, 0.5 * z, 0, { alt: true });
    const v = await clip(page, c.vid);
    expect([v.start, v.dur, v.in].map((x) => +x.toFixed(2))).toEqual([6.5, 3.5, 0.5]);
    b = await box(clipEl(page, c.vid).locator(".edge.r"));
    await drag(page, b.x + 3, b.y + b.height - 6, 5 * z, 0, { alt: true }); // try to stretch past the file's end
    expect((await clip(page, c.vid)).dur).toBeCloseTo(4.5, 2); // 5 s file − 0.5 s in-point
  });

  test("a looping clip can run longer than its file", async ({ page }) => {
    const { c, z } = await setup(page);
    await ed(page, (p, s, a, id) => s.update((d) => (d.tracks[0].clips.find((x) => x.id === id).loop = true)), c.vid);
    const b = await box(clipEl(page, c.vid).locator(".edge.r"));
    await drag(page, b.x + 3, b.y + b.height - 6, 3 * z, 0, { alt: true });
    expect((await clip(page, c.vid)).dur).toBeCloseTo(8, 1);
  });

  test("S splits at the playhead (by physical key), Ctrl+D duplicates, Delete removes, Ctrl+Z / Ctrl+Shift+Z undo and redo", async ({ page }) => {
    const { c } = await setup(page);
    await ed(page, (p, s, a, id) => { s.select({ kind: "clip", id }); s.seek(8); }, c.vid);
    await physicalKey(page, "KeyS", "o"); // Dvorak: the S key types "o"
    let vids = (await clips(page)).filter((x) => x.media && x.trackType === "visual" && x.id !== c.img);
    expect(vids.map((x) => [x.start, +x.dur.toFixed(2), +x.in.toFixed(2)])).toEqual([[6, 2, 0], [8, 3, 2]]);
    await physicalKey(page, "KeyD", "e", { ctrlKey: true });
    expect((await clips(page)).length).toBe(5);
    await physicalKey(page, "Delete", "Delete");
    expect((await clips(page)).length).toBe(4);
    await physicalKey(page, "KeyZ", ";", { ctrlKey: true });
    expect((await clips(page)).length).toBe(5);
    await physicalKey(page, "KeyZ", ";", { ctrlKey: true });
    await physicalKey(page, "KeyZ", ";", { ctrlKey: true });
    expect((await clips(page)).length).toBe(3);
    await physicalKey(page, "KeyZ", ";", { ctrlKey: true, shiftKey: true });
    expect((await clips(page)).length).toBe(4);
  });

  test("arrow keys nudge the selected clip by a frame (Shift: a second)", async ({ page }) => {
    const { c } = await setup(page);
    await ed(page, (p, s, a, id) => s.select({ kind: "clip", id }), c.vid);
    await physicalKey(page, "ArrowRight", "ArrowRight");
    expect((await clip(page, c.vid)).start).toBeCloseTo(6 + 1 / 30, 3);
    await physicalKey(page, "ArrowLeft", "ArrowLeft", { shiftKey: true });
    expect((await clip(page, c.vid)).start).toBeCloseTo(5 + 1 / 30, 3);
  });
});

test.describe("links (transitions)", () => {
  test("drag from a clip's out-node onto another clip to link them; the inspector and menu change the type", async ({ page }) => {
    const { c } = await setup(page);
    const a = await box(clipEl(page, c.img)), v = await box(clipEl(page, c.vid));
    await page.mouse.move(a.x + a.width - 20, a.y + a.height / 2);
    await drag(page, a.x + a.width + 1, a.y + a.height / 2, v.x + v.width / 2 - (a.x + a.width + 1));
    expect(await ed(page, (p) => p.links.map((l) => [l.type, l.dur]))).toEqual([["crossfade", 1]]);
    await page.locator("se-inspector select").first().selectOption("slide");
    expect(await ed(page, (p) => p.links[0].type)).toBe("slide");
    await page.locator("se-timeline .badge").click({ button: "right" });
    await menuPick(page, "Zoom");
    expect(await ed(page, (p) => p.links[0].type)).toBe("zoom");
    const ev = await page.evaluate(() => document.querySelector("spark-editor").shadowRoot.querySelector("se-preview").player?.events.length);
    expect(ev).toBeGreaterThan(5);
  });

  test("audio can't link to video", async ({ page }) => {
    const { c } = await setup(page);
    await ed(page, (p, s, a, c) => a.link(c.aud, c.vid), c);
    await expect(page.locator("#foyer-toast-stack")).toContainText(/same kind/);
    expect(await ed(page, (p) => p.links.length)).toBe(0);
  });
});

test.describe("keyframes", () => {
  test("K keys the selection at the playhead; keys drag along the clip; the inspector edits the selected key", async ({ page }) => {
    const { c, z } = await setup(page);
    await ed(page, (p, s, a, id) => { s.select({ kind: "clip", id }); s.seek(1); }, c.img);
    await physicalKey(page, "KeyK", "t");
    await ed(page, (p, s) => s.seek(3));
    await physicalKey(page, "KeyK", "t");
    expect((await clip(page, c.img)).keys.map((k) => k.t)).toEqual([1, 3]);
    const kf = await box(clipEl(page, c.img).locator(".kf").nth(1));
    await drag(page, kf.x + 5, kf.y + 5, -0.5 * z, 0, { alt: true });
    expect((await clip(page, c.img)).keys[1].t).toBeCloseTo(2.5, 1);
    await expect(page.locator("se-inspector .banner")).toContainText("Editing the keyframe");
    // drag the preview box: it edits the selected keyframe, not the base values
    const pb = await box(page.locator("se-preview .box"));
    await drag(page, pb.x + pb.width / 2, pb.y + pb.height / 2, 40, 20);
    const k = (await clip(page, c.img)).keys[1], base = await clip(page, c.img);
    expect(k.x).not.toBe(base.x);
    await page.locator("se-inspector .key").nth(1).locator("select").selectOption("outBounce");
    expect((await clip(page, c.img)).keys[1].ease).toBe("outBounce");
  });

  test("keying outside the clip is refused with a hint", async ({ page }) => {
    const { c } = await setup(page);
    await ed(page, (p, s, a, id) => { s.select({ kind: "clip", id }); s.seek(5); }, c.img);
    await physicalKey(page, "KeyK", "t");
    await expect(page.locator("#foyer-toast-stack")).toContainText(/inside the clip/);
  });
});

test.describe("fades and levels", () => {
  test("drag the top-corner triangles inward to fade (Alt changes the curve, Shift+click clears)", async ({ page }) => {
    const { c, z } = await setup(page);
    const el = clipEl(page, c.img);
    let fi = await box(el.locator(".fh.in"));
    await drag(page, fi.x + 3, fi.y + 3, 1 * z, 0, { alt: true });
    let fo = await box(el.locator(".fh.out"));
    await drag(page, fo.x + fo.width - 3, fo.y + 3, -0.5 * z);
    const x = await clip(page, c.img);
    expect([x.fadeIn, x.fadeInShape, x.fadeOut, x.fadeOutShape]).toEqual([1, "fast", 0.5, "linear"]);
    await expect(el.locator(".fade-svg .fade-line")).toHaveCount(2);
    fo = await box(el.locator(".fh.out"));
    await page.keyboard.down("Shift");
    await page.mouse.click(fo.x + fo.width - 3, fo.y + 3);
    await page.keyboard.up("Shift");
    expect((await clip(page, c.img)).fadeOut).toBe(0);
  });

  test("fades can't overlap: a fade-in can't eat the fade-out", async ({ page }) => {
    const { c, z } = await setup(page);
    await ed(page, (p, s, a, id) => a.setFade({ kind: "clip", id }, { fadeOut: 3 }), c.img);
    const fi = await box(clipEl(page, c.img).locator(".fh.in"));
    await drag(page, fi.x + 3, fi.y + 3, 3.5 * z, 0, { alt: true });
    expect((await clip(page, c.img)).fadeIn).toBeCloseTo(1, 2);
  });

  test("fade to black from the clip menu shows in the preview", async ({ page }) => {
    const { c } = await setup(page);
    await ed(page, (p, s, a, id) => a.setFade({ kind: "clip", id }, { fadeIn: 1 }), c.img);
    await clipEl(page, c.img).click({ button: "right", position: { x: 60, y: 40 } });
    await menuPick(page, "Fade to black");
    expect((await clip(page, c.img)).fadeColor).toBe("#000000");
    await ed(page, (p, s) => s.seek(0.5));
    await expect.poll(() => page.evaluate((id) => {
      const pl = document.querySelector("spark-editor").shadowRoot.querySelector("se-preview").player;
      return +pl.layers.find((l) => l.id === id + "__fade")?.node.style.opacity;
    }, c.img)).toBeCloseTo(0.5, 1);
  });

  test("the gain strip sets a clip's level; track level and mute reach the preview", async ({ page }) => {
    const { c } = await setup(page);
    const aud = page.locator("se-timeline .clip.audio");
    const gs = await box(aud.locator(".gain-strip")), h = (await box(aud)).height;
    await drag(page, gs.x + 60, gs.y + 3, 0, h * 0.5);
    const lvl = (await clip(page, c.aud)).volume;
    expect(lvl).toBeGreaterThan(0.3);
    expect(lvl).toBeLessThan(0.7);
    await ed(page, (p, s) => s.update((d) => (d.tracks.find((t) => t.type === "audio").volume = 0.5)));
    await ed(page, (p, s) => s.seek(2));
    await expect.poll(() => page.evaluate((id) => +document.querySelector("spark-editor").shadowRoot.querySelector("se-preview").player.assets[id].el.volume.toFixed(2), c.aud)).toBeCloseTo(lvl * 0.5, 2);
    await headOf(page, "Audio 1").locator("button[title='Mute']").click();
    expect(await ed(page, (p) => p.tracks.find((t) => t.type === "audio").muted)).toBe(true);
  });
});

test("a video with sound: its fades fade picture and sound together in the preview", async ({ page }) => {
  await openEditor(page);
  await page.locator("spark-editor").locator("#media").setInputFiles("tests/fixtures/generated/media/av.mp4");
  await expect.poll(() => ed(page, (p) => p.media[0]?.hasAudio)).toBe(true);
  const id = await ed(page, (p, s, a) => { const c = a.addClip(p.media[0].id, null, 0); a.setFade({ kind: "clip", id: c.id }, { fadeIn: 1 }); s.update((d) => (d.tracks[0].volume = 0.8)); return c.id; });
  await expect(clipEl(page, id).locator(".gain-strip")).toHaveCount(1);
  await expect(clipEl(page, id).locator("svg.wave")).toHaveCount(1);
  await ed(page, (p, s) => s.seek(0.5));
  const read = () => page.evaluate((id) => {
    const pl = document.querySelector("spark-editor").shadowRoot.querySelector("se-preview").player, l = pl.layers.find((x) => x.id === id);
    return l ? [+l.node.style.opacity, +pl.assets[id].el.volume.toFixed(2)] : null; // (until the preview has rebuilt)
  }, id);
  await expect.poll(read).toEqual([0.5, 0.4]); // half-way through a 1 s linear fade: picture 0.5, sound 0.8 × 0.5
});

test.describe("3-D objects and the camera", () => {
  test("object bars move and trim like clips; keys ride along; the camera row keys the camera", async ({ page }) => {
    const { z } = await setup(page);
    const o = await ed(page, (p, s, a) => (s.seek(0), a.addObject("box").id));
    let b = await box(page.locator("se-timeline .span.obj"));
    await drag(page, b.x + b.width / 2, b.y + b.height - 6, 1 * z, 0, { alt: true });
    let ob = await ed(page, (p, s, a, id) => p.scene.objects.find((x) => x.id === id), o);
    expect(ob.start).toBeCloseTo(1, 1);
    await ed(page, (p, s, a, id) => { s.select({ kind: "object", id }); s.seek(3); a.addKeyframe(); }, o);
    expect((await ed(page, (p, s, a, id) => p.scene.objects.find((x) => x.id === id).keys[0].t, o))).toBeCloseTo(2, 1); // from its start
    b = await box(page.locator("se-timeline .span.obj .edge.r"));
    await drag(page, b.x + 2, b.y + b.height - 6, -3 * z, 0, { alt: true });
    ob = await ed(page, (p, s, a, id) => p.scene.objects.find((x) => x.id === id), o);
    expect(ob.dur).toBeCloseTo(9, 0);
    const fi = await box(page.locator("se-timeline .span.obj .fh.in"));
    await drag(page, fi.x + 3, fi.y + 3, 0.5 * z, 0, { alt: true });
    expect((await ed(page, (p, s, a, id) => p.scene.objects.find((x) => x.id === id).fadeIn, o))).toBeCloseTo(0.5, 1);
    await ed(page, (p, s) => s.seek(2));
    await page.locator("se-timeline .span.cam").dblclick();
    expect(await ed(page, (p) => p.scene.camera.keys.map((k) => k.fixed || "move"))).toEqual(["start", "move", "end"]);
  });
});

test.describe("stacking order", () => {
  test("drag the 3-D scene's row above a video track and the scene draws over it", async ({ page }) => {
    const { c } = await setup(page);
    await ed(page, (p, s, a) => a.addObject("box"));
    const order = () => page.evaluate(() => document.querySelector("spark-editor").shadowRoot.querySelector("se-preview").player?.layers.map((l) => l.id));
    await expect.poll(async () => (await order())?.[0]).toBe("scene"); // beneath, as before
    const head = await box(page.locator("se-timeline .head.scene")), top = await box(headOf(page, "Video 1"));
    await drag(page, head.x + 20, head.y + head.height / 2, 0, top.y + 4 - (head.y + head.height / 2));
    expect(await ed(page, (p) => p.tracks.map((t) => t.type))).toEqual(["scene", "visual", "audio"]);
    await expect.poll(async () => { const o = await order(); return o && o.indexOf("scene") > o.indexOf(c.vid); }).toBe(true);
    await page.locator("se-timeline .head.scene button").click(); // hide
    await expect.poll(async () => (await order())?.includes("scene")).toBe(false);
  });

  test("audio and video tracks reorder by dragging their heads too", async ({ page }) => {
    await setup(page);
    await ed(page, (p, s, a) => a.addTrack("visual")); // Video 2, on top
    const v1 = await box(headOf(page, "Video 1")), v2 = await box(headOf(page, "Video 2"));
    await drag(page, v1.x + 30, v1.y + v1.height / 2, 0, v2.y + 3 - (v1.y + v1.height / 2));
    expect(await ed(page, (p) => p.tracks.filter((t) => t.type === "visual").map((t) => t.name))).toEqual(["Video 1", "Video 2"]);
  });

  test("the scene's track can be hidden but not deleted", async ({ page }) => {
    await setup(page);
    await ed(page, (p, s, a) => { s.select({ kind: "track", id: "scene" }); a.deleteSelection(); });
    await expect(page.locator("#foyer-toast-stack")).toContainText(/not deleted/);
    expect(await ed(page, (p) => p.tracks.some((t) => t.type === "scene"))).toBe(true);
  });
});

test.describe("context menus", () => {
  const cases = [
    ["a clip", (page, c) => clipEl(page, c.img), ["Split at playhead", "Fade in 1 s", "Fade to black", "Delete clip"]],
    ["a sound clip", (page, c) => clipEl(page, c.aud), ["Mute clip", "Reset level to 100%", "Fade out 1 s"]],
    ["a track head", (page) => page.locator("se-timeline .head").first(), ["Rename", "Hide track", "Mute", "Move down", "Delete track"]],
    ["an empty lane", (page) => page.locator("se-timeline .lane").first(), ["Add text here", "Move playhead here", "Add audio track"]],
  ];
  for (const [name, target, expected] of cases) {
    test(`right-clicking ${name}`, async ({ page }) => {
      const { c } = await setup(page);
      const el = target(page, c);
      await el.click({ button: "right", position: name === "an empty lane" ? { x: 1100, y: 20 } : { x: 50, y: 36 } });
      expect(await menuItems(page)).toEqual(expect.arrayContaining(expected));
    });
  }
  test("right-clicking an object, the camera and a transition", async ({ page }) => {
    const { c } = await setup(page);
    await ed(page, (p, s, a, c) => { a.addObject("box"); a.link(c.img, c.vid); }, c);
    await page.locator("se-timeline .span.obj").click({ button: "right" });
    expect(await menuItems(page)).toEqual(expect.arrayContaining(["Start at playhead", "End at playhead", "Span the whole spark", "Fade to white"]));
    await page.keyboard.press("Escape");
    await page.locator("se-timeline .span.cam").click({ button: "right" });
    expect(await menuItems(page)).toEqual(expect.arrayContaining(["Add keyframe at playhead", "Clear the camera moves (keep start and end)", "Reset the end to the regular shot"]));
    await page.keyboard.press("Escape");
    await page.locator("se-timeline .badge").click({ button: "right" });
    expect(await menuItems(page)).toEqual(expect.arrayContaining(["Crossfade  ✓", "Slide", "Remove transition"]));
  });
  test("menu actions work: add text on a lane, rename a track", async ({ page }) => {
    await setup(page);
    await page.locator("se-timeline .lane").first().click({ button: "right", position: { x: 1100, y: 20 } });
    await menuPick(page, "Add text here");
    expect((await clips(page)).some((x) => x.kind === "text" && x.start > 8)).toBe(true);
    await page.locator("se-timeline .head").first().click({ button: "right" });
    await menuPick(page, "Rename");
    await page.locator("se-timeline .head .t input").fill("Titles");
    await page.locator("se-timeline .head .t input").press("Enter");
    expect(await ed(page, (p) => p.tracks[0].name)).toBe("Titles");
  });
});

test.describe("layout", () => {
  test("the library and inspector resize by dragging, hide and show with the top-bar buttons, and are remembered", async ({ page }) => {
    await openEditor(page);
    const width = (sel) => page.locator(sel).evaluate((e) => Math.round(e.getBoundingClientRect().width));
    const lib0 = await width("se-palette"), split = await box(page.locator("spark-editor .vsplit").first());
    await drag(page, split.x + 2, split.y + 200, 80);
    expect(await width("se-palette")).toBeCloseTo(lib0 + 80, -1);
    await page.locator("spark-editor button[aria-label='Toggle the inspector']").click();
    expect(await width("se-inspector")).toBe(0);
    expect(await width("se-preview")).toBeGreaterThan(900);
    await page.reload();
    await page.waitForFunction(() => window.sparkEditor);
    expect(await width("se-inspector")).toBe(0);
    expect(await width("se-palette")).toBeCloseTo(lib0 + 80, -1);
    await page.locator("spark-editor button[aria-label='Toggle the inspector']").click();
    expect(await width("se-inspector")).toBeGreaterThan(250);
  });

  test("the inspector fits without scrolling sideways (3-D transform rows included)", async ({ page }) => {
    await openEditor(page);
    await ed(page, (p, s, a) => a.addObject("box"));
    for (const w of [300, 230]) {
      await page.evaluate((w) => { const app = document.querySelector("spark-editor"); app.setLayout({ right: w }); }, w);
      await page.waitForTimeout(100);
      const over = await page.evaluate(() => { const sc = document.querySelector("spark-editor").shadowRoot.querySelector("se-inspector").shadowRoot.querySelector(".scroll"); return sc.scrollWidth - sc.clientWidth; });
      expect(over, `inspector at ${w}px`).toBeLessThanOrEqual(0);
    }
  });
});

test.describe("navigation", () => {
  test("zoom: Ctrl+wheel, = and - keys, Fit; the ruler scrubs; the end marker sets the length", async ({ page }) => {
    await setup(page);
    const z0 = await zoom(page);
    const tl = await box(page.locator("se-timeline .lane").first());
    await page.mouse.move(tl.x + 300, tl.y + 20);
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -200);
    await page.keyboard.up("Control");
    expect(await zoom(page)).toBeGreaterThan(z0);
    await physicalKey(page, "Minus", "-");
    await physicalKey(page, "Minus", "-");
    const z1 = await zoom(page);
    await page.locator("se-transport").getByText("Fit").click();
    expect(await zoom(page)).not.toBe(z1);
    const ticks = await box(page.locator("se-timeline .ticks"));
    await page.mouse.click(ticks.x + 2 * (await zoom(page)), ticks.y + 10);
    expect(await ed(page, (p, s) => +s.time.toFixed(1))).toBeCloseTo(2, 0);
    const endH = await box(page.locator("se-timeline .end-handle")), zf = await zoom(page);
    await drag(page, endH.x + 5, endH.y + 10, -2 * zf, 0, { alt: true });
    expect(await ed(page, (p) => p.duration)).toBeCloseTo(10, 0);
  });

  test("Space plays the preview and the playhead follows; Home/End jump", async ({ page }) => {
    await setup(page);
    await physicalKey(page, "Space", " ");
    await expect.poll(() => ed(page, (p, s) => s.time)).toBeGreaterThan(0.3);
    await physicalKey(page, "Space", " ");
    expect(await ed(page, (p, s) => s.playing)).toBe(false);
    await physicalKey(page, "End", "End");
    expect(await ed(page, (p, s) => s.time)).toBe(12);
    await physicalKey(page, "Home", "Home");
    expect(await ed(page, (p, s) => s.time)).toBe(0);
  });
});

test.describe("the camera's fixed start and end keyframes", () => {
  const keys = (page) => ed(page, (p) => p.scene.camera.keys.map((k) => ({ t: k.t, fixed: k.fixed || null, position: k.position, fov: k.fov })));
  const regular = { position: [0, 0.3, 4], fov: 50 };

  test("always there, on the regular shot, pinned to 0 and to the end (which follows the length)", async ({ page }) => {
    await setup(page); // (length 12)
    await ed(page, (p, s, a) => a.addObject("box"));
    expect(await keys(page)).toEqual([{ t: 0, fixed: "start", ...regular }, { t: 12, fixed: "end", ...regular }]);
    await expect(page.locator("se-timeline .kf.fixed")).toHaveCount(2);
    await ed(page, (p, s) => s.update((d) => (d.duration = 8)));
    expect((await keys(page)).map((k) => k.t)).toEqual([0, 8]);
    await ed(page, (p, s) => s.update((d) => (d.duration = 20)));
    await ed(page, (p, s, a) => a.fitDuration()); // (to the box's end at 12 s: the end key doesn't count, or it could never shrink)
    expect(await ed(page, (p) => [p.duration, p.scene.camera.keys.at(-1).t])).toEqual([12, 12]);
  });

  test("they can't be dragged or deleted, only re-shot; moves in between stay inside them", async ({ page }) => {
    const { z } = await setup(page);
    await ed(page, (p, s, a) => a.addObject("box"));
    const endKey = await box(page.locator("se-timeline .kf.fixed.end"));
    await drag(page, endKey.x + endKey.width / 2, endKey.y + endKey.height / 2, -3 * z);
    expect((await keys(page)).at(-1).t).toBe(12);
    expect(await ed(page, (p, s) => s.selection)).toMatchObject({ kind: "camera", key: 1 });
    await ed(page, (p, s, a) => a.deleteSelection());
    await expect(page.locator("#foyer-toast-stack")).toContainText(/start and end keyframes always stay/);
    expect(await ed(page, (p) => p.scene.camera.keys.length)).toBe(2);
    // Keying at the end re-shoots the fixed end key rather than adding one.
    await ed(page, (p, s, a) => { s.update((d) => (d.scene.camera.keys[1].fov = 30)); s.seek(12); s.select({ kind: "camera", id: "camera" }); a.addKeyframe(); });
    expect(await keys(page)).toEqual([{ t: 0, fixed: "start", ...regular }, { t: 12, fixed: "end", position: regular.position, fov: 30 }]);
    // A move in between can't be dragged past the end.
    await ed(page, (p, s, a) => { s.seek(6); a.addKeyframe(); });
    const mid = await box(page.locator("se-timeline .kf.row:not(.fixed)"));
    await drag(page, mid.x + mid.width / 2, mid.y + mid.height / 2, 9 * z, 0, { alt: true });
    const ks = await keys(page);
    expect(ks.map((k) => k.fixed)).toEqual(["start", null, "end"]);
    expect(ks[1].t).toBeLessThan(12);
    await page.locator("se-timeline .span.cam").click({ button: "right" });
    await menuPick(page, "Reset the end to the regular shot");
    expect((await keys(page)).at(-1)).toEqual({ t: 12, fixed: "end", ...regular });
  });

  test("with the camera selected, the inspector edits the start shot, which the spark starts on", async ({ page }) => {
    await setup(page);
    await ed(page, (p, s, a) => a.addObject("box"));
    await page.locator("se-timeline .row .head").filter({ hasText: "Camera" }).click();
    await expect(page.locator("se-inspector .banner")).toContainText("Editing the camera's start shot");
    await expect(page.locator("se-inspector .key")).toHaveCount(2);
    await expect(page.locator("se-inspector .key button[title^='Delete']")).toHaveCount(0);
    await ed(page, (p, s) => s.update((d) => (d.scene.camera.keys[0].fov = 35)));
    expect(await ed(page, (p) => [p.scene.camera.keys[0].fov, p.scene.camera.fov, p.scene.camera.keys[1].fov])).toEqual([35, 35, 50]);
    await expect.poll(() => page.evaluate(() => document.querySelector("spark-editor").shadowRoot.querySelector("se-preview").player?.m.layers.find((l) => l.scene)?.scene.camera.fov)).toBe(35);
  });

  test("older projects get start and end keys that keep their camera moves as they were", async ({ page }) => {
    await openEditor(page);
    const keysOut = await ed(page, (p, s) => {
      const q = JSON.parse(JSON.stringify(p));
      q.id = "old1"; q.duration = 6;
      q.scene.camera = { position: [1, 2, 3], target: [0, 0, 0], fov: 40, keys: [{ t: 2, ease: "out", position: [5, 5, 5] }] };
      s.openTab(q);
      return s.project.scene.camera.keys.map((k) => [k.t, k.fixed || null, k.position]);
    });
    expect(keysOut).toEqual([[0, "start", [1, 2, 3]], [2, null, [5, 5, 5]], [6, "end", [5, 5, 5]]]);
  });
});

test.describe("copy and paste", () => {
  test("Ctrl/⌘+C then Ctrl/⌘+V pastes a clip at the playhead with its fades, level, loop and in-point", async ({ page }) => {
    const { c } = await setup(page);
    await ed(page, (p, s, a, id) => {
      s.update((d) => Object.assign(d.tracks.flatMap((t) => t.clips).find((x) => x.id === id), { fadeIn: 1, fadeOut: 0.5, fadeOutShape: "smooth", volume: 0.6, loop: true, in: 0.25, dur: 3 }));
      s.select({ kind: "clip", id });
    }, c.aud);
    await page.keyboard.press("ControlOrMeta+KeyC");
    await expect(page.locator("#foyer-toast-stack")).toContainText(/Copied jingle/);
    await ed(page, (p, s) => s.seek(7));
    await page.keyboard.press("ControlOrMeta+KeyV");
    const pasted = await ed(page, (p, s) => s.selection.id);
    expect(pasted).not.toBe(c.aud);
    const { id: _a, start: sa, ...a } = await clip(page, c.aud), { id: _b, start: sb, ...b } = await clip(page, pasted);
    expect(sb).toBe(7);
    expect(b).toEqual(a); // same track (it had room there), same settings
    // Where that track has no room, it goes on the next free track of the right kind.
    await ed(page, (p, s) => (s.seek(1), s.select(null)));
    await page.keyboard.press("ControlOrMeta+KeyV");
    expect((await clip(page, await ed(page, (p, s) => s.selection.id))).track).toBe("Audio 2");
  });

  test("cut removes the clip; the lane menu pastes onto that track at that time", async ({ page }) => {
    const { c } = await setup(page);
    await ed(page, (p, s, a) => a.addTrack("visual")); // Video 2
    await ed(page, (p, s, a, id) => s.select({ kind: "clip", id }), c.img);
    await page.keyboard.press("ControlOrMeta+KeyX");
    expect(await clip(page, c.img)).toBeUndefined();
    await laneOf(page, "Video 2").click({ button: "right", position: { x: 2 * (await zoom(page)) + 1, y: 20 } });
    await menuPick(page, "Paste poster.png here");
    const p2 = await clip(page, await ed(page, (p, s) => s.selection.id));
    expect([p2.track, p2.dur]).toEqual(["Video 2", 4]);
    expect(p2.start).toBeCloseTo(2, 1);
  });

  test("a copied clip pastes into another project tab, bringing its media along", async ({ page }) => {
    const { c } = await setup(page);
    await ed(page, (p, s, a, id) => { s.update((d) => (d.tracks.flatMap((t) => t.clips).find((x) => x.id === id).fadeColor = "#ffffff")); s.select({ kind: "clip", id }); a.copySelection(); }, c.vid);
    await ed(page, (p, s, a) => a.newProjectAction());
    await expect.poll(() => ed(page, (p) => p.media.length)).toBe(0);
    await page.keyboard.press("ControlOrMeta+KeyV");
    await expect.poll(() => ed(page, (p) => [p.media.map((m) => m.name), p.tracks.flatMap((t) => t.clips).map((x) => [x.start, x.fadeColor])])).toEqual([["clip.mp4"], [[0, "#ffffff"]]]);
    await expect.poll(() => page.evaluate(() => Object.values(document.querySelector("spark-editor").shadowRoot.querySelector("se-preview").player.assets)[0]?.src.slice(0, 5))).toBe("blob:");
  });

  test("3-D objects copy and paste too, starting at the playhead with their keys and fades", async ({ page }) => {
    await setup(page);
    await ed(page, (p, s, a) => {
      const o = a.addObject("sphere", "Ball", 0);
      s.update((d) => Object.assign(d.scene.objects.find((x) => x.id === o.id), { dur: 3, fadeIn: 0.5, color: "#ff0000", keys: [{ t: 1, ease: "out", position: [1, 1, 0] }] }));
    });
    await page.locator("se-timeline .span.obj").click({ button: "right" });
    await menuPick(page, "Copy");
    await ed(page, (p, s) => s.seek(5));
    await page.locator("se-timeline .head.scene").click({ button: "right" });
    await menuPick(page, "Paste Ball at the playhead");
    const objs = await ed(page, (p) => p.scene.objects.map(({ id, start, ...rest }) => ({ start, ...rest })));
    expect(objs).toHaveLength(2);
    expect(objs[1]).toEqual({ ...objs[0], start: 5 });
  });
});

test.describe("segment (start and finish markers)", () => {
  const range = (page) => ed(page, (p, s) => s.range);
  const ticks = (page) => box(page.locator("se-timeline .ticks"));

  test("drag on the ruler marks a segment (clicking still seeks); its handles move its ends", async ({ page }) => {
    const { z } = await setup(page);
    const t = await ticks(page);
    await drag(page, t.x + 2 * z, t.y + 10, 3 * z, 0, { alt: true });
    let r = await range(page);
    expect(r.start).toBeCloseTo(2, 1);
    expect(r.end).toBeCloseTo(5, 1);
    await expect(page.locator("se-timeline .seg-body")).toBeVisible();
    await expect(page.locator("se-transport .seg")).toContainText("0:02");
    await page.mouse.click(t.x + 8 * z, t.y + 10);
    expect(await ed(page, (p, s) => s.time)).toBeCloseTo(8, 1);
    expect(await range(page)).toEqual(r); // (a click keeps the segment)
    const h = await box(page.locator("se-timeline .seg-handle.r"));
    await drag(page, h.x + h.width / 2, h.y + h.height / 2, 1 * z, 0, { alt: true });
    expect((await range(page)).end).toBeCloseTo(6, 1);
    // Snapping: the start handle lands on the image clip's end (4 s).
    const l = await box(page.locator("se-timeline .seg-handle.l"));
    await drag(page, l.x + l.width / 2, l.y + l.height / 2, 1.95 * z);
    expect((await range(page)).start).toBe(4);
  });

  test("I and O mark it at the playhead; L loops it; its menu and the transport chip clear it", async ({ page }) => {
    await setup(page);
    await ed(page, (p, s) => s.seek(3));
    await physicalKey(page, "KeyI", "c"); // (Dvorak's c is QWERTY's I)
    expect(await range(page)).toEqual({ start: 3, end: 12, loop: false });
    await ed(page, (p, s) => s.seek(5.5));
    await physicalKey(page, "KeyO", "r");
    expect(await range(page)).toEqual({ start: 3, end: 5.5, loop: false });
    await physicalKey(page, "KeyL", "n");
    expect((await range(page)).loop).toBe(true);
    await page.locator("se-timeline .seg-band").click({ button: "right" });
    expect(await menuItems(page)).toEqual(expect.arrayContaining(["Play the segment", "Stop looping the segment", "Zoom to the segment", "Export the segment as video…", "Export the segment's sound (WAV)…", "Clear the segment"]));
    await menuPick(page, "Clear the segment");
    expect(await range(page)).toBe(null);
    await ed(page, (p, s) => s.setRange({ start: 1, end: 2 }));
    await page.locator("se-transport .seg button[title='Clear the segment']").click();
    expect(await range(page)).toBe(null);
  });

  test("Shift+Space plays just the segment and stops at its end; looping keeps playing inside it", async ({ page }) => {
    await setup(page);
    await ed(page, (p, s) => (s.setRange({ start: 1, end: 1.6 }), s.seek(8)));
    await page.keyboard.press("Shift+Space");
    await expect.poll(() => ed(page, (p, s) => s.playing), { timeout: 5000 }).toBe(true);
    await expect.poll(() => ed(page, (p, s) => s.playing), { timeout: 5000 }).toBe(false);
    expect(await ed(page, (p, s) => s.time)).toBeCloseTo(1.6, 1);
    // Looping: Space plays inside the segment and wraps back to its start.
    await ed(page, (p, s) => s.setRange({ ...s.range, loop: true }));
    await page.keyboard.press("Space");
    const seen = [];
    for (let i = 0; i < 30; i++) (seen.push(await ed(page, (p, s) => s.time)), await page.waitForTimeout(50));
    await page.keyboard.press("Space");
    expect(Math.min(...seen)).toBeGreaterThanOrEqual(0.99);
    expect(Math.max(...seen)).toBeLessThanOrEqual(1.7);
    expect(seen.some((t, i) => i && t < seen[i - 1])).toBe(true); // (it wrapped)
  });

  test("Esc while dragging out a segment cancels it, keeping the segment there was", async ({ page }) => {
    const { z } = await setup(page);
    const t = await ticks(page);
    // A new one, abandoned: none.
    await page.mouse.move(t.x + 2 * z, t.y + 10);
    await page.mouse.down();
    await page.mouse.move(t.x + 5 * z, t.y + 10, { steps: 6 });
    expect(await range(page)).not.toBe(null);
    await page.keyboard.press("Escape");
    expect(await range(page)).toBe(null);
    await page.mouse.move(t.x + 7 * z, t.y + 10, { steps: 3 });
    await page.mouse.up();
    expect(await range(page)).toBe(null); // (the drag stays over)
    expect(await ed(page, (p, s) => s.time)).toBe(0); // (and it didn't seek either)
    // Replacing an existing one, abandoned: the old one is back. Resizing one, abandoned: likewise.
    await ed(page, (p, s) => s.setRange({ start: 1, end: 2 }));
    await page.mouse.move(t.x + 4 * z, t.y + 10);
    await page.mouse.down();
    await page.mouse.move(t.x + 6 * z, t.y + 10, { steps: 6 });
    await page.keyboard.press("Escape");
    await page.mouse.up();
    expect(await range(page)).toEqual({ start: 1, end: 2, loop: false });
    const h = await box(page.locator("se-timeline .seg-handle.r"));
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
    await page.mouse.down();
    await page.mouse.move(h.x + 3 * z, h.y + h.height / 2, { steps: 6 });
    await page.keyboard.press("Escape");
    await page.mouse.up();
    expect(await range(page)).toEqual({ start: 1, end: 2, loop: false });
  });

  test("the playhead has a handle in the ruler: drag it to scrub, even over a segment (snapping to its ends)", async ({ page }) => {
    const { z } = await setup(page);
    await ed(page, (p, s) => (s.setRange({ start: 2, end: 5.3 }), s.seek(3)));
    const t0 = await ticks(page), g = await box(page.locator("se-timeline .ph-grab"));
    expect(Math.abs(g.x + g.width / 2 - (t0.x + 3 * z))).toBeLessThan(2);
    await drag(page, g.x + g.width / 2, g.y + 6, 2.27 * z); // to 5.27: snaps to the segment's end at 5.3
    expect(await ed(page, (p, s) => s.time)).toBe(5.3);
    expect(await range(page)).toEqual({ start: 2, end: 5.3, loop: false }); // (the segment didn't move)
    const t1 = await ticks(page), g2 = await box(page.locator("se-timeline .ph-grab"));
    expect(Math.abs(g2.x + g2.width / 2 - (t1.x + 5.3 * z))).toBeLessThan(2); // (the handle follows the playhead)
    await drag(page, g2.x + g2.width / 2, g2.y + 6, -1.5 * z, 0, { alt: true }); // Alt: no snapping
    expect(await ed(page, (p, s) => s.time)).toBeCloseTo(3.8, 1);
    // Esc mid-drag puts the playhead back.
    const g3 = await box(page.locator("se-timeline .ph-grab"));
    await page.mouse.move(g3.x + g3.width / 2, g3.y + 6);
    await page.mouse.down();
    await page.mouse.move(g3.x + 2 * z, g3.y + 6, { steps: 5 });
    await page.keyboard.press("Escape");
    await page.mouse.up();
    expect(await ed(page, (p, s) => s.time)).toBeCloseTo(3.8, 1);
  });

  test("a segment can't outlast the spark: shortening the spark trims it", async ({ page }) => {
    await setup(page);
    await ed(page, (p, s) => s.setRange({ start: 4, end: 10 }));
    await ed(page, (p, s) => s.update((d) => (d.duration = 7)));
    expect(await range(page)).toEqual({ start: 4, end: 7, loop: false });
    await ed(page, (p, s) => s.update((d) => (d.duration = 3)));
    expect(await range(page)).toBe(null);
  });

  test("each tab keeps its own segment", async ({ page }) => {
    await setup(page);
    await ed(page, (p, s) => s.setRange({ start: 2, end: 3 }));
    await ed(page, (p, s, a) => a.newProjectAction());
    expect(await range(page)).toBe(null);
    await page.locator("se-tabs .tab").first().click();
    expect(await range(page)).toEqual({ start: 2, end: 3, loop: false });
  });
});
