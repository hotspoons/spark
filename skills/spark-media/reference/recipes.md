# Recipes: every Spark Editor feature, in code

The editor compiles its projects into manifests with exactly these patterns (see `editor/src/compile.js`,
copied here as `scripts/lib/compile.mjs`). The examples assume a 960×540 stage.

## Project settings

| editor | manifest |
| --- | --- |
| Stage size and presets (16:9 960×540, HD 1280×720, 1:1 720×720, 9:16 540×960, 4:3 800×600, 21:9 1260×540) | `"size": [w, h]` |
| Length, and Fit (length = where the last clip ends) | `"duration"` = the latest `start + dur` |
| Background | `"background": "#000000"` |
| Loop button | `"loop": true` |
| Viewer controls: full-screen button, mute and volume, Explore | `"controls": { "fullscreen": true, "volume": true, "navigate": true }` |

## Tracks, clips and stacking

Tracks are stacking order. The editor's top track draws on top, so its clips are the **last** layers. The 3-D
scene has a track of its own (`"type": "scene"`), so the scene layer goes wherever that track sits. By default
that's under the video tracks (first layer). Drag it above a video track and it comes after that track's
layers. Each clip is a layer that starts hidden and is shown for its time span:

```jsonc
"layers": [
  { "id": "scene", "scene": { ... } },                       // 3-D scene (if any), at the back
  { "id": "c1", "asset": "c1", "x": 0, "y": 0, "w": 960, "h": 540, "fit": "cover", "visible": false },  // bottom track
  { "id": "t1", "text": "Title", "x": 96, "y": 216, "w": 768, "h": 108, "visible": false,
    "style": { "fontSize": "56px", "fontWeight": "800", "color": "#ffffff" } }                         // top track
],
"timeline": [
  { "at": 0, "do": "show", "target": "c1" },  { "at": 5, "do": "hide", "target": "c1" },
  { "at": 0.5, "do": "show", "target": "t1" }, { "at": 3.5, "do": "hide", "target": "t1" }
]
```

- **Skip the `hide`** when a clip runs to the end of the spark.
- **Muted audio track:** add `"muted": true` to its assets.
- **Hidden video track:** leave its layers out.
- **Fitting media into the stage:** the editor places a new clip's box at the media's own size, scaled down
  to fit and centred. For a 640×360 image on 960×540 that's `x:0 y:0 w:960 h:540`.

## Media clips: play, trim, loop

A video, GIF or audio clip on the timeline from `start` to `start + dur` that plays its file from `in`:

```jsonc
"assets": { "v1": { "src": "clip.mp4" } },
"layers": [ { "id": "v1", "asset": "v1", "fit": "cover", "visible": false } ],
"timeline": [
  { "at": 2, "do": "show", "target": "v1" },
  { "at": 2, "do": "play", "target": "v1", "from": 1.25 },   // trim in-point: start 1.25 s into the file
  { "at": 6, "do": "stop", "target": "v1" },                 // trim out-point: plays 1.25 → 5.25 s of the file
  { "at": 6, "do": "hide", "target": "v1" }
]
```

- **Trimming the end** is just an earlier `stop`. Without `loop`, a clip can't run past `fileLength − from`
  (the media pauses on its last frame).
- **Loop the media** (looping GIFs, or a video or audio bed longer than its file): add `"loop": true` to the
  asset, then make the clip as long as you like.
- **GIFs** use the same `play`, `from` and `stop`. A GIF with no `play` at all just animates from time 0.
- **Audio clips** are layers too, which is what lets you fade them:
  ```jsonc
  "assets": { "a1": { "src": "music.mp3" } },
  "layers": [ { "id": "a1", "asset": "a1", "volume": 1 } ],
  "timeline": [ { "at": 0, "do": "play", "target": "a1", "from": 0 }, { "at": 6, "do": "stop", "target": "a1" } ]
  ```
- **Levels** multiply: the **track level** goes on each of its clips' assets (`"volume"`), and **mute** is the
  asset's `"muted"` (track muted, or this clip muted). The **clip level** is the layer's `volume`. Video clips'
  soundtracks work exactly like audio clips: the video layer takes `volume` and `fade` too.
