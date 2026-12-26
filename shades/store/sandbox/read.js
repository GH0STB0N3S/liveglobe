// Reads a sandbox program: a small part of JavaScript, turned into a tree. compile.js makes sense of the tree.
// What it does not know it refuses, with the line and what to write instead, so that the assistant can repair it alone.
export class Fault extends Error {
  constructor(line, message) { super(`line ${line}: ${message}`); this.line = line; }
}
const fault = (at, message) => { throw new Fault(at?.line ?? at, message); };

const NOT_HERE = {
  class: 'there are no classes here; use lists and things like {x: 1, y: 2}', this: 'there is no "this" here', async: 'nothing waits here; draw() is called again and again',
  await: 'nothing waits here; draw() is called again and again', try: 'there is no try here', throw: 'there is no throw here', import: 'nothing can be imported',
  export: 'leave "export" out', undefined: 'there is no undefined here; use -1, "" or null', typeof: 'there is no typeof here: a variable always holds the same kind of thing',
  delete: 'nothing can be deleted from a thing; use splice for lists', instanceof: 'there is no instanceof here', in: 'there is no "in" here; use for (const x of list)',
  yield: 'there is no yield here', void: 'there is no void here',
};
const WORDS = new Set('let const var function if else for of while do break continue return switch case default true false null new'.split(' '));
const SIGNS = ['>>>=', '===', '!==', '**=', '<<=', '>>=', '>>>', '...', '&&=', '||=', '??=', '=>', '==', '!=', '<=', '>=', '&&', '||', '??', '?.', '++', '--', '+=', '-=', '*=', '/=', '%=',
  '&=', '|=', '^=', '<<', '>>', '**', '{', '}', '(', ')', '[', ']', ';', ',', '<', '>', '+', '-', '*', '/', '%', '&', '|', '^', '!', '~', '?', ':', '=', '.'];

function escape(src, i, line) {
  const c = src[i];
  if (c === 'u' || c === 'x') {
    const m = c === 'x' ? /^[0-9a-fA-F]{2}/.exec(src.slice(i + 1, i + 3)) : /^(?:[0-9a-fA-F]{4}|\{[0-9a-fA-F]{1,6}\})/.exec(src.slice(i + 1, i + 9));
    if (!m) fault(line, 'this \\' + c + ' is not a letter');
    return [String.fromCodePoint(parseInt(m[0].replace(/[{}]/g, ''), 16)), i + 1 + m[0].length];
  }
  return [{n: '\n', t: ' ', r: '', b: '', 0: ''}[c] ?? c, i + 1];
}

