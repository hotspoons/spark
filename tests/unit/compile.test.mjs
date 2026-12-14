// Editor project -> manifest: every editor feature's compiled form. Each scenario's manifest must also pass
// the skill's validator.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { compile } from "../../editor/src/compile.js";
import { newProject, newTrack, newClip, newObject } from "../../editor/src/project.js";
import { validate } from "../../skills/spark-media/scripts/lib/validate.mjs";

const MEDIA = {
  img: { id: "img", name: "a.png", type: "image", width: 640, height: 360 },
  vid: { id: "vid", name: "v.mp4", type: "video", width: 480, height: 270, duration: 5, hasAudio: true },
  mute: { id: "mute", name: "m.mp4", type: "video", width: 480, height: 270, duration: 5, hasAudio: false },
  gif: { id: "gif", name: "g.gif", type: "gif", width: 200, height: 113, duration: 2 },
  aud: { id: "aud", name: "s.mp3", type: "audio", duration: 6 },
  glb: { id: "glb", name: "gem.glb", type: "model" },
};
const src = (id) => `${id}.bin`;

function project(build) {
  const p = newProject("T");
  p.media = Object.values(MEDIA);
  p.tracks = [newTrack("visual", "V2"), newTrack("visual", "V1"), newTrack("audio", "A1")];
  const clip = (track, media, start, patch = {}) => {
    const c = Object.assign(newClip(p, media && MEDIA[media], start), patch);
    p.tracks[track].clips.push(c);
    return c;
  };
  build(p, clip);
  return p;
}
const events = (m, target) => m.timeline.filter((e) => e.target === target);
const find = (m, target, d, extra = () => true) => m.timeline.find((e) => e.target === target && e.do === d && extra(e));
const valid = (m) => {
  const { errors } = validate(m);
  assert.deepEqual(errors, [], "compiled manifest should validate");
};

describe("project settings", () => {
  test("size, duration, loop, background and controls carry over", () => {
    const p = project((p) => Object.assign(p, { size: [720, 720], duration: 7, loop: false, background: "#123456", controls: { fullscreen: false, volume: true, navigate: true } }));
    const m = compile(p, src);
    assert.deepEqual([m.size, m.duration, m.loop, m.background], [[720, 720], 7, false, "#123456"]);
    assert.deepEqual(m.controls, { fullscreen: false, volume: true, navigate: true });
    valid(m);
  });
});

