// <se-inspector>: properties of the selection (project, track, clip, link, 3-D object, camera). With a
// keyframe selected, the animatable fields edit that keyframe instead of the base values. Number fields
// are Foyer Studio's drag-to-scrub <foyer-number> (double-click to type).
import { LitElement, html, css } from "lit";
import { store } from "../store.js";
import * as act from "../actions.js";
import { index, valuesAt, maxDur, keyPropsFor, hasSound, objStart, objDur, OBJECT_KEYS, CAMERA_KEYS, TRANSITIONS, EASES, PRIMITIVES, FADE_SHAPES } from "../project.js";
import { icon } from "../foyer/icons.js";
import "../foyer/number-scrub.js";
import { base } from "./styles.js";

const SIZES = [["16:9", 960, 540], ["16:9 HD", 1280, 720], ["1:1", 720, 720], ["9:16", 540, 960], ["4:3", 800, 600], ["21:9", 1260, 540]];

class Inspector extends LitElement {
  static styles = [
    base,
    css`
      :host { display: flex; flex-direction: column; background: var(--color-surface); overflow: hidden; }
      .scroll { overflow: auto; flex: 1; padding: 4px 0 20px; }
      section { padding: 10px 12px; border-bottom: 1px solid color-mix(in oklab, var(--color-border) 45%, transparent); display: flex; flex-direction: column; gap: 8px; }
      h4 { margin: 0; font-size: 10px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--color-text-muted); display: flex; align-items: center; gap: 6px; }
      h4 .grow { flex: 1; }
      .f { display: grid; grid-template-columns: 78px 1fr; align-items: center; gap: 8px; min-height: 26px; }
      .f > label { font-size: 11px; color: var(--color-text-muted); }
      .fv { display: flex; flex-direction: column; gap: 4px; }
      .fv > label { font-size: 11px; color: var(--color-text-muted); }
      .two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
      .three { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; --foyer-number-min-width: 0; --foyer-number-padding: 4px 5px; }
      .two { --foyer-number-min-width: 0; }
      .f > foyer-number, .f > .row foyer-number { --foyer-number-min-width: 56px; }
      foyer-number { width: 100%; }
      .ax { display: flex; align-items: center; gap: 3px; font-size: 9px; color: var(--color-text-muted); }
      .ax foyer-number { flex: 1; min-width: 0; gap: 3px; }
      .scroll { overflow-x: hidden; }
      .row { display: flex; align-items: center; gap: 6px; }
      .lvlrow { display: grid; grid-template-columns: minmax(0, 1fr) 104px; align-items: center; gap: 6px; }
      .lvlrow input[type="range"] { width: 100%; min-width: 0; margin: 0; }
      .check { display: flex; align-items: center; gap: 6px; font-size: 12px; cursor: pointer; }
      textarea { width: 100%; min-height: 56px; resize: vertical; }
      select, input[type="text"] { width: 100%; }
      .title { display: flex; align-items: center; gap: 8px; padding: 12px; border-bottom: 1px solid var(--color-border); }
      .title .t { flex: 1; min-width: 0; }
      .title .n { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .title .k { font-size: 10px; text-transform: uppercase; letter-spacing: .08em; color: var(--color-text-muted); }
      .banner { margin: 10px 12px 0; padding: 8px 10px; border-radius: var(--radius-md); font-size: 11px; display: flex; align-items: center; gap: 8px;
        background: color-mix(in oklab, var(--color-warning) 16%, transparent); border: 1px solid color-mix(in oklab, var(--color-warning) 50%, transparent); }
      .banner .grow { flex: 1; }
      .keys { display: flex; flex-direction: column; gap: 4px; }
      .key { display: grid; grid-template-columns: 14px 1fr 92px 24px; align-items: center; gap: 6px; padding: 3px 4px; border-radius: 4px; cursor: pointer; font-size: 11px; }
      .key:hover { background: color-mix(in oklab, var(--color-text) 6%, transparent); }
      .key.sel { background: color-mix(in oklab, var(--color-warning) 18%, transparent); }
      .key .d { width: 9px; height: 9px; transform: rotate(45deg); background: var(--color-warning); }
      .key select { font-size: 11px; padding: 2px 4px; }
      .hint { font-size: 11px; color: var(--color-text-muted); line-height: 1.45; }
      .empty { padding: 30px 16px; text-align: center; color: var(--color-text-muted); }
    `,
  ];

