// The Spark viewer (dist/view/index.html) and sharing from the editor: links that carry a whole spark,
// bundles loaded by URL, and files dropped on the viewer.
import { test, expect } from "@playwright/test";
import { readFileSync, copyFileSync } from "node:fs";
import { deflateRawSync } from "node:zlib";
import { watchErrors } from "./helpers.mjs";
import { openEditor, ed, samples, menuPick } from "./editor-helpers.mjs";

const GEN = "tests/fixtures/generated/";
const mounted = (page) => page.waitForFunction(() => document.querySelector("#stage figure")?.__spark?.root);
const title = (page) => page.locator("#title").textContent();

test.describe("viewer", () => {
  test("with nothing to show, it offers to open a spark", async ({ page }) => {
    await page.goto("/dist/view/");
    await expect(page.locator("#open")).toBeVisible();
    await expect(page.locator("#stage")).toBeHidden();
  });

  test("?url= a manifest (assets relative to it) and ?url= a zip bundle", async ({ page }) => {
    const w = watchErrors(page);
    await page.goto("/dist/view/?url=/" + GEN + "show.spark.json");
    await mounted(page);
    expect(await title(page)).toBe("By URL");
    await page.goto("/dist/view/?src=/" + GEN + "show.zip");
    await mounted(page);
    expect(await title(page)).toBe("Zipped");
    w.check();
  });

  test("#spark= and #sparkz= links (a zip with media inside the link)", async ({ page }) => {
    const m = { spark: 1, title: "Linked ✦", size: [320, 180], layers: [{ id: "t", text: "hi" }] };
    await page.goto("/dist/view/#spark=" + Buffer.from(JSON.stringify(m)).toString("base64url"));
    await mounted(page);
    expect(await title(page)).toBe("Linked ✦");
    const zip = readFileSync(GEN + "show.zip");
    await page.goto("/dist/view/?x=1#sparkz=" + deflateRawSync(zip).toString("base64url"));
    await page.reload(); // (a hash change alone doesn't reload)
    await mounted(page);
    expect(await title(page)).toBe("Zipped");
    expect(await page.evaluate(() => Object.values(document.querySelector("#stage figure").__spark.assets).every((a) => a.src.startsWith("blob:")))).toBe(true);
  });

  test("a file chosen (or dropped) opens", async ({ page }) => {
    await page.goto("/dist/view/");
    await page.locator("#file").setInputFiles(GEN + "show.zip");
    await mounted(page);
    expect(await title(page)).toBe("Zipped");
  });

  test("a URL that can't be loaded explains why", async ({ page }) => {
    await page.goto("/dist/view/?url=/nope/missing.spark.json");
    await expect(page.locator("#err")).toBeVisible();
    await expect(page.locator("#err")).toContainText(/Couldn't load/);
  });
});

test.describe("sharing from the editor", () => {
  test("Share link: a #sparkz link that opens the whole spark (media included) in the viewer", async ({ page, context }) => {
    await openEditor(page);
    const ids = await samples(page);
    await ed(page, (p, s, a, ids) => { s.update((d) => (d.title = "Shared ✦")); a.addClip(ids.poster, null, 0); a.addObject(ids.crystal); }, ids);
    await page.locator("spark-editor").getByText("Export").first().click();
    await menuPick(page, "Share link");
    const input = page.locator("se-share input.link").first();
    await expect(input).toBeVisible({ timeout: 20000 });
    const link = await input.inputValue();
    expect(link).toMatch(/\/dist\/view\/#sparkz=[\w-]+$/);
    const viewer = await context.newPage();
    const w = watchErrors(viewer);
    await viewer.goto(link);
    await mounted(viewer);
    expect(await title(viewer)).toBe("Shared ✦");
    expect(await viewer.evaluate(() => { const p = document.querySelector("#stage figure").__spark; return [p.scenes.length, Object.values(p.assets).every((a) => a.src.startsWith("blob:"))]; })).toEqual([1, true]);
    w.check();
  });

  test("Spark bundle: a zip the viewer (and data-spark) load by URL; the dialog builds the viewer link", async ({ page, context }) => {
    await openEditor(page);
    const ids = await samples(page);
    await ed(page, (p, s, a, ids) => { s.update((d) => (d.title = "Bundled")); a.addClip(ids.clip, null, 0); a.addClip(ids.jingle, null, 0); }, ids);
    const [dl] = await Promise.all([page.waitForEvent("download"), ed(page, (p, s, a) => a.exportBundle())]);
    copyFileSync(await dl.path(), GEN + "exported.zip");
    await page.locator("spark-editor").getByText("Export").first().click();
    await menuPick(page, "Share link");
    await page.locator("se-share input[placeholder]").fill("http://localhost:4173/" + GEN + "exported.zip");
    const hosted = await page.locator("se-share input.link").last().inputValue();
    expect(hosted).toContain("/dist/view/?url=http%3A%2F%2Flocalhost");
    const viewer = await context.newPage();
    await viewer.goto(hosted);
    await mounted(viewer);
    expect(await title(viewer)).toBe("Bundled");
    expect(await viewer.evaluate(() => Object.values(document.querySelector("#stage figure").__spark.assets).map((a) => a.type).sort())).toEqual(["audio", "video"]);
  });
});
