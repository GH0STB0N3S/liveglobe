// One time for the whole snapshot. The states are fetched one after another (about 1.4 s per coverage circle,
// close to 3 minutes for all of them), but a snapshot has a single time stamp, and LiveGlobe and the watch move
// every plane along its track from that stamp. So each plane is first moved, with LiveGlobe's own maths, from
// the moment its answer arrived to the moment the last answer arrived, and the snapshot is stamped with that
// last moment. (With the start time as the stamp, a state fetched 2 minutes in had its planes pushed 2 minutes
// too far along their tracks.)
import {projectPlane} from '../src/layers/planes.js';

// the aircraft moved `seconds` along its track and ground speed (feed fields lat, lon, gs, track); planes with
// no speed or track, or a zero shift, come back unchanged
export function moveBy(a, seconds) {
  if (!(seconds > 0)) return a;
  const p = projectPlane({lat: a.lat, lng: a.lon, track: a.track, info: {speedKt: a.gs}, fixAt: 0}, seconds * 1000);
  if (p.lat === a.lat && p.lng === a.lon) return a;
  return {...a, lat: p.lat, lon: p.lng};
}

// every aircraft of every state moved to `end` (seconds) from its own arrival time; the arrival times
// ride along in `at` (Map aircraft object -> seconds) so they are never written to the files
export function alignStates(results, at, end) {
  return results.map(({state, aircraft}) => ({state, aircraft: aircraft.map((a) => moveBy(a, end - at.get(a)))}));
}
