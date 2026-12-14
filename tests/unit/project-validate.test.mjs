// The editor's project model, the skill's validator, and viewer-control resolution.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { newProject, newClip, newObject, newTrack, normalize, fixCamera, HOME_SHOT, maxDur, valuesAt, keyPropsFor, hasSound, objStart, objDur, index, CLIP_KEYS, VIDEO_KEYS, AUDIO_KEYS } from "../../editor/src/project.js";
import { validate } from "../../skills/spark-media/scripts/lib/validate.mjs";
import { resolveControls } from "../../src/controls.js";
import { json, root } from "./helpers.mjs";

describe("project model", () => {
  const p = newProject();
  test("a new project has a video track, the 3-D scene's track beneath it, an audio track, a camera and no media", () => {
    assert.deepEqual(p.tracks.map((t) => t.type), ["visual", "scene", "audio"]);
    assert.equal(p.format, "spark-editor/1");
    assert.deepEqual(p.scene.camera.position, [0, 0.3, 4]);
  });
  test("media clips are fitted inside the stage and centred", () => {
    const big = newClip(p, { id: "b", type: "image", width: 1920, height: 1080 }, 0);
    assert.deepEqual([big.x, big.y, big.w, big.h], [0, 0, 960, 540]);
    const small = newClip(p, { id: "s", type: "image", width: 200, height: 100 }, 0);
    assert.deepEqual([small.x, small.y, small.w, small.h], [380, 220, 200, 100]);
    const tall = newClip(p, { id: "t", type: "image", width: 500, height: 1000 }, 0);
    assert.equal(tall.h, 540);
    assert.equal(tall.w, 270);
  });
  test("timed media takes its length; stills and text take defaults; GIFs loop", () => {
    assert.equal(newClip(p, { id: "v", type: "video", duration: 4.2, width: 10, height: 10 }, 1).dur, 4.2);
    assert.equal(newClip(p, { id: "i", type: "image", width: 10, height: 10 }, 0).dur, 5);
    assert.equal(newClip(p, null, 0).dur, 3);
    assert.equal(newClip(p, { id: "g", type: "gif", duration: 2, width: 10, height: 10 }, 0).loop, true);
  });
  test("every clip starts with no fades; sound clips with full level", () => {
    const a = newClip(p, { id: "a", type: "audio", duration: 3 }, 0);
    assert.deepEqual([a.fadeIn, a.fadeOut, a.fadeColor, a.volume, a.muted], [0, 0, null, 1, false]);
    assert.equal(a.x, undefined);
  });
  test("clips never start before 0", () => assert.equal(newClip(p, null, -3).start, 0));
  test("maxDur: file length minus in-point, unlimited when looping or still", () => {
    const m = { duration: 5 };
    assert.equal(maxDur({ kind: "media", in: 1.5, loop: false }, m), 3.5);
    assert.equal(maxDur({ kind: "media", in: 1.5, loop: true }, m), Infinity);
    assert.equal(maxDur({ kind: "text" }, m), Infinity);
    assert.equal(maxDur({ kind: "media", in: 9, loop: false }, m), 0.05);
  });
  test("valuesAt interpolates keyframes from the base values", () => {
    const base = { x: 0, y: 100 }, keys = [{ t: 2, x: 10 }, { t: 4, x: 30, y: 0 }];
    assert.deepEqual(valuesAt(base, keys, 0, ["x", "y"]), { x: 0, y: 100 });
    assert.deepEqual(valuesAt(base, keys, 1, ["x", "y"]), { x: 5, y: 100 });
    assert.deepEqual(valuesAt(base, keys, 3, ["x", "y"]), { x: 20, y: 50 });
    assert.deepEqual(valuesAt(base, keys, 9, ["x", "y"]), { x: 30, y: 0 });
    assert.deepEqual(valuesAt({ p: [0, 0, 0] }, [{ t: 1, p: [2, 4, 6] }], 0.5, ["p"]).p, [1, 2, 3]);
  });
  test("keyable props depend on the clip kind", () => {
    assert.equal(keyPropsFor({}, { type: "audio" }), AUDIO_KEYS);
    assert.equal(keyPropsFor({}, { type: "visual" }, { type: "video" }), VIDEO_KEYS);
    assert.equal(keyPropsFor({}, { type: "visual" }, { type: "image" }), CLIP_KEYS);
  });
  test("hasSound: audio always, video unless no soundtrack was found", () => {
    assert.ok(hasSound({}, { type: "audio" }));
    assert.ok(hasSound({}, { type: "visual" }, { type: "video" }));
    assert.ok(!hasSound({}, { type: "visual" }, { type: "video", hasAudio: false }));
    assert.ok(!hasSound({}, { type: "visual" }, { type: "image" }));
  });
  test("objects: spans default to the rest of the spark", () => {
    const o = newObject("box", "B", 2, 5);
    assert.deepEqual([objStart(o), objDur(o, p)], [2, 5]);
    assert.deepEqual([objStart({}), objDur({}, { duration: 10 })], [0, 10]);
  });
  test("index finds clips and their tracks", () => {
    const q = newProject(), c = newClip(q, null, 0);
    q.tracks[0].clips.push(c);
    const { clips, trackOf } = index(q);
    assert.equal(clips.get(c.id), c);
    assert.equal(trackOf.get(c.id), q.tracks[0]);
  });
  test("normalize gives older projects one scene track, under the bottom video track (where the scene used to draw)", () => {
    const old = { tracks: [newTrack("visual", "A"), newTrack("visual", "B"), newTrack("audio", "C")] };
    assert.deepEqual(normalize(old).tracks.map((t) => t.type), ["visual", "visual", "scene", "audio"]);
    const twice = { tracks: [{ type: "scene", id: "s1" }, newTrack("visual", "A"), { type: "scene", id: "s2" }] };
    assert.deepEqual(normalize(twice).tracks.map((t) => t.id ?? t.type).filter((x) => x.startsWith?.("s")), ["s1"]);
    assert.ok(normalize(twice).tracks.every((t) => Array.isArray(t.clips)));
  });
  test("ids are unique", () => {
    const ids = new Set(Array.from({ length: 500 }, () => newTrack("visual", "x").id));
    assert.equal(ids.size, 500);
  });
});