- **Fade in and out** use the layer's `fade`, linearly:
  ```jsonc
  // clip 0–6 s, fade in 1 s, fade out 1.5 s
  { "at": 0,   "do": "set",   "target": "a1", "to": { "fade": 0 } },
  { "at": 0,   "do": "tween", "target": "a1", "dur": 1,   "ease": "linear", "to": { "fade": 1 } },
  { "at": 4.5, "do": "tween", "target": "a1", "dur": 1.5, "ease": "linear", "to": { "fade": 0 } }
  ```
- **Level automation:** keyframe `volume` (tweens on the layer), independent of the fades.

## Split, duplicate, nudge

- **Split at time S:** two clips. Each asset belongs to one layer, so the right-hand piece gets its own
  asset with the same `src`, and its `from` moves on by `S − start`:
  ```jsonc
  "assets": { "v1a": { "src": "clip.mp4" }, "v1b": { "src": "clip.mp4" } },
  "timeline": [
    { "at": 0, "do": "show", "target": "v1a" }, { "at": 0, "do": "play", "target": "v1a", "from": 0 },
    { "at": 2, "do": "hide", "target": "v1a" }, { "at": 2, "do": "stop", "target": "v1a" },
    { "at": 2, "do": "show", "target": "v1b" }, { "at": 2, "do": "play", "target": "v1b", "from": 2 },
    { "at": 5, "do": "hide", "target": "v1b" }, { "at": 5, "do": "stop", "target": "v1b" }
  ]
  ```
  Keyframes after S move to the right-hand piece, with times shifted by `−(S − start)`.
- **Duplicate:** a copy with a new asset id (same `src`) placed right after the original.
- **Nudge or move:** change every `at` that belongs to the clip by the same amount.

## Layout and keyframes

A clip's box, scale, rotation and opacity are its layer's base props. Keyframes become a **chain of tweens**.
There's an implicit keyframe at the clip's start holding the base values, and each keyframe tweens from the
previous one, using that keyframe's ease. Keyframe times are relative to the clip's start.

```jsonc
// Text clip at 0.5–3.5 s. Keys at t=0 (base values) and t=2 (y 60, scale 1.4), ease inOut.
{ "id": "t1", "text": "Your text", "x": 96, "y": 216, "w": 768, "h": 108, "opacity": 1, "scale": 1, "rotate": 0, "visible": false },
// timeline:
{ "at": 0.5, "do": "show", "target": "t1" },
{ "at": 0.5, "do": "tween", "target": "t1", "dur": 0.001, "ease": "inOut", "to": { "x": 96, "y": 216, "w": 768, "h": 108, "opacity": 1, "scale": 1, "rotate": 0 } },
{ "at": 0.5, "do": "tween", "target": "t1", "dur": 2, "ease": "inOut", "to": { "y": 60, "scale": 1.4 } },
{ "at": 3.5, "do": "hide", "target": "t1" }
```

- **Keyframeable props:** clips `x y w h opacity scale rotate` (video clips add `volume`), audio clips `volume`, 3-D objects
  `position rotation scale color opacity`, and the camera `position target fov`.
- **Eases:** `linear in out inOut outBack outBounce outElastic`.
- **Hand-written sparks** can skip the zero-length first tween. Start from the base props and chain.

## Fades (the corner triangles)

Every clip and 3-D object has a fade in and a fade out, set by dragging the triangles at its top corners on
the timeline (Alt+drag cycles the curve, Shift+click clears). Curves compile to eases: `linear`, `fast` →
`out`, `slow` → `in`, `smooth` → `inOut`.

```jsonc
// Picture fade to transparent: the layer's alpha (clip 2–6 s, in 1 s fast, out 0.5 s linear)
{ "at": 2,   "do": "set",   "target": "c1", "to": { "alpha": 0 } },
{ "at": 2,   "do": "tween", "target": "c1", "dur": 1,   "ease": "out",    "to": { "alpha": 1 } },
{ "at": 5.5, "do": "tween", "target": "c1", "dur": 0.5, "ease": "linear", "to": { "alpha": 0 } }

// Fade to (or from) a colour: a solid layer right above the clip, with the same box (and box keyframes)
{ "id": "c1__fade", "text": "", "x": 0, "y": 0, "w": 960, "h": 540, "opacity": 0, "visible": false, "style": { "background": "#000000", "textShadow": "none" } },
{ "at": 2,   "do": "show",  "target": "c1__fade" },
{ "at": 2,   "do": "set",   "target": "c1__fade", "to": { "opacity": 1 } },
{ "at": 2,   "do": "tween", "target": "c1__fade", "dur": 1, "to": { "opacity": 0 } },      // fade in from black
{ "at": 5.5, "do": "tween", "target": "c1__fade", "dur": 0.5, "to": { "opacity": 1 } },    // fade out to black
{ "at": 6,   "do": "hide",  "target": "c1__fade" }
```

