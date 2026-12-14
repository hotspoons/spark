// <se-palette>: the media library plus text and 3-D shapes. Drag an item onto the timeline (or click
// "+" to add it at the playhead). Dragging carries `application/x-spark-item` = { media } | { text } | { mesh }.
import { LitElement, html, css } from "lit";
import { store } from "../store.js";
import * as act from "../actions.js";
import { icon } from "../foyer/icons.js";
import { confirmDelete, confirmUnshare } from "./dialogs.js";
import { toast } from "../foyer/toast.js";
import { showContextMenu } from "../foyer/context-menu.js";
import { base } from "./styles.js";

export const DRAG_TYPE = "application/x-spark-item";
const TYPE_ICON = { image: "squares-2x2", gif: "sparkles", video: "computer-desktop", audio: "musical-note", model: "cube" };
const EXT = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/svg+xml": "svg", "image/avif": "avif",
  "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov", "audio/mpeg": "mp3", "audio/wav": "wav", "audio/x-wav": "wav",
  "audio/ogg": "ogg", "audio/mp4": "m4a", "audio/flac": "flac", "model/gltf-binary": "glb", "application/zip": "zip" };
const MEDIA_TYPE = /^(image|video|audio)\/|^model\/gltf-binary$|^application\/(x-)?zip/;
const stamp = () => new Date().toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-");

// Clipboard blobs often have no name (a copied screenshot is just "image.png"), so give them one.
function named(blob, i = 0) {
  if (blob.name && blob.name !== "image.png") return blob;
  const ext = EXT[blob.type] || blob.type.split("/")[1] || "bin";
  return new File([blob], `pasted-${stamp()}${i ? "-" + i : ""}.${ext}`, { type: blob.type });
}

// A pasted URL (or data: URI) of a media file is fetched and imported, where the server allows it.
async function fromText(text) {
  const t = text.trim();
  if (!/^(https?:|data:)\S+$/.test(t)) return [];
  try {
    const r = await fetch(t);
    if (!r.ok) throw new Error(`${r.status}`);
    const blob = await r.blob(), name = decodeURIComponent(new URL(t, location.href).pathname.split("/").pop() || "");
    return [named(new File([blob], name && /\.\w+$/.test(name) ? name : "", { type: blob.type }))];
  } catch (e) {
    toast(`Couldn't fetch that link (${e.message}). Download it and drop it here instead.`, { tone: "warn", ttl: 6000 });
    return [];
  }
}

