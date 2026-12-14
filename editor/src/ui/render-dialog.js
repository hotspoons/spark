// <se-render>: Export → Video / sound. Pick resolution, frame rate, quality, format (or sound only, as WAV) and
// sound; renders offline with a progress bar (frame count, time left) and Cancel. The file downloads and/or
// goes into the shared media library (and this project's media).
import { LitElement, html, css } from "lit";
import { store } from "../store.js";
import * as act from "../actions.js";
import { icon } from "../foyer/icons.js";
import { toast } from "../foyer/toast.js";
import { renderVideo, renderFrames, renderSound, capabilities, outputSize, Cancelled } from "../render-video.js";
import { base } from "./styles.js";

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const RESOLUTIONS = [["stage", "Stage size"], ["half", "Half size"], ["720p", "720p"], ["1080p", "1080p"], ["1440p", "1440p"], ["2160p", "4K (2160p)"], ["double", "Double size"]];

class RenderDialog extends LitElement {
  static properties = { _open: { state: true }, _opts: { state: true }, _caps: { state: true }, _job: { state: true } };
  static styles = [
    base,
    css`
      .back { position: fixed; inset: 0; z-index: 5000; background: rgba(2, 6, 23, .55); display: grid; place-items: center; }
      .box { width: min(520px, 94vw); background: var(--color-surface-elevated); border: 1px solid var(--color-border); border-radius: var(--radius-lg); box-shadow: var(--shadow-panel); }
      .head { display: flex; align-items: center; gap: 8px; padding: 14px 16px; border-bottom: 1px solid var(--color-border); font-weight: 600; font-size: 15px; }
      .head .grow { flex: 1; }
      .body { padding: 14px 16px; display: flex; flex-direction: column; gap: 10px; }
      .f { display: grid; grid-template-columns: 110px 1fr; align-items: center; gap: 10px; }
      .f > label { color: var(--color-text-muted); font-size: 12px; }
      select { width: 100%; }
      .note { font-size: 11px; color: var(--color-text-muted); line-height: 1.45; }
      .warn { color: var(--color-warning); }
      .foot { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 16px; border-top: 1px solid var(--color-border); }
      .bar { height: 8px; border-radius: 999px; background: var(--color-surface); border: 1px solid var(--color-border); overflow: hidden; }
      .bar i { display: block; height: 100%; background: linear-gradient(90deg, var(--color-accent), var(--color-accent-2)); transition: width .15s; }
      .stat { display: flex; justify-content: space-between; font-size: 12px; color: var(--color-text-muted); font-variant-numeric: tabular-nums; }
      .done { padding: 10px 12px; border-radius: var(--radius-md); background: color-mix(in oklab, var(--color-success) 14%, transparent); border: 1px solid color-mix(in oklab, var(--color-success) 50%, transparent); font-size: 12px; }
    `,
  ];

  constructor() {
    super();
    this._opts = { resolution: "stage", fps: 30, quality: "high", format: "mp4", audio: true, download: true, library: false, toProject: false };
  }

  // open("sound") starts on sound only (WAV); open() or open("video") on a video format. { segment: true }
  // renders just the marked segment (the Range list offers it whenever one is marked).
  // { library: true } sends it to the shared media library instead of downloading.
  async open(kind = "video", { segment = false, library = false } = {}) {
    const f = this._opts.format;
    this._opts = { ...this._opts, format: kind === "sound" ? "wav" : f === "wav" ? "mp4" : f, segment: segment && !!store.range };
    Object.assign(this._opts, library ? { library: true, download: false } : { library: false, download: true, toProject: false });
    this._open = true;
    this._job = null;
    this.refreshCaps();
  }

  async refreshCaps() {
    const [w, h] = outputSize(store.project, this._opts.resolution);
    this._caps = await capabilities(w, h);
    if (this._opts.format !== "wav" && !this._caps[this._opts.format].video) {
      const other = this._opts.format === "mp4" ? "webm" : "mp4";
      if (this._caps[other].video) this._opts = { ...this._opts, format: other };
    }
  }

  set(k, v) {
    this._opts = { ...this._opts, [k]: v };
    if (k === "resolution" || k === "format") this.refreshCaps();
  }

