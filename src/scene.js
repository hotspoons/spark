// A deliberately small WebGL renderer: one camera, one directional light, nodes that are
// primitives or GLB models, optionally textured with an image, animated GIF or video asset.
import { mul, perspective, lookAt, trs } from "./math.js";
import { primitives } from "./meshes.js";

const VS = `attribute vec3 p;attribute vec3 n;attribute vec2 uv;uniform mat4 mvp,model;varying vec3 vn;varying vec2 vuv;
void main(){vn=mat3(model[0].xyz,model[1].xyz,model[2].xyz)*n;vuv=uv;gl_Position=mvp*vec4(p,1.);}`;
const FS = `precision mediump float;varying vec3 vn;varying vec2 vuv;uniform vec4 color;uniform sampler2D tex;
uniform float useTex,unlit;uniform vec3 L;
void main(){vec4 c=color;if(useTex>.5)c*=texture2D(tex,vuv);
float d=unlit>.5?1.:.4+.6*max(dot(normalize(vn),normalize(L)),0.);gl_FragColor=vec4(c.rgb*d,c.a);}`;

export class Scene {
  constructor(canvas, assets) {
    const gl = (this.gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: false, antialias: true }));
    if (!gl) throw new Error("WebGL unavailable");
    this.canvas = canvas;
    this.assets = assets;
    this.meshes = new Map(); // mesh name -> [{ vbo, count, color }] (or null while a model loads)
    this.textures = new Map(); // asset id -> { tex, uploaded }
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const prog = (this.prog = gl.createProgram());
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    this.loc = {};
    for (const a of ["p", "n", "uv"]) this.loc[a] = gl.getAttribLocation(prog, a);
    for (const u of ["mvp", "model", "color", "tex", "useTex", "unlit", "L"]) this.loc[u] = gl.getUniformLocation(prog, u);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  }

  // Free the GL context now rather than whenever the browser gets round to it (hosts like the editor
  // rebuild players often, and browsers cap live contexts).
  dispose() {
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }

  upload(parts) {
    const gl = this.gl;
    return parts.map(({ data, color, texture }) => {
      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      const part = { vbo, count: data.length / 8, color };
      if (texture) this.modelTexture(texture).then((t) => (part.tex = t), (e) => console.warn("spark: model texture", e.message));
      return part;
    });
  }

  // A GLB's own texture: decoded once per image, resized to a power of two (glTF textures repeat, which
  // WebGL 1 only does for power-of-two sizes) and mipmapped.
  modelTexture({ key, mime, bytes }) {
    this.modelTextures ||= new Map();
    if (this.modelTextures.has(key)) return this.modelTextures.get(key);
    const gl = this.gl;
    const p = createImageBitmap(new Blob([bytes], { type: mime })).then((img) => {
      const pot = (n) => Math.min(2048, 2 ** Math.round(Math.log2(Math.max(1, n))));
      let src = img;
      if (img.width !== pot(img.width) || img.height !== pot(img.height)) {
        src = Object.assign(document.createElement("canvas"), { width: pot(img.width), height: pot(img.height) });
        src.getContext("2d").drawImage(img, 0, 0, src.width, src.height);
      }
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
      gl.generateMipmap(gl.TEXTURE_2D);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.REPEAT]])
        gl.texParameteri(gl.TEXTURE_2D, k, v);
      return tex;
    });
    this.modelTextures.set(key, p);
    (this.pending ||= []).push(p.catch(() => {}));
    return p;
  }

  // Resolves once every model and model texture asked for so far has loaded (for offline rendering).
  async settled() {
    for (let n = 0; n < 3; n++) await Promise.all([...(this.pending || []), ...(this.loadingModels || [])]);
  }

  mesh(name) {
    if (this.meshes.has(name)) return this.meshes.get(name);
    let m = null;
    if (primitives[name]) m = this.upload(primitives[name]());
    else {
      const a = this.assets[name];
      if (a?.type !== "model") console.warn(`spark: no mesh or model asset named "${name}"`);
      else {
        const loaded = a.load().then((parts) => this.meshes.set(name, this.upload(parts)), (e) => console.warn("spark: model", name, e));
        (this.loadingModels ||= []).push(loaded);
      }
    }
    this.meshes.set(name, m);
    return m;
  }

  texture(id) {
    const gl = this.gl, a = this.assets[id];
    if (!a?.el) return null;
    let t = this.textures.get(id);
    if (!t) {
      t = { tex: gl.createTexture(), uploaded: false };
      gl.bindTexture(gl.TEXTURE_2D, t.tex);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]])
        gl.texParameteri(gl.TEXTURE_2D, k, v);
      this.textures.set(id, t);
    }
    const el = a.el, tag = el.tagName;
    const ready = tag === "VIDEO" ? el.readyState >= 2 : tag === "CANVAS" ? a.gif?.version > 0 : el.complete && el.naturalWidth > 0;
    // Videos upload every frame, GIF canvases when their frame changes, still images once.
    if (ready && (!t.uploaded || tag === "VIDEO" || (a.gif && t.version !== a.gif.version))) {
      gl.bindTexture(gl.TEXTURE_2D, t.tex);
      try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, el); t.uploaded = true; } catch (e) { /* tainted or not decodable yet */ }
      t.version = a.gif?.version;
    }
    return t.uploaded ? t.tex : null;
  }

  render(spec, state, prefix) {
    const gl = this.gl, c = this.canvas, L = this.loc;
    gl.viewport(0, 0, c.width, c.height);
    const bg = spec.background ? toColor(spec.background) : [0, 0, 0, 0];
    gl.clearColor(bg[0], bg[1], bg[2], bg[3]);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const cam = state[prefix + "camera"] || {};
    const view = mul(perspective(cam.fov || 50, c.width / c.height, 0.05, 200), lookAt(cam.position || [0, 0, 4], cam.target || [0, 0, 0]));
    gl.useProgram(this.prog);
    gl.uniform3fv(L.L, spec.light || [0.4, 0.8, 1]);
    gl.uniform1i(L.tex, 0);
    for (const node of spec.nodes || []) {
      const s = state[prefix + node.id];
      if (!s || s.visible === false) continue;
      const parts = this.mesh(s.mesh || "box");
      if (!parts) continue;
      const model = trs(s.position, s.rotation, s.scale);
      gl.uniformMatrix4fv(L.mvp, false, mul(view, model));
      gl.uniformMatrix4fv(L.model, false, model);
      const map = s.map ? this.texture(s.map) : null; // a node's map overrides the model's own textures
      gl.uniform1f(L.unlit, s.unlit ? 1 : 0);
      // A node's own color replaces the model's material colors; opacity fades either.
      const own = s.color ? toColor(s.color) : null, op = (s.opacity ?? 1) * (s.alpha ?? 1);
      for (const p of parts) {
        const tex = map || p.tex || null;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.uniform1f(L.useTex, tex ? 1 : 0);
        const c = own || p.color;
        gl.uniform4f(L.color, c[0], c[1], c[2], c[3] * op);
        gl.bindBuffer(gl.ARRAY_BUFFER, p.vbo);
        [["p", 3, 0], ["n", 3, 12], ["uv", 2, 24]].forEach(([a, size, off]) => {
          if (L[a] < 0) return;
          gl.enableVertexAttribArray(L[a]);
          gl.vertexAttribPointer(L[a], size, gl.FLOAT, false, 32, off);
        });
        gl.drawArrays(gl.TRIANGLES, 0, p.count);
      }
    }
  }
}

export function toColor(c) {
  if (Array.isArray(c)) return c.length === 3 ? [...c, 1] : c;
  const h = String(c).replace("#", "");
  const n = parseInt(h.length === 3 ? h.replace(/./g, "$&$&") : h.slice(0, 6), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1];
}
