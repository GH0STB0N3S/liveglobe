// Small tile files for the Skywatch Radar watch app (Garmin fenix 8).
// The watch can only take small downloads (the simulator refuses 25 KB), so planes are cut into
// 1 x 1 degree tiles, named after the tile's south-west corner: t36_-87.json covers 36..37 N, 87..86 W.
// Each tile also holds planes up to MARGIN degrees outside it, so one download covers the radar's
// widest zoom (25 miles) from anywhere inside the tile. The watch asks for one tile; its exact
// position never leaves the watch.
// Each plane is a short array: [call, type, lat*1e4, lon*1e4, altFt, groundSpeedKt, trackDeg, military 0/1, model]
// model: index into MODELS (watch-models.mjs) for the info page's spinning picture, -1 when unknown.
// Whole numbers only; a missing value is -1 (altitude "ground" is 0).

import {readFileSync} from 'node:fs';

const TYPE_MODEL = JSON.parse(readFileSync(new URL('./data/watch-type-models.json', import.meta.url)));

export const MARGIN = 0.5;

export function slimPlane(a) {
  const call = String(a.flight ?? '').trim() || String(a.hex ?? '').toUpperCase();
  const alt = a.alt_baro === 'ground' ? 0 : Number.isFinite(a.alt_baro) ? Math.round(a.alt_baro) : -1;
  const gs = Number.isFinite(a.gs) ? Math.round(a.gs) : -1;
  const trk = Number.isFinite(a.track) ? Math.round(a.track) % 360 : -1;
  return [call, String(a.t ?? ''), Math.round(a.lat * 1e4), Math.round(a.lon * 1e4), alt, gs, trk, a.mil ? 1 : 0, TYPE_MODEL[a.t] ?? -1];
}

export function tileName(latFloor, lonFloor) {
  return `t${latFloor}_${lonFloor}.json`;
}

// Map of file name -> {n, a: [...slim planes]} for every tile that has a plane in or near it.
export function tiles(now, aircraft) {
  const out = new Map();
  for (const a of aircraft) {
    const slim = slimPlane(a);
    for (let la = Math.floor(a.lat - MARGIN); la <= Math.floor(a.lat + MARGIN); la++) {
      for (let lo = Math.floor(a.lon - MARGIN); lo <= Math.floor(a.lon + MARGIN); lo++) {
        if (a.lat <= la - MARGIN || a.lat >= la + 1 + MARGIN || a.lon <= lo - MARGIN || a.lon >= lo + 1 + MARGIN) continue;
        const name = tileName(la, lo);
        if (!out.has(name)) out.set(name, {n: Math.round(now), a: []});
        out.get(name).a.push(slim);
      }
    }
  }
  return out;
}
