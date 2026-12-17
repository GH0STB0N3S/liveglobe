// Active US weather alerts from the National Weather Service.
// Alerts that only name a zone, with no shape, are skipped.

const SHAPED = new Set(['Polygon', 'MultiPolygon']);

export const alerts = {
  id: 'alerts',
  label: 'US weather alerts',
  every: 120_000,
  inputs: [],
  url: () => 'https://api.weather.gov/alerts/active?status=actual',

  parse(json) {
    const polygons = [];
    for (const feature of json.features ?? []) {
      const geometry = feature?.geometry;
      if (!geometry || !SHAPED.has(geometry.type)) continue;
      const event = feature.properties?.event ?? 'Alert';
      const headline = feature.properties?.headline ?? '';
      polygons.push({
        type: 'Feature',
        geometry,
        properties: {},
        label: headline ? `${event}: ${headline}` : event,
      });
    }
    return {points: [], polygons};
  },
};
