// Aircraft within a radius of a center point, from the adsb.lol community feed.
// Personal, non-commercial use. No API key is needed today; the terms may change.
import {clamp, toNumber} from '../util.js?v=72';

const API = 'https://api.adsb.lol/v2';
const FEET_TO_EARTH_RADII = 0.3048 / 6_371_000;
const KNOT_TO_KM_PER_S = 1.852 / 3600;
const EARTH_KM = 6371;
const MAX_DEAD_RECKON_MS = 360_000; // stop guessing once the last fix is this old (snapshots arrive every 5 min)
const RAD = Math.PI / 180;

// Moves a plane along its last reported track and ground speed, from its last fix.
// Only a guess between polls: the next poll replaces it with the real position.
export function projectPlane(p, now = Date.now()) {
  const kt = p.info?.speedKt;
  if (!Number.isFinite(kt) || kt <= 0 || !Number.isFinite(p.track)) return p;
  const age = Math.min(now - p.fixAt, MAX_DEAD_RECKON_MS) / 1000;
  if (age <= 0) return p;
  const d = (kt * KNOT_TO_KM_PER_S * age) / EARTH_KM; // angular distance
  const brg = p.track * RAD;
  const lat1 = p.lat * RAD;
  const lon1 = p.lng * RAD;
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(brg));
  const lon2 = lon1 + Math.atan2(Math.sin(brg) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return {...p, lat: lat2 / RAD, lng: ((lon2 / RAD + 540) % 360) - 180};
}

// Where a plane will be after `minutes` on its current track and speed.
// Used for the short track line drawn from each aircraft.
export function trackVector(p, minutes = 5) {
  const kt = p.info?.speedKt;
  if (!Number.isFinite(kt) || kt <= 0 || !Number.isFinite(p.track)) return null;
  const d = (kt * KNOT_TO_KM_PER_S * minutes * 60) / EARTH_KM;
  const brg = p.track * RAD;
  const lat1 = p.lat * RAD;
  const lon1 = p.lng * RAD;
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(brg));
  const lon2 = lon1 + Math.atan2(Math.sin(brg) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return {startLat: p.lat, startLng: p.lng, endLat: lat2 / RAD, endLng: ((lon2 / RAD + 540) % 360) - 180};
}

// Height zones used to pick the planes shown from far away.
export function zoneOf(feet) {
  if (feet >= 30000) return 'high';
  if (feet >= 10000) return 'mid';
  return 'low';
}

// The planes worth showing from far away: up to `total`, a quota per height zone (4 high, 3 mid, 3 low).
// Score = altitude, speed, plus a bonus for an aircraft type that is rare in this scan.
// Ground traffic is left out. Fills any gap from the other zones so the list still reaches `total`.
export function pickInteresting(points, total = 10) {
  const air = points.filter((p) => p.kind === 'plane' && p.info && p.info.altitudeFt > 0);
  const typeCount = new Map();
  for (const p of air) typeCount.set(p.info.type, (typeCount.get(p.info.type) ?? 0) + 1);
  const scored = air
    .map((p) => {
      const i = p.info;
      const rare = i.type && typeCount.get(i.type) <= 2 ? 2 : 0;
      return {p, score: i.altitudeFt / 10000 + (i.speedKt ?? 0) / 200 + rare, zone: zoneOf(i.altitudeFt)};
    })
    .sort((a, b) => b.score - a.score);
  const quota = {high: 4, mid: 3, low: 3};
  const picked = [];
  for (const z of ['high', 'mid', 'low']) {
    for (const s of scored.filter((x) => x.zone === z).slice(0, quota[z])) picked.push(s);
  }
  for (const s of scored) {
    if (picked.length >= total) break;
    if (!picked.includes(s)) picked.push(s);
  }
  return picked.slice(0, total).map((s) => s.p);
}

export const planes = {
  id: 'planes',
  label: 'Aircraft (ADS-B)',
  // One request per scan: the phone asks for planes near the user's position once, when they tap LOCATE.
  // It never polls, so the user's position is sent only on that tap.
  once: true,
  every: 0,
  inputs: [
    {key: 'lat', label: 'lat', min: -90, max: 90, step: 0.0001, value: ''},
    {key: 'lon', label: 'lon', min: -180, max: 180, step: 0.0001, value: ''},
    {key: 'radiusNm', label: 'radius nm', min: 1, max: 50, step: 1, value: 22}, // 22 nm is about 25 miles
  ],

  url(params) {
    const lat = Number(params.lat);
    const lon = Number(params.lon);
    if (params.lat === '' || params.lon === '' || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      throw new Error('tap LOCATE to scan overhead');
    }
    const radiusNm = clamp(toNumber(params.radiusNm, 22), 1, 50);
    return `${API}/lat/${clamp(lat, -90, 90)}/lon/${clamp(lon, -180, 180)}/dist/${radiusNm}`;
  },

  parse(json) {
    const points = [];
    // adsb.fi returns `aircraft`; the older feed returned `ac`.
    for (const ac of json.aircraft ?? json.ac ?? []) {
      if (!Number.isFinite(ac.lat) || !Number.isFinite(ac.lon)) continue;
      const feet = typeof ac.alt_baro === 'number' ? ac.alt_baro : 0;
      points.push({
        lat: ac.lat,
        lng: ac.lon,
        // Scaled up so aircraft read as points at globe scale.
        alt: Math.max(0.002, feet * FEET_TO_EARTH_RADII * 3),
        r: 0.12,
        color: '#bdbdbd',
        kind: 'plane',
        fixAt: Date.now(),
        track: typeof ac.track === 'number' ? ac.track : 0,
        info: {
          callsign: ac.flight?.trim() || '',
          hex: ac.hex || '',
          type: ac.t || '',
          registration: ac.r || '',
          altitudeFt: feet,
          speedKt: typeof ac.gs === 'number' ? Math.round(ac.gs) : null,
          track: typeof ac.track === 'number' ? Math.round(ac.track) : null,
        },
        label: `${ac.flight?.trim() || ac.hex || '?'} ${feet} ft`,
      });
    }
    return {points, polygons: []};
  },
};
