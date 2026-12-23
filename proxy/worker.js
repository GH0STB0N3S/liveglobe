// Cloudflare Worker: forwards aircraft requests to adsb.fi (opendata) and adds CORS headers,
// so the browser can read them. Only the point query is allowed (no open proxy).
// Answers are cached at Cloudflare's edge for 20 s, so many phones share one upstream call.
//
// /watch/t36_-87.json: the Skywatch Radar watch's tile, live. The same file the watch downloads from the data
// branch (built by the same code, scripts/watch-slim.mjs), but made from the feed's answer of a few seconds
// ago instead of a snapshot up to 13 minutes old. The request names only the 1 x 1 degree square, as the
// data branch download does; the feed is asked for the square's centre, so it never sees anything about the
// person. Nothing is logged.
// The watch route asks adsb.lol (ODbL), not adsb.fi: adsb.fi (and airplanes.live) answer Cloudflare Workers
// with 403, checked 2026-12-23 with a browser User-Agent too; adsb.lol answered.
import {feedPlane, oneTile, tileCircle} from '../scripts/watch-slim.mjs';

const UPSTREAM = 'https://opendata.adsb.fi/api';
const WATCH_FEED = 'https://api.adsb.lol/v2';
const WATCH = /^\/watch\/t(-?\d{1,3})_(-?\d{1,3})\.json$/;
const POINT = /^\/v2\/point\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)\/(\d{1,3})$/;
const TTL_SECONDS = 20;

export default {
  async fetch(request, env, ctx) {
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': '*',
    };
    if (request.method === 'OPTIONS') return new Response(null, {headers: cors});
    if (request.method !== 'GET') return new Response('method not allowed', {status: 405, headers: cors});

    const {pathname} = new URL(request.url);
    const w = WATCH.exec(pathname);
    if (w) return watchTile(Number(w[1]), Number(w[2]), cors, ctx);
    const m = POINT.exec(pathname);
    if (!m) return new Response('not found', {status: 404, headers: cors});
    const lat = Number(m[1]);
    const lon = Number(m[2]);
    const radius = Number(m[3]);
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180 || radius < 1 || radius > 250) {
      return new Response('out of range', {status: 400, headers: cors});
    }

    const cache = globalThis.caches?.default;
    const key = new Request(`https://cache.local/v2/point/${lat}/${lon}/${radius}`);
    if (cache) {
      const hit = await cache.match(key);
      if (hit) {
        const headers = new Headers(hit.headers);
        for (const [k, v] of Object.entries(cors)) headers.set(k, v);
        return new Response(hit.body, {status: hit.status, headers});
      }
    }

    // adsb.fi uses lat/lon/dist paths (dist in nautical miles), same JSON as ADS-B Exchange v2.
    const upstream = await fetch(`${UPSTREAM}/v2/lat/${lat}/lon/${lon}/dist/${radius}`, {
      headers: {'User-Agent': 'liveglobe-proxy'},
    });
    const headers = new Headers(cors);
    headers.set('Content-Type', upstream.headers.get('Content-Type') || 'application/json');
    headers.set('Cache-Control', `public, max-age=${TTL_SECONDS}`);
    const body = await upstream.text();
    const response = new Response(body, {status: upstream.status, headers});
    // Only cache successful answers, so a 429 is not stored for 20 s.
    if (cache && upstream.ok) ctx?.waitUntil(cache.put(key, response.clone()));
    return response;
  },
};

// the watch's live tile for the square whose south-west corner is lat, lon (whole degrees)
export async function watchTile(lat, lon, cors, ctx) {
  if (lat < -90 || lat > 89 || lon < -180 || lon > 179) return new Response('out of range', {status: 400, headers: cors});
  const cache = globalThis.caches?.default;
  const key = new Request(`https://cache.local/watch/t${lat}_${lon}`);
  if (cache) {
    const hit = await cache.match(key);
    if (hit) return hit;
  }
  const c = tileCircle(lat, lon);
  let json;
  try {
    const upstream = await fetch(`${WATCH_FEED}/point/${c.lat}/${c.lon}/${c.nm}`, {
      headers: {'User-Agent': 'liveglobe-proxy', Accept: 'application/json'},
    });
    if (!upstream.ok) {
      const why = (await upstream.text().catch(() => '')).slice(0, 120).replace(/\s+/g, ' ');
      return new Response(`feed ${upstream.status} ${why}`, {status: 502, headers: cors});
    }
    json = await upstream.json();
  } catch (e) {
    return new Response('feed unreachable', {status: 502, headers: cors});
  }
  const now = Date.now() / 1000;
  const aircraft = [];
  for (const raw of json?.ac ?? json?.aircraft ?? []) {
    const a = feedPlane(raw);
    if (a) aircraft.push(a);
  }
  const headers = new Headers(cors);
  headers.set('Content-Type', 'application/json');
  headers.set('Cache-Control', `public, max-age=${TTL_SECONDS}`);
  const response = new Response(JSON.stringify(oneTile(lat, lon, now, aircraft)), {status: 200, headers});
  if (cache) ctx?.waitUntil(cache.put(key, response.clone()));
  return response;
}
