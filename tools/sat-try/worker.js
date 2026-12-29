// A throwaway test (see .github/workflows/sat-try.yml): can Cloudflare fetch the orbit sets from CelesTrak, keep them, and work
// out one watch square's passes by itself? CelesTrak allows one download per update (2 hours), so this asks once, ever.
import {DurableObject} from 'cloudflare:workers';
import * as sat from 'satellite.js';
import {satPasses, parseTle, WINDOW_S} from '../../scripts/watch-sats.mjs';

const URL_ = 'https://celestrak.org/NORAD/elements/gp.php?GROUP=active&FORMAT=tle';
const PART = 1000000;                 // a stored value may not be over 2 MB
const json = (o) => new Response(JSON.stringify(o), {headers: {'Content-Type': 'application/json'}});

export default {
  async fetch(request, env) {
    const p = new URL(request.url).pathname;
    if (!/^\/(ready|fetch|square\/-?\d+_-?\d+)$/.test(p)) return new Response('no', {status: 404});
    return env.SATS.get(env.SATS.idFromName('one')).fetch(request);
  },
};

export class SatTry extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS t (i INTEGER PRIMARY KEY, s TEXT)');
    this.recs = null;
  }
  async fetch(request) {
    const p = new URL(request.url).pathname, sql = this.ctx.storage.sql;
    if (p === '/ready') return json({ready: true});
    if (p === '/fetch') {
      if (await this.ctx.storage.get('asked')) return json({already: true});
      await this.ctx.storage.put('asked', 1);
      const r = await fetch(this.env.FROM ?? URL_, {headers: {'User-Agent': 'liveglobe-watch-tiles'}, signal: AbortSignal.timeout(60000)}).catch((e) => ({status: 0, ok: false, text: async () => String(e)}));
      const text = await r.text(), n = parseTle(text).length;
      if (!r.ok || n < 100) return json({status: r.status, sats: n, says: text.slice(0, 300)});
      for (let i = 0; i * PART < text.length; i++) sql.exec('INSERT OR REPLACE INTO t VALUES (?, ?)', i, text.slice(i * PART, (i + 1) * PART));
      return json({status: r.status, sats: n, bytes: text.length});
    }
    const [la, lo] = p.slice(8).split('_').map(Number), now = Math.round(Date.now() / 1000), kept = Boolean(this.recs);
    this.recs ??= parseTle(sql.exec('SELECT s FROM t ORDER BY i').toArray().map((x) => x.s).join(''));
    const some = nearby(this.recs, la, lo, now), name = `t${la}_${lo}.json`;
    const passes = satPasses(sat, some, now, (x) => x === name).get(name) ?? [];
    return json({inMemory: kept, sats: this.recs.length, tried: some.length, passes: passes.length, first: passes[0]});
  }
}

// only the satellites that can come near the square in the window: where each is halfway through it, once
function nearby(recs, la, lo, now) {
  const R = Math.PI / 180, d = new Date((now + WINDOW_S / 2) * 1000), g = sat.gstime(d), y = (la + 0.5) * R, x = (lo + 0.5) * R;
  const most = (WINDOW_S / 2) * 360 / 5200 + 6;
  return recs.filter((r) => {
    if (Number(r.line2.slice(52, 63)) < 11) return false;
    let p;
    try { p = sat.propagate(sat.twoline2satrec(r.line1, r.line2), d); } catch (e) { return false; }
    if (!p?.position) return false;
    const q = sat.eciToGeodetic(p.position, g);
    return Math.acos(Math.min(1, Math.sin(q.latitude) * Math.sin(y) + Math.cos(q.latitude) * Math.cos(y) * Math.cos(q.longitude - x))) / R < most;
  });
}
