// Helpers for the editor tests: the page is dist/editor/index.html; window.sparkEditor = { store, actions }.
import { expect } from "@playwright/test";

export const GEN = "tests/fixtures/generated/";
export async function openEditor(page) {
  await page.goto("/dist/editor/index.html");
  await page.waitForFunction(() => window.sparkEditor && document.querySelector("spark-editor")?.shadowRoot?.querySelector("se-timeline"));
  await page.waitForFunction(() => document.querySelector("spark-editor").shadowRoot.querySelector(".chip")?.textContent.includes("browser"));
}
// Evaluate with the project in scope: (p, s, a) = (project, store, actions).
export const ed = (page, fn, arg) => page.evaluate(([src, arg]) => {
  const { store, actions } = window.sparkEditor;
  return new Function("p", "s", "a", "arg", `return (${src})(p, s, a, arg)`)(store.project, store, actions, arg);
}, [fn.toString(), arg]);
export const clips = (page) => ed(page, (p) => p.tracks.flatMap((t) => t.clips.map((c) => ({ ...c, track: t.name, trackType: t.type }))));
export async function samples(page) {
  await ed(page, (p, s, a) => a.loadSamples());
  await expect.poll(() => ed(page, (p) => p.media.length), { timeout: 20000 }).toBe(5);
  return ed(page, (p) => Object.fromEntries(p.media.map((m) => [m.name.split(".")[0], m.id])));
}
export const timeline = (page) => page.locator("se-timeline");
// A track's lane (or head) by the track's name.
export const laneOf = (page, name) => page.locator("se-timeline .row").filter({ has: page.locator(".head .name", { hasText: new RegExp(`^${name}$`) }) }).locator(".lane");
export const headOf = (page, name) => page.locator("se-timeline .row").filter({ has: page.locator(".head .name", { hasText: new RegExp(`^${name}$`) }) }).locator(".head");
export const zoom = (page) => page.evaluate(() => document.querySelector("spark-editor").shadowRoot.querySelector("se-timeline").zoom);
export const clipEl = (page, id) => page.locator(`se-timeline .clip[data-clip="${id}"]`);
export const preview = (page) => page.evaluateHandle(() => document.querySelector("spark-editor").shadowRoot.querySelector("se-preview").player);

// Drag with the mouse from a point by dx/dy (in steps, as a person would).
export async function drag(page, x, y, dx, dy = 0, { alt = false, shift = false } = {}) {
  await page.mouse.move(x, y);
  if (shift) await page.keyboard.down("Shift");
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
  if (alt) await page.keyboard.down("Alt");
  await page.mouse.move(x + dx, y + dy, { steps: 4 });
  if (alt) await page.keyboard.up("Alt");
  await page.mouse.up();
  if (shift) await page.keyboard.up("Shift");
}
// Drag a library item onto the timeline with the mouse, as a person does (native drag and drop).
export async function dragFromLibrary(page, item, target, at = { x: 40, y: 20 }) {
  const a = await item.boundingBox(), b = await target.boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 12, a.y + a.height / 2 + 12, { steps: 3 });
  await page.mouse.move(b.x + at.x, b.y + at.y, { steps: 12 });
  await page.mouse.up();
}
export async function box(locator) {
  await locator.scrollIntoViewIfNeeded();
  return locator.boundingBox();
}
// The items of the open context menu (Foyer's <foyer-context-menu>).
export async function menuItems(page) {
  await page.waitForFunction(() => document.querySelector("foyer-context-menu")?.shadowRoot?.querySelector("button, .item, [role=menuitem]"));
  return page.evaluate(() => {
    const r = document.querySelector("foyer-context-menu").shadowRoot;
    return [...r.querySelectorAll("*")].filter((n) => !n.children.length && n.textContent.trim()).map((n) => n.textContent.trim());
  });
}
export async function menuPick(page, label) {
  await page.locator("foyer-context-menu").getByText(label, { exact: false }).first().click();
}
// Physical-key presses with a different character, as a Dvorak keyboard sends them.
export const physicalKey = (page, code, key, mods = {}) => page.evaluate(([code, key, mods]) => window.dispatchEvent(new KeyboardEvent("keydown", { code, key, bubbles: true, ...mods })), [code, key, mods]);
