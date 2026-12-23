// The sweep: as few feed circles (250 nm, the feed's largest) as cover every state's coverage circle in states.json.
// The aircraft-states job asks the feed once per sweep circle instead of once per state circle (117 asks, about
// 2.5 minutes at the feed's one-ask-a-second limit), then sorts the planes into each state by distance, so the
// state files and watch tiles hold the same planes in a fraction of the time.
// Run `node scripts/sweep-circles.mjs` after changing states.json; it rewrites scripts/data/sweep-circles.json.
// tests/sweep-circles.test.mjs checks the saved circles still cover every state circle.
import {readFile, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';

export const SWEEP_NM = 250;
const R_NM = 3440.065;
const rad = Math.PI / 180;

export function nmBetween(lat1, lon1, lat2, lon2) {
  const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2
    + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lon2 - lon1) * rad) / 2) ** 2;
  return 2 * R_NM * Math.asin(Math.min(1, Math.sqrt(a)));
}

// points spread through each state circle, about `step` nm apart (rim included); longitudes kept east of -190
// so Alaska's Aleutians (both sides of 180) stay one block
export function samplePoints(states, step) {
  const pts = [];
  for (const st of states) for (const c of st.circles) {
    const lon0 = c.lon > 0 ? c.lon - 360 : c.lon;
    pts.push([c.lat, lon0]);
    for (let r = step; r < c.nm + step; r += step) {
      const rr = Math.min(r, c.nm);
      const n = Math.max(6, Math.ceil((2 * Math.PI * rr) / step));
      for (let k = 0; k < n; k++) {
        const b = (2 * Math.PI * k) / n;
        const lat = c.lat + (rr / 60) * Math.cos(b);
        const lon = lon0 + ((rr / 60) * Math.sin(b)) / Math.cos(c.lat * rad);
        pts.push([lat, lon]);
      }
    }
  }
  return pts;
}

// greedy cover: keep taking the candidate centre that covers the most points not yet covered
function cover(points, reach) {
  let laMin = 90, laMax = -90, loMin = 0, loMax = -360;
  for (const [la, lo] of points) { laMin = Math.min(laMin, la); laMax = Math.max(laMax, la); loMin = Math.min(loMin, lo); loMax = Math.max(loMax, lo); }
  const cands = [];
  for (let la = Math.floor(laMin) - 2; la <= laMax + 2; la += 0.5) {
    const dlo = 0.5 / Math.cos(la * rad);
    for (let lo = Math.floor(loMin) - 3; lo <= loMax + 3; lo += dlo) cands.push([la, lo]);
  }
  const lists = cands.map(([la, lo]) => {
    const l = [];
    for (let i = 0; i < points.length; i++) {
      if (Math.abs(points[i][0] - la) * 60 > reach) continue;
      if (nmBetween(la, lo, points[i][0], points[i][1]) <= reach) l.push(i);
    }
    return l;
  });
  const done = new Uint8Array(points.length);
  let left = points.length;
  const chosen = [];
  while (left > 0) {
    let best = -1, bestGain = 0;
    for (let j = 0; j < cands.length; j++) {
      let g = 0;
      for (const i of lists[j]) if (!done[i]) g += 1;
      if (g > bestGain) { bestGain = g; best = j; }
    }
    if (best < 0) throw new Error('points left that no candidate reaches');
    for (const i of lists[best]) if (!done[i]) { done[i] = 1; left -= 1; }
    chosen.push(cands[best]);
  }
  // drop circles that turned out not to be needed (the ones covering fewest points go first)
  const picked = chosen.map((c) => ({c, l: lists[cands.indexOf(c)]}));
  const cnt = new Uint16Array(points.length);
  for (const p of picked) for (const i of p.l) cnt[i] += 1;
  picked.sort((x, y) => x.l.length - y.l.length);
  const kept = [];
  for (const p of picked) {
    if (p.l.every((i) => cnt[i] > 1)) { for (const i of p.l) cnt[i] -= 1; } else kept.push(p.c);
  }
  return kept;
}

const round3 = (x) => Math.round(x * 1000) / 1000;

// the circles to ask: the saved sweep while it was made from this states.json (same hash), else every state circle
export function sweepFor(table, saved, hash) {
  if (saved && saved.states_sha256 === hash && Array.isArray(saved.circles) && saved.circles.length) return {circles: saved.circles, fresh: true};
  return {circles: table.states.flatMap((s) => s.circles), fresh: false};
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const table = JSON.parse(await readFile('states.json', 'utf8'));
  // points 12 nm apart, covered within 250 - 9 nm: every spot is within 8.5 nm of a point, so it is within 250
  const chosen = cover(samplePoints(table.states, 12), SWEEP_NM - 9);
  const circles = chosen.map(([la, lo]) => ({lat: round3(la), lon: round3(lo < -180 ? lo + 360 : lo), nm: SWEEP_NM}));
  const text = await readFile('states.json', 'utf8');
  const states_sha256 = createHash('sha256').update(text).digest('hex');
  await writeFile('scripts/data/sweep-circles.json', JSON.stringify({made_from: 'states.json', states_sha256, circles}, null, 1) + '\n');
  console.log(`${circles.length} sweep circles (states.json has ${table.states.reduce((n, s) => n + s.circles.length, 0)})`);
}
