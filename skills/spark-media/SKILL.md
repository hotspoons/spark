---
name: spark-media
description: Author Spark Media "sparks" in code. A spark is a fallback-friendly multimedia embed with images, GIFs, video, audio, text and a WebGL 3-D scene (primitives, GLB models, a camera) on one timeline with keyframed tweens, trims, transitions, cues and optional walk-around, full-screen and volume controls. Use this when asked to make a spark, an animated or interactive embed, a slideshow or "flash-style" animation, a music-synced visual, a 3-D scene with labels, or a self-contained HTML media page; when editing a .spark.json manifest or a Spark Editor project (.spark); or when packing or exporting a spark into one HTML file or a #spark= link.
---

# Spark Media

A **spark** is plain media (images, GIFs, video, audio, GLB models) plus a JSON **manifest** that composes
it. `spark.min.js` (about 33 KB, no dependencies) turns the manifest into a player. Without the script,
viewers see the plain media, so nothing is lost.

Everything the Spark Editor (https://hotspoons.github.io/spark/editor/) can do, a manifest can do. You
write the JSON directly. No MCP server or build step is needed.

## Files in this skill

| file | read it when |
| --- | --- |
| `reference/manifest.md` | you need the exact format: assets, layers, scenes, events, controls, embedding, runtime API |
| `reference/recipes.md` | you're doing anything the editor does: tracks, trims, splits, loops, transitions, keyframes, text, 3-D objects, camera moves, overlay or world space, audio fades, music sync, export |
| `reference/editor-project.md` | a human wants to keep editing your work in the Spark Editor, or you were given a `.spark` project file |
| `examples/*.spark.json` | you want a working starting point (copy one and change it) |
| `scripts/spark.mjs` | validating, packing to one HTML file, making a link, or compiling and bundling editor projects (`.spark`) |
| `assets/spark.min.js` | the runtime, for pages you assemble yourself |

## Workflow

1. **Plan the stage and the clock.** Pick `size` (default `[960, 540]`), `duration` and whether it
   loops. Times are seconds, positions are stage pixels, and 3-D units are scene units.
2. **List the assets** (`"assets": { id: src }`). A source can be a relative path, a URL, a `data:` URI, or
   `"#name"` for a fallback element on the page.
3. **Stack the layers** bottom to top. Usually that's an optional `scene` layer first, then images/video,
   then text. Each layer starts from its base props. Give a layer `"visible": false` if it should appear later.
4. **Write the timeline.**
   - `show`/`hide` set when things are on screen.
   - `play` (with `from` for trims) and `stop` set when media runs.
   - `tween`s animate props with an easing. Use one tween per keyframe segment.
   - `cue`s tell the host page that something happened.
5. **Validate:** `node scripts/spark.mjs validate my.spark.json`. Fix every error and read the warnings.
   Common catches: videos that never `play`, rotations in degrees instead of radians, and tweening `text`.
6. **Deliver:**
   - **one self-contained HTML file:** `node scripts/spark.mjs pack my.spark.json -o my.html` (media is
     inlined and the page still works without JavaScript)
   - **an embed** for an existing page: a `<figure data-spark>` with fallback media and the manifest in a
     `<script type="application/spark+json">`, plus `<script src="https://hotspoons.github.io/spark/spark.min.js">`
   - **one attribute:** `node scripts/spark.mjs inline my.spark.json [--zip]` prints
     `<figure data-spark="data:application/json;base64,…">` (or a base64 zip of manifest + media), for places
     that take pasted HTML. Keep media small, since everything is base64.
   - **a link** for the Spark viewer: `node scripts/spark.mjs link my.spark.json` (the assets must be absolute
     URLs), or `link --zip` to pack local media into a compressed `#sparkz=` link
   - **a hosted bundle:** `inline --zip` produces a zip of `spark.json` plus media. Host it and share
     `https://hotspoons.github.io/spark/view/?url=<its URL>`.
   - **an editor project** a human can open: a `.spark` bundle (see `reference/editor-project.md`)

## A minimal spark

```json
{
  "spark": 1, "title": "Hello", "size": [960, 540], "duration": 6, "loop": true, "background": "#101018",
  "controls": { "fullscreen": true, "volume": true },
  "assets": { "bg": "photo.jpg", "music": "loop.mp3" },
  "layers": [
    { "id": "bg", "asset": "bg", "fit": "cover" },
    { "id": "title", "text": "Hello, spark", "opacity": 0, "scale": 0.8, "style": { "fontSize": "88px" } }
  ],
  "timeline": [
    { "at": 0, "do": "play", "target": "music" },
    { "at": 0, "do": "tween", "target": "bg", "dur": 6, "ease": "linear", "to": { "scale": 1.15 } },
    { "at": 0.5, "do": "tween", "target": "title", "dur": 1, "ease": "outBack", "to": { "opacity": 1, "scale": 1 } },
    { "at": 5, "do": "tween", "target": "title", "dur": 0.8, "to": { "opacity": 0 } }
  ]
}
```

## Rules that trip people up

- **State at time T is a fold** of every event with `at ≤ T`, in order (ties keep array order). A tween
  starts from whatever the value is when it begins. Seeking and looping are always exact.
- **Tween what's numeric:** x, y, w, h, opacity, scale, rotate and volume on layers; position, rotation,
  scale, color and opacity on scene nodes; position, target and fov on cameras. Arrays and colors tween
  per element. Use `set` for `text`, `visible`, `mesh` and `map`.
- **Units:** layer `rotate` is in **degrees**, scene `rotation` is in **radians**, and positions are stage
  pixels (layers) or scene units (nodes).
- **Media only runs between `play` and `stop`.** Video without a `play` shows its first frame. GIFs without
  any `play` animate from 0. Audio needs `play`.
- **A media asset belongs to one layer.** To show the same file twice (a split, a duplicate), declare two
  assets with the same `src`.
- **Browsers block sound until a click.** Players start paused with a play button. Don't promise autoplay.
- **Stacking is layer order.** To draw a scene over a video, put the scene layer after the video layer.
- **World-space layers** (`"space": "world"`) need a scene layer. They pin where the opening camera sees
  them and are drawn in layer order, so they aren't hidden behind meshes.
