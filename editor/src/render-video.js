// Video export: renders the project frame by frame at exact times (never the wall clock), mixes its
// sound offline, and encodes both with WebCodecs into MP4 or WebM via Mediabunny (MPL-2.0, bundled).
// Where the browser has no encoder, renderFrames() makes a zip of PNG frames plus a WAV instead.
import { Player } from "../../src/player.js";
import { FrameRenderer, renderAudio } from "../../src/render.js";
import { writeZip } from "../../src/zip.js";
import { compile } from "./compile.js";
import * as media from "./media.js";
import {
  Output, Mp4OutputFormat, WebMOutputFormat, BufferTarget, CanvasSource, AudioBufferSource,
  QUALITY_LOW, QUALITY_MEDIUM, QUALITY_HIGH, QUALITY_VERY_HIGH, getFirstEncodableVideoCodec, canEncodeAudio,
} from "mediabunny";

export const QUALITIES = { low: QUALITY_LOW, medium: QUALITY_MEDIUM, high: QUALITY_HIGH, best: QUALITY_VERY_HIGH };
const VIDEO_CODECS = { mp4: ["avc", "hevc", "av1", "vp9"], webm: ["vp9", "av1", "vp8"] };
const AUDIO_CODECS = { mp4: ["aac", "opus"], webm: ["opus", "vorbis"] };
const even = (n) => Math.max(2, Math.round(n / 2) * 2); // H.264 needs even dimensions

// Output size for a resolution choice, keeping the stage's aspect ratio.
export function outputSize(project, choice) {
  const [W, H] = project.size, landscape = W >= H;
  const target = { "720p": 720, "1080p": 1080, "1440p": 1440, "2160p": 2160 }[choice];
  if (target) return landscape ? [even((W / H) * target), even(target)] : [even(target), even((H / W) * target)];
  const k = choice === "half" ? 0.5 : choice === "double" ? 2 : 1;
  return [even(W * k), even(H * k)];
}

// What this browser can encode at a size: { mp4: { video, audio }, webm: { video, audio } } (codec names or null).
export async function capabilities(width, height) {
  const out = {};
  if (typeof VideoEncoder === "undefined") return { mp4: { video: null, audio: null }, webm: { video: null, audio: null } };
  for (const f of ["mp4", "webm"]) {
    const video = await getFirstEncodableVideoCodec(VIDEO_CODECS[f], { width, height }).catch(() => null);
    let audio = null;
    for (const c of AUDIO_CODECS[f]) if (await canEncodeAudio(c).catch(() => false)) { audio = c; break; }
    out[f] = { video, audio };
  }
  return out;
}

// An offline player of the project at a size, in a hidden host (laid out, so computed styles are exact).
async function offlinePlayer(project, width) {
  await media.ensureUrls(project.media);
  const host = document.createElement("div");
  Object.assign(host.style, { position: "fixed", left: "-100000px", top: "0", width: project.size[0] + "px", pointerEvents: "none" });
  document.body.append(host);
  const player = new Player(compile(project, media.urlFor), host, { offline: true, renderScale: width / project.size[0] });
  return { player, done: () => (player.destroy(), host.remove()) };
}

export class Cancelled extends Error {}

// The stretch to render: opts.range { start, end } (a segment), else the whole spark.
const span = (project, opts) => (opts.range ? [Math.max(0, opts.range.start), Math.min(project.duration, opts.range.end)] : [0, project.duration]);

// The mix from `from` seconds on (the sound of a segment: mixed up to its end, then the lead-in dropped).
async function mixFor(player, from, to) {
  const mix = await renderAudio(player, { duration: to });
  if (!mix || from <= 0) return mix;
  const n0 = Math.min(mix.length - 1, Math.round(from * mix.sampleRate));
  const out = new AudioBuffer({ length: Math.max(1, mix.length - n0), numberOfChannels: mix.numberOfChannels, sampleRate: mix.sampleRate });
  for (let c = 0; c < mix.numberOfChannels; c++) out.copyToChannel(mix.getChannelData(c).subarray(n0), c);
  return out;
}

