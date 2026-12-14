// Pointer interactions for <se-timeline>: move/trim clips (with magnetic snapping, Alt to bypass),
// drag a clip's out-node onto another clip to link them, drag keyframes, scrub the ruler and drag the
// end marker. Drags preview live (transient store updates) and commit one undo step on release, as in
// Foyer Studio's timeline.
import { store } from "../store.js";
import * as act from "../actions.js";
import { index, end, maxDur, objStart, objDur } from "../project.js";
import { RULER, HEAD } from "./timeline.styles.js";

const MIN = 0.1;

// Track a drag until the pointer comes up. With `onEscape`, Esc aborts it instead (onUp isn't called).
function follow(onMove, onUp, onEscape) {
  const stop = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    window.removeEventListener("keydown", key, true);
  };
  const move = (e) => onMove(e), up = (e) => (stop(), onUp?.(e));
  const key = (e) => e.key === "Escape" && (e.preventDefault(), e.stopPropagation(), stop(), onEscape());
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
  if (onEscape) window.addEventListener("keydown", key, true);
}

const entity = (p, sel) => (sel.kind === "clip" ? index(p).clips.get(sel.id) : sel.kind === "object" ? p.scene.objects.find((o) => o.id === sel.id) : p.scene.camera);

// Of a start snap and an end snap (already shifted back to a start), keep the one that actually snapped
// and is closer; with neither, the raw position.
function bestSnap(raw, a, b) {
  const da = a !== raw ? Math.abs(a - raw) : Infinity, db = b !== raw ? Math.abs(b - raw) : Infinity;
  return da === Infinity && db === Infinity ? raw : da <= db ? a : b;
}

