// <se-preview>: a live Spark player (without its own controls) rebuilt from the project after each edit
// and kept on the editor's playhead. The selected visual clip gets a box you can drag to move and pull
// by its corners to resize (edits the selected keyframe if one is selected).
import { LitElement, html } from "lit";
import { Player } from "../../../src/player.js";
import { store } from "../store.js";
import { compile } from "../compile.js";
import * as media from "../media.js";
import { index, valuesAt, CLIP_KEYS } from "../project.js";

const CSS = `
se-preview { display: flex; flex-direction: column; min-width: 0; min-height: 0; background: color-mix(in oklab, #000 45%, var(--color-surface)); }
se-preview .area { flex: 1; min-height: 0; display: grid; place-items: center; padding: 16px; overflow: hidden; }
se-preview .frame { position: relative; box-shadow: 0 10px 40px rgba(0,0,0,.5); background: #000; }
se-preview .host { position: absolute; inset: 0; }
se-preview .host .spark-player { max-width: none !important; width: 100%; height: 100%; border-radius: 0; }
se-preview .box { position: absolute; border: 1.5px solid var(--color-accent-3); box-shadow: 0 0 0 1px rgba(0,0,0,.5); cursor: move; box-sizing: border-box; }
se-preview .box.keyed { border-style: dashed; border-color: var(--color-warning); }
se-preview .h { position: absolute; width: 10px; height: 10px; background: #fff; border: 1.5px solid var(--color-accent); border-radius: 2px; box-sizing: border-box; }
se-preview .h.nw { left: -6px; top: -6px; cursor: nwse-resize; } se-preview .h.ne { right: -6px; top: -6px; cursor: nesw-resize; }
se-preview .h.sw { left: -6px; bottom: -6px; cursor: nesw-resize; } se-preview .h.se { right: -6px; bottom: -6px; cursor: nwse-resize; }
se-preview .tag { position: absolute; left: -1px; top: -20px; font-size: 10px; font-weight: 600; padding: 1px 6px; border-radius: 3px 3px 0 0; background: var(--color-accent); color: #fff; white-space: nowrap; }
se-preview .box.keyed .tag { background: var(--color-warning); color: #000; }
se-preview .bar { display: flex; align-items: center; gap: 10px; padding: 5px 12px; font-size: 11px; color: var(--color-text-muted); border-top: 1px solid color-mix(in oklab, var(--color-border) 60%, transparent); }`;

