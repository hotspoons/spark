# ✦ Spark Media

Fallback-friendly multimedia embeds. A *spark* is ordinary media (images, animated GIFs, video, audio,
GLB models) plus a small JSON timeline. On a page that loads `spark.min.js` (about 32 KB, no
dependencies), the pieces come together as one timed show with layers, tweens, a 3-D scene and synced
sound. On a page without it, people see the plain media one after another, and a spark link is just a link.

**Live demo gallery: <https://hotspoons.github.io/spark/>** (built from `dist/spark-demo.html`, a single
self-contained file). Use the library straight from Pages with
`<script src="https://hotspoons.github.io/spark/spark.min.js"></script>`.

## Spark Editor

**<https://hotspoons.github.io/spark/editor/>** is a timeline editor for building sparks without writing JSON.

- **Media library:** drop in images, GIFs, video, audio, GLB models or a zip of them (every supported file
  inside is imported). You can also click the library so it lights up, then paste copied images, files or a
  link to a media file with Ctrl/⌘ + V, or use its Paste button. Media is kept in the browser's IndexedDB,
  and "Add sample media" loads the demo files.
- **Timeline:**
  - Multiple video and audio tracks, with zoom (Ctrl/⌘ + wheel, the slider, `=`/`-` or Fit) and snapping
    to clip edges, keyframes and the playhead (hold Alt to bypass).
  - Drag clips to move them, between tracks too. Drag their edges to trim. Trimming the start of a video,
    GIF or audio clip moves its in-point, and clips can loop.
  - Split clips with S and duplicate them with Ctrl/⌘ + D.
- **Transitions:** drag from a clip's right-hand node onto another clip to link them, then pick crossfade,
  slide, zoom or cut and a duration. Audio links crossfade.
- **Fades, Foyer-style:** drag the triangles at the top corners of any clip or 3-D object inward to fade in or
  out. Alt+drag changes the curve, and Shift+click clears. Visual clips and objects fade to transparent or to
  a colour (fade to black, white or any colour), and video clips fade their sound too.
- **Sound:** audio clips and the soundtracks of video clips have a level (drag the gain strip along the clip's
  top, or use the inspector's fader) and mute.
  Tracks have a level slider and mute in their header. Video soundtracks are detected on import and drawn as a
  waveform.
- **Themes:** dim, dark (the default), light or auto, from the moon/sun button in the top bar.
- **Keyframes:** press K (or "◆ Key") to key a clip's position, size, scale, rotation and opacity (plus the
  level for video and audio clips) at the playhead. Pick each keyframe's easing. Selecting a keyframe makes the
  inspector and the preview's drag box edit that keyframe.
- **3-D scene:** boxes, spheres, planes and GLB models. Models bring their own embedded textures, and any
  object can be textured with an image, GIF or video. Each is a bar on the timeline that you can move, trim
  (when it appears and disappears), fade and keyframe, plus a keyframed camera.
- **Stacking order:** the order of the track list, top track on top. The 3-D scene is a track too, so drag its
  row above a video to draw 3-D objects over it. Any track reorders by dragging its header.
- **Layout:** drag the bars beside the preview to resize the library and inspector, or hide and show them with
  the top-bar buttons. The layout is remembered.
- **Copy and paste:** Ctrl/⌘+C (or X to cut) a clip or 3-D object, then Ctrl/⌘+V pastes it at the playhead
  with all its settings: fades and their shapes, fade colour, level, mute, loop, in-point, layout and
  keyframes. It goes on the selected track if it fits, else its own track, else the next free one, and
  pasting into another project tab brings its media along. Right-click a lane to paste right there.
