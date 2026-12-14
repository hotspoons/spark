// Offline rendering: draws a spark's frames onto a 2-D canvas at exact times (not the wall clock), and
// mixes its sound with an OfflineAudioContext. Used by the editor's video export; not part of spark.min.js.
//
//   const r = new FrameRenderer(player, { width, height });  // player = new Player(m, host, { offline: true, renderScale })
//   await r.ready();                                          // media decoded, models loaded
//   await r.frame(t);                                         // r.canvas now holds the frame at t seconds
//   const audio = await renderAudio(player, { duration });   // an AudioBuffer of the mix (or null if silent)
//
// The player still lays its layers out as HTML (so computed styles are exact); this mirrors that layout on
// a canvas: box, rotation, scale, opacity × alpha, object-fit, border, radius, filter, shadows, text with
// wrapping and alignment, 3-D scenes, and world-space layers' perspective (warped through a triangle mesh).
import { evaluate } from "./timeline.js";
import { loadBinary } from "./assets.js";

const once = (el, ev) => new Promise((ok) => el.addEventListener(ev, ok, { once: true }));
const px = (v) => parseFloat(v) || 0;

// First shadow of a CSS box-shadow / text-shadow list: { color, x, y, blur }.
function shadow(css) {
  if (!css || css === "none") return null;
  const first = css.split(/,(?![^(]*\))/)[0], color = first.match(/rgba?\([^)]*\)|#[0-9a-f]{3,8}|\b[a-z]+\b(?=\s|$)/i)?.[0];
  const nums = first.replace(/rgba?\([^)]*\)/, "").match(/-?[\d.]+px/g)?.map(px) || [];
  return color ? { color, x: nums[0] || 0, y: nums[1] || 0, blur: nums[2] || 0 } : null;
}

function roundRect(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h);
}

// The rectangle object-fit puts a (sw × sh) source in, inside a (w × h) box at the origin.
function fitRect(fit, sw, sh, w, h) {
  if (!sw || !sh || fit === "fill") return [0, 0, w, h];
  let s = fit === "contain" ? Math.min(w / sw, h / sh) : fit === "none" ? 1 : fit === "scale-down" ? Math.min(1, w / sw, h / sh) : Math.max(w / sw, h / sh);
  return [(w - sw * s) / 2, (h - sh * s) / 2, sw * s, sh * s];
}

// Wrap text into lines that fit `width` (newlines kept, as white-space: pre-line).
function wrap(ctx, text, width) {
  const lines = [];
  for (const para of String(text).split("\n")) {
    const words = para.replace(/\s+/g, " ").trim().split(" ");
    let line = "";
    for (const w of words) {
      const test = line ? line + " " + w : w;
      if (line && ctx.measureText(test).width > width) (lines.push(line), (line = w));
      else line = test;
    }
    lines.push(line);
  }
  return lines;
}

// A CSS matrix3d (column-major) applied to a 2-D point.
function mat3d(css) {
  const m = css.slice(css.indexOf("(") + 1, -1).split(",").map(Number);
  return ([x, y]) => {
    const w = m[3] * x + m[7] * y + m[15];
    return [(m[0] * x + m[4] * y + m[12]) / w, (m[1] * x + m[5] * y + m[13]) / w];
  };
}

