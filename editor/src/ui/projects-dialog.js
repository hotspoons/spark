// <se-projects>: the projects saved in this browser: open, delete, or start a new one.
import { LitElement, html, css } from "lit";
import * as act from "../actions.js";
import { store } from "../store.js";
import { icon } from "../foyer/icons.js";
import { confirmAction } from "./dialogs.js";
import { base } from "./styles.js";

class ProjectsDialog extends LitElement {
  static properties = { _open: { state: true }, _list: { state: true } };
  static styles = [
    base,
    css`
      .back { position: fixed; inset: 0; z-index: 5000; background: rgba(2, 6, 23, .55); display: grid; place-items: center; }
      .box { width: min(560px, 94vw); max-height: 78vh; display: flex; flex-direction: column; background: var(--color-surface-elevated); border: 1px solid var(--color-border); border-radius: var(--radius-lg); box-shadow: var(--shadow-panel); }
      .head { display: flex; align-items: center; gap: 8px; padding: 14px 16px; border-bottom: 1px solid var(--color-border); font-weight: 600; font-size: 15px; }
      .head .grow { flex: 1; }
      .list { overflow: auto; padding: 8px; }
      .row { display: flex; align-items: center; gap: 10px; padding: 9px 10px; border-radius: var(--radius-md); cursor: pointer; }
      .row:hover { background: color-mix(in oklab, var(--color-accent) 16%, transparent); }
      .row.current { box-shadow: inset 3px 0 0 var(--color-accent); }
      .row .t { flex: 1; min-width: 0; }
      .row .name { font-weight: 600; }
      .row .sub { font-size: 11px; color: var(--color-text-muted); }
      .empty { padding: 30px; text-align: center; color: var(--color-text-muted); }
    `,
  ];

  async open() {
    this._list = await act.listProjects();
    this._open = true;
  }

  async remove(e, p) {
    e.stopPropagation();
    if (!(await confirmAction({ title: `Delete “${p.title}”?`, message: "The project (its tab closes if it's open) and any media only it uses are removed from this browser. Media in the shared library stays. This can't be undone.", confirmLabel: "Delete", tone: "danger" }))) return;
    await act.deleteProject(p.id);
    this._list = await act.listProjects();
  }

  render() {
    if (!this._open) return "";
    const close = () => (this._open = false);
    return html`<div class="back" @click=${(e) => e.target === e.currentTarget && close()} @keydown=${(e) => e.key === "Escape" && close()}>
      <div class="box" role="dialog" aria-label="Projects">
        <div class="head">${icon("folder-open", 18)} Projects in this browser <span class="grow"></span>
          <button class="btn primary" @click=${async () => (await act.newProjectAction(), close())}>${icon("plus", 14)} New</button>
          <button class="btn icon ghost" @click=${close} aria-label="Close">${icon("x-mark", 16)}</button>
        </div>
        <div class="list">
          ${this._list?.length
            ? this._list.map((p) => html`<div class="row ${p.id === store.project.id ? "current" : ""}" @click=${async () => (await act.openProject(p.id), close())}>
                ${icon("document", 18)}
                <div class="t"><div class="name">${p.title}</div><div class="sub">${store.tabs.some((t) => t.id === p.id) ? "open in a tab · " : ""}${p.clips} clips · ${p.media} media · edited ${new Date(p.modified).toLocaleString()}</div></div>
                <button class="btn icon ghost danger" title="Delete" @click=${(e) => this.remove(e, p)}>${icon("trash", 15)}</button>
              </div>`)
            : html`<div class="empty">No saved projects yet.</div>`}
        </div>
      </div>
    </div>`;
  }
}
customElements.define("se-projects", ProjectsDialog);