  constructor() {
    super();
    store.addEventListener("change", (e) => e.detail !== "time" && e.detail !== "saved" && this.requestUpdate());
  }

  // ---------- writing: scrubs preview transiently and commit one undo step
  live(fn, commit) {
    if (!this._from) this._from = store.snapshot();
    store.update(fn, { transient: true });
    if (commit) this.commit();
  }
  commit() {
    if (this._from && this._from !== store.snapshot()) store.update(() => {}, { from: this._from });
    this._from = null;
  }
  set(fn) {
    store.update(fn);
  }

  num(label, value, write, o = {}) {
    return html`<div class="f"><label>${label}</label>${this.scrub(value, write, o)}</div>`;
  }
  scrub(value, write, { step = 1, min, max, precision = 0, unit = "" } = {}) {
    return html`<foyer-number .value=${+(+value || 0).toFixed(Math.max(precision, 3))} .step=${step} .min=${min ?? -1e9} .max=${max ?? 1e9} .precision=${precision} .unit=${unit}
      @input=${(e) => this.live((p) => write(p, e.detail.value))} @change=${(e) => this.live((p) => write(p, e.detail.value), true)}></foyer-number>`;
  }
  vec(label, v, write, o = {}) {
    return html`<div class="fv"><label>${label}</label><div class="three">
      ${["x", "y", "z"].map((a, i) => html`<div class="ax">${a}${this.scrub(v[i], (p, val) => write(p, i, val), o)}</div>`)}</div></div>`;
  }
  sel(label, value, options, write) {
    return html`<div class="f"><label>${label}</label><select @change=${(e) => this.set((p) => write(p, e.target.value))}>
      ${options.map(([v, l]) => html`<option value=${v} ?selected=${v === value}>${l}</option>`)}</select></div>`;
  }
  check(label, on, write) {
    return html`<label class="check"><input type="checkbox" .checked=${!!on} @change=${(e) => this.set((p) => write(p, e.target.checked))}> ${label}</label>`;
  }
  color(label, value, write) {
    return html`<div class="f"><label>${label}</label><div class="row"><input type="color" .value=${value || "#ffffff"}
      @input=${(e) => this.live((p) => write(p, e.target.value))} @change=${(e) => this.live((p) => write(p, e.target.value), true)}><span class="mono muted" style="font-size:11px">${value}</span></div></div>`;
  }

  // ---------- keyframes (shared by clips, objects and the camera)
  keys(ent, sel, offset, getEnt) {
    const s = store.selection;
    return html`<section>
      <h4>◆ Keyframes <span class="grow"></span><button class="btn" style="height:24px" @click=${act.addKeyframe}>${icon("plus", 12)} At playhead</button></h4>
      ${ent.keys.length ? html`<div class="keys">${ent.keys.map((k, i) => html`
        <div class="key ${s.key === i ? "sel" : ""}" @click=${() => (store.select({ ...sel, key: i }), store.seek(offset + k.t))}>
          <span class="d" style=${k.fixed ? "transform:none;border-radius:2px" : ""}></span><span class="mono">${(offset + k.t).toFixed(2)}s${k.fixed ? html` <span class="muted" style="font-family:var(--font-sans)">${k.fixed}</span>` : ""}</span>
          <select title="Easing into this keyframe" @click=${(e) => e.stopPropagation()} @change=${(e) => this.set((p) => (getEnt(p).keys[i].ease = e.target.value))}>
            ${EASES.map((x) => html`<option ?selected=${(k.ease || "inOut") === x}>${x}</option>`)}</select>
          ${k.fixed
            ? html`<button class="btn icon ghost" style="width:22px;height:22px" title="Reset to the regular shot (the ${k.fixed} keyframe always stays)" @click=${(e) => (e.stopPropagation(), act.resetCameraKey(i))}>${icon("arrow-path", 12)}</button>`
            : html`<button class="btn icon ghost danger" style="width:22px;height:22px" title="Delete keyframe" @click=${(e) => (e.stopPropagation(), this.set((p) => getEnt(p).keys.splice(i, 1)), store.select(sel))}>${icon("x-mark", 12)}</button>`}
        </div>`)}</div>`
      : html`<div class="hint">Move the playhead, press <b>K</b> (or the button) to key the current values, then change them. The spark tweens between keyframes.</div>`}
    </section>`;
  }

