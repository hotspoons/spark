// Optional walk-around camera for a spark's 3-D scene (controls.navigate).
//   W/S or ↑/↓ move   A/D or ←/→ turn   Q/E or Insert/Home strafe   R/F or PageUp/PageDown fly
//   Shift: faster   click: capture the mouse to look around   Esc: release it
// Until the viewer touches a control the authored (timeline) camera runs; reset() hands it back.

const KEYS = {
  KeyW: "fwd", ArrowUp: "fwd", KeyS: "back", ArrowDown: "back",
  KeyA: "turnL", ArrowLeft: "turnL", KeyD: "turnR", ArrowRight: "turnR",
  KeyQ: "strafeL", Insert: "strafeL", KeyE: "strafeR", Home: "strafeR",
  KeyR: "up", PageUp: "up", KeyF: "down", PageDown: "down",
};
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export class Navigator {
  constructor(root, stage, opts = {}) {
    this.speed = opts.speed || 2;
    this.turn = opts.turn || 1.8;
    this.layer = opts.layer;
    this.held = new Set();
    this.active = false;
    this.stage = stage;
    root.addEventListener("keydown", (e) => {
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
    stage.addEventListener("click", () => stage.requestPointerLock?.());
    document.addEventListener("mousemove", (e) => {
      if (!this.locked) return;
      this.wake();
      this.yaw += e.movementX * 0.0025;
      this.pitch = clamp(this.pitch - e.movementY * 0.0025, -1.5, 1.5);
    });
  }

  get locked() {
    return document.pointerLockElement === this.stage;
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

  reset() {
    this.active = false;
    if (this.locked) document.exitPointerLock();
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
