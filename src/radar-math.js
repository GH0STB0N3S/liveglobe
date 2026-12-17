// Plain maths for the plane radar box. No imports, so it can be tested on its own.
const KM_PER_DEG = 111.32;
export const REFRESH_MIN_S = 300; // the saved snapshot updates every 5 minutes

// Returns {x, y} in -1..1 (x right, y down) from the centre, or null when the aircraft is beyond `radiusKm`.
export function radarPoint(lat, lng, centre, radiusKm) {
  const dy = (lat - centre.lat) * KM_PER_DEG;
  const dx = (lng - centre.lng) * KM_PER_DEG * Math.cos((centre.lat * Math.PI) / 180);
  const dist = Math.hypot(dx, dy);
  if (dist > radiusKm) return null;
  return {x: dx / radiusKm, y: (0 - dy) / radiusKm};
}

// The nearest plane whose dot (set on the last draw) is within maxPx of (x, y), or null.
export function hitPlane(planes, x, y, maxPx = 10) {
  let best = null;
  let bestD = maxPx;
  for (const p of planes) {
    if (!p.dot) continue;
    const d = Math.hypot(p.dot.x - x, p.dot.y - y);
    if (d <= bestD) { best = p; bestD = d; }
  }
  return best;
}

// Lines for the details popup. `now` in ms; the position is estimated between lookups.
export function infoLines(p, now, refreshS = REFRESH_MIN_S) {
  const i = p.info ?? {};
  const age = Math.max(0, Math.round((now - p.fixAt) / 1000));
  return [
    `${i.callsign || i.hex || 'unknown'}${i.type ? ` · ${i.type}` : ''}`,
    `altitude ${i.altitudeFt ?? '?'} ft`,
    `speed ${i.speedKt ?? '?'} kt`,
    `heading ${i.track ?? '?'}°`,
    `snapshot ${age} s old (position estimated since)`,
    `minimum refresh ${Math.round(refreshS / 60)} min (the saved snapshot updates every 5 min)`,
  ];
}

// Great-circle distance in nautical miles.
export function distanceNm(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180;
  const dlat = (lat2 - lat1) * r;
  const dlon = (lon2 - lon1) * r;
  const h = Math.sin(dlat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dlon / 2) ** 2;
  return 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(h)));
}

// The state files to read for a centre: every state with a coverage circle that reaches within `marginNm` of it.
export function statesNear(states, centre, marginNm = 25) {
  const out = [];
  for (const s of states) {
    if (s.circles.some((c) => distanceNm(centre.lat, centre.lng, c.lat, c.lon) <= c.nm + marginNm)) out.push(s.abbr);
  }
  return out;
}
