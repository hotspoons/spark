// Editor: project files (.spark bundles and older files), export (HTML and manifest), the projects dialog,
// project settings and the inspector.
import { test, expect } from "@playwright/test";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { inflateRawSync } from "node:zlib";
import { readZip } from "../../src/zip.js";
import { validate } from "../../skills/spark-media/scripts/lib/validate.mjs";
import { watchErrors } from "./helpers.mjs";
import { openEditor, ed, samples, menuPick } from "./editor-helpers.mjs";

const tmp = mkdtempSync(join(tmpdir(), "spark-e2e-"));

async function richProject(page) {
  await openEditor(page);
  const ids = await samples(page);
  await ed(page, (p, s, a, ids) => {
    s.update((d) => (d.title = "Round trip ✦"));
    const img = a.addClip(ids.poster, null, 0), vid = a.addClip(ids.clip, s.project.tracks[0].id, 4);
    a.addClip(ids.jingle, null, 0);
    a.link(img.id, vid.id);
    a.setFade({ kind: "clip", id: img.id }, { fadeIn: 1, fadeColor: "#000000" });
    const o = a.addObject(ids.crystal);
    s.select({ kind: "object", id: o.id }); s.seek(2); a.addKeyframe();
    a.addClip(null, null, 1);
  }, ids);
  return ids;
}
const summary = (page) => ed(page, (p) => ({
  title: p.title, media: p.media.map((m) => m.name).sort(), clips: p.tracks.map((t) => t.clips.length),
  links: p.links.map((l) => l.type), objects: p.scene.objects.map((o) => o.keys.length), fades: p.tracks.flatMap((t) => t.clips).filter((c) => c.fadeColor).length,
}));

test.describe("project files", () => {
  test("Save project file writes a .spark zip; a fresh browser opens it with all its media", async ({ page, browser }) => {
    await richProject(page);
    const before = await summary(page);
    const [dl] = await Promise.all([page.waitForEvent("download"), page.locator("spark-editor").getByText("Project").first().click().then(() => menuPick(page, "Save project file"))]);
    expect(dl.suggestedFilename()).toBe("round-trip.spark");
    const file = join(tmp, "rt.spark");
    await dl.saveAs(file);
    const entries = await readZip(new Uint8Array(readFileSync(file)), (d) => new Uint8Array(inflateRawSync(d)));
    expect(entries.map((e) => e.name).filter((n) => n.startsWith("media/")).length).toBe(5);
    try { expect(execFileSync("unzip", ["-t", file]).toString()).toMatch(/No errors/); } catch (e) { if (e.code !== "ENOENT") throw e; }

    const ctx = await browser.newContext(), fresh = await ctx.newPage();
    const w = watchErrors(fresh);
    await openEditor(fresh);
    await fresh.locator("spark-editor").locator("#projfile").setInputFiles(file);
    await expect.poll(() => summary(fresh)).toEqual(before);
    await expect.poll(() => fresh.evaluate(() => Object.values(document.querySelector("spark-editor").shadowRoot.querySelector("se-preview").player.assets).every((a) => a.src.startsWith("blob:")))).toBe(true);
    w.check();
    await ctx.close();
  });

  test("dropping a .spark file on the editor opens it", async ({ page, browser }) => {
    await richProject(page);
    const [dl] = await Promise.all([page.waitForEvent("download"), ed(page, (p, s, a) => a.saveProjectFile())]);
    const file = join(tmp, "drop.spark");
    await dl.saveAs(file);
    const ctx = await browser.newContext(), fresh = await ctx.newPage();
    await openEditor(fresh);
    const bytes = [...readFileSync(file)];
    await fresh.evaluate((bytes) => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(bytes)], "drop.spark"));
      window.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, bytes);
    await expect.poll(() => ed(fresh, (p) => p.title)).toBe("Round trip ✦");
    await ctx.close();
  });

  test("older .spark-project.json files (media as data URIs) still open", async ({ page }) => {
    await openEditor(page);
    const png = readFileSync("assets/tiny.png").toString("base64");
    const legacy = { format: "spark-editor/1", id: "legacy1", title: "Legacy", size: [960, 540], duration: 5, background: "#000", loop: true, controls: {},
      media: [{ id: "m1", name: "tiny.png", type: "image", width: 96, height: 54 }], mediaData: { m1: "data:image/png;base64," + png },
      tracks: [{ id: "t1", name: "Video 1", type: "visual", clips: [{ id: "c1", kind: "media", media: "m1", start: 0, dur: 2, in: 0, x: 0, y: 0, w: 960, h: 540, opacity: 1, scale: 1, rotate: 0, keys: [] }] }],
      links: [], scene: { light: [0, 1, 0], camera: { position: [0, 0, 4], target: [0, 0, 0], fov: 50, keys: [] }, objects: [] } };
    const file = join(tmp, "legacy.spark-project.json");
    writeFileSync(file, JSON.stringify(legacy));
    await page.locator("spark-editor").locator("#projfile").setInputFiles(file);
    await expect.poll(() => ed(page, (p) => [p.title, p.media.length, p.tracks[0].clips.length])).toEqual(["Legacy", 1, 1]);
  });

  test("a bundle made by the agent skill's CLI opens in the editor", async ({ page }) => {
    const out = join(tmp, "skill.spark");
    execFileSync(process.execPath, ["skills/spark-media/scripts/spark.mjs", "project", "skills/spark-media/examples/demo.project.json", "-o", out]);
    await openEditor(page);
    await page.locator("spark-editor").locator("#projfile").setInputFiles(out);
    await expect.poll(() => ed(page, (p) => [p.title, p.media.length, p.links.length, p.scene.objects.length])).toEqual(["Editor project example", 5, 1, 2]);
  });

  test("a file that isn't a project is refused with a message", async ({ page }) => {
    await openEditor(page);
    const file = join(tmp, "not.json");
    writeFileSync(file, JSON.stringify({ hello: 1 }));
    await page.locator("spark-editor").locator("#projfile").setInputFiles(file);
    await expect(page.locator("#foyer-toast-stack")).toContainText(/not a Spark Editor project/);
  });
});

