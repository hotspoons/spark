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
    expect(await ed(page, (p) => p.scene.camera.keys.length)).toBe(1);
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
    expect(await menuItems(page)).toEqual(expect.arrayContaining(["Add keyframe at playhead", "Clear camera keyframes"]));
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