// Draw `src` (a canvas) so that its corner points map through `map` (stage coords), via an N×N mesh of
// affine triangles: close to true perspective for world-space layers.
function warp(ctx, src, map, N = 10) {
  const W = src.width, H = src.height;
  const P = (i, j) => map(i / N, j / N);
  const tri = (s0, s1, s2, d0, d1, d2) => {
    ctx.save();
    ctx.beginPath();
    // grow the triangle a hair to hide seams
    const cx = (d0[0] + d1[0] + d2[0]) / 3, cy = (d0[1] + d1[1] + d2[1]) / 3, g = (p) => [p[0] + Math.sign(p[0] - cx) * 0.4, p[1] + Math.sign(p[1] - cy) * 0.4];
    const [a, b, c] = [g(d0), g(d1), g(d2)];
    ctx.moveTo(...a); ctx.lineTo(...b); ctx.lineTo(...c); ctx.closePath(); ctx.clip();
    // The affine map taking the source triangle onto the destination: M = D · S⁻¹ on the edge vectors.
    const sx1 = s1[0] - s0[0], sy1 = s1[1] - s0[1], sx2 = s2[0] - s0[0], sy2 = s2[1] - s0[1], det = sx1 * sy2 - sx2 * sy1;
    if (Math.abs(det) < 1e-9) return ctx.restore();
    const dx1 = d1[0] - d0[0], dy1 = d1[1] - d0[1], dx2 = d2[0] - d0[0], dy2 = d2[1] - d0[1];
    const A = (dx1 * sy2 - dx2 * sy1) / det, C = (dx2 * sx1 - dx1 * sx2) / det;
    const B = (dy1 * sy2 - dy2 * sy1) / det, D = (dy2 * sx1 - dy1 * sx2) / det;
    const E = d0[0] - A * s0[0] - C * s0[1], F = d0[1] - B * s0[0] - D * s0[1];
    ctx.transform(A, B, C, D, E, F);
    ctx.drawImage(src, 0, 0);
    ctx.restore();
  };
  for (let i = 0; i < N; i++)
    for (let j = 0; j < N; j++) {
      const s = (a, b) => [(a / N) * W, (b / N) * H];
      tri(s(i, j), s(i + 1, j), s(i + 1, j + 1), P(i, j), P(i + 1, j), P(i + 1, j + 1));
      tri(s(i, j), s(i + 1, j + 1), s(i, j + 1), P(i, j), P(i + 1, j + 1), P(i, j + 1));
    }
}

// Draws a canvas onto a quad given in homogeneous output-pixel coordinates [X, Y, W] per corner (TL, TR,
// BR, BL), with perspective-correct texturing: exact world-space layers, no seams.
class QuadWarper {
  constructor(width, height) {
    this.canvas = document.createElement("canvas");
    Object.assign(this.canvas, { width, height });
    const gl = (this.gl = this.canvas.getContext("webgl", { premultipliedAlpha: true, alpha: true }));
    if (!gl) return;
    const sh = (type, src) => { const x = gl.createShader(type); gl.shaderSource(x, src); gl.compileShader(x); return x; };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, "attribute vec4 p;attribute vec2 uv;varying vec2 v;void main(){v=uv;gl_Position=p;}"));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, "precision mediump float;varying vec2 v;uniform sampler2D t;void main(){gl_FragColor=texture2D(t,v);}"));
    gl.linkProgram(prog);
    gl.useProgram(prog);
    this.loc = { p: gl.getAttribLocation(prog, "p"), uv: gl.getAttribLocation(prog, "uv") };
    this.buf = gl.createBuffer();
    this.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  }
  draw(src, corners) {
    const gl = this.gl, { width: w, height: h } = this.canvas;
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    const uv = [[0, 0], [1, 0], [1, 1], [0, 1]], v = [];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const [X, Y, W] = corners[i];
      v.push((2 * X) / w - W, W - (2 * Y) / h, 0, W, ...uv[i]);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STREAM_DRAW);
    gl.enableVertexAttribArray(this.loc.p);
    gl.vertexAttribPointer(this.loc.p, 4, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(this.loc.uv);
    gl.vertexAttribPointer(this.loc.uv, 2, gl.FLOAT, false, 24, 16);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    return this.canvas;
  }
}

export class FrameRenderer {
  constructor(player, { width, height } = {}) {
    this.p = player;
    this.width = width || player.W;
    this.height = height || player.H;
    this.k = this.width / player.W; // output pixels per stage pixel
    this.canvas = document.createElement("canvas");
    Object.assign(this.canvas, { width: this.width, height: this.height });
    this.ctx = this.canvas.getContext("2d");
    this.scratch = document.createElement("canvas");
    this.warper = new QuadWarper(this.width, this.height);
  }