test.describe("export", () => {
  test("Export → HTML page: one self-contained file that plays the spark", async ({ page, browser }) => {
    await richProject(page);
    const [dl] = await Promise.all([page.waitForEvent("download"), ed(page, (p, s, a) => a.exportHtml())]);
    const file = join(tmp, "export.html");
    await dl.saveAs(file);
    const html = readFileSync(file, "utf8");
    const manifest = JSON.parse(html.match(/<script type="application\/spark\+json">(.*?)<\/script>/s)[1]);
    expect(Object.values(manifest.assets).every((a) => a.src.startsWith("data:"))).toBe(true); // no blob: or remote URLs
    const ctx = await browser.newContext(), out = await ctx.newPage();
    const w = watchErrors(out);
    await out.goto("file://" + file);
    await out.waitForFunction(() => document.querySelector("[data-spark]")?.__spark?.root);
    const info = await out.evaluate(() => { const p = document.querySelector("[data-spark]").__spark; return { title: p.m.title, scenes: p.scenes.length, layers: p.layers.length, assets: Object.values(p.assets).every((a) => a.src.startsWith("data:")) }; });
    expect(info).toMatchObject({ title: "Round trip ✦", scenes: 1, assets: true });
    expect(info.layers).toBeGreaterThanOrEqual(5);
    w.check();
    await ctx.close();
  });

  test("Export → manifest: valid, with media inlined", async ({ page }) => {
    await richProject(page);
    const [dl] = await Promise.all([page.waitForEvent("download"), ed(page, (p, s, a) => a.exportManifest())]);
    const m = JSON.parse(readFileSync(await dl.path(), "utf8"));
    expect(validate(m).errors).toEqual([]);
    expect(Object.values(m.assets).every((a) => a.src.startsWith("data:"))).toBe(true);
    expect(m.layers.some((l) => l.id.endsWith("__fade"))).toBe(true);
  });
});

test.describe("projects, settings and inspector", () => {
  test("the projects dialog lists, opens, creates and deletes projects", async ({ page }) => {
    await openEditor(page);
    await ed(page, (p, s) => s.update((d) => (d.title = "First")));
    await ed(page, (p, s) => s.save());
    await page.locator("spark-editor").getByText("Project").first().click();
    await menuPick(page, "New project");
    await expect.poll(() => ed(page, (p) => p.title)).toMatch(/^Spark · /);
    await expect(page.locator("se-tabs .tab")).toHaveCount(2);
    await ed(page, (p, s) => s.update((d) => (d.title = "Second")));
    await ed(page, (p, s) => s.save());
    await page.locator("spark-editor").getByText("Project").first().click();
    await menuPick(page, "Open project");
    const dialog = page.locator("se-projects");
    await expect(dialog.locator(".row")).toHaveCount(2);
    await dialog.locator(".row").filter({ hasText: "First" }).click();
    await expect.poll(() => ed(page, (p) => p.title)).toBe("First");
    await page.locator("spark-editor").getByText("Project").first().click();
    await menuPick(page, "Open project");
    await dialog.locator(".row").filter({ hasText: "Second" }).locator("button[title='Delete']").click();
    await page.locator(".se-modal button.danger").click();
    await expect(dialog.locator(".row")).toHaveCount(1);
  });

  test("stage size presets change the preview and the spark", async ({ page }) => {
    await openEditor(page);
    await page.locator("se-inspector select").first().selectOption("9:16");
    expect(await ed(page, (p) => p.size)).toEqual([540, 960]);
    const frame = await page.locator("se-preview .frame").boundingBox();
    expect(frame.height / frame.width).toBeCloseTo(960 / 540, 1);
  });

  test("typing into a number field (double-click) edits the clip; clicking the active tab's title renames the project", async ({ page }) => {
    await openEditor(page);
    await ed(page, (p, s, a) => a.addClip(null, null, 0));
    const start = page.locator("se-inspector foyer-number").first();
    await start.locator(".field").dblclick(); // the visible box (narrower than the element)
    const input = start.locator("input");
    await expect(input).toBeFocused();
    await input.fill("2.5");
    await input.press("Enter");
    await expect.poll(() => ed(page, (p) => p.tracks[0].clips[0].start)).toBe(2.5);
    await page.locator("se-tabs .tab.active .name").click();
    const title = page.locator("se-tabs .tab.active input");
    await title.fill("Renamed");
    await title.press("Enter");
    expect(await ed(page, (p) => [p.title, p.autoTitle])).toEqual(["Renamed", false]);
    await expect(page.locator("se-tabs .tab.active .name")).toHaveText("Renamed");
  });

  test("where browser storage is blocked, the editor still works and says so", async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(window, "indexedDB", { get() { throw new Error("blocked"); } }));
    await page.goto("/dist/editor/index.html");
    await page.waitForFunction(() => window.sparkEditor);
    await expect(page.locator("spark-editor").locator(".chip")).toHaveText(/storage unavailable/);
    await ed(page, (p, s, a) => a.loadSamples());
    await expect.poll(() => ed(page, (p) => p.media.length), { timeout: 20000 }).toBe(5);
  });
});
