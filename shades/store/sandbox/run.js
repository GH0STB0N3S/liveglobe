// Runs a compiled sandbox program here, step by step the way the watch does it (Box.mc): to try a program before it is
// sent, to draw the picture the assistant gets to see, and for the tests. All numbers are 32-bit, as on the watch.
import {SIZE, MATHS, INKS, WHY} from './ops.js';

export const ITEMS = 1000, LETTERS = 200, PICTURES = 16, DOTS = 2000, PIECES = 400, CORNERS = 60;
const f = Math.fround;

export function numberText(v) {
  if (Number.isInteger(v) && Math.abs(v) < 1e9) return String(v + 0);
  const s = v.toFixed(2).replace(/\.?0+$/, '');
  return s === '-0' ? '0' : s;
}
export class Stop extends Error { constructor(why, pc) { super(WHY[why]); this.why = why; this.pc = pc; } }

// a picture made of letters as rectangles of one colour: [colour, x, y, w, h, ...]. In every row the same colours side by
// side are one piece, and a piece that is just like the one above it makes that one higher
export function pieces(rows, k) {
  const out = [];
  let above = [];                          // the places in out of the pieces in the row above, from left to right
  rows.forEach((row, y) => {
    const here = [];
    let j = 0;
    for (let x = 0; x < row.length;) {
      const ink = INKS[row[x]] ?? null, from = x;
      while (x < row.length && (INKS[row[x]] ?? null) === ink) x++;
      if (ink === null) continue;
      while (j < above.length && out[above[j] + 1] < from * k) j++;
      const p = above[j];
      if (j < above.length && out[p + 1] === from * k && out[p + 3] === (x - from) * k && out[p] === ink) { out[p + 4] += k; here.push(p); }
      else { here.push(out.length); out.push(ink, from * k, y * k, (x - from) * k, k); }
    }
    above = here;
  });
  return out;
}

export class Run {
  // host: what the program sees and does: draw(op, ...values), width(text, size), clock(i), tilt(i), and, if it wants to know, buzz, beep, keys, fps, tell, log
  constructor(program, host, seed = 1) {
    this.p = program;
    this.host = host;
    this.m = [...program.z].map(x => x === 'n' ? 0 : x === 't' ? '' : null);
    for (const [i, v] of program.k) this.m[i] = v;
    this.seed = seed;
    this.time = 0;
    this.dt = 0;
    this.pictures = 0;
    this.steps = 0;
  }
  random() { this.seed = (Math.imul(this.seed, 1103515245) + 12345) & 0x7FFFFFFF; return (this.seed >> 7) / 0x1000000; }