const time = (s) => (s >= 60 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}` : `${s.toFixed(1)}s`);

class Palette extends LitElement {
  static properties = { _busy: { state: true }, _shareDrop: { state: true }, armed: { type: Boolean, reflect: true } };
  static styles = [
    base,
    css`
      :host { display: flex; flex-direction: column; background: var(--color-surface); overflow: hidden; outline: none; position: relative; transition: box-shadow .15s; }
      /* Click the library to "arm" it for pasting. (Not keyboard focus: a focusable host stops native
       * drag-and-drop from starting inside it in Chrome.) */
      :host([armed]) { box-shadow: inset 0 0 0 2px var(--color-accent), inset 0 0 40px color-mix(in oklab, var(--color-accent) 18%, transparent); }
      .armed { display: none; margin: 8px 10px 0; padding: 7px 10px; border-radius: var(--radius-md); font-size: 11px; align-items: center; gap: 8px;
        background: color-mix(in oklab, var(--color-accent) 18%, transparent); border: 1px solid color-mix(in oklab, var(--color-accent) 55%, transparent); }
      :host([armed]) .armed { display: flex; }
      .armed kbd { font: 600 10px var(--font-mono); padding: 1px 5px; border-radius: 3px; border: 1px solid var(--color-border); background: var(--color-surface); }
      .scroll { overflow: auto; flex: 1; padding: 10px; display: flex; flex-direction: column; gap: 14px; }
      .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
      .item {
        position: relative; border: 1px solid var(--color-border); border-radius: var(--radius-md); overflow: hidden;
        background: var(--color-surface-elevated); cursor: grab; transition: border-color .12s, transform .12s;
      }
      .item:hover { border-color: var(--color-accent-3); }
      .item:active { cursor: grabbing; transform: scale(.98); }
      .thumb { aspect-ratio: 16/9; background: #000 center/cover no-repeat; display: grid; place-items: center; color: var(--color-text-muted); }
      .thumb.audio { background: color-mix(in oklab, var(--clip-audio) 18%, var(--color-surface)); color: var(--clip-audio); }
      .thumb.model { background: color-mix(in oklab, var(--clip-scene) 18%, var(--color-surface)); color: var(--clip-scene); }
      .meta { padding: 4px 6px 5px; }
      .name { font-size: 11px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .sub { display: flex; align-items: center; gap: 4px; font-size: 10px; color: var(--color-text-muted); }
      .badge { position: absolute; left: 5px; top: 5px; padding: 1px 5px; border-radius: 4px; font-size: 9px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; background: rgba(0,0,0,.6); color: #fff; }
      .tools { position: absolute; right: 4px; top: 4px; display: none; gap: 3px; }
      .item:hover .tools { display: flex; }
      .tools button { width: 22px; height: 22px; border-radius: 4px; border: 0; background: rgba(0,0,0,.65); color: #fff; cursor: pointer; display: grid; place-items: center; padding: 0; }
      .tools button:hover { background: var(--color-accent); }
      .tools button.del:hover { background: var(--color-danger); }
      svg.wave { width: 100%; height: 60%; }
      .empty { border: 1px dashed var(--color-border); border-radius: var(--radius-md); padding: 16px 12px; text-align: center; color: var(--color-text-muted); font-size: 12px; display: flex; flex-direction: column; gap: 10px; align-items: center; }
      .shapes { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
      .shape { display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 8px 4px 6px; border: 1px solid var(--color-border); border-radius: var(--radius-md); background: var(--color-surface-elevated); cursor: grab; font-size: 10px; color: var(--color-text-muted); }
      .shape:hover { border-color: var(--color-accent-3); color: var(--color-text); }
      .section { display: flex; flex-direction: column; gap: 8px; }
      .label { font-size: 10px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--color-text-muted); display: flex; align-items: center; }
      .label .grow { flex: 1; }
      .section.shared { border-radius: var(--radius-md); transition: box-shadow .12s, background .12s; }
      .section.shared.drop { box-shadow: 0 0 0 2px var(--color-accent); background: color-mix(in oklab, var(--color-accent) 12%, transparent); }
      .drop-hint { display: flex; align-items: center; gap: 6px; justify-content: center; padding: 10px; border: 1px dashed var(--color-accent); border-radius: var(--radius-md); font-size: 11px; color: var(--color-accent-3); pointer-events: none; }
      .hint { font-size: 11px; color: var(--color-text-muted); line-height: 1.4; }
    `,
  ];

  constructor() {
    super();
    store.addEventListener("change", (e) => (e.detail === "project" || e.detail === "shared") && this.requestUpdate());
    // Armed by a click inside, disarmed by a click anywhere else or Esc; while armed, paste imports.
    // On click, not pointerdown: changing state while the button is down cancels a native drag in Chrome
    // (and a drag never makes a click).
    this.addEventListener("click", () => (this.armed = true));
  }

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener("pointerdown", (this._disarm = (e) => !e.composedPath().includes(this) && (this.armed = false)), true);
    window.addEventListener("keydown", (this._esc = (e) => e.key === "Escape" && (this.armed = false)));
    window.addEventListener("paste", (this._paste = (e) => this.armed && this.onPaste(e)));
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener("pointerdown", this._disarm, true);
    window.removeEventListener("keydown", this._esc);
    window.removeEventListener("paste", this._paste);
  }

  // Ctrl/⌘+V while the library has focus: files on the clipboard (copied images, screenshots, files
  // copied in a file manager), or a link to a media file.
  async onPaste(e) {
    if (e.composedPath().some((n) => n.tagName === "INPUT" || n.tagName === "TEXTAREA")) return;
    const cd = e.clipboardData;
    if (!cd) return;
    e.preventDefault();
    let files = [...cd.files];
    if (!files.length) files = [...cd.items].filter((i) => i.kind === "file").map((i) => i.getAsFile()).filter(Boolean);
    files = files.map(named);
    if (!files.length) files = await fromText(cd.getData("text/uri-list") || cd.getData("text/plain"));
    if (!files.length) return toast("Nothing to import on the clipboard: copy an image, audio, video, GIF or GLB file (or a link to one)", { tone: "warn", ttl: 5000 });
    act.importFiles(files);
  }

  // The Paste button reads the clipboard directly (the browser asks for permission the first time).
  async pasteButton() {
    try {
      if (!navigator.clipboard?.read) throw new Error("unsupported");
      const files = [];
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((t) => MEDIA_TYPE.test(t));
        if (type) files.push(named(await item.getType(type), files.length));
        else if (item.types.includes("text/plain")) files.push(...(await fromText(await (await item.getType("text/plain")).text())));
      }
      if (!files.length) return toast("No media on the clipboard. Copy an image, or a link to a media file.", { tone: "warn" });
      act.importFiles(files);
    } catch {
      this.armed = true;
      toast(`Your browser didn't let the button read the clipboard. Press ${navigator.platform?.startsWith("Mac") ? "⌘" : "Ctrl"}+V now instead.`, { tone: "warn", ttl: 5000 });
    }
  }

  // Project media dragged onto the shared library section joins it (if it isn't there already).
  shareOver(e) {
    const id = window.__sparkDrag?.media;
    if (!id || !store.project.media.some((m) => m.id === id) || store.shared.some((m) => m.id === id)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    this._shareDrop = true;
  }
  shareDrop(e) {
    const id = window.__sparkDrag?.media;
    this._shareDrop = false;
    if (!id || store.shared.some((m) => m.id === id) || !store.project.media.some((m) => m.id === id)) return;
    e.preventDefault();
    act.promote(id);
  }

  drag(e, payload) {
    e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(payload));
    e.dataTransfer.setData("text/plain", payload.media ? act.mediaById(payload.media)?.name : payload.mesh || "Text");
    e.dataTransfer.effectAllowed = "copy";
    window.__sparkDrag = payload; // readable during dragover (getData is empty until drop)
  }

  async samples() {
    this._busy = true;
    try {
      await act.loadSamples();
    } finally {
      this._busy = false;
    }
  }

  wave(peaks) {
    if (!peaks?.length) return icon("musical-note", 26);
    const n = peaks.length, d = peaks.map((v, i) => `M${i} ${10 - v * 10}V${10 + v * 10}`).join("");
    return html`<svg class="wave" viewBox="0 0 ${n} 20" preserveAspectRatio="none"><path d=${d} stroke="currentColor" stroke-width="1" vector-effect="non-scaling-stroke"/></svg>`;
  }

  // A media tile. Shared-library tiles (`shared`) add their item to the project when used.
  item(m, shared = false) {
    const thumb = m.thumb ? `background-image:url(${m.thumb})` : "";
    const inShared = !shared && store.shared.some((x) => x.id === m.id);
    return html`
      <div class="item ${shared ? "shared" : ""}" draggable="true" data-id=${m.id} title="${m.name}: drag onto the timeline${shared ? " (from the shared library)" : ""}"
          @dragstart=${(e) => this.drag(e, { media: m.id })} @dragend=${() => (window.__sparkDrag = null)}
          @contextmenu=${(e) => (shared ? this.sharedMenu(e, m) : this.itemMenu(e, m))}>
        <div class="thumb ${m.type}" style=${thumb}>
          ${m.type === "audio" ? this.wave(m.peaks) : m.type === "model" ? icon("cube", 30) : ""}
        </div>
        <span class="badge">${m.type}${inShared ? html` <span title="Also in the shared library">· shared</span>` : ""}</span>
        <div class="tools">
          <button title=${m.type === "model" ? "Add to the 3-D scene" : "Add at the playhead"} @click=${() => act.addClip(m.id, null, store.time)}>${icon("plus", 13)}</button>
          ${shared
            ? html`<button class="del" title="Remove from the shared library" @click=${async () => (await confirmUnshare(m.name)) && act.unshare(m.id)}>${icon("trash", 13)}</button>`
            : html`<button class="del" title="Remove from the project" @click=${async () => (await confirmDelete(m.name)) && act.removeMedia(m.id)}>${icon("trash", 13)}</button>`}
        </div>
        <div class="meta">
          <div class="name">${m.name}</div>
          <div class="sub">${icon(TYPE_ICON[m.type], 11)} ${m.duration ? time(m.duration) : m.width ? `${m.width}×${m.height}` : m.triangles ? `${m.triangles} tris` : ""}</div>
        </div>
      </div>`;
  }

  itemMenu(e, m) {
    e.preventDefault();
    const model = m.type === "model", visual = ["image", "gif", "video"].includes(m.type);
    showContextMenu(e, [
      { heading: m.name },
      { label: model ? "Add to the 3-D scene" : "Add at the playhead", icon: "plus", action: () => act.addClip(m.id, null, store.time) },
      ...(!model ? [{ label: "Add at the playhead on a new track", icon: "queue-list", action: () => act.addClip(m.id, act.addTrack(act.trackTypeFor(m)).id, store.time) }] : []),
      ...(visual ? [{ label: "Use as a texture on a new plane", icon: "square-3-stack-3d", action: () => {
        const o = act.addObject("plane", m.name.replace(/\.\w+$/, ""));
        store.update((p) => Object.assign(p.scene.objects.find((x) => x.id === o.id), { map: m.id, unlit: true, color: "#ffffff" }));
      } }] : []),
      { separator: true },
      store.shared.some((x) => x.id === m.id)
        ? { label: "In the shared library", icon: "check", disabled: true }
        : { label: "Add to the shared library", icon: "circle-stack", action: () => act.promote(m.id) },
      { label: "Remove from the project", icon: "trash", tone: "danger", action: async () => (await confirmDelete(m.name)) && act.removeMedia(m.id) },
    ]);
  }

  sharedMenu(e, m) {
    e.preventDefault();
    const inProject = store.project.media.some((x) => x.id === m.id);
    showContextMenu(e, [
      { heading: `${m.name} · shared` },
      { label: m.type === "model" ? "Add to the 3-D scene" : "Add at the playhead", icon: "plus", action: () => act.addClip(m.id, null, store.time) },
      { label: inProject ? "Already in this project" : "Add to this project's media", icon: "arrow-down-tray", disabled: inProject, action: () => act.useShared(m.id) },
      { separator: true },
      { label: "Remove from the shared library", icon: "trash", tone: "danger", action: async () => (await confirmUnshare(m.name)) && act.unshare(m.id) },
    ]);
  }

  shape(label, ico, payload, add) {
    return html`<div class="shape" draggable="true" title="Drag onto the timeline, or click to add"
      @dragstart=${(e) => this.drag(e, payload)} @dragend=${() => (window.__sparkDrag = null)} @click=${add}>${icon(ico, 20)}${label}</div>`;
  }

  render() {
    const media = store.project.media, shared = store.shared;
    return html`
      <div class="panel-title">${icon("square-3-stack-3d", 13)} Library</div>
      <div class="armed">${icon("clipboard", 14)} <span>Ready: press <kbd>${navigator.platform?.startsWith("Mac") ? "⌘" : "Ctrl"}</kbd>+<kbd>V</kbd> to paste media from the clipboard</span></div>
      <div class="scroll">
        <div class="section">
          <div class="label">Media <span class="grow"></span>
            <button class="btn ghost" style="height:22px;font-size:11px" title="Paste media from the clipboard" @click=${this.pasteButton}>${icon("clipboard", 12)} Paste</button>
            <button class="btn ghost" style="height:22px;font-size:11px" title="Import files or a zip of them" @click=${() => this.getRootNode().host.renderRoot.querySelector("#media").click()}>${icon("plus", 12)} Import</button>
          </div>
          ${media.length
            ? html`<div class="grid">${media.map((m) => this.item(m))}</div>`
            : html`<div class="empty">
                ${icon("arrow-down-tray", 22)}
                <div>Drop images, GIFs, video, audio, GLB models or a zip of them anywhere, use Import, or click here and paste.</div>
                <button class="btn" ?disabled=${this._busy} @click=${this.samples}>${this._busy ? "Adding…" : "Add sample media"}</button>
              </div>`}
          ${media.length ? html`<button class="btn ghost" style="align-self:flex-start;font-size:11px" ?disabled=${this._busy} @click=${this.samples}>${icon("sparkles", 12)} Add sample media</button>` : ""}
        </div>
        <div class="section shared ${this._shareDrop ? "drop" : ""}" @dragover=${this.shareOver} @dragleave=${(e) => !e.currentTarget.contains(e.relatedTarget) && (this._shareDrop = false)} @drop=${this.shareDrop}>
          <div class="label">${icon("circle-stack", 12)}&nbsp;Shared library <span class="grow"></span><span style="text-transform:none;letter-spacing:0;font-weight:400">every project</span></div>
          ${shared.length
            ? html`<div class="grid">${shared.map((m) => this.item(m, true))}</div>`
            : html`<div class="hint">Media you share is available in every project. Drag project media here, right-click media (or a clip) and choose “Add to the shared library”, or send a render here (Export → … to the shared library).</div>`}
          ${this._shareDrop ? html`<div class="drop-hint">${icon("circle-stack", 14)} Drop to share it with every project</div>` : ""}
        </div>
        <div class="section">
          <div class="label">Text & 3-D shapes</div>
          <div class="shapes">
            ${this.shape("Text", "pencil-square", { text: true }, () => act.addClip(null, null, store.time))}
            ${this.shape("Box", "cube", { mesh: "box" }, () => act.addObject("box"))}
            ${this.shape("Sphere", "globe-alt", { mesh: "sphere" }, () => act.addObject("sphere"))}
            ${this.shape("Plane", "square-3-stack-3d", { mesh: "plane" }, () => act.addObject("plane"))}
          </div>
          <div class="hint">Shapes and GLB models go into the 3-D scene. It draws where its row sits among the tracks, so drag that row above a video to put 3-D objects on top. Give a shape a texture (an image, GIF or video) in the inspector.</div>
        </div>
      </div>`;
  }
}
customElements.define("se-palette", Palette);
