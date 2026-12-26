// Turns a sandbox program (read.js) into numbers the watch can run, and refuses what could go wrong there: every variable
// holds one kind of thing, found out from how it is used, so nothing has to be checked while it runs. Functions keep their
// variables in fixed places, so none may call itself.
import {read, Fault} from './read.js';
import {NAMES as OP, SIZE, MATHS, BITS, CLOCK} from './ops.js';
import {numberText} from './run.js';

export {Fault};
export const MOST = {source: 24000, code: 5000, places: 900};

// ---- kinds of things ----
const NUM = {k: 'num'}, TEXT = {k: 'text'}, PIC = {k: 'pic'}, NONE = {k: 'none'};
const A_NUM = 1, A_TEXT = 2, A_LIST = 4, OTHER = 8;
const some = (nul, can = 15) => ({k: 'some', nul, can});               // not known yet; can: what it can still turn out to be
const bit = t => ({num: A_NUM, text: A_TEXT, list: A_LIST})[t.k] ?? OTHER;
const listOf = of => ({k: 'list', of});
const real = t => { while (t.is) t = t.is; return t; };
const holds = (t, x) => { t = real(t); return t === x || (t.k === 'list' ? holds(t.of, x) : t.k === 'rec' && [...t.fields.values()].some(f => holds(f, x))); };
function say(t) {
  t = real(t);
  return {num: 'a number', text: 'a text', pic: 'a picture', none: 'nothing', some: 'something unknown', list: 'a list'}[t.k] ?? `a thing {${[...t.fields.keys()].join(', ')}}`;
}
// the kind in short, to compare two versions of a program
export function brief(t) {
  t = real(t);
  return t.k === 'list' ? '[' + brief(t.of) : t.k === 'rec' ? '{' + [...t.fields].map(([n, f]) => n + ':' + brief(f)).join() + '}' : t.k[0];
}

// ---- what the watch offers: n a number, s a text, a either, p a picture, l a list of numbers, r a list of texts; = what it is when left out ----
const OFFERS = {};
for (const [names, op, takes, gives = NONE, plus] of [
  ['clear background', 'CLEAR', 'n=0'], ['color', 'COLOR', 'n'], ['pen lineWidth', 'PEN', 'n'], ['line', 'LINE', 'n n n n'], ['rect', 'RECT', 'n n n n'],
  ['fillRect', 'BOX', 'n n n n'], ['circle', 'CIRCLE', 'n n n'], ['fillCircle disc', 'DISC', 'n n n'], ['arc', 'ARC', 'n n n n n'], ['poly fillPoly', 'POLY', 'l'],
  ['fillRound', 'ROUND', 'n n n n n'], ['text', 'TEXT', 'a n n n=1 n=1'], ['image', 'IMAGE', 'p n n'], ['picture', 'PICTURE', 'r n=1', PIC], ['textWidth', 'WIDTH', 'a n=1', NUM],
  ['buzz', 'BUZZ', 'n=100'], ['beep', 'BEEP', 'n=880 n=100'], ['fps', 'FPS', 'n'], ['keys', 'KEYS', 's s'], ['tell', 'TELL', 'a'], ['time', 'TIME', '', NUM], ['dt', 'DT', '', NUM],
  ...CLOCK.map((name, i) => [name, 'CLOCK', '', NUM, i]), ['tiltX', 'TILT', '', NUM, 0], ['tiltY', 'TILT', '', NUM, 1],
]) {
  const list = takes ? takes.split(' ').map(x => { const [kind, other] = x.split('='); return {kind, other: other && Number(other)}; }) : [];
  for (const name of names.split(' ')) OFFERS[name] = {op, takes: list, gives, plus};
}
const KIND = {n: NUM, s: TEXT, p: PIC, l: listOf(NUM), r: listOf(TEXT)};
export const FIXED = {
  W: 260, H: 260, BLACK: 0, WHITE: 0xFFFFFF, RED: 0xFF0000, DARKRED: 0xAA0000, GREY: 0xAAAAAA, GRAY: 0xAAAAAA, DARK: 0x555555, GREEN: 0x00FF00, DARKGREEN: 0x00AA00, BLUE: 0x0055FF, YELLOW: 0xFFFF00,
  ORANGE: 0xFF5500, PINK: 0xFF55AA, PURPLE: 0xAA00FF, CYAN: 0x00FFFF, BROWN: 0xAA5500, GOLD: 0xFFAA00, SMALL: 0, MID: 1, LARGE: 2, BIG: 3, HUGE: 4, GIANT: 5, LEFT: 0, CENTER: 1, RIGHT: 2, Infinity: 3e38,
};
const MATH = {floor: 1, ceil: 1, trunc: 1, round: 1, abs: 1, sign: 1, sqrt: 1, sin: 1, cos: 1, tan: 1, atan: 1, asin: 1, acos: 1, exp: 1, log: 1, atan2: 2, pow: 2, hypot: 2, min: -1, max: -1, random: 0};
const MATH_OP = {floor: 'FLOOR', abs: 'ABS', sqrt: 'SQRT', sin: 'SIN', cos: 'COS', atan2: 'ATAN2', pow: 'POW', min: 'MIN', max: 'MAX'};
const LIST_ONLY = new Set('push pop shift unshift splice fill forEach map filter find findIndex some every sort reverse reduce join'.split(' '));
const TEXT_ONLY = new Set('charAt substring toUpperCase toLowerCase padStart'.split(' '));
const CHANGES = new Set('push pop shift unshift splice fill sort reverse'.split(' '));
// what the watch calls by itself
export const CALLED = {setup: [], draw: [], up: [], down: [], tap: [NUM, NUM], swipe: [TEXT], news: []};
const HINT = {
  ...Object.fromEntries(['setTimeout', 'setInterval', 'requestAnimationFrame', 'sleep', 'delay'].map(x => [x, 'draw() is called again and again, and time() tells the seconds'])),
  ...Object.fromEntries(['fillText', 'drawText', 'alert', 'print'].map(x => [x, 'use text(words, x, y, size, align)'])),
  fill: 'use color(c), then fillRect or fillCircle', stroke: 'use color(c)', noStroke: 'use fillRect, fillCircle or poly for full shapes', ellipse: 'use circle or fillCircle', fetch: 'a sandbox cannot reach the internet; send it new values instead',
  ...Object.fromEntries(['document', 'window', 'canvas', 'ctx', 'g', 'dc'].map(x => [x, 'draw with clear(), color(c), text(...), fillRect(...) and so on, without anything before them'])),
  localStorage: 'the variables at the top are kept by themselves', Date: 'use hour(), minute(), second(), day(), month(), year(), weekday() and time()', performance: 'use time()', JSON: 'use lists and things as they are',
  Object: 'use lists of things', Map: 'use lists of things', Set: 'use lists, and list.includes(x)', Promise: 'nothing waits here',
};

const near = (word, names) => {
  const far = (a, b) => { let row = [...Array(b.length + 1).keys()]; for (let i = 1; i <= a.length; i++) { const r = [i]; for (let j = 1; j <= b.length; j++) r[j] = Math.min(row[j] + 1, r[j - 1] + 1, row[j - 1] + (a[i - 1].toLowerCase() === b[j - 1].toLowerCase() ? 0 : 1)); row = r; } return row[b.length]; };
  const best = names.map(n => [far(word, n), n]).sort((x, y) => x[0] - y[0])[0];
  return best && word.length > 2 && best[0] <= Math.max(1, word.length / 3) ? best[1] : null;
};
const hash = s => { let h = 0x811C9DC5; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); return (h >>> 0).toString(36); };

export function compile(source) {
  if (typeof source !== 'string' || !source.trim()) throw new Fault(1, 'there is no program');
  if (source.length > MOST.source) throw new Fault(1, `the program has ${source.length} letters; ${MOST.source} at most`);
  return new Maker(source).make();
}

class Maker {
  constructor(source) {
    this.tree = [];
    this.fns = new Map();
    for (let s of read(source)) {
      // const move = (x) => {...} is a function too
      if (s.k === 'let' && s.init?.k === 'arrow') s = asFunction(s);
      if (s.k !== 'fn') { this.tree.push(s); continue; }
      if (this.fns.has(s.name)) throw new Fault(s.line, `there are two functions with the name ${s.name}`);
      this.fns.set(s.name, newFunction(s));
    }
    for (const f of this.fns.values()) f.gives = this.givesBack(f, new Set());
    this.main = {name: 'the start', calls: new Set(), offers: new Set()};
    this.later = [];
    this.code = [];
    this.marks = [];
    this.places = [];              // for every place in the memory: n, t or - for what it starts as, or a value that never changes
    this.values = new Map();
    this.variables = new Set();
  }
  fault(at, message) { throw new Fault(at?.line ?? at, message); }
  // a name in the scopes around here, or undefined; a function by its name, one inside another function first
  seen(name) { for (let s = this.scope; s; s = s.up) if (s.names.has(name)) return s.names.get(name); }
  fnOf(name) { const v = this.seen(name); return v ? v.fn : this.fns.get(name); }
  // does it return a value? "const hop = () => beep(440)" does not: beep has none
  givesBack(f, seen) {
    if (seen.has(f)) return false;
    seen.add(f);
    const nothing = e => e.k === 'call' ? (e.fn.k === 'name' ? (this.fnOf(e.fn.name) ? !this.givesBack(this.fnOf(e.fn.name), seen) : OFFERS[e.fn.name]?.gives === NONE)
      : e.fn.k === 'field' && (['forEach', 'splice'].includes(e.fn.name) || e.fn.of.name === 'console')) : e.k === 'and' || e.k === 'or' ? nothing(e.b) : e.k === 'pick' && nothing(e.yes) && nothing(e.no);
    const back = s => {
      if (!s) return false;
      if (s.k === 'return') { if (s.soft && nothing(s.value)) s.nothing = true; return !!s.value && !s.nothing; }
      return [].concat(s.k === 'fn' || s.k === 'block' || s.k === 'many' || s.k === 'for' || s.k === 'of' || s.k === 'do' ? s.body : [], s.yes, s.no, ...(s.cases ?? []).map(c => c.body)).map(back).some(Boolean);
    };
    return back(f);
  }

