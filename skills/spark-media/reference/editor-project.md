# Spark Editor projects

Write a **project** instead of (or as well as) a manifest when a person should keep editing your work in the
Spark Editor (https://hotspoons.github.io/spark/editor/). You hand them a **`.spark` file**: a zip holding
`project.json` plus `media/<mediaId>/<file name>` for each media item. They open it with **Project > Open project
file** (or drop it on the editor), and it lands in their browser's storage with the media included. The editor
saves the same `.spark` format.

```sh
node scripts/spark.mjs project my.project.json -o my.spark     # bundle project.json + each media "file" into a .spark
node scripts/spark.mjs compile my.spark -o my.spark.json       # the manifest the editor would export (also takes project.json)
node scripts/spark.mjs pack my.spark.json -o my.html           # then one self-contained page
```

Older `.spark-project.json` files (a single JSON with `mediaData: { id: dataURI }`) still open in the editor.

## Format (`"format": "spark-editor/1"`)

```jsonc
{
  "format": "spark-editor/1",
  "id": "p_demo1",                        // any unique string. Opening a file with the same id replaces that project.
  "title": "My spark",                    // omit it (or set "autoTitle": true) for the editor's "Spark · <date> · <n> media" title
  "size": [960, 540], "duration": 10, "background": "#000000", "loop": true,
  "controls": { "fullscreen": true, "volume": true, "navigate": false },
  "media": [                              // the library
    { "id": "m_photo", "name": "photo.jpg", "type": "image", "file": "media/photo.jpg", "width": 1280, "height": 720 },
    { "id": "m_clip",  "name": "clip.mp4",  "type": "video", "file": "media/clip.mp4",  "width": 480, "height": 270, "duration": 5 },
    { "id": "m_anim",  "name": "loop.gif",  "type": "gif",   "file": "media/loop.gif",  "width": 200, "height": 113, "duration": 2 },
    { "id": "m_song",  "name": "song.mp3",  "type": "audio", "file": "media/song.mp3",  "duration": 6 },
    { "id": "m_gem",   "name": "gem.glb",   "type": "model", "file": "media/gem.glb" }
  ],
  "tracks": [                             // top of the list draws on top
    { "id": "t_titles", "name": "Titles", "type": "visual", "volume": 1, "muted": false, "hidden": false, "clips": [
      { "id": "c_title", "kind": "text", "text": "Hello", "start": 0.5, "dur": 3, "in": 0, "loop": false,
        "x": 96, "y": 216, "w": 768, "h": 108, "opacity": 1, "scale": 1, "rotate": 0, "fit": "contain", "space": "overlay",
        "style": { "size": 56, "color": "#ffffff", "weight": 800, "align": "center", "background": "", "shadow": true },
        "keys": [ { "t": 2, "ease": "outBack", "y": 60, "scale": 1.4 } ] } ] },
    { "id": "t_video", "name": "Video 1", "type": "visual", "muted": false, "hidden": false, "clips": [
      { "id": "c_photo", "kind": "media", "media": "m_photo", "start": 0, "dur": 3, "in": 0, "loop": false,
        "x": 0, "y": 0, "w": 960, "h": 540, "opacity": 1, "scale": 1, "rotate": 0, "fit": "cover", "space": "overlay", "volume": 1, "keys": [] },
      { "id": "c_clip", "kind": "media", "media": "m_clip", "start": 3, "dur": 3.5, "in": 0.5, "loop": false,
        "x": 0, "y": 0, "w": 960, "h": 540, "opacity": 1, "scale": 1, "rotate": 0, "fit": "cover", "space": "overlay", "volume": 1,
        "fadeIn": 0, "fadeOut": 0.5, "fadeInShape": "linear", "fadeOutShape": "linear", "fadeColor": "#000000", "keys": [] } ] },
    { "id": "scene", "name": "3-D scene", "type": "scene", "hidden": false, "clips": [] },
    { "id": "t_audio", "name": "Audio 1", "type": "audio", "muted": false, "hidden": false, "clips": [
      { "id": "c_song", "kind": "media", "media": "m_song", "start": 0, "dur": 6, "in": 0, "loop": false,
        "volume": 0.8, "fadeIn": 0.5, "fadeOut": 1.5, "muted": false, "keys": [] } ] }
  ],
  "links": [ { "id": "l1", "from": "c_photo", "to": "c_clip", "type": "crossfade", "dur": 1 } ],
  "scene": {
    "light": [0.4, 0.8, 1], "background": null,
    "camera": { "position": [0, 0.3, 4], "target": [0, 0, 0], "fov": 50,
                "keys": [ { "t": 4, "ease": "inOut", "position": [1.5, 0.6, 3.5] } ] },
    "objects": [
      { "id": "o_gem", "name": "gem", "mesh": "m_gem", "map": null, "color": "#ffffff", "unlit": false, "start": 0, "dur": 10,
        "fadeIn": 1, "fadeOut": 0, "fadeInShape": "smooth", "fadeOutShape": "linear", "fadeColor": null,
        "position": [0, 0, 0], "rotation": [0, 0, 0], "scale": 1, "opacity": 1,
        "keys": [ { "t": 6, "ease": "linear", "rotation": [0, 360, 0] } ] },
      { "id": "o_tv", "name": "TV", "mesh": "plane", "map": "m_anim", "color": "#ffffff", "unlit": true, "start": 2, "dur": 6,
        "position": [1.6, 0.4, -1], "rotation": [0, -20, 0], "scale": 1.5, "opacity": 1, "keys": [] }
    ] },
  "created": 1765700000000, "modified": 1765700000000
}
```

## Semantics (what the editor and `compile` do)

- **media:**
  - `type` is `image`, `gif`, `video`, `audio` or `model` (GIFs are their own type here).
- **tracks:** `visual`, `audio`, and exactly one `{ "id": "scene", "type": "scene", "name": "3-D scene",
  "hidden": false, "clips": [] }` that places the 3-D scene in the stacking order (top of the list draws on
  top). Projects without one get one under the bottom video track when opened.
  - `duration` (seconds) is needed for video, GIF and audio. It limits trims and drives the timeline.
  - `width` and `height` are used when placing clips.
  - `file` is a path relative to the project file. `spark.mjs project` copies the file into the `.spark` bundle
    and drops the field. `mime` is optional (inferred from the extension).
  - `thumb` (a small JPEG data URI) and `peaks` (200 numbers from 0 to 1, for audio waveforms) are optional
    niceties the editor makes on import.
- **clips:**
  - `start` and `dur` are timeline seconds. `in` is the trim in-point within the file (video, GIF, audio).
  - `dur ≤ media.duration − in` unless `loop` is set.
  - Text clips have `kind: "text"`, `text` and `style`.
  - Audio clips need only `start`, `dur`, `in`, `loop`, `volume`, `fadeIn`, `fadeOut`, `muted` and `keys`.
  - **Sound** (audio clips and video clips): `volume` is the clip level (0–1, keyable), `fadeIn` and `fadeOut`
    are seconds, and `muted` silences the clip. Tracks have `volume` (track level) and `muted`; for video
    tracks that mutes the videos' soundtracks. Video media may carry `hasAudio: false` (no soundtrack found).
- **keys:**
  - `t` is relative to the clip's or object's start (absolute for the camera). Each key holds only the
    props it changes, plus an optional `ease`.
  - The camera always has a fixed **start** key (`"fixed": "start"`, `t` 0) and **end** key (`"fixed": "end"`,
    `t` = `duration`, following it), on the regular shot (`position [0, 0.3, 4]`, `target [0, 0, 0]`, `fov 50`)
    unless set otherwise; its base values mirror the start key. You may leave them out: the editor adds them
    (the start from the base values, the end holding wherever the last key left the camera).
  - Keyable props: clips `x y w h opacity scale rotate` (video clips also `volume`; audio clips: `volume`), objects
    `position rotation scale color opacity`, and the camera `position target fov`.
- **objects:**
  - `mesh` is `box`, `sphere`, `plane` or a model media id. `map` is an image, GIF or video media id, or null.
  - `rotation` is in **degrees** here; `compile` converts it to radians.
  - `scale` is a single number in projects (the editor's inspector edits one value). Use a manifest for
    non-uniform scale.
- **links:**
  - `from` and `to` are clip ids of the same kind (visual or audio). `type` is `crossfade`, `slide`, `zoom` or `cut`.
  - They run at the `to` clip's start for `dur` seconds (see the transitions recipe).
- **fades** (every clip and object): `fadeIn` and `fadeOut` in seconds, `fadeInShape` and `fadeOutShape`
  (`linear`, `fast`, `slow` or `smooth`) and `fadeColor` (null fades to transparent; a colour such as
  `"#000000"` fades to black). Audio clips fade their sound, and video clips fade picture and sound.
- **object time spans:** `start` and `dur` (seconds), when the object is in the scene. Its keyframe `t`
  counts from `start`. Older projects without them span the whole spark.
- **space:** a visual clip with `space: "world"` (and an optional `depth`) is pinned into the scene.
  This needs at least one object.
- **ids:** any unique strings. The editor uses short random ids such as `c3k9x2a`.

The editor checks nothing more than this, so keep ids consistent: every clip's `media`, every object's
`mesh` or `map`, and every link's `from` and `to` must exist.
