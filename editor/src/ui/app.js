// <spark-editor>: the app shell. Top bar with project/import/export menus, then palette | preview |
// inspector, then the transport and the timeline (resizable). Also owns keyboard shortcuts and
// file drag-and-drop anywhere in the window.
import { LitElement, html, css } from "lit";
import { store } from "../store.js";
import * as db from "../db.js";
import * as act from "../actions.js";
import { icon } from "../foyer/icons.js";
import { showContextMenu } from "../foyer/context-menu.js";
import { toast } from "../foyer/toast.js";
import { THEMES, THEME_META, getTheme, setTheme, applyTheme, onThemeChange } from "../foyer/theme.js";
import { base } from "./styles.js";
import "./palette.js";
import "./preview.js";
import "./inspector.js";
import "./transport.js";
import "./timeline.js";
import "./projects-dialog.js";
import "./render-dialog.js";
import "./share-dialog.js";
import "./preview-dialog.js";
import "./tabs.js";

const typing = (e) => e.composedPath().some((n) => n.tagName === "INPUT" || n.tagName === "TEXTAREA" || n.tagName === "SELECT" || n.isContentEditable);
const mod = navigator.platform?.startsWith("Mac") ? "⌘" : "Ctrl+";

class SparkEditor extends LitElement {
  static properties = { _timelineH: { state: true }, _dropping: { state: true }, _persistent: { state: true }, _layout: { state: true } };

  static styles = [
    base,
    css`
      :host { display: grid; grid-template-rows: 46px minmax(0, 1fr) 6px auto auto; height: 100%; overflow: hidden; background: var(--color-surface); }
      header {
        display: flex; align-items: center; gap: 8px; padding: 0 12px; border-bottom: 1px solid var(--color-border);
        background: linear-gradient(180deg, var(--color-surface-elevated), var(--color-surface));
      }
      .logo { display: flex; align-items: center; gap: 7px; font-weight: 600; font-size: 15px; letter-spacing: -.2px; margin-right: 6px; white-space: nowrap; }
      .logo b { color: #ffb347; font-size: 18px; }
      se-tabs { flex: 1; margin-left: 6px; }
      .chip { font-size: 11px; padding: 3px 8px; border-radius: 999px; border: 1px solid var(--color-border); color: var(--color-text-muted); white-space: nowrap; }
      .chip.warn { color: var(--color-warning); border-color: color-mix(in oklab, var(--color-warning) 60%, transparent); }
      .main { display: grid; min-height: 0; }
      se-palette, se-inspector { min-height: 0; min-width: 0; overflow: hidden; }
      /* hidden panels keep their (zero-width) grid slots, so the preview stays in the middle column */
      .main > .hidden { visibility: hidden; pointer-events: none; overflow: hidden; }
      .vsplit { cursor: col-resize; background: var(--color-surface-elevated); border-left: 1px solid var(--color-border); border-right: 1px solid var(--color-border); }
      .vsplit:hover, .vsplit.drag { background: color-mix(in oklab, var(--color-accent) 40%, var(--color-surface-elevated)); }
      .split { cursor: ns-resize; background: var(--color-surface-elevated); border-top: 1px solid var(--color-border); }
      .split:hover { background: color-mix(in oklab, var(--color-accent) 40%, var(--color-surface-elevated)); }
      se-timeline { min-height: 120px; }
      .drop {
        position: fixed; inset: 10px; border: 2px dashed var(--color-accent); border-radius: 14px; z-index: 4000;
        background: color-mix(in oklab, var(--color-accent) 14%, transparent); display: grid; place-items: center;
        font-size: 18px; font-weight: 600; pointer-events: none;
      }
      input[type="file"] { display: none; }
    `,
  ];

  constructor() {
    super();
    this._timelineH = Math.round(window.innerHeight * 0.36);
    // Panel layout (library and inspector widths, shown or hidden), remembered where storage allows.
    this._layout = { left: 250, right: 300, showLeft: true, showRight: true };
    try { Object.assign(this._layout, JSON.parse(localStorage.getItem("spark-editor.layout") || "{}")); } catch {}
    this._persistent = true;
    store.addEventListener("change", (e) => (e.detail === "project" || e.detail === "saved") && this.requestUpdate());
  }