  async start(frames = false) {
    const ctl = new AbortController(), t0 = performance.now();
    this._job = { stage: "Starting", frame: 0, total: 1, ctl, t0 };
    const job = (patch) => (this._job = { ...this._job, ...patch });
    try {
      const seg = this._opts.segment && store.range, o = { ...this._opts, range: seg ? { start: seg.start, end: seg.end } : null };
      const fn = frames ? renderFrames : o.format === "wav" ? renderSound : renderVideo;
      const r = await fn(store.project, o, { signal: ctl.signal, onStage: (stage) => job({ stage }), onProgress: (frame, total) => job({ frame, total }) });
      const stem = (store.project.title || "spark").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "spark";
      const name = `${stem}${seg ? `-${+seg.start.toFixed(2)}s-${+seg.end.toFixed(2)}s` : ""}.${r.ext}`;
      const url = URL.createObjectURL(r.blob), toLibrary = o.library && !frames, where = [];
      if (o.download || !toLibrary) (Object.assign(document.createElement("a"), { href: url, download: name }).click(), where.push("downloaded"));
      if (toLibrary) {
        job({ stage: "Adding to the shared library" });
        r.media = await act.addToLibrary(r.blob, name, { toProject: o.toProject });
        where.push(o.toProject ? "added to the shared library and this project" : "added to the shared library");
      }
      job({ done: { name, url, size: r.blob.size, secs: (performance.now() - t0) / 1000, info: r, where: where.join(", ") } });
      window.dispatchEvent(new CustomEvent("spark:rendered", { detail: r })); // (for tests and integrations)
      toast(`Rendered ${name}: ${where.join(", ")}`);
    } catch (e) {
      if (e instanceof Cancelled) (this._job = null), toast("Render cancelled");
      else job({ error: e.message || String(e) });
    }
  }

  progress() {
    const j = this._job;
    if (j.done) {
      const d = j.done, i = d.info;
      return html`<div class="done">${icon("check-circle", 14)} <b>${d.name}</b> · ${(d.size / 1048576).toFixed(1)} MB ·
        ${i.audioOnly ? `${i.seconds.toFixed(1)}s · ${i.channels === 2 ? "stereo" : `${i.channels} ch`} · ${i.sampleRate / 1000} kHz` : `${i.width}×${i.height} · ${i.fps} fps · ${i.frames} frames`}
        ${i.videoCodec ? html` · ${i.videoCodec}${i.audioCodec ? ` + ${i.audioCodec}` : ", no sound"}` : ""} · rendered in ${clock(d.secs)} · ${d.where}
        <div style="margin-top:6px"><a href=${d.url} download=${d.name} style="color:var(--color-accent-3)">Download again</a></div></div>`;
    }
    if (j.error) return html`<div class="note warn">${icon("exclamation-triangle", 13)} ${j.error}</div>`;
    const el = (performance.now() - j.t0) / 1000, left = j.frame ? (el / j.frame) * (j.total - j.frame) : 0;
    return html`<div class="stat"><span>${j.stage}…</span><span>frame ${j.frame} / ${j.total}</span></div>
      <div class="bar"><i style="width:${(j.frame / j.total) * 100}%"></i></div>
      <div class="stat"><span>${clock(el)} elapsed</span><span>${j.frame ? `about ${clock(left)} left` : ""}</span></div>`;
  }

