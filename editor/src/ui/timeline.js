// <se-timeline>: tracks of clips, links between them, and the 3-D scene's objects and camera as keyframe
// rows. One scroller holds the sticky ruler, sticky track heads and the lanes (the Foyer Studio
// layout), so nothing needs scroll syncing. Pointer interactions live in timeline-drag.js.
import { LitElement, html, svg } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { store } from "../store.js";
import * as act from "../actions.js";
import { index, end, hasSound } from "../project.js";
import { icon } from "../foyer/icons.js";
import { showContextMenu } from "../foyer/context-menu.js";
import { DRAG_TYPE } from "./palette.js";
import { timelineStyles, RULER, HEAD } from "./timeline.styles.js";
import { DragMixin } from "./timeline-drag.js";

const H = { visual: 56, audio: 52, group: 24, object: 30, camera: 30, add: 40 };
const NICE = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
const label = (t, step) => (t >= 60 ? `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, "0")}` : `${step < 1 ? t.toFixed(1) : Math.round(t)}s`);

class Timeline extends DragMixin(LitElement) {
  static properties = { zoom: { state: true }, snap: { state: true }, _drop: { state: true }, _rename: { state: true }, _rubber: { state: true } };
  static styles = timelineStyles;

  constructor() {
    super();
    this.zoom = store.zoom;
    this.snap = true;
    store.addEventListener("change", (e) => (e.detail === "time" ? this.movePlayhead() : this.requestUpdate()));
  }

  get scroller() { return this.renderRoot.querySelector(".scroll"); }

  // ---------- zoom (px per second), anchored at a client x (default: the playhead or the view's centre)
  setZoom(z, clientX) {
    const sc = this.scroller, next = Math.max(4, Math.min(1200, z));
    if (!sc) return void (this.zoom = next);
    const r = sc.getBoundingClientRect();
    let px = clientX != null ? clientX - r.left : HEAD + store.time * this.zoom - sc.scrollLeft;
    if (px < HEAD || px > r.width) px = HEAD + (r.width - HEAD) / 2;
    const t = (px + sc.scrollLeft - HEAD) / this.zoom;
    this.zoom = store.zoom = next;
    this.updateComplete.then(() => (sc.scrollLeft = Math.max(0, t * next - (px - HEAD))));
    this.dispatchEvent(new Event("zoom"));
  }
  zoomBy(f, clientX) { this.setZoom(this.zoom * f, clientX); }
  fit() {
    const w = (this.scroller?.clientWidth || 800) - HEAD - 30;
    this.setZoom(w / Math.max(1, store.project.duration));
    this.updateComplete.then(() => (this.scroller.scrollLeft = 0));
  }

  onWheel(e) {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    this.zoomBy(e.deltaY < 0 ? 1.18 : 1 / 1.18, e.clientX);
  }

  // ---------- geometry
  rows() {
    const p = store.project, rows = p.tracks.map((t) => ({ kind: "track", id: t.id, track: t, h: H[t.type] }));
    if (p.scene.objects.length) {
      rows.push({ kind: "group", id: "g", h: H.group });
      for (const o of p.scene.objects) rows.push({ kind: "object", id: o.id, obj: o, h: H.object });
      rows.push({ kind: "camera", id: "camera", h: H.camera });
    }
    rows.push({ kind: "add", id: "add", h: H.add });
    let y = 0;
    for (const r of rows) (r.y = y), (y += r.h);
    return rows;
  }
  x(t) { return t * this.zoom; }
  timeAt(clientX) {
    const sc = this.scroller, r = sc.getBoundingClientRect();
    return Math.max(0, (clientX - r.left + sc.scrollLeft - HEAD) / this.zoom);
  }
  rowAt(clientY) {
    const sc = this.scroller, y = clientY - sc.getBoundingClientRect().top + sc.scrollTop - RULER;
    return this.rows().find((r) => y >= r.y && y < r.y + r.h) || null;
  }

  movePlayhead() {
    const el = this.renderRoot.querySelector(".playhead");
    if (el) el.style.left = `${HEAD + this.x(store.time)}px`;
    if (store.playing) {
      // Keep the playhead in view while playing.
      const sc = this.scroller, x = HEAD + this.x(store.time);
      if (x > sc.scrollLeft + sc.clientWidth - 40) sc.scrollLeft = x - HEAD - 40;
    }
  }

