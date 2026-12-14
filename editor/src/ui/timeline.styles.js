// Timeline styles: layout constants, clip, ruler and playhead looks follow Foyer Studio's
// timeline-view.styles.js (Apache-2.0).
import { css } from "lit";
import { base } from "./styles.js";

export const RULER = 26, HEAD = 176, EDGE = 6;

export const timelineStyles = [
  base,
  css`
    :host { display: block; position: relative; background: var(--color-surface); overflow: hidden; }
    .scroll { position: absolute; inset: 0; overflow: auto; }
    .grid { position: relative; }
    .ruler {
      position: sticky; top: 0; z-index: 20; height: ${RULER}px; display: flex;
      background: var(--color-surface-elevated); border-bottom: 1px solid var(--color-border);
    }
    .corner { position: sticky; left: 0; z-index: 22; width: ${HEAD}px; flex: none; background: var(--color-surface-elevated);
      border-right: 1px solid var(--color-border); display: flex; align-items: center; padding: 0 10px; gap: 6px;
      font-size: 10px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--color-text-muted); }
    .ticks { position: relative; flex: none; cursor: crosshair; }
    .tick { position: absolute; bottom: 0; width: 1px; background: color-mix(in oklab, var(--color-border) 50%, transparent); height: 6px; }
    .tick.major { background: var(--color-border); height: 12px; }
    .tick span { position: absolute; left: 4px; bottom: 9px; font: 10px var(--font-mono); color: var(--color-text-muted); white-space: nowrap; }
    /* the segment (Foyer Studio's loop range): a band in the ruler with start/finish handles, tinting the lanes */
    .seg-band { position: absolute; top: 0; height: 100%; z-index: 2; display: flex; align-items: flex-start; justify-content: center; gap: 3px;
      background: color-mix(in oklab, var(--color-accent) 55%, transparent); border-left: 1px solid var(--color-accent); border-right: 1px solid var(--color-accent);
      font: 600 9px var(--font-mono); color: #fff; padding-top: 2px; cursor: pointer; overflow: hidden; white-space: nowrap; }
    .seg-band.loop { background: color-mix(in oklab, #dece5c 50%, transparent); border-color: #dece5c; color: #1a1a1a; }
    .seg-handle { position: absolute; top: 0; height: 100%; width: 8px; margin-left: -4px; z-index: 4; cursor: ew-resize; }
    .seg-handle:hover, .seg-handle.drag { background: color-mix(in oklab, var(--color-accent) 65%, transparent); }
    .seg-body { position: absolute; z-index: 14; pointer-events: none; background: color-mix(in oklab, var(--color-accent) 10%, transparent);
      border-left: 1px solid color-mix(in oklab, var(--color-accent) 70%, transparent); border-right: 1px solid color-mix(in oklab, var(--color-accent) 70%, transparent); }
    .seg-body.loop { background: color-mix(in oklab, #dece5c 8%, transparent); border-color: color-mix(in oklab, #dece5c 70%, transparent); }
    /* the playhead's handle: a red tab in the ruler, above the segment, to grab and scrub */
    .ph-grab { position: absolute; top: 0; height: 100%; width: 15px; margin-left: -7.5px; z-index: 6; cursor: grab; touch-action: none; }
    .ph-grab::before { content: ""; position: absolute; left: 1px; right: 1px; top: 1px; height: 13px; background: var(--color-danger);
      clip-path: polygon(0 0, 100% 0, 100% 62%, 50% 100%, 0 62%); filter: drop-shadow(0 1px 1px rgba(0,0,0,.5)); }
    .ph-grab::after { content: ""; position: absolute; left: 6.5px; width: 2px; top: 12px; bottom: 0; background: var(--color-danger); }
    .ph-grab:hover::before, .ph-grab.drag::before { background: color-mix(in oklab, var(--color-danger) 75%, #fff); }
    .ph-grab.drag { cursor: grabbing; }
    .end-handle { position: absolute; top: 0; bottom: 0; width: 10px; margin-left: -5px; cursor: ew-resize; z-index: 3; }
    .end-handle::after { content: ""; position: absolute; left: 4px; top: 3px; bottom: 0; width: 2px; background: var(--color-warning); }
    .end-handle b { position: absolute; left: 8px; top: 1px; padding: 0 3px; border-radius: 3px; background: var(--color-surface-elevated); font: 600 9px var(--font-sans); color: var(--color-warning); letter-spacing: .06em; text-transform: uppercase; }

    .row { position: relative; border-bottom: 1px solid color-mix(in oklab, var(--color-border) 45%, transparent); }
    .head {
      position: sticky; left: 0; z-index: 10; width: ${HEAD}px; height: 100%; display: flex; align-items: center; gap: 6px;
      padding: 0 6px 0 10px; background: var(--color-surface-elevated); border-right: 1px solid var(--color-border);
      border-left: 3px solid transparent; cursor: pointer;
    }
    .head.sel { border-left-color: var(--color-accent); }
    .head { flex-wrap: wrap; align-content: center; row-gap: 2px; }
    .head .t { flex: 1; min-width: 0; }
    .hbs { display: flex; gap: 2px; }
    .tvol { width: 100%; height: 12px; margin: 0; accent-color: var(--clip-audio); cursor: pointer; }
    .head .name { font-size: 11px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .head .kind { font-size: 9px; text-transform: uppercase; letter-spacing: .08em; color: var(--color-text-muted); }
    .head input { width: 100%; font-size: 11px; padding: 2px 4px; }
    .hb { width: 22px; height: 20px; display: grid; place-items: center; border-radius: 4px; border: 1px solid transparent; background: none; color: var(--color-text-muted); cursor: pointer; padding: 0; }
    .hb:hover { border-color: var(--color-border); color: var(--color-text); }
    .hb.on { color: var(--color-warning); border-color: color-mix(in oklab, var(--color-warning) 60%, transparent); background: color-mix(in oklab, var(--color-warning) 18%, transparent); }
    .lane { position: absolute; top: 0; bottom: 0; }
    .lane.drop { background: color-mix(in oklab, var(--color-accent-2) 12%, transparent); box-shadow: inset 0 0 0 2px color-mix(in oklab, var(--color-accent-2) 50%, transparent); }
    .lane.bad { background: color-mix(in oklab, var(--color-danger) 10%, transparent); }
    .past-end { position: absolute; top: 0; bottom: 0; background: repeating-linear-gradient(135deg, transparent 0 6px, color-mix(in oklab, var(--color-border) 18%, transparent) 6px 7px); pointer-events: none; }
    .gridline { position: absolute; top: 0; bottom: 0; width: 1px; background: color-mix(in oklab, var(--color-border) 22%, transparent); pointer-events: none; }

    .clip {
      --c: var(--clip-visual);
      position: absolute; top: 4px; bottom: 4px; border-radius: 4px; overflow: visible; cursor: grab;
      background: color-mix(in oklab, var(--c) 30%, var(--color-surface-elevated) 70%);
      border: 1px solid color-mix(in oklab, var(--c) 65%, transparent); box-shadow: 0 1px 3px rgba(0,0,0,.35);
    }
    .clip.text { --c: var(--clip-text); }
    .clip.audio { --c: var(--clip-audio); }
    /* The hovered clip rises above its neighbours so its link nodes stay reachable where clips touch. */
    .clip:hover { filter: brightness(1.08); z-index: 8; }
    .clip.dragging { cursor: grabbing; filter: brightness(1.15); z-index: 9; }
    .clip.sel { border-color: color-mix(in oklab, var(--color-accent-3) 75%, #fff 25%); box-shadow: 0 0 0 1px color-mix(in oklab, var(--color-accent-3) 45%, transparent), 0 1px 3px rgba(0,0,0,.35); z-index: 7; }
    .clip .body { position: absolute; inset: 0; border-radius: 3px; overflow: hidden; }
    .clip .strip { position: absolute; inset: 0; background-repeat: repeat-x; background-size: auto 100%; opacity: .55; }
    .clip svg.wave { position: absolute; left: 0; top: 14px; bottom: 2px; height: calc(100% - 16px); width: 100%; color: color-mix(in oklab, var(--clip-audio) 75%, var(--clip-name, #fff)); }
    .clip .name, .span.obj .name { position: absolute; left: 6px; right: 6px; top: 2px; font-size: 10px; font-weight: 600; color: var(--clip-name, #fff); text-shadow: var(--clip-name-shadow, 0 1px 1px rgba(0,0,0,.7));
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none; }
    .clip .name i { font-style: normal; font-weight: 400; opacity: .75; }
    .edge { position: absolute; top: 0; bottom: 0; width: ${EDGE}px; cursor: ew-resize; z-index: 3; }
    .edge.l { left: -1px; } .edge.r { right: -1px; }
    .edge:hover, .clip.sel .edge { background: color-mix(in oklab, #fff 18%, transparent); }
    .node { position: absolute; top: 50%; width: 12px; height: 12px; margin-top: -6px; border-radius: 50%; z-index: 6;
      background: var(--color-surface); border: 2px solid var(--c); opacity: 0; transition: opacity .12s, transform .12s; }
    .node.in { left: -7px; } .node.out { right: -7px; cursor: crosshair; }
    .clip:hover .node, .clip.sel .node, .linking .node.in, .node.linked { opacity: 1; }
    .node:hover, .node.target { transform: scale(1.35); background: var(--c); }
    .linking .clip { cursor: crosshair; }
    /* Fades and gain, after Foyer Studio's timeline: the fade curve with the attenuated part dimmed (or tinted
     * with the fade colour), a triangle at each top corner to drag inward, and a gain strip along the top of
     * clips with sound. Handles stay visible (no hover flicker where clips overlap). */
    .fade-svg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 2; overflow: visible; }
    .fade-svg .fade-fill { fill: rgba(0, 0, 0, .42); stroke: none; }
    .fade-svg .fade-line { fill: none; stroke: rgba(255, 255, 255, .9); stroke-width: 1.25; vector-effect: non-scaling-stroke; }
    .fh { position: absolute; top: 0; width: 10px; height: 14px; cursor: ew-resize; z-index: 8; opacity: .85; }
    .fh.active { opacity: 1; }
    .fh::before { content: ""; position: absolute; top: 0; width: 0; height: 0; border-style: solid; }
    .fh.in::before { left: 0; border-width: 14px 10px 0 0; border-color: rgba(255,255,255,.92) transparent transparent transparent; }
    .fh.out::before { right: 0; border-width: 14px 0 0 10px; border-color: transparent transparent transparent rgba(255,255,255,.92); }
    .fh.in { transform: translateX(-1px); } .fh.out { transform: translateX(1px); }
    .fh:hover::before { filter: drop-shadow(0 0 3px var(--color-accent-3)); }
    .gain-strip { position: absolute; top: 0; left: 12px; right: 12px; height: 6px; cursor: ns-resize; z-index: 6; border-radius: 0 0 3px 3px; opacity: .3;
      background: linear-gradient(180deg, color-mix(in oklab, var(--color-warning) 80%, transparent), color-mix(in oklab, var(--color-warning) 25%, transparent)); }
    .gain-strip:hover, .gain-strip.nonunity { opacity: .85; }
    .gain-strip.muted { background: repeating-linear-gradient(90deg, var(--color-text-muted) 0 4px, transparent 4px 7px); opacity: .7; }
    .readout, .gain-readout { position: absolute; top: 16px; z-index: 9; padding: 1px 5px; border-radius: 3px; font: 600 9px var(--font-sans); letter-spacing: .04em;
      background: rgba(0, 0, 0, .7); color: #fff; pointer-events: none; white-space: nowrap; }
    .gain-readout { top: 8px; left: 50%; transform: translateX(-50%); }
    .kf { position: absolute; bottom: 2px; width: 10px; height: 10px; margin-left: -5px; transform: rotate(45deg); z-index: 5; cursor: ew-resize;
      background: var(--color-warning); border: 1px solid rgba(0,0,0,.6); border-radius: 1px; }
    .kf.sel { background: #fff; box-shadow: 0 0 0 2px var(--color-warning); }
    .kf.row { bottom: auto; top: 50%; margin-top: -5px; }
    /* the camera's fixed start and end keyframes: squares pinned inside the ends, not draggable */
    .kf.fixed { cursor: pointer; transform: none; width: 11px; height: 11px; margin-top: -5.5px; border-radius: 2px;
      box-shadow: inset 0 0 0 2px rgba(0,0,0,.35); }
    .kf.fixed.sel { box-shadow: inset 0 0 0 2px rgba(0,0,0,.35), 0 0 0 2px var(--color-warning); }
    .kf.fixed.start { margin-left: 1px; }
    .kf.fixed.end { margin-left: -12px; }
    .span.obj { top: 4px; bottom: 4px; cursor: grab; border-radius: 4px; overflow: visible; }
    .span.obj:hover { filter: brightness(1.1); z-index: 8; }
    .span.obj.dragging { cursor: grabbing; filter: brightness(1.2); z-index: 9; }
    .span { position: absolute; top: 9px; bottom: 9px; border-radius: 3px; background: color-mix(in oklab, var(--clip-scene) 22%, transparent); border: 1px solid color-mix(in oklab, var(--clip-scene) 45%, transparent); cursor: pointer; }
    .span.cam { background: color-mix(in oklab, var(--color-info) 18%, transparent); border-color: color-mix(in oklab, var(--color-info) 45%, transparent); }
    .span.sel { border-color: var(--color-accent-3); }
    .group { display: flex; align-items: center; gap: 6px; height: 100%; padding-left: 10px; font-size: 10px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--clip-scene); }
    .head .grip { color: var(--color-text-muted); cursor: grab; font-size: 13px; margin-right: -2px; }
    .head.scene { cursor: grab; }
    .scene-hint { position: absolute; left: 12px; top: 50%; transform: translateY(-50%); font-size: 11px; color: var(--color-text-muted); white-space: nowrap; }
    .reorder-line { position: absolute; left: 0; right: 0; height: 3px; margin-top: -1.5px; background: var(--color-accent-3); box-shadow: 0 0 6px var(--color-accent-3); z-index: 25; pointer-events: none; }
    .addrow .lane { display: flex; align-items: center; padding-left: 12px; color: var(--color-text-muted); font-size: 11px; }

    svg.links { position: absolute; left: ${HEAD}px; top: ${RULER}px; overflow: visible; pointer-events: none; z-index: 7; }
    svg.links path { fill: none; stroke: var(--color-accent-3); stroke-width: 2; }
    svg.links path.hit { stroke: transparent; stroke-width: 12; pointer-events: stroke; cursor: pointer; }
    svg.links path.sel { stroke: var(--color-text); }
    svg.links path.rubber { stroke-dasharray: 5 4; }
    .badge { position: absolute; z-index: 8; transform: translate(-50%, -50%); padding: 1px 7px; border-radius: 999px; font-size: 10px; font-weight: 600; white-space: nowrap; cursor: pointer;
      background: var(--color-surface-elevated); border: 1px solid var(--color-accent-3); color: var(--color-accent-3); }
    .badge.sel { background: var(--color-accent); color: #fff; border-color: #fff; }

    .playhead { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; z-index: 15; pointer-events: none;
      background: linear-gradient(180deg, var(--color-danger), color-mix(in oklab, var(--color-danger) 40%, transparent));
      box-shadow: 0 0 8px color-mix(in oklab, var(--color-danger) 60%, transparent); }
    .playhead::before { content: ""; position: absolute; top: 0; left: -5px; border: 6px solid transparent; border-top-color: var(--color-danger); }
    .ghost { position: absolute; top: 4px; bottom: 4px; border: 1px dashed var(--color-accent-3); border-radius: 4px; background: color-mix(in oklab, var(--color-accent) 18%, transparent); pointer-events: none; }
    .empty-hint { position: absolute; left: ${HEAD + 20}px; top: ${RULER + 20}px; color: var(--color-text-muted); font-size: 12px; pointer-events: none; }
  `,
];
