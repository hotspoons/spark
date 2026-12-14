# Spark manifest reference (runtime v0.5)

A manifest is one JSON object. Every field is optional unless marked required.

```jsonc
{
  "spark": 1,                       // format version
  "title": "My spark",              // used as the player's accessible label
  "size": [960, 540],               // stage width and height in px. The player scales it to fit and letterboxes in full screen.
  "duration": 12,                   // seconds. Default: the end of the last event (at + dur), else 5.
  "loop": true,                     // restart at the end, otherwise pause there
  "background": "#000",             // stage colour (any CSS colour)
  "controls": { ... },              // optional viewer controls, described below
  "assets": { ... },                // media, described below
  "layers": [ ... ],                // drawn first-to-last (the first is at the back). Required.
  "timeline": [ ... ]               // events, described below
}
```

## Assets

```jsonc
"assets": {
  "photo": "img/photo.jpg",                                   // shorthand: just the src
  "clip":  { "src": "media/clip.mp4", "loop": true, "muted": true, "volume": 0.8 },
  "music": { "src": "https://cdn.example.com/song.mp3" },
  "gem":   { "src": "models/gem.glb", "normalize": true },    // 3-D model
  "anim":  { "src": "data:image/gif;base64,R0lGOD...", "animated": true },
  "blob":  { "src": "blob:https://…", "type": "video" },      // blob: URLs need a type
  "poster": "#poster"                                         // a fallback element on the page (see Embedding)
}
```

| field | meaning |
| --- | --- |
| `src` | **Required.** A URL (relative to the page, or to the manifest for `data-spark="x.json"` and links), a `data:` URI, or `#name`. `#name` is the `src`/`href` of the element with `data-spark-id="name"`, looked up first in the spark's own fallback, then anywhere on the page. |
| `type` | `image` \| `video` \| `audio` \| `model`. Guessed from the extension or `data:` MIME type. Needed for `blob:` and other extensionless URLs. GIFs are `image`. |
| `loop` | Loop the media while it plays (video, audio). |
| `muted` | Start muted (video, audio). The viewer's mute and volume controls apply on top. |
| `volume` | 0–1 base volume. Multiplied by the playing layer's `volume` (fades) and the viewer's slider. |
| `animated` | Treat an image as an animated GIF (needed when the src has no `.gif` or `image/gif`). |
| `normalize` | Models only, default `true`: centre the model and scale its largest side to 1 unit. |
| `cors` | Set `crossorigin="anonymous"`. Needed to use a cross-origin image or video as a 3-D texture (the server must send CORS headers). |

GIFs are decoded by the runtime and drawn on a canvas at the spark's own clock, so they pause, seek and
loop with it.

## Layers

Every layer needs an `id` and exactly one of `asset`, `text` or `scene`.

```jsonc
{ "id": "bg", "asset": "photo", "fit": "cover" },                     // image, GIF or video
{ "id": "music", "asset": "music" },                                  // audio: invisible, but fadeable with `volume`
{ "id": "caption", "text": "Hello", "x": 80, "y": 440, "w": 800, "h": 60,
  "style": { "font": "600 30px/1.2 system-ui", "background": "rgba(0,0,0,.5)", "borderRadius": "999px" } },
{ "id": "world", "scene": { ... } }                                   // a WebGL 3-D scene, described below
```

### Layer properties

All of these are base values, animatable with `set` or `tween` unless marked otherwise.

