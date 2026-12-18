// All active satellites, from CelesTrak's orbit element sets (TLEs), placed with the satellite.js orbit maths.
// Orbit sets are downloaded at most every 6 hours; positions are worked out again every 30 seconds.
import {parseTle} from '../sat-math.js?v=89';
import {logDownload} from '../download-log.js?v=88';

const TLE_URL = 'https://celestrak.org/NORAD/elements/gp.php?GROUP=active&FORMAT=tle';
const SAT_LIB = 'https://cdn.jsdelivr.net/npm/satellite.js@7.2.0/+esm';
const EARTH_RADIUS_KM = 6371;
const TLE_MAX_AGE_MS = 6 * 60 * 60 * 1000;

let lib = null;
let records = null; // [{name, norad, line1, line2, satrec}]
let loadedAt = 0;
let loading = null;
let backoffUntil = 0; // after a refused or failed download, no new download until this time
const BACKOFF_MS = 30 * 60 * 1000;
const CACHE_KEY = 'lg_tle_cache'; // the last download, kept on the phone so a refused download does not empty the globe
const SOURCE = 'CelesTrak satellites';

async function getLib() {
  if (!lib) lib = await import(SAT_LIB);
  return lib;
}

function readCache() {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
  } catch (e) {
    return null;
  }
}

function writeCache(at, text) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({at, text}));
  } catch (e) {
    // Too large to store: the in-memory copy still works for this session.
  }
}

async function build(text) {
  const sat = await getLib();
  const built = [];
  for (const r of parseTle(text)) {
    try {
      built.push({...r, satrec: sat.twoline2satrec(r.line1, r.line2)});
    } catch (e) {
      // A set the maths cannot read is left out; the rest still show.
    }
  }
  return built;
}

// Uses the saved copy while it is under 6 hours old. Otherwise downloads again, and if that is refused,
// keeps using the saved copy and records the refusal in the download log (Settings).
export async function loadRecords(signal) {
  if (records && Date.now() - loadedAt < TLE_MAX_AGE_MS) return records;
  if (loading) return loading;
  if (Date.now() < backoffUntil) {
    if (records) return records;
    throw new Error(`CelesTrak refused; next try after ${new Date(backoffUntil).toLocaleTimeString()}`);
  }
  loading = (async () => {
    const cached = readCache();
    if (!records && cached) {
      records = await build(cached.text);
      loadedAt = cached.at;
    }
    if (records && Date.now() - loadedAt < TLE_MAX_AGE_MS) return records;
    try {
      const res = await fetch(TLE_URL, {signal});
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status}`);
        err.status = res.status;
        throw err;
      }
      const text = await res.text();
      records = await build(text);
      loadedAt = Date.now();
      writeCache(loadedAt, text);
      logDownload({source: SOURCE, ok: true, status: res.status, detail: `${records.length} satellites`});
      return records;
    } catch (err) {
      backoffUntil = Date.now() + BACKOFF_MS;
      logDownload({source: SOURCE, ok: false, status: err.status ?? null, detail: `${err.message}; next try in 30 min`});
      if (records) return records;
      throw err;
    }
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