  // Wait for everything to be drawable: images decoded, GIFs decoded, models parsed, videos loaded.
  async ready() {
    const waits = [];
    for (const a of Object.values(this.p.assets)) {
      if (a.gif) waits.push(new Promise((ok) => { const t = setInterval(() => (a.gif.frames || a.gif.failed) && (clearInterval(t), ok()), 20); setTimeout(() => (clearInterval(t), ok()), 15000); }));
      else if (a.type === "model") waits.push(a.load().catch(() => {}));
      else if (a.el?.tagName === "IMG") waits.push(a.el.decode().catch(() => {}));
      else if (a.el?.tagName === "VIDEO" && a.el.readyState < 2) waits.push(Promise.race([once(a.el, "loadeddata"), once(a.el, "error"), new Promise((ok) => setTimeout(ok, 15000))]));
    }
    await Promise.all(waits);
    // a render so models (loaded above) get uploaded, their textures decoded, then a frame for the GL
    this.p.render(0);
    for (const s of this.p.scenes) await s.gl.settled?.();
    this.p.render(0);
    await new Promise((ok) => setTimeout(ok, 30));
  }

  // Draw the frame at time t (seconds) into this.canvas.
  async frame(t) {
    const p = this.p;
    p.seek(t);
    p.render(0); // state, DOM layout, media seeks (exact while paused)
    const seeks = Object.values(p.assets).filter((a) => a.el?.tagName === "VIDEO" && a.el.seeking).map((a) => Promise.race([once(a.el, "seeked"), new Promise((ok) => setTimeout(ok, 5000))]));
    if (seeks.length) {
      await Promise.all(seeks);
      p.render(0); // re-render scenes now that video textures hold the right frame
    }
    const { ctx, k } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.filter = "none";
    ctx.fillStyle = p.m.background || "#000";
    ctx.fillRect(0, 0, this.width, this.height);
    ctx.scale(k, k);
    for (const l of p.layers) this.layer(l, p.state[l.id]);
  }

  layer(l, s) {
    if (!s || s.visible === false) return;
    const alpha = (s.opacity ?? 1) * (s.alpha ?? 1);
    if (alpha <= 0.001) return;
    if (l.wrap && l.wrap.style.display === "none") return;
    const { ctx } = this, cs = getComputedStyle(l.node);
    if (l.wrap) return this.worldLayer(l, s, alpha, cs);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(s.x + s.w / 2, s.y + s.h / 2);
    ctx.rotate(((s.rotate || 0) * Math.PI) / 180);
    ctx.scale(s.scale ?? 1, s.scale ?? 1);
    ctx.translate(-s.w / 2, -s.h / 2);
    this.content(ctx, l, s, cs);
    ctx.restore();
  }

  // A world-space layer: draw its content flat, then warp it by its wrapper's perspective transform
  // composed with its own rotation and scale.
  worldLayer(l, s, alpha, cs) {
    const k = this.k, c = this.scratch;
    Object.assign(c, { width: Math.max(1, Math.ceil(s.w * k)), height: Math.max(1, Math.ceil(s.h * k)) });
    const g = c.getContext("2d");
    g.setTransform(k, 0, 0, k, 0, 0);
    g.clearRect(0, 0, s.w, s.h);
    this.content(g, l, s, cs);
    // stage point of the layer's box at (u, v), after its own rotation and scale
    const r = ((s.rotate || 0) * Math.PI) / 180, sc = s.scale ?? 1, cx = s.x + s.w / 2, cy = s.y + s.h / 2;
    const at = (u, v) => {
      const dx = (u - 0.5) * s.w * sc, dy = (v - 0.5) * s.h * sc;
      return [cx + dx * Math.cos(r) - dy * Math.sin(r), cy + dx * Math.sin(r) + dy * Math.cos(r)];
    };
    this.ctx.save();
    this.ctx.globalAlpha = alpha;
    this.ctx.setTransform(1, 0, 0, 1, 0, 0); // output pixels
    if (this.warper.gl) {
      const m = l.wrap.style.transform.slice(l.wrap.style.transform.indexOf("(") + 1, -1).split(",").map(Number);
      const hom = ([x, y]) => [(m[0] * x + m[4] * y + m[12]) * k, (m[1] * x + m[5] * y + m[13]) * k, m[3] * x + m[7] * y + m[15]];
      this.ctx.drawImage(this.warper.draw(c, [at(0, 0), at(1, 0), at(1, 1), at(0, 1)].map(hom)), 0, 0);
    } else {
      const H = mat3d(l.wrap.style.transform);
      warp(this.ctx, c, (u, v) => H(at(u, v)).map((q) => q * k));
    }
    this.ctx.restore();
  }

