// Draws what a sandbox program draws, as the watch shows it, so the assistant can look at it before the owner does, and
// so it can be told when words run over the round edge or into each other. The watch has 64 colours: 4 steps each of red,
// green and blue.
import {FONTS} from './fonts.js';
import {NAMES as OP} from './ops.js';

export const W = 260;
const step = v => Math.round(v / 85), colour = v => { const c = v < 0 ? 0xFFFFFF : Math.trunc(v) & 0xFFFFFF; return step(c >> 16) << 4 | step(c >> 8 & 255) << 2 | step(c & 255); };
// numbers the watch's own drawing can take
export const whole = (v, least = -3000) => !(v > least) ? least : v > 3000 ? 3000 : Math.floor(v + 0.5);

const letters = FONTS.map(({h, signs, dots}) => {
  const bytes = Uint8Array.from(atob(dots), x => x.charCodeAt(0)), out = new Map();
  let at = 0;
  for (const sign of signs.split(' ')) { const [code, w, left, step] = sign.split(',').map(Number); out.set(String.fromCharCode(code), {w, left, step, at}); at += w * h; }
  return {h, out, dot: i => bytes[i >> 2] >> (6 - 2 * (i & 3)) & 3};
});
export const SIZES = ['SMALL', 'MID', 'LARGE', 'BIG', 'HUGE', 'GIANT'];
// the letters for this text: the two big number fonts have no letters, so words come in the biggest one that has them
export const fontOf = (words, size) => { const n = Math.min(5, Math.max(0, Math.trunc(size))); return n > 3 && [...words].some(x => !letters[n].out.has(x)) ? 3 : n; };
export const lacks = words => [...words.toUpperCase()].filter(x => x !== '\n' && !letters[1].out.has(x));
export function widthOf(words, size) {
  words = words.toUpperCase();
  const {out} = letters[fontOf(words, size)];
  return [...words].reduce((n, x) => n + (out.get(x)?.step ?? 0), 0);
}
export const heightOf = (words, size) => letters[fontOf(words.toUpperCase(), size)].h;

