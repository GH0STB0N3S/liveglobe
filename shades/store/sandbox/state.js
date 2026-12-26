// What a sandbox holds at one moment, as the watch keeps it and sends it here: {"g": {variable: value}, "o": [lists]}.
// A value is a number, a text, null, or [i] for list i in "o", so two names for the same list stay one list. A thing like
// {x: 1, y: 2} is a list of its values in order. The kinds come from the compiler: n number, t text, [n list of numbers,
// {x:n,y:t} thing, s not used yet.
import {ITEMS, LETTERS} from './run.js';

export const MOST_BYTES = 26000;            // one value in the watch's own memory must stay under 32 KB, or the app dies

export function kindOf(brief) {
  let i = 0;
  const one = () => {
    const c = brief[i++];
    if (c === '[') return {k: 'list', of: one()};
    if (c !== '{') return {k: c};
    const fields = [];
    while (brief[i] !== '}') {
      if (brief[i] === ',') i++;
      const end = brief.indexOf(':', i), name = brief.slice(i, end);
      i = end + 1;
      fields.push([name, one()]);
    }
    i++;
    return {k: 'thing', fields};
  };
  return one();
}

// from the memory of a run to that form
export function pack(vars, memory) {
  const g = {}, o = [], seen = new Map();
  const value = v => {
    if (!Array.isArray(v)) return v;
    if (!seen.has(v)) { seen.set(v, o.length); o.push(null); const i = o.length - 1; o[i] = v.map(value); }
    return [seen.get(v)];
  };
  for (const v of vars) g[v.name] = value(memory[v.place]);
  return {g, o};
}
// and back into a memory
export function unpack({g, o}, vars, memory) {
  const lists = o.map(() => []), value = v => Array.isArray(v) ? lists[v[0]] : v;
  o.forEach((l, i) => lists[i].push(...l.map(value)));
  for (const v of vars) if (Object.hasOwn(g, v.name)) memory[v.place] = value(g[v.name]);
}
// how much room it takes on the watch
export function bytes({g, o}) {
  const value = v => typeof v === 'string' ? 4 + v.length : Array.isArray(v) ? 10 : v === null ? 1 : 5;
  return 20 + Object.entries(g).reduce((n, [name, v]) => n + 5 + name.length + value(v), 0) + o.reduce((n, l) => n + 5 + l.reduce((m, v) => m + value(v), 0), 0);
}

// for people and the assistant: {"score": 3, "ships": [{"x": 1, "y": 2}]}
export function plain({g, o}, kinds) {
  const value = (v, kind, deep) => {
    if (!Array.isArray(v)) return typeof v === 'number' ? Math.round(v * 1000) / 1000 : v;
    const l = o[v[0]] ?? [];
    if (deep > 6) return '...';
    return kind?.k === 'thing' ? Object.fromEntries(kind.fields.map(([name, f], i) => [name, value(l[i], f, deep + 1)])) : l.map(x => value(x, kind?.of, deep + 1));
  };
  return Object.fromEntries(Object.entries(g).map(([name, v]) => [name, value(v, kinds[name] && kindOf(kinds[name]), 0)]));
}

// new values from the assistant, checked against the program, in the watch's form; says in words what does not fit
export function fit(values, kinds, tidy = x => x) {
  const o = [], g = {};
  const say = kind => ({n: 'a number', t: 'a text', list: 'a list', thing: () => `{${kind.fields.map(f => f[0]).join(', ')}}`}[kind.k]);
  const words = kind => { const s = say(kind); return typeof s === 'function' ? s() : s; };
  const value = (v, kind, where) => {
    const no = () => { throw new Error(`${where} has to be ${words(kind) ?? 'something else'}`); };
    switch (kind.k) {
      case 'n': if (typeof v === 'boolean') return v ? 1 : 0; return typeof v === 'number' && Number.isFinite(v) ? Math.fround(v) : no();
      case 't': return typeof v === 'string' || typeof v === 'number' ? tidy(String(v)).slice(0, LETTERS) : no();
      case 'list': {
        if (v === null) return null;
        if (!Array.isArray(v)) no();
        if (v.length > ITEMS) throw new Error(`${where} has ${v.length} things in it; ${ITEMS} at most`);
        if (kind.of.k === 's' && v.length) throw new Error(`${where} is never filled in the program, so it cannot be sent`);
        const i = o.push(null) - 1;
        o[i] = v.map((x, j) => value(x, kind.of, `${where}[${j}]`));
        return [i];
      }
      case 'thing': {
        if (v === null) return null;
        if (typeof v !== 'object' || Array.isArray(v)) no();
        const odd = Object.keys(v).find(name => !kind.fields.some(f => f[0] === name));
        if (odd) throw new Error(`${where} has no "${odd}"; it has ${kind.fields.map(f => f[0]).join(', ')}`);
        const i = o.push(null) - 1;
        o[i] = kind.fields.map(([name, f]) => { if (!(name in v)) throw new Error(`${where} needs "${name}" too`); return value(v[name], f, `${where}.${name}`); });
        return [i];
      }
    }
    throw new Error(`${where} cannot be sent`);
  };
  for (const [name, v] of Object.entries(values)) {
    if (!Object.hasOwn(kinds, name)) throw new Error(`the program has no variable ${name} at the top${Object.keys(kinds).length ? '; it has ' + Object.keys(kinds).join(', ') : ''}`);
    g[name] = value(v, kindOf(kinds[name]), name);
  }
  const all = {g, o};
  if (bytes(all) > MOST_BYTES) throw new Error('that is too much at once');
  return all;
}

// what the watch needs to know of a kind to keep it (Box.mc): 0 a number or a text, 1 a list of numbers, 2 another list or a
// thing without lists in it, [shape] a list of those, {"0": shape, ...} the parts of a thing
export function shape(kind) {
  const plain = k => 'nts'.includes(k.k);
  if (plain(kind)) return 0;
  if (kind.k === 'list') return kind.of.k === 't' ? 2 : plain(kind.of) ? 1 : [shape(kind.of)];
  return kind.fields.every(f => plain(f[1])) ? 2 : Object.fromEntries(kind.fields.map((f, i) => [i, shape(f[1])]));
}
// a 32-bit number in as few signs as possible: 0.1 and not 0.10000000149011612
export const short = v => typeof v !== 'number' || Number.isInteger(v) ? v : Number([6, 7, 8, 9].map(n => v.toPrecision(n)).find(s => Math.fround(Number(s)) === v) ?? v);