describe("validator", () => {
  const ok = (m) => assert.deepEqual(validate(m).errors, []);
  const bad = (m, re) => assert.ok(validate(m).errors.some((e) => re.test(e)), `expected an error matching ${re}: ${JSON.stringify(validate(m).errors)}`);
  const warns = (m, re) => assert.ok(validate(m).warnings.some((e) => re.test(e)), `expected a warning matching ${re}: ${JSON.stringify(validate(m).warnings)}`);

  const shipped = [
    ...readdirSync(new URL("demo/", root)).filter((f) => f.endsWith(".spark.json") && f !== "link.spark.json").map((f) => "demo/" + f),
    "demo/zipped/spark.json",
    ...readdirSync(new URL("skills/spark-media/examples/", root)).filter((f) => f.endsWith(".spark.json")).map((f) => "skills/spark-media/examples/" + f),
  ];
  for (const f of shipped) test(`shipped manifest ${f} is valid`, () => ok(json(f)));

  test("a minimal spark is valid", () => ok({ layers: [{ id: "t", text: "hi" }] }));
  test("layers need ids, unique ids, and exactly one of asset/text/scene", () => {
    bad({ layers: [{ text: "x" }] }, /needs an "id"/);
    bad({ layers: [{ id: "a", text: "x" }, { id: "a", text: "y" }] }, /duplicate layer id/);
    bad({ layers: [{ id: "a" }] }, /exactly one of/);
    bad({ layers: [{ id: "a", text: "x", asset: "y" }] }, /exactly one of/);
  });
  test("unknown assets, models as layers, bad types", () => {
    bad({ layers: [{ id: "a", asset: "nope" }] }, /unknown asset/);
    bad({ assets: { m: "x.glb" }, layers: [{ id: "a", asset: "m" }] }, /GLB models go in a scene/);
    bad({ assets: { x: { src: "x", type: "movie" } }, layers: [] }, /type must be/);
    bad({ assets: { x: { src: "blob:abc" } }, layers: [] }, /blob: URLs need/);
    bad({ assets: { x: {} }, layers: [] }, /has no src/);
  });
  test("scene nodes: mesh, map and vector checks; rotation in degrees is warned about", () => {
    const sc = (node, assets = {}) => ({ assets, layers: [{ id: "s", scene: { nodes: [{ id: "n", ...node }] } }] });
    bad(sc({ mesh: "cone" }), /isn't box\/plane\/sphere/);
    ok(sc({ mesh: "gem" }, { gem: "a.glb" }));
    bad(sc({ map: "m" }, { m: "a.mp3" }), /must be an image, GIF or video/);
    bad(sc({ position: [1, 2] }), /position must be/);
    warns(sc({ rotation: [0, 90, 0] }), /radians/);
  });
  test("timeline: times, verbs, targets, props, eases", () => {
    const L = [{ id: "t", text: "x" }, { id: "s", scene: { nodes: [{ id: "n" }] } }];
    bad({ layers: L, timeline: [{ at: -1, do: "show", target: "t" }] }, /"at" must be/);
    bad({ layers: L, timeline: [{ at: 0, do: "fly", target: "t" }] }, /"do" must be/);
    bad({ layers: L, timeline: [{ at: 0, do: "show", target: "zz" }] }, /no layer/);
    bad({ layers: L, timeline: [{ at: 0, do: "tween", target: "t", dur: 1, to: { position: [0, 0, 0] } }] }, /isn't animatable/);
    bad({ layers: L, timeline: [{ at: 0, do: "tween", target: "s.n", dur: 1, to: { x: 3 } }] }, /isn't animatable/);
    bad({ layers: L, timeline: [{ at: 0, do: "tween", target: "t", to: { x: 1 } }] }, /needs "dur"/);
    bad({ layers: L, timeline: [{ at: 0, do: "tween", target: "t", dur: 1, ease: "wobble", to: { x: 1 } }] }, /ease must be/);
    bad({ layers: L, timeline: [{ at: 0, do: "cue" }] }, /cue needs a "name"/);
    bad({ layers: L, timeline: [{ at: 0, do: "play", target: "t" }] }, /play\/stop target an asset/);
    ok({ layers: L, timeline: [{ at: 0, do: "tween", target: "s.camera", dur: 1, to: { fov: 30 } }, { at: 0, do: "tween", target: "t", dur: 1, to: { alpha: 0.5, fade: 1 } }] });
    warns({ layers: L, timeline: [{ at: 0, do: "tween", target: "t", dur: 1, to: { text: "y" } }] }, /text can't tween/);
  });
  test("warnings: silent media, events after the end, world layers without a scene", () => {
    warns({ assets: { v: "a.mp4" }, layers: [{ id: "v", asset: "v" }] }, /never gets a play event/);
    warns({ assets: { a: "a.mp3" }, layers: [] }, /silent/);
    warns({ duration: 2, layers: [{ id: "t", text: "x" }], timeline: [{ at: 3, do: "show", target: "t" }] }, /after the end/);
    warns({ layers: [{ id: "t", text: "x", space: "world" }] }, /need a scene layer/);
  });
});

describe("viewer controls", () => {
  const withPage = (meta, defaults, fn) => {
    const saved = [globalThis.document, globalThis.window];
    globalThis.document = { querySelector: () => (meta ? { content: meta } : null) };
    globalThis.window = { SPARK_DEFAULTS: defaults };
    try {
      return fn();
    } finally {
      [globalThis.document, globalThis.window] = saved;
    }
  };
  const host = (attr) => ({ getAttribute: () => attr ?? null });
  test("all off by default", () => assert.deepEqual(withPage(null, undefined, () => resolveControls({}, host())), { navigate: false, fullscreen: false, volume: false }));
  test("page meta < SPARK_DEFAULTS < manifest < embed attribute", () => {
    const c = withPage("fullscreen volume navigate", { controls: { navigate: false } }, () => resolveControls({ controls: ["navigate"] }, host("-volume")));
    assert.deepEqual(c, { navigate: true, fullscreen: true, volume: false });
  });
  test("object form keeps options", () => {
    const c = withPage(null, undefined, () => resolveControls({ controls: { navigate: { speed: 3 } } }, host()));
    assert.deepEqual(c.navigate, { speed: 3 });
  });
});

describe("the camera's fixed start and end keyframes", () => {
  const cam = (p) => p.scene.camera.keys.map((k) => [k.t, k.fixed || null, k.position, k.fov]);
  test("a new project starts and ends on the regular shot", () => {
    const p = normalize(newProject());
    assert.deepEqual(cam(p), [[0, "start", HOME_SHOT.position, 50], [10, "end", HOME_SHOT.position, 50]]);
  });
  test("the end follows the length; moves at or past either end go; base values mirror the start", () => {
    const p = normalize(newProject());
    p.scene.camera.keys.splice(1, 0, { t: 4, position: [1, 1, 1] }, { t: 9.5, fov: 20 });
    p.scene.camera.keys[0].fov = 35;
    p.duration = 6;
    fixCamera(p);
    assert.deepEqual(cam(p), [[0, "start", HOME_SHOT.position, 35], [4, null, [1, 1, 1], undefined], [6, "end", HOME_SHOT.position, 50]]);
    assert.equal(p.scene.camera.fov, 35);
  });
  test("older projects: the start from the base values, the end holding where the last move left it", () => {
    const p = newProject();
    p.duration = 8;
    p.scene.camera = { position: [1, 2, 3], target: [0, 1, 0], fov: 40, keys: [{ t: 2, position: [5, 5, 5] }, { t: 5, fov: 30 }] };
    normalize(p);
    assert.deepEqual(cam(p), [[0, "start", [1, 2, 3], 40], [2, null, [5, 5, 5], undefined], [5, null, undefined, 30], [8, "end", [5, 5, 5], 30]]);
    assert.deepEqual(p.scene.camera.keys.at(-1).target, [0, 1, 0]);
  });
});
