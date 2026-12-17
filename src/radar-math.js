// Plain maths for the plane radar box: where an aircraft sits on the box, relative to the user.
// No imports, so it can be tested on its own.
const KM_PER_DEG = 111.32;

// Returns {x, y} in -1..1 (x right, y down) from the centre, or null when the aircraft is beyond `radiusKm`.
export function radarPoint(lat, lng, centre, radiusKm) {
  const dy = (lat - centre.lat) * KM_PER_DEG;
  const dx = (lng - centre.lng) * KM_PER_DEG * Math.cos((centre.lat * Math.PI) / 180);
  const dist = Math.hypot(dx, dy);
  if (dist > radiusKm) return null;
  return {x: dx / radiusKm, y: (0 - dy) / radiusKm};
}