  render() {
    if (!this._open) return "";
    const o = this._opts, caps = this._caps, p = store.project, [w, h] = outputSize(p, o.resolution);
    const seg = o.segment && store.range, len = +(seg ? seg.end - seg.start : p.duration).toFixed(3);
    const busy = this._job && !this._job.done && !this._job.error, cur = caps?.[o.format];
    const sound = o.format === "wav", noEncoder = !sound && caps && !caps.mp4.video && !caps.webm.video;
    const close = () => (busy ? this._job.ctl.abort() : (this._open = false));
    return html`<div class="back" @click=${(e) => e.target === e.currentTarget && !busy && close()}>
      <div class="box" role="dialog" aria-label="Render video">
        <div class="head">${icon(sound ? "musical-note" : "computer-desktop", 18)} ${sound ? "Render sound" : "Render video"} <span class="grow"></span>
          <button class="btn icon ghost" ?disabled=${busy} @click=${close} aria-label="Close">${icon("x-mark", 16)}</button></div>
        <div class="body">
          ${store.range ? html`<div class="f"><label>Range</label><select name="range" ?disabled=${busy} @change=${(e) => this.set("segment", e.target.value === "segment")}>
            <option value="all" ?selected=${!seg}>The whole spark · 0–${p.duration}s</option>
            <option value="segment" ?selected=${!!seg}>The marked segment · ${store.range.start.toFixed(2)}–${store.range.end.toFixed(2)}s</option></select></div>` : ""}
          ${sound ? "" : html`<div class="f"><label>Resolution</label><select ?disabled=${busy} @change=${(e) => this.set("resolution", e.target.value)}>
            ${RESOLUTIONS.map(([v, l]) => html`<option value=${v} ?selected=${o.resolution === v}>${l} · ${outputSize(p, v).join("×")}</option>`)}</select></div>
          <div class="f"><label>Frame rate</label><select ?disabled=${busy} @change=${(e) => this.set("fps", +e.target.value)}>
            ${[24, 25, 30, 50, 60].map((f) => html`<option value=${f} ?selected=${o.fps === f}>${f} fps</option>`)}</select></div>
          <div class="f"><label>Quality</label><select ?disabled=${busy} @change=${(e) => this.set("quality", e.target.value)}>
            ${[["low", "Low (small file)"], ["medium", "Medium"], ["high", "High"], ["best", "Best (large file)"]].map(([v, l]) => html`<option value=${v} ?selected=${o.quality === v}>${l}</option>`)}</select></div>`}
          <div class="f"><label>Format</label><select name="format" ?disabled=${busy} @change=${(e) => this.set("format", e.target.value)}>
            <option value="mp4" ?selected=${o.format === "mp4"} ?disabled=${caps && !caps.mp4.video}>MP4${caps?.mp4.video ? ` (${caps.mp4.video}${caps.mp4.audio ? " + " + caps.mp4.audio : ""})` : caps ? " (not available)" : ""}</option>
            <option value="webm" ?selected=${o.format === "webm"} ?disabled=${caps && !caps.webm.video}>WebM${caps?.webm.video ? ` (${caps.webm.video}${caps.webm.audio ? " + " + caps.webm.audio : ""})` : caps ? " (not available)" : ""}</option>
            <option value="wav" ?selected=${sound}>Sound only (WAV)</option>
          </select></div>
          ${sound ? "" : html`<div class="f"><label>Sound</label><label class="check" style="display:flex;gap:6px;align-items:center;font-size:12px">
            <input type="checkbox" .checked=${o.audio} ?disabled=${busy || (cur && !cur.audio)} @change=${(e) => this.set("audio", e.target.checked)}> Include the mixed sound${cur && !cur.audio ? " (no audio encoder here)" : ""}</label></div>`}
          <div class="f"><label>Send to</label><div style="display:flex;flex-direction:column;gap:4px;font-size:12px">
            <label class="check" style="display:flex;gap:6px;align-items:center"><input type="checkbox" name="download" .checked=${o.download} ?disabled=${busy} @change=${(e) => this.set("download", e.target.checked)}> Download the file</label>
            <label class="check" style="display:flex;gap:6px;align-items:center" title="Media in the shared library can be used in every project"><input type="checkbox" name="library" .checked=${o.library} ?disabled=${busy} @change=${(e) => this.set("library", e.target.checked)}> Add to the shared media library</label>
            <label class="check" style="display:flex;gap:6px;align-items:center;padding-left:20px;${o.library ? "" : "opacity:.5"}"><input type="checkbox" name="toProject" .checked=${o.toProject} ?disabled=${busy || !o.library} @change=${(e) => this.set("toProject", e.target.checked)}> and to this project's media</label>
          </div></div>
          <div class="note">${sound
            ? `The ${len}s mix of every sound in the ${seg ? "segment" : "spark"} (levels, fades and mutes applied), as 48 kHz stereo WAV.`
            : `${len}s at ${o.fps} fps is ${Math.round(len * o.fps)} frames, rendered one by one at exact times. Playback hiccups can't affect the file, and it can take longer or shorter than real time.`}</div>
          ${noEncoder ? html`<div class="note warn">This browser can't encode video (no WebCodecs encoder). You can still export every frame as PNG plus the sound as WAV in a zip, with the ffmpeg command to join them.</div>` : ""}
          ${this._job ? this.progress() : ""}
        </div>
        <div class="foot">
          ${busy ? html`<button class="btn danger" @click=${() => this._job.ctl.abort()}>Cancel</button>`
            : html`${sound ? "" : html`<button class="btn" @click=${() => this.start(true)} title="PNG frames + WAV, for ffmpeg or an editor (always downloads)">${icon("arrow-down-tray", 13)} Frames (zip)</button>`}
              <button class="btn primary" ?disabled=${(!sound && !caps) || noEncoder || (!o.download && !o.library)} @click=${() => this.start(false)}>${icon("play", 13)} ${sound ? "Render sound" : `Render ${w}×${h}`}</button>`}
        </div>
      </div>
    </div>`;
  }
}
customElements.define("se-render", RenderDialog);