  make() {
    this.understand();
    this.check();
    this.write();
    const code = this.code.map(x => typeof x === 'object' ? x.at : x);
    if (code.length > MOST.code) this.fault(1, `the program is too long: ${code.length} numbers, ${MOST.code} at most. Leave something out, or use loops and functions`);
    if (this.places.length > MOST.places) this.fault(1, `the program uses too many variables and values: ${this.places.length}, ${MOST.places} at most`);
    const starts = {main: this.main.mark.at};
    for (const name of Object.keys(CALLED)) { const f = this.fns.get(name); if (f) starts[name] = [f.mark.at, ...f.vars.map(v => v.place)]; }
    return {
      z: this.places.map(p => typeof p === 'string' ? p : 'k').join(''), k: this.places.flatMap((p, i) => typeof p === 'string' ? [] : [[i, p.v]]), h: starts, f: this.speed(), c: code,
      g: this.globals.filter(v => v.place !== undefined && v.name[0] !== ' ' && !holds(v.type, PIC)).map(v => ({name: v.name, place: v.place, kind: brief(v.type), start: v.start, type: v.type})),
      lines: this.marks,
      idle: [...this.fns.values()].filter(f => !Object.hasOwn(CALLED, f.name) && ![this.main, ...this.fns.values()].some(g => g.calls.has(f))).map(f => f.name),      // nobody calls these
    };
  }

  // ================ first: what kind of thing is everything? ================
  one(a, b, at, why) {
    a = real(a); b = real(b);
    if (a === b) return;
    if (a.k !== 'some' && b.k === 'some') return this.one(b, a, at, why && ((x, y) => why(y, x)));
    if (a.k === 'some') {
      if (b.k === 'some') { b.nul ||= a.nul; b.can &= a.can; a.is = b; return this.settle(b, at, why); }
      if (b.k === 'none') this.fault(at, 'this function gives nothing back, so its value cannot be used');
      if (a.nul && (b === NUM || b === TEXT)) this.fault(at, `${say(b)} can never be null here; use ${b === NUM ? '-1 or 0' : '""'} for "none"`);
      if (holds(b, a)) this.fault(at, 'a thing cannot hold things of its own kind; use a list and numbers that say which one');
      if (!(a.can & bit(b))) this.fault(at, `${say(b)} cannot be used like this`);
      a.is = b;
      return;
    }
    const wrong = () => this.fault(at, why ? why(a, b) : `${say(a)} and ${say(b)} do not go together`);
    if (a.k !== b.k) wrong();
    if (a.k === 'list') return this.one(a.of, b.of, at, (x, y) => `this list holds ${plural(x)}, so ${say(y)} cannot be in it`);
    if (a.k !== 'rec') wrong();
    if (!a.open && b.open) return this.one(b, a, at, why && ((x, y) => why(y, x)));
    for (const [name, t] of a.fields) {
      if (!b.fields.has(name)) { if (!b.open) this.lacks(at, name, b); b.fields.set(name, t); } else this.one(t, b.fields.get(name), at, (x, y) => `.${name} holds ${say(x)}, so it cannot be ${say(y)}`);
    }
    if (!a.open) for (const name of b.fields.keys()) if (!a.fields.has(name)) this.lacks(at, name, a);
    a.is = b;
  }
  // it can only be one of these kinds; when that leaves one, it is that
  narrow(t, can, at, what) {
    t = real(t);
    if (t.k === 'some') { t.can &= can; return this.settle(t, at); }
    if (!(bit(t) & can)) this.fault(at, what(t));
  }
  settle(t, at) {
    const kind = {[A_NUM]: NUM, [A_TEXT]: TEXT}[t.can] ?? (t.can === A_LIST ? listOf(some()) : null);
    if (!t.can) this.fault(at, 'this is used as two different kinds of things');
    if (kind) this.one(t, kind, at);
  }
  lacks(at, name, t) { this.fault(at, `there is no "${name}" in ${say(t)}; everything of one kind needs the same names, so put ${name} in where it is made`); }

  scoped(names, fn) { this.scope = {up: this.scope, names}; try { return fn(); } finally { this.scope = this.scope.up; } }
  variable(name, at, more) {
    if (this.scope.names.has(name)) this.fault(at, `${name} is there twice`);
    if (at.k === 'fn') { const v = {name, fn: more}; this.scope.names.set(name, v); return v; }
    const v = {name, type: some(), line: at.line ?? at, ...more};
    this.scope.names.set(name, v);
    return v;
  }
  find(e) {
    const v = this.seen(e.name);
    if (v?.fn) this.fault(e, `${e.name} is a function; write ${e.name}(...)`);
    if (v) return v;
    if (Object.hasOwn(FIXED, e.name)) return {name: e.name, type: NUM, value: FIXED[e.name], constant: true, builtin: true};
    if (this.fns.has(e.name) || Object.hasOwn(OFFERS, e.name)) this.fault(e, `${e.name} is a function; write ${e.name}(...)`);
    const other = near(e.name, [...this.globals.map(v => v.name), ...Object.keys(FIXED)]);
    return this.fault(e, `there is no ${e.name}${Object.hasOwn(HINT, e.name) ? '; ' + HINT[e.name] : other ? `; did you mean ${other}?` : `; make it first: let ${e.name} = ...`}`);
  }
  // decided when more is known; force: decide now
  wait(line, fn) { if (!fn(false)) this.later.push({line, fn}); }

  understand() {
    this.globals = [];
    this.scope = {names: new Map()};
    for (const s of this.tree) for (const d of s.k === 'many' ? s.body : [s]) {
      if (d.k !== 'let') continue;
      if (this.fns.has(d.name)) this.fault(d, `${d.name} is a function and a variable at the same time`);
      d.v = this.variable(d.name, d, {constant: d.constant, global: true, early: true, start: hash(JSON.stringify(d.init, (k, v) => k === 'line' ? undefined : v) ?? '')});
      this.globals.push(d.v);
    }
    for (const f of this.fns.values()) {
      this.takes(f);
      const takes = CALLED[f.name];
      if (takes) {
        if (f.params.length > takes.length) this.fault(f, `${f.name} is called with ${takes.length || 'no'} value${takes.length === 1 ? '' : 's'}: ${f.name}(${{tap: 'x, y', swipe: 'way'}[f.name] ?? ''})`);
        f.vars.forEach((v, i) => this.one(v.type, takes[i], f));
      }
    }
    this.now = this.main;
    this.giving = null;
    for (const s of this.tree) this.look(s);
    for (const f of [...this.fns.values()]) this.into(f);
    for (;;) {
      const n = this.later.length;
      this.later = this.later.filter(x => !x.fn(false));
      if (!this.later.length) break;
      if (this.later.length === n) this.later.shift().fn(true);
    }
  }

  takes(f) {
    f.vars = f.params.map(name => ({name, type: some(), line: f.line}));
    if (new Set(f.params).size < f.params.length) this.fault(f, `${f.name} has the same name twice between its ( )`);
    for (const x of f.other ?? []) if (x && !['num', 'text', 'null'].includes(x.k) && !(x.k === 'un' && x.e.k === 'num') && !Object.hasOwn(FIXED, x.name ?? '')) this.fault(x, 'what a value is when it is left out has to be a plain number or text');
  }
  into(f) {
    const {now, giving, loops} = this;
    this.now = f; this.giving = f; this.loops = null;
    this.scoped(new Map(f.vars.map(v => [v.name, v])), () => this.look(f.body));
    this.now = now; this.giving = giving; this.loops = loops;
  }
  // a function inside another one: it sees the variables around it, which have fixed places
  inner(s) {
    const f = newFunction(s);
    this.fns.set(`${s.name} ${this.fns.size}`, f);
    this.variable(s.name, s, f);
    this.takes(f);
    f.gives = this.givesBack(f, new Set());
    return f;
  }

  look(s) {
    switch (s.k) {
      case 'fn': return this.into(s.f);
      case 'many': case 'block': {
        const all = () => { for (const x of s.body) if (x.k === 'fn') x.f = this.inner(x); s.body.forEach(x => this.look(x)); };
        return s.k === 'many' ? all() : this.scoped(new Map(), all);
      }
      case 'let': {
        if (s.init?.k === 'arrow') { s.fn = true; return this.into(this.inner(asFunction(s))); }
        const t = s.init ? this.kind(s.init) : some();
        if (real(t) === NONE) this.fault(s, 'this function gives nothing back, so its value cannot be used');
        if (!s.v?.global) s.v = this.variable(s.name, s, {constant: s.constant});              // looked at twice, it is made twice
        s.v.early = false;
        return this.one(s.v.type, t, s, (x, y) => `${s.name} holds ${say(x)} elsewhere, so it cannot be ${say(y)}`);
      }
      case 'run': return void this.kind(s.e, true);
      case 'if': this.test(s.test); this.look(s.yes); if (s.no) this.look(s.no); return;
      case 'for': return this.scoped(new Map(), () => { if (s.init) this.look(s.init); if (s.test) this.test(s.test); if (s.step) this.kind(s.step, true); this.inside(() => this.look(s.body)); });
      case 'do': this.inside(() => this.look(s.body)); return this.test(s.test);
      case 'of': {
        const of = some();
        this.one(this.kind(s.list), listOf(of), s, x => `for ... of needs a list, and this is ${say(x)}`);
        return this.scoped(new Map(), () => { s.v = this.variable(s.name, s); this.one(s.v.type, of, s); this.inside(() => this.look(s.body)); });
      }
      case 'break': case 'continue': if (!this.loops || (s.k === 'continue' && this.loops === 'switch')) this.fault(s, `${s.k} only works inside a loop`); return;
      case 'switch': {
        const t = this.kind(s.of);
        const was = this.loops;
        this.loops ||= 'switch';
        this.scoped(new Map(), () => { for (const c of s.cases) { if (c.test) this.one(t, this.kind(c.test), c, (x, y) => `this is ${say(x)}, so it is never ${say(y)}`); c.body.forEach(x => this.look(x)); } });
        this.loops = was;
        return;
      }
      case 'return': {
        if (!this.giving) this.fault(s, 'return only works inside a function');
        if (!s.value) return;
        const t = this.kind(s.value, s.nothing);
        if (s.nothing) return;
        if (real(t) === NONE) this.fault(s, 'this function gives nothing back, so its value cannot be used');
        const f = this.giving;
        f.gives = true;
        return this.one(f.ret, t, s, (x, y) => `${f.name ? f.name + '()' : 'this'} gives ${say(x)} back elsewhere, so it cannot give ${say(y)}`);
      }
    }
  }
  inside(fn) { const was = this.loops; this.loops = 'loop'; fn(); this.loops = was; }
  test(e) {
    if (e.k === 'and' || e.k === 'or') { this.test(e.a); this.test(e.b); e.type = NUM; return; }
    const t = this.kind(e);
    if (real(t) === NONE) this.fault(e, 'this function gives nothing back, so it cannot be a condition');
    this.wait(e.line, force => { if (real(t).k === 'some' && !real(t).nul) { if (!force) return false; this.one(t, NUM, e); } return true; });
  }
  number(e, what) { this.one(this.kind(e), NUM, e, (x, y) => `${what} needs a number, and this is ${say(x === NUM ? y : x)}`); }

