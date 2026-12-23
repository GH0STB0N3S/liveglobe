// Runs in GitHub Actions every 5 minutes (see .github/workflows/aircraft-states.yml).
// It asks the public feed once per sweep circle (scripts/data/sweep-circles.json: the fewest 250 nm circles that
// cover every state's coverage circle in states.json), 1.2 s apart, then sorts the planes into each state by
// distance and writes one JSON file per state into OUT_DIR. If states.json has changed since the sweep was made,
// it asks each state circle instead, as before. Every plane is moved to the time the last answer arrived, and that
// is the files' time stamp (see snapshot-time.mjs).
// The watch tiles are written twice: at the top (as before) and in m/<slot>/, slot being the run's 5-minute mark
// (Unix seconds, a multiple of 300). A folder name is new every run, so GitHub's file server (which keeps a file
// 5 minutes) serves it fresh; the watch works the name out from its clock. The folder also holds an empty tile for
// every square in coverage, so a missing file there means "not published yet", not "no planes".
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {tiles, addFirst, feedPlane, tileName} from './watch-slim.mjs';
import {satPasses, parseTle} from './watch-sats.mjs';
import {alignStates} from './snapshot-time.mjs';
import {nmBetween, sweepFor} from './sweep-circles.mjs';

const FEED = 'https://opendata.adsb.fi/api/v2';
const GAP_MS = 1200;
const SLOT_S = 300;
const OUT_DIR = process.argv[2] ?? 'out';

const tableText = await readFile('states.json', 'utf8');
const table = JSON.parse(tableText);
await mkdir(OUT_DIR, {recursive: true});

const now = Date.now() / 1000;
const slot = Math.floor(now / SLOT_S) * SLOT_S;
let answered = 0;
let failed = 0;
const everyPlane = new Map();   // for the watch tiles
const arrived = new Map();      // aircraft object -> the time its answer arrived (seconds)
let lastAt = now;                // when the last answer arrived

const sweepFile = process.env.LG_SWEEP_FILE ?? new URL('./data/sweep-circles.json', import.meta.url);
let saved = null;
try { saved = JSON.parse(await readFile(sweepFile, 'utf8')); } catch (e) { saved = null; }
const {circles: sweep, fresh} = sweepFor(table, saved, createHash('sha256').update(tableText).digest('hex'));
if (!fresh) console.log('states.json changed since the sweep was made (run scripts/sweep-circles.mjs): asking every state circle');

const seen = new Map();          // hex -> plane, from whichever answer came last
async function ask(c) {
  await new Promise((r) => setTimeout(r, GAP_MS));
  const res = await fetch(`${FEED}/lat/${c.lat}/lon/${c.lon}/dist/${c.nm}`, {
    headers: {'User-Agent': 'liveglobe-feed', Accept: 'application/json'},
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  const at = Date.now() / 1000;
  if (at > lastAt) lastAt = at;
  answered += 1;
  for (const raw of json.aircraft ?? []) {
    const slim = feedPlane(raw);
    if (!slim) continue;
    arrived.set(slim, at);
    seen.set(slim.hex, slim);
  }
}
const retry = [];
for (const c of sweep) {
  try { await ask(c); } catch (err) { retry.push(c); console.error(`circle ${c.lat},${c.lon} ${c.nm} nm: ${err.message}, again at the end`); }
}
for (const c of retry) {
  try { await ask(c); } catch (err) { failed += 1; console.error(`circle ${c.lat},${c.lon} ${c.nm} nm: ${err.message}`); }
}

// each state gets the planes inside any of its circles, as the feed would have answered for those circles
const results = table.states.map((state) => ({
  state,
  aircraft: [...seen.values()].filter((a) => state.circles.some((c) => nmBetween(c.lat, c.lon, a.lat, a.lon) <= c.nm)),
}));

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
const folder = `${OUT_DIR}/m/${slot}`;
await mkdir(folder, {recursive: true});
for (const [name, tile] of planeTiles) await writeFile(`${folder}/${name}`, JSON.stringify(tile));
const empty = JSON.stringify({n: Math.round(stamp), a: []});
let empties = 0;
for (const name of coverageSquares(table.states)) {
  if (!planeTiles.has(name)) { await writeFile(`${folder}/${name}`, empty); empties += 1; }
}
console.log(`watch tiles: ${planeTiles.size} with planes, ${empties} empty, in m/${slot}/`);

// every 1 x 1 degree square whose middle is inside a state's coverage circle
function coverageSquares(states) {
  const out = new Set();
  for (const st of states) for (const c of st.circles) {
    const dLat = c.nm / 60 + 1;
    for (let la = Math.floor(c.lat - dLat); la <= Math.floor(c.lat + dLat); la++) {
      const dLon = c.nm / 60 / Math.max(0.05, Math.cos(((la + 0.5) * Math.PI) / 180)) + 1;
      for (let lo = Math.floor(c.lon - dLon); lo <= Math.floor(c.lon + dLon); lo++) {
        if (la < -90 || la > 89) continue;
        if (nmBetween(c.lat, c.lon, la + 0.5, lo + 0.5) > c.nm) continue;
        out.add(tileName(la, ((lo + 180) % 360 + 360) % 360 - 180));
      }
    }
  }
  return out;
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
