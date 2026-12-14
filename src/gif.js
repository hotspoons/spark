// A small GIF decoder, so animated GIFs follow the show's clock (pause, seek, loop) instead of the
// browser's own. Returns { width, height, duration (ms), frames: [{ image: ImageData, start, delay }] },
// each frame fully composited (disposal methods, transparency and interlacing handled).

function lzw(data, minCode, count) {
  const out = new Uint8Array(count), clear = 1 << minCode, eoi = clear + 1;
  const prefix = new Uint16Array(4096), suffix = new Uint8Array(4096), stack = new Uint8Array(4097);
  for (let i = 0; i < clear; i++) suffix[i] = i;
  let size = minCode + 1, mask = (1 << size) - 1, next = eoi + 1;
  let old = -1, first = 0, acc = 0, bits = 0, dp = 0, op = 0;
  while (op < count) {
    while (bits < size) {
      if (dp >= data.length) return out;
      acc |= data[dp++] << bits;
      bits += 8;
    }
    let code = acc & mask;
    acc >>>= size;
    bits -= size;
    if (code === clear) { size = minCode + 1; mask = (1 << size) - 1; next = eoi + 1; old = -1; continue; }
    if (code === eoi) break;
    if (old === -1) { out[op++] = suffix[code]; old = first = code; continue; }
    const incoming = code;
    let sp = 0;
    if (code >= next) { stack[sp++] = first; code = old; }
    while (code >= clear) { stack[sp++] = suffix[code]; code = prefix[code]; }
    first = suffix[code];
    stack[sp++] = first;
    while (sp > 0 && op < count) out[op++] = stack[--sp];
    if (next < 4096) {
      prefix[next] = old;
      suffix[next] = first;
      if ((++next & mask) === 0 && next < 4096) mask = (1 << ++size) - 1;
    }
    old = incoming;
  }
  return out;
}

const interlacedRows = (h) => {
  const rows = [];
  for (const [start, step] of [[0, 8], [4, 8], [2, 4], [1, 2]]) for (let y = start; y < h; y += step) rows.push(y);
  return rows;
};

export function decodeGIF(buf) {
  const b = new Uint8Array(buf);
  if (b[0] !== 0x47 || b[1] !== 0x49 || b[2] !== 0x46) throw new Error("not a GIF");
  let p = 6;
  const u16 = () => ((p += 2), b[p - 2] | (b[p - 1] << 8));
  const table = (flags) => { const n = 3 * (1 << ((flags & 7) + 1)); p += n; return b.subarray(p - n, p); };
  const W = u16(), H = u16(), flags = b[p];
  p += 3;
  const global = flags & 0x80 ? table(flags) : null;
  const px = new Uint8ClampedArray(W * H * 4), frames = [];
  let gce = { disposal: 0, trans: -1, delay: 10 }, t = 0;
  while (p < b.length) {
    const kind = b[p++];
    if (kind === 0x3b) break;
    if (kind === 0x21) {
      if (b[p++] === 0xf9) {
        const pf = b[p + 1];
        p += 2;
        const delay = u16(), trans = b[p];
        gce = { disposal: (pf >> 2) & 7, trans: pf & 1 ? trans : -1, delay: delay <= 1 ? 10 : delay }; // browsers treat 0-1 as 100 ms
        p += 2;
      } else {
        while (b[p]) p += b[p] + 1;
        p++;
      }
      continue;
    }
    if (kind !== 0x2c) break;
    const x = u16(), y = u16(), w = u16(), h = u16(), lf = b[p++];
    const colors = lf & 0x80 ? table(lf) : global;
    const minCode = b[p++];
    let len = 0;
    for (let q = p; b[q]; q += b[q] + 1) len += b[q];
    const data = new Uint8Array(len);
    for (let o = 0; b[p]; p += b[p] + 1) { data.set(b.subarray(p + 1, p + 1 + b[p]), o); o += b[p]; }
    p++;
    const idx = lzw(data, minCode, w * h), rows = lf & 0x40 ? interlacedRows(h) : null;
    const saved = gce.disposal === 3 ? px.slice() : null;
    for (let i = 0; i < w * h; i++) {
      const c = idx[i];
      if (c === gce.trans || !colors) continue;
      const X = x + (i % w), Y = y + (rows ? rows[(i / w) | 0] : (i / w) | 0);
      if (X >= W || Y >= H) continue;
      const d = (Y * W + X) * 4;
      px[d] = colors[c * 3]; px[d + 1] = colors[c * 3 + 1]; px[d + 2] = colors[c * 3 + 2]; px[d + 3] = 255;
    }
    frames.push({ image: new ImageData(px.slice(), W, H), start: t, delay: gce.delay * 10 });
    t += gce.delay * 10;
    if (gce.disposal === 2) for (let r = y; r < Math.min(H, y + h); r++) px.fill(0, (r * W + x) * 4, (r * W + Math.min(W, x + w)) * 4);
    else if (saved) px.set(saved);
    gce = { disposal: 0, trans: -1, delay: 10 };
  }
  if (!frames.length) throw new Error("GIF has no frames");
  return { width: W, height: H, duration: t, frames };
}

// The frame showing `ms` into the animation (it loops).
export function frameAt(gif, ms) {
  const t = ((ms % gif.duration) + gif.duration) % gif.duration;
  let lo = 0, hi = gif.frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (gif.frames[mid].start <= t) lo = mid; else hi = mid - 1;
  }
  return lo;
}