  // the kind of a value; idle: nobody uses it
  kind(e, idle) { return e.type = this.kind_(e, idle); }
  kind_(e, idle) {
    switch (e.k) {
      case 'num': return NUM;
      case 'text': return TEXT;
      case 'null': return some(true);
      case 'name': {
        const v = e.v = this.find(e);
        if (v.global && v.early && this.now === this.main) this.fault(e, `${e.name} is used before it is made`);
        return v.type;
      }
      case 'commas': return e.list.map((x, i) => this.kind(x, idle || i < e.list.length - 1)).at(-1);
      case 'un':
        if (e.op === '!') { this.test(e.e); return NUM; }
        this.number(e.e, e.op);
        return NUM;
      case 'bin': return this.sum(e);
      case 'and': case 'or': {
        if (idle) { this.test(e.a); this.kind(e.b, true); return NUM; }                              // a && doIt();
        const a = this.kind(e.a), b = this.kind(e.b), out = some();
        for (const t of [a, b]) if (real(t) === NONE) this.fault(e, 'this function gives nothing back, so its value cannot be used');
        this.wait(e.line, force => {
          if (real(a).k === 'some' || real(b).k === 'some') { if (!force) return false; this.one(a, b, e); }
          e.either = real(a).k !== real(b).k;                   // ship && ship.on is yes or no
          if (!e.either) this.one(a, b, e, (x, y) => `both sides of ${e.op} have to be the same kind, not ${say(x)} and ${say(y)}`);
          this.one(out, e.either ? NUM : a, e);
          return true;
        });
        return out;
      }
      case 'pick': {
        this.test(e.test);
        const a = this.kind(e.yes, idle), b = this.kind(e.no, idle);
        if (!idle) this.one(a, b, e, (x, y) => `both sides of ? : have to be the same kind, not ${say(x)} and ${say(y)}`);
        return a;
      }
      case 'list': {
        const of = some();
        for (const x of e.items) this.one(of, x.k === 'spread' ? this.itemOf(x) : this.kind(x), x, (a, b) => `a list holds one kind of thing: this one has ${plural(a)}, so ${say(b)} cannot be in it`);
        return listOf(of);
      }
      case 'rec': {
        const fields = new Map();
        for (const [name, x] of e.fields) { if (fields.has(name)) this.fault(e, `${name} is there twice`); const t = some(); this.one(t, this.kind(x), x); fields.set(name, t); }
        return {k: 'rec', fields, open: false};
      }
      case 'get': {
        const t = this.kind(e.of), out = some();
        this.narrow(t, A_TEXT | A_LIST, e, x => `[ ] needs a list, and this is ${say(x)}${x.k === 'rec' ? '; use thing.name' : ''}`);
        this.wait(e.line, force => {
          const r = real(t);
          if (r.k === 'some' && !force) return false;
          if (r === TEXT) { this.one(out, TEXT, e); return true; }
          this.one(t, listOf(out), e, x => `[ ] needs a list, and this is ${say(x)}${real(x).k === 'rec' ? '; use thing.name' : ''}`);
          return true;
        });
        this.number(e.at, '[ ]');
        return out;
      }
      case 'field': {
        if (e.of.k === 'name' && e.of.name === 'Math' && !this.shadowed('Math')) { if (e.name !== 'PI' && e.name !== 'E') this.fault(e, `there is no Math.${e.name} without ( )`); return NUM; }
        const t = this.kind(e.of);
        if (e.name === 'length') { this.countable(e, t, 'length'); return NUM; }
        const out = some();
        if (['list', 'text', 'num'].includes(real(t).k)) this.fault(e, `${say(t)} has no .${e.name}`);
        this.one(t, {k: 'rec', fields: new Map([[e.name, out]]), open: true}, e, (x, y) => `${say(real(x).open ? y : x)} has no .${e.name}`);
        return out;
      }
      case 'set': {
        if (e.to.k === 'field' && e.to.name === 'length' && e.op === '=' && idle) return this.instead(e, call(e.to.of, 'splice', e.value), idle);
        if (e.to.k === 'name') {
          const v = this.find(e.to);
          if (v.builtin) this.fault(e, `${e.to.name} is already there and cannot be changed; use another name`);
          if (v.constant) this.fault(e, `${e.to.name} is a const, so it cannot change; make it with let`);
        }
        if (e.op !== '=') { e.sum = {k: 'bin', line: e.line, op: e.op, a: e.to, b: e.value, whole: true}; this.kind(e.sum); this.changed(e.to); return e.sum.type; }
        const a = this.kind(e.to), b = this.kind(e.value);
        this.changed(e.to);
        this.one(a, b, e, (x, y) => `${e.to.name ?? 'this'} holds ${say(x)}, so it cannot become ${say(y)}`);
        return a;
      }
      case 'step': {
        if (e.to.k === 'name') { const v = this.find(e.to); if (v.constant) this.fault(e, `${e.to.name} cannot change; make it with let`); }
        this.number(e.to, e.by > 0 ? '++' : '--');
        this.changed(e.to);
        return NUM;
      }
      case 'spread': return this.fault(e, '... only works in [...list], Math.max(...list), Math.min(...list) and list.push(...other)');
      case 'arrow': return this.fault(e, 'an arrow function only works inside forEach, map, filter, find, some, every, sort and reduce, or as const name = (x) => ... by itself');
      case 'call': return this.call(e, idle);
    }
    throw new Error('unknown ' + e.k);
  }
  instead(e, other, idle) { delete e.busy; for (const k of Object.keys(e)) if (k !== 'line') delete e[k]; Object.assign(e, other, {line: e.line}); return this.kind(e, idle); }
  itemOf(x) { const of = some(); this.one(this.kind(x.e), listOf(of), x, y => `... needs a list, and this is ${say(y)}`); return of; }
  changed(to) { if (to.k !== 'name' || this.find(to).global) this.now.changes = true; }
  countable(e, t, what) {
    this.narrow(t, A_TEXT | A_LIST, e, x => `${say(x)} has no .${what}`);
    this.wait(e.line, force => {
      if (real(t).k === 'some') { if (!force) return false; this.one(t, listOf(some()), e); }
      if (!['list', 'text'].includes(real(t).k)) this.fault(e, `${say(t)} has no .${what}`);
      return true;
    });
  }
  // + joins texts and adds numbers; the others only take numbers
  sum(e) {
    const a = this.kind(e.a), b = this.kind(e.b);
    if (e.op === '==' || e.op === '!=') { this.one(a, b, e, (x, y) => `${say(x)} is never the same as ${say(y)}`); return NUM; }
    if (e.op !== '+') {
      for (const [x, t] of [[e.a, a], [e.b, b]]) this.one(t, NUM, x, (p, q) => `${e.op} needs numbers, and this is ${say(p === NUM ? q : p)}`);
      return NUM;
    }
    const out = some(false, A_NUM | A_TEXT);
    for (const t of [a, b]) this.narrow(t, A_NUM | A_TEXT, e, x => `${say(x)} cannot be added with +${x.k === 'list' ? '; use list.push(x)' : x.k === 'rec' ? '; use its parts, like thing.x' : ''}`);
    if (e.whole && real(b) === TEXT) this.one(a, TEXT, e, () => `${e.a.name ?? 'this'} holds a number, so a text cannot be added to it`);
    this.wait(e.line, force => {
      const x = real(a), y = real(b);
      if (x === TEXT || y === TEXT) {
        if (real(out).k === 'some') this.one(out, TEXT, e);
        if ((x.k === 'some' || y.k === 'some') && !force) return false;
        for (const t of [a, b]) if (real(t).k === 'some') this.one(t, NUM, e);
        if (e.whole && x === NUM) this.fault(e, `${e.a.name ?? 'this'} holds a number, so a text cannot be added to it`);
        return true;
      }
      if (real(out) === TEXT && (x === NUM || y === NUM || force)) { this.one(x === NUM ? b : a, TEXT, e); if (real(b).k === 'some' && force) this.one(b, NUM, e); return ![real(a).k, real(b).k].includes('some'); }
      if (x === NUM && y === NUM || real(out) === NUM || force) { for (const t of [a, b]) this.one(t, NUM, e); this.one(out, NUM, e); return true; }
      return false;
    });
    return out;
  }

