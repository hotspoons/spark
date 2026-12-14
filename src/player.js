// The player: a fixed-size stage of layers (images, GIFs, videos, text, 3-D scenes), scaled to fit,
// driven by one clock that the timeline, the media elements and the controls all follow.
import { resolveAssets } from "./assets.js";
import { evaluate, endOf } from "./timeline.js";
import { Scene, toColor } from "./scene.js";
import { resolveControls } from "./controls.js";
import { Navigator } from "./nav.js";
import { anchorPlane, placeOnPlane } from "./world.js";

const CSS = `
.spark-player{position:relative;width:100%;overflow:hidden;border-radius:12px;background:#000;font:13px system-ui,sans-serif;user-select:none;-webkit-user-select:none;outline:none}
.spark-player:fullscreen{max-width:none!important;width:100vw;height:100vh;aspect-ratio:auto!important;border-radius:0}
.spark-player:-webkit-full-screen{max-width:none!important;width:100vw;height:100vh;aspect-ratio:auto!important;border-radius:0}
.spark-stage{position:absolute;left:0;top:0;transform-origin:0 0;overflow:hidden;cursor:pointer}
.spark-nav .spark-stage{cursor:crosshair}
.spark-world{position:absolute;left:0;top:0;transform-origin:0 0;pointer-events:none}
.spark-layer{position:absolute;display:block;transform-origin:50% 50%;max-width:none;margin:0;box-sizing:border-box}
.spark-text{display:flex;align-items:center;justify-content:center;text-align:center;color:#fff;font:800 56px/1.1 system-ui,sans-serif;text-shadow:0 2px 14px rgba(0,0,0,.6);white-space:pre-line;pointer-events:none}
.spark-big{position:absolute;inset:0;margin:auto;width:80px;height:80px;border-radius:50%;border:0;background:rgba(0,0,0,.55);color:#fff;font-size:30px;cursor:pointer;padding-left:6px}
.spark-bar{position:absolute;left:0;right:0;bottom:0;display:flex;gap:10px;align-items:center;padding:10px 12px 8px;background:linear-gradient(transparent,rgba(0,0,0,.7));color:#fff;opacity:0;transition:opacity .2s}
.spark-hint{position:absolute;right:10px;top:10px;padding:5px 9px;border-radius:6px;background:rgba(0,0,0,.55);color:#fff;font-size:12px;opacity:0;transition:opacity .2s;pointer-events:none}
.spark-player:hover .spark-bar,.spark-player.spark-paused .spark-bar,.spark-player:focus-within .spark-bar,
.spark-player:hover .spark-hint,.spark-player.spark-paused .spark-hint{opacity:1}
.spark-player.spark-locked .spark-hint,.spark-player.spark-moved .spark-hint,.spark-player.spark-locked .spark-bar{opacity:0}
.spark-bar button{background:none;border:0;color:#fff;font-size:15px;cursor:pointer;min-width:22px;padding:0}
.spark-bar input{accent-color:#ffb347;margin:0}
.spark-bar .spark-seek{flex:1}
.spark-bar .spark-vol{width:70px}
.spark-bar span{font-variant-numeric:tabular-nums;opacity:.85}
.spark-on>:not(.spark-player):not(figcaption){display:none!important}`;

const LAYER_PROPS = ["x", "y", "w", "h", "opacity", "scale", "rotate", "visible", "text"];
const h = (tag, cls, text) => Object.assign(document.createElement(tag), cls ? { className: cls } : {}, text ? { textContent: text } : {});
const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
const prep = (v, p) => (p === "color" ? toColor(v) : v);
const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement;

