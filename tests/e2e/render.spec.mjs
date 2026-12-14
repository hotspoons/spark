// Offline rendering and video export: frames match the live player, audio is mixed as the timeline says,
// and the exported files decode back to the right size, length, pictures and sound.
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import { readZip } from "../../src/zip.js";
import { watchErrors } from "./helpers.mjs";
import { openEditor, ed, menuPick } from "./editor-helpers.mjs";

const MIME = { png: "image/png", gif: "image/gif", svg: "image/svg+xml" };
const inline = (s) => s.replace(/\{\{asset:([\w.-]+)\}\}/g, (_, f) => `data:${MIME[f.split(".").pop()]};base64,${readFileSync("assets/" + f).toString("base64")}`);
const files = { poster: "/assets/poster.png", clip: "/assets/clip.mp4", loop: "/assets/loop.gif", jingle: "/assets/jingle.mp3", crystal: "/assets/crystal.glb" };
function demo(name) {
  const m = JSON.parse(inline(readFileSync(`demo/${name}.spark.json`, "utf8")));
  m.assets ||= {};
  for (const [k, v] of Object.entries(m.assets || {})) { const s = typeof v === "string" ? { src: v } : v; if (s.src?.startsWith("#")) s.src = files[s.src.slice(1)]; m.assets[k] = s; }
  for (const k of Object.keys(files)) if (!m.assets[k] && JSON.stringify(m).includes(`"${k}"`)) m.assets[k] = files[k];
  return m;
}
async function renderPage(page) {
  await page.goto("/tests/e2e/pages/render.html");
  await page.waitForFunction(() => window.SparkTest);
}
// Mean absolute difference (0–255) between two images, compared at the same size in the page.
const imageDiff = (page, a, b) => page.evaluate(async ([a, b]) => {
  const load = (src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = src; });
  const [A, B] = await Promise.all([load(a), load(b)]), w = 320, h = Math.round((A.height / A.width) * 320);
  const px = (img) => { const c = Object.assign(document.createElement("canvas"), { width: w, height: h }), g = c.getContext("2d"); g.drawImage(img, 0, 0, w, h); return g.getImageData(0, 0, w, h).data; };
  const p = px(A), q = px(B);
  let d = 0;
  for (let i = 0; i < p.length; i += 4) d += Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]);
  return d / ((p.length / 4) * 3);
}, [a, b]);

test.describe("frame renderer", () => {
  for (const [name, t] of [["main", 1.5], ["main", 5.5], ["room", 2], ["inline", 2], ["easing", 1.4]]) {
    test(`renders ${name} @ ${t}s like the live player`, async ({ page }) => {
      const w = watchErrors(page);
      await renderPage(page);
      const m = demo(name);
      const rendered = await page.evaluate(([m, t]) => SparkTest.renderFrame(m, t), [m, t]);
      await page.evaluate(([m, t]) => SparkTest.live(m, t), [m, t]);
      const live = "data:image/png;base64," + (await page.locator("#live .spark-player").screenshot()).toString("base64");
      expect(await imageDiff(page, rendered, live)).toBeLessThan(6); // text antialiasing and GIF/video sampling differ slightly
      w.check();
    });
  }

  test("is deterministic: the same frame twice is identical; different times differ", async ({ page }) => {
    await renderPage(page);
    const m = demo("main");
    const [a, b, c] = await page.evaluate(async (m) => [await SparkTest.renderFrame(m, 5.5), await SparkTest.renderFrame(m, 5.5), await SparkTest.renderFrame(m, 1.5)], m);
    expect(await imageDiff(page, a, b)).toBe(0);
    expect(await imageDiff(page, a, c)).toBeGreaterThan(10);
  });

  test("renders at any size (e.g. 1080p from a 960×540 stage)", async ({ page }) => {
    await renderPage(page);
    const size = await page.evaluate(async (m) => {
      const url = await SparkTest.renderFrame(m, 5.5, 1920);
      const i = new Image();
      await new Promise((ok) => ((i.onload = ok), (i.src = url)));
      return [i.width, i.height];
    }, demo("main"));
    expect(size).toEqual([1920, 1080]);
  });
});

