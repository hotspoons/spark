// A small promise-based confirm dialog (window.confirm is blocked in sandboxed frames). Styled after
// Foyer Studio's confirm modal.
const STYLE = `
.se-modal-back{position:fixed;inset:0;z-index:5500;background:rgba(2,6,23,.55);display:grid;place-items:center;font:13px/1.45 var(--font-sans);color:var(--color-text)}
.se-modal{width:min(380px,92vw);background:var(--color-surface-elevated);border:1px solid var(--color-border);border-radius:var(--radius-lg);box-shadow:var(--shadow-panel);padding:18px 18px 14px}
.se-modal h3{margin:0 0 6px;font-size:15px}
.se-modal p{margin:0 0 16px;color:var(--color-text-muted)}
.se-modal .row{display:flex;justify-content:flex-end;gap:8px}
.se-modal button{font:inherit;font-size:12px;font-weight:600;height:30px;padding:0 14px;border-radius:4px;border:1px solid var(--color-border);background:var(--color-surface);color:var(--color-text);cursor:pointer}
.se-modal button.danger{background:color-mix(in oklab,var(--color-danger) 75%,var(--color-surface));border-color:var(--color-danger);color:#fff}`;

export function confirmAction({ title, message, confirmLabel = "OK", tone = "" }) {
  if (!document.getElementById("se-modal-css")) document.head.append(Object.assign(document.createElement("style"), { id: "se-modal-css", textContent: STYLE }));
  return new Promise((resolve) => {
    const back = document.createElement("div");
    back.className = "se-modal-back";
    back.innerHTML = `<div class="se-modal" role="dialog" aria-modal="true"><h3></h3><p></p><div class="row"><button data-v="0">Cancel</button><button data-v="1" class="${tone}"></button></div></div>`;
    back.querySelector("h3").textContent = title;
    back.querySelector("p").textContent = message;
    back.querySelector('[data-v="1"]').textContent = confirmLabel;
    const done = (v) => (back.remove(), window.removeEventListener("keydown", key, true), resolve(v));
    const key = (e) => (e.key === "Escape" ? (e.stopPropagation(), done(false)) : e.key === "Enter" && (e.stopPropagation(), done(true)));
    back.addEventListener("click", (e) => (e.target === back ? done(false) : e.target.dataset.v && done(e.target.dataset.v === "1")));
    window.addEventListener("keydown", key, true);
    document.body.append(back);
    back.querySelector('[data-v="1"]').focus();
  });
}

export const confirmDelete = (name) => confirmAction({ title: `Remove “${name}”?`, message: "Clips and objects that use it are removed too. Undo brings them back.", confirmLabel: "Remove", tone: "danger" });