  // ---- calls ----
  call(e, idle) {
    const fn = e.fn;
    if (fn.k === 'name') {
      if (fn.name === 'Array') { this.count(e, 1, 'Array(n)'); this.number(e.args[0], 'Array(n)'); e.how = 'array'; return listOf(some()); }
      const f = this.fnOf(fn.name);
      if (f) {
        e.f = f;
        this.now.calls.add(f);
        while (e.args.length < f.vars.length && f.other?.[e.args.length]) e.args.push(f.other[e.args.length]);
        if (e.args.length !== f.vars.length) this.fault(e, `${f.name}(${f.params.join(', ')}) needs ${f.vars.length} value${f.vars.length === 1 ? '' : 's'}, not ${e.args.length}`);
        e.args.forEach((x, i) => this.one(f.vars[i].type, this.kind(x), x, (p, q) => `${f.name}: ${f.params[i]} is ${say(p)} elsewhere, so it cannot be ${say(q)}`));
        e.how = 'own';
        if (!f.gives && !idle) this.fault(e, `${f.name}() gives nothing back, so its value cannot be used`);
        return f.gives ? f.ret : NONE;
      }
      if (['String', 'Number', 'parseInt', 'parseFloat'].includes(fn.name)) {
        if (!e.args.length || e.args.length > 2) this.fault(e, `write ${fn.name}(x)`);
        e.args.forEach(x => this.anything(x));
        e.how = fn.name === 'String' ? 'string' : 'number';
        return fn.name === 'String' ? TEXT : NUM;
      }
      if (fn.name === 'random') {
        this.now.offers.add('random');
        if (e.args.length && e.args.length !== 2) this.fault(e, 'random() is a number from 0 to 1, random(a, b) a whole number from a to b');
        e.args.forEach(x => this.number(x, 'random'));
        e.how = 'random';
        return NUM;
      }
      if (Object.hasOwn(OFFERS, fn.name) && !this.shadowed(fn.name)) return this.offer(e, fn.name);
      if (this.shadowed(fn.name)) this.fault(e, `${fn.name} is not a function`);
      const other = near(fn.name, [...this.fns.keys(), ...Object.keys(OFFERS), 'random']);
      this.fault(e, `there is no function ${fn.name}${Object.hasOwn(HINT, fn.name) ? '; ' + HINT[fn.name] : other ? `; did you mean ${other}?` : ''}`);
    }
    if (fn.k !== 'field') this.fault(e, 'this is not a function');
    if (fn.of.k === 'name' && !this.shadowed(fn.of.name)) {
      const from = fn.of.name, name = fn.name;
      if (from === 'Math' && e.args.length === 1 && e.args[0].k === 'spread' && (name === 'max' || name === 'min')) {
        const as = x => ({k: 'name', line: e.line, name: x});
        return this.instead(e, call(e.args[0].e, 'reduce', {k: 'arrow', line: e.line, params: [' a', ' b'], body: {k: 'call', line: e.line, fn: {k: 'field', line: e.line, of: as('Math'), name}, args: [as(' a'), as(' b')]}}, {k: 'num', line: e.line, v: name === 'max' ? -3e38 : 3e38}));
      }
      if (from === 'Math') {
        if (!Object.hasOwn(MATH, name)) this.fault(e, `there is no Math.${name}; there are ${Object.keys(MATH).join(', ')}`);
        if (MATH[name] < 0) { if (e.args.length < 2) this.fault(e, `Math.${name} needs 2 numbers or more, or Math.${name}(...list)`); } else this.count(e, MATH[name], `Math.${name}`);
        e.args.forEach(x => this.number(x, `Math.${name}`));
        if (name === 'random') this.now.offers.add('random');
        e.how = 'math';
        return NUM;
      }
      if (from === 'console') { e.args.forEach(x => this.anything(x)); e.how = 'log'; return NONE; }
      if (from === 'Array') {
        if (name !== 'from' || e.args.length !== 2 || e.args[0].k !== 'rec' || e.args[0].fields.length !== 1 || e.args[0].fields[0][0] !== 'length') this.fault(e, 'write Array.from({length: n}, (x, i) => ...)');
        this.number(e.args[0].fields[0][1], 'length');
        e.how = 'from';
        return listOf(this.little(e.args[1], [NUM, NUM], e));
      }
      if (Object.hasOwn(HINT, from)) this.fault(e, `there is no ${from} here; ${HINT[from]}`);
    }
    return this.method(e, fn, idle);
  }
  shadowed(name) { return this.seen(name) !== undefined; }
  count(e, n, name) { if (e.args.length !== n) this.fault(e, `${name} needs ${n} value${n === 1 ? '' : 's'}, not ${e.args.length}`); }
  anything(x) { const t = this.kind(x); this.narrow(t, A_NUM | A_TEXT, x, y => `this needs a number or a text, not ${say(y)}`); this.wait(x.line, force => { if (real(t).k === 'some') { if (!force) return false; this.one(t, NUM, x); } if (![NUM, TEXT].includes(real(t))) this.fault(x, `this needs a number or a text, not ${say(t)}`); return true; }); }
  offer(e, name) {
    const o = OFFERS[name], least = o.takes.filter(x => x.other === undefined).length, line = e.line;
    this.now.offers.add(name);
    if (name === 'color') {
      if (e.args.length === 3) {                         // color(255, 0, 0)
        const by = (a, op, b) => ({k: 'bin', line, op, a, b}), num = v => ({k: 'num', line, v});
        e.args = [by(by(by(e.args[0], '*', num(65536)), '+', by(e.args[1], '*', num(256))), '+', e.args[2])];
      }
      if (e.args.length === 1 && real(this.kind(e.args[0])) === TEXT) this.fault(e, 'color(c) needs a name like RED (without quotes) or a number like 0xFF0000');
    }
    if (e.args.length < least || e.args.length > o.takes.length) this.fault(e, `${usage(name)} needs ${least === o.takes.length ? least : least + ' to ' + o.takes.length} value${o.takes.length === 1 ? '' : 's'}, not ${e.args.length}`);
    e.args.forEach((x, i) => {
      const kind = o.takes[i].kind;
      if (kind === 'a') return this.anything(x);
      this.one(this.kind(x), KIND[kind], x, (p, q) => `${usage(name)}: value ${i + 1} has to be ${say(KIND[kind])}, not ${say(p === KIND[kind] ? q : p)}`);
    });
    e.how = 'offer';
    e.offer = o;
    return o.gives;
  }
  // a small function given to forEach and the like; what it gives back
  little(fn, takes, e, how) {
    if (fn.k === 'name' && this.fnOf(fn.name)) {               // rocks.forEach(move)
      const f = this.fnOf(fn.name), params = f.params.map((p, i) => p + ' ' + i);
      Object.assign(fn, {k: 'arrow', params, body: {k: 'call', line: fn.line, fn: {k: 'name', line: fn.line, name: fn.name}, args: params.map(name => ({k: 'name', line: fn.line, name}))}});
    }
    if (fn.k !== 'arrow') this.fault(e, 'this needs a small function like x => x > 3');
    if (fn.params.length > takes.length) this.fault(fn, `this function gets ${takes.length} value${takes.length === 1 ? '' : 's'} at most`);
    fn.vars = fn.params.map((name, i) => ({name, type: takes[i], line: fn.line}));
    const giving = this.giving, loops = this.loops;
    this.loops = null;
    const out = this.scoped(new Map(fn.vars.map(v => [v.name, v])), () => {
      fn.how = how;
      if (fn.body.k !== 'block') { if (how === 'test') { this.test(fn.body); return NUM; } return this.kind(fn.body, how === 'any'); }
      const last = fn.body.body.at(-1);
      if (how === 'any' && last?.soft) { last.k = 'run'; last.e = last.value; }
      this.giving = fn.back = {ret: some(), gives: false};
      this.look(fn.body);
      return fn.back.gives ? fn.back.ret : NONE;
    });
    this.giving = giving; this.loops = loops;
    return out;
  }
  gives(t, e, name) { if (real(t) === NONE) this.fault(e, `the small function in ${name} has to give something back`); return t; }

