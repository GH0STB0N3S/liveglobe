// Runs in GitHub Actions every 5 minutes (see .github/workflows/aircraft-states.yml).
// For each coverage circle in states.json it asks the public feed once (1.2 s apart),
// merges the answers per state, and writes one JSON file per state into OUT_DIR.
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {tiles} from './watch-slim.mjs';

const FEED = 'https://opendata.adsb.fi/api/v2';
const GAP_MS = 1200;
const OUT_DIR = process.argv[2] ?? 'out';

const table = JSON.parse(await readFile('states.json', 'utf8'));
await mkdir(OUT_DIR, {recursive: true});

const now = Date.now() / 1000;
let answered = 0;
let failed = 0;
const everyPlane = new Map();   // for the watch tiles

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
      answered += 1;
      for (const a of json.aircraft ?? []) {
        if (!Number.isFinite(a.lat) || !Number.isFinite(a.lon) || !a.hex) continue;
        byHex.set(a.hex, {
          hex: a.hex,
          flight: a.flight ?? '',
          t: a.t ?? '',
          lat: a.lat,
          lon: a.lon,
          alt_baro: a.alt_baro ?? null,
          gs: a.gs ?? null,
          track: a.track ?? null,
          ...((a.dbFlags & 1) ? {mil: 1} : {}),
        });
      }
    } catch (err) {
      failed += 1;
      console.error(`${state.abbr} circle ${c.lat},${c.lon} ${c.nm} nm: ${err.message}`);
    }
  }
  const aircraft = [...byHex.values()];
  await writeFile(`${OUT_DIR}/${state.abbr}.json`, JSON.stringify({now, aircraft}));
  for (const a of aircraft) everyPlane.set(a.hex, a);
}

// small 1 x 1 degree tiles for the Skywatch Radar watch app
for (const [name, tile] of tiles(now, everyPlane.values())) {
  await writeFile(`${OUT_DIR}/${name}`, JSON.stringify(tile));
}

console.log(`answered ${answered}, failed ${failed}`);
// If nothing answered, fail so the old files are not replaced with empty ones.
if (answered === 0) process.exit(1);
