// USGS earthquakes from the past hour. Public domain data.
import {toNumber} from '../util.js';

export const quakes = {
  id: 'quakes',
  label: 'Earthquakes (past hour)',
  every: 60_000,
  inputs: [],
  url: () => 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_hour.geojson',

  parse(json) {
    const points = [];
    for (const feature of json.features ?? []) {
      const coords = feature?.geometry?.coordinates;
      if (!Array.isArray(coords) || coords.length < 2) continue;
      const [lng, lat] = coords;
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

      const mag = toNumber(feature.properties?.mag, 0);
      points.push({
        lat,
        lng,
        alt: 0.01,
        r: Math.max(0.15, mag * 0.2),
        color: '#ffffff',
        label: `M${mag} ${feature.properties?.place ?? ''}`.trim(),
      });
    }
    return {points, polygons: []};
  },
};