| prop | default | meaning |
| --- | --- | --- |
| `x`, `y`, `w`, `h` | `0, 0, stage w, stage h` | Box in stage pixels. |
| `opacity` | `1` | 0–1. |
| `scale` | `1` | Scales around the box centre. |
| `rotate` | `0` | Degrees, around the box centre. |
| `visible` | `true` | `show`/`hide` set this. Use `false` for layers that appear later. |
| `text` | | Text layers: the text (newlines allowed). Change it with `set`, not `tween`. |
| `volume` | `1` | Audio/video layers: 0–1, the clip's level, multiplied into the asset's volume. Keyframe it to automate the level. |
| `fade` | `1` | Audio/video layers: 0–1, a second multiplier for fades in and out (so fades never fight `volume` keyframes). The heard level is asset `volume` × layer `volume` × layer `fade` × the viewer's slider. |
| `alpha` | `1` | Any layer: 0–1, multiplied into `opacity` when drawn. Fades in and out go here so they never fight `opacity` keyframes or transitions. |
| `fit` | `cover` | Not animatable. Media layers: CSS `object-fit` (`cover`, `contain`, `fill`, `none`, `scale-down`). |
| `style` | | Not animatable. A CSS style object (camelCase keys) applied to the layer element. |
| `space` | `overlay` | Not animatable. `overlay` stays on screen. `world` pins the 2-D layer into the 3-D scene (see below). |
| `depth`, `anchor`, `sceneLayer` | | Not animatable. World-space options, described below. |

Text layers are a centred flexbox with defaults of `font: 800 56px/1.1 system-ui`, white text, a soft
shadow and `white-space: pre-line`. Override any of these in `style`. Useful keys are `fontSize`, `font`,
`fontWeight`, `fontFamily`, `color`, `textAlign`, `justifyContent` (`flex-start` for left-aligned),
`alignItems`, `background`, `borderRadius`, `padding`, `textShadow: "none"` and `letterSpacing`. Web fonts
must already be loaded by the page.

### World space

