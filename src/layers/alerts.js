// Current disaster alerts worldwide from GDACS (UN and European Commission).
// Earthquakes are left to the earthquake layer so they are not shown twice.

const LEVEL_RANK = {Red: 3, Orange: 2, Green: 1};

export const alerts = {
  id: 'alerts',
  label: 'Disaster alerts (GDACS)',
  every: 300_000,
  inputs: [],
  url: () => 'https://www.gdacs.org/gdacsapi/api/events/geteventlist/events4app',

  parse(json) {
    const points = [];
    for (const feature of json.features ?? []) {
      const p = feature?.properties ?? {};
      if (p.iscurrent !== 'true' || p.eventtype === 'EQ') continue;
      const coords = feature?.geometry?.coordinates;
      if (!Array.isArray(coords) || coords.length < 2) continue;
      const [lng, lat] = coords;
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      const level = LEVEL_RANK[p.alertlevel] ? p.alertlevel : 'Green';
      points.push({
        lat,
        lng,
        alt: 0.01,
        r: level === 'Red' ? 0.9 : level === 'Orange' ? 0.7 : 0.5,
        color: '#ffffff',
        kind: 'alert',
        label: `${level} ${p.name ?? p.eventtype ?? ''}`.trim(),
      });
    }
    return {points, polygons: []};
  },
};
