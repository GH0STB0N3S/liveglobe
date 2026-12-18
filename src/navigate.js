// Turn-by-turn routing from the public OSRM server (router.project-osrm.org).
// Privacy: a route request puts your start point and destination in the web address, and the
// server logs it. The app asks before the first route and only then sends your position.
// Lanes come from OpenStreetMap lane tags; where a road has none, no lanes are shown.

const OSRM = 'https://router.project-osrm.org/route/v1/driving';
const NAV_ZOOM_FAR = 12; // straight road, more than two miles from a turn
const NAV_ZOOM_NEAR = 15; // within two miles of a turn
const TWO_MILES_M = 3218;
export const ARRIVE_M = 30; // a step counts as passed this close to its manoeuvre point

export function haversineM(a, b) {
  const R = 6371000;
  const toRad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toRad;
  const dLng = (b.lng - a.lng) * toRad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toRad) * Math.cos(b.lat * toRad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Plain words for one OSRM step, e.g. "Turn left onto Main St".
export function describeStep(step) {
  const m = step.maneuver || {};
  const road = step.name ? ` onto ${step.name}` : '';
  if (m.type === 'depart') return `Start${road}`;
  if (m.type === 'arrive') return 'Arrive at destination';
  const verb = m.type === 'new name' || m.type === 'continue' ? 'Continue' : capitalise(m.type || 'go');
  return `${verb}${m.modifier ? ' ' + m.modifier : ''}${road}`;
}
function capitalise(s) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}

// Lane line for the upcoming turn. A lane marked valid is a lane to be in.
export function lanesText(lanes) {
  if (!Array.isArray(lanes) || lanes.length === 0) return 'no lane data for this turn';
  return lanes
    .map((l) => {
      const ok = l.valid === true || l.valid === 'true';
      const dirs = Array.isArray(l.indications) && l.indications.length ? l.indications.join('/') : 'straight';
      return (ok ? '[' : ' ') + dirs + (ok ? ']' : ' ');
    })
    .join(' ');
}

// Route request. Returns the path as [lat, lng] pairs and the steps in order.
export async function fetchRoute(from, to) {
  const url = `${OSRM}/${from.lng},${from.lat};${to.lng},${to.lat}` +
    '?overview=full&geometries=geojson&steps=true&annotations=false';
  const res = await fetch(url);
  if (!res.ok) throw new Error(`routing server ${res.status}`);
  const json = await res.json();
  const route = json.routes && json.routes[0];
  if (json.code !== 'Ok' || !route) throw new Error('no driving route found');
  const steps = route.legs[0].steps.map((s) => ({
    text: describeStep(s),
    distance: s.distance,
    location: {lat: s.maneuver.location[1], lng: s.maneuver.location[0]},
    lanes: (s.intersections && s.intersections[0] && s.intersections[0].lanes) || [],
  }));
  return {
    path: route.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
    steps,
    distance: route.distance,
    duration: route.duration,
  };
}

// Rainbow colour for a point at fraction t (0 start, 1 end): red to violet. Travelled part is dimmed.
export function rainbowSegments(path, doneIndex = 0) {
  const out = [];
  for (let i = 0; i < path.length - 1; i++) {
    const t = i / Math.max(1, path.length - 1);
    const hue = Math.round(360 * t * 0.8); // red through to violet, stopping before red again
    out.push({
      points: [path[i], path[i + 1]],
      color: `hsl(${hue}, 90%, 60%)`,
      opacity: i < doneIndex ? 0.25 : 0.95,
    });
  }
  return out;
}

// Index of the path point nearest to a position (where you are on the line).
export function nearestIndex(path, pos) {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < path.length; i++) {
    const d = haversineM(pos, {lat: path[i][0], lng: path[i][1]});
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

// Next manoeuvre from the current position: skips steps you have passed.
export function nextStep(steps, pos, fromIndex = 0) {
  let i = fromIndex;
  while (i < steps.length - 1 && haversineM(pos, steps[i].location) < ARRIVE_M) i++;
  const step = steps[i];
  return {index: i, step, metres: haversineM(pos, step.location)};
}

export function zoomFor(metres) {
  return metres > TWO_MILES_M ? NAV_ZOOM_FAR : NAV_ZOOM_NEAR;
}
