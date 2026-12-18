// Earthquakes from the past hour, worldwide. EMSC catalogue, CC BY 4.0 (attribution: EMSC).
import {toNumber} from '../util.js?v=67';

export const quakes = {
  id: 'quakes',
  label: 'Earthquakes (past hour)',
  every: 60_000,
  inputs: [],
  url: () => {
    const since = new Date(Date.now() - 3_600_000).toISOString().slice(0, 19);
    return `https://www.seismicportal.eu/fdsnws/event/1/query?format=json&orderby=time&limit=500&starttime=${since}`;
  },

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
        kind: 'quake',
        label: `M${mag} ${feature.properties?.flynn_region ?? ''}`.trim(),
      });
    }
    return {points, polygons: []};
  },
};