  method(e, fn, idle) {
    const name = fn.name, t = this.kind(fn.of), n = e.args.length, args = (least, most, how) => { if (n < least || n > most) this.fault(e, `write ${how}`); };
    e.how = 'method';
    if (CHANGES.has(name)) this.now.changes = true;
    if (['at', 'concat', 'startsWith', 'repeat'].includes(name)) return this.also(e, fn.of, name, e.args, idle);
    if (LIST_ONLY.has(name)) {
      const of = some();
      if (real(t).k !== 'some' && real(t).k !== 'list') this.fault(e, `${say(t)} has no .${name}()`);
      this.one(t, listOf(of), e);
      const item = x => this.one(of, this.kind(x), x, (p, q) => `this list holds ${plural(p)}, so ${say(q)} cannot go in`);
      switch (name) {
        case 'push': case 'unshift': args(1, 20, `list.${name}(x)`); e.args.forEach(x => x.k === 'spread' && name === 'push' ? this.one(of, this.itemOf(x), x) : item(x)); return NUM;
        case 'pop': case 'shift': args(0, 0, `list.${name}()`); return of;
        case 'splice': args(1, 2, 'list.splice(i, 1)'); e.args.forEach(x => this.number(x, 'splice')); if (!idle) this.fault(e, 'splice gives nothing back here; use slice first'); return NONE;
        case 'fill': args(1, 1, 'list.fill(x)'); item(e.args[0]); return t;
        case 'forEach': args(1, 1, 'list.forEach(x => ...)'); this.little(e.args[0], [of, NUM], e, 'any'); return NONE;
        case 'map': args(1, 1, 'list.map(x => ...)'); return listOf(this.gives(this.little(e.args[0], [of, NUM], e), e, name));
        case 'filter': args(1, 1, 'list.filter(x => ...)'); this.gives(this.little(e.args[0], [of, NUM], e, 'test'), e, name); return t;
        case 'some': case 'every': case 'findIndex': args(1, 1, `list.${name}(x => ...)`); this.gives(this.little(e.args[0], [of, NUM], e, 'test'), e, name); return NUM;
        case 'find':
          args(1, 1, 'list.find(x => ...)');
          this.gives(this.little(e.args[0], [of, NUM], e, 'test'), e, name);
          this.wait(e.line, force => { if (real(of).k === 'some' && !force) return false; if ([NUM, TEXT].includes(real(of))) this.fault(e, 'find works for lists of things; use findIndex, which gives -1 for "none"'); return true; });
          return of;
        case 'sort': args(1, 1, 'list.sort((a, b) => a - b)'); this.number_(this.gives(this.little(e.args[0], [of, of], e), e, name), e, 'the small function in sort'); return t;
        case 'reverse': args(0, 0, 'list.reverse()'); return t;
        case 'reduce': {
          args(2, 2, 'list.reduce((sum, x) => sum + x, 0)');
          const sum = some();
          this.one(sum, this.kind(e.args[1]), e);
          this.one(sum, this.gives(this.little(e.args[0], [sum, of, NUM], e), e, name), e, (x, y) => `reduce starts with ${say(x)}, so it cannot go on with ${say(y)}`);
          return sum;
        }
        case 'join': args(0, 1, 'list.join(" ")'); if (n) this.one(this.kind(e.args[0]), TEXT, e); this.wait(e.line, force => { if (real(of).k === 'some') { if (!force) return false; this.one(of, NUM, e); } if (![NUM, TEXT].includes(real(of))) this.fault(e, 'join works for lists of numbers or texts'); return true; }); return TEXT;
      }
    }
    if (TEXT_ONLY.has(name)) {
      if (real(t).k !== 'some' && real(t) !== TEXT) this.fault(e, `${say(t)} has no .${name}()`);
      this.one(t, TEXT, e);
      if (name === 'padStart') { args(1, 2, 'word.padStart(2, "0")'); this.number(e.args[0], name); if (n > 1) this.one(this.kind(e.args[1]), TEXT, e); return TEXT; }
      if (name === 'charAt' || name === 'substring') { args(1, name === 'charAt' ? 1 : 2, `word.${name}(${name === 'charAt' ? 'i' : 'from, to'})`); e.args.forEach(x => this.number(x, name)); return TEXT; }
      args(0, 0, `word.${name}()`);
      return TEXT;
    }
    if (name === 'toFixed') { this.number(fn.of, name); args(0, 1, 'number.toFixed(1)'); if (n) this.number(e.args[0], name); return TEXT; }
    if (name === 'toString') { this.anything(fn.of); args(0, 0, 'number.toString()'); return TEXT; }
    if (name === 'indexOf' || name === 'includes') {
      args(1, 1, `list.${name}(x)`);
      const x = this.kind(e.args[0]);
      this.narrow(t, A_TEXT | A_LIST, e, y => `${say(y)} has no .${name}()`);
      this.wait(e.line, force => {
        if (real(t).k === 'some') { if (!force) return false; this.one(t, listOf(some()), e); }
        if (real(t) === TEXT) this.one(x, TEXT, e); else if (real(t).k === 'list') this.one(real(t).of, x, e, (p, q) => `this list holds ${plural(p)}, so ${say(q)} is never in it`); else this.fault(e, `${say(t)} has no .${name}()`);
        return true;
      });
      return NUM;
    }
    if (name === 'slice') { args(0, 2, 'list.slice(from, to)'); e.args.forEach(x => this.number(x, name)); this.countable(e, t, 'slice()'); return t; }
    return this.fault(e, `there is no .${name}() here; lists have ${[...LIST_ONLY].join(', ')}, slice, indexOf, includes; texts have ${[...TEXT_ONLY].join(', ')}, slice, indexOf, includes; numbers have toFixed`);
  }
  // what can be said in other words
  also(e, of, name, args, idle) {
    const line = e.line, simple = x => x.k === 'name' || x.k === 'text' || (x.k === 'field' && simple(x.of)) || (x.k === 'get' && simple(x.of) && ['name', 'num'].includes(x.at.k)), num = v => ({k: 'num', line, v});
    const length = {k: 'field', line, of, name: 'length'}, i = args[0]?.k === 'un' && args[0].op === '-' && args[0].e.k === 'num' ? -args[0].e.v : args[0]?.v;
    if (name === 'at') {
      if (args.length !== 1 || typeof i !== 'number' || !simple(of)) this.fault(e, 'write list[i], or list[list.length - 1] for the last one');
      return this.instead(e, {k: 'get', of, at: i < 0 ? {k: 'bin', line, op: '-', a: length, b: num(-i)} : num(i)}, idle);
    }
    if (name === 'concat') return this.instead(e, {k: 'list', items: [of, ...args].map(x => ({k: 'spread', line, e: x}))}, idle);
    if (args.length !== 1) this.fault(e, `write word.${name}(${name === 'repeat' ? 'n' : '"A"'})`);
    if (name === 'startsWith') return this.instead(e, {k: 'bin', op: '==', a: call(of, 'indexOf', args[0]), b: num(0)}, idle);
    if (!simple(of)) this.fault(e, 'repeat needs a text or a variable before it');
    return this.instead(e, call({k: 'text', line, v: ''}, 'padStart', {k: 'bin', line, op: '*', a: args[0], b: of.k === 'text' ? num(of.v.length) : length}, of), idle);
  }
  number_(t, e, what) { this.one(t, NUM, e, (x, y) => `${what} needs a number, and this is ${say(x === NUM ? y : x)}`); }

  // ================ second: what may be used where ================
  check() {
    const all = (f, seen = new Set()) => { for (const g of f.calls) if (!seen.has(g)) { seen.add(g); all(g, seen); } return seen; };
    for (const f of this.fns.values()) if (all(f).has(f)) this.fault(f, `${f.name} calls itself, directly or through another function; use a loop instead`);
    const by = f => [f, ...all(f)], fns = [...this.fns.values()];
    const alone = [this.main, ...fns.filter(f => ['setup', 'draw', 'news'].includes(f.name))].flatMap(by);
    if (alone.some(f => f.offers.has('tell'))) this.fault(alone.find(f => f.offers.has('tell')), 'tell() only works after a press: in up, down, tap or swipe, or in a function that only they call. Otherwise it would ring by itself');
    const often = fns.filter(f => f.name === 'draw').flatMap(by);
    if (often.some(f => f.offers.has('picture'))) this.fault(often.find(f => f.offers.has('picture')), 'make pictures once, in setup() or at the top: let ship = picture([...]), then draw them with image(ship, x, y)');
    if (!this.fns.has('draw')) this.fault(1, 'there is no function draw(); the watch calls it to draw the screen');
    this.moving = often;
  }
  // pictures a second, if the program does not say it with fps(): many when it moves, one for a clock, none for a page that only changes when something happens
  speed() {
    const uses = new Set(this.moving.flatMap(f => [...f.offers]));
    return this.moving.some(f => f.changes) || ['time', 'dt', 'random', 'tiltX', 'tiltY'].some(x => uses.has(x)) ? 8 : CLOCK.some(x => uses.has(x)) ? 1 : 0;
  }

  // ================ third: the numbers ================
  place(kind) { this.places.push(kind); return this.places.length - 1; }
  fixed(v) {
    if (typeof v === 'number') v = Math.fround(v) + 0;
    const key = typeof v + v;
    if (!this.values.has(key)) this.values.set(key, this.place({v}));
    return this.values.get(key);
  }
  // a variable's own place
  own(v) { if (v.place === undefined) { v.place = this.place({num: 'n', text: 't'}[real(v.type).k] ?? (real(v.type).k === 'some' && !real(v.type).nul ? 'n' : '-')); this.variables.add(v.place); } return v.place; }
  hidden(kind = '-') { const p = this.place(kind); this.variables.add(p); return p; }
  temp() { const f = this.now; return f.temps[f.top++] ??= this.place('-'); }
  put_(op, ...rest) {
    if (rest.length + 1 !== (op === 'LIST' ? 3 + rest[1] : SIZE[OP[op]])) throw new Error(op + ' with ' + rest.length);
    if (this.marks.at(-1)?.[1] !== this.line) this.marks.push([this.code.length, this.line]);
    this.code.push(OP[op], ...rest);
  }
  mark() { return {at: -1}; }
  here(mark) { mark.at = this.code.length; }

  write() {
    const start = f => { this.now = f; f.temps = []; f.top = 0; this.back = []; this.loop = []; this.line = f.line ?? 1; this.here(f.mark ??= this.mark()); };
    for (const s of this.tree) for (const d of s.k === 'many' ? s.body : [s]) {
      if (d.k !== 'let') continue;
      const c = d.constant && d.init ? this.known(d.init) : undefined;
      if (c !== undefined) d.v.value = c; else this.own(d.v);
    }
    for (const f of this.fns.values()) { f.mark = this.mark(); f.vars.forEach(v => this.own(v)); if (f.gives) f.out = this.hidden(this.letter(f.ret)); }
    start(this.main);
    for (const s of this.tree) this.act(s);
    this.put_('END');
    for (const f of this.fns.values()) {
      start(f);
      this.act(f.body);
      if (f.gives) this.to(this.none(f.ret), f.out);
      this.put_('RET');
    }
  }
  letter(t) { return {num: 'n', text: 't', some: 'n'}[real(t).k] ?? '-'; }
  none(t) { const l = this.letter(t); return l === 'n' ? this.fixed(0) : l === 't' ? this.fixed('') : (this.nothing ??= this.place('-')); }
  to(from, want) { if (want === undefined || want === from) return from; this.put_('MOV', want, from); return want; }