describe("tracks and clips", () => {
  test("top track draws on top: layers go bottom track first", () => {
    let a, b;
    const m = compile(project((p, clip) => ((a = clip(0, "img", 0)), (b = clip(1, "img", 0)))), src);
    const ids = m.layers.map((l) => l.id);
    assert.ok(ids.indexOf(b.id) < ids.indexOf(a.id));
    valid(m);
  });
  test("visual clips start hidden, show at start and hide at end", () => {
    let c;
    const m = compile(project((p, clip) => (c = clip(1, "img", 2, { dur: 3 }))), src);
    assert.equal(m.layers.find((l) => l.id === c.id).visible, false);
    assert.equal(find(m, c.id, "show").at, 2);
    assert.equal(find(m, c.id, "hide").at, 5);
  });
  test("no hide for a clip that runs to the end", () => {
    let c;
    const m = compile(project((p, clip) => (c = clip(1, "img", 0, { dur: 10 }))), src);
    assert.equal(find(m, c.id, "hide"), undefined);
  });
  test("hidden tracks are left out; missing media is skipped", () => {
    let c, d;
    const p = project((p, clip) => ((c = clip(0, "img", 0)), (d = clip(1, "img", 0, { media: "gone" }))));
    p.tracks[0].hidden = true;
    const m = compile(p, src);
    assert.ok(!m.layers.some((l) => l.id === c.id || l.id === d.id));
  });
  test("media clips play from their in-point and stop at their end (trims)", () => {
    let c;
    const m = compile(project((p, clip) => (c = clip(1, "vid", 2, { in: 1.25, dur: 3 }))), src);
    assert.deepEqual([find(m, c.id, "play").at, find(m, c.id, "play").from, find(m, c.id, "stop").at], [2, 1.25, 5]);
    assert.equal(m.assets[c.id].src, "vid.bin");
  });
  test("still images don't play; GIFs do (and are marked animated)", () => {
    let i, g;
    const m = compile(project((p, clip) => ((i = clip(1, "img", 0)), (g = clip(0, "gif", 0)))), src);
    assert.equal(find(m, i.id, "play"), undefined);
    assert.ok(find(m, g.id, "play"));
    assert.equal(m.assets[g.id].animated, true);
    assert.equal(m.assets[g.id].type, "image");
  });
  test("loop is carried to the asset", () => {
    let c;
    const m = compile(project((p, clip) => (c = clip(1, "vid", 0, { loop: true, dur: 12 }))), src);
    assert.equal(m.assets[c.id].loop, true);
  });
  test("each clip has its own asset, so splits and duplicates of one file work", () => {
    let a, b;
    const m = compile(project((p, clip) => ((a = clip(1, "vid", 0, { dur: 2 })), (b = clip(1, "vid", 2, { in: 2, dur: 3 })))), src);
    assert.notEqual(a.id, b.id);
    assert.equal(m.assets[a.id].src, m.assets[b.id].src);
  });
  test("text clips map their style to CSS", () => {
    let t;
    const m = compile(project((p, clip) => (t = clip(0, null, 0, { text: "Hi", style: { size: 40, weight: 600, color: "#ff0000", align: "left", background: "rgba(0,0,0,.5)", shadow: false } }))), src);
    const L = m.layers.find((l) => l.id === t.id);
    assert.equal(L.text, "Hi");
    assert.deepEqual([L.style.fontSize, L.style.fontWeight, L.style.color, L.style.justifyContent, L.style.textShadow], ["40px", "600", "#ff0000", "flex-start", "none"]);
    assert.ok(L.style.background);
    valid(m);
  });
  test("world space only when the scene has objects", () => {
    let c;
    const p = project((p, clip) => (c = clip(1, "img", 0, { space: "world", depth: 6 })));
    assert.equal(compile(p, src).layers.find((l) => l.id === c.id).space, undefined);
    p.scene.objects.push(newObject("box"));
    const L = compile(p, src).layers.find((l) => l.id === c.id);
    assert.deepEqual([L.space, L.depth], ["world", 6]);
  });
});