export const DragMixin = (Base) => class extends Base {
  // The nearest snap target within ~8px: 0, the playhead, the end, other clips' edges and keyframes. Dragging
  // the playhead itself (exclude "playhead") snaps to those and the segment's ends instead.
  snapTime(t, exclude, alt) {
    if (!this.snap || alt) return t;
    const p = store.project, c = [0, p.duration];
    if (exclude !== "playhead") c.push(store.time);
    else if (store.range) c.push(store.range.start, store.range.end);
    for (const tr of p.tracks) for (const cl of tr.clips) if (cl.id !== exclude) c.push(cl.start, end(cl), ...cl.keys.map((k) => cl.start + k.t));
    for (const o of p.scene.objects) if (o.id !== this._dragId) c.push(objStart(o), objStart(o) + objDur(o, p));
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
          const raw = Math.max(0, o.start + dx);
          cl.start = +Math.max(0, bestSnap(raw, this.snapTime(raw, c.id, ev.altKey), this.snapTime(raw + o.dur, c.id, ev.altKey) - o.dur)).toFixed(3);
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

  // Foyer Studio's fade handles: drag a top-corner triangle inward to lengthen the fade, Alt+drag to step
  // through curve shapes, Shift+click to clear. Works for clips and 3-D objects; a readout shows the fade.
  startFade(e, sel, side, span) {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const key = side === "in" ? "fadeIn" : "fadeOut", shapeKey = key + "Shape", other = side === "in" ? "fadeOut" : "fadeIn";
    const ent0 = entity(store.project, sel);
    if (e.shiftKey) return act.setFade(sel, { [key]: 0 });
    store.select(sel);
    const from = store.snapshot(), x0 = e.clientX, f0 = ent0[key] || 0;
    let shape = ent0[shapeKey] || "linear", altUsed = false;
    const show = (v) => (this._readout = { id: sel.id, side, text: v > 0 ? `${v.toFixed(2)} s · ${shape}` : `drag inward to fade ${side}` });
    show(f0);
    follow((ev) => {
      if (ev.altKey && !altUsed) (shape = act.nextShape(shape)), (altUsed = true);
      else if (!ev.altKey) altUsed = false;
      const dx = ((ev.clientX - x0) / this.zoom) * (side === "in" ? 1 : -1);
      let v = 0;
      store.update((p) => {
        const en = entity(p, sel);
        v = +Math.max(0, Math.min(span - (en[other] || 0), f0 + dx)).toFixed(3);
        en[key] = v;
        en[shapeKey] = shape;
      }, { transient: true });
      show(v);
    }, () => {
      this._readout = null;
      if (store.snapshot() !== from) store.update(() => {}, { from });
    });
  }

  // Foyer's gain strip: drag up or down to set a clip's level (0–100%), with a % / dB readout.
  startGain(e, c) {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    store.select({ kind: "clip", id: c.id });
    const from = store.snapshot(), y0 = e.clientY, v0 = c.volume ?? 1, h = Math.max(30, e.currentTarget.closest(".clip").getBoundingClientRect().height);
    const show = (v) => (this._readout = { id: c.id, side: "gain", text: `${Math.round(v * 100)}% · ${v > 0 ? (20 * Math.log10(v)).toFixed(1) + " dB" : "−∞ dB"}` });
    show(v0);
    follow((ev) => {
      const v = +Math.max(0, Math.min(1, v0 - (ev.clientY - y0) / h)).toFixed(2);
      store.update((p) => (index(p).clips.get(c.id).volume = v), { transient: true });
      show(v);
    }, () => {
      this._readout = null;
      if (store.snapshot() !== from) store.update(() => {}, { from });
    });
  }

  // Move a 3-D object's time span, or trim its start or end (snapping like clips). Its keyframes and fades
  // ride along, since they count from its start.
  startObj(e, o, mode) {
    if (e.button !== 0) return;
    e.stopPropagation();
    store.select({ kind: "object", id: o.id });
    const from = store.snapshot(), x0 = e.clientX, s0 = objStart(o), d0 = objDur(o, store.project), keys0 = o.keys.map((k) => ({ ...k }));
    let did = false;
    follow((ev) => {
      if (!did && Math.abs(ev.clientX - x0) < 3) return;
      did = true;
      this._dragId = o.id;
      const dx = (ev.clientX - x0) / this.zoom;
      store.update((p) => {
        const ob = p.scene.objects.find((x) => x.id === o.id);
        if (mode === "move") {
          const raw = Math.max(0, s0 + dx);
          ob.start = +Math.max(0, bestSnap(raw, this.snapTime(raw, null, ev.altKey), this.snapTime(raw + d0, null, ev.altKey) - d0)).toFixed(3);
          ob.dur = d0;
        } else if (mode === "trim-l") {
          const ns = Math.min(s0 + d0 - MIN, Math.max(0, this.snapTime(s0 + dx, null, ev.altKey)));
          ob.start = +ns.toFixed(3);
          ob.dur = +(d0 - (ns - s0)).toFixed(3);
          ob.keys = keys0.map((k) => ({ ...k, t: +(k.t - (ns - s0)).toFixed(3) })).filter((k) => k.t >= 0);
        } else {
          ob.start = s0;
          ob.dur = +Math.max(MIN, this.snapTime(s0 + d0 + dx, null, ev.altKey) - s0).toFixed(3);
          ob.keys = keys0.filter((k) => k.t <= ob.dur);
        }
        ob.fadeIn = Math.min(ob.fadeIn || 0, ob.dur);
        ob.fadeOut = Math.min(ob.fadeOut || 0, ob.dur - ob.fadeIn);
      }, { transient: true });
    }, () => {
      this._dragId = null;
      if (!did) return this.requestUpdate();
      store.update((p) => {
        const ob = p.scene.objects.find((x) => x.id === o.id);
        p.duration = Math.max(p.duration, Math.ceil(ob.start + ob.dur));
      }, { from });
    });
  }

  // Drag a track's head up or down to reorder the tracks (the top one draws on top); the scene track too.
  startTrackDrag(e, t) {
    if (e.button !== 0 || e.target.closest("button, input")) return;
    const y0 = e.clientY, rows = this.rows();
    let target = null;
    follow((ev) => {
      if (!this._reorder && Math.abs(ev.clientY - y0) < 5) return;
      const r = this.rowAt(ev.clientY) || rows.at(-1), y = this.contentPoint(ev)[1];
      // Snap to the boundary above or below the track (or scene group) under the pointer.
      const owner = r.kind === "object" || r.kind === "camera" ? rows.find((x) => x.kind === "group") : r;
      const ownerRows = owner.kind === "group" ? rows.filter((x) => x === owner || x.kind === "object" || x.kind === "camera") : [owner];
      const top = ownerRows[0].y, bottom = ownerRows.at(-1).y + ownerRows.at(-1).h, below = y > (top + bottom) / 2;
      if (owner.kind === "add") (target = store.project.tracks.length), (this._reorder = { y: owner.y });
      else (target = store.project.tracks.indexOf(owner.track) + (below ? 1 : 0)), (this._reorder = { y: below ? bottom : top });
    }, () => {
      if (!this._reorder) return;
      this._reorder = null;
      const from = store.project.tracks.indexOf(t);
      if (target == null || target === from || target === from + 1) return;
      store.update((p) => {
        const [moved] = p.tracks.splice(from, 1);
        p.tracks.splice(target > from ? target - 1 : target, 0, moved);
      });
    });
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
    const k0 = entity(store.project, sel).keys[i];
    if (k0.fixed) return store.seek(offset + k0.t); // (the camera's start and end keyframes don't move)
    // Keyed camera moves stay between its fixed start and end.
    const lo = sel.kind === "camera" ? 1 / 30 : 0;
    if (sel.kind === "camera") maxT -= 1 / 30;
    const from = store.snapshot(), x0 = e.clientX, t0 = k0.t;
    let did = false;
    follow((ev) => {
      if (!did && Math.abs(ev.clientX - x0) < 3) return;
      did = true;
      const t = Math.min(maxT, Math.max(lo, this.snapTime(offset + t0 + (ev.clientX - x0) / this.zoom, null, ev.altKey) - offset));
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

  // The ruler, as in Foyer Studio: click to seek, drag to mark a segment (snapping like everything else).
  rulerDown(e) {
    if (e.button !== 0 || e.target.closest(".end-handle, .seg-handle, .ph-grab")) return;
    e.preventDefault();
    const x0 = e.clientX, t0 = this.snapTime(this.timeAt(e.clientX), null, e.altKey), before = store.range, loop = !!before?.loop;
    let moved = false;
    follow((ev) => {
      if (!moved && Math.abs(ev.clientX - x0) <= 3) return;
      moved = true;
      store.setRange({ start: t0, end: this.snapTime(this.timeAt(ev.clientX), null, ev.altKey), loop });
    }, (ev) => !moved && store.seek(this.snapTime(this.timeAt(ev.clientX), null, true)),
    () => store.setRange(before)); // (Esc: no new segment, the old one back)
  }

  // The playhead's handle in the ruler: drag it to scrub (it snaps to clip edges and the segment's ends).
  playheadDown(e) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const t0 = store.time, grab = e.currentTarget;
    grab.classList.add("drag");
    follow((ev) => store.seek(this.snapTime(this.timeAt(ev.clientX), "playhead", ev.altKey)), () => grab.classList.remove("drag"),
      () => (grab.classList.remove("drag"), store.seek(t0)));
  }

  // Drag a segment handle to move that end of it.
  segDown(e, edge) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const r = store.range, fixed = edge === "l" ? r.end : r.start, bar = e.currentTarget;
    bar.classList.add("drag");
    follow((ev) => store.setRange({ start: fixed, end: this.snapTime(this.timeAt(ev.clientX), null, ev.altKey), loop: r.loop }), () => bar.classList.remove("drag"),
      () => (bar.classList.remove("drag"), store.setRange(r)));
  }

  endDown(e) {
    e.stopPropagation();
    const from = store.snapshot();
    this._holdWidth = this.renderRoot.querySelector(".ticks").offsetWidth;
    follow((ev) => {
      const t = Math.max(0.5, Math.round(this.snapTime(this.timeAt(ev.clientX), null, ev.altKey) * 10) / 10);
      store.update((p) => (p.duration = t), { transient: true });
    }, () => {
      this._holdWidth = 0;
      if (store.snapshot() !== from) store.update(() => {}, { from });
      else this.requestUpdate();
    });
  }
};