  act(s) {
    const top = this.now.top, line = this.line;
    this.line = s.line;
    this.act_(s);
    this.now.top = top;
    this.line = line;
  }
  act_(s) {
    switch (s.k) {
      case 'many': case 'block': return s.body.forEach(x => this.act(x));
      case 'fn': return;
      case 'let': {
        if (s.fn || s.v.value !== undefined) return;
        if (!s.v.global && s.constant && s.init) { const c = this.known(s.init); if (c !== undefined) { s.v.value = c; return; } }
        return s.init ? this.put(s.init, this.own(s.v)) : this.to(this.none(s.v.type), this.own(s.v));
      }
      case 'run': return void this.put(s.e, undefined, true);
      case 'if': {
        const no = this.mark(), end = this.mark(), c = this.known(s.test);
        if (c !== undefined) return this.true_(c) ? this.act(s.yes) : s.no ? this.act(s.no) : undefined;
        this.jump(s.test, no, false);
        this.act(s.yes);
        if (s.no) { this.put_('JMP', end); this.here(no); this.act(s.no); this.here(end); } else this.here(no);
        return;
      }
      case 'for': {
        const test = this.mark(), body = this.mark(), next = this.mark(), end = this.mark();
        if (s.init) this.act(s.init);
        if (s.test) this.put_('JMP', test);
        this.here(body);
        this.turn(next, end, () => this.act(s.body));
        this.here(next);
        const top = this.now.top;
        if (s.step) this.put(s.step, undefined, true);
        this.here(test);
        if (s.test) this.jump(s.test, body, true); else this.put_('JMP', body);
        this.now.top = top;
        return this.here(end);
      }
      case 'do': {
        const body = this.mark(), next = this.mark(), end = this.mark();
        this.here(body);
        this.turn(next, end, () => this.act(s.body));
        this.here(next);
        this.jump(s.test, body, true);
        return this.here(end);
      }
      case 'of': {
        const list = this.put(s.list, this.hidden()), i = this.hidden('n');
        this.each(list, i, this.own(s.v), (next, end) => this.turn(next, end, () => this.act(s.body)));
        return;
      }
      case 'break': case 'continue': {
        const l = s.k === 'break' ? this.loop.at(-1) : this.loop.findLast(x => x.next);
        return this.put_('JMP', s.k === 'break' ? l.end : l.next);
      }
      case 'switch': {
        const v = this.put(s.of, this.hidden(this.letter(s.of.type))), end = this.mark(), marks = s.cases.map(() => this.mark());
        s.cases.forEach((c, i) => { if (!c.test) return; const top = this.now.top; this.line = c.line; this.same(v, this.put(c.test), s.of.type, marks[i], true); this.now.top = top; });
        const other = s.cases.findIndex(c => !c.test);
        this.put_('JMP', other < 0 ? end : marks[other]);
        this.loop.push({end});
        s.cases.forEach((c, i) => { this.here(marks[i]); c.body.forEach(x => this.act(x)); });
        this.loop.pop();
        return this.here(end);
      }
      case 'return': {
        const b = this.back.at(-1);
        if (s.value) { if (s.nothing) this.put(s.value, undefined, true); else this.put(s.value, b ? b.out : this.now.out); }
        return b ? this.put_('JMP', b.end) : this.put_('RET');
      }
    }
  }
  turn(next, end, fn) { this.loop.push({next, end}); fn(); this.loop.pop(); }
  // body(next, end) for every item of a list
  each(list, i, item, body) {
    const next = this.mark(), end = this.mark();
    this.to(this.fixed(0), i);
    this.here(next);
    this.put_('NEXT', item, list, i, end);
    body(next, end);
    this.put_('JMP', next);
    this.here(end);
  }

  // ---- conditions: go to mark when e is true (or false) ----
  true_(c) { return c !== 0 && c !== ''; }
  jump(e, mark, when) {
    const line = this.line;
    this.line = e.line;
    this.jump_(e, mark, when);
    this.line = line;
  }
  jump_(e, mark, when) {
    const c = this.known(e);
    if (c !== undefined) { if (this.true_(c) === when) this.put_('JMP', mark); return; }
    if (e.k === 'un' && e.op === '!') return this.jump(e.e, mark, !when);
    if (e.k === 'and' || e.k === 'or') {
      if ((e.k === 'and') === when) { const skip = this.mark(); this.jump(e.a, skip, !when); this.jump(e.b, mark, when); return this.here(skip); }
      this.jump(e.a, mark, when);
      return this.jump(e.b, mark, when);
    }
    if (e.k === 'bin' && ['<', '>', '<=', '>=', '==', '!='].includes(e.op)) {
      const top = this.now.top;
      if (e.op === '==' || e.op === '!=') {
        const [x, y] = e.a.k === 'null' ? [e.b, e.a] : [e.a, e.b];
        if (y.k === 'null') { const t = this.temp(); this.put_('NUL', t, this.put(x)); this.put_((e.op === '==') === when ? 'JT' : 'JF', t, mark); }
        else { const [a, b] = this.all([e.a, e.b]); this.same(a, b, e.a.type, mark, (e.op === '==') === when); }
      } else {
        let [a, b] = this.all([e.a, e.b]);
        if (e.op === '>' || e.op === '<=') [a, b] = [b, a];                       // a > b is b < a, and a <= b is b >= a
        this.put_((e.op === '<' || e.op === '>') === when ? 'JLT' : 'JGE', a, b, mark);
      }
      this.now.top = top;
      return;
    }
    const top = this.now.top;
    this.if_(this.put(e), e.type, mark, when);
    this.now.top = top;
  }
  if_(place, type, mark, when) {
    const t = this.letter(type);
    if (t === 'n') return this.put_(when ? 'JT' : 'JF', place, mark);
    const x = this.temp();
    this.put_(t === 't' ? 'TLEN' : 'NUL', x, place);
    this.put_((t === 't') === when ? 'JT' : 'JF', x, mark);
  }
  same(a, b, type, mark, when) {
    if (this.letter(type) !== 't') return this.put_(when ? 'JEQ' : 'JNE', a, b, mark);
    const x = this.temp();
    this.put_('TEQ', x, a, b);
    this.put_(when ? 'JT' : 'JF', x, mark);
  }

  // ---- values that are known now ----
  known(e) {
    switch (e.k) {
      case 'num': return Math.fround(e.v);
      case 'text': return e.v;
      case 'name': return e.v?.value;
      case 'un': { const x = this.known(e.e); return x === undefined ? undefined : e.op === '!' ? +!this.true_(x) : e.op === '-' ? -x : e.op === '~' ? ~x : x; }
      case 'pick': { const t = this.known(e.test); return t === undefined ? undefined : this.known(this.true_(t) ? e.yes : e.no); }
      case 'bin': {
        const a = this.known(e.a), b = a === undefined ? undefined : this.known(e.b);
        if (b === undefined) return undefined;
        const f = Math.fround;
        switch (e.op) {
          case '+': return typeof a === 'string' || typeof b === 'string' ? (typeof a === 'string' ? a : numberText(a)) + (typeof b === 'string' ? b : numberText(b)) : f(a + b);
          case '-': return f(a - b);
          case '*': return f(a * b);
          case '/': return b === 0 ? 0 : f(a / b);
          case '%': return b === 0 ? 0 : f(a % b);
          case '==': return +(a === b);
          case '!=': return +(a !== b);
          case '<': return +(a < b);
          case '>': return +(a > b);
          case '<=': return +(a <= b);
          case '>=': return +(a >= b);
          default: return undefined;
        }
      }
      case 'field': return e.of.k === 'name' && e.of.name === 'Math' && !e.of.v && ['PI', 'E'].includes(e.name) ? Math.fround(Math[e.name]) : undefined;
      case 'call': {
        if (e.how !== 'math' || e.fn.name === 'random') return undefined;
        const args = e.args.map(x => this.known(x));
        if (args.some(x => x === undefined)) return undefined;
        const v = Math.fround(Math[e.fn.name](...args));
        return Number.isFinite(v) ? v : 0;
      }
    }
    return undefined;
  }

  // may working this out change a variable?
  busy(e) {
    if (!e || typeof e !== 'object') return false;
    if (e.busy !== undefined) return e.busy;
    const parts = {un: ['e'], bin: ['a', 'b'], and: ['a', 'b'], or: ['a', 'b'], pick: ['test', 'yes', 'no'], get: ['of', 'at'], field: ['of'], spread: ['e']}[e.k];
    return e.busy = e.k === 'set' || e.k === 'step' || e.k === 'commas' || (e.k === 'call' ? e.how === 'own' || e.how === 'from' || (e.how === 'method' && (CHANGES.has(e.fn.name) || e.args.some(x => x.k === 'arrow') || this.busy(e.fn.of))) || e.args.some(x => this.busy(x))
      : e.k === 'list' ? e.items.some(x => this.busy(x)) : e.k === 'rec' ? e.fields.some(x => this.busy(x[1])) : (parts ?? []).some(p => this.busy(e[p])));
  }
  // several values, worked out one after the other; one that a later one could still change is put aside
  all(list) {
    return list.map((e, i) => { const p = this.put(e); return this.variables.has(p) && list.slice(i + 1).some(x => this.busy(x)) ? this.to(p, this.temp()) : p; });
  }
  words(e) { const p = this.put(e); if (this.letter(e.type) === 't') return p; const c = this.known(e); if (c !== undefined) return this.fixed(numberText(c)); const t = this.temp(); this.put_('STR', t, p); return t; }

