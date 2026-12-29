// Keeps the orbits of all satellites and works out, for one 1 x 1 degree square at a time, what passes over it in the next 15
// minutes, in the form of the watch's satellite tiles (scripts/watch-sats.mjs): {n: seconds, s: [...]}. Space junk is a list of its
// own (junk true): there the name is what it is and its catalog number, since hundreds share one, the model is DEBRIS or STAGE, and
// a tenth field says what it came from.
// The orbits come from SatChecker (IAU CPS, whose source is Space-Track): one download when somebody asks and ours are older than
// REFRESH_S, so at most four a day and none while nobody looks. When it is down, ours are used for up to TOO_OLD_S.
import {satPasses, parseTle, WINDOW_S} from '../../scripts/watch-sats.mjs';

export const FROM = 'https://satchecker.cps.iau.org/tools/tles-at-epoch/?format=txt';
export const REFRESH_S = 6 * 3600;
export const AGAIN_S = 1800;          // after a download that failed
export const TOO_OLD_S = 5 * 86400;   // an orbit so old puts a low satellite in the wrong place
export const SLOT_S = 300;            // every square is worked out from the same 5-minute mark, once
const PART = 1000000;                 // letters to a stored piece: one may not be over 2 MB
const R = Math.PI / 180;

export const DEBRIS = 21, STAGE = 22;  // after the last of scripts/watch-models.mjs

// 0 a satellite, 1 junk (debris or a rocket stage), -1 neither: slower than 11 turns a day, so over 2,000 km
export const kind = (r) => !(Number(r.line2.slice(52, 63)) >= 11) ? -1 : /\b(DEB|DEBRIS|AKM|PKM|COOLANT)\b|R\/B/.test(r.name) ? 1 : 0;

// how the watch shows a piece of junk
export function junkName(r) {
  const stage = /R\/B|\b(AKM|PKM)\b/.test(r.name) && !/\bDEB/.test(r.name), number = r.line1.slice(2, 7).trim().replace(/^0+/, '');
  const from = r.name.replace(/\b(DEB|DEBRIS|AKM|PKM|COOLANT)\b|R\/B|[*()]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 16);
  return {name: (stage ? 'RKT ' : 'DEB ') + number, model: stage ? STAGE : DEBRIS, from: from || 'UNKNOWN'};
}

export class Keeper {
  constructor({sat, from, load, save, later}) {
    Object.assign(this, {sat, from: from ?? FROM, load, save, later, sets: null, at: 0, triedAt: 0, running: null, slot: 0, over: [null, null], done: new Map()});
  }

  async square(la, lo, now, junk = false) {
    if (!this.sets) this.read();
    if (now - this.at > REFRESH_S && now - this.triedAt > AGAIN_S) this.running ??= this.refresh(now).finally(() => { this.running = null; });
    if (this.running) { if (now - this.at > TOO_OLD_S) await this.running; else this.later(this.running); }
    if (now - this.at > TOO_OLD_S) return {status: 503, body: {why: 'no orbits'}};
    const slot = Math.floor(now / SLOT_S) * SLOT_S, key = la + '_' + lo + '_' + junk;
    if (slot !== this.slot) { this.slot = slot; this.over = [null, null]; this.done.clear(); }
    if (!this.done.has(key)) this.done.set(key, {n: slot, s: this.passes(la, lo, slot, junk ? 1 : 0)});
    return {status: 200, body: this.done.get(key)};
  }

  passes(la, lo, slot, k) {
    this.over[k] ??= places(this.sat, this.sets[k], slot + WINDOW_S / 2);
    const y = (la + 0.5) * R, x = (lo + 0.5) * R, name = `t${la}_${lo}.json`;
    // how far a low satellite gets in half the window, and what the square reaches
    const least = Math.cos((WINDOW_S / 2 * 360 / 5200 + 6) * R);
    const near = this.over[k].filter((p) => Math.sin(p.y) * Math.sin(y) + Math.cos(p.y) * Math.cos(y) * Math.cos(p.x - x) > least);
    const all = (sets) => satPasses(this.sat, sets, slot, (t) => t === name).get(name) ?? [];
    if (k === 0) return all(near.map((p) => p.set));
    const what = new Map(near.map((p) => { const j = junkName(p.set); return [j.name, {...j, line1: p.set.line1, line2: p.set.line2}]; }));
    return all([...what.values()]).map((p) => { const j = what.get(p[0]); return [p[0], j.model, ...p.slice(2), j.from]; });
  }

  read() {
    const parts = this.load();
    this.at = Number(parts[0] ?? 0);
    this.sets = sorted(parseTle(parts.slice(1).join('')));
  }

  async refresh(now) {
    this.triedAt = now;
    try {
      const r = await fetch(this.from, {headers: {'User-Agent': 'gh0st-air'}, signal: AbortSignal.timeout(60000)});
      if (!r.ok) throw new Error('status ' + r.status);
      const sets = sorted(parseTle(await r.text()));
      if (sets[0].length < 5000) throw new Error('only ' + sets[0].length + ' satellites');
      const text = sets.flat().map((s) => `${s.name}\n${s.line1}\n${s.line2}\n`).join(''), parts = [String(Math.round(now))];
      for (let i = 0; i < text.length; i += PART) parts.push(text.slice(i, i + PART));
      this.save(parts);
      Object.assign(this, {sets, at: now, over: [null, null]});
      this.done.clear();
      console.log(`orbits: ${sets[0].length} satellites, ${sets[1].length} pieces of junk`);
    } catch (e) {
      console.log('orbits not refreshed: ' + e.message);
    }
  }
}

function sorted(all) {
  const out = [[], []];
  for (const set of all) out[kind(set)]?.push(set);
  return out;
}

// where every one of them is at one moment, to leave out those that cannot come near a square
function places(sat, sets, at) {
  const d = new Date(at * 1000), g = sat.gstime(d), out = [];
  for (const set of sets) {
    let p;
    try { p = sat.propagate(sat.twoline2satrec(set.line1, set.line2), d); } catch (e) { continue; }
    if (!p?.position) continue;
    const q = sat.eciToGeodetic(p.position, g);
    if (Number.isFinite(q.latitude)) out.push({set, y: q.latitude, x: q.longitude});
  }
  return out;
}