describe("sound", () => {
  test("audio clips are audio layers with level; track level and mutes go on the asset", () => {
    let a;
    const p = project((p, clip) => (a = clip(2, "aud", 1, { volume: 0.6 })));
    p.tracks[2].volume = 0.5;
    p.tracks[2].muted = true;
    const m = compile(p, src);
    assert.deepEqual(m.layers.find((l) => l.id === a.id), { id: a.id, asset: a.id, volume: 0.6 });
    assert.deepEqual([m.assets[a.id].type, m.assets[a.id].volume, m.assets[a.id].muted], ["audio", 0.5, true]);
    assert.ok(find(m, a.id, "play") && find(m, a.id, "stop"));
    valid(m);
  });
  test("a muted clip is muted even on an unmuted track", () => {
    let a;
    const m = compile(project((p, clip) => (a = clip(2, "aud", 0, { muted: true }))), src);
    assert.equal(m.assets[a.id].muted, true);
  });
  test("video clips carry level on the layer and track level on the asset", () => {
    let v;
    const p = project((p, clip) => (v = clip(1, "vid", 0, { volume: 0.4 })));
    p.tracks[1].volume = 0.8;
    const m = compile(p, src);
    assert.equal(m.layers.find((l) => l.id === v.id).volume, 0.4);
    assert.equal(m.assets[v.id].volume, 0.8);
  });
  test("audio fades tween the layer's fade multiplier with the fade's curve", () => {
    let a;
    const m = compile(project((p, clip) => (a = clip(2, "aud", 1, { dur: 6, fadeIn: 1, fadeOut: 2, fadeInShape: "fast", fadeOutShape: "slow" }))), src);
    const set = find(m, a.id, "set", (e) => "fade" in e.to), tin = find(m, a.id, "tween", (e) => e.to.fade === 1), tout = find(m, a.id, "tween", (e) => e.to.fade === 0);
    assert.deepEqual([set.at, set.to.fade], [1, 0]);
    assert.deepEqual([tin.at, tin.dur, tin.ease], [1, 1, "out"]);
    assert.deepEqual([tout.at, tout.dur, tout.ease], [5, 2, "in"]);
    valid(m);
  });
  test("fades never overlap: fade-out is limited to what fade-in leaves", () => {
    let a;
    const m = compile(project((p, clip) => (a = clip(2, "aud", 0, { dur: 3, fadeIn: 2, fadeOut: 2 }))), src);
    assert.equal(find(m, a.id, "tween", (e) => e.to.fade === 0).dur, 1);
  });
  test("volume keyframes chain as tweens from the clip's start", () => {
    let a;
    const m = compile(project((p, clip) => (a = clip(2, "aud", 2, { keys: [{ t: 1, volume: 0.2, ease: "linear" }, { t: 3, volume: 1 }] }))), src);
    const tw = events(m, a.id).filter((e) => e.do === "tween" && "volume" in e.to);
    assert.deepEqual(tw.map((e) => [e.at, e.dur, e.to.volume]), [[2, 1, 0.2], [3, 2, 1]]);
  });
});

describe("visual fades", () => {
  test("to transparent: the layer's alpha", () => {
    let c;
    const m = compile(project((p, clip) => (c = clip(1, "img", 2, { dur: 4, fadeIn: 1, fadeOut: 0.5 }))), src);
    assert.equal(find(m, c.id, "set", (e) => "alpha" in e.to).to.alpha, 0);
    assert.deepEqual(((e) => [e.at, e.dur])(find(m, c.id, "tween", (e) => e.to.alpha === 1)), [2, 1]);
    assert.deepEqual(((e) => [e.at, e.dur])(find(m, c.id, "tween", (e) => e.to.alpha === 0)), [5.5, 0.5]);
    valid(m);
  });
  test("to a colour: a solid overlay layer right above the clip, following its box keyframes", () => {
    let c;
    const m = compile(project((p, clip) => (c = clip(1, "img", 0, { dur: 4, fadeIn: 1, fadeOut: 1, fadeColor: "#000000", keys: [{ t: 2, x: 50 }] }))), src);
    const ids = m.layers.map((l) => l.id), ov = m.layers.find((l) => l.id === c.id + "__fade");
    assert.equal(ids.indexOf(ov.id), ids.indexOf(c.id) + 1);
    assert.deepEqual([ov.text, ov.style.background, ov.opacity, ov.x, ov.w], ["", "#000000", 0, c.x, c.w]);
    assert.ok(find(m, ov.id, "tween", (e) => e.to.x === 50), "overlay follows the clip's motion");
    assert.equal(find(m, ov.id, "tween", (e) => e.to.opacity === 0).at, 0);
    assert.equal(find(m, ov.id, "tween", (e) => e.to.opacity === 1).at, 3);
    assert.equal(find(m, c.id, "tween", (e) => "alpha" in e.to), undefined, "a colour fade doesn't also fade alpha");
    valid(m);
  });
  test("a video clip's fades fade picture and sound", () => {
    let v;
    const m = compile(project((p, clip) => (v = clip(1, "vid", 0, { fadeIn: 1 }))), src);
    assert.ok(find(m, v.id, "tween", (e) => e.to.alpha === 1) && find(m, v.id, "tween", (e) => e.to.fade === 1));
  });
  test("layout keyframes chain from the clip's base values", () => {
    let c;
    const m = compile(project((p, clip) => (c = clip(1, "img", 1, { keys: [{ t: 2, y: 10, scale: 2, ease: "outBack" }] }))), src);
    const tw = find(m, c.id, "tween", (e) => e.to.scale === 2);
    assert.deepEqual([tw.at, tw.dur, tw.ease, tw.to.y], [1, 2, "outBack", 10]);
  });
});

