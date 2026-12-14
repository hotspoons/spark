import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { EASE, lerp, evaluate, endOf } from "../../src/timeline.js";
import { near } from "./helpers.mjs";

describe("easing", () => {
  for (const [name, f] of Object.entries(EASE)) {
    test(`${name} starts at 0 and ends at 1`, () => {
      assert.ok(near(f(0), 0, 1e-9), `${name}(0) = ${f(0)}`);
      assert.ok(near(f(1), 1, 1e-9), `${name}(1) = ${f(1)}`);
    });
  }
  test("in is slow first, out is fast first, inOut is symmetric", () => {
    assert.ok(EASE.in(0.25) < 0.25 && EASE.out(0.25) > 0.25);
    assert.ok(near(EASE.inOut(0.5), 0.5) && near(EASE.inOut(0.25), 1 - EASE.inOut(0.75)));
  });
  test("outBack overshoots, outBounce stays within [0, 1]", () => {
    assert.ok(Math.max(...[0.6, 0.7, 0.8, 0.9].map(EASE.outBack)) > 1);
    for (let k = 0; k <= 1; k += 0.01) assert.ok(EASE.outBounce(k) >= -1e-9 && EASE.outBounce(k) <= 1 + 1e-9);
  });
});

describe("lerp", () => {
  test("numbers", () => assert.equal(lerp(10, 20, 0.25), 12.5));
  test("arrays per element", () => assert.deepEqual(lerp([0, 10, 20], [10, 20, 40], 0.5), [5, 15, 30]));
  test("a number tweened to an array broadcasts (scale: 1 -> [x, y, z])", () => assert.deepEqual(lerp(1, [3, 1, 5], 0.5), [2, 1, 3]));
  test("undefined start takes the target", () => assert.deepEqual(lerp(undefined, [1, 2], 0.3), [1, 2]));
  test("strings and booleans switch at the end", () => {
    assert.equal(lerp("a", "b", 0.99), "a");
    assert.equal(lerp("a", "b", 1), "b");
    assert.equal(lerp(true, false, 0.5), true);
  });
});

describe("evaluate", () => {
  const base = { t: { x: 0, opacity: 1, visible: false, text: "one" } };
  const ev = (list) => list.map((e, i) => ({ ...e, i })).sort((a, b) => a.at - b.at || a.i - b.i);

  test("returns fresh copies (the base is never mutated)", () => {
    const b = { n: { position: [0, 0, 0] } };
    const { state } = evaluate(b, ev([{ at: 0, do: "set", target: "n", to: { position: [1, 2, 3] } }]), 1);
    assert.deepEqual(state.n.position, [1, 2, 3]);
    assert.deepEqual(b.n.position, [0, 0, 0]);
  });
  test("show / hide / set apply once their time has come", () => {
    const events = ev([{ at: 1, do: "show", target: "t" }, { at: 2, do: "set", target: "t", to: { text: "two" } }, { at: 3, do: "hide", target: "t" }]);
    assert.equal(evaluate(base, events, 0.5).state.t.visible, false);
    assert.equal(evaluate(base, events, 1).state.t.visible, true);
    assert.equal(evaluate(base, events, 2.5).state.t.text, "two");
    assert.equal(evaluate(base, events, 3).state.t.visible, false);
  });
  test("a tween interpolates with its ease and holds its end value", () => {
    const events = ev([{ at: 1, do: "tween", target: "t", dur: 2, ease: "linear", to: { x: 100 } }]);
    assert.equal(evaluate(base, events, 0).state.t.x, 0);
    assert.equal(evaluate(base, events, 2).state.t.x, 50);
    assert.equal(evaluate(base, events, 9).state.t.x, 100);
  });
  test("default ease is inOut", () => {
    const events = ev([{ at: 0, do: "tween", target: "t", dur: 1, to: { x: 1 } }]);
    assert.ok(near(evaluate(base, events, 0.25).state.t.x, EASE.inOut(0.25)));
  });
  test("chained tweens start from where the previous one left off (keyframes)", () => {
    const events = ev([
      { at: 0, do: "tween", target: "t", dur: 1, ease: "linear", to: { x: 10 } },
      { at: 1, do: "tween", target: "t", dur: 1, ease: "linear", to: { x: 30 } },
    ]);
    assert.equal(evaluate(base, events, 1.5).state.t.x, 20);
  });
  test("ties keep array order (a later set wins)", () => {
    const events = ev([{ at: 1, do: "set", target: "t", to: { x: 1 } }, { at: 1, do: "set", target: "t", to: { x: 2 } }]);
    assert.equal(evaluate(base, events, 1).state.t.x, 2);
  });
  test("zero-length tweens jump", () => {
    assert.equal(evaluate(base, ev([{ at: 1, do: "tween", target: "t", dur: 0, to: { x: 7 } }]), 1).state.t.x, 7);
  });
  test("colour props pass through prep (hex -> rgba) and tween per channel", () => {
    const prep = (v, p) => (p === "color" ? (v === "#ffffff" ? [1, 1, 1, 1] : v) : v);
    const { state } = evaluate({ n: { color: [0, 0, 0, 1] } }, ev([{ at: 0, do: "tween", target: "n", dur: 2, ease: "linear", to: { color: "#ffffff" } }]), 1, prep);
    assert.deepEqual(state.n.color, [0.5, 0.5, 0.5, 1]);
  });
  test("unknown targets are ignored", () => {
    assert.doesNotThrow(() => evaluate(base, ev([{ at: 0, do: "set", target: "nope", to: { x: 1 } }]), 1));
  });
  test("play records the media start, shifted back by `from` (trim in-point)", () => {
    const events = ev([{ at: 2, do: "play", target: "v", from: 1.5 }]);
    assert.equal(evaluate({}, events, 1).media.v, undefined);
    assert.equal(evaluate({}, events, 3).media.v, 0.5); // media time at T = T - 0.5
  });
  test("stop clears it, and a later play restarts it", () => {
    const events = ev([{ at: 0, do: "play", target: "v" }, { at: 2, do: "stop", target: "v" }, { at: 4, do: "play", target: "v" }]);
    assert.equal(evaluate({}, events, 1).media.v, 0);
    assert.equal(evaluate({}, events, 3).media.v, null);
    assert.equal(evaluate({}, events, 5).media.v, 4);
  });
  test("cue events change no state", () => {
    const { state } = evaluate(base, ev([{ at: 0, do: "cue", name: "x" }]), 1);
    assert.deepEqual(state.t, base.t);
  });
});

test("endOf is the end of the last event", () => {
  assert.equal(endOf([{ at: 1 }, { at: 2, dur: 3 }, { at: 4 }]), 5);
  assert.equal(endOf([]), 0);
});