export class Player {
  constructor(manifest, host, { base } = {}) {
    this.m = manifest;
    this.host = host;
    [this.W, this.H] = manifest.size || [960, 540];
    this.controls = resolveControls(manifest, host);
    this.assets = resolveAssets(manifest, host, base);
    this.events = (manifest.timeline || []).map((e, i) => ({ ...e, at: +e.at || 0, i })).sort((a, b) => a.at - b.at || a.i - b.i);
    this.started = new Set(this.events.filter((e) => e.do === "play").map((e) => e.target));
    this.duration = +manifest.duration || endOf(this.events) || 5;
    this.T = 0;
    this.playing = false;
    this.volume = 1;
    this.muted = false;
    this.build();
    this.render(0);
    const frame = (now) => {
      const dt = this.last == null ? 0 : Math.min(0.25, (now - this.last) / 1000);
      this.last = now;
      if (this.playing) this.advance(dt);
      this.render(dt);
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
    host.dispatchEvent(new CustomEvent("spark:ready", { bubbles: true, detail: { player: this } }));
  }

  build() {
    if (!document.getElementById("spark-css")) document.head.append(Object.assign(h("style"), { id: "spark-css", textContent: CSS }));
    const { W, H, m } = this;
    const root = (this.root = h("div", "spark-player spark-paused"));
    root.style.maxWidth = W + "px";
    root.style.aspectRatio = `${W} / ${H}`;
    root.tabIndex = 0;
    root.setAttribute("role", "region");
    root.setAttribute("aria-label", m.title || "Spark");
    const stage = (this.stage = h("div", "spark-stage"));
    Object.assign(stage.style, { width: W + "px", height: H + "px", background: m.background || "#000" });
    root.append(stage);

    this.base = {};
    this.layers = [];
    this.scenes = [];
    for (const L of m.layers || []) {
      let node;
      if (L.scene) {
        node = h("canvas");
        try {
          this.scenes.push({ id: L.id, spec: L.scene, canvas: node, gl: new Scene(node, this.assets) });
        } catch (e) {
          console.warn("spark: 3-D layer skipped:", e.message);
          continue;
        }
        this.base[L.id + ".camera"] = { ...(L.scene.camera || {}) };
        for (const n of L.scene.nodes || []) this.base[`${L.id}.${n.id}`] = { ...n, ...(n.color ? { color: toColor(n.color) } : {}) };
      } else if (L.text != null) {
        node = h("div", "spark-text");
        Object.assign(node.style, L.style || {});
      } else {
        node = this.assets[L.asset]?.el;
        if (!node) continue;
        node.style.objectFit = L.fit || "cover";
      }
      node.classList.add("spark-layer");
      if (L.style && L.text == null) Object.assign(node.style, L.style);
      // "space": "world" pins a 2-D layer into the 3-D scene; the default "overlay" stays on screen.
      let wrap = null;
      if (L.space === "world" && !L.scene) {
        wrap = h("div", "spark-world");
        Object.assign(wrap.style, { width: W + "px", height: H + "px" });
        wrap.append(node);
      }
      stage.append(wrap || node);
      const s = { x: 0, y: 0, w: W, h: H, opacity: 1, scale: 1, rotate: 0, visible: true };
      for (const p of LAYER_PROPS) if (L[p] !== undefined) s[p] = L[p];
      this.base[L.id] = s;
      this.layers.push({ id: L.id, node, wrap, L });
    }

    const big = (this.big = h("button", "spark-big", "▶"));
    big.setAttribute("aria-label", "Play");
    const bar = h("div", "spark-bar");
    const button = (text, label, onclick) => {
      const b = h("button", "", text);
      b.setAttribute("aria-label", label);
      b.title = label;
      b.addEventListener("click", (e) => (e.stopPropagation(), onclick()));
      return b;
    };
    const toggle = () => (this.playing ? this.pause() : this.play());
    this.btn = button("▶", "Play or pause (space)", toggle);
    this.range = Object.assign(h("input", "spark-seek"), { type: "range", min: 0, max: 1000, value: 0 });
    this.range.setAttribute("aria-label", "Seek");
    this.range.addEventListener("input", () => this.seek((this.range.value / 1000) * this.duration));
    this.time = h("span");
    bar.append(this.btn, this.range, this.time);

    const c = this.controls;
    if (c.navigate && this.scenes.length) {
      const opts = typeof c.navigate === "object" ? c.navigate : {};
      this.nav = new Navigator(root, stage, opts);
      this.navScene = this.scenes.find((s) => s.id === opts.layer) || this.scenes[0];
      this.resetBtn = button("⌖", "Back to the authored camera", () => this.nav.reset());
      bar.append(this.resetBtn);
      root.classList.add("spark-nav");
      root.append(h("div", "spark-hint", "Click to look · WASD/arrows move & turn · Q E strafe · R F fly · Shift faster · Esc release"));
      document.addEventListener("pointerlockchange", () => root.classList.toggle("spark-locked", this.nav.locked));
    } else stage.addEventListener("click", toggle);
    if (c.volume) {
      this.muteBtn = button("🔊", "Mute (m)", () => (this.muted = !this.muted));
      this.vol = Object.assign(h("input", "spark-vol"), { type: "range", min: 0, max: 1, step: 0.05, value: 1 });
      this.vol.setAttribute("aria-label", "Volume");
      this.vol.addEventListener("input", () => ((this.volume = +this.vol.value), (this.muted = false)));
      bar.append(this.muteBtn, this.vol);
    }
    if (c.fullscreen && (root.requestFullscreen || root.webkitRequestFullscreen))
      bar.append(button("⛶", "Full screen (f)", () => this.fullscreen()));
    root.append(big, bar);
    big.addEventListener("click", toggle);
    for (const l of this.layers)
      if (l.wrap) l.sc = this.scenes.find((s) => s.id === l.L.sceneLayer) || this.navScene || this.scenes[0];
    root.addEventListener("keydown", (e) => {
      if (e.target !== root || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === "Space") (e.preventDefault(), toggle());
      else if (e.code === "KeyM" && c.volume) this.muted = !this.muted;
      else if (e.code === "KeyF" && c.fullscreen && !this.nav) this.fullscreen();
    });

    // Hide the plain-media fallback (not remove it: it stays as the source and the no-JS view).
    this.host.querySelectorAll("video,audio").forEach((v) => v.pause?.());
    this.host.classList.add("spark-on");
    this.host.prepend(root);
    // Fit the stage inside the player, letterboxed when full screen.
    const fit = () => {
      const cw = root.clientWidth, ch = root.clientHeight;
      this.scale = Math.min(cw / W, ch / H) || 1;
      stage.style.transform = `translate(${(cw - W * this.scale) / 2}px,${(ch - H * this.scale) / 2}px) scale(${this.scale})`;
    };
    new ResizeObserver(fit).observe(root);
    fit();
  }

  play() {
    if (this.T >= this.duration) this.T = 0;
    if (this.T === 0) this.cues(-1, 0);
    this.playing = true;
    this.root.classList.remove("spark-paused");
    this.big.style.display = "none";
    this.root.focus({ preventScroll: true });
  }

  pause() {
    this.playing = false;
    this.root.classList.add("spark-paused");
    for (const a of Object.values(this.assets)) if (a.el?.pause) a.el.pause();
  }

  seek(t) {
    this.T = Math.max(0, Math.min(this.duration, t));
    this.big.style.display = "none";
  }

  fullscreen() {
    if (fsElement() === this.root) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    else (this.root.requestFullscreen || this.root.webkitRequestFullscreen).call(this.root);
  }

  advance(dt) {
    const prev = this.T;
    this.T += dt;
    if (this.T >= this.duration) {
      this.cues(prev, this.duration);
      if (this.m.loop) {
        this.T %= this.duration;
        this.cues(-1, this.T);
      } else {
        this.T = this.duration;
        this.pause();
      }
    } else this.cues(prev, this.T);
  }

  // Cue events let the host page react to the timeline: el.addEventListener("spark:cue", ...).
  cues(from, to) {
    for (const e of this.events)
      if (e.do === "cue" && e.at > from && e.at <= to)
        this.host.dispatchEvent(new CustomEvent("spark:cue", { bubbles: true, detail: { name: e.name, at: e.at, player: this } }));
  }

  render(dt) {
    const { state, media } = evaluate(this.base, this.events, this.T, prep);
    for (const { id, node } of this.layers) {
      const s = state[id];
      node.style.display = s.visible === false ? "none" : "";
      node.style.left = s.x + "px";
      node.style.top = s.y + "px";
      node.style.width = s.w + "px";
      node.style.height = s.h + "px";
      node.style.opacity = s.opacity;
      node.style.transform = `rotate(${s.rotate}deg) scale(${s.scale})`;
      if (s.text != null && node.textContent !== String(s.text)) node.textContent = s.text;
    }
    if (this.nav) {
      const key = this.navScene.id + ".camera";
      state[key] = this.nav.camera(state[key], dt);
      this.resetBtn.style.display = this.nav.active ? "" : "none";
      this.root.classList.toggle("spark-moved", this.nav.active);
    }
    for (const l of this.layers) if (l.wrap && l.sc) this.placeWorld(l, state);
    this.syncMedia(media);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    for (const sc of this.scenes) {
      const s = state[sc.id];
      if (s.visible === false || s.opacity <= 0) continue;
      const w = Math.round(s.w * this.scale * dpr), hh = Math.round(s.h * this.scale * dpr);
      if (sc.canvas.width !== w || sc.canvas.height !== hh) Object.assign(sc.canvas, { width: w, height: hh });
      sc.gl.render(sc.spec, state, sc.id + ".");
    }
    this.range.value = Math.round((this.T / this.duration) * 1000);
    this.time.textContent = `${clock(this.T)} / ${clock(this.duration)}`;
    this.btn.textContent = this.playing ? "❚❚" : "▶";
    if (this.muteBtn) this.muteBtn.textContent = this.muted || this.volume === 0 ? "🔇" : "🔊";
  }

  placeWorld(l, state) {
    const id = l.sc.id;
    if (!l.plane) {
      const t = +l.L.anchor || 0, at = t ? evaluate(this.base, this.events, t, prep).state : this.base;
      l.plane = anchorPlane(at[id + ".camera"], at[id], l.L.depth);
    }
    const m = placeOnPlane(l.plane, state[l.id], state[id + ".camera"], state[id]);
    l.wrap.style.display = m ? "" : "none";
    if (m) l.wrap.style.transform = m;
  }

  // Keep every <audio>/<video> and GIF where the timeline says it should be.
  // Media with play events wait for their first one; GIFs without any run from 0.
  syncMedia(media) {
    for (const a of Object.values(this.assets)) {
      const start = a.id in media ? media[a.id] : this.started.has(a.id) ? null : a.gif ? 0 : null;
      if (a.gif) {
        a.seek(start == null ? 0 : (this.T - start) * 1000);
        continue;
      }
      const el = a.el;
      if (!el || !el.play) continue;
      el.volume = Math.max(0, Math.min(1, a.volume * this.volume));
      el.muted = this.muted || a.muted;
      if (start == null) {
        if (!el.paused) el.pause();
        continue;
      }
      let want = this.T - start;
      const d = el.duration;
      if (d > 0 && isFinite(d)) {
        if (a.loop) want %= d;
        else if (want >= d) {
          if (!el.paused) el.pause();
          continue;
        }
      }
      // Seek only on real drift while playing; exactly when paused, so scrubbing shows the right frame.
      if (Math.abs(el.currentTime - want) > (this.playing ? 0.3 : 0.04)) el.currentTime = want;
      if (this.playing && el.paused) el.play().catch(() => {});
      if (!this.playing && !el.paused) el.pause();
    }
  }
}
