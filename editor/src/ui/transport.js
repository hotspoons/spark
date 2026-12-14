// <se-transport>: play controls, clock, editing tools and timeline zoom. Layout and button styling
// follow Foyer Studio's transport bar.
import { LitElement, html, css } from "lit";
import { store } from "../store.js";
import * as act from "../actions.js";
import { icon } from "../foyer/icons.js";
import { showContextMenu } from "../foyer/context-menu.js";
import { base } from "./styles.js";

const pad = (n, w = 2) => String(n).padStart(w, "0");
export const clock = (sec) => {
  const ms = Math.floor((sec % 1) * 1000), s = Math.floor(sec) % 60, m = Math.floor(sec / 60);
  return `${m}:${pad(s)}.${pad(ms, 3)}`;
};

class Transport extends LitElement {
  static properties = { editor: { attribute: false } };
  static styles = [
    base,
    css`
      :host { display: flex; align-items: center; gap: 8px; padding: 7px 12px; border-top: 1px solid var(--color-border); border-bottom: 1px solid var(--color-border);
        background: linear-gradient(180deg, var(--color-surface-elevated), var(--color-surface)); flex-wrap: wrap; }
      .play { color: color-mix(in oklab, var(--color-accent-3) 80%, var(--color-text-muted)); }
      .play.on { color: #fff; background: color-mix(in oklab, var(--color-accent) 60%, var(--color-surface)); border-color: var(--color-accent); }
      .clock { font-family: var(--font-mono); font-size: 13px; min-width: 150px; text-align: right; padding: 3px 9px; border: 1px solid var(--color-border); border-radius: 4px; background: var(--color-surface); }
      .clock span { color: var(--color-text-muted); font-size: 11px; }
      .grow { flex: 1; }
      .zoom { display: flex; align-items: center; gap: 6px; color: var(--color-text-muted); }
      .zoom input { width: 120px; }
      .seg { display: flex; align-items: center; gap: 2px; padding: 0 2px 0 2px; height: 28px; border-radius: 4px; font-size: 11px;
        border: 1px solid var(--color-accent); background: color-mix(in oklab, var(--color-accent) 18%, var(--color-surface)); }
      .seg.loop { border-color: #dece5c; background: color-mix(in oklab, #dece5c 14%, var(--color-surface)); }
      .seg .btn { width: 22px; min-width: 22px; height: 22px; }
      .seg .mono { padding: 0 4px; }
      .seg .btn.on { color: #dece5c; border-color: transparent; background: transparent; }
      .loop.on { color: #dece5c; border-color: #dece5c; background: color-mix(in oklab, #dece5c 20%, var(--color-surface)); }
    `,
  ];

  constructor() {
    super();
    store.addEventListener("change", (e) => {
      if (e.detail === "time") {
        const el = this.renderRoot?.querySelector(".now");
        if (el) el.textContent = clock(store.time);
      } else this.requestUpdate();
    });
  }

  get tl() { return this.editor?.timeline; }

  // The clock text is set directly (it changes every frame), outside Lit's template parts.
  updated() {
    this.renderRoot.querySelector(".now").textContent = clock(store.time);
  }

  addTrackMenu(e) {
    const r = e.currentTarget.getBoundingClientRect();
    showContextMenu({ clientX: r.left, clientY: r.bottom + 4 }, [
      { label: "Video track", icon: "computer-desktop", action: () => act.addTrack("visual") },
      { label: "Audio track", icon: "musical-note", action: () => act.addTrack("audio") },
      { separator: true },
      { label: "Text clip at playhead", icon: "pencil-square", action: () => act.addClip(null, null, store.time) },
      { label: "Box in the 3-D scene", icon: "cube", action: () => act.addObject("box") },
    ]);
  }

  // The marked segment: play it, loop it, export it, clear it.
  segment(r) {
    const ed = this.editor;
    return html`<div class="seg ${r.loop ? "loop" : ""}" title="The marked segment (drag on the ruler to mark one; I and O set its start and end at the playhead)">
      <button class="btn icon ghost" title="Play the segment (Shift+Space)" @click=${() => ed.preview.toggle({ segment: true })}>${icon("play", 12)}</button>
      <span class="mono">${clock(r.start)}–${clock(r.end)}</span>
      <button class="btn icon ghost ${r.loop ? "on" : ""}" title=${r.loop ? "Stop looping the segment (L)" : "Loop the segment (L)"} @click=${() => store.setRange({ ...r, loop: !r.loop })}>${icon("loop", 12)}</button>
      <button class="btn icon ghost" title="Export the segment…" @click=${(e) => showContextMenu(e, [
        { label: "Export the segment as video…", icon: "computer-desktop", action: () => ed.renderRoot.querySelector("se-render").open("video", { segment: true }) },
        { label: "Export the segment's sound (WAV)…", icon: "musical-note", action: () => ed.renderRoot.querySelector("se-render").open("sound", { segment: true }) },
      ])}>${icon("arrow-up-tray", 12)}</button>
      <button class="btn icon ghost" title="Clear the segment" @click=${() => store.setRange(null)}>${icon("x-mark", 12)}</button>
    </div>`;
  }

  render() {
    const p = store.project, z = this.tl?.zoom ?? store.zoom;
    const sliderVal = Math.round((Math.log(z / 4) / Math.log(1200 / 4)) * 1000);
    return html`
      <button class="btn icon" title="Go to start (Home)" @click=${() => store.seek(0)}>${icon("backward-step", 15)}</button>
      <button class="btn icon play ${store.playing ? "on" : ""}" title="Play / pause (Space)" @click=${() => this.editor.preview.toggle()}>${icon(store.playing ? "pause" : "play", 15)}</button>
      <button class="btn icon" title="Go to end (End)" @click=${() => store.seek(p.duration)}>${icon("forward-step", 15)}</button>
      <button class="btn icon loop ${p.loop ? "on" : ""}" title="Loop the spark" @click=${() => store.update((d) => (d.loop = !d.loop))}>${icon("loop", 15)}</button>
      <div class="clock"><b class="now"></b> <span>/ ${clock(p.duration)}</span></div>
      ${store.range ? this.segment(store.range) : ""}
      <span class="sep"></span>
      <button class="btn" title="Split the selected clip at the playhead (S)" @click=${act.splitAtPlayhead}>${icon("scissors", 14)} Split</button>
      <button class="btn" title="Add a keyframe at the playhead (K)" @click=${act.addKeyframe}>◆ Key</button>
      <button class="btn icon" title="Delete the selection (Del)" @click=${act.deleteSelection}>${icon("trash", 14)}</button>
      <button class="btn" @click=${this.addTrackMenu}>${icon("plus", 14)} Add ${icon("chevron-down", 11)}</button>
      <span class="grow"></span>
      <button class="btn ${this.tl?.snap ? "on" : ""}" title="Snap to clip edges, keyframes and the playhead (hold Alt to override)" @click=${() => (this.tl.snap = !this.tl.snap, this.requestUpdate())}>${icon("bolt", 14)} Snap</button>
      <div class="zoom">${icon("magnifying-glass", 14)}
        <input type="range" min="0" max="1000" .value=${String(sliderVal)} aria-label="Timeline zoom"
          @input=${(e) => this.tl?.setZoom(4 * Math.pow(1200 / 4, e.target.value / 1000))}>
        <button class="btn" title="Fit the whole spark" @click=${() => this.tl?.fit()}>Fit</button>
      </div>`;
  }
}
customElements.define("se-transport", Transport);