  async connectedCallback() {
    super.connectedCallback();
    applyTheme();
    onThemeChange(() => this.requestUpdate());
    window.addEventListener("keydown", (this._onKey = (e) => this.onKey(e)));
    window.addEventListener("dragover", (this._onDragOver = (e) => this.onDragOver(e)));
    window.addEventListener("dragleave", (this._onDragLeave = (e) => !e.relatedTarget && (this._dropping = false)));
    window.addEventListener("drop", (this._onDrop = (e) => this.onDrop(e)));
    window.addEventListener("beforeunload", (this._onUnload = (e) => this.onUnload(e)));
    document.addEventListener("visibilitychange", (this._onHide = () => document.hidden && !store.saved && store.save()));
    await act.restoreLast();
    this._persistent = db.persistent;
    if (!db.persistent) toast("Browser storage isn't available here, so work lasts this session only. Save a project file to keep it.", { tone: "warn", ttl: 8000 });
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener("keydown", this._onKey);
    window.removeEventListener("dragover", this._onDragOver);
    window.removeEventListener("dragleave", this._onDragLeave);
    window.removeEventListener("drop", this._onDrop);
    window.removeEventListener("beforeunload", this._onUnload);
    document.removeEventListener("visibilitychange", this._onHide);
  }

  // Leaving the page: flush the pending autosave, and ask first if open projects can't be kept.
  onUnload(e) {
    if (!store.saved) store.save();
    if (act.hasUnsavedWork()) (e.preventDefault(), (e.returnValue = ""));
  }

  // Files from the desktop: import into the palette (a project file opens instead).
  onDragOver(e) {
    if (![...e.dataTransfer.types].includes("Files")) return;
    e.preventDefault();
    this._dropping = true;
  }
  onDrop(e) {
    this._dropping = false;
    const files = [...(e.dataTransfer?.files || [])];
    if (!files.length || e.defaultPrevented) return;
    e.preventDefault();
    // A .spark project (or an older .spark-project.json) opens; anything else, zips included, is imported.
    const proj = files.find((f) => /\.spark$|\.spark-project\.json$/i.test(f.name));
    if (proj) return act.openProjectFile(proj);
    act.importFiles(files);
  }

  // Shortcuts match physical keys (KeyboardEvent.code), so they stay put on Dvorak and other layouts.
  onKey(e) {
    if (typing(e) || this.sparkPreview?._open) return; // (the preview's player has its own keys)
    const c = e.code, cmd = e.metaKey || e.ctrlKey;
    const run = (fn) => (e.preventDefault(), fn());
    if (cmd && c === "KeyZ") return run(() => (e.shiftKey ? store.redo() : store.undo()));
    if (cmd && c === "KeyY") return run(() => store.redo());
    if (cmd && c === "KeyD") return run(act.duplicateSelection);
    // Copy, cut and paste clips and 3-D objects. (While the library is armed, paste imports from the system
    // clipboard instead; with text selected on the page, copy is left to the browser.)
    if (cmd && (c === "KeyC" || c === "KeyX") && !e.shiftKey) {
      if (!["clip", "object"].includes(store.selection?.kind) || String(window.getSelection?.() || "")) return;
      return run(() => act.copySelection({ cut: c === "KeyX" }));
    }
    if (cmd && c === "KeyV" && !e.shiftKey) {
      if (this.renderRoot.querySelector("se-palette")?.armed || !act.copied()) return;
      return run(() => act.paste());
    }
    if (cmd && c === "KeyS") return run(() => act.saveProjectFile());
    if (cmd || e.altKey) return;
    if (c === "Space") return run(() => this.preview.toggle({ segment: e.shiftKey && !!store.range }));
    // Segment start / finish at the playhead (I and O, as in video editors), L loops it.
    if (c === "KeyI" || c === "KeyO") return run(() => act.markSegment(c === "KeyI" ? "start" : "end"));
    if (c === "KeyL" && store.range) return run(() => store.setRange({ ...store.range, loop: !store.range.loop }));
    if (c === "Delete" || c === "Backspace") return run(act.deleteSelection);
    if (c === "KeyS") return run(act.splitAtPlayhead);
    if (c === "KeyK") return run(act.addKeyframe);
    if (c === "KeyP") return run(() => this.sparkPreview.open());
    if (c === "Home") return run(() => store.seek(0));
    if (c === "End") return run(() => store.seek(store.project.duration));
    if (c === "ArrowLeft" || c === "ArrowRight") {
      const dir = c === "ArrowLeft" ? -1 : 1;
      return run(() => (store.selection?.kind === "clip" ? act.nudge(dir, e.shiftKey) : store.seek(store.time + dir * (e.shiftKey ? 1 : 1 / 30))));
    }
    if (c === "Equal" || c === "NumpadAdd" || c === "Minus" || c === "NumpadSubtract") return run(() => this.timeline.zoomBy(c.includes("Minus") || c.includes("Subtract") ? 1 / 1.25 : 1.25));
    if (c === "Escape") return store.select(null);
  }

