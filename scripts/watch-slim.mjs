// Small tile files for the Skywatch Radar watch app (Garmin fenix 8).
// The watch can only take small downloads (the simulator refuses 25 KB), so planes are cut into
// 1 x 1 degree tiles, named after the tile's south-west corner: t36_-87.json covers 36..37 N, 87..86 W.
// The watch must show the same planes as LiveGlobe's plane radar: LiveGlobe's 25 nm circle, with each plane
// moved along its track for up to 6 minutes after the snapshot. So a tile holds every plane that is, or within
// those 6 minutes will be, within MARGIN degrees of latitude (and the same distance in longitude) of the tile:
// one download covers the whole circle from anywhere inside the tile. The watch asks for one tile; its exact
// position never leaves the watch.
// Each plane is a short array: [call, type, lat*1e4, lon*1e4, altFt, groundSpeedKt, trackDeg, military 0/1, model, climb]
// climb: 1 going up, 2 going down (more than 300 feet a minute), 0 level, -1 unknown.
// model: index into MODELS (watch-models.mjs) for the info page's spinning picture, -1 when unknown.
// Whole numbers only; a missing value is -1 (altitude "ground" is 0).

// a JSON import (not node:fs), so LiveGlobe's Cloudflare proxy can use this file too (its live watch tiles)
import TYPE_MODEL from './data/watch-type-models.json' with {type: 'json'};

export const MARGIN = 0.5;          // degrees of latitude: the 25 nm circle (0.42) plus half a minute's flight
export const AHEAD_S = 360;         // LiveGlobe stops moving a plane 6 minutes after its snapshot (MAX_DEAD_RECKON_MS)

// the same margin in degrees of longitude for the tile whose south edge is latFloor (wider towards the poles)
export function lonMargin(latFloor) {
  const far = Math.min(Math.max(Math.abs(latFloor), Math.abs(latFloor + 1)), 80);
  return MARGIN / Math.cos((far * Math.PI) / 180);
}

// where the plane is now and at each minute of the next 6, on its track and speed ([lat, lon] pairs)
export function pathPoints(a) {
  const out = [[a.lat, a.lon]];
  if (a.alt_baro === 'ground' || !Number.isFinite(a.gs) || a.gs <= 0 || !Number.isFinite(a.track)) return out;
  const t = (a.track * Math.PI) / 180;
  const cosl = Math.cos((a.lat * Math.PI) / 180);
  for (let s = 60; s <= AHEAD_S; s += 60) {
    const nm = (a.gs * s) / 3600;
    out.push([a.lat + (nm * Math.cos(t)) / 60, a.lon + (nm * Math.sin(t)) / 60 / cosl]);
  }
  return out;
}

// LiveGlobe merges the state files in states.json order and keeps the first copy of each plane, so the tiles
// keep the same copy: the same plane in the same place on the phone and the watch.
export function addFirst(map, aircraft) {
  for (const a of aircraft) if (!map.has(a.hex)) map.set(a.hex, a);
}

// one aircraft from the feed (adsb.fi, ADS-B Exchange v2 fields) as the snapshots keep it; null without a position
export function feedPlane(a) {
  if (!a || !Number.isFinite(a.lat) || !Number.isFinite(a.lon) || !a.hex) return null;
  return {
    hex: a.hex,
    flight: a.flight ?? '',
    t: a.t ?? '',
    lat: a.lat,
    lon: a.lon,
    alt_baro: a.alt_baro ?? null,
    gs: a.gs ?? null,
    track: a.track ?? null,
    ...((a.dbFlags & 1) ? {mil: 1} : {}),
    ...(Number.isFinite(a.baro_rate ?? a.geom_rate) ? {vs: a.baro_rate ?? a.geom_rate} : {}),
  };
}

export const CLIMB_FPM = 300;
function climb(a) {
  if (a.alt_baro === 'ground') return 0;
  if (!Number.isFinite(a.vs)) return -1;
  return a.vs > CLIMB_FPM ? 1 : a.vs < -CLIMB_FPM ? 2 : 0;
}

export function slimPlane(a) {
  const call = String(a.flight ?? '').trim() || String(a.hex ?? '').toUpperCase();
  const alt = a.alt_baro === 'ground' ? 0 : Number.isFinite(a.alt_baro) ? Math.round(a.alt_baro) : -1;
  const gs = Number.isFinite(a.gs) ? Math.round(a.gs) : -1;
  const trk = Number.isFinite(a.track) ? Math.round(a.track) % 360 : -1;
  return [call, String(a.t ?? ''), Math.round(a.lat * 1e4), Math.round(a.lon * 1e4), alt, gs, trk, a.mil ? 1 : 0, TYPE_MODEL[a.t] ?? -1, climb(a)];
}

export function tileName(latFloor, lonFloor) {
  return `t${latFloor}_${lonFloor}.json`;
}

// Map of file name -> {n, a: [...slim planes]} for every tile that has a plane in or near it.
export function tiles(now, aircraft) {
  const out = new Map();
  for (const a of aircraft) {
    const slim = slimPlane(a);
    const names = new Set();
    for (const [lat, lon] of pathPoints(a)) {
      for (let la = Math.floor(lat - MARGIN); la <= Math.floor(lat + MARGIN); la++) {
        const lm = lonMargin(la);
        for (let lo = Math.floor(lon - lm); lo <= Math.floor(lon + lm); lo++) {
          if (lat <= la - MARGIN || lat >= la + 1 + MARGIN || lon <= lo - lm || lon >= lo + 1 + lm) continue;
          names.add(tileName(la, lo));
        }
      }
    }
    for (const name of names) {
      if (!out.has(name)) out.set(name, {n: Math.round(now), a: []});
      out.get(name).a.push(slim);
    }
  }
  return out;
}

// Just one tile ({n, a}), the same as tiles(now, aircraft).get(tileName(latFloor, lonFloor)) but without
// working out every other tile (the proxy builds one tile per request, live)
export function oneTile(latFloor, lonFloor, now, aircraft) {
  const lm = lonMargin(latFloor);
  const out = {n: Math.round(now), a: []};
  for (const a of aircraft) {
    for (const [lat, lon] of pathPoints(a)) {
      if (lat > latFloor - MARGIN && lat < latFloor + 1 + MARGIN && lon > lonFloor - lm && lon < lonFloor + 1 + lm) {
        out.a.push(slimPlane(a));
        break;
      }
    }
  }
  return out;
}

// the feed circle (centre and radius in nm) that holds every plane oneTile can keep for that tile:
// the tile with its margins, plus 6 minutes at 600 knots
export function tileCircle(latFloor, lonFloor) {
  const lm = lonMargin(latFloor);
  const nearEq = Math.min(Math.abs(latFloor), Math.abs(latFloor + 1)) - MARGIN;
  const cosNear = Math.cos((Math.max(nearEq, 0) * Math.PI) / 180);
  const dLat = (0.5 + MARGIN) * 60;
  const dLon = (0.5 + lm) * 60 * cosNear;
  const nm = Math.ceil(Math.sqrt(dLat * dLat + dLon * dLon) + (600 * AHEAD_S) / 3600);
  return {lat: latFloor + 0.5, lon: lonFloor + 0.5, nm: Math.min(nm, 250)};
}