export class Paper {
  constructor() { this.dots = new Uint8Array(W * W); this.texts = []; this.first(); }
  // what every new picture starts with: a white pen, one dot wide. What was drawn stays until clear()
  first() { this.ink = colour(0xFFFFFF); this.pen = 1; this.texts = []; this.used = 0; }
  dot(x, y, ink = this.ink) { if (x >= 0 && y >= 0 && x < W && y < W) this.dots[y * W + x] = ink; }
  box(x, y, w, h, ink = this.ink) {
    for (let j = Math.max(0, y); j < Math.min(W, y + h); j++) for (let i = Math.max(0, x); i < Math.min(W, x + w); i++) this.dots[j * W + i] = ink;
  }
  // every dot between these corners that is inside
  where(x0, y0, x1, y1, inside) {
    for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(W - 1, Math.ceil(y1)); y++) for (let x = Math.max(0, Math.floor(x0)); x <= Math.min(W - 1, Math.ceil(x1)); x++) if (inside(x, y)) this.dots[y * W + x] = this.ink;
  }
  line(x0, y0, x1, y1) {
    const p = this.pen / 2;
    if (this.pen === 1) {
      const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
      for (let i = 0; i <= n; i++) this.dot(Math.round(x0 + (x1 - x0) * i / n), Math.round(y0 + (y1 - y0) * i / n));
      return;
    }
    const dx = x1 - x0, dy = y1 - y0, l = dx * dx + dy * dy;
    this.where(Math.min(x0, x1) - p, Math.min(y0, y1) - p, Math.max(x0, x1) + p, Math.max(y0, y1) + p, (x, y) => {
      const t = l ? Math.min(1, Math.max(0, ((x - x0) * dx + (y - y0) * dy) / l)) : 0;
      return Math.hypot(x - x0 - t * dx, y - y0 - t * dy) <= p;
    });
  }
  ring(x, y, r, inside = () => true) { const p = this.pen / 2; this.where(x - r - p, y - r - p, x + r + p, y + r + p, (i, j) => Math.abs(Math.hypot(i - x, j - y) - r) <= p && inside(i - x, j - y)); }

  draw(op, a, b, c, d, e) {
    this.used++;
    switch (op) {
      case OP.CLEAR: this.dots.fill(colour(a)); this.texts = []; return;
      case OP.COLOR: this.ink = colour(a); return;
      case OP.PEN: this.pen = Math.min(100, whole(a, 1)); return;
      case OP.LINE: return this.line(whole(a), whole(b), whole(c), whole(d));
      case OP.BOX: return this.box(whole(a), whole(b), whole(c, 0), whole(d, 0));
      case OP.RECT: {
        const [x, y, w, h] = [whole(a), whole(b), whole(c, 0), whole(d, 0)], p = this.pen, q = p >> 1;
        if (!w || !h) return;
        this.box(x - q, y - q, w - 1 + p, p); this.box(x - q, y + h - 1 - q, w - 1 + p, p); this.box(x - q, y - q, p, h - 1 + p); this.box(x + w - 1 - q, y - q, p, h - 1 + p);
        return;
      }
      case OP.CIRCLE: return this.ring(whole(a), whole(b), whole(c, 0));
      case OP.DISC: { const [x, y, r] = [whole(a), whole(b), whole(c, 0)]; return this.where(x - r, y - r, x + r, y + r, (i, j) => Math.hypot(i - x, j - y) <= r + 0.3); }
      case OP.ARC: {
        const from = whole(d), long = whole(e) - from;                                 // in degrees, clockwise from the top
        if (long <= 0) return;
        return this.ring(whole(a), whole(b), whole(c, 0), (x, y) => long >= 360 || ((Math.atan2(x, -y) * 180 / Math.PI - from) % 360 + 360) % 360 <= long);
      }
      case OP.ROUND: {
        const [x, y, w, h] = [whole(a), whole(b), whole(c, 0), whole(d, 0)], r = Math.min(whole(e, 0), w >> 1, h >> 1);
        return this.where(x, y, x + w - 1, y + h - 1, (i, j) => { const p = Math.max(x + r - i, i - (x + w - 1 - r), 0), q = Math.max(y + r - j, j - (y + h - 1 - r), 0); return p * p + q * q <= r * r + r * 0.6; });
      }
      case OP.POLY: {
        const at = a.map(v => whole(v)), n = at.length >> 1;
        return this.where(0, 0, W, W, (x, y) => {
          let inside = false;
          for (let i = 0, j = n - 1; i < n; j = i++) { const [x0, y0, x1, y1] = [at[2 * i], at[2 * i + 1], at[2 * j], at[2 * j + 1]]; if (y0 > y !== y1 > y && x < (x1 - x0) * (y - y0) / (y1 - y0) + x0) inside = !inside; }
          return inside;
        });
      }
      case OP.IMAGE: {
        const x = whole(b) - (a.w >> 1), y = whole(c) - (a.h >> 1), p = a.pieces;
        for (let i = 0; i < p.length; i += 5) this.box(x + p[i + 1], y + p[i + 2], p[i + 3], p[i + 4], p[i] < 0 ? this.ink : colour(p[i]));
        return;
      }
      case OP.TEXT: return this.text(a, whole(b), whole(c), d, e);
    }
  }
  text(words, x, y, size, how) {
    const rows = words.toUpperCase().split('\n').slice(0, 8), font = letters[fontOf(words.toUpperCase().replaceAll('\n', ''), size)];
    let top = y - (rows.length * font.h >> 1);
    for (const row of rows) {
      const wide = [...row].reduce((n, l) => n + (font.out.get(l)?.step ?? 0), 0);
      let at = how <= 0 ? x : how >= 2 ? x - wide : x - (wide >> 1);
      if (row.trim()) this.texts.push({row, x: at, y: top, w: wide, h: font.h, hits: (this.ink !== 0)});
      for (const sign of row) {
        const l = font.out.get(sign);
        if (!l) continue;
        for (let j = 0; j < font.h; j++) for (let i = 0; i < l.w; i++) {
          const v = font.dot(l.at + j * l.w + i);
          if (!v) continue;
          const px = at + l.left + i, py = top + j;
          if (px < 0 || py < 0 || px >= W || py >= W) continue;
          const old = this.dots[py * W + px], mix = s => Math.round(((this.ink >> s & 3) * v + (old >> s & 3) * (3 - v)) / 3);
          this.dots[py * W + px] = mix(4) << 4 | mix(2) << 2 | mix(0);
        }
        at += l.step;
      }
      top += font.h;
    }
  }

  // as a PNG picture, the round screen in front of dark grey, every dot k times as big
  async png(k = 2, over) {
    const n = W * k, raw = new Uint8Array((n + 1) * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = x / k | 0, j = y / k | 0;
      raw[y * (n + 1) + 1 + x] = Math.hypot(i - 129.5, j - 129.5) > 130 ? 64 : over?.(i, j) ?? this.dots[j * W + i];
    }
    const zip = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
    const head = new DataView(new ArrayBuffer(13)), inks = new Uint8Array(65 * 3).fill(40);
    head.setUint32(0, n); head.setUint32(4, n); head.setUint8(8, 8); head.setUint8(9, 3);
    for (let c = 0; c < 64; c++) { inks[3 * c] = (c >> 4) * 85; inks[3 * c + 1] = (c >> 2 & 3) * 85; inks[3 * c + 2] = (c & 3) * 85; }
    const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', new Uint8Array(head.buffer)), part('PLTE', inks), part('IDAT', zip), part('IEND', new Uint8Array(0))];
    const all = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
    parts.reduce((at, p) => { all.set(p, at); return at + p.length; }, 0);
    return all;
  }
}
const CRC = Uint32Array.from({length: 256}, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ n >>> 1 : n >>> 1; return n; });
function part(name, body) {
  const out = new Uint8Array(body.length + 12), see = new DataView(out.buffer);
  see.setUint32(0, body.length);
  for (let i = 0; i < 4; i++) out[4 + i] = name.charCodeAt(i);
  out.set(body, 8);
  let crc = -1;
  for (let i = 4; i < body.length + 8; i++) crc = CRC[(crc ^ out[i]) & 255] ^ crc >>> 8;
  see.setUint32(body.length + 8, ~crc);
  return out;
}
