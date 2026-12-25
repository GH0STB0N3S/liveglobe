// The hologram and retro pixel filter: a photo becomes 96 x 66 big pixels, each one of ten of the watch's own colours.
// Everything turns cyan by brightness, except warm strong colours, which stay yellow and orange. The watch paints the
// blocks itself and adds the dark scan lines, so the picture never goes through anyone else's picture service.
import {decode} from './jpeg.js';

export const W = 96, H = 66;
// A black, B dark cyan, C cyan, D light cyan, E brown, F orange, G yellow, H pale yellow, I dark red, J red-orange
// (the same list is in the watch app: fenix8-face, shades/app/source/Picture.mc)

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
  return paint(img);
}

// one letter for every big pixel, a string for each row
export function paint({width, height, data}) {
  const w = W, h = H;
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
  // how much brighter a pixel is than the 7 x 7 around it: petals and edges inside a bright thing
  const local = (x, y) => {
    let sum = 0, n = 0;
    for (let j = Math.max(0, y - 3); j <= Math.min(h - 1, y + 3); j++) {
      for (let i = Math.max(0, x - 3); i <= Math.min(w - 1, x + 3); i++) { sum += lum[j * w + i]; n++; }
    }
    return lum[y * w + x] - sum / n;
  };
  const small = new Uint8Array(w * h);
  for (let o = 0; o < small.length; o++) {
    const r = rgb[o * 3], g = rgb[o * 3 + 1], b = rgb[o * 3 + 2];
    const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b);
    const t = (lum[o] - lo) / span;
    // warm: red, orange or yellow (hue up to 62 degrees), strong and not dark
    if (r === mx && d > 0.55 * mx && mx > 110 && g >= b && 60 * (g - b) / d <= 62) {
      const hue = 60 * (g - b) / d;
      if (hue < 16) small[o] = mx > 170 ? 9 : 8;
      else {
        const q = local(o % w, Math.floor(o / w)), top = hue > 38 && t > 0.6 ? 6 : 5;
        small[o] = t < 0.42 ? 4 : q > 16 && top === 6 ? 7 : q > -8 ? top : q > -24 ? 5 : 4;
      }
    } else small[o] = t < 0.22 ? 0 : t < 0.52 ? 1 : t < 0.82 ? 2 : 3;
  }
  const R = 7;        // round corners, to sit inside the watch's round-cornered frame
  const corner = (x, y) => (R - Math.min(x, w - 1 - x) - 0.5) ** 2 + (R - Math.min(y, h - 1 - y) - 0.5) ** 2 > R * R
    && Math.min(x, w - 1 - x) < R && Math.min(y, h - 1 - y) < R;
  const rows = [];
  for (let y = 0; y < h; y++) {
    const shift = y === 8 || y === 9 ? 3 : 0;      // one strip slips sideways
    let row = '';
    for (let x = 0; x < w; x++) {
      row += String.fromCharCode(65 + (corner(x, y) ? 0 : small[y * w + (x - shift + w) % w]));
    }
    rows.push(row);
  }
  return rows;
}
