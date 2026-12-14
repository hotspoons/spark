// Editor state. Several projects can be open, one tab each; the active tab's project, undo history,
// selection and playhead are the store's own fields (project, past, future, selection, time), so the panels
// only ever see "the project". Every change autosaves to browser storage; open tabs are remembered.
import * as db from "./db.js";
import { newProject, normalize, fixCamera } from "./project.js";

const LIMIT = 200;
const TAB_FIELDS = ["project", "past", "future", "selection", "time", "saved", "saveError", "range"];

// "Spark · Dec 14, 2026 · 3 media" for projects the user hasn't named.
export function autoTitle(p) {
  const date = new Date(p.created || Date.now()).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  return `Spark · ${date} · ${p.media.length} media`;
}
const AUTO = /^Spark · .+ · \d+ media$/;

// Keep an auto-titled project's title current. A title set any other way (not an auto title) is a rename.
function retitle(p) {
  if (p.autoTitle === undefined) p.autoTitle = !p.title || p.title === "Untitled spark" || AUTO.test(p.title);
  else if (p.autoTitle && p.title && !AUTO.test(p.title) && p.title !== "Untitled spark") p.autoTitle = false;
  if (p.autoTitle) p.title = autoTitle(p);
}

class Store extends EventTarget {
  constructor() {
    super();
    this.tabs = []; // [{ id, project, past, future, selection, time, saved }] (the active one's fields live on the store)
    this.activeId = null;
    this.playing = false;
    this.zoom = 80; // px per second
    this.version = 0; // bumps on every project change (the preview rebuilds from it)
    this.shared = []; // the shared library's media (metas), loaded by the app
    this.restored = false; // open tabs aren't remembered until the last session's have been read back
    this.openTab(newProject(), { remember: false });
  }

  emit(what) {
    this.dispatchEvent(new CustomEvent("change", { detail: what }));
  }

  // ---------- tabs
  stash() {
    const t = this.tabs.find((x) => x.id === this.activeId);
    if (t) for (const k of TAB_FIELDS) t[k] = this[k];
  }

  // Open a project in a new tab (or switch to it if it's already open) and make it active.
  openTab(project, { remember = true } = {}) {
    normalize(project);
    retitle(project);
    const open = this.tabs.find((t) => t.id === project.id);
    if (open) return this.activate(open.id);
    this.stash();
    this.tabs.push({ id: project.id, project, past: [], future: [], selection: null, time: 0, saved: true, range: null });
    this.activate(project.id, { stash: false });
    if (remember) this.rememberTabs();
  }

  activate(id, { stash = true } = {}) {
    const t = this.tabs.find((x) => x.id === id);
    if (!t) return;
    if (stash) this.stash();
    if (!this.saved && this.project) this.save(); // (flush the outgoing tab's pending autosave)
    if (this.playing) (this.playing = false), this.emit("playing");
    this.activeId = id;
    for (const k of TAB_FIELDS) this[k] = t[k];
    this.version++;
    this.emit("tabs");
    this.emit("project");
    this.emit("selection");
    this.emit("time");
    this.emit("range");
    this.rememberTabs();
  }

  // Close a tab (after saving it). The last tab closing leaves a fresh project open.
  async closeTab(id) {
    const i = this.tabs.findIndex((x) => x.id === id);
    if (i < 0) return;
    if (id === this.activeId) await this.save();
    this.tabs.splice(i, 1);
    if (!this.tabs.length) return this.openTab(newProject());
    if (id === this.activeId) this.activate(this.tabs[Math.min(i, this.tabs.length - 1)].id, { stash: false });
    else (this.emit("tabs"), this.rememberTabs());
  }

  tab(id) {
    return id === this.activeId ? { id, project: this.project, saved: this.saved, saveError: this.saveError } : this.tabs.find((x) => x.id === id);
  }

  rememberTabs() {
    if (!this.restored) return;
    db.put("meta", "open", this.tabs.map((t) => t.id)).catch(() => {});
    db.put("meta", "last", this.activeId).catch(() => {});
  }

