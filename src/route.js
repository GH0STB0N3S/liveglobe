// Flight routes by callsign, from adsbdb (no key). ADS-B does not carry origin or destination,
// so each callsign is looked up once and cached. null means "not in the database".
import {fetchJSON} from './feed.js?v=41';

const cache = new Map(); // callsign -> {origin, destination} | null

function airport(a) {
  if (!a || !Number.isFinite(a.latitude) || !Number.isFinite(a.longitude)) return null;
  return {lat: a.latitude, lng: a.longitude, icao: a.icao_code ?? '', name: a.name ?? ''};
}

// The cached answer: undefined = not looked up yet, null = not known, otherwise the route.
export function knownRoute(callsign) {
  return cache.get((callsign ?? '').trim());
}

export async function lookupRoute(callsign) {
  const cs = (callsign ?? '').trim();
  if (!cs) return null;
  if (cache.has(cs)) return cache.get(cs);
  try {
    const json = await fetchJSON(`https://api.adsbdb.com/v0/callsign/${encodeURIComponent(cs)}`);
    const fr = json.response?.flightroute;
    const origin = airport(fr?.origin);
    const destination = airport(fr?.destination);
    const route = origin && destination ? {origin, destination} : null;
    cache.set(cs, route);
    return route;
  } catch (err) {
    if (err.message === 'HTTP 404') {
      cache.set(cs, null);
      return null;
    }
    throw err; // rate limit or network: leave uncached so it is tried again
  }
}

const RAD = Math.PI / 180;
function toVec(lat, lng) {
  const p = lat * RAD;
  const l = lng * RAD;
  return [Math.cos(p) * Math.cos(l), Math.cos(p) * Math.sin(l), Math.sin(p)];
}

// Points along the great-circle path from a to b, as [lat, lng] pairs.
export function greatCircle(a, b, steps = 48) {
  const A = toVec(a.lat, a.lng);
  const B = toVec(b.lat, b.lng);
  const dot = Math.min(1, Math.max(-1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2]));
  const w = Math.acos(dot);
  if (w < 1e-6) return [[a.lat, a.lng], [b.lat, b.lng]];
  const out = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const s1 = Math.sin((1 - t) * w) / Math.sin(w);
    const s2 = Math.sin(t * w) / Math.sin(w);
    const x = A[0] * s1 + B[0] * s2;
    const y = A[1] * s1 + B[1] * s2;
    const z = A[2] * s1 + B[2] * s2;
    out.push([Math.asin(z) / RAD, Math.atan2(y, x) / RAD]);
  }
  return out;
}