  banner(ent, offset, keyIndex = store.selection.key) {
    const s = store.selection, k = keyIndex != null ? ent.keys[keyIndex] : null;
    if (!k) return "";
    if (k.fixed) return html`<div class="banner">■ <span class="grow">Editing the camera's <b>${k.fixed}</b> shot (${(offset + k.t).toFixed(2)}s, fixed)</span>
      ${k.fixed === "start" && s.key == null ? "" : html`<button class="btn" style="height:22px" @click=${() => store.select({ kind: s.kind, id: s.id })}>Done</button>`}</div>`;
    return html`<div class="banner">◆ <span class="grow">Editing the keyframe at <b>${(offset + k.t).toFixed(2)}s</b></span>
      <button class="btn" style="height:22px" @click=${() => store.select({ kind: s.kind, id: s.id })}>Done</button></div>`;
  }

  // Values to show and a writer that targets the selected keyframe (or `keyIndex`) or else the base values.
  target(ent, props, getEnt, keyIndex = store.selection.key) {
    const s = { ...store.selection, key: keyIndex }, key = s.key != null ? ent.keys[s.key] : null;
    const v = key ? valuesAt(ent, ent.keys, key.t, props) : ent;
    const w = (fn) => (p, val) => { const e = getEnt(p), t = key ? e.keys[s.key] : e; fn(t, val, e); };
    return { v, w };
  }

  // ---------- panels
  project() {
    const p = store.project, size = SIZES.find(([, w, h]) => w === p.size[0] && h === p.size[1]);
    return html`
      <div class="title">${icon("cog-6-tooth", 18)}<div class="t"><div class="n">${p.title}</div><div class="k">Project</div></div></div>
      <section>
        <h4>Stage</h4>
        ${this.sel("Size", size ? size[0] : "custom", [...SIZES.map(([n, w, h]) => [n, `${n} · ${w}×${h}`]), ...(size ? [] : [["custom", `Custom · ${p.size[0]}×${p.size[1]}`]])],
          (d, v) => { const s = SIZES.find(([n]) => n === v); if (s) d.size = [s[1], s[2]]; })}
        <div class="two">${this.scrub(p.size[0], (d, v) => (d.size[0] = Math.round(Math.max(64, v))), { unit: "w" })}${this.scrub(p.size[1], (d, v) => (d.size[1] = Math.round(Math.max(64, v))), { unit: "h" })}</div>
        <div class="f"><label>Length</label><div class="row">${this.scrub(p.duration, (d, v) => (d.duration = Math.max(0.5, v)), { step: 0.1, precision: 1, unit: "s", min: 0.5 })}
          <button class="btn" style="height:24px" title="Set the length to where the last clip ends" @click=${act.fitDuration}>Fit</button></div></div>
        ${this.color("Background", p.background, (d, v) => (d.background = v))}
        ${this.check("Loop when it reaches the end", p.loop, (d, v) => (d.loop = v))}
      </section>
      <section>
        <h4>Viewer controls</h4>
        ${this.check("Full-screen button", p.controls.fullscreen, (d, v) => (d.controls.fullscreen = v))}
        ${this.check("Mute and volume", p.controls.volume, (d, v) => (d.controls.volume = v))}
        ${this.check("Explore the 3-D scene (walk around)", p.controls.navigate, (d, v) => (d.controls.navigate = v))}
      </section>
      <section><div class="hint">Select a clip, transition, track, 3-D object or the camera to edit it. Space plays, S splits, K adds a keyframe, Del deletes, Ctrl/⌘+Z undoes.</div></section>`;
  }

