// The sandboxes: small programs the assistant writes for the watch, kept here, private, until somebody removes them. The
// guide for writing them is ../SANDBOX.md. sandbox/ turns a program into numbers and tries it out; the watch runs it.
//   POST /sandbox              (assistant key) {"name", "code", "stay": minutes the app stays open for it}: makes it or
//                              changes it; what the owner had in it stays. {"name", "set": {variable: value}} gives new
//                              values to its variables. {"name", "remove": true}
//   GET  /sandbox              the list; ?name= the program, what it holds, what it told, where it stopped
//   GET  /sandbox/picture?name=&do=up,tap:130:40,wait:2      how it looks after that, as a PNG
//   GET  /look/<code>.png      (no key; the code is random and good for an hour) the same picture, to show to somebody
//   GET  /box?after=N          (watch key) the next change after number N; ?name=&at= a program from that place in its code;
//                              ?name=&state=1 what it held; ?list=1 all names
//   POST /box?name=            (watch key) {"tell": text}, {"save": state, "b": last change seen}, {"stopped": [why, where, n]},
//                              {"shown": the change that brought the program}: it is on the screen
import {json, clean} from './text.js';
import {compile} from './sandbox/compile.js';
import {Trial, tryOut, lineAt} from './sandbox/try.js';
import {WHY} from './sandbox/ops.js';
import {fit, plain, kindOf, shape, short, unpack, bytes, MOST_BYTES} from './sandbox/state.js';

export const NAME = 16, MANY = 40, PART = 1500, WORDS = 3000, STAY = 15, LOOK_MS = 60 * 60 * 1000, NEW_S = 60 * 60, TELL_MS = 4000;
const MAX_POST = 60000, LOOKS = 12, ACTS = 60;
const VARIABLE = /^[A-Za-z_$][\w$]*$/;

const refuse = (error, status = 400) => json({error}, status);
const ASKED_MS = 60000;            // how exactly to remember when the watch asked last
const when = at => new Date(at).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';

export class Shelf {
  constructor(db, call, now) { this.db = db; this.call = call; this.now = now; this.toldAt = -Infinity; }

  // {n: the last change, list: [{name, n: its last change, p: the change that brought its program, at, stay, gone}]}
  async index() { return this.known ??= (await this.db.get('boxes')) ?? {n: 0, list: []}; }
  async keepIndex(ix) { this.known = ix; await this.db.put('boxes', ix); }
  async find(name) { const e = (await this.index()).list.find(e => e.name === name); return e && !e.gone ? e : null; }
  async names() { return (await this.index()).list.filter(e => !e.gone).map(e => e.name); }
  // the watch asks whether something is new, which it does only while the app is open
  async newer(n) {
    const now = this.now();
    this.askedAt ??= (await this.db.get('box asked')) ?? 0;
    if (now - this.askedAt >= ASKED_MS) { this.askedAt = now; await this.db.put('box asked', now); }
    return (await this.index()).n > n;
  }
  // how far one has come. fetched: the watch has all of it; shown: this version was drawn on the screen
  way(e, seen) { return {watch: e.n <= seen ? 'has it' : 'not yet', fetched: e.n <= seen && e.got ? when(e.got) : null, shown: e.shown ? when(e.shown) : null}; }

  // ---- the assistant ----
  async post(request, origin) {
    const text = await request.text();
    if (text.length > MAX_POST) return refuse('too long', 413);
    let b;
    try { b = JSON.parse(text); } catch { return refuse('not JSON'); }
    const name = clean(b?.name, 100);
    if (!name) return refuse('it needs a "name"');
    if (name.length > NAME) return refuse(`the name may have ${NAME} letters, "${name}" has ${name.length}`);
    if (b.remove) return this.remove(name);
    if (b.code !== undefined) return this.make(name, b, origin);
    if (b.set !== undefined) return this.set(name, b.set);
    return refuse('it needs "code", "set" or "remove"');
  }