  // The layer's own content in its box (0, 0, w, h).
  content(ctx, l, s, cs) {
    const node = l.node, w = s.w, h = s.h, radius = px(cs.borderTopLeftRadius), bw = px(cs.borderTopWidth);
    const sh = shadow(cs.boxShadow);
    if (cs.filter && cs.filter !== "none") ctx.filter = cs.filter;
    const bg = cs.backgroundColor;
    if (sh || (bg && bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent")) {
      ctx.save();
      if (sh) Object.assign(ctx, { shadowColor: sh.color, shadowOffsetX: sh.x, shadowOffsetY: sh.y, shadowBlur: sh.blur });
      ctx.fillStyle = bg && bg !== "rgba(0, 0, 0, 0)" ? bg : "rgba(0,0,0,0.001)";
      roundRect(ctx, 0, 0, w, h, radius);
      ctx.fill();
      ctx.restore();
    }
    const scene = this.p.scenes.find((x) => x.canvas === node);
    if (scene) ctx.drawImage(scene.canvas, 0, 0, w, h);
    else if (node.tagName === "IMG" || node.tagName === "CANVAS" || node.tagName === "VIDEO") {
      const sw = node.naturalWidth || node.videoWidth || node.width, shh = node.naturalHeight || node.videoHeight || node.height;
      if (sw && shh && (node.tagName !== "VIDEO" || node.readyState >= 2)) {
        ctx.save();
        roundRect(ctx, bw, bw, w - 2 * bw, h - 2 * bw, Math.max(0, radius - bw));
        ctx.clip();
        const [x, y, dw, dh] = fitRect(cs.objectFit, sw, shh, w - 2 * bw, h - 2 * bw);
        ctx.imageSmoothingEnabled = cs.imageRendering !== "pixelated";
        ctx.drawImage(node, bw + x, bw + y, dw, dh);
        ctx.restore();
      }
    } else if (node.tagName !== "AUDIO") this.text(ctx, node, s, cs);
    if (bw > 0 && cs.borderTopStyle !== "none") {
      ctx.save();
      ctx.filter = "none";
      ctx.strokeStyle = cs.borderTopColor;
      ctx.lineWidth = bw;
      roundRect(ctx, bw / 2, bw / 2, w - bw, h - bw, Math.max(0, radius - bw / 2));
      ctx.stroke();
      ctx.restore();
    }
    ctx.filter = "none";
  }

  text(ctx, node, s, cs) {
    const text = s.text ?? node.textContent;
    if (!text) return;
    const size = px(cs.fontSize), lh = cs.lineHeight === "normal" ? size * 1.2 : px(cs.lineHeight);
    const pl = px(cs.paddingLeft), pr = px(cs.paddingRight), pt = px(cs.paddingTop), pb = px(cs.paddingBottom);
    ctx.save();
    ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${size}px ${cs.fontFamily}`;
    if ("letterSpacing" in ctx && cs.letterSpacing !== "normal") ctx.letterSpacing = cs.letterSpacing;
    ctx.fillStyle = cs.color;
    ctx.textBaseline = "middle";
    const ts = shadow(cs.textShadow);
    if (ts) Object.assign(ctx, { shadowColor: ts.color, shadowOffsetX: ts.x, shadowOffsetY: ts.y, shadowBlur: ts.blur });
    const inner = s.w - pl - pr, lines = wrap(ctx, text, inner), blockH = lines.length * lh;
    const jc = cs.justifyContent, ta = cs.textAlign;
    // a flex box with one text run: justify-content places the block, text-align places lines inside it
    const blockW = Math.min(inner, Math.max(...lines.map((x) => ctx.measureText(x).width)));
    const bx = pl + (jc === "flex-start" || jc === "start" || jc === "left" ? 0 : jc === "flex-end" || jc === "end" || jc === "right" ? inner - blockW : (inner - blockW) / 2);
    const ai = cs.alignItems, avail = s.h - pt - pb;
    const by = pt + (ai === "flex-start" || ai === "start" ? 0 : ai === "flex-end" || ai === "end" ? avail - blockH : (avail - blockH) / 2);
    lines.forEach((line, i) => {
      const lw = ctx.measureText(line).width;
      const x = ta === "left" || ta === "start" ? bx : ta === "right" || ta === "end" ? bx + blockW - lw : bx + (blockW - lw) / 2;
      ctx.fillText(line, x, by + lh * i + lh / 2);
    });
    ctx.restore();
  }
}

// Mix every audio/video asset's sound as the timeline plays it: play/stop windows (with in-points and
// loops), and level = asset volume × layer volume × layer fade, sampled every 10 ms. Returns an AudioBuffer,
// or null if nothing in the spark makes sound.
export async function renderAudio(player, { duration = player.duration, sampleRate = 48000, onProgress } = {}) {
  const sources = Object.values(player.assets).filter((a) => a.el?.play && !a.muted && player.started.has(a.id));
  if (!sources.length) return null;
  const ctx = new OfflineAudioContext(2, Math.max(1, Math.ceil(duration * sampleRate)), sampleRate);
  const events = player.events, base = player.base;
  const decoder = new OfflineAudioContext(1, 1, sampleRate);
  let made = 0;
  for (const a of sources) {
    let buf;
    try {
      buf = await decoder.decodeAudioData(await loadBinary(a.src));
    } catch {
      continue; // a video without a soundtrack
    }
    // Play windows: each play event until the next play/stop of the same asset (or the end).
    const mine = events.filter((e) => e.target === a.id && (e.do === "play" || e.do === "stop"));
    const layer = player.mediaLayer?.[a.id];
    mine.forEach((e, i) => {
      if (e.do !== "play" || e.at >= duration) return;
      const t0 = e.at, t1 = Math.min(duration, mine[i + 1]?.at ?? duration), from = +e.from || 0;
      if (t1 <= t0 || (!a.loop && from >= buf.duration)) return;
      const src = ctx.createBufferSource(), gain = ctx.createGain();
      src.buffer = buf;
      src.loop = !!a.loop;
      const steps = Math.max(2, Math.ceil((t1 - t0) * 100)), curve = new Float32Array(steps);
      for (let n = 0; n < steps; n++) {
        const st = layer ? evaluate(base, events, t0 + ((t1 - t0) * n) / (steps - 1)).state[layer] : null;
        curve[n] = Math.max(0, Math.min(1, a.volume * (st ? (st.volume ?? 1) * (st.fade ?? 1) : 1)));
      }
      gain.gain.setValueCurveAtTime(curve, t0, Math.max(0.01, t1 - t0));
      src.connect(gain).connect(ctx.destination);
      src.start(t0, a.loop ? from % buf.duration : from);
      src.stop(t1);
      made++;
    });
    onProgress?.(made);
  }
  return made ? ctx.startRendering() : null;
}
