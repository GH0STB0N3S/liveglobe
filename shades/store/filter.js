// The hologram and retro pixel filter: a photo becomes a 192 x 132 picture in the watch's own 64 colours. Big 2 x 2
// pixels, everything in cyan by brightness except warm strong colours, which stay yellow and orange; dark scan lines
// and one shifted strip on top.
import {decode} from './jpeg.js';

export const W = 192, H = 132;
const PAL = [[0, 0, 0], [0, 85, 85], [0, 170, 170], [85, 255, 255], [170, 85, 0], [255, 170, 0], [255, 255, 0],
  [255, 255, 170], [170, 0, 0], [255, 85, 0]];
const down = v => Math.max(0, v - 85);
const COLOURS = [...PAL, ...PAL.map(c => c.map(down))];     // the second half is the first under a scan line

// width and height from the JPEG's own header, so a huge picture is refused before it is unpacked
export function jpegSize(b) {
  if (b[0] !== 0xFF || b[1] !== 0xD8) throw new Error('not a JPEG');
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xFF) { i++; continue; }
    const m = b[i + 1];
    if (m === 0xFF) { i++; continue; }
    if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) {
      return {height: b[i + 5] * 256 + b[i + 6], width: b[i + 7] * 256 + b[i + 8]};
    }
    if (m === 0x01 || (m >= 0xD0 && m <= 0xD8)) { i += 2; continue; }
    i += 2 + b[i + 2] * 256 + b[i + 3];
  }
  throw new Error('no size in the JPEG');
}

export async function filterPhoto(bytes) {
  const size = jpegSize(bytes);
  if (size.width < 32 || size.height < 32) throw new Error('too small');
  if (size.width * size.height > 4e6) throw new Error('over 4 megapixels, shrink it to 1600 across');
  const img = decode(bytes, {useTArray: true, maxResolutionInMP: 5, maxMemoryUsageInMB: 90});
  return png(paint(img));
}

// palette numbers for every pixel of the finished picture
export function paint({width, height, data}) {
  const w = W / 2, h = H / 2;
  const cw = Math.min(width, height * W / H), ch = cw * H / W;
  const x0 = (width - cw) / 2, y0 = (height - ch) / 2;
  const rgb = new Float32Array(w * h * 3), lum = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const ya = Math.floor(y0 + y * ch / h), yb = Math.max(ya + 1, Math.floor(y0 + (y + 1) * ch / h));
    for (let x = 0; x < w; x++) {
      const xa = Math.floor(x0 + x * cw / w), xb = Math.max(xa + 1, Math.floor(x0 + (x + 1) * cw / w));
      let r = 0, g = 0, b = 0, n = 0;
      for (let j = ya; j < yb && j < height; j++) {
        for (let i = xa; i < xb && i < width; i++) {
          const k = (j * width + i) * 4;
          r += data[k]; g += data[k + 1]; b += data[k + 2]; n++;
        }
      }
      const o = y * w + x;
      rgb[o * 3] = r / n; rgb[o * 3 + 1] = g / n; rgb[o * 3 + 2] = b / n;
      lum[o] = (0.3 * r + 0.59 * g + 0.11 * b) / n;
    }
  }
  const sorted = Float32Array.from(lum).sort();
  const lo = sorted[Math.floor(sorted.length * 0.04)], hi = sorted[Math.floor(sorted.length * 0.97)];
  const span = Math.max(24, hi - lo);
  const small = new Uint8Array(w * h);
  for (let o = 0; o < small.length; o++) {
    const r = rgb[o * 3], g = rgb[o * 3 + 1], b = rgb[o * 3 + 2];
    const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b);
    const t = (lum[o] - lo) / span;
    // warm: red, orange or yellow (hue up to 62 degrees), strong and not dark
    if (r === mx && d > 0.55 * mx && mx > 110 && g >= b && 60 * (g - b) / d <= 62) {
      const hue = 60 * (g - b) / d;
      if (hue < 16) small[o] = mx > 170 ? 9 : 8;
      else small[o] = t > 1.02 ? 7 : t > 0.72 ? (hue > 38 ? 6 : 5) : t > 0.42 ? 5 : 4;
    } else small[o] = t < 0.22 ? 0 : t < 0.52 ? 1 : t < 0.82 ? 2 : 3;
  }
  const out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    const shift = y >= 16 && y < 20 ? 6 : 0;
    const line = y % 4 === 3 ? PAL.length : 0;
    for (let x = 0; x < W; x++) out[y * W + (x + shift) % W] = small[(y >> 1) * w + (x >> 1)] + line;
  }
  return out;
}

const CRC = new Uint32Array(256).map((_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1;
  return n;
});
function chunk(type, body) {
  const out = new Uint8Array(body.length + 12), v = new DataView(out.buffer);
  v.setUint32(0, body.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(body, 8);
  let c = 0xFFFFFFFF;
  for (let i = 4; i < body.length + 8; i++) c = CRC[(c ^ out[i]) & 255] ^ (c >>> 8);
  v.setUint32(body.length + 8, ~c >>> 0);
  return out;
}

export async function png(px) {
  const raw = new Uint8Array((W + 1) * H);
  for (let y = 0; y < H; y++) raw.set(px.subarray(y * W, (y + 1) * W), y * (W + 1) + 1);
  const z = new Uint8Array(await new Response(new Blob([raw]).stream()
    .pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const head = new Uint8Array(13), v = new DataView(head.buffer);
  v.setUint32(0, W); v.setUint32(4, H); head[8] = 8; head[9] = 3;
  const parts = [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk('IHDR', head),
    chunk('PLTE', Uint8Array.from(COLOURS.flat())), chunk('IDAT', z), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