  // runs one of the parts the watch calls ("main", "draw", "tap" ...); false when the program has none
  call(name, ...values) {
    const start = this.p.h[name];
    if (start === undefined) return false;
    const [at, ...places] = [].concat(start);
    places.forEach((p, i) => { this.m[p] = values[i]; });
    this.go(at);
    return true;
  }
  go(at, most = 200000) {
    const m = this.m, c = this.p.c, back = [];
    let pc = at;
    const stop = why => { throw new Stop(why, pc); };
    const list = p => m[p] ?? stop(3);
    const place = (l, v) => { const i = Math.trunc(v); return i < 0 || i >= l.length ? stop(1) : i; };
    const edge = (v, n) => { const i = Math.trunc(v); return i < 0 ? Math.max(0, n + i) : Math.min(i, n); };
    const cut = s => s.length > LETTERS ? s.slice(0, LETTERS) : s;
    for (let left = most; ; left--) {
      if (!left) stop(4);
      this.steps++;
      this.at = pc;
      const op = c[pc], a = c[pc + 1], b = c[pc + 2], d = c[pc + 3], e = c[pc + 4];
      let to = pc + SIZE[op];
      switch (op) {
        case 0: return;
        case 1: to = a; break;
        case 2: if (m[a] === 0) to = b; break;
        case 3: if (m[a] !== 0) to = b; break;
        case 4: if (m[a] < m[b]) to = d; break;
        case 5: if (m[a] >= m[b]) to = d; break;
        case 6: if (m[a] === m[b]) to = d; break;
        case 7: if (m[a] !== m[b]) to = d; break;
        case 8: m[a] = m[b]; break;
        case 9: m[a] = f(m[b] + m[d]); break;
        case 10: m[a] = f(m[b] - m[d]); break;
        case 11: m[a] = f(m[b] * m[d]); break;
        case 12: m[a] = m[d] === 0 ? 0 : f(m[b] / m[d]); break;
        case 13: m[a] = m[d] === 0 ? 0 : f(m[b] % m[d]); break;
        case 14: m[a] = -m[b] + 0; break;
        case 15: m[a] = m[b] === 0 ? 1 : 0; break;
        case 16: { const l = list(b); m[a] = l[place(l, m[d])]; break; }
        case 17: { const l = list(a), i = Math.trunc(m[b]); if (i === l.length) { if (i >= ITEMS) stop(7); l.push(m[d]); } else l[place(l, i)] = m[d]; break; }
        case 18: m[a] = list(b)[d]; break;
        case 19: list(a)[b] = m[d]; break;
        case 20: { const l = list(b); if (m[d] >= l.length) to = e; else { m[a] = l[Math.trunc(m[d])]; m[d] += 1; } break; }
        case 21: { const l = list(a); if (l.length >= ITEMS) stop(7); l.push(m[b]); break; }
        case 22: m[a] = list(b).length; break;
        case 23: back.push(to); to = a; break;
        case 24: if (!back.length) return; to = back.pop(); break;
        case 25: m[a] = m[b] < m[d] ? 1 : 0; break;
        case 26: m[a] = m[b] <= m[d] ? 1 : 0; break;
        case 27: m[a] = m[b] === m[d] ? 1 : 0; break;
        case 28: m[a] = m[b] !== m[d] ? 1 : 0; break;
        case 29: m[a] = m[b] === null ? 1 : 0; break;
        case 30: m[a] = m[b] === m[d] ? 1 : 0; break;
        case 31: m[a] = cut(m[b] + m[d]); break;
        case 32: m[a] = numberText(m[b]); break;
        case 33: m[a] = Math.floor(m[b]); break;
        case 34: m[a] = Math.abs(m[b]); break;
        case 35: m[a] = m[b] < m[d] ? m[b] : m[d]; break;
        case 36: m[a] = m[b] > m[d] ? m[b] : m[d]; break;
        case 37: m[a] = this.random(); break;
        case 38: m[a] = f(Math.sin(m[b])); break;
        case 39: m[a] = f(Math.cos(m[b])); break;
        case 40: m[a] = m[b] <= 0 ? 0 : f(Math.sqrt(m[b])); break;
        case 41: m[a] = f(Math.atan2(m[b], m[d])); break;
        case 42: { const v = f(Math.pow(m[b], m[d])); m[a] = Number.isFinite(v) ? v : 0; break; }
        case 43: { const x = Math.trunc(m[d]) | 0, y = Math.trunc(m[e]) | 0; m[a] = f(b === 0 ? x & y : b === 1 ? x | y : b === 2 ? x ^ y : b === 3 ? x << y : x >> y); break; }
        case 44: { const l = []; for (let i = 0; i < b; i++) l.push(m[c[pc + 3 + i]]); m[a] = l; to = pc + 3 + b; break; }
        case 45: { const n = Math.trunc(m[b]); if (n > ITEMS) stop(7); m[a] = Array(Math.max(0, n)).fill(m[d]); break; }
        case 46: { const l = list(b); if (!l.length) stop(2); m[a] = m[d] < 0 ? l.pop() : l.shift(); break; }
        case 47: { const l = list(a), i = edge(m[b], l.length); l.splice(i, Math.max(0, Math.trunc(m[d]))); break; }
        case 48: { const l = list(b), i = edge(m[d], l.length), j = edge(m[e], l.length); m[a] = l.slice(i, Math.max(i, j)); break; }
        case 49: m[a] = list(b).indexOf(m[d]); break;
        case 50: m[a] = m[b].indexOf(m[d]); break;
        case 51: m[a] = m[b].length; break;
        case 52: m[a] = m[b][Math.trunc(m[d])] ?? ''; break;
        case 53: m[a] = m[b].toFixed(Math.min(6, Math.max(0, Math.trunc(m[d])))); break;
        case 54: { let s = m[b]; while (s.length < m[d] && s.length < LETTERS && m[e].length) s = m[e] + s; m[a] = s; break; }
        case 55: m[a] = b === 0 ? m[d].toUpperCase() : m[d].toLowerCase(); break;
        case 56: { const v = f(parseFloat(m[b])); m[a] = Number.isFinite(v) ? v : 0; break; }
        case 57: list(a).reverse(); break;
        case 58: { const lo = Math.ceil(m[b]), n = Math.floor(m[d]) - lo + 1; m[a] = f(lo + Math.floor(f(this.random() * n))); break; }
        case 59: { const v = f(b === 1 ? Math.trunc(m[d]) : b === 2 ? Math.floor(f(m[d] + 0.5)) : Math[MATHS[b]](m[d])); m[a] = Number.isFinite(v) ? v + 0 : 0; break; }
        case 69: { const l = list(a); if (l.length < 6 || l.length > 2 * CORNERS) stop(8); this.host.draw(op, l); break; }
        case 73: {
          const rows = list(b), k = Math.trunc(m[d]), w = Math.max(0, ...rows.map(r => r.length));
          if (++this.pictures > PICTURES || k < 1 || !w || w * k > 260 || rows.length * k > 260 || w * rows.length > DOTS) stop(6);
          m[a] = {w: w * k, h: rows.length * k, pieces: pieces(rows, k)};
          if (m[a].pieces.length > PIECES * 5) stop(6);
          for (const letter of rows.join('')) if (!(letter in INKS)) this.host.odd?.(letter);
          break;
        }
        case 72: this.host.draw(op, list(a), m[b], m[d]); break;
        case 74: m[a] = this.host.width(m[b], m[d]); break;
        case 75: this.host.buzz?.(m[a]); break;
        case 76: this.host.beep?.(m[a], m[b]); break;
        case 77: this.host.fps?.(m[a]); break;
        case 78: this.host.keys?.(m[a], m[b]); break;
        case 79: this.host.tell?.(m[a]); break;
        case 80: m[a] = f(this.time); break;
        case 81: m[a] = f(this.dt); break;
        case 82: m[a] = this.host.clock(b); break;
        case 83: m[a] = f(this.host.tilt(b)); break;
        case 84: this.host.log?.(m[a]); break;
        case 85: { const l = list(a); if (l.length >= ITEMS) stop(7); l.unshift(m[b]); break; }
        default: this.host.draw(op, m[a], m[b], m[d], m[e], m[c[pc + 5]]); break;          // the ones that only draw
      }
      pc = to;
    }
  }
}
