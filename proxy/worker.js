// Cloudflare Worker: forwards aircraft requests to adsb.fi (opendata) and adds CORS headers,
// so the browser can read them. Only the point query is allowed (no open proxy).
// Answers are cached at Cloudflare's edge for 20 s, so many phones share one upstream call.
const UPSTREAM = 'https://opendata.adsb.fi/api';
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
