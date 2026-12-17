// Cloudflare Worker: forwards aircraft requests to adsb.lol and adds CORS headers,
// so the browser can read them. Only the point query is allowed (no open proxy).
const UPSTREAM = 'https://api.adsb.lol';
const POINT = /^\/v2\/point\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)\/(\d{1,3})$/;

export default {
  async fetch(request) {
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

    const upstream = await fetch(`${UPSTREAM}/v2/point/${lat}/${lon}/${radius}`, {
      headers: {'User-Agent': 'liveglobe-proxy'},
    });
    const headers = new Headers(cors);
    headers.set('Content-Type', upstream.headers.get('Content-Type') || 'application/json');
    headers.set('Cache-Control', 'no-store');
    return new Response(upstream.body, {status: upstream.status, headers});
  },
};