  get preview() { return this.renderRoot.querySelector("se-preview"); }
  get sparkPreview() { return this.renderRoot.querySelector("se-spark-preview"); }
  get tabs() { return this.renderRoot.querySelector("se-tabs"); }
  get timeline() { return this.renderRoot.querySelector("se-timeline"); }

  menu(e, items) {
    const r = e.currentTarget.getBoundingClientRect();
    showContextMenu({ clientX: r.left, clientY: r.bottom + 4 }, items);
  }

  projectMenu(e) {
    this.menu(e, [
      { label: "New project", icon: "plus", action: () => act.newProjectAction() },
      { label: "Open project…", icon: "folder-open", action: () => this.renderRoot.querySelector("se-projects").open() },
      { label: "Rename project", icon: "pencil-square", action: () => this.tabs.edit() },
      { label: "Close project", icon: "x-mark", action: () => act.closeProject(store.activeId) },
      { separator: true },
      { label: "Save project file (.spark)", icon: "arrow-down-tray", shortcut: `${mod}S`, action: () => act.saveProjectFile() },
      { label: "Open project file (.spark)…", icon: "arrow-up-tray", action: () => this.renderRoot.querySelector("#projfile").click() },
      { separator: true },
      { label: "Project settings", icon: "cog-6-tooth", action: () => store.select({ kind: "project" }) },
    ]);
  }

  themeMenu(e) {
    this.menu(e, [
      { heading: "Theme" },
      ...THEMES.map((t) => ({ label: `${THEME_META[t].label}${t === getTheme() ? "  ✓" : ""}`, icon: THEME_META[t].icon, action: () => setTheme(t) })),
    ]);
  }

  exportMenu(e) {
    this.menu(e, [
      { heading: "Export" },
      { label: "Video (MP4 / WebM)…", icon: "computer-desktop", action: () => this.renderRoot.querySelector("se-render").open() },
      { label: "Sound only (WAV)…", icon: "musical-note", action: () => this.renderRoot.querySelector("se-render").open("sound") },
      { heading: "To the shared media library" },
      { label: "Video to the shared library…", icon: "circle-stack", action: () => this.renderRoot.querySelector("se-render").open("video", { library: true }) },
      { label: "Sound to the shared library…", icon: "circle-stack", action: () => this.renderRoot.querySelector("se-render").open("sound", { library: true }) },
      { heading: "Files" },
      { label: "Share link…", icon: "paper-airplane", action: () => this.renderRoot.querySelector("se-share").open() },
      { label: "Self-contained HTML page", icon: "globe-alt", action: () => act.exportHtml() },
      { label: "Spark bundle (.zip: manifest + media)", icon: "arrow-down-tray", action: () => act.exportBundle() },
      { label: "Spark manifest (.spark.json)", icon: "document-text", action: () => act.exportManifest() },
    ]);
  }

  setLayout(patch) {
    this._layout = { ...this._layout, ...patch };
    try { localStorage.setItem("spark-editor.layout", JSON.stringify(this._layout)); } catch {}
  }

