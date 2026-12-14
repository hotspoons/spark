// Several open projects (tabs), automatic titles, closing (with a prompt only when work would be lost) and
// the shared media library that every project can use.
import { test, expect } from "@playwright/test";
import { watchErrors } from "./helpers.mjs";
import { openEditor, ed, samples, menuItems, menuPick, laneOf, dragFromLibrary } from "./editor-helpers.mjs";

const tabs = (page) => page.locator("se-tabs .tab");
const tabTitles = (page) => tabs(page).locator(".name").allTextContents();
const active = (page) => page.locator("se-tabs .tab.active");
const projectItems = (page) => page.locator("se-palette .section:not(.shared) .item");
const sharedItems = (page) => page.locator("se-palette .section.shared .item");

test.describe("project tabs", () => {
  test("+ opens a new project in its own tab; each tab has its own media, undo and playhead", async ({ page }) => {
    const w = watchErrors(page);
    await openEditor(page);
    const ids = await samples(page);
    await ed(page, (p, s, a, ids) => (a.addClip(ids.poster, null, 0), s.seek(1.5)), ids);
    await ed(page, (p, s) => s.rename("First"));
    await expect(tabs(page)).toHaveCount(1);

    await page.locator("se-tabs .add").click();
    await expect(tabs(page)).toHaveCount(2);
    await expect(active(page)).toHaveAttribute("data-id", await ed(page, (p) => p.id));
    expect(await ed(page, (p, s) => [p.media.length, p.tracks.flatMap((t) => t.clips).length, s.time, s.past.length])).toEqual([0, 0, 0, 0]);
    await expect(projectItems(page)).toHaveCount(0);
    await ed(page, (p, s, a) => a.addClip(null, null, 0)); // a text clip here
    await ed(page, (p, s) => s.rename("Second"));

    await tabs(page).filter({ hasText: "First" }).click();
    expect(await ed(page, (p, s) => [p.title, p.media.length, s.time])).toEqual(["First", 5, 1.5]);
    await expect(projectItems(page)).toHaveCount(5);
    // Undo here undoes this project's changes only.
    await ed(page, (p, s) => s.undo()); // (the rename)
    await ed(page, (p, s) => s.undo()); // (the clip)
    expect(await ed(page, (p) => p.tracks.flatMap((t) => t.clips).length)).toBe(0);
    await tabs(page).filter({ hasText: "Second" }).click();
    expect(await ed(page, (p) => p.tracks.flatMap((t) => t.clips).map((c) => c.kind))).toEqual(["text"]);
    w.check();
  });

  test("new projects are titled with the date and media count until renamed; clearing the name goes back to that", async ({ page }) => {
    await openEditor(page);
    const date = await page.evaluate(() => new Date().toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }));
    await expect(active(page).locator(".name")).toHaveText(`Spark · ${date} · 0 media`);
    await samples(page);
    await expect(active(page).locator(".name")).toHaveText(`Spark · ${date} · 5 media`);
    // Click the active tab's title to rename it.
    await active(page).locator(".name").click();
    await active(page).locator("input").fill("My trip");
    await active(page).locator("input").press("Enter");
    await expect(active(page).locator(".name")).toHaveText("My trip");
    await ed(page, (p, s, a) => a.removeMedia(p.media[0].id));
    await expect(active(page).locator(".name")).toHaveText("My trip"); // (named: stays put)
    // Escape cancels an edit.
    await active(page).locator(".name").click();
    await active(page).locator("input").fill("Nope");
    await active(page).locator("input").press("Escape");
    await expect(active(page).locator(".name")).toHaveText("My trip");
    // An empty name brings the automatic title back.
    await active(page).locator(".name").click();
    await active(page).locator("input").fill("");
    await active(page).locator("input").press("Enter");
    await expect(active(page).locator(".name")).toHaveText(`Spark · ${date} · 4 media`);
    // Clicking an inactive tab's title switches to it rather than renaming.
    await page.locator("se-tabs .add").click();
    await tabs(page).first().locator(".name").click();
    await expect(tabs(page).first()).toHaveClass(/active/);
    await expect(page.locator("se-tabs input")).toHaveCount(0);
  });

  test("open tabs and the active one come back after a reload", async ({ page }) => {
    await openEditor(page);
    await ed(page, (p, s) => s.rename("One"));
    await ed(page, (p, s, a) => a.newProjectAction());
    await ed(page, (p, s) => s.rename("Two"));
    await ed(page, (p, s, a) => a.newProjectAction());
    await ed(page, (p, s) => s.rename("Three"));
    await tabs(page).filter({ hasText: "Two" }).click();
    await ed(page, (p, s) => s.save());
    await page.reload();
    await page.waitForFunction(() => window.sparkEditor?.store.restored);
    await expect.poll(() => tabTitles(page)).toEqual(["One", "Two", "Three"]);
    await expect(active(page)).toHaveText(/Two/);
  });

  test("× closes a tab without asking (it's saved in the browser); the project can be reopened", async ({ page }) => {
    await openEditor(page);
    await samples(page);
    await ed(page, (p, s) => s.rename("Keep me"));
    await page.locator("se-tabs .add").click();
    await tabs(page).filter({ hasText: "Keep me" }).locator(".x").click();
    await expect(page.locator(".se-modal")).toHaveCount(0);
    await expect(tabs(page)).toHaveCount(1);
    await expect.poll(() => ed(page, (p) => p.title)).not.toBe("Keep me");
    // Reopen it from Project → Open project.
    await page.locator("spark-editor").getByText("Project").first().click();
    await menuPick(page, "Open project");
    await page.locator("se-projects .row").filter({ hasText: "Keep me" }).click();
    await expect(tabs(page)).toHaveCount(1); // (it replaced the untouched empty tab)
    await expect.poll(() => ed(page, (p) => [p.title, p.media.length])).toEqual(["Keep me", 5]);
    // Closing the last tab leaves a fresh project open.
    await active(page).locator(".x").click();
    await expect(tabs(page)).toHaveCount(1);
    await expect.poll(() => ed(page, (p) => [p.media.length, p.autoTitle])).toEqual([0, true]);
  });

  test("closing an empty, untitled tab discards it rather than keeping a blank project", async ({ page }) => {
    await openEditor(page);
    await ed(page, (p, s) => s.rename("Real"));
    await page.locator("se-tabs .add").click();
    await expect(tabs(page)).toHaveCount(2);
    const blank = await ed(page, (p) => p.id);
    await active(page).locator(".x").click();
    await expect(tabs(page)).toHaveCount(1);
    await expect.poll(() => ed(page, (p, s, a) => a.listProjects().then((l) => l.map((x) => x.title)))).toEqual(["Real"]);
    expect(await ed(page, (p, s, a, blank) => s.tabs.some((t) => t.id === blank), blank)).toBe(false);
  });

  test("a tab's right-click menu renames, restores the auto title and closes other tabs", async ({ page }) => {
    await openEditor(page);
    await ed(page, (p, s) => s.rename("A"));
    await ed(page, (p, s, a) => a.newProjectAction());
    await ed(page, (p, s) => s.rename("B"));
    await ed(page, (p, s, a) => a.newProjectAction());
    await ed(page, (p, s) => s.rename("C"));
    await tabs(page).filter({ hasText: "B" }).click({ button: "right" });
    expect(await menuItems(page)).toEqual(expect.arrayContaining(["Rename", "Use the automatic title", "Close", "Close other tabs"]));
    await menuPick(page, "Close other tabs");
    await expect.poll(() => tabTitles(page)).toEqual(["B"]);
    await tabs(page).first().click({ button: "right" });
    await menuPick(page, "Use the automatic title");
    await expect(active(page).locator(".name")).toHaveText(/^Spark · /);
  });

  test("where browser storage is blocked, closing a tab with work in it asks first and can save a project file", async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(window, "indexedDB", { get() { throw new Error("blocked"); } }));
    await page.goto("/dist/editor/index.html");
    await page.waitForFunction(() => window.sparkEditor?.store.restored);
    await ed(page, (p, s, a) => a.addClip(null, null, 0));
    await ed(page, (p, s) => s.rename("Fragile"));
    await page.locator("se-tabs .add").click();
    // An empty tab closes without asking.
    await active(page).locator(".x").click();
    await expect(page.locator(".se-modal")).toHaveCount(0);
    await expect(tabs(page)).toHaveCount(1);
    // One with work asks: Cancel keeps it…
    await active(page).locator(".x").click();
    await expect(page.locator(".se-modal h3")).toHaveText("Close “Fragile”?");
    await expect(page.locator(".se-modal button")).toHaveText(["Cancel", "Save project file", "Close without saving"]);
    await page.locator(".se-modal button", { hasText: "Cancel" }).click();
    expect(await ed(page, (p) => p.title)).toBe("Fragile");
    // …"Save project file" downloads it, then closes.
    await active(page).locator(".x").click();
    const [dl] = await Promise.all([page.waitForEvent("download"), page.locator(".se-modal button", { hasText: "Save project file" }).click()]);
    expect(dl.suggestedFilename()).toBe("fragile.spark");
    await expect.poll(() => ed(page, (p) => p.title)).not.toBe("Fragile");
    // And the page warns before unloading while a project has work in it.
    await ed(page, (p, s, a) => a.addClip(null, null, 0));
    expect(await ed(page, (p, s, a) => a.hasUnsavedWork())).toBe(true);
    const asked = await page.evaluate(() => { const e = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
    expect(asked).toBe(true);
  });
});