describe("transitions", () => {
  const linked = (type, kind = "img") => {
    let a, b;
    const p = project((p, clip) => {
      a = clip(kind === "aud" ? 2 : 1, kind, 0, { dur: 3 });
      b = clip(kind === "aud" ? 2 : 1, kind, 3, { dur: 3 });
      p.links.push({ id: "l", from: a.id, to: b.id, type, dur: 1 });
    });
    return { m: compile(p, src), a, b };
  };
  test("crossfade: B from 0 to its opacity, A to 0, at B's start; A is held until it's done", () => {
    const { m, a, b } = linked("crossfade");
    assert.equal(find(m, b.id, "set", (e) => e.to.opacity === 0).at, 3);
    assert.ok(find(m, b.id, "tween", (e) => e.to.opacity === 1 && e.at === 3));
    assert.ok(find(m, a.id, "tween", (e) => e.to.opacity === 0 && e.at === 3));
    assert.equal(find(m, a.id, "hide").at, 4);
    valid(m);
  });
  test("transition events come after the clips' own (they win at the same instant)", () => {
    const { m, b } = linked("crossfade");
    assert.ok(m.timeline.indexOf(find(m, b.id, "show")) < m.timeline.indexOf(find(m, b.id, "set", (e) => e.to.opacity === 0)));
  });
  test("slide: B in from the right, A out to the left", () => {
    const { m, a, b } = linked("slide");
    assert.equal(find(m, b.id, "set", (e) => "x" in e.to).to.x, b.x + 960);
    assert.equal(find(m, a.id, "tween", (e) => "x" in e.to).to.x, a.x - 960);
  });
  test("zoom: B grows in from 0.6, A grows to 1.4 and fades", () => {
    const { m, a, b } = linked("zoom");
    assert.equal(find(m, b.id, "set", (e) => "scale" in e.to).to.scale, 0.6);
    assert.equal(find(m, a.id, "tween", (e) => "scale" in e.to).to.scale, 1.4);
  });
  test("cut adds nothing and holds nothing", () => {
    const { m, a } = linked("cut");
    assert.equal(find(m, a.id, "hide").at, 3);
    assert.equal(m.timeline.filter((e) => e.do === "set").length, 0);
  });
  test("audio links crossfade with the fade multiplier", () => {
    const { m, a, b } = linked("crossfade", "aud");
    assert.ok(find(m, b.id, "set", (e) => e.to.fade === 0) && find(m, a.id, "tween", (e) => e.to.fade === 0));
    assert.equal(find(m, a.id, "stop").at, 4);
  });
  test("links to missing clips are ignored", () => {
    const p = project(() => {});
    p.links.push({ id: "x", from: "a", to: "b", type: "crossfade", dur: 1 });
    assert.doesNotThrow(() => compile(p, src));
  });
});

