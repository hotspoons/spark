// Pointer interactions for <se-timeline>: move/trim clips (with magnetic snapping, Alt to bypass),
// drag a clip's out-node onto another clip to link them, drag keyframes, scrub the ruler and drag the
// end marker. Drags preview live (transient store updates) and commit one undo step on release, as in
// Foyer Studio's timeline.
import { store } from "../store.js";
import * as act from "../actions.js";
import { index, end, maxDur } from "../project.js";
import { RULER, HEAD } from "./timeline.styles.js";

const MIN = 0.1;

function follow(onMove, onUp) {
  const move = (e) => onMove(e), up = (e) => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    onUp?.(e);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
}

const entity = (p, sel) => (sel.kind === "clip" ? index(p).clips.get(sel.id) : sel.kind === "object" ? p.scene.objects.find((o) => o.id === sel.id) : p.scene.camera);

export const DragMixin = (Base) => class extends Base {
  // The nearest snap target within ~8px: 0, the playhead, the end, other clips' edges and keyframes.
  snapTime(t, exclude, alt) {
    if (!this.snap || alt) return t;
    const p = store.project, c = [0, store.time, p.duration];
    for (const tr of p.tracks) for (const cl of tr.clips) if (cl.id !== exclude) c.push(cl.start, end(cl), ...cl.keys.map((k) => cl.start + k.t));
    let best = t, dist = 8 / this.zoom;
    for (const v of c) if (Math.abs(v - t) < dist) (dist = Math.abs(v - t)), (best = v);
    return best;
  }

  startClip(e, c, mode) {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (!(store.selection?.kind === "clip" && store.selection.id === c.id && store.selection.key == null)) store.select({ kind: "clip", id: c.id });
    const from = store.snapshot(), x0 = e.clientX, o = { ...c }, m = act.mediaById(c.media);
    const timed = m && (m.type === "video" || m.type === "audio" || m.type === "gif");
    let did = false;
    follow((ev) => {
      if (!did && Math.abs(ev.clientX - x0) < 3 && mode !== "move") return;
      if (!did && Math.abs(ev.clientX - x0) < 3 && Math.abs(ev.clientY - e.clientY) < 3) return;
      did = true;
      this._dragId = c.id;
      const dx = (ev.clientX - x0) / this.zoom;
      store.update((p) => {
        const { clips, trackOf } = index(p), cl = clips.get(c.id);
        if (mode === "move") {
          const raw = Math.max(0, o.start + dx), s1 = this.snapTime(raw, c.id, ev.altKey), s2 = this.snapTime(raw + o.dur, c.id, ev.altKey) - o.dur;
          cl.start = +Math.max(0, Math.abs(s1 - raw) <= Math.abs(s2 - raw) ? s1 : s2).toFixed(3);
          const row = this.rowAt(ev.clientY), from_ = trackOf.get(c.id);
          if (row?.kind === "track" && row.track.id !== from_.id && row.track.type === from_.type) {
            from_.clips = from_.clips.filter((x) => x.id !== c.id);
            p.tracks.find((t) => t.id === row.track.id).clips.push(cl);
          }
        } else if (mode === "trim-l") {
          const lo = timed && !o.loop ? o.start - o.in : 0, hi = o.start + o.dur - MIN;
          const ns = Math.min(hi, Math.max(lo, Math.max(0, this.snapTime(o.start + dx, c.id, ev.altKey))));
          cl.start = +ns.toFixed(3);
          cl.dur = +(o.dur - (ns - o.start)).toFixed(3);
          if (timed) cl.in = +Math.max(0, o.in + (ns - o.start)).toFixed(3);
          cl.keys = o.keys.map((k) => ({ ...k, t: +(k.t - (ns - o.start)).toFixed(3) })).filter((k) => k.t >= 0);
        } else {
          const ne = this.snapTime(o.start + o.dur + dx, c.id, ev.altKey);
          cl.dur = +Math.min(maxDur(o, m), Math.max(MIN, ne - o.start)).toFixed(3);
          cl.keys = o.keys.filter((k) => k.t <= cl.dur);
        }
      }, { transient: true });
    }, () => {
      this._dragId = null;
      if (!did) return this.requestUpdate();
      store.update((p) => {
        const cl = index(p).clips.get(c.id);
        if (cl) p.duration = Math.max(p.duration, Math.ceil(end(cl)));
      }, { from });
    });
  }

  // Drag a fade handle inward to lengthen the fade (snaps to the playhead and other edges).
  startFade(e, c, which) {
    if (e.button !== 0) return;
    e.stopPropagation();
    store.select({ kind: "clip", id: c.id });
    const from = store.snapshot(), x0 = e.clientX, f0 = c[which] || 0;
    follow((ev) => {
      const dx = (ev.clientX - x0) / this.zoom * (which === "fadeIn" ? 1 : -1);
      store.update((p) => {
        const cl = index(p).clips.get(c.id), other = which === "fadeIn" ? cl.fadeOut || 0 : cl.fadeIn || 0;
        cl[which] = +Math.max(0, Math.min(cl.dur - other, f0 + dx)).toFixed(3);
      }, { transient: true });
    }, () => store.snapshot() !== from && store.update(() => {}, { from }));
  }

  // Drag the level line up or down (0–100%).
  startLevel(e, c) {
    if (e.button !== 0) return;
    e.stopPropagation();
    store.select({ kind: "clip", id: c.id });
    const from = store.snapshot(), y0 = e.clientY, v0 = c.volume ?? 1, h = e.currentTarget.parentElement.getBoundingClientRect().height || 40;
    follow((ev) => {
      const v = Math.max(0, Math.min(1, v0 - (ev.clientY - y0) / h));
      store.update((p) => (index(p).clips.get(c.id).volume = +v.toFixed(2)), { transient: true });
    }, () => store.snapshot() !== from && store.update(() => {}, { from }));
  }

  contentPoint(ev) {
    const sc = this.scroller, r = sc.getBoundingClientRect();
    return [ev.clientX - r.left + sc.scrollLeft - HEAD, ev.clientY - r.top + sc.scrollTop - RULER];
  }

  startLink(e, c) {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const row = this.rows().find((r) => r.kind === "track" && r.track.clips.some((x) => x.id === c.id));
    const x1 = this.x(end(c)), y1 = row.y + row.h / 2;
    const at = (ev) => {
      const [x2, y2] = this.contentPoint(ev), dx = Math.max(30, Math.abs(x2 - x1) / 2);
      const over = this.renderRoot.elementFromPoint(ev.clientX, ev.clientY)?.closest?.(".clip")?.dataset.clip;
      this._rubber = { d: `M${x1} ${y1}C${x1 + dx} ${y1} ${x2 - dx} ${y2} ${x2} ${y2}`, over: over !== c.id ? over : null };
    };
    at(e);
    follow(at, () => {
      const over = this._rubber?.over;
      this._rubber = null;
      if (over) act.link(c.id, over);
    });
  }

  startKey(e, sel, i, offset, maxT) {
    if (e.button !== 0) return;
    e.stopPropagation();
    store.select({ ...sel, key: i });
    const from = store.snapshot(), x0 = e.clientX, t0 = entity(store.project, sel).keys[i].t;
    let did = false;
    follow((ev) => {
      if (!did && Math.abs(ev.clientX - x0) < 3) return;
      did = true;
      const t = Math.min(maxT, Math.max(0, this.snapTime(offset + t0 + (ev.clientX - x0) / this.zoom, null, ev.altKey) - offset));
      store.update((p) => (entity(p, sel).keys[i].t = +t.toFixed(3)), { transient: true });
    }, () => {
      if (!did) return;
      let ni = i;
      store.update((p) => {
        const ks = entity(p, sel).keys, k = ks[i];
        ks.sort((a, b) => a.t - b.t);
        ni = ks.indexOf(k);
      }, { from });
      store.select({ ...sel, key: ni });
    });
  }

  scrub(e) {
    store.seek(this.snapTime(this.timeAt(e.clientX), null, true));
    follow((ev) => store.seek(this.timeAt(ev.clientX)));
  }

  laneDown(e, sel) {
    if (e.button !== 0 || e.target.closest(".clip, .kf")) return;
    store.select(sel);
    this.scrub(e);
  }

  rulerDown(e) {
    if (e.button !== 0 || e.target.closest(".end-handle")) return;
    this.scrub(e);
  }

  endDown(e) {
    e.stopPropagation();
    const from = store.snapshot();
    follow((ev) => {
      const t = Math.max(0.5, Math.round(this.snapTime(this.timeAt(ev.clientX), null, ev.altKey) * 10) / 10);
      store.update((p) => (p.duration = t), { transient: true });
    }, () => store.snapshot() !== from && store.update(() => {}, { from }));
  }
};