- **Sound:** audio clips fade their layer's `fade` the same way. Video clips fade both picture and sound.
- **3-D objects:** fade their node's `alpha`, or for a colour, tween the node's `color` to that colour and
  back.
- **Crossfades:** overlap two clips and fade one out while the other fades in (to transparent), or link
  them with a crossfade transition.

## Text clips

The editor's text style maps to CSS:

| editor | `style` |
| --- | --- |
| size | `fontSize: "56px"` |
| weight Regular/Semibold/Bold | `fontWeight: "400"`, `"600"` or `"800"` |
| align left/centre/right | `textAlign` plus `justifyContent: "flex-start"`, `"center"` or `"flex-end"` |
| colour | `color: "#ffffff"` |
| backing | `background: "rgba(0,0,0,.55)", borderRadius: "10px", padding: "0 18px"` |
| drop shadow off | `textShadow: "none"` |

Change the words over time with `{ "do": "set", "target": "t1", "to": { "text": "Next line" } }`.

## Transitions (links between clips)

A link from clip A to clip B runs **when B starts** (`at = B.start`) for `dur` seconds. A is held (shown,
and its media playing) until `B.start + dur`, even if it would have ended sooner. So push A's `hide` and
`stop` to `max(A.end, B.start + dur)`. Put the transition events **after** the clips' own events, so they
win at the same instant.

```jsonc
// crossfade (A → B, 1 s at B.start = 3)
{ "at": 3, "do": "set",   "target": "B", "to": { "opacity": 0 } },
{ "at": 3, "do": "tween", "target": "B", "dur": 1, "to": { "opacity": 1 } },        // B's own opacity
{ "at": 3, "do": "tween", "target": "A", "dur": 1, "to": { "opacity": 0 } },

// slide (B enters from the right, A exits left)
{ "at": 3, "do": "set",   "target": "B", "to": { "x": 960 } },                      // B.x + stage width
{ "at": 3, "do": "tween", "target": "B", "dur": 1, "ease": "out", "to": { "x": 0 } },     // B.x
{ "at": 3, "do": "tween", "target": "A", "dur": 1, "ease": "out", "to": { "x": -960 } },  // A.x − stage width

// zoom (B grows in, A blows past)
{ "at": 3, "do": "set",   "target": "B", "to": { "opacity": 0, "scale": 0.6 } },    // B.scale × 0.6
{ "at": 3, "do": "tween", "target": "B", "dur": 1, "ease": "out", "to": { "opacity": 1, "scale": 1 } },
{ "at": 3, "do": "tween", "target": "A", "dur": 1, "ease": "in",  "to": { "opacity": 0, "scale": 1.4 } },  // A.scale × 1.4

// cut: nothing extra (A ends, B starts)

// audio crossfade (audio clips are layers; it uses their fade)
{ "at": 3, "do": "set",   "target": "B", "to": { "fade": 0 } },
{ "at": 3, "do": "tween", "target": "B", "dur": 1, "ease": "linear", "to": { "fade": 1 } },
{ "at": 3, "do": "tween", "target": "A", "dur": 1, "ease": "linear", "to": { "fade": 0 } }
```

**Other transitions** follow the same pattern. Any prop works: rotate for a spin, y for a push up, or w and h
for an iris-like squeeze with `fit: "cover"`.

## The 3-D scene: objects

Editor objects are scene nodes. The editor shows rotation in degrees; the manifest takes **radians**
(`deg × π / 180`).