describe("3-D scene", () => {
  const scene = (patch, build = () => {}) => {
    const p = project(build);
    const o = Object.assign(newObject("box", "Box", 0, 10), patch);
    p.scene.objects.push(o);
    return { m: compile(p, src), o, p };
  };
  test("the scene is the first (bottom) layer, with camera and light", () => {
    const { m } = scene({}, (p, clip) => clip(1, "img", 0));
    assert.equal(m.layers[0].id, "scene");
    assert.deepEqual(m.layers[0].scene.camera, { position: [0, 0.3, 4], target: [0, 0, 0], fov: 50 });
    valid(m);
  });
  test("the scene draws where its track sits: above a video track when moved above it", () => {
    const p = project((p, clip) => clip(1, "img", 0));
    p.tracks.splice(2, 0, { id: "scene", type: "scene", name: "3-D scene", clips: [] }); // V2, V1, scene, A1
    p.scene.objects.push(newObject("box"));
    const ids = (m) => m.layers.map((l) => l.id);
    assert.equal(ids(compile(p, src))[0], "scene");
    const [sceneTrack] = p.tracks.splice(2, 1);
    p.tracks.unshift(sceneTrack); // scene, V2, V1, A1: on top
    assert.equal(ids(compile(p, src)).filter((id) => !p.tracks[3].clips.some((c) => c.id === id)).at(-1), "scene");
    sceneTrack.hidden = true;
    assert.ok(!compile(p, src).layers.some((l) => l.scene));
  });
  test("no objects, no scene layer", () => assert.ok(!compile(project(() => {}), src).layers.some((l) => l.scene)));
  test("rotations become radians", () => {
    const { m } = scene({ rotation: [90, 180, 0] });
    assert.deepEqual(m.layers[0].scene.nodes[0].rotation, [1.5708, 3.14159, 0]);
  });
  test("GLB meshes become model assets", () => {
    const { m, o } = scene({ mesh: "glb" });
    assert.equal(m.layers[0].scene.nodes[0].mesh, "glb_glb");
    assert.deepEqual(m.assets.glb_glb, { src: "glb.bin", type: "model" });
  });
  test("a model with 'use its own colours' has no colour override (its textures and materials show)", () => {
    const { m } = scene({ mesh: "glb", color: null });
    assert.equal(m.layers[0].scene.nodes[0].color, null);
  });
  test("textures get their own looping, muted asset; video textures play from the object's start", () => {
    const { m, o } = scene({ map: "vid", start: 2, dur: 5 });
    const node = m.layers[0].scene.nodes[0];
    assert.equal(node.map, "tex_" + o.id);
    assert.deepEqual([m.assets[node.map].loop, m.assets[node.map].muted], [true, true]);
    assert.equal(find(m, node.map, "play").at, 2);
  });
  test("an object with a time span starts hidden, shows and hides", () => {
    const { m, o } = scene({ start: 2, dur: 3 });
    assert.equal(m.layers[0].scene.nodes[0].visible, false);
    assert.equal(find(m, "scene." + o.id, "show").at, 2);
    assert.equal(find(m, "scene." + o.id, "hide").at, 5);
    valid(m);
  });
  test("older objects without a span cover the whole spark", () => {
    const { m, o } = scene({ start: undefined, dur: undefined });
    assert.equal(m.layers[0].scene.nodes[0].visible, undefined);
    assert.equal(events(m, "scene." + o.id).length, 0);
  });
  test("object keyframes count from the object's start", () => {
    const { m, o } = scene({ start: 2, keys: [{ t: 1, position: [1, 0, 0] }] });
    const tw = find(m, "scene." + o.id, "tween", (e) => e.to.position);
    assert.deepEqual([tw.at, tw.dur], [2, 1]);
  });
  test("object fades: alpha, or a colour tween", () => {
    let r = scene({ start: 1, dur: 4, fadeIn: 1, fadeOut: 1 });
    assert.ok(find(r.m, "scene." + r.o.id, "tween", (e) => e.to.alpha === 1 && e.at === 1));
    assert.ok(find(r.m, "scene." + r.o.id, "tween", (e) => e.to.alpha === 0 && e.at === 4));
    r = scene({ fadeOut: 1, fadeColor: "#ff0000" });
    assert.equal(find(r.m, "scene." + r.o.id, "tween", (e) => e.to.color).to.color, "#ff0000");
    valid(r.m);
  });
  test("camera keyframes target scene.camera", () => {
    const p = project(() => {});
    p.scene.objects.push(newObject("box"));
    p.scene.camera.keys = [{ t: 2, position: [1, 1, 3], ease: "out" }];
    const tw = find(compile(p, src), "scene.camera", "tween");
    assert.deepEqual([tw.at, tw.dur, tw.ease, tw.to.position], [0, 2, "out", [1, 1, 3]]);
  });
});
