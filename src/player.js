// The player: a fixed-size stage of layers (images, GIFs, videos, text, 3-D scenes), scaled to fit,
// driven by one clock that the timeline, the media elements and the controls all follow.
import { resolveAssets } from "./assets.js";
import { evaluate, endOf } from "./timeline.js";
import { Scene, toColor } from "./scene.js";
import { resolveControls } from "./controls.js";
import { Navigator } from "./nav.js";
import { anchorPlane, placeOnPlane } from "./world.js";
import { ICONS } from "./icons.js";

const CSS = `
.spark-player{position:relative;width:100%;overflow:hidden;border-radius:12px;background:#000;font:13px system-ui,sans-serif;user-select:none;-webkit-user-select:none;outline:none}
.spark-player:fullscreen{max-width:none!important;width:100vw;height:100vh;aspect-ratio:auto!important;border-radius:0}
.spark-player:-webkit-full-screen{max-width:none!important;width:100vw;height:100vh;aspect-ratio:auto!important;border-radius:0}
.spark-stage{position:absolute;left:0;top:0;transform-origin:0 0;overflow:hidden;cursor:pointer}
.spark-nav .spark-stage{cursor:crosshair}
.spark-world{position:absolute;left:0;top:0;transform-origin:0 0;pointer-events:none}
.spark-layer{position:absolute;display:block;transform-origin:50% 50%;max-width:none;margin:0;box-sizing:border-box}
.spark-text{display:flex;align-items:center;justify-content:center;text-align:center;color:#fff;font:800 56px/1.1 system-ui,sans-serif;text-shadow:0 2px 14px rgba(0,0,0,.6);white-space:pre-line;pointer-events:none}
.spark-player.spark-maxed{position:fixed;inset:0;z-index:2147483647;max-width:none!important;width:100%;height:100%;aspect-ratio:auto!important;border-radius:0}
.spark-center{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:22px;pointer-events:none;opacity:0;transition:opacity .2s}
.spark-center button{pointer-events:auto;width:84px;height:84px;border-radius:50%;border:0;background:rgba(10,8,16,.6);color:#fff;cursor:pointer;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;font:600 11px/1 system-ui,sans-serif;letter-spacing:.3px;backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);transition:transform .15s,background .15s}
.spark-center button:hover{transform:scale(1.07);background:rgba(10,8,16,.8)}
.spark-center svg{width:36px;height:36px}
.spark-center .spark-explore svg{width:30px;height:30px}
.spark-player:hover .spark-center,.spark-player.spark-paused .spark-center{opacity:1}
.spark-player.spark-exploring .spark-center{opacity:0}
.spark-player.spark-exploring .spark-center button{pointer-events:none}
.spark-bar{position:absolute;left:0;right:0;bottom:0;display:flex;gap:10px;align-items:center;padding:10px 12px 8px;background:linear-gradient(transparent,rgba(0,0,0,.7));color:#fff;opacity:0;transition:opacity .2s}
.spark-hint{position:absolute;right:10px;top:10px;padding:5px 9px;border-radius:6px;background:rgba(0,0,0,.55);color:#fff;font-size:12px;opacity:0;transition:opacity .2s;pointer-events:none}
.spark-player:hover .spark-bar,.spark-player.spark-paused .spark-bar,.spark-player:focus-within .spark-bar{opacity:1}
.spark-player.spark-exploring .spark-hint{opacity:1}
.spark-player.spark-locked .spark-bar{opacity:0}
.spark-player.spark-drag .spark-stage{cursor:grab}
.spark-bar button{background:none;border:0;color:#fff;cursor:pointer;width:26px;height:26px;padding:3px;display:flex;opacity:.9}
.spark-bar button:hover{opacity:1}
.spark-bar svg{width:100%;height:100%}
.spark-bar input{accent-color:#ffb347;margin:0}
.spark-bar .spark-seek{flex:1}
.spark-bar .spark-vol{width:70px}
.spark-bar span{font-variant-numeric:tabular-nums;opacity:.85}
.spark-on>:not(.spark-player):not(figcaption){display:none!important}`;

const LAYER_PROPS = ["x", "y", "w", "h", "opacity", "scale", "rotate", "visible", "text", "volume", "fade", "alpha"];
const h = (tag, cls, text) => Object.assign(document.createElement(tag), cls ? { className: cls } : {}, text ? { textContent: text } : {});
const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
const prep = (v, p) => (p === "color" ? toColor(v) : v);
const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement;

