// <se-palette>: the media library plus text and 3-D shapes. Drag an item onto the timeline (or click
// "+" to add it at the playhead). Dragging carries `application/x-spark-item` = { media } | { text } | { mesh }.
import { LitElement, html, css } from "lit";
import { store } from "../store.js";
import * as act from "../actions.js";
import { icon } from "../foyer/icons.js";
import { confirmDelete } from "./dialogs.js";
import { base } from "./styles.js";

export const DRAG_TYPE = "application/x-spark-item";
const TYPE_ICON = { image: "squares-2x2", gif: "sparkles", video: "computer-desktop", audio: "musical-note", model: "cube" };
const time = (s) => (s >= 60 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}` : `${s.toFixed(1)}s`);

class Palette extends LitElement {
  static properties = { _busy: { state: true } };
  static styles = [
    base,
    css`
      :host { display: flex; flex-direction: column; background: var(--color-surface); overflow: hidden; }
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
      .hint { font-size: 11px; color: var(--color-text-muted); line-height: 1.4; }
    `,
  ];

  constructor() {
    super();
    store.addEventListener("change", (e) => e.detail === "project" && this.requestUpdate());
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

  item(m) {
    const thumb = m.thumb ? `background-image:url(${m.thumb})` : "";
    return html`
      <div class="item" draggable="true" title="${m.name}: drag onto the timeline" @dragstart=${(e) => this.drag(e, { media: m.id })} @dragend=${() => (window.__sparkDrag = null)}>
        <div class="thumb ${m.type}" style=${thumb}>
          ${m.type === "audio" ? this.wave(m.peaks) : m.type === "model" ? icon("cube", 30) : ""}
        </div>
        <span class="badge">${m.type}</span>
        <div class="tools">
          <button title=${m.type === "model" ? "Add to the 3-D scene" : "Add at the playhead"} @click=${() => act.addClip(m.id, null, store.time)}>${icon("plus", 13)}</button>
          <button class="del" title="Remove from the project" @click=${async () => (await confirmDelete(m.name)) && act.removeMedia(m.id)}>${icon("trash", 13)}</button>
        </div>
        <div class="meta">
          <div class="name">${m.name}</div>
          <div class="sub">${icon(TYPE_ICON[m.type], 11)} ${m.duration ? time(m.duration) : m.width ? `${m.width}×${m.height}` : m.triangles ? `${m.triangles} tris` : ""}</div>
        </div>
      </div>`;
  }

  shape(label, ico, payload, add) {
    return html`<div class="shape" draggable="true" title="Drag onto the timeline, or click to add"
      @dragstart=${(e) => this.drag(e, payload)} @dragend=${() => (window.__sparkDrag = null)} @click=${add}>${icon(ico, 20)}${label}</div>`;
  }

  render() {
    const media = store.project.media;
    return html`
      <div class="panel-title">${icon("square-3-stack-3d", 13)} Library</div>
      <div class="scroll">
        <div class="section">
          <div class="label">Media <span class="grow"></span>
            <button class="btn ghost" style="height:22px;font-size:11px" @click=${() => this.getRootNode().host.renderRoot.querySelector("#media").click()}>${icon("plus", 12)} Import</button>
          </div>
          ${media.length
            ? html`<div class="grid">${media.map((m) => this.item(m))}</div>`
            : html`<div class="empty">
                ${icon("arrow-down-tray", 22)}
                <div>Drop images, GIFs, video, audio or GLB models anywhere, or use Import.</div>
                <button class="btn" ?disabled=${this._busy} @click=${this.samples}>${this._busy ? "Adding…" : "Add sample media"}</button>
              </div>`}
          ${media.length ? html`<button class="btn ghost" style="align-self:flex-start;font-size:11px" ?disabled=${this._busy} @click=${this.samples}>${icon("sparkles", 12)} Add sample media</button>` : ""}
        </div>
        <div class="section">
          <div class="label">Text & 3-D shapes</div>
          <div class="shapes">
            ${this.shape("Text", "pencil-square", { text: true }, () => act.addClip(null, null, store.time))}
            ${this.shape("Box", "cube", { mesh: "box" }, () => act.addObject("box"))}
            ${this.shape("Sphere", "globe-alt", { mesh: "sphere" }, () => act.addObject("sphere"))}
            ${this.shape("Plane", "square-3-stack-3d", { mesh: "plane" }, () => act.addObject("plane"))}
          </div>
          <div class="hint">Shapes and GLB models go into the 3-D scene, which draws beneath the video tracks. Give a shape a texture (an image, GIF or video) in the inspector.</div>
        </div>
      </div>`;
  }
}
customElements.define("se-palette", Palette);
