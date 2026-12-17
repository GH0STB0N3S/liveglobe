// Aircraft within a radius of a center point, from the adsb.lol community feed.
// Personal, non-commercial use. No API key is needed today; the terms may change.
import {clamp, toNumber} from '../util.js?v=9';

const PROXY = 'https://liveglobe-proxy.dillon-hildebrant.workers.dev';
const FEET_TO_EARTH_RADII = 0.3048 / 6_371_000;

export const planes = {
  id: 'planes',
  label: 'Aircraft (ADS-B)',
  every: 60_000, // adsb.lol returns HTTP 429 when polled faster
  inputs: [
    {key: 'lat', label: 'lat', min: -90, max: 90, step: 0.1, value: 40},
    {key: 'lon', label: 'lon', min: -180, max: 180, step: 0.1, value: -100},
    {key: 'radiusNm', label: 'radius nm', min: 1, max: 250, step: 1, value: 250},
  ],

  url(params) {
    const lat = clamp(toNumber(params.lat, 40), -90, 90);
    const lon = clamp(toNumber(params.lon, -100), -180, 180);
    const radiusNm = clamp(toNumber(params.radiusNm, 250), 1, 250);
    // Via the Cloudflare Worker (proxy/worker.js), which adds the CORS header Safari needs.
    return `${PROXY}/v2/point/${lat}/${lon}/${radiusNm}`;
  },

  parse(json) {
    const points = [];
    for (const ac of json.ac ?? []) {
      if (!Number.isFinite(ac.lat) || !Number.isFinite(ac.lon)) continue;
      const feet = typeof ac.alt_baro === 'number' ? ac.alt_baro : 0;
      points.push({
        lat: ac.lat,
        lng: ac.lon,
        // Scaled up so aircraft read as points at globe scale.
        alt: Math.max(0.002, feet * FEET_TO_EARTH_RADII * 3),
        r: 0.12,
        color: '#bdbdbd',
        kind: 'plane',
        track: typeof ac.track === 'number' ? ac.track : 0,
        info: {
          callsign: ac.flight?.trim() || '',
          hex: ac.hex || '',
          type: ac.t || '',
          registration: ac.r || '',
          altitudeFt: feet,
          speedKt: typeof ac.gs === 'number' ? Math.round(ac.gs) : null,
          track: typeof ac.track === 'number' ? Math.round(ac.track) : null,
        },
        label: `${ac.flight?.trim() || ac.hex || '?'} ${feet} ft`,
      });
    }
    return {points, polygons: []};
  },
};
