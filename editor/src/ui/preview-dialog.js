// <se-spark-preview>: the spark as viewers will see it, in a modal that takes up most of the screen: a real
// player with its own controls (play, seek, full screen, volume, Explore), built from the current project.
import { LitElement, html, css } from "lit";
import { Player } from "../../../src/player.js";
import { store } from "../store.js";
import { compile } from "../compile.js";
import * as media from "../media.js";
import { icon } from "../foyer/icons.js";
import { base } from "./styles.js";

class SparkPreview extends LitElement {
  static properties = { _open: { state: true } };
  static styles = [
    base,
    css`
      .back { position: fixed; inset: 0; z-index: 5000; background: rgba(2, 4, 12, .86); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 20px; }
      .bar { display: flex; align-items: center; gap: 10px; color: #fff; width: var(--w); }
      .bar .t { flex: 1; font-weight: 600; font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .bar .k { font-size: 11px; color: var(--color-text-muted); }
      .host { width: var(--w); }
      .host .spark-player { max-width: none !important; }
    `,
  ];

  // from: "start" or "playhead"
  async open(from = "start") {
    if (store.playing) document.querySelector("spark-editor")?.preview?.toggle(); // pause the editor's preview
    this.fit(); // size first: the player measures itself as it's made
    this._open = true;
    await this.updateComplete;
    await media.ensureUrls(store.project.media);
    const host = this.renderRoot.querySelector(".host");
    this.player?.destroy();
    host.textContent = "";
    this.player = new Player(compile(store.project, media.urlFor), host);
    this.player.seek(from === "playhead" ? store.time : 0);
    this.player.play(); // (opening it was a click, so sound may play)
  }

  close() {
    this.player?.destroy();
    this.player = null;
    this._open = false;
  }

  // As big as fits in about 92% of the window, keeping the stage's aspect ratio.
  fit() {
    const [W, H] = store.project.size, maxW = innerWidth * 0.92, maxH = innerHeight * 0.92 - 52;
    this.style.setProperty("--w", `${Math.floor(Math.min(maxW, (maxH * W) / H))}px`);
  }

  connectedCallback() {
    super.connectedCallback();
    addEventListener("resize", (this._onResize = () => this._open && this.fit()));
    // Esc closes (unless the player is using it: leaving Explore or its in-window full screen).
    addEventListener("keydown", (this._onKey = (e) => {
      if (!this._open || e.code !== "Escape" || this.player?.nav?.exploring || this.player?.root.classList.contains("spark-maxed") || document.fullscreenElement) return;
      e.stopPropagation();
      this.close();
    }), true);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    removeEventListener("resize", this._onResize);
    removeEventListener("keydown", this._onKey, true);
  }

  render() {
    if (!this._open) return "";
    const p = store.project;
    return html`<div class="back" role="dialog" aria-label="Preview" @click=${(e) => e.target === e.currentTarget && this.close()}>
      <div class="bar">
        <span class="t">${icon("play", 14)} ${p.title}</span>
        <span class="k">${p.size.join("×")} · ${p.duration}s${p.loop ? " · loops" : ""} · Esc to close</span>
        <button class="btn" @click=${() => this.open("start")} title="Play from the beginning">${icon("backward-step", 13)} From start</button>
        <button class="btn" @click=${() => this.open("playhead")} title="Play from the editor's playhead">${icon("clock", 13)} From playhead</button>
        <button class="btn icon" @click=${() => this.close()} aria-label="Close preview">${icon("x-mark", 16)}</button>
      </div>
      <div class="host"></div>
    </div>`;
  }
}
customElements.define("se-spark-preview", SparkPreview);