  // works a value out and says in which place it is; want: where it has to be; idle: nobody needs it
  put(e, want, idle) {
    const line = this.line;
    this.line = e.line ?? line;
    const c = this.known(e);
    const p = c !== undefined ? (idle ? 0 : this.to(this.fixed(c), want)) : this.put__(e, want, idle);
    this.line = line;
    return p;
  }
  // one instruction with one result
  gives_(op, want, args, before = [], after = []) {
    const top = this.now.top, places = this.all(args);
    this.now.top = top;
    const d = want ?? this.temp();
    this.put_(op, d, ...before, ...places, ...after);
    return d;
  }
  put__(e, want, idle) {
    switch (e.k) {
      case 'null': return this.to(this.none(e.type), want);
      case 'name': return e.v.value !== undefined ? this.to(this.fixed(e.v.value), want) : this.to(this.own(e.v), want);
      case 'commas': e.list.slice(0, -1).forEach(x => this.put(x, undefined, true)); return this.put(e.list.at(-1), want, idle);
      case 'un':
        if (e.op === '!') { if (this.letter(e.e.type) === 'n' && !['and', 'or'].includes(e.e.k)) return this.gives_('NOT', want, [e.e]); return this.yesNo(e, want); }
        if (e.op === '+') return this.put(e.e, want);
        if (e.op === '~') return this.gives_('SUB', want, [{k: 'num', v: -1}, e.e]);
        return this.gives_('NEG', want, [e.e]);
      case 'and': case 'or': {
        if (idle) { const skip = this.mark(); this.jump(e.a, skip, e.k === 'or'); this.put(e.b, undefined, true); this.here(skip); return 0; }
        if (e.either) return this.yesNo(e, want);
        const t = this.temp(), end = this.mark();
        this.put(e.a, t);
        this.if_(t, e.type, end, e.k === 'or');
        this.put(e.b, t);
        this.here(end);
        return this.to(t, want);
      }
      case 'pick': {
        const no = this.mark(), end = this.mark(), t = idle ? undefined : want !== undefined && !this.variables.has(want) ? want : this.temp();
        this.jump(e.test, no, false);
        this.put(e.yes, t, idle);
        this.put_('JMP', end);
        this.here(no);
        this.put(e.no, t, idle);
        this.here(end);
        return idle ? 0 : this.to(t, want);
      }
      case 'bin': return this.bin(e, want);
      case 'list': return e.items.some(x => x.k === 'spread') ? this.spread(e, want) : this.build(e.items, want);
      case 'rec': return this.build([...real(e.type).fields.keys()].map(name => e.fields.find(f => f[0] === name)[1]), want, e.fields.map(f => f[1]));
      case 'get': return this.gives_(real(e.of.type) === TEXT ? 'CHAR' : 'GET', want, [e.of, e.at]);
      case 'field':
        if (e.name === 'length') return this.gives_(real(e.of.type) === TEXT ? 'TLEN' : 'LEN', want, [e.of]);
        return this.gives_('FLD', want, [e.of], [], [this.part(e)]);
      case 'set': return this.set(e, want);
      case 'step': {
        if (e.to.k === 'name') {
          const p = this.own(e.to.v), old = !e.first && !idle ? this.to(p, want === undefined || want === p ? this.temp() : want) : null;
          this.put_(e.by > 0 ? 'ADD' : 'SUB', p, p, this.fixed(1));
          return this.to(old ?? p, want);
        }
        const [old, now] = this.change(e.to, null, (d, a) => this.put_(e.by > 0 ? 'ADD' : 'SUB', d, a, this.fixed(1)));
        return this.to(e.first ? now : old, want);
      }
      case 'call': return this.calls(e, want, idle);
    }
    throw new Error('cannot write ' + e.k);
  }
  part(e) { return [...real(e.of.type).fields.keys()].indexOf(e.name); }
  // a new list; asked: the order the values stand in the program, which is the order they are worked out in
  build(items, want, asked = items) {
    const top = this.now.top, places = this.all(asked), at = new Map(asked.map((x, i) => [x, places[i]]));
    this.now.top = top;
    const d = want ?? this.temp();
    this.put_('LIST', d, items.length, ...items.map(x => at.get(x)));
    return d;
  }
  // [...a, x, ...b]
  spread(e, want) {
    const d = this.hidden(), [first, ...rest] = e.items;
    if (first.k === 'spread') this.gives_('SLICE', d, [first.e], [], [this.fixed(0), this.fixed(1e6)]); else this.put_('LIST', d, 0);
    this.pushAll(d, first.k === 'spread' ? rest : e.items);
    return this.to(d, want);
  }
  // the values are all worked out before the first one goes in, as one of them may look at the list
  pushAll(d, items) {
    const top = this.now.top, places = items.map((x, i) => {
      if (x.k === 'spread') return this.gives_('SLICE', this.hidden(), [x.e], [], [this.fixed(0), this.fixed(1e6)]);
      const p = this.put(x);
      return this.variables.has(p) && items.slice(i + 1).some(y => this.busy(y)) ? this.to(p, this.temp()) : p;
    });
    items.forEach((x, i) => {
      if (x.k !== 'spread') return this.put_('PUSH', d, places[i]);
      const item = this.hidden(this.letter(real(x.e.type).of));
      this.each(places[i], this.hidden('n'), item, () => this.put_('PUSH', d, item));
    });
    this.now.top = top;
  }
  yesNo(e, want) {
    const t = this.temp(), end = this.mark();
    this.to(this.fixed(0), t);
    this.jump(e, end, false);
    this.to(this.fixed(1), t);
    this.here(end);
    return this.to(t, want);
  }
  bin(e, want) {
    const op = e.op;
    if (op === '+' && real(e.type) === TEXT) {
      const top = this.now.top, a = this.words(e.a), b = this.variables.has(a) && this.busy(e.b) ? this.to(a, this.temp()) : a, c = this.words(e.b);
      this.now.top = top;
      const d = want ?? this.temp();
      this.put_('CAT', d, b, c);
      return d;
    }
    if (op === '==' || op === '!=') {
      if (e.a.k === 'null' || e.b.k === 'null') { const d = this.gives_('NUL', want, [e.a.k === 'null' ? e.b : e.a]); if (op === '!=') this.put_('NOT', d, d); return d; }
      if (this.letter(e.a.type) === 't') { const d = this.gives_('TEQ', want, [e.a, e.b]); if (op === '!=') this.put_('NOT', d, d); return d; }
      return this.gives_(op === '==' ? 'EQ' : 'NE', want, [e.a, e.b]);
    }
    if (op === '>' || op === '>=') {
      const top = this.now.top, [a, b] = this.all([e.a, e.b]);
      this.now.top = top;
      const d = want ?? this.temp();
      this.put_(op === '>' ? 'LT' : 'LE', d, b, a);
      return d;
    }
    if (BITS.includes(op)) return this.gives_('BITS', want, [e.a, e.b], [BITS.indexOf(op)]);
    return this.gives_({'+': 'ADD', '-': 'SUB', '*': 'MUL', '/': 'DIV', '%': 'MOD', '**': 'POW', '<': 'LT', '<=': 'LE'}[op], want, [e.a, e.b]);
  }

  // ---- giving a value to a variable, a part of a thing or a place in a list ----
  set(e, want) {
    if (e.op === '=') {
      if (e.to.k === 'name') return this.to(this.put(e.value, this.own(e.to.v)), want);
      const [of, ...rest] = this.all(e.to.k === 'get' ? [e.to.of, e.to.at, e.value] : [e.to.of, e.value]);
      if (e.to.k === 'get') this.put_('PUT', of, rest[0], rest[1]); else this.put_('SFLD', of, this.part(e.to), rest[0]);
      return this.to(rest.at(-1), want);
    }
    const text = e.op === '+' && real(e.sum.type) === TEXT;
    const work = (d, a, b) => {
      if (text) this.put_('CAT', d, a, b);
      else if (BITS.includes(e.op)) this.put_('BITS', d, BITS.indexOf(e.op), a, b);
      else this.put_({'+': 'ADD', '-': 'SUB', '*': 'MUL', '/': 'DIV', '%': 'MOD', '**': 'POW'}[e.op], d, a, b);
    };
    if (e.to.k === 'name') {
      const p = this.own(e.to.v), a = this.busy(e.value) ? this.to(p, this.temp()) : p;
      work(p, a, text ? this.words(e.value) : this.put(e.value));
      return this.to(p, want);
    }
    return this.to(this.change(e.to, () => text ? this.words(e.value) : this.put(e.value), work, e.value)[1], want);
  }
  // reads, works and writes back: [the old value, the new one]
  change(to, value, work, later) {
    let [of, at] = this.all(to.k === 'get' ? [to.of, to.at] : [to.of]);
    if (later && this.busy(later)) { of = this.to(of, this.temp()); if (at !== undefined) at = this.to(at, this.temp()); }
    const old = this.temp(), now = this.temp();
    if (to.k === 'get') this.put_('GET', old, of, at); else this.put_('FLD', old, of, this.part(to));
    work(now, old, value?.());
    if (to.k === 'get') this.put_('PUT', of, at, now); else this.put_('SFLD', of, this.part(to), now);
    return [old, now];
  }

