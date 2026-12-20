// Slim copies of the state snapshots for the Skywatch Radar watch app (Garmin fenix 8).
// The watch has little memory, so each plane is a short array instead of an object:
//   [call, type, lat*1e4, lon*1e4, altFt, groundSpeedKt, trackDeg]
// Whole numbers only; a missing value is -1 (altitude "ground" is 0).
// The watch picks its state itself from w-index.json and its own GPS: no location is sent anywhere.

export function slimPlane(a) {
  const call = String(a.flight ?? '').trim() || String(a.hex ?? '').toUpperCase();
  const alt = a.alt_baro === 'ground' ? 0 : Number.isFinite(a.alt_baro) ? Math.round(a.alt_baro) : -1;
  const gs = Number.isFinite(a.gs) ? Math.round(a.gs) : -1;
  const trk = Number.isFinite(a.track) ? Math.round(a.track) % 360 : -1;
  return [call, String(a.t ?? ''), Math.round(a.lat * 1e4), Math.round(a.lon * 1e4), alt, gs, trk];
}

export function slimState(now, aircraft) {
  return {n: Math.round(now), a: aircraft.map(slimPlane)};
}

// Coverage circles per state, as [abbr, [[lat*1e3, lon*1e3, nm], ...]].
export function slimIndex(table) {
  return {s: table.states.map((s) => [s.abbr, s.circles.map((c) => [Math.round(c.lat * 1e3), Math.round(c.lon * 1e3), c.nm])])};
}
