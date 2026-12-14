// Optional walk-around camera for a spark's 3-D scene (controls.navigate).
//   W/S or ↑/↓ move   A/D or ←/→ strafe   Q/E or Insert/Home turn   R/F or PageUp/PageDown fly   Shift: faster
// Keys are matched by physical position (KeyboardEvent.code), so they sit in the same place on Dvorak,
// AZERTY and other layouts.
// enter() (the player's Explore button) captures the mouse to look around; Esc lets go. Where the page
// can't capture the mouse (a sandboxed frame, say), exploring falls back to drag-to-look.
// Until the viewer moves, the authored (timeline) camera runs; recenter() hands it back.

const KEYS = {
  KeyW: "fwd", ArrowUp: "fwd", KeyS: "back", ArrowDown: "back",
  KeyA: "strafeL", ArrowLeft: "strafeL", KeyD: "strafeR", ArrowRight: "strafeR",
  KeyQ: "turnL", Insert: "turnL", KeyE: "turnR", Home: "turnR",
  KeyR: "up", PageUp: "up", KeyF: "down", PageDown: "down",
};
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export class Navigator {
  constructor(root, stage, opts = {}, onchange = () => {}) {
    this.speed = opts.speed || 2;
    this.turn = opts.turn || 1.8;
    this.layer = opts.layer;
    this.held = new Set();
    this.active = false; // the viewer's camera is in charge
    this.exploring = false; // mouse look is on (captured, or drag-to-look)
    this.dragLook = false;
    this.root = root;
    this.stage = stage;
    this.onchange = onchange;
    root.addEventListener("keydown", (e) => {
      if (e.code === "Escape" && this.exploring && !this.locked) return this.exit();
      const k = KEYS[e.code];
      if (!k || e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      this.held.add(k);
      this.fast = e.shiftKey;
    });
    root.addEventListener("keyup", (e) => {
      this.held.delete(KEYS[e.code]);
      this.fast = e.shiftKey;
    });
    root.addEventListener("focusout", () => this.held.clear());
    // Pointer-lock events are page-wide: only react to the ones this player asked for.
    document.addEventListener("pointerlockchange", () => {
      if (this.locked) this.set(true, false);
      else if (this.exploring && !this.dragLook) this.set(false);
      this.pending = false;
    });
    document.addEventListener("pointerlockerror", () => this.pending && this.enterDrag());
    // Captured mouse: movementX/Y. Drag-to-look: deltas of the pointer position (movementX isn't
    // dependable outside pointer lock).
    document.addEventListener("mousemove", (e) => {
      if (this.locked) return this.look(e.movementX, e.movementY);
      if (!this.dragLook || !this.dragging) return;
      this.look(e.clientX - this.lastX, e.clientY - this.lastY);
      [this.lastX, this.lastY] = [e.clientX, e.clientY];
    });
    stage.addEventListener("mousedown", (e) => {
      if (!this.dragLook) return;
      this.dragging = true;
      [this.lastX, this.lastY] = [e.clientX, e.clientY];
      e.preventDefault();
    });
    document.addEventListener("mouseup", () => (this.dragging = false));
  }

  get locked() {
    return document.pointerLockElement === this.stage;
  }

  set(exploring, drag = this.dragLook) {
    this.exploring = exploring;
    this.dragLook = exploring && drag;
    this.onchange(this);
  }

  enter() {
    this.root.focus({ preventScroll: true });
    this.pending = true;
    try {
      const p = this.stage.requestPointerLock?.();
      if (!this.stage.requestPointerLock) this.enterDrag();
      else p?.catch?.(() => this.enterDrag());
    } catch {
      this.enterDrag();
    }
  }

  enterDrag() {
    this.pending = false;
    this.set(true, true);
  }

  exit() {
    if (this.locked) document.exitPointerLock();
    this.set(false);
  }

  look(dx, dy) {
    this.wake();
    this.yaw += dx * 0.0025;
    this.pitch = clamp(this.pitch - dy * 0.0025, -1.5, 1.5);
  }

  // Take over from wherever the authored camera is right now.
  wake() {
    if (this.active) return;
    const c = this.authored || {}, p = c.position || [0, 0, 4], t = c.target || [0, 0, 0];
    const d = [t[0] - p[0], t[1] - p[1], t[2] - p[2]], l = Math.hypot(...d) || 1;
    this.pos = p.slice();
    this.yaw = Math.atan2(d[0] / l, -d[2] / l);
    this.pitch = Math.asin(clamp(d[1] / l, -1, 1));
    this.active = true;
  }

  recenter() {
    this.active = false;
    this.exit();
  }

  // Returns the camera to draw with: the viewer's once they've moved, else the authored one.
  camera(authored, dt) {
    this.authored = authored;
    const h = this.held;
    if (h.size) {
      this.wake();
      const v = this.speed * (this.fast ? 3 : 1) * dt, s = Math.sin(this.yaw), c = Math.cos(this.yaw);
      const fwd = (h.has("fwd") ? 1 : 0) - (h.has("back") ? 1 : 0);
      const side = (h.has("strafeR") ? 1 : 0) - (h.has("strafeL") ? 1 : 0);
      this.yaw += ((h.has("turnR") ? 1 : 0) - (h.has("turnL") ? 1 : 0)) * this.turn * dt;
      this.pos[0] += (s * fwd + c * side) * v;
      this.pos[2] += (-c * fwd + s * side) * v;
      this.pos[1] += ((h.has("up") ? 1 : 0) - (h.has("down") ? 1 : 0)) * v;
    }
    if (!this.active) return authored;
    const cp = Math.cos(this.pitch);
    const dir = [Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp];
    return { ...authored, position: this.pos, target: this.pos.map((v, i) => v + dir[i]) };
  }
}
