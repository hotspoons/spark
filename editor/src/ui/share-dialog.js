// <se-share>: Export → Share link. A link that carries the whole spark (opens in the Spark viewer), or, for
// sparks too big for a link, a bundle to host yourself plus the viewer link that loads it by URL.
import { LitElement, html, css } from "lit";
import * as act from "../actions.js";
import { icon } from "../foyer/icons.js";
import { toast } from "../foyer/toast.js";
import { base } from "./styles.js";

const LIMIT = 1_900_000; // Chrome's URL limit is about 2 MB; some browsers and most chat apps allow far less
const kb = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

class ShareDialog extends LitElement {
  static properties = { _open: { state: true }, _link: { state: true }, _hosted: { state: true }, _busy: { state: true } };
  static styles = [
    base,
    css`
      .back { position: fixed; inset: 0; z-index: 5000; background: rgba(2, 6, 23, .55); display: grid; place-items: center; }
      .box { width: min(600px, 94vw); background: var(--color-surface-elevated); border: 1px solid var(--color-border); border-radius: var(--radius-lg); box-shadow: var(--shadow-panel); }
      .head { display: flex; align-items: center; gap: 8px; padding: 14px 16px; border-bottom: 1px solid var(--color-border); font-weight: 600; font-size: 15px; }
      .head .grow { flex: 1; }
      section { padding: 14px 16px; display: flex; flex-direction: column; gap: 8px; border-bottom: 1px solid color-mix(in oklab, var(--color-border) 50%, transparent); }
      h4 { margin: 0; font-size: 12px; }
      .note { font-size: 12px; color: var(--color-text-muted); line-height: 1.45; }
      .warn { color: var(--color-warning); }
      .row { display: flex; gap: 6px; }
      .row input { flex: 1; font-family: var(--font-mono); font-size: 11px; }
    `,
  ];

  async open() {
    this._open = true;
    this._link = null;
    this._hosted = "";
    this._busy = true;
    try {
      this._link = await act.shareLink();
    } finally {
      this._busy = false;
    }
  }

  async copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast("Link copied");
    } catch {
      const i = this.renderRoot.querySelector("input.link");
      i?.select();
      toast("Copy the selected link (Ctrl/⌘+C)", { tone: "warn" });
    }
  }

  render() {
    if (!this._open) return "";
    const l = this._link, tooBig = l && l.url.length > LIMIT, hostedLink = this._hosted ? `${act.viewerBase()}?url=${encodeURIComponent(this._hosted.trim())}` : "";
    return html`<div class="back" @click=${(e) => e.target === e.currentTarget && (this._open = false)}>
      <div class="box" role="dialog" aria-label="Share link">
        <div class="head">${icon("paper-airplane", 18)} Share <span class="grow"></span>
          <button class="btn icon ghost" @click=${() => (this._open = false)} aria-label="Close">${icon("x-mark", 16)}</button></div>
        <section>
          <h4>A link that carries the whole spark</h4>
          ${this._busy ? html`<div class="note">Packing the spark…</div>` : tooBig
            ? html`<div class="note warn">This spark is ${kb(l.url.length)} as a link, more than a browser will take. Host the bundle instead (below).</div>`
            : html`<div class="row"><input class="link" readonly .value=${l.url} @focus=${(e) => e.target.select()}>
                <button class="btn primary" @click=${() => this.copy(l.url)}>${icon("clipboard", 13)} Copy</button>
                <a class="btn" href=${l.url} target="_blank" rel="noopener">${icon("arrow-top-right-on-square", 13)} Open</a></div>
              <div class="note">${kb(l.url.length)} link: the manifest and all ${l.zipBytes ? "its media" : "media"}, compressed, open in the Spark viewer. No server needed.
                ${l.url.length > 64_000 ? html`<span class="warn">Long links work in browsers, but chat apps and email may cut them off, so hosting the bundle is safer for sharing.</span>` : ""}</div>`}
        </section>
        <section>
          <h4>Or host it yourself</h4>
          <div class="note">Download the spark bundle (a zip of <code>spark.json</code> and its media), put it on any web host that allows cross-origin requests (GitHub Pages, a CDN, S3…), then paste its address here for a viewer link.</div>
          <div class="row"><button class="btn" @click=${() => act.exportBundle()}>${icon("arrow-down-tray", 13)} Download bundle (.zip)</button></div>
          <div class="row"><input placeholder="https://example.com/my-spark.zip" .value=${this._hosted} @input=${(e) => (this._hosted = e.target.value)}></div>
          ${hostedLink ? html`<div class="row"><input class="link" readonly .value=${hostedLink}>
            <button class="btn" @click=${() => this.copy(hostedLink)}>${icon("clipboard", 13)} Copy</button></div>` : ""}
          <div class="note">On a page of your own, <code>&lt;figure data-spark="https://…/my-spark.zip"&gt;</code> plays it too (with spark.min.js).</div>
        </section>
      </div>
    </div>`;
  }
}
customElements.define("se-share", ShareDialog);