  // ---------- changes, undo and saving
  // fn mutates a draft. One call is one undo step. `transient` changes (during a drag) skip history; the
  // drag's final commit with `from` records the pre-drag snapshot instead.
  update(fn, { transient = false, from = null } = {}) {
    const before = from || JSON.stringify(this.project);
    fn(this.project);
    if (!transient) {
      this.past.push(before);
      if (this.past.length > LIMIT) this.past.shift();
      this.future = [];
    }
    this.touch();
  }

  snapshot() {
    return JSON.stringify(this.project);
  }

  touch() {
    const p = this.project;
    p.modified = Date.now();
    fixCamera(p); // (its end keyframe follows the length)
    if (this.range && this.range.end > p.duration) this.setRange(this.range.start < p.duration - 0.05 ? { ...this.range, end: p.duration } : null);
    retitle(p);
    this.version++;
    this.saved = false;
    this.emit("project");
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), 300);
  }

  // Rename the active project (it stops being auto-titled; an empty name goes back to the auto title).
  rename(title) {
    this.update((p) => {
      p.autoTitle = !title.trim();
      p.title = title.trim() || autoTitle(p);
    });
    this.emit("tabs");
  }

  undo() {
    if (!this.past.length) return;
    this.future.push(this.snapshot());
    this.project = JSON.parse(this.past.pop());
    this.fixSelection();
    this.touch();
  }

  redo() {
    if (!this.future.length) return;
    this.past.push(this.snapshot());
    this.project = JSON.parse(this.future.pop());
    this.fixSelection();
    this.touch();
  }

  // Replace the active tab's project (used when a project file is opened over a fresh, empty tab).
  load(project) {
    normalize(project);
    retitle(project);
    const t = this.tabs.find((x) => x.id === this.activeId);
    if (t) t.id = project.id;
    this.activeId = project.id;
    Object.assign(this, { project, past: [], future: [], selection: null, time: 0, saved: true, range: null });
    this.version++;
    for (const e of ["tabs", "project", "selection", "time", "range"]) this.emit(e);
    this.rememberTabs();
  }

  // Save the active project (its tab may have been switched away from by the time this finishes).
  async save() {
    clearTimeout(this.saveTimer);
    const project = this.project, id = project.id, mark = (patch) => Object.assign(id === this.activeId ? this : this.tabs.find((t) => t.id === id) || {}, patch);
    try {
      await db.put("projects", id, project);
      if (this.restored && id === this.activeId) await db.put("meta", "last", id);
      mark({ saved: true, saveError: null });
    } catch (e) {
      mark({ saveError: e.message || String(e) });
    }
    this.emit("saved");
    this.emit("tabs");
  }

  select(sel) {
    this.selection = sel;
    this.emit("selection");
  }

  // Drop a selection whose target no longer exists (after undo, delete...).
  fixSelection() {
    const s = this.selection, p = this.project;
    if (!s) return;
    const ok =
      (s.kind === "clip" && p.tracks.some((t) => t.clips.some((c) => c.id === s.id))) ||
      (s.kind === "link" && p.links.some((l) => l.id === s.id)) ||
      (s.kind === "object" && p.scene.objects.some((o) => o.id === s.id)) ||
      (s.kind === "track" && p.tracks.some((t) => t.id === s.id)) ||
      s.kind === "camera" || s.kind === "project";
    if (!ok) this.selection = null;
    this.emit("selection");
  }

  // The segment (Foyer's loop range): { start, end, loop } marked on the ruler, or null. Per tab, not saved
  // with the project (it isn't an edit). Play it, loop it, or export just it.
  setRange(r) {
    if (r) {
      const a = Math.max(0, Math.min(r.start, r.end)), b = Math.min(this.project.duration, Math.max(r.start, r.end));
      r = b - a >= 0.05 ? { start: +a.toFixed(3), end: +b.toFixed(3), loop: !!r.loop } : null;
    }
    this.range = r;
    this.emit("range");
  }

  seek(t) {
    this.time = Math.max(0, Math.min(this.project.duration, t));
    this.emit("time");
  }
}

export const store = new Store();
