// Editor state: the project (with undo/redo and autosave to browser storage) plus UI state that isn't
// saved (selection, playhead, zoom). Components subscribe and re-render on "change".
import * as db from "./db.js";
import { newProject, normalize } from "./project.js";

const LIMIT = 200;

class Store extends EventTarget {
  constructor() {
    super();
    this.project = newProject();
    this.past = [];
    this.future = [];
    this.selection = null; // { kind: clip|link|object|camera|track|key, id, key? (index), owner? }
    this.time = 0;
    this.playing = false;
    this.zoom = 80; // px per second
    this.saved = true;
    this.version = 0; // bumps on every project change (the preview rebuilds from it)
  }

  emit(what) {
    this.dispatchEvent(new CustomEvent("change", { detail: what }));
  }

  // Change the project: fn mutates a draft. One call is one undo step. `transient` changes (during a
  // drag) skip history; the drag's final commit with `from` records the pre-drag snapshot instead.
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
    this.project.modified = Date.now();
    this.version++;
    this.saved = false;
    this.emit("project");
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), 600);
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

  load(project) {
    this.project = normalize(project);
    this.past = [];
    this.future = [];
    this.selection = null;
    this.time = 0;
    this.version++;
    this.saved = true;
    this.emit("project");
    this.emit("selection");
    this.emit("time");
  }

  async save() {
    await db.put("projects", this.project.id, this.project);
    await db.put("meta", "last", this.project.id);
    this.saved = true;
    this.emit("saved");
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

  seek(t) {
    this.time = Math.max(0, Math.min(this.project.duration, t));
    this.emit("time");
  }
}

export const store = new Store();