test("GLB models bring their own textures (live player and offline render)", async ({ page }) => {
  const w = watchErrors(page);
  await renderPage(page);
  const m = { spark: 1, size: [320, 180], background: "#000", assets: { crate: "/assets/textured.glb" },
    layers: [{ id: "s", scene: { camera: { position: [1.2, 1, 1.6], target: [0, 0, 0], fov: 50 }, light: [0.3, 1, 0.8], nodes: [{ id: "c", mesh: "crate", scale: 1.4 }] } }] };
  // Colour spread and warmth in the middle of the frame: a textured crate is orange/purple and varied,
  // an untextured one flat grey-white.
  const stats = (url) => page.evaluate(async (url) => {
    const i = new Image();
    await new Promise((ok) => ((i.onload = ok), (i.src = url)));
    const c = Object.assign(document.createElement("canvas"), { width: 64, height: 36 }), g = c.getContext("2d");
    g.drawImage(i, 0, 0, 64, 36);
    const d = g.getImageData(16, 6, 32, 24).data, px = [];
    for (let k = 0; k < d.length; k += 4) if (d[k] + d[k + 1] + d[k + 2] > 30) px.push([d[k], d[k + 1], d[k + 2]]);
    const mean = (j) => px.reduce((a, p) => a + p[j], 0) / px.length, sd = (j) => Math.sqrt(px.reduce((a, p) => a + (p[j] - mean(j)) ** 2, 0) / px.length);
    return { n: px.length, warm: mean(0) - mean(2), spread: sd(0) + sd(1) + sd(2) };
  }, url);
  const off = await stats(await page.evaluate((m) => SparkTest.renderFrame(m, 0), m));
  expect(off.n).toBeGreaterThan(200);
  expect(off.warm).toBeGreaterThan(40);
  expect(off.spread).toBeGreaterThan(40);
  await page.evaluate((m) => SparkTest.live(m, 0), m);
  await expect.poll(async () => (await stats("data:image/png;base64," + (await page.locator("#live .spark-player").screenshot()).toString("base64"))).warm, { timeout: 10000 }).toBeGreaterThan(40);
  w.check();
});

test.describe("audio mix", () => {
  test("silence outside a clip's play window; the fade multiplies the level", async ({ page }) => {
    await renderPage(page);
    const r = await page.evaluate(async () => {
      const m = { spark: 1, duration: 4, assets: { a: { src: "/assets/jingle.mp3", volume: 0.5 } }, layers: [{ id: "a", asset: "a" }],
        timeline: [{ at: 1, do: "play", target: "a", from: 0 }, { at: 1, do: "set", target: "a", to: { fade: 0 } }, { at: 1, do: "tween", target: "a", dur: 1, ease: "linear", to: { fade: 1 } }, { at: 3, do: "stop", target: "a" }] };
      const host = document.getElementById("off");
      const p = new SparkTest.Player(m, host, { offline: true });
      const buf = await SparkTest.renderAudio(p, { duration: 4 });
      const ch = buf.getChannelData(0), sr = buf.sampleRate, rms = (t0, t1) => { let s = 0, n = 0; for (let i = Math.floor(t0 * sr); i < t1 * sr; i++) (s += ch[i] * ch[i]), n++; return Math.sqrt(s / n); };
      p.destroy();
      return { before: rms(0.1, 0.9), fadeIn: rms(1.05, 1.4), full: rms(2.2, 2.9), after: rms(3.1, 3.9), length: buf.duration };
    });
    expect(r.length).toBeCloseTo(4, 2);
    expect(r.before).toBe(0);
    expect(r.after).toBe(0);
    expect(r.full).toBeGreaterThan(0.01);
    expect(r.fadeIn).toBeLessThan(r.full * 0.6);
  });

  test("nothing that makes sound: no audio at all", async ({ page }) => {
    await renderPage(page);
    expect(await page.evaluate(async () => {
      const p = new SparkTest.Player({ spark: 1, layers: [{ id: "t", text: "x" }] }, document.getElementById("off"), { offline: true });
      const r = await SparkTest.renderAudio(p);
      p.destroy();
      return r;
    })).toBe(null);
  });
});

