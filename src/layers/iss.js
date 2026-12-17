// Position of the International Space Station from wheretheiss.at.
import {toNumber} from '../util.js?v=38';

const EARTH_RADIUS_KM = 6371;

export const iss = {
  id: 'iss',
  label: 'ISS position',
  every: 5_000,
  inputs: [],
  url: () => 'https://api.wheretheiss.at/v1/satellites/25544',

  parse(json) {
    const lat = toNumber(json.latitude, NaN);
    const lng = toNumber(json.longitude, NaN);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return {points: [], polygons: []};
    const altKm = toNumber(json.altitude, 400);
    return {
      points: [{lat, lng, alt: altKm / EARTH_RADIUS_KM, r: 0.4, color: '#ffffff', kind: 'iss', label: 'ISS'}],
      polygons: [],
    };
  },
};
