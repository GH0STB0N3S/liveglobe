// How well the watch app keeps up, so that it can be tuned on real numbers: which version, how much memory, and per screen how
// many pictures there were and how long they took. Only that: no place, no health, no words. Anything else is refused.
//   POST /speed  (watch key) {"v": "4.9", "m": memory in K, "r": [[screen, pictures, ms between them, the longest, ms to draw, the longest], ...]}
//   GET  /speed  (watch key) all that was sent in the last 7 days, oldest first
import {json} from './text.js';

export const KEEP_MS = 7 * 86400000, MOST = 200, ROWS = 40;
const whole = n => Number.isInteger(n) && n >= 0 && n < 1e9;
const row = r => Array.isArray(r) && r.length === 6 && typeof r[0] === 'string' && /^[A-Z0-9]{1,6}$/.test(r[0]) && r.slice(1).every(whole);

export class Speed {
  constructor(db, now) { this.db = db; this.now = now; }
  async kept() { return ((await this.db.get('speed')) ?? []).filter(e => this.now() - e.at < KEEP_MS); }
  async list() { return json(await this.kept()); }
  async add(request) {
    const text = await request.text();
    if (text.length > 4000) return json({error: 'too long'}, 413);
    let b;
    try { b = JSON.parse(text); } catch { return json({error: 'not JSON'}, 400); }
    if (!b || typeof b.v !== 'string' || !/^\d{1,2}\.\d{1,2}$/.test(b.v) || !whole(b.m) || !Array.isArray(b.r) || b.r.length > ROWS || !b.r.every(row)) return json({error: 'only version, memory and rows of numbers'}, 400);
    await this.db.put('speed', [...await this.kept(), {at: this.now(), v: b.v, m: b.m, r: b.r}].slice(-MOST));
    return json({ok: true});
  }
}