class Preview extends LitElement {
  static properties = { _scale: { state: true } };
  // Light DOM: the Spark player's stylesheet lives in the document head and must reach it.
  createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    const scope = this.getRootNode();
    if (!scope.getElementById?.("se-preview-css")) (scope instanceof ShadowRoot ? scope : document.head).append(Object.assign(document.createElement("style"), { id: "se-preview-css", textContent: CSS }));
  }

  constructor() {
    super();
    this._scale = 0.5;
    store.addEventListener("change", (e) => {
      if (e.detail === "project") this.schedule();
      if (e.detail === "time" && !store.playing) (this.player?.seek(store.time), this.requestUpdate());
      if (e.detail === "selection") this.requestUpdate();
    });
  }

  firstUpdated() {
    new ResizeObserver(() => this.fit()).observe(this.renderRoot.querySelector(".area"));
    this.rebuild();
  }

  fit() {
    const area = this.renderRoot.querySelector(".area");
    if (!area) return;
    const [W, H] = store.project.size, aw = area.clientWidth - 32, ah = area.clientHeight - 32;
    this._scale = Math.max(0.05, Math.min(aw / W, ah / H));
  }

  schedule() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.rebuild(), 120);
    this.requestUpdate();
  }

  async rebuild() {
    const host = this.renderRoot.querySelector(".host");
    if (!host) return;
    await media.ensureUrls(store.project.media);
    const manifest = compile(store.project, media.urlFor);
    const wasPlaying = store.playing;
    this.player?.destroy();
    host.textContent = "";
    this.player = new Player(manifest, host, { ui: false });
    this.player.seek(store.time);
    if (wasPlaying) this.player.play();
    this.fit();
  }

  // Play / pause. With a looping segment marked, playing stays inside it (from its start if the playhead is
  // outside it); `segment` plays the segment once from its start (or looping, if it loops).
  toggle({ segment = false } = {}) {
    const pl = this.player;
    if (!pl) return;
    if (store.playing && !segment) {
      pl.pause();
      store.playing = false;
      store.emit("playing");
      return;
    }
    const r = store.range, bound = r && (segment || r.loop) ? r : null;
    this.bound = bound;
    if (bound && (segment || store.time < bound.start || store.time >= bound.end - 0.01)) store.seek(bound.start);
    else if (store.time >= store.project.duration - 0.01) store.seek(0);
    pl.seek(store.time);
    pl.play();
    if (store.playing) return; // (restarted inside the running clock)
    store.playing = true;
    store.emit("playing");
    // The clock follows whichever player is current: edits rebuild the player mid-playback.
    const tick = () => {
      const pl = this.player;
      if (!store.playing || !pl) return;
      // The segment's end: loop back to its start, or stop there. (The live range, so dragging its handles
      // while it plays takes effect.)
      const b = this.bound && store.range ? { ...store.range, loop: store.range.loop } : null;
      // (A segment ending at the spark's end: a looping spark wraps to 0 by itself, which counts as the end.)
      if (b && (pl.T >= b.end || (pl.T < store.time - 0.05 && store.time >= b.end - 0.25))) {
        if (b.loop) pl.seek(b.start);
        else {
          pl.pause();
          pl.seek(b.end);
          store.time = b.end;
          store.playing = false;
          store.emit("time");
          store.emit("playing");
          return this.requestUpdate();
        }
      }
      store.time = pl.T;
      store.emit("time");
      if (!pl.playing) {
        store.playing = false;
        store.emit("playing");
        return this.requestUpdate();
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  // The selected clip's box, if it's a visual overlay clip on screen at the playhead.
  target() {
    const s = store.selection;
    if (s?.kind !== "clip") return null;
    const { clips, trackOf } = index(store.project), c = clips.get(s.id);
    if (!c || trackOf.get(c.id).type !== "visual" || c.space === "world") return null;
    const t = store.time - c.start;
    if (t < 0 || t > c.dur) return null;
    const key = s.key != null ? c.keys[s.key] : null;
    const v = key ? { ...valuesAt(c, c.keys, key.t, CLIP_KEYS) } : valuesAt(c, c.keys, t, CLIP_KEYS);
    return { c, key, v, name: c.kind === "text" ? c.text : store.project.media.find((m) => m.id === c.media)?.name };
  }

  drag(e, mode) {
    e.preventDefault();
    e.stopPropagation();
    const tg = this.target();
    if (!tg) return;
    const from = store.snapshot(), x0 = e.clientX, y0 = e.clientY, v0 = { ...tg.v }, k = this._scale, s = store.selection;
    const move = (ev) => {
      const dx = (ev.clientX - x0) / k, dy = (ev.clientY - y0) / k;
      let { x, y, w, h } = v0;
      if (mode === "move") (x += dx), (y += dy);
      else {
        if (mode.includes("e")) w = Math.max(8, v0.w + dx);
        if (mode.includes("s")) h = Math.max(8, v0.h + dy);
        if (mode.includes("w")) (w = Math.max(8, v0.w - dx)), (x = v0.x + v0.w - w);
        if (mode.includes("n")) (h = Math.max(8, v0.h - dy)), (y = v0.y + v0.h - h);
        if (ev.shiftKey) {
          const r = v0.w / v0.h;
          if (Math.abs(w - v0.w) > Math.abs(h - v0.h) * r) h = w / r; else w = h * r;
          if (mode.includes("n")) y = v0.y + v0.h - h;
          if (mode.includes("w")) x = v0.x + v0.w - w;
        }
      }
      const vals = { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
      store.update((p) => {
        const c = index(p).clips.get(s.id);
        Object.assign(s.key != null ? c.keys[s.key] : c, vals);
      }, { transient: true });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (store.snapshot() !== from) store.update(() => {}, { from });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  render() {
    const [W, H] = store.project.size, k = this._scale, tg = this.target();
    return html`
      <div class="area">
        <div class="frame" style="width:${W * k}px;height:${H * k}px">
          <div class="host"></div>
          ${tg ? html`<div class="box ${tg.key ? "keyed" : ""}" style="left:${tg.v.x * k}px;top:${tg.v.y * k}px;width:${tg.v.w * k}px;height:${tg.v.h * k}px;transform:rotate(${tg.v.rotate || 0}deg)"
              @pointerdown=${(e) => this.drag(e, "move")}>
              <span class="tag">${tg.key ? `keyframe @ ${(tg.c.start + tg.key.t).toFixed(2)}s · ` : ""}${tg.name}</span>
              ${["nw", "ne", "sw", "se"].map((m) => html`<span class="h ${m}" @pointerdown=${(e) => this.drag(e, m)}></span>`)}
            </div>` : ""}
        </div>
      </div>
      <div class="bar"><span>${W}×${H}</span><span>${Math.round(k * 100)}%</span><span style="flex:1"></span><span>Preview: drag the selected clip to place it</span></div>`;
  }
}
customElements.define("se-preview", Preview);
