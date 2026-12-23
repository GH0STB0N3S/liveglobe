// Runs in GitHub Actions every 5 minutes (see .github/workflows/aircraft-states.yml).
// For each coverage circle in states.json it asks the public feed once (1.2 s apart),
// merges the answers per state, and writes one JSON file per state into OUT_DIR. Every plane is moved to the time
// the last answer arrived, and that is the files' time stamp (see snapshot-time.mjs).
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {tiles, addFirst} from './watch-slim.mjs';
import {satPasses, parseTle} from './watch-sats.mjs';
import {alignStates} from './snapshot-time.mjs';

const FEED = 'https://opendata.adsb.fi/api/v2';
const GAP_MS = 1200;
const OUT_DIR = process.argv[2] ?? 'out';

const table = JSON.parse(await readFile('states.json', 'utf8'));
await mkdir(OUT_DIR, {recursive: true});

const now = Date.now() / 1000;
let answered = 0;
let failed = 0;
const everyPlane = new Map();   // for the watch tiles
const arrived = new Map();      // aircraft object -> the time its answer arrived (seconds)
const results = [];
let lastAt = now;                // when the last answer arrived

for (const state of table.states) {
  const byHex = new Map();
  for (const c of state.circles) {
    await new Promise((r) => setTimeout(r, GAP_MS));
    try {
      const res = await fetch(`${FEED}/lat/${c.lat}/lon/${c.lon}/dist/${c.nm}`, {
        headers: {'User-Agent': 'liveglobe-feed', Accept: 'application/json'},
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const at = Date.now() / 1000;
      if (at > lastAt) lastAt = at;
      answered += 1;
      for (const a of json.aircraft ?? []) {
        if (!Number.isFinite(a.lat) || !Number.isFinite(a.lon) || !a.hex) continue;
        const slim = {
          hex: a.hex,
          flight: a.flight ?? '',
          t: a.t ?? '',
          lat: a.lat,
          lon: a.lon,
          alt_baro: a.alt_baro ?? null,
          gs: a.gs ?? null,
          track: a.track ?? null,
          ...((a.dbFlags & 1) ? {mil: 1} : {}),
        };
        arrived.set(slim, at);
        byHex.set(a.hex, slim);
      }
    } catch (err) {
      failed += 1;
      console.error(`${state.abbr} circle ${c.lat},${c.lon} ${c.nm} nm: ${err.message}`);
    }
  }
  results.push({state, aircraft: [...byHex.values()]});
}

// the snapshot's time: when the last answer arrived; every plane is moved to it from its own answer's time
const stamp = lastAt;
for (const {state, aircraft} of alignStates(results, arrived, stamp)) {
  await writeFile(`${OUT_DIR}/${state.abbr}.json`, JSON.stringify({now: stamp, aircraft}));
  addFirst(everyPlane, aircraft);   // the copy LiveGlobe shows (first state in states.json order)
}

// small 1 x 1 degree tiles for the Skywatch Radar watch app
// Satellites go in their own tiles (s36_-87.json, same squares), downloaded only in the radar's satellite mode,
// so the plane tiles stay as small as before.
const planeTiles = tiles(stamp, everyPlane.values());
for (const [name, tile] of planeTiles) {
  await writeFile(`${OUT_DIR}/${name}`, JSON.stringify(tile));
}
try {
  const passes = await satTiles(planeTiles);
  for (const [name, s] of passes) {
    await writeFile(`${OUT_DIR}/s${name.slice(1)}`, JSON.stringify({n: Math.round(now), s}));
  }
} catch (e) {
  console.log(`satellites skipped: ${e.message}`);
}

// Orbit sets (TLEs) from CelesTrak, downloaded at most every 6 hours: the last copy rides along on the
// data branch as sats-tle.json and the workflow hands it back as argv[3].
async function satTiles(planeTiles) {
  const TLE_URL = 'https://celestrak.org/NORAD/elements/gp.php?GROUP=active&FORMAT=tle';
  let cache = null;
  try { cache = JSON.parse(await readFile(process.argv[3] ?? '', 'utf8')); } catch (e) { cache = null; }
  if (!cache || !cache.text || now - cache.at > 6 * 3600) {
    try {
      const r = await fetch(TLE_URL, {headers: {'User-Agent': 'liveglobe-watch-tiles'}});
      if (!r.ok) throw new Error(`CelesTrak ${r.status}`);
      const text = await r.text();
      if (parseTle(text).length < 100) throw new Error('CelesTrak answer too short');
      cache = {at: Math.round(now), text};
    } catch (e) {
      console.log(`TLE download failed (${e.message}), ${cache ? 'using the old copy' : 'no copy'}`);
      if (!cache) throw e;
    }
  }
  await writeFile(`${OUT_DIR}/sats-tle.json`, JSON.stringify(cache));
  const sat = await import('satellite.js');
  // squares that get satellites: every square with planes, plus the lower 48 states
  const wanted = (name) => {
    if (planeTiles.has(name)) return true;
    const m = /^t(-?\d+)_(-?\d+)\.json$/.exec(name);
    return m && +m[1] >= 24 && +m[1] <= 49 && +m[2] >= -125 && +m[2] <= -67;
  };
  const t0 = Date.now();
  const out = satPasses(sat, parseTle(cache.text), Math.round(now), wanted);
  console.log(`satellite passes for ${out.size} tiles in ${Date.now() - t0} ms`);
  return out;
}

console.log(`answered ${answered}, failed ${failed}`);
// If nothing answered, fail so the old files are not replaced with empty ones.
if (answered === 0) process.exit(1);
