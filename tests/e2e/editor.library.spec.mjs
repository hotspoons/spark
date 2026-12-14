// Editor: boot, themes, storage, and the media library (import, zip import, paste, samples, menus).
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { watchErrors } from "./helpers.mjs";
import { openEditor, ed, samples, menuItems, menuPick, dragFromLibrary, laneOf, GEN } from "./editor-helpers.mjs";

test.describe("editor: boot, theme and storage", () => {
  test("opens with an empty project, dark theme and browser storage, without errors", async ({ page }) => {
    const w = watchErrors(page);
    await openEditor(page);
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe("dark");
    expect(await ed(page, (p) => [p.tracks.map((t) => t.type), p.media.length, p.autoTitle])).toEqual([["visual", "scene", "audio"], 0, true]);
    expect(await ed(page, (p) => p.title)).toMatch(/^Spark · .+ · 0 media$/); // (auto title: name, date, media count)
    await expect(page.locator("spark-editor").locator(".chip")).toHaveText(/Saved in this browser/);
    w.check();
  });

  test("the theme menu switches dim / dark / light / auto and remembers it", async ({ page }) => {
    await openEditor(page);
    for (const [label, theme] of [["Light", "light"], ["Dim", "dim"], ["Dark", "dark"]]) {
      await page.locator("spark-editor").locator("button[title^='Theme']").click();
      await menuPick(page, label);
      expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(theme);
    }
    await page.locator("spark-editor").locator("button[title^='Theme']").click();
    await menuPick(page, "Light");
    await page.reload();
    await page.waitForFunction(() => window.sparkEditor);
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe("light");
  });

  test("the project and its media come back after a reload (IndexedDB)", async ({ page }) => {
    await openEditor(page);
    const ids = await samples(page);
    await ed(page, (p, s, a, ids) => { a.addClip(ids.poster, null, 0); s.update((d) => (d.title = "Persisted")); }, ids);
    await ed(page, (p, s) => s.save());
    await page.reload();
    await page.waitForFunction(() => window.sparkEditor?.store.project.title === "Persisted");
    expect(await ed(page, (p) => [p.media.length, p.tracks[0].clips.length])).toEqual([5, 1]);
    // (the preview rebuilds its player, so look it up each time)
    await expect.poll(() => page.evaluate(() => Object.values(document.querySelector("spark-editor").shadowRoot.querySelector("se-preview").player.assets)[0]?.src.slice(0, 5))).toBe("blob:");
  });
});