  track(t) {
    const g = (p) => p.tracks.find((x) => x.id === t.id);
    if (t.type === "scene")
      return html`
        <div class="title">${icon("cube", 18)}<div class="t"><div class="n">3-D scene</div><div class="k">${store.project.scene.objects.length} objects</div></div></div>
        <section>
          ${this.check("Hidden", t.hidden, (p, v) => (g(p).hidden = v))}
          <div class="hint">The scene draws where its track sits in the track list: drag its row above a video track to put your 3-D objects on top of it, or below to put them behind. Within the scene, nearer objects cover farther ones.</div>
        </section>`;
    return html`
      <div class="title">${icon(t.type === "audio" ? "musical-note" : "computer-desktop", 18)}<div class="t"><div class="n">${t.name}</div><div class="k">${t.type} track · ${t.clips.length} clips</div></div></div>
      <section>
        <div class="f"><label>Name</label><input type="text" .value=${t.name} @change=${(e) => this.set((p) => (g(p).name = e.target.value || t.name))}></div>
        ${t.type === "visual" ? this.check("Hidden", t.hidden, (p, v) => (g(p).hidden = v)) : ""}
        <div class="f"><label>Level</label><div class="lvlrow">
          <input type="range" min="0" max="1" step="0.01" .value=${String(t.volume ?? 1)} aria-label="Track level"
            @input=${(e) => this.live((p) => (g(p).volume = +e.target.value))} @change=${(e) => this.live((p) => (g(p).volume = +e.target.value), true)}>
          <span>${this.scrub((t.volume ?? 1) * 100, (p, v) => (g(p).volume = Math.max(0, Math.min(1, v / 100))), { step: 1, unit: "%", min: 0, max: 100 })}</span></div></div>
        ${this.check(t.type === "audio" ? "Muted" : "Mute the videos' sound", t.muted, (p, v) => (g(p).muted = v))}
        <div class="hint">${t.type === "audio" ? "Audio tracks hold sound clips." : "Video tracks hold images, GIFs, video and text. Tracks higher in the list draw on top."}</div>
        <button class="btn danger" @click=${act.deleteSelection}>${icon("trash", 13)} Delete track</button>
      </section>`;
  }