`"space": "world"` pins a 2-D layer onto a plane in the scene. The plane sits exactly where the layer
appears through the camera at time `anchor` (default 0), `depth` units in front of that camera (default:
the distance to the camera's `target`). Afterwards it moves, scales and foreshortens with the camera,
including when the viewer navigates. It stays a crisp DOM element, and its own tweens keep working within
the plane.

`sceneLayer` picks which scene it belongs to, when there are several. World layers draw in layer order
(meshes don't hide them), and they hide while any corner is behind the camera.

## Scenes

```jsonc
{ "id": "world", "opacity": 1, "scene": {
    "background": "#0b0614",                 // omit for transparent (layers below show through)
    "light": [0.4, 0.8, 1],                  // directional light direction
    "camera": { "position": [0, 0.3, 4.2], "target": [0, 0, 0], "fov": 45 },
    "nodes": [
      { "id": "screen", "mesh": "plane", "map": "clip", "unlit": true, "position": [0, 0.2, -0.6], "rotation": [0, 0.25, 0], "scale": [2.4, 1.35, 1] },
      { "id": "cube", "mesh": "box", "map": "anim", "position": [-1.7, -0.7, 0.4], "rotation": [0.4, 0.6, 0], "scale": 0.7 },
      { "id": "gem", "mesh": "gem", "color": "#ffd27a", "position": [1.5, -0.5, 0.8] },
      { "id": "moon", "mesh": "sphere", "color": [0.55, 0.83, 1], "opacity": 0.9 }
    ] } }
```

- **Scene layers** take the layer props (`x y w h opacity visible …`), so a scene can fill only part of the stage.
- **The camera** is right-handed with +y up, looking from `position` to `target`, with a vertical `fov` in
  degrees (default 50). Defaults are `[0,0,4]` → `[0,0,0]`.
- **Node `mesh`:**
  - `box` is a 1×1×1 cube.
  - `plane` is 1×1, facing +z. Scale it like `[1.78, 1, 1]` for 16:9 video.
  - `sphere` has diameter 1.
  - Anything else is a model asset id (GLB, centred and sized to 1 unit unless `normalize: false`).
- **Node `map`:** an image, GIF or video asset used as the texture. Video textures move only after a
  `play` event for that asset. Give them `"muted": true` if they shouldn't be heard.
- **Node `color`:** hex or `[r, g, b(, a)]` from 0 to 1. It tints the texture, and it **replaces** a model's
  own material colours. Leave it out to keep a model's colours.
- **Other node fields:**
  - `unlit` uses full brightness with no shading. Use it for screens and video.
  - `rotation` is Euler angles in **radians**, applied X, then Y, then Z.
  - `scale` is a number or `[x, y, z]`.
  - `opacity`, `alpha` (a fade multiplier) and `visible` work as on layers. `show` and `hide` events give a node a time span.
- **Supported:** GLB only, with node transforms, `baseColorFactor` colours and embedded base-colour textures
  (PNG/JPEG/WebP, any texture-coordinate format). Normal maps, PBR lighting, skins and morph targets aren't
  supported. A node's `color` tints a textured model (white keeps it as authored). Leave `color` out to keep
  the model's own materials.

## Timeline events

```jsonc
{ "at": 1.5, "do": "tween", "target": "title", "dur": 0.8, "ease": "outBack", "to": { "opacity": 1, "y": 120 } }
```

| `do` | fields | effect |
| --- | --- | --- |
| `set` | `target`, `to` | Sets props instantly at `at`. |
| `tween` | `target`, `to`, `dur`, `ease` | Animates from the current values to `to` over `dur` seconds (default ease `inOut`). |
| `show` / `hide` | `target` | `visible = true` or `false`. |
| `play` | `target` (asset id), `from` | Starts the media at `at`, `from` seconds into the file (a trim in-point, default 0). |
| `stop` | `target` (asset id) | Stops it. A stopped GIF shows frame 0. |
| `cue` | `name` | Fires a `spark:cue` DOM event on the host (`event.detail = { name, at, player }`) as playback passes it. |

**Targets:**
- `set`, `tween`, `show` and `hide` take a layer id, `"<sceneLayerId>.<nodeId>"` or `"<sceneLayerId>.camera"`.
- `play` and `stop` take an asset id.

**Animatable props:**
- layers: `x y w h opacity scale rotate volume fade alpha`, plus `text` and `visible` with `set`
- nodes: `position rotation scale color opacity alpha`, plus `mesh`, `map`, `unlit` and `visible` with `set`
- cameras: `position target fov`

**Eases:** `linear`, `in`, `out`, `inOut` (cubic), `outBack` (overshoot), `outBounce` and `outElastic`.

**Evaluation:**
- Events are sorted by `at`, and ties keep their array order. The state at time T is the base state with
  every event with `at ≤ T` applied in order.
- A tween interpolates from the value it finds when it starts, so chained tweens work like keyframes.
- Numbers lerp, arrays lerp per element (a number tweened to an array broadcasts), colours lerp as RGBA,
  and strings or booleans switch when the tween ends.

**Media clock:**
- An asset that has had a `play` at time `a` with `from: f` and no later `stop` plays at media time
  `T − a + f`. Its element is re-seeked when it drifts more than 0.3 s.
- Without `loop`, it pauses once the file ends.
- An asset with no `play` events at all stays at its first frame, except GIFs, which then animate from time 0.

## Controls

```jsonc
"controls": { "navigate": { "speed": 2.5, "turn": 1.8, "layer": "world" }, "fullscreen": true, "volume": true }
// or: "controls": ["navigate", "volume"]
```

| control | adds |
| --- | --- |
| `navigate` | An **Explore** button over the scene. It captures the mouse to look around, with drag-to-look where pointer lock is blocked; Esc leaves. Keys go by physical position (`KeyboardEvent.code`), so they work on Dvorak and AZERTY. W/S or ↑/↓ move, A/D or ←/→ strafe, Q/E or Insert/Home turn, R/F or PageUp/PageDown fly, and Shift goes faster. The authored camera runs until the viewer moves, and the ⌖ button restores it. Options: `speed` (units/s), `turn` (rad/s), `layer` (scene id). |
| `fullscreen` | A full-screen button (F when not navigating). Where real full screen is blocked, the player fills the window instead. |
| `volume` | Mute (M) and a volume slider. |

Every player has play/pause (Space, a click on the stage, a big centre button) and a seek bar.

**Precedence, lowest first:** built-in defaults (all off) < page defaults (`<meta name="spark-controls" content="fullscreen volume">` or `window.SPARK_DEFAULTS = { controls: {...} }`) < the manifest < the embed's `data-spark-controls="navigate -volume"` (a leading `-` turns one off).

## Embedding

```html
<!-- 1. Inline. The fallback media doubles as the asset list: "#poster" refers to data-spark-id="poster". -->
<figure data-spark>
  <img   data-spark-id="poster" src="poster.png" alt="…">
  <video data-spark-id="clip"   src="clip.mp4" controls muted playsinline></video>
  <audio data-spark-id="music"  src="music.mp3" controls></audio>
  <a     data-spark-id="gem"    href="gem.glb" download>3-D model</a>
  <script type="application/spark+json">{ "assets": { "poster": "#poster", "clip": "#clip", ... }, ... }</script>
  <figcaption>Shown with or without the player.</figcaption>
</figure>

<!-- 2. External manifest (fetched; relative asset URLs resolve against it), or a zip of manifest + media -->
<figure data-spark="show.spark.json"> …fallback media… </figure>
<figure data-spark="show.zip"> …fallback media… </figure>

<!-- 2b. The whole spark in the attribute: base64 JSON (data:application/json or data:text/plain,
     base64 or percent-encoded), or a base64 zip holding spark.json and the media it names by relative path -->
<figure data-spark="data:application/json;base64,eyJzcGFyayI6MSwi…"></figure>
<figure data-spark="data:application/zip;base64,UEsDBBQAAAAAA…"></figure>

<!-- 3. A link that's a player where the script runs, and a plain link anywhere else:
     #spark=  base64url of the manifest JSON
     #sparkz= base64url of deflate-raw-compressed bytes: the JSON, or a zip of spark.json + media -->
<a href="https://example.com/#spark=BASE64URL_OF_THE_MANIFEST_JSON">Watch</a>

<!-- The Spark viewer plays any of these as a page of its own:
     https://hotspoons.github.io/spark/view/?url=<.spark.json or .zip URL>   …/view/#spark=…   …/view/#sparkz=… -->

<script src="https://hotspoons.github.io/spark/spark.min.js"></script>
```

- In a zip, the manifest is `spark.json`, `manifest.json`, a `*.spark.json`, or the only `.json` file. Asset paths
  are relative to it inside the zip, and the player unpacks them in the browser.
- Elements with `data-spark-id` become assets even when the manifest doesn't list them.
- `data-spark-off` keeps an embed as plain media.
- Sparks added later (comments, chat messages) are picked up automatically by a MutationObserver.
- Without JavaScript, the fallback children render as normal media and the `<script type="application/spark+json">` stays inert.
- The player injects its stylesheet into the document, or into the host's shadow root inside web components.

## Runtime API

```js
window.Spark = { mount(el), scan(root?), encode(manifest), decode(str), decodeLink(href), toDataUri(manifest), Player, VERSION }
// decodeLink: async, reads #spark= or #sparkz= from a URL into a manifest
// encode/decode: base64url for #spark= links; toDataUri: "data:application/json;base64,…" for data-spark
// window.SPARK_MANUAL = true before the script loads: no automatic scanning.
const player = await Spark.mount(figureEl);        // or new Spark.Player(manifest, hostEl, { base, ui: false })
player.play(); player.pause(); player.seek(3.2);   // player.T = current time, player.duration
player.destroy();                                  // stops media and frees the WebGL contexts
hostEl.addEventListener("spark:ready", e => …);    // e.detail.player
hostEl.addEventListener("spark:cue", e => console.log(e.detail.name, e.detail.at));
```

`ui: false` hides the player's own controls, for hosts that drive it themselves (the editor's preview
works this way).
