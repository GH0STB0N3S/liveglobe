// All active satellites, from CelesTrak's orbit element sets (TLEs), placed with the satellite.js orbit maths.
// Orbit sets are downloaded at most every 6 hours; positions are worked out again every 30 seconds.
import {parseTle} from '../sat-math.js?v=89';

const TLE_URL = 'https://celestrak.org/NORAD/elements/gp.php?GROUP=active&FORMAT=tle';
const SAT_LIB = 'https://cdn.jsdelivr.net/npm/satellite.js@7.2.0/+esm';
const EARTH_RADIUS_KM = 6371;
const TLE_MAX_AGE_MS = 6 * 60 * 60 * 1000;

let lib = null;
let records = null; // [{name, norad, line1, line2, satrec}]
let loadedAt = 0;
let loading = null;

async function getLib() {
  if (!lib) lib = await import(SAT_LIB);
  return lib;
}

// Downloads (or reuses) the orbit sets. Shared by the globe layer and the satellite radar.
export async function loadRecords(signal) {
  if (records && Date.now() - loadedAt < TLE_MAX_AGE_MS) return records;
  if (loading) return loading;
  loading = (async () => {
    const sat = await getLib();
    const res = await fetch(TLE_URL, {signal});
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const parsed = parseTle(await res.text());
    const built = [];
    for (const r of parsed) {
      try {
        built.push({...r, satrec: sat.twoline2satrec(r.line1, r.line2)});
      } catch (e) {
        // A set the maths cannot read is left out; the rest still show.
      }
    }
    records = built;
    loadedAt = Date.now();
    return records;
  })();
  try {
    return await loading;
  } finally {
    loading = null;
  }
}

// Where every satellite is at the given time: sub-satellite point and height, as plain numbers.
export async function positionsAt(recs, date = new Date()) {
  const sat = await getLib();
  const gmst = sat.gstime(date);
  const out = [];
  for (const r of recs) {
    let pv;
    try {
      pv = sat.propagate(r.satrec, date);
    } catch (e) {
      continue;
    }
    if (!pv || !pv.position) continue; // decayed or not computable
    const geo = sat.eciToGeodetic(pv.position, gmst);
    const lat = sat.degreesLat(geo.latitude);
    const lng = sat.degreesLong(geo.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    out.push({
      lat,
      lng,
      altKm: geo.height,
      alt: geo.height / EARTH_RADIUS_KM,
      name: r.name,
      norad: r.norad,
      kind: 'sat',
      r: 0.25,
      color: '#9fd6ff',
      label: r.name,
      epoch: date.getTime(),
    });
  }
  return out;
}

export const satellites = {
  id: 'satellites',
  startsOff: true,
  label: 'Satellites (all active, CelesTrak)',
  every: 30_000,
  inputs: [],
  url: () => TLE_URL,
  // Not used: the orbit sets are not JSON, so the runner calls loadLayerData instead.
  parse() {
    return {points: [], polygons: []};
  },
};

export async function loadLayerData(signal) {
  const recs = await loadRecords(signal);
  const points = await positionsAt(recs, new Date());
  return {points, polygons: [], summary: `${points.length} satellites`};
}
