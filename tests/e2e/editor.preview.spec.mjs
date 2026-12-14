// Editor: the Preview modal plays the spark as viewers will see it.
import { test, expect } from "@playwright/test";
import { watchErrors } from "./helpers.mjs";
import { openEditor, ed, samples, physicalKey } from "./editor-helpers.mjs";

const modal = (page) => page.locator("se-spark-preview");
const player = (page) => page.evaluateHandle(() => document.querySelector("spark-editor").shadowRoot.querySelector("se-spark-preview").player);

test("Preview opens a large, playing player with the spark's own controls; Esc closes it", async ({ page }) => {
  const w = watchErrors(page);
  await openEditor(page);
  const ids = await samples(page);
  await ed(page, (p, s, a, ids) => { a.addClip(ids.poster, null, 0); a.addClip(ids.jingle, null, 0); a.addObject(ids.crystal); s.update((d) => (d.controls = { fullscreen: true, volume: true, navigate: true })); }, ids);
  await page.locator("spark-editor").getByRole("button", { name: /Preview/ }).click();
  await expect(modal(page).locator(".spark-player")).toBeVisible();
  const box = await modal(page).locator(".spark-player").boundingBox();
  expect(box.width).toBeGreaterThan(1400 * 0.6); // most of the screen
  const stage = await page.evaluate(() => { const p = document.querySelector("spark-editor").shadowRoot.querySelector("se-spark-preview").player; return [p.root.getBoundingClientRect().width, p.stage.getBoundingClientRect().width]; });
  expect(Math.abs(stage[0] - stage[1])).toBeLessThan(2); // the stage fills the player
  const p = await player(page);
  await expect.poll(() => p.evaluate((p) => p.playing && p.T > 0.2)).toBe(true);
  const buttons = await modal(page).locator(".spark-bar button").evaluateAll((bs) => bs.map((b) => b.getAttribute("aria-label")));
  expect(buttons).toEqual(expect.arrayContaining(["Play or pause (space)", "Mute (m)", "Full screen (f)"]));
  await expect(modal(page).locator(".spark-explore")).toHaveCount(1);
  // editor shortcuts stand down while it's open: Delete doesn't delete, S doesn't split
  await ed(page, (p, s) => s.select({ kind: "clip", id: p.tracks[0].clips[0].id }));
  await physicalKey(page, "Delete", "Delete");
  expect(await ed(page, (p) => p.tracks[0].clips.length)).toBe(1);
  await page.keyboard.press("Escape");
  await expect(modal(page).locator(".spark-player")).toHaveCount(0);
  w.check();
});

test("P opens it; From playhead starts where the editor's playhead is; clicking outside closes", async ({ page }) => {
  await openEditor(page);
  await ed(page, (p, s, a) => { a.addClip(null, null, 0); s.update((d) => (d.duration = 10)); s.seek(6); });
  await physicalKey(page, "KeyP", "l"); // Dvorak: the P key types "l"
  await expect(modal(page).locator(".spark-player")).toBeVisible();
  expect(await (await player(page)).evaluate((p) => p.T)).toBeLessThan(1);
  await modal(page).getByText("From playhead").click();
  expect(await (await player(page)).evaluate((p) => p.T)).toBeGreaterThanOrEqual(6);
  await page.mouse.click(5, 5);
  await expect(modal(page).locator(".spark-player")).toHaveCount(0);
});

test("the preview reflects the latest edits each time it opens", async ({ page }) => {
  await openEditor(page);
  await ed(page, (p, s, a) => a.addClip(null, null, 0));
  await page.locator("spark-editor").getByRole("button", { name: /Preview/ }).click();
  expect(await (await player(page)).evaluate((p) => p.layers.length)).toBe(1);
  await page.keyboard.press("Escape");
  await ed(page, (p, s, a) => a.addClip(null, null, 0));
  await page.locator("spark-editor").getByRole("button", { name: /Preview/ }).click();
  expect(await (await player(page)).evaluate((p) => p.layers.length)).toBe(2);
});