  async make(name, {code, stay = STAY, set}, origin) {
    if (typeof code !== 'string') return refuse('"code" has to be a text: the program');
    if (!(Number.isFinite(stay) && stay >= 1 && stay <= 240)) return refuse('"stay" has to be a number of minutes from 1 to 240');
    let p;
    try { p = compile(code); } catch (e) { if (!e.line) throw e; return refuse(e.message); }
    const tried = tryOut(p, new Date(this.now()));
    if (tried.stop) return refuse(`line ${tried.stop.line}: ${tried.stop.message}`);
    const ix = await this.index(), old = await this.find(name), was = old && await this.db.get('box ' + name);
    if (!old && ix.list.filter(e => !e.gone).length >= MANY) return refuse(`there are ${MANY} sandboxes already; remove one first`, 409);
    const n = ix.n + 1, kinds = Object.fromEntries(p.g.map(v => [v.name, v.kind]));
    // since which change a variable has been of this kind: the watch puts back what it kept for it when that is not older
    const g = p.g.map(v => [v.name, v.place, shape(kindOf(v.kind)), was?.kinds[v.name] === v.kind ? was.g.find(x => x[0] === v.name)[3] : n]);
    const sets = {};
    for (const [v, s] of Object.entries(was?.sets ?? {})) try { fit({[v]: s.v}, kinds, tidy); sets[v] = s; } catch { /* the variable is gone or holds something else now */ }
    if (set !== undefined) { const bad = await this.give(sets, set, kinds, n); if (bad) return refuse(bad); }
    await this.db.put('box ' + name, {source: code, z: p.z, k: p.k.map(([a, v]) => [a, short(v)]), h: p.h, f: p.f, c: p.c, lines: p.lines, g, kinds, sets, p: n, told: was?.told ?? [], stops: []});
    await this.changed(ix, {name, n, p: n, at: this.now(), stay});
    const notes = [...tried.notes];
    return json({ok: true, name, [old ? 'changed' : 'made']: true, ...(notes.length && {notes}), ...(tried.log.length && {log: tried.log}), look: await this.look(name, origin)});
  }
  async changed(ix, e) {
    // the names of removed ones stay a while, so that the watch hears of it
    const rest = ix.list.filter(x => x.name !== e.name), gone = rest.filter(x => x.gone).slice(-MANY);
    await this.keepIndex({n: e.n, list: [...rest.filter(x => !x.gone || gone.includes(x)), e]});
  }

  // the newest value of every variable, as it was sent; they are fitted to the program again whenever the watch gets them
  async give(sets, values, kinds, n) {
    if (!values || typeof values !== 'object' || Array.isArray(values) || !Object.keys(values).length) return '"set" has to be {variable: value}';
    const odd = Object.keys(values).find(v => !VARIABLE.test(v));
    if (odd !== undefined) return `"${odd}" is no name of a variable`;
    try { fit(values, kinds, tidy); } catch (e) { return e.message; }
    for (const [v, x] of Object.entries(values)) sets[v] = {n, v: x};
    try { fit(this.after(sets, 0), kinds, tidy); } catch (e) { return e.message; }
    return null;
  }
  after(sets, n) { return Object.fromEntries(Object.entries(sets).filter(([, s]) => s.n > n).map(([v, s]) => [v, s.v])); }

  async set(name, values) {
    const e = await this.find(name);
    if (!e) return this.unknown(name);
    const ix = await this.index(), box = await this.db.get('box ' + name), n = ix.n + 1;
    const bad = await this.give(box.sets, values, box.kinds, n);
    if (bad) return refuse(bad);
    await this.db.put('box ' + name, box);
    await this.changed(ix, {...e, n, got: undefined});
    return json({ok: true, name});
  }

  async remove(name) {
    const e = await this.find(name);
    if (!e) return this.unknown(name);
    const ix = await this.index(), n = ix.n + 1;
    await this.db.delete('box ' + name);
    await this.db.delete('held ' + name);
    await this.changed(ix, {name, n, gone: true});
    return json({ok: true, name, removed: true});
  }
  async unknown(name) { const l = await this.names(); return refuse(`there is no sandbox ${name || 'without a name'}${l.length ? '; there is ' + l.join(', ') : ''}`, 404); }

  async list(q, origin) {
    const ix = await this.index(), seen = (await this.db.get('box seen')) ?? 0;
    if (!q.has('name')) {
      const asked = (await this.db.get('box asked')) ?? 0;
      return json({now: when(this.now()), app: asked ? when(asked) : null, sandboxes: ix.list.filter(e => !e.gone).map(e => ({name: e.name, made: when(e.at), stay: e.stay, ...this.way(e, seen)}))});
    }
    const name = clean(q.get('name'), 100), e = await this.find(name);
    if (!e) return this.unknown(name);
    const box = await this.db.get('box ' + name), held = await this.db.get('held ' + name);
    return json({name, made: when(e.at), stay: e.stay, ...this.way(e, seen), code: box.source, variables: box.kinds,
      ...(held && {saved: when(held.at), holds: plain(held.state, held.kinds)}), ...(box.told.length && {told: box.told}), ...(box.stops.length && {stopped: box.stops}),
      look: await this.look(name, origin)});
  }