  // ---------- drops from the palette
  dragPayload() { return window.__sparkDrag; }
  onDragOver(e) {
    if (![...e.dataTransfer.types].includes(DRAG_TYPE)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "copy";
    const pl = this.dragPayload() || {}, row = this.rowAt(e.clientY), t = this.snapTime(this.timeAt(e.clientX), null, e.altKey);
    const m = pl.media && act.mediaById(pl.media);
    const scene = pl.mesh || m?.type === "model";
    const want = scene ? null : act.trackTypeFor(m);
    const ok = scene || !row || row.kind === "add" || (row.kind === "track" && row.track.type === want);
    const dur = m?.duration && m.type !== "image" ? m.duration : pl.text || m ? (m?.type === "audio" ? m.duration : 5) : 3;
    this._drop = { row: row?.id, t, dur: scene ? 0 : dur, ok };
  }
  onDragLeave(e) {
    if (!e.relatedTarget || !this.renderRoot.contains(e.relatedTarget)) this._drop = null;
  }
  onDrop(e) {
    if (![...e.dataTransfer.types].includes(DRAG_TYPE)) return;
    e.preventDefault();
    e.stopPropagation();
    const pl = JSON.parse(e.dataTransfer.getData(DRAG_TYPE) || "{}"), d = this._drop;
    this._drop = null;
    window.__sparkDrag = null;
    if (pl.mesh) return act.addObject(pl.mesh);
    const row = this.rowAt(e.clientY), m = pl.media && act.mediaById(pl.media);
    if (m?.type === "model") return act.addObject(m.id);
    let trackId = row?.kind === "track" ? row.track.id : null;
    if (row?.kind === "add" || (row?.kind === "track" && row.track.type !== act.trackTypeFor(m))) {
      if (row.kind === "track") return act.addClip(pl.media || null, row.track.id, d?.t); // shows the warning
      trackId = act.addTrack(act.trackTypeFor(m)).id;
    }
    act.addClip(pl.media || null, trackId, d?.t ?? this.timeAt(e.clientX));
  }

  // ---------- menus
  clipMenu(e, c, t) {
    e.preventDefault();
    store.select({ kind: "clip", id: c.id });
    showContextMenu(e, [
      { heading: c.kind === "text" ? "Text clip" : act.mediaById(c.media)?.name || "Clip" },
      { label: "Split at playhead", icon: "scissors", shortcut: "S", action: act.splitAtPlayhead },
      { label: "Add keyframe at playhead", icon: "plus", shortcut: "K", action: act.addKeyframe },
      { label: "Duplicate", icon: "document-duplicate", shortcut: "Ctrl+D", action: act.duplicateSelection },
      ...(c.kind === "media" && t.type === "visual" ? [{ label: c.loop ? "Stop looping" : "Loop media", icon: "loop", action: () => store.update((p) => (index(p).clips.get(c.id).loop = !c.loop)) }] : []),
      { separator: true },
      { label: "Delete", icon: "trash", tone: "danger", shortcut: "Del", action: act.deleteSelection },
    ]);
  }
  trackMenu(e, t) {
    e.preventDefault();
    store.select({ kind: "track", id: t.id });
    const i = store.project.tracks.indexOf(t);
    const move = (d) => store.update((p) => { const a = p.tracks, j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; });
    showContextMenu(e, [
      { heading: t.name },
      { label: "Rename", icon: "pencil-square", action: () => (this._rename = t.id) },
      { label: "Move up (draws above)", icon: "arrow-up", disabled: i === 0, action: () => move(-1) },
      { label: "Move down", icon: "arrow-down", disabled: i === store.project.tracks.length - 1, action: () => move(1) },
      { separator: true },
      { label: "Delete track", icon: "trash", tone: "danger", action: act.deleteSelection },
    ]);
  }

  // ---------- rendering
  ticks(width) {
    const target = 90 / this.zoom, major = NICE.find((n) => n >= target) || 600, minor = major / (major >= 10 ? 5 : major >= 1 ? 4 : 2), out = [];
    for (let t = 0; t * this.zoom <= width; t += minor) {
      const mj = Math.abs(t / major - Math.round(t / major)) < 1e-6;
      out.push(html`<div class="tick ${mj ? "major" : ""}" style="left:${this.x(t)}px">${mj ? html`<span>${label(t, major)}</span>` : ""}</div>`);
    }
    return { out, major };
  }

  wave(c, m, w) {
    const pk = m?.peaks, lvl = c.muted ? 0.05 : c.volume ?? 1;
    if (!pk?.length || !m.duration) return "";
    const n = Math.max(2, Math.min(400, Math.round(w / 3))), d = [];
    for (let i = 0; i < n; i++) {
      let mt = c.in + (i / n) * c.dur;
      if (c.loop) mt %= m.duration;
      const v = (pk[Math.min(pk.length - 1, Math.floor((mt / m.duration) * pk.length))] || 0) * lvl; // drawn at the clip's level
      d.push(`M${i} ${10 - v * 10}V${10 + v * 10}`);
    }
    return svg`<svg class="wave" viewBox="0 0 ${n} 20" preserveAspectRatio="none"><path d=${d.join("")} stroke="currentColor" stroke-width="1.4" vector-effect="non-scaling-stroke"/></svg>`;
  }

  // A clip's sound: the level line (drag it up or down) and fade ramps with handles at its top corners
  // (drag them inward), as in a DAW.
  envelope(c, w) {
    const lvl = c.muted ? 0 : c.volume ?? 1, y = (1 - lvl) * 100;
    const fi = Math.min(this.x(c.fadeIn || 0), w), fo = Math.min(this.x(c.fadeOut || 0), w - fi);
    const line = `M0 100L${fi} ${y}L${w - fo} ${y}L${w} 100`;
    return html`<div class="env ${c.muted ? "muted" : ""}">
      ${svg`<svg viewBox="0 0 ${w} 100" preserveAspectRatio="none">
        ${fi > 0 ? svg`<path class="shade" d="M0 0H${fi}V${y}L0 100Z"/>` : ""}
        ${fo > 0 ? svg`<path class="shade" d="M${w} 0H${w - fo}V${y}L${w} 100Z"/>` : ""}
        <path class="line" d=${line}/></svg>`}
      <div class="lvl" style="top:${y}%" title="Level ${Math.round(lvl * 100)}%: drag up or down" @pointerdown=${(e) => this.startLevel(e, c)}></div>
      <i class="fh in" style="left:${Math.max(fi, 9)}px;top:${y}%" title="Fade in ${(c.fadeIn || 0).toFixed(2)}s: drag" @pointerdown=${(e) => this.startFade(e, c, "fadeIn")}></i>
      <i class="fh out" style="left:${Math.min(w - fo, w - 9)}px;top:${y}%" title="Fade out ${(c.fadeOut || 0).toFixed(2)}s: drag" @pointerdown=${(e) => this.startFade(e, c, "fadeOut")}></i>
    </div>`;
  }

  clip(c, t, linked) {
    const s = store.selection, sel = s?.kind === "clip" && s.id === c.id, m = c.kind === "media" ? act.mediaById(c.media) : null;
    const w = Math.max(6, this.x(c.dur)), cls = c.kind === "text" ? "text" : t.type === "audio" ? "audio" : "";
    const name = c.kind === "text" ? c.text : m?.name || "missing media";
    return html`<div class="clip ${cls} ${sel ? "sel" : ""} ${this._dragId === c.id ? "dragging" : ""}" data-clip=${c.id}
        style="left:${this.x(c.start)}px;width:${w}px"
        @pointerdown=${(e) => this.startClip(e, c, "move")} @contextmenu=${(e) => this.clipMenu(e, c, t)}>
      <div class="body">
        ${m?.thumb && t.type === "visual" ? html`<div class="strip" style="background-image:url(${m.thumb})"></div>` : ""}
        ${t.type === "audio" || (m?.type === "video" && m.peaks) ? this.wave(c, m, w) : ""}
        <span class="name">${name} <i>${c.in > 0.01 ? `in ${c.in.toFixed(2)}s` : ""}${c.loop ? " ⟳" : ""}</i></span>
      </div>
      ${hasSound(c, t, m) ? this.envelope(c, w) : ""}
      <div class="edge l" @pointerdown=${(e) => this.startClip(e, c, "trim-l")}></div>
      <div class="edge r" @pointerdown=${(e) => this.startClip(e, c, "trim-r")}></div>
      <div class="node in ${linked.in ? "linked" : ""} ${this._rubber?.over === c.id ? "target" : ""}" title="Transition in"></div>
      <div class="node out ${linked.out ? "linked" : ""}" title="Drag to another clip to add a transition" @pointerdown=${(e) => this.startLink(e, c)}></div>
      ${c.keys.map((k, i) => html`<i class="kf ${sel && s.key === i ? "sel" : ""}" style="left:${this.x(k.t)}px" title="Keyframe @ ${(c.start + k.t).toFixed(2)}s"
          @pointerdown=${(e) => this.startKey(e, { kind: "clip", id: c.id }, i, c.start, c.dur)}></i>`)}
    </div>`;
  }

  trackLevel(id, v, commit) {
    this._lvlFrom ||= store.snapshot();
    store.update((p) => (p.tracks.find((x) => x.id === id).volume = v), { transient: true });
    if (commit) (store.update(() => {}, { from: this._lvlFrom }), (this._lvlFrom = null));
  }

  head(r) {
    const t = r.track, sel = store.selection?.kind === "track" && store.selection.id === t.id;
    const toggle = (k) => store.update((p) => (p.tracks.find((x) => x.id === t.id)[k] = !t[k]));
    return html`<div class="head ${sel ? "sel" : ""}" @click=${() => store.select({ kind: "track", id: t.id })}
        @dblclick=${() => (this._rename = t.id)} @contextmenu=${(e) => this.trackMenu(e, t)}>
      ${icon(t.type === "audio" ? "musical-note" : "computer-desktop", 14)}
      <div class="t">
        ${this._rename === t.id
          ? html`<input .value=${t.name} @click=${(e) => e.stopPropagation()} @keydown=${(e) => e.key === "Enter" && e.target.blur()}
              @blur=${(e) => { const v = e.target.value.trim(); this._rename = null; if (v && v !== t.name) store.update((p) => (p.tracks.find((x) => x.id === t.id).name = v)); }}>`
          : html`<div class="name">${t.name}</div>`}
        <div class="kind">${t.type === "audio" ? "audio" : "video · image · text"}</div>
      </div>
      <div class="hbs">
        ${t.type === "visual" ? html`<button class="hb ${t.hidden ? "on" : ""}" title="Hide" @click=${(e) => (e.stopPropagation(), toggle("hidden"))}>${icon(t.hidden ? "eye-slash" : "eye", 13)}</button>` : ""}
        <button class="hb ${t.muted ? "on" : ""}" title=${t.type === "audio" ? "Mute" : "Mute the video's sound"} @click=${(e) => (e.stopPropagation(), toggle("muted"))}>${icon(t.muted ? "speaker-x-mark" : "speaker-wave", 13)}</button>
      </div>
      <input class="tvol" type="range" min="0" max="1" step="0.01" .value=${String(t.volume ?? 1)} title="Track level ${Math.round((t.volume ?? 1) * 100)}%"
        @click=${(e) => e.stopPropagation()} @pointerdown=${(e) => e.stopPropagation()}
        @input=${(e) => this.trackLevel(t.id, +e.target.value, false)} @change=${(e) => this.trackLevel(t.id, +e.target.value, true)}>
    </div>`;
  }

  keyRow(r, width) {
    const p = store.project, cam = r.kind === "camera", ent = cam ? p.scene.camera : r.obj, s = store.selection;
    const sel = cam ? s?.kind === "camera" : s?.kind === "object" && s.id === ent.id;
    const selKind = cam ? { kind: "camera", id: "camera" } : { kind: "object", id: ent.id };
    return html`
      <div class="head ${sel ? "sel" : ""}" @click=${() => store.select(selKind)}>
        ${icon(cam ? "computer-desktop" : "cube", 14)}
        <div class="t"><div class="name">${cam ? "Camera" : ent.name}</div><div class="kind">${cam ? "3-D camera" : act.mediaById(ent.mesh)?.name ? "GLB model" : ent.mesh}</div></div>
      </div>
      <div class="lane" style="left:${HEAD}px;width:${width}px" @pointerdown=${(e) => this.laneDown(e, selKind)}
          @dblclick=${(e) => (store.select(selKind), store.seek(this.timeAt(e.clientX)), act.addKeyframe())}>
        <div class="span ${cam ? "cam" : ""} ${sel ? "sel" : ""}" style="left:0;width:${this.x(p.duration)}px"></div>
        ${ent.keys.map((k, i) => html`<i class="kf row ${sel && s.key === i ? "sel" : ""}" style="left:${this.x(k.t)}px" title="Keyframe @ ${k.t.toFixed(2)}s"
            @pointerdown=${(e) => this.startKey(e, selKind, i, 0, p.duration)}></i>`)}
      </div>`;
  }

  links(rows) {
    const p = store.project, { clips, trackOf } = index(p), rowY = new Map(rows.map((r) => [r.id, r]));
    const pt = (c, out) => { const r = rowY.get(trackOf.get(c.id).id); return [this.x(out ? end(c) : c.start), r.y + r.h / 2]; };
    const items = [];
    for (const l of p.links) {
      const a = clips.get(l.from), b = clips.get(l.to);
      if (!a || !b) continue;
      const [x1, y1] = pt(a, true), [x2, y2] = pt(b, false), dx = Math.max(30, Math.abs(x2 - x1) / 2);
      items.push({ l, d: `M${x1} ${y1}C${x1 + dx} ${y1} ${x2 - dx} ${y2} ${x2} ${y2}`, mx: (x1 + x2) / 2, my: (y1 + y2) / 2 });
    }
    return items;
  }

  render() {
    const p = store.project, rows = this.rows(), width = Math.max(this.x(p.duration) + 300, (this.scroller?.clientWidth || 1000) - HEAD);
    const totalH = rows.reduce((n, r) => n + r.h, 0), { out: ticks, major } = this.ticks(width), s = store.selection;
    const linked = new Map();
    for (const l of p.links) ((linked.get(l.from) || linked.set(l.from, {}).get(l.from)).out = true), ((linked.get(l.to) || linked.set(l.to, {}).get(l.to)).in = true);
    const lnk = this.links(rows), d = this._drop;
    const gridlines = [];
    for (let t = major; this.x(t) < width; t += major) gridlines.push(html`<div class="gridline" style="left:${this.x(t)}px"></div>`);
    return html`
      <div class="scroll ${this._rubber ? "linking" : ""}" @wheel=${this.onWheel} @dragover=${this.onDragOver} @dragleave=${this.onDragLeave} @drop=${this.onDrop}>
        <div class="grid" style="width:${HEAD + width}px;height:${RULER + totalH}px">
          <div class="ruler">
            <div class="corner">${icon("clock", 12)} Tracks</div>
            <div class="ticks" style="width:${width}px" @pointerdown=${this.rulerDown}>
              ${ticks}
              <div class="end-handle" style="left:${this.x(p.duration)}px" title="End of the spark: drag to change its length" @pointerdown=${this.endDown}><b>end</b></div>
            </div>
          </div>
          ${repeat(rows, (r) => r.id, (r) => html`<div class="row ${r.kind === "add" ? "addrow" : ""}" style="height:${r.h}px">
            ${r.kind === "track" ? html`
              ${this.head(r)}
              <div class="lane ${d && d.row === r.id ? (d.ok ? "drop" : "bad") : ""}" style="left:${HEAD}px;width:${width}px" @pointerdown=${(e) => this.laneDown(e, null)}>
                ${gridlines}
                <div class="past-end" style="left:${this.x(p.duration)}px;right:0"></div>
                ${r.track.clips.map((c) => this.clip(c, r.track, linked.get(c.id) || {}))}
                ${d && d.row === r.id && d.ok && d.dur ? html`<div class="ghost" style="left:${this.x(d.t)}px;width:${this.x(d.dur)}px"></div>` : ""}
              </div>`
            : r.kind === "group" ? html`<div class="head" style="cursor:default"><div class="group">${icon("cube", 13)} 3-D scene</div></div>`
            : r.kind === "add" ? html`<div class="head" style="cursor:default"><span class="muted" style="font-size:11px">Drop here for a new track</span></div>
                <div class="lane ${d && d.row === "add" ? "drop" : ""}" style="left:${HEAD}px;width:${width}px"></div>`
            : this.keyRow(r, width)}
          </div>`)}
          <svg class="links" width=${width} height=${totalH}>
            ${lnk.map((k) => svg`<path d=${k.d} class=${s?.kind === "link" && s.id === k.l.id ? "sel" : ""}/><path class="hit" d=${k.d} @pointerdown=${(e) => (e.stopPropagation(), store.select({ kind: "link", id: k.l.id }))}/>`)}
            ${this._rubber ? svg`<path class="rubber" d=${this._rubber.d}/>` : ""}
          </svg>
          ${lnk.map((k) => html`<div class="badge ${s?.kind === "link" && s.id === k.l.id ? "sel" : ""}" style="left:${HEAD + k.mx}px;top:${RULER + k.my}px"
              @pointerdown=${(e) => (e.stopPropagation(), store.select({ kind: "link", id: k.l.id }))}>${k.l.type} ${k.l.type !== "cut" ? `${k.l.dur}s` : ""}</div>`)}
          <div class="playhead" style="left:${HEAD + this.x(store.time)}px"></div>
          ${!p.tracks.some((t) => t.clips.length) && !p.scene.objects.length ? html`<div class="empty-hint">Drag media, text or shapes from the library onto a track. Ctrl/⌘ + wheel zooms.</div>` : ""}
        </div>
      </div>`;
  }
}
customElements.define("se-timeline", Timeline);
