// The editor store's tabs: each open project keeps its own undo history, selection and playhead; auto titles;
// saving the right project when tabs switch. (Node has no IndexedDB, so storage is the in-memory fallback.)
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { store, autoTitle } from "../../editor/src/store.js";
import { newProject } from "../../editor/src/project.js";
import * as db from "../../editor/src/db.js";

const tick = () => new Promise((r) => setTimeout(r, 0));
store.restored = true;

describe("editor store tabs", () => {
  test("a new project is auto-titled with its date and media count, and keeps up as media changes", () => {
    const p = newProject();
    p.created = Date.UTC(2026, 11, 14, 12);
    store.openTab(p);
    assert.equal(store.project.autoTitle, true);
    assert.match(store.project.title, /^Spark · .*2026 · 0 media$/);
    store.update((d) => d.media.push({ id: "m1", name: "a.png", type: "image" }));
    assert.match(store.project.title, / · 1 media$/);
    assert.equal(store.project.title, autoTitle(store.project));
  });

  test("renaming stops auto titles; an empty name brings them back; any other title set counts as a rename", () => {
    store.openTab(newProject());
    store.rename("Holiday");
    assert.deepEqual([store.project.title, store.project.autoTitle], ["Holiday", false]);
    store.update((d) => d.media.push({ id: "m2", name: "b.png", type: "image" }));
    assert.equal(store.project.title, "Holiday");
    store.rename("  ");
    assert.equal(store.project.autoTitle, true);
    assert.match(store.project.title, / · 1 media$/);
    store.update((d) => (d.title = "Set directly"));
    assert.deepEqual([store.project.title, store.project.autoTitle], ["Set directly", false]);
  });

  test("projects with their own titles (files, older saves) aren't auto-titled; old 'Untitled spark' ones are", () => {
    store.openTab({ ...newProject(), title: "From a file" });
    assert.deepEqual([store.project.title, store.project.autoTitle], ["From a file", false]);
    store.openTab({ ...newProject(), title: "Untitled spark" });
    assert.equal(store.project.autoTitle, true);
    assert.match(store.project.title, /^Spark · /);
  });

  test("each tab keeps its own project, undo history, selection and playhead", () => {
    const a = newProject(), b = newProject();
    store.openTab(a);
    store.update((d) => (d.duration = 7));
    store.select({ kind: "project" });
    store.seek(2);
    store.openTab(b);
    assert.deepEqual([store.project.id, store.past.length, store.selection, store.time], [b.id, 0, null, 0]);
    store.update((d) => (d.duration = 3));
    store.activate(a.id);
    assert.deepEqual([store.project.duration, store.past.length, store.selection, store.time], [7, 1, { kind: "project" }, 2]);
    store.undo();
    assert.equal(store.project.duration, newProject().duration);
    store.activate(b.id);
    assert.equal(store.project.duration, 3);
    store.openTab(a); // (already open: switches to it)
    assert.equal(store.activeId, a.id);
    assert.equal(store.tabs.filter((t) => t.id === a.id).length, 1);
  });

  test("switching tabs saves the outgoing project's pending changes, to that project", async () => {
    const a = newProject(), b = newProject();
    store.openTab(a);
    store.openTab(b);
    store.activate(a.id);
    store.rename("Edited A");
    store.activate(b.id); // (before the autosave fires)
    await tick();
    assert.equal((await db.get("projects", a.id)).title, "Edited A");
    assert.notEqual((await db.get("projects", b.id))?.title, "Edited A");
    assert.equal(store.tab(a.id).saved, true);
  });

  test("closing tabs: the next one activates; closing the last leaves a fresh project; open tabs are remembered", async () => {
    for (const t of [...store.tabs]) await store.closeTab(t.id);
    assert.equal(store.tabs.length, 1);
    assert.equal(store.project.media.length, 0);
    const a = newProject(), b = newProject();
    store.openTab(a);
    store.openTab(b);
    await tick();
    assert.deepEqual(await db.get("meta", "open"), store.tabs.map((t) => t.id));
    await store.closeTab(b.id);
    assert.equal(store.activeId, a.id);
    await tick();
    assert.equal((await db.get("meta", "open")).includes(b.id), false);
  });
});
