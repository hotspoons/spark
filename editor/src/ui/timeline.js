// <se-timeline>: tracks of clips, links between them, and the 3-D scene's objects and camera as keyframe
// rows. One scroller holds the sticky ruler, sticky track heads and the lanes (the Foyer Studio
// layout), so nothing needs scroll syncing. Pointer interactions live in timeline-drag.js.
import { LitElement, html, svg } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { store } from "../store.js";
import * as act from "../actions.js";
import { index, end, hasSound, objStart, objDur } from "../project.js";
import { icon } from "../foyer/icons.js";
import { showContextMenu } from "../foyer/context-menu.js";
import { DRAG_TYPE } from "./palette.js";
import { timelineStyles, RULER, HEAD } from "./timeline.styles.js";
import { DragMixin } from "./timeline-drag.js";

const H = { visual: 56, audio: 52, group: 24, object: 34, camera: 30, add: 40 };
const NICE = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
const label = (t, step) => (t >= 60 ? `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, "0")}` : `${step < 1 ? t.toFixed(1) : Math.round(t)}s`);

class Timeline extends DragMixin(LitElement) {
  static properties = { zoom: { state: true }, snap: { state: true }, _drop: { state: true }, _rename: { state: true }, _rubber: { state: true }, _readout: { state: true }, _reorder: { state: true } };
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
  // Rows in track order. The scene track is a group row followed by its objects and the camera, so where
  // it sits in the list is where the 3-D scene draws.
  rows() {
    const p = store.project, rows = [];
    for (const t of p.tracks) {
      if (t.type !== "scene") { rows.push({ kind: "track", id: t.id, track: t, h: H[t.type] }); continue; }
      rows.push({ kind: "group", id: t.id, track: t, h: p.scene.objects.length ? H.group : H.object });
      if (t.hidden) continue;
      for (const o of p.scene.objects) rows.push({ kind: "object", id: o.id, obj: o, h: H.object });
      if (p.scene.objects.length) rows.push({ kind: "camera", id: "camera", h: H.camera });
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
    const grab = this.renderRoot.querySelector(".ph-grab");
    if (grab) grab.style.left = `${this.x(store.time)}px`;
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

  // ---------- menus (right-click)
  fadeItems(sel, f) {
    const set = (patch) => act.setFade(sel, patch);
    return [
      { heading: "Fades" },
      { label: "Fade in 1 s", icon: "chevron-right", action: () => set({ fadeIn: 1 }) },
      { label: "Fade out 1 s", icon: "chevron-left", action: () => set({ fadeOut: 1 }) },
      { label: "Fade in and out 0.5 s", icon: "arrows-pointing-in", action: () => set({ fadeIn: 0.5, fadeOut: 0.5 }) },
      ...(sel.kind === "clip" && store.project.tracks.find((t) => t.clips.some((c) => c.id === sel.id))?.type === "audio" ? [] : [
        { label: `Fade to transparent${!f.fadeColor ? "  ✓" : ""}`, icon: "eye-slash", action: () => set({ fadeColor: null }) },
        { label: `Fade to black${f.fadeColor === "#000000" ? "  ✓" : ""}`, icon: "moon", action: () => set({ fadeColor: "#000000" }) },
        { label: `Fade to white${f.fadeColor === "#ffffff" ? "  ✓" : ""}`, icon: "sun", action: () => set({ fadeColor: "#ffffff" }) },
      ]),
      { label: `Curve: ${f.fadeInShape || "linear"} → ${act.nextShape(f.fadeInShape)}`, icon: "arrow-path", disabled: !f.fadeIn && !f.fadeOut,
        action: () => set({ fadeInShape: act.nextShape(f.fadeInShape), fadeOutShape: act.nextShape(f.fadeInShape) }) },
      { label: "Clear fades", icon: "x-mark", disabled: !f.fadeIn && !f.fadeOut, action: () => set({ fadeIn: 0, fadeOut: 0 }) },
    ];
  }

  clipMenu(e, c, t) {
    e.preventDefault();
    e.stopPropagation();
    store.select({ kind: "clip", id: c.id });
    const m = act.mediaById(c.media), toggle = (k) => store.update((p) => (index(p).clips.get(c.id)[k] = !c[k]));
    showContextMenu(e, [
      { heading: c.kind === "text" ? `Text: ${c.text.slice(0, 24)}` : m?.name || "Clip" },
      { label: "Split at playhead", icon: "scissors", shortcut: "S", action: act.splitAtPlayhead },
      { label: "Add keyframe at playhead", icon: "plus", shortcut: "K", action: act.addKeyframe },
      { label: "Duplicate", icon: "document-duplicate", shortcut: "Ctrl+D", action: act.duplicateSelection },
      { label: "Copy", icon: "clipboard", shortcut: "Ctrl+C", action: () => act.copySelection() },
      { label: "Cut", icon: "scissors", shortcut: "Ctrl+X", action: () => act.copySelection({ cut: true }) },
      ...(c.kind === "media" && m?.type !== "image" ? [{ label: c.loop ? "Stop looping" : "Loop media", icon: "loop", action: () => toggle("loop") }] : []),
      ...(hasSound(c, t, m) ? [{ label: c.muted ? "Unmute clip" : "Mute clip", icon: c.muted ? "speaker-wave" : "speaker-x-mark", action: () => toggle("muted") },
        { label: "Reset level to 100%", icon: "adjustments-vertical", disabled: (c.volume ?? 1) === 1, action: () => store.update((p) => (index(p).clips.get(c.id).volume = 1)) }] : []),
      ...this.fadeItems({ kind: "clip", id: c.id }, c),
      ...(m ? [{ separator: true }, store.shared.some((x) => x.id === m.id)
        ? { label: "Its media is in the shared library", icon: "check", disabled: true }
        : { label: "Add its media to the shared library", icon: "circle-stack", action: () => act.promote(m.id) }] : []),
      { separator: true },
      { label: "Delete clip", icon: "trash", tone: "danger", shortcut: "Del", action: act.deleteSelection },
    ]);
  }

  objectMenu(e, o) {
    e.preventDefault();
    e.stopPropagation();
    store.select({ kind: "object", id: o.id });
    showContextMenu(e, [
      { heading: `3-D object: ${o.name}` },
      { label: "Add keyframe at playhead", icon: "plus", shortcut: "K", action: act.addKeyframe },
      { label: "Start at playhead", icon: "arrow-right-end-on-rectangle", action: () => store.update((p) => { const x = p.scene.objects.find((y) => y.id === o.id), e0 = objStart(x) + objDur(x, p); x.start = Math.min(+store.time.toFixed(2), e0 - 0.1); x.dur = +(e0 - x.start).toFixed(3); }) },
      { label: "End at playhead", icon: "arrow-down-left-on-square", action: () => store.update((p) => { const x = p.scene.objects.find((y) => y.id === o.id); x.dur = Math.max(0.1, +(store.time - objStart(x)).toFixed(3)); }) },
      { label: "Span the whole spark", icon: "arrows-pointing-out", action: () => store.update((p) => { const x = p.scene.objects.find((y) => y.id === o.id); x.start = 0; x.dur = p.duration; }) },
      { label: "Duplicate", icon: "document-duplicate", shortcut: "Ctrl+D", action: act.duplicateSelection },
      { label: "Copy", icon: "clipboard", shortcut: "Ctrl+C", action: () => act.copySelection() },
      { label: "Cut", icon: "scissors", shortcut: "Ctrl+X", action: () => act.copySelection({ cut: true }) },
      ...this.fadeItems({ kind: "object", id: o.id }, o),
      ...[o.mesh, o.map].map(act.mediaById).filter((m) => m && !store.shared.some((x) => x.id === m.id))
        .map((m) => ({ label: `Add ${m.name} to the shared library`, icon: "circle-stack", action: () => act.promote(m.id) })),
      { separator: true },
      { label: "Delete object", icon: "trash", tone: "danger", shortcut: "Del", action: act.deleteSelection },
    ]);
  }

  cameraMenu(e) {
    e.preventDefault();
    e.stopPropagation();
    store.select({ kind: "camera", id: "camera" });
    showContextMenu(e, [
      { heading: "Camera" },
      { label: "Add keyframe at playhead", icon: "plus", shortcut: "K", action: act.addKeyframe },
      { label: "Clear the camera moves (keep start and end)", icon: "x-mark", disabled: !store.project.scene.camera.keys.some((k) => !k.fixed), action: act.clearCameraMoves },
      { separator: true },
      { label: "Reset the start to the regular shot", icon: "arrow-path", action: () => act.resetCameraKey(0) },
      { label: "Reset the end to the regular shot", icon: "arrow-path", action: () => act.resetCameraKey(store.project.scene.camera.keys.length - 1) },
    ]);
  }

  laneMenu(e, t) {
    if (e.target.closest(".clip")) return;
    e.preventDefault();
    const at = +this.timeAt(e.clientX).toFixed(2);
    showContextMenu(e, [
      { heading: `${t.name} · ${at.toFixed(2)}s` },
      ...(t.type === "visual" ? [{ label: "Add text here", icon: "pencil-square", action: () => act.addClip(null, t.id, at) }] : []),
      { label: "Move playhead here", icon: "clock", action: () => store.seek(at) },
      ...(act.copied() ? [{ label: `Paste ${act.copied().name} here`, icon: "clipboard-document-check", action: () => act.paste(at, t.id) }] : []),
      { separator: true },
      { label: "Add video track", icon: "computer-desktop", action: () => act.addTrack("visual") },
      { label: "Add audio track", icon: "musical-note", action: () => act.addTrack("audio") },
      { label: "Track settings", icon: "cog-6-tooth", action: () => store.select({ kind: "track", id: t.id }) },
    ]);
  }

  linkMenu(e, l) {
    e.preventDefault();
    e.stopPropagation();
    store.select({ kind: "link", id: l.id });
    const set = (patch) => store.update((p) => Object.assign(p.links.find((x) => x.id === l.id), patch));
    showContextMenu(e, [
      { heading: "Transition" },
      ...["crossfade", "slide", "zoom", "cut"].map((type) => ({ label: `${type[0].toUpperCase() + type.slice(1)}${l.type === type ? "  ✓" : ""}`, icon: "arrow-right", action: () => set({ type }) })),
      { separator: true },
      ...[0.5, 1, 2].map((d) => ({ label: `Duration ${d} s${l.dur === d ? "  ✓" : ""}`, icon: "clock", action: () => set({ dur: d }) })),
      { separator: true },
      { label: "Remove transition", icon: "trash", tone: "danger", action: act.deleteSelection },
    ]);
  }

  trackMenu(e, t) {
    e.preventDefault();
    store.select({ kind: "track", id: t.id });
    const i = store.project.tracks.indexOf(t), toggle = (k) => store.update((p) => (p.tracks.find((x) => x.id === t.id)[k] = !t[k]));
    const move = (d) => store.update((p) => { const a = p.tracks, j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; });
    if (t.type === "scene")
      return showContextMenu(e, [
        { heading: "3-D scene" },
        { label: t.hidden ? "Show the scene" : "Hide the scene", icon: t.hidden ? "eye" : "eye-slash", action: () => toggle("hidden") },
        { label: "Move up (draws above)", icon: "arrow-up", disabled: i === 0, action: () => move(-1) },
        { label: "Move down", icon: "arrow-down", disabled: i === store.project.tracks.length - 1, action: () => move(1) },
        { label: "Draw on top of everything", icon: "arrow-up", disabled: i === 0, action: () => store.update((p) => p.tracks.unshift(...p.tracks.splice(i, 1))) },
        { separator: true },
        ...(act.copied()?.kind === "object" ? [{ label: `Paste ${act.copied().name} at the playhead`, icon: "clipboard-document-check", action: () => act.paste() }] : []),
        { label: "Add a box", icon: "cube", action: () => act.addObject("box") },
      ]);
    showContextMenu(e, [
      { heading: `${t.type === "audio" ? "Audio" : "Video"} track: ${t.name}` },
      { label: "Rename", icon: "pencil-square", action: () => (this._rename = t.id) },
      ...(t.type === "visual" ? [{ label: t.hidden ? "Show track" : "Hide track", icon: t.hidden ? "eye" : "eye-slash", action: () => toggle("hidden") }] : []),
      { label: t.muted ? "Unmute" : "Mute", icon: t.muted ? "speaker-wave" : "speaker-x-mark", action: () => toggle("muted") },
      { label: "Reset level to 100%", icon: "adjustments-vertical", disabled: (t.volume ?? 1) === 1, action: () => store.update((p) => (p.tracks.find((x) => x.id === t.id).volume = 1)) },
      { label: "Move up (draws above)", icon: "arrow-up", disabled: i === 0, action: () => move(-1) },
      { label: "Move down", icon: "arrow-down", disabled: i === store.project.tracks.length - 1, action: () => move(1) },
      { separator: true },
      { label: `Add ${t.type === "audio" ? "audio" : "video"} track`, icon: "plus", action: () => act.addTrack(t.type) },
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

  // Fades, as in Foyer Studio: the fade curve over the clip (the attenuated part dimmed, or tinted with the
  // fade colour) and a triangle at each top corner; drag a triangle inward to fade, Alt+drag to change the
  // curve, Shift+click to clear. `sel` is the clip or object selection the fade belongs to.
  fades(f, w, span, sel) {
    const fi = Math.min(this.x(f.fadeIn || 0), w), fo = Math.min(this.x(f.fadeOut || 0), w - fi), H = 100;
    const curve = (shape, u) => ({ fast: 1 - (1 - u) ** 3, slow: u ** 3, smooth: u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2 }[shape] ?? u);
    const pts = (len, shape, out) => Array.from({ length: 17 }, (_, i) => {
      const u = i / 16, g = curve(shape, u);
      return out ? [w - len + u * len, H - (1 - g) * H] : [u * len, H - g * H];
    });
    const fill = f.fadeColor ? `fill:${f.fadeColor};opacity:.55` : "";
    const inP = fi > 0 ? pts(fi, f.fadeInShape) : null, outP = fo > 0 ? pts(fo, f.fadeOutShape, true) : null;
    const line = (P) => "M" + P.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L");
    const ro = this._readout?.id === sel.id ? this._readout : null;
    return html`
      ${svg`<svg class="fade-svg" viewBox="0 0 ${w} ${H}" preserveAspectRatio="none">
        ${inP ? svg`<path class="fade-fill" style=${fill} d=${`M0 0${line(inP).replace("M", "L")}L${fi} 0Z`}/><path class="fade-line" d=${line(inP)}/>` : ""}
        ${outP ? svg`<path class="fade-fill" style=${fill} d=${`M${w} 0${line(outP).replace("M", "L")}L${w - fo} 0Z`}/><path class="fade-line" d=${line(outP)}/>` : ""}
      </svg>`}
      <div class="fh in ${fi > 0 ? "active" : ""}" style="left:${fi}px"
        title=${`Fade in: ${f.fadeIn ? `${f.fadeIn.toFixed(2)}s · ${f.fadeInShape || "linear"}` : "drag inward to fade in"}${f.fadeColor ? ` from ${f.fadeColor}` : ""} (Alt+drag = shape, Shift+click = clear)`}
        @pointerdown=${(e) => this.startFade(e, sel, "in", span)}></div>
      <div class="fh out ${fo > 0 ? "active" : ""}" style="right:${fo}px"
        title=${`Fade out: ${f.fadeOut ? `${f.fadeOut.toFixed(2)}s · ${f.fadeOutShape || "linear"}` : "drag inward to fade out"}${f.fadeColor ? ` to ${f.fadeColor}` : ""} (Alt+drag = shape, Shift+click = clear)`}
        @pointerdown=${(e) => this.startFade(e, sel, "out", span)}></div>
      ${ro ? html`<div class="readout" style=${ro.side === "in" ? `left:${Math.max(0, fi - 20)}px` : `right:${Math.max(0, fo - 20)}px`}>${ro.text}</div>` : ""}`;
  }

  // Foyer's gain strip: a thin bar along the top of a clip with sound; drag it up or down to set the level.
  gain(c) {
    const lvl = c.volume ?? 1, ro = this._readout?.id === c.id && this._readout.side === "gain" ? this._readout : null;
    const db = lvl > 0 ? `${(20 * Math.log10(lvl)).toFixed(1)} dB` : "−∞ dB";
    return html`<div class="gain-strip ${lvl !== 1 || c.muted ? "nonunity" : ""} ${c.muted ? "muted" : ""}" title="Level ${Math.round(lvl * 100)}% (${db}): drag up or down; double-click resets"
        @pointerdown=${(e) => this.startGain(e, c)} @dblclick=${(e) => (e.stopPropagation(), store.update((p) => (index(p).clips.get(c.id).volume = 1)))}></div>
      ${ro ? html`<div class="gain-readout">${ro.text}</div>` : ""}`;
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
      ${this.fades(c, w, c.dur, { kind: "clip", id: c.id })}
      ${hasSound(c, t, m) ? this.gain(c) : ""}
      <div class="edge l" @pointerdown=${(e) => this.startClip(e, c, "trim-l")}></div>
      <div class="edge r" @pointerdown=${(e) => this.startClip(e, c, "trim-r")}></div>
      <div class="node in ${linked.in ? "linked" : ""} ${this._rubber?.over === c.id ? "target" : ""}" title="Transition in"></div>
      <div class="node out ${linked.out ? "linked" : ""}" title="Drag to another clip to add a transition" @pointerdown=${(e) => this.startLink(e, c)}></div>
      ${c.keys.map((k, i) => html`<i class="kf ${sel && s.key === i ? "sel" : ""}" style="left:${this.x(k.t)}px" title="Keyframe @ ${(c.start + k.t).toFixed(2)}s"
          @pointerdown=${(e) => this.startKey(e, { kind: "clip", id: c.id }, i, c.start, c.dur)}></i>`)}
    </div>`;
  }

  // The scene track's row: drag it to reorder (it draws in track order), hide it, right-click for more.
  sceneHead(r, width) {
    const t = r.track, sel = store.selection?.kind === "track" && store.selection.id === t.id, empty = !store.project.scene.objects.length;
    return html`<div class="head scene ${sel ? "sel" : ""}" title="Drag to change what the 3-D scene draws over"
        @pointerdown=${(e) => this.startTrackDrag(e, t)} @click=${() => store.select({ kind: "track", id: t.id })} @contextmenu=${(e) => this.trackMenu(e, t)}>
        <span class="grip">⠿</span><div class="group">${icon("cube", 13)} 3-D scene</div><span style="flex:1"></span>
        <button class="hb ${t.hidden ? "on" : ""}" title=${t.hidden ? "Show the scene" : "Hide the scene"} @pointerdown=${(e) => e.stopPropagation()}
          @click=${(e) => (e.stopPropagation(), store.update((p) => (p.tracks.find((x) => x.id === t.id).hidden = !t.hidden)))}>${icon(t.hidden ? "eye-slash" : "eye", 13)}</button>
      </div>
      <div class="lane" style="left:${HEAD}px;width:${width}px" @contextmenu=${(e) => this.trackMenu(e, t)}>
        ${empty ? html`<span class="scene-hint">Add shapes or GLB models from the library. Drag this row up or down to draw the scene over or under other tracks.</span>` : ""}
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
    return html`<div class="head ${sel ? "sel" : ""}" @click=${() => store.select({ kind: "track", id: t.id })} @pointerdown=${(e) => this.startTrackDrag(e, t)}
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
    const start = cam ? 0 : objStart(ent), dur = cam ? p.duration : objDur(ent, p), w = Math.max(6, this.x(dur));
    return html`
      <div class="head ${sel ? "sel" : ""}" @click=${() => store.select(selKind)} @contextmenu=${(e) => (cam ? this.cameraMenu(e) : this.objectMenu(e, ent))}>
        ${icon(cam ? "computer-desktop" : "cube", 14)}
        <div class="t"><div class="name">${cam ? "Camera" : ent.name}</div><div class="kind">${cam ? "3-D camera" : act.mediaById(ent.mesh)?.name ? "GLB model" : ent.mesh}</div></div>
      </div>
      <div class="lane" style="left:${HEAD}px;width:${width}px" @pointerdown=${(e) => this.laneDown(e, selKind)}
          @contextmenu=${(e) => (cam ? this.cameraMenu(e) : this.objectMenu(e, ent))}
          @dblclick=${(e) => (store.select(selKind), store.seek(this.timeAt(e.clientX)), act.addKeyframe())}>
        ${cam
          ? html`<div class="span cam ${sel ? "sel" : ""}" style="left:0;width:${w}px"></div>`
          : html`<div class="span obj ${sel ? "sel" : ""} ${this._dragId === ent.id ? "dragging" : ""}" data-obj=${ent.id} style="left:${this.x(start)}px;width:${w}px"
                @pointerdown=${(e) => this.startObj(e, ent, "move")}>
              <span class="name">${ent.name}</span>
              ${this.fades(ent, w, dur, selKind)}
              <div class="edge l" @pointerdown=${(e) => this.startObj(e, ent, "trim-l")}></div>
              <div class="edge r" @pointerdown=${(e) => this.startObj(e, ent, "trim-r")}></div>
            </div>`}
        ${ent.keys.map((k, i) => html`<i class="kf row ${k.fixed ? `fixed ${k.fixed}` : ""} ${sel && s.key === i ? "sel" : ""}" style="left:${this.x(start + k.t)}px"
            title=${k.fixed ? `The camera's ${k.fixed} keyframe (fixed at ${(start + k.t).toFixed(2)}s): click to edit its shot` : `Keyframe @ ${(start + k.t).toFixed(2)}s`}
            @pointerdown=${(e) => this.startKey(e, selKind, i, start, dur)}></i>`)}
      </div>`;
  }

  // ---------- the segment (start and finish markers, ported from Foyer Studio's loop range)
  get editor() { return this.getRootNode().host; }

  segRuler() {
    const r = store.range;
    if (!r) return "";
    const fmt = (t) => `${t.toFixed(2)}s`;
    return html`
      <div class="seg-band ${r.loop ? "loop" : ""}" style="left:${this.x(r.start)}px;width:${this.x(r.end - r.start)}px"
        title="Segment ${fmt(r.start)}–${fmt(r.end)}: double-click to play it, right-click for more"
        @pointerdown=${(e) => e.button === 0 && e.stopPropagation()} @dblclick=${() => this.editor.preview.toggle({ segment: true })}
        @contextmenu=${this.segMenu}>${r.loop ? icon("loop", 10) : ""}<span>${fmt(r.end - r.start)}</span></div>
      <div class="seg-handle l" style="left:${this.x(r.start)}px" title="Segment start (${fmt(r.start)}): drag to move it" @pointerdown=${(e) => this.segDown(e, "l")} @contextmenu=${this.segMenu}></div>
      <div class="seg-handle r" style="left:${this.x(r.end)}px" title="Segment end (${fmt(r.end)}): drag to move it" @pointerdown=${(e) => this.segDown(e, "r")} @contextmenu=${this.segMenu}></div>`;
  }

  segMenu(e) {
    e.preventDefault();
    e.stopPropagation();
    const r = store.range, ed = this.getRootNode().host;
    showContextMenu(e, [
      { heading: `Segment ${r.start.toFixed(2)}–${r.end.toFixed(2)}s` },
      { label: "Play the segment", icon: "play", shortcut: "Shift+Space", action: () => ed.preview.toggle({ segment: true }) },
      { label: r.loop ? "Stop looping the segment" : "Loop the segment", icon: "loop", shortcut: "L", action: () => store.setRange({ ...r, loop: !r.loop }) },
      { label: "Zoom to the segment", icon: "magnifying-glass", action: () => this.zoomTo(r.start, r.end) },
      { separator: true },
      { label: "Export the segment as video…", icon: "computer-desktop", action: () => ed.renderRoot.querySelector("se-render").open("video", { segment: true }) },
      { label: "Export the segment's sound (WAV)…", icon: "musical-note", action: () => ed.renderRoot.querySelector("se-render").open("sound", { segment: true }) },
      { separator: true },
      { label: "Clear the segment", icon: "x-mark", action: () => store.setRange(null) },
    ]);
  }

  zoomTo(a, b) {
    const w = (this.scroller?.clientWidth || 800) - HEAD - 60;
    this.setZoom(w / Math.max(0.1, b - a));
    this.updateComplete.then(() => (this.scroller.scrollLeft = Math.max(0, a * this.zoom - 30)));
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
    // (_holdWidth keeps the content from shrinking under a drag: a shrinking scroll area moves the view and
    // the drag with it)
    const p = store.project, rows = this.rows(), width = Math.max(this.x(p.duration) + 300, (this.scroller?.clientWidth || 1000) - HEAD, this._holdWidth || 0);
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
              ${this.segRuler()}
              <div class="ph-grab" style="left:${this.x(store.time)}px" title="Playhead: drag to scrub (Alt: no snapping)" @pointerdown=${this.playheadDown}></div>
              <div class="end-handle" style="left:${this.x(p.duration)}px" title="End of the spark: drag to change its length" @pointerdown=${this.endDown}><b>end</b></div>
            </div>
          </div>
          ${repeat(rows, (r) => r.id, (r) => html`<div class="row ${r.kind === "add" ? "addrow" : ""}" style="height:${r.h}px">
            ${r.kind === "track" ? html`
              ${this.head(r)}
              <div class="lane ${d && d.row === r.id ? (d.ok ? "drop" : "bad") : ""}" style="left:${HEAD}px;width:${width}px" @pointerdown=${(e) => this.laneDown(e, null)} @contextmenu=${(e) => this.laneMenu(e, r.track)}>
                ${gridlines}
                <div class="past-end" style="left:${this.x(p.duration)}px;right:0"></div>
                ${r.track.clips.map((c) => this.clip(c, r.track, linked.get(c.id) || {}))}
                ${d && d.row === r.id && d.ok && d.dur ? html`<div class="ghost" style="left:${this.x(d.t)}px;width:${this.x(d.dur)}px"></div>` : ""}
              </div>`
            : r.kind === "group" ? this.sceneHead(r, width)
            : r.kind === "add" ? html`<div class="head" style="cursor:default"><span class="muted" style="font-size:11px">Drop here for a new track</span></div>
                <div class="lane ${d && d.row === "add" ? "drop" : ""}" style="left:${HEAD}px;width:${width}px"></div>`
            : this.keyRow(r, width)}
          </div>`)}
          <svg class="links" width=${width} height=${totalH}>
            ${lnk.map((k) => svg`<path d=${k.d} class=${s?.kind === "link" && s.id === k.l.id ? "sel" : ""}/><path class="hit" d=${k.d} @pointerdown=${(e) => (e.stopPropagation(), store.select({ kind: "link", id: k.l.id }))} @contextmenu=${(e) => this.linkMenu(e, k.l)}/>`)}
            ${this._rubber ? svg`<path class="rubber" d=${this._rubber.d}/>` : ""}
          </svg>
          ${lnk.map((k) => html`<div class="badge ${s?.kind === "link" && s.id === k.l.id ? "sel" : ""}" style="left:${HEAD + k.mx}px;top:${RULER + k.my}px"
              @pointerdown=${(e) => (e.stopPropagation(), store.select({ kind: "link", id: k.l.id }))} @contextmenu=${(e) => this.linkMenu(e, k.l)}>${k.l.type} ${k.l.type !== "cut" ? `${k.l.dur}s` : ""}</div>`)}
          ${store.range ? html`<div class="seg-body ${store.range.loop ? "loop" : ""}" style="left:${HEAD + this.x(store.range.start)}px;width:${this.x(store.range.end - store.range.start)}px;top:${RULER}px;height:${totalH}px"></div>` : ""}
          <div class="playhead" style="left:${HEAD + this.x(store.time)}px"></div>
          ${this._reorder ? html`<div class="reorder-line" style="top:${RULER + this._reorder.y}px"></div>` : ""}
          ${!p.tracks.some((t) => t.clips.length) && !p.scene.objects.length ? html`<div class="empty-hint">Drag media, text or shapes from the library onto a track. Ctrl/⌘ + wheel zooms.</div>` : ""}
        </div>
      </div>`;
  }
}
customElements.define("se-timeline", Timeline);
