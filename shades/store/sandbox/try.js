// Tries a compiled sandbox program out before the watch gets it: starts it, draws, presses everything there is to press,
// lets it run, then presses at random for a while. Says where it stops, and what would look wrong on the round screen.
import {Run, Stop} from './run.js';
import {Paper, W, widthOf, lacks} from './paint.js';
import {pack, bytes, MOST_BYTES} from './state.js';
import {NAMES as OP} from './ops.js';

const TRIED = 1200000;                      // steps in all
export const A_SECOND = 40000;              // about so many the watch does

const lineAt = (lines, pc) => { let line = 1; for (const [at, l] of lines) { if (at > pc) break; line = l; } return line; };
export { lineAt };

// a program that runs on paper: start(), then act('up'), act('tap', x, y), pass(seconds)
export class Trial {
  constructor(program, date = new Date(), seed = 12345) {
    this.program = program;
    this.paper = new Paper();
    this.fps = program.f;
    this.keys = ['', ''];
    this.logs = [];
    this.told = [];
    this.odd = new Set();
    this.drawSteps = 0;
    this.tilt = [0, 0];
    const clock = [date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), date.getUTCDay(), date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds()];
    this.run = new Run(program, {
      draw: (op, ...v) => this.paint(op, v), width: widthOf, clock: i => clock[i], tilt: i => this.tilt[i], fps: n => { this.fps = Math.min(12, Math.max(0, n)); }, keys: (a, b) => { this.keys = [a, b]; },
      log: x => { if (this.logs.length < 40) this.logs.push(x); }, tell: x => { this.told.push(x); }, odd: x => this.odd.add(x),
    }, seed);
  }
  // it draws outside draw() too: on the old picture, which the next draw() may wipe
  paint(op, v) {
    if (op === OP.BOX) { const [x, y, w, h] = v; this.paper.texts = this.paper.texts.filter(t => !(t.x >= x && t.y + t.h * 0.2 >= y && t.x + t.w <= x + w && t.y + t.h * 0.8 <= y + h)); }
    this.paper.draw(op, ...v);
    this.onPaint?.(op, v);
  }
  start(load) {
    this.run.call('main');
    this.run.call('setup');
    load?.(this.run.m);
    this.draw(0);
  }
  draw(dt = 0) {
    const was = this.run.steps;
    this.run.dt = dt;
    this.paper.first();
    this.run.call('draw');
    this.drawSteps = Math.max(this.drawSteps, this.run.steps - was);
  }
  act(what, ...values) { if (this.run.call(what, ...values)) this.draw(0); }
  pass(seconds) {
    const step = this.fps ? 1 / this.fps : 1;
    for (let t = 0; t < seconds; t += step) { this.run.time += step; if (this.fps) this.draw(step); }
  }
  png(k) {
    const labels = new Paper();
    labels.draw(OP.COLOR, 0xFF0000);
    labels.text(this.keys[0], 19, W / 2 + 14, 0, 0);
    labels.text(this.keys[1], 37, W / 2 + 66, 0, 0);
    return this.paper.png(k, (x, y) => labels.dots[y * W + x] || (Math.hypot(x - 129.5, y - 129.5) > 128 ? 0x20 : undefined));
  }
}

