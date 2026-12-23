// How many planes adsb.fi (LiveGlobe's radar feed) and adsb.lol (the watch's live feed, via the proxy) share.
// Asks both, at the same moment, for the radar's 25 nm circle round 10 airports, 3 rounds a minute apart.
// A plane seen by only one feed counts as "edge" when it is within 1.5 nm of the circle's rim (the other
// feed may have it just outside). Prints a table and writes it to the GitHub job summary.
// Run: node scripts/feed-overlap.mjs   (needs to reach opendata.adsb.fi and api.adsb.lol)
import {appendFile} from 'node:fs/promises';

const SPOTS = [
  ['New York JFK', 40.64, -73.78], ['Chicago ORD', 41.98, -87.90], ['Atlanta ATL', 33.64, -84.43],
  ['Dallas DFW', 32.90, -97.04], ['Denver DEN', 39.86, -104.67], ['Los Angeles LAX', 33.94, -118.41],
  ['Nashville BNA', 36.12, -86.68], ['Seattle SEA', 47.45, -122.31], ['Miami MIA', 25.79, -80.29],
  ['Rural Kansas', 38.50, -98.50],
];
const NM = 25;
const ROUNDS = Number(process.argv[2] ?? 3);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const head = {'User-Agent': 'liveglobe-feed', Accept: 'application/json'};

function nmBetween(la1, lo1, la2, lo2) {
  const r = Math.PI / 180;
  const a = Math.sin(((la2 - la1) * r) / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(((lo2 - lo1) * r) / 2) ** 2;
  return (2 * 3440.065 * Math.asin(Math.sqrt(a)));
}
async function get(url) {
  const r = await fetch(url, {headers: head});
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = await r.json();
  return new Map((j.ac ?? j.aircraft ?? []).filter((a) => a.hex && Number.isFinite(a.lat) && Number.isFinite(a.lon)).map((a) => [a.hex, a]));
}

const rows = [];
const total = {both: 0, fi: 0, lol: 0, fiEdge: 0, lolEdge: 0, d: []};
for (let round = 1; round <= ROUNDS; round++) {
  for (const [name, lat, lon] of SPOTS) {
    let fi, lol;
    try {
      [fi, lol] = await Promise.all([
        get(`https://opendata.adsb.fi/api/v2/lat/${lat}/lon/${lon}/dist/${NM}`),
        get(`https://api.adsb.lol/v2/point/${lat}/${lon}/${NM}`),
      ]);
    } catch (e) {
      rows.push(`| ${round} | ${name} | failed: ${e.message} | | | |`);
      await sleep(1500);
      continue;
    }
    const inside = (a) => nmBetween(lat, lon, a.lat, a.lon) <= NM;
    const edge = (a) => nmBetween(lat, lon, a.lat, a.lon) > NM - 1.5;
    let both = 0; let onlyFi = 0; let onlyLol = 0; let fiEdge = 0; let lolEdge = 0;
    for (const [hex, a] of fi) {
      if (!inside(a)) continue;
      const b = lol.get(hex);
      if (b) { both += 1; total.d.push(nmBetween(a.lat, a.lon, b.lat, b.lon)); }
      else if (edge(a)) fiEdge += 1; else onlyFi += 1;
    }
    for (const [hex, b] of lol) {
      if (!inside(b) || fi.has(hex)) continue;
      if (edge(b)) lolEdge += 1; else onlyLol += 1;
    }
    total.both += both; total.fi += onlyFi; total.lol += onlyLol; total.fiEdge += fiEdge; total.lolEdge += lolEdge;
    rows.push(`| ${round} | ${name} | ${both} | ${onlyFi} (+${fiEdge} at the rim) | ${onlyLol} (+${lolEdge} at the rim) | ${both + onlyFi + fiEdge ? Math.round((100 * both) / (both + onlyFi + fiEdge)) : '-'}% |`);
    await sleep(1500);                       // adsb.fi allows about one request a second
  }
  if (round < ROUNDS) await sleep(60_000);
}
const d = total.d.sort((x, y) => x - y);
const med = d.length ? d[Math.floor(d.length / 2)].toFixed(2) : '-';
const p95 = d.length ? d[Math.floor(d.length * 0.95)].toFixed(2) : '-';
const fiSeen = total.both + total.fi + total.fiEdge;
const out = [
  `Planes within ${NM} nm, adsb.fi (LiveGlobe) vs adsb.lol (watch), asked at the same moment`,
  '',
  '| round | spot | in both | only adsb.fi | only adsb.lol | of adsb.fi\'s planes, also in adsb.lol |',
  '| --- | --- | --- | --- | --- | --- |',
  ...rows,
  '',
  `Total: ${total.both} in both; ${total.fi} only in adsb.fi (+${total.fiEdge} at the rim); ${total.lol} only in adsb.lol (+${total.lolEdge} at the rim).`,
  `Of LiveGlobe's (adsb.fi) planes, ${fiSeen ? ((100 * total.both) / fiSeen).toFixed(1) : '-'}% are also in adsb.lol; not counting rim cases ${total.both + total.fi ? ((100 * total.both) / (total.both + total.fi)).toFixed(1) : '-'}%.`,
  `Position gap for the same plane in both feeds: median ${med} nm, 95% under ${p95} nm.`,
].join('\n');
console.log(out);
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, out + '\n');
