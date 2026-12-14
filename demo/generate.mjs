// Writes the demo manifests that are easier to compute than to type: easing.spark.json and beat.spark.json.
// Usage: node demo/generate.mjs
import { writeFileSync } from "node:fs";

const out = (name, m) => writeFileSync(new URL(name, import.meta.url), JSON.stringify(m, null, 2) + "\n");
const hsl = (h, s = 0.85, l = 0.62) => {
  const f = (n) => { const k = (n + h / 30) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return "#" + [f(0), f(8), f(4)].map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("");
};

// Every easing, side by side.
const eases = ["linear", "in", "out", "inOut", "outBack", "outBounce", "outElastic"];
out("easing.spark.json", {
  spark: 1,
  title: "Easing curves",
  size: [960, 450],
  duration: 5,
  loop: true,
  background: "#110c1c",
  layers: eases.flatMap((e, i) => [
    { id: `label-${e}`, text: e, x: 24, y: 18 + i * 56, w: 180, h: 48,
      style: { font: "600 20px/1 ui-monospace, monospace", justifyContent: "flex-start", color: "#b9b2c9", textShadow: "none" } },
    { id: `ball-${e}`, text: "●", x: 220, y: 18 + i * 56, w: 48, h: 48, style: { fontSize: "40px", color: hsl(i * 48) } },
  ]),
  timeline: eases.flatMap((e) => [
    { at: 0.4, do: "tween", target: `ball-${e}`, dur: 2, ease: e, to: { x: 840 } },
    { at: 2.8, do: "tween", target: `ball-${e}`, dur: 2, ease: e, to: { x: 220 } },
  ]),
});

// A crystal and four moons pulsing on every note of the jingle (a note every 0.25 s for 6 s).
const beats = 24, moons = [[-1.6, 0], [-0.55, 0], [0.55, 0], [1.6, 0]];
out("beat.spark.json", {
  spark: 1,
  title: "On the beat",
  size: [960, 400],
  duration: 6.5,
  loop: true,
  background: "#0d0a16",
  controls: { navigate: true },
  assets: { jingle: "#jingle", crystal: "#crystal" },
  layers: [
    {
      id: "stage3d",
      scene: {
        camera: { position: [0, 0.6, 4.4], target: [0, 0, 0], fov: 45 },
        nodes: [
          { id: "gem", mesh: "crystal", color: hsl(0), position: [0, 0.35, 0], scale: 1 },
          ...moons.map(([x, z], i) => ({ id: `moon${i}`, mesh: "sphere", color: hsl(i * 90 + 30, 0.6, 0.7), position: [x, -0.9, z], scale: 0.32 })),
        ],
      },
    },
    { id: "count", text: "", x: 24, y: 20, w: 220, h: 44,
      style: { font: "700 22px/1 ui-monospace, monospace", justifyContent: "flex-start" } },
    { id: "note", text: "every pulse is a timeline event, lined up with the audio", space: "world", x: 100, y: 305, w: 760, h: 40,
      style: { font: "600 20px/1 system-ui, sans-serif", color: "#d8d2e6" } },
  ],
  timeline: [
    { at: 0, do: "play", target: "jingle" },
    { at: 0, do: "tween", target: "stage3d.gem", dur: 6.5, ease: "linear", to: { rotation: [0, 6.283, 0] } },
    ...Array.from({ length: beats }, (_, b) => {
      const at = +(b * 0.25).toFixed(2), m = `stage3d.moon${b % 4}`;
      return [
        { at, do: "set", target: "count", to: { text: `♪ note ${b + 1} / ${beats}` } },
        { at, do: "tween", target: "stage3d.gem", dur: 0.06, ease: "out", to: { scale: 1.3, color: hsl(b * 15) } },
        { at: +(at + 0.06).toFixed(2), do: "tween", target: "stage3d.gem", dur: 0.18, ease: "out", to: { scale: 1 } },
        { at, do: "tween", target: m, dur: 0.08, ease: "out", to: { position: [moons[b % 4][0], -0.45, 0] } },
        { at: +(at + 0.08).toFixed(2), do: "tween", target: m, dur: 0.3, ease: "outBounce", to: { position: [moons[b % 4][0], -0.9, 0] } },
      ];
    }).flat(),
    { at: 6.1, do: "set", target: "count", to: { text: "♪ (again)" } },
  ],
});
console.log("wrote easing.spark.json, beat.spark.json");