  // ---- pictures of it ----
  async look(name, origin) {
    const code = [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, '0')).join('');
    const all = ((await this.db.get('looks')) ?? []).filter(l => this.now() - l.at < LOOK_MS).slice(1 - LOOKS);
    await this.db.put('looks', [...all, {code, name, at: this.now()}]);
    return `${origin}/look/${code}.png`;
  }
  async looked(code, q) {
    const l = ((await this.db.get('looks')) ?? []).find(l => l.code === code && this.now() - l.at < LOOK_MS);
    return l ? this.picture(l.name, q) : refuse('not found', 404);
  }
  async picture(name, q) {
    const e = await this.find(clean(name, 100));
    if (!e) return this.unknown(clean(name, 100));
    const box = await this.db.get('box ' + e.name), held = await this.db.get('held ' + e.name);
    const acts = (q.get('do') ?? '').split(',').filter(Boolean);
    if (acts.length > ACTS) return refuse(`"do" may hold ${ACTS} things`);
    const t = new Trial({z: box.z, k: box.k, h: box.h, f: box.f, c: box.c, lines: box.lines, g: [], idle: []}, new Date(this.now()));
    const places = box.g.map(([name, place]) => ({name, place})), values = this.after(box.sets, held?.state.b ?? 0);
    try {
      t.start(m => {
        // as the watch would show it: with what the owner left in it, and the newest values
        if (held && q.get('held') !== '0') unpack(held.state, places.filter((v, i) => held.state.n >= box.g[i][3]), m);
        if (Object.keys(values).length) unpack(fit(values, box.kinds, tidy), places, m);
      });
      if (Object.keys(values).length) t.act('news');
      t.pass(0.5);
      for (const a of acts) {
        const [what, ...v] = a.split(':');
        if (what === 'up' || what === 'down') t.act(what);
        else if (what === 'tap' && v.length === 2 && v.every(x => /^\d{1,3}$/.test(x))) t.act('tap', Number(v[0]), Number(v[1]));
        else if (what === 'swipe' && ['left', 'right', 'up', 'down'].includes(v[0])) t.act('swipe', v[0]);
        else if (what === 'wait' && Number(v[0]) > 0 && Number(v[0]) <= 60) t.pass(Number(v[0]));
        else return refuse(`"do" takes up, down, tap:x:y, swipe:left and wait:seconds, with commas between; not ${a.slice(0, 20)}`);
      }
    } catch (e) { if (e.pc === undefined) throw e; return refuse(`line ${lineAt(box.lines, e.pc)}: it stops: ${e.message}`); }
    return new Response(await t.png(2), {headers: {'Content-Type': 'image/png', 'Cache-Control': 'no-store'}});
  }

  // ---- the watch ----
  async box(q) {
    const ix = await this.index();
    if (q.has('list')) return json({l: ix.list.filter(e => !e.gone).sort((a, b) => b.n - a.n).map(e => e.name)});
    if (q.has('name')) {
      const e = await this.find(q.get('name'));
      if (!e) return refuse('not found', 404);
      if (q.has('state')) { const held = await this.db.get('held ' + e.name); return held ? json(held.state) : refuse('nothing kept', 404); }
      return json(await this.program(e, Number(q.get('at')) || 0, Number(q.get('most')) || PART, true, 0, q));
    }
    let after = Number(q.get('after')) || 0;
    if (after > ix.n) after = 0;                           // a number of another server
    if (after !== ((await this.db.get('box seen')) ?? 0)) {
      await this.db.put('box seen', after);
      const came = ix.list.filter(e => !e.gone && !e.got && e.n <= after);
      if (came.length) { for (const e of came) e.got = this.now(); await this.keepIndex(ix); }
    }
    // a watch that knows nothing yet gets what is new, not everything there is
    const next = ix.list.filter(e => e.n > after && (after > 0 || (!e.gone && this.now() - e.at < NEW_S * 1000))).sort((a, b) => a.n - b.n);
    if (!next.length) return json({n: ix.n});
    const e = next[0];
    if (e.gone) return json({n: e.n, name: e.name, gone: 1});
    if (e.p > after) return json(await this.program(e, 0, Number(q.get('most')) || PART, false, after, q));
    const box = await this.db.get('box ' + e.name);
    return json({n: e.n, name: e.name, p: e.p, v: fit(this.after(box.sets, after), box.kinds, tidy)});
  }
  // a program for the watch, its code in parts. n: the change up to which this tells everything; p: the change that brought
  // the program; v: values from the assistant that came after what the server keeps for it; held: 1 when it keeps something
  // Pictures made of letters are long texts among the constants k. A watch that says words=0 gets those in parts as well (all
  // there are: ks), and then asks for words=<how many it has>; an older app gets them in one piece
  async program(e, at, most, asked, after = 0, q = new URLSearchParams()) {
    const box = await this.db.get('box ' + e.name), from = Number(q.get('words')) || 0;
    let k = box.k;
    if (q.has('words')) { let to = from, size = 0; while (to < k.length && (to === from || size < WORDS)) size += String(k[to++][1]).length + 8; k = k.slice(from, to); }
    if (from) return {name: e.name, p: e.p, k};
    const c = box.c.slice(at, at + Math.min(PART, Math.max(100, most)));
    if (at) return {name: e.name, p: e.p, at, c};
    const held = await this.db.get('held ' + e.name), v = this.after(box.sets, asked ? held?.state.b ?? 0 : after);
    return {...(!asked && {n: e.n}), name: e.name, p: e.p, a: Math.round((this.now() - e.at) / 1000), s: e.stay, z: box.z, k, ...(q.has('words') && {ks: box.k.length}),
      h: Object.fromEntries(Object.entries(box.h).map(([part, to]) => [part, [].concat(to)])), f: box.f, g: box.g, at: 0, c, all: box.c.length,
      ...(held && {held: 1}), ...(Object.keys(v).length && {v: fit(v, box.kinds, tidy)})};
  }

  async tell(request, q, stamp) {
    const e = await this.find(q.get('name') ?? ''), text = await request.text();
    if (!e) return refuse('not found', 404);
    if (text.length > MAX_POST) return refuse('too long', 413);
    let b;
    try { b = JSON.parse(text); } catch { return refuse('not JSON'); }
    const box = await this.db.get('box ' + e.name);
    if (b?.save) {
      const {g, o, t, n} = b.save;
      if (!g || typeof g !== 'object' || !Array.isArray(o) || !o.every(Array.isArray) || !Number.isFinite(t) || !Number.isFinite(n) || bytes(b.save) > MOST_BYTES) return refuse('no state');
      await this.db.put('held ' + e.name, {state: {g, o, t, n, b: Number(b.b) || 0}, kinds: box.kinds, at: this.now()});
      return json({ok: 1});
    }
    if (b?.shown !== undefined) {
      if (b.shown === e.p) { e.shown = this.now(); await this.keepIndex(await this.index()); }      // not an older version
      return json({ok: 1});
    }
    if (Array.isArray(b?.stopped)) {
      const [why, pc, p] = b.stopped;
      box.stops = [...box.stops, {at: when(this.now()), line: p === e.p ? lineAt(box.lines, pc) : 0, why: WHY[why] ?? 'it stopped'}].slice(-5);
      await this.db.put('box ' + e.name, box);
      return json({ok: 1});
    }
    if (typeof b?.tell === 'string' && b.tell.trim()) {
      if (this.now() - this.toldAt < TELL_MS) return json({x: 'TOO FAST'});
      this.toldAt = this.now();
      const said = b.tell.trim().slice(0, 200);
      box.told = [...box.told, {at: when(this.now()), text: said}].slice(-10);
      await this.db.put('box ' + e.name, box);
      return this.call.told(said, {...stamp, box: e.name});
    }
    return refuse('nothing in it');
  }

  // for a question that was asked while it was open
  async brief(name) {
    const e = name && await this.find(name);
    if (!e) return null;
    const box = await this.db.get('box ' + name), held = await this.db.get('held ' + name), stop = box.stops.at(-1);
    return {name, ...(held && {holds: plain(held.state, held.kinds)}), ...(stop && {stopped: stop})};
  }
}
// values are drawn by the watch, which makes them capitals itself; only the signs it has no letters for go
const tidy = s => s.normalize('NFKD').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/[^\n\x20-\x7E\u00B0]/g, '');

// "open the ping pong score" when there is one of that name, "show my sandboxes": 'box PING PONG' and 'box', else null.
export function opens(heard, names) {
  const plainly = s => s.toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
  const said = /^(?:(?:HEY |OK |OKAY )?(?:SHADES|GHOST|GH0ST) )?(?:PLEASE )?(?:OPEN(?: UP)?|PLAY|LAUNCH|SHOW(?: ME)?|BRING UP)(?: (?:THE|MY|A))?(?: SANDBOX(?= .))? (.+?)(?: PLEASE)?$/.exec(plainly(heard ?? ''))?.[1];
  if (!said) return null;
  if (/^SAND ?BOX(ES)?$/.test(said)) return 'box';
  const tight = s => plainly(s).replace(/ /g, '');
  const cut = said.replace(/ (?:SANDBOX|GAME|PAGE|APP|SCREEN)$/, '');
  const name = names.find(n => tight(n) === tight(said)) ?? names.find(n => tight(n) === tight(cut));
  return name ? 'box ' + name : null;
}