export function tryOut(program, date) {
  const t = new Trial(program, date), notes = new Map(), {h} = program;
  const note = (key, text) => { if (notes.size < 12 && !notes.has(key)) notes.set(key, text); };
  let doing = 'at the start', state = 0;
  for (const name of program.idle) note('idle ' + name, `${name}() is never called; the watch itself only calls setup(), draw(), up(), down(), tap(x, y), swipe(way) and news()`);
  const look = () => {
    const line = l => l === undefined ? '' : `line ${l}: `;
    for (const s of t.paper.texts) {
      if (!s.hits) continue;
      const half = s.h * 0.36, mid = s.y + s.h / 2, far = Math.max(Math.abs(mid - half - W / 2), Math.abs(mid + half - W / 2)), room = far >= 127 ? 0 : Math.sqrt(127 * 127 - far * far);
      if (s.x < W / 2 - room - 2 || s.x + s.w > W / 2 + room + 2) note('edge ' + s.line, `${line(s.line)}"${s.row}" runs over the round edge: around y ${Math.round(mid)} only x ${Math.ceil(W / 2 - room)} to ${Math.floor(W / 2 + room)} can be seen (${doing})`);
      for (const o of t.paper.texts) {
        if (o === s) break;
        const up = o.y + o.h / 2, x = Math.min(o.x + o.w, s.x + s.w) - Math.max(o.x, s.x), y = Math.min(up + o.h * 0.36, mid + half) - Math.max(up - o.h * 0.36, mid - half);
        if (o.hits && x > 3 && y > 3) note(`on ${o.line} ${s.line}`, `${line(s.line)}"${s.row}" is written over "${o.row}" (${doing})`);
      }
    }
  };
  t.onPaint = (op, v) => {
    if (op === OP.TEXT) {
      const l = lineAt(program.lines, t.run.at);
      for (let i = t.paper.texts.length - 1; i >= 0 && t.paper.texts[i].line === undefined; i--) t.paper.texts[i].line = l;
      const odd = lacks(v[0]);
      if (odd.length) note('sign ' + l, `line ${l}: the watch has no letter for ${[...new Set(odd)].map(x => JSON.stringify(x)).join(' ')}; it has A to Z, 0 to 9, plain signs and °`);
    }
  };
  const step = (say, fn) => { doing = say; fn(); look(); };
  try {
    step('at the start', () => t.start());
    const blank = t.paper.used < 2;
    step('while it runs', () => t.pass(2));
    const spots = [[130, 130], [130, 40], [130, 220], [40, 130], [220, 130]], ways = ['left', 'right', 'up', 'down'];
    const all = [...(h.up ? [['up']] : []), ...(h.down ? [['down']] : []), ...(h.tap ? spots.map(s => ['tap', ...s]) : []), ...(h.swipe ? ways.map(w => ['swipe', w]) : [])];
    const words = a => a[0] === 'tap' ? `after tap(${a[1]}, ${a[2]})` : a[0] === 'swipe' ? `after swipe("${a[1]}")` : `after ${a[0]}()`;
    for (const a of all) step(words(a), () => { t.act(...a); t.pass(0.5); });
    if (h.news) step('after news()', () => t.act('news'));
    if (blank && !t.paper.used) note('blank', 'draw() draws nothing');
    // then at random: what goes wrong only later, after the game is won or the list is empty
    let r = 7;
    const rnd = n => { r = (Math.imul(r, 1103515245) + 12345) & 0x7FFFFFFF; return (r >> 8) % n; };
    for (let i = 0; i < 400 && t.run.steps < TRIED; i++) {
      t.tilt = [(rnd(21) - 10) / 10, (rnd(21) - 10) / 10];
      const a = all.length ? all[rnd(all.length)] : ['draw'];
      if (a[0] === 'tap') { a[1] = rnd(260); a[2] = rnd(260); }
      step(`${words(a)}, after ${i + all.length + 1} presses`, () => { if (all.length) t.act(...a); t.pass(rnd(4) / 4); });
      if (i % 50 === 0) state = Math.max(state, bytes(pack(program.g, t.run.m)));
    }
  } catch (e) {
    if (!(e instanceof Stop)) throw e;
    return {stop: {line: lineAt(program.lines, e.pc), message: `it stops ${doing}: ${e.message}`}, notes: [...notes.values()], log: t.logs};
  }
  if (t.odd.size) note('odd', `picture() has no colour for ${[...t.odd].join(' ')}; those dots stay empty`);
  if (t.fps && t.drawSteps * t.fps > A_SECOND) note('slow', `draw() takes ${t.drawSteps} steps; the watch does about ${A_SECOND} a second, so it will show about ${Math.max(1, Math.round(A_SECOND / t.drawSteps))} pictures a second, not ${t.fps}`);
  if (state > MOST_BYTES) note('big', 'it holds too much to be kept when the owner leaves it; make the lists smaller');
  if (!h.up && !h.down && !h.tap && !h.swipe && !t.fps && !h.news) note('still', 'nothing in it can change: there is no up(), down(), tap(x, y), swipe(way) or news()');
  return {notes: [...notes.values()], log: t.logs, steps: t.drawSteps, state};
}