export class Player {
  // Options: base (URL that relative asset sources resolve against), ui (false hides the player's own
  // controls, for hosts such as the editor that drive it with play()/pause()/seek()), offline (no live
  // clock: a renderer calls render() for each frame; implies ui: false) and renderScale (offline: scene
  // canvases are drawn at stage size × renderScale instead of the on-screen size).
  constructor(manifest, host, { base, ui = true, offline = false, renderScale } = {}) {
    this.ui = ui && !offline;
    this.offline = offline;
    this.renderScale = renderScale;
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
    if (offline) return;
    const frame = (now) => {
      if (this.dead) return;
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
    // The stylesheet goes where the host lives: the document, or the shadow root of a web component.
    const scope = this.host.getRootNode();
    if (!scope.getElementById?.("spark-css")) (scope instanceof ShadowRoot ? scope : document.head).append(Object.assign(h("style"), { id: "spark-css", textContent: CSS }));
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
        this.base[L.id + ".camera"] = { position: [0, 0, 4], target: [0, 0, 0], fov: 50, ...(L.scene.camera || {}) };
        for (const n of L.scene.nodes || [])
          // (no colour keeps a model's own material colours)
          this.base[`${L.id}.${n.id}`] = { position: [0, 0, 0], rotation: [0, 0, 0], scale: 1, opacity: 1, alpha: 1, ...n, color: n.color ? toColor(n.color) : undefined };
      } else if (L.text != null) {
        node = h("div", "spark-text");
        Object.assign(node.style, L.style || {});
      } else {
        node = this.assets[L.asset]?.el;
        if (!node) continue;
        node.style.objectFit = L.fit || "cover";
        // A layer playing an audio/video asset can fade it: its `volume` scales the asset's.
        if (node.play) (this.mediaLayer ||= {})[L.asset] = L.id;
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
      // Every animatable prop has a default, so a tween always starts from a value (a fade-out of an
      // untouched alpha starts at 1 rather than jumping to 0).
      const s = { x: 0, y: 0, w: W, h: H, opacity: 1, scale: 1, rotate: 0, visible: true, alpha: 1, fade: 1, volume: 1 };
      for (const p of LAYER_PROPS) if (L[p] !== undefined) s[p] = L[p];
      this.base[L.id] = s;
      this.layers.push({ id: L.id, node, wrap, L });
    }

    const button = (icon, label, onclick, cls = "") => {
      const b = h("button", cls);
      b.innerHTML = ICONS[icon];
      b.setAttribute("aria-label", label);
      b.title = label;
      b.addEventListener("click", (e) => (e.stopPropagation(), onclick()));
      return b;
    };
    const setIcon = (b, icon) => b && b.dataset.icon !== icon && ((b.dataset.icon = icon), (b.innerHTML = ICONS[icon]));
    this.setIcon = setIcon;
    const toggle = () => (this.playing ? this.pause() : this.play());

    // Big centre buttons, shown on hover and while paused: play/pause, and Explore for navigable scenes.
    const center = h("div", "spark-center");
    this.bigBtn = button("play", "Play or pause", toggle);
    center.append(this.bigBtn);

    const bar = h("div", "spark-bar");
    this.btn = button("play", "Play or pause (space)", toggle);
    this.range = Object.assign(h("input", "spark-seek"), { type: "range", min: 0, max: 1000, value: 0 });
    this.range.setAttribute("aria-label", "Seek");
    this.range.addEventListener("input", () => this.seek((this.range.value / 1000) * this.duration));
    this.time = h("span");
    bar.append(this.btn, this.range, this.time);

    const c = this.controls;
    if (this.ui) stage.addEventListener("click", () => this.nav?.exploring || toggle());
    if (c.navigate && this.scenes.length) {
      const opts = typeof c.navigate === "object" ? c.navigate : {};
      const hint = h("div", "spark-hint");
      this.nav = new Navigator(root, stage, opts, (nav) => {
        root.classList.toggle("spark-exploring", nav.exploring);
        root.classList.toggle("spark-locked", nav.locked);
        root.classList.toggle("spark-drag", nav.dragLook);
        hint.textContent = `${nav.dragLook ? "Drag" : "Move the mouse"} to look · WASD/arrows move & strafe · Q E turn · R F fly · Shift faster · Esc to leave`;
      });
      this.navScene = this.scenes.find((s) => s.id === opts.layer) || this.scenes[0];
      const explore = button("explore", "Explore the 3-D scene", () => this.nav.enter(), "spark-explore");
      explore.insertAdjacentHTML("beforeend", "<span>Explore</span>");
      center.append(explore);
      this.resetBtn = button("recenter", "Back to the authored camera", () => this.nav.recenter());
      bar.append(this.resetBtn);
      root.classList.add("spark-nav");
      root.append(hint);
    }
    if (c.volume) {
      this.muteBtn = button("volume", "Mute (m)", () => (this.muted = !this.muted));
      this.vol = Object.assign(h("input", "spark-vol"), { type: "range", min: 0, max: 1, step: 0.05, value: 1 });
      this.vol.setAttribute("aria-label", "Volume");
      this.vol.addEventListener("input", () => ((this.volume = +this.vol.value), (this.muted = false)));
      bar.append(this.muteBtn, this.vol);
    }
    if (c.fullscreen) {
      this.fsBtn = button("fullscreen", "Full screen (f)", () => this.fullscreen());
      bar.append(this.fsBtn);
      // Esc leaves the in-page "maximised" fallback, as it does real full screen.
      document.addEventListener("keydown", (e) => e.code === "Escape" && root.classList.contains("spark-maxed") && !this.nav?.exploring && this.fullscreen());
    }
    if (this.ui) root.append(center, bar);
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

  destroy() {
    cancelAnimationFrame(this.raf);
    this.pause();
    this.nav?.exit();
    for (const s of this.scenes) s.gl.dispose();
    this.root.remove();
    this.host.classList.remove("spark-on");
    this.dead = true;
  }

  play() {
    if (this.T >= this.duration) this.T = 0;
    if (this.T === 0) this.cues(-1, 0);
    this.playing = true;
    this.root.classList.remove("spark-paused");
    this.root.focus({ preventScroll: true });
  }

  pause() {
    this.playing = false;
    this.root.classList.add("spark-paused");
    for (const a of Object.values(this.assets)) if (a.el?.pause) a.el.pause();
  }

  seek(t) {
    this.T = Math.max(0, Math.min(this.duration, t));
  }

  // Real full screen where the page may use it; otherwise (e.g. a sandboxed frame without
  // allow="fullscreen") the player maximises to fill the window instead.
  fullscreen() {
    const root = this.root, maxed = (on) => root.classList.toggle("spark-maxed", on);
    if (root.classList.contains("spark-maxed")) return maxed(false);
    if (fsElement() === root) return (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    const req = root.requestFullscreen || root.webkitRequestFullscreen;
    const allowed = document.fullscreenEnabled ?? document.webkitFullscreenEnabled;
    if (!req || allowed === false) return maxed(true);
    try {
      req.call(root)?.catch?.(() => maxed(true));
    } catch {
      maxed(true);
    }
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
    this.state = state; // (the frame renderer reads it)
    for (const { id, node } of this.layers) {
      const s = state[id];
      node.style.display = s.visible === false ? "none" : "";
      node.style.left = s.x + "px";
      node.style.top = s.y + "px";
      node.style.width = s.w + "px";
      node.style.height = s.h + "px";
      node.style.opacity = s.opacity * (s.alpha ?? 1); // alpha: a fade multiplier, separate from opacity keys
      node.style.transform = `rotate(${s.rotate}deg) scale(${s.scale})`;
      if (s.text != null && node.textContent !== String(s.text)) node.textContent = s.text;
    }
    if (this.nav) {
      const key = this.navScene.id + ".camera";
      state[key] = this.nav.camera(state[key], dt);
      this.resetBtn.style.display = this.nav.active ? "" : "none";
    }
    for (const l of this.layers) if (l.wrap && l.sc) this.placeWorld(l, state);
    this.syncMedia(media, state);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    for (const sc of this.scenes) {
      const s = state[sc.id];
      if (s.visible === false || s.opacity * (s.alpha ?? 1) <= 0) continue;
      const k = this.renderScale ?? this.scale * dpr, w = Math.round(s.w * k), hh = Math.round(s.h * k);
      if (sc.canvas.width !== w || sc.canvas.height !== hh) Object.assign(sc.canvas, { width: w, height: hh });
      sc.gl.render(sc.spec, state, sc.id + ".");
    }
    this.range.value = Math.round((this.T / this.duration) * 1000);
    this.time.textContent = `${clock(this.T)} / ${clock(this.duration)}`;
    const pp = this.playing ? "pause" : "play";
    this.setIcon(this.btn, pp);
    this.setIcon(this.bigBtn, pp);
    this.setIcon(this.muteBtn, this.muted || this.volume === 0 ? "muted" : "volume");
    this.setIcon(this.fsBtn, fsElement() === this.root || this.root.classList.contains("spark-maxed") ? "exitFullscreen" : "fullscreen");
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
  syncMedia(media, state) {
    for (const a of Object.values(this.assets)) {
      const start = a.id in media ? media[a.id] : this.started.has(a.id) ? null : a.gif ? 0 : null;
      if (a.gif) {
        a.seek(start == null ? 0 : (this.T - start) * 1000);
        continue;
      }
      const el = a.el;
      if (!el || !el.play) continue;
      // Level = asset volume × layer volume (the clip's level) × layer fade (fade in/out) × the viewer's slider.
      const ls = this.mediaLayer?.[a.id] ? state[this.mediaLayer[a.id]] : null, level = ls ? (ls.volume ?? 1) * (ls.fade ?? 1) : 1;
      el.volume = Math.max(0, Math.min(1, a.volume * level * this.volume));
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