export function tokens(src, line = 1) {
  const out = [];
  let i = 0, nl = false;
  const add = (t, v, more) => { out.push({t, v, line, nl, ...more}); nl = false; };
  while (i < src.length) {
    const c = src[i];
    if (c === '\n') { line++; i++; nl = true; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (src.startsWith('//', i)) { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (src.startsWith('/*', i)) {
      const end = src.indexOf('*/', i + 2);
      if (end < 0) fault(line, 'this comment never ends');
      for (; i < end + 2; i++) if (src[i] === '\n') { line++; nl = true; }
      continue;
    }
    let m;
    const rest = re => { re.lastIndex = i; return re.exec(src); };
    if ((m = rest(/0[xX][0-9a-fA-F_]+|0[bB][01_]+|(?:\d[\d_]*(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/y))) {
      if (/[A-Za-z_$]/.test(src[i + m[0].length] ?? '')) fault(line, `"${m[0]}${src[i + m[0].length]}" is not a number`);
      add('num', Number(m[0].replace(/_/g, '')));
      i += m[0].length;
      continue;
    }
    if ((m = rest(/[A-Za-z_$][\w$]*/y))) {
      i += m[0].length;
      if (Object.hasOwn(NOT_HERE, m[0]) && out.at(-1)?.v !== '.' && !/^\s*:/.test(src.slice(i, i + 20))) fault(line, NOT_HERE[m[0]]);
      add(WORDS.has(m[0]) && out.at(-1)?.v !== '.' ? 'word' : 'name', m[0]);
      continue;
    }
    if (c === '"' || c === "'") {
      let s = '';
      for (i++; src[i] !== c;) {
        if (i >= src.length || src[i] === '\n') fault(line, 'this text never ends; it needs a ' + c);
        if (src[i] === '\\') { const [x, to] = escape(src, i + 1, line); s += x; i = to; } else s += src[i++];
      }
      i++;
      add('text', s);
      continue;
    }
    if (c === '`') {
      const parts = [], from = line;
      let s = '';
      for (i++; src[i] !== '`';) {
        if (i >= src.length) fault(from, 'this text never ends; it needs a `');
        if (src[i] === '\\') { const [x, to] = escape(src, i + 1, line); s += x; i = to; continue; }
        if (src.startsWith('${', i)) {
          let depth = 1, k = i + 2;
          for (; depth && k < src.length; k++) { if (src[k] === '{') depth++; else if (src[k] === '}') depth--; }
          if (depth) fault(line, 'this ${ never ends');
          parts.push(s, tokens(src.slice(i + 2, k - 1), line));
          s = '';
          for (; i < k; i++) if (src[i] === '\n') line++;
          continue;
        }
        if (src[i] === '\n') line++;
        s += src[i++];
      }
      i++;
      parts.push(s);
      add('template', parts);
      continue;
    }
    const sign = SIGNS.find(s => src.startsWith(s, i));
    if (!sign) fault(line, `"${String.fromCodePoint(src.codePointAt(i))}" does not belong here`);
    add('sign', sign);
    i += sign.length;
  }
  out.push({t: 'end', v: 'the end of the program', line, nl: true});
  return out;
}

const BINARY = {'||': 1, '&&': 2, '|': 3, '^': 4, '&': 5, '==': 6, '!=': 6, '===': 6, '!==': 6, '<': 7, '>': 7, '<=': 7, '>=': 7, '<<': 8, '>>': 8, '>>>': 8, '+': 9, '-': 9, '*': 10, '/': 10, '%': 10, '**': 11};
const SETS = {'=': '=', '+=': '+', '-=': '-', '*=': '*', '/=': '/', '%=': '%', '**=': '**', '|=': '|', '&=': '&', '^=': '^', '<<=': '<<', '>>=': '>>'};
const MOST_DEEP = 60;

export function read(src) { hidden = 0; return new Reader(tokens(src)).program(); }

let hidden = 0;                          // names that no program can have, for what is taken apart
const lets = (line, name, init) => ({k: 'let', line, name, init, constant: false});

class Reader {
  constructor(list) { this.list = list; this.i = 0; this.deep = 0; }
  get now() { return this.list[this.i]; }
  is(v) { const k = this.now; return k.v === v && (k.t === 'sign' || k.t === 'word'); }
  next() { return this.list[this.i++]; }
  eat(v) { return this.is(v) ? this.next() : null; }
  need(v, why = '') { return this.eat(v) ?? fault(this.now, `expected ${v} but found ${show(this.now)}${why}`); }
  name(what) { return this.now.t === 'name' ? this.next().v : fault(this.now, `expected ${what} but found ${show(this.now)}`); }
  end() { if (!this.eat(';') && !this.is('}') && !this.now.nl && this.now.t !== 'end') fault(this.now, `did not expect ${show(this.now)} here`); }
  deeper(fn) { if (++this.deep > MOST_DEEP) fault(this.now, 'too many things inside each other'); const r = fn(); this.deep--; return r; }

  program() {
    const body = [];
    while (this.now.t !== 'end') body.push(this.is('function') ? this.fn() : this.statement());
    return body;
  }
  fn() {
    const line = this.next().line, name = this.name('the name of the function'), p = this.params(), body = this.block();
    body.body.unshift(...p.taken);
    return {k: 'fn', line, name, params: p.names, other: p.other, body};
  }
  // the names between ( ), what they are when left out, and what is taken apart: ([a, b]) or ({x, y})
  params() {
    const names = [], other = [], taken = [];
    this.need('(');
    while (!this.is(')')) {
      if (this.is('[') || this.is('{')) { const name = ' ' + ++hidden; taken.push(...this.apart({k: 'name', line: this.now.line, name})); names.push(name); }
      else names.push(this.name('a name'));
      other.push(this.eat('=') ? this.value() : undefined);
      if (!this.eat(',')) break;
    }
    this.need(')');
    return {names, other, taken};
  }
  // [a, b] or {x, y: z} on the left side: the variables it makes out of a value
  apart(from) {
    const list = this.next().v === '[', out = [];
    for (let i = 0; !this.is(list ? ']' : '}'); i++) {
      if (list && this.eat(',')) continue;
      const at = this.now;
      if (this.is('...')) fault(at, 'the rest (...) cannot be taken apart here; use list.slice(1)');
      const key = this.name('a name'), name = !list && this.eat(':') ? this.name('a name') : key;
      if (this.is('=')) fault(this.now, 'give a value for this in the line after');
      out.push(lets(at.line, name, list ? {k: 'get', line: at.line, of: from, at: {k: 'num', line: at.line, v: i}} : {k: 'field', line: at.line, of: from, name: key}));
      if (!this.eat(',')) break;
    }
    this.need(list ? ']' : '}');
    return out;
  }
  block() {
    const line = this.need('{').line, body = [];
    while (!this.is('}')) { if (this.now.t === 'end') fault(line, 'this { is never closed'); body.push(this.statement()); }
    this.next();
    return {k: 'block', line, body};
  }
  statement() { return this.deeper(() => this.statement_()); }
  statement_() {
    const at = this.now, line = at.line;
    if (at.t === 'word') {
      switch (at.v) {
        case 'let': case 'const': case 'var': { const d = this.declare(); this.end(); return d; }
        case 'function': return this.fn();
        case 'if': {
          this.next(); this.need('(');
          const test = this.value();
          this.need(')');
          const yes = this.statement();
          return {k: 'if', line, test, yes, no: this.eat('else') ? this.statement() : null};
        }
        case 'for': return this.loop();
        case 'while': { this.next(); this.need('('); const test = this.value(); this.need(')'); return {k: 'for', line, init: null, test, step: null, body: this.statement()}; }
        case 'do': {
          this.next();
          const body = this.statement();
          this.need('while'); this.need('(');
          const test = this.value();
          this.need(')'); this.eat(';');
          return {k: 'do', line, test, body};
        }
        case 'break': case 'continue': this.next(); this.end(); return {k: at.v, line};
        case 'return': {
          this.next();
          const value = this.is(';') || this.is('}') || this.now.nl || this.now.t === 'end' ? null : this.value();
          this.end();
          return {k: 'return', line, value};
        }
        case 'switch': return this.choose();
      }
    }
    if (this.is('{')) return this.block();
    if (this.eat(';')) return {k: 'block', line, body: []};
    if (this.is('[') && this.before(['=']) ) return this.swap();
    const e = this.value();
    this.end();
    return {k: 'run', line, e};
  }
  // does the sign after this bracket and what is in it come next?
  before(signs) {
    let depth = 0, k = this.i;
    do { const t = this.list[k]; if (t.t === 'sign') { if ('([{'.includes(t.v)) depth++; else if (')]}'.includes(t.v)) depth--; } else if (t.t === 'end') return false; k++; } while (depth);
    return this.list[k].t === 'sign' && signs.includes(this.list[k].v);
  }
  // [a, b] = [b, a];
  swap() {
    const line = this.next().line, to = [];
    while (!this.is(']')) { to.push(this.value()); if (!this.eat(',')) break; }
    this.need(']'); this.need('=');
    const value = this.value(), names = to.map(() => ' ' + ++hidden), as = name => ({k: 'name', line, name});
    this.end();
    if (value.k === 'list' && value.items.length !== to.length) fault(line, 'both sides of = need the same number of values');
    const from = ' ' + ++hidden;
    return {k: 'block', line, body: [...(value.k === 'list' ? value.items.map((x, i) => lets(line, names[i], x)) : [lets(line, from, value), ...to.map((_, i) => lets(line, names[i], {k: 'get', line, of: as(from), at: {k: 'num', line, v: i}}))]),
      ...to.map((x, i) => ({k: 'run', line, e: {k: 'set', line, to: x, op: '=', value: as(names[i])}}))]};
  }
  declare() {
    const line = this.now.line, constant = this.next().v === 'const', body = [];
    do {
      const at = this.now;
      if (this.is('{') || this.is('[')) {
        const name = ' ' + ++hidden, taken = this.apart({k: 'name', line: at.line, name});
        this.need('=');
        body.push(lets(at.line, name, this.value()), ...taken);
        continue;
      }
      const name = this.name('a name');
      const init = this.eat('=') ? this.value() : null;
      if (constant && !init) fault(at, `const ${name} needs a value`);
      body.push({k: 'let', line: at.line, name, init, constant});
    } while (this.eat(','));
    return body.length === 1 ? body[0] : {k: 'many', line, body};
  }
  loop() {
    const line = this.next().line;
    this.need('(');
    const kind = this.list[this.i], name = this.list[this.i + 1], of = this.list[this.i + 2];
    if (['let', 'const', 'var'].includes(kind.v) && (name.v === '[' || name.v === '{') && name.t === 'sign') {
      this.next();
      const to = ' ' + ++hidden, as = {k: 'name', line, name: to}, taken = this.apart(as);
      if (!this.is('of')) fault(this.now, `expected "of" but found ${show(this.now)}`);
      this.next();
      const list = this.value();
      this.need(')');
      const body = this.statement();
      // for (const [i, x] of list.entries())
      if (list.k === 'call' && list.fn.k === 'field' && list.fn.name === 'entries' && !list.args.length && taken.length === 2) {
        const i = taken[0].name;
        return {k: 'block', line, body: [lets(line, i, {k: 'num', line, v: -1}), {k: 'of', line, name: taken[1].name, list: list.fn.of, body: {k: 'block', line, body: [{k: 'run', line, e: {k: 'step', line, to: {k: 'name', line, name: i}, by: 1, first: true}}, body]}}]};
      }
      return {k: 'of', line, name: to, list, body: {k: 'block', line, body: [...taken, body]}};
    }
    if (['let', 'const', 'var'].includes(kind.v) && of?.v === 'of') {
      this.i += 3;
      if (name.t !== 'name') fault(name, 'expected a name before "of"');
      const list = this.value();
      this.need(')');
      return {k: 'of', line, name: name.v, list, body: this.statement()};
    }
    const init = this.is(';') ? null : ['let', 'const', 'var'].includes(this.now.v) ? this.declare() : {k: 'run', line, e: this.commas()};
    this.need(';');
    const test = this.is(';') ? null : this.value();
    this.need(';');
    const step = this.is(')') ? null : this.commas();
    this.need(')');
    return {k: 'for', line, init, test, step, body: this.statement()};
  }
  commas() {
    const line = this.now.line, list = [this.value()];
    while (this.eat(',')) list.push(this.value());
    return list.length === 1 ? list[0] : {k: 'commas', line, list};
  }
  choose() {
    const line = this.next().line, cases = [];
    this.need('(');
    const of = this.value();
    this.need(')'); this.need('{');
    while (!this.eat('}')) {
      const at = this.now, test = this.eat('default') ? null : (this.need('case'), this.value()), body = [];
      this.need(':');
      while (!this.is('case') && !this.is('default') && !this.is('}')) body.push(this.statement());
      cases.push({line: at.line, test, body});
    }
    return {k: 'switch', line, of, cases};
  }

  // ---- values ----
  value() { return this.deeper(() => this.value_()); }
  value_() {
    if (this.arrowAhead()) return this.arrow();
    const at = this.now, a = this.binary(0);
    if (this.is('=>')) fault(this.now, 'did not expect => here');
    if (this.eat('?')) { const yes = this.value(); this.need(':'); return {k: 'pick', line: at.line, test: a, yes, no: this.value()}; }
    if (this.now.t === 'sign' && Object.hasOwn(SETS, this.now.v)) {
      const op = SETS[this.next().v];
      if (!['name', 'get', 'field'].includes(a.k)) fault(at, 'this cannot be given a value');
      return {k: 'set', line: at.line, to: a, op, value: this.value()};
    }
    if (['??', '?.', '??=', '||=', '&&=', '>>>='].includes(this.now.v) && this.now.t === 'sign') fault(this.now, `there is no ${this.now.v} here`);
    return a;
  }
  arrowAhead() {
    if (this.now.t === 'name') { const k = this.list[this.i + 1]; return k.t === 'sign' && k.v === '=>'; }
    if (!this.is('(')) return false;
    let depth = 0, k = this.i;
    do { const t = this.list[k]; if (t.t === 'sign') { if (t.v === '(') depth++; else if (t.v === ')') depth--; } else if (t.t === 'end') return false; k++; } while (depth);
    return this.list[k].t === 'sign' && this.list[k].v === '=>';
  }
  arrow() {
    const line = this.now.line, p = this.now.t === 'name' ? {names: [this.next().v], other: [], taken: []} : this.params();
    this.need('=>');
    let body = this.is('{') ? this.block() : this.value();
    // soft: "x => beep(440)" may be there for what it does, not for what it gives
    if (p.taken.length) body = {k: 'block', line, body: [...p.taken, ...(body.k === 'block' ? body.body : [{k: 'return', line, value: body, soft: true}])]};
    return {k: 'arrow', line, params: p.names, other: p.other, body};
  }
  binary(least) {
    let a = this.unary();
    for (;;) {
      const k = this.now, p = k.t === 'sign' && Object.hasOwn(BINARY, k.v) ? BINARY[k.v] : 0;
      if (!p || p <= least) return a;
      this.next();
      const b = this.binary(k.v === '**' ? p - 1 : p);
      a = {k: k.v === '&&' ? 'and' : k.v === '||' ? 'or' : 'bin', line: k.line, op: k.v.replace(/^([=!])==$/, '$1='), a, b};
    }
  }
  unary() {
    const at = this.now;
    if (at.t === 'sign') {
      if (at.v === '-' || at.v === '!' || at.v === '+' || at.v === '~') { this.next(); return this.deeper(() => ({k: 'un', line: at.line, op: at.v, e: this.unary()})); }
      if (at.v === '++' || at.v === '--') { this.next(); return this.step(at, this.deeper(() => this.unary()), true); }
      if (at.v === '...') { this.next(); return {k: 'spread', line: at.line, e: this.value()}; }
    }
    const e = this.after(this.single());
    if ((this.is('++') || this.is('--')) && !this.now.nl) return this.step(this.next(), e, false);
    return e;
  }
  step(at, to, first) {
    if (!['name', 'get', 'field'].includes(to.k)) fault(at, `${at.v} needs a variable`);
    return {k: 'step', line: at.line, to, by: at.v === '++' ? 1 : -1, first};
  }
  after(e) {
    for (;;) {
      const at = this.now;
      if (at.t !== 'sign') return e;
      if (at.v === '.') { this.next(); e = {k: 'field', line: at.line, of: e, name: this.name('a name after the point')}; }
      else if (at.v === '[') { this.next(); const at_ = this.value(); this.need(']'); e = {k: 'get', line: at.line, of: e, at: at_}; }
      else if (at.v === '(') e = {k: 'call', line: at.line, fn: e, args: this.args()};
      else if (at.v === '?.') fault(at, 'there is no ?. here');
      else return e;
    }
  }
  args() {
    const out = [];
    this.need('(');
    while (!this.is(')')) { out.push(this.value()); if (!this.eat(',')) break; }
    this.need(')');
    return out;
  }
  single() {
    const at = this.next(), line = at.line;
    if (at.t === 'num') return {k: 'num', line, v: at.v};
    if (at.t === 'text') return {k: 'text', line, v: at.v};
    if (at.t === 'name') return {k: 'name', line, name: at.v};
    if (at.t === 'template') {
      let e = {k: 'text', line, v: at.v[0]};
      for (let i = 1; i < at.v.length; i += 2) {
        const inner = new Reader(at.v[i]), v = inner.value();
        if (inner.now.t !== 'end') fault(inner.now, `did not expect ${show(inner.now)} inside \${}`);
        e = {k: 'bin', line, op: '+', a: e, b: v};
        if (at.v[i + 1]) e = {k: 'bin', line, op: '+', a: e, b: {k: 'text', line, v: at.v[i + 1]}};
      }
      return e;
    }
    if (at.t === 'word') {
      if (at.v === 'true' || at.v === 'false') return {k: 'num', line, v: at.v === 'true' ? 1 : 0};
      if (at.v === 'null') return {k: 'null', line};
      if (at.v === 'function') {                   // list.forEach(function (x) { ... })
        if (this.now.t === 'name') this.next();
        if (!this.is('(')) fault(at, 'a value is missing here');
        const p = this.params(), body = this.block();
        body.body.unshift(...p.taken);
        return {k: 'arrow', line, params: p.names, other: p.other, body};
      }
      if (at.v === 'new') {
        if (this.name('Array') !== 'Array') fault(at, 'the only new thing here is new Array(n).fill(0)');
        return {k: 'name', line, name: 'Array'};
      }
    }
    if (at.t === 'sign') {
      if (at.v === '(') { const e = this.commas(); this.need(')'); return e; }
      if (at.v === '[') {
        const items = [];
        while (!this.is(']')) { items.push(this.value()); if (!this.eat(',')) break; }
        this.need(']');
        return {k: 'list', line, items};
      }
      if (at.v === '{') {
        const fields = [];
        while (!this.is('}')) {
          const key = this.next();
          if (key.v === '...') fault(key, 'there is no ... in a thing; write every part: {x: a.x, y: 5}');
          if (!['name', 'text', 'word'].includes(key.t)) fault(key, `expected a name but found ${show(key)}`);
          if (this.is('(')) fault(key, 'a thing holds values, not functions');
          fields.push([key.v, this.eat(':') ? this.value() : {k: 'name', line: key.line, name: key.v}]);
          if (!this.eat(',')) break;
        }
        this.need('}');
        return {k: 'rec', line, fields};
      }
      if (at.v === '/') fault(at, 'there are no patterns (/.../) here');
    }
    return fault(at, `did not expect ${show(at)} here`);
  }
}
const show = k => k.t === 'end' ? k.v : k.t === 'template' ? 'a text' : `"${k.v}"`;
