// Styles shared by the editor's components (shadow roots don't inherit the page's stylesheet, only its
// CSS variables). Buttons and fields follow Foyer Studio's transport bar and panels.
import { css } from "lit";
import { scrollbarStyles } from "../foyer/shared-styles.js";

export const base = css`
  ${scrollbarStyles}
  :host, *, *::before, *::after { box-sizing: border-box; }
  :host { color: var(--color-text); font-family: var(--font-sans); font-size: 13px; }
  button { font: inherit; color: inherit; }
  .btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    min-width: 30px; height: 28px; padding: 0 9px; border-radius: 4px; cursor: pointer;
    border: 1px solid var(--color-border); background: var(--color-surface);
    color: color-mix(in oklab, var(--color-text) 85%, var(--color-text-muted)); font-size: 12px; font-weight: 600;
    transition: filter .12s, background .12s;
  }
  .btn:hover { filter: brightness(1.25); background: color-mix(in oklab, currentColor 10%, var(--color-surface)); }
  .btn:active { transform: translateY(1px); }
  .btn:disabled { opacity: .4; pointer-events: none; }
  .btn.on { color: var(--color-accent-3); border-color: var(--color-accent); background: color-mix(in oklab, var(--color-accent) 28%, var(--color-surface)); }
  .btn.primary { color: #fff; border-color: var(--color-accent); background: color-mix(in oklab, var(--color-accent) 70%, var(--color-surface)); }
  .btn.icon { padding: 0; width: 30px; }
  .btn.ghost { border-color: transparent; background: transparent; }
  .btn.ghost:hover { background: color-mix(in oklab, var(--color-text) 8%, transparent); }
  .btn.danger:hover { color: var(--color-danger); }
  input[type="text"], input[type="number"], input:not([type]), textarea, select {
    font: inherit; font-size: 12px; color: var(--color-text); background: var(--color-surface);
    border: 1px solid var(--color-border); border-radius: 4px; padding: 4px 7px; min-width: 0; user-select: text;
  }
  input:focus, textarea:focus, select:focus { outline: none; border-color: var(--color-accent); }
  input[type="color"] { width: 34px; height: 24px; padding: 0 2px; border: 1px solid var(--color-border); border-radius: 4px; background: var(--color-surface); cursor: pointer; }
  input[type="range"] { accent-color: var(--color-accent); }
  .panel-title {
    display: flex; align-items: center; gap: 6px; padding: 9px 12px; font-size: 10px; font-weight: 600;
    letter-spacing: .08em; text-transform: uppercase; color: var(--color-text-muted);
    border-bottom: 1px solid color-mix(in oklab, var(--color-border) 60%, transparent);
  }
  .panel-title .grow { flex: 1; }
  .muted { color: var(--color-text-muted); }
  .mono { font-family: var(--font-mono); }
  .sep { width: 1px; height: 20px; background: var(--color-border); opacity: .6; }
`;
