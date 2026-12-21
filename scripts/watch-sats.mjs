// Satellites for the Skywatch Radar watch app, in their own 1 x 1 degree tiles (s36_-87.json) beside the plane tiles.
// The watch cannot run orbit maths, so this works out, for the next WINDOW_S seconds, every pass of an
// active satellite within REACH_KM of each tile's centre, as a straight line: where it enters and where it
// leaves, with times. The watch slides each satellite along its line by the clock.
// Each pass: [name, model, t0, lat0*1e3, lon0*1e3, t1, lat1*1e3, lon1*1e3, altKm]
// Starlink names are sent as the number only ("2010"); the watch puts STARLINK- in front.
// t0/t1: seconds after the tile's n. model: index into watch-models.mjs (16 ISS, 17 Starlink, 18 Hubble, 19 sat, 20 cubesat).

export const WINDOW_S = 20 * 60;  // the workflow runs every 5 minutes; 20 minutes covers GitHub starting it late
export const STEP_S = 20;
export const REACH_KM = 200;      // the radar's widest satellite zoom (75 mi) from anywhere in the tile
const R_EARTH = 6371;

export function satModel(name) {
  if (/^ISS \(|^ISS$/.test(name)) return 16;
  if (/^STARLINK/.test(name)) return 17;
  if (/^HST$/.test(name)) return 18;
  if (/CUBE/.test(name)) return 20;
  return 19;
}

export function shortName(name) {
  if (/^ISS \(/.test(name)) return 'ISS';
  if (name === 'HST') return 'HUBBLE';
  const sl = /^STARLINK-(\d+)/.exec(name);
  if (sl) return sl[1];
  return name.replace(/\s+/g, ' ').trim().slice(0, 16);
}

export function parseTle(text) {
  const lines = text.split(/\r?\n/).map((l) => l.trimEnd()).filter(Boolean);
  const out = [];
  for (let i = 0; i + 2 < lines.length + 1; i++) {
    if (lines[i + 1]?.startsWith('1 ') && lines[i + 2]?.startsWith('2 ') && !lines[i].startsWith('1 ')) {
      out.push({name: lines[i].trim(), line1: lines[i + 1], line2: lines[i + 2]});
      i += 2;
    }
  }
  return out;
}

function distKm(la1, lo1, la2, lo2) {
  const r = Math.PI / 180;
  const dla = (la2 - la1) * r;
  const dlo = (lo2 - lo1) * r;
  const a = Math.sin(dla / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(dlo / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(a)));
}

// sat: the satellite.js module. wanted(name) says whether a tile file is made for that square.
// Returns Map of tile file name -> array of passes.
export function satPasses(sat, records, nowS, wanted) {
  const n = Math.floor(WINDOW_S / STEP_S) + 1;
  const out = new Map();
  const lat = new Float64Array(n);
  const lon = new Float64Array(n);
  const alt = new Float64Array(n);
  for (const rec of records) {
    let satrec;
    try { satrec = sat.twoline2satrec(rec.line1, rec.line2); } catch (e) { continue; }
    let ok = true;
    for (let i = 0; i < n; i++) {
      const d = new Date((nowS + i * STEP_S) * 1000);
      const pv = sat.propagate(satrec, d);
      if (!pv || !pv.position || typeof pv.position === 'boolean') { ok = false; break; }
      const g = sat.eciToGeodetic(pv.position, sat.gstime(d));
      lat[i] = sat.degreesLat(g.latitude);
      lon[i] = sat.degreesLong(g.longitude);
      alt[i] = g.height;
      if (!Number.isFinite(lat[i]) || !Number.isFinite(lon[i])) { ok = false; break; }
    }
    if (!ok || alt[0] > 2000) continue;   // low orbit only: higher ones barely move on a radar
    // per tile: the samples in reach, in order
    const hits = new Map();
    for (let i = 0; i < n; i++) {
      const dLat = REACH_KM / 111 + 1;
      const dLon = dLat / Math.max(0.15, Math.cos(lat[i] * Math.PI / 180));
      for (let la = Math.floor(lat[i] - dLat); la <= Math.floor(lat[i] + dLat); la++) {
        for (let lo = Math.floor(lon[i] - dLon); lo <= Math.floor(lon[i] + dLon); lo++) {
          const lw = ((lo + 180) % 360 + 360) % 360 - 180;
          const name = `t${la}_${lw}.json`;
          if (!wanted(name)) continue;
          if (distKm(lat[i], lon[i], la + 0.5, lw + 0.5) > REACH_KM) continue;
          if (!hits.has(name)) hits.set(name, []);
          hits.get(name).push(i);
        }
      }
    }
    const label = shortName(rec.name);
    const model = satModel(rec.name);
    for (const [name, idx] of hits) {
      let s = 0;
      while (s < idx.length) {
        let e = s;
        while (e + 1 < idx.length && idx[e + 1] === idx[e] + 1) e++;
        const a = Math.max(0, idx[s] - 1);
        const b = Math.min(n - 1, idx[e] + 1);
        if (b > a && Math.abs(lon[b] - lon[a]) < 180) {
          if (!out.has(name)) out.set(name, []);
          out.get(name).push([label, model, a * STEP_S, Math.round(lat[a] * 1e3), Math.round(lon[a] * 1e3),
            b * STEP_S, Math.round(lat[b] * 1e3), Math.round(lon[b] * 1e3), Math.round((alt[a] + alt[b]) / 2)]);
        }
        s = e + 1;
      }
    }
  }
  return out;
}