  // Drag the bar between the preview and the library (side "left") or the inspector ("right").
  startSide(e, side) {
    const x0 = e.clientX, w0 = this._layout[side], bar = e.currentTarget;
    bar.classList.add("drag");
    const move = (ev) => {
      const w = Math.round(w0 + (side === "left" ? 1 : -1) * (ev.clientX - x0));
      this.setLayout({ [side]: Math.max(180, Math.min(Math.round(window.innerWidth * 0.45), w)) });
    };
    const up = () => (bar.classList.remove("drag"), window.removeEventListener("pointermove", move), window.removeEventListener("pointerup", up));
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  startSplit(e) {
    const y0 = e.clientY, h0 = this._timelineH;
    const move = (ev) => (this._timelineH = Math.max(140, Math.min(window.innerHeight - 260, h0 - (ev.clientY - y0))));
    const up = () => (window.removeEventListener("pointermove", move), window.removeEventListener("pointerup", up));
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  render() {
    const L = this._layout;
    return html`
      <header>
        <div class="logo"><b>✦</b> Spark Editor</div>
        <button class="btn ghost" @click=${this.projectMenu}>${icon("folder", 15)} Project ${icon("chevron-down", 12)}</button>
        <button class="btn ghost" @click=${() => this.renderRoot.querySelector("#media").click()}>${icon("plus", 15)} Import media</button>
        <button class="btn ghost" @click=${this.exportMenu}>${icon("arrow-up-tray", 15)} Export ${icon("chevron-down", 12)}</button>
        <button class="btn primary" title="Preview the spark as viewers will see it (P)" @click=${() => this.sparkPreview.open()}>${icon("play", 13)} Preview</button>
        <span class="sep"></span>
        <button class="btn icon ghost" title="Undo (${mod}Z)" ?disabled=${!store.past.length} @click=${() => store.undo()}>${icon("arrow-uturn-left", 16)}</button>
        <button class="btn icon ghost" title="Redo (${mod}⇧Z)" ?disabled=${!store.future.length} @click=${() => store.redo()}>${icon("arrow-uturn-right", 16)}</button>
        <se-tabs></se-tabs>
        <button class="btn icon ghost ${this._layout.showLeft ? "" : "on"}" title="${this._layout.showLeft ? "Hide" : "Show"} the library" aria-label="Toggle the library"
          @click=${() => this.setLayout({ showLeft: !this._layout.showLeft })}>${icon("dock-left", 16)}</button>
        <button class="btn icon ghost ${this._layout.showRight ? "" : "on"}" title="${this._layout.showRight ? "Hide" : "Show"} the inspector" aria-label="Toggle the inspector"
          @click=${() => this.setLayout({ showRight: !this._layout.showRight })}>${icon("dock-right", 16)}</button>
        <button class="btn icon ghost" title="Theme: ${THEME_META[getTheme()].label}" @click=${this.themeMenu}>${icon(THEME_META[getTheme()].icon, 16)}</button>
        <span class="chip ${this._persistent ? "" : "warn"}" title=${this._persistent ? "Projects and media are kept in this browser (IndexedDB)" : "No browser storage here: save a project file to keep your work"}>
          ${this._persistent ? (store.saved ? "Saved in this browser" : "Saving…") : "Not saved: storage unavailable"}
        </span>
        <input id="media" type="file" multiple accept="image/*,video/*,audio/*,.glb,.gif,.zip,application/zip" @change=${(e) => (act.importFiles([...e.target.files]), (e.target.value = ""))}>
        <input id="projfile" type="file" accept=".spark,.json" @change=${(e) => (e.target.files[0] && act.openProjectFile(e.target.files[0]), (e.target.value = ""))}>
      </header>
      <div class="main" style="grid-template-columns:${L.showLeft ? `${L.left}px 5px` : "0 0"} minmax(0, 1fr) ${L.showRight ? `5px ${L.right}px` : "0 0"}">
        <se-palette class=${L.showLeft ? "" : "hidden"}></se-palette>
        <div class="vsplit ${L.showLeft ? "" : "hidden"}" title="Drag to resize the library" @pointerdown=${(e) => this.startSide(e, "left")}></div>
        <se-preview></se-preview>
        <div class="vsplit ${L.showRight ? "" : "hidden"}" title="Drag to resize the inspector" @pointerdown=${(e) => this.startSide(e, "right")}></div>
        <se-inspector class=${L.showRight ? "" : "hidden"}></se-inspector>
      </div>
      <div class="split" @pointerdown=${this.startSplit} title="Drag to resize the timeline"></div>
      <se-transport .editor=${this}></se-transport>
      <se-timeline style="height:${this._timelineH}px"></se-timeline>
      <se-projects></se-projects>
      <se-render></se-render>
      <se-share></se-share>
      <se-spark-preview></se-spark-preview>
      ${this._dropping ? html`<div class="drop">Drop images, GIFs, video, audio, GLB models or a zip of them to import, or a .spark project to open it</div>` : ""}
    `;
  }
}
customElements.define("spark-editor", SparkEditor);