```jsonc
{ "id": "scene", "scene": {
    "light": [0.4, 0.8, 1],
    "camera": { "position": [0, 0.3, 4], "target": [0, 0, 0], "fov": 50 },
    "nodes": [
      { "id": "o1", "mesh": "box", "color": "#ffb347", "position": [-1.4, 0, 0], "rotation": [0, 0, 0], "scale": 1, "opacity": 1 },
      { "id": "o2", "mesh": "glb_gem", "color": "#ffffff", "position": [0, 0, 0], "rotation": [0, 0.785, 0], "scale": 1 },
      { "id": "o3", "mesh": "plane", "map": "tex_o3", "unlit": true, "position": [1.4, 0, 0], "scale": [1.78, 1, 1] }
    ] } }
"assets": { "glb_gem": { "src": "gem.glb", "type": "model" },
            "tex_o3": { "src": "clip.mp4", "type": "video", "loop": true, "muted": true } }
"timeline": [ { "at": 0, "do": "play", "target": "tex_o3" } ]      // video textures need a play
```

- **Shapes:** `box`, `sphere` and `plane`, or a GLB model asset.
- **Textures:** an image, GIF or video asset as `map`. The editor gives each textured object its own
  looping, muted asset (`tex_<objectId>`).
- **Colour, unlit and opacity** are node fields.
- **Object keyframes** use absolute times. They chain from the base values from time 0:
  ```jsonc
  { "at": 0, "do": "tween", "target": "scene.o1", "dur": 4, "ease": "inOut", "to": { "position": [1, 0.5, 0], "rotation": [0, 3.1416, 0] } },
  { "at": 4, "do": "tween", "target": "scene.o1", "dur": 2, "ease": "outBounce", "to": { "scale": 1.6, "color": "#ff7ab8" } }
  ```
- **Continuous spin:** one linear tween to a large angle, such as `{ "rotation": [0, 12.566, 0] }` over the
  whole duration (two turns).

**Object time spans:** an object can appear and disappear like a clip. Give its node `"visible": false` and
add `{ "at": start, "do": "show", "target": "scene.o1" }` and `{ "at": end, "do": "hide", ... }`. In editor
projects, objects have `start` and `dur`, and their keyframe times count from `start`.

## The camera

```jsonc
{ "at": 0, "do": "tween", "target": "scene.camera", "dur": 4, "ease": "inOut", "to": { "position": [1.6, 0.6, 3.6] } },
{ "at": 4, "do": "tween", "target": "scene.camera", "dur": 4, "ease": "inOut", "to": { "position": [-1.4, 0.2, 3.8], "target": [0, 0.3, 0], "fov": 40 } }
```

- **Orbit:** chain tweens through points around the target. Each segment is a straight line, so use 6–8
  segments for a smooth circle.
- **Let viewers explore:** `"controls": { "navigate": true }`. They take over from the authored camera
  whenever they move.

## Overlay or world space

| editor "Space" | manifest |
| --- | --- |
| Overlay: stays on screen | (default) |
| World: pinned in the 3-D scene, with Depth d | `"space": "world", "depth": d` (default: the camera-to-target distance) |

Labels that stay beside a 3-D object as the camera moves are world layers. A HUD or title is an overlay.
`anchor` pins the layer using the camera at a later time instead of time 0.

## Music sync

Put events on the beat. Generate them in code for long pieces, as with `demo/generate.mjs` in the Spark
repository. With `bpm` and an offset to the first beat:

```js
const beat = 60 / bpm, events = [];
for (let i = 0; i * beat < duration; i++) {
  const at = +(offset + i * beat).toFixed(3);
  events.push({ at, do: "tween", target: "scene.gem", dur: 0.06, ease: "out", to: { scale: 1.3 } },
              { at: +(at + 0.06).toFixed(3), do: "tween", target: "scene.gem", dur: beat * 0.7, ease: "out", to: { scale: 1 } });
}
```

## Cues for the host page

`{ "at": 6, "do": "cue", "name": "halfway" }`, then `figure.addEventListener("spark:cue", e => …)` on the
page (`e.detail.name`, `e.detail.at`). Use cues to sync page UI, analytics or a quiz with the spark.

## Export (the editor's Export menu)

| editor | in code |
| --- | --- |
| Self-contained HTML page | `node scripts/spark.mjs pack my.spark.json -o my.html`. The editor itself inlines media straight into the manifest; `pack` puts it in fallback elements, so the page also works without JavaScript. |
| Spark manifest (.spark.json) | The JSON you wrote. To run it outside this folder, inline the media with `pack --no-fallback` or host the files. |
| Project file | See `editor-project.md`. |
