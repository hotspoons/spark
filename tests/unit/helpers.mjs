// Shared helpers for the unit tests (node --test). The library's pure modules run in Node as they are;
// the GIF decoder only needs an ImageData stand-in.
import { readFileSync } from "node:fs";

globalThis.ImageData ??= class ImageData {
  constructor(data, width, height) {
    Object.assign(this, { data, width, height });
  }
};

export const root = new URL("../../", import.meta.url);
export const asset = (name) => new Uint8Array(readFileSync(new URL(`assets/${name}`, root)));
export const fixture = (name) => new Uint8Array(readFileSync(new URL(`tests/fixtures/${name}`, root)));
export const json = (path) => JSON.parse(readFileSync(new URL(path, root), "utf8"));
export const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
export const dataUri = (mime, bytes) => `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;