// Renders the project to a video. opts: { resolution, fps, quality, format: mp4|webm, audio, range? }.
// onStage(name) and onProgress(frame, total) report progress; signal (AbortSignal) cancels.
export async function renderVideo(project, opts, { onStage = () => {}, onProgress = () => {}, signal } = {}) {
  const [width, height] = outputSize(project, opts.resolution), fps = opts.fps || 30, fmt = opts.format === "webm" ? "webm" : "mp4", [from, to] = span(project, opts);
  const caps = (await capabilities(width, height))[fmt];
  if (!caps.video) throw new Error(`This browser can't encode ${fmt.toUpperCase()} video at ${width}×${height}`);
  onStage("Preparing media");
  const { player, done } = await offlinePlayer(project, width);
  let output;
  try {
    const renderer = new FrameRenderer(player, { width, height });
    await renderer.ready();
    output = new Output({ format: fmt === "mp4" ? new Mp4OutputFormat({ fastStart: "in-memory" }) : new WebMOutputFormat(), target: new BufferTarget() });
    const video = new CanvasSource(renderer.canvas, { codec: caps.video, quality: QUALITIES[opts.quality] || QUALITY_HIGH });
    output.addVideoTrack(video, { frameRate: fps });
    let audio = null, mix = null;
    if (opts.audio !== false && caps.audio) {
      onStage("Mixing sound");
      mix = await mixFor(player, from, to);
      if (mix) {
        audio = new AudioBufferSource({ codec: caps.audio, quality: QUALITIES[opts.quality] || QUALITY_HIGH });
        output.addAudioTrack(audio);
      }
    }
    await output.start();
    if (audio) await audio.add(mix);
    onStage("Rendering frames");
    const total = Math.max(1, Math.round((to - from) * fps));
    for (let i = 0; i < total; i++) {
      if (signal?.aborted) throw new Cancelled("cancelled");
      await renderer.frame(from + i / fps);
      await video.add(i / fps, 1 / fps);
      onProgress(i + 1, total);
    }
    onStage("Finishing");
    video.close();
    audio?.close();
    await output.finalize();
    const mime = fmt === "mp4" ? "video/mp4" : "video/webm";
    return { blob: new Blob([output.target.buffer], { type: mime }), ext: fmt, width, height, fps, frames: total, from, to, videoCodec: caps.video, audioCodec: audio ? caps.audio : null };
  } catch (e) {
    await output?.cancel().catch(() => {});
    throw e;
  } finally {
    done();
  }
}

// 16-bit PCM WAV of an AudioBuffer.
export function wav(buffer) {
  const ch = buffer.numberOfChannels, n = buffer.length, sr = buffer.sampleRate, data = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const str = (o, s) => [...s].forEach((c, i) => data.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF"); data.setUint32(4, 36 + n * ch * 2, true); str(8, "WAVE"); str(12, "fmt ");
  data.setUint32(16, 16, true); data.setUint16(20, 1, true); data.setUint16(22, ch, true); data.setUint32(24, sr, true);
  data.setUint32(28, sr * ch * 2, true); data.setUint16(32, ch * 2, true); data.setUint16(34, 16, true); str(36, "data"); data.setUint32(40, n * ch * 2, true);
  const chans = Array.from({ length: ch }, (_, c) => buffer.getChannelData(c));
  for (let i = 0, o = 44; i < n; i++) for (let c = 0; c < ch; c++, o += 2) data.setInt16(o, Math.max(-1, Math.min(1, chans[c][i])) * 0x7fff, true);
  return new Uint8Array(data.buffer);
}

// Just the mixed sound, as a WAV file.
export async function renderSound(project, opts, { onStage = () => {}, onProgress = () => {}, signal } = {}) {
  onStage("Preparing media");
  const { player, done } = await offlinePlayer(project, 320);
  try {
    if (signal?.aborted) throw new Cancelled("cancelled");
    onStage("Mixing sound");
    onProgress(0, 1);
    const [from, to] = span(project, opts), mix = await mixFor(player, from, to);
    if (!mix) throw new Error(opts.range ? "This segment has no sound to export" : "This spark has no sound to export");
    if (signal?.aborted) throw new Cancelled("cancelled");
    onProgress(1, 1);
    return { blob: new Blob([wav(mix)], { type: "audio/wav" }), ext: "wav", audioOnly: true, from, to, seconds: mix.duration, sampleRate: mix.sampleRate, channels: mix.numberOfChannels };
  } finally {
    done();
  }
}

// The no-encoder fallback: frames/00001.png … plus sound.wav and a README with the ffmpeg command.
export async function renderFrames(project, opts, { onStage = () => {}, onProgress = () => {}, signal } = {}) {
  const [width, height] = outputSize(project, opts.resolution), fps = opts.fps || 30, [from, to] = span(project, opts);
  onStage("Preparing media");
  const { player, done } = await offlinePlayer(project, width);
  try {
    const renderer = new FrameRenderer(player, { width, height });
    await renderer.ready();
    const files = [], total = Math.max(1, Math.round((to - from) * fps));
    onStage("Rendering frames");
    for (let i = 0; i < total; i++) {
      if (signal?.aborted) throw new Cancelled("cancelled");
      await renderer.frame(from + i / fps);
      const png = await new Promise((ok) => renderer.canvas.toBlob(ok, "image/png"));
      files.push({ name: `frames/${String(i + 1).padStart(5, "0")}.png`, data: new Uint8Array(await png.arrayBuffer()) });
      onProgress(i + 1, total);
    }
    onStage("Mixing sound");
    const mix = opts.audio !== false ? await mixFor(player, from, to) : null;
    if (mix) files.push({ name: "sound.wav", data: wav(mix) });
    const cmd = `ffmpeg -framerate ${fps} -i frames/%05d.png ${mix ? "-i sound.wav -c:a aac -b:a 192k " : ""}-c:v libx264 -pix_fmt yuv420p -crf 18 out.mp4`;
    files.push({ name: "README.txt", data: new TextEncoder().encode(`${project.title}${opts.range ? ` (${from}s to ${to}s)` : ""}: ${total} frames at ${fps} fps, ${width}×${height}.\nJoin them into a video with ffmpeg:\n\n  ${cmd}\n`) });
    return { blob: new Blob([writeZip(files)], { type: "application/zip" }), ext: "zip", width, height, fps, frames: total, from, to };
  } finally {
    done();
  }
}