test.describe("video export from the editor", () => {
  // Red for the first second, blue for the second, with the jingle underneath.
  async function colourProject(page) {
    await openEditor(page);
    await page.locator("spark-editor").locator("#media").setInputFiles("tests/fixtures/generated/media/jingle.mp3");
    await expect.poll(() => ed(page, (p) => p.media.length)).toBe(1);
    await ed(page, (p, s, a) => {
      a.addClip(p.media[0].id, null, 0); // (adding a clip stretches the spark to fit; the length is set last)
      const box = { x: 0, y: 0, w: 960, h: 540, text: " " };
      const r = a.addClip(null, null, 0), b = a.addClip(null, null, 1);
      s.update((d) => {
        const cs = d.tracks.flatMap((t) => t.clips);
        Object.assign(cs.find((c) => c.id === r.id), box, { dur: 1, style: { ...cs[0].style, background: "#ff0000" } });
        Object.assign(cs.find((c) => c.id === b.id), box, { dur: 1, style: { ...cs[0].style, background: "#0000ff" } });
        d.duration = 2;
      });
      s.rename("Colours");
    });
  }
  async function exportVideo(page, format) {
    await page.locator("spark-editor").getByText("Export").first().click();
    await menuPick(page, "Video");
    const dlg = page.locator("se-render");
    await expect(dlg.locator("select").nth(3).locator("option").first()).toContainText(/MP4/);
    await dlg.locator("select").nth(3).selectOption(format);
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), dlg.getByText(/^\s*Render \d/).click()]);
    await expect(dlg.locator(".done")).toBeVisible();
    return dl;
  }
  // Decode the file in the page: duration, size, centre colour at 0.5 s and 1.5 s, and its sound.
  const inspect = (page, bytes, mime) => page.evaluate(async ([bytes, mime]) => {
    const blob = new Blob([new Uint8Array(bytes)], { type: mime }), v = document.createElement("video");
    v.muted = true;
    v.src = URL.createObjectURL(blob);
    await new Promise((ok, no) => ((v.onloadeddata = ok), (v.onerror = () => no(new Error("can't decode")))));
    const colour = async (t) => {
      v.currentTime = t;
      await new Promise((ok) => (v.onseeked = ok));
      const c = Object.assign(document.createElement("canvas"), { width: 16, height: 16 }), g = c.getContext("2d");
      g.drawImage(v, 0, 0, 16, 16);
      return [...g.getImageData(8, 8, 1, 1).data.slice(0, 3)];
    };
    const out = { duration: v.duration, width: v.videoWidth, height: v.videoHeight, at05: await colour(0.5), at15: await colour(1.5) };
    try {
      const a = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await blob.arrayBuffer());
      const ch = a.getChannelData(0);
      out.audio = { duration: a.duration, peak: ch.reduce((m, x) => Math.max(m, Math.abs(x)), 0) };
    } catch { out.audio = null; }
    return out;
  }, [[...bytes], mime]);

  for (const format of ["mp4", "webm"]) {
    test(`${format.toUpperCase()}: right size, length, pictures at the right times, and sound`, async ({ page }) => {
      test.setTimeout(150_000);
      const w = watchErrors(page);
      await colourProject(page);
      const dl = await exportVideo(page, format);
      expect(dl.suggestedFilename()).toBe(`colours.${format}`);
      const info = await inspect(page, readFileSync(await dl.path()), `video/${format}`);
      expect(info.width).toBe(960);
      expect(info.height).toBe(540);
      expect(info.duration).toBeGreaterThan(1.9);
      expect(info.duration).toBeLessThan(2.15);
      expect(info.at05[0]).toBeGreaterThan(180); // red
      expect(info.at05[2]).toBeLessThan(80);
      expect(info.at15[2]).toBeGreaterThan(180); // blue
      expect(info.at15[0]).toBeLessThan(80);
      expect(info.audio?.peak).toBeGreaterThan(0.05);
      w.check();
    });
  }

  test("Sound only: a WAV of the mix (48 kHz stereo, the spark's length, with the jingle in it)", async ({ page }) => {
    test.setTimeout(90_000);
    const w = watchErrors(page);
    await colourProject(page);
    await page.locator("spark-editor").getByText("Export").first().click();
    await menuPick(page, "Sound only");
    const dlg = page.locator("se-render");
    await expect(dlg.getByText("Render sound").first()).toBeVisible();
    await expect(dlg.getByText("Frames (zip)")).toHaveCount(0); // (no picture options for sound)
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), dlg.locator("button.primary").click()]);
    expect(dl.suggestedFilename()).toBe("colours.wav");
    const bytes = readFileSync(await dl.path());
    expect(bytes.subarray(0, 4).toString()).toBe("RIFF");
    expect(bytes.subarray(8, 12).toString()).toBe("WAVE");
    expect([bytes.readUInt16LE(22), bytes.readUInt32LE(24)]).toEqual([2, 48000]);
    const seconds = bytes.readUInt32LE(40) / (2 * 2 * 48000);
    expect(seconds).toBeCloseTo(2, 1);
    let peak = 0;
    for (let i = 44; i < bytes.length; i += 2) peak = Math.max(peak, Math.abs(bytes.readInt16LE(i)));
    expect(peak / 0x7fff).toBeGreaterThan(0.05);
    await expect(dlg.locator(".done")).toContainText(/stereo · 48 kHz/);
    w.check();
  });

  test("a render can go to the shared media library (and this project) instead of downloading", async ({ page }) => {
    test.setTimeout(150_000);
    await colourProject(page);
    await page.locator("spark-editor").getByText("Export").first().click();
    await menuPick(page, "Video");
    const dlg = page.locator("se-render");
    await dlg.locator("input[name=download]").uncheck();
    await expect(dlg.locator("button.primary")).toBeDisabled(); // (nowhere to send it)
    await dlg.locator("input[name=library]").check();
    await dlg.locator("input[name=toProject]").check();
    let downloaded = false;
    page.on("download", () => (downloaded = true));
    await dlg.locator("button.primary").click();
    await expect(dlg.locator(".done")).toContainText(/added to the shared library and this project/, { timeout: 120_000 });
    expect(downloaded).toBe(false);
    const shared = await ed(page, (p, s) => s.shared.map((m) => [m.name, m.type, Math.round(m.duration)]));
    expect(shared).toEqual([["colours.mp4", "video", 2]]);
    expect(await ed(page, (p) => p.media.map((m) => m.name))).toContain("colours.mp4");
    await expect(page.locator("se-palette .section.shared .item")).toHaveCount(1);
    // Another project sees it in the shared library.
    await ed(page, (p, s, a) => a.newProjectAction());
    await expect.poll(() => ed(page, (p) => p.media.length)).toBe(0);
    await expect(page.locator("se-palette .section.shared .item")).toHaveCount(1);
  });

  test("a marked segment exports on its own: video of just that stretch, and its sound", async ({ page }) => {
    test.setTimeout(150_000);
    await colourProject(page);
    await ed(page, (p, s) => s.setRange({ start: 0.5, end: 1.5 }));
    await page.locator("se-transport .seg button[title^='Export']").click();
    await menuPick(page, "Export the segment as video");
    const dlg = page.locator("se-render");
    await expect(dlg.locator("select[name=range]")).toHaveValue("segment");
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), dlg.locator("button.primary").click()]);
    expect(dl.suggestedFilename()).toBe("colours-0.5s-1.5s.mp4");
    const info = await inspect(page, readFileSync(await dl.path()), "video/mp4");
    expect(info.duration).toBeGreaterThan(0.9);
    expect(info.duration).toBeLessThan(1.15);
    expect(info.at05[2]).toBeGreaterThan(180); // 0.5 s into the file is 1.0 s into the spark: blue
    expect(info.audio?.peak).toBeGreaterThan(0.05);
    // The sound of the segment, from the same dialog: 1 s of WAV.
    await dlg.locator("select[name=format]").selectOption("wav");
    const [wavDl] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), dlg.locator("button.primary").click()]);
    expect(wavDl.suggestedFilename()).toBe("colours-0.5s-1.5s.wav");
    const bytes = readFileSync(await wavDl.path());
    expect(bytes.readUInt32LE(40) / (2 * 2 * 48000)).toBeCloseTo(1, 1);
    // Back to the whole spark.
    await dlg.locator("select[name=range]").selectOption("all");
    await expect(dlg.locator(".note").first()).toContainText("The 2s mix");
  });

  test("4K: a 3840×2160 render", async ({ page }) => {
    test.setTimeout(180_000);
    await colourProject(page);
    await ed(page, (p, s) => s.update((d) => (d.duration = 0.5)));
    await page.locator("spark-editor").getByText("Export").first().click();
    await menuPick(page, "Video");
    const dlg = page.locator("se-render");
    await dlg.locator("select").first().selectOption("2160p");
    await expect(dlg.getByText(/^\s*Render 3840×2160/)).toBeVisible();
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 150_000 }), dlg.getByText(/^\s*Render 3840/).click()]);
    const info = await inspect(page, readFileSync(await dl.path()), "video/mp4").catch(() => null);
    expect(info && [info.width, info.height]).toEqual([3840, 2160]);
  });

  test("Frames (zip): every frame as PNG, the sound as WAV, and the ffmpeg command", async ({ page }) => {
    test.setTimeout(120_000);
    await colourProject(page);
    await page.locator("spark-editor").getByText("Export").first().click();
    await menuPick(page, "Video");
    const dlg = page.locator("se-render");
    await dlg.locator("select").nth(1).selectOption("24");
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 100_000 }), dlg.getByText("Frames (zip)").click()]);
    const entries = await readZip(new Uint8Array(readFileSync(await dl.path())), (d) => new Uint8Array(inflateRawSync(d)));
    const names = entries.map((e) => e.name);
    expect(names.filter((n) => n.startsWith("frames/")).length).toBe(48);
    expect(names).toEqual(expect.arrayContaining(["frames/00001.png", "frames/00048.png", "sound.wav", "README.txt"]));
    expect(new TextDecoder().decode(entries.find((e) => e.name === "README.txt").data)).toMatch(/ffmpeg -framerate 24 -i frames\/%05d\.png -i sound\.wav/);
    expect(new TextDecoder().decode(entries.find((e) => e.name === "sound.wav").data.slice(0, 4))).toBe("RIFF");
  });

  test("Cancel stops a render without downloading anything", async ({ page }) => {
    await colourProject(page);
    await ed(page, (p, s) => s.update((d) => (d.duration = 30)));
    await page.locator("spark-editor").getByText("Export").first().click();
    await menuPick(page, "Video");
    const dlg = page.locator("se-render");
    let downloaded = false;
    page.on("download", () => (downloaded = true));
    await dlg.getByText(/^\s*Render \d/).click();
    await expect(dlg.locator(".stat").first()).toContainText(/frame [1-9]/, { timeout: 30_000 });
    await dlg.getByText("Cancel").click();
    await expect(page.locator("#foyer-toast-stack")).toContainText(/cancelled/);
    await page.waitForTimeout(500);
    expect(downloaded).toBe(false);
  });
});
