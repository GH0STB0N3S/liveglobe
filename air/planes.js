// The planes round a watch, asked for only while somebody looks at the radar (nothing sweeps the country here).
//
// GET /planes/181_-434.json: the planes within RADIUS_KM of a point on a grid of a fifth of a degree (36.2, -86.8), in the
// short form of the watch tiles (scripts/watch-slim.mjs): {n: seconds, a: [...]}. The watch rounds its place to that grid
// itself, so neither this server nor the feed learns more than a box of about 14 by 11 miles. Nothing is logged here.
// Everyone in one box shares one answer for FRESH_S; when the feed is down or over its limit, the last one is given for up to
// KEPT_S, with its own time in it, so that the watch moves the planes on and says how old they are.
//
// GET /sats/36_-87.json: the satellites over a 1 x 1 degree square in the next 15 minutes, from the keeper in sats/.
// GET /junk/36_-87.json: the same for debris and rocket stages.
//
// Data: FlyItalyADSB (CC BY-SA 4.0), whose rules allow apps that are sold. The key is the secret FLYITALYADSB_KEY.
import {feedPlane, slimPlane} from '../scripts/watch-slim.mjs';

const FEED = 'https://api.flyitalyadsb.com/v2';
const ASK = /^\/planes\/(-?\d{1,3})_(-?\d{1,3})\.json$/;
const SATS = /^\/(sats|junk)\/(-?\d{1,2})_(-?\d{1,3})\.json$/;
export const GRID = 5;               // steps to a degree
export const RADIUS_KM = 92;         // kilometres, as this feed counts: the 40 nm the watch keeps and 8.5 to a corner of the box
export const FRESH_S = 50;           // the watch asks once a minute
export const KEPT_S = 300;
const OLD_S = 60;                    // a plane not heard for so long is left out
export const wait = {ms: 700};       // before the second try

export default {
  async fetch(request, env, ctx) {
    // as JSON: the watch calls a plain text answer a broken one and hides its number
    const say = (why, status) => new Response(JSON.stringify({why}), {status, headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-store'}});
    const {pathname} = new URL(request.url), m = ASK.exec(pathname), q = SATS.exec(pathname);
    if (!m && !q) return say('not found', 404);
    if (request.method !== 'GET') return say('method not allowed', 405);
    if (q) {
      const la = Number(q[2]), lo = Number(q[3]);
      if (la < -90 || la > 89 || lo < -180 || lo > 179) return say('out of range', 400);
      try {
        const r = await env.SATS.get(env.SATS.idFromName('all')).fetch(`https://keeper/${q[1]}/${la}_${lo}`);
        return new Response(r.body, {status: r.status, headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-store'}});
      } catch (e) {
        console.log('keeper: ' + e.message);
        return say('satellites out of order', 503);
      }
    }
    const y = Number(m[1]), x = Number(m[2]);
    if (Math.abs(y) > 90 * GRID || Math.abs(x) > 180 * GRID) return say('out of range', 400);

    const cache = globalThis.caches?.default, now = Date.now() / 1000;
    const key = new Request(`https://cache.local/planes/${y}_${x}`);
    const kept = cache ? await cache.match(key).then((r) => r?.json()).catch(() => null) : null;
    if (kept && now - kept.n < FRESH_S) return give(kept, 'shared');

    const got = await ask(y / GRID, x / GRID, env);
    if (got.tile) {
      const store = new Response(JSON.stringify(got.tile), {headers: {'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${KEPT_S}`}});
      if (cache) ctx.waitUntil(cache.put(key, store));
      return give(got.tile, 'new');
    }
    if (kept && now - kept.n < KEPT_S) return give(kept, 'kept');
    return say(got.why, got.why === 'busy' ? 429 : 503);
  },
};

function give(tile, how) {
  return new Response(JSON.stringify(tile), {headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Planes': how}});
}

// the feed's answer as a tile, or why there is none. Its server is out for a moment now and then (503), so that is asked again
// once; a 429 means the limit is reached, and asking again would only make it worse
async function ask(lat, lon, env) {
  if (!env.FLYITALYADSB_KEY) return {why: 'no key'};
  for (let left = 1; ; left--) {
    let status = 0;
    try {
      const r = await fetch(`${env.FEED ?? FEED}/lat/${lat}/lon/${lon}/dist/${RADIUS_KM}`, {
        headers: {'X-Api-Key': env.FLYITALYADSB_KEY, Accept: 'application/json', 'User-Agent': 'gh0st-air'},
        signal: AbortSignal.timeout(8000),
      });
      status = r.status;
      if (r.ok) return {tile: tile(await r.json())};
    } catch (e) {
      status = 0;                  // no answer, or not JSON
    }
    if (status === 429) return {why: 'busy'};
    if (left === 0 || (status >= 400 && status < 500)) return {why: 'feed ' + status};
    await new Promise((done) => setTimeout(done, wait.ms));
  }
}

export function tile(json) {
  if (!Array.isArray(json?.ac)) throw new Error('no planes in the answer');
  const a = [];
  for (const raw of json.ac) {
    const p = (raw.seen_pos ?? 0) < OLD_S ? feedPlane(raw) : null;
    if (p) a.push(slimPlane(p));
  }
  return {n: Math.round(json.now > 1e11 ? json.now / 1000 : json.now ?? Date.now() / 1000), a};
}