test.describe("editor: library", () => {
  test("Add sample media probes everything: sizes, durations, thumbnails, audio peaks, GLB triangles", async ({ page }) => {
    await openEditor(page);
    await samples(page);
    const media = await ed(page, (p) => Object.fromEntries(p.media.map((m) => [m.type, { w: m.width, d: m.duration && +m.duration.toFixed(1), thumb: !!m.thumb, peaks: m.peaks?.length, tris: m.triangles, hasAudio: m.hasAudio }])));
    expect(media.image).toEqual({ w: 640, thumb: true, d: undefined, peaks: undefined, tris: undefined, hasAudio: undefined });
    expect(media.gif).toMatchObject({ w: 200, d: 2, thumb: true });
    expect(media.video).toMatchObject({ w: 480, d: 5, thumb: true, hasAudio: false });
    expect(media.audio).toMatchObject({ d: 6, peaks: 200 });
    expect(media.model).toMatchObject({ tris: 8 });
    await expect(page.locator("se-palette .item")).toHaveCount(5);
  });

  test("Import accepts files, including a video with sound (detected, with a waveform)", async ({ page }) => {
    await openEditor(page);
    await page.locator("spark-editor").locator("#media").setInputFiles([GEN + "media/av.mp4", GEN + "media/tiny.png"]);
    await expect.poll(() => ed(page, (p) => p.media.length)).toBe(2);
    expect(await ed(page, (p) => p.media.find((m) => m.type === "video")).then((m) => [m.hasAudio, m.peaks.length])).toEqual([true, 200]);
  });

  test("a zip imports every media file inside it, skipping folders, junk and non-media", async ({ page }) => {
    await openEditor(page);
    await page.locator("spark-editor").locator("#media").setInputFiles(GEN + "media-pack.zip");
    await expect.poll(() => ed(page, (p) => p.media.map((m) => m.name).sort())).toEqual(["jingle.mp3", "tiny.png"]);
  });

  test("unsupported files are refused with a message", async ({ page }) => {
    await openEditor(page);
    await page.locator("spark-editor").locator("#media").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hi") });
    await expect(page.locator("#foyer-toast-stack")).toContainText(/not an image/);
    expect(await ed(page, (p) => p.media.length)).toBe(0);
  });

  test("click the library to arm it, then paste files from the clipboard", async ({ page }) => {
    await openEditor(page);
    await page.locator("se-palette .scroll").click({ position: { x: 100, y: 300 } });
    await expect(page.locator("se-palette .armed")).toBeVisible();
    const png = [...readFileSync(GEN + "media/tiny.png")], glb = [...readFileSync(GEN + "media/crystal.glb")];
    await page.evaluate(([png, glb]) => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(png)], "image.png", { type: "image/png" })); // a screenshot has no real name
      dt.items.add(new File([new Uint8Array(glb)], "crystal.glb", { type: "model/gltf-binary" }));
      window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true }));
    }, [png, glb]);
    await expect.poll(() => ed(page, (p) => p.media.map((m) => m.name))).toEqual([expect.stringMatching(/^pasted-\d{8}-\d{6}\.png$/), "crystal.glb"]);
  });

  test("the library disarms on a click elsewhere, and pasting then does nothing", async ({ page }) => {
    await openEditor(page);
    await page.locator("se-palette .scroll").click({ position: { x: 100, y: 300 } });
    await expect(page.locator("se-palette")).toHaveAttribute("armed", "");
    await page.locator("se-timeline .lane").first().click();
    await expect(page.locator("se-palette")).not.toHaveAttribute("armed", "");
    await page.evaluate(() => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array([1])], "x.png", { type: "image/png" }));
      window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt }));
    });
    await page.waitForTimeout(300);
    expect(await ed(page, (p) => p.media.length)).toBe(0);
  });

  test("pasting nothing useful explains what to copy", async ({ page }) => {
    await openEditor(page);
    await page.locator("se-palette .scroll").click({ position: { x: 100, y: 300 } });
    await page.evaluate(() => {
      const dt = new DataTransfer();
      dt.setData("text/plain", "just some words");
      window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true }));
    });
    await expect(page.locator("#foyer-toast-stack")).toContainText(/Nothing to import/);
  });

  test("library items have a right-click menu: add, add on a new track, texture a plane, remove", async ({ page }) => {
    await openEditor(page);
    const ids = await samples(page);
    await page.locator("se-palette .item").first().click({ button: "right" });
    expect(await menuItems(page)).toEqual(expect.arrayContaining(["Add at the playhead", "Add at the playhead on a new track", "Use as a texture on a new plane", "Remove from the project"]));
    await menuPick(page, "Use as a texture on a new plane");
    expect(await ed(page, (p, s, a, id) => p.scene.objects.map((o) => [o.mesh, o.map === id, o.unlit]), ids.poster)).toEqual([["plane", true, true]]);
    await page.locator("se-palette .item").first().click({ button: "right" });
    await menuPick(page, "on a new track");
    expect(await ed(page, (p) => p.tracks.filter((t) => t.type === "visual").length)).toBe(2);
    await page.locator("se-palette .item").first().click({ button: "right" });
    await menuPick(page, "Remove from the project");
    await page.locator(".se-modal button.danger").click();
    expect(await ed(page, (p, s, a, id) => [p.media.some((m) => m.id === id), p.tracks.flatMap((t) => t.clips).length, p.scene.objects[0].map], ids.poster)).toEqual([false, 0, null]);
  });

  test("dragging from the library onto a track adds a clip there; onto the wrong kind of track, it warns", async ({ page }) => {
    await openEditor(page);
    await samples(page);
    await dragFromLibrary(page, page.locator("se-palette .item").nth(2), laneOf(page, "Video 1"), { x: 160, y: 25 }); // the video, onto Video 1 at ~2 s
    await expect.poll(() => ed(page, (p) => p.tracks[0].clips.length)).toBe(1);
    expect(await ed(page, (p) => +p.tracks[0].clips[0].start.toFixed(1))).toBeGreaterThan(1);
    expect(await ed(page, (p) => p.tracks[0].name)).toBe("Video 1");
    await dragFromLibrary(page, page.locator("se-palette .item").nth(2), laneOf(page, "Audio 1")); // video onto the audio track
    await expect(page.locator("#foyer-toast-stack")).toContainText(/go on visual tracks/);
    await dragFromLibrary(page, page.locator("se-palette .item").nth(3), page.locator("se-timeline .addrow .lane"), { x: 40, y: 15 }); // audio onto "new track"
    await expect.poll(() => ed(page, (p) => p.tracks.filter((t) => t.type === "audio").map((t) => t.clips.length))).toEqual([0, 1]);
  });

  test("a model dragged in becomes a 3-D object; text and shapes come from the palette too", async ({ page }) => {
    await openEditor(page);
    await samples(page);
    await dragFromLibrary(page, page.locator("se-palette .item").nth(4), page.locator("se-timeline .lane").first());
    await page.locator("se-palette .shape").filter({ hasText: "Sphere" }).click();
    await page.locator("se-palette .shape").filter({ hasText: "Text" }).click();
    expect(await ed(page, (p) => [p.scene.objects.map((o) => o.mesh.length > 6 ? "glb" : o.mesh), p.tracks.flatMap((t) => t.clips).map((c) => c.kind)])).toEqual([["glb", "sphere"], ["text"]]);
  });
});