  // ---- calls ----
  calls(e, want, idle) {
    const args = e.args;
    switch (e.how) {
      case 'own': {
        const places = this.all(args), f = e.f;
        places.forEach((p, i) => this.to(p, f.vars[i].place));
        this.put_('CALL', f.mark);
        return idle || !f.gives ? 0 : this.to(f.out, want ?? this.temp());
      }
      case 'string': return this.to(this.words(args[0]), want);
      case 'number': {
        const text = this.letter(args[0].type) === 't';
        if (e.fn.name !== 'parseInt') return text ? this.gives_('NUM', want, [args[0]]) : this.put(args[0], want);
        const top = this.now.top, x = text ? this.gives_('NUM', this.temp(), [args[0]]) : this.put(args[0]);
        this.now.top = top;
        const d = want ?? this.temp();
        this.put_('MATH', d, MATHS.indexOf('trunc'), x);
        return d;
      }
      case 'random': return args.length ? this.gives_('RANDI', want, args) : this.gives_('RND', want, []);
      case 'math': return this.math(e, want);
      case 'log': for (const x of args) this.put_('LOG', this.words(x)); return 0;
      case 'array': return this.gives_('FILL', want, args, [], [this.none(real(e.type).of)]);
      case 'from': {
        const out = this.temp(), n = this.put(args[0].fields[0][1], this.temp()), i = this.hidden('n'), body = this.mark(), test = this.mark();
        this.put_('LIST', out, 0);
        this.to(this.fixed(0), i);
        this.put_('JMP', test);
        this.here(body);
        const top = this.now.top;
        this.put_('PUSH', out, this.run(args[1], [this.fixed(0), i]));
        this.now.top = top;
        this.put_('ADD', i, i, this.fixed(1));
        this.here(test);
        this.put_('JLT', i, n, body);
        return this.to(out, want);
      }
      case 'offer': {
        const o = e.offer, top = this.now.top;
        const given = args.map((x, i) => o.takes[i].kind === 'a' && this.letter(x.type) !== 't' ? {k: 'words', e: x, line: x.line} : x);
        const places = given.map((x, i) => {
          const p = x.k === 'words' ? this.words(x.e) : this.put(x);
          return this.variables.has(p) && args.slice(i + 1).some(y => this.busy(y)) ? this.to(p, this.temp()) : p;
        });
        for (let i = args.length; i < o.takes.length; i++) places.push(this.fixed(o.takes[i].other));
        this.now.top = top;
        if (o.gives === NONE) { this.put_(o.op, ...places); return 0; }
        const d = want ?? this.temp();
        this.put_(o.op, d, ...(o.plus === undefined ? [] : [o.plus]), ...places);
        return d;
      }
      case 'method': return this.methods(e, want, idle);
    }
    throw new Error('cannot call ' + e.how);
  }
  math(e, want) {
    const name = e.fn.name, args = e.args;
    if (name === 'random') return this.gives_('RND', want, []);
    if (name === 'hypot') {
      const [a, b] = this.all(args), x = this.temp(), y = this.temp();
      this.put_('MUL', x, a, a); this.put_('MUL', y, b, b); this.put_('ADD', x, x, y);
      const d = want ?? this.temp();
      this.put_('SQRT', d, x);
      return d;
    }
    if (name === 'min' || name === 'max') {
      const places = this.all(args), d = args.length > 2 || want === undefined ? this.temp() : want;
      places.slice(1).forEach((p, i) => this.put_(MATH_OP[name], d, i ? d : places[0], p));
      return this.to(d, want);
    }
    if (MATH_OP[name]) return this.gives_(MATH_OP[name], want, args);
    return this.gives_('MATH', want, args, [MATHS.indexOf(name)]);
  }
  // the body of a small function, where it is used; places: where its values are. Says where the result is
  run(fn, places) {
    fn.vars.forEach((v, i) => { v.place = places[i]; });
    if (fn.body.k !== 'block') return this.put(fn.body, undefined, fn.how === 'any');
    const end = this.mark(), out = fn.back.gives ? this.hidden(this.letter(fn.back.ret)) : undefined, loop = this.loop;
    if (out !== undefined) this.to(this.none(fn.back.ret), out);
    this.back.push({end, out});
    this.loop = [];
    this.act(fn.body);
    this.loop = loop;
    this.back.pop();
    this.here(end);
    return out;
  }
  resultType(fn) { return fn.body.k === 'block' ? fn.back.ret : fn.body.type; }
  methods(e, want, idle) {
    const of = e.fn.of, name = e.fn.name, args = e.args, text = real(of.type) === TEXT;
    const loop = (list, then) => {
      const i = this.hidden('n'), item = this.hidden(this.letter(real(of.type).of)), fn = args[0], count = fn.params.length > (name === 'reduce' ? 2 : 1) ? this.hidden('n') : undefined;
      this.each(list, i, item, (next, end) => {
        const top = this.now.top;
        if (count !== undefined) this.put_('SUB', count, i, this.fixed(1));
        then(fn, item, count, next, end, i);
        this.now.top = top;
      });
      return i;
    };
    const test = (fn, item, count, mark, when) => {
      if (fn.body.k === 'block') return this.if_(this.run(fn, [item, count]), this.resultType(fn), mark, when);
      fn.vars.forEach((v, i) => { v.place = [item, count][i]; });
      this.jump(fn.body, mark, when);
    };
    switch (name) {
      case 'push': if (args.some(x => x.k === 'spread')) { const l = this.put(of, this.hidden()); this.pushAll(l, args); return idle ? 0 : this.gives_('LEN', want, [], [l]); }
      { const [l, ...rest] = this.all([of, ...args]); rest.forEach(p => this.put_('PUSH', l, p)); return idle ? 0 : (() => { const d = want ?? this.temp(); this.put_('LEN', d, l); return d; })(); }
      case 'unshift': { const [l, ...rest] = this.all([of, ...args]); rest.reverse().forEach(p => this.put_('FRONT', l, p)); return idle ? 0 : (() => { const d = want ?? this.temp(); this.put_('LEN', d, l); return d; })(); }
      case 'pop': return this.gives_('TAKE', want, [of], [], [this.fixed(-1)]);
      case 'shift': return this.gives_('TAKE', want, [of], [], [this.fixed(0)]);
      case 'splice': { const [l, i, n] = this.all([of, ...args]); this.put_('CUT', l, i, n ?? this.fixed(1e6)); return 0; }
      case 'fill': {
        if (of.how === 'array') return this.gives_('FILL', want, [of.args[0], args[0]]);
        const [l, v] = this.all([of, args[0]]), i = this.hidden('n'), n = this.temp(), body = this.mark(), end = this.mark();
        this.to(this.fixed(0), i); this.put_('LEN', n, l); this.here(body); this.put_('JGE', i, n, end); this.put_('PUT', l, i, v); this.put_('ADD', i, i, this.fixed(1)); this.put_('JMP', body); this.here(end);
        return this.to(l, want);
      }
      case 'reverse': { const l = this.put(of); this.put_('REV', l); return this.to(l, want); }
      case 'forEach': loop(this.put(of, this.hidden()), (fn, item, count) => this.run(fn, [item, count])); return 0;
      case 'map': case 'filter': {
        const list = this.put(of, this.hidden()), out = this.hidden();
        this.put_('LIST', out, 0);
        loop(list, (fn, item, count, next) => { if (name === 'map') this.put_('PUSH', out, this.run(fn, [item, count])); else { test(fn, item, count, next, false); this.put_('PUSH', out, item); } });
        return this.to(out, want);
      }
      case 'some': case 'every': case 'find': case 'findIndex': {
        const list = this.put(of, this.hidden()), out = this.hidden(name === 'find' ? '-' : 'n'), stop = this.mark();
        this.to(name === 'find' ? (this.nothing ??= this.place('-')) : this.fixed({some: 0, every: 1, findIndex: -1}[name]), out);
        loop(list, (fn, item, count, next, end, i) => {
          test(fn, item, count, next, name === 'every');
          if (name === 'find') this.to(item, out); else if (name === 'findIndex') this.put_('SUB', out, i, this.fixed(1)); else this.to(this.fixed(name === 'some' ? 1 : 0), out);
          this.put_('JMP', stop);
        });
        this.here(stop);
        return this.to(out, want);
      }
      case 'reduce': {
        const list = this.put(of, this.hidden()), out = this.put(args[1], this.hidden(this.letter(e.type)));
        loop(list, (fn, item, count) => this.to(this.run(fn, [out, item, count]), out));
        return this.to(out, want);
      }
      case 'sort': {
        // each one moves up until the one before it is not bigger
        const l = this.put(of, this.hidden()), k = this.letter(real(of.type).of), i = this.hidden('n'), j = this.hidden('n'), n = this.hidden('n'), x = this.hidden(k), y = this.hidden(k), zero = this.fixed(0), one = this.fixed(1);
        const next = this.mark(), test_ = this.mark(), again = this.mark(), put = this.mark(), end = this.mark();
        this.to(one, i); this.put_('LEN', n, l); this.put_('JMP', test_);
        this.here(next);
        this.put_('GET', x, l, i); this.put_('SUB', j, i, one);
        this.here(again);
        this.put_('JLT', j, zero, put); this.put_('GET', y, l, j);
        const top = this.now.top;
        this.put_('JGE', zero, this.run(args[0], [y, x]), put);
        const t = this.temp();
        this.put_('ADD', t, j, one); this.put_('PUT', l, t, y); this.put_('SUB', j, j, one); this.put_('JMP', again);
        this.here(put);
        this.put_('ADD', t, j, one); this.put_('PUT', l, t, x); this.put_('ADD', i, i, one);
        this.now.top = top;
        this.here(test_);
        this.put_('JLT', i, n, next);
        this.here(end);
        return this.to(l, want);
      }
      case 'join': {
        const list = this.put(of, this.hidden()), out = this.hidden('t'), i = this.hidden('n'), item = this.hidden(this.letter(real(of.type).of)), sep = args.length ? this.put(args[0], this.temp()) : this.fixed(','), first = this.mark();
        this.to(this.fixed(''), out);
        this.each(list, i, item, () => {
          const top = this.now.top, skip = this.mark();
          this.put_('JGE', this.fixed(1), i, skip);
          this.put_('CAT', out, out, sep);
          this.here(skip);
          let p = item;
          if (this.letter(real(of.type).of) !== 't') { p = this.temp(); this.put_('STR', p, item); }
          this.put_('CAT', out, out, p);
          this.now.top = top;
        });
        this.here(first);
        return this.to(out, want);
      }
      case 'slice': case 'substring': return this.gives_('SLICE', want, [of, args[0] ?? {k: 'num', v: 0}, args[1] ?? {k: 'num', v: 1e6}]);
      case 'indexOf': return this.gives_(text ? 'TFIND' : 'FIND', want, [of, args[0]]);
      case 'includes': { const t = this.gives_(text ? 'TFIND' : 'FIND', undefined, [of, args[0]]), d = want ?? this.temp(); this.put_('LE', d, this.fixed(0), t); return d; }
      case 'charAt': return this.gives_('CHAR', want, [of, args[0]]);
      case 'toUpperCase': case 'toLowerCase': return this.gives_('UPPER', want, [of], [name === 'toUpperCase' ? 0 : 1]);
      case 'padStart': return this.gives_('PAD', want, [of, args[0], args[1] ?? {k: 'text', v: ' '}]);
      case 'toFixed': return this.gives_('FMT', want, [of, args[0] ?? {k: 'num', v: 0}]);
      case 'toString': return this.to(this.words(of), want);
    }
    throw new Error('cannot do ' + name);
  }
}
const call = (of, name, ...args) => ({k: 'call', line: of.line, fn: {k: 'field', line: of.line, of, name}, args});
const newFunction = s => ({...s, ret: some(), calls: new Set(), offers: new Set(), changes: false});
// const move = (x) => {...} is a function too
const asFunction = s => ({k: 'fn', line: s.line, name: s.name, params: s.init.params, other: s.init.other, body: s.init.body.k === 'block' ? s.init.body : {k: 'block', line: s.line, body: [{k: 'return', line: s.line, value: s.init.body, soft: true}]}});
const plural = t => ({num: 'numbers', text: 'texts', pic: 'pictures', list: 'lists'})[real(t).k] ?? `things {${[...(real(t).fields?.keys() ?? [])].join(', ')}}`;
const USAGE = {text: 'text(words, x, y, size, align)', line: 'line(x1, y1, x2, y2)', rect: 'rect(x, y, w, h)', fillRect: 'fillRect(x, y, w, h)', circle: 'circle(x, y, r)', fillCircle: 'fillCircle(x, y, r)',
  arc: 'arc(x, y, r, from, to)', fillRound: 'fillRound(x, y, w, h, r)', poly: 'poly([x1, y1, x2, y2, x3, y3])', image: 'image(pic, x, y)', picture: 'picture(["..", ".."], scale)', beep: 'beep(tone, ms)', keys: 'keys(up, down)', textWidth: 'textWidth(words, size)'};
const usage = name => USAGE[name] ?? name + '(...)';