test.describe("shared media library", () => {
  test("media promoted to the shared library shows up in every project, and dragging it in adds it to that project", async ({ page }) => {
    const w = watchErrors(page);
    await openEditor(page);
    const ids = await samples(page);
    await expect(page.locator("se-palette .section.shared .hint")).toBeVisible();
    await projectItems(page).filter({ hasText: "poster" }).click({ button: "right" });
    await menuPick(page, "Add to the shared library");
    await expect(sharedItems(page)).toHaveCount(1);
    await expect(projectItems(page).filter({ hasText: "poster" }).locator(".badge")).toContainText("shared");

    await page.locator("se-tabs .add").click();
    await expect(projectItems(page)).toHaveCount(0);
    await expect(sharedItems(page)).toHaveCount(1);
    await dragFromLibrary(page, sharedItems(page).first(), laneOf(page, "Video 1"));
    await expect.poll(() => ed(page, (p) => [p.media.map((m) => m.id), p.tracks.flatMap((t) => t.clips).map((c) => c.media)])).toEqual([[ids.poster], [ids.poster]]);
    // (the same file, not a copy: the preview plays it from browser storage)
    await expect.poll(() => page.evaluate(() => Object.values(document.querySelector("spark-editor").shadowRoot.querySelector("se-preview").player.assets)[0]?.src.slice(0, 5))).toBe("blob:");
    w.check();
  });

  test("a clip's media can be promoted from the timeline; the shared library survives a reload; removing it keeps projects intact", async ({ page }) => {
    await openEditor(page);
    const ids = await samples(page);
    await ed(page, (p, s, a, ids) => a.addClip(ids.jingle, null, 0), ids);
    await page.locator("se-timeline .clip").first().click({ button: "right" });
    await menuPick(page, "Add its media to the shared library");
    await expect(sharedItems(page)).toHaveCount(1);
    await page.locator("se-timeline .clip").first().click({ button: "right" });
    expect(await menuItems(page)).toContain("Its media is in the shared library");
    await page.keyboard.press("Escape");

    await expect.poll(() => ed(page, (p, s) => s.saved)).toBe(true); // (autosaved)
    await page.reload();
    await page.waitForFunction(() => window.sparkEditor?.store.restored);
    await expect(sharedItems(page)).toHaveCount(1);
    // In a new project, the shared tile's menu adds it to the project's media.
    await page.locator("se-tabs .add").click();
    await sharedItems(page).first().click({ button: "right" });
    await menuPick(page, "Add to this project's media");
    await expect.poll(() => ed(page, (p) => p.media.map((m) => m.name))).toEqual(["jingle.mp3"]);
    // Removing it from the shared library leaves both projects' copies alone.
    await sharedItems(page).first().hover();
    await sharedItems(page).first().locator(".tools .del").click();
    await page.locator(".se-modal button.danger").click();
    await expect(sharedItems(page)).toHaveCount(0);
    expect(await ed(page, (p) => p.media.length)).toBe(1);
    await tabs(page).first().click();
    expect(await ed(page, (p, s, a, id) => [p.media.some((m) => m.id === id), s.shared.length], ids.jingle)).toEqual([true, 0]);
  });

  test("deleting a project keeps media that the shared library holds", async ({ page }) => {
    await openEditor(page);
    const ids = await samples(page);
    await ed(page, (p, s, a, id) => a.promote(id), ids.loop);
    await ed(page, (p, s) => s.rename("Doomed"));
    const doomed = await ed(page, (p) => p.id);
    await ed(page, (p, s, a) => a.newProjectAction());
    await ed(page, (p, s, a, id) => a.deleteProject(id), doomed);
    await expect(tabs(page)).toHaveCount(1);
    await ed(page, (p, s, a, id) => a.addClip(id, null, 0), ids.loop);
    await expect.poll(() => page.evaluate(() => Object.values(document.querySelector("spark-editor").shadowRoot.querySelector("se-preview").player.assets)[0]?.src.slice(0, 5))).toBe("blob:");
  });
});