- **Segments** (Foyer Studio's start and finish markers): drag on the ruler to mark one (a click still seeks),
  drag its handles to adjust it, or press I and O to set its start and finish at the playhead. Esc while dragging
  cancels. The playhead has its own handle in the ruler for scrubbing, on top of any segment. Shift+Space
  plays just the segment, L loops it, and Export renders only the segment (video or sound).
- **Camera:** the camera always has fixed start and end keyframes (the squares on its row), on the regular
  shot until you change them; key moves in between. The end follows the spark's length.
- **Right-click** anything for its options: clips (split, loop, mute, fades, fade colour), tracks, empty lanes,
  3-D objects, the camera, transitions and library items. 2-D clips can be overlays or pinned in the scene.
- **Preview:** a live Spark player that follows the playhead. Drag or resize the selected clip right on it.
- **Preview the spark (P):** the top bar's Preview button opens a modal player that fills most of the screen.
  It plays from the start or from the playhead, exactly as viewers will see it, with the spark's own controls
  (play, seek, full screen, volume, Explore). Esc closes it.
- **Projects in tabs:** open several projects at once, one tab each (to the right of the top-bar buttons),
  each with its own media, undo history and playhead. **+** starts a new project and **×** closes one; open
  tabs come back next time. New projects are titled from the date and media count ("Spark · Dec 14, 2026 ·
  3 media") until you click the active tab's title to rename it.
- **Shared media library:** media every project can use. Right-click library media or a clip and choose "Add
  to the shared library", or send a render there. Drag shared items into any project like its own media.
- **Saving:** undo/redo, autosave to the browser, a project list, and **`.spark` project files**: one zip
  holding `project.json` and the media, which opens with Project > Open project file (or by dropping it on the
  editor). Older `.spark-project.json` files still open. Closing a tab only asks first when its work would be
  lost (no browser storage, or a failed save), and offers to save a project file.
- **Export:** a self-contained HTML page, a `.spark.json` manifest, a **spark bundle** (a zip of `spark.json`
  plus its media, playable by URL), a **share link**, a **video** or the **sound only** (see below).

### Sharing and the viewer

**<https://hotspoons.github.io/spark/view/>** plays a spark from any of these:

- `?url=https://…/show.spark.json` or `?url=https://…/bundle.zip`. Remote hosts must allow cross-origin
  requests.
- A `#spark=` link (base64url JSON).
- A `#sparkz=` link: compressed bytes of the JSON, or of a whole bundle with media, so the link is the spark.
- A file dropped on the page or chosen there.

In the editor, Export → **Share link…** packs the project into a `#sparkz=` viewer link when it fits (up to
about 2 MB; chat apps may cut long links). For bigger sparks, download the bundle, host it anywhere, and paste
its address to get a `?url=` viewer link.

### Video export

Export → **Video (MP4 / WebM)** renders the spark frame by frame at exact times, so playback hiccups can't
reach the file, and the render can run faster or slower than real time.

- **Pictures:** each frame is drawn onto a canvas by `src/render.js`, which mirrors the player's layout
  exactly: text, images, GIFs and video at the right frame, the 3-D scene, fades and fade colours, and
  world-space layers with true perspective through a WebGL quad.
- **Sound:** mixed offline (`OfflineAudioContext`) with every clip's play window, in-point, loop, level and
  fade.
- **Encoding:** done by the browser's WebCodecs encoders, with H.264, HEVC, AV1 or VP9 video and AAC or Opus
  audio, whichever the browser offers. [Mediabunny](https://mediabunny.dev) packages it as MP4 or WebM.
- **Options:** resolution (stage size, half, 720p, 1080p, 1440p, 4K, double), 24–60 fps, four quality levels, and
  sound on or off, with a progress bar, time left and Cancel.
- **Sound only:** Export → Sound only (or the Format list) renders just the mix as a 48 kHz stereo WAV.
- **Where it goes:** downloaded, added to the shared media library (and optionally this project's media), or
  both, so a render can be reused in other projects.
- **No encoders?** "Frames (zip)" exports every frame as PNG plus the sound as WAV, with the ffmpeg command
  to join them.

Chrome and Edge have every encoder. Safari and recent Firefox can encode video, but their audio encoding is
patchier, and the dialog only offers what the browser can actually do.

The editor is one self-contained HTML file (`dist/editor/index.html`, built from `editor/`). Lit, the Spark
runtime, fonts and sample media are all inlined, so it can be deployed or opened from disk anywhere. Where
browser storage is unavailable (some sandboxed frames), work lasts the session and the editor offers project
files instead. See `THIRD_PARTY.md` for the bundled code it reuses.

## Agent skill

`skills/spark-media/` teaches AI agents to author sparks in code, covering everything the editor can do.
Point an agent at it, or install it wherever your agent loads skills.

- `SKILL.md`: the workflow and the gotchas
- `reference/manifest.md`: the full format
- `reference/recipes.md`: every editor feature as manifest code (tracks, trims, splits, loops, transitions,
  keyframes, text, 3-D objects, camera, overlay or world space, music sync, cues, export)
- `reference/editor-project.md`: projects that open in the Spark Editor
- `examples/`: working sparks and an editor project
- `scripts/spark.mjs` (Node 18+, no dependencies):

```sh
node skills/spark-media/scripts/spark.mjs validate my.spark.json          # check targets, types, units, easings
node skills/spark-media/scripts/spark.mjs pack my.spark.json -o my.html   # one self-contained page (media inlined)
node skills/spark-media/scripts/spark.mjs link my.spark.json              # a #spark= share link
node skills/spark-media/scripts/spark.mjs compile project.json            # editor project (or .spark) -> manifest
node skills/spark-media/scripts/spark.mjs project project.json            # project + media files -> a .spark for the editor
```

`npm run build` refreshes the skill's copy of the runtime (`assets/spark.min.js`) and of the editor's
compiler (`scripts/lib/compile.mjs`).

## Three ways to embed

```html
<!-- 1. Inline: the fallback media *is* the asset list -->
<figure data-spark>
  <img   data-spark-id="poster" src="poster.png" alt="…">
  <video data-spark-id="clip"   src="clip.mp4" controls></video>
  <audio data-spark-id="jingle" src="jingle.mp3" controls></audio>
  <a     data-spark-id="crystal" href="crystal.glb">3-D crystal</a>
  <script type="application/spark+json">{ "size": [960,540], "layers": […], "timeline": […] }</script>
</figure>

<!-- 2. External manifest, or a zip of manifest + media -->
<figure data-spark="show.spark.json"> …fallback media… </figure>
<figure data-spark="show.zip"> …fallback media… </figure>

<!-- 2b. The whole spark inside the attribute: base64 JSON, or a base64 zip of spark.json + media -->
<figure data-spark="data:application/json;base64,eyJzcGFyayI6MSwi…"></figure>
<figure data-spark="data:application/zip;base64,UEsDBBQAAAAAA…"></figure>

<!-- 3. A link anyone can paste: base64url JSON after #spark=, or compressed JSON/zip after #sparkz= -->
<a href="https://example.com/#spark=eyJzaXplIjpb…">Watch the spark</a>
<a href="https://hotspoons.github.io/spark/view/#sparkz=…">Watch the spark (media inside the link)</a>

<script src="spark.min.js"></script>
```

The script also watches for sparks added later (comments, chat, infinite scroll). Set
`window.SPARK_MANUAL = true` to stop it scanning and call `Spark.scan(el)` or `Spark.mount(el)` yourself.
`Spark.encode(manifest)` and `Spark.decode(str)` make and read link hashes.

## Manifest

| key | meaning |
| --- | --- |
| `size` | stage size in px, `[w, h]` (default 960×540). The player scales it to fit. |
| `duration`, `loop` | seconds (default: the end of the last event), and whether it repeats. |
| `background` | stage colour. |
| `assets` | `id → src` or `{ src, type, loop, muted, volume, cors, normalize }`. `src` is a URL, a `data:` URI, or `#name` for the fallback element with `data-spark-id="name"`. Fallback elements are assets even if they aren't listed. Types (`image`, `video`, `audio`, `model`) are guessed from the extension. |
| `layers` | drawn in order. Each has an `id` and one of `asset` (image, GIF or video, with `fit`), `text` (with CSS `style`) or `scene`. Layer props are `x y w h opacity scale rotate visible`. 2-D layers also take `space`, described below. |
| `timeline` | events `{ at, do, target, … }`, described below. |
| `controls` | optional viewer controls: `navigate`, `fullscreen` and `volume`, described below. |

**Scenes** contain `camera {position, target, fov}`, `light [x,y,z]`, `background` and `nodes`. Each node
has an `id`, a `mesh` (`box`, `plane`, `sphere`, or a model asset id), `map` (an image, GIF or video
asset used as its texture), `color`, `unlit`, `position`, `rotation` (radians), `scale` (a number or
`[x,y,z]`) and `opacity`. GLB models are centred and scaled to 1 unit unless the asset sets
`normalize: false`. A node's `color` replaces the model's material colours.

**Events** target a layer `id`, a scene node `layer.node`, `layer.camera`, or an asset:

- `set` with `to: {…}` sets props, including `text`.
- `tween` with `to: {…}`, `dur` and `ease` (`linear in out inOut outBack outBounce outElastic`) animates numbers, vectors and colours.
- `show` and `hide` toggle visibility.
- `play` and `stop` start or stop an audio or video asset on the timeline clock.
- `cue` with a `name` fires a `spark:cue` DOM event on the host, so the page can react.

## Overlay or world: where 2-D layers live

A 2-D layer (image, GIF, video or text) has `"space": "overlay"` by default and stays fixed on the
screen like a HUD. With `"space": "world"` it joins the 3-D scene instead. It is pinned to a plane exactly
where it appears through the camera at the start, then stays at that spot as the camera moves or the viewer
walks around, with true perspective and still as a crisp DOM element. Its own tweens (x, y, scale, rotate,
opacity) keep working within that plane. The options are:

- `depth`: how far in front of the opening camera the plane sits (default: the distance to the camera's `target`)
- `anchor`: the time (in seconds) whose camera pins it, if not 0
- `sceneLayer`: which scene it belongs to, when there are several

World layers are drawn in layer order, so they aren't hidden behind 3-D meshes. A world layer that is partly
behind the camera is hidden.

Several sparks on one page can share media. A `"#name"` source is looked up in the spark's own fallback
first, then anywhere on the page.

## Optional controls

Every spark gets play/pause and a seek bar (Space toggles play when the player has focus). Three more
controls are opt-in. Each source below overrides the one before it:

1. built-in defaults (all off)
2. page defaults: `<meta name="spark-controls" content="fullscreen volume">` or `window.SPARK_DEFAULTS = { controls: {…} }`
3. the spark's manifest: `"controls": { "navigate": { "speed": 2.5 }, "volume": true }` or `["navigate", "volume"]`
4. the embed itself: `data-spark-controls="navigate -volume"` (a leading `-` turns a control off)

- **navigate** makes the 3-D scene walkable. W/S or ↑/↓ move, A/D or ←/→ strafe, Q/E or Insert/Home turn, R/F or PageUp/PageDown fly, and Shift goes faster. Hovering shows a large **Explore** button beside the big play/pause button. It captures the mouse to look around, and Esc lets go. Where the page can't capture the mouse (a sandboxed frame), it falls back to drag-to-look. Clicking the scene only plays and pauses. The authored camera runs until the viewer touches a control, and the ⌖ button hands it back. Options are `speed`, `turn` and `layer` (which scene, when there are several).
- **fullscreen** adds a full-screen button (or press F when navigation is off). The stage letterboxes to fit the screen. Where real full screen isn't allowed (a sandboxed iframe without `allow="fullscreen"`), the player fills the window instead, and Esc or the button restores it.
- **volume** adds mute (or press M) and a volume slider, which scale every asset's own `volume`.

## GIFs follow the clock

Animated GIFs are decoded by the library (`src/gif.js`) and drawn frame by frame, so they pause, seek
and loop with the show, both as 2-D layers and as 3-D textures. A GIF with no `play` event runs from
time 0, while `play` starts it at that event's time. Without the library, GIFs animate on their own as usual.

The timeline is pure: the state at time T comes from folding every event that has started by then.
That makes seeking, scrubbing and looping exact, and media elements are re-synced whenever they
drift more than 0.3 s from the clock.

## Testing

```sh
npm test            # build, then unit tests and browser tests
npm run test:unit   # node --test: timeline, geometry, GIF/GLB readers, zip, spark loading, compiler, project
                    # model, validator, the skill's CLI (no browser needed)
npm run test:e2e    # Playwright (Chromium): rendering/export (frames match the live player, audio mix, MP4/WebM
                    # decode back right), the player (every embed form, timeline, media sync, GIF clock, 3-D,
                    # controls, full screen, Explore, world space) and the editor (library, paste, zip import,
                    # drag-and-drop, moves/snapping, trims, split/undo, links, keyframes, fades, gain, 3-D
                    # objects, context menus, save/open, export, projects and tabs, shared library, settings)
```

The browser tests serve the repository over HTTP (`tests/serve.mjs`, port 4173) and generate their
fixtures in `tests/fixtures/generated/`. First-time setup: `npx playwright install chromium`. CI runs both
suites on every push (`.github/workflows/test.yml`).

## Building

```sh
npm install
npm run build      # dist/spark.min.js, dist/spark-demo.html and dist/editor/index.html
npm run assets     # regenerate the stand-in demo media (needs ffmpeg; FFMPEG=/path/to/ffmpeg)
```

Sources are in `src/`: `spark.js` (discovery and API), `player.js`, `controls.js`, `nav.js`, `icons.js`, `timeline.js`, `world.js`, `assets.js`, `gif.js`,
`scene.js` (WebGL) and `meshes.js` (primitives and the GLB reader). The demo manifests live in `demo/`.

## Limits (v0.1)

- GLB only (no `.gltf` with external files). Base-colour factors and textures are read; normal maps, PBR
  lighting, skins and morph targets aren't.
- Browsers need a click before playing sound, so players start paused with a play button.
- The demo page (`demo/`) has five sparks (a tour, overlay vs world, on the beat, GIF clock, easing) plus the no-plugin view and a link spark. `demo/generate.mjs` writes the two computed manifests. The demo media is generated stand-in material: a gradient, a Mandelbrot dive, a GIF cut from it, a synth jingle and a crystal model.
