// <se-tabs>: the open projects, one tab each, in the top bar. Click a tab to switch to it, click the active
// tab's title to rename it, × to close it (asking first only when that would lose work), + for a new project.
import { LitElement, html, css } from "lit";
import { store } from "../store.js";
import * as act from "../actions.js";
import { icon } from "../foyer/icons.js";
import { showContextMenu } from "../foyer/context-menu.js";
import { base } from "./styles.js";

class Tabs extends LitElement {
  static properties = { _editing: { state: true } };

  static styles = [
    base,
    css`
      :host { display: flex; align-items: flex-end; align-self: stretch; min-width: 0; gap: 2px; padding-top: 8px; }
      .strip { display: flex; align-items: flex-end; gap: 2px; min-width: 0; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; }
      .strip::-webkit-scrollbar { display: none; }
      .tab {
        display: flex; align-items: center; gap: 4px; height: 32px; padding: 0 4px 0 11px; max-width: 240px; min-width: 90px; flex: 0 0 auto;
        border: 1px solid transparent; border-bottom: none; border-radius: 7px 7px 0 0; cursor: pointer;
        color: var(--color-text-muted); font-size: 12px; font-weight: 600; user-select: none;
      }
      .tab:hover { background: color-mix(in oklab, var(--color-text) 6%, transparent); color: var(--color-text); }
      .tab.active {
        color: var(--color-text); background: var(--color-surface); border-color: var(--color-border);
        box-shadow: inset 0 2px 0 var(--color-accent); margin-bottom: -1px; height: 33px;
      }
      .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; min-width: 0; }
      .tab.active .name { cursor: text; }
      .dot { width: 6px; height: 6px; border-radius: 50%; background: var(--color-warning); flex: none; }
      .x { width: 20px; height: 20px; min-width: 20px; padding: 0; border-radius: 4px; opacity: .55; }
      .tab:hover .x, .tab.active .x { opacity: 1; }
      .x:hover { color: var(--color-danger); }
      input { width: 200px; height: 24px; font-weight: 600; }
      .add { height: 26px; width: 26px; min-width: 26px; margin: 0 0 3px 2px; padding: 0; flex: none; }
    `,
  ];

  constructor() {
    super();
    store.addEventListener("change", (e) => ["tabs", "project", "saved"].includes(e.detail) && this.requestUpdate());
  }

  click(e, id) {
    if (id !== store.activeId) return act.openProject(id);
    if (e.target.closest(".name")) this.edit();
  }

  async edit() {
    this._editing = true;
    await this.updateComplete;
    const input = this.renderRoot.querySelector("input");
    input?.focus();
    input?.select();
  }

  commit(e) {
    if (!this._editing) return;
    this._editing = false;
    const v = e.target.value.trim();
    if (v !== store.project.title) store.rename(v);
  }

  key(e) {
    if (e.key === "Enter") e.target.blur();
    if (e.key === "Escape") (this._editing = false);
  }

  menu(e, id) {
    e.preventDefault();
    const t = store.tab(id);
    showContextMenu(e, [
      { heading: t.project.title },
      { label: "Rename", icon: "pencil-square", action: async () => (await act.openProject(id), this.edit()) },
      { label: "Use the automatic title", icon: "arrow-path", disabled: t.project.autoTitle, action: async () => (await act.openProject(id), store.rename("")) },
      { separator: true },
      { label: "Close", icon: "x-mark", action: () => act.closeProject(id) },
      { label: "Close other tabs", disabled: store.tabs.length < 2, action: async () => { for (const o of store.tabs.filter((x) => x.id !== id)) await act.closeProject(o.id); } },
    ]);
  }

  render() {
    return html`
      <div class="strip" role="tablist">
        ${store.tabs.map((t) => {
          const active = t.id === store.activeId, info = store.tab(t.id), title = info.project.title;
          return html`
            <div class="tab ${active ? "active" : ""}" role="tab" aria-selected=${active} data-id=${t.id}
              title=${active ? `${title} (click to rename)` : title}
              @click=${(e) => this.click(e, t.id)} @auxclick=${(e) => e.button === 1 && act.closeProject(t.id)} @contextmenu=${(e) => this.menu(e, t.id)}>
              ${active && this._editing
                ? html`<input .value=${info.project.autoTitle ? "" : title} placeholder=${title} aria-label="Project title"
                    @blur=${this.commit} @keydown=${this.key} @click=${(e) => e.stopPropagation()}>`
                : html`<span class="name">${title}</span>`}
              ${info.saveError ? html`<span class="dot" title="Not saved: ${info.saveError}"></span>` : ""}
              <button class="btn ghost x" title="Close ${title}" aria-label="Close ${title}"
                @click=${(e) => (e.stopPropagation(), act.closeProject(t.id))}>${icon("x-mark", 13)}</button>
            </div>`;
        })}
      </div>
      <button class="btn ghost add" title="New project" aria-label="New project" @click=${() => act.newProjectAction()}>${icon("plus", 15)}</button>
    `;
  }

  updated() {
    this.renderRoot.querySelector(".tab.active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}
customElements.define("se-tabs", Tabs);