  clip(c, t) {
    const m = c.kind === "media" ? act.mediaById(c.media) : null, g = (p) => index(p).clips.get(c.id), sel = { kind: "clip", id: c.id };
    const audio = t.type === "audio", timed = m && ["video", "audio", "gif"].includes(m.type);
    const { v, w } = this.target(c, keyPropsFor(c, t, m), g);
    const name = c.kind === "text" ? "Text" : m?.name || "Missing media";
    return html`
      <div class="title">${icon(audio ? "musical-note" : c.kind === "text" ? "pencil-square" : m?.type === "gif" ? "sparkles" : "computer-desktop", 18)}
        <div class="t"><div class="n">${name}</div><div class="k">${c.kind === "text" ? "text" : m?.type} clip on ${t.name}</div></div>
        <button class="btn icon ghost danger" title="Delete clip" @click=${act.deleteSelection}>${icon("trash", 15)}</button></div>
      ${this.banner(c, c.start)}
      <section>
        <h4>Timing</h4>
        ${this.num("Start", c.start, (p, val) => (g(p).start = Math.max(0, val)), { step: 0.05, precision: 2, unit: "s", min: 0 })}
        ${this.num("Duration", c.dur, (p, val) => (g(p).dur = Math.min(maxDur(g(p), m), Math.max(0.1, val))), { step: 0.05, precision: 2, unit: "s", min: 0.1 })}
        ${timed ? this.num("Trim in", c.in, (p, val) => { const cl = g(p); cl.in = Math.max(0, Math.min(m.duration - 0.1, val)); cl.dur = Math.min(cl.dur, maxDur(cl, m)); }, { step: 0.05, precision: 2, unit: "s", min: 0 }) : ""}
        ${timed ? html`<div class="hint">Plays ${c.in.toFixed(2)}s → ${(c.in + c.dur).toFixed(2)}s of ${m.duration.toFixed(2)}s${c.loop ? ", looping" : ""}. Drag a clip's edges to trim it.</div>` : ""}
        ${m && m.type !== "image" ? this.check("Loop the media", c.loop, (p, val) => (g(p).loop = val)) : ""}
      </section>
      ${!audio ? html`<section>
        <h4>Layout ${c.keys.length && store.selection.key == null ? html`<span class="grow"></span><span style="text-transform:none;letter-spacing:0;font-weight:400">base values</span>` : ""}</h4>
        <div class="two">${this.scrub(v.x, w((o, val) => (o.x = Math.round(val))), { unit: "x" })}${this.scrub(v.y, w((o, val) => (o.y = Math.round(val))), { unit: "y" })}</div>
        <div class="two">${this.scrub(v.w, w((o, val) => (o.w = Math.max(4, Math.round(val)))), { unit: "w", min: 4 })}${this.scrub(v.h, w((o, val) => (o.h = Math.max(4, Math.round(val)))), { unit: "h", min: 4 })}</div>
        ${this.num("Scale", v.scale, w((o, val) => (o.scale = val)), { step: 0.01, precision: 2, min: 0 })}
        ${this.num("Rotate", v.rotate, w((o, val) => (o.rotate = val)), { step: 1, unit: "°" })}
        ${this.num("Opacity", v.opacity, w((o, val) => (o.opacity = Math.max(0, Math.min(1, val)))), { step: 0.01, precision: 2, min: 0, max: 1 })}
        ${m ? this.sel("Fit", c.fit, [["cover", "Cover (crop)"], ["contain", "Contain"], ["fill", "Stretch"]], (p, val) => (g(p).fit = val)) : ""}
        ${this.sel("Space", c.space, [["overlay", "Overlay: stays on screen"], ["world", "World: pinned in the 3-D scene"]], (p, val) => (g(p).space = val))}
        ${c.space === "world" ? html`${this.num("Depth", c.depth || 4, (p, val) => (g(p).depth = Math.max(0.1, val)), { step: 0.1, precision: 1 })}
          ${store.project.scene.objects.length ? "" : html`<div class="hint">World space needs a 3-D scene: add a shape or GLB model.</div>`}` : ""}
      </section>` : ""}
      ${c.kind === "text" ? html`<section>
        <h4>Text</h4>
        <textarea .value=${c.text} @input=${(e) => this.live((p) => (g(p).text = e.target.value))} @change=${() => this.commit()}></textarea>
        ${this.num("Size", c.style.size, (p, val) => (g(p).style.size = Math.max(6, Math.round(val))), { unit: "px", min: 6 })}
        ${this.sel("Weight", String(c.style.weight), [["400", "Regular"], ["600", "Semibold"], ["800", "Bold"]], (p, val) => (g(p).style.weight = +val))}
        ${this.sel("Align", c.style.align, [["left", "Left"], ["center", "Centre"], ["right", "Right"]], (p, val) => (g(p).style.align = val))}
        ${this.color("Colour", c.style.color, (p, val) => (g(p).style.color = val))}
        <div class="f"><label>Backing</label><div class="row"><input type="checkbox" .checked=${!!c.style.background} @change=${(e) => this.set((p) => (g(p).style.background = e.target.checked ? "rgba(0,0,0,.55)" : ""))}>
          ${c.style.background ? html`<input type="color" .value=${c.style.background.startsWith("#") ? c.style.background : "#000000"} @change=${(e) => this.set((p) => (g(p).style.background = e.target.value))}>` : ""}</div></div>
        ${this.check("Drop shadow", c.style.shadow !== false, (p, val) => (g(p).style.shadow = val))}
      </section>` : ""}
      ${this.fade(c, c.dur, g, { visual: !audio, sound: hasSound(c, t, m) })}
      ${hasSound(c, t, m) ? this.sound(c, t, m, v, w, g) : m?.type === "video" ? html`<section><h4>Sound</h4><div class="hint">No audio track was found in this video.</div></section>` : ""}
      ${this.keys(c, sel, c.start, g)}`;
  }

  // Level (0–100 %, keyable), fade in/out and mute for audio clips and the soundtrack of video clips.
  sound(c, t, m, v, w, g) {
    const lvl = v.volume ?? 1, keyed = store.selection.key != null;
    const setLevel = w((o, val) => (o.volume = Math.max(0, Math.min(1, val))));
    return html`<section>
      <h4>${icon("speaker-wave", 12)} Sound ${keyed ? html`<span class="grow"></span><span style="text-transform:none;letter-spacing:0;font-weight:400">level at this keyframe</span>` : ""}</h4>
      <div class="f"><label>Level</label><div class="lvlrow">
        <input type="range" min="0" max="1" step="0.01" .value=${String(lvl)} aria-label="Level"
          @input=${(e) => this.live((p) => setLevel(p, +e.target.value))} @change=${(e) => this.live((p) => setLevel(p, +e.target.value), true)}>
        <span>${this.scrub(lvl * 100, (p, val) => setLevel(p, val / 100), { step: 1, unit: "%", min: 0, max: 100 })}</span></div></div>
      ${this.check(t.type === "audio" ? "Mute this clip" : "Mute this clip's sound", c.muted, (p, val) => (g(p).muted = val))}
      <div class="hint">Or drag the gain strip along the top of the clip.${t.muted ? html` <b>The track “${t.name}” is muted.</b>` : ""} Key the level (K) to automate it over time.</div>
    </section>`;
  }

  // Fades for a clip or object: lengths and curves (as the timeline's corner handles set them) and, for
  // anything visual, whether it fades to transparent or to a colour.
  fade(f, span, g, { visual = true, sound = false, what = "clip" } = {}) {
    const len = (key, other) => (p, val) => { const e = g(p); e[key] = Math.max(0, Math.min(span - (e[other] || 0), val)); };
    const shapes = FADE_SHAPES.map((x) => [x, x[0].toUpperCase() + x.slice(1)]);
    return html`<section>
      <h4>${icon("adjustments-horizontal", 12)} Fade</h4>
      <div class="f"><label>Fade in</label><div class="two">${this.scrub(f.fadeIn || 0, len("fadeIn", "fadeOut"), { step: 0.05, precision: 2, unit: "s", min: 0 })}
        <select title="Curve" @change=${(e) => this.set((p) => (g(p).fadeInShape = e.target.value))}>${shapes.map(([v, l]) => html`<option value=${v} ?selected=${(f.fadeInShape || "linear") === v}>${l}</option>`)}</select></div></div>
      <div class="f"><label>Fade out</label><div class="two">${this.scrub(f.fadeOut || 0, len("fadeOut", "fadeIn"), { step: 0.05, precision: 2, unit: "s", min: 0 })}
        <select title="Curve" @change=${(e) => this.set((p) => (g(p).fadeOutShape = e.target.value))}>${shapes.map(([v, l]) => html`<option value=${v} ?selected=${(f.fadeOutShape || "linear") === v}>${l}</option>`)}</select></div></div>
      ${visual ? html`<div class="f"><label>Fade to</label><div class="row">
        <select style="flex:1" @change=${(e) => this.set((p) => (g(p).fadeColor = e.target.value === "colour" ? f.fadeColor || "#000000" : null))}>
          <option value="alpha" ?selected=${!f.fadeColor}>Transparent</option><option value="colour" ?selected=${!!f.fadeColor}>A colour</option></select>
        ${f.fadeColor ? html`<input type="color" .value=${f.fadeColor} @change=${(e) => this.set((p) => (g(p).fadeColor = e.target.value))}>` : ""}</div></div>` : ""}
      <div class="hint">Drag the triangles at the top corners of the ${what} on the timeline: Alt+drag changes the curve, Shift+click clears.${sound && visual ? " A video's fades fade its sound too." : ""}</div>
    </section>`;
  }

  link(l) {
    const { clips } = index(store.project), a = clips.get(l.from), b = clips.get(l.to), g = (p) => p.links.find((x) => x.id === l.id);
    const nm = (c) => (c.kind === "text" ? `“${c.text}”` : act.mediaById(c.media)?.name || "clip");
    return html`
      <div class="title">${icon("arrow-right", 18)}<div class="t"><div class="n">${nm(a)} → ${nm(b)}</div><div class="k">Transition</div></div>
        <button class="btn icon ghost danger" title="Remove the transition" @click=${act.deleteSelection}>${icon("trash", 15)}</button></div>
      <section>
        ${this.sel("Type", l.type, TRANSITIONS.map((t) => [t, t[0].toUpperCase() + t.slice(1)]), (p, v) => (g(p).type = v))}
        ${l.type !== "cut" ? this.num("Duration", l.dur, (p, v) => (g(p).dur = Math.max(0.05, v)), { step: 0.05, precision: 2, unit: "s", min: 0.05 }) : ""}
        <div class="hint">Runs as the second clip starts (at ${b.start.toFixed(2)}s). The first clip stays up until it finishes. Audio links crossfade.</div>
      </section>`;
  }

  object(o) {
    const g = (p) => p.scene.objects.find((x) => x.id === o.id), sel = { kind: "object", id: o.id };
    const { v, w } = this.target(o, OBJECT_KEYS, g), media = store.project.media;
    const vw = (k) => (p, i, val) => w((t) => ((t[k] = [...(t[k] || v[k])]), (t[k][i] = val)))(p);
    return html`
      <div class="title">${icon("cube", 18)}<div class="t"><div class="n">${o.name}</div><div class="k">3-D object</div></div>
        <button class="btn icon ghost danger" title="Delete object" @click=${act.deleteSelection}>${icon("trash", 15)}</button></div>
      ${this.banner(o, objStart(o))}
      <section>
        <h4>Time span</h4>
        ${this.num("Start", objStart(o), (p, val) => { const x = g(p), e0 = objStart(x) + objDur(x, p); x.start = Math.max(0, Math.min(e0 - 0.1, val)); x.dur = +(e0 - x.start).toFixed(3); }, { step: 0.05, precision: 2, unit: "s", min: 0 })}
        ${this.num("Duration", objDur(o, store.project), (p, val) => (g(p).dur = Math.max(0.1, val)), { step: 0.05, precision: 2, unit: "s", min: 0.1 })}
        <div class="hint">Drag the object's bar on the timeline to move it, or its edges to change when it appears and disappears.</div>
      </section>
      ${this.fade(o, objDur(o, store.project), g, { what: "object's bar" })}
      <section>
        <div class="f"><label>Name</label><input type="text" .value=${o.name} @change=${(e) => this.set((p) => (g(p).name = e.target.value || o.name))}></div>
        ${this.sel("Shape", o.mesh, [...PRIMITIVES.map((x) => [x, x[0].toUpperCase() + x.slice(1)]), ...media.filter((m) => m.type === "model").map((m) => [m.id, `Model: ${m.name}`])], (p, val) => (g(p).mesh = val))}
        ${this.sel("Texture", o.map || "", [["", "None"], ...media.filter((m) => ["image", "gif", "video"].includes(m.type)).map((m) => [m.id, `${m.type}: ${m.name}`])], (p, val) => (g(p).map = val || null))}
        ${act.mediaById(o.mesh)?.type === "model" ? this.check("Use the model's own colours (no tint)", !o.color, (p, val) => (g(p).color = val ? null : "#ffffff")) : ""}
        ${o.color || act.mediaById(o.mesh)?.type !== "model" ? this.color(act.mediaById(o.mesh)?.type === "model" ? "Tint" : "Colour", typeof v.color === "string" ? v.color : "#ffffff", w((t, val) => (t.color = val))) : ""}
        ${this.check("Unlit (full brightness, good for screens)", o.unlit, (p, val) => (g(p).unlit = val))}
      </section>
      <section>
        <h4>Transform</h4>
        ${this.vec("Position", v.position, vw("position"), { step: 0.05, precision: 2 })}
        ${this.vec("Rotation", v.rotation, vw("rotation"), { step: 1, precision: 0, unit: "°" })}
        ${this.num("Scale", v.scale, w((t, val) => (t.scale = Math.max(0, val))), { step: 0.02, precision: 2, min: 0 })}
        ${this.num("Opacity", v.opacity, w((t, val) => (t.opacity = Math.max(0, Math.min(1, val)))), { step: 0.01, precision: 2, min: 0, max: 1 })}
      </section>
      ${this.keys(o, sel, objStart(o), g)}`;
  }

  camera() {
    const cam = store.project.scene.camera, g = (p) => p.scene.camera, sel = { kind: "camera", id: "camera" };
    // With no keyframe picked, the fields edit the start shot (the camera's base values are its start keyframe).
    const ki = store.selection.key ?? 0;
    const { v, w } = this.target(cam, CAMERA_KEYS, g, ki);
    const vw = (k) => (p, i, val) => w((t) => ((t[k] = [...(t[k] || v[k])]), (t[k][i] = val)))(p);
    return html`
      <div class="title">${icon("computer-desktop", 18)}<div class="t"><div class="n">Camera</div><div class="k">3-D scene</div></div></div>
      ${this.banner(cam, 0, ki)}
      <section>
        ${this.vec("Position", v.position, vw("position"), { step: 0.05, precision: 2 })}
        ${this.vec("Looks at", v.target, vw("target"), { step: 0.05, precision: 2 })}
        ${this.num("Field of view", v.fov, w((t, val) => (t.fov = Math.max(10, Math.min(120, val)))), { step: 1, unit: "°", min: 10, max: 120 })}
        <div class="hint">The camera always has a start and an end keyframe (the squares), on the regular shot until you change them. Key it in between to fly it through the scene. Turn on “Explore” in the project settings to let viewers walk around too.</div>
      </section>
      ${this.keys(cam, sel, 0, g)}`;
  }

  render() {
    const s = store.selection, p = store.project, { clips, trackOf } = index(p);
    let body;
    if (s?.kind === "clip" && clips.has(s.id)) body = this.clip(clips.get(s.id), trackOf.get(s.id));
    else if (s?.kind === "link" && p.links.some((l) => l.id === s.id)) body = this.link(p.links.find((l) => l.id === s.id));
    else if (s?.kind === "object" && p.scene.objects.some((o) => o.id === s.id)) body = this.object(p.scene.objects.find((o) => o.id === s.id));
    else if (s?.kind === "camera") body = this.camera();
    else if (s?.kind === "track" && p.tracks.some((t) => t.id === s.id)) body = this.track(p.tracks.find((t) => t.id === s.id));
    else body = this.project();
    return html`<div class="panel-title">${icon("adjustments-horizontal", 13)} Inspector</div><div class="scroll">${body}</div>`;
  }
}
customElements.define("se-inspector", Inspector);
