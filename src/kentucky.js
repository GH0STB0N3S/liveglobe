// Does an aircraft fly over Kentucky? A rough box around the state (it also takes in some of the
// land just across the borders). Uses the known route when there is one, otherwise the heading
// projected forward for an hour at the current ground speed.
import {greatCircle} from './route.js?v=38';

export const KY = {minLat: 36.5, maxLat: 39.15, minLng: -89.6, maxLng: -81.9};
const RAD = Math.PI / 180;
const EARTH_KM = 6371;
const KNOT_TO_KM_PER_S = 1.852 / 3600;

export function inKentucky(lat, lng) {
  return lat >= KY.minLat && lat <= KY.maxLat && lng >= KY.minLng && lng <= KY.maxLng;
}

// Where a plane will be after `minutes` on its track and speed: [lat, lng].
function ahead(p, minutes) {
  const kt = p.info.speedKt;
  const d = (kt * KNOT_TO_KM_PER_S * minutes * 60) / EARTH_KM;
  const brg = p.track * RAD;
  const lat1 = p.lat * RAD;
  const lon1 = p.lng * RAD;
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(brg));
  const lon2 = lon1 + Math.atan2(Math.sin(brg) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return [lat2 / RAD, ((lon2 / RAD + 540) % 360) - 180];
}

// route: {origin, destination} from route.js, or null/undefined when unknown.
export function crossesKentucky(p, route) {
  if (inKentucky(p.lat, p.lng)) return true;
  if (route) {
    return greatCircle(route.origin, route.destination, 96).some(([la, ln]) => inKentucky(la, ln));
  }
  const kt = p.info?.speedKt;
  if (!Number.isFinite(kt) || kt <= 0 || !Number.isFinite(p.track)) return false;
  for (let m = 1; m <= 60; m++) {
    const [la, ln] = ahead(p, m);
    if (inKentucky(la, ln)) return true;
  }
  return false;
}