test.describe("shared library: dragging and exporting to it", () => {
  test("dragging project media onto the shared library section shares it (once)", async ({ page }) => {
    await openEditor(page);
    await samples(page);
    await dragFromLibrary(page, projectItems(page).filter({ hasText: "loop" }), page.locator("se-palette .section.shared"), { x: 60, y: 10 });
    await expect(sharedItems(page)).toHaveCount(1);
    await expect(sharedItems(page).first()).toContainText("loop.gif");
    // Already shared: dropping it again changes nothing.
    await dragFromLibrary(page, projectItems(page).filter({ hasText: "loop" }), page.locator("se-palette .section.shared"), { x: 60, y: 10 });
    await expect(sharedItems(page)).toHaveCount(1);
  });

  test("Export → … to the shared library opens the render dialog sending there, not downloading", async ({ page }) => {
    await openEditor(page);
    await page.locator("spark-editor").getByText("Export").first().click();
    expect(await menuItems(page)).toEqual(expect.arrayContaining(["Video to the shared library…", "Sound to the shared library…"]));
    await menuPick(page, "Sound to the shared library");
    const dlg = page.locator("se-render");
    await expect(dlg.locator("input[name=library]")).toBeChecked();
    await expect(dlg.locator("input[name=download]")).not.toBeChecked();
    await expect(dlg.getByText("Render sound").first()).toBeVisible();
    await dlg.locator("button[aria-label=Close]").click();
    // The plain Video… item goes back to downloading.
    await page.locator("spark-editor").getByText("Export").first().click();
    await menuPick(page, "Video (MP4");
    await expect(dlg.locator("input[name=download]")).toBeChecked();
    await expect(dlg.locator("input[name=library]")).not.toBeChecked();
  });
});
